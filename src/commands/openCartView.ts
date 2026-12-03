import * as path from 'path';
import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import { chooseCart, findIncluders, pathKey } from '../code/includes';
import { lsCartsIncluding, showingWait } from '../code/ls';
import { CART_VIEW, textOf } from '../view/providers';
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

export async function readText(fsPath: string): Promise<string> {
  return textOf(vscode.Uri.file(fsPath));
}

// PICO-8-LS names the carts that its scan of the workspace folders reads and those open in VS Code, and the scan leaves
// out the files that files.exclude hides and those in a folder inside a workspace folder whose name starts with a dot.
// So for a file in the workspace folders, the carts are those PICO-8-LS names, then those of the file's folder that
// include it, found as without PICO-8-LS, that it does not name. For a file outside them, those of its folder come
// first, as without PICO-8-LS, then the others PICO-8-LS names. Each group keeps its own order, and a cart is listed
// once. byLs: PICO-8-LS answered for a file in the workspace, so the carts were sought in the folders that it reads and
// in the file's own folder. showWait: a long wait for PICO-8-LS shows a notification, which a command needs and the
// hover, which VS Code shows as loading, does not.
export async function includersOf(file: vscode.Uri, options: { showWait?: boolean } = {}): Promise<{ carts: string[]; byLs: boolean }> {
  const asked = lsCartsIncluding(file);
  const [answer, inFolder] = await Promise.all([
    options.showWait ? showingWait(asked) : asked,
    findIncluders(file.fsPath, process.platform, {
      list: async folder => (await vscode.workspace.fs.readDirectory(vscode.Uri.file(folder))).map(([name]) => name),
      read: readText,
    }),
  ]);
  const byLs = answer !== undefined && vscode.workspace.getWorkspaceFolder(file) !== undefined;
  const named = answer ?? [];
  const keys = new Set<string>();
  const carts = (byLs ? [...named, ...inFolder] : [...inFolder, ...named]).filter(cart => {
    const key = pathKey(cart, process.platform);
    const first = !keys.has(key);
    keys.add(key);
    return first;
  });
  return { carts, byLs };
}

// The name of a cart that includes the file, for the list and the hover. Carts of the same name can include the file
// from several folders, so a cart outside the folder of the file is named with a folder, as Quick Open shows the folder
// of a file: its folder in the workspace, the name of the workspace folder for a cart at its root, or its whole folder
// outside the workspace. full: the folder and the name together.
export function includerName(file: vscode.Uri, cart: string): { name: string; folder?: string; full: string } {
  const name = path.basename(cart);
  const inFolder = pathKey(path.dirname(cart), process.platform) === pathKey(path.dirname(file.fsPath), process.platform);
  if (inFolder) return { name, full: name };
  const root = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(cart));
  if (root === undefined) return { name, folder: path.dirname(cart), full: cart };
  const inWorkspace = path.posix.dirname(vscode.workspace.asRelativePath(cart));
  const folder = inWorkspace === '.' ? root.name : inWorkspace;
  return { name, folder, full: `${folder}/${name}` };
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
  const { carts, byLs } = await includersOf(file, { showWait: true });
  const includers = byRecent(carts, recent.list());
  if (includers.length === 0) {
    void vscode.window.showInformationMessage(byLs
      ? vscode.l10n.t('No .p8 file in the workspace includes {0} with #include.', name)
      : vscode.l10n.t('No .p8 file in the folder of {0} includes it with #include.', name));
    return undefined;
  }
  const cart = includers.length === 1
    ? includers[0]
    : (await vscode.window.showQuickPick(includers.map(includer => {
      const { name: label, folder: description } = includerName(file, includer);
      return { label, description, includer };
    }), { placeHolder: vscode.l10n.t('Select a cart that includes {0}', name) }))?.includer;
  return cart === undefined ? undefined : vscode.Uri.file(cart);
}

async function openIncluder(file: vscode.Uri, recent: RecentCarts): Promise<void> {
  const cart = await chooseIncluder(file, recent);
  if (cart !== undefined) await openCart(cart, CART_VIEW);
}

export async function openCartView(uri: vscode.Uri | undefined, recent: RecentCarts): Promise<void> {
  const target = uri ?? activeTabUri();
  if (target && cartFormat(target.path) === 'p8') return openCart(target, CART_VIEW);
  if (target && path.posix.extname(target.path).toLowerCase() === '.lua' && target.scheme === 'file') return openIncluder(target, recent);
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a .p8 file, or a .lua file that a .p8 file includes, to open its cart view.'));
}
