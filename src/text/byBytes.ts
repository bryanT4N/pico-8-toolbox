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

// A piece as judge weighs it. char: the character whose UTF-8 its bytes are, where PICO-8 may have rewritten it.
// weight: the count of the bytes of that character, else of those from 0x9a up, PICO-8's kana, which speak against a
// text that PICO-8 rewrote. before: the piece that it follows.
interface Weighed { text: string; bytes: readonly number[]; char: string | undefined; weight: number; before: Weighed | undefined }
type Sequence = Weighed & { char: string };
const isSequence = (piece: Weighed): piece is Sequence => piece.char !== undefined;

// The pieces of a text, weighed; none of a text of ASCII alone, as most comments are, in which PICO-8 rewrote nothing.
function weigh(text: string): Weighed[] {
  if (!/[^\0-\x7f]/.test(text)) return [];
  const cut: Weighed[] = [];
  for (const piece of pieces(read(text))) {
    const char = rewritten(piece), kana = piece.char ? 0 : piece.bytes.filter(byte => byte >= 0x9a).length;
    cut.push({ text: piece.text, bytes: piece.bytes, char, weight: char === undefined ? kana : piece.bytes.length, before: cut.at(-1) });
  }
  return cut;
}
const weightOf = (cut: readonly Weighed[]) => cut.reduce((sum, piece) => sum + piece.weight, 0);

// How many times its bytes a clear character weighs.
const CLEAR = 8;
// One kana, PICO-8's own or one that it lacks; one katakana, or one of the marks ゛, ゜ and ー that follow one in a word.
const KANA = /^[\u3040-\u30ff]$/, KATAKANA = /^[\u309b\u309c\u30a0-\u30ff]$/;
// One character of Japanese text: signs, kana, Chinese characters, full-width forms and emoji. U+FE0E and U+FE0F, which
// follow a sign or an emoji, have no shape that a font could hold, so they are never known.
const JAPANESE = /^[\u2000-\u267f\u3000-\u30ff\u3200-\u33ff\u4e00-\u9fff\ufe0e\ufe0f\uff00-\uffef\u{1f300}-\u{1faff}]$/u;

// Which sequences of a text are its characters (taken), whether they weigh at least as much as the rest (carried), and
// whether one of them is clear or known (sure). PICO-8's kana make sequences by themselves: the last katakana of a word
// and two hiragana after it one of three bytes, as アイテムなし ends in those of 쮥; a katakana and a hiragana one of
// two, as トす; and two hiragana one below 0xcc, where Latin letters with accents lie, as れた has the bytes of é. So:
// - One is clear where it is a kana that PICO-8 lacks, as one with a voicing mark: its bytes are PICO-8's ネ and one of
//   ▒, 🐱 and ⬇️, which no kana text and hardly any data hold one after the other. One that is known is clear too, but
//   one of two bytes only if it ends in a sign of PICO-8's, which kana do not make, as × is れ❎.
// - Where a kana stands in the text, PICO-8's own or one that it lacks, one counts where it is clear or a character of
//   Japanese text.
// - Where none stands, each counts, as in Korean and Russian, but one below 0xcc only where it is known or the text
//   holds two that are not below, as a middle dot among Chinese.
// - Where anything is known, one of three bytes that is not known does not count right after a katakana if its last two
//   bytes are kana, as フにも in ナイフにもどる.
// - Where each that counts stands right after a katakana that PICO-8 did not rewrite and none is clear, all are ends of
//   words, as in ナイフかう, and none is taken. With nothing known this also leaves a rewritten クリア後 as it is.
function judge(text: string, known: ReadonlySet<string>) {
  const cut = weigh(text), sequences = cut.filter(isSequence);
  const isKatakana = (piece: Weighed | undefined) => piece !== undefined && KATAKANA.test(piece.char ?? piece.text);
  const isFirm = ({ bytes }: Sequence) => bytes.length > 2 || bytes[0] >= 0xcc;
  const isClear = ({ char, bytes }: Sequence) => KANA.test(char) || (known.has(char) && (bytes.length > 2 || bytes[1] < 0x9a));
  const isEndOfWord = ({ char, bytes, before }: Sequence) => known.size > 0 && !known.has(char)
    && bytes.length === 3 && bytes[1] >= 0x9a && bytes[2] >= 0x9a && isKatakana(before);
  const besideKana = cut.some(piece => KANA.test(piece.char ?? piece.text) || (!isSequence(piece) && piece.weight > 0));
  const many = sequences.filter(isFirm).length >= 2;
  const counted = sequences.filter(piece => !isEndOfWord(piece)
    && (besideKana ? isClear(piece) || JAPANESE.test(piece.char) : isFirm(piece) || many || known.has(piece.char)));
  const words = counted.every(piece => !isClear(piece) && isKatakana(piece.before) && piece.before?.char === undefined);
  const taken = words ? [] : counted;
  const weight = weightOf(taken) + (CLEAR - 1) * weightOf(taken.filter(isClear)), rest = weightOf(cut) - weightOf(taken);
  return { cut, taken, carried: weight >= rest, sure: taken.some(piece => isClear(piece) || known.has(piece.char)) };
}

// A string or comment with its characters back where it is a text that PICO-8 rewrote: where they carry it, and there
// are two of them or a sure one. A text whose bytes would change, as where an arrow comes to stand before a U+FE0F,
// stays.
export function restoreToken(text: string, known: ReadonlySet<string>): string {
  const { cut, taken, carried, sure } = judge(text, known);
  if (!carried || (taken.length < 2 && !sure)) return text;
  const characters = new Set<Weighed>(taken);
  const back = cut.map(piece => (characters.has(piece) ? piece.char : piece.text)).join('');
  return sameBytes(bytesOf(back), bytesOf(text)) ? back : text;
}

// The characters that a text may hold though restoreToken leaves it as it is, as a string of one Chinese character,
// which nothing else tells of: those of three bytes or four, as PICO-8's kana make one of two by themselves.
export function perhaps(text: string, known: ReadonlySet<string>): string[] {
  const { taken, carried } = judge(text, known);
  if (!carried || restoreToken(text, known) !== text) return [];
  return taken.filter(({ bytes }) => bytes.length > 2).map(({ char }) => char);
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
