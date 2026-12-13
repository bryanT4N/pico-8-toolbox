import type { Matching } from '../art/fit';
import { Cart, DataSection, firstUnreadable, GRAPHICS_SECTIONS, SOUND_SECTIONS, Unreadable } from '../cart/cart';
import { analyzeCart } from '../analysis/usage';
import { samePalette } from '../cart/palette';
import type { PartUses } from '../cart/parts';
import { currentPalette, givenPalette, paletteEdits } from '../code/palette';
import type { CodePalette, PalettePlace } from '../code/palette';
import { currentTransparency, givenTransparency, sameTransparency } from '../code/transparency';
import type { CodeTransparency } from '../code/transparency';
import { CodePaletteShown, CodePlaceShown, CodeTransparencyShown, LabelData, PaletteData, SheetPanel, TextShown, ViewData } from './protocol';
import { fileName } from './results';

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
// uses are those of the parts of the cart's shared memory, which the view draws and the analysis counts under. palette
// is what the view draws of the cart's palette (paletteData), expanded the panels under the sheet that the cart has
// expanded, matching how the colours of an image are mapped (import fixes brief 1) and picks the entries set by hand in
// the cart for colours (m6 brief 9), showTransparency whether the transparent colours show as a chequered ground (m6
// Call 9), presets the four palette presets of the machine (m6 Call 15), and text the state of the cart's text, which a
// .p8.png has not (m7 Call 9).
export function buildViewData(input: {
  fileName: string; cart: Cart; uses: PartUses; mapFollows: boolean; png?: Uint8Array; notice: (unreadable: Unreadable) => string;
  palette: PaletteData; expanded: readonly SheetPanel[]; matching: Matching; picks: readonly (readonly [number, number])[]; showTransparency: boolean;
  presets: readonly (readonly number[] | null)[]; text?: TextShown;
}): ViewData {
  const { fileName, cart, uses, mapFollows, png, notice, palette, expanded, matching, picks, showTransparency, presets, text } = input;
  return {
    fileName,
    format: cart.format,
    memory: base64(cart.memory),
    label: labelOf(cart, png),
    notices: noticesOf(cart, notice),
    uses: [...uses],
    mapFollows,
    analysis: analyzeCart(cart, uses),
    palette,
    expanded: [...expanded],
    matching,
    picks: picks.map(([rgb, entry]) => [rgb, entry]),
    showTransparency,
    presets: presets.map(slot => (slot === null ? null : [...slot])),
    ...(text === undefined ? {} : { text }),
  };
}

const placeShown = (place: PalettePlace): CodePlaceShown => ({ file: fileName(place.file), line: place.range.start.line + 1 });

function codeShown(code: CodePalette | undefined): CodePaletteShown {
  if (code === undefined) return { kind: 'notRead' };
  if (code.kind !== 'set') return { kind: code.kind };
  const places = code.places.map(place => (place === undefined ? null : placeShown(place)));
  return { kind: 'set', values: [...code.values], places };
}

// The reading of the transparent colours as a view shows it: notRead before the first reading, and needsLs while the
// palette's reading needs PICO-8-LS, as both need the same version (m6 Call 2).
function transparencyShown(palette: CodePalette | undefined, code: CodeTransparency | undefined): CodeTransparencyShown {
  if (code === undefined) return { kind: palette?.kind === 'needsLs' ? 'needsLs' : 'notRead' };
  if (code.kind !== 'set') return { kind: code.kind };
  return { kind: 'set', places: code.places.map(place => (place === null ? null : { ...placeShown(place), transparent: place.transparent })) };
}

// What a view draws of a cart's palette (m5 palette Call 1) and of its transparent colours (m6 Call 4): tried is the
// palette stored for the cart, code the latest reading of its code, undefined before the first, and writable says that
// Write to Code may change the cart's code, as it may not for a .p8.png; triedTransparency and codeTransparency are the
// transparent colours stored for the cart and the latest reading of those that its code sets. A try that equals what
// shows without it is no try (m5 palette Call 7, m6 Call 4).
export function paletteData(
  tried: readonly number[] | undefined, code: CodePalette | undefined, writable: boolean,
  triedTransparency: readonly boolean[] | undefined, codeTransparency: CodeTransparency | undefined,
): PaletteData {
  const isTried = tried !== undefined && !samePalette(tried, givenPalette(code));
  return {
    current: [...currentPalette(tried, code)],
    tried: isTried,
    canWrite: isTried && writable && code !== undefined && paletteEdits(code, tried) !== undefined,
    code: codeShown(code),
    transparent: currentTransparency(triedTransparency, codeTransparency),
    transparencyTried: triedTransparency !== undefined && !sameTransparency(triedTransparency, givenTransparency(codeTransparency)),
    codeTransparency: transparencyShown(code, codeTransparency),
  };
}
