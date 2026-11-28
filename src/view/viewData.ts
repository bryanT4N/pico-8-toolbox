import { Cart, SharedRegion } from '../cart/cart';
import { analyzeCart } from '../analysis/usage';
import { LabelData, ViewData } from './protocol';

const base64 = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');

function labelOf(cart: Cart, png: Uint8Array | undefined): LabelData {
  if (png) return { kind: 'image', dataUri: 'data:image/png;base64,' + base64(png) };
  if (cart.label) return { kind: 'indexes', data: base64(cart.label) };
  return cart.hasLabel ? { kind: 'unreadable' } : { kind: 'none' };
}

export function buildViewData(input: { fileName: string; cart: Cart; shared: SharedRegion; png?: Uint8Array; notices: ViewData['notices'] }): ViewData {
  const { fileName, cart, shared, png, notices } = input;
  return {
    fileName,
    format: cart.format,
    memory: base64(cart.memory),
    label: labelOf(cart, png),
    notices,
    shared,
    analysis: analyzeCart(cart, shared),
  };
}
