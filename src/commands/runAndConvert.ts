import * as vscode from 'vscode';
import { Pico8Actions } from '../pico8/actions';
import type { CartSource } from '../view/cartView';
import { activeTabUri } from './openCartView';

function cartFormat(uri: vscode.Uri): CartSource['format'] | undefined {
  if (/\.p8\.png$/i.test(uri.path)) return 'p8png';
  return /\.p8$/i.test(uri.path) ? 'p8' : undefined;
}

// The explorer passes the file that was clicked, and the command palette passes nothing, so the file of the active
// editor is taken.
export async function runCommand(actions: Pico8Actions, uri: vscode.Uri | undefined): Promise<void> {
  const target = uri ?? activeTabUri();
  const format = target && cartFormat(target);
  if (target && format) return actions.run({ uri: target, format });
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a .p8 or .p8.png file to run it in PICO-8.'));
}

export async function convertCommand(actions: Pico8Actions, uri: vscode.Uri | undefined): Promise<void> {
  const target = uri ?? activeTabUri();
  if (target && cartFormat(target) === 'p8png') return actions.convert({ uri: target });
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a .p8.png file to convert it to .p8.'));
}
