import { cielab, nearestByRgb, OPAQUE_FROM } from './fit';
import type { Pixels } from './fit';

// The most colours of a strip; a picture of more is reduced to this many first (m6 design 3.3).
export const STRIP_COLOURS = 32;

// The rounds of the reduction stop here where colours still move (m6 Call 11).
const MOST_ROUNDS = 64;

// The seed of the random numbers that start the reduction, fixed, so that a picture gives the same strip each time and
// the entries that a cart records for its colours stay valid (m6 design 3.3).
const SEED = 1;

// The most points of the reduction: a picture of more colours takes part as groups of its colours, of which there are
// this many at most, so that a photograph does not stop the view for seconds (m6 design 3.3, Ruling 3).
const MOST_POINTS = 32768;

// The points of the reduction: the pixels of each, and the sums of their red, green and blue, 3 to a point, from which
// a point lies at the mean of its pixels and a centre is the exact mean of the pixels of its points.
export interface Points { pixels: Float64Array; sums: Float64Array }

// The opaque pixels of a picture as points, so that the strip depends on the colours and their pixels alone and not on
// where the pixels lie: each colour, ascending, for a picture of MOST_POINTS colours or fewer, with the colours as
// colours; else each group of the colours whose red, green and blue agree in their top 5 bits, in the order of the
// groups (m6 design 3.3, Ruling 3). The colours stop being counted once past MOST_POINTS, so that a picture of millions
// of colours never holds them all.
function pointsOf({ data }: Pixels): Points & { colours: Int32Array | undefined } {
  const counts = new Map<number, number>(), groupPixels = new Float64Array(MOST_POINTS), groupSums = new Float64Array(3 * MOST_POINTS);
  let grouped = false;
  for (let at = 0; at < data.length; at += 4) {
    if (data[at + 3] < OPAQUE_FROM) continue;
    const red = data[at], green = data[at + 1], blue = data[at + 2], group = ((red >> 3) << 10) | ((green >> 3) << 5) | (blue >> 3);
    groupPixels[group]++;
    groupSums[3 * group] += red;
    groupSums[3 * group + 1] += green;
    groupSums[3 * group + 2] += blue;
    if (grouped) continue;
    const colour = (red << 16) | (green << 8) | blue;
    counts.set(colour, (counts.get(colour) ?? 0) + 1);
    grouped = counts.size > MOST_POINTS;
  }
  if (!grouped) {
    const colours = Int32Array.from(counts.keys()).sort(), pixels = Float64Array.from(colours, colour => counts.get(colour)!);
    const sums = new Float64Array(3 * colours.length);
    colours.forEach((colour, i) => {
      sums[3 * i] = pixels[i] * (colour >> 16);
      sums[3 * i + 1] = pixels[i] * ((colour >> 8) & 255);
      sums[3 * i + 2] = pixels[i] * (colour & 255);
    });
    return { colours, pixels, sums };
  }
  const groups: number[] = [];
  for (let group = 0; group < MOST_POINTS; group++) if (groupPixels[group] > 0) groups.push(group);
  const sums = new Float64Array(3 * groups.length);
  groups.forEach((group, i) => sums.set(groupSums.subarray(3 * group, 3 * group + 3), 3 * i));
  return { colours: undefined, pixels: Float64Array.from(groups, group => groupPixels[group]), sums };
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

// Where the points lie, at the mean of the pixels of each: their red, their green and their blue.
function placesOf({ pixels, sums }: Points): [Float64Array, Float64Array, Float64Array] {
  const channel = (c: number) => Float64Array.from(pixels, (count, i) => sums[3 * i + c] / count);
  return [channel(0), channel(1), channel(2)];
}

// The STRIP_COLOURS centres, each [red, green, blue], from which the reduction of the points starts, as k-means++
// draws them (m6 Call 11): the first point by weight and each next by weight times the squared distance to the nearest
// centre so far, so that no point is drawn twice.
function kmeansStart(points: Points): number[][] {
  const { pixels } = points, [red, green, blue] = placesOf(points), n = pixels.length;
  const random = randomFrom(SEED), least = new Float64Array(n).fill(Infinity), weights = new Float64Array(n), start: number[][] = [];
  for (let at = draw(random, pixels); ; at = draw(random, weights)) {
    start.push([red[at], green[at], blue[at]]);
    if (start.length === STRIP_COLOURS) return start;
    for (let i = 0; i < n; i++) {
      least[i] = Math.min(least[i], (red[i] - red[at]) ** 2 + (green[i] - green[at]) ** 2 + (blue[i] - blue[at]) ** 2);
      weights[i] = pixels[i] * least[i];
    }
  }
}

// The colours that k-means in RGB leaves of the centres of start, each point weighted by its pixels (m6 design 3.3,
// m6 Call 11, probe m6-pixelover-order, Ruling 3); stripOf starts it from kmeansStart. In each round each point goes to
// its nearest centre by the sum of the squared differences of red, green and blue, the lower centre on a tie; a centre
// that no point is nearest to is dropped; each other becomes the mean of the pixels of its points, rounded to whole
// values, so that once no point moves each centre is the rounded mean of the pixels nearest to it. Centres equal after
// rounding merge by these two rules: the tie gives every point to the earlier, and the later is dropped in the next
// round. The rounds stop once no point moves, or after MOST_ROUNDS.
export function reduceFrom(points: Points, start: readonly (readonly number[])[]): number[] {
  const { pixels, sums: pointSums } = points, n = pixels.length, k = start.length, [red, green, blue] = placesOf(points);
  const cr = Float64Array.from(start, ([r]) => r), cg = Float64Array.from(start, ([, g]) => g), cb = Float64Array.from(start, ([, , b]) => b);
  const alive = new Uint8Array(k).fill(1), nearest = new Int32Array(n).fill(-1), members = new Float64Array(k), sums = new Float64Array(3 * k);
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
      if (nearest[i] !== best) moved = true;
      nearest[i] = best;
      members[best] += pixels[i];
    }
    for (let j = 0; j < k; j++) if (members[j] === 0) alive[j] = 0;
    if (!moved || round === MOST_ROUNDS) break;
    sums.fill(0);
    for (let i = 0; i < n; i++) {
      const j = 3 * nearest[i];
      sums[j] += pointSums[3 * i];
      sums[j + 1] += pointSums[3 * i + 1];
      sums[j + 2] += pointSums[3 * i + 2];
    }
    for (let j = 0; j < k; j++) {
      if (!alive[j]) continue;
      cr[j] = Math.round(sums[3 * j] / members[j]);
      cg[j] = Math.round(sums[3 * j + 1] / members[j]);
      cb[j] = Math.round(sums[3 * j + 2] / members[j]);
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
  const points = pointsOf(pixels);
  const colours = points.colours !== undefined && points.colours.length <= STRIP_COLOURS ? [...points.colours] : reduceFrom(points, kmeansStart(points));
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
