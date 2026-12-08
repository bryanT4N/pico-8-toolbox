import * as path from 'path';
import * as vscode from 'vscode';
import { readP8 } from '../cart/p8';
import { callAt } from '../code/calls';
import type { CallAt } from '../code/calls';
import { chooseCart } from '../code/includes';
import { currentPalette } from '../code/palette';
import { includerName, includersOf, readText } from '../commands/openCartView';
import { SHOW_IN_CART_VIEW } from '../commands/showInCartView';
import type { CodePalettes } from '../view/codePalettes';
import type { PaletteStore } from '../view/paletteStore';
import type { PartUsesStore } from '../view/partUses';
import { RecentCarts } from '../view/recent';
import { webviewStrings } from '../view/strings';
import { HoverPreview, previewFor, previewNote } from './preview';

// The languages are those of PICO-8-LS; the file patterns give the hover without it. VS Code matches a pattern
// against the path in its case, so each letter of an extension takes both cases.
export const HOVER_SELECTOR: vscode.DocumentFilter[] = [
  { language: 'pico-8' },
  { language: 'pico-8-lua' },
  { scheme: 'file', pattern: '**/*.[pP]8' },
  { scheme: 'file', pattern: '**/*.[lL][uU][aA]' },
];

// Markdown lets every ASCII punctuation character be escaped, so a file name or a translation shows as written.
const plain = (value: string) => value.replace(/[!-/:-@[-`{-~]/g, '\\$&');
const bold = (value: string) => `**${plain(value)}**`;
const image = (png: Buffer) => `![](data:image/png;base64,${png.toString('base64')})`;

// The info bar of the cart view puts a middle dot between its facts in every language.
const FACT_SEPARATOR = ' · ';

function previewParagraphs(preview: HoverPreview, cartName: string): string[] {
  switch (preview.kind) {
    case 'item':
      return [bold(preview.title), ...(preview.png ? [image(preview.png)] : []), plain(preview.facts.join(FACT_SEPARATOR))];
    case 'spriteShared':
      return [plain(preview.use === 'map'
        ? vscode.l10n.t('Sprite {0} is in the shared memory, which this cart uses as map.', preview.sprite)
        : vscode.l10n.t('Sprite {0} is in the shared memory, which this cart uses for other data.', preview.sprite))];
    case 'unreadable':
      return [plain(vscode.l10n.t('The {0} section of {1} has a line that PICO-8 Toolbox cannot read (line {2}).',
        `__${preview.section}__`, cartName, preview.line))];
  }
}

// VS Code decodes the query of a command link twice: it parses the link as a uri, then decodes the query again to
// read the arguments. A ( or ) would end the link's target early.
const commandArgs = (args: unknown[]) =>
  encodeURIComponent(encodeURIComponent(JSON.stringify(args))).replace(/\(/g, '%28').replace(/\)/g, '%29');

interface HoverCart { uri: vscode.Uri; text: string; name: string; included: boolean }

function hoverMarkdown(preview: HoverPreview, cart: HoverCart): vscode.MarkdownString {
  const paragraphs = previewParagraphs(preview, cart.name);
  // The unreadable text names the cart already.
  if (cart.included && preview.kind !== 'unreadable') paragraphs.push(plain(vscode.l10n.t('Cart: {0}', cart.name)));
  // The Sprites tab does not let anyone select a sprite of a part that is not sprites, and for a section it cannot read
  // the view keeps the tab but shows a notice in place of its content, so neither has an item to reveal.
  if (preview.kind === 'item') {
    paragraphs.push(`[${plain(vscode.l10n.t('Show in Cart View'))}](command:${SHOW_IN_CART_VIEW}?${commandArgs([cart.uri.toString(), preview.target])})`);
  }
  const markdown = new vscode.MarkdownString(paragraphs.join('\n\n'));
  markdown.isTrusted = { enabledCommands: [SHOW_IN_CART_VIEW] };
  return markdown;
}

// The uses of the parts and the palette tried are read from the stores at each hover, so that a hover follows the last
// setting (m5 Call 9, m5 palette Call 1).
export class CartHoverProvider implements vscode.HoverProvider {
  constructor(
    private readonly shared: PartUsesStore,
    private readonly palette: PaletteStore,
    private readonly codePalettes: CodePalettes,
    private readonly recent: RecentCarts,
  ) {}

  async provideHover(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover | undefined> {
    const call = callAt(document.lineAt(position.line).text, position.character);
    if (!call) return undefined;
    const cart = await this.cartOf(document);
    if (!cart) return undefined;
    const read = readP8(cart.text);
    if (read.kind !== 'cart') return undefined;
    const uses = this.shared.get(cart.uri);
    const preview = previewNote(read.cart, call, uses) ?? previewFor(read.cart, call, uses, webviewStrings(), await this.paletteOf(cart.uri, call));
    return new vscode.Hover(hoverMarkdown(preview, cart), new vscode.Range(position.line, call.start, position.line, call.end));
  }

  // The cart's current palette (m5 palette Call 1). The picture of a sprite is the one part of a hover that shows a
  // palette (m5 palette Call 20), so only a hover that shows that picture, of a cart with nothing tried, asks
  // PICO-8-LS, and waits 300 ms at most for the answer (m5 palette Call 6): a note asks for no palette, and the item of
  // another call, which draws none, gets the reading that the host has, without a request.
  private async paletteOf(cart: vscode.Uri, call: CallAt): Promise<readonly number[]> {
    const tried = this.palette.get(cart);
    const asks = tried === undefined && call.kind === 'spr';
    return currentPalette(tried, asks ? await this.codePalettes.soon(cart) : this.codePalettes.last(cart));
  }

  // A .lua file has no data of its own: its previews come from a cart that includes it, which is named with its folder
  // when it is in another folder, as in the list of Open Cart View.
  private async cartOf(document: vscode.TextDocument): Promise<HoverCart | undefined> {
    const uri = document.uri;
    if (path.posix.extname(uri.path).toLowerCase() !== '.lua') {
      return { uri, text: document.getText(), name: path.posix.basename(uri.path), included: false };
    }
    if (uri.scheme !== 'file') return undefined;
    const file = chooseCart((await includersOf(uri)).carts, this.recent.list(), process.platform);
    if (file === undefined) return undefined;
    return { uri: vscode.Uri.file(file), text: await readText(file), name: includerName(uri, file).full, included: true };
  }
}
