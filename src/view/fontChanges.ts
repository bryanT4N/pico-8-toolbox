import * as path from 'path';
import * as vscode from 'vscode';
import type { EditRefusal } from '../cart/refusal';
import type { TextReplace } from '../cart/write';
import { includeEdit, includeRemoval, includesFile, recordFile } from '../code/includes';
import { oneText } from '../text/fileTexts';
import type { FileTexts } from '../text/fileTexts';
import { generatedName, readRecord, recordLine } from '../text/generated';
import type { RecordFont, TextRecord } from '../text/generated';
import { keyOf } from './codeReads';
import { applyReplacements, stillApplied } from './edits';
import type { AppliedEdit, Replacement } from './edits';
import type { FoundFont } from './fontStore';
import { isBlank, isByHand, linesOf, textAt, textsAt, writeTexts } from './generatedFiles';
import type { GeneratedFiles, KeptFile } from './generatedFiles';
import { documentOf } from './textCarts';
import type { TextCarts } from './textCarts';
import type { CartTexts } from './textFiles';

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

// The codes that a font can have: \^f takes one digit, and 0 is PICO-8's own font.
export const CODES: readonly number[] = [1, 2, 3, 4, 5, 6, 7, 8, 9];
// Another program wrote the file between its reading and its writing: the change starts again, as often as this.
const AGAIN = 'again';
const TRIES = 5;

const baseKey = (file: string) => keyOf(path.basename(file));
const lineOf = (record: TextRecord | undefined) => record && recordLine(record);
// A text as it is without spaces at the ends of its lines and without blank lines at its end, which VS Code can take away as
// it saves.
const trimmed = (text: string) => text.replace(/[ \t]+$/gm, '').trimEnd();
const refused = (refusal: EditRefusal) => ({ refusal });
const changedMeanwhile = (file: string) => refused({ kind: 'changedMeanwhile', file });

// The changes that a person makes of the fonts of a cart, and their way back (m7 flow Calls 5 and 10). The record of the
// generated file is the one place of the fonts. The #include line comes after the files that it names and goes before they do,
// so that no cart ever includes a file that is not there.
export class FontChanges {
  // What the undo of each change needs besides: what the files held before it, and the name on the #include line.
  private readonly earlier = new WeakMap<FontChange, { texts: FileTexts; name: string }>();

  constructor(private readonly files: GeneratedFiles, private readonly carts: TextCarts, private readonly texts: CartTexts,
    private readonly log: Pick<vscode.LogOutputChannel, 'error'>) {}

  // The font takes the place of one of its file name that is not found, with its code, default and restriction, else the lowest
  // code that is free.
  add(document: vscode.TextDocument, font: vscode.Uri, { id }: FoundFont): Promise<FontChange | FontRefused | undefined> {
    return this.make(document, async (record, file) => {
      const root = vscode.workspace.getWorkspaceFolder(file)?.uri.fsPath;
      const entry = { file: recordFile(file.fsPath, font.fsPath, process.platform, root), id };
      if (record === undefined) return { fonts: [{ code: 1, ...entry }], default: 1 };
      const key = keyOf(font.fsPath), { found } = await this.files.found(file, record);
      if (record.fonts.some(own => own.id === id || keyOf(path.join(path.dirname(file.fsPath), own.file)) === key)) return record;
      // The store has the added font already, and gives it for an entry of its name that it does not find else.
      const isLost = (k: number) => found[k] === undefined || (found[k].path !== undefined && keyOf(found[k].path) === key);
      const lost = record.fonts.find((own, k) => isLost(k) && baseKey(own.file) === baseKey(font.fsPath));
      if (lost !== undefined) return { ...record, fonts: record.fonts.map(own => (own === lost ? { ...own, ...entry } : own)) };
      const code = CODES.find(free => !record.fonts.some(own => own.code === free));
      return code === undefined ? record : { ...record, fonts: [...record.fonts, { code, ...entry }] };
    });
  }

  change(document: vscode.TextDocument, next: (record: TextRecord) => TextRecord | undefined): Promise<FontChange | FontRefused | undefined> {
    return this.make(document, async record => record && next(record));
  }

  // Once the last font of the cart went, its file can still be there for other carts, with the record that it had.
  holds({ file, before, after, edit }: FontChange): boolean {
    const line = this.files.find(keyOf(file))?.line;
    return stillApplied(edit) && (line === lineOf(after) || (after === undefined && line === lineOf(before)));
  }

