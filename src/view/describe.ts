import type { CartAnalysis, GraphicsAnalysis, SfxState, SfxUsage, SoundAnalysis } from '../analysis/usage';
import { isPlaceholder } from '../analysis/usage';
import type { Fitted } from '../art/fit';
import type { ImageSelection } from './imageSelect';
import type { MusicSelection, OperationResult, PaletteData, Rect, StringKey, TextFault, TextFileShown, TextShown, WebviewStrings } from './protocol';
import { blankSprite, mapTile, spriteFlags, spritePixel } from '../cart/memory';
import { colourHex } from '../cart/palette';
import { isSpritePlace } from '../cart/parts';
import type { PartUses } from '../cart/parts';
import { isEmptySfx, sfxHeader, sfxLoop } from '../analysis/sfx';
import { channelOn, channelSfx, isDefaultPattern, patternAt, Song, songIndexOf } from '../analysis/music';
import { highlightsOnly, spriteRect } from './viewState';

// A link to the map opens it with every cell of a sprite or of a block of sprites highlighted, the block in columns and
// rows of the sprite sheet, or with a region selected. A link to sprites with w and h selects the block of that size from
// the sprite. A link to an sfx with all selects the whole group that it is part of, such as the new sfx of a paste or the
// sfx that nothing uses.
export type InfoTarget =
  | { tab: 'sprites'; sprite: number; w?: number; h?: number }
  | { tab: 'map'; highlight: Rect }
  | { tab: 'map'; region: Rect }
  | { tab: 'sfx'; sfx: number; all?: number[] }
  | { tab: 'music'; selection: MusicSelection };

// A number, or a run of consecutive numbers written 'a–b', that links to its first item, or to the whole run; without a
// target it is plain text. template, if any, puts words around the link at {0}, as '{0} (channel 3)'.
export interface ListItem { text: string; target?: InfoTarget; template?: string }

// A list holds its items, joined by listSeparator, at {0} of its template. A highlight part is the map's toggle for the
// cells that use the same sprite. A code part of a result is a link that lists the places in code that operation id
// changed or that play what it replaced, with the words of its template, if any, around it at {0}, as a move puts it
// inside a sentence (m5 Call 17), and with unchecked those of the calls that the operation did not check; a fix part of
// a refused result the one button that answers the refusal and then does operation id (design 2.7), and an install part
// the link that installs PICO-8-LS (design 5). A place part is a link to where the code sets colour, an entry of the
// palette, which the host finds, as the view names no file (m5 palette Call 13), and with palt to where it makes the
// entry transparent or opaque (m6 Call 7). An include part is a link to the line of the cart that includes its generated
// file, which the host finds, with the words of its template around it at {0} (m7 flow Call 10), and a fontGuide part
// one to the documentation on pixel fonts.
export type InfoPart =
  | { kind: 'text'; text: string }
  | { kind: 'flags'; text: string; flags: number[] }
  | { kind: 'state'; state: SfxState; text: string }
  | { kind: 'link'; text: string; target: InfoTarget }
  | { kind: 'list'; template: string; items: ListItem[] }
  | { kind: 'highlight'; text: string; on: boolean }
  | { kind: 'code'; text: string; id: number; template?: string; unchecked?: true }
  | { kind: 'fix'; text: string; id: number }
  | { kind: 'install'; text: string }
  | { kind: 'place'; text: string; colour: number; palt?: true }
  | { kind: 'include'; text: string; template?: string }
  | { kind: 'fontGuide'; text: string };

// An item fills the three lines of the info bar: its title and call, its properties, and its relations with the actions
// that apply to it. A none fills only the first line, but for that of a cart without a font, whose properties and relations
// say what a font is for and where to get one. A result of an operation fills them until it is dismissed.
export type Info =
  | { kind: 'none'; text: string; properties?: InfoPart[]; relations?: InfoPart[] }
  | { kind: 'item'; title: string; code?: string; properties: InfoPart[]; relations: InfoPart[] }
  | { kind: 'result'; result: OperationResult };

// uses are those of the parts of the cart's shared memory, which say which sprites the Sprites tab can select.
export interface DescribeInput { memory: Uint8Array; analysis: CartAnalysis; uses: PartUses; strings: WebviewStrings }

