import type * as vscode from 'vscode';
import { CartSetting } from './cartSetting';

// The switch Update the Map When Sprites Move of each cart, which is on unless false is stored (move Call 6).
export class MapFollowsStore extends CartSetting<boolean> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.mapFollows:', stored => stored !== false);
  }
}
