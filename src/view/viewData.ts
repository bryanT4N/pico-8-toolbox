import { Cart, CodeRegion, DataSection, firstUnreadable, GRAPHICS_SECTIONS, SharedRegion, SOUND_SECTIONS, Unreadable } from '../cart/cart';
import { analyzeCart } from '../analysis/usage';
import { LabelData, ViewData } from './protocol';

const base64 = (bytes: Uint8Array) => Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');

const NOTICE_GROUPS: [keyof ViewData['notices'], readonly DataSection[]][] = [
  ['graphics', GRAPHICS_SECTIONS], ['sound', SOUND_SECTIONS], ['label', ['label']],
];

function labelOf(cart: Cart, png: Uint8Array | undefined): LabelData {
  if (png) return { kind: 'image', dataUri: 'data:image/png;base64,' + base64(png) };
  if (cart.label) return { kind: 'indexes', data: base64(cart.label) };
  return cart.hasLabel ? { kind: 'unreadable' } : { kind: 'none' };
}

// Each group of sections with one that cannot be read gets the notice of the first such section.
function noticesOf(cart: Cart, notice: (unreadable: Unreadable) => string): ViewData['notices'] {
  const notices: ViewData['notices'] = {};
  for (const [group, sections] of NOTICE_GROUPS) {
    const unreadable = firstUnreadable(cart, sections);
    if (unreadable) notices[group] = { text: notice(unreadable), line: unreadable.line };
  }
  return notices;
}

// This module never imports vscode, so notice, from the host, words the notice of a section in the language of VS Code.
// shared is the setting, and fromCode the region that the code shows, which the view draws only while the setting is Not
// set.
export function buildViewData(input: {
  fileName: string; cart: Cart; shared: SharedRegion; fromCode?: CodeRegion; mapFollows: boolean; png?: Uint8Array;
  notice: (unreadable: Unreadable) => string;
}): ViewData {
  const { fileName, cart, shared, fromCode, mapFollows, png, notice } = input;
  const drawn = shared === 'undecided' ? fromCode ?? 'undecided' : shared;
  return {
    fileName,
    format: cart.format,
    memory: base64(cart.memory),
    label: labelOf(cart, png),
    notices: noticesOf(cart, notice),
    shared: drawn,
    sharedSetting: shared,
    sharedFromCode: fromCode,
    mapFollows,
    analysis: analyzeCart(cart, drawn),
  };
}
