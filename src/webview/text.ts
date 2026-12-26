import { FLAGS, MAP, SHARED, sfxBase } from '../cart/memory';
import { blankRuns, NOTES } from '../cart/runs';
import type { Run } from '../cart/runs';
import { CODE_BYTES, CODE_TOKENS } from '../text/codeSize';
import type { TextFileShown, TextFontShown, TextShown, WebviewStrings } from '../view/protocol';
import { fontCode, format } from '../view/describe';
import { element, icon, overflows, px } from './dom';
import { iconButton } from './tools';

// PICO-8's own font, the last tile, whose code \^f0 every cart has and which is never selected (m7 Call 12).
const PICO8_FONT = { size: 6, code: 0 };

// The text of the cart, which the page draws as fonts and as the room that it takes, the memory of the cart, whether its
// graphics and its sound cannot be read, and the code of the selected font, if any.
export interface TextTabInput {
  text: TextShown;
  memory: Uint8Array;
  unreadable: { graphics: boolean; sound: boolean };
  font: number | undefined;
}

// What a stretch of a bar of the room shows, and the share of the bar that it takes.
type Kind = 'used' | 'text' | 'blank';
type Piece = [Kind, number];
const COLOURS: Record<Kind, string> = { used: 'var(--room-used)', text: 'var(--room-text)', blank: 'transparent' };
// The bytes of a cell of the bars of the sprites, the shared memory and the map, the fewest of a blank run, and the sfx.
const CELL = 32, SFX_COUNT = 64;

// A bar's colours as stops of a gradient, so that they follow the theme.
function gradient(pieces: readonly Piece[]): string {
  const merged: Piece[] = [];
  for (const [kind, share] of pieces) {
    if (share <= 0) continue;
    const last = merged[merged.length - 1];
    if (last !== undefined && last[0] === kind) last[1] += share;
    else merged.push([kind, share]);
  }
  const percent = (share: number) => `${Math.round(share * 1e5) / 1e3}%`;
  let at = 0;
  const stops = merged.map(([kind, share]) => {
    const stop = `${COLOURS[kind]} ${percent(at)} ${percent(at + share)}`;
    at += share;
    return stop;
  });
  return `linear-gradient(to right, ${stops.join(', ')})`;
}

// The bars of the room (m7 room, m7 review F4): the tokens, of the 8,192 that PICO-8 runs, and the code, of the compressed
// bytes that PICO-8 exports, each with the cart's own and then the text's, up to the limit; then the memory in its order,
// sprites 0–127, the shared memory, map rows 0–31 and the notes of the 64 sfx, each of 4,096 bytes. A byte is blank where a
// blank run holds it, the text's where the export puts glyph data there, and used otherwise; a cell shows what most of its
// bytes are, the text where it ties.
function roomBars(memory: Uint8Array, text: TextShown): Piece[][] {
  const kinds = new Uint8Array(memory.length), KIND: Kind[] = ['used', 'blank', 'text'];
  const mark = (runs: readonly Run[], kind: number) => runs.forEach(run => kinds.fill(kind, run.address, run.address + run.length));
  mark(blankRuns(memory), 1);
  mark(text.room?.runs ?? [], 2);
  const cell = (from: number, to: number, share: number): Piece => {
    const counts = [0, 0, 0];
    for (let i = from; i < to; i++) counts[kinds[i]]++;
    const most = counts[2] > 0 && counts[2] >= Math.max(counts[0], counts[1]) ? 2 : counts[0] >= counts[1] ? 0 : 1;
    return [KIND[most], share];
  };
  const part = (from: number, to: number) => Array.from({ length: (to - from) / CELL }, (_, k) => cell(from + k * CELL, from + (k + 1) * CELL, CELL / (to - from)));
  const ofLimit = (own: number, added: number, limit: number): Piece[] => {
    const used = Math.min(1, own / limit), all = Math.min(1, (own + added) / limit);
    return [['used', used], ['text', all - used], ['blank', 1 - all]];
  };
  const { room } = text;
  return [
    ofLimit(room?.tokens.own ?? 0, room?.tokens.text ?? 0, CODE_TOKENS), ofLimit(room?.own ?? 0, room?.text ?? 0, CODE_BYTES),
    part(0, SHARED), part(SHARED, MAP), part(MAP, FLAGS),
    Array.from({ length: SFX_COUNT }, (_, sfx) => cell(sfxBase(sfx), sfxBase(sfx) + NOTES, 1 / SFX_COUNT)),
  ];
}

