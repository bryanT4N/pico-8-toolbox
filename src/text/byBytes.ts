// The text of code that PICO-8 rewrote, told by the bytes of its strings and comments (m7 flow Call 8, findings 57).
// PICO-8 reads the same bytes whether or not a piece is written as its character, so a wrong guess alone changes no
// game. But it makes an odd character of PICO-8's own kana or of data in the developer's source, and the fonts then draw
// it.
import { tokensOf } from '../code/tokens';
import { bytesOf, read, sameBytes } from './p8scii';
import { Piece, pieces } from './restore';

const UTF8 = new TextDecoder();

// Whether PICO-8 can have written the code: it writes a cart's whole code at once and leaves no character outside its
// set.
export function isSaved(code: string): boolean {
  return read(code).every(item => item.bytes.length === 1);
}

// The character whose UTF-8 the bytes of a piece of PICO-8's own characters are, where PICO-8 holds it as those bytes
// and not as one of its own; undefined for any other piece.
function rewritten(piece: Piece): string | undefined {
  if (piece.char || piece.bytes.length === 1) return undefined;
  const char = UTF8.decode(new Uint8Array(piece.bytes));
  return sameBytes(bytesOf(char), piece.bytes) ? char : undefined;
}

// A piece as judge weighs it. outside: it is a character outside PICO-8's set as it stands. char: the character whose
// UTF-8 its bytes are, where PICO-8 may have rewritten it. weight: the count of the bytes of that character, else of
// those from 0x9a up, PICO-8's kana, which speak against a text that PICO-8 rewrote.
interface Weighed { text: string; bytes: readonly number[]; outside: boolean; char: string | undefined; weight: number }
type Sequence = Weighed & { char: string };
const isSequence = (piece: Weighed): piece is Sequence => piece.char !== undefined;
const weightOf = (cut: readonly Weighed[]) => cut.reduce((sum, piece) => sum + piece.weight, 0);

// The pieces of a text, weighed; one alone of a text in ASCII, as most comments are, in which PICO-8 rewrote nothing.
function weigh(text: string): Weighed[] {
  if (!/[^\0-\x7f]/.test(text)) return [{ text, bytes: [], outside: false, char: undefined, weight: 0 }];
  return pieces(read(text)).map(piece => {
    const char = rewritten(piece), kana = piece.char ? 0 : piece.bytes.filter(byte => byte >= 0x9a).length;
    return { text: piece.text, bytes: piece.bytes, outside: piece.char, char, weight: char === undefined ? kana : piece.bytes.length };
  });
}

// How many times its bytes a clear character weighs.
const CLEAR = 8;
// KANA: one kana, PICO-8's own or one that it lacks. CHINESE: one Chinese character. EAST: one character besides kana that
// tells a text in Japanese or Chinese, as a Chinese one, 《 or ！.
const KANA = /^[\u3040-\u30ff]$/, CHINESE = /^[\u4e00-\u9fff]$/, EAST = /^[\u3000-\u303f\u3200-\u33ff\u4e00-\u9fff\uff00-\uffef]$/;
const LETTER = /^[A-Za-z]$/, SIGN = /^[·×÷°]$/;

// Whether a character is one of everyday Japanese text: of rows 1 to 47 of JIS X 0208, which hold the signs, the kana,
// the full-width forms and the 2,965 most common Chinese characters, or an emoji, or the U+FE0E or U+FE0F after one. Row
// 13 is left out: the standard leaves it empty and decoders fill it with ㍍ and its like, while キツネ♪♪ ends in the
// bytes of one. The rows are read at the first use.
let isInRows: ((char: string) => boolean) | undefined;
function isEveryday(char: string): boolean {
  isInRows ??= readRows();
  return isInRows(char) || /^[\ufe0e\ufe0f\u{1f300}-\u{1faff}]$/u.test(char);
}
function readRows(): (char: string) => boolean {
  const bytes: number[] = [];
  for (let row = 1; row <= 47; row++) if (row !== 13) for (let cell = 1; cell <= 94; cell++) bytes.push(0xa0 + row, 0xa0 + cell);
  try {
    const rows = new Set(new TextDecoder('euc-jp').decode(Uint8Array.from(bytes)));
    // What an empty cell gives.
    rows.delete('\ufffd');
    return char => rows.has(char);
  } catch {
    // A runtime without this decoder: every sign, Chinese character and full-width form.
    return char => /^[\u2000-\u267f\u3000-\u303f\u4e00-\u9fff\uff00-\uffef]$/.test(char);
  }
}

// Whether a low character, as judge calls it, stands between two others as it does in a text of Japanese or Chinese: a
// letter with an accent beside a letter of ASCII; · × ÷ or ° after a character of ASCII, before a letter or a digit, or
// between two Chinese characters.
function isPlaced(char: string, before: string, after: string): boolean {
  if (!SIGN.test(char)) return LETTER.test(before) || LETTER.test(after);
  return /^[\x20-\x7e]$/.test(before) || /^[A-Za-z0-9\uff10-\uff19]$/.test(after) || (CHINESE.test(before) && CHINESE.test(after));
}

// A string or comment of a code, with its offset there and its pieces.
interface Text { start: number; text: string; comment: boolean; cut: readonly Weighed[] }
// back: the text with its characters back, or as it is where nothing tells that PICO-8 rewrote it. certain: it can be
// nothing else than rewritten text. kana: a kana stands in it. sequences: how many of its pieces may be a character.
interface Judged { back: string; certain: boolean; kana: boolean; sequences: number }

