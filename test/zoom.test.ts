import * as assert from 'assert';
import type { SheetPanel } from '../src/view/protocol';
import { fitZoom, imageBody, MAP_LEVELS, mapFitLevel, MAX_ZOOM, mostZoom, nearestLevel, sheetLayout, stackLayout, zoomPercent } from '../src/view/zoom';

describe('zoom levels', () => {
  it('fits the largest whole number of device pixels per PICO-8 pixel, and 1 when even 1 does not fit', () => {
    const sheet = { width: 128, height: 128 };
    assert.equal(fitZoom({ width: 600, height: 560 }, sheet, 1), 4);
    assert.equal(fitZoom({ width: 600, height: 560 }, sheet, 1.5), 6);
    assert.equal(fitZoom({ width: 100, height: 100 }, sheet, 1), 1);
  });

  it('fits at most 16 device pixels per PICO-8 pixel, the most that Zoom in reaches and a saved zoom keeps', () => {
    // A 2560 × 1440 CSS px content at dpr 2 would fit 22.
    assert.equal(MAX_ZOOM, 16);
    assert.equal(fitZoom({ width: 2560, height: 1440 }, { width: 128, height: 128 }, 2), 16);
    assert.equal(fitZoom({ width: 2560, height: 1440 }, { width: 160, height: 205 }, 2), 14);
  });

  // The picture of an image shows on one canvas, whose longer side keeps to 2048 device pixels past 128 pixels (m5 image
  // Call 8).
  it('gives a large picture fewer zooms', () => {
    const sizes: [number, number][] = [[64, 48], [128, 128], [129, 10], [256, 192], [1024, 768], [2048, 16], [4096, 4096]];
    assert.deepEqual(sizes.map(([width, height]) => mostZoom({ width, height })), [16, 16, 15, 8, 2, 1, 1]);
  });

  it('fits a picture at no more than its most', () => {
    const area = { width: 368, height: 460 }, picture = { width: 64, height: 48 };
    assert.equal(fitZoom(area, picture, 1), 5);
    assert.equal(fitZoom(area, picture, 1, 3), 3);
  });

  it('fits the 64 rows of the map at the largest level whose width and height fit, and at 0.5 when none does', () => {
    assert.equal(mapFitLevel({ width: 2100, height: 600 }, 1), 1);
    assert.equal(mapFitLevel({ width: 2100, height: 1100 }, 1), 2);
    assert.equal(mapFitLevel({ width: 1250, height: 650 }, 1), 1);
    assert.equal(mapFitLevel({ width: 610, height: 700 }, 1), 0.5);
    assert.equal(mapFitLevel({ width: 300, height: 100 }, 1), 0.5);
  });

  it('shows a zoom in percent of CSS pixels, and picks the nearest level, the lower one of two as near', () => {
    assert.equal(zoomPercent(6, 1.5), '400%');
    assert.equal(nearestLevel(MAP_LEVELS, 3), 3);
    assert.equal(nearestLevel(MAP_LEVELS, 20), 8);
    assert.equal(nearestLevel(MAP_LEVELS, 2.5), 2);
  });
});

// The panes are the content of windows of 1280 × 800, 880 × 1300, 380 × 1460 and 360 × 400, which the header and the
// info bar leave 154 px lower, and panes at the edge of the room that zoom 1 needs; the panels take 22 px, a header row,
// and 196 px, a header row with the body of Palette under it, as Palette took them while it stood alone. The padding is
// that of the sheet's box.
describe('the sheet in the room the panels leave', () => {
  const padding = { width: 64, height: 44 };

  it('gives the sheet the largest whole zoom that fits the room the panels leave', () => {
    assert.deepEqual(sheetLayout({ width: 1280, height: 646 }, 22, padding, 'fit', 1), { shows: true, zoom: 4, height: 556 });
    assert.deepEqual(sheetLayout({ width: 1280, height: 646 }, 196, padding, 'fit', 1), { shows: true, zoom: 3, height: 428 });
    assert.deepEqual(sheetLayout({ width: 880, height: 1146 }, 22, padding, 'fit', 1.5), { shows: true, zoom: 9, height: 812 });
    assert.equal(sheetLayout({ width: 380, height: 1306 }, 22, padding, 'fit', 1).zoom, 2);
    assert.equal(sheetLayout({ width: 380, height: 1306 }, 196, padding, 'fit', 1).zoom, 2);
  });

  it('shows no sheet where zoom 1 does not fit', () => {
    assert.equal(sheetLayout({ width: 360, height: 246 }, 196, padding, 'fit', 1).shows, false);
    assert.deepEqual(sheetLayout({ width: 360, height: 246 }, 22, padding, 'fit', 1), { shows: true, zoom: 1, height: 172 });
    assert.equal(sheetLayout({ width: 360, height: 194 }, 22, padding, 'fit', 1).shows, true);
    assert.equal(sheetLayout({ width: 360, height: 193 }, 22, padding, 'fit', 1).shows, false);
    for (const height of [246, 646, 1306]) assert.equal(sheetLayout({ width: 191, height }, 22, padding, 'fit', 1).shows, false);
  });

  it('a zoom past Fit takes the room and no more', () => {
    for (const dpr of [1, 1.5]) assert.deepEqual(sheetLayout({ width: 360, height: 246 }, 22, padding, 8, dpr), { shows: true, zoom: 8, height: 224 });
  });
});

