import type * as vscode from 'vscode';
import type { ArtClip, ImageClip } from '../art/clip';
import { openCart } from '../commands/openCartView';
import type { SoundClip } from '../sound/paste';
import { ArtTools } from './artTools';
import type { CartSource, CartViewDeps } from './cartView';
import { ImageTools } from './imageTools';
import { Operations, sourcePalette, writable } from './operations';
import { PaletteTools } from './paletteTools';
import { PRESET_SLOTS } from './presets';
import { artTarget, fields, isIndex, isVersion, soundTarget } from './protocol';
import type { ArtTarget, EditTab, HostMessage, SoundTarget, ViewMessage } from './protocol';
import { CART_VIEW } from './providers';
import { tabOf } from './results';
import { SoundTools } from './soundTools';
import { TextTools } from './textTools';

// A copy of either family, which a paste and Copy to Another Cart… place, or a copy from an image, which a paste places as
// sprites (m5 image Call 13).
export type CartClip = SoundClip | ArtClip | ImageClip;

// The tools of one cart view: the operations that every tab's tools share, with their one order and their one Undo
// (m4 Call 21), the tools of each family, those of the Palette panel and those of the Text page, and what goes through
// them by the family of a copy or of a result.
export class CartTools implements vscode.Disposable {
  private readonly key: string;
  private readonly operations: Operations;
  private readonly sound: SoundTools;
  private readonly art: ArtTools;
  private readonly palette: PaletteTools;
  private readonly image: ImageTools;
  private readonly text: TextTools;

  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly post: (message: HostMessage) => void) {
    this.key = source.uri.toString();
    this.operations = new Operations(source, deps, post);
    this.sound = new SoundTools(source, deps, this.operations);
    this.art = new ArtTools(source, deps, this.operations);
    this.palette = new PaletteTools(source, deps, this.operations);
    this.image = new ImageTools(source, deps, this.operations, this.art, post);
    this.text = new TextTools(source, deps, this.operations);
  }

  // false: the message is not one of the tools. A paste takes the family of what the clipboard holds, whichever tab it
  // was asked on (m4 Call 22), and the button of a result that of the result. Undo, Show Places and the link that
  // installs PICO-8-LS act on the results of every tab, and Copy to Another Cart… takes a target of either family; the
  // rest go to the tools of the Text page, of the Palette panel or of their family. Undo names no version, as the
  // versions that its own edit left are checked (Call 21), and it is taken in a view that cannot be written as well, as
  // only a view that can be written makes an edit, and any view changes a preset (m6 Call 16). A copy to another cart
  // that fails says so as a copy does, on the tab it was asked on. A change of a preset names no tab, as its failure is a
  // store that fails, which is written to the log as that of any setting is.
  async handle(message: ViewMessage): Promise<boolean> {
    const value = fields(message);
    const version = isVersion(value.version) ? value.version : undefined;
    const writes = writable(this.source);
    const id = isIndex(value.id, Number.MAX_SAFE_INTEGER) ? value.id : undefined;
    switch (message.type) {
      case 'paste': {
        const tab = message.tab === 'sprites' || message.tab === 'map' || message.tab === 'sfx' || message.tab === 'music' ? message.tab : undefined;
        const at = message.at === undefined ? undefined : soundTarget(message.at) ?? artTarget(message.at);
        const valid = tab !== undefined && (message.at === undefined || at !== undefined) && typeof message.replace === 'boolean';
        // A selection is that of the tab the paste was asked on; one of another tab is no place.
        if (writes && valid) await this.operations.written(version, tab, () => this.pasteFromClipboard(tab, at?.tab === tab ? at : undefined, message.replace));
        return true;
      }
      case 'fix':
        if (writes && id !== undefined) {
          await this.operations.written(version, this.operations.resultTab(id), async () => {
            if (!await this.art.fix(id)) await this.sound.fix(id);
          });
        }
        return true;
      case 'copyToCart': {
        const target = soundTarget(message.target) ?? artTarget(message.target);
        if (target !== undefined) await this.operations.queued(() => this.copyToCart(target), target.tab, 'copy');
        return true;
      }
      case 'undo':
        if (id !== undefined) await this.operations.undo(id);
        return true;
      case 'savePreset':
      case 'clearPreset':
        if (isIndex(message.slot, PRESET_SLOTS)) {
          const { slot } = message, save = message.type === 'savePreset';
          await this.operations.queued(() => this.operations.setPreset(slot, save ? [...sourcePalette(this.source, this.deps)] : null));
        }
        return true;
      case 'showPlaces':
        if (id !== undefined) await this.operations.showPlaces(id, message.unchecked === true).then(undefined, error => this.operations.report(error));
        return true;
      case 'installLs':
        await this.operations.installLs().then(undefined, error => this.operations.report(error));
        return true;
      default:
        return await this.text.handle(message) || await this.palette.handle(message) || await this.image.handle(message)
          || await this.art.handle(message) || this.sound.handle(message);
    }
  }

  // The paste of Copy to Another Cart…, where design 2.4 puts things, with its result in this view (design 2.8).
  async pasteClip(clip: CartClip): Promise<void> {
    if (writable(this.source)) await this.operations.queued(() => this.paste(clip, tabOf(clip), undefined, false), tabOf(clip));
  }

  undoable(): number | null {
    return this.operations.undoable();
  }

  // The image kept for the view, posted after the first show that follows a ready (m5 image Call 3).
  imageAgain(): void {
    this.image.again();
  }

  dispose(): void {
    this.operations.dispose();
  }

  // A paste with no copy behind the line on the system clipboard does nothing, and tells the view so (Call 23).
  private async pasteFromClipboard(tab: EditTab, at: SoundTarget | ArtTarget | undefined, replacing: boolean): Promise<void> {
    const clip = await this.deps.clipboard.current();
    if (clip === undefined) this.post({ type: 'clipboard', holds: null });
    else await this.paste(clip, tab, at, replacing);
  }

  private paste(clip: CartClip, tab: EditTab, at: SoundTarget | ArtTarget | undefined, replacing: boolean): Promise<void> {
    if (clip.kind === 'image') return this.art.pasteImage(clip, tab, at, replacing);
    return clip.kind === 'sprites' || clip.kind === 'map' ? this.art.paste(clip, tab, at, replacing) : this.sound.paste(clip, tab, at, replacing);
  }

  private clipOf(target: SoundTarget | ArtTarget): Promise<CartClip | undefined> {
    return target.tab === 'sprites' || target.tab === 'map' ? this.art.clipOf(target) : this.sound.clipOf(target);
  }

  // Copy to Another Cart…: the copy goes straight into the view of the cart that the person picks, beside this one,
  // without the system clipboard (design 2.8, Call 24).
  private async copyToCart(target: SoundTarget | ArtTarget): Promise<void> {
    const clip = await this.clipOf(target);
    if (clip === undefined) return;
    const cart = await this.operations.pickCart();
    if (cart === undefined) return;
    const key = cart.toString();
    // Browse… can pick this cart, whose operations wait for this one to end.
    if (key === this.key) return this.paste(clip, tabOf(clip), undefined, false);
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