// Which sequences of a text are its characters, and whether they carry it. PICO-8's kana make sequences by themselves:
// the last katakana of a word and two hiragana after it one of three bytes, as アイテムなし ends in those of 쮥; a
// katakana and a hiragana one of two, as トす; two hiragana a low one, of two bytes that starts below 0xcc, as れた has
// the bytes of é. PICO-8's signs after a katakana do too, as ライフ♥♥ ends in the bytes of 燇. So:
// - One is clear where it is known, and where it is a kana that PICO-8 lacks, as one with a voicing mark: its bytes are
//   PICO-8's ネ and one of ▒, 🐱 and ⬇️, which no kana text and hardly any data hold one after the other.
// - Where a kana stands in the text, PICO-8's own outside a sequence or one that it lacks, one that is not low counts
//   where it is clear. In a comment, whose characters no generated file tells, and where nothing is known at all, one of
//   three bytes or four counts also where it is a character of everyday Japanese text.
// - Where no kana stands, each that is not low counts, as in Chinese, Korean and Russian.
// - A low one, a letter with an accent or one of · × ÷ °, counts where it is known or beside two that are not low. But in
//   a text with kana, Chinese characters or full-width forms it has to be placed as such a character is, and one that is
//   not known counts only as one of the four signs, and where no kana stands: 倒れた！ has the bytes of é.
// - One that is not known and has … alone after its first byte, as 吐 is ハ……, may be a laugh or a sigh. It counts nowhere
//   with three bytes, and with two only beside others, as А, オ…, starts many a Russian word.
// The characters carry the text where they weigh at least as much as what is left, and where there are two of them or a
// clear one.
// plain: PICO-8 saved the code, no kana stands in any of its strings and comments, and they hold two sequences or more that
// are no sigh. Then its text is in no language with kana: every sequence counts, but a low one beside Chinese characters or
// full-width forms only where it is placed as such a character is, and one alone carries its text, as 是.
function judge({ text, comment, cut }: Text, known: ReadonlySet<string>, plain: boolean): Judged {
  const sequences = cut.filter(isSequence), reads = (piece: Weighed | undefined) => piece?.char ?? piece?.text ?? '';
  const lacked = sequences.some(({ char }) => KANA.test(char));
  const kana = lacked || cut.some(piece => !isSequence(piece) && (piece.weight > 0 || KANA.test(piece.text)));
  const east = kana || cut.some(piece => EAST.test(reads(piece)));
  const isClear = ({ char }: Sequence) => known.has(char) || KANA.test(char);
  const isLow = ({ bytes }: Sequence) => bytes[0] < 0xcc;
  const isSigh = ({ char, bytes }: Sequence) => !plain && !known.has(char) && bytes.slice(1).every(byte => byte === 0x90);
  const many = sequences.filter(piece => !isLow(piece)).length >= 2;
  const counts = (piece: Sequence, before: string, after: string) => {
    const { char, bytes } = piece;
    if (isLow(piece)) {
      const told = plain || known.has(char);
      return east ? isPlaced(char, before, after) && (told || (SIGN.test(char) && !kana && many)) : told || many;
    }
    if (bytes.length > 2 && isSigh(piece)) return false;
    return !kana || isClear(piece) || ((comment || known.size === 0) && bytes.length > 2 && isEveryday(char));
  };
  const counted = cut.filter((piece, i): piece is Sequence => isSequence(piece) && counts(piece, reads(cut[i - 1]), reads(cut[i + 1])));
  const taken = counted.every(isSigh) ? [] : counted, characters = new Set<Weighed>(taken);
  const weight = weightOf(taken) + (CLEAR - 1) * weightOf(taken.filter(isClear)), rest = weightOf(cut) - weightOf(taken);
  const carried = weight >= rest && (plain || taken.length >= 2 || taken.some(isClear));
  const back = carried ? cut.map(piece => (characters.has(piece) ? piece.char : piece.text)).join('') : text;
  return {
    // The bytes would change where an arrow came to stand before a U+FE0F.
    back: back === text || sameBytes(bytesOf(back), bytesOf(text)) ? back : text,
    certain: !cut.some(piece => piece.outside) && (lacked || (!kana && weightOf(taken) >= 6)),
    kana,
    sequences: sequences.filter(piece => !isSigh(piece)).length,
  };
}

// The code with each string and comment restored as a whole. known: the characters outside PICO-8's set that the cart is
// known to hold. stays: whether the line of that index is left as it is. saved: whether PICO-8 can have written the code
// as it was read, before anything was put back. Any other code was written, or continued after a save, by its author: a
// text of it that holds a character outside PICO-8's set is theirs as it stands, and another comes back only where it can
// be nothing else, with a kana that PICO-8 lacks, or with characters of six bytes or more and no kana beside them.
export function restoreTokens(code: string, known: ReadonlySet<string>, stays: (line: number) => boolean, saved: boolean): string {
  const texts = tokensOf(code).map(({ kind, start, end }): Text => {
    const text = code.slice(start, end);
    return { start, text, comment: kind === 'comment', cut: weigh(text) };
  });
  const judged = texts.map(text => judge(text, known, false));
  const plain = saved && !judged.some(({ kana }) => kana) && judged.reduce((sum, { sequences }) => sum + sequences, 0) >= 2;
  let out = '', at = 0, line = 0;
  for (const [k, token] of texts.entries()) {
    const { start, text } = token, { back, certain } = plain ? judge(token, known, true) : judged[k];
    const between = code.slice(at, start), rows = text.split('\n'), restored = (saved || certain ? back : text).split('\n');
    line += between.split('\n').length - 1;
    const first = line;
    out += between + rows.map((row, i) => (stays(first + i) ? row : restored[i])).join('\n');
    line += rows.length - 1;
    at = start + text.length;
  }
  return out + code.slice(at);
}
