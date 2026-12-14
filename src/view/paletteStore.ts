import type * as vscode from 'vscode';
import { paletteFrom } from '../cart/palette';
import { CartSetting } from './cartSetting';

export const PALETTE_KEY = 'pico-8-toolbox.palette:';

// The palette that a person tries on each cart, as its 16 values; nothing stored, or what is no palette, is none
// (m5 palette Call 1).
export class PaletteStore extends CartSetting<number[] | undefined> {
  constructor(state: vscode.Memento) {
    super(state, PALETTE_KEY, paletteFrom);
  }
}
