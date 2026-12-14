import type * as vscode from 'vscode';
import { CartSetting } from './cartSetting';
import { isIndex } from './protocol';

export const PICKS_KEY = 'pico-8-toolbox.picks:';

// A colour of 24 bits.
export const isRgb = (value: unknown): value is number => isIndex(value, 0x1000000);

// A colour with the entry, 0–15, set by hand for it (m6 brief 9).
const isPick = (value: unknown): value is [number, number] =>
  Array.isArray(value) && value.length === 2 && isRgb(value[0]) && isIndex(value[1], 16);

// What is stored is read only as a list of such pairs.
const picksFrom = (stored: unknown): [number, number][] | undefined =>
  (Array.isArray(stored) && stored.every(isPick) ? stored.map(([rgb, entry]) => [rgb, entry]) : undefined);

// The entries that the user has set by hand for colours of the images of each cart, kept as the palette tried is: for
// the cart, so that every image of it maps such a colour alike (m6 design 3.4, m6 brief 9). Nothing stored, or what is
// no list of pairs, is none.
export class PicksStore extends CartSetting<[number, number][] | undefined> {
  constructor(state: vscode.Memento) {
    super(state, PICKS_KEY, picksFrom);
  }
}
