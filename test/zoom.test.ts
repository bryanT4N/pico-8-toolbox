import * as assert from 'assert';
import { fitZoom, MAP_LEVELS, mapFitLevel, MAX_ZOOM, nearestLevel, zoomPercent } from '../src/view/zoom';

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

  it('fits the map at the largest level whose width and height fit, and at 0.5 when none does', () => {
    assert.equal(mapFitLevel({ width: 1250, height: 650 }, 32, 1), 1);
    assert.equal(mapFitLevel({ width: 610, height: 700 }, 32, 1), 0.5);
    assert.equal(mapFitLevel({ width: 2100, height: 600 }, 32, 1), 2);
    assert.equal(mapFitLevel({ width: 2100, height: 600 }, 64, 1), 1);
    assert.equal(mapFitLevel({ width: 300, height: 100 }, 32, 1), 0.5);
  });

  it('shows a zoom in percent of CSS pixels, and picks the nearest level, the lower one of two as near', () => {
    assert.equal(zoomPercent(6, 1.5), '400%');
    assert.equal(nearestLevel(MAP_LEVELS, 3), 3);
    assert.equal(nearestLevel(MAP_LEVELS, 20), 8);
    assert.equal(nearestLevel(MAP_LEVELS, 2.5), 2);
  });
});
