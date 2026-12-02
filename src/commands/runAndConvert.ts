import * as vscode from 'vscode';
import type { Pico8Actions } from '../pico8/actions';
import type { ExportFormat } from '../pico8/export';
import type { CartSource } from '../view/cartView';
import { loadCart } from '../view/providers';
import type { RecentCarts } from '../view/recent';
import { activeTabUri, chooseIncluder } from './openCartView';

function cartFormat(uri: vscode.Uri): CartSource['format'] | undefined {
  if (/\.p8\.png$/i.test(uri.path)) return 'p8png';
  return /\.p8$/i.test(uri.path) ? 'p8' : undefined;
}

// The explorer passes the file that was clicked and the title bar the file of its editor, and the command palette
// passes nothing, so the file of the active editor is taken.
export async function runCommand(actions: Pick<Pico8Actions, 'run'>, recent: RecentCarts, uri: vscode.Uri | undefined): Promise<void> {
  const target = uri ?? activeTabUri();
  const format = target && cartFormat(target);
  if (target && format) return actions.run({ uri: target, format });
  if (target && /\.lua$/i.test(target.path) && target.scheme === 'file') {
    const cart = await chooseIncluder(target, recent);
    if (cart !== undefined) await actions.run({ uri: cart, format: 'p8' });
    return;
  }
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a .p8 or .p8.png file to run it in PICO-8.'));
}

export async function convertCommand(actions: Pick<Pico8Actions, 'convert'>, uri: vscode.Uri | undefined): Promise<void> {
  const target = uri ?? activeTabUri();
  if (target && cartFormat(target) === 'p8png') return actions.convert({ uri: target });
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a .p8.png file to convert it to .p8.'));
}

export async function exportCommand(actions: Pick<Pico8Actions, 'export'>, uri: vscode.Uri | undefined, exportFormat: ExportFormat): Promise<void> {
  const target = uri ?? activeTabUri();
  const format = target && cartFormat(target);
  if (target && format) return actions.export({ uri: target, format, load: () => loadCart(target) }, exportFormat);
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a .p8 or .p8.png file to export it.'));
}

async function showCode(document: vscode.TextDocument): Promise<void> {
  const key = document.uri.toString();
  for (const group of vscode.window.tabGroups.all) {
    const tab = group.tabs.find(t => t.input instanceof vscode.TabInputText && t.input.uri.toString() === key);
    if (tab) {
      await vscode.window.showTextDocument(document, { viewColumn: group.viewColumn });
      return;
    }
  }
  await vscode.window.showTextDocument(document, { viewColumn: vscode.ViewColumn.Beside });
}

export async function showCodeCommand(uri: vscode.Uri | undefined): Promise<void> {
  const target = uri ?? activeTabUri();
  if (target && cartFormat(target) === 'p8') return showCode(await vscode.workspace.openTextDocument(target));
  void vscode.window.showInformationMessage(vscode.l10n.t('Open the cart view of a .p8 file to show its code.'));
}
