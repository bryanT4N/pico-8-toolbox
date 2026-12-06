import type { ArtClip, CopyRefusal } from '../art/clip';
import type { Answers, ArtAction } from '../art/operate';
import { topLeft } from '../art/sheet';
import type { Use } from '../art/sheet';
import type { ArtDone, ArtStop } from '../art/stops';
import type { SharedRegion } from '../cart/cart';
import type { Action } from '../cart/refusal';
import { mappingRuns } from '../sound/moves';
import { format, mapCall, runText, sprCall, spriteItems, text } from './describe';
import type { InfoPart } from './describe';
import type { ArtTarget, EditTab, OperationResult } from './protocol';
import { codeNotes, editCount, placesInCode, refusalSummary, tabOf } from './results';
import type { CodeNote, ResultStrings, Words } from './results';
import { spriteCell } from './viewState';

// What an operation of the Sprites or Map tab did or why it did not, for wordArtResult. A copy; an operation done, with
// the use that the button it answered set, the count of the calls that its result's own list names, which use what a
// replace or a clear changed (Call 20) or draw only part of what a move moved (move Call 8), for a move the count of the
// mset calls that it left while the map does not follow, none where absent (move Call 6), and what it found in code; or
// a stop, or a copy refused, with the tab it was asked on and the answers that its buttons carry (Call 15).
export type ArtWords =
  | { kind: 'copied'; clip: ArtClip }
  | { kind: 'done'; action: ArtAction; done: ArtDone; setUse?: Use; uses: number; msetLeft?: number; code: CodeNote }
  | { kind: 'stopped'; tab: EditTab; action: Action; stop: ArtStop | CopyRefusal; options: Answers[] };

type Done = Extract<ArtWords, { kind: 'done' }>;
type Placed = Extract<ArtDone, { kind: 'sprites' | 'region' }>;
type NotSet = Extract<ArtStop, { kind: 'sharedNotSet' }>;

// The words of a result that is done, the tab it shows on and what it selects.
interface Shown { tab: EditTab; words: Words; select: ArtTarget; undo: boolean }

const blockAt = (sprite: number, w: number, h: number): ArtTarget => ({ tab: 'sprites', rect: { ...spriteCell(sprite), w, h } });

// Sprites named in a result, each run a link that selects it (design 2.6), except a run in 128–255 while the shared
// memory is the map, which is plain text; or no part for none.
function spriteList(one: string, many: string, sprites: readonly number[], shared: SharedRegion): InfoPart[] {
  return sprites.length === 0 ? [] : [{ kind: 'list', template: sprites.length === 1 ? one : many, items: spriteItems(sprites, shared) }];
}

function copiedWords(clip: ArtClip, shared: SharedRegion, strings: ResultStrings): Words {
  if (clip.kind === 'sprites') {
    const { sprites } = clip;
    return {
      summary: sprites.length === 1 ? format(strings.copiedSprite, sprites[0]) : format(strings.copiedSprites, sprites.length),
      changed: spriteList(strings.pixelsOfSprite, strings.pixelsOfSprites, sprites, shared),
      notes: [],
    };
  }
  const { rect: { w, h }, values } = clip;
  const size = values.length === 1 ? format(strings.mapWithSprite, w, h) : format(strings.mapWithSprites, w, h, values.length);
  return { summary: strings.copiedMap, changed: [text(size)], notes: [] };
}

// Line 2 of a paste: what it added and what it reused (design 2.6).
function placedParts(done: Placed, shared: SharedRegion, strings: ResultStrings): InfoPart[] {
  return [
    ...spriteList(format(strings.added, strings.spriteOne), format(strings.added, strings.spritesMany), done.added, shared),
    ...spriteList(strings.reusedSprite, strings.reusedSprites, done.reused, shared),
  ];
}

