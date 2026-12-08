import { spriteFlags } from '../cart/memory';
import { isSpritePlace } from '../cart/parts';
import type { SpriteClip } from './clip';
import { cellsUsing, clearSprite, copySprite, isEmptySprite, isFree, partsOf, spriteKey, spritesOfRect, topLeft, unused } from './sheet';
import type { World } from './sheet';
import { done, otherUse, stopped } from './stops';
import type { Step } from './stops';
import type { Rect } from './target';

const SPRITES = Array.from({ length: 256 }, (_, sprite) => sprite);

// The rectangle of w × h sprites from sprite at lies inside the 16 × 16 sheet: nothing wraps from the last column into
// the next row (design 2.4).
const insideSheet = (at: number, w: number, h: number) => at % 16 + w <= 16 && Math.floor(at / 16) + h <= 16;

// The sprite that a sprite of the copy lands on with the copy's top left on sprite at. It keeps its columns and rows from
// the top left, so every sprite moves by one amount where the rectangle there lies inside the sheet (design 2.4).
const landsOn = (rect: Rect, at: number) => (sprite: number) => at + sprite - topLeft(rect);

// What a sprite of the target offers the non-empty sprite of the copy that lands on it (Call 8): it lies in a part that
// is not sprites (m5 Call 3), it is free, it is equal, or it is taken. In its own cart an equal sprite is taken, as the
// paste is for a second copy (design 2.4).
type Offer = 'otherUse' | 'free' | 'equal' | 'taken';

// A copy over a target under the uses of its parts, with the target's free sprites and the keys of both read once.
interface Placing {
  clip: SpriteClip; world: World; sameCart: boolean;
  free: readonly boolean[]; keys: readonly string[]; copied: ReadonlyMap<number, string>;
}

function placingOf(clip: SpriteClip, world: World, sameCart: boolean): Placing {
  return {
    clip, world, sameCart,
    free: SPRITES.map(sprite => isFree(world, sprite)),
    keys: SPRITES.map(sprite => spriteKey(world.memory, sprite)),
    copied: new Map(clip.sprites.map(sprite => [sprite, spriteKey(clip.memory, sprite)])),
  };
}

function offerOf(p: Placing, sprite: number, target: number): Offer {
  if (!isSpritePlace(p.world.uses, target)) return 'otherUse';
  if (p.free[target]) return 'free';
  return !p.sameCart && p.keys[target] === p.copied.get(sprite) ? 'equal' : 'taken';
}

interface Landing { sprite: number; target: number; offer: Offer }
interface Place { at: number; landed: Landing[] }

// The copy with its top left on sprite at: where each non-empty sprite lands and what it finds there. Undefined where
// the rectangle would pass the sheet.
function placeAt(p: Placing, at: number): Place | undefined {
  const { rect, sprites } = p.clip;
  if (!insideSheet(at, rect.w, rect.h)) return undefined;
  const to = landsOn(rect, at);
  return { at, landed: sprites.map(sprite => ({ sprite, target: to(sprite), offer: offerOf(p, sprite, to(sprite)) })) };
}

// A place fits when the rectangle lies inside the sheet, as every place does, and every non-empty sprite of the copy
// lands on a place for sprites, on a free sprite or on an equal one (Call 8, m5 Call 3).
const fits = (place: Place) => place.landed.every(({ offer }) => offer === 'free' || offer === 'equal');

const isEqualBlock = (place: Place) => place.landed.every(({ offer }) => offer === 'equal');

function firstPlace(p: Placing, tops: readonly number[], test: (place: Place) => boolean): Place | undefined {
  for (const at of tops) {
    const place = placeAt(p, at);
    if (place !== undefined && test(place)) return place;
  }
  return undefined;
}