  // change: as add or change gave it, not a copy.
  undo(document: vscode.TextDocument, change: FontChange): Promise<FontRefused | undefined> {
    return this.retried(() => this.takeBack(document, change));
  }

  // The files that a person took away from the cart are used by one: where the line is back in the document, or the document is
  // closed without a save, they stay.
  used(kept: KeptFile): void {
    if (kept.leaving === undefined) return;
    const { cart } = kept.leaving, document = documentOf(keyOf(cart.fsPath));
    if (document === undefined || includesFile(cart.fsPath, document.getText(), kept.uri.fsPath, process.platform)) kept.leaving = undefined;
  }

  // No cart uses the files any more. They are left, but for those that a person took away while the cart on the disk still
  // included them.
  async unused(kept: KeptFile): Promise<void> {
    if (kept.leaving !== undefined) await writeTexts(kept.uri, await textsAt(kept.uri), kept.leaving.texts);
    this.files.forget(kept);
  }

  private async retried<T>(run: () => Promise<T | typeof AGAIN>): Promise<T> {
    for (let tries = 0; tries < TRIES; tries++) {
      const made = await run();
      if (made !== AGAIN) return made;
    }
    throw new Error('Another program keeps writing the generated file.');
  }

  // next: the record after the change from the one before, each undefined without a font.
  private make(document: vscode.TextDocument, next: (record: TextRecord | undefined, file: vscode.Uri) => Promise<TextRecord | undefined>):
    Promise<FontChange | FontRefused | undefined> {
    return this.retried(async () => {
      const used = await this.files.usedBy(document.uri, document.getText()), file = used?.file ?? await this.newFile(document.uri);
      const uri = vscode.Uri.file(file), texts = await textsAt(uri), name = used?.name ?? path.basename(file);
      const before = used && await this.files.recordOf(file, texts.lua), after = await next(before, uri);
      if (lineOf(before) === lineOf(after)) return undefined;
      const kept = this.files.at(file);
      const made = after === undefined ? await this.removed(document, kept, name)
        : await this.orBack(kept, texts, () => this.written(document, kept, texts, before, after, used === undefined ? name : undefined));
      if (made === AGAIN || !('edit' in made)) return made;
      const change: FontChange = { file, before, after, ...made };
      this.earlier.set(change, { texts, name });
      return change;
    });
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
    const work = await this.files.work(kept, after, [...this.carts.usersOf(kept.key), await this.carts.look(document)], there);
    if ('missing' in work) return await this.recordAlone(kept, there, before, after) ? after : { notFound: work.missing[0] };
    if (!await this.files.put(kept, there, work)) return AGAIN;
    const own = oneText(work.texts);
    Object.assign(kept, { followed: { worked: own, own, replaced: [], logged: false }, left: undefined, leaving: undefined, line: work.content.line });
    this.files.took(kept, work);
    return work.record;
  }

  // The glyphs of a font that is not found cannot be drawn again, so a change that leaves one is refused (m7 flow Call 10). But
  // where several are not found and the change takes one of them away or gives another its place, the record alone changes:
  // else none of them could ever go.
  private async recordAlone(kept: KeptFile, there: FileTexts, before: TextRecord | undefined, after: TextRecord): Promise<boolean> {
    const line = readRecord(there.lua ?? '')?.line;
    if (line === undefined || before === undefined) return false;
    const { found } = await this.files.found(kept.uri, before);
    const isGone = ({ code, file, id }: RecordFont) => !after.fonts.some(own => own.code === code && own.file === file && own.id === id);
    // Only a font that is not found gives another its place (add), by which the store may find it now.
    const isReplaced = before.fonts.length === after.fonts.length;
    if (!before.fonts.some((font, k) => isGone(font) && (isReplaced || found[k] === undefined))) return false;
    await writeTexts(kept.uri, there, { ...there, lua: there.lua!.replace(line, () => recordLine(after)) });
    kept.line = recordLine(after);
    return true;
  }

  // The last font goes: every line that includes the file, then the files.
  private async removed(document: vscode.TextDocument, kept: KeptFile, name: string): Promise<Pick<FontChange, 'edit' | 'include'> | FontRefused> {
    const text = document.getText(), removal = includeRemoval(text, linesOf(document.uri, text, kept.uri.fsPath));
    const edit = await this.edit(document, replacing(document, removal), new Map([[document.uri.toString(), document.version]]), name, false);
    if ('refusal' in edit) return edit;
    await this.leave(kept, document.uri, {});
    return { edit, include: { kind: 'removed' } };
  }

