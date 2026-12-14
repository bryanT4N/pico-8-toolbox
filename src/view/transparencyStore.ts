import type * as vscode from 'vscode';
import { CartSetting } from './cartSetting';

export const TRANSPARENCY_KEY = 'pico-8-toolbox.transparency:';

// What is stored is read only as the 16 colours, each transparent or opaque.
const transparencyFrom = (stored: unknown): boolean[] | undefined =>
  (Array.isArray(stored) && stored.length === 16 && stored.every(on => typeof on === 'boolean') ? [...stored] : undefined);

// The transparent colours that a person tries on each cart, kept beside the palette tried; nothing stored, or what is not
// 16 colours, is none (m6 design 2.2, m6 Call 4).
export class TransparencyStore extends CartSetting<boolean[] | undefined> {
  constructor(state: vscode.Memento) {
    super(state, TRANSPARENCY_KEY, transparencyFrom);
  }
}
