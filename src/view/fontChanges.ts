import * as path from 'path';
import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import type { EditRefusal } from '../cart/refusal';
import type { TextReplace } from '../cart/write';
import { includeEdit, includeRemoval, recordFile } from '../code/includes';
import { lineBreakOf, oneText, textIn } from '../text/fileTexts';
import type { FileTexts } from '../text/fileTexts';
import { formOf, inCode } from '../text/forms';
import { FONT_CODES, generatedName, readRecord, recordLine, withTexts } from '../text/generated';
import type { RecordFont, TextRecord } from '../text/generated';
import { isTextFile, keyOf } from './cartFiles';
import { applyReplacements, stillApplied } from './edits';
import type { AppliedEdit, Replacement } from './edits';
import type { FoundFont } from './fontStore';
import { isByHand, isThere, linesOf, textsAt, writeTexts } from './generatedFiles';
import type { GeneratedFiles, KeptFile, UsedText } from './generatedFiles';
import { textAt } from './textCarts';
import type { TextCarts } from './textCarts';
import type { CartTexts } from './textRestore';
import type { TextSources } from './textSources';

// What a change of a cart's fonts, or of the text files whose characters they hold, did. file: the path of the generated file;
// before and after: its record, undefined where the cart has no font. edit: of the cart's document, with nothing to invert where
// no line changed. include: what became of the #include line, whose number is counted from 1.
export interface FontChange {
  file: string;
  before: TextRecord | undefined;
  after: TextRecord | undefined;
  edit: AppliedEdit;
  include?: { kind: 'added'; line: number } | { kind: 'removed' };
}
// notFound: the file name of a font that is not found.
export type FontRefused = { refusal: EditRefusal } | { notFound: string };

// Another program wrote the file between its reading and its writing: the change starts again, as often as this.
const AGAIN = 'again';
const TRIES = 5;

const baseKey = (file: string) => keyOf(path.basename(file));
const lineOf = (record: TextRecord | undefined) => record && recordLine(record);
// The record with the mark that a person took its fonts away, and without it.
const removedOf = (record: TextRecord): TextRecord => ({ ...record, removed: true });
function unmarked(record: TextRecord | undefined): TextRecord | undefined {
  if (record === undefined) return undefined;
  const { removed, ...others } = record;
  return others;
}
// A text as it is without spaces at the ends of its lines and without blank lines at its end, which VS Code can take away as
// it saves.
const trimmed = (text: string) => text.replace(/[ \t]+$/gm, '').trimEnd();
// What the files held before a change where they held something, and else what they hold now.
const heldBefore = (texts: FileTexts, now: FileTexts): FileTexts =>
  ({ lua: texts.lua ?? now.lua, data: Array.from({ length: Math.max(texts.data.length, now.data.length) }, (_, k) => texts.data[k] ?? now.data[k]) });
const refused = (refusal: EditRefusal) => ({ refusal });
const changedMeanwhile = (file: string) => refused({ kind: 'changedMeanwhile', file });

// The keys of the names that the other carts of the cart's folder have as their own without a number. A numbered name among them
// is that cart's own and not this one's, as game-2.text.lua is the own file of game-2.p8 where that cart is there, and only
// then not of game.p8 (m7 review F2, Ruling 13). A folder that cannot be listed has none.
async function othersNames(cart: string): Promise<Set<string>> {
  const entries = await Promise.resolve(vscode.workspace.fs.readDirectory(vscode.Uri.file(path.dirname(cart)))).catch(() => []);
  const others = entries.filter(([name, type]) => (type & vscode.FileType.File) !== 0 && cartFormat(name) === 'p8' && keyOf(name) !== baseKey(cart));
  return new Set(others.map(([name]) => keyOf(generatedName(name))));
}

// Whether a generated file is the cart's own: it lies in the cart's folder, and its name is the cart's as newFile gives it, without
// a number, or with one where no other cart of the folder has that name without it. Any other that the cart's line names is
// another cart's, also where no other cart includes it now (m7 review F2, Ruling 13).
async function isOwnFile(cart: string, file: string): Promise<boolean> {
  const name = path.basename(cart), number = /-(\d+)\.text\.lua$/i.exec(file)?.[1];
  if (keyOf(path.dirname(file)) !== keyOf(path.dirname(cart))) return false;
  if (keyOf(generatedName(name)) === baseKey(file)) return true;
  return number !== undefined && keyOf(generatedName(name, Number(number))) === baseKey(file) && !(await othersNames(cart)).has(baseKey(file));
}

