import { PNG } from 'pngjs';
import { noteAt, pitchColour, SFX_GRAPH_COLOURS, sfxHeader } from '../analysis/sfx';
import { analyzeCart } from '../analysis/usage';
import { Cart, DataSection, firstUnreadable, GRAPHICS_SECTIONS, SOUND_SECTIONS } from '../cart/cart';
import { spritePixel } from '../cart/memory';
import { colourRgb } from '../cart/palette';
import { partOfSprite } from '../cart/parts';
import type { PartUses } from '../cart/parts';
import { CallAt } from '../code/calls';
import { DescribeInput, describeMusic, describeSfx, describeSprites, Info, partText } from '../view/describe';
import { MusicSelection, RevealTarget, WebviewStrings } from '../view/protocol';

const SPRITE_SCALE = 8;
const NOTES = 32;
const NOTE_WIDTH = 4;
const TOP_PITCH = 63;

export const SFX_GRAPH = { width: NOTES * NOTE_WIDTH, height: 72 };

function setPixel(png: PNG, x: number, y: number, rgb: number): void {
  const o = (y * png.width + x) * 4;
  png.data[o] = rgb >> 16;
  png.data[o + 1] = (rgb >> 8) & 255;
  png.data[o + 2] = rgb & 255;
  png.data[o + 3] = 255;
}

// The chequered ground of the image panel, as media/cart.css draws it there: its two greys, the first at the top left,
// in squares of 8 pixels of the picture (m6 Call 9).
const CHEQUER = [0xa0a0a0, 0x808080];
const CHEQUER_SQUARE = 8;

// A pixel of value v shows what entry v of the palette shows (m5 palette Call 20). clear: the cart's transparent colours
// while Show Transparency is pressed, whose pixels show the chequered ground instead (m6 Call 9).
export function spritePng(memory: Uint8Array, sprite: number, palette: readonly number[], clear?: readonly boolean[]): Buffer {
  const size = 8 * SPRITE_SCALE;
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const value = spritePixel(memory, sprite, Math.floor(x / SPRITE_SCALE), Math.floor(y / SPRITE_SCALE));
      const ground = CHEQUER[(Math.floor(x / CHEQUER_SQUARE) + Math.floor(y / CHEQUER_SQUARE)) % 2];
      setPixel(png, x, y, clear?.[value] ? ground : colourRgb(palette[value]));
    }
  }
  return PNG.sync.write(png);
}

// The graph keeps its colours under any palette, as the cards of the cart view do (m5 palette Call 20).
export function sfxPng(memory: Uint8Array, sfx: number): Buffer {
  const { width, height } = SFX_GRAPH;
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) setPixel(png, x, y, colourRgb(SFX_GRAPH_COLOURS.background));
  for (let k = 0; k < NOTES; k++) {
    const note = noteAt(memory, sfx, k);
    if (note.volume === 0) continue;
    for (let x = k * NOTE_WIDTH; x < (k + 1) * NOTE_WIDTH; x++) {
      setPixel(png, x, TOP_PITCH - note.pitch, colourRgb(pitchColour(note)));
      for (let y = height - note.volume; y < height; y++) setPixel(png, x, y, colourRgb(SFX_GRAPH_COLOURS.volume));
    }
  }
  return PNG.sync.write(png);
}

// An item has the title and the facts of its info bar in the cart view, and the target that Show in Cart View selects.
// A waveform instrument has no graph, since its note bytes are the samples of a wave. A sprite of a part of the shared
// memory that is not sprites has the use of its part.
export type HoverPreview =
  | { kind: 'item'; title: string; png: Buffer | undefined; facts: string[]; target: RevealTarget }
  | { kind: 'spriteShared'; sprite: number; use: 'map' | 'other' }
  | { kind: 'unreadable'; section: DataSection; line: number };

// describe gives no item only with nothing selected or with no analysis of the section, and a call names one item of a
// section that reads. The facts are the properties, then the relations, as the info bar shows them. A link of the bar
// is plain text here, where the only link is Show in Cart View, and its highlight part is a button of the map, not a fact.
function itemPreview(info: Info, png: Buffer | undefined, target: RevealTarget, strings: WebviewStrings): HoverPreview {
  if (info.kind !== 'item') throw new Error(`no item to preview: ${info.kind}`);
  const facts = [...info.properties, ...info.relations].filter(part => part.kind !== 'highlight').map(part => partText(part, strings));
  return { kind: 'item', title: info.title, png, facts, target };
}

// The note that a hover shows in place of an item, or undefined where the call names an item: the section of the call
// that cannot be read, or for a sprite of a part used as map or for other data the words of its use, with no picture
// (m5 Call 9, m5 design 3.6). uses are those of the parts of the cart's shared memory.
export function previewNote(cart: Cart, call: CallAt, uses: PartUses): HoverPreview | undefined {
  const unreadable = firstUnreadable(cart, call.kind === 'spr' ? GRAPHICS_SECTIONS : SOUND_SECTIONS);
  if (unreadable) return { kind: 'unreadable', section: unreadable.section, line: unreadable.line };
  const part = call.kind === 'spr' ? partOfSprite(call.value) : undefined;
  const use = part === undefined ? 'sprites' : uses[part];
  return use === 'sprites' ? undefined : { kind: 'spriteShared', sprite: call.value, use };
}

// The note of the call, else its item. palette is the cart's current palette, in which the picture of a sprite shows,
// with clear as spritePng takes it, and a sprite call is previewed by its first sprite.
export function previewFor(
  cart: Cart, call: CallAt, uses: PartUses, strings: WebviewStrings, palette: readonly number[], clear?: readonly boolean[],
): HoverPreview {
  const note = previewNote(cart, call, uses);
  if (note) return note;
  const n = call.value;
  const { memory } = cart;
  const input: DescribeInput = { memory, analysis: analyzeCart(cart, uses), uses, strings };
  switch (call.kind) {
    case 'spr':
      return itemPreview(describeSprites({ x: n & 15, y: n >> 4, w: 1, h: 1 }, input), spritePng(memory, n, palette, clear), { tab: 'sprites', sprite: n }, strings);
    case 'sfx':
      return itemPreview(describeSfx(n, input), sfxHeader(memory, n).waveform ? undefined : sfxPng(memory, n), { tab: 'sfx', sfx: n }, strings);
    case 'music': {
      // A song may start at more than one of its patterns. From any other pattern music(n) starts in the middle of a
      // song or plays nothing, and the hover describes the pattern.
      const song = input.analysis.sound?.songs.findIndex(s => s.starts.includes(n)) ?? -1;
      const selection: MusicSelection = song >= 0 ? { kind: 'song', song } : { kind: 'pattern', pattern: n };
      return itemPreview(describeMusic(selection, input), undefined, { tab: 'music', selection }, strings);
    }
  }
}
