import * as path from 'path';
import * as vscode from 'vscode';
import { isEmptySfx } from '../analysis/sfx';
import { analyzeSound } from '../analysis/usage';
import { cartFormat, firstUnreadable, SOUND_SECTIONS } from '../cart/cart';
import { readP8 } from '../cart/p8';
import { writeSound } from '../cart/write';
import { pathKey } from '../code/includes';
import { lsCartCode, lsPresent, PICO8_LS, showingWait } from '../code/ls';
import type { Call, CartCode, Incomplete, LsRange } from '../code/ls';
import { openCart } from '../commands/openCartView';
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
import { showCode } from './cartView';
import type { CartSource, CartViewDeps } from './cartView';
import { format, ranges } from './describe';
import { applyReplacements, stillApplied } from './edits';
import type { AppliedEdit } from './edits';
import { fields, isIndex, isVersion, sfxNumbers, soundTarget } from './protocol';
import type { EditTab, HostMessage, OperationResult, SoundTarget, ViewMessage } from './protocol';
import { CART_VIEW } from './providers';
import { fileName, patternsTemplate, tabOf, wordResult } from './results';
import type { Affected, CodeNote, Outcome } from './results';
import { resultStrings } from './strings';

// Every operation of every view has an id of its own, so that a view never takes the id of another view's result, as
// the clipboard's id, for one of its own.
let operations = 0;
const nextId = () => ++operations;

const lsRange = ({ start, end }: LsRange) => new vscode.Range(start.line, start.character, end.line, end.character);
// PICO-8-LS writes a uri as vscode.Uri.toString() does; reading it back the same way makes it compare with a document's.
const uriKey = (uri: string) => vscode.Uri.parse(uri).toString();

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

// The answer of PICO-8-LS for the text open now. none: no answer, as without PICO-8-LS, absent where VS Code does not
// give the extension; stale: the file whose text it has not read yet.
type CodeAnswer = { kind: 'read'; code: CartCode } | { kind: 'none'; note: 'absent' | 'unread' } | { kind: 'stale'; file: string };
type FreshAnswer = Exclude<CodeAnswer, { kind: 'stale' }>;

const RETRY_MS = 100;
const STALE_AFTER_MS = 1000;
const MAX_RESTARTS = 3;

// The file of the answer whose text PICO-8-LS read is not the text open now: a document open in another version, or one
// with unsaved changes where PICO-8-LS read the file from the disk, or one closed since PICO-8-LS read it open (Call 18).
function staleFile(code: CartCode): string | undefined {
  return code.files.find(file => {
    const key = uriKey(file.uri);
    const open = vscode.workspace.textDocuments.find(document => document.uri.toString() === key);
    return file.version === null ? open?.isDirty === true : open?.version !== file.version;
  })?.uri;
}

// Rewriting from an answer about other text would corrupt the code, so an answer older than the text is asked for again
// until it catches up or a second has gone by; no answer, or none for this cart, lets the operation go on without code
// (Call 18).
async function askCode(cart: vscode.Uri): Promise<CodeAnswer> {
  const until = Date.now() + STALE_AFTER_MS;
  for (;;) {
    const code = await showingWait(lsCartCode(cart));
    if (code === undefined || code.incomplete.some(entry => entry.kind === 'not-read')) {
      return { kind: 'none', note: lsPresent() ? 'unread' : 'absent' };
    }
    const stale = staleFile(code);
    if (stale === undefined) return { kind: 'read', code };
    if (Date.now() >= until) return { kind: 'stale', file: stale };
    await new Promise(resolve => setTimeout(resolve, RETRY_MS));
  }
}

const codeOf = (answer: FreshAnswer) => (answer.kind === 'read' ? answer.code : undefined);

// What the result says about the code: the literals rewritten, and the calls of the kinds whose slots the operation
// changed that have no number and so may reach one of them (design 5).
function noteOf(answer: FreshAnswer, edits: CodeEdit[], kinds: readonly SlotCall[]): CodeNote {
  if (answer.kind === 'none') return { kind: answer.note };
  const unnumbered = unnumberedCalls(answer.code).filter(call => kinds.includes(call.name as SlotCall)).length;
  return { kind: 'checked', edits, unnumbered, partial: !answer.code.complete };
}

