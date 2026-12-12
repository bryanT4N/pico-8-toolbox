import { nearestByRgb, oncePerColour, OPAQUE_FROM } from './fit';
import type { Pixels } from './fit';

// The sides of a pixel, as bits.
export const TOP = 1, RIGHT = 2, BOTTOM = 4, LEFT = 8;

// Which pixels of a picture take the strip colour at, and where they end (m6 brief 9): for each pixel, row by row, the
// sides on which the pixel beside it is not one of them, the edge of the picture included, and 0 for a pixel inside
// them or not one of them. They are the opaque pixels whose nearest colour of the strip is that one, as fitPixels finds
// it, so that the pixels outlined are those that a change of its entry changes.
export function outlineOf({ width, height, data }: Pixels, strip: readonly number[], at: number): Uint8Array {
  const inStrip = oncePerColour(width * height, nearestByRgb(strip)), taken = new Uint8Array(width * height), sides = new Uint8Array(width * height);
  for (let pixel = 0; pixel < taken.length; pixel++) {
    const from = pixel * 4;
    if (data[from + 3] >= OPAQUE_FROM && inStrip((data[from] << 16) | (data[from + 1] << 8) | data[from + 2]) === at) taken[pixel] = 1;
  }
  for (let y = 0, pixel = 0; y < height; y++) {
    for (let x = 0; x < width; x++, pixel++) {
      if (taken[pixel] === 0) continue;
      sides[pixel] = (y > 0 && taken[pixel - width] ? 0 : TOP) | (x + 1 < width && taken[pixel + 1] ? 0 : RIGHT)
        | (y + 1 < height && taken[pixel + width] ? 0 : BOTTOM) | (x > 0 && taken[pixel - 1] ? 0 : LEFT);
    }
  }
  return sides;
}
