import * as vscode from 'vscode';
import { openCartView } from './commands/openCartView';
import { CartViewDeps } from './view/cartView';
import { CartPanels } from './view/panels';
import { CART_IMAGE_VIEW, CART_VIEW, CartImageEditorProvider, CartTextEditorProvider } from './view/providers';
import { RecentCarts } from './view/recent';
import { SharedRegionStore } from './view/sharedRegion';

export function activate(context: vscode.ExtensionContext): void {
  const panels = new CartPanels();
  const shared = new SharedRegionStore(context.workspaceState);
  const deps: CartViewDeps = { extensionUri: context.extensionUri, panels, shared, recent: new RecentCarts() };
  context.subscriptions.push(
    panels,
    shared,
    shared.onDidChange(uri => panels.refresh(uri.toString())),
    vscode.window.registerCustomEditorProvider(CART_VIEW, new CartTextEditorProvider(deps)),
    vscode.window.registerCustomEditorProvider(CART_IMAGE_VIEW, new CartImageEditorProvider(deps), { supportsMultipleEditorsPerDocument: true }),
    vscode.commands.registerCommand('pico-8-toolbox.openCartView', (uri?: vscode.Uri) => openCartView(uri)),
  );
}