// The size of a cart image, PNG_WIDTH × PNG_HEIGHT of cart/p8png.ts, which imports pngjs and so stays out of the webview;
// the test holds the two equal.
const CART_IMAGE = { width: 160, height: 205 };

export function format(template: string, ...values: (string | number)[]): string {
  return template.replace(/\{(\d+)\}/g, (match, index: string) => (Number(index) < values.length ? String(values[Number(index)]) : match));
}

// The runs of consecutive numbers among numbers, sorted and without duplicates, each as its first and last number.
function runs(numbers: readonly number[]): [number, number][] {
  const sorted = [...new Set(numbers)].sort((a, b) => a - b);
  const found: [number, number][] = [];
  for (let start = 0; start < sorted.length;) {
    let end = start;
    while (end + 1 < sorted.length && sorted[end + 1] === sorted[end] + 1) end++;
    found.push([sorted[start], sorted[end]]);
    start = end + 1;
  }
  return found;
}

export const runText = ([first, last]: [number, number]) => (first === last ? String(first) : `${first}–${last}`);

// The call that draws a sprite, or a block of w × h sprites, and the one that draws a region of the map, as the code of
// a selection and as the call of a result that placed or replaced it, which read alike.
export const sprCall = (sprite: number, w = 1, h = 1) => (w === 1 && h === 1 ? `spr(${sprite}, x, y)` : `spr(${sprite}, x, y, ${w}, ${h})`);
export const mapCall = ({ x, y, w, h }: Rect) => `map(${x}, ${y}, x, y, ${w}, ${h})`;

export function ranges(numbers: readonly number[], separator: string): string {
  return runs(numbers).map(runText).join(separator);
}

export function listItems(numbers: readonly number[], target: (first: number) => InfoTarget): ListItem[] {
  return runs(numbers).map(run => ({ text: runText(run), target: target(run[0]) }));
}

// The words of a part, as the tooltip of a cut line and a hover in code give them. The strings of the view and those of
// a result each hold the separator of list items.
export function partText(part: InfoPart, strings: Pick<WebviewStrings, 'listSeparator'>): string {
  switch (part.kind) {
    case 'text':
    case 'state':
    case 'link':
    case 'highlight':
    case 'fix':
    case 'install':
    case 'place':
    case 'fontGuide':
      return part.text;
    case 'code':
    case 'include':
      return format(part.template ?? '{0}', part.text);
    case 'flags':
      return `${part.text} ${part.flags.join(strings.listSeparator)}`;
    case 'list':
      return format(part.template, part.items.map(item => format(item.template ?? '{0}', item.text)).join(strings.listSeparator));
  }
}

const STATE_TEXT: Record<SfxState, StringKey> = { empty: 'stateEmpty', music: 'stateMusic', instrument: 'stateInstrument', unused: 'stateUnused' };
// The states in the order of the filter chips of the SFX tab, and the words for a count of sfx in one.
const STATE_ORDER: readonly SfxState[] = ['music', 'instrument', 'unused', 'empty'];
const stateCount = (state: SfxState, count: number, strings: WebviewStrings) =>
  format({ music: strings.countMusic, instrument: strings.countInstrument, unused: strings.countUnused, empty: strings.countEmpty }[state], count);

const none = (strings: WebviewStrings): Info => ({ kind: 'none', text: strings.noSelection });
export const text = (value: string): InfoPart => ({ kind: 'text', text: value });
const link = (value: string, target: InfoTarget): InfoPart => ({ kind: 'link', text: value, target });
const sfxTarget = (sfx: number): InfoTarget => ({ tab: 'sfx', sfx });
const patternTarget = (pattern: number): InfoTarget => ({ tab: 'music', selection: { kind: 'pattern', pattern } });

// The songs that hold any of the patterns, as one selection of a song or several, or none where no pattern lies in a
// song: a selection holds no run of patterns, so a group of them selects its songs (Call 25).
export function songsTarget(songs: readonly Song[], patterns: readonly number[]): InfoTarget | undefined {
  const indexes = [...new Set(patterns.map(p => songIndexOf(songs, p)).filter(index => index >= 0))].sort((a, b) => a - b);
  if (indexes.length === 0) return undefined;
  return { tab: 'music', selection: indexes.length === 1 ? { kind: 'song', song: indexes[0] } : { kind: 'songs', songs: indexes } };
}

