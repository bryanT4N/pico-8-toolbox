import type * as vscode from 'vscode';
import type { SharedRegion } from '../cart/cart';
import { CartSetting } from './cartSetting';

// The use of the shared memory that each cart is set to: map where map is stored, and sprites for anything else, such as
// nothing for a cart that never stored a use, or the state of not set that milestone 4 stored (m5 design 3.1, 3.4).
export class SharedRegionStore extends CartSetting<SharedRegion> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.sharedRegion:', stored => (stored === 'map' ? 'map' : 'sprites'));
  }
}