// The record of the file at from as the file at to names its fonts, where it lies in another folder: a font named by its path
// from the folder of from, or that lies there, by its path from that of to (m7 flow Call 3). A font named by its base name that
// does not lie there stays so, as it lies outside the project or is found by its id.
async function movedTo(record: TextRecord, from: string, to: string): Promise<TextRecord> {
  const folder = path.dirname(from), root = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(to))?.uri.fsPath;
  if (keyOf(folder) === keyOf(path.dirname(to))) return record;
  const fonts = await Promise.all(record.fonts.map(async font => {
    const file = path.join(folder, font.file), isNamed = font.file.includes('/') || await isThere(vscode.Uri.file(file));
    return isNamed ? { ...font, file: recordFile(to, file, process.platform, root) } : font;
  }));
  return { ...record, fonts };
}

// A file with the glyphs of these texts as they stand and another record, in the form in the code, so that it reads no data
// file of another cart; undefined where they cannot be read so.
function inCodeWith(texts: FileTexts, old: string, line: string): FileTexts | undefined {
  const { lua = '' } = texts;
  if (formOf(lua) !== 'beside') return { lua: lua.replace(old, () => line), data: [] };
  const text = textIn(texts);
  return text && { lua: inCode(text).replace(old, () => line).replace(/\n/g, lineBreakOf(lua) ?? '\n'), data: [] };
}

// The changes that a person makes of the fonts of a cart and of its text files, and their way back (m7 flow Calls 5 and 10). The
// record of the generated file is the one place of both. The #include line comes after the files that it names, and they stay
// when it goes, so that no cart ever includes a file that is not there because of a change.
export class FontChanges {
  // What the undo of each change needs besides: what the files held before it, and the name on the #include line. Of a copy
  // whose line named the file of another cart, which its changes never touch (m7 review F2): was, that name, where the change
  // gave the copy a file of its own; isLineAlone, where the removal of its last font took out its line alone.
  private readonly earlier = new WeakMap<FontChange, { texts: FileTexts; name: string; was?: string; isLineAlone?: boolean }>();

  constructor(private readonly files: GeneratedFiles, private readonly sources: TextSources, private readonly carts: TextCarts, private readonly texts: CartTexts,
    private readonly log: Pick<vscode.LogOutputChannel, 'error'>) {}

  // The font takes the place of the cart's font at its path, as where that entry holds another font, or of one of its file name
  // that is not found, with its code, default and restriction, else the lowest code that is free (m7 flow Call 10).
  add(document: vscode.TextDocument, font: vscode.Uri, { id }: FoundFont): Promise<FontChange | FontRefused | undefined> {
    return this.make(document, async (record, file) => {
      const root = vscode.workspace.getWorkspaceFolder(file)?.uri.fsPath;
      const entry = { file: recordFile(file.fsPath, font.fsPath, process.platform, root), id };
      if (record === undefined) {
        // The text files are the cart's and not the fonts', so those of the fonts that a person took away stay for the next first font.
        const left = readRecord(await textAt(file) ?? '')?.record.texts;
        return withTexts({ fonts: [{ code: 1, ...entry }], default: 1 }, left ?? []);
      }
      // The ids of the fonts as they are now: the author may have redrawn one since.
      const { found, record: now } = await this.files.found(file, record, true);
      if (now.fonts.some(own => own.id === id)) return record;
      const key = keyOf(font.fsPath), folder = path.dirname(file.fsPath);
      const replaced = record.fonts.find(own => keyOf(path.join(folder, own.file)) === key)
        ?? record.fonts.find((own, k) => found[k] === undefined && baseKey(own.file) === baseKey(font.fsPath));
      if (replaced !== undefined) return { ...record, fonts: record.fonts.map(own => (own === replaced ? { ...own, ...entry } : own)) };
      const code = FONT_CODES.find(free => !record.fonts.some(own => own.code === free));
      return code === undefined ? record : { ...record, fonts: [...record.fonts, { code, ...entry }] };
    });
  }

  // A file takes the place of one of its name that is not found, as where it was moved. A generated file is passed over, as it would
  // hold what it is made of.
  addTexts(document: vscode.TextDocument, files: readonly vscode.Uri[]): Promise<FontChange | FontRefused | undefined> {
    const added = files.map(({ fsPath }) => fsPath).filter(file => !isTextFile(file)), names = new Set(added.map(baseKey));
    return this.make(document, async (record, { fsPath }) => {
      if (record === undefined) return undefined;
      const { texts = [] } = record, there = await this.sources.read(fsPath, texts);
      const stay = texts.filter((name, k) => there[k].fault !== 'notFound' || !names.has(baseKey(name)));
      return withTexts(record, [...stay, ...await this.sources.namesFor(fsPath, added)]);
    });
  }

