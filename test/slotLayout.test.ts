import * as assert from 'assert';
import * as fs from 'fs';
import { GRAPH_TILE_HEIGHT, GRAPH_TILE_WIDTH, slotLayout, stepSlot } from '../src/view/slotLayout';
import { repoFile } from './helpers';

describe('the slot layout', () => {
  const layout = (width: number, height: number) => slotLayout({ width, height });
  const tile = (columns: 4 | 6 | 8, width: number, height: number) => ({ columns, rows: Math.ceil(64 / columns), width, height, gap: 6 });

  it('lays out the rooms of the window sizes that the UI check uses', () => {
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

  it('switches where the exact tile areas cross, at 740 and at 380 px wide', () => {
    assert.deepStrictEqual([606, 607, 1124, 1125].map(h => layout(716, h).columns), [8, 6, 6, 4]);
    assert.deepStrictEqual([309, 310].map(h => layout(356, h).columns), [8, 6]);
  });

  it('prefers a tile that shows the SFX graph to a larger one that does not', () => {
    // The distinct layouts of the rooms from one height to another at one width.
    const across = (width: number, from: number, to: number) => {
      const seen = new Set<string>();
      for (let height = from; height <= to; height++) seen.add(JSON.stringify(layout(width, height)));
      return [...seen].map(text => JSON.parse(text));
    };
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

  it('shows the graph in every room 1 px taller or 1 px wider than one whose tile shows it', function () {
    this.timeout(20000);
    const shows = (width: number, height: number) => {
      const tile = layout(width, height);
      return tile.width >= GRAPH_TILE_WIDTH && tile.height >= GRAPH_TILE_HEIGHT;
    };
    let narrower: boolean[] = [];
    for (let width = 100; width <= 2400; width++) {
      const column: boolean[] = [];
      for (let height = 100; height <= 2400; height++) {
        const graph = shows(width, height), i = height - 100;
        if (narrower[i] && !graph) assert.fail(`the graph shows at ${width - 1} × ${height} and not at ${width} × ${height}`);
        if (column[i - 1] && !graph) assert.fail(`the graph shows at ${width} × ${height - 1} and not at ${width} × ${height}`);
        column.push(graph);
      }
      narrower = column;
    }
  });

  it('shows the graph in a tile of the size at which the stylesheet shows it', () => {
    const css = fs.readFileSync(repoFile('media', 'cart.css'), 'utf8');
    const query = /@container tile \(width < (\d+)px\) or \(height < (\d+)px\) \{\s*\.gr, \.wave \{\s*display: none;/.exec(css);
    const border = /\n\.tile \{[^}]*\n {2}border: (\d+)px solid/.exec(css);
    assert.ok(query && border, 'cart.css has no container query that hides the graph, or no border on .tile');
    const sides = 2 * Number(border[1]);
    assert.deepStrictEqual([Number(query[1]) + sides, Number(query[2]) + sides], [GRAPH_TILE_WIDTH, GRAPH_TILE_HEIGHT]);
  });

  it('keeps every tile between 1.25 and 2.5 times as wide as high, in whole pixels, and the grid inside the room', () => {
    for (let roomWidth = 60; roomWidth <= 2400; roomWidth += 7) {
      for (let roomHeight = 60; roomHeight <= 2400; roomHeight += 5) {
        const { columns, rows, width, height } = layout(roomWidth, roomHeight);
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
    this.timeout(10000);
    for (let width = 100; width <= 2400; width++) {
      let columns = layout(width, 100).columns;
      for (let height = 101; height <= 2400; height++) {
        const next = layout(width, height).columns;
        if (next > columns) assert.fail(`${columns} columns at ${width} × ${height - 1}, ${next} at ${width} × ${height}`);
        columns = next;
      }
    }
  });

  it('never gives fewer columns to a wider room of the same height, over a 1 px scan of widths', function () {
    this.timeout(10000);
    for (let height = 100; height <= 2400; height++) {
      let columns = layout(100, height).columns;
      for (let width = 101; width <= 2400; width++) {
        const next = layout(width, height).columns;
        if (next < columns) assert.fail(`${columns} columns at ${width - 1} × ${height}, ${next} at ${width} × ${height}`);
        columns = next;
      }
    }
  });

  it('gives a tie to the fewer columns', () => {
    const tie = 60 + 49500 / 102;   // in a room 642 px wide, the exact 6- and 8-column tiles both have 4500 px² here
    assert.deepStrictEqual([tie - 0.001, tie, tie + 0.001].map(h => layout(642, h).columns), [8, 6, 6]);
  });

  it('gives a room without space a tile of 0 × 0', () => {
    assert.deepStrictEqual(layout(0, 0), tile(4, 0, 0));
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
