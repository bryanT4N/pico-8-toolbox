import * as assert from 'assert';
import { Cart, DataSection, Unreadable } from '../src/cart/cart';
import { blankMemory, FLAGS, MAP, SHARED } from '../src/cart/memory';
import { analyzeCart } from '../src/analysis/usage';
import { ALL_MAP, ALL_SPRITES, withUse } from '../src/cart/parts';
import type { PartUses } from '../src/cart/parts';
import type { InfoTarget } from '../src/view/describe';
import type { Rect, RevealTarget, SheetPanel, TextShown } from '../src/view/protocol';
import {
  blockInRun, Cell, clampCell, clearShown, clickSfx, cornersRect, defaultViewState, dropPassedHighlight, dropStaleSelections, growSelection, holdsSprites,
  imageLanding, mapRun, moveSelection, openTarget, operand, parseViewState, rectCorners, rectHolds, selectedSfx, selectedSongs, selectionCorners, selectSfx, settingScope, shownSelection,
  spriteRun, tabCounts, toggleSong, ViewState,
} from '../src/view/viewState';
import { others, SPLIT } from './artHelpers';
import { designCart } from './helpers';

function stateWith(change: (state: ViewState) => void): ViewState {
  const state = defaultViewState();
  change(state);
  return state;
}

const one = (x: number, y: number) => ({ x, y, w: 1, h: 1 });

describe('saved view state', () => {
  it('gives the defaults for no state, a value that is not an object, and the milestone 1 state', () => {
    for (const saved of [undefined, null, 3, 'map', true, []]) assert.deepStrictEqual(parseViewState(saved), defaultViewState());
    const milestone1 = { tab: 'map', spriteZoom: 4, mapZoom: 1, labelZoom: 3, showFlags: false, selections: { graphics: { kind: 'sprite', sprite: 3 } } };
    assert.deepStrictEqual(parseViewState(milestone1), { ...defaultViewState(), tab: 'map' });
  });

  it('keeps each valid field and replaces each invalid one', () => {
    const valid: ViewState = {
      tab: 'music',
      flag: 7,
      sprites: { zoom: 16, grid: false, selection: { x: 0, y: 2, w: 2, h: 2 }, scroll: { x: 40.5, y: 3 }, latest: 'entry' },
      map: { zoom: 0.5, grid: true, selection: { x: 16, y: 4, w: 12, h: 6 }, highlight: { x: 2, y: 0, w: 2, h: 2 }, scroll: { x: 10.5, y: 2 } },
      sfx: { filter: 'instrument', selection: 9 },
      music: { selection: { kind: 'song', song: 1 } },
      label: { zoom: 1, scroll: { x: 6, y: 20.5 } },
      image: { id: 7, scale: 3, snap: false, fitted: true, zoom: 5, scroll: { x: 2.5, y: 0 }, origin: { x: 1, y: 2 }, selection: { x: 8, y: 0, w: 1, h: 2 } },
      text: { font: 9 },
    };
    assert.deepStrictEqual(parseViewState(JSON.parse(JSON.stringify(valid))), valid);
    const damaged = {
      tab: 'map', flag: 8, sprites: { zoom: 99, grid: 'yes', scroll: { x: 5, y: -1 } }, map: { zoom: 5, grid: 1, highlight: { x: 15, y: 0, w: 2, h: 1 }, scroll: { x: -3, y: 2 } },
      sfx: { filter: 'x', selection: '9' }, music: 'song', label: { zoom: 2.5, scroll: { x: -4, y: 9 } },
    };
    const defaults = defaultViewState();
    assert.deepStrictEqual(parseViewState(damaged), {
      ...defaults, tab: 'map', sprites: { ...defaults.sprites, scroll: { x: 5, y: 0 } }, map: { ...defaults.map, scroll: { x: 0, y: 2 } },
      label: { ...defaults.label, scroll: { x: 0, y: 9 } },
    });
    assert.deepStrictEqual(parseViewState({ tab: 'code', flag: 1.5, sprites: { zoom: 0 }, map: { zoom: '2' }, label: { zoom: 17 } }), defaults);
  });

  it('keeps the scroll of the sprite sheet and of the label in their pixels, and makes a negative or missing value 0', () => {
    for (const tab of ['sprites', 'label'] as const) {
      const scroll = (saved: unknown) => parseViewState({ [tab]: { scroll: saved } })[tab].scroll;
      assert.deepStrictEqual([scroll({ x: 12.5, y: 0 }), scroll({ x: -1, y: 'x' }), scroll(undefined), scroll({ y: 7 })],
        [{ x: 12.5, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 0 }, { x: 0, y: 7 }], tab);
      assert.deepStrictEqual(defaultViewState()[tab].scroll, { x: 0, y: 0 }, tab);
    }
  });

  it('drops a selection that does not fit the sheet or the map, and a pattern outside 0–63', () => {
    const selections = (sprites: unknown, map: unknown, music: unknown) => {
      const state = parseViewState({ sprites: { selection: sprites }, map: { selection: map }, music: { selection: music } });
      return [state.sprites.selection, state.map.selection, state.music.selection];
    };
    assert.deepStrictEqual(selections({ x: 15, y: 15, w: 1, h: 1 }, { x: 127, y: 63, w: 1, h: 1 }, { kind: 'pattern', pattern: 63 }),
      [{ x: 15, y: 15, w: 1, h: 1 }, { x: 127, y: 63, w: 1, h: 1 }, { kind: 'pattern', pattern: 63 }]);
    assert.deepStrictEqual(selections({ x: 15, y: 0, w: 2, h: 1 }, { x: 0, y: 60, w: 1, h: 5 }, { kind: 'pattern', pattern: 64 }),
      [undefined, undefined, undefined]);
    assert.deepStrictEqual(selections({ x: 0, y: 0, w: 0, h: 1 }, { x: -1, y: 0, w: 1, h: 1 }, { kind: 'pattern', pattern: -1 }),
      [undefined, undefined, undefined]);
    assert.deepStrictEqual(selections({ x: 0.5, y: 0, w: 1, h: 1 }, { x: 0, y: 0, w: 1 }, { kind: 'song', song: 1.5 }),
      [undefined, undefined, undefined]);
    assert.deepStrictEqual(parseViewState({ sfx: { selection: 64 } }).sfx, { filter: 'all' });
  });

  it('keeps the selected cell and which selection came last', () => {
    const sprites = (saved: object) => parseViewState({ sprites: saved }).sprites;
    assert.deepStrictEqual([0, 15].map(entry => sprites({ entry, latest: 'entry' })),
      [0, 15].map(entry => ({ ...defaultViewState().sprites, entry, latest: 'entry' })));
    for (const entry of [16, -1, 'x']) {
      const parsed = sprites({ entry, latest: 'entry' });
      assert.ok(!('entry' in parsed), `entry ${entry}`);
      assert.equal(parsed.latest, 'entry', `entry ${entry}`);
    }
    for (const latest of ['sprites', 'x', 1, undefined]) assert.equal(sprites({ entry: 4, latest }).latest, 'sprites', `latest ${latest}`);
  });

  it('keeps the Text tab and the font selected there by its code, 1 to 9, and selects none for anything else', () => {
    assert.equal(parseViewState({ tab: 'text' }).tab, 'text');
    assert.deepStrictEqual([1, 9].map(font => parseViewState({ text: { font } }).text), [{ font: 1 }, { font: 9 }]);
    for (const font of [0, 10, 1.5, '2', null, -1]) assert.deepStrictEqual(parseViewState({ text: { font } }).text, {}, JSON.stringify(font));
    for (const text of [undefined, null, 3, 'text', []]) assert.deepStrictEqual(parseViewState({ text }).text, {}, JSON.stringify(text));
  });

  // A state saved before the Text page has no text, and reads with no font selected.
  it('reads a state saved before the Text page with no font selected', () => {
    const saved = { tab: 'label', sprites: { zoom: 4, grid: true, latest: 'sprites', scroll: { x: 0, y: 0 } }, sfx: { filter: 'all', selection: 3 } };
    const parsed = parseViewState(saved);
    assert.deepStrictEqual([parsed.tab, parsed.text, parsed.sfx.selection], ['label', {}, 3]);
    assert.deepStrictEqual(defaultViewState().text, {});
  });

  it('keeps image as the latest', () => {
    assert.deepStrictEqual(parseViewState({ sprites: { latest: 'image' } }).sprites, { ...defaultViewState().sprites, latest: 'image' });
  });

  it('keeps the settings of the image', () => {
    const image = (saved: unknown) => parseViewState({ image: saved }).image;
    const defaults = defaultViewState().image;
    assert.deepStrictEqual(defaults, { snap: true, fitted: true, zoom: 'fit', scroll: { x: 0, y: 0 }, origin: { x: 0, y: 0 } });
    const settings = [
      { id: 281474976710655, scale: 16, snap: false, fitted: false, zoom: 16, scroll: { x: 40.5, y: 3 }, origin: { x: 7, y: 7 }, selection: { x: 4089, y: 0, w: 16, h: 16 } },
      { id: 2, scale: 1, snap: true, fitted: false, zoom: 1, scroll: { x: 0, y: 2 }, origin: { x: 0, y: 3 }, selection: { x: 0, y: 19, w: 1, h: 1 } },
      { id: 9, snap: false, fitted: true, zoom: 'fit', scroll: { x: 0, y: 0 }, origin: { x: 3, y: 0 } },
    ];
    for (const kept of settings) assert.deepStrictEqual(image(JSON.parse(JSON.stringify(kept))), kept);
    // Anything else gives the defaults, and no id, scale or selection.
    const damaged = [
      { id: 1.5, scale: 17, snap: 'yes', fitted: 1, zoom: 17, scroll: { x: -1, y: 'x' }, origin: { x: 8, y: 0 }, selection: { x: 0, y: 0, w: 17, h: 1 } },
      { id: '3', scale: 0, snap: null, zoom: 2.5, origin: { x: 0, y: -1 }, selection: { x: -1, y: 0, w: 1, h: 1 } },
      { scale: 2.5, origin: { x: 1.5, y: 0 }, selection: { x: 0, y: 0.5, w: 1, h: 1 } },
      { origin: { x: 1 }, selection: { x: 0, y: 0, w: 0, h: 1 } },
      { selection: { x: 0, y: 0, w: 1, h: 17 } },
      { selection: { x: 0, y: 0, w: 1 } },
      { selection: 'all', origin: 3 },
    ];
    for (const saved of damaged) assert.deepStrictEqual(image(saved), defaults, JSON.stringify(saved));
    for (const saved of [undefined, null, 3, 'image', []]) assert.deepStrictEqual(image(saved), defaults, JSON.stringify(saved));
  });
});

