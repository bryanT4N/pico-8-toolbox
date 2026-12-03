import * as assert from 'assert';
import * as fs from 'fs';
import {
  BOXES_TILE_DIGITS, BOXES_TILE_HEIGHT, BOXES_TILE_WIDTH, GRAPH_TILE_HEIGHT, GRAPH_TILE_WIDTH, slotBody, slotLayout, stepSlot,
} from '../src/view/slotLayout';
import { repoFile } from './helpers';

// The width of a digit at 11 px in Consolas, the editor font of the UI check, in Courier New, and in Verdana, a font
// whose digits are wider than those of the usual editor fonts; and the widths of a digit that the scans run at, up to
// 9.1 px, the widest for which slotLayout.ts says that a resize changes the column count at most once at each boundary.
const CONSOLAS = 6.05, COURIER_NEW = 6.6, VERDANA = 7.0;
const DIGITS = [5.5, CONSOLAS, COURIER_NEW, VERDANA, 7.5, 8.0, 9.1];

describe('the slot layout', () => {
  const layout = (width: number, height: number, ch = CONSOLAS) => slotLayout({ width, height }, { ch });
  const tile = (columns: 4 | 6 | 8, width: number, height: number) => ({ columns, rows: Math.ceil(64 / columns), width, height, gap: 6 });

  it('lays out the rooms of the window sizes that the UI check uses, in Consolas', () => {
    // A room is the window less the header (77 px at every width), the info bar (77 px) and the pane's padding (12 px a
    // side).
    assert.deepStrictEqual(layout(336, 222), tile(8, 36, 22));    // 360 × 400
    assert.deepStrictEqual(layout(456, 222), tile(8, 51, 22));    // 480 × 400
    assert.deepStrictEqual(layout(356, 1282), tile(4, 84, 67));   // 380 × 1460
    assert.deepStrictEqual(layout(716, 1282), tile(4, 174, 74));  // 740 × 1460
    assert.deepStrictEqual(layout(616, 622), tile(6, 97, 51));    // 640 × 800
    assert.deepStrictEqual(layout(1256, 622), tile(8, 151, 72));  // 1280 × 800
    assert.deepStrictEqual(layout(1256, 222), tile(8, 55, 22));   // 1280 × 400
    assert.deepStrictEqual(layout(456, 822), tile(4, 109, 45));   // 480 × 1000
    assert.deepStrictEqual(layout(496, 522), tile(6, 77, 42));    // 520 × 700
  });

  it('switches where the exact tile areas cross, at 740 and at 380 px wide in Consolas', () => {
    assert.deepStrictEqual([606, 607, 1124, 1125].map(h => layout(716, h).columns), [8, 6, 6, 4]);
    assert.deepStrictEqual([309, 310].map(h => layout(356, h).columns), [8, 6]);
  });

  // The distinct layouts of the rooms from one height to another at one width.
  const across = (width: number, from: number, to: number, ch = CONSOLAS) => {
    const seen = new Set<string>();
    for (let height = from; height <= to; height++) seen.add(JSON.stringify(layout(width, height, ch)));
    return [...seen].map(text => JSON.parse(text));
  };

  it('prefers a tile that shows the SFX graph to a larger one that does not', () => {
    // At 380 × 760 to 380 × 923 the exact 4-column tile is the larger, but its tiles, 75 × 30 to 84 × 40, are too low
    // for the graph until 380 × 924.
    assert.deepStrictEqual(across(356, 582, 745), [tile(6, 54, 43)]);
    assert.deepStrictEqual(layout(356, 746), tile(4, 84, 41));
    assert.deepStrictEqual(across(396, 643, 745), [tile(6, 61, 48)]);   // 420 × 821–923
    assert.deepStrictEqual(layout(396, 746), tile(4, 94, 41));
    assert.deepStrictEqual(across(456, 733, 745), [tile(6, 71, 56)]);   // 480 × 911–923
    assert.deepStrictEqual(layout(456, 746), tile(4, 102, 41));
    assert.deepStrictEqual(across(536, 458, 510), [tile(8, 61, 48)]);   // 560 × 636–688
    assert.deepStrictEqual(layout(536, 511), tile(6, 84, 41));
  });

  it('prefers a tile that shows the row of four channel boxes to a larger one that shows the graph only', () => {
    // At 686 and 687 × 740 in Consolas (rooms 662 and 663 × 562) the exact 8-column tile is the larger from 663, but its
    // tile, 77 × 61, is too narrow for the row of boxes that the 6-column tile shows.
    assert.deepStrictEqual([662, 663].map(width => layout(width, 562)), [tile(6, 105, 45), tile(6, 105, 45)]);
    // At 539 and 540 × 1000 in Courier New (rooms 515 and 516 × 822) the 6-column tile, 81 × 64, is too narrow.
    assert.deepStrictEqual([515, 516].map(width => layout(width, 822, COURIER_NEW)), [tile(4, 112, 45), tile(4, 112, 45)]);
  });

  it('gives two rows of two boxes no tier, so that a narrow tile they fit does not take the place of a wider one', () => {
    // In Verdana, at 746–761 × 763 and 764 (rooms 722–737 × 585 and 586), the 8-column tile, 85 or 86 × 68 at 586, is
    // high enough for two rows of two boxes but too narrow for the row of four that the 6-column tile shows, and the
    // grid keeps its 6 columns, where a tier of two rows would give it 8 at 586 and 6 again at 612 to 624.
    for (let width = 722; width <= 737; width++) assert.deepStrictEqual(across(width, 585, 586, VERDANA).map(each => each.columns), [6], `room ${width}`);
    assert.deepStrictEqual([layout(722, 585, VERDANA), layout(737, 586, VERDANA)], [tile(6, 115, 47), tile(6, 117, 47)]);
  });

  it('gives a tile the row of boxes, the graph or no body by its whole size and the width of a digit', () => {
    // The row of boxes takes 8ch + 31 px across, 79.4 px in Consolas, and 45 px down; the graph 42 × 41 px.
    const body = (width: number, height: number) => slotBody({ width, height }, { ch: CONSOLAS });
    assert.deepStrictEqual([body(80, 45), body(79, 45), body(80, 44), body(42, 41), body(41, 41), body(42, 40)],
      ['boxes', 'graph', 'graph', 'graph', 'none', 'none']);
    assert.deepStrictEqual([84, 83].map(width => slotBody({ width, height: 45 }, { ch: COURIER_NEW })), ['boxes', 'graph']);
  });

  const css = () => fs.readFileSync(repoFile('media', 'cart.css'), 'utf8');

  it('takes the least tiles for the graph and the row of boxes from what the stylesheet puts in a tile', () => {
    const style = css();
    const rule = (selector: string) => new RegExp(`\\n${selector.replace(/[.*[\]()]/g, '\\$&')} \\{([^}]*)\\}`).exec(style)?.[1] ?? '';
    const tin = /padding: (\d+)px (\d+)px;/.exec(rule('.tin')), gap = /gap: (\d+)px;/.exec(rule('.tin'));
    const header = /height: (\d+)px;/.exec(rule('.th')), box = /height: (\d+)px;/.exec(rule('.ch'));
    assert.ok(tin && gap && header && box, 'cart.css gives .tin no padding or gap, or .th or .ch no height');
    const [top, side, under, row, boxRow] = [tin[1], tin[2], gap[1], header[1], box[1]].map(Number);
    // The graph is 32 × 16 px; four boxes of two digits, 2 px of border and 1 px to spare, with three gaps of 3 px, take
    // 8ch + 21 px across.
    assert.deepStrictEqual([GRAPH_TILE_WIDTH, GRAPH_TILE_HEIGHT], [2 * side + 32, 2 * top + row + under + 16]);
    assert.deepStrictEqual([BOXES_TILE_DIGITS, BOXES_TILE_WIDTH, BOXES_TILE_HEIGHT], [8, 2 * side + 21, 2 * top + row + under + boxRow]);
  });

  it('shows the graph and the row of boxes by the body that the grid names, and by no container query', () => {
    // Chromium lays out a tile of whole CSS px in 1/64 of a device pixel, which at a pixel ratio such as 1.2 or 1/1.2
    // leaves it a hair under its size, under the least size that a container query would compare it with.
    const style = css();
    assert.match(style, /\n\.sgrid:not\(\[data-body="graph"\], \[data-body="boxes"\]\) :is\(\.gr, \.wave\) \{\s*display: none;\s*\}/);
    assert.match(style, /\n\.sgrid\[data-body="boxes"\] \.chs \{\s*display: grid;\s*grid-template-columns: repeat\(4, minmax\(0, 1fr\)\);\s*\}/);
    for (const [query] of style.matchAll(/@container[^{]*\{(?:[^{}]*\{[^}]*\})*\s*\}/g)) {
      assert.ok(!/\.gr\b|\.wave\b|repeat\(4,/.test(query), `a container query shows or hides the graph or the row of boxes: ${query}`);
    }
  });

  it('frames a tile with a box laid under it, so that the tile takes no room for a border or a padding', () => {
    // A border or a padding of the tile would take its room in whole device pixels, which at other pixel ratios than 1
    // are not whole CSS px, and leave the body less room than slotBody counts on.
    const rules = [...css().matchAll(/\n([^{}\n]*\.tile\b[^{}]*)\{([^}]*)\}/g)].map(([, selector, body]) => ({ selector: selector.trim(), body }));
    const own = rules.filter(rule => rule.selector.split(',').some(part => /^(\.music )?\.tile(?!.*::)\S*$/.test(part.trim())));
    for (const { selector, body } of own) {
      assert.ok(!/(^|\s)(border|padding)(-(width|style|top|right|bottom|left))?\s*:/.test(body), `${selector} takes room for a border or a padding`);
    }
    // The box lies at z-index -1 in the tile's own stacking context, where no background of the pane can cover it.
    const tile = rules.find(rule => rule.selector === '.tile')?.body ?? '';
    assert.ok(tile.includes('isolation: isolate;'), 'the tile is no stacking context of its own');
    const frame = rules.find(rule => rule.selector === '.tile::before')?.body ?? '';
    assert.ok(['position: absolute;', 'inset: 0;', 'z-index: -1;', 'border: 1px solid', 'background: var(--panel);'].every(part => frame.includes(part)),
      'cart.css frames no tile with a box under it');
  });

  for (const ch of DIGITS) {
    describe(`in a font whose digits are ${ch} px wide`, () => {
      it('keeps every tile between 1.25 and 2.5 times as wide as high, in whole pixels, and the grid inside the room', () => {
        for (let roomWidth = 60; roomWidth <= 2400; roomWidth += 7) {
          for (let roomHeight = 60; roomHeight <= 2400; roomHeight += 5) {
            const { columns, rows, width, height } = layout(roomWidth, roomHeight, ch);
            if (width === 0 && height === 0) continue;
            const where = `room ${roomWidth} × ${roomHeight}, tile ${width} × ${height} in ${columns} columns`;
            assert.ok(Number.isInteger(width) && Number.isInteger(height), where);
            assert.ok(width / height >= 1.25 && width / height <= 2.5, where);
            assert.ok(columns * width + (columns - 1) * 6 <= roomWidth, where);
            assert.ok(rows * height + (rows - 1) * 6 <= roomHeight, where);
          }
        }
      });

      it('never gives more columns to a taller room of the same width, over a 1 px scan of heights', function () {
        this.timeout(20000);
        for (let width = 100; width <= 2400; width++) {
          let columns = layout(width, 100, ch).columns;
          for (let height = 101; height <= 2400; height++) {
            const next = layout(width, height, ch).columns;
            if (next > columns) assert.fail(`${columns} columns at ${width} × ${height - 1}, ${next} at ${width} × ${height}`);
            columns = next;
          }
        }
      });

      it('never gives fewer columns to a wider room of the same height, over a 1 px scan of widths', function () {
        this.timeout(20000);
        for (let height = 100; height <= 2400; height++) {
          let columns = layout(100, height, ch).columns;
          for (let width = 101; width <= 2400; width++) {
            const next = layout(width, height, ch).columns;
            if (next < columns) assert.fail(`${columns} columns at ${width - 1} × ${height}, ${next} at ${width} × ${height}`);
            columns = next;
          }
        }
      });

      it('shows the graph and the row of boxes in every room 1 px taller or 1 px wider than one whose tile shows them', function () {
        this.timeout(20000);
        const bodies = (width: number, height: number) => {
          const body = slotBody(layout(width, height, ch), { ch });
          return { graph: body !== 'none', boxes: body === 'boxes' };
        };
        let narrower: { graph: boolean; boxes: boolean }[] = [];
        for (let width = 100; width <= 2400; width++) {
          const column: { graph: boolean; boxes: boolean }[] = [];
          for (let height = 100; height <= 2400; height++) {
            const here = bodies(width, height), i = height - 100;
            for (const body of ['graph', 'boxes'] as const) {
              const name = body === 'graph' ? 'the graph shows' : 'the row of boxes shows';
              if (narrower[i]?.[body] && !here[body]) assert.fail(`${name} at ${width - 1} × ${height} and not at ${width} × ${height}`);
              if (column[i - 1]?.[body] && !here[body]) assert.fail(`${name} at ${width} × ${height - 1} and not at ${width} × ${height}`);
            }
            column.push(here);
          }
          narrower = column;
        }
      });
    });
  }

  it('lets a room 1 px wider take fewer columns from digits 9.13 px wide, past the 9.1 px that the scans hold to', () => {
    assert.deepStrictEqual([9.1, 9.13].map(ch => [layout(659, 555, ch).columns, layout(660, 555, ch).columns]), [[6, 6], [8, 6]]);
  });

  it('gives a tie to the fewer columns', () => {
    const tie = 60 + 49500 / 102;   // in a room 642 px wide, the exact 6- and 8-column tiles both have 4500 px² here
    assert.deepStrictEqual([tie - 0.001, tie, tie + 0.001].map(h => layout(642, h).columns), [8, 6, 6]);
  });

  it('gives a room without space a tile of 0 × 0', () => {
    assert.deepStrictEqual(layout(0, 0), tile(4, 0, 0));
  });

  it('refuses a width of a digit that is not a length', () => {
    for (const ch of [0, -1, NaN]) assert.throws(() => layout(400, 400, ch), /the width of a digit/);
  });

  it('steps in reading order and by the column count, and not off the grid', () => {
    const down = { x: 0, y: 1 }, up = { x: 0, y: -1 }, right = { x: 1, y: 0 }, left = { x: -1, y: 0 };
    assert.deepStrictEqual([stepSlot(9, right, 8), stepSlot(9, down, 8), stepSlot(8, left, 8), stepSlot(3, up, 8)], [10, 17, 7, undefined]);
    // In 6 columns the last row is 60–63.
    assert.deepStrictEqual(
      [stepSlot(57, down, 6), stepSlot(58, down, 6), stepSlot(59, down, 6), stepSlot(60, up, 6), stepSlot(63, right, 6), stepSlot(0, left, 6), stepSlot(5, right, 6)],
      [63, undefined, undefined, 54, undefined, undefined, 6]);
  });
});
