import type { SharedRegion } from '../cart/cart';
import type { CartAnalysis, GraphicsAnalysis, SfxState, SoundAnalysis } from '../analysis/usage';
import type { MusicSelection, Rect, StringKey, WebviewStrings } from './protocol';
import { FIRST_SHARED_SPRITE, mapTile, spriteFlags, spritePixel } from '../cart/memory';
import { isEmptySfx, sfxHeader, sfxLoop } from '../analysis/sfx';
import { channelOn, channelSfx, isDefaultPattern, nextPattern, patternAt, Song, songOf } from '../analysis/music';

// A link to the map opens it with every cell of the sprite highlighted.
export type InfoTarget =
  | { tab: 'sprites'; sprite: number }
  | { tab: 'map'; highlight: number }
  | { tab: 'sfx'; sfx: number }
  | { tab: 'music'; selection: MusicSelection };

// A highlight part is the map's toggle for the cells that use the same sprite.
export type InfoPart =
  | { kind: 'text'; text: string }
  | { kind: 'flags'; text: string; flags: number[] }
  | { kind: 'state'; state: SfxState; text: string }
  | { kind: 'link'; text: string; target: InfoTarget }
  | { kind: 'highlight'; text: string; on: boolean };

export type Info = { kind: 'hint'; text: string } | { kind: 'item'; title: string; parts: InfoPart[]; code?: string };

export interface DescribeInput { memory: Uint8Array; analysis: CartAnalysis; shared: SharedRegion; strings: WebviewStrings }

export function format(template: string, ...values: (string | number)[]): string {
  return template.replace(/\{(\d+)\}/g, (match, index: string) => (Number(index) < values.length ? String(values[Number(index)]) : match));
}

export function ranges(numbers: readonly number[], separator: string): string {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const runs: string[] = [];
  for (let start = 0; start < sorted.length;) {
    let end = start;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end++;
    runs.push(end === start ? String(sorted[start]) : `${sorted[start]}–${sorted[end]}`);
    start = end + 1;
  }
  return runs.join(separator);
}

const STATE_TEXT: Record<SfxState, StringKey> = { empty: 'stateEmpty', music: 'stateMusic', instrument: 'stateInstrument', unused: 'stateUnused' };

const hint = (value: string): Info => ({ kind: 'hint', text: value });
const text = (value: string): InfoPart => ({ kind: 'text', text: value });
const link = (value: string, target: InfoTarget): InfoPart => ({ kind: 'link', text: value, target });

function setFlags(memory: Uint8Array, sprite: number): number[] {
  const flags = spriteFlags(memory, sprite);
  return [0, 1, 2, 3, 4, 5, 6, 7].filter(i => (flags >> i) & 1);
}

function flagsPart(flags: number[], strings: WebviewStrings): InfoPart {
  return flags.length > 0 ? { kind: 'flags', text: strings.flagsText, flags } : text(strings.noFlags);
}

function patternsText(patterns: readonly number[], strings: WebviewStrings): string {
  return format(patterns.length === 1 ? strings.patternOne : strings.patternMany, ranges(patterns, strings.listSeparator));
}

function blank(memory: Uint8Array, sprite: number): boolean {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (spritePixel(memory, sprite, x, y) !== 0) return false;
  return true;
}

// Sprite 0 and an empty sprite say what they are rather than which flags and map cells they lack.
function spriteParts(sprite: number, graphics: GraphicsAnalysis, { memory, shared, strings }: DescribeInput): InfoPart[] {
  const flags = setFlags(memory, sprite);
  const empty = sprite !== 0 && flags.length === 0 && blank(memory, sprite);
  const zeroOrEmpty = sprite === 0 || empty;
  const cells = graphics.mapCells[sprite];
  const parts = [text(format(strings.position, (sprite & 15) * 8, (sprite >> 4) * 8))];
  if (sprite === 0) parts.push(text(strings.spriteZero));
  else if (empty) parts.push(text(strings.empty));
  if (flags.length > 0 || !zeroOrEmpty) parts.push(flagsPart(flags, strings));
  if (sprite !== 0 && cells > 0) {
    parts.push(link(format(cells === 1 ? strings.mapCellsOne : strings.mapCellsMany, cells), { tab: 'map', highlight: sprite }));
  } else if (!zeroOrEmpty) parts.push(text(strings.notOnMap));
  if (sprite >= FIRST_SHARED_SPRITE && shared === 'undecided') {
    const row = 32 + ((sprite - FIRST_SHARED_SPRITE) >> 4) * 4;
    parts.push(text(format(strings.sharedRows, row, row + 3)));
  }
  return parts;
}

