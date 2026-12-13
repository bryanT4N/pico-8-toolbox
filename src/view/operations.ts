import * as path from 'path';
import * as vscode from 'vscode';
import type { Mapping } from '../art/fit';
import { cartFormat, firstUnreadable, SOUND_SECTIONS } from '../cart/cart';
import type { DataSection } from '../cart/cart';
import { readP8, startsSection } from '../cart/p8';
import type { Action, EditRefusal } from '../cart/refusal';
import type { TextReplace } from '../cart/write';
import type { CodeEdit } from '../code/codeEdit';
import { pathKey } from '../code/includes';
import { lsCartCode, lsPresent, PICO8_LS, showingWait } from '../code/ls';
import type { CartCode, Incomplete, LsRange } from '../code/ls';
import { currentPalette } from '../code/palette';
import type { CodePalette } from '../code/palette';
import { currentTransparency } from '../code/transparency';
import type { CodeTransparency } from '../code/transparency';
import { showCode } from './cartView';
import type { CartSource, CartViewDeps } from './cartView';
import type { CodePalettes } from './codePalettes';
import { applyReplacements, stillApplied } from './edits';
import type { AppliedEdit } from './edits';
import { samePreset, withPreset } from './presets';
import type { Preset } from './presets';
import type { EditTab, HostMessage, OperationResult, ResultTab } from './protocol';
import { fileName, wordEditRefusal, wordNotGenerated, wordPresetResult, wordResult } from './results';
import type { CodeNote } from './results';
import { resultStrings } from './strings';

// Every operation of every view has an id of its own, so that a view never takes the id of another view's result, as
// the clipboard's id, for one of its own.
let lastId = 0;
export function nextId(): number {
  return ++lastId;
}

// Only the text of a .p8 open as a document takes an edit; a .p8.png is read-only.
export const writable = (source: CartSource) => source.format === 'p8' && source.document !== undefined;

// The latest reading of the palette that the source's code sets, undefined before the first. Only the code of a source
// that can be written is read: a .p8.png has no reading (m5 palette Call 9).
export const paletteReading = (source: CartSource, codePalettes: CodePalettes): CodePalette | undefined =>
  (writable(source) ? codePalettes.last(source.uri) : undefined);

// The cart's current palette: the one tried, else what its code sets, else the standard one (m5 palette Call 1).
export const sourcePalette = (source: CartSource, deps: CartViewDeps): readonly number[] =>
  currentPalette(deps.palette.get(source.uri), paletteReading(source, deps.codePalettes));

// The latest reading of the transparent colours that the source's code sets, read as its palette is (m6 Call 2).
export const transparencyReading = (source: CartSource, codePalettes: CodePalettes): CodeTransparency | undefined =>
  (writable(source) ? codePalettes.lastTransparency(source.uri) : undefined);

// The cart's current transparent colours: those tried, else those that its code sets, else the default (m6 Call 4).
export const sourceTransparency = (source: CartSource, deps: CartViewDeps): boolean[] =>
  currentTransparency(deps.transparency.get(source.uri), transparencyReading(source, deps.codePalettes));

// How the colours of an image take entries in the cart: by the method kept for every cart, under the entries set by
// hand in this one (m6 brief 9).
export const sourceMapping = (source: CartSource, deps: CartViewDeps): Mapping =>
  ({ matching: deps.matching.get(), picks: new Map(deps.picks.get(source.uri)) });

const lsRange = ({ start, end }: LsRange) => new vscode.Range(start.line, start.character, end.line, end.character);
// PICO-8-LS writes a uri as vscode.Uri.toString() does; reading it back the same way makes it compare with a document's.
const uriKey = (uri: string) => vscode.Uri.parse(uri).toString();

// The answer of PICO-8-LS for the text open now. none: no answer, as without PICO-8-LS, absent where VS Code does not
// give the extension; stale: the file whose text it has not read yet.
export type CodeAnswer = { kind: 'read'; code: CartCode } | { kind: 'none'; note: 'absent' | 'unread' } | { kind: 'stale'; file: string };
export type FreshAnswer = Exclude<CodeAnswer, { kind: 'stale' }>;

