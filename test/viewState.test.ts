import * as assert from 'assert';
import { Cart, DataSection, SharedRegion, Unreadable } from '../src/cart/cart';
import { FLAGS, SHARED } from '../src/cart/memory';
import { analyzeCart } from '../src/analysis/usage';
import type { InfoTarget } from '../src/view/describe';
import type { Rect, RevealTarget } from '../src/view/protocol';
import {
  clampCell, clickSfx, cornersRect, defaultViewState, dropStaleSelections, growSelection, moveSelection, openTarget, parseViewState, rectCorners,
  rectHolds, selectedSfx, selectedSongs, selectionCorners, selectSfx, spriteBound, tabCounts, toggleSong, ViewState,
} from '../src/view/viewState';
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
      sprites: { zoom: 16, grid: false, selection: { x: 0, y: 2, w: 2, h: 2 }, scroll: { x: 40.5, y: 3 } },
      map: { zoom: 0.5, grid: true, selection: { x: 16, y: 4, w: 12, h: 6 }, highlight: { x: 2, y: 0, w: 2, h: 2 }, scroll: { x: 10.5, y: 2 } },
      sfx: { filter: 'instrument', selection: 9 },
      music: { selection: { kind: 'song', song: 1 } },
      label: { zoom: 1, scroll: { x: 6, y: 20.5 } },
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
      dropStaleSelections(state, analyzeCart(designCart(), 'undecided'), 'undecided');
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
    const { songs } = analyzeCart(designCart(), 'undecided').sound!;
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
    assert.deepStrictEqual(opened({ tab: 'map', highlight: one(2, 1) }), after(s => { s.tab = 'map'; s.map.highlight = one(2, 1); }));
    assert.deepStrictEqual(opened({ tab: 'map', highlight: { x: 0, y: 2, w: 2, h: 2 } }), after(s => { s.tab = 'map'; s.map.highlight = { x: 0, y: 2, w: 2, h: 2 }; }));
    assert.deepStrictEqual(opened({ tab: 'sfx', sfx: 6 }), after(s => { s.tab = 'sfx'; s.sfx.selection = 6; }));
    assert.deepStrictEqual(opened({ tab: 'music', selection: { kind: 'song', song: 1 } }), after(s => { s.tab = 'music'; s.music.selection = { kind: 'song', song: 1 }; }));
    assert.deepStrictEqual(opened({ tab: 'music', selection: { kind: 'pattern', pattern: 4 } }),
      after(s => { s.tab = 'music'; s.music.selection = { kind: 'pattern', pattern: 4 }; }));
  });

  it('selects the block of a run of sprites from its first sprite, one row high where the run gives no height', () => {
    assert.deepStrictEqual(opened({ tab: 'sprites', sprite: 19, w: 2, h: 2 }), after(s => { s.tab = 'sprites'; s.sprites.selection = { x: 3, y: 1, w: 2, h: 2 }; }));
    assert.deepStrictEqual(opened({ tab: 'sprites', sprite: 126, w: 2 }), after(s => { s.tab = 'sprites'; s.sprites.selection = { x: 14, y: 7, w: 2, h: 1 }; }));
  });

  it('selects a region of the map and leaves its highlight', () => {
    const region = { x: 100, y: 20, w: 28, h: 12 };
    const highlighted = (state: ViewState) => { state.map.highlight = one(3, 0); };
    const state = after(highlighted);
    openTarget(state, { tab: 'map', region });
    assert.deepStrictEqual(state, after(s => { highlighted(s); s.tab = 'map'; s.map.selection = { x: 100, y: 20, w: 28, h: 12 }; }));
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
  const after = (shared: SharedRegion, change: (state: ViewState) => void, cart: Cart = designCart()) => {
    const state = stateWith(change);
    dropStaleSelections(state, analyzeCart(cart, shared), shared);
    return state;
  };

  it('drops a song past the last song of the cart, and keeps the songs and patterns it has', () => {
    const music = (selection: ViewState['music']['selection']) => after('undecided', s => { s.music.selection = selection; }).music.selection;
    assert.deepStrictEqual([music({ kind: 'song', song: 2 }), music({ kind: 'song', song: 3 }), music({ kind: 'pattern', pattern: 63 })],
      [{ kind: 'song', song: 2 }, undefined, { kind: 'pattern', pattern: 63 }]);
    assert.deepStrictEqual([music({ kind: 'songs', songs: [0, 2] }), music({ kind: 'songs', songs: [1, 3] })], [{ kind: 'songs', songs: [0, 2] }, undefined]);
  });

  it('drops a map selection that reaches past the last row of the map, 31, or 63 while the shared region is the map', () => {
    const map = (shared: SharedRegion, selection: Rect) => after(shared, s => { s.map.selection = selection; }).map.selection;
    assert.deepStrictEqual([map('undecided', { x: 0, y: 30, w: 4, h: 2 }), map('sprites', one(127, 31))], [{ x: 0, y: 30, w: 4, h: 2 }, one(127, 31)]);
    assert.deepStrictEqual([map('undecided', { x: 0, y: 31, w: 1, h: 2 }), map('sprites', one(0, 32))], [undefined, undefined]);
    assert.deepStrictEqual([map('map', { x: 0, y: 31, w: 1, h: 2 }), map('map', one(0, 63))], [{ x: 0, y: 31, w: 1, h: 2 }, one(0, 63)]);
  });

  it('drops a sprite selection and a highlight that reach rows 8–15 of the sheet while the shared region is the map', () => {
    const sprites = (shared: SharedRegion, selection: Rect) => after(shared, s => { s.sprites.selection = selection; }).sprites.selection;
    const highlight = (shared: SharedRegion, block: Rect) => after(shared, s => { s.map.highlight = block; }).map.highlight;
    assert.deepStrictEqual([sprites('map', { x: 0, y: 6, w: 2, h: 2 }), sprites('map', { x: 0, y: 7, w: 1, h: 2 }), sprites('map', one(3, 8))],
      [{ x: 0, y: 6, w: 2, h: 2 }, undefined, undefined]);
    assert.deepStrictEqual([sprites('undecided', one(3, 8)), sprites('sprites', { x: 0, y: 7, w: 1, h: 2 })], [one(3, 8), { x: 0, y: 7, w: 1, h: 2 }]);
    assert.deepStrictEqual([highlight('map', one(15, 7)), highlight('map', one(0, 8)), highlight('map', { x: 0, y: 7, w: 2, h: 2 })], [one(15, 7), null, null]);
    assert.deepStrictEqual([highlight('undecided', one(8, 12)), highlight('sprites', { x: 0, y: 7, w: 2, h: 2 })], [one(8, 12), { x: 0, y: 7, w: 2, h: 2 }]);
  });

  it('keeps the song and the map selection while their section cannot be read, since there is nothing to check them against', () => {
    const unreadable: Unreadable[] = [{ section: 'map', line: 40, reason: 'length' }, { section: 'music', line: 50, reason: 'character' }];
    const state = after('undecided', s => { s.music.selection = { kind: 'song', song: 7 }; s.map.selection = one(0, 40); }, { ...designCart(), unreadable });
    assert.deepStrictEqual([state.music.selection, state.map.selection], [{ kind: 'song', song: 7 }, one(0, 40)]);
  });
});