  change(document: vscode.TextDocument, next: (record: TextRecord) => TextRecord | undefined): Promise<FontChange | FontRefused | undefined> {
    return this.make(document, async record => record && next(record));
  }

  // Once the last font of the cart went, its file stays with the record that it had, marked where no cart includes it. A line
  // taken out alone comes back whatever the file holds that it names.
  holds(change: FontChange): boolean {
    const { file, before, after, edit } = change, line = this.files.find(keyOf(file))?.line;
    return stillApplied(edit) && (this.earlier.get(change)?.isLineAlone === true || line === lineOf(after)
      || (after === undefined && before !== undefined && [lineOf(before), lineOf(removedOf(before))].includes(line)));
  }

  private async retried<T>(run: () => Promise<T | typeof AGAIN>): Promise<T> {
    for (let tries = 0; tries < TRIES; tries++) {
      const made = await run();
      if (made !== AGAIN) return made;
    }
    throw new Error('Another program keeps writing the generated file.');
  }

  // next: the record after the change from the one before, each undefined without a font. A first font takes up the record of its
  // file where the cart lost the line by another route, as a deletion by hand, a merge or a mark that was let go, and puts the
  // line back with that record and the font added: else the codes, the default and the restrictions of that record would be gone
  // (m7 flow Ruling 78). The removal of the last font marks the record of a file that no cart includes then, as does the Undo of
  // a first font that made its file, and a first font starts anew at a marked record, as at one of a font that is not found
  // (Ruling 82). A change of the fonts of a cart that uses the file takes the mark away. A copy whose line names the file of
  // another cart gets a file of its own (copied).
  private make(document: vscode.TextDocument, next: (record: TextRecord | undefined, file: vscode.Uri) => Promise<TextRecord | undefined>):
    Promise<FontChange | FontRefused | undefined> {
    return this.retried(async () => {
      const used = await this.files.usedBy(document.uri, document.getText());
      if (used !== undefined && !await isOwnFile(document.uri.fsPath, used.file)) return this.copied(document, used, next);
      const file = used?.file ?? await this.newFile(document.uri);
      const uri = vscode.Uri.file(file), texts = await textsAt(uri), name = used?.name ?? path.basename(file);
      const left = used === undefined ? await this.leftIn(file, texts.lua) : undefined;
      const before = used ? unmarked(await this.files.recordOf(file, texts.lua)) : left, after = await next(before, uri);
      if (lineOf(before) === lineOf(after) && left === undefined) return undefined;
      const kept = this.files.at(file);
      const made = after === undefined ? await this.removed(document, kept, name)
        : await this.orBack(kept, texts, () => this.written(document, kept, texts, before, after, used === undefined ? name : undefined));
      if (made === AGAIN || !('edit' in made)) return made;
      const change: FontChange = { file, before, after, ...made };
      this.earlier.set(change, { texts, name });
      await this.files.remember(file, (change.after ?? before)!, true);
      if (after === undefined) await this.marked(kept, keyOf(document.uri.fsPath));
      return change;
    });
  }

  // A change of the fonts of a copy whose line names the file of another cart gives the copy a file of its own first, so that
  // the look of the other cart stays as it is (m7 review F2): the next free name of newFile, with the record of the file that it
  // named and the change, then that name on every line that named the other file, in one edit. The other file is not touched.
  // The removal of the last font takes the lines out alone, and marks nothing in that file.
  private async copied(document: vscode.TextDocument, used: UsedText, next: (record: TextRecord | undefined, file: vscode.Uri) => Promise<TextRecord | undefined>):
    Promise<FontChange | FontRefused | undefined | typeof AGAIN> {
    const held = await textsAt(vscode.Uri.file(used.file)), named = unmarked(await this.files.recordOf(used.file, held.lua));
    const file = await this.newFile(document.uri), uri = vscode.Uri.file(file), texts = await textsAt(uri);
    const before = named && await movedTo(await this.files.withTextsOf(named, used.file, file), used.file, file), after = await next(before, uri);
    if (lineOf(before) === lineOf(after)) return undefined;
    if (after === undefined) {
      const made = await this.removed(document, this.files.at(used.file), used.name);
      if (!('edit' in made)) return made;
      const change: FontChange = { file: used.file, before: named, after, ...made };
      this.earlier.set(change, { texts: held, name: used.name, isLineAlone: true });
      return change;
    }
    const kept = this.files.at(file), name = path.basename(file);
    const made = await this.orBack(kept, texts, () => this.written(document, kept, texts, before, after, name, { ...used, held }));
    if (made === AGAIN || !('edit' in made)) return made;
    const change: FontChange = { file, before, ...made };
    this.earlier.set(change, { texts, name, was: used.name });
    await this.files.remember(file, made.after!, true);
    return change;
  }

