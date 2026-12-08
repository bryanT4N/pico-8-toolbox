import * as assert from 'assert';
import { fitZoom, MAP_LEVELS, mapFitLevel, MAX_ZOOM, nearestLevel, sheetLayout, zoomPercent } from '../src/view/zoom';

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
// info bar leave 154 px lower, and panes at the edge of the room that zoom 1 needs; the panels are the header row of Palette, 22 px, and with its body under it 196 px. The
// padding is that of the sheet's box.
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