// select selects a font by its code, or none, and menu opens the menu of the selection at a point in CSS px of the
// window. addFont and addTexts ask for the dialogs of Add Font… and Add Text File…, and removeText takes off the text file of
// this name in the record. codeButton gives the button that copies a font's code, the shell's (m7 Call 12).
export interface TextTabEvents {
  select(font: number | undefined): void;
  menu(at: { x: number; y: number }): void;
  addFont(): void;
  addTexts(): void;
  removeText(file: string): void;
  codeButton(code: string): HTMLButtonElement;
}

// The Text page (m7 Call 12, m7 flow Call 10, m7 room): a tile for each font by code and a last one for PICO-8's own font,
// which a cart without a font has alone, under them a cell for each text file, and at the foot of the page the bars of the room
// that the text takes. A tile holds the name of the font's file, a mark where the font is not found or lacks characters, Default
// on the default font, the size in pixels, and the code, which its button copies. A cell holds the name of the text file, with
// its path as the tooltip, a mark where it cannot be read, and the button that removes it. The tools are Add Font…, grey at
// nine fonts, and Add Text File…, grey without one.
// A font's tile is selected as a tile of the SFX tab is: a click selects it, a click elsewhere on the page clears, and Up
// and Down move the selection, from the content, which takes the keys; Escape is the view's. A right-click on a
// font's tile selects it, where it is not, and opens the menu at the pointer; PICO-8's tile opens none.
export class TextTab {
  readonly element = element('div', 'pane text');
  private readonly strings: WebviewStrings;
  private readonly content: HTMLElement;
  private readonly events: TextTabEvents;
  private readonly toolbar: HTMLElement;
  private readonly addButton: HTMLButtonElement;
  private readonly addTextsButton: HTMLButtonElement;
  private readonly page = element('div', 'tx');
  private readonly list = element('div', 'tx-fonts');
  // The text files: their caption, the cells, and a last one that tells of the files for which there is no room.
  private readonly files = element('div', 'tx-files');
  private readonly caption: HTMLElement;
  private readonly more = element('div', 'tx-more');
  // The room, its names over its bars in a grid of six columns: the tokens, the code, the sprites, the shared memory, the map,
  // the sfx.
  private readonly room = element('div', 'tx-room');
  private readonly bars: HTMLElement[];
  private readonly resize = new ResizeObserver(() => this.fit());
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private input: TextTabInput | undefined;
  // The tiles in order, each with the code of its font, none for PICO-8's, and the fonts that they show.
  private tiles: { code: number | undefined; tile: HTMLElement }[] = [];
  private built = '';
  private cells: { text: TextFileShown; cell: HTMLElement }[] = [];
  private builtTexts = '';