// The panes of windows of 380 × 1000, 380 × 820 or 760 × 820, and 360 × 400, which the header and the info bar leave
// 154 px lower, and panes at the edge of the room that two bodies need: the two header rows, the row of the sheet and
// what each body keeps, 174 for Palette, and for the image its line of 24 or, with an image, max(170, 30 % of the pane
// less 30) for the picture and the 107 of the rows over it (m5 image Call 6, m6 brief 9).
describe('the stack of the two panels under the sheet', () => {
  const PALETTE_LAST: SheetPanel[] = ['image', 'palette'], IMAGE_LAST: SheetPanel[] = ['palette', 'image'];
  // The bodies that show and what the panels keep from the sheet, to a millionth.
  const stack = (pane: number, expanded: SheetPanel[], image: boolean, shown: SheetPanel[], panels: number) => {
    const got = stackLayout(pane, expanded, image), when = `a pane of ${pane} with ${JSON.stringify(expanded)}${image ? ' and an image' : ''}`;
    assert.deepStrictEqual(got.shown, shown, when);
    assert.ok(Math.abs(got.panels - panels) < 1e-6, `${when} keeps ${got.panels}, not ${panels}`);
  };

  it('gives the bodies that show and what they keep from the sheet', () => {
    stack(846, ['image'], true, ['image'], 374.8);
    stack(846, IMAGE_LAST, true, IMAGE_LAST, 548.8);
    stack(666, IMAGE_LAST, true, IMAGE_LAST, 495);
    stack(666, ['image'], false, ['image'], 68);
    stack(246, IMAGE_LAST, true, ['image'], 321);
    stack(246, PALETTE_LAST, true, ['palette'], 218);
    stack(246, IMAGE_LAST, false, ['image'], 68);
    stack(266, IMAGE_LAST, false, IMAGE_LAST, 242);
    stack(265, IMAGE_LAST, false, ['image'], 68);
    stack(265, PALETTE_LAST, false, ['palette'], 218);
    stack(519, PALETTE_LAST, true, IMAGE_LAST, 495);
    stack(518, IMAGE_LAST, true, ['image'], 321);
    stack(518, PALETTE_LAST, true, ['palette'], 218);
    for (const image of [false, true]) stack(846, [], image, [], 44);
  });

  it('gives the image\'s body what the pane has left', () => {
    const zoom2 = { shows: true, zoom: 2, height: 300 }, zoom1 = { shows: true, zoom: 1, height: 172 }, none = { shows: false, zoom: 1, height: 0 };
    assert.equal(imageBody(846, ['image'], true, zoom2), 502);
    assert.equal(imageBody(846, IMAGE_LAST, true, zoom2), 328);
    assert.equal(imageBody(666, IMAGE_LAST, true, zoom1), 276);
    assert.equal(imageBody(666, ['image'], true, zoom2), 322);
    assert.equal(imageBody(246, ['image'], true, none), 178);
    assert.equal(imageBody(246, ['image'], false, zoom1), 24);
    assert.equal(imageBody(846, IMAGE_LAST, false, zoom2), 24);
    for (const shown of [[], ['palette']] as SheetPanel[][]) assert.equal(imageBody(846, shown, true, zoom2), 0, JSON.stringify(shown));
  });
});