// The steps of placing a block after the selected place (Call 8): an equal block, at the copy's own place, else at the
// lowest top left, counted from sprite 0; the copy's own place; the lowest top left where it fits. In its own cart no
// sprite counts as equal, so no equal block is found there.
const equalBlock = (p: Placing) => firstPlace(p, [topLeft(p.clip.rect), ...SPRITES], isEqualBlock);
const ownPlace = (p: Placing) => firstPlace(p, [topLeft(p.clip.rect)], fits);
const lowestPlace = (p: Placing) => firstPlace(p, SPRITES, fits);

// Writes each non-empty sprite of the copy that lands on a free sprite; one that lands on an equal sprite is reused.
function placed(p: Placing, landed: readonly Landing[], at?: number): Step {
  const memory = p.world.memory.slice();
  for (const { sprite, target, offer } of landed) if (offer === 'free') copySprite(p.clip.memory, sprite, memory, target);
  const targets = (offer: Offer) => landed.filter(landing => landing.offer === offer).map(({ target }) => target);
  const { w, h } = p.clip.rect;
  const mapping = landed.map(({ sprite, target }): [number, number] => [sprite, target]);
  return done({ kind: 'sprites', memory, ...(at === undefined ? {} : { at }), w, h, mapping, added: targets('free'), reused: targets('equal') });
}

// A selected place that cannot take the block stops with the first of these that holds (Call 10): the rectangle passes
// the sheet; a non-empty sprite would land in a part that is not sprites (m5 Call 4); else the sprites that are neither
// free nor equal.
function selectedPlace(p: Placing, anchor: number): Step {
  const { w, h } = p.clip.rect;
  const place = placeAt(p, anchor);
  if (place === undefined) return stopped({ kind: 'pastSheet', at: anchor, w, h });
  if (fits(place)) return placed(p, place.landed, anchor);
  const other = otherUse(p.world.uses, 'sprites', partsOf(place.landed.map(({ target }) => target)));
  if (other !== undefined) return stopped(other);
  return stopped({ kind: 'anchorTaken', at: anchor, w, h, taken: place.landed.filter(({ offer }) => offer === 'taken').map(({ target }) => target) });
}

// The run of free sprites from this one rightwards, stopping at the first that is not free or at the end of its row.
function freeRun(free: readonly boolean[], sprite: number): number {
  let run = 0;
  while (sprite % 16 + run < 16 && free[sprite + run]) run++;
  return run;
}

// The largest rectangle of free sprites: the largest by area, then the lowest top left, then the wider (Call 9). Top
// lefts are tried from sprite 0 up and, at each, heights from 1 up, each as wide as its rows allow. The width only
// narrows as the height grows, so among equal areas the first found is the lowest and then the wider.
function largestFree(free: readonly boolean[]): { w: number; h: number; at: number } | undefined {
  let largest: { w: number; h: number; at: number } | undefined;
  for (const at of SPRITES) {
    let w = 16;
    for (let h = 1; Math.floor(at / 16) + h <= 16; h++) {
      w = Math.min(w, freeRun(free, at + (h - 1) * 16));
      if (w === 0) break;
      if (largest === undefined || w * h > largest.w * largest.h) largest = { w, h, at };
    }
  }
  return largest;
}

// No place for the block (Call 9). A copy of one sprite, 1 × 1, finds none only where no sprite is free, and stops
// without a button. Otherwise one by one is offered when the free sprites are at least as many as the copy's non-empty
// sprites; once agreed, it puts them in the order of the rectangle's rows on the free sprites in ascending order.
function noPlace(p: Placing, scatter: boolean): Step {
  const { w, h } = p.clip.rect;
  if (w === 1 && h === 1) return stopped({ kind: 'noFreeSprite' });
  const free = SPRITES.filter(sprite => p.free[sprite]);
  const offered = free.length >= p.clip.sprites.length;
  if (offered && scatter) return placed(p, p.clip.sprites.map((sprite, i): Landing => ({ sprite, target: free[i], offer: 'free' })));
  const largest = largestFree(p.free);
  return stopped({ kind: 'noPlace', w, h, free: free.length, ...(largest === undefined ? {} : { largest }), scatter: offered });
}

