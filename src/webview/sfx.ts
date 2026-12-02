import type { SfxState, SoundAnalysis } from '../analysis/usage';
import type { WebviewStrings } from '../view/protocol';
import type { SfxFilter, ViewState } from '../view/viewState';
import { noteAt, pitchColour, SFX_GRAPH_COLOURS, sfxHeader } from '../analysis/sfx';
import { format } from '../view/describe';
import { ARROW_STEPS } from '../view/viewState';
import { element } from './dom';
import { PixelImage } from './draw';

export interface SfxTabInput {
  memory: Uint8Array;
  sound: SoundAnalysis;
  state: ViewState['sfx'];
}

export interface SfxTabEvents {
  filter(filter: SfxFilter): void;
  select(sfx: number): void;
}

const SFX_COUNT = 64;
const FILTERS: readonly SfxFilter[] = ['all', 'music', 'instrument', 'unused', 'empty'];

function graph(memory: Uint8Array, sfx: number): HTMLCanvasElement {
  const image = new PixelImage(64, 40, SFX_GRAPH_COLOURS.background);
  for (let n = 0; n < 32; n++) {
    const note = noteAt(memory, sfx, n);
    if (note.volume === 0) continue;
    const colour = pitchColour(note);
    const y = 31 - (note.pitch >> 1);
    image.set(2 * n, y, colour);
    image.set(2 * n + 1, y, colour);
    for (let v = 0; v < note.volume; v++) image.set(2 * n, 39 - v, SFX_GRAPH_COLOURS.volume);
  }
  return image.done();
}

export class SfxTab {
  readonly element = element('div', 'pane slots sfx');
  private readonly strings: WebviewStrings;
  private readonly content: HTMLElement;
  private readonly events: SfxTabEvents;
  private readonly names: Record<SfxFilter, string>;
  private readonly chips: { filter: SfxFilter; button: HTMLButtonElement; count: HTMLElement }[];
  private readonly grid = element('div', 'sgrid');
  private readonly tiles: HTMLButtonElement[] = [];
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private input: SfxTabInput | undefined;
  // The memory and the analysis that the tiles show.
  private filled: { memory: Uint8Array; sound: SoundAnalysis } | undefined;

  constructor(strings: WebviewStrings, content: HTMLElement, events: SfxTabEvents) {
    this.strings = strings;
    this.content = content;
    this.events = events;
    this.names = { all: strings.filterAll, music: strings.stateMusic, instrument: strings.stateInstrument, unused: strings.stateUnused, empty: strings.stateEmpty };

    // A second press on the chip that filters shows every sfx again, as All does.
    this.chips = FILTERS.map(filter => {
      const count = element('span', 'n');
      const dot = filter === 'all' ? [] : [element('span', `dot st-${filter}`)];
      const button = element('button', 'chip', ...dot, this.names[filter], count);
      button.addEventListener('click', () => events.filter(filter === this.input?.state.filter ? 'all' : filter));
      return { filter, button, count };
    });

    this.grid.setAttribute('role', 'listbox');
    this.grid.setAttribute('aria-label', strings.tabSfx);
    for (let n = 0; n < SFX_COUNT; n++) {
      const tile = element('button', 'tile');
      // The content takes the keys, so the tiles stay out of the Tab order and give the focus back to it.
      tile.tabIndex = -1;
      tile.setAttribute('role', 'option');
      tile.addEventListener('click', () => {
        events.select(n);
        content.focus({ preventScroll: true });
      });
      this.tiles.push(tile);
    }
    this.grid.append(...this.tiles);
    this.element.append(this.grid);
    content.addEventListener('keydown', this.onKey);
  }

  tools(): HTMLElement[] {
    return this.chips.map(chip => chip.button);
  }

  render(input: SfxTabInput): void {
    this.input = input;
    const { memory, sound, state } = input;
    if (this.filled?.memory !== memory || this.filled.sound !== sound) {
      this.filled = { memory, sound };
      this.tiles.forEach((tile, n) => this.fill(tile, n, memory, sound.sfx[n].state));
    }
    const counts: Record<SfxFilter, number> = { all: SFX_COUNT, music: 0, instrument: 0, unused: 0, empty: 0 };
    for (const usage of sound.sfx) counts[usage.state]++;
    for (const { filter, button, count } of this.chips) {
      button.setAttribute('aria-pressed', String(filter === state.filter));
      count.textContent = String(counts[filter]);
    }
    this.tiles.forEach((tile, n) => {
      tile.setAttribute('aria-selected', String(n === state.selection));
      tile.classList.toggle('dim', state.filter !== 'all' && state.filter !== sound.sfx[n].state);
    });
  }

  dispose(): void {
    this.content.removeEventListener('keydown', this.onKey);
  }

  private fill(tile: HTMLButtonElement, sfx: number, memory: Uint8Array, state: SfxState): void {
    tile.className = state === 'empty' ? 'tile empty' : 'tile';
    tile.setAttribute('aria-label', format(this.strings.pair, format(this.strings.sfx, sfx), this.names[state]));
    const number = element('span', '', String(sfx));
    if (state === 'empty') {
      tile.replaceChildren(element('span', 'th', number));
      return;
    }
    const picture = sfxHeader(memory, sfx).waveform
      ? element('span', 'wave', element('span', '', this.strings.waveformInstrument))
      : element('span', 'gr', graph(memory, sfx));
    tile.replaceChildren(element('span', 'th', number, element('span', `dot st-${state}`)), picture);
  }

  // Left and right step in reading order, and up and down by a row of the grid as the stylesheet lays it out. A step
  // that would leave the grid does nothing.
  private key(event: KeyboardEvent): void {
    const step = ARROW_STEPS[event.key], input = this.input;
    if (!step || !input || this.element.hidden || event.target !== this.content || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const selection = input.state.selection;
    if (selection === undefined) {
      this.events.select(0);
      return;
    }
    const columns = getComputedStyle(this.grid).gridTemplateColumns.split(' ').length;
    const next = selection + step.x + step.y * columns;
    if (next >= 0 && next < SFX_COUNT) this.events.select(next);
  }
}