// A list of numbers as runs of links, or no part for no numbers.
export function list(template: string, numbers: readonly number[], target: (first: number) => InfoTarget): InfoPart[] {
  return numbers.length > 0 ? [{ kind: 'list', template, items: listItems(numbers, target) }] : [];
}

function flagList(memory: Uint8Array, sprite: number): number[] {
  const flags = spriteFlags(memory, sprite);
  return [0, 1, 2, 3, 4, 5, 6, 7].filter(i => (flags >> i) & 1);
}

function flagsPart(flags: number[], strings: WebviewStrings): InfoPart {
  return flags.length > 0 ? { kind: 'flags', text: strings.flagsText, flags } : text(strings.noFlags);
}

// The template of the sfx that a song or a pattern plays, with the list of them at {0}.
const usesSfx = (strings: WebviewStrings) => format(strings.usesSfx, strings.tabSfx, '{0}');

// The words for n patterns, with the list of them at {0}.
const patternsTemplate = (n: number, strings: WebviewStrings) => (n === 1 ? strings.patternOne : strings.patternMany);

function patternsText(patterns: readonly number[], strings: WebviewStrings): string {
  return format(patternsTemplate(patterns.length, strings), ranges(patterns, strings.listSeparator));
}

// Sprite 0 and an empty sprite say what they are rather than which flags and map cells they lack.
function describeSprite(sprite: number, graphics: GraphicsAnalysis, { memory, strings }: DescribeInput): Info {
  const flags = flagList(memory, sprite);
  const empty = sprite !== 0 && flags.length === 0 && blankSprite(memory, sprite);
  const cells = graphics.mapCells[sprite];
  const properties = [text(format(strings.position, (sprite & 15) * 8, (sprite >> 4) * 8))];
  if (empty) properties.push(text(strings.empty));
  else if (sprite !== 0 || flags.length > 0) properties.push(flagsPart(flags, strings));
  const relations: InfoPart[] = [];
  if (sprite === 0) relations.push(text(strings.spriteZero));
  else if (cells > 0) relations.push(link(strings.onMap, { tab: 'map', highlight: spriteRect(sprite) }));
  else if (!empty) relations.push(text(strings.notOnMap));
  return { kind: 'item', title: format(strings.sprite, sprite), code: sprCall(sprite), properties, relations };
}

export function describeSprites(selection: Rect | undefined, input: DescribeInput): Info {
  const { analysis: { graphics }, strings } = input;
  if (!selection || !graphics) return none(strings);
  const { x, y, w, h } = selection;
  const first = y * 16 + x;
  if (w === 1 && h === 1) return describeSprite(first, graphics, input);
  // The block is on the map where a map cell shows any of its sprites, a link that highlights all their cells, as a
  // single sprite's does; sprite 0 fills none, since map() leaves its cells empty.
  let cells = 0;
  for (let row = y; row < y + h; row++) for (let column = x; column < x + w; column++) if (row + column > 0) cells += graphics.mapCells[row * 16 + column];
  return {
    kind: 'item',
    title: format(strings.spriteBlock, first, (y + h - 1) * 16 + x + w - 1),
    code: sprCall(first, w, h),
    properties: [text(format(strings.position, x * 8, y * 8)), text(format(strings.pixelSize, w * 8, h * 8)), text(format(strings.size, w, h))],
    relations: [cells === 0 ? text(strings.notOnMap) : link(strings.onMap, { tab: 'map', highlight: { x, y, w, h } })],
  };
}

// The runs of sprites as links that select them, a run split where a row of the sheet ends, so that each selects a
// block. A run so lies in one part, and one in a part that is not sprites is plain text, as the Sprites tab cannot
// select it (m5 Call 3).
export function spriteItems(sprites: readonly number[], uses: PartUses): ListItem[] {
  const rowRuns = runs(sprites).flatMap(([first, last]) => {
    const parts: [number, number][] = [];
    for (let start = first; start <= last; start = (start | 15) + 1) parts.push([start, Math.min(last, start | 15)]);
    return parts;
  });
  return rowRuns.map(run => ({
    text: runText(run),
    ...(isSpritePlace(uses, run[0]) ? { target: { tab: 'sprites', sprite: run[0], w: run[1] - run[0] + 1, h: 1 } } : {}),
  }));
}