describe('the two selections of the Sprites tab', () => {
  const cell = { x: 3, y: 0, w: 1, h: 1 };
  const sprites = (change: Partial<ViewState['sprites']>): ViewState => stateWith(state => { Object.assign(state.sprites, change); });
  const latests = ['sprites', 'entry'] as const, operations = ['copy', 'copyToCart', 'clear', 'move'] as const;
  // The Palette panel's body shows, and its cell is there to show; the image is not.
  const there = { palette: true, image: false };

  it('shows the selection made last, and the other where that one is gone', () => {
    assert.equal(shownSelection(sprites({ selection: cell, entry: 11, latest: 'entry' }), there), 'entry');
    assert.equal(shownSelection(sprites({ selection: cell, entry: 11, latest: 'sprites' }), there), 'sprites');
    for (const latest of latests) {
      assert.equal(shownSelection(sprites({ selection: cell, latest }), there), 'sprites', `sprites alone, latest ${latest}`);
      assert.equal(shownSelection(sprites({ entry: 0, latest }), there), 'entry', `a cell alone, latest ${latest}`);
      assert.equal(shownSelection(sprites({ latest }), there), undefined, `neither, latest ${latest}`);
    }
  });

  it('gives what an operation acts on by what the info bar shows', () => {
    for (const operation of operations) {
      assert.equal(operand(sprites({ selection: cell, entry: 11, latest: 'sprites' }), there, operation), 'sprites', operation);
      assert.equal(operand(sprites({ selection: cell, entry: 11, latest: 'entry' }), there, operation), undefined, operation);
      for (const latest of latests) {
        assert.equal(operand(sprites({ selection: cell, latest }), there, operation), 'sprites', `${operation} on sprites alone, latest ${latest}`);
        assert.equal(operand(sprites({ entry: 11, latest }), there, operation), undefined, `${operation} on a cell alone, latest ${latest}`);
        assert.equal(operand(sprites({ latest }), there, operation), undefined, `${operation} on neither, latest ${latest}`);
      }
    }
  });

  // The body of Palette does not show where the pane has no room for it beside the image's (m5 image Call 10).
  it('does not show a cell whose body does not show', () => {
    const both = sprites({ selection: cell, entry: 11, latest: 'entry' }), away = { palette: false, image: false };
    assert.equal(shownSelection(both, there), 'entry');
    assert.equal(shownSelection(both, away), 'sprites');
    for (const operation of operations) assert.equal(operand(both, away, operation), 'sprites', operation);
    for (const latest of latests) assert.equal(shownSelection(sprites({ entry: 11, latest }), away), undefined, `a cell alone, latest ${latest}`);
  });
});

