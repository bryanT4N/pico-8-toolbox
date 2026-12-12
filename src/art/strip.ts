import { cielab, nearestByRgb, OPAQUE_FROM } from './fit';
import type { Pixels } from './fit';

// The most colours of a strip; a picture of more is reduced to this many first (m6 design 3.3).
export const STRIP_COLOURS = 32;

// The rounds of the reduction stop here where colours still move (m6 Call 11).
const MOST_ROUNDS = 64;

// The seed of the random numbers that start the reduction, fixed, so that a picture gives the same strip each time and
// the entries that a cart records for its colours stay valid (m6 design 3.3).
const SEED = 1;

// The colours of the opaque pixels of a picture, ascending, and the pixels of each, so that the strip depends on these
// alone and not on where the pixels lie.
function countColours({ data }: Pixels): { colours: Int32Array; pixels: Float64Array } {
  const counts = new Map<number, number>();
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] < OPAQUE_FROM) continue;
    const colour = (data[at] << 16) | (data[at + 1] << 8) | data[at + 2];
    counts.set(colour, (counts.get(colour) ?? 0) + 1);
  }
  const colours = Int32Array.from(counts.keys()).sort();
  return { colours, pixels: Float64Array.from(colours, colour => counts.get(colour)!) };
}

// Random numbers from 0 up to 1 by mulberry32 (m6 Call 11).
function randomFrom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = Math.imul(state ^ (state >>> 15), state | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// A colour drawn at random, each with the chance of its weight; the last with a weight where rounding leaves the draw
// past them all.
function draw(random: () => number, weights: Float64Array): number {
  let total = 0, last = 0;
  for (const weight of weights) total += weight;
  let left = random() * total;
  for (let i = 0; i < weights.length; i++) {
    if (weights[i] <= 0) continue;
    last = i;
    left -= weights[i];
    if (left < 0) return i;
  }
  return last;
}

// The colours reduced to STRIP_COLOURS at most (m6 design 3.3, m6 Call 11, probe m6-pixelover-order): k-means in RGB,
// each colour weighted by its pixels. The first centre is drawn by weight and each next by weight times the squared
// distance to the nearest centre so far, as k-means++ starts, so that no colour is drawn twice. In each round each colour
// goes to its nearest centre by the sum of the squared differences of red, green and blue, the lower centre on a tie; a
// centre that no colour is nearest to is dropped; each other becomes the mean of its colours weighted by their pixels,
// rounded to whole values, so that once no colour moves each centre is the rounded mean of the colours nearest to it; and
// a centre that rounds to one before it merges into that one. The rounds stop once no colour moves, or after MOST_ROUNDS.
function reduce(colours: Int32Array, pixels: Float64Array): number[] {
  const n = colours.length, k = STRIP_COLOURS;
  const red = colours.map(colour => colour >> 16), green = colours.map(colour => (colour >> 8) & 255), blue = colours.map(colour => colour & 255);
  const cr = new Int32Array(k), cg = new Int32Array(k), cb = new Int32Array(k), alive = new Uint8Array(k).fill(1);
  const random = randomFrom(SEED), least = new Float64Array(n).fill(Infinity), weights = new Float64Array(n);
  for (let centre = 0, at = draw(random, pixels); ; at = draw(random, weights)) {
    cr[centre] = red[at];
    cg[centre] = green[at];
    cb[centre] = blue[at];
    if (++centre === k) break;
    for (let i = 0; i < n; i++) {
      least[i] = Math.min(least[i], (red[i] - red[at]) ** 2 + (green[i] - green[at]) ** 2 + (blue[i] - blue[at]) ** 2);
      weights[i] = pixels[i] * least[i];
    }
  }
  const group = new Int32Array(n).fill(-1), members = new Float64Array(k), sums = new Float64Array(3 * k);
  for (let round = 0; ; round++) {
    let moved = false;
    members.fill(0);
    for (let i = 0; i < n; i++) {
      let best = -1, distance = Infinity;
      for (let j = 0; j < k; j++) {
        if (!alive[j]) continue;
        const d = (red[i] - cr[j]) ** 2 + (green[i] - cg[j]) ** 2 + (blue[i] - cb[j]) ** 2;
        if (d < distance) {
          distance = d;
          best = j;
        }
      }
      if (group[i] !== best) moved = true;
      group[i] = best;
      members[best] += pixels[i];
    }
    for (let j = 0; j < k; j++) if (members[j] === 0) alive[j] = 0;
    if (!moved || round === MOST_ROUNDS) break;
    sums.fill(0);
    for (let i = 0; i < n; i++) {
      const j = 3 * group[i];
      sums[j] += pixels[i] * red[i];
      sums[j + 1] += pixels[i] * green[i];
      sums[j + 2] += pixels[i] * blue[i];
    }
    for (let j = 0; j < k; j++) {
      if (!alive[j]) continue;
      cr[j] = Math.round(sums[3 * j] / members[j]);
      cg[j] = Math.round(sums[3 * j + 1] / members[j]);
      cb[j] = Math.round(sums[3 * j + 2] / members[j]);
      for (let earlier = 0; earlier < j; earlier++) {
        if (alive[earlier] && cr[earlier] === cr[j] && cg[earlier] === cg[j] && cb[earlier] === cb[j]) alive[j] = 0;
      }
    }
  }
  const reduced: number[] = [];
  for (let j = 0; j < k; j++) if (alive[j]) reduced.push((cr[j] << 16) | (cg[j] << 8) | cb[j]);
  return reduced;
}

// A colour of 24 bits at its place in CIELAB.
export interface LabPoint { colour: number; l: number; a: number; b: number }

// The order of a strip, as PixelOver lays out a palette that it makes (m6 design 3.3, probe m6-pixelover-order): the
// point of least L* first, then each time the point not yet placed nearest in ΔE76 to the last placed, compared by its
// square; a tie goes to the lower colour (m6 Call 11).
export function chain(points: readonly LabPoint[]): number[] {
  const left = [...points].sort((p, q) => p.colour - q.colour), placed = new Uint8Array(left.length), order: number[] = [];
  let last: LabPoint | undefined;
  for (let step = 0; step < left.length; step++) {
    let next = -1, distance = Infinity;
    for (let i = 0; i < left.length; i++) {
      if (placed[i]) continue;
      const { l, a, b } = left[i];
      const d = last === undefined ? l : (l - last.l) ** 2 + (a - last.a) ** 2 + (b - last.b) ** 2;
      if (d < distance) {
        distance = d;
        next = i;
      }
    }
    placed[next] = 1;
    last = left[next];
    order.push(last.colour);
  }
  return order;
}

// The strip of a picture at its current resampling (m6 design 3.2, 3.3, m6 Call 11): the colours of its opaque pixels,
// each weighted by its pixels, reduced to STRIP_COLOURS where it has more, in the order of chain; none where it has no
// opaque pixel.
export function stripOf(pixels: Pixels): number[] {
  const counted = countColours(pixels);
  const colours = counted.colours.length <= STRIP_COLOURS ? [...counted.colours] : reduce(counted.colours, counted.pixels);
  const lab = new Float64Array(3);
  return chain(colours.map(colour => {
    cielab(colour, lab, 0);
    return { colour, l: lab[0], a: lab[1], b: lab[2] };
  }));
}

// The strip colour of a colour of 24 bits (m6 Call 11): the nearest of the strip by the sum of the squared differences of
// red, green and blue, the earlier on a tie, which for a colour of the strip is itself; the colour itself where the strip
// has none.
export function stripColourOf(strip: readonly number[], rgb: number): number {
  return strip.length === 0 ? rgb : strip[nearestByRgb(strip)(rgb)];
}

// Whether a strip that a view sends with a block of its picture can be its strip (m6 Call 11): 1 to STRIP_COLOURS
// distinct colours of 24 bits, or none where the block, red, green, blue and alpha row by row, holds no opaque pixel.
export function isStripOf(strip: unknown, block: Pixels['data']): strip is number[] {
  if (!Array.isArray(strip) || strip.length > STRIP_COLOURS || new Set(strip).size !== strip.length) return false;
  if (!strip.every(colour => Number.isInteger(colour) && colour >= 0 && colour <= 0xffffff)) return false;
  if (strip.length > 0) return true;
  for (let at = 3; at < block.length; at += 4) if (block[at] >= OPAQUE_FROM) return false;
  return true;
}
