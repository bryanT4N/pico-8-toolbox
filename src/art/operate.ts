import { isDeepStrictEqual } from 'util';
import type { SharedRegion } from '../cart/cart';
import { FIRST_SHARED_SPRITE } from '../cart/memory';
import type { ArtClip } from './clip';
import { moveSprites } from './move';
import { clearRegion, pasteRegion } from './region';
import { topLeft, worldOf } from './sheet';
import type { Use, World } from './sheet';
import { clearSprites, pasteSprites, replaceSprites } from './sprites';
import { stopped } from './stops';
import type { ArtDone, ArtStop, Step } from './stops';
import type { ArtTarget, Rect } from './target';

// An operation of the Sprites or Map tab as a view asks for it. at: the selection of the tab it was asked on. A move
// takes the block rect so that its top left lands on sprite to; mapFollows: the cart's switch as the host read it when
// the move runs (move Call 6).
export type ArtOp =
  | { kind: 'paste' | 'replace'; clip: ArtClip; at?: ArtTarget; sameCart: boolean }
  | { kind: 'clear'; target: ArtTarget }
  | { kind: 'move'; rect: Rect; to: number; mapFollows: boolean };

// What the buttons of earlier stops agreed to: replace the cells that have content, place one by one, run under a use.
export interface Answers { replace?: true; scatter?: true; use?: Use }

export type ArtAction = 'paste' | 'replace' | 'clear' | 'move';

// options: the answers that each button of the stop carries. nothing: a clear with nothing to clear (Call 13).
export type ArtOutcome =
  | { kind: 'done'; action: ArtAction; done: ArtDone }
  | { kind: 'stopped'; action: ArtAction; stop: ArtStop; options: Answers[] }
  | { kind: 'nothing' };

type NotSet = Extract<ArtStop, { kind: 'sharedNotSet' }>;

// The operation under one use. A selection is a place only on the tab of the copy (design 2.4, 2.5): a sprites
// selection by its top left sprite, a map selection by its top left cell. A replace needs one (design 2.7, 2.8).
// undefined: nothing to clear.
function underUse(op: ArtOp, world: World, answers: Answers): Step | undefined {
  if (op.kind === 'move') return moveSprites(world, op.rect, op.to, op.mapFollows);
  if (op.kind === 'clear') {
    const { tab, rect } = op.target;
    return tab === 'sprites' ? clearSprites(world, rect) : clearRegion(world, rect);
  }
  const { clip, at } = op;
  if (clip.kind === 'sprites') {
    const anchor = at?.tab === 'sprites' ? topLeft(at.rect) : undefined;
    if (op.kind === 'paste') return pasteSprites(clip, world, { anchor, sameCart: op.sameCart, scatter: answers.scatter });
    return anchor === undefined ? stopped({ kind: 'replaceNeedsSprites' }) : replaceSprites(clip, world, anchor);
  }
  const cell = at?.tab === 'map' ? { x: at.rect.x, y: at.rect.y } : undefined;
  if (op.kind === 'paste') return pasteRegion(clip, world, { at: cell, replace: answers.replace, scatter: answers.scatter });
  return cell === undefined ? stopped({ kind: 'replaceNeedsCells' }) : pasteRegion(clip, world, { at: cell, replace: true, scatter: answers.scatter });
}

// The stop that asks for the use for a reason that names no rows; that of the shared rows is made where it is found.
const notSet = (reason: Exclude<NotSet['reason'], 'rowsShared'>, uses: Use[]): Step => stopped({ kind: 'sharedNotSet', reason, uses });

// No room in the sheet for what a paste brings: too few free sprites, or no free place that keeps the arrangement
// (Call 14, design 2.8 item 4).
const forWantOfPlace = (stop: ArtStop) => stop.kind === 'noPlace' || stop.kind === 'noGroupPlace' || stop.kind === 'noFreeSprite';

// What was done put or found a sprite in 128–255. Only a paste of a block or of a region's sprites stops for want of a
// place, and its mapping holds every number it put or found, also that of an empty sprite that cells name (Call 11).
const reachesShared = (done: ArtDone) =>
  (done.kind === 'sprites' || done.kind === 'region') && done.mapping.some(([, sprite]) => sprite >= FIRST_SHARED_SPRITE);