describe('the three selections of the Sprites tab', () => {
  const block = { x: 3, y: 0, w: 1, h: 1 }, tile = { x: 16, y: 0, w: 2, h: 2 };
  // Sprite 3, cell 11 and the tile of the image selected, but those named, with latest given.
  const state = (latest: ViewState['sprites']['latest'], { sprites = true, entry = true, image = true } = {}): ViewState => stateWith(s => {
    s.sprites.latest = latest;
    if (sprites) s.sprites.selection = block;
    if (entry) s.sprites.entry = 11;
    if (image) s.image.selection = tile;
  });
  // The bodies of both panels show and a picture is decoded, so that a cell and the image are there to show (m5 image
  // Call 10).
  const all = { palette: true, image: true }, noPalette = { palette: false, image: true }, noImage = { palette: true, image: false };
  const operations = ['copy', 'copyToCart', 'clear', 'move'] as const;
  const copy = (s: ViewState): ViewState => JSON.parse(JSON.stringify(s));

  it('shows the selection made last among three, and another where that one is gone', () => {
    for (const latest of ['sprites', 'entry', 'image'] as const) assert.equal(shownSelection(state(latest), all), latest, `all three, latest ${latest}`);
    const empty = state('image', { image: false });
    assert.deepStrictEqual([shownSelection(empty, all), shownSelection(empty, noImage)], ['image', 'sprites']);
    assert.equal(shownSelection(state('entry'), noPalette), 'sprites');
    assert.deepStrictEqual([shownSelection(state('entry', { sprites: false }), noPalette), shownSelection(state('entry', { sprites: false }), { palette: false, image: false }),
      shownSelection(state('entry', { sprites: false, image: false }), noPalette)], ['image', undefined, undefined]);
    for (const latest of ['sprites', 'entry'] as const) {
      assert.equal(shownSelection(state(latest, { sprites: false, entry: false, image: false }), all), undefined, `nothing selected, latest ${latest}`);
    }
  });

  it('gives what an operation acts on among three', () => {
    for (const operation of operations) {
      for (const sprites of [true, false]) {
        assert.equal(operand(state('image', { sprites }), all, operation), operation === 'copy' ? 'image' : undefined, `${operation} on the image, sprites ${sprites}`);
        assert.equal(operand(state('image', { sprites, image: false }), all, operation), undefined, `${operation} on the image with nothing selected in it, sprites ${sprites}`);
      }
      assert.equal(operand(state('sprites'), all, operation), 'sprites', `${operation} on the sprites`);
      assert.equal(operand(state('entry'), all, operation), undefined, `${operation} on a cell`);
    }
  });

  it('moves on from what the info bar shows at Escape', () => {
    const all3 = state('image'), steps: unknown[][] = [];
    for (let i = 0; i < 3; i++) {
      const moved = clearShown(all3, all);
      steps.push([moved, all3.image.selection, all3.sprites.selection, all3.sprites.entry, all3.sprites.latest]);
    }
    assert.deepStrictEqual(steps, [[true, undefined, block, 11, 'sprites'], [true, undefined, undefined, 11, 'sprites'], [true, undefined, undefined, undefined, 'sprites']]);
    const cleared = copy(all3);
    assert.deepStrictEqual([clearShown(all3, all), copy(all3)], [false, cleared]);

    const empty = state('image', { entry: false, image: false }), before = copy(empty);
    assert.deepStrictEqual([clearShown(empty, all), copy(empty)], [true, { ...before, sprites: { ...before.sprites, latest: 'sprites' } }]);
    const none = state('image', { sprites: false, entry: false, image: false });
    assert.deepStrictEqual([clearShown(none, all), none.sprites.latest, clearShown(none, all)], [true, 'sprites', false]);

    const hidden = state('image', { entry: false }), unseen = copy(hidden);
    delete unseen.sprites.selection;
    assert.deepStrictEqual([clearShown(hidden, noImage), copy(hidden)], [true, unseen]);
    const both = state('sprites', { entry: false });
    assert.deepStrictEqual([clearShown(both, all), both.sprites.selection, both.image.selection], [true, undefined, tile]);
    assert.deepStrictEqual([clearShown(both, all), both.image.selection, both.sprites.latest], [true, undefined, 'sprites']);

    // The image is the latest but its body has no room, so the bar shows the cell: Escape clears the cell and leaves the
    // image the latest, which shows again, with nothing selected in it, once its body has room.
    const roomless = state('image', { sprites: false, image: false });
    assert.deepStrictEqual([clearShown(roomless, noImage), roomless.sprites.entry, roomless.sprites.latest, shownSelection(roomless, all)],
      [true, undefined, 'image', 'image']);
  });
});

describe('what a block of sprites holds', () => {
  // Sprite 3 is painted, sprite 20 has a flag, and cells of the map name sprite 40; the cells of 0 name no sprite.
  it('is a pixel, a flag or a cell of the map that names a sprite', () => {
    const memory = others(3);
    memory[FLAGS + 20] = 1;
    const mapCells = Array.from({ length: 256 }, (_, sprite) => (sprite === 0 ? 8000 : sprite === 40 ? 2 : 0));
    const holds = (x: number, y: number, w = 1, h = 1) => holdsSprites({ x, y, w, h }, memory, mapCells);
    assert.deepStrictEqual([holds(3, 0), holds(4, 1), holds(8, 2), holds(2, 0, 2, 2), holds(7, 1, 2, 2)], [true, true, true, true, true]);
    assert.deepStrictEqual([holds(0, 0), holds(0, 0, 3, 4), holds(5, 0, 11, 2)], [false, false, false]);
  });
});