  // The record of a generated file whose cart has lost the line, unless a person took its fonts away or one of them is not found.
  private async leftIn(file: string, lua: string | undefined): Promise<TextRecord | undefined> {
    const record = readRecord(lua ?? '')?.record;
    if (record === undefined || record.removed) return undefined;
    const { found } = await this.files.found(vscode.Uri.file(file), record, true);
    return found.every(font => font !== undefined) ? record : undefined;
  }

  // The mark of the removal of the last font, in the record of a file that no other cart includes. Where it cannot be written,
  // the next first font may take the fonts up again, which a person can remove again.
  private async marked(kept: KeptFile, own: string): Promise<void> {
    if (this.isIncluded(kept.uri.fsPath, own)) return;
    try {
      const there = await textsAt(kept.uri), read = readRecord(there.lua ?? '');
      if (read === undefined || read.record.removed) return;
      const line = recordLine(removedOf(read.record));
      await this.files.put(kept, there, { ...there, lua: there.lua!.replace(read.line, () => line) }, line);
    } catch (error) {
      this.log.error(`The removal of the fonts of ${kept.uri.fsPath} could not be marked in it:`, error);
    }
  }

  // The file of a cart's first font: beside the cart and of its name, with a number where the developer wrote the file of that
  // name or another cart includes it (m7 flow Call 5). A number that gives the name of another cart of the folder is passed
  // over, as the file would be that cart's (m7 review F2, Ruling 13).
  private async newFile(cart: vscode.Uri): Promise<string> {
    const own = keyOf(cart.fsPath), others = await othersNames(cart.fsPath);
    for (let number = 1; ; number++) {
      const file = path.join(path.dirname(cart.fsPath), generatedName(path.basename(cart.fsPath), number === 1 ? undefined : number));
      // One that cannot be read may be the developer's.
      const isFree = await textAt(vscode.Uri.file(file)).then(lua => lua === undefined || (!isByHand(lua) && !this.isIncluded(file, own)), () => false);
      if (isFree && (number === 1 || !others.has(baseKey(file)))) return file;
    }
  }

  private isIncluded(file: string, but?: string): boolean {
    const { onDisk, edited } = this.carts.including(file);
    return [...onDisk, ...edited].some(cart => cart !== but);
  }

  // The files become what they were where a change of them fails or is refused.
  private async orBack<T>(kept: KeptFile, texts: FileTexts, run: () => Promise<T>): Promise<T> {
    const before = { ...kept };
    const back = async () => {
      await writeTexts(kept.uri, await textsAt(kept.uri), texts);
      Object.assign(kept, before);
    };
    let made: T;
    try {
      made = await run();
    } catch (error) {
      await back().then(undefined, () => undefined);
      throw error;
    }
    if (made instanceof Object && ('refusal' in made || 'notFound' in made)) await back();
    return made;
  }

  // The files for the record after the change, then the line, where name is that of a new file: a line put in, or for a copy,
  // that name on every line that named the file of another cart, from, whose texts are held (m7 review F2).
  private async written(document: vscode.TextDocument, kept: KeptFile, there: FileTexts, before: TextRecord | undefined, after: TextRecord,
    name: string | undefined, from?: UsedText & { held: FileTexts }): Promise<Pick<FontChange, 'after' | 'edit' | 'include'> | FontRefused | typeof AGAIN> {
    const record = await this.put(document, kept, there, before, after, from?.held);
    if (record === AGAIN || 'notFound' in record) return record;
    const versions = new Map([[document.uri.toString(), document.version]]), text = document.getText();
    if (name === undefined) return { after: record, edit: { inverse: [], versions } };
    if (from !== undefined) {
      const lines = linesOf(document.uri, text, from.file);
      if (lines.length === 0) return changedMeanwhile(document.uri.toString());
      const edit = await this.edit(document, replacing(document, lines.map(line => includeEdit(text, name, line))), versions, name, true, from.name);
      return 'refusal' in edit ? edit : { after: record, edit };
    }
    const added = includeEdit(text, name), edit = await this.edit(document, replacing(document, [added]), versions, name, true);
    return 'refusal' in edit ? edit : { after: record, edit, include: { kind: 'added', line: added.line + 1 } };
  }