export function describeSprites(selection: Rect | undefined, input: DescribeInput): Info {
  const { analysis: { graphics }, strings } = input;
  if (!selection || !graphics) return hint(strings.hintSprites);
  const { x, y, w, h } = selection;
  const first = y * 16 + x;
  if (w === 1 && h === 1) {
    return { kind: 'item', title: format(strings.sprite, first), parts: spriteParts(first, graphics, input), code: `spr(${first}, x, y)` };
  }
  return {
    kind: 'item',
    title: format(strings.spriteBlock, first, (y + h - 1) * 16 + x + w - 1),
    parts: [text(format(strings.size, w, h)), text(format(strings.blockPosition, x * 8, y * 8, w * 8, h * 8))],
    code: `spr(${first}, x, y, ${w}, ${h})`,
  };
}

// While the shared region is the map, sprites 128–255 are map data, and the Sprites tab does not let them be selected.
function cellParts(sprite: number, highlight: number | null, graphics: GraphicsAnalysis, { memory, shared, strings }: DescribeInput): InfoPart[] {
  if (sprite === 0) return [text(strings.cellSpriteZero)];
  const count = graphics.mapCells[sprite];
  const name = format(strings.cellSprite, sprite);
  const parts = [
    shared === 'map' && sprite >= FIRST_SHARED_SPRITE ? text(name) : link(name, { tab: 'sprites', sprite }),
    flagsPart(setFlags(memory, sprite), strings),
    text(format(count === 1 ? strings.sameSpriteOne : strings.sameSpriteMany, count)),
  ];
  const on = highlight === sprite;
  if (count > 1) parts.push({ kind: 'highlight', text: on ? strings.clearHighlight : strings.highlight, on });
  return parts;
}

export function describeCells(selection: Rect | undefined, highlight: number | null, input: DescribeInput): Info {
  const { analysis: { graphics }, strings } = input;
  if (!selection || !graphics) return hint(strings.hintMap);
  const { x, y, w, h } = selection;
  if (w === 1 && h === 1) {
    const parts = cellParts(mapTile(input.memory, x, y), highlight, graphics, input);
    return { kind: 'item', title: format(strings.cell, x, y), parts, code: `mget(${x}, ${y})` };
  }
  return {
    kind: 'item',
    title: format(strings.cells, x, y, x + w - 1, y + h - 1),
    parts: [text(format(strings.size, w, h)), text(format(strings.pixelSize, w * 8, h * 8))],
    code: `map(${x}, ${y}, x, y, ${w}, ${h})`,
  };
}

// The patterns that play the sfx and the channels they play it on, and the patterns that hold it on a channel that
// is off. Unlike SfxUsage.mutedPatterns, muted keeps a pattern that also plays the sfx on another channel.
function sfxPatterns(memory: Uint8Array, sfx: number): { playing: number[]; channels: number[]; muted: number[] } {
  const playing = new Set<number>(), channels = new Set<number>(), muted = new Set<number>();
  for (let p = 0; p < 64; p++) {
    if (isDefaultPattern(memory, p)) continue;
    patternAt(memory, p).channels.forEach((c, channel) => {
      if (channelSfx(c) !== sfx) return;
      if (channelOn(c)) {
        playing.add(p);
        channels.add(channel);
      } else muted.add(p);
    });
  }
  return { playing: [...playing], channels: [...channels], muted: [...muted] };
}

function headerParts(memory: Uint8Array, sfx: number, strings: WebviewStrings): InfoPart[] {
  const header = sfxHeader(memory, sfx);
  const loop = sfxLoop(header);
  const parts = [text(format(strings.speed, header.speed))];
  if (loop.kind === 'loop') parts.push(text(format(strings.loopRange, loop.start, loop.end)));
  if (loop.kind === 'length') parts.push(text(format(strings.lengthNotes, loop.notes)));
  if (header.waveform) parts.push(text(strings.waveformInstrument));
  return parts;
}

export function describeSfx(sfx: number | undefined, input: DescribeInput): Info {
  const { memory, analysis: { sound }, strings } = input;
  if (sfx === undefined || !sound) return hint(strings.hintSfx);
  const usage = sound.sfx[sfx];
  const { playing, channels, muted } = sfxPatterns(memory, sfx);
  const parts: InfoPart[] = [{ kind: 'state', state: usage.state, text: strings[STATE_TEXT[usage.state]] }];
  if (playing.length > 0) {
    const channelsText = format(channels.length === 1 ? strings.channelOne : strings.channelMany, ranges(channels, strings.listSeparator));
    const where = format(strings.pair, patternsText(playing, strings), channelsText);
    parts.push(link(where, { tab: 'music', selection: { kind: 'pattern', pattern: playing[0] } }));
  }
  if (muted.length > 0) parts.push(text(format(strings.mutedIn, patternsText(muted, strings))));
  for (const instrument of usage.instruments) parts.push(link(format(strings.playsInstrument, instrument), { tab: 'sfx', sfx: instrument }));
  for (const player of usage.usedAsInstrumentBy) parts.push(link(format(strings.instrumentOf, player), { tab: 'sfx', sfx: player }));
  if (!isEmptySfx(memory, sfx)) parts.push(...headerParts(memory, sfx, strings));
  return { kind: 'item', title: format(strings.sfx, sfx), parts, code: `sfx(${sfx})` };
}