describe('a block from the image dropped on the sheet', () => {
  // Sprites 3 and 65 are painted and sprite 70 has a flag; no cell of the map names a sprite, unless the counts given do.
  const memory = others(3, 65);
  memory[FLAGS + 70] = 1;
  const none: readonly number[] = Array(256).fill(0);
  const block = { w: 2, h: 2 }, square = { w: 1, h: 1 }, first = { x: 0, y: 0 }, last = { x: 1, y: 1 };
  const over = (x: number, y: number, pressed: Cell, size: { w: number; h: number }, uses: PartUses = ALL_SPRITES, mapCells = none) =>
    imageLanding({ x, y }, pressed, size, memory, uses, mapCells);
  const at = (x: number, y: number, allowed: boolean) => ({ at: { x, y }, allowed });

  // Sprite 64 is column 0 of row 4: a block of 2 × 2 there takes sprites 64, 65, 80 and 81. Under SPLIT rows 8–11 of
  // the sheet are map and rows 12–14 sprites.
  it('gives the landing of a block from the image', () => {
    assert.deepStrictEqual([[0, 4], [2, 4], [5, 4], [15, 4], [0, 0], [1, 0]].map(([x, y]) => over(x, y, first, block)),
      [at(0, 4, false), at(2, 4, true), at(5, 4, false), at(14, 4, true), at(0, 0, false), at(1, 0, true)]);
    assert.deepStrictEqual([over(5, 5, last, block), over(0, 0, last, block)], [at(4, 4, true), at(0, 0, false)]);
    assert.deepStrictEqual([over(3, 0, first, square), over(4, 0, first, square)], [at(3, 0, false), at(4, 0, true)]);
    const named = none.map((count, sprite) => (sprite === 34 ? 2 : count));
    assert.deepStrictEqual([over(2, 2, first, square, ALL_SPRITES, named), over(3, 2, first, square, ALL_SPRITES, named), over(1, 1, first, block, ALL_SPRITES, named)],
      [at(2, 2, false), at(3, 2, true), at(1, 1, false)]);
    assert.deepStrictEqual([over(0, 7, first, block, SPLIT), over(0, 12, first, block, SPLIT)], [at(0, 7, false), at(0, 12, true)]);
    assert.deepStrictEqual([over(16, 3, first, block), over(-1, 0, first, block)], [undefined, undefined]);
  });
});

describe('a selection of sfx', () => {
  const sfxState = (change: (sfx: ViewState['sfx']) => void) => {
    const sfx = defaultViewState().sfx;
    change(sfx);
    return sfx;
  };

  it('keeps a run from where it started to its end and picked sfx in order, which Ctrl+click toggles down to one sfx and none', () => {
    assert.deepStrictEqual(sfxState(s => selectSfx(s, [6, 4, 5])), { filter: 'all', selection: 4, end: 6 });
    assert.deepStrictEqual(sfxState(s => selectSfx(s, [9, 3, 5, 3])), { filter: 'all', selection: 3, picked: [3, 5, 9] });
    assert.deepStrictEqual(sfxState(s => selectSfx(s, [7])), { filter: 'all', selection: 7 });
    assert.deepStrictEqual(sfxState(s => selectSfx(s, [])), { filter: 'all' });
    assert.deepStrictEqual([selectedSfx({ filter: 'all', selection: 6, end: 4 }), selectedSfx({ filter: 'all', selection: 5, picked: [3, 5, 9] }),
      selectedSfx({ filter: 'all', selection: 7 }), selectedSfx({ filter: 'all' })], [[4, 5, 6], [3, 5, 9], [7], []]);

    // Shift+click with nothing selected selects the one sfx, and then runs from it; Ctrl+click adds and takes out, and the
    // sfx clicked last, while it stays picked, is where a Shift+click runs from.
    const sfx = defaultViewState().sfx;
    const steps: [number, 'one' | 'extend' | 'toggle', ViewState['sfx']][] = [
      [4, 'extend', { filter: 'all', selection: 4 }],
      [6, 'extend', { filter: 'all', selection: 4, end: 6 }],
      [9, 'toggle', { filter: 'all', selection: 9, picked: [4, 5, 6, 9] }],
      [5, 'toggle', { filter: 'all', selection: 4, picked: [4, 6, 9] }],
      [11, 'extend', { filter: 'all', selection: 4, end: 11 }],
      [5, 'toggle', { filter: 'all', selection: 4, picked: [4, 6, 7, 8, 9, 10, 11] }],
      [12, 'one', { filter: 'all', selection: 12 }],
      [14, 'toggle', { filter: 'all', selection: 14, picked: [12, 14] }],
      [13, 'toggle', { filter: 'all', selection: 12, end: 14 }],
      [12, 'toggle', { filter: 'all', selection: 13, end: 14 }],
      [14, 'toggle', { filter: 'all', selection: 13 }],
      [13, 'toggle', { filter: 'all' }],
    ];
    for (const [n, how, after] of steps) {
      clickSfx(sfx, n, how);
      assert.deepStrictEqual(sfx, after, `${how} ${n}`);
    }

    // A saved run or set of picked sfx comes back as it was saved, and one that is damaged as the one sfx.
    const saved = (value: unknown) => parseViewState({ sfx: value }).sfx;
    assert.deepStrictEqual([saved({ selection: 9, end: 4 }), saved({ selection: 5, picked: [9, 3, 5] })],
      [{ filter: 'all', selection: 9, end: 4 }, { filter: 'all', selection: 5, picked: [3, 5, 9] }]);
    assert.deepStrictEqual([saved({ selection: 9, end: 64 }), saved({ selection: 5, picked: [5] }), saved({ selection: 5, picked: [5, 5] }),
      saved({ selection: 5, picked: [5, 70] }), saved({ end: 4, picked: [3, 5] })],
    [{ filter: 'all', selection: 9 }, { filter: 'all', selection: 5 }, { filter: 'all', selection: 5 }, { filter: 'all', selection: 5 }, { filter: 'all' }]);
  });

  it('keeps the picked sfx and the run that the analysis has, and drops the numbers past it', () => {
    const kept = (sfx: ViewState['sfx']) => {
      const state = stateWith(s => { s.sfx = sfx; });
      dropStaleSelections(state, analyzeCart(designCart(), ALL_SPRITES), ALL_SPRITES, ['palette'], undefined);
      return state.sfx;
    };
    assert.deepStrictEqual(kept({ filter: 'all', selection: 9, picked: [3, 9, 40] }), { filter: 'all', selection: 9, picked: [3, 9, 40] });
    assert.deepStrictEqual(kept({ filter: 'all', selection: 9, picked: [3, 9, 70, 80] }), { filter: 'all', selection: 9, picked: [3, 9] });
    assert.deepStrictEqual(kept({ filter: 'all', selection: 70, picked: [3, 9, 70] }), { filter: 'all', selection: 3, picked: [3, 9] });
    assert.deepStrictEqual(kept({ filter: 'all', selection: 9, picked: [9, 70] }), { filter: 'all', selection: 9 });
    assert.deepStrictEqual(kept({ filter: 'all', selection: 60, end: 70 }), { filter: 'all', selection: 60, end: 63 });
    assert.deepStrictEqual(kept({ filter: 'music', selection: 64 }), { filter: 'music' });
    assert.deepStrictEqual(kept({ filter: 'all', selection: 63 }), { filter: 'all', selection: 63 });
  });
});

