import type { ArtClip, CopyRefusal } from '../art/clip';
import type { Answers, ArtAction } from '../art/operate';
import { topLeft } from '../art/sheet';
import type { ArtDone, ArtStop } from '../art/stops';
import { MAP_ROWS, mapRowRuns, mapRowRunsOf, spriteRunsOf } from '../cart/parts';
import type { PartUses } from '../cart/parts';
import type { Action } from '../cart/refusal';
import { mappingRuns } from '../sound/moves';
import { format, mapCall, runText, sprCall, spriteItems, text } from './describe';
import type { InfoPart } from './describe';
import type { ArtTarget, EditTab, OperationResult } from './protocol';
import { codeNotes, editCount, placesCount, placesInCode, refusalSummary, tabOf } from './results';
import type { CodeNote, ResultStrings, Words } from './results';
import { spriteCell } from './viewState';

// What an operation of the Sprites or Map tab did or why it did not, for wordArtResult. A copy; an operation done, with
// the count of the calls that its result's own list names, which use what a replace or a clear changed (Call 20) or
// whose rectangle a move did not move as a whole (move Call 8), for a move the count of the mset calls that it left
// while the map does not follow, none where absent (move Call 6), what it found in code, and for a paste or a replace
// from an image the colours of its fit; or a stop, or a copy refused, with the tab it was asked on and the answers that
// its button carries, none where it has none (Call 15).
export type ArtWords =
  | { kind: 'copied'; clip: ArtClip }
  | { kind: 'done'; action: ArtAction; done: ArtDone; calls: number; msetLeft?: number; code: CodeNote; image?: ImageColours }
  | { kind: 'stopped'; tab: EditTab; action: Action; stop: ArtStop | CopyRefusal; options: Answers[] };

// The colours of the opaque pixels of a block from an image, and how many of them no entry of the palette that it was
// fitted to shows (m5 image Call 13).
export interface ImageColours { colours: number; replaced: number }

type Done = Extract<ArtWords, { kind: 'done' }>;
type Placed = Extract<ArtDone, { kind: 'sprites' | 'region' }>;

// The words of a result that is done, the tab it shows on and what it selects.
interface Shown { tab: EditTab; words: Words; select: ArtTarget; undo: boolean }

const blockAt = (sprite: number, w: number, h: number): ArtTarget => ({ tab: 'sprites', rect: { ...spriteCell(sprite), w, h } });

// Sprites named in a result, each run a link that selects it (design 2.6), except a run in a part that is not sprites,
// which is plain text; or no part for none. uses: those of the parts of the cart's shared memory.
function spriteList(one: string, many: string, sprites: readonly number[], uses: PartUses): InfoPart[] {
  return sprites.length === 0 ? [] : [{ kind: 'list', template: sprites.length === 1 ? one : many, items: spriteItems(sprites, uses) }];
}

function copiedWords(clip: ArtClip, uses: PartUses, strings: ResultStrings): Words {
  if (clip.kind === 'sprites') {
    const { sprites } = clip;
    return {
      summary: sprites.length === 1 ? format(strings.copiedSprite, sprites[0]) : format(strings.copiedSprites, sprites.length),
      changed: spriteList(strings.pixelsOfSprite, strings.pixelsOfSprites, sprites, uses),
      notes: [],
    };
  }
  const { rect: { w, h }, values } = clip;
  const size = values.length === 1 ? format(strings.mapWithSprite, w, h) : format(strings.mapWithSprites, w, h, values.length);
  return { summary: strings.copiedMap, changed: [text(size)], notes: [] };
}

