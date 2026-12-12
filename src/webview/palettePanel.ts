import type { PaletteData, WebviewStrings } from '../view/protocol';
import { colourHex, HIDDEN_COLOURS, samePalette, STANDARD_PALETTE } from '../cart/palette';
import { format } from '../view/describe';
import { ARROW_STEPS } from '../view/viewState';
import { clamp, element, icon, overflows, px } from './dom';
import { panelFrame, PanelFrame } from './sheetPanel';
import { iconButton } from './tools';

// toggle asks the host to expand or collapse the panel. select selects a cell of the current palette by its entry, and
// pick asks to try a standard or a hidden colour in the selected cell; applyAll asks to try colours 0–15, or with hidden
// 128–143, as the whole palette, and revert to give up the try; write asks to write the palette tried to the code, and
// copyCall to copy the pal call of the current palette; showCode opens the code at its first setting call (m5 palette
// Calls 8, 12, 14, 15, 17 and 19). menu opens the menu of a cell of the current palette at a point, after a right-click
// has selected the cell, and copyPalt copies the palt calls of the current transparent colours (m6 Calls 6 and 8).
// showTransparency asks to press or release Show Transparency (m6 Call 9). tryPreset asks to try the colours of a saved
// preset as the whole palette, savePreset to save the current palette in a slot, empty or saved, and clearPreset to
// empty a slot, the slot counted from 0 (m6 Call 15).
export interface PaletteEvents {
  toggle(): void;
  select(entry: number): void;
  pick(colour: number): void;
  applyAll(hidden: boolean): void;
  revert(): void;
  write(): void;
  copyCall(): void;
  showCode(): void;
  menu(entry: number, at: { x: number; y: number }, cell: HTMLButtonElement): void;
  copyPalt(): void;
  showTransparency(on: boolean): void;
  tryPreset(slot: number): void;
  savePreset(slot: number): void;
  clearPreset(slot: number): void;
}

// palette is the cart's palette, of which the panel shows the current one; expanded says that its body shows, where the
// host shows the panel expanded and the pane has room for the body (m5 palette Call 10, m5 image Call 6); entry is the
// selected cell of the current palette, if any (m5 palette Call 12); showTransparency is the state of the switch (m6
// Call 9); presets are the four palette presets, each 16 palette values or null (m6 Call 15).
export interface PalettePanelInput {
  palette: PaletteData;
  expanded: boolean;
  entry: number | undefined;
  showTransparency: boolean;
  presets: readonly (readonly number[] | null)[];
}

// A slot of the presets as last built: what it holds, as JSON, and its block, or its button where it is empty, with the
// title and the tick of the block.
interface PresetSlot { key: string; node: HTMLElement; name?: HTMLElement; tick?: HTMLElement }

// The panel's last line (m5 palette Call 14, m6 Call 5): its sentence, a link to the first setting call where it says
// that the code sets the palette or the transparent colours, and while either is tried its buttons: where colours are
// tried, Write to Code, which brings the palette tried to the code, or else Copy pal Call; where transparent colours are
// tried, Copy palt Call; and the tooltip of Revert after them.
interface LastLine { sentence?: { words: string; link: boolean }; buttons?: LastButtons }
interface LastButtons { colours?: 'write' | 'copy'; palt: boolean; revert: string }

// Not tried, the sentence says where the palette and its transparent colours come from. Tried, it says that they differ
// from what shows without a try, where the code was read; where either reading cannot be read or needs PICO-8-LS, the
// sentence stays as it is, as the tool cannot tell that they differ, and the palette's comes first. Code that was not
// read gets no sentence, as the tool cannot tell either (m5 palette Calls 9 and 14, m6 Call 5). The sentence names no
// file and no line: line 3 of the info bar names those of the calls that set a selected colour, and a place here as
// well would read as contradicting it (import fixes brief 2).
function lastLine(palette: PaletteData, strings: WebviewStrings): LastLine {
  const { tried, canWrite, code, transparencyTried, codeTransparency } = palette;
  const setByCode = code.kind === 'set' || codeTransparency.kind === 'set';
  const revert = setByCode ? strings.revertToCode : strings.revertToStandard;
  const colours: LastButtons['colours'] = tried ? (canWrite ? 'write' : 'copy') : undefined;
  const buttons: LastLine = tried || transparencyTried ? { buttons: { colours, palt: transparencyTried, revert } } : {};
  const says = (words: string, link = false): LastLine => ({ sentence: { words, link }, ...buttons });
  if (code.kind === 'unreadable') return says(strings.codeUnreadable);
  if (code.kind === 'needsLs') return says(strings.paletteNeedsLs);
  if (code.kind === 'notRead') return buttons;
  if (codeTransparency.kind === 'unreadable') return says(strings.transparencyUnreadable);
  if (tried || transparencyTried) return says(strings.differsFromCode);
  return setByCode ? says(strings.setByCode, true) : says(strings.codeSetsNone);
}