describe('a selection of songs', () => {
  it('adds a song with Ctrl+click or takes it out, with a selected pattern standing for its song, down to one song and none', () => {
    // designCart has songs at patterns 0–3, 4 and 8–11.
    const { songs } = analyzeCart(designCart(), ALL_SPRITES).sound!;
    const music: ViewState['music'] = { selection: { kind: 'pattern', pattern: 9 } };
    const steps: [number, ViewState['music']['selection']][] = [
      [0, { kind: 'songs', songs: [0, 2] }],
      [1, { kind: 'songs', songs: [0, 1, 2] }],
      [0, { kind: 'songs', songs: [1, 2] }],
      [2, { kind: 'song', song: 1 }],
      [1, undefined],
      [2, { kind: 'song', song: 2 }],
    ];
    for (const [song, after] of steps) {
      toggleSong(music, song, songs);
      assert.deepStrictEqual(music.selection, after, `toggle ${song}`);
    }
    // A pattern of no song stands for nothing.
    const free: ViewState['music'] = { selection: { kind: 'pattern', pattern: 30 } };
    toggleSong(free, 1, songs);
    assert.deepStrictEqual(free.selection, { kind: 'song', song: 1 });
    assert.deepStrictEqual([selectedSongs({ kind: 'song', song: 2 }), selectedSongs({ kind: 'songs', songs: [0, 2] }), selectedSongs({ kind: 'pattern', pattern: 9 }),
      selectedSongs(undefined)], [[2], [0, 2], [], []]);
  });
});

describe('a target of a link or of a hover in code', () => {
  const selected = () => stateWith(state => {
    state.sprites.selection = { x: 0, y: 0, w: 2, h: 2 };
    state.map.selection = one(5, 30);
    state.sfx.selection = 9;
    state.music.selection = { kind: 'song', song: 0 };
  });
  const after = (change: (state: ViewState) => void) => {
    const state = selected();
    change(state);
    return state;
  };
  const opened = (target: InfoTarget | RevealTarget) => after(state => openTarget(state, target));

  it('opens the tab of the target and selects what it names, and leaves the other selections', () => {
    assert.deepStrictEqual(opened({ tab: 'sprites', sprite: 37 }), after(s => { s.tab = 'sprites'; s.sprites.selection = one(5, 2); }));
    assert.deepStrictEqual(opened({ tab: 'sprites', sprite: 255 }), after(s => { s.tab = 'sprites'; s.sprites.selection = one(15, 15); }));
    for (const highlight of [one(2, 1), { x: 0, y: 2, w: 2, h: 2 }]) {
      assert.deepStrictEqual(opened({ tab: 'map', highlight }), after(s => { s.tab = 'map'; s.map.highlight = highlight; s.map.selection = undefined; }));
    }
    assert.deepStrictEqual(opened({ tab: 'sfx', sfx: 6 }), after(s => { s.tab = 'sfx'; s.sfx.selection = 6; }));
    assert.deepStrictEqual(opened({ tab: 'music', selection: { kind: 'song', song: 1 } }), after(s => { s.tab = 'music'; s.music.selection = { kind: 'song', song: 1 }; }));
    assert.deepStrictEqual(opened({ tab: 'music', selection: { kind: 'pattern', pattern: 4 } }),
      after(s => { s.tab = 'music'; s.music.selection = { kind: 'pattern', pattern: 4 }; }));
  });

  it('selects the block of a run of sprites from its first sprite, one row high where the run gives no height', () => {
    assert.deepStrictEqual(opened({ tab: 'sprites', sprite: 19, w: 2, h: 2 }), after(s => { s.tab = 'sprites'; s.sprites.selection = { x: 3, y: 1, w: 2, h: 2 }; }));
    assert.deepStrictEqual(opened({ tab: 'sprites', sprite: 126, w: 2 }), after(s => { s.tab = 'sprites'; s.sprites.selection = { x: 14, y: 7, w: 2, h: 1 }; }));
  });

  // The map shows the one link that was followed last.
  it('selects a region of the map and ends its highlight', () => {
    const region = { x: 100, y: 20, w: 28, h: 12 };
    const state = after(s => { s.map.highlight = one(3, 0); });
    openTarget(state, { tab: 'map', region });
    assert.deepStrictEqual(state, after(s => { s.tab = 'map'; s.map.selection = { x: 100, y: 20, w: 28, h: 12 }; }));
  });

  // Cell 3, 5 holds sprite 20 and cell 4, 5 sprite 21; the others hold 0. The highlight marks sprites 0, 1, 16 and 17, or
  // 20 alone.
  it('keeps the highlight of the map while the selection holds a cell that it marks', () => {
    const memory = blankMemory();
    memory[MAP + 5 * 128 + 3] = 20;
    memory[MAP + 5 * 128 + 4] = 21;
    const kept = (highlight: Rect | null, selection: Rect | undefined) => {
      const map = { ...defaultViewState().map, highlight, selection };
      dropPassedHighlight(map, memory);
      assert.deepStrictEqual(map.selection, selection);
      return map.highlight;
    };
    const twenty = one(4, 1), corner = { x: 0, y: 0, w: 2, h: 2 };
    assert.deepStrictEqual([one(3, 5), { x: 0, y: 0, w: 128, h: 32 }, undefined].map(selection => kept(twenty, selection)), [twenty, twenty, twenty]);
    assert.deepStrictEqual([kept(twenty, one(4, 5)), kept(twenty, one(3, 6)), kept(null, one(3, 5))], [null, null, null]);
    // A cell of 0 holds nothing and is not marked, also where the block has sprite 0.
    assert.equal(kept(corner, one(0, 0)), null);
  });
});

describe('a rectangle of sprites or cells', () => {
  it('holds the cells from its top left to its last column and row, and none past them', () => {
    const rect = { x: 2, y: 1, w: 3, h: 2 };
    for (const cell of [{ x: 2, y: 1 }, { x: 4, y: 1 }, { x: 2, y: 2 }, { x: 4, y: 2 }]) assert.ok(rectHolds(rect, cell), `${cell.x}, ${cell.y}`);
    for (const cell of [{ x: 1, y: 1 }, { x: 5, y: 1 }, { x: 2, y: 0 }, { x: 2, y: 3 }]) assert.ok(!rectHolds(rect, cell), `${cell.x}, ${cell.y}`);
  });
});

