import type { PaletteData, WebviewStrings } from '../view/protocol';
import { colourHex, HIDDEN_COLOURS, STANDARD_PALETTE } from '../cart/palette';
import { format } from '../view/describe';
import { element } from './dom';
import { panelFrame, PanelFrame } from './sheetPanel';

export interface PaletteEvents {
  toggle(): void;
}

// palette is the cart's palette, of which the panel shows the current one; expanded says that the host shows the panel
// expanded (m5 palette Call 10).
export interface PalettePanelInput {
  palette: PaletteData;
  expanded: boolean;
}

// A grid of 8 × 2 cells under its label (m5 palette Call 11).
function block(label: string, cells: HTMLElement[]): HTMLElement {
  return element('div', 'pblock', element('div', 'plabel', label), element('div', 'pgrid', ...cells));
}

// The Palette panel under the sprite sheet (m5 design 4.5): the sixteen colours of the current palette in its header
// row, and in its body the current palette, then the standard and the hidden colours side by side, and a last line.
// The cells are made once, and those of the current palette are painted again at each show.
export class PalettePanel {
  readonly element: HTMLElement;
  readonly head: HTMLElement;
  readonly body: HTMLElement;
  private readonly frame: PanelFrame;
  private readonly swatches: HTMLElement[];
  private readonly current: HTMLElement[];

  constructor(private readonly strings: WebviewStrings, events: PaletteEvents) {
    this.swatches = Array.from({ length: 16 }, () => element('span', 'sw'));
    const swatches = element('span', 'swatches', ...this.swatches);
    swatches.setAttribute('aria-hidden', 'true');
    this.frame = panelFrame(strings.palette, () => events.toggle(), swatches);
    this.element = this.frame.element;
    this.element.classList.add('palette');
    this.head = this.frame.head;
    this.body = this.frame.body;
    this.current = Array.from({ length: 16 }, () => this.cell());
    const own = (colours: readonly number[]) => colours.map(colour => this.paint(this.cell(), colour, colour));
    this.body.append(
      block(strings.currentPalette, this.current),
      element('div', 'prow', block(strings.standardColours, own(STANDARD_PALETTE)), block(strings.hiddenColours, own(HIDDEN_COLOURS))),
      element('div', 'pline'),
    );
  }

  show({ palette, expanded }: PalettePanelInput): void {
    this.frame.show(expanded);
    palette.current.forEach((colour, entry) => {
      this.swatches[entry].style.background = colourHex(colour);
      this.paint(this.current[entry], entry, colour);
    });
  }

  // A cell is a picture of its colour for a screen reader, with its label.
  private cell(): HTMLElement {
    const cell = element('div', 'pcell');
    cell.setAttribute('role', 'img');
    return cell;
  }

  // The cell of number n shows colour, which its label names as well where it is another.
  private paint(cell: HTMLElement, n: number, colour: number): HTMLElement {
    const hex = colourHex(colour);
    cell.style.background = hex;
    cell.setAttribute('aria-label', n === colour ? format(this.strings.colour, n, hex) : format(this.strings.colourShown, n, colour, hex));
    return cell;
  }
}
