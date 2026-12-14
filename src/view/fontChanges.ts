import * as path from 'path';
import * as vscode from 'vscode';
import type { EditRefusal } from '../cart/refusal';
import type { TextReplace } from '../cart/write';
import { includeEdit, includeRemoval, recordFile } from '../code/includes';
import { oneText } from '../text/fileTexts';
import type { FileTexts } from '../text/fileTexts';
import { FONT_CODES, generatedName, readRecord, recordLine } from '../text/generated';
import type { RecordFont, TextRecord } from '../text/generated';
import { keyOf } from './cartFiles';
import { applyReplacements, stillApplied } from './edits';
import type { AppliedEdit, Replacement } from './edits';
import type { FoundFont } from './fontStore';
import { isByHand, linesOf, textsAt, writeTexts } from './generatedFiles';
import type { GeneratedFiles, KeptFile } from './generatedFiles';
import { textAt } from './textCarts';
import type { TextCarts } from './textCarts';
import type { CartTexts } from './textRestore';

// What a change of a cart's fonts did. file: the path of the generated file; before and after: its record, undefined where the
// cart has no font. edit: of the cart's document, with nothing to invert where no line changed. include: what became of the
// #include line, whose number is counted from 1.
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
const unmarked = (record: TextRecord | undefined): TextRecord | undefined => record && { fonts: record.fonts, default: record.default };
// A text as it is without spaces at the ends of its lines and without blank lines at its end, which VS Code can take away as
// it saves.
const trimmed = (text: string) => text.replace(/[ \t]+$/gm, '').trimEnd();
// What the files held before a change where they held something, and else what they hold now.
const heldBefore = (texts: FileTexts, now: FileTexts): FileTexts => ({ lua: texts.lua ?? now.lua, data: texts.data ?? now.data });
const refused = (refusal: EditRefusal) => ({ refusal });
const changedMeanwhile = (file: string) => refused({ kind: 'changedMeanwhile', file });

// The changes that a person makes of the fonts of a cart, and their way back (m7 flow Calls 5 and 10). The record of the
// generated file is the one place of the fonts. The #include line comes after the files that it names, and they stay when it
// goes, so that no cart ever includes a file that is not there because of a change.
export class FontChanges {
  // What the undo of each change needs besides: what the files held before it, and the name on the #include line.
  private readonly earlier = new WeakMap<FontChange, { texts: FileTexts; name: string }>();

  constructor(private readonly files: GeneratedFiles, private readonly carts: TextCarts, private readonly texts: CartTexts,
    private readonly log: Pick<vscode.LogOutputChannel, 'error'>) {}

