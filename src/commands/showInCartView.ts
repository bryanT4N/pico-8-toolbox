import * as vscode from 'vscode';
import { CartPanels } from '../view/panels';
import { isRevealTarget } from '../view/protocol';
import { CART_IMAGE_VIEW, CART_VIEW } from '../view/providers';
import { openCart } from './openCartView';

export const SHOW_IN_CART_VIEW = 'pico-8-toolbox.showInCartView';

// A command link can pass any values, so the arguments are checked before use.
export async function showInCartView(panels: CartPanels, cartUri: unknown, target: unknown): Promise<void> {
  if (typeof cartUri !== 'string' || !isRevealTarget(target)) return;
  const uri = vscode.Uri.parse(cartUri);
  const key = uri.toString();
  if (panels.reveal(key, target)) return;
  panels.revealWhenReady(key, target);
  await openCart(uri, uri.path.toLowerCase().endsWith('.p8.png') ? CART_IMAGE_VIEW : CART_VIEW);
}
