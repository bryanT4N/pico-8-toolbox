import type { SoundAnalysis } from '../analysis/usage';
import type { MusicSelection, StringKey, WebviewStrings } from '../view/protocol';
import type { ViewState } from '../view/viewState';
import { channelOn, channelSfx, isDefaultPattern, patternAt } from '../analysis/music';
import { format } from '../view/describe';
import { ARROW_STEPS } from '../view/viewState';
import { element, icon } from './dom';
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

// Each flag of a pattern shows as its icon, titled with its name, and the label of the tile states it as a fact.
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
  // The tools: the label and a chip for each song, which wrap onto more rows in a narrow header.
  private readonly songs: HTMLElement;
  private chips: HTMLButtonElement[] = [];
  private readonly slots: SlotGrid;
  private readonly onKey = (event: KeyboardEvent) => this.key(event);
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
    this.slots = new SlotGrid(strings.tabMusic, content, pattern => events.select({ kind: 'pattern', pattern }));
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
    const { memory, sound, state: { selection } } = input;
    if (this.filled?.memory !== memory || this.filled.sound !== sound) {
      this.filled = { memory, sound };
      this.fillSongs(sound);
      this.slots.tiles.forEach((tile, p) => this.fill(tile, p, memory, sound));
    }
    const song = selection?.kind === 'song' ? sound.songs[selection.song] : undefined;
    this.chips.forEach((chip, k) => chip.setAttribute('aria-pressed', String(selection?.kind === 'song' && selection.song === k)));
    this.slots.tiles.forEach((tile, p) => {
      const selected = song ? song.first <= p && p <= song.last : selection?.kind === 'pattern' && selection.pattern === p;
      tile.setAttribute('aria-selected', String(selected));
    });
  }

  dispose(): void {
    this.content.removeEventListener('keydown', this.onKey);
  }

  // PICO-8 has no song numbers, and music(n) takes a pattern, so a chip names its song by the range of its patterns.
  private fillSongs(sound: SoundAnalysis): void {
    this.chips = sound.songs.map((song, k) => {
      const loops = song.loopTo !== null;
      const range = song.first === song.last ? String(song.first) : `${song.first}–${song.last}`;
      const chip = element('button', 'chip', element('span', `dot ${songColour(k)}`), element('span', 'range', range), icon(loops ? 'loop' : 'stop'));
      chip.setAttribute('aria-label', format(loops ? this.strings.songChipLoops : this.strings.songChipStops, song.first));
      chip.addEventListener('click', () => this.events.select({ kind: 'song', song: k }));
      return chip;
    });
    const none = element('span', 'nosongs', this.strings.noSongs);
    this.songs.replaceChildren(this.label, ...(this.chips.length > 0 ? this.chips : [none]));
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
    const flags = FLAGS.filter(({ flag }) => pattern[flag]);
    const song = sound.songs.findIndex(s => s.first <= p && p <= s.last);
    // The stylesheet gives two or three flags the room they need, or else makes the tile compact.
    tile.className = flags.length > 1 ? `tile flags-${flags.length}` : 'tile';
    tile.setAttribute('aria-label', flags.reduce((label, { fact }) => format(this.strings.pair, label, this.strings[fact]), name));
    const band = song >= 0 ? [element('span', `band ${songColour(song)}`)] : [];
    const icons = flags.map(({ flag }) => icon(flag, 12, this.strings[flag]));
    const line = element('span', 'th', number, ...(icons.length > 0 ? [element('span', 'fl', ...icons)] : []));
    const boxes = pattern.channels.map(channel => element('span', channelOn(channel) ? 'ch' : 'ch off', String(channelSfx(channel))));
    tile.replaceChildren(...band, element('span', 'tin', line, element('span', 'chs', ...boxes)));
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