  // Gives the record as it was written. held: the texts whose glyphs stay where the change leaves a font that is not found, those
  // of the file that a copy named where the change gives it a file of its own (m7 review F2).
  private async put(document: vscode.TextDocument, kept: KeptFile, there: FileTexts, before: TextRecord | undefined, after: TextRecord,
    held = there): Promise<TextRecord | { notFound: string } | typeof AGAIN> {
    // The text of the document as it is now counts too, which may not include the file yet.
    const work = await this.files.work(kept, after, [...this.carts.usersOf(kept.key), await this.carts.look(document)], there, true, true);
    if ('missing' in work) {
      const old = readRecord(held.lua ?? '')?.line, line = recordLine(after);
      if (old === undefined || before === undefined || !await this.dropsMissing(kept, before, after)) return { notFound: work.missing[0] };
      const next = held === there ? { ...there, lua: there.lua!.replace(old, () => line) } : inCodeWith(held, old, line);
      if (next === undefined) return { notFound: work.missing[0] };
      return await this.files.put(kept, there, next, line) ? after : AGAIN;
    }
    if (!await this.files.put(kept, there, work.texts, work.content.line)) return AGAIN;
    const own = oneText(work.texts);
    kept.followed = { worked: own, own, replaced: [], logged: false };
    this.files.took(kept, work);
    return work.record;
  }

  // The glyphs of a font that is not found cannot be drawn again, so a change that leaves one is refused (m7 flow Call 10). But
  // where several are not found and the change takes one of them away or gives another its place, the record alone changes:
  // else none of them could ever go.
  private async dropsMissing(kept: KeptFile, before: TextRecord, after: TextRecord): Promise<boolean> {
    const { found } = await this.files.found(kept.uri, before, true);
    const stays = ({ code, file, id }: RecordFont) => after.fonts.some(own => own.code === code && own.file === file && own.id === id);
    return before.fonts.some((font, k) => found[k] === undefined && !stays(font));
  }

  // The last font goes: every line that includes the file. The files stay as they are (m7 flow Call 5): a PICO-8 that holds the
  // cart with unsaved changes runs it with its line and reads them at each run, and a cart that the tool does not know can include
  // them too. The next first font of a cart beside them writes over them.
  private async removed(document: vscode.TextDocument, kept: KeptFile, name: string): Promise<Pick<FontChange, 'edit' | 'include'> | FontRefused> {
    const text = document.getText(), removal = includeRemoval(text, linesOf(document.uri, text, kept.uri.fsPath));
    const edit = await this.edit(document, replacing(document, removal), new Map([[document.uri.toString(), document.version]]), name, false);
    return 'refusal' in edit ? edit : { edit, include: { kind: 'removed' } };
  }

  // change: as add or change gave it, not a copy. The files are again what they were before it where they held something, whatever
  // of that can be drawn now, so that no font needs to be found for it, and a file that the change made stays, for the reason that
  // the last font leaves its files (m7 flow Call 5). For the follow another program has put them there, so that it adds what was
  // typed since and leaves them else.
  async undo(document: vscode.TextDocument, change: FontChange): Promise<{ refusal: EditRefusal } | undefined> {
    const { file, before, edit, include } = change, { texts, name, was, isLineAlone } = this.earlier.get(change)!;
    if (isLineAlone) {
      // The line of a copy names the file of the other cart again, which its removal did not touch (m7 review F2).
      const undone = await this.edit(document, edit.inverse, edit.versions, name, true);
      return 'refusal' in undone ? undone : undefined;
    }
    const kept = this.files.at(file), there = await textsAt(kept.uri), read = readRecord(there.lua ?? '');
    if (read !== undefined) kept.line = recordLine(read.record);
    if (isByHand(there.lua) || !this.holds(change)) return changedMeanwhile(document.uri.toString());
    if (was !== undefined) {
      // The line of a copy names the file of the other cart again, which the change did not touch, and its own file stays, as that
      // of a first font does (m7 review F2).
      const undone = await this.edit(document, edit.inverse, edit.versions, was, true, name);
      if ('refusal' in undone) return undone;
      await this.leftMarked(kept, texts, document.uri);
      return undefined;
    }
    // The line of the last font comes back after the files, that of a first one goes before them.
    const line = async (on: boolean) => {
      const undone = include && await this.edit(document, edit.inverse, edit.versions, name, on);
      return undone && 'refusal' in undone ? undone : undefined;
    };
    const isFirst = include?.kind === 'added', refusal = isFirst ? await line(false) : undefined;
    if (refusal !== undefined) return refusal;
    if (before !== undefined) {
      // A first font that took up the record of its file takes back its line and its font alone (m7 flow Ruling 78).
      return this.orBack(kept, there, async () => {
        await writeTexts(kept.uri, there, heldBefore(texts, there));
        const back = isFirst ? undefined : await line(true);
        if (back !== undefined) return back;
        Object.assign(kept, { followed: undefined, line: lineOf(before) });
        await this.files.remember(file, before, true);
        return undefined;
      });
    }
    if (include === undefined) {
      // The cart had the line before, and the file was not there or had no record. A file that stayed would keep the font for the
      // cart, so it goes as it came, and so does what is remembered of it, from which it would be made again.
      await writeTexts(kept.uri, there, texts);
      this.files.forget(kept);
      await this.files.forgetRecord(file);
    } else await this.leftMarked(kept, texts, document.uri);
    return undefined;
  }

