import type { TextFonts, TextFontShown, WebviewStrings } from '../view/protocol';
import { fontCode, format } from '../view/describe';
import { element, icon, overflows, px } from './dom';

// PICO-8's own font, the last tile, whose code \^f0 every cart has and which is never selected (m7 Call 12).
const PICO8_FONT = { size: 6, code: 0 };

// The text of the cart where PICO-8-LS reads it, which the page draws as fonts; one without PICO-8-LS 0.8.5 shows a
// notice in its place and never comes here. font is the code of the selected font, if any.
export interface TextTabInput {
  text: TextFonts;
  font: number | undefined;
}

// select selects a font by its code, or none, and menu opens the menu of the selection at a point in CSS px of the
// window. addFont asks for the dialog of Add Font…, and generate for Generate. codeButton gives the button that copies
// a font's code, the shell's (m7 Call 12).
export interface TextTabEvents {
  select(font: number | undefined): void;
  menu(at: { x: number; y: number }): void;
  addFont(): void;
  generate(): void;
  codeButton(code: string): HTMLButtonElement;
}

// The Text page (m7 Call 12): the notice of a cart without a font, with Add Font…, or else a tile for each font by code
// and a last one for PICO-8's own font. A tile holds the name of the font's file, a mark where the font has a problem
// or lacks characters, Default on the default font, the size in pixels, and the code, which its button copies. The tools
// hold Add Font…, grey at nine fonts, and Generate while it would change something.
// A font's tile is selected as a tile of the SFX tab is: a click selects it, a click on the page's empty room clears,
// and Up and Down move the selection, from the content, which takes the keys; Escape is the view's. A right-click on a
// font's tile selects it, where it is not, and opens the menu at the pointer; PICO-8's tile opens none.
export class TextTab {
  readonly element = element('div', 'pane text');
  private readonly strings: WebviewStrings;
  private readonly content: HTMLElement;
  private readonly events: TextTabEvents;
  private readonly toolbar: HTMLElement;
  private readonly addButton: HTMLButtonElement;
  private readonly generateButton: HTMLButtonElement;
  private readonly empty: HTMLElement;
  private readonly page = element('div', 'tx');
  private readonly list = element('div', 'tx-fonts');
  private readonly resize = new ResizeObserver(() => this.fit());
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private input: TextTabInput | undefined;
  // The tiles in order, each with the code of its font, none for PICO-8's, and the fonts that they show.
  private tiles: { code: number | undefined; tile: HTMLElement }[] = [];
  private built = '';

  constructor(strings: WebviewStrings, content: HTMLElement, events: TextTabEvents) {
    this.strings = strings;
    this.content = content;
    this.events = events;
    this.addButton = element('button', 'btn secondary', strings.addFont);
    this.addButton.addEventListener('click', () => events.addFont());
    this.generateButton = element('button', 'btn', strings.generate);
    this.generateButton.addEventListener('click', () => events.generate());
    this.toolbar = element('div', 'tx-tools', this.addButton, this.generateButton);

    const add = element('button', 'btn', strings.addFont);
    add.addEventListener('click', () => events.addFont());
    this.empty = element('div', 'notice', element('div', 'nglyph', icon('letter')), element('h2', 'ntitle', strings.noFont),
      element('p', 'ntext', strings.noFontText), add);

    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', strings.tabText);
    this.page.append(this.list);
    // A click on a code copies it and selects nothing; one on PICO-8's tile does nothing.
    this.page.addEventListener('click', event => {
      const target = event.target as Element, tile = target.closest('.tx-font');
      if (target.closest('.codebtn')) return;
      if (tile === null) {
        if (this.input?.font !== undefined) events.select(undefined);
        return;
      }
      const code = this.tiles.find(each => each.tile === tile)?.code;
      if (code !== undefined) events.select(code);
    });
    this.list.addEventListener('contextmenu', event => {
      const tile = (event.target as Element).closest('.tx-font');
      if (tile === null) return;
      event.preventDefault();
      const code = this.tiles.find(each => each.tile === tile)?.code;
      if (code === undefined) return;
      if (code !== this.input?.font) events.select(code);
      events.menu({ x: event.clientX, y: event.clientY });
    });
    this.element.append(this.empty, this.page);
    this.resize.observe(this.page);
    content.addEventListener('keydown', this.onKey);
  }

