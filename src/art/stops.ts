import type { Use } from './sheet';
import type { Rect } from './target';

// Why an operation on sprites or map stopped and left the cart as it was. Design 2.8 checks its items in order.
export type ArtStop =
  | { kind: 'pastMapEdge'; rect: Rect; edge: 'column' | 'row'; last: 31 | 63 }             // design 2.8 item 1
  | { kind: 'cellsHaveContent'; rect: Rect; cells: number }                                  // item 2
  | { kind: 'noPlace'; w: number; h: number; free: number; largest?: { w: number; h: number; at: number }; scatter: boolean }   // item 3
  | { kind: 'noGroupPlace'; need: number; free: number; scatter: boolean }                   // item 3, a region's sprites; Call 11
  | { kind: 'noFreeSprite' }                                                                 // item 3, a copy of one sprite; Call 9
  | { kind: 'anchorTaken'; at: number; w: number; h: number; taken: number[] }               // a selected place; Call 10
  | { kind: 'pastSheet'; at: number; w: number; h: number }                                  // Call 10, design 2.7
  | { kind: 'sharedIsMap' }                                                                  // design 3.5
  | { kind: 'spriteZero' }                                                                   // a move; move Call 4, design 3.4
  | { kind: 'replaceNeedsSprites' } | { kind: 'replaceNeedsCells' }                          // no selection on the copy's tab; design 2.8
  | { kind: 'sharedNotSet'; reason: 'noRoomLow' | 'spritesShared' | 'differ'; uses: Use[] }  // item 4
  | { kind: 'sharedNotSet'; reason: 'rowsShared'; rows: [number, number]; uses: Use[] };     // item 4, with the rows in the shared memory

// What an operation did. Numbers are the target's unless said. mapping: source to target, ascending by source, for every
// non-empty sprite of a block or every value of a region. A paste of sprites with added empty found an equal block.
// w and h of sprites are the copy's rectangle, also after one by one, which has no at. added and reused are ascending.
export type ArtDone =
  | { kind: 'sprites'; memory: Uint8Array; at?: number; w: number; h: number; mapping: [number, number][]; added: number[]; reused: number[] }
  | { kind: 'region'; memory: Uint8Array; rect: Rect; mapping: [number, number][]; added: number[]; reused: number[];
      overwritten: number; scattered: boolean }
  | { kind: 'spritesReplaced'; memory: Uint8Array; at: number; w: number; h: number; cleared: number[]; changed: number[];
      flags: number; cells: number }       // cleared: emptied; changed: the others that differ; cells and flags count both
  | { kind: 'spritesCleared'; memory: Uint8Array; rect: Rect; sprites: number[]; cells: number }
  | { kind: 'regionCleared'; memory: Uint8Array; rect: Rect; cells: number }
  // rect: the block before the move. swapped: the two places are apart and the new place held a sprite that is not empty
  // (move Call 2). cells: the cells of the use's rows that name a moved sprite; rewritten where followed (move Call 6).
  | { kind: 'spritesMoved'; memory: Uint8Array; rect: Rect; to: number; swapped: boolean; cells: number; followed: boolean };

export type Step = { kind: 'done'; done: ArtDone } | { kind: 'stopped'; stop: ArtStop };

export function done(result: ArtDone): Step {
  return { kind: 'done', done: result };
}

export function stopped(stop: ArtStop): Step {
  return { kind: 'stopped', stop };
}
