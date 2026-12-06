import type * as vscode from 'vscode';
import { openCart } from '../commands/openCartView';
import type { SoundClip } from '../sound/paste';
import type { CartSource, CartViewDeps } from './cartView';
import { Operations, writable } from './operations';
import { fields, isIndex, soundTarget } from './protocol';
import type { HostMessage, SoundTarget, ViewMessage } from './protocol';
import { CART_VIEW } from './providers';
import { tabOf } from './results';
import { SoundTools } from './soundTools';

// A copy that Copy to Another Cart… pastes in the view of the cart picked.
export type CartClip = SoundClip;

// The tools of one cart view: the operations that every tab's tools share, with their one order and their one Undo
// (m4 Call 21), the sound tools, and Copy to Another Cart….
export class CartTools implements vscode.Disposable {
  private readonly key: string;
  private readonly operations: Operations;
  private readonly sound: SoundTools;

  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, post: (message: HostMessage) => void) {
    this.key = source.uri.toString();
    this.operations = new Operations(source, deps, post);
    this.sound = new SoundTools(source, deps, this.operations, post);
  }

  // false: the message is not one of the tools. Undo, Show Places and the link that installs PICO-8-LS act on the
  // results of every tab, and Copy to Another Cart…, which takes a sound target, is handled here too; the rest go to
  // the tools of their family. Undo names no version, as the versions that its own edit left are checked (Call 21). A
  // copy to another cart that fails says so as a copy does, on the tab it was asked on.
  async handle(message: ViewMessage): Promise<boolean> {
    const value = fields(message);
    const id = isIndex(value.id, Number.MAX_SAFE_INTEGER) ? value.id : undefined;
    switch (message.type) {
      case 'copyToCart': {
        const target = soundTarget(message.target);
        if (target !== undefined) await this.operations.queued(() => this.copyToCart(target), target.tab, 'copy');
        return true;
      }
      case 'undo':
        if (writable(this.source) && id !== undefined) await this.operations.undo(id);
        return true;
      case 'showPlaces':
        if (id !== undefined) await this.operations.showPlaces(id).then(undefined, error => this.operations.report(error));
        return true;
      case 'installLs':
        await this.operations.installLs().then(undefined, error => this.operations.report(error));
        return true;
      default:
        return this.sound.handle(message);
    }
  }

  // The paste of Copy to Another Cart…, where design 2.4 puts things, with its result in this view (design 2.8).
  async pasteClip(clip: CartClip): Promise<void> {
    if (writable(this.source)) await this.operations.queued(() => this.sound.paste(clip, tabOf(clip), undefined, false), tabOf(clip));
  }

  undoable(): number | null {
    return this.operations.undoable();
  }

  dispose(): void {
    this.operations.dispose();
  }

  // Copy to Another Cart…: the copy goes straight into the view of the cart that the person picks, beside this one,
  // without the system clipboard (design 2.8, Call 24).
  private async copyToCart(target: SoundTarget): Promise<void> {
    const clip = await this.sound.clipOf(target);
    if (clip === undefined) return;
    const cart = await this.operations.pickCart();
    if (cart === undefined) return;
    const key = cart.toString();
    // Browse… can pick this cart, whose operations wait for this one to end.
    if (key === this.key) return this.sound.paste(clip, tabOf(clip), undefined, false);
    const tools = this.deps.panels.tools(key);
    const panel = this.deps.panels.panels(key).at(-1);
    // A view on screen has its webview, and sends no ready when it is shown again.
    if (tools !== undefined && panel?.visible) {
      panel.reveal();
      await tools.pasteClip(clip);
      return;
    }
    this.deps.panels.pasteWhenReady(key, clip);
    try {
      await openCart(cart, CART_VIEW);
    } catch (error) {
      // No view was shown to take the paste, even where a hidden panel of the cart is left.
      this.deps.panels.takePendingPaste(key);
      this.operations.report(error);
      return;
    }
    // VS Code shows the view's panel when it opens one, and a paste left with no view would go to one opened later.
    if (this.deps.panels.panels(key).length === 0) this.deps.panels.takePendingPaste(key);
  }
}