describe('selections the cart no longer has', () => {
  // designCart has three songs.
  const after = (uses: PartUses, change: (state: ViewState) => void, cart: Cart = designCart(), expanded: SheetPanel[] = ['palette'], text?: TextShown) => {
    const state = stateWith(change);
    dropStaleSelections(state, analyzeCart(cart, uses), uses, expanded, text);
    return state;
  };

  // A font is selected while the text that the cart shows has it, as after Remove Font it no longer does.
  it('drops a selected font that the text of the cart does not show', () => {
    const font = (code: number) => ({ code, name: `font-${code}.bdf`, size: 12, only: false, missing: [] });
    const fonts = (...codes: number[]): TextShown => ({ fonts: codes.map(font), canAdd: true, texts: [] });
    const selected = (text: TextShown | undefined) => after(ALL_SPRITES, s => { s.text.font = 3; }, designCart(), ['palette'], text).text;
    assert.deepStrictEqual([selected(fonts(1, 3)), selected(fonts(1, 2)), selected(fonts()), selected(undefined)], [{ font: 3 }, {}, {}, {}]);
  });

  it('drops a song past the last song of the cart, and keeps the songs and patterns it has', () => {
    const music = (selection: ViewState['music']['selection']) => after(ALL_SPRITES, s => { s.music.selection = selection; }).music.selection;
    assert.deepStrictEqual([music({ kind: 'song', song: 2 }), music({ kind: 'song', song: 3 }), music({ kind: 'pattern', pattern: 63 })],
      [{ kind: 'song', song: 2 }, undefined, { kind: 'pattern', pattern: 63 }]);
    assert.deepStrictEqual([music({ kind: 'songs', songs: [0, 2] }), music({ kind: 'songs', songs: [1, 3] })], [{ kind: 'songs', songs: [0, 2] }, undefined]);
  });

  // Under SPLIT map rows 0–47 are map, rows 48–59 sprites and rows 60–63 other data.
  it('drops a map selection that holds a row that is not map', () => {
    const map = (uses: PartUses, selection: Rect) => after(uses, s => { s.map.selection = selection; }).map.selection;
    assert.deepStrictEqual([map(SPLIT, { x: 0, y: 45, w: 4, h: 6 }), map(SPLIT, one(10, 50)), map(SPLIT, { x: 3, y: 40, w: 2, h: 8 })],
      [undefined, undefined, { x: 3, y: 40, w: 2, h: 8 }]);
    assert.deepStrictEqual([map(ALL_SPRITES, { x: 0, y: 31, w: 1, h: 2 }), map(ALL_SPRITES, one(0, 32)), map(ALL_SPRITES, one(127, 31))],
      [undefined, undefined, one(127, 31)]);
    assert.deepStrictEqual([map(ALL_MAP, { x: 0, y: 60, w: 2, h: 4 }), map(ALL_MAP, one(0, 63))], [{ x: 0, y: 60, w: 2, h: 4 }, one(0, 63)]);
  });

  // Under SPLIT rows 8–11 of the sheet are map, rows 12–14 sprites and row 15 other data.
  it('drops a sprite selection and a highlight that hold a row whose part is not sprites', () => {
    const sprites = (uses: PartUses, selection: Rect) => after(uses, s => { s.sprites.selection = selection; }).sprites.selection;
    const highlight = (uses: PartUses, block: Rect) => after(uses, s => { s.map.highlight = block; }).map.highlight;
    assert.deepStrictEqual([sprites(SPLIT, one(5, 9)), sprites(SPLIT, { x: 0, y: 7, w: 2, h: 3 }), sprites(SPLIT, { x: 3, y: 12, w: 2, h: 3 })],
      [undefined, undefined, { x: 3, y: 12, w: 2, h: 3 }]);
    assert.deepStrictEqual([highlight(SPLIT, one(6, 9)), highlight(SPLIT, one(8, 12))], [null, one(8, 12)]);
    assert.deepStrictEqual([sprites(ALL_MAP, { x: 0, y: 6, w: 2, h: 2 }), sprites(ALL_MAP, { x: 0, y: 7, w: 1, h: 2 }), sprites(ALL_MAP, one(3, 8))],
      [{ x: 0, y: 6, w: 2, h: 2 }, undefined, undefined]);
    assert.deepStrictEqual([sprites(ALL_SPRITES, one(3, 8)), sprites(ALL_SPRITES, { x: 0, y: 7, w: 1, h: 2 })], [one(3, 8), { x: 0, y: 7, w: 1, h: 2 }]);
    assert.deepStrictEqual([highlight(ALL_MAP, one(15, 7)), highlight(ALL_MAP, one(0, 8)), highlight(ALL_MAP, { x: 0, y: 7, w: 2, h: 2 })], [one(15, 7), null, null]);
    assert.deepStrictEqual([highlight(ALL_SPRITES, one(8, 12)), highlight(ALL_SPRITES, { x: 0, y: 7, w: 2, h: 2 })], [one(8, 12), { x: 0, y: 7, w: 2, h: 2 }]);
  });

  // Under all sprites map row 40 is not map and row 20 is.
  it('keeps a song while the music cannot be read, and checks a map selection by the uses alone while the map cannot be read', () => {
    const unreadable: Unreadable[] = [{ section: 'map', line: 40, reason: 'length' }, { section: 'music', line: 50, reason: 'character' }];
    const state = (cell: Rect) => after(ALL_SPRITES, s => { s.music.selection = { kind: 'song', song: 7 }; s.map.selection = cell; }, { ...designCart(), unreadable });
    const dimmed = state(one(0, 40));
    assert.deepStrictEqual([dimmed.music.selection, dimmed.map.selection], [{ kind: 'song', song: 7 }, undefined]);
    assert.deepStrictEqual(state(one(0, 20)).map.selection, one(0, 20));
  });

  it('drops the selected cell of a panel that is not expanded', () => {
    const selected = (s: ViewState) => {
      s.sprites.selection = one(3, 0);
      s.sprites.entry = 11;
      s.sprites.latest = 'entry';
    };
    const sprites = (expanded: SheetPanel[]) => after(ALL_SPRITES, selected, designCart(), expanded).sprites;
    assert.deepStrictEqual(sprites([]), { ...defaultViewState().sprites, selection: one(3, 0), latest: 'sprites' });
    assert.deepStrictEqual(sprites(['palette']), { ...defaultViewState().sprites, selection: one(3, 0), entry: 11, latest: 'entry' });
    // With the image the latest, the cell goes and the image stays the latest, so that the bar keeps showing it.
    const image = after(ALL_SPRITES, s => { selected(s); s.sprites.latest = 'image'; }, designCart(), ['image']).sprites;
    assert.deepStrictEqual(image, { ...defaultViewState().sprites, selection: one(3, 0), latest: 'image' });
  });

  it('drops the selection of the image when its panel is not expanded', () => {
    const tile = { x: 16, y: 0, w: 2, h: 2 };
    const selected = (s: ViewState) => {
      s.image.selection = tile;
      s.sprites.latest = 'image';
    };
    const kept = (expanded: SheetPanel[]) => {
      const { image, sprites } = after(ALL_SPRITES, selected, designCart(), expanded);
      return [image.selection, sprites.latest];
    };
    assert.deepStrictEqual([kept(['palette']), kept([])], [[undefined, 'sprites'], [undefined, 'sprites']]);
    assert.deepStrictEqual([kept(['palette', 'image']), kept(['image'])], [[tile, 'image'], [tile, 'image']]);
    // The image shown with nothing selected in it is no longer the latest either once its panel collapses.
    const latest = (expanded: SheetPanel[]) => after(ALL_SPRITES, s => { s.sprites.latest = 'image'; }, designCart(), expanded).sprites.latest;
    assert.deepStrictEqual([latest(['palette']), latest([]), latest(['image'])], ['sprites', 'sprites', 'image']);
  });
});

