export const MEMORY_SIZE = 0x4300;
export const SHARED = 0x1000;
export const MAP = 0x2000;
export const FLAGS = 0x3000;
export const MUSIC = 0x3100;
export const SFX = 0x3200;
// 4 header bytes + 64 note bytes
export const SFX_SIZE = 68;

// 64 music patterns of 4 bytes each; missing pattern defaults to 0x41 0x42 0x43 0x44
// Each sfx: 64 zero note bytes followed by header 0x00 0x10 0x00 0x00
export function blankMemory(): Uint8Array {
  const m = new Uint8Array(MEMORY_SIZE);
  for (let i = MUSIC; i < SFX; i += 4) {
    m[i] = 0x41; m[i + 1] = 0x42; m[i + 2] = 0x43; m[i + 3] = 0x44;
  }
  for (let i = 0; i < 64; i++) {
    const base = SFX + i * SFX_SIZE;
    m[base + 65] = 0x10;
  }
  return m;
}

export function spritePixel(memory: Uint8Array, sprite: number, x: number, y: number): number {
  const byte = (sprite >> 4) * 512 + y * 64 + (sprite & 15) * 4 + (x >> 1);
  return (x & 1) === 0 ? memory[byte] & 0xf : (memory[byte] >> 4) & 0xf;
}

export function spriteFlags(memory: Uint8Array, sprite: number): number {
  return memory[FLAGS + sprite];
}

export function mapTile(memory: Uint8Array, column: number, row: number): number {
  return row < 32
    ? memory[MAP + row * 128 + column]
    : memory[SHARED + (row - 32) * 128 + column];
}

export const PALETTE: readonly number[] = [
  0x000000, 0x1d2b53, 0x7e2553, 0x008751, 0xab5236, 0x5f574f, 0xc2c3c7, 0xfff1e8,
  0xff004d, 0xffa300, 0xffec27, 0x00e436, 0x29adff, 0x83769c, 0xff77a8, 0xffccaa,
  0x291814, 0x111d35, 0x422136, 0x125359, 0x742f29, 0x49333b, 0xa28879, 0xf3ef7d,
  0xbe1250, 0xff6c24, 0xa8e72e, 0x00b543, 0x065ab5, 0x754665, 0xff6e59, 0xff9d81,
];

export const LABEL_DIGITS = '0123456789abcdefghijklmnopqrstuv';
