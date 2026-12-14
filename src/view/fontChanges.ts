import * as path from 'path';
import * as vscode from 'vscode';
import type { EditRefusal } from '../cart/refusal';
import type { TextReplace } from '../cart/write';
import { includeEdit, includeRemoval, includesFile, recordFile } from '../code/includes';
import { oneText } from '../text/fileTexts';
import type { FileTexts } from '../text/fileTexts';
import { FONT_CODES, generatedName, readRecord, recordLine } from '../text/generated';
import type { RecordFont, TextRecord } from '../text/generated';
import { keyOf } from './codeReads';
import { applyReplacements, stillApplied } from './edits';
import type { AppliedEdit, Replacement } from './edits';
import type { FoundFont } from './fontStore';
import { isByHand, linesOf, textsAt, writeTexts } from './generatedFiles';
import type { GeneratedFiles, KeptFile } from './generatedFiles';
import { documentOf, textAt } from './textCarts';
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
      // The ids of the fonts as they are now: the author may have redrawn one since.
      const { found, record: now } = await this.files.found(file, record);
      if (now.fonts.some(own => own.id === id)) return record;
      const lost = record.fonts.find((own, k) => found[k] === undefined && baseKey(own.file) === baseKey(font.fsPath));
      if (lost !== undefined) return { ...record, fonts: record.fonts.map(own => (own === lost ? { ...own, ...entry } : own)) };
      const code = FONT_CODES.find(free => !record.fonts.some(own => own.code === free));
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

  // What becomes of files that a person took away from a cart, asked at each step until it is settled (m7 flow Call 5). They stay
  // where another cart uses them, where the line is back in the document, and where the document was closed without a save. While
  // the cart on the disk still includes them, as its document has unsaved changes, PICO-8 needs them, so they go with its save.
  // That cart is read here, since a window without a folder has only the folders of its open carts at hand. true: they have gone,
  // or are again what they were before the first font.
  async leaves(kept: KeptFile): Promise<boolean> {
    if (kept.leaving === undefined) return false;
    const { cart, texts } = kept.leaving, file = kept.uri.fsPath, document = documentOf(keyOf(cart.fsPath));
    const includes = (text: string | undefined) => text !== undefined && includesFile(cart.fsPath, text, file, process.platform);
    const isUsed = this.isIncluded(file, keyOf(cart.fsPath)) || includes(document?.getText());
    if (isUsed || includes(await textAt(cart))) {
      if (isUsed || document === undefined) kept.leaving = undefined;
      return false;
    }
    await writeTexts(kept.uri, await textsAt(kept.uri), texts);
    this.files.forget(kept);
    return true;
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
      await this.files.remember(file, (change.after ?? before)!, true);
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
    const work = await this.files.work(kept, after, [...this.carts.usersOf(kept.key), await this.carts.look(document)], there, true);
    if ('missing' in work) {
      const old = readRecord(there.lua ?? '')?.line, line = recordLine(after);
      if (old === undefined || before === undefined || !await this.dropsMissing(kept, before, after)) return { notFound: work.missing[0] };
      return await this.files.put(kept, there, { ...there, lua: there.lua!.replace(old, () => line) }, line) ? after : AGAIN;
    }
    if (!await this.files.put(kept, there, work.texts, work.content.line)) return AGAIN;
    const own = oneText(work.texts);
    Object.assign(kept, { followed: { worked: own, own, replaced: [], logged: false }, leaving: undefined });
    this.files.took(kept, work);
    return work.record;
  }

  // The glyphs of a font that is not found cannot be drawn again, so a change that leaves one is refused (m7 flow Call 10). But
  // where several are not found and the change takes one of them away or gives another its place, the record alone changes:
  // else none of them could ever go.
  private async dropsMissing(kept: KeptFile, before: TextRecord, after: TextRecord): Promise<boolean> {
    const { found } = await this.files.found(kept.uri, before);
    const stays = ({ code, file, id }: RecordFont) => after.fonts.some(own => own.code === code && own.file === file && own.id === id);
    return before.fonts.some((font, k) => found[k] === undefined && !stays(font));
  }

  // The last font goes: every line that includes the file, then the files.
  private async removed(document: vscode.TextDocument, kept: KeptFile, name: string): Promise<Pick<FontChange, 'edit' | 'include'> | FontRefused> {
    const text = document.getText(), removal = includeRemoval(text, linesOf(document.uri, text, kept.uri.fsPath));
    const edit = await this.edit(document, replacing(document, removal), new Map([[document.uri.toString(), document.version]]), name, false);
    if ('refusal' in edit) return edit;
    await this.leave(kept, document.uri, {});
    return { edit, include: { kind: 'removed' } };
  }

  // The files become these once no cart includes them: none, or what they were before the first font. The line is out of the
  // cart then, so the change is made also where they cannot be changed now, which the steps of the follow go on with.
  private async leave(kept: KeptFile, cart: vscode.Uri, texts: FileTexts): Promise<void> {
    kept.leaving = { cart, texts };
    try {
      await this.leaves(kept);
    } catch (error) {
      kept.isFailing = true;
      this.log.error(`${kept.uri.fsPath} could not be taken away:`, error);
    }
  }

  // change: as add or change gave it, not a copy. The files are again what they were before it, whatever of that can be drawn now
  // (m7 flow Call 5); for the follow another program has put them there, so that it adds what was typed since and leaves them else.
  async undo(document: vscode.TextDocument, change: FontChange): Promise<FontRefused | undefined> {
    const { file, before, edit, include } = change, { texts, name } = this.earlier.get(change)!;
    const kept = this.files.at(file), there = await textsAt(kept.uri), read = readRecord(there.lua ?? '');
    if (read !== undefined) kept.line = recordLine(read.record);
    if (isByHand(there.lua) || !this.holds(change)) return changedMeanwhile(document.uri.toString());
    // The line of the last font comes back after the files, that of the first one goes before them.
    const line = async (on: boolean) => {
      const undone = include && await this.edit(document, edit.inverse, edit.versions, name, on);
      return undone && 'refusal' in undone ? undone : undefined;
    };
    if (before !== undefined) {
      return this.orBack(kept, there, async () => {
        await writeTexts(kept.uri, there, texts);
        const refusal = await line(true);
        if (refusal !== undefined) return refusal;
        Object.assign(kept, { followed: undefined, leaving: undefined, line: lineOf(before) });
        await this.files.remember(file, before, true);
        return undefined;
      });
    }
    const refusal = await line(false);
    if (refusal !== undefined) return refusal;
    // What is remembered of the file stays, as a PICO-8 that has loaded the cart with the line can still save it elsewhere.
    if (include !== undefined) await this.leave(kept, document.uri, texts);
    else {
      // The cart had the line before, so that its file would be made again from the record of the font that just went.
      await writeTexts(kept.uri, there, texts);
      this.files.forget(kept);
      await this.files.forgetRecord(file);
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
