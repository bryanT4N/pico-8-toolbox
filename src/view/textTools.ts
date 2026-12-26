import * as path from 'path';
import * as vscode from 'vscode';
import { isFontCode, withDefault, withOnly, withoutFont, withTexts } from '../text/generated';
import type { TextRecord } from '../text/generated';
import { showCode } from './cartView';
import type { CartSource, CartViewDeps } from './cartView';
import { dialogFolder } from './dialogFolder';
import { nextId, writable } from './operations';
import type { Operations } from './operations';
import { fields } from './protocol';
import type { ViewMessage } from './protocol';
import { wordFontMissing, wordFontRefusal, wordUnreadTexts } from './results';
import { resultStrings } from './strings';
import type { FontChange, FontRefused } from './textFiles';

// The extensions of the font files that the dialog of Add Font… offers: those that are read, gz for a BDF or PCF in gzip
// (m7 flow Call 14), and ttc, which is refused with a sentence that says why (m7 Call 8).
const FONT_EXTENSIONS = ['bdf', 'ttf', 'otf', 'otb', 'woff', 'woff2', 'pcf', 'gz', 'ttc'];

const TEXT_MESSAGES: ReadonlySet<ViewMessage['type']> =
  new Set<ViewMessage['type']>(['addFont', 'removeFont', 'setDefaultFont', 'setFontOnly', 'addTexts', 'removeText', 'showInclude', 'showFontGuide']);

// The section of the documentation on pixel fonts, in the language of VS Code where it is written in that.
const fontGuide = () => vscode.Uri.parse(`https://github.com/bryanT4N/pico-8-toolbox/blob/main/docs/text${/^zh/i.test(vscode.env.language) ? '.zh-CN' : ''}.md#fonts`);

