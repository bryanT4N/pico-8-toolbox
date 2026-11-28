import { PNG } from 'pngjs';
import { allChannelsOff, detectSongs, Song, songOf } from '../analysis/music';
import { noteAt, pitchColour, SFX_GRAPH_COLOURS, sfxHeader, SfxLoop, sfxLoop } from '../analysis/sfx';
import { Cart, DataSection, firstUnreadable, GRAPHICS_SECTIONS, SharedRegion, SOUND_SECTIONS } from '../cart/cart';
import { PALETTE, spriteFlags, spritePixel } from '../cart/memory';
import { CallAt } from '../code/calls';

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

export type HoverPreview =
  | { kind: 'sprite'; sprite: number; png: Buffer; flags: number }
  | { kind: 'spriteShared'; sprite: number }
  | { kind: 'sfx'; sfx: number; png: Buffer | undefined; speed: number; loop: SfxLoop; waveform: boolean }
  | { kind: 'music'; pattern: number; off: boolean; song: Song | undefined }
  | { kind: 'unreadable'; section: DataSection; line: number };

// Sprites 128–255 share their memory with map rows 32–63.
const FIRST_SHARED_SPRITE = 128;

export function previewFor(cart: Cart, call: CallAt, shared: SharedRegion): HoverPreview {
  const unreadable = firstUnreadable(cart, call.kind === 'spr' ? GRAPHICS_SECTIONS : SOUND_SECTIONS);
  if (unreadable) return { kind: 'unreadable', section: unreadable.section, line: unreadable.line };
  const memory = cart.memory;
  switch (call.kind) {
    case 'spr':
      if (call.value >= FIRST_SHARED_SPRITE && shared === 'map') return { kind: 'spriteShared', sprite: call.value };
      return { kind: 'sprite', sprite: call.value, png: spritePng(memory, call.value), flags: spriteFlags(memory, call.value) };
    case 'sfx': {
      const header = sfxHeader(memory, call.value);
      return {
        kind: 'sfx',
        sfx: call.value,
        png: header.waveform ? undefined : sfxPng(memory, call.value),
        speed: header.speed,
        loop: sfxLoop(header),
        waveform: header.waveform,
      };
    }
    case 'music':
      return { kind: 'music', pattern: call.value, off: allChannelsOff(memory, call.value), song: songOf(detectSongs(memory), call.value) };
  }
}
