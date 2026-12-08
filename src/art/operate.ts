import type { PartUses } from '../cart/parts';
import type { ArtClip } from './clip';
import { moveSprites } from './move';
import { clearRegion, pasteRegion } from './region';
import { topLeft, worldOf } from './sheet';
import type { World } from './sheet';
import { clearSprites, pasteSprites, replaceSprites } from './sprites';
import { stopped } from './stops';
import type { ArtDone, ArtStop, Step } from './stops';
import type { ArtTarget, Rect } from './target';

// An operation of the Sprites or Map tab as a view asks for it. at: the selection of the tab it was asked on. exact: a
// paste of sprites goes to the sprite of at or stops there, as a drop from an image does (m5 image Call 14). A move
// takes the block rect so that its top left lands on sprite to; mapFollows: the cart's switch as the host read it when
// the move runs (move Call 6).
export type ArtOp =
  | { kind: 'paste'; clip: ArtClip; at?: ArtTarget; sameCart: boolean; exact?: true }
  | { kind: 'replace'; clip: ArtClip; at?: ArtTarget; sameCart: boolean }
  | { kind: 'clear'; target: ArtTarget }
  | { kind: 'move'; rect: Rect; to: number; mapFollows: boolean };

// What the buttons of earlier stops agreed to: replace the cells that have content, place one by one.
export interface Answers { replace?: true; scatter?: true }

export type ArtAction = 'paste' | 'replace' | 'clear' | 'move';

// options: the answers that the stop's button carries, none for a stop without one. nothing: a clear with nothing to
// clear (Call 13).
export type ArtOutcome =
  | { kind: 'done'; action: ArtAction; done: ArtDone }
  | { kind: 'stopped'; action: ArtAction; stop: ArtStop; options: Answers[] }
  | { kind: 'nothing' };

// The operation in a world. A selection is a place only on the tab of the copy (design 2.4, 2.5): a sprites selection by
// its top left sprite, a map selection by its top left cell. A replace needs one (design 2.7, 2.8). undefined: nothing to
// clear.
function stepOf(op: ArtOp, world: World, answers: Answers): Step | undefined {
  if (op.kind === 'move') return moveSprites(world, op.rect, op.to, op.mapFollows);
  if (op.kind === 'clear') {
    const { tab, rect } = op.target;
    return tab === 'sprites' ? clearSprites(world, rect) : clearRegion(world, rect);
  }
  const { clip, at } = op;
  if (clip.kind === 'sprites') {
    const anchor = at?.tab === 'sprites' ? topLeft(at.rect) : undefined;
    if (op.kind === 'paste') return pasteSprites(clip, world, { anchor, sameCart: op.sameCart, scatter: answers.scatter, exact: op.exact });
    return anchor === undefined ? stopped({ kind: 'replaceNeedsSprites' }) : replaceSprites(clip, world, anchor);
  }
  const cell = at?.tab === 'map' ? { x: at.rect.x, y: at.rect.y } : undefined;
  if (op.kind === 'paste') return pasteRegion(clip, world, { at: cell, replace: answers.replace, scatter: answers.scatter });
  return cell === undefined ? stopped({ kind: 'replaceNeedsCells' }) : pasteRegion(clip, world, { at: cell, replace: true, scatter: answers.scatter });
}

// The answers that the button of a stop carries, where it has one: the answers so far with its own added, which the
// host runs the operation again with (Call 15).
function optionsOf(stop: ArtStop, answers: Answers): Answers[] {
  switch (stop.kind) {
    case 'cellsHaveContent': return [{ ...answers, replace: true }];
    case 'noPlace':
    case 'noGroupPlace': return stop.scatter ? [{ ...answers, scatter: true }] : [];
    default: return [];
  }
}

// A paste answered with replace is a replace from then on, in its words and its buttons (Call 15).
export function actionOf(op: Pick<ArtOp, 'kind'>, answers: Answers): ArtAction {
  if (op.kind === 'clear') return 'clear';
  return answers.replace === true ? 'replace' : op.kind;
}

// Runs an operation under the uses of the eight parts of the cart's shared memory, which no stop asks about (m5 design
// 3.1). The memory is never written: each operation writes a copy and returns it.
export function runArt(op: ArtOp, memory: Uint8Array, uses: PartUses, code: ReadonlySet<number>, answers: Answers): ArtOutcome {
  const step = stepOf(op, worldOf(memory, uses, code), answers);
  if (step === undefined) return { kind: 'nothing' };
  const action = actionOf(op, answers);
  if (step.kind === 'done') return { kind: 'done', action, done: step.done };
  return { kind: 'stopped', action, stop: step.stop, options: optionsOf(step.stop, answers) };
}