// A number in a part that is not sprites is no sprite to the tool: it is named as plain text, as the Sprites tab cannot
// select it (m5 Call 3), and has no highlight toggle, as a highlight of it would hold a dimmed row, which the next show
// drops (m5 Call 12). The toggle shows Clear highlight while the highlight is this cell's sprite alone.
function describeCell(x: number, y: number, highlight: Rect | null, graphics: GraphicsAnalysis, { memory, uses, strings }: DescribeInput): Info {
  const sprite = mapTile(memory, x, y);
  const title = format(strings.cell, x, y);
  const code = `mget(${x}, ${y})`;
  if (sprite === 0) return { kind: 'item', title, code, properties: [text(strings.cellSpriteZero)], relations: [] };
  const others = graphics.mapCells[sprite] > 1, place = isSpritePlace(uses, sprite);
  const name = format(strings.cellSprite, sprite);
  const properties = [place ? link(name, { tab: 'sprites', sprite }) : text(name), flagsPart(flagList(memory, sprite), strings)];
  const relations = [text(others ? strings.otherCellsUseIt : strings.onlyThisCellUsesIt)];
  const on = highlightsOnly(highlight, sprite);
  if (others && place) relations.push({ kind: 'highlight', text: on ? strings.clearHighlight : strings.highlight, on });
  return { kind: 'item', title, code, properties, relations };
}

export function describeCells(selection: Rect | undefined, highlight: Rect | null, input: DescribeInput): Info {
  const { analysis: { graphics }, strings } = input;
  if (!selection || !graphics) return none(strings);
  const { x, y, w, h } = selection;
  if (w === 1 && h === 1) return describeCell(x, y, highlight, graphics, input);
  const used = new Set<number>();
  for (let row = y; row < y + h; row++) for (let column = x; column < x + w; column++) used.add(mapTile(input.memory, column, row));
  used.delete(0);
  const sprites = [...used];
  const template = sprites.length === 1 ? strings.usesSprite : format(strings.usesSprites, sprites.length, '{0}');
  return {
    kind: 'item',
    title: format(strings.cells, x, y, x + w - 1, y + h - 1),
    code: mapCall(selection),
    properties: [text(format(strings.cellsSize, w, h))],
    relations: sprites.length === 0 ? [text(strings.allCellsEmpty)] : [{ kind: 'list', template, items: spriteItems(sprites, input.uses) }],
  };
}

// Whether a pixel of a place for sprites holds the colour (m5 palette Call 13): a part of the shared memory that is not
// sprites is no part of the sprite sheet to the tool (m5 Call 3).
function usedOnSheet(memory: Uint8Array, uses: PartUses, colour: number): boolean {
  for (let sprite = 0; sprite < 256; sprite++) {
    if (!isSpritePlace(uses, sprite)) continue;
    for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (spritePixel(memory, sprite, x, y) === colour) return true;
  }
  return false;
}

// Where the code sets an entry, a link, with the code's colour where a try shows another; that no call sets it, where
// the code was read; and nothing where the code was not read (m5 palette Call 13).
function whereSet(entry: number, { current, code }: PaletteData, strings: WebviewStrings): InfoPart[] {
  if (code.kind === 'none') return [text(strings.noPalCall)];
  if (code.kind !== 'set') return [];
  const place = code.places[entry];
  if (place === null) return [text(strings.noPalCall)];
  const value = code.values[entry];
  const words = current[entry] === value ? format(strings.setIn, place.file, place.line) : format(strings.codeSetsColour, value, place.file, place.line);
  return [{ kind: 'place', text: words, colour: entry }];
}

// Where the code makes an entry transparent or opaque, a link, where it does (m6 Call 7).
function whereTransparencySet(entry: number, { codeTransparency }: PaletteData, strings: WebviewStrings): InfoPart[] {
  const place = codeTransparency.kind === 'set' ? codeTransparency.places[entry] : null;
  if (place === null) return [];
  const words = format(place.transparent ? strings.madeTransparentIn : strings.madeOpaqueIn, place.file, place.line);
  return [{ kind: 'place', text: words, colour: entry, palt: true }];
}