// Line 3 of a paste (Call 18): the same numbers; one shift of the lowest number where more than one number changed, all
// by one amount, and the sprites did not go one by one; or else one part for each run of numbers that moved together,
// "sprite" or "sprites" written before the first as it holds one number or more. A single number that changed has no
// shift, since its pair says all that the shift would. One by one lists every sprite of a block (design 2.4), and a
// region leaves out the sprites that kept their numbers.
function numbering(done: Placed, strings: ResultStrings): InfoPart[] {
  const moved = done.mapping.filter(([from, to]) => from !== to);
  if (moved.length === 0) return [text(strings.sameNumbers)];
  const [from, to] = moved[0];
  const oneByOne = done.kind === 'sprites' ? done.at === undefined : done.scattered;
  if (!oneByOne && moved.length > 1 && moved.every(([f, t]) => t - f === to - from)) {
    const shift = format(to > from ? strings.spriteShiftUp : strings.spriteShiftDown, from, to, Math.abs(to - from));
    return [text(format(strings.renumbered, shift))];
  }
  return mappingRuns(done.kind === 'region' ? moved : done.mapping).map((run, i) => {
    const pair = format(strings.mapping, runText(run.from), runText(run.to));
    if (i > 0) return text(pair);
    const first = run.from[0] === run.from[1] ? format(strings.spriteMapping, run.from[0], run.to[0]) : format(strings.spritesMany, pair);
    return text(format(strings.renumbered, first));
  });
}

// The words for count map cells, as a result and a question before a clear give them.
export const mapCellsCount = (count: number, strings: ResultStrings) => format(count === 1 ? strings.mapCell : strings.mapCells, count);

// What a replace or a clear of sprites affects (Call 20): the map cells that show a sprite it changed, then the places
// in code that use one, as a link that lists them.
function affected(id: number, cells: number, uses: number, strings: ResultStrings): InfoPart[] {
  if (cells === 0) return placesInCode(id, uses, strings, strings.affected);
  return [text(format(strings.affected, mapCellsCount(cells, strings))), ...placesInCode(id, uses, strings)];
}

// Line 1 has the call that draws what was placed or replaced, after its verb alone (design 2.6, 7.1); after one by one
// there is no call. Line 3 ends with what was not checked in code, which every operation but a clear of a region read
// (Call 19).
function doneWords(id: number, { action, done, uses, msetLeft, code }: Done, shared: SharedRegion, strings: ResultStrings): Shown {
  const verb = action === 'replace' ? strings.replaced : strings.pasted;
  const notChecked = codeNotes(code, strings);
  switch (done.kind) {
    case 'sprites': {
      const { at, w, h, mapping } = done;
      // A block that added nothing found its equal in place and changed nothing: line 2 names the sprites equal to the
      // copy (design 2.6).
      const equal = done.added.length === 0;
      const changed = equal ? spriteList(strings.sameAsCopyOne, strings.sameAsCopy, done.reused, shared) : placedParts(done, shared, strings);
      const notes = [...numbering(done, strings), ...notChecked];
      if (at === undefined) {
        const summary = format(mapping.length === 1 ? strings.pastedSprite : strings.pastedSprites, mapping.length);
        return { tab: 'sprites', words: { summary, changed, notes }, select: blockAt(Math.min(...mapping.map(([, sprite]) => sprite)), 1, 1), undo: true };
      }
      return { tab: 'sprites', words: { summary: equal ? strings.alreadyHere : verb, call: sprCall(at, w, h), changed, notes }, select: blockAt(at, w, h), undo: !equal };
    }
    case 'region': {
      const { rect, overwritten } = done;
      const over = overwritten === 0 ? [] : [text(format(overwritten === 1 ? strings.overCell : strings.overCells, overwritten))];
      const notes = [...numbering(done, strings), ...over, ...notChecked];
      return { tab: 'map', words: { summary: verb, call: mapCall(rect), changed: placedParts(done, shared, strings), notes }, select: { tab: 'map', rect }, undo: true };
    }
    // The sprites it emptied come first, then the others it changed, then the flags (design 2.7).
    case 'spritesReplaced': {
      const { at, w, h, cleared, flags, cells } = done;
      const changed = [
        ...spriteList(strings.clearedSpriteOne, strings.clearedSpritesMany, cleared, shared),
        ...spriteList(strings.changedSprite, strings.changedSprites, done.changed, shared),
        ...(flags === 0 ? [] : [text(format(flags === 1 ? strings.flagsChangedOne : strings.flagsChanged, flags))]),
      ];
      const notes = [...affected(id, cells, uses, strings), ...notChecked];
      return { tab: 'sprites', words: { summary: strings.replaced, call: sprCall(at, w, h), changed, notes }, select: blockAt(at, w, h), undo: true };
    }
    // A clear keeps the selection it was asked on, its empty sprites included.
    case 'spritesCleared': {
      const { rect, sprites, cells } = done;
      const summary = sprites.length === 1 ? format(strings.clearedSprite, sprites[0]) : format(strings.clearedSprites, sprites.length);
      const changed = spriteList(strings.pixelsOfSprite, strings.pixelsOfSprites, sprites, shared);
      return { tab: 'sprites', words: { summary, changed, notes: [...affected(id, cells, uses, strings), ...notChecked] }, select: { tab: 'sprites', rect }, undo: true };
    }
    // A clear keeps the selection it was asked on, its empty cells included.
    case 'regionCleared': {
      const { rect, cells } = done;
      return { tab: 'map', words: { summary: strings.clearedMap, changed: [text(format(strings.clearedCells, rect.w, rect.h, cells))], notes: [] }, select: { tab: 'map', rect }, undo: true };
    }
    // Line 1 has no call. Line 2 has the map cells that followed, or while the map does not follow the cells and then the
    // mset calls that were left, and last the literals that changed, with no "affected:"; line 3 has the link to the
    // calls that draw only part of what moved before the notes about code. The block is selected at its new place (move
    // Call 12).
    case 'spritesMoved': {
      const { rect, to, swapped, cells, followed } = done;
      const from = topLeft(rect), count = rect.w * rect.h, left = msetLeft ?? 0;
      const summary = swapped
        ? (count === 1 ? format(strings.swappedSprite, from, to) : format(strings.swappedSprites, from, to, count))
        : count === 1 ? format(strings.movedSprite, from, to) : format(strings.movedSprites, count, to);
      const cellsLeft = format(cells === 1 ? strings.mapCellNotUpdated : strings.mapCellsNotUpdated, cells);
      const changed = [
        ...(cells === 0 ? [] : [text(followed ? mapCellsCount(cells, strings) : cellsLeft)]),
        ...(left === 0 ? [] : [text(format(left === 1 ? strings.msetNotUpdatedOne : strings.msetNotUpdated, left))]),
        ...placesInCode(id, editCount(code), strings),
      ];
      const partly: InfoPart[] = uses === 0 ? [] : [{ kind: 'code', text: format(uses === 1 ? strings.partlyMovedOne : strings.partlyMoved, uses), id }];
      return { tab: 'sprites', words: { summary, changed, notes: [...partly, ...notChecked] }, select: blockAt(to, rect.w, rect.h), undo: true };
    }
  }
}

