import { randomInt } from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import type { ImageClip } from '../art/clip';
import { filledSquares, fitPixels } from '../art/fit';
import { imageHeader, MAX_IMAGE_SIDE } from '../art/picture';
import { isStripOf } from '../art/strip';
import { wordArtResult } from './artResults';
import type { ArtWords } from './artResults';
import type { ArtTools } from './artTools';
import type { CartSource, CartViewDeps } from './cartView';
import { isSquares } from './imageSelect';
import { nextId, sourceMapping, sourcePalette, sourceTransparency, writable } from './operations';
import type { Operations } from './operations';
import { fields, isIndex, isVersion } from './protocol';
import type { ArtTarget, HostMessage, ViewMessage } from './protocol';
import { wordImageCopy, wordImageRefusal } from './results';
import type { ImageRefusal } from './results';
import { resultStrings } from './strings';
import { spriteCell } from './viewState';

// The host refuses an image file of more bytes, and does not read it (m5 image Call 2).
export const MAX_IMAGE_BYTES = 16 * 1024 * 1024;

// The image last chosen in a view: the id of its choice, the file's name, its bytes in base64 as they are sent, and the
// two sides that its header gives (m5 image Call 3).
interface KeptImage { id: number; name: string; data: string; width: number; height: number }

// A block of the image kept, as a copy or a drop names it, with the strip of the whole picture and the name of the
// image's file.
type Block = Pick<ImageClip, 'file' | 'x' | 'y' | 'w' | 'h' | 'pixels' | 'strip'>;

const base64 = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');

const imageMessage = ({ id, name, data }: KeptImage): HostMessage => ({ type: 'image', id, name, data });

// A whole number of pixels from 0 where a run of length pixels starts and ends inside a side of the image.
const startsInside = (value: unknown, length: number, side: number): value is number =>
  Number.isInteger(value) && (value as number) >= 0 && (value as number) + length <= side;

// The sprites target of 1 × 1 at the sprite that a drop names, as a selected sprite is, where the block from there lies
// inside the sheet; undefined for any other sprite (m5 image Call 14). A target in rows that are no places for sprites
// is ignored when the paste runs, as every target that a view cannot select is (m5 Call 8).
function dropTarget(to: unknown, { w, h }: Block): ArtTarget | undefined {
  if (!isIndex(to, 256) || to % 16 + w > 16 || Math.floor(to / 16) + h > 16) return undefined;
  return { tab: 'sprites', rect: { ...spriteCell(to), w: 1, h: 1 } };
}

// The bytes of the file with the sides of its image, or why the host refuses it (m5 image Call 2). Its size is asked
// first, so that a file over the limit is never read, and the bytes read are counted as well, since the file can change
// in between. A file that cannot be read is refused as the others are, and nothing is logged for it.
async function readImage(uri: vscode.Uri): Promise<{ bytes: Uint8Array; width: number; height: number } | ImageRefusal> {
  let bytes: Uint8Array;
  try {
    if ((await vscode.workspace.fs.stat(uri)).size > MAX_IMAGE_BYTES) return 'tooManyBytes';
    bytes = await vscode.workspace.fs.readFile(uri);
  } catch {
    return 'unreadable';
  }
  if (bytes.length > MAX_IMAGE_BYTES) return 'tooManyBytes';
  const header = imageHeader(bytes);
  if (header === undefined) return 'unreadable';
  if (header.width > MAX_IMAGE_SIDE || header.height > MAX_IMAGE_SIDE) return 'tooLarge';
  return { bytes, width: header.width, height: header.height };
}

