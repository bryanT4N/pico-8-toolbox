import * as vscode from 'vscode';
import { analyzeSound } from '../analysis/usage';
import { MEMORY_SIZE, MUSIC } from '../cart/memory';
import type { Player, PlayerFailure, PlayerState } from '../pico8/player';
import { playable } from '../sound/playable';
import type { CartSource, CartViewDeps } from './cartView';
import { isVersion, soundTarget } from './protocol';
import type { HostMessage, Playback, SoundTarget, ViewMessage } from './protocol';

export type AuditionPlayer = Pick<Player, 'open' | 'close' | 'play' | 'stop'>;

const STOPPED: Playback = { state: 'stopped' };

// The sound of a cart, bytes 0x3100–0x42ff: the patterns and then the sfx (Call 14).
const soundOf = (memory: Uint8Array) => memory.subarray(MUSIC, MEMORY_SIZE);

const sameBytes = (a: Uint8Array, b: Uint8Array) => a.length === b.length && a.every((byte, i) => byte === b[i]);

// Failures show as the messages of Run and Export do (Call 18).
function failureMessage(failure: PlayerFailure): string {
  switch (failure.kind) {
    case 'notStarted':
      return vscode.l10n.t('PICO-8 could not be started: {0}', failure.error);
    case 'startTimedOut':
      return vscode.l10n.t('PICO-8 did not start within 30 seconds.');
    case 'exitedEarly':
      return vscode.l10n.t('PICO-8 closed before it could play.');
    case 'notSent':
      return vscode.l10n.t('PICO-8 Toolbox could not write the sound for PICO-8 to play: {0}', failure.error);
    case 'tempPath':
      return vscode.l10n.t('PICO-8 cannot play from the cart view: the path of the temporary folder {0} has characters outside ASCII, which PICO-8 cannot read. Set the environment variables TEMP and TMP to a folder whose path has only ASCII characters, then restart VS Code.', failure.path);
    case 'notAnswering':
      return vscode.l10n.t('PICO-8 did not answer within 5 seconds.');
    case 'windowShown':
      return vscode.l10n.t('PICO-8 was closed because its window opened on the desktop instead of out of sight.');
  }
}

// A play: its target, and the sound of the memory it was made from, bytes 0x3100–0x42ff.
interface Play { readonly target: SoundTarget; readonly sound: Uint8Array }

// What one cart view plays, between its messages and the one player of the window, at which this object is the view
// (Call 15). The view's playback state comes only from here (Call 10).
export class Audition implements vscode.Disposable {
  // The memory of the reply the view was last sent, undefined before the first and where the sound of its cart cannot
  // be read. A play plays it, so that the target, which the view counted on that show, and the sound belong together
  // (Call 14).
  private shown: Uint8Array | undefined;
  // The play that was asked for and waits for PICO-8. The message can stay open for minutes, and one answered late
  // must not start a sound nobody asked for just then, so another play, a stop, other sound and the close of the view
  // drop it meanwhile (Call 17).
  private waiting: Play | undefined;
  // The play that the player was given and that still starts or plays: its target goes out with every state the
  // player tells, and its sound is what each reply is compared with.
  private playing: Play | undefined;
  private last: Playback = STOPPED;

  constructor(private readonly source: CartSource, private readonly deps: Pick<CartViewDeps, 'player' | 'actions'>,
    private readonly post: (message: HostMessage) => void) {
    deps.player.open(this, { state: state => this.heard(state), failed: failure => this.failed(failure) });
  }

  // false: neither play nor stop.
  async handle(message: ViewMessage): Promise<boolean> {
    if (message.type === 'play') await this.play(message.target, message.version);
    else if (message.type === 'stop') this.stop();
    else return false;
    return true;
  }

  // What the view was told last, which a view whose webview is built again is told again (Call 15).
  playback(): Playback {
    return this.last;
  }

  // The memory of each reply sent to the view, undefined where its sound cannot be read. The marks name tiles of the
  // cart shown, and the numbers of an edited cart can mean other sounds, so other sound stops what plays and drops a
  // play that waits; other changes, such as code, leave both (Calls 14 and 17).
  cartChanged(memory: Uint8Array | undefined): void {
    this.shown = memory;
    const changed = (play: Play | undefined) => play !== undefined && (memory === undefined || !sameBytes(soundOf(memory), play.sound));
    if (changed(this.waiting)) this.waiting = undefined;
    if (changed(this.playing)) this.stop();
  }

  // A view that closes hears nothing more from the player, not even stopped: its webview is gone.
  dispose(): void {
    this.waiting = undefined;
    this.playing = undefined;
    this.deps.player.close(this);
  }

  // A play names the version of the show it was sent from, and one sent from another version than the document's is
  // ignored, since its target counts songs and sfx as that show did (Call 11). PICO-8 is asked for only where there is
  // something to play.
  private async play(value: unknown, version: unknown): Promise<void> {
    const target = soundTarget(value);
    if (target === undefined || !isVersion(version) || version !== (this.source.document?.version ?? 0)) return;
    // The view asked again, so a play that waits is dropped, even where this one turns out to have nothing to play.
    this.waiting = undefined;
    const memory = this.shown;
    if (memory === undefined) return;
    const what = playable(memory, analyzeSound(memory), target);
    if (what.kind !== 'items') return;
    const play: Play = { target, sound: soundOf(memory).slice() };
    this.waiting = play;
    const pico8 = await this.deps.actions.locate();
    if (this.waiting !== play) return;
    this.waiting = undefined;
    // Where the message is dismissed, what plays plays on.
    if (pico8 === undefined) return;
    // The player answers at once, and the answer goes out with this play's target.
    this.playing = play;
    this.deps.player.play(this, pico8, memory, what.items);
  }

  // Stops what the view plays, and drops a play that waits.
  private stop(): void {
    this.waiting = undefined;
    this.playing = undefined;
    this.deps.player.stop(this);
  }

  // What plays is forgotten once the player says stopped: it ended, failed, or another view took PICO-8 over.
  private heard(state: PlayerState): void {
    if (state.state === 'stopped') {
      this.playing = undefined;
      this.tell(STOPPED);
      return;
    }
    const target = this.playing?.target;
    if (target !== undefined) this.tell(state.state === 'starting' ? { state: 'starting', target } : { ...state, target });
  }

  // The player tells the view stopped after a failure.
  private failed(failure: PlayerFailure): void {
    void vscode.window.showErrorMessage(failureMessage(failure));
  }

  private tell(playback: Playback): void {
    this.last = playback;
    this.post({ type: 'playback', playback });
  }
}
