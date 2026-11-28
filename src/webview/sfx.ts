import type { SfxState, SoundAnalysis } from '../analysis/usage';
import type { StringKey, WebviewStrings } from '../view/protocol';
import { noteAt, sfxHeader } from '../analysis/sfx';
import { PixelImage } from './draw';

const STATES: readonly SfxState[] = ['empty', 'music', 'instrument', 'unused'];
const STATE_TEXT: Record<SfxState, StringKey> = { empty: 'stateEmpty', music: 'stateMusic', instrument: 'stateInstrument', unused: 'stateUnused' };

export function stateText(state: SfxState, strings: WebviewStrings): string {
  return strings[STATE_TEXT[state]];
}

// Built-in waveforms take colours 8–15. Custom instruments are white, so the notes that play another sfx stand out.
const CUSTOM_INSTRUMENT_COLOUR = 7;
const VOLUME_COLOUR = 6;

function graph(memory: Uint8Array, sfx: number): HTMLCanvasElement {
  const image = new PixelImage(64, 40, 0);
  for (let n = 0; n < 32; n++) {
    const note = noteAt(memory, sfx, n);
    if (note.volume === 0) continue;
    const colour = note.custom ? CUSTOM_INSTRUMENT_COLOUR : 8 + note.waveform;
    const y = 31 - (note.pitch >> 1);
    image.set(2 * n, y, colour);
    image.set(2 * n + 1, y, colour);
    for (let v = 0; v < note.volume; v++) image.set(2 * n, 39 - v, VOLUME_COLOUR);
  }
  return image.done();
}

export interface SfxTabInput {
  memory: Uint8Array;
  sound: SoundAnalysis;
  selected: number | undefined;
}

export class SfxTab {
  readonly element = document.createElement('div');
  private readonly cards: HTMLButtonElement[] = [];
  private memory: Uint8Array | undefined;
  private selected: number | undefined;

  constructor(private readonly strings: WebviewStrings, events: { select(sfx: number): void }) {
    const legend = document.createElement('div');
    legend.className = 'controls legend';
    for (const state of STATES) {
      const swatch = document.createElement('span');
      swatch.className = `swatch state-${state}`;
      const item = document.createElement('span');
      item.className = 'legend-item';
      item.append(swatch, stateText(state, strings));
      legend.append(item);
    }

    const grid = document.createElement('div');
    grid.className = 'sfx-grid';
    for (let n = 0; n < 64; n++) {
      const card = document.createElement('button');
      card.addEventListener('click', () => events.select(n));
      this.cards.push(card);
      grid.append(card);
    }
    const scroll = document.createElement('div');
    scroll.className = 'scroll';
    scroll.append(grid);
    this.element.className = 'tab sfx';
    this.element.append(legend, scroll);
  }

  render(input: SfxTabInput): void {
    if (input.memory !== this.memory) {
      this.memory = input.memory;
      this.cards.forEach((card, n) => this.fill(card, n, input));
    }
    this.selected = input.selected;
    this.cards.forEach((card, n) => card.setAttribute('aria-pressed', String(n === input.selected)));
  }

  scrollToSelected(): void {
    if (this.selected !== undefined) this.cards[this.selected].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private fill(card: HTMLButtonElement, sfx: number, { memory, sound }: SfxTabInput): void {
    const state = sound.sfx[sfx].state;
    card.className = `sfx-card state-${state}`;
    card.title = stateText(state, this.strings);
    const number = document.createElement('span');
    number.className = 'number';
    number.textContent = String(sfx);
    let picture: HTMLElement;
    if (sfxHeader(memory, sfx).waveform) {
      picture = document.createElement('span');
      picture.className = 'waveform';
      picture.textContent = this.strings.waveform;
    } else {
      picture = graph(memory, sfx);
    }
    card.replaceChildren(number, picture);
  }
}
