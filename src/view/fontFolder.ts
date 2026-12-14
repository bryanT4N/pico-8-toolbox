import type * as vscode from 'vscode';
import { GlobalSetting } from './globalSetting';

// The folder of the font file that a dialog of Add Font… gave last, from any cart, as the string of its uri; none until
// a dialog has given one, or where something else is stored (m7 Call 8).
export class FontFolderStore extends GlobalSetting<string | undefined> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.fontFolder', stored => (typeof stored === 'string' ? stored : undefined));
  }
}
