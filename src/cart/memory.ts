export const MEMORY_SIZE = 0x4300;
export const SHARED = 0x1000;
export const MAP = 0x2000;
export const FLAGS = 0x3000;
export const MUSIC = 0x3100;
export const SFX = 0x3200;
export const SFX_SIZE = 68;

// The sprites from this one to 255 share their memory with map rows 32–63.
export const FIRST_SHARED_SPRITE = 128;

// The address of the first byte of an sfx, and of a pattern.
export const sfxBase = (sfx: number) => SFX + sfx * SFX_SIZE;
export const patternBase = (pattern: number) => MUSIC + pattern * 4;

// PICO-8 0.2.7 reads a missing music row as the pattern 41 42 43 44.
// PICO-8 0.2.7 reads a missing sfx 0 row with the header 00 01 00 00 and any other missing sfx row with the
// header 00 10 00 00. The header sits in bytes 64–67 of the sfx.
export function blankMemory(): Uint8Array {
  const m = new Uint8Array(MEMORY_SIZE);
  for (let i = MUSIC; i < SFX; i += 4) {
    m[i] = 0x41; m[i + 1] = 0x42; m[i + 2] = 0x43; m[i + 3] = 0x44;
  }
  for (let i = 0; i < 64; i++) {
    const base = SFX + i * SFX_SIZE;
    m[base + 65] = i === 0 ? 0x01 : 0x10;
  }
  return m;
}

// PICO-8 0.2.7 takes effect 1 (slide) off every note with volume 0 when it loads a cart of version 10 or older,
// or one without a version, unless a note of any sfx has bit 15 set or byte 66 or 67 of any sfx is 0x40 or more.
// The high byte of a note holds the volume in bits 1–3, the effect in bits 4–6 and note bit 15 in bit 7.
export function clearSilentSlides(memory: Uint8Array, version: number | undefined): void {
  if (version !== undefined && version > 10) return;
  for (let base = SFX; base < MEMORY_SIZE; base += SFX_SIZE) {
    if (memory[base + 66] >= 0x40 || memory[base + 67] >= 0x40) return;
    for (let k = 1; k < 64; k += 2) if (memory[base + k] & 0x80) return;
  }
  for (let base = SFX; base < MEMORY_SIZE; base += SFX_SIZE) {
    for (let k = 1; k < 64; k += 2) {
      const high = memory[base + k];
      if ((high & 0x0e) === 0 && (high & 0x70) === 0x10) memory[base + k] = high & ~0x70;
    }
  }
}

// The first of the four bytes of pixel row y of a sprite. A pixel row of the sheet is 64 bytes, two pixels to a byte, so
// a sprite is 4 bytes across, and a row of 16 sprites is 8 pixel rows.
export function spriteRowAddress(sprite: number, y: number): number {
  return (sprite >> 4) * 512 + y * 64 + (sprite & 15) * 4;
}

// A map cell of rows 0–63; rows 32–63 are the shared memory.
export function cellAddress(column: number, row: number): number {
  return row < 32 ? MAP + row * 128 + column : SHARED + (row - 32) * 128 + column;
}

export function spritePixel(memory: Uint8Array, sprite: number, x: number, y: number): number {
  const byte = spriteRowAddress(sprite, y) + (x >> 1);
  return (x & 1) === 0 ? memory[byte] & 0xf : (memory[byte] >> 4) & 0xf;
}

export function spriteFlags(memory: Uint8Array, sprite: number): number {
  return memory[FLAGS + sprite];
}

export function blankSprite(memory: Uint8Array, sprite: number): boolean {
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) if (spritePixel(memory, sprite, x, y) !== 0) return false;
  return true;
}

export function mapTile(memory: Uint8Array, column: number, row: number): number {
  return memory[cellAddress(column, row)];
}

export const PALETTE: readonly number[] = [
  0x000000, 0x1d2b53, 0x7e2553, 0x008751, 0xab5236, 0x5f574f, 0xc2c3c7, 0xfff1e8,
  0xff004d, 0xffa300, 0xffec27, 0x00e436, 0x29adff, 0x83769c, 0xff77a8, 0xffccaa,
  0x291814, 0x111d35, 0x422136, 0x125359, 0x742f29, 0x49333b, 0xa28879, 0xf3ef7d,
  0xbe1250, 0xff6c24, 0xa8e72e, 0x00b543, 0x065ab5, 0x754665, 0xff6e59, 0xff9d81,
];

export const LABEL_DIGITS = '0123456789abcdefghijklmnopqrstuv';