// What an operation that writes found to do. next: the new memory. edits: the literals it rewrites. renumbers: it moves
// slots, so that calls that PICO-8-LS could not read would play other sfx or patterns. uses: the calls that play what a
// replace overwrote, which Show Places lists.
interface Plan { next: Uint8Array; edits: CodeEdit[]; renumbers: boolean; outcome: Outcome; uses?: Call[] }
type Planned = Plan | Refusal | undefined;

// The moves of an arrangement as a plan; a move that moves nothing does nothing.
function arrangedPlan(result: ArrangeResult, answer: FreshAnswer, kinds: readonly SlotCall[],
  outcome: (arranged: Arranged, code: CodeNote) => Outcome): Planned {
  if (result.kind === 'refused') return result.refusal;
  const { arranged } = result;
  if (arranged.sfx.size === 0 && arranged.patterns.size === 0) return undefined;
  const code = codeOf(answer);
  const edits = code === undefined ? [] : renumberCalls(code, arranged.sfx, arranged.patterns);
  return { next: arranged.memory, edits, renumbers: true, outcome: outcome(arranged, noteOf(answer, edits, kinds)) };
}

// The places in code of a result, for Show Places: those that the operation changed, or those that play what a replace
// of sfx overwrote, in the text after the operation; tab is the tab of the result.
interface Places { tab: EditTab; changed: boolean; places: { uri: vscode.Uri; range: vscode.Range }[] }

interface CartItem extends vscode.QuickPickItem { uri?: vscode.Uri }