// Pastes a block of sprites as a whole, in its columns and rows (design 2.4): on the selected place, else at the first
// place of the steps, else the stop of Call 9 or, once agreed, one by one. exact: the anchor is the place named by a drop
// from an image, where the block goes or stops whatever the sprite there holds (m5 image Call 14).
export function pasteSprites(clip: SpriteClip, world: World, into: { anchor?: number; sameCart: boolean; scatter?: boolean; exact?: true }): Step {
  const p = placingOf(clip, world, into.sameCart);
  // The selected place is a free sprite, or an unused one in a part that is not sprites, where the block then stops
  // (Call 8, Call 10, m5 Call 4). Any other selection, such as one with content, is no selected place, unless named
  // exactly.
  if (into.anchor !== undefined && (into.exact === true || unused(world, into.anchor))) return selectedPlace(p, into.anchor);
  const place = equalBlock(p) ?? ownPlace(p) ?? lowestPlace(p);
  return place !== undefined ? placed(p, place.landed, place.at) : noPlace(p, into.scatter === true);
}

// Makes the rectangle from sprite at equal to the copy's, empty sprites too, and writes only the sprites that differ
// (Call 12, design 2.7). It stops where the rectangle passes the sheet, and where a sprite that differs lies in a part
// that is not sprites (m5 Call 4). A replace that changes nothing answers as a paste that found an equal block. Of the
// cleared and the changed sprites, flags counts those whose flag byte differs, and cells counts the cells of the rows
// that are map that name one (Call 20, m5 Call 7).
export function replaceSprites(clip: SpriteClip, world: World, at: number): Step {
  const { rect } = clip, { w, h } = rect;
  if (!insideSheet(at, w, h)) return stopped({ kind: 'pastSheet', at, w, h });
  const to = landsOn(rect, at);
  const differ = spritesOfRect(rect).filter(sprite => spriteKey(clip.memory, sprite) !== spriteKey(world.memory, to(sprite)));
  const other = otherUse(world.uses, 'sprites', partsOf(differ.map(to)));
  if (other !== undefined) return stopped(other);
  const memory = world.memory.slice();
  if (differ.length === 0) {
    const mapping = clip.sprites.map((sprite): [number, number] => [sprite, to(sprite)]);
    return done({ kind: 'sprites', memory, at, w, h, mapping, added: [], reused: mapping.map(([, target]) => target) });
  }
  for (const sprite of differ) copySprite(clip.memory, sprite, memory, to(sprite));
  const emptied = differ.filter(sprite => isEmptySprite(clip.memory, sprite));
  return done({
    kind: 'spritesReplaced', memory, at, w, h,
    cleared: emptied.map(to), changed: differ.filter(sprite => !emptied.includes(sprite)).map(to),
    flags: differ.filter(sprite => spriteFlags(clip.memory, sprite) !== spriteFlags(world.memory, to(sprite))).length,
    cells: cellsUsing(world, new Set(differ.map(to))),
  });
}

// Empties the sprites of the rectangle that have content (design 4.1); with none it does nothing (Call 13). Content in a
// part that is not sprites is map rows or other data, and stops the clear (m5 Call 4). cells: those of the rows that are
// map that name a cleared sprite (Call 20, m5 Call 7).
export function clearSprites(world: World, rect: Rect): Step | undefined {
  const sprites = spritesOfRect(rect).filter(sprite => !isEmptySprite(world.memory, sprite));
  if (sprites.length === 0) return undefined;
  const other = otherUse(world.uses, 'sprites', partsOf(sprites));
  if (other !== undefined) return stopped(other);
  const memory = world.memory.slice();
  for (const sprite of sprites) clearSprite(memory, sprite);
  return done({ kind: 'spritesCleared', memory, rect, sprites, cells: cellsUsing(world, new Set(sprites)) });
}
