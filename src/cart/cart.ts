export type DataSection = 'gfx' | 'label' | 'gff' | 'map' | 'sfx' | 'music';
// 'end' holds the ##end_p8 line and every line after it.
export type SectionName = 'lua' | DataSection | 'changeMask' | 'meta' | 'end';

// Offsets into the text: end stops before the line break, next is where the next line starts.
export interface TextLine { start: number; end: number; next: number }

// header and rows are 0-based line indexes.
export interface SectionSpan { name: SectionName; header: number; rows: number[] }

export interface P8Layout { bom: boolean; eol: '\r\n' | '\n'; lines: TextLine[]; sections: SectionSpan[] }

export type UnreadableReason = 'length' | 'character' | 'extraLine';

// line is a 1-based line number.
export interface Unreadable { section: DataSection; line: number; reason: UnreadableReason }

export interface Cart {
  format: 'p8' | 'p8png';
  memory: Uint8Array;
  label: Uint8Array | undefined;
  hasLabel: boolean;
  unreadable: Unreadable[];
  layout: P8Layout | undefined;
}

// The format of a cart file by the end of its name or path, in any case; undefined for any other file.
export function cartFormat(name: string): Cart['format'] | undefined {
  if (/\.p8\.png$/i.test(name)) return 'p8png';
  return /\.p8$/i.test(name) ? 'p8' : undefined;
}

export type SharedRegion = 'sprites' | 'map' | 'undecided';

const SHARED_REGIONS: Record<SharedRegion, true> = { sprites: true, map: true, undecided: true };

export function isSharedRegion(value: unknown): value is SharedRegion {
  return typeof value === 'string' && Object.hasOwn(SHARED_REGIONS, value);
}

// The map has rows 0–63 under the map use of the shared memory, and rows 0–31 under the sprites use or while it is not
// set.
export function mapRowsUnder(use: SharedRegion): 32 | 64 {
  return use === 'map' ? 64 : 32;
}

// The use of the shared memory that the code of a cart shows.
export type CodeRegion = Exclude<SharedRegion, 'undecided'>;

export const GRAPHICS_SECTIONS: readonly DataSection[] = ['gfx', 'gff', 'map'];
export const SOUND_SECTIONS: readonly DataSection[] = ['sfx', 'music'];

export function firstUnreadable(cart: Cart, sections: readonly DataSection[]): Unreadable | undefined {
  return cart.unreadable.find(u => sections.includes(u.section));
}
