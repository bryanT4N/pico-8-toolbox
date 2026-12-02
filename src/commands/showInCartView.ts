import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import { CartPanels } from '../view/panels';
import { isRevealTarget } from '../view/protocol';
import { CART_IMAGE_VIEW, CART_VIEW } from '../view/providers';
import { openCart } from './openCartView';

export const SHOW_IN_CART_VIEW = 'pico-8-toolbox.showInCartView';

// A command link can pass any values, so the arguments are checked before use. The uri may have any scheme, since a
// hover in a diff view links to the cart of that view.
export async function showInCartView(panels: CartPanels, cartUri: unknown, target: unknown): Promise<void> {
  if (typeof cartUri !== 'string' || !isRevealTarget(target)) return;
  const uri = vscode.Uri.parse(cartUri);
  const format = cartFormat(uri.path);
  if (!format) return;
  const key = uri.toString();
  if (panels.reveal(key, target)) return;
  panels.revealWhenReady(key, target);
  try {
    await openCart(uri, format === 'p8png' ? CART_IMAGE_VIEW : CART_VIEW);
  } catch (error) {
    // No view of the cart opened to take the target, so a view opened later by hand would select it.
    panels.takePendingReveal(key);
    throw error;
  }
}