export const codeOf = (answer: FreshAnswer) => (answer.kind === 'read' ? answer.code : undefined);

// What the result of an operation that read the code says about it (design 5, m4 Call 19): the literals rewritten, the
// count of calls that unnumbered finds, whose arguments have no value and so may reach what the operation changed, and
// whether PICO-8-LS read the code in part.
export function codeNote(answer: FreshAnswer, edits: CodeEdit[], unnumbered: (code: CartCode) => number): CodeNote {
  if (answer.kind === 'none') return { kind: answer.note };
  return { kind: 'checked', edits, unnumbered: unnumbered(answer.code), partial: !answer.code.complete };
}

// Places in code as a question names them: the file and the line where each starts, counted from 1, in one list.
export function placeList(places: readonly { file: string; range: LsRange }[]): string {
  return places.map(place => vscode.l10n.t('{0}, line {1}', fileName(place.file), place.range.start.line + 1)).join(resultStrings().listSeparator);
}

// The question before a clear of what is still in use, with the uses in its detail; true: the person chose Clear.
export async function askClear(message: string, detail: readonly string[]): Promise<boolean> {
  const clear = vscode.l10n.t('Clear');
  return await vscode.window.showWarningMessage(message, { modal: true, detail: detail.join(' · ') }, clear) === clear;
}

const RETRY_MS = 100;
const STALE_AFTER_MS = 1000;
export const MAX_RESTARTS = 3;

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

// What an operation that writes found to do. next: the new memory. edits: the literal numbers in code that it rewrites,
// arguments of calls or items of a table or of a split given to pal (m5 palette Call 17). renumbers: the edit is made
// by what PICO-8-LS read of the code, as a move's literals and a write of the palette are, so that the questions about
// code come before it. result: its words, under the id of its result. uses: the plan's own list of places in code, with
// its title, as the calls that play what a replace of sfx overwrote or those whose rectangle a move of sprites did not
// move as a whole, which Show Places lists before the places that changed (m4 move Call 8).
export interface Plan {
  next: Uint8Array; edits: CodeEdit[]; renumbers: boolean;
  result(id: number): OperationResult;
  uses?: { title: string; places: { file: string; range: LsRange }[] };
}

// One edit of a family of tools: the tab where its refusals show and what was asked, the sections that it reads and
// writes, the writer of those sections, the plan with its own questions, and the family's words for its own refusals.
export interface EditSpec<R> {
  tab: EditTab; action: Action; sections: readonly DataSection[];
  write(text: string, next: Uint8Array): TextReplace[] | EditRefusal;
  plan(cart: { text: string; memory: Uint8Array }, answer: FreshAnswer): Promise<Plan | { refusal: R } | undefined>;
  refused(id: number, refusal: R): OperationResult;
}

// A list of places in code of a result, for Show Places, in the text after the operation, with its title.
interface PlaceList { title: string; places: { uri: vscode.Uri; range: vscode.Range }[] }

// An item of Show Places: a place, or the separator that titles a list.
interface PlaceItem extends vscode.QuickPickItem { place?: PlaceList['places'][number] }

// Where a place of the plan stands after the edit (m4 move Call 8, m5 palette Call 18). Each end of the place is mapped
// through the edits of its file that end at or before it, whose texts hold no line break: the lines that their ranges
// remove move it up, and where the last of them ends on its own line, it lands on the line where that edit's range
// starts, as far after the edit's new text as it stood after the range. That start is mapped in the same way, so that
// the edits before it on its line move it along as well.
function afterEdits(file: string, range: LsRange, edits: readonly CodeEdit[]): vscode.Range {
  const own = edits.filter(edit => uriKey(edit.file) === uriKey(file));
  const placed = (at: LsRange['start']): LsRange['start'] => {
    const before = own.filter(({ range: { end } }) => end.line < at.line || (end.line === at.line && end.character <= at.character));
    const last = before.filter(edit => edit.range.end.line === at.line).sort((a, b) => a.range.end.character - b.range.end.character).at(-1);
    if (last === undefined) {
      const removed = before.reduce((lines, { range: { start, end } }) => lines + end.line - start.line, 0);
      return { line: at.line - removed, character: at.character };
    }
    const start = placed(last.range.start);
    return { line: start.line, character: start.character + last.text.length + at.character - last.range.end.character };
  };
  const start = placed(range.start), end = placed(range.end);
  return new vscode.Range(start.line, start.character, end.line, end.character);
}