// A cell of the current palette (m5 palette Call 13): line 1 names the entry and the colour it shows, with its #rrggbb,
// and the colour's number only where it is another; line 2 says whether the sprite sheet uses the entry, which it does
// not for entry 0, as every empty place is colour 0 (m5 design 4.5), and whether the entry is transparent (m6 Call 7);
// line 3 says where the code sets it, and where it makes it transparent or opaque.
export function describeColour(entry: number, palette: PaletteData, { memory, uses, strings }: DescribeInput): Info {
  const colour = palette.current[entry], hex = colourHex(colour);
  const used = entry === 0 ? [] : [text(usedOnSheet(memory, uses, entry) ? strings.colourUsed : strings.colourNotUsed)];
  return {
    kind: 'item',
    title: colour === entry ? format(strings.colour, entry, hex) : format(strings.colourShown, entry, colour, hex),
    properties: palette.transparent[entry] ? [...used, text(strings.transparentWhenDrawn)] : used,
    relations: [...whereSet(entry, palette, strings), ...whereTransparencySet(entry, palette, strings)],
  };
}

type Size = { width: number; height: number };

// A selection of the image as line 1 of the info bar names it, which the result of its copy repeats on line 2: the
// file's name, the selection's size in sprites and the source pixel of its top left (m5 image Calls 11 and 12).
export function imageSelectionTitle(
  name: string, { x, y, w, h }: ImageSelection, strings: Pick<WebviewStrings, 'imageSprite' | 'imageSprites'>,
): string {
  return w === 1 && h === 1 ? format(strings.imageSprite, name, x, y) : format(strings.imageSprites, name, w, h, x, y);
}

// Line 2 of a selection of the image (m6 design 3.5, m6 Call 14): that it has no opaque pixel; else the colour that its
// transparent pixels take where it has them; else nothing.
function transparencyOf(fitted: Fitted, strings: WebviewStrings): string[] {
  if (!fitted.opaque) return [strings.allTransparent];
  return fitted.transparent ? [format(strings.transparentTo, fitted.values[fitted.clear.indexOf(1)])] : [];
}

// The image, an item with no call (m5 image Call 11). With nothing selected, line 1 names the file and its size in
// pixels, line 2 the size of the source picture where the scale is not 1, and line 3 says how a part of the image gets
// into the cart, where sheet says that the sheet is there to take one. With a selection, line 1 says where it
// starts and how many sprites it has; line 2 whether its pixels are all transparent, or the colour that its transparent
// pixels take, by fitted, the selection under the current transparent colours; and line 3 is empty (m6 Call 14).
export function describeImage(
  image: { name: string; file: Size; scale: number; source: Size; selection?: ImageSelection; fitted?: Fitted; sheet: boolean }, strings: WebviewStrings,
): Info {
  const { name, file, scale, source, selection, fitted, sheet } = image;
  if (!selection) {
    const properties = scale === 1 ? [] : [text(format(strings.imageScaled, scale, source.width, source.height))];
    return { kind: 'item', title: format(strings.imageSize, name, file.width, file.height), properties, relations: sheet ? [text(strings.imageImport)] : [] };
  }
  return {
    kind: 'item',
    title: imageSelectionTitle(name, selection, strings),
    properties: fitted ? transparencyOf(fitted, strings).map(text) : [],
    relations: [],
  };
}

// The channels that play the sfx in usage.patterns, and the patterns that hold it on a channel that is off. Unlike
// usage.mutedPatterns, muted keeps a pattern that also plays the sfx on another channel.
function sfxChannels(memory: Uint8Array, sfx: number, usage: SfxUsage): { channels: number[]; muted: number[] } {
  const channels = new Set<number>(), muted = new Set<number>();
  for (const p of [...usage.patterns, ...usage.mutedPatterns]) {
    patternAt(memory, p).channels.forEach((c, channel) => {
      if (channelSfx(c) !== sfx) return;
      if (channelOn(c)) channels.add(channel);
      else muted.add(p);
    });
  }
  return { channels: [...channels], muted: [...muted] };
}

// A note's instrument number has 3 bits, so only sfx 0–7 can be instruments (m3 §6): outside 0–7 the waveform flag makes
// no instrument, and the view names the flag itself.
export function waveformName(sfx: number, strings: WebviewStrings): string {
  return sfx < 8 ? strings.waveformInstrument : strings.waveformFlag;
}

