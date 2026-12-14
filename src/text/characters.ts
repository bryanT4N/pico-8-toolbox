// The characters that the string literals of a cart want of its fonts (m7 Call 6), told by the literals as they are
// written, quotes or long brackets included (m7 flow Call 1).

import { tokensOf } from '../code/tokens';
import { perhaps, restoreToken, rewritten } from './byBytes';
import { bytesOf, Item, read, TEXT } from './p8scii';
import { pieces } from './restore';

// all: the 95 characters of ASCII, which text joined at run time can hold, then the wanted characters by code point, so
// that they depend on the characters that the code holds and not on where they stand (m7 flow Call 1). after: for each
// code of a font, the wanted characters and those of ASCII written while that font was current, by code point. outside:
// the wanted characters outside PICO-8's set. styled: the bytes of some literal set a background or ask for a delay, an
// underline, invert, an outline or a width, which the generated code then has to draw.
export interface Wanted { styled: boolean; all: string[]; outside: ReadonlySet<string>; after: ReadonlyMap<number, string[]> }

const ASCII = Array.from({ length: 95 }, (_, k) => String.fromCharCode(32 + k));
// The six buttons stay PICO-8's (m7 design).
const BUTTONS: ReadonlySet<number> = new Set([131, 139, 142, 145, 148, 151]);
const STYLES: ReadonlySet<number> = new Set([...'dui#ox'].map(c => c.charCodeAt(0)));

// The zero-width space, joiners and direction marks, the word joiner, the variation selectors and the byte order mark.
const shapeless = (code: number) => (code >= 0x200b && code <= 0x200f) || code === 0x2060 || (code >= 0xfe00 && code <= 0xfe0f)
  || code === 0xfeff || (code >= 0xe0100 && code <= 0xe01ef);

// The string literals of the code, as they are written, that may want more of a font than ASCII, which every font holds
// (m7 flow Call 1): those with a backslash, a character under 0x20 or one over 0x7e.
export function tellingStrings(code: string): string[] {
  const strings = tokensOf(code).filter(token => token.kind === 'string').map(({ start, end }) => code.slice(start, end));
  return strings.filter(raw => /[^\x20-\x7e]|\\/.test(raw));
}

type Kind = 'ascii' | 'own' | 'kana' | 'outside' | 'shapeless';
// guessed: PICO-8's own characters may stand there for this one.
interface Written { text: string; kind: Kind; font: number | undefined; guessed: boolean }

// The character of an item, told by its bytes: one byte is its text of PICO-8's set, several are a character outside it;
// undefined for a control character and a button, which no font is asked for.
function characterOf(item: Item): { text: string; kind: Kind } | undefined {
  if (item.bytes.length > 1) return { text: item.text, kind: shapeless(item.text.codePointAt(0)!) ? 'shapeless' : 'outside' };
  const byte = item.bytes[0];
  if (byte < 16 || BUTTONS.has(byte)) return undefined;
  if (byte >= 32 && byte <= 126) return { text: TEXT[byte], kind: 'ascii' };
  return { text: TEXT[byte], kind: byte >= 154 && byte <= 253 ? 'kana' : 'own' };
}

const isQuoted = (raw: string) => raw.startsWith('"') || raw.startsWith('\'');

