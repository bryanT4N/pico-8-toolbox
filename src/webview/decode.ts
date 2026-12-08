import type { Pixels } from '../art/fit';
import { imageHeader } from '../art/picture';

// The pixels of an image file as the file holds them, decoded by the platform with no conversion of its colours, by a
// gamma or a profile, which an Image element would make (m5 image Call 1, m5 image probe). The canvas keeps its pixels
// multiplied by their alpha, so a pixel of an alpha from 128 to 254 can read 1 off in a channel. It rejects bytes whose
// type imageHeader does not know, bytes that the platform does not decode, and a bitmap of another size than the header
// gives (m5 image Call 2).
export async function decodeImage(bytes: Uint8Array): Promise<Pixels> {
  const header = imageHeader(bytes);
  if (header === undefined) throw new Error('the bytes are no PNG, GIF or BMP');
  // The bytes of a message lie in an ArrayBuffer, which a Blob takes; the type of a Uint8Array leaves room for a shared
  // one, which it does not.
  const blob = new Blob([bytes as Uint8Array<ArrayBuffer>], { type: header.type });
  const bitmap = await createImageBitmap(blob, { colorSpaceConversion: 'none', premultiplyAlpha: 'none' });
  try {
    const { width, height } = bitmap;
    if (width !== header.width || height !== header.height) throw new Error(`the image decodes to ${width} × ${height}, not ${header.width} × ${header.height}`);
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d', { willReadFrequently: true })!;
    context.drawImage(bitmap, 0, 0);
    return { width, height, data: context.getImageData(0, 0, width, height).data };
  } finally {
    bitmap.close();
  }
}
