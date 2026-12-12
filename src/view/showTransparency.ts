import type * as vscode from 'vscode';
import { GlobalSetting } from './globalSetting';

// Whether the transparent colours of a cart show as a chequered ground, for the whole extension; off unless on is stored
// (m6 Call 9).
export class ShowTransparencyStore extends GlobalSetting<boolean> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.showTransparency', stored => stored === true);
  }
}
