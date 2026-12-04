import * as vscode from 'vscode';
import { openCartView } from './commands/openCartView';
import { convertCommand, exportCommand, runCommand, showCodeCommand } from './commands/cartCommands';
import { SHOW_IN_CART_VIEW, showInCartView } from './commands/showInCartView';
import { CartHoverProvider, HOVER_SELECTOR } from './hover/hoverProvider';
import { Pico8Actions } from './pico8/actions';
import { CartViewDeps } from './view/cartView';
import { CartPanels } from './view/panels';
import { CART_IMAGE_VIEW, CART_VIEW, CartImageEditorProvider, CartTextEditorProvider } from './view/providers';
import { RecentCarts } from './view/recent';
import { ReloadNotice } from './view/reloadNotice';
import { SharedRegionStore } from './view/sharedRegion';
import { SoundClipboard } from './view/soundClipboard';

export function activate(context: vscode.ExtensionContext): void {
  const panels = new CartPanels();
  const shared = new SharedRegionStore(context.workspaceState);
  const recent = new RecentCarts();
  const actions = new Pico8Actions();
  const clipboard = new SoundClipboard();
  // The notice's Don't Show Again holds for every workspace (design 6.2).
  const notice = new ReloadNotice(context.globalState);
  const deps: CartViewDeps = { extensionUri: context.extensionUri, panels, shared, recent, actions, clipboard, notice };
  context.subscriptions.push(
    panels,
    shared,
    clipboard,
    shared.onDidChange(uri => panels.refresh(uri.toString())),
    vscode.window.registerCustomEditorProvider(CART_VIEW, new CartTextEditorProvider(deps)),
    vscode.window.registerCustomEditorProvider(CART_IMAGE_VIEW, new CartImageEditorProvider(deps), { supportsMultipleEditorsPerDocument: true }),
    vscode.commands.registerCommand('pico-8-toolbox.openCartView', (uri?: vscode.Uri) => openCartView(uri, recent)),
    vscode.commands.registerCommand(SHOW_IN_CART_VIEW, (cartUri: unknown, target: unknown) => showInCartView(panels, cartUri, target)),
    vscode.commands.registerCommand('pico-8-toolbox.run', (uri?: vscode.Uri) => runCommand(actions, recent, uri)),
    vscode.commands.registerCommand('pico-8-toolbox.convert', (uri?: vscode.Uri) => convertCommand(actions, uri)),
    vscode.commands.registerCommand('pico-8-toolbox.exportHtml', (uri?: vscode.Uri) => exportCommand(actions, uri, 'html')),
    vscode.commands.registerCommand('pico-8-toolbox.exportBin', (uri?: vscode.Uri) => exportCommand(actions, uri, 'bin')),
    vscode.commands.registerCommand('pico-8-toolbox.exportP8png', (uri?: vscode.Uri) => exportCommand(actions, uri, 'p8png')),
    vscode.commands.registerCommand('pico-8-toolbox.exportSheet', (uri?: vscode.Uri) => exportCommand(actions, uri, 'sheet')),
    vscode.commands.registerCommand('pico-8-toolbox.showCode', (uri?: vscode.Uri) => showCodeCommand(uri)),
    vscode.commands.registerCommand('pico-8-toolbox.selectPico8', () => actions.selectPico8()),
    vscode.languages.registerHoverProvider(HOVER_SELECTOR, new CartHoverProvider(shared, recent)),
  );
  // Open Cart View and Run on a .lua file wait for this key, so that Lua projects without carts, which do not activate
  // the extension, do not get the buttons.
  void vscode.commands.executeCommand('setContext', 'pico-8-toolbox.active', true);
}
