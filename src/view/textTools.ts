import { isDeepStrictEqual } from 'util';
import * as vscode from 'vscode';
import { luaCode, readP8, sectionRows } from '../cart/p8';
import { includeEdit } from '../code/includes';
import { restoreTokens, stateOf } from '../text/byBytes';
import { fileText, isFontCode, isGenerated, recordLine } from '../text/generated';
import { showCode } from './cartView';
import type { CartSource, CartViewDeps } from './cartView';
import { dialogFolder } from './dialogFolder';
import { applyReplacements } from './edits';
import type { AppliedEdit } from './edits';
import { MAX_RESTARTS, nextId, writable } from './operations';
import type { Operations } from './operations';
import { fields, isVersion } from './protocol';
import type { ViewMessage } from './protocol';
import { fileName, wordFontRefusal, wordGenerated, wordNotGenerated, wordRestored } from './results';
import { resultStrings } from './strings';
import { hasFile, MAX_FONTS, ownInclude, withDefault, withFont, withOnly, withoutFont } from './textSettings';
import type { TextSetting } from './textSettings';

// The extensions of the font files that the dialog of Add Font… offers: those that are read, gz for a BDF or PCF in gzip
// (m7 flow Call 14), and ttc, which is refused with a sentence that says why (m7 Call 8).
const FONT_EXTENSIONS = ['bdf', 'ttf', 'otf', 'otb', 'woff', 'woff2', 'pcf', 'gz', 'ttc'];

const TEXT_MESSAGES: ReadonlySet<ViewMessage['type']> = new Set<ViewMessage['type']>([
  'addFont', 'removeFont', 'setDefaultFont', 'setFontOnly', 'generateText', 'restoreText', 'showInclude',
]);

// The bytes of a file, or undefined where there is no file.
async function bytesBefore(uri: vscode.Uri): Promise<Uint8Array | undefined> {
  try {
    await vscode.workspace.fs.stat(uri);
  } catch {
    return undefined;
  }
  return await vscode.workspace.fs.readFile(uri);
}

// Whether the bytes are those of a file of the generated file's name that PICO-8 Toolbox did not generate: the
// developer's, which nothing of Generate writes over or deletes (m7 Call 10).
const byHand = (bytes: Uint8Array | undefined) => bytes !== undefined && !isGenerated(new TextDecoder().decode(bytes));

// Puts the generated file back as it was: its bytes, or no file where there was none, which a file already deleted is.
// A file that the developer wrote there meanwhile is left as it is (m7 Call 10).
async function putBack(uri: vscode.Uri, before: Uint8Array | undefined): Promise<void> {
  if (byHand(await bytesBefore(uri))) return;
  if (before !== undefined) {
    await vscode.workspace.fs.writeFile(uri, before);
    return;
  }
  try {
    await vscode.workspace.fs.delete(uri);
  } catch (error) {
    if (await bytesBefore(uri) !== undefined) throw error;
  }
}

