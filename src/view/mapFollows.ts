import type * as vscode from 'vscode';
import { CartSetting } from './cartSetting';

export const MAP_FOLLOWS_KEY = 'pico-8-toolbox.mapFollows:';

// The switch Update the Map When Sprites Move of each cart, which is on unless false is stored (move Call 6).
export class MapFollowsStore extends CartSetting<boolean> {
  constructor(state: vscode.Memento) {
    super(state, MAP_FOLLOWS_KEY, stored => stored !== false);
  }
}
