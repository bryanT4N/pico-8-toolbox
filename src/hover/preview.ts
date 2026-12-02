import { PNG } from 'pngjs';
import { detectSongs } from '../analysis/music';
import { noteAt, pitchColour, SFX_GRAPH_COLOURS, sfxHeader } from '../analysis/sfx';
import { analyzeCart } from '../analysis/usage';
import { Cart, DataSection, firstUnreadable, GRAPHICS_SECTIONS, SharedRegion, SOUND_SECTIONS } from '../cart/cart';
import { FIRST_SHARED_SPRITE, PALETTE, spritePixel } from '../cart/memory';
import { CallAt } from '../code/calls';
import { DescribeInput, describeMusic, describeSfx, describeSprites, Info, InfoPart } from '../view/describe';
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

export function spritePng(memory: Uint8Array, sprite: number): Buffer {
  const size = 8 * SPRITE_SCALE;
  const png = new PNG({ width: size, height: size });
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      setPixel(png, x, y, PALETTE[spritePixel(memory, sprite, Math.floor(x / SPRITE_SCALE), Math.floor(y / SPRITE_SCALE))]);
    }
  }
  return PNG.sync.write(png);
}

export function sfxPng(memory: Uint8Array, sfx: number): Buffer {
  const { width, height } = SFX_GRAPH;
  const png = new PNG({ width, height });
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) setPixel(png, x, y, PALETTE[SFX_GRAPH_COLOURS.background]);
  for (let k = 0; k < NOTES; k++) {
    const note = noteAt(memory, sfx, k);
    if (note.volume === 0) continue;
    for (let x = k * NOTE_WIDTH; x < (k + 1) * NOTE_WIDTH; x++) {
      setPixel(png, x, TOP_PITCH - note.pitch, PALETTE[pitchColour(note)]);
      for (let y = height - note.volume; y < height; y++) setPixel(png, x, y, PALETTE[SFX_GRAPH_COLOURS.volume]);
    }
  }
  return PNG.sync.write(png);
}

// An item has the title and the facts of its info line in the cart view, and the target that Show in Cart View selects.
// A waveform instrument has no graph, since its note bytes are the samples of a wave.
export type HoverPreview =
  | { kind: 'item'; title: string; png: Buffer | undefined; facts: string[]; target: RevealTarget }
  | { kind: 'spriteShared'; sprite: number }
  | { kind: 'unreadable'; section: DataSection; line: number };

// A link of the info line is plain text here, where the only link is Show in Cart View. The info line shows the
// numbers of the flags on coloured dots after the text of a flags part, and its highlight part is a button of the map,
// not a fact.
function factOf(part: InfoPart, strings: WebviewStrings): string[] {
  switch (part.kind) {
    case 'text':
    case 'state':
    case 'link':
      return [part.text];
    case 'flags':
      return [`${part.text} ${part.flags.join(strings.listSeparator)}`];
    case 'highlight':
      return [];
  }
}

// describe gives a hint only with nothing selected or with no analysis of the section, and a call names one item of a
// section that reads.
function itemPreview(info: Info, png: Buffer | undefined, target: RevealTarget, strings: WebviewStrings): HoverPreview {
  if (info.kind === 'hint') throw new Error(`no item to preview: ${info.text}`);
  return { kind: 'item', title: info.title, png, facts: info.parts.flatMap(part => factOf(part, strings)), target };
}

export function previewFor(cart: Cart, call: CallAt, shared: SharedRegion, strings: WebviewStrings): HoverPreview {
  const unreadable = firstUnreadable(cart, call.kind === 'spr' ? GRAPHICS_SECTIONS : SOUND_SECTIONS);
  if (unreadable) return { kind: 'unreadable', section: unreadable.section, line: unreadable.line };
  const n = call.value;
  if (call.kind === 'spr' && n >= FIRST_SHARED_SPRITE && shared === 'map') return { kind: 'spriteShared', sprite: n };
  const { memory } = cart;
  const input: DescribeInput = { memory, analysis: analyzeCart(cart, shared), shared, strings };
  switch (call.kind) {
    case 'spr':
      return itemPreview(describeSprites({ x: n & 15, y: n >> 4, w: 1, h: 1 }, input), spritePng(memory, n), { tab: 'sprites', sprite: n }, strings);
    case 'sfx':
      return itemPreview(describeSfx(n, input), sfxHeader(memory, n).waveform ? undefined : sfxPng(memory, n), { tab: 'sfx', sfx: n }, strings);
    case 'music': {
      // A song may start at more than one of its patterns. From any other pattern music(n) starts in the middle of a
      // song or plays nothing, and the hover describes the pattern. The analysis lists its songs as detectSongs does.
      const song = detectSongs(memory).findIndex(s => s.starts.includes(n));
      const selection: MusicSelection = song >= 0 ? { kind: 'song', song } : { kind: 'pattern', pattern: n };
      return itemPreview(describeMusic(selection, input), undefined, { tab: 'music', selection }, strings);
    }
  }
}
