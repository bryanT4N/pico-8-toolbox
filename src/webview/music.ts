import type { Pattern, Song } from '../analysis/music';
import type { SoundAnalysis } from '../analysis/usage';
import type { MusicSelection, Playback, StringKey, WebviewStrings } from '../view/protocol';
import type { ViewState } from '../view/viewState';
import { channelOn, channelSfx, isDefaultPattern, patternAt, songIndexOf } from '../analysis/music';
import { songColours, songMoveAllowed } from '../sound/moves';
import { format } from '../view/describe';
import { ARROW_STEPS, selectedSongs } from '../view/viewState';
import { element, icon, overflows, primaryKey } from './dom';
import { PopupMenu } from './menu';
import { SlotGrid } from './slots';

// version is that of the show that the memory came from, writable whether the cart can be written, as a .p8.png
// cannot, and playback what the view plays, as the host last told it.
export interface MusicTabInput {
  memory: Uint8Array;
  sound: SoundAnalysis;
  state: ViewState['music'];
  version: number;
  writable: boolean;
  playback: Playback;
}

// toggle adds a song to the selection or takes it out (Ctrl+click, ⌘+click on macOS), menu opens the menu of the
// selection at a point, and move asks for the song dragged to start at to, naming the version of the show that the drag
// started on.
export interface MusicTabEvents {
  select(selection: MusicSelection): void;
  toggle(song: number): void;
  menu(at: { x: number; y: number }): void;
  move(song: number, to: number, version: number): void;
}

// The label of a tile states each flag of its pattern as a fact.
const FLAGS: readonly { flag: 'loopStart' | 'loopEnd' | 'stop'; fact: StringKey }[] = [
  { flag: 'loopStart', fact: 'loopStartFact' },
  { flag: 'loopEnd', fact: 'loopEndFact' },
  { flag: 'stop', fact: 'stopFact' },
];

export class MusicTab {
  readonly element = element('div', 'pane slots music');
  private readonly strings: WebviewStrings;
  private readonly content: HTMLElement;
  private readonly events: MusicTabEvents;
  private readonly label: HTMLElement;
  // The tools: the label, a chip for each song, and +N, the chip of the songs that the row of the tools has no room for,
  // which opens a menu of them.
  private readonly songs: HTMLElement;
  private chips: HTMLButtonElement[] = [];
  private readonly moreCount = element('span', 'range');
  private readonly moreChip = element('button', 'chip', this.moreCount);
  private readonly more: PopupMenu;
  private moreItems: HTMLButtonElement[] = [];
  // The chips of the first songs show, as many as the row has room for, and the rest are in the menu of +N; the chips
  // were fitted to the width of the window and the fonts of this key.
  private shown = 0;
  private fittedFor = '';
  private readonly slots: SlotGrid;
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private input: MusicTabInput | undefined;
  // The memory and the analysis that the chips and the tiles show, and the colour of each song, which the stylesheet
  // gives as the band colours song-0 to song-5.
  private filled: { memory: Uint8Array; sound: SoundAnalysis } | undefined;
  private colours: number[] = [];

  constructor(strings: WebviewStrings, content: HTMLElement, events: MusicTabEvents) {
    this.strings = strings;
    this.content = content;
    this.events = events;
    this.label = element('span', 'glabel', strings.songs);
    this.label.id = 'songs-label';
    this.songs = element('div', 'songs', this.label);
    this.songs.setAttribute('role', 'group');
    this.songs.setAttribute('aria-labelledby', this.label.id);
    this.more = new PopupMenu('more', this.moreChip, content, index => events.select({ kind: 'song', song: this.shown + index }));
    this.more.menu.setAttribute('aria-labelledby', this.label.id);
    // Ctrl+click on a pattern of a song adds the song or takes it out, and elsewhere selects the pattern. A right-click
    // on a pattern of a selected song keeps the selection, and elsewhere selects its pattern first (design 7.2, 7.3). A
    // press on any pattern of a song drags the whole song, which it selects, and the pattern pressed lands on the pattern
    // under the pointer (design 4.3, 7.5); a pattern of no song drags nothing. What the drag checks and drops is what it
    // started on, so that a show that comes during the drag changes neither.
    const songOf = (pattern: number) => (this.input ? songIndexOf(this.input.sound.songs, pattern) : -1);
    this.slots = new SlotGrid(strings.tabMusic, this.element, content, {
      select: (pattern, event) => {
        const song = songOf(pattern);
        if (primaryKey(event) && song >= 0) events.toggle(song);
        else events.select({ kind: 'pattern', pattern });
      },
      context: (pattern, at) => {
        const selection = this.input?.state.selection;
        const kept = selection?.kind === 'pattern' ? selection.pattern === pattern : selectedSongs(selection).includes(songOf(pattern));
        if (!kept) events.select({ kind: 'pattern', pattern });
        events.menu(at);
      },
      drag: pattern => {
        const input = this.input, song = songOf(pattern), found = input?.sound.songs[song];
        if (!input?.writable || !found) return undefined;
        events.select({ kind: 'song', song });
        return {
          slots: Array.from({ length: found.last - found.first + 1 }, (_, i) => found.first + i),
          allowed: to => songMoveAllowed(input.memory, input.sound, song, to),
          drop: to => events.move(song, to, input.version),
        };
      },
    });
    // A song selects every pattern of it.
    this.slots.element.setAttribute('aria-multiselectable', 'true');
    this.element.append(this.slots.element);
    content.addEventListener('keydown', this.onKey);
  }