// The tools of the Text page of one cart view (m7 Calls 8, 10 and 14): the fonts of the cart as its setting, Generate,
// which writes the generated file and the #include line as the last change of the operations that every tab of the
// view shares, the link to that line, and Restore Text Rewritten by PICO-8.
export class TextTools {
  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly operations: Operations) {}

  // false: the message is not one of the Text page. Only a .p8 open as a document has a Text page, and a message of it
  // from a view that cannot be written, which is a .p8.png, changes nothing. Add Font runs outside the queue of the
  // operations, as Choose Image… does: it writes no cart, and a dialog left open must not hold up an edit. A change of
  // the fonts shows no result, as the page shows the change (m7 Call 8), and Generate and Restore Text Rewritten by
  // PICO-8 name the version of the show they were sent from.
  async handle(message: ViewMessage): Promise<boolean> {
    if (!TEXT_MESSAGES.has(message.type)) return false;
    if (!writable(this.source)) return true;
    const { code, only, version } = fields(message);
    switch (message.type) {
      case 'addFont':
        await this.addFont().then(undefined, error => this.operations.report(error));
        break;
      case 'removeFont':
        if (isFontCode(code)) await this.change(setting => withoutFont(setting, code));
        break;
      case 'setDefaultFont':
        if (isFontCode(code)) await this.change(setting => withDefault(setting, code));
        break;
      case 'setFontOnly':
        if (isFontCode(code) && typeof only === 'boolean') await this.change(setting => withOnly(setting, code, only));
        break;
      case 'generateText':
        await this.operations.written(isVersion(version) ? version : undefined, 'text', () => this.generate());
        break;
      case 'restoreText':
        await this.operations.written(isVersion(version) ? version : undefined, 'text', () => this.restoreText());
        break;
      case 'showInclude':
        await this.showInclude().then(undefined, error => this.operations.report(error));
        break;
    }
    return true;
  }

  // A change that leaves the fonts as they are stores nothing. A store that fails is written to the log.
  private async change(next: (setting: TextSetting) => TextSetting): Promise<void> {
    const cart = this.source.uri, setting = this.deps.text.setting(cart), changed = next(setting);
    if (isDeepStrictEqual(changed, setting)) return;
    await Promise.resolve(this.deps.text.settings.set(cart, changed)).then(undefined, error => this.operations.report(error));
  }

  // Add Font… (m7 Call 8): a cart of nine fonts takes no more. The folder of the file is stored when the dialog gives it,
  // as that of an image is, so that the dialog opens there again after a refusal. A file that is a font of the cart
  // already changes nothing; a file that is no font the cart can use is refused with its sentence on the Text tab.
  private async addFont(): Promise<void> {
    const cart = this.source.uri;
    if (this.deps.text.setting(cart).fonts.length >= MAX_FONTS) return;
    const uri = (await vscode.window.showOpenDialog({
      canSelectMany: false,
      defaultUri: await dialogFolder(cart, this.deps.fontFolder.get()),
      filters: { [vscode.l10n.t('Fonts')]: FONT_EXTENSIONS },
      openLabel: vscode.l10n.t('Add Font'),
    }))?.[0];
    if (uri === undefined || this.operations.closed) return;
    void Promise.resolve(this.deps.fontFolder.set(vscode.Uri.joinPath(uri, '..').toString())).then(undefined, () => undefined);
    const file = uri.fsPath, platform = process.platform;
    if (hasFile(this.deps.text.setting(cart), file, platform)) return;
    const read = await this.deps.text.files.read(file);
    if ('refusal' in read) {
      this.operations.show(wordFontRefusal(nextId(), read.refusal === 'notFound' ? 'unreadable' : read.refusal, resultStrings()));
      return;
    }
    const fonts = this.deps.text.setting(cart).fonts;
    const notFound = new Set<number>();
    for (const font of fonts) if (await this.deps.text.files.state(font.file) === 'notFound') notFound.add(font.code);
    const next = withFont(this.deps.text.setting(cart), file, notFound, platform);
    if (next !== undefined) await this.deps.text.settings.set(cart, next);
  }

  // Generate (m7 Call 10), which reads the state anew and does nothing where it would change nothing. It writes the
  // generated file, then makes one edit of the cart at the version read: none where the cart includes its own generated
  // file, the name of another generated file with a record where the cart includes one, as a copy of a cart does, else a
  // new #include line. Where the cart changed meanwhile, the file is put back as it was and Generate starts again, up to
  // MAX_RESTARTS times; past them, and where VS Code does not apply the edit, the file is put back and the result is the
  // refusal of an edit. Where a file of the generated file's name lies there that it did not generate, it writes and
  // edits nothing, and its result says so.
  private async generate(): Promise<void> {
    const document = this.source.document!;
    const cart = document.uri, cartKey = cart.toString();
    for (let restarts = 0; ; restarts++) {
      const version = document.version, text = document.getText();
      const read = readP8(text);
      if (read.kind !== 'cart') return;
      await this.deps.text.read(cart);
      if (this.operations.closed) return;
      const state = await this.deps.text.state(cart, text);
      if (this.operations.closed || !state.generate || state.generated === undefined || state.record === undefined) return;
      const { includes } = state;
      const file = vscode.Uri.joinPath(cart, '..', includes.name);
      const contents = fileText(recordLine(state.record), state.generated.code, read.cart.layout!.eol);
      const replaced = includes.own === undefined ? includes.other : undefined;
      const edit = includes.own !== undefined ? undefined : includeEdit(text, includes.name, replaced?.line);
      const before = await bytesBefore(file);
      if (this.operations.closed) return;
      // The one click never replaces a file of that name that the developer wrote (m7 Call 10).
      if (byHand(before)) {
        this.operations.show(wordNotGenerated(nextId(), includes.name, resultStrings()));
        return;
      }
      await vscode.workspace.fs.writeFile(file, new TextEncoder().encode(contents));
      const undoFile = () => putBack(file, before);
      // The file goes back as it was; true: Generate starts again, as the cart changed and restarts are left; false: it
      // gives up with the refusal of an edit.
      const startAgain = async (refusal: 'changedMeanwhile' | 'notApplied'): Promise<boolean> => {
        await undoFile();
        if (refusal === 'changedMeanwhile' && restarts < MAX_RESTARTS) return true;
        this.operations.refuse('text', 'change', refusal === 'notApplied' ? { kind: 'notApplied' } : { kind: 'changedMeanwhile', file: cartKey });
        return false;
      };
      if (this.operations.closed) {
        await undoFile();
        return;
      }
      // From the check of the version to the edit nothing awaits.
      if (document.version !== version) {
        if (await startAgain('changedMeanwhile')) continue;
        return;
      }
      let applied: AppliedEdit = { inverse: [], versions: new Map([[cartKey, version]]) };
      if (edit !== undefined) {
        const replacement = { uri: cart, range: new vscode.Range(document.positionAt(edit.start), document.positionAt(edit.end)), text: edit.text };
        const result = await applyReplacements([replacement], new Map([[cartKey, version]]));
        if (result === undefined || 'changed' in result) {
          if (await startAgain(result === undefined ? 'notApplied' : 'changedMeanwhile')) continue;
          return;
        }
        applied = result;
        this.deps.notice.afterWrite();
      }
      const id = nextId();
      this.operations.generated(id, applied, { name: includes.name, byHand: async () => byHand(await bytesBefore(file)), putBack: undoFile });
      this.deps.text.refresh(cart);
      const include = edit === undefined ? undefined
        : { kind: replaced === undefined ? 'added' as const : 'changed' as const, cart: fileName(cartKey), line: edit.line + 1 };
      this.operations.show(wordGenerated(id, includes.name, include, resultStrings()));
      return;
    }
  }

  // Restore Text Rewritten by PICO-8 (m7 Call 14): the strings and comments of __lua__ restored by their bytes alone, as
  // one edit of the cart that Undo undoes as any edit. The text that the restoration after a save remembers has no part
  // in it.
  private async restoreText(): Promise<void> {
    const document = this.source.document!;
    const text = document.getText(), version = document.version;
    const read = readP8(text);
    if (read.kind !== 'cart') return;
    const layout = read.cart.layout!, code = luaCode(text, layout);
    const known: ReadonlySet<string> = new Set(), restored = restoreTokens(code, known, () => false, stateOf(code, known)).split('\n');
    const replaces = sectionRows(layout, 'lua').flatMap((row, k) => {
      const { start, end } = layout.lines[row];
      return restored[k] === text.slice(start, end) ? [] : [{ start, end, text: restored[k] }];
    });
    await this.operations.replaceText('text', version, replaces, (id, count) => wordRestored(id, count, resultStrings()));
  }

  // The link of the result of Generate and of the info bar opens the cart at the line that includes its own generated
  // file, as a place of a result opens; nothing where it includes none.
  private async showInclude(): Promise<void> {
    const document = this.source.document!;
    const line = ownInclude(document.uri.fsPath, document.getText(), process.platform);
    if (line !== undefined) await showCode(document, document.lineAt(line).range);
  }
}