function headerParts(memory: Uint8Array, sfx: number, strings: WebviewStrings): InfoPart[] {
  const header = sfxHeader(memory, sfx);
  const loop = sfxLoop(header);
  const parts = [text(format(strings.speed, header.speed))];
  if (loop.kind === 'loop') parts.push(text(format(strings.loopRange, loop.start, loop.end)));
  if (loop.kind === 'length') parts.push(text(format(strings.lengthNotes, loop.notes)));
  if (header.waveform) parts.push(text(waveformName(sfx, strings)));
  return parts;
}

export function describeSfx(sfx: number | undefined, input: DescribeInput): Info {
  const { memory, analysis: { sound }, strings } = input;
  if (sfx === undefined || !sound) return none(strings);
  const usage = sound.sfx[sfx];
  const { channels, muted } = sfxChannels(memory, sfx, usage);
  const properties: InfoPart[] = [{ kind: 'state', state: usage.state, text: strings[STATE_TEXT[usage.state]] }];
  if (!isEmptySfx(memory, sfx)) properties.push(...headerParts(memory, sfx, strings));
  const onChannels = format(channels.length === 1 ? strings.patternsChannelOne : strings.patternsChannelMany,
    patternsTemplate(usage.patterns.length, strings), ranges(channels, strings.listSeparator));
  // Here and for a song the instruments come first on line 3: they are at most SFX 0–7, so a line cut at its end loses only
  // the end of a longer list.
  const relations = [
    ...list(strings.instrumentsList, usage.instruments, sfxTarget),
    ...list(onChannels, usage.patterns, patternTarget),
    ...list(strings.instrumentOf, usage.usedAsInstrumentBy, sfxTarget),
    ...list(format(strings.mutedIn, patternsTemplate(muted.length, strings)), muted, patternTarget),
  ];
  return { kind: 'item', title: format(strings.sfx, sfx), code: `sfx(${sfx})`, properties, relations };
}

// Sfx as a title or a menu's Paste names them: one by its number, a run by its first and last, and others by their count
// (design 7.2).
export function sfxTitle(sfx: readonly number[], strings: Pick<WebviewStrings, 'sfx' | 'sfxRange' | 'sfxCount'>): string {
  const numbers = [...new Set(sfx)].sort((a, b) => a - b);
  const first = numbers[0], last = numbers[numbers.length - 1];
  if (numbers.length === 1) return format(strings.sfx, first);
  return last - first + 1 === numbers.length ? format(strings.sfxRange, first, last) : format(strings.sfxCount, numbers.length);
}

