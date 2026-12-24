import type { SfxState, SoundAnalysis } from '../analysis/usage';
import type { Playback, WebviewStrings } from '../view/protocol';
import type { SfxClick, SfxFilter, ViewState } from '../view/viewState';
import { SFX_GRAPH_COLOURS, sfxGraphMarks, sfxHeader } from '../analysis/sfx';
import { colourHex } from '../cart/palette';
import { holdsSfx, sfxMoveAllowed } from '../sound/moves';
import { format, waveformName } from '../view/describe';
import { SLOT_COUNT } from '../view/slotLayout';
import { ARROW_STEPS, selectedSfx, SFX_FILTERS } from '../view/viewState';
import { element, icon, primaryKey } from './dom';
import { SlotGrid } from './slots';

// version is that of the show that the memory came from, writable whether the cart can be written, as a .p8.png
// cannot, and playback what the view plays, as the host last told it.
export interface SfxTabInput {
  memory: Uint8Array;
  sound: SoundAnalysis;
  state: ViewState['sfx'];
  dpr: number;
  version: number;
  writable: boolean;
  playback: Playback;
}

// select makes the selection with a click or an arrow, menu opens the menu of the selection at a point, and move asks
// for the sfx dragged, in order, to land from to, naming the version of the show that the drag started on.
export interface SfxTabEvents {
  filter(filter: SfxFilter): void;
  select(sfx: number, how: SfxClick): void;
  menu(at: { x: number; y: number }): void;
  move(sfx: number[], to: number, version: number): void;
}