  // The files become these once no cart includes them: none, or what they were before the first font. While the cart on the disk
  // still includes them, as its document has unsaved changes, PICO-8 needs them, so they go with its save.
  private async leave(kept: KeptFile, cart: vscode.Uri, texts: FileTexts): Promise<void> {
    const file = kept.uri.fsPath;
    if (this.isIncluded(file, keyOf(cart.fsPath))) return;
    if (this.isIncluded(file)) {
      kept.leaving = { cart, texts };
      return;
    }
    await writeTexts(kept.uri, await textsAt(kept.uri), texts);
    this.files.forget(kept);
  }

  private async takeBack(document: vscode.TextDocument, change: FontChange): Promise<FontRefused | undefined | typeof AGAIN> {
    const { file, before, after, edit, include } = change, { texts, name } = this.earlier.get(change)!;
    const kept = this.files.at(file), there = await textsAt(kept.uri), read = readRecord(there.lua ?? '');
    if (read !== undefined) kept.line = recordLine(read.record);
    if (isByHand(there.lua) || !this.holds(change)) return changedMeanwhile(document.uri.toString());
    // The line of the first font goes before the files, that of the last one comes back after them.
    const line = async (on: boolean) => {
      const undone = include && await this.edit(document, edit.inverse, edit.versions, name, on);
      return undone && 'refusal' in undone ? undone : undefined;
    };
    if (before !== undefined) {
      return this.orBack(kept, there, async () => {
        const record = await this.put(document, kept, there, undefined, before);
        if (record === AGAIN) return AGAIN;
        // The glyphs of a font that is not found cannot be drawn again, so the file holds what it held.
        if ('notFound' in record && (after !== undefined || isBlank(there.lua))) {
          if (isBlank(texts.lua)) return record;
          await writeTexts(kept.uri, there, texts);
          kept.line = lineOf(before);
        }
        return line(true);
      });
    }
    const refusal = await line(false);
    if (refusal !== undefined) return refusal;
    if (include !== undefined) await this.leave(kept, document.uri, texts);
    else {
      await writeTexts(kept.uri, there, texts);
      this.files.forget(kept);
    }
    // Where the cart had the line before, its file would be made again from the record of the font that just went.
    await this.files.forgetRecord(file);
    return undefined;
  }

  // Edits the document and saves it where it had no unsaved changes, so that PICO-8 sees the line (m7 flow Call 5), which is
  // then told, to be held against a PICO-8 that has the cart without the change (Call 9).
  private async edit(document: vscode.TextDocument, replacements: readonly Replacement[], versions: ReadonlyMap<string, number>, name: string, on: boolean):
    Promise<AppliedEdit | { refusal: EditRefusal }> {
    const isSaved = !document.isDirty, applied = await applyReplacements(replacements, versions);
    if (applied === undefined) return refused({ kind: 'notApplied' });
    if ('changed' in applied) return changedMeanwhile(applied.changed);
    if (isSaved) await this.save(document, applied);
    await this.texts.included(document.uri, name, on)
      .then(undefined, error => this.log.error(`The line of ${name} in ${document.uri.fsPath} was not told:`, error));
    return applied;
  }

  // VS Code can change more of a text as it saves it, as where it takes spaces off the ends of the lines. The inverse of the
  // edit fits that text too as long as its lines are the same.
  private async save(document: vscode.TextDocument, { versions }: AppliedEdit): Promise<void> {
    const key = document.uri.toString(), version = document.version, text = trimmed(document.getText());
    const isSaved = await Promise.resolve(document.save()).catch(() => false);
    if (!isSaved) this.log.error(`${document.uri.fsPath} could not be saved.`);
    else this.carts.tell(document.uri, document.getText());
    if (versions.get(key) === version && trimmed(document.getText()) === text) versions.set(key, document.version);
  }
}

const replacing = (document: vscode.TextDocument, edits: readonly TextReplace[]): Replacement[] => edits.map(({ start, end, text }) =>
  ({ uri: document.uri, range: new vscode.Range(document.positionAt(start), document.positionAt(end)), text }));
