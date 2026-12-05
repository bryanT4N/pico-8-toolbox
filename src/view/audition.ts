import * as vscode from 'vscode';
import { analyzeSound } from '../analysis/usage';
import { firstUnreadable, SOUND_SECTIONS } from '../cart/cart';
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
      return vscode.l10n.t('PICO-8 cannot play from the cart view: the path of the temporary folder {0} has characters outside ASCII, which PICO-8 cannot read.', failure.path);
  }
}

// What one cart view plays, between its messages and the one player of the window, at which this object is the view
// (Call 15). The view's playback state comes only from here (Call 10).
export class Audition implements vscode.Disposable {
  // What the view plays, or is about to play once PICO-8 is found: the target and the sound sent with it.
  private held: { target: SoundTarget; sound: Uint8Array } | undefined;
  // A play takes a turn when the view asks for it, as do a stop, a change of the sound and the close of the view, so a
  // play that waited for the cart or for PICO-8 goes on only if nothing took a turn meanwhile. A message about PICO-8
  // can stay open for minutes, and one answered late must not start a sound nobody asked for just then (Call 17).
  private turn = 0;
  private last: Playback = STOPPED;

  constructor(private readonly source: CartSource, private readonly deps: Pick<CartViewDeps, 'player' | 'actions'>,
    private readonly post: (message: HostMessage) => void) {
    deps.player.open(this, { state: state => this.heard(state), failed: failure => this.failed(failure) });
  }

  // false: neither play nor stop.
  async handle(message: ViewMessage): Promise<boolean> {
    if (message.type === 'play') await this.play(message.target, message.version);
    else if (message.type === 'stop') this.halt();
    else return false;
    return true;
  }

  // What the view was told last, which a view whose webview is built again is told again (Call 15).
  playback(): Playback {
    return this.last;
  }

  // The memory of each load of the cart, undefined where its sound cannot be read. The marks name tiles of the cart
  // shown, and the numbers of an edited cart can mean other sounds, so what plays stops once the sound is not what was
  // sent; other changes, such as code, leave it (Call 14).
  cartChanged(memory: Uint8Array | undefined): void {
    const held = this.held;
    if (held !== undefined && (memory === undefined || !sameBytes(soundOf(memory), held.sound))) this.halt();
  }

  // A view that closes hears nothing more from the player, not even stopped: its webview is gone.
  dispose(): void {
    this.held = undefined;
    this.turn++;
    this.deps.player.close(this);
  }

  // A play names the version of the show it was sent from, and one sent from another version than the document's is
  // ignored, since its target counts songs and sfx as that show did (Call 11). PICO-8 is asked for only where there is
  // something to play.
  private async play(value: unknown, version: unknown): Promise<void> {
    const target = soundTarget(value);
    if (target === undefined || !isVersion(version) || version !== (this.source.document?.version ?? 0)) return;
    const turn = ++this.turn;
    const loaded = await this.source.load().catch(() => undefined);
    if (turn !== this.turn || loaded?.kind !== 'cart' || firstUnreadable(loaded.cart, SOUND_SECTIONS) !== undefined) return;
    const { memory } = loaded.cart;
    const what = playable(memory, analyzeSound(memory), target);
    if (what.kind !== 'items') return;
    this.held = { target, sound: soundOf(memory).slice() };
    const pico8 = await this.deps.actions.locate();
    if (turn !== this.turn) return;
    // Where no PICO-8 is selected, what the view played before stops too, as it would have for this play, rather
    // than go on under this play's target.
    if (pico8 === undefined) this.halt();
    else this.deps.player.play(this, pico8, memory, what.items);
  }

  // Stops what the view plays, and drops a play that waits.
  private halt(): void {
    this.held = undefined;
    this.turn++;
    this.deps.player.stop(this);
  }

  private heard(state: PlayerState): void {
    const target = this.held?.target;
    if (state.state === 'stopped') this.tell(STOPPED);
    else if (target !== undefined) this.tell(state.state === 'starting' ? { state: 'starting', target } : { ...state, target });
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