// While the use is not set the operation is worked out under both uses. It goes through only when both give the same
// cart and the same report. Where a use completes, or the region reaches the shared rows, it asks for the use and
// offers only a use that completes without a further question; where both stop, it gives the stop of the sprites use
// (Call 14, design 2.8 item 4, 3.5). What a clear empties is read from the bytes alone, so it has nothing to clear
// under both uses or under neither.
function underBoth(sprites: Step | undefined, map: Step | undefined): Step | undefined {
  if (sprites === undefined || map === undefined) return undefined;
  if (sprites.kind === 'done' && map.kind === 'done') {
    return isDeepStrictEqual(sprites.done, map.done) ? sprites : notSet('differ', ['sprites', 'map']);
  }
  // Past the map's edge under the sprites use only, the edge is row 31, since a column edge stops both uses, and the
  // region can go on only as map. rows: those of the region in the shared memory, which begins on the row after the
  // last of the sprites use's map (design 3.5). Where the map use stops there is no button: the person sets the use
  // first (design 2.8).
  if (sprites.kind === 'stopped' && sprites.stop.kind === 'pastMapEdge' && !(map.kind === 'stopped' && map.stop.kind === 'pastMapEdge')) {
    const { rect, last } = sprites.stop;
    const rows: [number, number] = [Math.max(last + 1, rect.y), rect.y + rect.h - 1];
    return stopped({ kind: 'sharedNotSet', reason: 'rowsShared', rows, uses: map.kind === 'done' ? ['map'] : [] });
  }
  if (sprites.kind === 'done' && map.kind === 'stopped') {
    if (forWantOfPlace(map.stop) && reachesShared(sprites.done)) return notSet('noRoomLow', ['sprites']);
    return notSet(map.stop.kind === 'sharedIsMap' ? 'spritesShared' : 'differ', ['sprites']);
  }
  if (map.kind === 'done') return notSet('differ', ['map']);
  // Both stopped: as the sprites use stops, as the view shows the cart (design 3.5). Where both stop for want of a
  // place, that stop is asked before the use, and it offers one by one wherever the map use would: every sprite that is
  // free under the map use is free under the sprites use, and a region's group needs no more free sprites there, as
  // more of its values keep their numbers or find equal sprites (design 2.8).
  return sprites;
}

// The answers that each button of a stop carries: the answers so far with its own added, which the host runs the
// operation again with (Call 15).
function optionsOf(stop: ArtStop, answers: Answers): Answers[] {
  switch (stop.kind) {
    case 'cellsHaveContent': return [{ ...answers, replace: true }];
    case 'noPlace':
    case 'noGroupPlace': return stop.scatter ? [{ ...answers, scatter: true }] : [];
    case 'sharedNotSet': return stop.uses.map(use => ({ ...answers, use }));
    default: return [];
  }
}

// A paste answered with replace is a replace from then on, in its words and its buttons (Call 15).
export function actionOf(op: Pick<ArtOp, 'kind'>, answers: Answers): ArtAction {
  if (op.kind === 'clear') return 'clear';
  return answers.replace === true ? 'replace' : op.kind;
}

// Runs an operation under the use an answer names, else under the use the caller found for the cart; 'undecided' is
// not set (Call 14). The memory is never written: each operation writes a copy and returns it.
export function runArt(op: ArtOp, memory: Uint8Array, shared: SharedRegion, code: ReadonlySet<number>, answers: Answers): ArtOutcome {
  const under = (use: Use) => underUse(op, worldOf(memory, use, code), answers);
  const use = answers.use ?? (shared === 'undecided' ? undefined : shared);
  const step = use !== undefined ? under(use) : underBoth(under('sprites'), under('map'));
  if (step === undefined) return { kind: 'nothing' };
  const action = actionOf(op, answers);
  if (step.kind === 'done') return { kind: 'done', action, done: step.done };
  return { kind: 'stopped', action, stop: step.stop, options: optionsOf(step.stop, answers) };
}
