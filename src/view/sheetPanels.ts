import type * as vscode from 'vscode';
import { CartSetting } from './cartSetting';
import { sheetPanelList } from './protocol';
import type { SheetPanel } from './protocol';

// The panels under the sheet that each cart has expanded, by their names; a cart that never set one has none expanded
// (m5 palette Call 10).
export class SheetPanelsStore extends CartSetting<SheetPanel[]> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.sheetPanels:', sheetPanelList);
  }
}
