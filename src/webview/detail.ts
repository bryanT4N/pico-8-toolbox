import type { SharedRegion } from '../cart/cart';
import type { GraphicsAnalysis } from '../analysis/usage';
import type { WebviewStrings } from '../view/protocol';
import { mapTile, spriteFlags } from '../cart/memory';
import { format } from './draw';
import { spriteSelectable } from './sprites';

export type Selection = { kind: 'sprite'; sprite: number } | { kind: 'cell'; column: number; row: number };

export interface DetailInput {
  selection: Selection | undefined;
  memory: Uint8Array;
  graphics: GraphicsAnalysis;
  shared: SharedRegion;
  strings: WebviewStrings;
}

function block(heading: string, lines: string[]): HTMLElement {
  const section = document.createElement('section');
  const title = document.createElement('h3');
  title.textContent = heading;
  section.append(title);
  for (const line of lines) {
    const p = document.createElement('p');
    p.textContent = line;
    section.append(p);
  }
  return section;
}

function spriteBlock(sprite: number, input: DetailInput): HTMLElement {
  const { strings, graphics } = input;
  const flags = spriteFlags(input.memory, sprite);
  const set = [0, 1, 2, 3, 4, 5, 6, 7].filter(i => (flags >> i) & 1);
  return block(format(strings.sprite, sprite), [
    set.length > 0 ? format(strings.flagList, set.join(', ')) : strings.noFlags,
    format(strings.mapCells, graphics.mapCells[sprite], graphics.mapRows - 1),
    strings.codeNotChecked,
  ]);
}

export function renderDetail(panel: HTMLElement, input: DetailInput): void {
  const { selection, strings } = input;
  if (!selection) {
    const hint = document.createElement('p');
    hint.className = 'hint';
    hint.textContent = strings.selectHint;
    panel.replaceChildren(hint);
    return;
  }
  if (selection.kind === 'sprite') {
    panel.replaceChildren(spriteBlock(selection.sprite, input));
    return;
  }
  const tile = mapTile(input.memory, selection.column, selection.row);
  const cell = block(strings.mapCell, [
    format(strings.column, selection.column), format(strings.row, selection.row), format(strings.tile, tile),
  ]);
  panel.replaceChildren(cell, ...(spriteSelectable(tile, input.shared) ? [spriteBlock(tile, input)] : []));
}
