import * as path from 'path';
import * as vscode from 'vscode';
import { CART_VIEW } from '../view/providers';

function activeTabUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom ? input.uri : undefined;
}

export async function openCartView(uri: vscode.Uri | undefined): Promise<void> {
  const target = uri ?? activeTabUri();
  if (!target || path.posix.extname(target.path).toLowerCase() !== '.p8') {
    void vscode.window.showInformationMessage(vscode.l10n.t('Open a .p8 file to open its cart view.'));
    return;
  }
  const key = target.toString();
  const open = vscode.window.tabGroups.all
    .flatMap(group => group.tabs)
    .find(tab => tab.input instanceof vscode.TabInputCustom && tab.input.viewType === CART_VIEW && tab.input.uri.toString() === key);
  await vscode.commands.executeCommand('vscode.openWith', target, CART_VIEW, open ? open.group.viewColumn : vscode.ViewColumn.Beside);
}
