import * as path from 'path';
import * as vscode from 'vscode';
import { isEmptySfx } from '../analysis/sfx';
import { analyzeSound } from '../analysis/usage';
import { firstUnreadable, SOUND_SECTIONS } from '../cart/cart';
import { readP8 } from '../cart/p8';
import { writeSound } from '../cart/write';
import type { Call, CartCode } from '../code/ls';
import { clearSfx, deleteSong, moveSfx, moveSong, orphans, swapSongs } from '../sound/arrange';
import type { ArrangeResult, Arranged } from '../sound/arrange';
import { callsTo, renumberCalls, unnumberedCalls } from '../sound/codeEdits';
import type { CodeEdit } from '../sound/codeEdits';
import { makeClip, paste, replace } from '../sound/paste';
import type { SoundClip } from '../sound/paste';
import { playFrom } from '../sound/playback';
import type { Action, Refusal } from '../sound/refusal';
import { ascending, codeSlots, slotOfCall, span } from '../sound/slots';
import type { SlotCall } from '../sound/slots';
import type { CartSource, CartViewDeps } from './cartView';
import { format, ranges } from './describe';
import { codeOf, nextId, writable } from './operations';
import type { EditSpec, FreshAnswer, Operations, Plan } from './operations';
import { fields, isIndex, isVersion, sfxNumbers, soundTarget } from './protocol';
import type { HostMessage, SoundTarget, ViewMessage } from './protocol';
import { patternsTemplate, wordResult } from './results';
import type { Affected, CodeNote, Outcome } from './results';
import { resultStrings } from './strings';

// What a replace of sfx affects besides itself, in the cart as it was (design 2.6): the songs that play an overwritten
// sfx, on a channel or as an instrument; the sfx whose notes play one as an instrument, directly or through another
// instrument, which now sound different wherever they play; and the calls in code to any of these.
function affectedBy(memory: Uint8Array, overwritten: ReadonlySet<number>, code: CartCode | undefined): Affected & { uses: Call[] } {
  const sound = analyzeSound(memory);
  const songs = sound.songs.map((_, song) => song).filter(song => [...sound.songSfx[song], ...sound.songInstruments[song]].some(s => overwritten.has(s)));
  const players = new Set<number>();
  for (const queue = [...overwritten]; queue.length > 0;) {
    for (const user of sound.sfx[queue.pop()!].usedAsInstrumentBy) {
      if (players.has(user) || overwritten.has(user)) continue;
      players.add(user);
      queue.push(user);
    }
  }
  const uses = code === undefined ? [] : callsTo(code, 'sfx', new Set([...overwritten, ...players]));
  return { songs, sfx: ascending(players), calls: uses.length, uses };
}

// What the result says about the code: the literals rewritten, and the calls of the kinds whose slots the operation
// changed that have no number and so may reach one of them (design 5).
function noteOf(answer: FreshAnswer, edits: CodeEdit[], kinds: readonly SlotCall[]): CodeNote {
  if (answer.kind === 'none') return { kind: answer.note };
  const unnumbered = unnumberedCalls(answer.code).filter(call => kinds.includes(call.name as SlotCall)).length;
  return { kind: 'checked', edits, unnumbered, partial: !answer.code.complete };
}

type Planned = Plan | { refusal: Refusal } | undefined;

// The words of an outcome, under the id of its result.
const worded = (outcome: Outcome) => (id: number) => wordResult(id, outcome, resultStrings());

// The moves of an arrangement as a plan; a move that moves nothing does nothing.
function arrangedPlan(result: ArrangeResult, answer: FreshAnswer, kinds: readonly SlotCall[],
  outcome: (arranged: Arranged, code: CodeNote) => Outcome): Planned {
  if (result.kind === 'refused') return { refusal: result.refusal };
  const { arranged } = result;
  if (arranged.sfx.size === 0 && arranged.patterns.size === 0) return undefined;
  const code = codeOf(answer);
  const edits = code === undefined ? [] : renumberCalls(code, arranged.sfx, arranged.patterns);
  return { next: arranged.memory, edits, renumbers: true, result: worded(outcome(arranged, noteOf(answer, edits, kinds))) };
}