function drawGraph(canvas: HTMLCanvasElement, memory: Uint8Array, sfx: number): void {
  const context = canvas.getContext('2d')!;
  context.fillStyle = colourHex(SFX_GRAPH_COLOURS.background);
  context.fillRect(0, 0, canvas.width, canvas.height);
  for (const { x, y, width, height, colour } of sfxGraphMarks(memory, sfx, canvas.width, canvas.height)) {
    context.fillStyle = colourHex(colour);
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
  private readonly slots: SlotGrid;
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

    // A second press on the chip that filters shows every sfx again, as All does. A state chip drops its name where the
    // tools are short of room (Shell.fit), and keeps it as its tooltip and in its label. A chip clicked with the mouse
    // gives the keys back to the content, as a tile does, so that they act on the selection at once (Call 31); one
    // pressed from the keyboard keeps the focus.
    this.chips = SFX_FILTERS.map(filter => {
      const count = element('span', 'n');
      const all = filter === 'all';
      const button = element('button', 'chip', ...(all ? [] : [element('span', `dot st-${filter}`)]), element('span', all ? '' : 'cname', this.names[filter]), count);
      if (!all) button.title = this.names[filter];
      button.addEventListener('click', event => {
        events.filter(filter === this.input?.state.filter ? 'all' : filter);
        if (event.detail > 0) content.focus({ preventScroll: true });
      });
      return { filter, button, count };
    });

    // A right-click on a selected tile keeps the selection, and elsewhere selects its tile first (design 7.3). A press on
    // a selected tile drags the selection, and elsewhere drags its tile, which it selects (design 7.5); empty sfx alone are
    // not dragged. What the drag checks and drops is what it started on, so that a show that comes during the drag changes
    // neither.
    this.slots = new SlotGrid(strings.tabSfx, this.element, content, {
      select: (sfx, event) => events.select(sfx, primaryKey(event) ? 'toggle' : event.shiftKey ? 'extend' : 'one'),
      context: (sfx, at) => {
        if (!this.input || !selectedSfx(this.input.state).includes(sfx)) events.select(sfx, 'one');
        events.menu(at);
      },
      drag: sfx => {
        const input = this.input;
        if (!input?.writable) return undefined;
        const selected = selectedSfx(input.state), held = selected.includes(sfx), dragged = held ? selected : [sfx];
        if (!holdsSfx(input.sound, dragged)) return undefined;
        if (!held) events.select(sfx, 'one');
        return {
          slots: dragged,
          allowed: to => sfxMoveAllowed(input.sound, dragged, to),
          drop: to => events.move(dragged, to, input.version),
        };
      },
    });
    this.element.append(this.slots.element);
    content.addEventListener('keydown', this.onKey);
  }

  tools(): HTMLElement[] {
    return this.chips.map(chip => chip.button);
  }

  // The columns of the grid, which an arrow up or down steps across.
  get columns(): number {
    return this.slots.columns;
  }

  render(input: SfxTabInput): void {
    this.input = input;
    const { memory, sound, state } = input;
    this.slots.layout();
    const refill = this.filled?.memory !== memory || this.filled.sound !== sound;
    if (refill) {
      this.filled = { memory, sound };
      this.slots.tiles.forEach((tile, n) => this.fill(tile, n, memory, sound.sfx[n].state));
    }
    // A new pixel ratio leaves every box its size in CSS pixels, and the observer may not report it; observing the boxes
    // again reports their sizes in device pixels at once.
    if (refill || input.dpr !== this.dpr) {
      this.dpr = input.dpr;
      this.observeBoxes();
    }
    const counts: Record<SfxFilter, number> = { all: SLOT_COUNT, music: 0, instrument: 0, unused: 0, empty: 0 };
    for (const usage of sound.sfx) counts[usage.state]++;
    for (const { filter, button, count } of this.chips) {
      button.setAttribute('aria-pressed', String(filter === state.filter));
      button.setAttribute('aria-label', format(this.strings.pair, this.names[filter], counts[filter]));
      count.textContent = String(counts[filter]);
    }
    const selected = new Set(selectedSfx(state)), movable = input.writable && holdsSfx(sound, [...selected]);
    this.slots.tiles.forEach((tile, n) => {
      tile.setAttribute('aria-selected', String(selected.has(n)));
      // A selected tile that a drag would move (m5 Call 20).
      tile.toggleAttribute('data-grab', movable && selected.has(n));
      tile.classList.toggle('dim', state.filter !== 'all' && state.filter !== sound.sfx[n].state);
    });
    this.showPlaying(input.playback);
  }

  // The tile of every sfx on a channel has data-playing, which the stylesheet turns into a frame and a backdrop under its
  // number, and where the tile has a graph, a line over it at the note that plays (design 7.8, Call 13). A tile filled
  // anew keeps the attribute but loses its line, so render ends with this. A channel can name an sfx before its first
  // note, as the note -1, which marks the tile and draws no line.
  showPlaying(playback: Playback): void {
    const notes = new Map(playback.state === 'playing' ? playback.channels.map(({ sfx, note }) => [sfx, note]) : []);
    this.slots.tiles.forEach((tile, n) => {
      const note = notes.get(n), graph = tile.querySelector('.gr');
      tile.toggleAttribute('data-playing', note !== undefined);
      let line = graph?.querySelector<HTMLElement>('.ph');
      if (!graph || note === undefined || note < 0) {
        line?.remove();
        return;
      }
      line ??= graph.appendChild(element('span', 'ph'));
      line.style.left = `${(note + 0.5) / 32 * 100}%`;
    });
  }

  // Ends a drag as Escape does, for a show of another version of the cart than the one that the drag started on.
  cancelDrag(): void {
    this.slots.cancel();
  }

  dispose(): void {
    this.boxes.disconnect();
    this.slots.dispose();
    this.content.removeEventListener('keydown', this.onKey);
  }

  // Every tile has its number at the top left and its dot at the top right; the stylesheet shows the graph, or the wave
  // of a waveform instrument, under them where the tile has room for it whole.
  private fill(tile: HTMLButtonElement, sfx: number, memory: Uint8Array, state: SfxState): void {
    tile.className = state === 'empty' ? 'tile empty' : 'tile';
    const label = format(this.strings.pair, format(this.strings.sfx, sfx), this.names[state]);
    const number = element('span', '', String(sfx));
    if (state === 'empty') {
      tile.setAttribute('aria-label', label);
      tile.replaceChildren(element('span', 'tin', element('span', 'th', number)));
      return;
    }
    const name = waveformName(sfx, this.strings), waveform = sfxHeader(memory, sfx).waveform;
    tile.setAttribute('aria-label', waveform ? format(this.strings.pair, label, name) : label);
    const picture = waveform ? element('span', 'wave', icon('wave', 16, name), element('span', '', name)) : element('span', 'gr', element('canvas'));
    tile.replaceChildren(element('span', 'tin', element('span', 'th', number, element('span', `dot st-${state}`)), picture));
  }

  private observeBoxes(): void {
    this.boxes.disconnect();
    this.slots.element.querySelectorAll('canvas').forEach(canvas => this.boxes.observe(canvas, { box: 'device-pixel-content-box' }));
    this.slots.element.querySelectorAll('.wave').forEach(wave => this.boxes.observe(wave));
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
      // A hidden tab, or a tile with no room for its graph, has no box, and the graph keeps what it drew.
      if (width === 0 || height === 0) continue;
      target.width = width;
      target.height = height;
      drawGraph(target, memory, this.slots.tiles.indexOf(target.closest('.tile') as HTMLButtonElement));
    }
  }

  // An arrow with nothing selected selects SFX 0. An arrow steps from the end of a run, or from the sfx clicked last,
  // and with Shift moves the end of the run from where it started. Alt with an arrow moves the selected sfx, and the
  // view takes it from wherever the focus is.
  private key(event: KeyboardEvent): void {
    const step = ARROW_STEPS[event.key], input = this.input;
    if (!step || !input || this.element.hidden || event.target !== this.content || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const { selection, end } = input.state;
    if (selection === undefined) {
      this.events.select(0, 'one');
      return;
    }
    const next = this.slots.step(end ?? selection, step);
    if (next !== undefined) this.events.select(next, event.shiftKey ? 'extend' : 'one');
  }
}