describe('a selection of sprites or cells, moved and grown by the arrows', () => {
  const sheet = { columns: 16, top: 0, bottom: 16 }, upper = { columns: 16, top: 0, bottom: 8 }, lower = { columns: 16, top: 12, bottom: 15 };
  const corners = (ax: number, ay: number, ex: number, ey: number) => ({ anchor: { x: ax, y: ay }, end: { x: ex, y: ey } });

  it('spans the anchor and the end in either order, and takes the top left of a rectangle as its anchor', () => {
    assert.deepStrictEqual(cornersRect(corners(5, 3, 2, 1)), { x: 2, y: 1, w: 4, h: 3 });
    assert.deepStrictEqual(cornersRect(corners(2, 1, 5, 3)), { x: 2, y: 1, w: 4, h: 3 });
    assert.deepStrictEqual(cornersRect(corners(7, 7, 7, 7)), one(7, 7));
    assert.deepStrictEqual(rectCorners({ x: 2, y: 1, w: 4, h: 3 }), corners(2, 1, 5, 3));
  });

  it('keeps a cell inside its bound', () => {
    assert.deepStrictEqual([clampCell({ x: -1, y: 20 }, upper), clampCell({ x: 16, y: -2 }, sheet), clampCell({ x: 4, y: 5 }, sheet)],
      [{ x: 0, y: 7 }, { x: 15, y: 0 }, { x: 4, y: 5 }]);
    assert.deepStrictEqual([clampCell({ x: 6, y: 9 }, lower), clampCell({ x: 6, y: 15 }, lower)], [{ x: 6, y: 12 }, { x: 6, y: 14 }]);
  });

  it('moves a selection at its size as far as the bound lets it, with the anchor at the same corner', () => {
    assert.deepStrictEqual(moveSelection(corners(3, 0, 3, 0), { x: 1, y: 0 }, sheet), corners(4, 0, 4, 0));
    assert.deepStrictEqual(moveSelection(corners(5, 5, 3, 4), { x: -1, y: 0 }, sheet), corners(4, 5, 2, 4));
    assert.deepStrictEqual(moveSelection(corners(14, 0, 15, 1), { x: 1, y: 0 }, sheet), corners(14, 0, 15, 1));
    assert.deepStrictEqual(moveSelection(corners(0, 0, 1, 1), { x: 0, y: -1 }, sheet), corners(0, 0, 1, 1));
    assert.deepStrictEqual(moveSelection(corners(2, 7, 3, 7), { x: 0, y: 1 }, upper), corners(2, 7, 3, 7));
    assert.deepStrictEqual(moveSelection(corners(2, 7, 3, 7), { x: 0, y: 1 }, sheet), corners(2, 8, 3, 8));
    assert.deepStrictEqual(moveSelection(corners(3, 12, 4, 14), { x: 0, y: -1 }, lower), corners(3, 12, 4, 14));
  });

  it('grows or shrinks a selection from its anchor, inside the bound', () => {
    assert.deepStrictEqual(growSelection(corners(4, 1, 4, 1), { x: 1, y: 0 }, sheet), corners(4, 1, 5, 1));
    assert.deepStrictEqual(growSelection(corners(5, 5, 6, 5), { x: -1, y: 0 }, sheet), corners(5, 5, 5, 5));
    assert.deepStrictEqual(growSelection(corners(5, 5, 5, 5), { x: -1, y: 0 }, sheet), corners(5, 5, 4, 5));
    assert.deepStrictEqual(cornersRect(corners(5, 5, 4, 5)), { x: 4, y: 5, w: 2, h: 1 });
    assert.deepStrictEqual(growSelection(corners(0, 6, 0, 7), { x: 0, y: 1 }, upper), corners(0, 6, 0, 7));
    assert.deepStrictEqual(growSelection(corners(15, 0, 15, 0), { x: 1, y: 0 }, sheet), corners(15, 0, 15, 0));
    assert.deepStrictEqual(growSelection(corners(3, 12, 3, 13), { x: 0, y: 1 }, lower), corners(3, 12, 3, 14));
    assert.deepStrictEqual(growSelection(corners(3, 12, 3, 14), { x: 0, y: 1 }, lower), corners(3, 12, 3, 14));
  });

  it('keeps the corners of the last selection while it is still the selection, and else anchors the selection at its top left', () => {
    const dragged = corners(5, 6, 3, 4);
    assert.deepStrictEqual(selectionCorners(dragged, { x: 3, y: 4, w: 3, h: 3 }), dragged);
    assert.deepStrictEqual(selectionCorners(dragged, { x: 3, y: 4, w: 2, h: 3 }), corners(3, 4, 4, 6));
    assert.deepStrictEqual(selectionCorners(undefined, { x: 3, y: 4, w: 2, h: 3 }), corners(3, 4, 4, 6));
  });

  // Under SPLIT rows 8–11 of the sheet are map, rows 12–14 sprites and row 15 other data.
  it('gives the run of rows that a selection of sprites lives in', () => {
    assert.deepStrictEqual([spriteRun(SPLIT, 3), spriteRun(SPLIT, 13)], [upper, lower]);
    assert.deepStrictEqual([spriteRun(SPLIT, 9), spriteRun(SPLIT, 15), spriteRun(SPLIT)], [upper, upper, upper]);
    for (let row = 0; row < 16; row++) assert.deepStrictEqual([spriteRun(ALL_SPRITES, row), spriteRun(ALL_MAP, row)], [sheet, upper], `row ${row}`);
    assert.deepStrictEqual([spriteRun(ALL_SPRITES), spriteRun(ALL_MAP)], [sheet, upper]);
  });

  // Under SPLIT map rows 0–47 are map and rows 48–63 are not. Where part 1 alone is map, rows 0–31 and 36–39 are.
  it('gives the run of rows that a selection of cells lives in', () => {
    const first = { columns: 128, top: 0, bottom: 48 }, map = { columns: 128, top: 0, bottom: 64 }, own = { columns: 128, top: 0, bottom: 32 };
    assert.deepStrictEqual([mapRun(SPLIT, 10), mapRun(SPLIT, 40)], [first, first]);
    assert.deepStrictEqual([mapRun(SPLIT, 50), mapRun(SPLIT)], [first, first]);
    const part1 = withUse(ALL_SPRITES, [1], 'map');
    assert.deepStrictEqual([mapRun(part1, 37), mapRun(part1, 10)], [{ columns: 128, top: 36, bottom: 40 }, own]);
    assert.deepStrictEqual([mapRun(part1, 33), mapRun(part1)], [own, own]);
    for (let row = 0; row < 64; row++) assert.deepStrictEqual([mapRun(ALL_MAP, row), mapRun(ALL_SPRITES, row)], [map, own], `row ${row}`);
  });

  // Sprite 96 is column 0 of row 6, and sprite 200 column 8 of row 12. A block whose first rows are dimmed keeps the rows
  // in the run of its first row that has one, and a block of dimmed rows alone selects nothing.
  it('a selection that a result gives stays in the run of its first row', () => {
    assert.deepStrictEqual([blockInRun({ x: 0, y: 6, w: 1, h: 3 }, SPLIT), blockInRun({ x: 8, y: 12, w: 1, h: 3 }, SPLIT)],
      [{ x: 0, y: 6, w: 1, h: 2 }, { x: 8, y: 12, w: 1, h: 3 }]);
    assert.deepStrictEqual([blockInRun({ x: 8, y: 10, w: 2, h: 3 }, SPLIT), blockInRun({ x: 2, y: 8, w: 1, h: 2 }, SPLIT)], [{ x: 8, y: 12, w: 2, h: 1 }, undefined]);
    assert.deepStrictEqual(blockInRun({ x: 0, y: 6, w: 1, h: 3 }, ALL_SPRITES), { x: 0, y: 6, w: 1, h: 3 });
  });
});

