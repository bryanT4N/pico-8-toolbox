import * as path from 'path';
import * as vscode from 'vscode';
import { readP8 } from '../cart/p8';
import { callAt } from '../code/calls';
import { chooseCart } from '../code/includes';
import { includersOf, readText } from '../commands/openCartView';
import { SHOW_IN_CART_VIEW } from '../commands/showInCartView';
import { RevealTarget } from '../view/protocol';
import { RecentCarts } from '../view/recent';
import { SharedRegionStore } from '../view/sharedRegion';
import { HoverPreview, previewFor } from './preview';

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

function songText(preview: Extract<HoverPreview, { kind: 'music' }>): string | undefined {
  if (preview.off) return vscode.l10n.t('No channel of pattern {0} is on.', preview.pattern);
  const song = preview.song;
  if (!song) return undefined;
  if (song.first === song.last) {
    return song.loopTo !== null ? vscode.l10n.t('Song: pattern {0}, loops', song.first) : vscode.l10n.t('Song: pattern {0}, stops', song.first);
  }
  return song.loopTo !== null
    ? vscode.l10n.t('Song: patterns {0}–{1}, loops', song.first, song.last)
    : vscode.l10n.t('Song: patterns {0}–{1}, stops', song.first, song.last);
}

function previewParagraphs(preview: HoverPreview, cartName: string): string[] {
  switch (preview.kind) {
    case 'sprite': {
      const flags = [0, 1, 2, 3, 4, 5, 6, 7].filter(i => (preview.flags >> i) & 1);
      return [
        bold(vscode.l10n.t('Sprite {0}', preview.sprite)),
        image(preview.png),
        ...(flags.length > 0 ? [plain(vscode.l10n.t('Flags: {0}', flags.join(vscode.l10n.t(', '))))] : []),
      ];
    }
    case 'spriteShared':
      return [plain(vscode.l10n.t('Sprite {0} is in the shared region, which is set to Map for this cart (map rows 32–63).', preview.sprite))];
    case 'sfx': {
      const loop = preview.loop;
      const facts = [
        vscode.l10n.t('Speed {0}', preview.speed),
        ...(loop.kind === 'loop' ? [vscode.l10n.t('Loop {0}–{1}', loop.start, loop.end)] : []),
        ...(loop.kind === 'length' ? [vscode.l10n.t('Length {0}', loop.notes)] : []),
      ];
      return [
        [bold(vscode.l10n.t('SFX {0}', preview.sfx)), ...facts.map(plain)].join(plain(vscode.l10n.t(' · '))),
        preview.png ? image(preview.png) : plain(vscode.l10n.t('Waveform instrument')),
      ];
    }
    case 'music': {
      const song = songText(preview);
      return [bold(vscode.l10n.t('Pattern {0}', preview.pattern)), ...(song === undefined ? [] : [plain(song)])];
    }
    case 'unreadable':
      return [plain(vscode.l10n.t('The {0} section of {1} has a line that PICO-8 Toolbox cannot read (line {2}).',
        `__${preview.section}__`, cartName, preview.line))];
  }
}

// The sprite tab does not let anyone select a sprite of the shared region while it is set to Map, and for a section it
// cannot read the view keeps the tab but shows a notice in place of its content, so neither has an item to reveal.
function targetOf(preview: HoverPreview): RevealTarget | undefined {
  switch (preview.kind) {
    case 'sprite': return { tab: 'sprites', sprite: preview.sprite };
    case 'sfx': return { tab: 'sfx', sfx: preview.sfx };
    case 'music': return { tab: 'music', pattern: preview.pattern };
    case 'spriteShared':
    case 'unreadable': return undefined;
  }
}

// VS Code decodes the query of a command link twice: it parses the link as a uri, then decodes the query again to
// read the arguments. A ( or ) would end the link's target early.
const commandArgs = (args: unknown[]) =>
  encodeURIComponent(encodeURIComponent(JSON.stringify(args))).replace(/\(/g, '%28').replace(/\)/g, '%29');

function hoverMarkdown(preview: HoverPreview, cart: vscode.Uri, included: boolean): vscode.MarkdownString {
  const cartName = path.posix.basename(cart.path);
  const paragraphs = previewParagraphs(preview, cartName);
  // The unreadable text names the cart already.
  if (included && preview.kind !== 'unreadable') paragraphs.push(plain(vscode.l10n.t('Cart: {0}', cartName)));
  const target = targetOf(preview);
  if (target) {
    paragraphs.push(`[${plain(vscode.l10n.t('Show in Cart View'))}](command:${SHOW_IN_CART_VIEW}?${commandArgs([cart.toString(), target])})`);
  }
  const markdown = new vscode.MarkdownString(paragraphs.join('\n\n'));
  markdown.isTrusted = { enabledCommands: [SHOW_IN_CART_VIEW] };
  return markdown;
}

export class CartHoverProvider implements vscode.HoverProvider {
  constructor(private readonly shared: SharedRegionStore, private readonly recent: RecentCarts) {}

  async provideHover(document: vscode.TextDocument, position: vscode.Position): Promise<vscode.Hover | undefined> {
    const call = callAt(document.lineAt(position.line).text, position.character);
    if (!call) return undefined;
    const cart = await this.cartOf(document);
    if (!cart) return undefined;
    const read = readP8(cart.text);
    if (read.kind !== 'cart') return undefined;
    const preview = previewFor(read.cart, call, this.shared.get(cart.uri));
    return new vscode.Hover(hoverMarkdown(preview, cart.uri, cart.included), new vscode.Range(position.line, call.start, position.line, call.end));
  }

  // A .lua file has no data of its own: its previews come from a cart in its folder that includes it.
  private async cartOf(document: vscode.TextDocument): Promise<{ uri: vscode.Uri; text: string; included: boolean } | undefined> {
    if (path.posix.extname(document.uri.path).toLowerCase() !== '.lua') return { uri: document.uri, text: document.getText(), included: false };
    if (document.uri.scheme !== 'file') return undefined;
    const file = chooseCart(await includersOf(document.uri), this.recent.list(), process.platform);
    return file === undefined ? undefined : { uri: vscode.Uri.file(file), text: await readText(file), included: true };
  }
}