// The sound operations of one cart view: each reads the cart's text when its message arrives (Call 17), and one that
// writes makes one WorkspaceEdit with the literals in code that follow it, which its result can undo (design 6). The
// operations run one at a time, so that each reads what the one before wrote.
export class SoundTools implements vscode.Disposable {
  private readonly key: string;
  private queue: Promise<unknown> = Promise.resolve();
  // The last edit, with the id and the tab of its result.
  private last: { id: number; tab: 'sfx' | 'music'; edit: AppliedEdit } | undefined;
  // The last paste refused for want of room for an instrument, whose result offers the fix (design 2.7).
  private refused: { id: number; clip: SoundClip; tab: 'sfx' | 'music'; at?: SoundTarget } | undefined;
  // The places of each result that the view can still show, the last of each tab, by id.
  private readonly places = new Map<number, Places>();
  private readonly latest = new Map<EditTab, number>();
  // An operation that was waiting when its view closed stops before it asks anything or writes.
  private disposed = false;
  private readonly subscription: vscode.Disposable;

  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly post: (message: HostMessage) => void) {
    this.key = source.uri.toString();
    // The view posts undoable after each change of the cart; a code file of the edit can change without it.
    this.subscription = vscode.workspace.onDidChangeTextDocument(event => {
      const changed = event.document.uri.toString();
      if (changed !== this.key && this.last?.edit.versions.has(changed)) this.post({ type: 'undoable', id: this.undoable() });
    });
  }

  // false: the message is not one of the sound tools. A .p8.png is read-only, so only its copies do anything, and a
  // message that writes needs the version of the show it was sent from, but undo, which its own edit's versions check.
  // A failure is logged, and the operation says on its tab that it failed, since the view closed the last result when it
  // sent the message: one that writes that the cart could not be changed, and a copy that it could not copy.
  async handle(message: ViewMessage): Promise<boolean> {
    const value = fields(message);
    const version = isVersion(value.version) ? value.version : undefined;
    const writes = this.source.format === 'p8' && this.source.document !== undefined;
    const id = isIndex(value.id, Number.MAX_SAFE_INTEGER) ? value.id : undefined;
    switch (message.type) {
      case 'copySound':
      case 'copyToCart': {
        const target = soundTarget(message.target);
        if (target !== undefined) await this.queued(() => (message.type === 'copySound' ? this.copy(target) : this.copyToCart(target)), target.tab, 'copy');
        return true;
      }
      case 'paste': {
        const tab = message.tab === 'sfx' || message.tab === 'music' ? message.tab : undefined;
        const at = message.at === undefined ? undefined : soundTarget(message.at);
        const valid = tab !== undefined && (message.at === undefined || at !== undefined) && typeof message.replace === 'boolean';
        if (writes && valid) await this.written(version, tab, () => this.pasteFromClipboard(tab, at, message.replace));
        return true;
      }
      case 'moveSfx': {
        const sfx = sfxNumbers(message.sfx);
        if (writes && sfx !== undefined && isIndex(message.to, 64)) await this.written(version, 'sfx', () => this.moveSfx(sfx, message.to));
        return true;
      }
      case 'moveSong':
        if (writes && Number.isInteger(message.song) && isIndex(message.to, 64)) await this.written(version, 'music', () => this.moveSong(message.song, message.to));
        return true;
      case 'swapSong':
        if (writes && Number.isInteger(message.song) && (message.with === 'earlier' || message.with === 'later')) {
          await this.written(version, 'music', () => this.swapSong(message.song, message.with === 'earlier' ? message.song - 1 : message.song + 1));
        }
        return true;
      case 'clearSfx': {
        const sfx = sfxNumbers(message.sfx);
        if (writes && sfx !== undefined) await this.written(version, 'sfx', () => this.clear(sfx));
        return true;
      }
      case 'deleteSong':
        if (writes && Number.isInteger(message.song)) await this.written(version, 'music', () => this.deleteSong(message.song));
        return true;
      case 'undo':
        if (writes && id !== undefined) await this.queued(() => this.undo(id), this.last?.id === id ? this.last.tab : undefined);
        return true;
      case 'fix':
        if (writes && id !== undefined) await this.written(version, this.refused?.id === id ? this.refused.tab : undefined, () => this.fix(id));
        return true;
      case 'showPlaces':
        if (id !== undefined) await this.showPlaces(id).then(undefined, error => this.report(error));
        return true;
      case 'installLs':
        await Promise.resolve(vscode.commands.executeCommand('extension.open', PICO8_LS)).then(undefined, error => this.report(error));
        return true;
      default:
        return false;
    }
  }

  // The paste of Copy to Another Cart…, where design 2.4 puts things, with its result in this view (design 2.8).
  async pasteClip(clip: SoundClip): Promise<void> {
    if (this.source.format === 'p8' && this.source.document !== undefined) await this.queued(() => this.paste(clip, tabOf(clip), undefined, false, false), tabOf(clip));
  }

  undoable(): number | null {
    return this.last !== undefined && stillApplied(this.last.edit) ? this.last.id : null;
  }

  dispose(): void {
    this.disposed = true;
    this.subscription.dispose();
  }

  // A failure that no operation expects, such as a file that cannot be read, is written to the PICO-8 Toolbox channel of
  // the Output panel.
  private report(error: unknown): void {
    this.deps.log.error('A sound operation failed:', error);
  }

  // tab: where the failure of the operation shows, and action: what it was, a copy or a change of the cart.
  private queued(run: () => Promise<void>, tab?: 'sfx' | 'music', action: 'copy' | 'change' = 'change'): Promise<void> {
    const done = this.queue.then(run).then(undefined, error => {
      this.report(error);
      if (tab !== undefined && !this.disposed) this.refuse(tab, action, { kind: 'unexpected' });
    });
    this.queue = done;
    return done;
  }

  // A message that writes names its sfx or songs as the view showed them at version. When its turn comes, an edit since,
  // such as that of an earlier move sent before the view showed it, has moved what they name, and the message does
  // nothing, with no result; an operation that ended without an edit leaves the version, and the next message acts.
  private written(version: number | undefined, tab: 'sfx' | 'music' | undefined, run: () => Promise<void>): Promise<void> {
    return this.queued(async () => {
      if (version !== undefined && this.source.document?.version === version) await run();
    }, tab);
  }

  // Posts a result, which takes the place of the one before on its tab, and keeps its places in code while the view can
  // show it.
  private show(result: OperationResult, places?: Omit<Places, 'tab'>): void {
    const before = this.latest.get(result.tab);
    if (before !== undefined) this.places.delete(before);
    this.latest.set(result.tab, result.id);
    if (places !== undefined && places.places.length > 0) this.places.set(result.id, { tab: result.tab, ...places });
    this.post({ type: 'result', result });
  }

  private refuse(tab: 'sfx' | 'music', action: Action, refusal: Refusal): { id: number; refusal: Refusal } {
    const id = nextId();
    this.show(wordResult(id, { kind: 'refused', tab, action, refusal }, resultStrings()));
    return { id, refusal };
  }

  // The sound of the cart as the view shows it, for a copy; none where the view shows none.
  private async soundMemory(): Promise<Uint8Array | undefined> {
    const loaded = await this.source.load();
    return loaded.kind === 'cart' && firstUnreadable(loaded.cart, SOUND_SECTIONS) === undefined ? loaded.cart.memory : undefined;
  }

  private async clipOf(target: SoundTarget): Promise<SoundClip | undefined> {
    const memory = await this.soundMemory();
    return memory === undefined ? undefined : makeClip(this.key, path.posix.basename(this.source.uri.path), memory, target);
  }

  private async copy(target: SoundTarget): Promise<void> {
    const clip = await this.clipOf(target);
    if (clip === undefined) return;
    const id = nextId();
    await this.deps.clipboard.set(clip, id);
    this.show(wordResult(id, { kind: 'copied', clip }, resultStrings()));
  }

  // One operation that writes (Calls 17–21): the text as it is now, an answer of PICO-8-LS for that text, the operation
  // with its own questions, the questions about code, and one edit of the rows that change and the literals. The code
  // files of the edit are opened before the last check, so that the ranges are made for the text of each open document
  // and nothing awaits between that check and the edit. A change of any of them while the operation waits starts it
  // again, as the ranges would point at other text, up to MAX_RESTARTS times; a text that keeps changing past them is
  // refused, so that the operation neither asks its questions for ever nor holds up the view's other operations.
  private async edit(tab: 'sfx' | 'music', action: Action,
    plan: (cart: { text: string; memory: Uint8Array }, answer: FreshAnswer) => Promise<Planned>): Promise<{ id: number; refusal: Refusal } | undefined> {
    const document = this.source.document;
    if (document === undefined) return undefined;
    const cart = document.uri.toString();
    let restarts = 0;
    // undefined: start again; else the refusal past the last restart.
    const changedMeanwhile = (file: string) => (restarts++ < MAX_RESTARTS ? undefined : this.refuse(tab, 'change', { kind: 'changedMeanwhile', file }));
    for (;;) {
      const text = document.getText(), version = document.version;
      const read = readP8(text);
      if (read.kind !== 'cart') return undefined;
      if (firstUnreadable(read.cart, SOUND_SECTIONS) !== undefined) return this.refuse(tab, action, { kind: 'soundUnreadable' });
      const answer = await askCode(this.source.uri);
      if (this.disposed) return undefined;
      if (answer.kind === 'stale') return this.refuse(tab, action, { kind: 'staleCode', file: answer.file });
      const planned = await plan({ text, memory: read.cart.memory }, answer);
      if (planned === undefined || this.disposed) return undefined;
      if (!('next' in planned)) return this.refuse(tab, action, planned);
      if (planned.renumbers && answer.kind === 'read' && !await this.confirmCode(answer.code, planned.edits)) return undefined;
      const write = writeSound(text, planned.next);
      if (write.kind === 'refused') return this.refuse(tab, 'change', { kind: 'slides' });
      // A file that PICO-8-LS read open and that closed while the questions waited would open again at a new version,
      // which could equal the one it read, so the answer is checked before the files open as well as after.
      const before = answer.kind === 'read' ? staleFile(answer.code) : undefined;
      if (before !== undefined) {
        const refused = changedMeanwhile(before);
        if (refused !== undefined) return refused;
        continue;
      }
      // Each code file is keyed by the uri of the document that VS Code opens for it, which can differ from the one that
      // PICO-8-LS gave, as in the case of its letters.
      const opened = new Map<string, vscode.TextDocument>();
      for (const file of new Set(planned.edits.map(edit => uriKey(edit.file)))) {
        if (file === cart) continue;
        try {
          opened.set(file, await vscode.workspace.openTextDocument(vscode.Uri.parse(file)));
        } catch {
          return this.refuse(tab, 'change', { kind: 'fileUnavailable', file });
        }
      }

      // From here to the edit nothing awaits.
      if (this.disposed) return undefined;
      const after = answer.kind === 'read' ? staleFile(answer.code) : undefined;
      if (after !== undefined) {
        const refused = changedMeanwhile(after);
        if (refused !== undefined) return refused;
        continue;
      }
      const uriOf = (file: string) => opened.get(uriKey(file))?.uri ?? document.uri;
      // The cart is expected at the version read at the start, so that a change while the operation waited shows here.
      const expected = new Map([[cart, version], ...[...opened.values()].map((open): [string, number] => [open.uri.toString(), open.version])]);
      const id = nextId();
      const replacements = [
        ...write.edits.map(edit => ({ uri: document.uri, range: new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end)), text: edit.text })),
        ...planned.edits.map(edit => ({ uri: uriOf(edit.file), range: lsRange(edit.range), text: edit.text })),
      ];
      // An operation that writes nothing, as a paste of sfx that the cart already holds, leaves nothing to undo, and the
      // view selects what it names at once, since no show of an edit will follow.
      const words = wordResult(id, planned.outcome, resultStrings());
      const result = replacements.length > 0 ? words : { ...words, undo: false };
      let changed: Places['places'] = [];
      // With nothing to write, the result still describes the text that the operation read.
      if (replacements.length === 0 && document.version !== version) {
        const refused = changedMeanwhile(cart);
        if (refused !== undefined) return refused;
        continue;
      }
      if (replacements.length > 0) {
        const applied = await applyReplacements(replacements, expected);
        if (applied !== undefined && 'changed' in applied) {
          const refused = changedMeanwhile(applied.changed);
          if (refused !== undefined) return refused;
          continue;
        }
        // As for a file that cannot be written; the result says so, and Undo keeps the edit before.
        if (applied === undefined) return this.refuse(tab, 'change', { kind: 'notApplied' });
        // Undo's result shows where this one does, as a song pasted on the SFX tab shows on Music. The sound tools word
        // results of the sound tabs only.
        this.last = { id, tab: result.tab as 'sfx' | 'music', edit: applied };
        changed = applied.inverse.slice(write.edits.length).map(({ uri, range }) => ({ uri, range }));
        this.deps.notice.afterWrite();
      }
      const uses = (planned.uses ?? []).map(call => ({ uri: vscode.Uri.parse(call.file), range: lsRange(call.args[0].range) }));
      this.post({ type: 'undoable', id: this.undoable() });
      // The selection names what the cart holds at the version the edit gave it, or kept where it changed no row.
      this.show({ ...result, version: document.version }, changed.length > 0 ? { changed: true, places: changed } : { changed: false, places: uses });
      return undefined;
    }
  }

  // The questions of Call 20 before an edit that moves slots that literals reach: first whether to go on where
  // PICO-8-LS read the code in part, then whether to change files that other carts include (design 5, 7.10).
  private async confirmCode(code: CartCode, edits: readonly CodeEdit[]): Promise<boolean> {
    const separator = resultStrings().listSeparator;
    const unread = code.incomplete.filter((entry): entry is Exclude<Incomplete, { kind: 'not-read' }> => entry.kind !== 'not-read');
    if (unread.length > 0) {
      const places = unread.map(entry => vscode.l10n.t('{0}, line {1}', fileName(entry.file), entry.range.start.line + 1)).join(separator);
      const go = vscode.l10n.t('Continue');
      const message = vscode.l10n.t('PICO-8-LS could not read all of the code ({0}). Calls it could not read will not change. Continue?', places);
      if (await vscode.window.showWarningMessage(message, { modal: true }, go) !== go) return false;
    }
    const own = pathKey(this.source.uri.fsPath, process.platform);
    const shared = code.files.filter(file => edits.some(edit => uriKey(edit.file) === uriKey(file.uri))
      && file.carts.some(cart => pathKey(vscode.Uri.parse(cart).fsPath, process.platform) !== own));
    if (shared.length > 0) {
      const change = vscode.l10n.t('Change');
      const message = vscode.l10n.t('These files are also included by other carts: {0}. Change their calls too?', shared.map(file => fileName(file.uri)).join(separator));
      if (await vscode.window.showWarningMessage(message, { modal: true }, change) !== change) return false;
    }
    return true;
  }

  // A paste with no copy behind the line on the system clipboard does nothing, and tells the view so (Call 23).
  private async pasteFromClipboard(tab: 'sfx' | 'music', at: SoundTarget | undefined, replacing: boolean): Promise<void> {
    const clip = await this.deps.clipboard.current();
    if (clip === undefined) this.post({ type: 'clipboard', holds: null });
    else await this.paste(clip, tab, at, replacing, false);
  }

  // A paste changes no code but the literals of the sfx that its fix moves first (design 2.4, 2.7). A replace of sfx
  // names the songs and the calls that now play the new sfx, as the cart had them before (design 2.6).
  private async paste(clip: SoundClip, tab: 'sfx' | 'music', at: SoundTarget | undefined, replacing: boolean, fix: boolean): Promise<void> {
    const kinds: SlotCall[] = clip.kind === 'songs' ? ['sfx', 'music'] : ['sfx'];
    const refused = await this.edit(tab, replacing ? 'replace' : 'paste', async ({ memory }, answer) => {
      const code = codeOf(answer);
      const into = { memory, uri: this.key, code, at, fix };
      const result = replacing ? replace(clip, into) : paste(clip, into);
      if (result.kind === 'refused') return result.refusal;
      const { pasted } = result;
      const moved = pasted.moved;
      const edits = moved !== undefined && code !== undefined ? renumberCalls(code, moved.sfx, moved.patterns) : [];
      const note = noteOf(answer, edits, kinds);
      if (!replacing) return { next: pasted.memory, edits, renumbers: moved !== undefined, outcome: { kind: 'pasted', clip, pasted, code: note } };
      const overwritten = pasted.replaced !== undefined && 'sfx' in pasted.replaced ? new Set(pasted.replaced.sfx) : new Set<number>();
      const { uses, ...affected } = affectedBy(memory, overwritten, code);
      return { next: pasted.memory, edits, renumbers: false, uses, outcome: { kind: 'replaced', clip, pasted, affected, code: note } };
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
      return { next: clearSfx(memory, clearing), edits: [], renumbers: false, outcome: { kind: 'cleared', sfx: clearing, selected: sfx, code: noteOf(answer, [], ['sfx']) } };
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
      return { next, edits: [], renumbers: false, outcome: { kind: 'deletedSong', song: first, cleared, silenced, code: noteOf(answer, [], kinds) } };
    });
  }

  // Undo applies only while the documents are as the edit left them (Call 21): applyReplacements checks each against
  // the version it had right after the edit. Its result takes the place of the result of the operation, which the cart
  // no longer holds; one that VS Code does not apply leaves Undo as it was.
  private async undo(id: number): Promise<void> {
    const last = this.last;
    if (last?.id !== id) {
      this.post({ type: 'undoable', id: this.undoable() });
      return;
    }
    this.last = undefined;
    const undone = await applyReplacements(last.edit.inverse, last.edit.versions);
    if (undone === undefined || 'changed' in undone) {
      this.last = last;
      if (undone === undefined) this.refuse(last.tab, 'change', { kind: 'notApplied' });
      else this.post({ type: 'undoable', id: this.undoable() });
      return;
    }
    this.deps.notice.afterWrite();
    this.places.delete(last.id);
    this.show(wordResult(nextId(), { kind: 'undone', tab: last.tab }, resultStrings()));
    this.post({ type: 'undoable', id: this.undoable() });
  }

  private async showPlaces(id: number): Promise<void> {
    const places = this.places.get(id);
    if (places === undefined) return;
    const items = places.places.map(place => ({ label: vscode.l10n.t('{0}, line {1}', fileName(place.uri.toString()), place.range.start.line + 1), place }));
    const title = places.changed ? vscode.l10n.t('Places in code that changed') : vscode.l10n.t('Places in code that use these SFX');
    const picked = await vscode.window.showQuickPick(items, { title });
    if (picked === undefined) return;
    const document = await vscode.workspace.openTextDocument(picked.place.uri);
    // A place that the text no longer has, after another edit, is ignored.
    if (picked.place.range.start.line < document.lineCount) await showCode(document, picked.place.range);
  }

  // Copy to Another Cart…: the copy goes straight into the view of the cart that the person picks, beside this one,
  // without the system clipboard (design 2.8, Call 24).
  private async copyToCart(target: SoundTarget): Promise<void> {
    const clip = await this.clipOf(target);
    if (clip === undefined) return;
    const cart = await this.pickCart();
    if (cart === undefined) return;
    const key = cart.toString();
    // Browse… can pick this cart, whose operations wait for this one to end.
    if (key === this.key) return this.paste(clip, tabOf(clip), undefined, false, false);
    const tools = this.deps.panels.soundTools(key);
    const panel = this.deps.panels.panels(key).at(-1);
    // A view on screen has its webview, and sends no ready when it is shown again.
    if (tools !== undefined && panel?.visible) {
      panel.reveal();
      await tools.pasteClip(clip);
      return;
    }
    this.deps.panels.pasteWhenReady(key, clip);
    try {
      await openCart(cart, CART_VIEW);
    } catch (error) {
      // No view was shown to take the paste, even where a hidden panel of the cart is left.
      this.deps.panels.takePendingPaste(key);
      this.report(error);
      return;
    }
    // VS Code shows the view's panel when it opens one, and a paste left with no view would go to one opened later.
    if (this.deps.panels.panels(key).length === 0) this.deps.panels.takePendingPaste(key);
  }

  // The .p8 files of the workspace but this one, those viewed most recently first and the rest by path, then Browse….
  private async pickCart(): Promise<vscode.Uri | undefined> {
    const platform = process.platform;
    const own = pathKey(this.source.uri.fsPath, platform);
    const recent = this.deps.recent.list().map(file => pathKey(file, platform));
    const rank = (uri: vscode.Uri) => {
      const at = recent.indexOf(pathKey(uri.fsPath, platform));
      return at < 0 ? recent.length : at;
    };
    const carts = (await vscode.workspace.findFiles('**/*.p8'))
      .filter(uri => pathKey(uri.fsPath, platform) !== own)
      .sort((a, b) => rank(a) - rank(b) || (a.fsPath < b.fsPath ? -1 : a.fsPath > b.fsPath ? 1 : 0));
    const items: CartItem[] = carts.map(uri => {
      const folder = path.posix.dirname(vscode.workspace.asRelativePath(uri).replace(/\\/g, '/'));
      return { label: path.posix.basename(uri.path), ...(folder === '.' ? {} : { description: folder }), uri };
    });
    items.push({ label: vscode.l10n.t('Browse…') });
    const picked = await vscode.window.showQuickPick(items, { placeHolder: vscode.l10n.t('Select the cart to copy to') });
    if (picked === undefined || picked.uri !== undefined) return picked?.uri;
    const chosen = (await vscode.window.showOpenDialog({
      canSelectMany: false,
      defaultUri: vscode.Uri.joinPath(this.source.uri, '..'),
      filters: { [vscode.l10n.t('.p8')]: ['p8'] },
      openLabel: vscode.l10n.t('Copy to This Cart'),
    }))?.[0];
    // Only the text of a .p8 can take a paste; the filter does not stop a typed name.
    return chosen !== undefined && cartFormat(chosen.path) === 'p8' ? chosen : undefined;
  }
}