// The image of one cart view (m5 image Call 3), and what is copied and pasted from it. It keeps the image last chosen
// there for as long as the view lives, so that a webview built again gets it back and a view opened later has none, and
// stores nothing of it but the folder of its file (import fixes brief 1).
export class ImageTools {
  private image: KeptImage | undefined;
  // How many dialogs of the view have given a file, the latest of which alone counts (m5 image Call 3, import fixes brief
  // 1).
  private choices = 0;

  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly operations: Operations,
    private readonly art: ArtTools, private readonly post: (message: HostMessage) => void) {}

  // false: the message is not one of the image's. A choice runs outside the queue of the operations: it reads and writes
  // nothing of the cart, and a dialog left open must not hold up a paste. An image that the view could not decode is
  // forgotten and refused (m5 image Call 2); one that names another image changes nothing. A copy and a drop are checked
  // when they come and do nothing unless they name a block of the image kept (m5 image Calls 3 and 12). A copy is taken
  // from any view, as a copy of sprites is; a drop pastes, so only a cart that can be written takes it, and it names the
  // version of the show it was sent from, at which it pastes from the sprite named or stops (m5 image Call 14).
  async handle(message: ViewMessage): Promise<boolean> {
    switch (message.type) {
      case 'chooseImage':
        await this.choose().then(undefined, error => this.operations.report(error));
        return true;
      case 'imageFailed':
        if (this.image !== undefined && message.id === this.image.id) {
          this.image = undefined;
          this.refuse('unreadable');
        }
        return true;
      case 'copyImage': {
        const block = this.blockOf(message);
        if (block !== undefined) await this.operations.queued(() => this.copy(block), 'sprites', 'copy');
        return true;
      }
      case 'pasteImage': {
        const block = this.blockOf(message);
        const at = block === undefined ? undefined : dropTarget(message.to, block);
        const version = isVersion(message.version) ? message.version : undefined;
        if (writable(this.source) && block !== undefined && at !== undefined) {
          await this.operations.written(version, 'sprites', () => this.art.pasteImage(this.clipOf(block), 'sprites', at, false, true));
        }
        return true;
      }
      default:
        return false;
    }
  }

  // Posts the image kept, if any. The cart view calls this after the first show that follows a ready, which a webview
  // built again sends (m5 image Call 3).
  again(): void {
    if (this.image !== undefined) this.post(imageMessage(this.image));
  }

  // A choice that is refused or cancelled leaves the image as it was. A choice counts once its dialog has given a file:
  // VS Code answers a dialog asked for while another shows at once with no file, and that answer must not drop the file
  // that the other then gives. Once a later dialog has given a file, this one does nothing more, whenever its reading
  // ends (m5 image Call 3, import fixes brief 1). The folder of the file is stored before it is read, and a store that
  // fails changes nothing that the person sees.
  private async choose(): Promise<void> {
    const uri = (await vscode.window.showOpenDialog({
      canSelectMany: false,
      defaultUri: await this.dialogFolder(),
      filters: { [vscode.l10n.t('Images')]: ['png', 'gif', 'bmp'] },
    }))?.[0];
    if (uri === undefined) return;
    const choice = ++this.choices;
    void this.deps.imageFolder.set(vscode.Uri.joinPath(uri, '..').toString()).then(undefined, () => undefined);
    const read = await readImage(uri);
    if (choice !== this.choices) return;
    if (typeof read === 'string') {
      this.refuse(read);
      return;
    }
    // Drawn at random, since a count would start again when the window loads again, and could give a new image the id
    // under which a view saved the settings of an image chosen before (m5 image Call 3).
    const id = randomInt(1, 2 ** 48);
    this.image = { id, name: path.posix.basename(uri.path), data: base64(read.bytes), width: read.width, height: read.height };
    this.post(imageMessage(this.image));
  }

  // The folder of the image chosen last, from any cart, where it is still a folder, and else the cart's folder (import
  // fixes brief 1). A stored value that is no uri counts as a folder that is gone.
  private async dialogFolder(): Promise<vscode.Uri> {
    const cart = vscode.Uri.joinPath(this.source.uri, '..'), stored = this.deps.imageFolder.get();
    if (stored === undefined) return cart;
    try {
      const folder = vscode.Uri.parse(stored);
      return ((await vscode.workspace.fs.stat(folder)).type & vscode.FileType.Directory) !== 0 ? folder : cart;
    } catch {
      return cart;
    }
  }

  private refuse(why: ImageRefusal): void {
    this.operations.show(wordImageRefusal(nextId(), why, resultStrings()));
  }

  // The block that a copyImage or a pasteImage names, where it is one of the image kept (m5 image Calls 3 and 12): w and
  // h whole numbers from 1 to 16; x and y whole numbers from 0 that keep the block inside the sides of the image's file,
  // which no source picture of it passes; pixels the base64 of exactly its 8w × 8h pixels of four bytes, whose length is
  // checked before it is decoded; and strip one that can be the strip of a picture holding the block (m6 Call 11).
  // undefined for any other, as for one sent from a picture that a new choice has replaced.
  private blockOf(message: ViewMessage): Block | undefined {
    const { id, x, y, w, h, pixels, strip } = fields(message);
    const image = this.image;
    if (image === undefined || id !== image.id || !isSquares(w) || !isSquares(h)) return undefined;
    if (!startsInside(x, 8 * w, image.width) || !startsInside(y, 8 * h, image.height)) return undefined;
    const bytes = 8 * w * 8 * h * 4;
    if (typeof pixels !== 'string' || pixels.length !== 4 * Math.ceil(bytes / 3)) return undefined;
    const data = new Uint8Array(Buffer.from(pixels, 'base64'));
    if (data.length !== bytes || !isStripOf(strip, data)) return undefined;
    return { file: image.name, x, y, w, h, pixels: data, strip: [...strip] };
  }

  // The copy of a block, with how many of its squares are not empty through its strip under the current palette,
  // transparent colours and recorded entries of this cart and the mode kept. Its uri is the empty string, which is no
  // cart's (m5 image Call 12, import fixes brief 1, m6 Calls 10 to 13).
  private clipOf(block: Block): ImageClip {
    const palette = sourcePalette(this.source, this.deps);
    const fit = { mapping: sourceMapping(this.source, this.deps), strip: block.strip, transparent: sourceTransparency(this.source, this.deps) };
    const fitted = fitPixels({ width: 8 * block.w, height: 8 * block.h, data: block.pixels }, palette, fit);
    return { kind: 'image', uri: '', ...block, sprites: filledSquares(fitted).length };
  }

  // A copy that the window's clipboard then holds, with its result; or, where every square is empty under the current
  // palette, transparent colours and mapping of this cart, its refusal, and the clipboard keeps what it held (m5 image
  // Call 12).
  private async copy(block: Block): Promise<void> {
    const clip = this.clipOf(block);
    if (clip.sprites === 0) {
      const words: ArtWords = { kind: 'stopped', tab: 'sprites', action: 'copy', stop: { kind: 'emptySprites' }, options: [] };
      this.operations.show(wordArtResult(nextId(), words, this.deps.shared.get(this.source.uri), resultStrings()));
      return;
    }
    const id = nextId();
    await this.deps.clipboard.set(clip, id);
    this.operations.show(wordImageCopy(id, clip, resultStrings()));
  }
}
