import * as assert from 'assert';
import { blankMemory, MEMORY_SIZE, MUSIC, patternBase, SFX, SFX_SIZE, sfxBase } from '../src/cart/memory';
import { sfxHeader } from '../src/analysis/sfx';
import { analyzeSound, isPlaceholder } from '../src/analysis/usage';
import { moveSfx } from '../src/sound/arrange';
import { sfxKey } from '../src/sound/content';
import { sfxMoves } from '../src/sound/moves';
import { makeClip, paste } from '../src/sound/paste';
import type { SoundClip } from '../src/sound/paste';
import { codeSlots, freePatterns, freeSfx } from '../src/sound/slots';
import type { SoundTarget } from '../src/sound/target';

const SRC = 'file:///carts/source.p8', DST = 'file:///carts/target.p8';
const SEED = 0x5f3759df;

// mulberry32: a small generator whose seed makes every case of a failure come again.
function mulberry32(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

type Random = { below: (n: number) => number; chance: (p: number) => boolean };

function randomOf(seed: number): Random {
  const next = mulberry32(seed);
  return { below: n => Math.floor(next() * n), chance: p => next() < p };
}

// A cart with sfx of a few notes, some of which play an sfx in 0–7 as an instrument and a few of which, in 0–7, have the
// waveform flag, the rest empty, sfx 0 among them at the speed 1 that PICO-8 reads for its missing row (m3 §7); and
// songs of one to four patterns, whose channels are on, muted or placeholders, with loop and stop flags, among default
// rows. A channel mostly plays an sfx that holds notes, as in a cart made in PICO-8. full is the share of sfx that hold
// notes, and gap the most default rows between two songs.
function randomCart({ below, chance }: Random, full: number, gap: number): Uint8Array {
  const memory = blankMemory();
  for (let s = 0; s < 64; s++) {
    if (!chance(full)) continue;
    const base = sfxBase(s);
    for (let n = 0, notes = 1 + below(8); n < notes; n++) {
      const value = below(64) | below(8) << 6 | (1 + below(7)) << 9 | below(8) << 12 | (chance(0.05) ? 0x8000 : 0);
      memory[base + 2 * n] = value & 0xff;
      memory[base + 2 * n + 1] = value >> 8;
    }
    memory.set([below(4), 1 + below(32), below(32) | (s < 8 && chance(0.15) ? 0x80 : 0), below(32)], base + 64);
  }
  const held = Array.from({ length: 64 }, (_, s) => s).filter(s => memory.subarray(sfxBase(s), sfxBase(s) + 64).some(b => b !== 0));
  const sfx = () => (held.length > 0 && chance(0.95) ? held[below(held.length)] : below(64));
  for (let p = below(4); p < 64; p += below(gap + 1)) {
    for (let i = 0, length = 1 + below(4); i < length && p < 64; i++, p++) {
      const row = [0, 1, 2, 3].map(c => (chance(0.5) ? sfx() : chance(0.4) ? 0x40 | sfx() : 0x40 | (c + 1)));
      if (row.every(channel => channel & 0x40)) row[below(4)] = sfx();
      if (i === 0 && chance(0.3)) row[0] |= 0x80;
      if (i === length - 1) {
        const end = below(3);
        if (end === 1) row[1] |= 0x80;
        if (end === 2) row[2] |= 0x80;
      }
      memory.set(row, patternBase(p));
    }
  }
  return memory;
}

// A selection to copy or to paste at: a song, a few songs or a pattern on Music, or a run or a few sfx on SFX.
function randomTarget({ below, chance }: Random, songs: number, music: boolean): SoundTarget {
  if (music) {
    if (songs === 0 || chance(0.2)) return { tab: 'music', selection: { kind: 'pattern', pattern: below(64) } };
    const first = below(songs), count = Math.min(songs - first, 1 + below(2));
    return count === 1 ? { tab: 'music', selection: { kind: 'song', song: first } }
      : { tab: 'music', selection: { kind: 'songs', songs: Array.from({ length: count }, (_, i) => first + i) } };
  }
  const first = below(60);
  return { tab: 'sfx', sfx: chance(0.5) ? [first, first + 1, first + 2].slice(0, 1 + below(3)) : [first, below(64)] };
}

const sfxBytes = (m: Uint8Array, s: number) => m.subarray(sfxBase(s), sfxBase(s + 1)).join();
const rowBytes = (m: Uint8Array, p: number) => m.subarray(patternBase(p), patternBase(p + 1)).join();

// The bytes outside the sound region, which no operation on sound touches.
const outsideSound = (m: Uint8Array) => [...m.subarray(0, MUSIC), ...m.subarray(SFX + 64 * SFX_SIZE, MEMORY_SIZE)].join();

describe('sound operations on random carts', () => {
  it('paste writes only free slots, which it adds, and every sfx it carries keeps its content', function () {
    this.timeout(60000);
    const random = randomOf(SEED);
    let done = 0;
    for (let n = 0; n < 300; n++) {
      const source = randomCart(random, 0.5, 2);
      const same = random.chance(0.1);
      const target = same ? source : randomCart(random, 0.3, 12);
      const songs = analyzeSound(source).songs.length;
      const clip: SoundClip | undefined = makeClip(SRC, 'source.p8', source, randomTarget(random, songs, random.chance(0.6)));
      if (clip === undefined) continue;
      const at = random.chance(0.3) ? randomTarget(random, analyzeSound(target).songs.length, clip.kind === 'songs') : undefined;
      const result = paste(clip, { memory: target, uri: same ? SRC : DST, code: undefined, at });
      if (result.kind === 'refused') continue;
      done++;
      const { memory: after, added, sfx } = result.pasted;
      const where = `case ${n}`;
      const sound = analyzeSound(target), code = codeSlots(undefined);
      const freeS = freeSfx(sound, code), freeP = freePatterns(target, sound, code);
      for (const s of added.sfx) assert.ok(freeS[s], `${where}: SFX ${s} was not free`);
      for (const p of added.patterns) assert.ok(freeP[p], `${where}: pattern ${p} was not free`);
      for (let s = 0; s < 64; s++) if (!added.sfx.includes(s)) assert.equal(sfxBytes(after, s), sfxBytes(target, s), `${where}: SFX ${s} changed`);
      for (let p = 0; p < 64; p++) if (!added.patterns.includes(p)) assert.equal(rowBytes(after, p), rowBytes(target, p), `${where}: pattern ${p} changed`);
      assert.equal(outsideSound(after), outsideSound(target), `${where}: memory outside the sound changed`);
      for (const [s, t] of sfx) assert.equal(sfxKey(after, t), sfxKey(clip.memory, s), `${where}: SFX ${s} placed at ${t} lost its content`);
    }
    assert.ok(done > 100, `only ${done} pastes were done`);
  });

  it('a move of sfx carries every sfx to its slot with its content, and changes only the numbers that point at a moved one', function () {
    this.timeout(60000);
    const random = randomOf(SEED + 1);
    let done = 0;
    for (let n = 0; n < 300; n++) {
      const before = randomCart(random, 0.5, 2);
      const target = randomTarget(random, 0, false);
      if (target.tab !== 'sfx') continue;
      const selected = [...new Set(target.sfx)].sort((a, b) => a - b);
      const to = random.chance(0.2) ? 0 : random.below(65 - selected.length);
      const result = moveSfx(before, selected, to, undefined);
      if (result.kind === 'refused') continue;
      done++;
      const after = result.arranged.memory, where = `case ${n}`;
      const moves = sfxMoves(selected, to);
      const slot = (s: number) => moves.get(s) ?? s;
      const free = freeSfx(analyzeSound(before), codeSlots(undefined)), states = analyzeSound(after).sfx.map(usage => usage.state);
      for (let s = 0; s < 64; s++) {
        const t = slot(s);
        // A free sfx goes in the empty form of its new slot.
        if (free[s]) assert.equal(states[t], 'empty', `${where}: the empty SFX ${s} is not empty at ${t}`);
        else assert.equal(sfxKey(after, t), sfxKey(before, s), `${where}: SFX ${s} moved to ${t} lost its content`);
        if (free[s]) continue;
        // Only the instrument numbers of notes that play an instrument change, with the instrument, and none in an sfx
        // with the waveform flag, whose bytes are samples (design 3.3).
        const flagged = sfxHeader(before, s).waveform;
        for (let k = 0; k < SFX_SIZE; k += 2) {
          const was = before[sfxBase(s) + k] | before[sfxBase(s) + k + 1] << 8, is = after[sfxBase(t) + k] | after[sfxBase(t) + k + 1] << 8;
          const instrument = k < 64 && !flagged && (was & 0x8000) !== 0;
          const want = instrument ? (was & ~0x1c0) | slot((was >> 6) & 7) << 6 : was;
          assert.equal(is, want, `${where}: byte ${k} of SFX ${s} at ${t}`);
        }
      }
      // Each channel keeps its off and flag bits, and points at where its sfx went; a placeholder keeps its number.
      for (let p = 0; p < 64; p++) {
        for (let c = 0; c < 4; c++) {
          const was = before[patternBase(p) + c], is = after[patternBase(p) + c];
          assert.equal(is, isPlaceholder(was, c) ? was : (was & 0xc0) | slot(was & 0x3f), `${where}: channel ${c} of pattern ${p}`);
        }
      }
      assert.equal(outsideSound(after), outsideSound(before), `${where}: memory outside the sound changed`);
    }
    assert.ok(done > 100, `only ${done} moves were done`);
  });
});
