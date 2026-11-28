import type { SoundAnalysis } from '../analysis/usage';
import type { WebviewStrings } from '../view/protocol';
import { channelOn, channelSfx, isDefaultPattern, patternAt, Song, songOf } from '../analysis/music';
import { format } from './draw';

export type MusicSelection = { kind: 'song'; song: number } | { kind: 'pattern'; pattern: number };

// media/cart.css colours the classes song-0 to song-5.
const SONG_COLOURS = 6;

export function songIndexOf(songs: readonly Song[], pattern: number): number {
  const song = songOf(songs, pattern);
  return song ? songs.indexOf(song) : -1;
}

export function songTitle(index: number, song: Song, strings: WebviewStrings): string {
  return song.first === song.last
    ? format(strings.songPattern, index, song.first)
    : format(strings.songRange, index, song.first, song.last);
}

export function songFacts(index: number, sound: SoundAnalysis, strings: WebviewStrings): string[] {
  const instruments = sound.songInstruments[index];
  return [
    sound.songs[index].loops ? strings.loops : strings.stops,
    format(strings.songSfx, sound.songSfx[index].join(strings.listSeparator)),
    instruments.length > 0 ? format(strings.instruments, instruments.join(strings.listSeparator)) : strings.noInstruments,
  ];
}

function span(className: string, text = ''): HTMLSpanElement {
  const node = document.createElement('span');
  node.className = className;
  node.textContent = text;
  return node;
}

export interface MusicTabInput {
  memory: Uint8Array;
  sound: SoundAnalysis;
  selected: MusicSelection | undefined;
}

export class MusicTab {
  readonly element = document.createElement('div');
  private readonly songList = document.createElement('div');
  private readonly bars: HTMLButtonElement[] = [];
  private songButtons: HTMLButtonElement[] = [];
  private memory: Uint8Array | undefined;
  private selected: MusicSelection | undefined;

  constructor(private readonly strings: WebviewStrings, private readonly events: { select(selection: MusicSelection): void }) {
    this.songList.className = 'songs';
    const grid = document.createElement('div');
    grid.className = 'patterns';
    for (let p = 0; p < 64; p++) {
      const bar = document.createElement('button');
      bar.addEventListener('click', () => events.select({ kind: 'pattern', pattern: p }));
      this.bars.push(bar);
      grid.append(bar);
    }
    const scroll = document.createElement('div');
    scroll.className = 'scroll';
    scroll.append(this.songList, grid);
    this.element.className = 'tab music';
    this.element.append(scroll);
  }

  render(input: MusicTabInput): void {
    if (input.memory !== this.memory) {
      this.memory = input.memory;
      this.fillSongs(input.sound);
      this.bars.forEach((bar, p) => this.fillBar(bar, p, input));
    }
    const selected = input.selected;
    this.selected = selected;
    const song = selected?.kind === 'song' ? input.sound.songs[selected.song] : undefined;
    this.songButtons.forEach((button, k) => button.setAttribute('aria-pressed', String(selected?.kind === 'song' && selected.song === k)));
    this.bars.forEach((bar, p) => {
      bar.setAttribute('aria-pressed', String(selected?.kind === 'pattern' && selected.pattern === p));
      bar.classList.toggle('highlight', song !== undefined && song.first <= p && p <= song.last);
    });
  }

  scrollToSelected(): void {
    const selected = this.selected;
    if (!selected) return;
    const target = selected.kind === 'pattern' ? this.bars[selected.pattern] : this.songButtons[selected.song];
    target?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  }

  private fillSongs(sound: SoundAnalysis): void {
    this.songButtons = sound.songs.map((song, k) => {
      const button = document.createElement('button');
      button.className = `song song-${k % SONG_COLOURS}`;
      button.append(span('title', songTitle(k, song, this.strings)), span('facts', songFacts(k, sound, this.strings).join(this.strings.factSeparator)));
      button.addEventListener('click', () => this.events.select({ kind: 'song', song: k }));
      return button;
    });
    if (this.songButtons.length > 0) this.songList.replaceChildren(...this.songButtons);
    else this.songList.replaceChildren(span('hint', this.strings.noSongs));
  }

  private fillBar(bar: HTMLButtonElement, p: number, { memory, sound }: MusicTabInput): void {
    const song = songIndexOf(sound.songs, p);
    bar.className = song >= 0 ? `pattern-bar song-${song % SONG_COLOURS}` : 'pattern-bar';
    const number = span('number', String(p));
    if (isDefaultPattern(memory, p)) {
      bar.classList.add('blank');
      bar.replaceChildren(number, ...[0, 1, 2, 3].map(() => span('channel')));
      return;
    }
    const pattern = patternAt(memory, p);
    const cells = pattern.channels.map(c => span(channelOn(c) ? 'channel' : 'channel off', String(channelSfx(c))));
    const markers = span('markers');
    const flags: [boolean, string, string][] = [
      [pattern.loopStart, '▸', this.strings.loopStart], [pattern.loopEnd, '◂', this.strings.loopEnd], [pattern.stop, '■', this.strings.stop],
    ];
    for (const [set, glyph, name] of flags) {
      if (!set) continue;
      const marker = span('marker', glyph);
      marker.title = name;
      marker.setAttribute('aria-label', name);
      markers.append(marker);
    }
    bar.replaceChildren(number, ...cells, markers);
  }
}