// Line 2 of a paste: what it added and what it reused (design 2.6).
function placedParts(done: Placed, uses: PartUses, strings: ResultStrings): InfoPart[] {
  return [
    ...spriteList(format(strings.added, strings.spriteOne), format(strings.added, strings.spritesMany), done.added, uses),
    ...spriteList(strings.reusedSprite, strings.reusedSprites, done.reused, uses),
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

// The sentence of the colours of a paste from an image that the palette lacks, each replaced by its nearest entry, or
// none where it lacks none (m5 image Call 13, m5 design 5.5).
function coloursReplaced({ colours, replaced }: ImageColours, strings: ResultStrings): InfoPart[] {
  if (replaced === 0) return [];
  return [text(colours === 1 ? strings.onlyColourReplaced : format(strings.coloursReplaced, replaced, colours))];
}

// The words for count map cells, as a result and a question before a clear give them.
export const mapCellsCount = (count: number, strings: ResultStrings) => format(count === 1 ? strings.mapCell : strings.mapCells, count);

// What a replace or a clear of sprites affects (Call 20): the map cells that show a sprite it changed, then the places
// in code that use one, as a link that lists them.
function affected(id: number, cells: number, calls: number, strings: ResultStrings): InfoPart[] {
  if (cells === 0) return placesInCode(id, calls, strings, strings.affected);
  return [text(format(strings.affected, mapCellsCount(cells, strings))), ...placesInCode(id, calls, strings)];
}

// Runs of numbers as a result names them: '0–31, 36–39'.
const joined = (runs: [number, number][], strings: ResultStrings) => runs.map(runText).join(strings.listSeparator);

// The two sentences of a move (m5 Call 17, m5 design 3.5), each naming only what it has: what was updated with the
// sprites, the map's rows where its cells followed and the literals that changed in code, the link that lists them
// standing inside the sentence; and what was left while the map does not follow, the map's rows where its cells name a
// moved sprite and the mset calls. rows is undefined where the sentence names no row. Neither counts cells: a person
// needs to know that the map's memory changed, not how many cells.
function alsoUpdated(id: number, rows: string | undefined, edits: number, strings: ResultStrings): InfoPart[] {
  if (edits === 0) return rows === undefined ? [] : [text(format(strings.alsoUpdatedMap, rows))];
  const template = rows === undefined ? strings.alsoUpdated : format(strings.alsoUpdatedMapAnd, rows, '{0}');
  return [{ kind: 'code', text: placesCount(edits, strings), id, template }];
}

function notUpdated(rows: string | undefined, msetLeft: number, strings: ResultStrings): InfoPart[] {
  if (msetLeft === 0) return rows === undefined ? [] : [text(format(strings.notUpdatedMap, rows))];
  const calls = format(msetLeft === 1 ? strings.msetCallOne : strings.msetCalls, msetLeft);
  return [text(rows === undefined ? format(strings.notUpdated, calls) : format(strings.notUpdatedMapAnd, rows, calls))];
}

// Line 1 has the call that draws what was placed or replaced, after its verb alone (design 2.6, 7.1); after one by one
// there is no call. Line 3 ends with what was not checked in code, which every operation but a clear of a region read
// (Call 19). An image has no sprite numbers, so line 3 of a paste from one has the sentence of its colours in place of
// the part about numbers, and that of a replace has it before what the replace affects (m5 image Call 13).
function doneWords(id: number, { action, done, calls, msetLeft = 0, code, image }: Done, uses: PartUses, strings: ResultStrings): Shown {
  const verb = action === 'replace' ? strings.replaced : strings.pasted;
  const notChecked = codeNotes(code, strings);
  const colours = image === undefined ? [] : coloursReplaced(image, strings);
  switch (done.kind) {
    case 'sprites': {
      const { at, w, h, mapping } = done;
      // A block that added nothing found its equal in place and changed nothing: line 2 names the sprites equal to the
      // copy (design 2.6).
      const equal = done.added.length === 0;
      const changed = equal ? spriteList(strings.sameAsCopyOne, strings.sameAsCopy, done.reused, uses) : placedParts(done, uses, strings);
      const notes = [...(image === undefined ? numbering(done, strings) : colours), ...notChecked];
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
      return { tab: 'map', words: { summary: verb, call: mapCall(rect), changed: placedParts(done, uses, strings), notes }, select: { tab: 'map', rect }, undo: true };
    }
    // The sprites it emptied come first, then the others it changed, then the flags (design 2.7).
    case 'spritesReplaced': {
      const { at, w, h, cleared, flags, cells } = done;
      const changed = [
        ...spriteList(strings.clearedSpriteOne, strings.clearedSpritesMany, cleared, uses),
        ...spriteList(strings.changedSprite, strings.changedSprites, done.changed, uses),
        ...(flags === 0 ? [] : [text(format(flags === 1 ? strings.flagsChangedOne : strings.flagsChanged, flags))]),
      ];
      const notes = [...colours, ...affected(id, cells, calls, strings), ...notChecked];
      return { tab: 'sprites', words: { summary: strings.replaced, call: sprCall(at, w, h), changed, notes }, select: blockAt(at, w, h), undo: true };
    }
    // A clear keeps the selection it was asked on, its empty sprites included.
    case 'spritesCleared': {
      const { rect, sprites, cells } = done;
      const summary = sprites.length === 1 ? format(strings.clearedSprite, sprites[0]) : format(strings.clearedSprites, sprites.length);
      const changed = spriteList(strings.pixelsOfSprite, strings.pixelsOfSprites, sprites, uses);
      return { tab: 'sprites', words: { summary, changed, notes: [...affected(id, cells, calls, strings), ...notChecked] }, select: { tab: 'sprites', rect }, undo: true };
    }
    // A clear keeps the selection it was asked on, its empty cells included.
    case 'regionCleared': {
      const { rect, cells } = done;
      return { tab: 'map', words: { summary: strings.clearedMap, changed: [text(format(strings.clearedCells, rect.w, rect.h, cells))], notes: [] }, select: { tab: 'map', rect }, undo: true };
    }
    // Line 1 has no call. Line 2 is the sentence of what was updated with the sprites, or else that of what was left;
    // with both, the second comes first in line 3, before the link to the calls whose rectangle did not move as a whole
    // and the notes about code. Where a cell of the map names a moved sprite, a sentence names all the rows that are map.
    // The block is selected at its new place (move Call 12; m5 Call 17).
    case 'spritesMoved': {
      const { rect, to, swapped, cells, followed } = done;
      const from = topLeft(rect), count = rect.w * rect.h;
      const summary = swapped
        ? (count === 1 ? format(strings.swappedSprite, from, to) : format(strings.swappedSprites, from, to, count))
        : count === 1 ? format(strings.movedSprite, from, to) : format(strings.movedSprites, count, to);
      const rows = cells === 0 ? undefined : joined(mapRowRuns(uses), strings);
      const updated = alsoUpdated(id, followed ? rows : undefined, editCount(code), strings);
      const left = followed ? [] : notUpdated(rows, msetLeft, strings);
      const [changed, before] = updated.length > 0 ? [updated, left] : [left, []];
      const partly: InfoPart[] = calls === 0 ? [] : [{ kind: 'code', text: format(calls === 1 ? strings.partlyMovedOne : strings.partlyMoved, calls), id }];
      return { tab: 'sprites', words: { summary, changed, notes: [...before, ...partly, ...notChecked] }, select: blockAt(to, rect.w, rect.h), undo: true };
    }
  }
}

// Line 1 says why, line 2 gives the numbers and the places involved, and line 3 holds the button that goes on, where the
// stop has an option: the host runs the operation again with the option's answers, and the stop's kind says what its
// button adds (design 2.8, Call 15). A stop of a kind without a button has none.
function stopWords(id: number, action: Action, stop: ArtStop | CopyRefusal, options: readonly Answers[], uses: PartUses, strings: ResultStrings): Words {
  const why = (reason: string) => refusalSummary(action, reason, strings);
  const only = (summary: string): Words => ({ summary, changed: [], notes: [] });
  const button = (label: string): InfoPart[] => (options.length > 0 ? [{ kind: 'fix', text: label, id }] : []);
  switch (stop.kind) {
    // The last row of the map is row 63 under every use (m5 Call 5).
    case 'pastMapEdge': {
      const { rect: { x, y, w, h }, edge } = stop;
      const past = edge === 'column' ? format(strings.pastColumn, w, h, x, y) : format(strings.pastRow, w, h, x, y, MAP_ROWS - 1);
      return { summary: why(strings.pastMapEdge), changed: [text(past)], notes: [] };
    }
    // The parts as sprites on the Sprites tab and as rows on the Map tab, adjacent parts as one range (m5 Call 4).
    case 'otherUse': {
      const { tab, use, parts } = stop;
      const reason = tab === 'sprites'
        ? format(use === 'map' ? strings.usesSpritesAsMap : strings.usesSpritesForOther, joined(spriteRunsOf(parts), strings))
        : format(use === 'sprites' ? strings.usesRowsAsSprites : strings.usesRowsForOther, joined(mapRowRunsOf(parts), strings));
      return only(why(reason));
    }
    // The cells are one link, which selects them.
    case 'cellsHaveContent': {
      const { rect, cells } = stop;
      const range = format(strings.cellRange, rect.x, rect.y, rect.x + rect.w - 1, rect.y + rect.h - 1);
      const template = format(cells === 1 ? strings.cellsNotEmptyOne : strings.cellsNotEmpty, cells, '{0}');
      return {
        summary: why(strings.cellsHaveContent),
        changed: [{ kind: 'list', template, items: [{ text: range, target: { tab: 'map', region: rect } }] }],
        notes: button(strings.replaceCells),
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
        notes: button(strings.placeOneByOne),
      };
    }
    case 'noGroupPlace': {
      const { need, free } = stop;
      return {
        summary: why(strings.cannotKeepArrangement),
        changed: [text(format(need === 1 ? strings.spriteToPlace : strings.spritesToPlace, need, free))],
        notes: button(strings.placeSpritesOneByOne),
      };
    }
    case 'noFreeSprite': return only(strings.noFreeSprite);
    case 'anchorTaken': {
      const { at, w, h, taken } = stop;
      return { summary: format(strings.noFreePlaceFrom, at, w, h), changed: spriteList(strings.spriteTaken, strings.spritesTaken, taken, uses), notes: [] };
    }
    case 'pastSheet': return only(why(format(strings.pastSheet, stop.at, stop.w, stop.h)));
    case 'spriteZero': return only(why(strings.spriteZeroStays));
    case 'replaceNeedsSprites': return only(strings.replaceNeedsSprites);
    case 'replaceNeedsCells': return only(strings.replaceNeedsCells);
    case 'emptySprites': return only(why(strings.emptySprites));
    case 'emptyCells': return only(why(strings.emptyCells));
    // The sprites that the cells name in parts of that use (m5 Call 6).
    case 'cellsNameOtherUse': {
      const sprites = joined(spriteRunsOf(stop.parts), strings);
      return only(why(format(stop.use === 'map' ? strings.cellsNameMapRows : strings.cellsNameOtherData, sprites)));
    }
  }
}

// The three lines of the info bar after an operation of the Sprites or Map tab (design 2.6–2.8, 7.6). A result that is
// done shows on the tab of what it placed or changed, and a stop on the tab it was asked on (Call 22).
export function wordArtResult(id: number, words: ArtWords, uses: PartUses, strings: ResultStrings): OperationResult {
  switch (words.kind) {
    case 'copied':
      return { id, tab: tabOf(words.clip), outcome: 'done', ...copiedWords(words.clip, uses, strings), undo: false };
    case 'done': {
      const { tab, words: lines, select, undo } = doneWords(id, words, uses, strings);
      return { id, tab, outcome: 'done', ...lines, undo, select };
    }
    case 'stopped':
      return { id, tab: words.tab, outcome: 'refused', ...stopWords(id, words.action, words.stop, words.options, uses, strings), undo: false };
  }
}