describe('a selection of sprites or cells, moved and grown by the arrows', () => {
  const sheet = { columns: 16, rows: 16 }, mapShared = { columns: 16, rows: 8 };
  const corners = (ax: number, ay: number, ex: number, ey: number) => ({ anchor: { x: ax, y: ay }, end: { x: ex, y: ey } });

  it('spans the anchor and the end in either order, and takes the top left of a rectangle as its anchor', () => {
    assert.deepStrictEqual(cornersRect(corners(5, 3, 2, 1)), { x: 2, y: 1, w: 4, h: 3 });
    assert.deepStrictEqual(cornersRect(corners(2, 1, 5, 3)), { x: 2, y: 1, w: 4, h: 3 });
    assert.deepStrictEqual(cornersRect(corners(7, 7, 7, 7)), one(7, 7));
    assert.deepStrictEqual(rectCorners({ x: 2, y: 1, w: 4, h: 3 }), corners(2, 1, 5, 3));
  });

  it('keeps a cell inside its bound', () => {
    assert.deepStrictEqual([clampCell({ x: -1, y: 20 }, mapShared), clampCell({ x: 16, y: -2 }, sheet), clampCell({ x: 4, y: 5 }, sheet)],
      [{ x: 0, y: 7 }, { x: 15, y: 0 }, { x: 4, y: 5 }]);
  });

  it('moves a selection at its size as far as the bound lets it, with the anchor at the same corner', () => {
    assert.deepStrictEqual(moveSelection(corners(3, 0, 3, 0), { x: 1, y: 0 }, sheet), corners(4, 0, 4, 0));
    assert.deepStrictEqual(moveSelection(corners(5, 5, 3, 4), { x: -1, y: 0 }, sheet), corners(4, 5, 2, 4));
    assert.deepStrictEqual(moveSelection(corners(14, 0, 15, 1), { x: 1, y: 0 }, sheet), corners(14, 0, 15, 1));
    assert.deepStrictEqual(moveSelection(corners(0, 0, 1, 1), { x: 0, y: -1 }, sheet), corners(0, 0, 1, 1));
    assert.deepStrictEqual(moveSelection(corners(2, 7, 3, 7), { x: 0, y: 1 }, mapShared), corners(2, 7, 3, 7));
    assert.deepStrictEqual(moveSelection(corners(2, 7, 3, 7), { x: 0, y: 1 }, sheet), corners(2, 8, 3, 8));
  });

  it('grows or shrinks a selection from its anchor, inside the bound', () => {
    assert.deepStrictEqual(growSelection(corners(4, 1, 4, 1), { x: 1, y: 0 }, sheet), corners(4, 1, 5, 1));
    assert.deepStrictEqual(growSelection(corners(5, 5, 6, 5), { x: -1, y: 0 }, sheet), corners(5, 5, 5, 5));
    assert.deepStrictEqual(growSelection(corners(5, 5, 5, 5), { x: -1, y: 0 }, sheet), corners(5, 5, 4, 5));
    assert.deepStrictEqual(cornersRect(corners(5, 5, 4, 5)), { x: 4, y: 5, w: 2, h: 1 });
    assert.deepStrictEqual(growSelection(corners(0, 6, 0, 7), { x: 0, y: 1 }, mapShared), corners(0, 6, 0, 7));
    assert.deepStrictEqual(growSelection(corners(15, 0, 15, 0), { x: 1, y: 0 }, sheet), corners(15, 0, 15, 0));
  });

  it('keeps the corners of the last selection while it is still the selection, and else anchors the selection at its top left', () => {
    const dragged = corners(5, 6, 3, 4);
    assert.deepStrictEqual(selectionCorners(dragged, { x: 3, y: 4, w: 3, h: 3 }), dragged);
    assert.deepStrictEqual(selectionCorners(dragged, { x: 3, y: 4, w: 2, h: 3 }), corners(3, 4, 4, 6));
    assert.deepStrictEqual(selectionCorners(undefined, { x: 3, y: 4, w: 2, h: 3 }), corners(3, 4, 4, 6));
  });

  it('bounds a selection of sprites to rows 0–7 while the shared region is the map', () => {
    assert.deepStrictEqual([spriteBound('undecided'), spriteBound('sprites'), spriteBound('map')], [sheet, sheet, mapShared]);
  });
});