  tools(): HTMLElement[] {
    return [this.toolbar];
  }

  render(input: TextTabInput): void {
    this.input = input;
    const { text, font } = input;
    const none = text.fonts.length === 0;
    this.empty.hidden = !none;
    this.page.hidden = none;
    this.addButton.disabled = !text.canAdd;
    this.generateButton.hidden = !text.generate;
    // The tiles are built again only for other fonts, so that a code just copied keeps its check. A gap between two tiles
    // is an element of its own, which gives way with them in a content too low (the stylesheet).
    const key = JSON.stringify([text.fonts, text.default]);
    if (key !== this.built) {
      this.built = key;
      this.tiles = [
        ...text.fonts.map(shown => ({ code: shown.code, tile: this.tile(shown, shown.code === text.default) })),
        { code: undefined, tile: this.tile(undefined, false) },
      ];
      this.list.replaceChildren(...this.tiles.flatMap(({ tile }, i) => (i === 0 ? [tile] : [element('div', 'tx-gap'), tile])));
    }
    for (const { code, tile } of this.tiles) if (code !== undefined) tile.setAttribute('aria-selected', String(code === font));
    this.fit();
  }

  dispose(): void {
    this.resize.disconnect();
    this.content.removeEventListener('keydown', this.onKey);
  }

  // The tile of a font, or of PICO-8's own font for none. A font whose file has a problem has no size, and its column
  // stays.
  private tile(font: TextFontShown | undefined, isDefault: boolean): HTMLElement {
    const { strings } = this;
    const name = element('span', 'tx-name', font?.name ?? strings.pico8Font);
    name.dataset.text = name.textContent ?? '';
    const size = font === undefined ? PICO8_FONT.size : font.size;
    const parts: HTMLElement[] = [name];
    if (font !== undefined && (font.problem !== undefined || font.missing.length > 0)) parts.push(element('span', 'tx-mark', icon('alert')));
    if (isDefault) parts.push(element('span', 'tx-tag', strings.fontDefault));
    parts.push(element('span', 'tx-size', size === undefined ? '' : format(strings.fontPixels, size)));
    parts.push(this.events.codeButton(fontCode(font?.code ?? PICO8_FONT.code)));
    const tile = element('div', 'tx-font', ...parts);
    tile.setAttribute('role', 'option');
    if (font === undefined) tile.setAttribute('aria-disabled', 'true');
    return tile;
  }

  // The sizes take one column, of the width of the widest, so that the codes after them share their left edge, and a
  // name that ends in an ellipsis has its whole name as its tooltip (m7 Call 12). A hidden page has no layout and keeps
  // its fit.
  private fit(): void {
    if (this.element.hidden || this.page.hidden) return;
    const sizes = Array.from(this.list.querySelectorAll<HTMLElement>('.tx-size'));
    for (const size of sizes) size.style.width = '';
    const widest = Math.ceil(Math.max(0, ...sizes.map(size => size.getBoundingClientRect().width)));
    for (const size of sizes) size.style.width = px(widest);
    this.list.querySelectorAll<HTMLElement>('.tx-name').forEach(name => {
      if (overflows(name)) name.title = name.dataset.text ?? '';
      else name.removeAttribute('title');
    });
  }

  // Up and Down step from font to font, and with none selected select the first; past either end the selection stays.
  private key(event: KeyboardEvent): void {
    const input = this.input, step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 || !input || this.element.hidden || this.page.hidden || event.target !== this.content || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const codes = input.text.fonts.map(font => font.code), at = input.font === undefined ? -1 : codes.indexOf(input.font);
    const next = at < 0 ? codes[0] : codes[Math.max(0, Math.min(codes.length - 1, at + step))];
    if (next !== input.font) this.events.select(next);
  }
}
