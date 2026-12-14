// The text of code that PICO-8 rewrote, told by the bytes of each string and comment alone (m7 flow Call 8, findings
// 48). PICO-8 reads the same bytes whether or not a piece is written as its character, so a wrong guess changes no game;
// what it must not do is make odd characters of PICO-8's own kana or of data in the developer's source.
import { tokensOf } from '../code/tokens';
import { bytesOf, read, sameBytes } from './p8scii';
import { Piece, pieces } from './restore';

const UTF8 = new TextDecoder();
const NONE: ReadonlySet<string> = new Set();

// The character whose UTF-8 the bytes of a piece of PICO-8's own characters are, where PICO-8 holds it as those bytes
// and not as one of its own; undefined for any other piece.
export function rewritten(piece: Piece): string | undefined {
  if (piece.char || piece.bytes.length === 1) return undefined;
  const char = UTF8.decode(new Uint8Array(piece.bytes));
  return sameBytes(bytesOf(char), piece.bytes) ? char : undefined;
}

// A piece as the rules weigh it. char: the character that it may be. weak: a pair of bytes that starts below 0xcc, as
// that of a Latin letter with an accent, which PICO-8's hiragana make by themselves. weight: the count of the bytes of
// the character, else of those from 0x9a up, PICO-8's kana, which speak against a text that PICO-8 rewrote.
interface Weighed { text: string; char: string | undefined; weak: boolean; weight: number }

// The pieces of a text, weighed; none of a text of ASCII alone, as most comments are, in which PICO-8 rewrote nothing.
function weigh(text: string): Weighed[] {
  if (!/[^\0-\x7f]/.test(text)) return [];
  return pieces(read(text)).map(piece => {
    const char = rewritten(piece), bytes = piece.bytes;
    const strays = piece.char ? 0 : bytes.filter(byte => byte >= 0x9a).length;
    return { text: piece.text, char, weak: bytes.length === 2 && bytes[0] < 0xcc, weight: char === undefined ? strays : bytes.length };
  });
}
const weightOf = (cut: readonly Weighed[]) => cut.reduce((sum, piece) => sum + piece.weight, 0);
const isStrong = (piece: Weighed): piece is Weighed & { char: string } => piece.char !== undefined && !piece.weak;

// A string or comment with its characters back where it is a text that PICO-8 rewrote: where the characters weigh at
// least as much as the rest, and there are two of them or one that is known. known: the characters outside PICO-8's set
// that the cart is known to hold. A weak one counts, and comes back, where it is known, and where the text holds two
// strong ones and nothing that speaks against them, as a middle dot among Chinese. A text whose bytes would change, as
// where an arrow comes to stand before a U+FE0F, stays.
export function restoreToken(text: string, known: ReadonlySet<string>): string {
  const cut = weigh(text);
  const plain = cut.filter(isStrong).length >= 2 && cut.every(piece => piece.char !== undefined || piece.weight === 0);
  const isTaken = ({ char, weak }: Weighed) => char !== undefined && (!weak || plain || known.has(char));
  const taken = cut.filter(isTaken);
  if (taken.length < 2 && !taken.some(({ char }) => known.has(char!))) return text;
  if (weightOf(taken) < weightOf(cut.filter(piece => !isTaken(piece)))) return text;
  const back = cut.map(piece => (isTaken(piece) ? piece.char : piece.text)).join('');
  return sameBytes(bytesOf(back), bytesOf(text)) ? back : text;
}

// The characters that a text may hold though restoreToken, with none known, leaves it as it is, as a string of one
// Chinese character, which nothing else tells of: its strong ones, where they weigh at least as much as the rest.
export function perhaps(text: string): string[] {
  const cut = weigh(text), strong = cut.filter(isStrong);
  if (strong.length === 0 || weightOf(strong) < weightOf(cut.filter(piece => !isStrong(piece)))) return [];
  return restoreToken(text, NONE) === text ? strong.map(piece => piece.char) : [];
}

// The code with each string and comment restored as a whole. stays: whether the line of that index in the code is left
// as it is.
export function restoreTokens(code: string, known: ReadonlySet<string>, stays: (line: number) => boolean): string {
  let out = '', at = 0, line = 0;
  for (const { start, end } of tokensOf(code)) {
    const before = code.slice(at, start), token = code.slice(start, end);
    line += before.split('\n').length - 1;
    const first = line, rows = token.split('\n'), back = restoreToken(token, known).split('\n');
    out += before + rows.map((row, k) => (stays(first + k) ? row : back[k])).join('\n');
    line += rows.length - 1;
    at = end;
  }
  return out + code.slice(at);
}