// The refusal of the first edit of code whose range runs from a line of a .p8 across a later line that starts a section,
// which the edit would replace, named by the line where the range starts; none where no edit does (m5 palette Call 18).
// The lines are those of the documents that the edit goes to, as it finds them.
function sectionInRange(edits: readonly CodeEdit[], documentOf: (file: string) => vscode.TextDocument): EditRefusal | undefined {
  for (const { file, range: { start, end } } of edits) {
    const document = documentOf(file);
    if (cartFormat(document.uri.path) !== 'p8') continue;
    for (let line = start.line + 1; line <= end.line; line++) {
      if (startsSection(document.lineAt(line).text)) return { kind: 'sectionInRange', file, line: start.line + 1 };
    }
  }
  return undefined;
}

interface CartItem extends vscode.QuickPickItem { uri?: vscode.Uri }

// The last change that Undo can undo, with the id of its result: an edit of the cart, with the tab of its result; a
// change of a palette preset, with its slot and what the slot held before and after it (m6 Call 16); or Generate of the
// Text page, with the edit that put the #include line into the cart, whose inverse is empty where it made none and whose
// versions then hold the cart's at Generate, and its generated file (m7 Call 10).
type LastChange =
  | { kind: 'edit'; id: number; tab: ResultTab; edit: AppliedEdit }
  | { kind: 'preset'; id: number; slot: number; before: Preset; after: Preset }
  | { kind: 'generate'; id: number; edit: AppliedEdit; file: GeneratedFile };

// The generated file of a Generate, for its Undo (m7 Call 10). name: its name; byHand: whether it is there and the
// developer wrote it, which Generate never writes over or deletes; putBack: puts it back as it was before Generate.
export interface GeneratedFile { name: string; byHand: () => Promise<boolean>; putBack: () => Promise<void> }

