import type * as vscode from 'vscode';
import { CartSetting } from './cartSetting';
import { isIndex } from './protocol';

// A colour of 24 bits and the entry, 0–15, that it takes in Custom (m6 Call 13).
export const isMappingPair = (value: unknown): value is [number, number] =>
  Array.isArray(value) && value.length === 2 && Number.isInteger(value[0]) && value[0] >= 0 && value[0] <= 0xffffff && isIndex(value[1], 16);

// What is stored is read only as a list of such pairs.
const mappingFrom = (stored: unknown): [number, number][] | undefined =>
  (Array.isArray(stored) && stored.every(isMappingPair) ? stored.map(([rgb, entry]) => [rgb, entry]) : undefined);

// The entries that each cart records for colours of its images, which Custom takes, kept as the palette tried is: for
// the cart, so that every image of it maps a colour alike (m6 design 3.4, m6 Call 13). Nothing stored, or what is no
// list of pairs, is none.
export class MappingStore extends CartSetting<[number, number][] | undefined> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.mapping:', mappingFrom);
  }
}
