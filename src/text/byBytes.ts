// The text of code that PICO-8 rewrote, told by the bytes of each string and comment alone (m7 flow Call 8, findings 48
// and 52). PICO-8 reads the same bytes whether or not a piece is written as its character, so a wrong guess alone
// changes no game. But it makes an odd character of PICO-8's own kana or of data in the developer's source, and once
// wanted has brought its glyph into a font, the generated print draws it in their place. known, in every function here:
// the characters outside PICO-8's set that the cart is known to hold, as its generated file does.
import { tokensOf } from '../code/tokens';
import { bytesOf, read, sameBytes } from './p8scii';
import { Piece, pieces } from './restore';

const UTF8 = new TextDecoder();

// The character whose UTF-8 the bytes of a piece of PICO-8's own characters are, where PICO-8 holds it as those bytes
// and not as one of its own; undefined for any other piece.
export function rewritten(piece: Piece): string | undefined {
  if (piece.char || piece.bytes.length === 1) return undefined;
  const char = UTF8.decode(new Uint8Array(piece.bytes));
  return sameBytes(bytesOf(char), piece.bytes) ? char : undefined;
}

// A piece as judge weighs it. char: the character that it may be, strong by three bytes or four, weak by two that start
// below 0xcc. weight: the count of the bytes of the character, else of those from 0x9a up, PICO-8's kana, which speak
// against a text that PICO-8 rewrote.
interface Weighed { text: string; char: string | undefined; strong: boolean; weak: boolean; weight: number }

// The pieces of a text, weighed; none of a text of ASCII alone, as most comments are, in which PICO-8 rewrote nothing.
function weigh(text: string): Weighed[] {
  if (!/[^\0-\x7f]/.test(text)) return [];
  return pieces(read(text)).map(piece => {
    const char = rewritten(piece), bytes = piece.bytes;
    const strays = piece.char ? 0 : bytes.filter(byte => byte >= 0x9a).length;
    const strong = bytes.length > 2, weak = bytes.length === 2 && bytes[0] < 0xcc;
    return { text: piece.text, char, strong, weak, weight: char === undefined ? strays : bytes.length };
  });
}

// How many times its bytes a clear character weighs.
const CLEAR = 8;
// One kana, PICO-8's own or one that it lacks; one katakana, or one of the marks ゛, ゜ and ー that follow one in a word.
const KANA = /^[\u3040-\u30ff]$/, KATAKANA = /^[\u309b\u309c\u30a0-\u30ff]$/;

// Which pieces of a text are its characters (taken), whether they weigh at least as much as the rest (carried), and
// whether one of them is clear or known (sure).
// - Data seldom make a strong one, but the last katakana of a word makes one with two hiragana after it, as in
//   アイテムなし and ゲームなし, which PICO-8 never rewrote. So where every strong one stands right after a katakana and
//   none is clear, none is a character; with nothing known this also leaves a rewritten クリア後 as it is.
// - Two bytes are a pair that PICO-8's kana make by themselves, as トす, so they are a character only where no other kana
//   stands in the text, as in Russian. A weak pair, where Latin letters with accents lie, is made of hiragana alone, as
//   れた; it must besides be known, or stand beside two others, as a middle dot among Chinese.
// - A strong one is clear where it is known, and where it is a kana that PICO-8 lacks, as one with a voicing mark: its
//   bytes are PICO-8's ネ and one of ▒, 🐱 and ⬇️, which no kana text and hardly any data hold one after the other.
function judge(text: string, known: ReadonlySet<string>) {
  const cut = weigh(text);
  const isClear = ({ char, strong }: Weighed) => char !== undefined && strong && (known.has(char) || KANA.test(char));
  const isKatakana = (piece: Weighed | undefined) => piece !== undefined && piece.char === undefined && KATAKANA.test(piece.text);
  const words = cut.every((piece, i) => piece.char === undefined || !piece.strong || (isKatakana(cut[i - 1]) && !isClear(piece)));
  const alone = cut.every(piece => piece.char !== undefined || (piece.weight === 0 && !KANA.test(piece.text)));
  const many = cut.filter(piece => piece.char !== undefined && !piece.weak).length >= 2;
  const isTaken = ({ char, strong, weak }: Weighed) => char !== undefined && (strong ? !words : alone && (!weak || many || known.has(char)));
  const taken = cut.filter(isTaken);
  const weight = taken.reduce((sum, piece) => sum + piece.weight * (isClear(piece) ? CLEAR : 1), 0);
  const rest = cut.reduce((sum, piece) => sum + (isTaken(piece) ? 0 : piece.weight), 0);
  return { cut, isTaken, taken, carried: weight >= rest, sure: taken.some(piece => isClear(piece) || known.has(piece.char!)) };
}

// A string or comment with its characters back where it is a text that PICO-8 rewrote: where they carry it, and there
// are two of them or a sure one. A text whose bytes would change, as where an arrow comes to stand before a U+FE0F,
// stays.
export function restoreToken(text: string, known: ReadonlySet<string>): string {
  const { cut, isTaken, taken, carried, sure } = judge(text, known);
  if (!carried || (taken.length < 2 && !sure)) return text;
  const back = cut.map(piece => (isTaken(piece) ? piece.char : piece.text)).join('');
  return sameBytes(bytesOf(back), bytesOf(text)) ? back : text;
}

// The characters that a text may hold though restoreToken leaves it as it is, as a string of one Chinese character,
// which nothing else tells of: the strong ones, as PICO-8's kana make a pair by themselves.
export function perhaps(text: string, known: ReadonlySet<string>): string[] {
  const { taken, carried } = judge(text, known);
  if (!carried || restoreToken(text, known) !== text) return [];
  return taken.filter(piece => piece.strong).map(piece => piece.char!);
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