// What the operations of every tab of one cart view share (m4 Call 21): each reads the cart's text when its message
// arrives (Call 17), and one that writes makes one WorkspaceEdit of the rows that change and of the arguments of calls
// in code that it rewrites, or of the lines of code that it restores (m7 Call 14), which its result can undo (design 6).
// The operations run one at a time, so that each reads what the one before wrote, and Undo undoes the last edit,
// whichever tab its operation came from, or the last change of a palette preset, whichever came later (m6 Call 16), or
// the last Generate of the Text page (m7 Call 10).
export class Operations implements vscode.Disposable {
  private readonly key: string;
  private queue: Promise<unknown> = Promise.resolve();
  private last: LastChange | undefined;
  // The lists of places of each result that the view can still show, the last of each tab, by id.
  private readonly places = new Map<number, PlaceList[]>();
  private readonly latest = new Map<ResultTab, number>();
  private disposed = false;
  private readonly subscription: vscode.Disposable;

  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly post: (message: HostMessage) => void) {
    this.key = source.uri.toString();
    // The view posts undoable after each change of the cart; a code file of the edit can change without it.
    this.subscription = vscode.workspace.onDidChangeTextDocument(event => {
      const changed = event.document.uri.toString();
      if (changed !== this.key && this.last?.kind === 'edit' && this.last.edit.versions.has(changed)) this.post({ type: 'undoable', id: this.undoable() });
    });
  }

  // An operation that was waiting when its view closed stops before it asks anything or writes.
  get closed(): boolean {
    return this.disposed;
  }

  // An edit and Generate can be undone while the documents are as they left them, and a change of a preset while its
  // slot holds what the change stored, which a change of the slot in another view ends (m6 Call 16, m7 Call 10).
  undoable(): number | null {
    const last = this.last;
    if (last === undefined) return null;
    const holds = last.kind === 'preset' ? samePreset(this.deps.presets.get()[last.slot], last.after) : stillApplied(last.edit);
    return holds ? last.id : null;
  }

  dispose(): void {
    this.disposed = true;
    this.subscription.dispose();
  }

  // A failure that no operation expects, such as a file that cannot be read, is written to the PICO-8 Toolbox channel of
  // the Output panel.
  report(error: unknown): void {
    this.deps.log.error('An operation failed:', error);
  }

  // tab: where the failure of the operation shows, and action: what it was, a copy or a change of the cart.
  queued(run: () => Promise<void>, tab?: ResultTab, action: 'copy' | 'change' = 'change'): Promise<void> {
    const done = this.queue.then(run).then(undefined, error => {
      this.report(error);
      if (tab !== undefined && !this.closed) this.refuse(tab, action, { kind: 'unexpected' });
    });
    this.queue = done;
    return done;
  }

  // A message that writes names what it acts on as the view showed it at version. When its turn comes, an edit since,
  // such as that of an earlier move sent before the view showed it, has moved what it names, and the message does
  // nothing, with no result; an operation that ended without an edit leaves the version, and the next message acts.
  written(version: number | undefined, tab: ResultTab | undefined, run: () => Promise<void>): Promise<void> {
    return this.queued(async () => {
      if (version !== undefined && this.source.document?.version === version) await run();
    }, tab);
  }

  // Posts a result, which takes the place of the one before on its tab, and keeps its lists of places in code that hold a
  // place while the view can show it.
  show(result: OperationResult, places: readonly PlaceList[] = []): void {
    const before = this.latest.get(result.tab);
    if (before !== undefined) this.places.delete(before);
    this.latest.set(result.tab, result.id);
    const lists = places.filter(list => list.places.length > 0);
    if (lists.length > 0) this.places.set(result.id, lists);
    this.post({ type: 'result', result });
  }

  // The tab whose last result has this id, where an operation started from a button of that result shows its failure.
  resultTab(id: number): ResultTab | undefined {
    return [...this.latest].find(([, latest]) => latest === id)?.[0];
  }

  refuse(tab: ResultTab, action: Action, refusal: EditRefusal): number {
    const id = nextId();
    this.show(wordEditRefusal(id, tab, action, refusal, resultStrings()));
    return id;
  }

  // One operation that writes (Calls 17–21): the text as it is now, whose sections that the edit reads must be readable,
  // an answer of PICO-8-LS for that text, the plan with its own questions, the questions about code, and one edit of the
  // rows that change and of the literals in code that it rewrites. The code files of the edit are opened before the
  // last check, so that the ranges are made for the text of each open document and nothing awaits between that check
  // and the edit, where an edit of code that would replace a line that starts a section is refused (m5 palette Call 18).
  // A change of any of them while the operation waits starts it again, as the ranges would point at other text, up to
  // MAX_RESTARTS times; a text that keeps changing past them is refused, so that the operation neither asks its
  // questions for ever nor holds up the view's other operations.
  async edit<R>(spec: EditSpec<R>): Promise<{ id: number; refusal: R | EditRefusal } | undefined> {
    const { tab, action } = spec;
    const document = this.source.document;
    if (document === undefined) return undefined;
    const cart = document.uri.toString();
    const refused = (asked: Action, refusal: EditRefusal) => ({ id: this.refuse(tab, asked, refusal), refusal });
    let restarts = 0;
    // undefined: start again; else the refusal past the last restart.
    const changedMeanwhile = (file: string) => (restarts++ < MAX_RESTARTS ? undefined : refused('change', { kind: 'changedMeanwhile', file }));
    for (;;) {
      const text = document.getText(), version = document.version;
      const read = readP8(text);
      if (read.kind !== 'cart') return undefined;
      // The first section that cannot be read names the refusal; no spec reads the label.
      const unreadable = firstUnreadable(read.cart, spec.sections);
      if (unreadable !== undefined) {
        return refused(action, SOUND_SECTIONS.includes(unreadable.section) ? { kind: 'soundUnreadable' } : { kind: 'graphicsUnreadable' });
      }
      const answer = await askCode(this.source.uri);
      if (this.closed) return undefined;
      if (answer.kind === 'stale') return refused(action, { kind: 'staleCode', file: answer.file });
      const planned = await spec.plan({ text, memory: read.cart.memory }, answer);
      if (planned === undefined || this.closed) return undefined;
      if ('refusal' in planned) {
        const id = nextId();
        this.show(spec.refused(id, planned.refusal));
        return { id, refusal: planned.refusal };
      }
      if (planned.renumbers && answer.kind === 'read' && !await this.confirmCode(answer.code, planned.edits)) return undefined;
      const write = spec.write(text, planned.next);
      if (!Array.isArray(write)) return refused('change', write);
      // A file that PICO-8-LS read open and that closed while the questions waited would open again at a new version,
      // which could equal the one it read, so the answer is checked before the files open as well as after.
      const before = answer.kind === 'read' ? staleFile(answer.code) : undefined;
      if (before !== undefined) {
        const gaveUp = changedMeanwhile(before);
        if (gaveUp !== undefined) return gaveUp;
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
          return refused('change', { kind: 'fileUnavailable', file });
        }
      }

      // From here to the edit nothing awaits.
      if (this.closed) return undefined;
      const after = answer.kind === 'read' ? staleFile(answer.code) : undefined;
      if (after !== undefined) {
        const gaveUp = changedMeanwhile(after);
        if (gaveUp !== undefined) return gaveUp;
        continue;
      }
      const documentOf = (file: string) => opened.get(uriKey(file)) ?? document;
      const across = sectionInRange(planned.edits, documentOf);
      if (across !== undefined) return refused('change', across);
      const uriOf = (file: string) => documentOf(file).uri;
      // The cart is expected at the version read at the start, so that a change while the operation waited shows here.
      const expected = new Map([[cart, version], ...[...opened.values()].map((open): [string, number] => [open.uri.toString(), open.version])]);
      const id = nextId();
      const replacements = [
        ...write.map(edit => ({ uri: document.uri, range: new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end)), text: edit.text })),
        ...planned.edits.map(edit => ({ uri: uriOf(edit.file), range: lsRange(edit.range), text: edit.text })),
      ];
      // An operation that writes nothing, as a paste of sfx that the cart already holds, leaves nothing to undo, and the
      // view selects what it names at once, since no show of an edit will follow.
      const words = planned.result(id);
      const result = replacements.length > 0 ? words : { ...words, undo: false };
      let changed: PlaceList['places'] = [];
      // With nothing to write, the result still describes the text that the operation read.
      if (replacements.length === 0 && document.version !== version) {
        const gaveUp = changedMeanwhile(cart);
        if (gaveUp !== undefined) return gaveUp;
        continue;
      }
      if (replacements.length > 0) {
        const applied = await applyReplacements(replacements, expected);
        if (applied !== undefined && 'changed' in applied) {
          const gaveUp = changedMeanwhile(applied.changed);
          if (gaveUp !== undefined) return gaveUp;
          continue;
        }
        // As for a file that cannot be written; the result says so, and Undo keeps the edit before.
        if (applied === undefined) return refused('change', { kind: 'notApplied' });
        // Undo's result shows where this one does, as a song pasted on the SFX tab shows on Music.
        this.last = { kind: 'edit', id, tab: result.tab, edit: applied };
        changed = applied.inverse.slice(write.length).map(({ uri, range }) => ({ uri, range }));
        this.deps.notice.afterWrite();
      }
      // Show Places lists the places in code that the plan names, each where it stands after the edit, then the places
      // that the edit changed (m4 move Call 8).
      const { uses } = planned;
      const own = uses === undefined ? []
        : [{ title: uses.title, places: uses.places.map(({ file, range }) => ({ uri: vscode.Uri.parse(file), range: afterEdits(file, range, planned.edits) })) }];
      this.post({ type: 'undoable', id: this.undoable() });
      // The selection names what the cart holds at the version the edit gave it, or kept where it changed no row.
      this.show({ ...result, version: document.version }, [...own, { title: vscode.l10n.t('Places in code that changed'), places: changed }]);
      return undefined;
    }
  }

  // The questions of Call 20 before an edit made by what PICO-8-LS read of the code, as one that moves slots that literals
  // reach: first whether to go on where PICO-8-LS read the code in part, then whether to change files that other carts
  // include (design 5, 7.10).
  private async confirmCode(code: CartCode, edits: readonly CodeEdit[]): Promise<boolean> {
    const separator = resultStrings().listSeparator;
    const unread = code.incomplete.filter((entry): entry is Exclude<Incomplete, { kind: 'not-read' }> => entry.kind !== 'not-read');
    if (unread.length > 0) {
      const go = vscode.l10n.t('Continue');
      const message = vscode.l10n.t('PICO-8-LS could not read all of the code ({0}). Calls it could not read will not change. Continue?', placeList(unread));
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

  // Stores value in a slot of the presets, the current palette or null, as one change that Undo can undo, and says so on
  // the Sprites tab (m6 Calls 15 and 16). A value that the slot holds already changes nothing, which leaves nothing to
  // undo. A store that fails throws, as the store of any setting does, and leaves the presets and Undo as they were.
  async setPreset(slot: number, value: Preset): Promise<void> {
    if (this.closed) return;
    const presets = this.deps.presets.get(), before = presets[slot];
    const kind = value === null ? 'cleared' : before === null ? 'saved' : 'replaced';
    const changes = !samePreset(before, value);
    const id = nextId();
    if (changes) {
      await this.deps.presets.set(withPreset(presets, slot, value));
      this.last = { kind: 'preset', id, slot, before, after: value };
      this.post({ type: 'undoable', id: this.undoable() });
    }
    this.show(wordPresetResult(id, { kind, slot }, resultStrings(), changes));
  }

  // An edit of the cart's text that a tool works out from the text at version, as Restore Text Rewritten by PICO-8 of the
  // Text page (m7 Call 14): one WorkspaceEdit of the replacements, which Undo undoes as any edit. words gives its result
  // for its id and the count of the replacements, and the result lists the ranges they replaced as the places in code
  // that changed. With nothing to replace the result is that of the count 0; where VS Code does not apply the edit, or
  // the cart is no longer at version, it is the refusal of an edit.
  async replaceText(tab: ResultTab, version: number, replaces: readonly TextReplace[], words: (id: number, count: number) => OperationResult): Promise<void> {
    const document = this.source.document;
    if (document === undefined || this.closed) return;
    const id = nextId();
    if (replaces.length === 0) {
      this.show(words(id, 0));
      return;
    }
    const replacements = replaces.map(edit => ({ uri: document.uri, range: new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end)), text: edit.text }));
    const applied = await applyReplacements(replacements, new Map([[document.uri.toString(), version]]));
    if (applied === undefined || 'changed' in applied) {
      this.refuse(tab, 'change', applied === undefined ? { kind: 'notApplied' } : { kind: 'changedMeanwhile', file: applied.changed });
      return;
    }
    this.last = { kind: 'edit', id, tab, edit: applied };
    this.deps.notice.afterWrite();
    this.post({ type: 'undoable', id: this.undoable() });
    this.show(words(id, replaces.length), [{ title: vscode.l10n.t('Places in code that changed'), places: applied.inverse.map(({ uri, range }) => ({ uri, range })) }]);
  }

  // Generate of the Text page, whose result has the id, made the last change, which Undo can undo (m7 Call 10).
  generated(id: number, edit: AppliedEdit, file: GeneratedFile): void {
    this.last = { kind: 'generate', id, edit, file };
    this.post({ type: 'undoable', id: this.undoable() });
  }

  // Undo waits for the operations before it, and where an Undo of an edit or of Generate fails unexpectedly, says so
  // where the result of the operation showed; one of a preset that fails is written to the log, as its change is (m6
  // Call 16).
  undo(id: number): Promise<void> {
    const last = this.last;
    const tab = last?.id !== id ? undefined : last.kind === 'edit' ? last.tab : last.kind === 'generate' ? 'text' : undefined;
    return this.queued(() => this.undoLast(id), tab);
  }

  // Undo applies only while the documents are as the edit left them (Call 21): applyReplacements checks each against
  // the version it had right after the edit. Its result takes the place of the result of the operation, which the cart
  // no longer holds; one that VS Code does not apply leaves Undo as it was. An id other than the last change's undoes
  // nothing, whichever tab its operation came from.
  private async undoLast(id: number): Promise<void> {
    const last = this.last;
    if (last?.id !== id) {
      this.post({ type: 'undoable', id: this.undoable() });
      return;
    }
    if (last.kind === 'preset') {
      await this.undoPreset(last);
      return;
    }
    if (last.kind === 'generate') {
      await this.undoGenerate(last);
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

  // The Undo of a change of a preset puts back what its slot held, in the view of any cart, a .p8.png as well, since it
  // changes no cart, while the slot holds what the change stored (m6 Call 16).
  private async undoPreset(last: Extract<LastChange, { kind: 'preset' }>): Promise<void> {
    const presets = this.deps.presets.get();
    if (!samePreset(presets[last.slot], last.after)) {
      this.post({ type: 'undoable', id: this.undoable() });
      return;
    }
    await this.deps.presets.set(withPreset(presets, last.slot, last.before));
    this.last = undefined;
    this.show(wordResult(nextId(), { kind: 'undone', tab: 'sprites' }, resultStrings()));
    this.post({ type: 'undoable', id: this.undoable() });
  }

  // The Undo of Generate applies the inverse of its edit of the cart, where it made one, while the cart is as Generate
  // left it, then puts the generated file back as it was before Generate, and its result shows on the Text tab (m7
  // Call 10). An inverse that VS Code does not apply leaves Undo as it was. So does a file of the generated file's name
  // that the developer wrote after Generate, which is read before anything changes: Undo leaves it and the cart and
  // shows the refusal of Generate, and undoes once the file is gone or generated again.
  private async undoGenerate(last: Extract<LastChange, { kind: 'generate' }>): Promise<void> {
    const stale = () => {
      if (stillApplied(last.edit)) return false;
      this.post({ type: 'undoable', id: this.undoable() });
      return true;
    };
    if (stale()) return;
    if (await last.file.byHand()) {
      this.show(wordNotGenerated(nextId(), last.file.name, resultStrings()));
      return;
    }
    // The cart may have changed while the file was read. Undo stays the last change until its edit is applied, so that a
    // show of the view meanwhile offers it as long as it can be undone.
    if (stale()) return;
    if (last.edit.inverse.length > 0) {
      const undone = await applyReplacements(last.edit.inverse, last.edit.versions);
      if (undone === undefined || 'changed' in undone) {
        if (undone === undefined) this.refuse('text', 'change', { kind: 'notApplied' });
        else this.post({ type: 'undoable', id: this.undoable() });
        return;
      }
      this.deps.notice.afterWrite();
    }
    this.last = undefined;
    await last.file.putBack();
    this.deps.text.refresh(this.source.uri);
    this.show(wordResult(nextId(), { kind: 'undone', tab: 'text' }, resultStrings()));
    this.post({ type: 'undoable', id: this.undoable() });
  }

  // One list shows as it is; two show in one quick pick, each under a separator with its title (m4 move Call 8).
  async showPlaces(id: number): Promise<void> {
    const lists = this.places.get(id);
    if (lists === undefined) return;
    const item = (place: PlaceList['places'][number]): PlaceItem =>
      ({ label: vscode.l10n.t('{0}, line {1}', fileName(place.uri.toString()), place.range.start.line + 1), place });
    const [only] = lists;
    const picked = lists.length === 1
      ? await vscode.window.showQuickPick(only.places.map(item), { title: only.title })
      : await vscode.window.showQuickPick(lists.flatMap((list): PlaceItem[] => [{ label: list.title, kind: vscode.QuickPickItemKind.Separator }, ...list.places.map(item)]),
        { title: vscode.l10n.t('Places in code') });
    if (picked?.place === undefined) return;
    const document = await vscode.workspace.openTextDocument(picked.place.uri);
    // A place that the text no longer has, after another edit, is ignored.
    if (picked.place.range.start.line < document.lineCount) await showCode(document, picked.place.range);
  }

  // The link of a result that says PICO-8-LS is missing opens its page among the extensions.
  async installLs(): Promise<void> {
    await vscode.commands.executeCommand('extension.open', PICO8_LS);
  }

  // The .p8 files of the workspace but this one, those viewed most recently first and the rest by path, then Browse….
  async pickCart(): Promise<vscode.Uri | undefined> {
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
