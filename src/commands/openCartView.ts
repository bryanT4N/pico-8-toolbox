import * as path from 'path';
import * as vscode from 'vscode';
import { chooseCart, findIncluders } from '../code/includes';
import { CART_VIEW } from '../view/providers';
import { RecentCarts } from '../view/recent';

export function activeTabUri(): vscode.Uri | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputText || input instanceof vscode.TabInputCustom ? input.uri : undefined;
}

// Opening in the group of a tab that already shows the cart, even one whose webview has not loaded yet, makes VS Code
// show that tab rather than a second view of the cart.
export async function openCart(uri: vscode.Uri, viewType: string): Promise<void> {
  const key = uri.toString();
  const open = vscode.window.tabGroups.all
    .flatMap(group => group.tabs)
    .find(tab => tab.input instanceof vscode.TabInputCustom && tab.input.viewType === viewType && tab.input.uri.toString() === key);
  await vscode.commands.executeCommand('vscode.openWith', uri, viewType, open ? open.group.viewColumn : vscode.ViewColumn.Beside);
}

// An open document gives its text with unsaved changes. TextDecoder leaves out a BOM, as the document text does.
export async function readText(fsPath: string): Promise<string> {
  const uri = vscode.Uri.file(fsPath);
  const key = uri.toString();
  const open = vscode.workspace.textDocuments.find(document => document.uri.toString() === key);
  return open ? open.getText() : new TextDecoder().decode(await vscode.workspace.fs.readFile(uri));
}

export function includersOf(file: vscode.Uri): Promise<string[]> {
  return findIncluders(file.fsPath, process.platform, {
    list: async folder => (await vscode.workspace.fs.readDirectory(vscode.Uri.file(folder))).map(([name]) => name),
    read: readText,
  });
}

// The carts viewed most recently come first, the others after them in their own order.
function byRecent(includers: readonly string[], recent: readonly string[]): string[] {
  const rest = [...includers];
  const ordered: string[] = [];
  while (rest.length > 0) {
    const next = chooseCart(rest, recent, process.platform)!;
    ordered.push(next);
    rest.splice(rest.indexOf(next), 1);
  }
  return ordered;
}

export async function chooseIncluder(file: vscode.Uri, recent: RecentCarts): Promise<vscode.Uri | undefined> {
  const name = path.posix.basename(file.path);
  const includers = byRecent(await includersOf(file), recent.list());
  if (includers.length === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t('No .p8 file in the folder of {0} includes it with #include.', name));
    return undefined;
  }
  const cart = includers.length === 1
    ? includers[0]
    : (await vscode.window.showQuickPick(includers.map(includer => ({ label: path.basename(includer), includer })),
      { placeHolder: vscode.l10n.t('Select a cart that includes {0}', name) }))?.includer;
  return cart === undefined ? undefined : vscode.Uri.file(cart);
}

async function openIncluder(file: vscode.Uri, recent: RecentCarts): Promise<void> {
  const cart = await chooseIncluder(file, recent);
  if (cart !== undefined) await openCart(cart, CART_VIEW);
}

export async function openCartView(uri: vscode.Uri | undefined, recent: RecentCarts): Promise<void> {
  const target = uri ?? activeTabUri();
  const extension = target ? path.posix.extname(target.path).toLowerCase() : undefined;
  if (target && extension === '.p8') return openCart(target, CART_VIEW);
  if (target && extension === '.lua' && target.scheme === 'file') return openIncluder(target, recent);
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a .p8 file, or a .lua file that a .p8 file includes, to open its cart view.'));
}
