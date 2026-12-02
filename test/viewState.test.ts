import * as assert from 'assert';
import { defaultViewState, parseViewState, ViewState } from '../src/view/viewState';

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
      sprites: { zoom: 16, grid: false, selection: { x: 0, y: 2, w: 2, h: 2 } },
      map: { zoom: 0.5, grid: true, selection: { x: 16, y: 4, w: 12, h: 6 }, highlight: 3, scroll: { x: 10.5, y: 2 } },
      sfx: { filter: 'instrument', selection: 9 },
      music: { selection: { kind: 'song', song: 1 } },
      label: { zoom: 1 },
    };
    assert.deepStrictEqual(parseViewState(JSON.parse(JSON.stringify(valid))), valid);
    const damaged = {
      tab: 'map', flag: 8, sprites: { zoom: 99, grid: 'yes' }, map: { zoom: 5, grid: 1, highlight: 256, scroll: { x: -3, y: 2 } },
      sfx: { filter: 'x', selection: '9' }, music: 'song', label: { zoom: 2.5 },
    };
    const defaults = defaultViewState();
    assert.deepStrictEqual(parseViewState(damaged), { ...defaults, tab: 'map', map: { ...defaults.map, scroll: { x: 0, y: 2 } } });
    assert.deepStrictEqual(parseViewState({ tab: 'code', flag: 1.5, sprites: { zoom: 0 }, map: { zoom: '2' }, label: { zoom: 17 } }), defaults);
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
