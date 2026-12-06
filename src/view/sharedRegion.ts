import type * as vscode from 'vscode';
import { isSharedRegion, SharedRegion } from '../cart/cart';
import { CartSetting } from './cartSetting';

// The use of the shared memory that each cart is set to; a stored value other than sprites, map and undecided reads as
// undecided.
export class SharedRegionStore extends CartSetting<SharedRegion> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.sharedRegion:', stored => (isSharedRegion(stored) ? stored : 'undecided'));
  }
}