// Where the two uses differ (design 2.8 item 4).
function sharedReason(stop: NotSet, strings: ResultStrings): string {
  switch (stop.reason) {
    case 'noRoomLow': return strings.noRoomLow;
    case 'spritesShared': return strings.sharedSpritesIn;
    case 'rowsShared': {
      const [first, last] = stop.rows;
      return first === last ? format(strings.sharedRowIn, first) : format(strings.sharedRowsIn, first, last);
    }
    case 'differ': return strings.usesDiffer;
  }
}

// A button that sets the use goes on with the operation that stopped, and says so (design 2.8 item 4).
function useButton(use: Use | undefined, action: Action, strings: ResultStrings): string {
  if (use === undefined) throw new Error('an option of sharedNotSet names its use');
  switch (action) {
    case 'paste': return use === 'sprites' ? strings.useSpritesPaste : strings.useMapPaste;
    case 'replace': return use === 'sprites' ? strings.useSpritesReplace : strings.useMapReplace;
    case 'clear': return use === 'sprites' ? strings.useSpritesClear : strings.useMapClear;
    case 'move': return use === 'sprites' ? strings.useSpritesMove : strings.useMapMove;
    default: throw new Error(`no use is set to go on with ${action}`);
  }
}

// Line 1 says why, line 2 gives the numbers and the places involved, and line 3 holds a button for each way to go on
// (design 2.8). The buttons are the stop's options, one for each in their order, since the host runs the operation again
// with the answers of the option clicked; the stop's kind says what its button adds, and option names a button only
// where there are two (Call 15). A stop of a kind without a button has none.
function stopWords(id: number, action: Action, stop: ArtStop | CopyRefusal, options: readonly Answers[], shared: SharedRegion, strings: ResultStrings): Words {
  const why = (reason: string) => refusalSummary(action, reason, strings);
  const only = (summary: string): Words => ({ summary, changed: [], notes: [] });
  const buttons = (label: (answers: Answers) => string): InfoPart[] =>
    options.map((answers, i) => ({ kind: 'fix', text: label(answers), id, ...(options.length > 1 ? { option: i } : {}) }));
  switch (stop.kind) {
    case 'pastMapEdge': {
      const { rect: { x, y, w, h }, edge, last } = stop;
      const past = edge === 'column' ? format(strings.pastColumn, w, h, x, y) : format(strings.pastRow, w, h, x, y, last);
      return { summary: why(strings.pastMapEdge), changed: [text(past)], notes: [] };
    }
    // The cells are one link, which selects them.
    case 'cellsHaveContent': {
      const { rect, cells } = stop;
      const range = format(strings.cellRange, rect.x, rect.y, rect.x + rect.w - 1, rect.y + rect.h - 1);
      const template = format(cells === 1 ? strings.cellsNotEmptyOne : strings.cellsNotEmpty, cells, '{0}');
      return {
        summary: why(strings.cellsHaveContent),
        changed: [{ kind: 'list', template, items: [{ text: range, target: { tab: 'map', region: rect } }] }],
        notes: buttons(() => strings.replaceCells),
      };
    }
    // The sprite of the largest free place selects that place.
    case 'noPlace': {
      const { w, h, free, largest } = stop;
      const place: InfoPart[] = largest === undefined ? [] : [{
        kind: 'list',
        template: format(strings.largestPlace, largest.w, largest.h, '{0}'),
        items: [{ text: String(largest.at), target: { tab: 'sprites', sprite: largest.at, w: largest.w, h: largest.h } }],
      }];
      return {
        summary: format(strings.noFreePlace, w, h),
        changed: [text(format(free === 1 ? strings.freeSprite : strings.freeSprites, free)), ...place],
        notes: buttons(() => strings.placeOneByOne),
      };
    }
    case 'noGroupPlace': {
      const { need, free } = stop;
      return {
        summary: why(strings.cannotKeepArrangement),
        changed: [text(format(need === 1 ? strings.spriteToPlace : strings.spritesToPlace, need, free))],
        notes: buttons(() => strings.placeSpritesOneByOne),
      };
    }
    case 'noFreeSprite': return only(strings.noFreeSprite);
    case 'anchorTaken': {
      const { at, w, h, taken } = stop;
      return { summary: format(strings.noFreePlaceFrom, at, w, h), changed: spriteList(strings.spriteTaken, strings.spritesTaken, taken, shared), notes: [] };
    }
    case 'pastSheet': return only(why(format(strings.pastSheet, stop.at, stop.w, stop.h)));
    case 'sharedIsMap': return only(why(strings.sharedIsMap));
    case 'spriteZero': return only(why(strings.spriteZeroStays));
    case 'replaceNeedsSprites': return only(strings.replaceNeedsSprites);
    case 'replaceNeedsCells': return only(strings.replaceNeedsCells);
    // Each option names the use that its button sets (design 2.8 item 4).
    case 'sharedNotSet':
      return {
        summary: why(strings.sharedNotSet),
        changed: [text(sharedReason(stop, strings))],
        notes: buttons(answers => useButton(answers.use, action, strings)),
      };
    case 'emptySprites': return only(why(strings.emptySprites));
    case 'emptyCells': return only(why(strings.emptyCells));
    case 'cellsNameMapRows': return only(why(strings.cellsNameMapRows));
  }
}

// The three lines of the info bar after an operation of the Sprites or Map tab (design 2.6–2.8, 7.6). A result that is
// done shows on the tab of what it placed or changed, and a stop on the tab it was asked on (Call 22). A use that a
// button set leads line 2 (design 2.8 item 4).
export function wordArtResult(id: number, words: ArtWords, shared: SharedRegion, strings: ResultStrings): OperationResult {
  switch (words.kind) {
    case 'copied':
      return { id, tab: tabOf(words.clip), outcome: 'done', ...copiedWords(words.clip, shared, strings), undo: false };
    case 'done': {
      const { tab, words: lines, select, undo } = doneWords(id, words, shared, strings);
      const set = words.setUse === undefined ? [] : [text(words.setUse === 'sprites' ? strings.sharedSetSprites : strings.sharedSetMap)];
      return { id, tab, outcome: 'done', ...lines, changed: [...set, ...lines.changed], undo, select };
    }
    case 'stopped':
      return { id, tab: words.tab, outcome: 'refused', ...stopWords(id, words.action, words.stop, words.options, shared, strings), undo: false };
  }
}
