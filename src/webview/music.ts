import type { Pattern, Song } from '../analysis/music';
import type { SoundAnalysis } from '../analysis/usage';
import type { MusicSelection, StringKey, WebviewStrings } from '../view/protocol';
import type { ViewState } from '../view/viewState';
import { channelOn, channelSfx, isDefaultPattern, patternAt, songIndexOf } from '../analysis/music';
import { format } from '../view/describe';
import { ARROW_STEPS } from '../view/viewState';
import { element, icon } from './dom';
import { PopupMenu } from './menu';
import { SlotGrid } from './slots';

export interface MusicTabInput {
  memory: Uint8Array;
  sound: SoundAnalysis;
  state: ViewState['music'];
}

export interface MusicTabEvents {
  select(selection: MusicSelection): void;
}

// The stylesheet gives the songs in order the band colours song-0 to song-5, and the seventh song the first again.
const songColour = (song: number) => `song-${song % 6}`;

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
  // The tools: the label, a chip for each song, and +N, the chip of the songs that two rows of chips have no room for,
  // which opens a menu of them.
  private readonly songs: HTMLElement;
  private chips: HTMLButtonElement[] = [];
  private readonly moreCount = element('span', 'range');
  private readonly moreChip = element('button', 'chip', this.moreCount);
  private readonly more: PopupMenu;
  private moreItems: HTMLButtonElement[] = [];
  // The chips of the first songs show, as many as two rows have room for, and the rest are in the menu of +N; the chips
  // were fitted to the window at this width.
  private shown = 0;
  private fittedWidth = 0;
  private readonly slots: SlotGrid;
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
  private readonly onResize = () => this.resized();
  private input: MusicTabInput | undefined;
  // The memory and the analysis that the chips and the tiles show.
  private filled: { memory: Uint8Array; sound: SoundAnalysis } | undefined;

  constructor(strings: WebviewStrings, content: HTMLElement, events: MusicTabEvents) {
    this.strings = strings;
    this.content = content;
    this.events = events;
    this.label = element('span', 'glabel', strings.songs);
    this.label.id = 'songs-label';
    this.songs = element('div', 'songs', this.label);
    this.songs.setAttribute('role', 'group');
    this.songs.setAttribute('aria-labelledby', this.label.id);
    this.more = new PopupMenu('more', this.moreChip, index => events.select({ kind: 'song', song: this.shown + index }));
    this.more.menu.setAttribute('aria-labelledby', this.label.id);
    this.slots = new SlotGrid(strings.tabMusic, content, pattern => events.select({ kind: 'pattern', pattern }));
    // A song selects every pattern of it.
    this.slots.element.setAttribute('aria-multiselectable', 'true');
    this.element.append(this.slots.element);
    content.addEventListener('keydown', this.onKey);
    // The tools take the width of the window, less that of the tabs, which changes only with a new show.
    window.addEventListener('resize', this.onResize);
  }

  tools(): HTMLElement[] {
    return [this.songs];
  }

  render(input: MusicTabInput): void {
    this.input = input;
    const { memory, sound } = input;
    if (this.filled?.memory !== memory || this.filled.sound !== sound) {
      this.filled = { memory, sound };
      this.fillSongs(sound);
      this.slots.tiles.forEach((tile, p) => this.fill(tile, p, memory, sound));
      this.fittedWidth = 0;
    }
    if (this.fittedWidth !== innerWidth) this.fit(sound);
    this.showSelection(sound);
  }

  dispose(): void {
    this.content.removeEventListener('keydown', this.onKey);
    window.removeEventListener('resize', this.onResize);
  }

  // A hidden tab has no tools in the header to fit; it fits them when it shows again.
  private resized(): void {
    const sound = this.filled?.sound;
    if (!sound || !this.songs.isConnected || this.fittedWidth === innerWidth) return;
    this.fit(sound);
    this.showSelection(sound);
  }

  // PICO-8 has no song numbers, and music(n) takes a pattern, so a chip names its song by the range of its patterns. The
  // menu of +N shows the same chip for each song in it.
  private songChip(song: Song, k: number): HTMLButtonElement {
    const loops = song.loopTo !== null;
    const range = song.first === song.last ? String(song.first) : `${song.first}–${song.last}`;
    const chip = element('button', 'chip', element('span', `dot ${songColour(k)}`), element('span', 'range', range), icon(loops ? 'loop' : 'stop'));
    chip.setAttribute('aria-label', format(loops ? this.strings.songChipLoops : this.strings.songChipStops, song.first));
    return chip;
  }

  private fillSongs(sound: SoundAnalysis): void {
    this.chips = sound.songs.map((song, k) => {
      const chip = this.songChip(song, k);
      chip.addEventListener('click', () => this.events.select({ kind: 'song', song: k }));
      return chip;
    });
    const none = element('span', 'nosongs', this.strings.noSongs);
    this.songs.replaceChildren(this.label, ...(this.chips.length > 0 ? [...this.chips, this.more.element] : [none]));
  }

  // The chips take two rows at most. Once they wrap onto more, the songs from the third row on, and as many more as +N
  // needs room for at the end of the second, go into the menu of +N.
  private fit(sound: SoundAnalysis): void {
    if (!this.songs.isConnected) return;
    this.fittedWidth = innerWidth;
    const { chips } = this, wrap = this.more.element;
    for (const chip of chips) chip.hidden = false;
    wrap.hidden = true;
    const rows = [...new Set(chips.map(chip => chip.offsetTop))].sort((a, b) => a - b);
    let shown = chips.length;
    if (rows.length > 2) {
      shown = chips.findIndex(chip => chip.offsetTop > rows[1]);
      chips.forEach((chip, k) => { chip.hidden = k >= shown; });
      wrap.hidden = false;
      for (;;) {
        this.moreCount.textContent = `+${chips.length - shown}`;
        if (wrap.offsetTop <= rows[1] || shown === 0) break;
        chips[--shown].hidden = true;
      }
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
  }

  private showSelection(sound: SoundAnalysis): void {
    const selection = this.input?.state.selection, selected = selection?.kind === 'song' ? selection.song : -1;
    this.chips.forEach((chip, k) => chip.setAttribute('aria-pressed', String(k === selected)));
    this.moreChip.setAttribute('aria-pressed', String(selected >= this.shown));
    this.moreItems.forEach((item, i) => item.setAttribute('aria-checked', String(this.shown + i === selected)));
    const song = sound.songs[selected];
    this.slots.tiles.forEach((tile, p) => {
      const outlined = song ? song.first <= p && p <= song.last : selection?.kind === 'pattern' && selection.pattern === p;
      tile.setAttribute('aria-selected', String(outlined));
    });
  }

  // The stylesheet lays out what a tile holds, .tin, by the size of the tile. The default pattern, which PICO-8 reads
  // for a row that a cart leaves out, is empty.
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
    const band = song >= 0 ? [element('span', `band ${songColour(song)}`)] : [];
    const icons = this.flagIcons(pattern);
    const line = element('span', 'th', number, ...(icons.length > 0 ? [element('span', 'fl', ...icons)] : []));
    const boxes = pattern.channels.map(channel => element('span', channelOn(channel) ? 'ch' : 'ch off', String(channelSfx(channel))));
    tile.replaceChildren(...band, element('span', 'tin', line, element('span', 'chs', ...boxes)));
  }

  // A loop start and a loop end on the same pattern, which loop that pattern, show as the loop icon of the song chips, so
  // that a tile shows two icons at most and every form of the tile can leave room for two.
  private flagIcons({ loopStart, loopEnd, stop }: Pattern): SVGSVGElement[] {
    const { strings } = this;
    const icons: SVGSVGElement[] = [];
    if (loopStart && loopEnd) icons.push(icon('loop', 12, [strings.loopStart, strings.loopEnd].join(strings.listSeparator)));
    else if (loopStart) icons.push(icon('loopStart', 12, strings.loopStart));
    else if (loopEnd) icons.push(icon('loopEnd', 12, strings.loopEnd));
    if (stop) icons.push(icon('stop', 12, strings.stop));
    return icons;
  }

  // An arrow with nothing selected selects pattern 0, and with a song selected the song's first pattern.
  private key(event: KeyboardEvent): void {
    const step = ARROW_STEPS[event.key], input = this.input;
    if (!step || !input || this.element.hidden || event.target !== this.content || event.defaultPrevented) return;
    if (event.altKey || event.ctrlKey || event.metaKey) return;
    event.preventDefault();
    const selection = input.state.selection;
    if (selection?.kind !== 'pattern') {
      this.events.select({ kind: 'pattern', pattern: selection ? input.sound.songs[selection.song].first : 0 });
      return;
    }
    const next = this.slots.step(selection.pattern, step);
    if (next !== undefined) this.events.select({ kind: 'pattern', pattern: next });
  }
}
