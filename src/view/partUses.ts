import type * as vscode from 'vscode';
import { usesFrom } from '../cart/parts';
import type { PartUses } from '../cart/parts';
import { CartSetting } from './cartSetting';

// The uses of the eight parts of each cart's shared memory, under the key where milestone 4 kept the cart's one use.
// What a cart has stored reads as the uses it stood for, and nothing is rewritten until a person sets a use
// (m5 Call 2).
export class PartUsesStore extends CartSetting<PartUses> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.sharedRegion:', usesFrom);
  }
}