// The text between the quotes or the long brackets of a literal, to its end where the closing one is missing, as in a
// literal that a file pasted in leaves open.
function bodyOf(raw: string): string {
  if (isQuoted(raw)) return raw.length > 1 && raw.endsWith(raw[0]) ? raw.slice(1, -1) : raw.slice(1);
  const open = /^\[(=*)\[/.exec(raw);
  if (open === null) return raw;
  const close = ']' + open[1] + ']', body = raw.slice(open[0].length);
  return body.length >= close.length && body.endsWith(close) ? body.slice(0, -close.length) : body;
}

interface LiteralItem extends Item { guessed?: true }

// The items of a literal's body as the text that it stands for, also where PICO-8 rewrote it (m7 flow Call 1): those of
// the text where the literal's bytes tell it, else each sequence that may be a character as that character, guessed.
function itemsOf(raw: string, known: ReadonlySet<string>): LiteralItem[] {
  const text = restoreToken(raw, known), items = read(bodyOf(text));
  const guesses = new Set(text === raw ? perhaps(raw, known) : []);
  if (guesses.size === 0) return items;
  return pieces(items).flatMap((piece): LiteralItem[] => {
    const char = rewritten(piece);
    return char !== undefined && guesses.has(char) ? [{ text: char, bytes: piece.bytes, own: false, guessed: true }] : read(piece.text);
  });
}

const byteOf = (item: Item | undefined) => (item !== undefined && item.bytes.length === 1 ? item.bytes[0] : -1);
const digitOf = (item: Item | undefined) => { const byte = byteOf(item); return byte >= 48 && byte <= 57 ? byte - 48 : undefined; };
// CONTROL: byte 6, which \^ gives, and which starts a control code of print.
const BACKSLASH = 92, CARET = 94, F = 102, CONTROL = 6;

// The characters of a literal with the font current where each is written. A code \^f1 to \^f9 in a quoted literal, or
// the character of byte 6 then f and a digit in any literal, makes the font of that code current to the literal's end
// or the next code; \^f0 and a code of no font change nothing (m7 Call 6). A code written \6f1 is not seen.
function writtenIn(raw: string, codes: readonly number[], known: ReadonlySet<string>): Written[] {
  const quoted = isQuoted(raw);
  const items = itemsOf(raw, known);
  const written: Written[] = [];
  let font: number | undefined;
  const take = (code: number | undefined) => { if (code !== undefined && code > 0 && codes.includes(code)) font = code; };
  for (let i = 0; i < items.length;) {
    const byte = byteOf(items[i]);
    if (quoted && byte === BACKSLASH) {
      const code = byteOf(items[i + 1]) === CARET && byteOf(items[i + 2]) === F ? digitOf(items[i + 3]) : undefined;
      take(code);
      i += code === undefined ? 2 : 4;
    } else if (byte === CONTROL && byteOf(items[i + 1]) === F && digitOf(items[i + 2]) !== undefined) {
      take(digitOf(items[i + 2]));
      i += 3;
    } else {
      const character = characterOf(items[i]);
      if (character !== undefined) written.push({ ...character, font, guessed: items[i].guessed === true });
      i++;
    }
  }
  return written;
}

// The escapes of one letter or sign, by the byte that PICO-8 holds for each.
const ESCAPED = new Map([['*', 1], ['#', 2], ['-', 3], ['|', 4], ['+', 5], ['^', 6], ['a', 7], ['b', 8], ['t', 9], ['n', 10], ['v', 11], ['f', 12], ['r', 13]]);

// The bytes that PICO-8 holds for a literal, its escapes read. A backslash before any other character gives that
// character, as before a quote or a line break.
function literalBytes(raw: string): number[] {
  const body = bodyOf(raw);
  // Lua leaves out a line break right after the opening bracket.
  if (!isQuoted(raw)) return bytesOf(body.replace(/^\n/, ''));
  const parts: number[][] = [];
  let at = 0;
  for (const escape of body.matchAll(/\\(?:x([0-9a-fA-F]{2})|([0-9]{1,3})|(z)[ \t\r\n\v\f]*|([\s\S]?))/g)) {
    const [all, hex, decimal, blanks, char] = escape;
    parts.push(bytesOf(body.slice(at, escape.index)));
    if (hex !== undefined) parts.push([parseInt(hex, 16)]);
    else if (decimal !== undefined) parts.push([Number(decimal) & 255]);
    else if (blanks === undefined) parts.push(ESCAPED.has(char) ? [ESCAPED.get(char)!] : bytesOf(char));
    at = escape.index + all.length;
  }
  return [...parts, bytesOf(body.slice(at))].flat();
}

const isStyled = (raw: string) => literalBytes(raw).some((byte, i, bytes) => byte === 2 || (byte === CONTROL && STYLES.has(bytes[i + 1])));

const byCodePoint = (chars: Iterable<string>) => [...chars].sort((a, b) => a.codePointAt(0)! - b.codePointAt(0)!);

// What the strings want of the fonts of the codes. known: the characters outside PICO-8's set that the generated file
// holds, by which more of a text that PICO-8 rewrote is told (m7 flow Call 1). Carts that include one file hold the same
// strings, so each is read once.
export function wanted(strings: readonly string[], codes: readonly number[], known: ReadonlySet<string>): Wanted {
  const literals = [...new Set(strings)], written = literals.map(raw => writtenIn(raw, codes, known));
  // A string of binary data holds every byte, and would bring a hundred kana into a Chinese game (m7 design).
  const kanaWanted = written.some(chars => chars.some(c => c.kind === 'kana')
    && chars.some(c => c.kind === 'outside' || c.kind === 'shapeless'));
  const isWanted = (c: Written) => c.kind === 'own' || c.kind === 'outside' || (c.kind === 'kana' && kanaWanted);
  const all = new Set(ASCII), outside = new Set<string>();
  const after = new Map(codes.map(code => [code, new Set<string>()]));
  for (const c of written.flat()) {
    if (isWanted(c)) all.add(c.text);
    // A guess is never reported as a character that a font lacks.
    if (c.kind === 'outside' && !c.guessed) outside.add(c.text);
    if (c.font !== undefined && (c.kind === 'ascii' || isWanted(c))) after.get(c.font)!.add(c.text);
  }
  return {
    styled: literals.some(isStyled),
    all: byCodePoint(all),
    outside,
    after: new Map([...after].map(([code, chars]) => [code, byCodePoint(chars)])),
  };
}
