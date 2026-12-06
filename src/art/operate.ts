import { isDeepStrictEqual } from 'util';
import type { SharedRegion } from '../cart/cart';
import { FIRST_SHARED_SPRITE } from '../cart/memory';
import type { ArtClip } from './clip';
import { clearRegion, pasteRegion } from './region';
import { worldOf } from './sheet';
import type { Use, World } from './sheet';
import { clearSprites, pasteSprites, replaceSprites } from './sprites';
import type { ArtDone, ArtStop, Step } from './stops';
import type { ArtTarget } from './target';

// An operation of the Sprites or Map tab as a view asks for it. at: the selection of the tab it was asked on.
export type ArtOp =
  | { kind: 'paste' | 'replace'; clip: ArtClip; at?: ArtTarget; sameCart: boolean }
  | { kind: 'clear'; target: ArtTarget };

// What the buttons of earlier stops agreed to: replace the cells that have content, place one by one, run under a use.
export interface Answers { replace?: true; scatter?: true; use?: Use }

export type ArtAction = 'paste' | 'replace' | 'clear';

// options: the answers that each button of the stop carries. nothing: a clear with nothing to clear (Call 13).
export type ArtOutcome =
  | { kind: 'done'; action: ArtAction; done: ArtDone }
  | { kind: 'stopped'; action: ArtAction; stop: ArtStop; options: Answers[] }
  | { kind: 'nothing' };

type NotSet = Extract<ArtStop, { kind: 'sharedNotSet' }>;

const stopped = (stop: ArtStop): Step => ({ kind: 'stopped', stop });

// The operation under one use. A selection is a place only on the tab of the copy (design 2.4, 2.5): a sprites
// selection by its top left sprite, a map selection by its top left cell. A replace needs one (design 2.7, 2.8).
// undefined: nothing to clear.
function underUse(op: ArtOp, world: World, answers: Answers): Step | undefined {
  if (op.kind === 'clear') {
    const { tab, rect } = op.target;
    return tab === 'sprites' ? clearSprites(world, rect) : clearRegion(world, rect);
  }
  const { clip, at } = op;
  if (clip.kind === 'sprites') {
    const anchor = at?.tab === 'sprites' ? at.rect.y * 16 + at.rect.x : undefined;
    if (op.kind === 'paste') return pasteSprites(clip, world, { anchor, sameCart: op.sameCart, scatter: answers.scatter });
    return anchor === undefined ? stopped({ kind: 'replaceNeedsSprites' }) : replaceSprites(clip, world, anchor);
  }
  const cell = at?.tab === 'map' ? { x: at.rect.x, y: at.rect.y } : undefined;
  if (op.kind === 'paste') return pasteRegion(clip, world, { at: cell, replace: answers.replace, scatter: answers.scatter });
  return cell === undefined ? stopped({ kind: 'replaceNeedsCells' }) : pasteRegion(clip, world, { at: cell, replace: true, scatter: answers.scatter });
}

const notSet = (reason: NotSet['reason'], uses: Use[], rows?: [number, number]): Step =>
  stopped({ kind: 'sharedNotSet', reason, ...(rows === undefined ? {} : { rows }), uses });

// No place in the sheet for what a paste brings (design 2.8 item 3).
const forWantOfPlace = (stop: ArtStop) => stop.kind === 'noPlace' || stop.kind === 'noGroupPlace' || stop.kind === 'noFreeSprite';

// What was done put or found a sprite in 128–255. Only a paste of a block or of a region's sprites stops for want of a
// place, and its mapping holds every number it put or found, also that of an empty sprite that cells name (Call 11).
const reachesShared = (done: ArtDone) =>
  (done.kind === 'sprites' || done.kind === 'region') && done.mapping.some(([, sprite]) => sprite >= FIRST_SHARED_SPRITE);

// While the use is not set the operation is worked out under both uses. It goes through only when both give the same
// cart and the same report; otherwise it asks for the use and offers only a use that completes, and where neither
// completes it stops as the sprites use does, as the view shows the cart (Call 14, design 2.8 item 4, 3.5). What a
// clear empties is read from the bytes alone, so it has nothing to clear under both uses or under neither.
function underBoth(sprites: Step | undefined, map: Step | undefined): Step | undefined {
  if (sprites === undefined || map === undefined) return undefined;
  if (sprites.kind === 'done') {
    if (map.kind === 'done') return isDeepStrictEqual(sprites.done, map.done) ? sprites : notSet('differ', ['sprites', 'map']);
    if (forWantOfPlace(map.stop) && reachesShared(sprites.done)) return notSet('noRoomLow', ['sprites']);
    return notSet(map.stop.kind === 'sharedIsMap' ? 'spritesShared' : 'differ', ['sprites']);
  }
  const { stop } = sprites;
  if (map.kind === 'done') {
    // Map rows 32–63 are the shared memory (design 3.5).
    if (stop.kind === 'pastMapEdge' && stop.edge === 'row') return notSet('rowsShared', ['map'], [32, stop.rect.y + stop.rect.h - 1]);
    return notSet('differ', ['map']);
  }
  // Where both stop for want of a place the arrangement is asked before the use, with one by one offered when either
  // use offers it; the use is asked after that answer (design 2.8 item 4).
  if (forWantOfPlace(stop) && forWantOfPlace(map.stop) && 'scatter' in stop) {
    return stopped({ ...stop, scatter: stop.scatter || ('scatter' in map.stop && map.stop.scatter) });
  }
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
function actionOf(op: ArtOp, answers: Answers): ArtAction {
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