  tools(): HTMLElement[] {
    return [this.songs];
  }

  render(input: MusicTabInput): void {
    this.input = input;
    const { memory, sound } = input;
    this.slots.layout();
    if (this.filled?.memory !== memory || this.filled.sound !== sound) {
      this.filled = { memory, sound };
      this.colours = songColours(sound.songs);
      this.fillSongs(sound);
      this.slots.tiles.forEach((tile, p) => this.fill(tile, p, memory, sound));
      this.fittedFor = '';
    }
    this.showSelection(sound);
    this.showPlaying(input.playback);
  }

  // The tile of the pattern that music plays has data-playing, which the stylesheet turns into a frame and a backdrop
  // under its number (design 7.8, Call 13).
  showPlaying(playback: Playback): void {
    const pattern = playback.state === 'playing' ? playback.pattern : null;
    this.slots.tiles.forEach((tile, p) => tile.toggleAttribute('data-playing', p === pattern));
  }

  // Ends a drag as Escape does, for a show of another version of the cart than the one that the drag started on.
  cancelDrag(): void {
    this.slots.cancel();
  }

  dispose(): void {
    this.slots.dispose();
    this.content.removeEventListener('keydown', this.onKey);
  }

  // PICO-8 has no song numbers, and music(n) takes a pattern, so a chip names its song by the range of its patterns. The
  // menu of +N shows the same chip for each song in it.
  private songChip(song: Song, k: number): HTMLButtonElement {
    const loops = song.loopTo !== null;
    const range = song.first === song.last ? String(song.first) : `${song.first}–${song.last}`;
    const chip = element('button', 'chip', element('span', `dot song-${this.colours[k]}`), element('span', 'range', range), icon(loops ? 'loop' : 'stop'));
    chip.setAttribute('aria-label', format(loops ? this.strings.songChipLoops : this.strings.songChipStops, song.first));
    return chip;
  }

  private fillSongs(sound: SoundAnalysis): void {
    this.chips = sound.songs.map((song, k) => {
      const chip = this.songChip(song, k);
      // A chip clicked with the mouse gives the keys back to the content, as a tile does, so that they act on the song at
      // once (Call 31); one pressed from the keyboard keeps the focus.
      chip.addEventListener('click', event => {
        if (primaryKey(event)) this.events.toggle(k);
        else this.events.select({ kind: 'song', song: k });
        if (event.detail > 0) this.content.focus({ preventScroll: true });
      });
      return chip;
    });
    const none = element('span', 'nosongs', this.strings.noSongs);
    this.songs.replaceChildren(this.label, ...(this.chips.length > 0 ? [...this.chips, this.more.element] : [none]));
  }

  // The tab's own step in fitting the tools to their row (Shell.fit): the chips take the one row, and the songs it has no
  // room for go into the menu of +N, with as many more as +N needs room for.
  fitSongs(): void {
    const sound = this.filled?.sound, row = this.songs.parentElement;
    if (!sound || !row) return;
    // Fitting again closes the menu of +N, so the chips fit again only for new songs, a new width or new fonts, which a
    // change of VS Code's settings brings without a resize.
    const fonts = [this.label, this.moreCount].map(part => getComputedStyle(part).fontFamily).join();
    const key = `${innerWidth} ${fonts}`;
    if (this.fittedFor === key) return;
    this.fittedFor = key;
    const { chips } = this, wrap = this.more.element;
    for (const chip of chips) chip.hidden = false;
    wrap.hidden = true;
    let shown = chips.length;
    if (shown > 0 && overflows(row)) {
      wrap.hidden = false;
      do {
        chips[--shown].hidden = true;
        this.moreCount.textContent = `+${chips.length - shown}`;
      } while (shown > 0 && overflows(row));
      this.moreChip.setAttribute('aria-label', format(this.strings.moreSongs, chips.length - shown));
    }
    this.shown = shown;
    this.more.close();
    this.moreItems = sound.songs.slice(shown).map((song, i) => {
      const item = this.songChip(song, shown + i);
      item.setAttribute('role', 'menuitemradio');
      return item;
    });
    this.more.setItems(this.moreItems);
    this.showSelection(sound);
  }