// The cells of a group, the children of node in rows of columns, are one stop of the Tab key: the cell that last had the
// focus, at first the first, which firstStop makes so. The arrows without a modifier move the focus among them and stop
// at the edges; every other key goes on to the document, Alt with an arrow among them, which acts on what the info bar
// shows (m5 palette Calls 12 and 16). The cells are read at each event, so that node may be given others. A grid of
// colours is such a group, and so is the lower strip of an image, in one row (m6 design 3.4).
export function roving(node: HTMLElement, columns: number): HTMLElement {
  const cells = () => Array.from(node.children) as HTMLElement[];
  node.addEventListener('focusin', event => {
    for (const cell of cells()) cell.tabIndex = cell === event.target ? 0 : -1;
  });
  node.addEventListener('keydown', event => {
    const all = cells(), step = ARROW_STEPS[event.key], at = all.indexOf(event.target as HTMLElement);
    if (!step || at < 0 || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return;
    event.preventDefault();
    event.stopPropagation();
    const across = Math.min(columns, all.length), x = (at % across) + step.x, y = Math.floor(at / across) + step.y;
    if (x >= 0 && x < across && y >= 0 && y < Math.ceil(all.length / across)) all[y * across + x]?.focus();
  });
  return node;
}

export function firstStop(cells: readonly HTMLElement[]): void {
  cells.forEach((cell, at) => { cell.tabIndex = at === 0 ? 0 : -1; });
}

// A grid of 8 × 2 cells, as the Palette panel's groups and the popup of an image's lower strip hold (m6 Call 17).
export function grid(cells: HTMLButtonElement[]): HTMLElement {
  firstStop(cells);
  return roving(element('div', 'pgrid', ...cells), 8);
}

// The tag of a cell of number n that shows colour, which names the colour shown as well where it is another (m5 palette
// Call 16); the lower strip of an image names the entry of a segment by it (m6 design 3.2).
export function cellTag(n: number, colour: number): string {
  const hex = colourHex(colour);
  return n === colour ? `${n} ${hex}` : `${n}: ${colour} ${hex}`;
}

// Place a hover tag for target above it where under is false and below it where true, clipped inside body at the sides,
// so it covers no cell; the text comes from target's dataset (m5 palette Call 16).
export function placeTag(tag: HTMLElement, body: HTMLElement, target: HTMLElement, under: boolean): void {
  const bodyRect = body.getBoundingClientRect(), box = target.getBoundingClientRect();
  tag.textContent = target.dataset.tag ?? '';
  tag.hidden = false;
  tag.classList.toggle('under', under);
  tag.style.top = px((under ? box.bottom : box.top) - bodyRect.top);
  tag.style.left = px(clamp(box.left - bodyRect.left, 0, bodyRect.width - tag.getBoundingClientRect().width));
}

// A cell of number n that shows colour, labelled for a screen reader by line 1 of its info (m5 palette Call 16); the
// cells of the popup of an image's lower strip are painted so as well (m6 design 3.4).
export function paintCell(cell: HTMLButtonElement, n: number, colour: number, strings: WebviewStrings): HTMLButtonElement {
  const hex = colourHex(colour);
  cell.style.background = hex;
  cell.setAttribute('aria-label', n === colour ? format(strings.colour, n, hex) : format(strings.colourShown, n, colour, hex));
  return cell;
}

// A grid under its label row, which holds the title with its tick and what follows them at its right (m5 palette Call
// 11, m6 design 4).
function block(title: HTMLElement[], cells: HTMLButtonElement[], ...after: HTMLElement[]): HTMLElement {
  return element('div', 'pblock', element('div', 'plabel', ...title, ...after), grid(cells));
}

// The tick after the title of a group, which shows where the group holds the current palette (m6 Call 15).
const tick = () => element('span', 'pcheck', icon('tick'));

// The Palette panel under the sprite sheet (m5 design 4.5): the sixteen colours of the current palette in its header
// row, with Show Transparency at its right end (m6 Call 9), and in its body the current palette, then the standard and
// the hidden colours side by side, each with Apply All, and a last line that says where the current palette stands
// against the code, with the buttons of a try. Right of the groups lie the four presets, two rows of two, the first
// beside the current palette and the second beside the standard and the hidden colours, which the body clips at its
// right edge where it is narrow (m6 design 4). The cells are made once, and those of the current palette are painted
// again at each show, so that a show leaves the focus where it is. content is the content of the view, which takes the
// keys where a show takes away the control that had them.
export class PalettePanel {
  readonly element: HTMLElement;
  readonly head: HTMLElement;
  readonly body: HTMLElement;
  private readonly frame: PanelFrame;
  private readonly swatches: HTMLElement[];
  private readonly showSwitch: HTMLButtonElement;
  private readonly current: HTMLButtonElement[];
  private readonly line = element('div', 'pline');
  private readonly tag = element('div', 'htag');
  // The labels of the three blocks and the sentence of the last line, which fit measures with the titles of the saved
  // presets, and the line as last built.
  private readonly labels: HTMLElement[] = [];
  private readonly standardTick = tick();
  private readonly hiddenTick = tick();
  private readonly presetRows = [element('div', 'ppresets r1'), element('div', 'ppresets r2')];
  private readonly presetSlots: PresetSlot[] = [];
  private sentence: HTMLElement | undefined;
  private shownLine = '';
  // The cell under the pointer, whose tag a show words again.
  private hovered: HTMLButtonElement | undefined;

  constructor(private readonly strings: WebviewStrings, private readonly content: HTMLElement, private readonly events: PaletteEvents) {
    this.swatches = Array.from({ length: 16 }, () => element('span', 'sw'));
    const swatches = element('span', 'swatches', ...this.swatches);
    swatches.setAttribute('aria-hidden', 'true');
    this.frame = panelFrame(strings.palette, () => events.toggle(), swatches);
    this.element = this.frame.element;
    this.element.classList.add('palette');
    this.head = this.frame.head;
    this.body = this.frame.body;
    // Show Transparency is a switch at the right end of the header row, outside the toggle, so that it works while the
    // panel is collapsed (m6 Call 9).
    this.showSwitch = iconButton('chequer', strings.showTransparency, () => events.showTransparency(this.showSwitch.getAttribute('aria-pressed') !== 'true'));
    this.frame.controls.append(this.showSwitch);
    this.current = Array.from({ length: 16 }, (_, entry) => this.currentCell(entry));
    const applyAll = (hidden: boolean) => {
      const button = element('button', 'lbtn', strings.applyAll);
      button.title = hidden ? strings.applyHidden : strings.applyStandard;
      button.addEventListener('click', () => events.applyAll(hidden));
      return button;
    };
    const label = (words: string) => {
      const name = this.title(words);
      this.labels.push(name);
      return name;
    };
    this.tag.hidden = true;
    this.tag.setAttribute('aria-hidden', 'true');
    // The groups lie in the order of the Tab key: the current palette, the standard and the hidden colours, then the
    // presets row by row.
    const groups = element('div', 'pgroups',
      block([label(strings.currentPalette)], this.current),
      element('div', 'prow',
        block([label(strings.standardColours), this.standardTick], this.picks(STANDARD_PALETTE), applyAll(false)),
        block([label(strings.hiddenColours), this.hiddenTick], this.picks(HIDDEN_COLOURS), applyAll(true))),
      ...this.presetRows);
    this.body.append(groups, this.line, this.tag);
  }

  show({ palette, expanded, entry, showTransparency, presets }: PalettePanelInput): void {
    this.frame.show(expanded);
    this.showSwitch.setAttribute('aria-pressed', String(showTransparency));
    palette.current.forEach((colour, n) => {
      this.swatches[n].style.background = colourHex(colour);
      this.paint(this.current[n], n, colour).setAttribute('aria-pressed', String(n === entry));
      this.current[n].classList.toggle('clear', palette.transparent[n]);
    });
    this.showPresets(presets);
    const holds = (colours: readonly number[] | null) => colours !== null && samePalette(colours, palette.current);
    this.standardTick.classList.toggle('on', holds(STANDARD_PALETTE));
    this.hiddenTick.classList.toggle('on', holds(HIDDEN_COLOURS));
    this.presetSlots.forEach(({ tick: own }, slot) => own?.classList.toggle('on', holds(presets[slot])));
    this.showLine(palette);
    // The tag names what the cell under the pointer shows now, and goes with the body.
    if (expanded && this.hovered) this.showTag(this.hovered);
    else this.hideTag();
  }

  // The sentence of the last line, and a label that a font leaves no room beside Apply All, end in an ellipsis where they
  // are wider than their boxes, and have their words as their tooltips only then, as a line of the info bar (m5 palette
  // Call 14, m5 palette Ruling 15). The tab measures them each time it lays itself out, which it does at each render,
  // among them those of a show, of a new font and of a new ratio, and at each new width; the presets that the body clips
  // are worked out then as well.
  fit(): void {
    const presets = this.presetSlots.flatMap(slot => (slot.name ? [slot.name] : []));
    for (const part of [...this.labels, ...presets, ...(this.sentence ? [this.sentence] : [])]) {
      if (overflows(part)) part.title = part.dataset.text ?? '';
      else part.removeAttribute('title');
    }
    this.clipPresets();
  }

  // A group of the presets wholly past the right edge of the body, which clips it, cannot be seen, so it leaves the
  // order of the Tab key, and one cut part way stays (m6 Ruling 4). A group that leaves it with the focus gives the keys
  // to the content, as a slot built again does.
  private clipPresets(): void {
    if (this.body.hidden) return;
    const edge = this.body.getBoundingClientRect().right;
    for (const { node } of this.presetSlots) {
      const past = node.getBoundingClientRect().left >= edge;
      if (past && node.contains(document.activeElement)) this.content.focus({ preventScroll: true });
      node.inert = past;
    }
  }

  // The title of a block keeps its words in data-text, as the sentence of the last line does.
  private title(words: string): HTMLElement {
    const name = element('span', 'pname', words);
    name.dataset.text = words;
    return name;
  }

  // A slot is built again only when what it holds changes, so that a show leaves the focus where it is, and one built
  // again that had the focus gives the keys to the content, as the last line does. One that held the cell under the
  // pointer takes away its tag, as that cell is gone; the cell that takes its place shows its own when the pointer
  // enters it.
  private showPresets(presets: PalettePanelInput['presets']): void {
    presets.forEach((colours, slot) => {
      const key = JSON.stringify(colours), held = this.presetSlots[slot];
      if (held?.key === key) return;
      const made = this.presetSlot(slot, colours, key);
      const focused = held?.node.contains(document.activeElement) === true;
      if (this.hovered && held?.node.contains(this.hovered)) this.hideTag();
      if (held) held.node.replaceWith(made.node);
      else this.presetRows[slot < 2 ? 0 : 1].append(made.node);
      this.presetSlots[slot] = made;
      if (focused) this.content.focus({ preventScroll: true });
    });
  }

  // A saved slot is a block as the standard colours are, titled Preset n, whose colours are tried in the selected cell,
  // with the icon buttons Replace with Current Palette and Clear, then Apply All, which tries the whole preset; an empty
  // slot is one button of a block's size, Save Current Palette (m6 design 4, m6 Call 15).
  private presetSlot(slot: number, colours: readonly number[] | null, key: string): PresetSlot {
    if (colours === null) {
      const node = element('button', 'pslot', this.strings.savePreset);
      node.addEventListener('click', () => this.events.savePreset(slot));
      return { key, node };
    }
    const name = this.title(format(this.strings.preset, slot + 1)), own = tick();
    const replace = iconButton('save', this.strings.replacePreset, () => this.events.savePreset(slot));
    const clear = iconButton('trash', this.strings.clear, () => this.events.clearPreset(slot));
    const apply = element('button', 'lbtn', this.strings.applyAll);
    apply.addEventListener('click', () => this.events.tryPreset(slot));
    const node = block([name, own], this.picks(colours), replace, clear, apply);
    node.classList.add('ppreset');
    return { key, node, name, tick: own };
  }

  // The cells of a group whose colours a click tries in the selected cell of the current palette: Standard and Hidden
  // Colours and every saved preset, which behave alike (m5 palette Call 15, m6 Call 15).
  private picks(colours: readonly number[]): HTMLButtonElement[] {
    return colours.map(colour => this.paint(this.cell(() => this.events.pick(colour)), colour, colour));
  }

  // A cell is a button, labelled for a screen reader by line 1 of its info, with a tag while the pointer is over it
  // (m5 palette Call 16).
  private cell(press: () => void): HTMLButtonElement {
    const cell = element('button', 'pcell');
    cell.addEventListener('click', press);
    cell.addEventListener('pointerenter', () => this.showTag(cell));
    cell.addEventListener('pointerleave', () => this.hideTag());
    return cell;
  }

  // A cell of the current palette, which alone has a menu, as the transparent colours are those of the current palette
  // (m6 design 2.4). A right-click selects the cell, then opens the menu at the pointer; the menu key of a keyboard gives
  // a point outside the cell, so the menu opens at its lower left (m6 Call 8).
  private currentCell(entry: number): HTMLButtonElement {
    const cell = this.cell(() => this.events.select(entry));
    cell.addEventListener('contextmenu', event => {
      event.preventDefault();
      this.events.select(entry);
      const box = cell.getBoundingClientRect(), { clientX: x, clientY: y } = event;
      const inside = x >= box.left && x < box.right && y >= box.top && y < box.bottom;
      this.events.menu(entry, inside ? { x, y } : { x: box.left, y: box.bottom }, cell);
    });
    return cell;
  }

  // The cell of number n shows colour, which its label and its tag name as well where it is another.
  private paint(cell: HTMLButtonElement, n: number, colour: number): HTMLButtonElement {
    cell.dataset.tag = cellTag(n, colour);
    return paintCell(cell, n, colour, this.strings);
  }

  // The last line is built again only when it changes, so that a show leaves the focus on its link or on a button. A
  // line built again has taken away the control that had the keys, and the content takes them, as after the button of a
  // result (shell.ts). The first button, which brings the try to the code or copies a call, has the colours of a primary
  // button, as frames B5 and B7 of the storyboard of prototype B have it.
  private showLine(palette: PaletteData): void {
    const line = lastLine(palette, this.strings), key = JSON.stringify(line);
    if (key === this.shownLine) return;
    this.shownLine = key;
    this.sentence = undefined;
    const parts: HTMLElement[] = [];
    if (line.sentence) {
      const { words, link } = line.sentence;
      const sentence = link ? element('button', 'linkbtn ptext', words) : element('span', 'ptext', words);
      if (link) sentence.addEventListener('click', () => this.events.showCode());
      sentence.dataset.text = words;
      this.sentence = sentence;
      parts.push(sentence);
    }
    if (line.buttons !== undefined) {
      const { colours, palt } = line.buttons;
      const button = (words: string, press: () => void) => {
        const made = element('button', 'lbtn', words);
        made.addEventListener('click', press);
        return made;
      };
      const buttons = [
        ...(colours === 'write' ? [button(this.strings.writeToCode, () => this.events.write())] : []),
        ...(colours === 'copy' ? [button(this.strings.copyPalCall, () => this.events.copyCall())] : []),
        ...(palt ? [button(this.strings.copyPaltCall, () => this.events.copyPalt())] : []),
      ];
      buttons[0]?.classList.add('primary');
      const revert = button(this.strings.revert, () => this.events.revert());
      revert.title = line.buttons.revert;
      parts.push(...buttons, revert);
    }
    const focused = this.line.contains(document.activeElement);
    this.line.replaceChildren(...parts);
    if (focused) this.content.focus({ preventScroll: true });
  }

  private showTag(cell: HTMLButtonElement): void {
    this.hovered = cell;
    placeTag(this.tag, this.body, cell, Array.prototype.indexOf.call(cell.parentElement?.children ?? [], cell) >= 8);
  }

  private hideTag(): void {
    this.hovered = undefined;
    this.tag.hidden = true;
  }
}