  // A file that a change made, or wrote over, as the change is taken back. What is remembered of it stays, as a PICO-8 that has
  // loaded the cart with the line can still save it elsewhere. A copy of the cart that has come to use the file meanwhile keeps
  // it as it is. Else it holds again what it held before the change, if anything, and the fonts that it holds then were taken
  // away by the person, which its record marks, so that the next first font starts anew (m7 flow Ruling 82).
  private async leftMarked(kept: KeptFile, texts: FileTexts, cart: vscode.Uri): Promise<void> {
    if (this.isIncluded(kept.uri.fsPath, keyOf(cart.fsPath))) return;
    const now = await textsAt(kept.uri), left = heldBefore(texts, now), read = readRecord(left.lua ?? '');
    const line = read && recordLine(removedOf(read.record));
    await writeTexts(kept.uri, now, read === undefined ? left : { ...left, lua: left.lua!.replace(read.line, () => line!) });
  }

  // Edits the document and saves it where it had no unsaved changes, so that PICO-8 sees the line (m7 flow Call 5). The line is
  // told before that, to be held against a PICO-8 that has the cart without the change (Call 9): another window looks at the
  // saved cart at once. was: the name that the line had, where the edit renames it (m7 review F2), told with the strings of the
  // cart's code as a PICO-8 that has the cart runs it, as far as that is known: on the disk, else in the document (Ruling 14).
  private async edit(document: vscode.TextDocument, replacements: readonly Replacement[], versions: ReadonlyMap<string, number>, name: string, on: boolean,
    was?: string): Promise<AppliedEdit | { refusal: EditRefusal }> {
    const strings = was === undefined ? undefined
      : this.carts.find(document.uri)?.onDisk?.code.strings ?? (await this.carts.look(document)).states[0].code.strings;
    const isSaved = !document.isDirty, applied = await applyReplacements(replacements, versions);
    if (applied === undefined) return refused({ kind: 'notApplied' });
    if ('changed' in applied) return changedMeanwhile(applied.changed);
    await this.texts.included(document.uri, name, on, was, strings)
      .then(undefined, error => this.log.error(`The line of ${name} in ${document.uri.fsPath} was not told:`, error));
    if (isSaved) await this.save(document, applied);
    return applied;
  }

  // VS Code can change more of a text as it saves it, as where it takes spaces off the ends of the lines. The inverse of the
  // edit fits that text too as long as its lines are the same.
  private async save(document: vscode.TextDocument, { versions }: AppliedEdit): Promise<void> {
    const key = document.uri.toString(), version = document.version, text = trimmed(document.getText());
    const isSaved = await Promise.resolve(document.save()).catch(() => false);
    if (!isSaved) this.log.error(`${document.uri.fsPath} could not be saved.`);
    if (versions.get(key) === version && trimmed(document.getText()) === text) versions.set(key, document.version);
  }
}

const replacing = (document: vscode.TextDocument, edits: readonly TextReplace[]): Replacement[] => edits.map(({ start, end, text }) =>
  ({ uri: document.uri, range: new vscode.Range(document.positionAt(start), document.positionAt(end)), text }));