  private showSelection(sound: SoundAnalysis): void {
    const selection = this.input?.state.selection, selected = new Set(selectedSongs(selection)), writable = this.input?.writable ?? false;
    this.chips.forEach((chip, k) => chip.setAttribute('aria-pressed', String(selected.has(k))));
    this.moreChip.setAttribute('aria-pressed', String([...selected].some(k => k >= this.shown)));
    this.moreItems.forEach((item, i) => item.setAttribute('aria-checked', String(selected.has(this.shown + i))));
    this.slots.tiles.forEach((tile, p) => {
      const song = songIndexOf(sound.songs, p);
      const outlined = selection?.kind === 'pattern' ? selection.pattern === p : selected.has(song);
      tile.setAttribute('aria-selected', String(outlined));
      // A selected pattern of a song, in a cart that can be written, is one that a drag would move, with its song; a
      // drag on a pattern of no song moves nothing (m5 Call 20).
      tile.toggleAttribute('data-grab', writable && outlined && song >= 0);
    });
  }

  // Every tile has its number at the top left and its flags at the top right; the stylesheet shows the sfx of its four
  // channels under them where the tile has room for them whole. The default pattern, which PICO-8 reads for a row that a
  // cart leaves out, is empty.
  private fill(tile: HTMLButtonElement, p: number, memory: Uint8Array, sound: SoundAnalysis): void {
    const name = format(this.strings.pattern, p), number = element('span', '', String(p));
    if (isDefaultPattern(memory, p)) {
      tile.className = 'tile empty';
      tile.setAttribute('aria-label', format(this.strings.pair, name, this.strings.empty));
      tile.replaceChildren(element('span', 'tin', element('span', 'th', number)));
      return;
    }
    const pattern = patternAt(memory, p);
    const song = songIndexOf(sound.songs, p);
    tile.className = 'tile';
    const facts = FLAGS.filter(({ flag }) => pattern[flag]);
    tile.setAttribute('aria-label', facts.reduce((label, { fact }) => format(this.strings.pair, label, this.strings[fact]), name));
    const band = song >= 0 ? [element('span', `band song-${this.colours[song]}`)] : [];
    const icons = this.flagIcons(pattern);
    const line = element('span', 'th', number, ...(icons.length > 0 ? [element('span', 'fl', ...icons)] : []));
    const boxes = pattern.channels.map(channel => element('span', channelOn(channel) ? 'ch' : 'ch off', String(channelSfx(channel))));
    tile.replaceChildren(...band, element('span', 'tin', line, element('span', 'chs', ...boxes)));
  }

  // A loop start and a loop end on the same pattern, which loop that pattern, show as the loop icon of the song chips, so
  // that a tile shows two icons at most, and the header row leaves room for two.
  private flagIcons({ loopStart, loopEnd, stop }: Pattern): SVGSVGElement[] {
    const { strings } = this;
    const icons: SVGSVGElement[] = [];
    if (loopStart && loopEnd) icons.push(icon('loop', 12, [strings.loopStart, strings.loopEnd].join(strings.listSeparator)));
    else if (loopStart) icons.push(icon('loopStart', 12, strings.loopStart));
    else if (loopEnd) icons.push(icon('loopEnd', 12, strings.loopEnd));
    if (stop) icons.push(icon('stop', 12, strings.stop));
    return icons;
  }

  // An arrow with nothing selected selects pattern 0, and with songs selected the first pattern of the first. Alt with
  // an arrow moves the selected song, and the view takes it from wherever the focus is.
  private key(event: KeyboardEvent): void {
    const step = ARROW_STEPS[event.key], input = this.input;
    if (!step || !input || this.element.hidden || event.target !== this.content || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const selection = input.state.selection;
    if (selection?.kind !== 'pattern') {
      const first = input.sound.songs[selectedSongs(selection)[0]];
      this.events.select({ kind: 'pattern', pattern: first ? first.first : 0 });
      return;
    }
    const next = this.slots.step(selection.pattern, step);
    if (next !== undefined) this.events.select({ kind: 'pattern', pattern: next });
  }
}