// The sound operations of one cart view: each one that writes plans its edit of __sfx__ and __music__, and the operations
// that every tab of the view shares make it in their order (m4 Call 21).
export class SoundTools {
  private readonly key: string;
  // The last paste refused for want of room for an instrument, whose result offers the fix (design 2.7).
  private refused: { id: number; clip: SoundClip; tab: 'sfx' | 'music'; at?: SoundTarget } | undefined;

  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly operations: Operations,
    private readonly post: (message: HostMessage) => void) {
    this.key = source.uri.toString();
  }

  // false: the message is not one of the sound tools. A .p8.png is read-only, so only its copies do anything, and a
  // message that writes needs the version of the show it was sent from. A failure is logged, and the operation says on
  // its tab that it failed, since the view closed the last result when it sent the message: one that writes that the
  // cart could not be changed, and a copy that it could not copy.
  async handle(message: ViewMessage): Promise<boolean> {
    const value = fields(message);
    const version = isVersion(value.version) ? value.version : undefined;
    const writes = writable(this.source);
    const id = isIndex(value.id, Number.MAX_SAFE_INTEGER) ? value.id : undefined;
    const { operations } = this;
    switch (message.type) {
      case 'copySound': {
        const target = soundTarget(message.target);
        if (target !== undefined) await operations.queued(() => this.copy(target), target.tab, 'copy');
        return true;
      }
      case 'paste': {
        const tab = message.tab === 'sfx' || message.tab === 'music' ? message.tab : undefined;
        const at = message.at === undefined ? undefined : soundTarget(message.at);
        const valid = tab !== undefined && (message.at === undefined || at !== undefined) && typeof message.replace === 'boolean';
        if (writes && valid) await operations.written(version, tab, () => this.pasteFromClipboard(tab, at, message.replace));
        return true;
      }
      case 'moveSfx': {
        const sfx = sfxNumbers(message.sfx);
        if (writes && sfx !== undefined && isIndex(message.to, 64)) await operations.written(version, 'sfx', () => this.moveSfx(sfx, message.to));
        return true;
      }
      case 'moveSong':
        if (writes && Number.isInteger(message.song) && isIndex(message.to, 64)) await operations.written(version, 'music', () => this.moveSong(message.song, message.to));
        return true;
      case 'swapSong':
        if (writes && Number.isInteger(message.song) && (message.with === 'earlier' || message.with === 'later')) {
          await operations.written(version, 'music', () => this.swapSong(message.song, message.with === 'earlier' ? message.song - 1 : message.song + 1));
        }
        return true;
      case 'clearSfx': {
        const sfx = sfxNumbers(message.sfx);
        if (writes && sfx !== undefined) await operations.written(version, 'sfx', () => this.clear(sfx));
        return true;
      }
      case 'deleteSong':
        if (writes && Number.isInteger(message.song)) await operations.written(version, 'music', () => this.deleteSong(message.song));
        return true;
      case 'fix':
        if (writes && id !== undefined) await operations.written(version, this.refused?.id === id ? this.refused.tab : undefined, () => this.fix(id));
        return true;
      default:
        return false;
    }
  }

  // The sound of the cart as the view shows it, for a copy; none where the view shows none.
  private async soundMemory(): Promise<Uint8Array | undefined> {
    const loaded = await this.source.load();
    return loaded.kind === 'cart' && firstUnreadable(loaded.cart, SOUND_SECTIONS) === undefined ? loaded.cart.memory : undefined;
  }

  async clipOf(target: SoundTarget): Promise<SoundClip | undefined> {
    const memory = await this.soundMemory();
    return memory === undefined ? undefined : makeClip(this.key, path.posix.basename(this.source.uri.path), memory, target);
  }

  private async copy(target: SoundTarget): Promise<void> {
    const clip = await this.clipOf(target);
    if (clip === undefined) return;
    const id = nextId();
    await this.deps.clipboard.set(clip, id);
    this.operations.show(wordResult(id, { kind: 'copied', clip }, resultStrings()));
  }

  // An edit of __sfx__ and __music__, whose writer refuses rows that an old cart would read otherwise (Call 26), and
  // whose own refusals are worded on the tab it was asked on.
  private edit(tab: 'sfx' | 'music', action: Action, plan: EditSpec<Refusal>['plan']): Promise<{ id: number; refusal: Refusal } | undefined> {
    return this.operations.edit<Refusal>({
      tab,
      action,
      sections: SOUND_SECTIONS,
      write: (text, next) => {
        const write = writeSound(text, next);
        return write.kind === 'refused' ? { kind: 'slides' } : write.edits;
      },
      plan,
      refused: (id, refusal) => wordResult(id, { kind: 'refused', tab, action, refusal }, resultStrings()),
    });
  }

  // A paste with no copy behind the line on the system clipboard does nothing, and tells the view so (Call 23).
  private async pasteFromClipboard(tab: 'sfx' | 'music', at: SoundTarget | undefined, replacing: boolean): Promise<void> {
    const clip = await this.deps.clipboard.current();
    if (clip === undefined) this.post({ type: 'clipboard', holds: null });
    else await this.paste(clip, tab, at, replacing);
  }

  // A paste changes no code but the literals of the sfx that its fix moves first (design 2.4, 2.7). A replace of sfx
  // names the songs and the calls that now play the new sfx, as the cart had them before (design 2.6).
  async paste(clip: SoundClip, tab: 'sfx' | 'music', at: SoundTarget | undefined, replacing: boolean, fix = false): Promise<void> {
    const kinds: SlotCall[] = clip.kind === 'songs' ? ['sfx', 'music'] : ['sfx'];
    const refused = await this.edit(tab, replacing ? 'replace' : 'paste', async ({ memory }, answer) => {
      const code = codeOf(answer);
      const into = { memory, uri: this.key, code, at, fix };
      const result = replacing ? replace(clip, into) : paste(clip, into);
      if (result.kind === 'refused') return { refusal: result.refusal };
      const { pasted } = result;
      const moved = pasted.moved;
      const edits = moved !== undefined && code !== undefined ? renumberCalls(code, moved.sfx, moved.patterns) : [];
      const note = noteOf(answer, edits, kinds);
      if (!replacing) return { next: pasted.memory, edits, renumbers: moved !== undefined, result: worded({ kind: 'pasted', clip, pasted, code: note }) };
      const overwritten = pasted.replaced !== undefined && 'sfx' in pasted.replaced ? new Set(pasted.replaced.sfx) : new Set<number>();
      const { uses, ...affected } = affectedBy(memory, overwritten, code);
      return {
        next: pasted.memory, edits, renumbers: false, result: worded({ kind: 'replaced', clip, pasted, affected, code: note }),
        uses: { title: vscode.l10n.t('Places in code that use these SFX'), places: uses.map(call => ({ file: call.file, range: call.args[0].range })) },
      };
    });
    if (refused?.refusal.kind === 'noInstrumentRoom' && refused.refusal.fix !== undefined) this.refused = { id: refused.id, clip, tab, at };
  }

  private async fix(id: number): Promise<void> {
    const refused = this.refused;
    if (refused?.id !== id) return;
    this.refused = undefined;
    await this.paste(refused.clip, refused.tab, refused.at, false, true);
  }

  private async moveSfx(sfx: number[], to: number): Promise<void> {
    await this.edit('sfx', 'move', async ({ memory }, answer) =>
      arrangedPlan(moveSfx(memory, sfx, to, codeOf(answer)), answer, ['sfx'], (arranged, code) => ({ kind: 'movedSfx', selected: sfx, arranged, code })));
  }

  // Songs are indexes into the analysis of the text as it is now (Call 17); one that is not there does nothing.
  private async moveSong(song: number, to: number): Promise<void> {
    await this.edit('music', 'move', async ({ memory }, answer) => {
      const { songs } = analyzeSound(memory);
      if (!isIndex(song, songs.length)) return undefined;
      return arrangedPlan(moveSong(memory, song, to, codeOf(answer)), answer, ['music'],
        (arranged, code) => ({ kind: 'movedSong', songs: [songs[song].first], arranged, code }));
    });
  }

  private async swapSong(song: number, other: number): Promise<void> {
    await this.edit('music', 'move', async ({ memory }, answer) => {
      const { songs } = analyzeSound(memory);
      if (!isIndex(song, songs.length) || !isIndex(other, songs.length)) return undefined;
      return arrangedPlan(swapSongs(memory, song, other, codeOf(answer)), answer, ['music'],
        (arranged, code) => ({ kind: 'swappedSongs', songs: [songs[song].first, songs[other].first], arranged, code }));
    });
  }

  // Clear leaves empty sfx alone, and with nothing left to clear it neither waits for PICO-8-LS nor answers (Call 15).
  private async clear(sfx: number[]): Promise<void> {
    const text = this.source.document?.getText();
    const read = text === undefined ? undefined : readP8(text);
    if (read?.kind === 'cart' && firstUnreadable(read.cart, SOUND_SECTIONS) === undefined && sfx.every(s => isEmptySfx(read.cart.memory, s))) return;
    await this.edit('sfx', 'change', async ({ memory }, answer) => {
      const clearing = sfx.filter(s => !isEmptySfx(memory, s));
      if (clearing.length === 0 || !await this.confirmClear(memory, clearing, codeOf(answer))) return undefined;
      return { next: clearSfx(memory, clearing), edits: [], renumbers: false, result: worded({ kind: 'cleared', sfx: clearing, selected: sfx, code: noteOf(answer, [], ['sfx']) }) };
    });
  }

  // An sfx that a pattern, the notes of an sfx that stays or a literal still plays is cleared only once the person has
  // seen where (design 4.2, Call 15).
  private async confirmClear(memory: Uint8Array, clearing: number[], code: CartCode | undefined): Promise<boolean> {
    const { sfx } = analyzeSound(memory);
    const cleared = new Set(clearing);
    const calls = code === undefined ? [] : callsTo(code, 'sfx', cleared);
    const called = new Set(calls.map(slotOfCall));
    const patternsOf = (s: number) => [...sfx[s].patterns, ...sfx[s].mutedPatterns];
    const usersOf = (s: number) => sfx[s].usedAsInstrumentBy.filter(user => !cleared.has(user));
    const used = clearing.filter(s => patternsOf(s).length > 0 || usersOf(s).length > 0 || called.has(s));
    if (used.length === 0) return true;
    const strings = resultStrings();
    const separator = strings.listSeparator;
    const patterns = ascending(clearing.flatMap(patternsOf));
    const users = ascending(clearing.flatMap(usersOf));
    const detail = [
      ...(patterns.length > 0 ? [format(patternsTemplate(patterns.length, strings), ranges(patterns, separator))] : []),
      ...(users.length > 0 ? [format(strings.usedBySfx, ranges(users, separator))] : []),
      ...(calls.length > 0 ? [format(calls.length === 1 ? strings.placeInCode : strings.placesInCode, calls.length)] : []),
    ].join(' · ');
    const message = used.length === 1
      ? vscode.l10n.t('SFX {0} is still in use. Clear it?', ranges(used, separator))
      : vscode.l10n.t('SFX {0} are still in use. Clear them?', ranges(used, separator));
    const clear = vscode.l10n.t('Clear');
    return await vscode.window.showWarningMessage(message, { modal: true, detail }, clear) === clear;
  }

  // The sfx that nothing plays once the song is gone are offered for clearing, picked where PICO-8-LS read all of the
  // code, which could still play them (design 4.4, Call 14).
  private async deleteSong(song: number): Promise<void> {
    await this.edit('music', 'change', async ({ memory }, answer) => {
      const sound = analyzeSound(memory);
      if (!isIndex(song, sound.songs.length)) return undefined;
      const { first, last } = sound.songs[song];
      const code = codeOf(answer);
      const deleted = deleteSong(memory, song);
      const unused = orphans(deleted, [...sound.songSfx[song], ...sound.songInstruments[song]], codeSlots(code));
      let cleared: number[] = [];
      if (unused.length > 0) {
        const items = unused.map(sfx => ({ label: vscode.l10n.t('SFX {0}', sfx), picked: code?.complete === true, sfx }));
        const picked = await vscode.window.showQuickPick(items, { canPickMany: true, placeHolder: vscode.l10n.t('Select the SFX to clear with the song') });
        if (picked === undefined) return undefined;
        cleared = ascending(picked.map(item => item.sfx));
      }
      const next = clearSfx(deleted, cleared);
      // A call into a pattern of the song that played nothing before, such as a default row that its loop jumps over,
      // has lost nothing.
      const silenced = code === undefined ? []
        : callsTo(code, 'music', new Set(span(first, last))).filter(call => playFrom(memory, slotOfCall(call)!).steps.length > 0);
      const kinds: SlotCall[] = cleared.length > 0 ? ['music', 'sfx'] : ['music'];
      return { next, edits: [], renumbers: false, result: worded({ kind: 'deletedSong', song: first, cleared, silenced, code: noteOf(answer, [], kinds) }) };
    });
  }
}