// Several sfx have no call (design 7.2). The title names them as a run where they are one, and else counts them; line 2
// counts them by state, in the order of the filter chips; line 3 merges their relations: the instruments they play, the
// patterns that hold any of them on a channel on or off, and the sfx that play any of them as an instrument.
export function describeSfxSet(selected: readonly number[], input: DescribeInput): Info {
  const { analysis: { sound }, strings } = input;
  const numbers = [...new Set(selected)].sort((a, b) => a - b);
  if (numbers.length <= 1 || !sound) return describeSfx(numbers[0], input);
  const title = sfxTitle(numbers, strings);
  const usages = numbers.map(n => sound.sfx[n]);
  const properties = STATE_ORDER.flatMap((state): InfoPart[] => {
    const count = usages.filter(usage => usage.state === state).length;
    return count > 0 ? [{ kind: 'state', state, text: stateCount(state, count, strings) }] : [];
  });
  const merged = (pick: (usage: SfxUsage) => number[]) => [...new Set(usages.flatMap(pick))];
  const patterns = merged(usage => [...usage.patterns, ...usage.mutedPatterns]);
  const relations = [
    ...list(strings.instrumentsList, merged(usage => usage.instruments), sfxTarget),
    ...list(format(strings.appearsIn, patternsTemplate(patterns.length, strings)), patterns, patternTarget),
    ...list(strings.instrumentOf, merged(usage => usage.usedAsInstrumentBy), sfxTarget),
  ];
  return { kind: 'item', title, properties, relations };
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

function describeSong(index: number, sound: SoundAnalysis, { memory, strings }: DescribeInput): Info {
  const song = sound.songs[index];
  if (!song) return none(strings);
  const span = patternsText(Array.from({ length: song.last - song.first + 1 }, (_, i) => song.first + i), strings);
  const { on, muted } = songChannels(memory, song);
  const properties = [
    text(song.loopTo === null ? format(strings.thenStops, span) : format(strings.thenBack, span, song.loopTo)),
    text(on.length === 1 ? format(strings.channelOnly, on[0]) : format(strings.channelMany, ranges(on, strings.listSeparator))),
    ...muted.map(({ channel, patterns }) => text(format(strings.channelMutedIn, channel, ranges(patterns, strings.listSeparator)))),
  ];
  const relations = [...list(strings.instrumentsList, sound.songInstruments[index], sfxTarget), ...list(usesSfx(strings), sound.songSfx[index], sfxTarget)];
  return { kind: 'item', title: format(strings.songAt, song.first), code: `music(${song.first})`, properties, relations };
}

// Songs that Ctrl+click selects together have no call: line 2 names their patterns, and line 3 merges their instruments
// and their sfx. Songs past the analysis are left out, and one song left is described alone.
function describeSongs(selected: readonly number[], sound: SoundAnalysis, input: DescribeInput): Info {
  const { strings } = input;
  const indexes = selected.filter(index => index < sound.songs.length);
  if (indexes.length <= 1) return indexes.length === 1 ? describeSong(indexes[0], sound, input) : none(strings);
  const patterns = indexes.flatMap(index => {
    const { first, last } = sound.songs[index];
    return Array.from({ length: last - first + 1 }, (_, i) => first + i);
  });
  const merged = (lists: number[][]) => [...new Set(indexes.flatMap(index => lists[index]))];
  const relations = [...list(strings.instrumentsList, merged(sound.songInstruments), sfxTarget), ...list(usesSfx(strings), merged(sound.songSfx), sfxTarget)];
  return { kind: 'item', title: format(strings.songCount, indexes.length), properties: [text(patternsText(patterns, strings))], relations };
}

// Each muted sfx names the channels that hold it, so it is an item of its own rather than part of a run.
function describePattern(p: number, sound: SoundAnalysis, { memory, strings }: DescribeInput): Info {
  const title = format(strings.pattern, p);
  if (isDefaultPattern(memory, p)) return { kind: 'item', title, properties: [text(strings.empty)], relations: [] };
  const pattern = patternAt(memory, p);
  const properties: InfoPart[] = [];
  const song = songIndexOf(sound.songs, p);
  if (song >= 0) properties.push(link(format(strings.inSongAt, sound.songs[song].first), { tab: 'music', selection: { kind: 'song', song } }));
  const facts: [boolean, string][] = [[pattern.loopStart, strings.loopStartFact], [pattern.loopEnd, strings.loopEndFact], [pattern.stop, strings.stopFact]];
  for (const [set, fact] of facts) if (set) properties.push(text(fact));
  // A placeholder names no sfx, so only the other channels that are off hold one muted (design 3.1).
  const off = pattern.channels.flatMap((c, channel) => (channelOn(c) || isPlaceholder(c, channel) ? [] : [{ sfx: channelSfx(c), channel }]));
  const muted = [...new Set(off.map(o => o.sfx))].sort((a, b) => a - b).map((sfx): ListItem => {
    const channels = off.filter(o => o.sfx === sfx).map(o => o.channel);
    const template = format(channels.length === 1 ? strings.mutedSfxChannel : strings.mutedSfxChannels, '{0}', ranges(channels, strings.listSeparator));
    return { text: String(sfx), target: sfxTarget(sfx), template };
  });
  const relations = list(usesSfx(strings), pattern.channels.filter(channelOn).map(channelSfx), sfxTarget);
  if (muted.length > 0) relations.push({ kind: 'list', template: strings.mutedSfx, items: muted });
  return { kind: 'item', title, code: `music(${p})`, properties, relations };
}

export function describeMusic(selection: MusicSelection | undefined, input: DescribeInput): Info {
  const { sound } = input.analysis;
  if (!selection || !sound) return none(input.strings);
  switch (selection.kind) {
    case 'song': return describeSong(selection.song, sound, input);
    case 'songs': return describeSongs(selection.songs, sound, input);
    case 'pattern': return describePattern(selection.pattern, sound, input);
  }
}

// The label of a .p8 is 128 × 128, and the Label tab of a .p8.png shows the whole cart image.
export function describeLabel(kind: 'indexes' | 'image' | 'none', strings: WebviewStrings): Info {
  if (kind === 'none') return { kind: 'none', text: strings.noLabel };
  const title = kind === 'image' ? format(strings.cartImageTitle, CART_IMAGE.width, CART_IMAGE.height) : format(strings.labelTitle, 128, 128);
  return { kind: 'item', title, properties: [], relations: [] };
}

// A font's code as a string writes it, \^f1 to \^f9, and \^f0 for PICO-8's own font (m7 Call 12).
export const fontCode = (code: number) => `\\^f${code}`;

// A number grouped by thousands with a comma, in every language (m7 Call 12).
export const grouped = (value: number) => String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ',');

