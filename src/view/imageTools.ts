import { randomInt } from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { imageHeader, MAX_IMAGE_SIDE } from '../art/picture';
import type { CartSource, CartViewDeps } from './cartView';
import { nextId } from './operations';
import type { Operations } from './operations';
import type { HostMessage, ViewMessage } from './protocol';
import { wordImageRefusal } from './results';
import type { ImageRefusal } from './results';
import { resultStrings } from './strings';

// The host refuses an image file of more bytes, and does not read it (m5 image Call 2).
export const MAX_IMAGE_BYTES = 16 * 1024 * 1024;

// The image last chosen in a view: the id of its choice, the file's name, its bytes in base64 as they are sent, and the
// two sides that its header gives (m5 image Call 3).
interface KeptImage { id: number; name: string; data: string; width: number; height: number }

const base64 = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');

const imageMessage = ({ id, name, data }: KeptImage): HostMessage => ({ type: 'image', id, name, data });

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

// The image of one cart view (m5 image Call 3). It keeps the image last chosen there for as long as the view lives and
// stores nothing of it, so that a webview built again gets it back and a view opened later has none.
export class ImageTools {
  private image: KeptImage | undefined;
  // How many choices the view has begun, the latest of which alone counts (m5 image Call 3).
  private choices = 0;

  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly operations: Operations,
    private readonly post: (message: HostMessage) => void) {}

  // false: the message is not one of the image's. A choice runs outside the queue of the operations: it reads and writes
  // nothing of the cart, and a dialog left open must not hold up a paste. An image that the view could not decode is
  // forgotten and refused (m5 image Call 2); one that names another image changes nothing.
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
      default:
        return false;
    }
  }

  // Posts the image kept, if any. The cart view calls this after the first show that follows a ready, which a webview
  // built again sends (m5 image Call 3).
  again(): void {
    if (this.image !== undefined) this.post(imageMessage(this.image));
  }

  // A choice that is refused or cancelled leaves the image as it was. Once a later choice has begun, this one does
  // nothing more, whenever its dialog or its reading ends (m5 image Call 3).
  private async choose(): Promise<void> {
    const choice = ++this.choices;
    const uri = (await vscode.window.showOpenDialog({
      canSelectMany: false,
      defaultUri: vscode.Uri.joinPath(this.source.uri, '..'),
      filters: { [vscode.l10n.t('Images')]: ['png', 'gif', 'bmp'] },
    }))?.[0];
    if (uri === undefined || choice !== this.choices) return;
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

  private refuse(why: ImageRefusal): void {
    this.operations.show(wordImageRefusal(nextId(), why, resultStrings()));
  }
}