describe('the scope of the options of the shared memory', () => {
  const all = [0, 1, 2, 3, 4, 5, 6, 7];

  // A drag from sprite 130 to sprite 150 selects columns 2–6 of rows 8–9 of the sheet. Part k is row 8 + k of the sheet
  // and map rows 32 + 4k to 35 + 4k. Under SPLIT parts 0–3 are map, 4–6 sprites and 7 other data. A part clicked wins
  // over a selection, which a right-click on a dimmed row clears.
  it('gives the parts that the options of the shared memory act on', () => {
    const sprites = (selection?: Rect) => settingScope('sprites', selection, undefined, ALL_SPRITES);
    const map = (selection?: Rect) => settingScope('map', selection, undefined, ALL_MAP);
    assert.deepStrictEqual([sprites({ x: 2, y: 8, w: 5, h: 2 }), sprites({ x: 0, y: 6, w: 3, h: 4 })], [[0, 1], [0, 1]]);
    assert.deepStrictEqual([map({ x: 10, y: 49, w: 6, h: 14 }), map({ x: 0, y: 30, w: 128, h: 4 })], [[4, 5, 6, 7], [0]]);
    assert.deepStrictEqual([sprites({ x: 0, y: 0, w: 16, h: 8 }), sprites(), map({ x: 0, y: 0, w: 128, h: 32 }), map()], [all, all, all, all]);
    const selections = [['sprites', { x: 0, y: 12, w: 2, h: 3 }], ['sprites', undefined], ['map', { x: 5, y: 30, w: 1, h: 1 }], ['map', undefined]] as const;
    for (const [tab, selection] of selections) {
      assert.deepStrictEqual([1, 5, 7].map(clicked => settingScope(tab, selection, clicked, SPLIT)), [[0, 1, 2, 3], [4, 5, 6], [7]], `${tab} ${JSON.stringify(selection)}`);
    }
  });
});

describe('the counts of the tabs', () => {
  const counts = (cart: Cart, uses: PartUses) => tabCounts(cart.memory, analyzeCart(cart, uses), uses);

  it('counts the sprites with a pixel or a flag, the sfx that are not empty and the songs', () => {
    // designCart draws sprites 3, 18, 32, 33, 48 and 49; sprite 5 gets a flag and no pixel.
    const cart = designCart();
    cart.memory[FLAGS + 5] = 0x10;
    assert.deepStrictEqual(counts(cart, ALL_SPRITES), { sprites: 7, sfx: 9, music: 3 });
  });

  // Under SPLIT sprite 130 lies in a part used as map and sprite 250 in one used for other data.
  it('counts only the places for sprites', () => {
    assert.equal(counts({ ...designCart(), memory: others(5, 130, 200, 250) }, SPLIT).sprites, 2);
    const cart = designCart();
    cart.memory[SHARED + 8] = 0x70;
    cart.memory[FLAGS + 200] = 1;
    assert.deepStrictEqual([counts(cart, ALL_SPRITES).sprites, counts(cart, ALL_MAP).sprites], [8, 6]);
  });

  it('gives no count for a section that cannot be read', () => {
    const unreadable = (section: DataSection): Cart => ({ ...designCart(), unreadable: [{ section, line: 3, reason: 'length' }] });
    assert.deepStrictEqual(counts(unreadable('gff'), ALL_SPRITES), { sprites: undefined, sfx: 9, music: 3 });
    assert.deepStrictEqual(counts(unreadable('sfx'), ALL_SPRITES), { sprites: 6, sfx: undefined, music: undefined });
  });
});