// The tools of the Text page of one cart view (m7 flow Call 10): the fonts of the cart and its text files, which the record of
// its generated file holds, and the link to the line that includes that file. Each change takes effect at once. What adds or
// removes a font or a text file shows a result whose Undo the operations of the view take back as their last change; the other
// two items of a font's menu show none, since the page shows the change. No change asks the developer to load the cart in PICO-8
// again, as the line that includes the file holds against a PICO-8 that had the cart open (m7 flow Call 9).
export class TextTools {
  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly operations: Operations) {}

  // false: the message is not one of the Text page. Only a .p8 open as a document has a Text page, and a message of it from a
  // view that cannot be written, which is a .p8.png, changes nothing. The dialogs of Add Font… and Add Text File… run outside
  // the queue of the operations, as that of Choose Image… does, so that a dialog left open holds up no edit; the change that
  // follows runs in it, as each change of the fonts does, since it can edit the cart.
  async handle(message: ViewMessage): Promise<boolean> {
    if (!TEXT_MESSAGES.has(message.type)) return false;
    if (!writable(this.source)) return true;
    const { code, only, file } = fields(message);
    switch (message.type) {
      case 'addFont':
        await this.addFont().then(undefined, error => this.operations.report(error));
        break;
      case 'removeFont':
        if (isFontCode(code)) await this.change(record => withoutFont(record, code), true);
        break;
      case 'setDefaultFont':
        if (isFontCode(code)) await this.change(record => withDefault(record, code), false);
        break;
      case 'setFontOnly':
        if (isFontCode(code) && typeof only === 'boolean') await this.change(record => withOnly(record, code, only), false);
        break;
      case 'addTexts':
        await this.addTexts().then(undefined, error => this.operations.report(error));
        break;
      case 'removeText':
        await this.change(record => withTexts(record, (record.texts ?? []).filter(own => own !== file)), true);
        break;
      case 'showInclude':
        await this.showInclude().then(undefined, error => this.operations.report(error));
        break;
      case 'showFontGuide':
        await vscode.env.openExternal(fontGuide());
        break;
    }
    return true;
  }

  // Add Font… (m7 Call 8): a cart of nine fonts takes no more. The folder of the file is stored when the dialog gives it, as
  // that of an image is, so that the dialog opens there again after a refusal. A file that is no font that the cart can use
  // is refused with its sentence on the Text tab; any other is kept by the store and goes into the cart's record, which a
  // font of the cart already changes nothing of (m7 flow Calls 4 and 10).
  private async addFont(): Promise<void> {
    const document = this.source.document!;
    if (!(await this.deps.text.shown(document.uri, document.getText())).canAdd || this.operations.closed) return;
    const uri = (await vscode.window.showOpenDialog({
      canSelectMany: false,
      defaultUri: await dialogFolder(document.uri, this.deps.fontFolder.get()),
      filters: { [vscode.l10n.t('Fonts')]: FONT_EXTENSIONS },
      openLabel: vscode.l10n.t('Add Font'),
    }))?.[0];
    if (uri === undefined || this.operations.closed) return;
    void Promise.resolve(this.deps.fontFolder.set(vscode.Uri.joinPath(uri, '..').toString())).then(undefined, () => undefined);
    const found = await this.deps.fonts.add(uri);
    if ('refusal' in found) {
      if (!this.operations.closed) this.operations.show(wordFontRefusal(nextId(), found.refusal, resultStrings()));
      return;
    }
    await this.operations.queued(async () => {
      if (!this.operations.closed) this.done(await this.deps.text.add(document, uri, found), true);
    }, 'text');
  }

  // Add Text File… of a cart that has a font, whose dialog opens in the folder of the text files that the cart has, where there
  // is one. Those of the files that cannot be read are told with the others, or alone where nothing was added.
  private async addTexts(): Promise<void> {
    const document = this.source.document!, { fonts, texts: [first] } = await this.deps.text.shown(document.uri, document.getText());
    if (fonts.length === 0 || this.operations.closed) return;
    const files = await vscode.window.showOpenDialog({
      canSelectMany: true,
      defaultUri: await dialogFolder(document.uri, first && vscode.Uri.file(path.dirname(first.path)).toString()),
      openLabel: vscode.l10n.t('Add Text File'),
    });
    if (files === undefined) return;
    await this.operations.queued(async () => {
      if (this.operations.closed) return;
      const { made, faults } = await this.deps.text.addTexts(document, files);
      const unread = [...faults].map(([file, fault]) => ({ name: path.basename(file), fault }));
      if (made !== undefined) this.done(made, true, unread);
      else if (unread.length > 0 && !this.operations.closed) this.operations.show(wordUnreadTexts(nextId(), unread, resultStrings()));
    }, 'text');
  }

  // A change of the cart's fonts or text files, as next makes it of the record of its generated file. shows: its result shows.
  private change(next: (record: TextRecord) => TextRecord | undefined, shows: boolean): Promise<void> {
    const document = this.source.document!;
    return this.operations.queued(async () => {
      if (!this.operations.closed) this.done(await this.deps.text.change(document, next), shows);
    }, 'text');
  }

  // What a change made: nothing, where the record stays as it was; a refusal, which always shows; or the change, which the
  // operations keep for their Undo where its result shows. unread: as for wordFontChange.
  private done(made: FontChange | FontRefused | undefined, shows: boolean, unread?: Parameters<Operations['fontsChanged']>[1]): void {
    if (made === undefined || this.operations.closed) return;
    if ('notFound' in made) this.operations.show(wordFontMissing(nextId(), made.notFound, resultStrings()));
    else if ('refusal' in made) this.operations.refuse('text', 'change', made.refusal);
    else if (shows) this.operations.fontsChanged(made, unread);
  }

  // The link of a result of the page and of the info bar opens the cart at the first line that includes a generated file
  // that is used, as a place of a result opens; nothing where it includes none.
  private async showInclude(): Promise<void> {
    const document = this.source.document!;
    const line = (await this.deps.text.shown(document.uri, document.getText())).file?.line;
    if (line !== undefined && line <= document.lineCount) await showCode(document, document.lineAt(line - 1).range);
  }
}
