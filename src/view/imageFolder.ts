import type * as vscode from 'vscode';
import { GlobalSetting } from './globalSetting';

// The folder of the image that a dialog of Choose Image… gave last, from any cart, as the string of its uri; none until
// a dialog has given one, or where something else is stored (import fixes brief 1).
export class ImageFolderStore extends GlobalSetting<string | undefined> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.imageFolder', stored => (typeof stored === 'string' ? stored : undefined));
  }
}
