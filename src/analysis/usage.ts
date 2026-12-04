import { Cart, SharedRegion, firstUnreadable, GRAPHICS_SECTIONS, SOUND_SECTIONS } from '../cart/cart';
import { mapTile } from '../cart/memory';
import { isEmptySfx, instrumentsOf, instrumentClosure } from './sfx';
import { detectSongs, channelOn, channelSfx, patternAt, Song } from './music';

export type SfxState = 'empty' | 'music' | 'instrument' | 'unused';

export interface SfxUsage {
  state: SfxState;
  patterns: number[];
  mutedPatterns: number[];
  instruments: number[];
  usedAsInstrumentBy: number[];
}

export interface SoundAnalysis { songs: Song[]; sfx: SfxUsage[]; songSfx: number[][]; songInstruments: number[][] }

export interface GraphicsAnalysis { mapRows: 32 | 64; mapCells: number[] }

export interface CartAnalysis { sound: SoundAnalysis | undefined; graphics: GraphicsAnalysis | undefined }

export function analyzeCart(cart: Cart, shared: SharedRegion): CartAnalysis {
  return {
    sound: firstUnreadable(cart, SOUND_SECTIONS) === undefined ? analyzeSound(cart.memory) : undefined,
    graphics: firstUnreadable(cart, GRAPHICS_SECTIONS) === undefined ? analyzeGraphics(cart.memory, shared) : undefined,
  };
}

// Channel i (0–3) off with its sfx number equal to i+1 is a placeholder and refers to no sfx; every
// other off channel is a muted reference (design 3.1). The default row 41 42 43 44 falls out of this
// rule naturally, since each of its channels holds exactly its placeholder number.
export function isPlaceholder(channel: number, index: number): boolean {
  return !channelOn(channel) && channelSfx(channel) === index + 1;
}

export function sfxOfPattern(memory: Uint8Array, pattern: number): { on: Set<number>; all: Set<number> } {
  const channels = patternAt(memory, pattern).channels;
  const on = new Set<number>();
  const all = new Set<number>();
  for (let i = 0; i < 4; i++) {
    const ch = channels[i];
    if (isPlaceholder(ch, i)) continue;
    all.add(channelSfx(ch));
    if (channelOn(ch)) on.add(channelSfx(ch));
  }
  return { on, all };
}

export function analyzeSound(memory: Uint8Array): SoundAnalysis {
  const byPattern = Array.from({ length: 64 }, (_, p) => sfxOfPattern(memory, p));
  const patterns: number[][] = Array.from({ length: 64 }, () => []);
  const mutedPatterns: number[][] = Array.from({ length: 64 }, () => []);
  byPattern.forEach(({ on, all }, p) => all.forEach(s => (on.has(s) ? patterns : mutedPatterns)[s].push(p)));

  const instruments = Array.from({ length: 64 }, (_, s) => instrumentsOf(memory, s));
  const usedAsInstrumentBy: number[][] = Array.from({ length: 64 }, () => []);
  instruments.forEach((list, s) => list.forEach(i => usedAsInstrumentBy[i].push(s)));

  const sfx = Array.from({ length: 64 }, (_, s): SfxUsage => ({
    state: patterns[s].length > 0 || mutedPatterns[s].length > 0 ? 'music'
      : usedAsInstrumentBy[s].length > 0 ? 'instrument'
      : isEmptySfx(memory, s) ? 'empty'
      : 'unused',
    patterns: patterns[s],
    mutedPatterns: mutedPatterns[s],
    instruments: instruments[s],
    usedAsInstrumentBy: usedAsInstrumentBy[s],
  }));

  const songs = detectSongs(memory);
  const songSfx = songs.map(song => {
    const found = new Set<number>();
    for (let p = song.first; p <= song.last; p++) byPattern[p].all.forEach(s => found.add(s));
    return [...found].sort((a, b) => a - b);
  });
  const songInstruments = songSfx.map(list => instrumentClosure(memory, list));
  return { songs, sfx, songSfx, songInstruments };
}

// Map rows 32–63 share their memory with sprites 128–255, so they count as map only when the region it is given says
// map: the cart's setting, or in the cart view, while the setting is Not set, the region taken from the code. The
// analysis does not guess the region from the data.
function analyzeGraphics(memory: Uint8Array, shared: SharedRegion): GraphicsAnalysis {
  const mapRows = shared === 'map' ? 64 : 32;
  const mapCells: number[] = Array(256).fill(0);
  for (let r = 0; r < mapRows; r++) for (let c = 0; c < 128; c++) mapCells[mapTile(memory, c, r)]++;
  return { mapRows, mapCells };
}
