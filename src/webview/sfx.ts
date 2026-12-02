import type { SfxState, SoundAnalysis } from '../analysis/usage';
import type { WebviewStrings } from '../view/protocol';
import type { SfxFilter, ViewState } from '../view/viewState';
import { SFX_GRAPH_COLOURS, sfxGraphMarks, sfxHeader } from '../analysis/sfx';
import { format } from '../view/describe';
import { ARROW_STEPS } from '../view/viewState';
import { element, icon } from './dom';
import { paletteColour } from './draw';

export interface SfxTabInput {
  memory: Uint8Array;
  sound: SoundAnalysis;
  state: ViewState['sfx'];
  dpr: number;
}

export interface SfxTabEvents {
  filter(filter: SfxFilter): void;
  select(sfx: number): void;
}

const SFX_COUNT = 64;
const FILTERS: readonly SfxFilter[] = ['all', 'music', 'instrument', 'unused', 'empty'];

function drawGraph(canvas: HTMLCanvasElement, memory: Uint8Array, sfx: number): void {
  const context = canvas.getContext('2d')!;
  context.fillStyle = paletteColour(SFX_GRAPH_COLOURS.background);
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (const { x, y, width, height, colour } of sfxGraphMarks(memory, sfx, canvas.width, canvas.height)) {
    context.fillStyle = paletteColour(colour);
    context.fillRect(x, y, width, height);
  }
}

// The name of a waveform instrument goes beside its wave, or else under it, where it fits in two lines at most. The
// stylesheet breaks its lines only at spaces, so that a word that does not fit overflows, and the name hides, rather
// than splitting; the Chinese name, which has no space, takes one line or none. A centred name that overflows does so
// on both sides, and the scroll size of the box counts only one of them, so the name's own box is measured.
function fitName(wave: HTMLElement): void {
  const name = wave.lastElementChild as HTMLElement;
  name.hidden = false;
  for (const under of [false, true]) {
    wave.classList.toggle('under', under);
    const box = wave.getBoundingClientRect(), text = name.getBoundingClientRect();
    const lines = Math.round(text.height / parseFloat(getComputedStyle(name).lineHeight));
    if (lines <= 2 && text.left >= box.left && text.right <= box.right && text.top >= box.top && text.bottom <= box.bottom) return;
  }
  name.hidden = true;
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
  // The boxes of the graphs and of the waveform icons with their names.
  private readonly boxes = new ResizeObserver(entries => this.resized(entries));
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private input: SfxTabInput | undefined;
  // The memory and the analysis that the tiles show, and the pixel ratio the boxes were last observed at.
  private filled: { memory: Uint8Array; sound: SoundAnalysis } | undefined;
  private dpr = 0;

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
    const refill = this.filled?.memory !== memory || this.filled.sound !== sound;
    if (refill) {
      this.filled = { memory, sound };
      this.tiles.forEach((tile, n) => this.fill(tile, n, memory, sound.sfx[n].state));
    }
    // A new pixel ratio leaves every box its size in CSS pixels, and the observer may not report it; observing the boxes
    // again reports their sizes in device pixels at once.
    if (refill || input.dpr !== this.dpr) {
      this.dpr = input.dpr;
      this.observeBoxes();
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
    this.boxes.disconnect();
    this.content.removeEventListener('keydown', this.onKey);
  }

  // The stylesheet lays out what a tile holds, .tin, by the size of the tile.
  private fill(tile: HTMLButtonElement, sfx: number, memory: Uint8Array, state: SfxState): void {
    tile.className = state === 'empty' ? 'tile empty' : 'tile';
    const label = format(this.strings.pair, format(this.strings.sfx, sfx), this.names[state]);
    const number = element('span', '', String(sfx));
    if (state === 'empty') {
      tile.setAttribute('aria-label', label);
      tile.replaceChildren(element('span', 'tin', element('span', 'th', number)));
      return;
    }
    const name = this.strings.waveformInstrument, waveform = sfxHeader(memory, sfx).waveform;
    tile.setAttribute('aria-label', waveform ? format(this.strings.pair, label, name) : label);
    const picture = waveform ? element('span', 'wave', icon('wave', 16, name), element('span', '', name)) : element('span', 'gr', element('canvas'));
    tile.replaceChildren(element('span', 'tin', element('span', 'th', number, element('span', `dot st-${state}`)), picture));
  }

  private observeBoxes(): void {
    this.boxes.disconnect();
    this.grid.querySelectorAll('canvas').forEach(canvas => this.boxes.observe(canvas, { box: 'device-pixel-content-box' }));
    this.grid.querySelectorAll('.wave').forEach(wave => this.boxes.observe(wave));
  }

  // A graph is drawn at the size of its box in device pixels. The browser gives that size where it can; the content box
  // times the pixel ratio can be a pixel off, and a pixel scaled would blur.
  private resized(entries: readonly ResizeObserverEntry[]): void {
    const memory = this.filled?.memory;
    if (!memory) return;
    for (const entry of entries) {
      const target = entry.target;
      if (!(target instanceof HTMLCanvasElement)) {
        fitName(target as HTMLElement);
        continue;
      }
      const device = entry.devicePixelContentBoxSize?.[0], box = entry.contentBoxSize[0];
      const width = device ? device.inlineSize : Math.round(box.inlineSize * devicePixelRatio);
      const height = device ? device.blockSize : Math.round(box.blockSize * devicePixelRatio);
      // A hidden tab or a compact tile has no box, and the graph keeps what it drew.
      if (width === 0 || height === 0) continue;
      target.width = width;
      target.height = height;
      drawGraph(target, memory, this.tiles.indexOf(target.closest('.tile') as HTMLButtonElement));
    }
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