describe('the counts of the tabs', () => {
  const counts = (cart: Cart, shared: SharedRegion) => tabCounts(cart.memory, analyzeCart(cart, shared), shared);

  it('counts the sprites with a pixel or a flag, the sfx that are not empty and the songs', () => {
    // designCart draws sprites 3, 18, 32, 33, 48 and 49; sprite 5 gets a flag and no pixel.
    const cart = designCart();
    cart.memory[FLAGS + 5] = 0x10;
    assert.deepStrictEqual(counts(cart, 'undecided'), { sprites: 7, sfx: 9, music: 3 });
  });

  it('leaves out sprites 128–255 while the shared region is the map, since they are map data there', () => {
    const cart = designCart();
    cart.memory[SHARED + 8] = 0x70;
    cart.memory[FLAGS + 200] = 1;
    assert.deepStrictEqual([counts(cart, 'undecided').sprites, counts(cart, 'sprites').sprites, counts(cart, 'map').sprites], [8, 8, 6]);
  });

  it('gives no count for a section that cannot be read', () => {
    const unreadable = (section: DataSection): Cart => ({ ...designCart(), unreadable: [{ section, line: 3, reason: 'length' }] });
    assert.deepStrictEqual(counts(unreadable('gff'), 'undecided'), { sprites: undefined, sfx: 9, music: 3 });
    assert.deepStrictEqual(counts(unreadable('sfx'), 'undecided'), { sprites: 6, sfx: undefined, music: undefined });
  });
});