  constructor(strings: WebviewStrings, content: HTMLElement, events: TextTabEvents) {
    this.strings = strings;
    this.content = content;
    this.events = events;
    this.addButton = element('button', 'btn secondary', strings.addFont);
    this.addButton.addEventListener('click', () => events.addFont());
    this.addTextsButton = element('button', 'btn secondary', strings.addTexts);
    this.addTextsButton.addEventListener('click', () => events.addTexts());
    this.toolbar = element('div', 'tx-tools', this.addButton, this.addTextsButton);

    this.list.setAttribute('role', 'listbox');
    this.list.setAttribute('aria-label', strings.tabText);
    const names = [strings.roomTokens, strings.roomCode, strings.tabSprites, strings.roomShared, strings.tabMap, strings.tabSfx];
    this.bars = names.map(() => element('div', 'rb'));
    this.room.append(...names.map(name => element('span', 'rl', name)), ...this.bars);
    this.caption = element('div', 'tx-caption', strings.textFiles);
    this.files.setAttribute('role', 'group');
    this.files.setAttribute('aria-label', strings.textFiles);
    this.page.append(this.list, this.files, this.room);
    // A click on a button, as on a code, which it copies, selects nothing; one on PICO-8's tile does nothing.
    this.page.addEventListener('click', event => {
      const target = event.target as Element, tile = target.closest('.tx-font');
      if (target.closest('button')) return;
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
    this.element.append(this.page);
    this.resize.observe(this.page);
    content.addEventListener('keydown', this.onKey);
  }

  tools(): HTMLElement[] {
    return [this.toolbar];
  }

  render(input: TextTabInput): void {
    this.input = input;
    const { text, font, memory, unreadable } = input;
    this.addButton.disabled = !text.canAdd;
    this.addTextsButton.disabled = text.fonts.length === 0;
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
    const textsKey = JSON.stringify(text.texts);
    if (textsKey !== this.builtTexts) {
      this.builtTexts = textsKey;
      this.cells = text.texts.map(shown => ({ text: shown, cell: this.cell(shown) }));
      this.files.replaceChildren(this.caption, ...this.cells.map(({ cell }) => cell), this.more);
    }
    // Red where the cart is over a limit: the bar of the tokens over the tokens, the others over the compressed bytes or the
    // characters of the code that PICO-8 exports (m7 review F4). Dimmed where what a bar shows is not known, the tokens and the
    // code without the room and the memory of a section that cannot be read, and the memory of a cart whose code calls cstore,
    // whose blank parts the export does not fill with glyph data (m7 review F3).
    const { over, room } = text, isFull = over?.bytes !== undefined || over?.characters !== undefined;
    const graphics = unreadable.graphics || room?.stores === true, sound = unreadable.sound || room?.stores === true;
    const off = [room === undefined, room === undefined, graphics, graphics, graphics, sound];
    roomBars(memory, text).forEach((pieces, k) => {
      const bar = this.bars[k];
      bar.style.backgroundImage = gradient(pieces);
      bar.classList.toggle('over', k === 0 ? over?.tokens !== undefined : isFull);
      bar.classList.toggle('off', off[k]);
    });
    this.fit();
  }

  dispose(): void {
    this.resize.disconnect();
    this.content.removeEventListener('keydown', this.onKey);
  }

  // The tile of a font, or of PICO-8's own font for none. A font that is not found has no size, and its column stays.
  private tile(font: TextFontShown | undefined, isDefault: boolean): HTMLElement {
    const { strings } = this;
    const name = element('span', 'tx-name', font?.name ?? strings.pico8Font);
    name.dataset.text = name.textContent ?? '';
    const size = font === undefined ? PICO8_FONT.size : font.size;
    const parts: HTMLElement[] = [name];
    if (font !== undefined && (font.size === undefined || font.missing.length > 0)) parts.push(element('span', 'tx-mark', icon('alert')));
    if (isDefault) parts.push(element('span', 'tx-tag', strings.fontDefault));
    parts.push(element('span', 'tx-size', size === undefined ? '' : format(strings.fontPixels, size)));
    parts.push(this.events.codeButton(fontCode(font?.code ?? PICO8_FONT.code)));
    const tile = element('div', 'tx-font', ...parts);
    tile.setAttribute('role', 'option');
    if (font === undefined) tile.setAttribute('aria-disabled', 'true');
    return tile;
  }

  // The removal takes the cell away, so the keys go back to the content.
  private cell({ file, name, path, fault }: TextFileShown): HTMLElement {
    const remove = iconButton('close', this.strings.removeText, () => {
      this.events.removeText(file);
      this.content.focus({ preventScroll: true });
    });
    const mark = fault === undefined ? [] : [element('span', 'tx-mark', icon('alert'))];
    const cell = element('div', 'tx-file', element('span', 'tx-name', name), ...mark, remove);
    cell.title = path;
    return cell;
  }

  // The text files take as many whole rows as the fonts leave at their full height, and one at least, for which the fonts give
  // way as far as they can (the stylesheet). Where these do not hold all of them, the last cell tells how many more there are,
  // whose names are its tooltip, and a file that cannot be read keeps its cell before the others.
  private fitTexts(): void {
    const { files, cells, more, strings } = this;
    files.hidden = cells.length === 0;
    if (files.hidden) return;
    cells.forEach(({ cell }) => { cell.hidden = false; });
    const style = getComputedStyle(files), page = getComputedStyle(this.page), columns = style.gridTemplateColumns.split(' ').length;
    const height = this.page.clientHeight - parseFloat(page.paddingTop) - parseFloat(page.paddingBottom) - parseFloat(style.marginTop)
      - this.caption.offsetHeight - this.room.offsetHeight;
    const fonts = (size: 'flexBasis' | 'minHeight') => Array.from(this.list.children).reduce((sum, child) => sum + parseFloat(getComputedStyle(child)[size]), 0);
    const rowsUnder = (taken: number) => Math.floor((height - taken) / (parseFloat(style.rowGap) + cells[0].cell.offsetHeight));
    const places = columns * Math.max(rowsUnder(fonts('flexBasis')), Math.min(1, rowsUnder(fonts('minHeight'))));
    const isWhole = cells.length <= places, isFaulty = ({ text }: { text: TextFileShown }) => Number(text.fault !== undefined);
    const kept = new Set(isWhole ? cells : [...cells].sort((a, b) => isFaulty(b) - isFaulty(a)).slice(0, places - 1)), left = cells.filter(each => !kept.has(each));
    files.hidden = !isWhole && places < 2;
    left.forEach(({ cell }) => { cell.hidden = true; });
    more.hidden = isWhole;
    more.textContent = format(strings.moreTexts, left.length);
    more.title = left.map(({ text }) => text.name).join(strings.listSeparator);
  }

  // The sizes take one column, of the width of the widest, so that the codes after them share their left edge, and a
  // name that ends in an ellipsis has its whole name as its tooltip (m7 Call 12), as has a name of a bar of the room. A
  // hidden page has no layout and keeps its fit.
  private fit(): void {
    if (this.element.hidden) return;
    const sizes = Array.from(this.list.querySelectorAll<HTMLElement>('.tx-size'));
    for (const size of sizes) size.style.width = '';
    const widest = Math.ceil(Math.max(0, ...sizes.map(size => size.getBoundingClientRect().width)));
    for (const size of sizes) size.style.width = px(widest);
    this.fitTexts();
    this.list.querySelectorAll<HTMLElement>('.tx-name').forEach(name => {
      if (overflows(name)) name.title = name.dataset.text ?? '';
      else name.removeAttribute('title');
    });
    this.room.querySelectorAll<HTMLElement>('.rl').forEach(name => {
      if (overflows(name)) name.title = name.textContent ?? '';
      else name.removeAttribute('title');
    });
  }

  // Up and Down step from font to font, and with none selected select the first; past either end the selection stays.
  private key(event: KeyboardEvent): void {
    const input = this.input, step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step === 0 || !input || this.element.hidden || event.target !== this.content || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    const codes = input.text.fonts.map(font => font.code), at = input.font === undefined ? -1 : codes.indexOf(input.font);
    const next = at < 0 ? codes[0] : codes[Math.max(0, Math.min(codes.length - 1, at + step))];
    if (next !== input.font) this.events.select(next);
  }
}