// The text files that cannot be read, in a sentence for each reason.
export function textFaults(files: readonly Pick<TextFileShown, 'name' | 'fault'>[],
  strings: Pick<WebviewStrings, 'textNotFound' | 'textUnreadable' | 'textNotUtf8' | 'listSeparator'>): string[] {
  const sentences: [TextFault, string][] = [['notFound', strings.textNotFound], ['unreadable', strings.textUnreadable], ['notUtf8', strings.textNotUtf8]];
  return sentences.flatMap(([fault, sentence]) => {
    const names = files.filter(file => file.fault === fault).map(({ name }) => name);
    return names.length === 0 ? [] : [format(sentence, names.join(strings.listSeparator))];
  });
}

// The Text page (m7 flow Call 10). Without a font, No font as a none, with what a font is for and the link to where one is to
// be had. With nothing selected: line 1 the generated file that the cart includes; line 2 about how much more text the cart
// holds and the tokens of the generated code, each once it is worked out, or only what matters more: how far the cart is over
// each limit that it is over, in tokens, in bytes and in characters (m7 flow Ruling 60, m7 review F4), with the text files that
// cannot be read, or else how far the text is over what one cart takes; line 3, as a link, the line of the cart that includes the
// file, with cart the cart's name. A font selected, by its code: its file; the
// bytes of its share of the glyph data and whether it holds only the characters written after its code, or that its file is not
// found alone; and the characters that the cart writes and it lacks.
export function describeText(shown: TextShown, font: number | undefined, cart: string, strings: WebviewStrings): Info {
  if (shown.fonts.length === 0 || shown.file === undefined) {
    return { kind: 'none', text: strings.noFont, properties: [text(strings.fontUse)], relations: [{ kind: 'fontGuide', text: strings.getFont }] };
  }
  const selected = shown.fonts.find(each => each.code === font);
  if (selected) {
    const { name, code, size, bytes, only, missing } = selected;
    const properties = size === undefined ? [text(strings.fontNotFound)] : [
      ...(bytes === undefined ? [] : [text(format(strings.byteCount, grouped(bytes)))]),
      ...(only ? [text(format(strings.onlyAfter, fontCode(code)))] : []),
    ];
    const relations = missing.length > 0 ? [text(format(strings.notInFont, missing.join(strings.listSeparator)))] : [];
    return { kind: 'item', title: name, properties, relations };
  }
  const { more, tokens, over, beyond } = shown;
  const overs = [
    ...(over?.tokens === undefined ? [] : [text(format(strings.overTokens, grouped(over.tokens)))]),
    ...(over?.bytes === undefined ? [] : [text(format(strings.overCart, grouped(over.bytes)))]),
    ...(over?.characters === undefined ? [] : [text(format(strings.overCharacters, grouped(over.characters)))]),
  ];
  const first = [...overs, ...textFaults(shown.texts, strings).map(text)];
  const properties = first.length > 0 ? first
    : beyond?.bytes !== undefined ? [text(format(strings.beyondCart, grouped(beyond.bytes)))]
    : beyond?.characters !== undefined ? [text(format(strings.beyondCharacters, grouped(beyond.characters)))] : [
      ...(more === undefined ? [] : [text(format(strings.moreText, grouped(more)))]),
      ...(tokens === undefined ? [] : [text(format(strings.tokenCount, grouped(tokens)))]),
    ];
  const include: InfoPart = { kind: 'include', text: format(strings.includedIn, cart, shown.file.line) };
  return { kind: 'item', title: shown.file.name, properties, relations: [include] };
}