  // The font takes the place of the cart's font at its path, as where that entry holds another font, or of one of its file name
  // that is not found, with its code, default and restriction, else the lowest code that is free (m7 flow Call 10).
  add(document: vscode.TextDocument, font: vscode.Uri, { id }: FoundFont): Promise<FontChange | FontRefused | undefined> {
    return this.make(document, async (record, file) => {
      const root = vscode.workspace.getWorkspaceFolder(file)?.uri.fsPath;
      const entry = { file: recordFile(file.fsPath, font.fsPath, process.platform, root), id };
      if (record === undefined) return { fonts: [{ code: 1, ...entry }], default: 1 };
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

  change(document: vscode.TextDocument, next: (record: TextRecord) => TextRecord | undefined): Promise<FontChange | FontRefused | undefined> {
    return this.make(document, async record => record && next(record));
  }

  // Once the last font of the cart went, its file stays with the record that it had, marked where no cart includes it.
  holds({ file, before, after, edit }: FontChange): boolean {
    const line = this.files.find(keyOf(file))?.line;
    return stillApplied(edit) && (line === lineOf(after) || (after === undefined && before !== undefined && [lineOf(before), lineOf(removedOf(before))].includes(line)));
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
  // (Ruling 82). A change of the fonts of a cart that uses the file takes the mark away.
  private make(document: vscode.TextDocument, next: (record: TextRecord | undefined, file: vscode.Uri) => Promise<TextRecord | undefined>):
    Promise<FontChange | FontRefused | undefined> {
    return this.retried(async () => {
      const used = await this.files.usedBy(document.uri, document.getText()), file = used?.file ?? await this.newFile(document.uri);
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
  // name or another cart includes it (m7 flow Call 5).
  private async newFile(cart: vscode.Uri): Promise<string> {
    const own = keyOf(cart.fsPath);
    for (let number = 1; ; number++) {
      const file = path.join(path.dirname(cart.fsPath), generatedName(path.basename(cart.fsPath), number === 1 ? undefined : number));
      // One that cannot be read may be the developer's.
      const isFree = await textAt(vscode.Uri.file(file)).then(lua => lua === undefined || (!isByHand(lua) && !this.isIncluded(file, own)), () => false);
      if (isFree) return file;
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

  // The files for the record after the change, then the line, where name is that of a new file.
  private async written(document: vscode.TextDocument, kept: KeptFile, there: FileTexts, before: TextRecord | undefined, after: TextRecord,
    name: string | undefined): Promise<Pick<FontChange, 'after' | 'edit' | 'include'> | FontRefused | typeof AGAIN> {
    const record = await this.put(document, kept, there, before, after);
    if (record === AGAIN || 'notFound' in record) return record;
    const versions = new Map([[document.uri.toString(), document.version]]);
    if (name === undefined) return { after: record, edit: { inverse: [], versions } };
    const added = includeEdit(document.getText(), name), edit = await this.edit(document, replacing(document, [added]), versions, name, true);
    return 'refusal' in edit ? edit : { after: record, edit, include: { kind: 'added', line: added.line + 1 } };
  }

  // Gives the record as it was written.
  private async put(document: vscode.TextDocument, kept: KeptFile, there: FileTexts, before: TextRecord | undefined, after: TextRecord):
    Promise<TextRecord | { notFound: string } | typeof AGAIN> {
    // The text of the document as it is now counts too, which may not include the file yet.
    const work = await this.files.work(kept, after, [...this.carts.usersOf(kept.key), await this.carts.look(document)], there, true, true);
    if ('missing' in work) {
      const old = readRecord(there.lua ?? '')?.line, line = recordLine(after);
      if (old === undefined || before === undefined || !await this.dropsMissing(kept, before, after)) return { notFound: work.missing[0] };
      return await this.files.put(kept, there, { ...there, lua: there.lua!.replace(old, () => line) }, line) ? after : AGAIN;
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
    const { file, before, edit, include } = change, { texts, name } = this.earlier.get(change)!;
    const kept = this.files.at(file), there = await textsAt(kept.uri), read = readRecord(there.lua ?? '');
    if (read !== undefined) kept.line = recordLine(read.record);
    if (isByHand(there.lua) || !this.holds(change)) return changedMeanwhile(document.uri.toString());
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
    } else if (!this.isIncluded(kept.uri.fsPath, keyOf(document.uri.fsPath))) {
      // What is remembered of the file stays, as a PICO-8 that has loaded the cart with the line can still save it elsewhere. A
      // copy of the cart that has come to use the file meanwhile keeps it as it is. The fonts that the file holds then were
      // taken away by the person, which its record marks, so that the next first font starts anew (m7 flow Ruling 82).
      const now = await textsAt(kept.uri), left = heldBefore(texts, now), read = readRecord(left.lua ?? '');
      const line = read && recordLine(removedOf(read.record));
      await writeTexts(kept.uri, now, read === undefined ? left : { ...left, lua: left.lua!.replace(read.line, () => line!) });
    }
    return undefined;
  }

  // Edits the document and saves it where it had no unsaved changes, so that PICO-8 sees the line (m7 flow Call 5). The line is
  // told before that, to be held against a PICO-8 that has the cart without the change (Call 9): another window looks at the
  // saved cart at once.
  private async edit(document: vscode.TextDocument, replacements: readonly Replacement[], versions: ReadonlyMap<string, number>, name: string, on: boolean):
    Promise<AppliedEdit | { refusal: EditRefusal }> {
    const isSaved = !document.isDirty, applied = await applyReplacements(replacements, versions);
    if (applied === undefined) return refused({ kind: 'notApplied' });
    if ('changed' in applied) return changedMeanwhile(applied.changed);
    await this.texts.included(document.uri, name, on)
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