export function songChannels(memory: Uint8Array, song: Song): { on: number[]; muted: { channel: number; patterns: number[] }[] } {
  const playing = new Set<number>();
  const off: number[][] = [[], [], [], []];
  for (let p = song.first; p <= song.last; p++) {
    if (isDefaultPattern(memory, p)) continue;
    patternAt(memory, p).channels.forEach((c, channel) => {
      if (channelOn(c)) playing.add(channel);
      else off[channel].push(p);
    });
  }
  const on = [0, 1, 2, 3].filter(channel => playing.has(channel));
  return { on, muted: on.filter(channel => off[channel].length > 0).map(channel => ({ channel, patterns: off[channel] })) };
}

// The pattern that playback goes back to at the loop end, from the first start of the song whose playback loops.
// Playback from every start stops when the song does not loop.
function loopTarget(memory: Uint8Array, song: Song): number | undefined {
  for (const start of song.starts) {
    const seen = new Set<number>();
    let p: number | undefined = start;
    while (p !== undefined && !seen.has(p)) {
      seen.add(p);
      p = nextPattern(memory, p);
    }
    if (p !== undefined) return p;
  }
  return undefined;
}

function describeSong(index: number, sound: SoundAnalysis, { memory, strings }: DescribeInput): Info {
  const song = sound.songs[index];
  const span = patternsText(Array.from({ length: song.last - song.first + 1 }, (_, i) => song.first + i), strings);
  const back = loopTarget(memory, song);
  const { on, muted } = songChannels(memory, song);
  const sfx = sound.songSfx[index];
  const instruments = sound.songInstruments[index];
  const parts = [
    text(back === undefined ? format(strings.thenStops, span) : format(strings.thenBack, span, back)),
    text(on.length === 1 ? format(strings.channelOnly, on[0]) : format(strings.channelMany, ranges(on, strings.listSeparator))),
    ...muted.map(({ channel, patterns }) => text(format(strings.channelMutedIn, channel, patternsText(patterns, strings)))),
    link(format(strings.sfxList, sfx.join(strings.listSeparator)), { tab: 'sfx', sfx: sfx[0] }),
  ];
  if (instruments.length > 0) {
    parts.push(link(format(strings.instrumentList, instruments.join(strings.listSeparator)), { tab: 'sfx', sfx: instruments[0] }));
  }
  return { kind: 'item', title: format(strings.songAt, song.first), parts, code: `music(${song.first})` };
}

function describePattern(p: number, sound: SoundAnalysis, { memory, strings }: DescribeInput): Info {
  const title = format(strings.pattern, p);
  if (isDefaultPattern(memory, p)) return { kind: 'item', title, parts: [text(strings.empty)] };
  const pattern = patternAt(memory, p);
  const parts: InfoPart[] = [];
  const song = songOf(sound.songs, p);
  if (song) parts.push(link(format(strings.inSongAt, song.first), { tab: 'music', selection: { kind: 'song', song: sound.songs.indexOf(song) } }));
  const playing = pattern.channels.filter(channelOn).map(channelSfx);
  if (playing.length > 0) parts.push(text(format(strings.sfxList, playing.join(strings.listSeparator))));
  pattern.channels.forEach((c, channel) => {
    if (!channelOn(c)) parts.push(text(format(strings.channelMuted, channel, channelSfx(c))));
  });
  const facts: [boolean, string][] = [[pattern.loopStart, strings.loopStartFact], [pattern.loopEnd, strings.loopEndFact], [pattern.stop, strings.stopFact]];
  for (const [set, fact] of facts) if (set) parts.push(text(fact));
  return { kind: 'item', title, parts, code: `music(${p})` };
}

export function describeMusic(selection: MusicSelection | undefined, input: DescribeInput): Info {
  const { sound } = input.analysis;
  if (!selection || !sound) return hint(input.strings.hintMusic);
  return selection.kind === 'song' ? describeSong(selection.song, sound, input) : describePattern(selection.pattern, sound, input);
}
