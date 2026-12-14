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

// Whether a byte from 0x80 up is one of PICO-8's kana, of which the hiragana come first, and not one of its signs.
const isKana = (byte: number) => byte >= 0x9a;

// A piece as judge weighs it. outside: it is a character outside PICO-8's set as it stands. char: the character whose
// UTF-8 its bytes are, where PICO-8 may have rewritten it. weight: the count of the bytes of that character, else of its
// kana, which speak against a text that PICO-8 rewrote.
interface Weighed { text: string; bytes: readonly number[]; outside: boolean; char: string | undefined; weight: number }
type Sequence = Weighed & { char: string };
const isSequence = (piece: Weighed): piece is Sequence => piece.char !== undefined;
const weightOf = (cut: readonly Weighed[]) => cut.reduce((sum, piece) => sum + piece.weight, 0);

// The pieces of a text, weighed; one alone of a text in ASCII, as most comments are, in which PICO-8 rewrote nothing.
function weigh(text: string): Weighed[] {
  if (!/[^\0-\x7f]/.test(text)) return [{ text, bytes: [], outside: false, char: undefined, weight: 0 }];
  return pieces(read(text)).map(piece => {
    const char = rewritten(piece), kana = piece.char ? 0 : piece.bytes.filter(isKana).length;
    return { text: piece.text, bytes: piece.bytes, outside: piece.char, char, weight: char === undefined ? kana : piece.bytes.length };
  });
}

// How many times its bytes a clear character weighs.
const CLEAR = 8;
// KANA: one kana, PICO-8's own or one that it lacks. CHINESE: one Chinese character. EAST: one character besides kana that
// tells a text in Japanese or Chinese, as a Chinese one, 《 or ！. LATIN: one of Latin-1 beyond ASCII and the control
// characters, so a letter with an accent or a sign. MARK: one of its signs other than the four of SIGN, as © or £. FORM:
// U+200D, which joins two emoji, U+20E3, which puts a key around a digit, or U+FE0E or U+FE0F, which choose the form of one.
const KANA = /^[\u3040-\u30ff]$/, CHINESE = /^[\u4e00-\u9fff]$/, EAST = /^[\u3000-\u303f\u3200-\u33ff\u4e00-\u9fff\uff00-\uffef]$/;
const ASCII = /^[\x20-\x7e]$/, LETTER = /^[A-Za-z]$/, SIGN = /^[·×÷°]$/, MARK = /^[\u00a1-\u00af\u00b1-\u00b6\u00b8-\u00bf]$/;
const LATIN = /^[\u00a0-\u00ff]$/, FORM = /^[\u200d\u20e3\ufe0e\ufe0f]$/;

// The letters of everyday text in Greek, Cyrillic, Hebrew, Arabic and Armenian, as many as stand side by side.
const ALPHABETS = [/[\u0386-\u03ce]+/g, /[\u0400-\u045f\u0490\u0491]+/g, /[\u05d0-\u05ea]+/g,
  /[\u0621-\u064a\u067e\u0686\u0698\u06a9\u06af\u06cc]+/g, /[\u0531-\u0587]+/g];
// A word is two letters of an alphabet or more, not all of them the same, as サ♥サ♥サ♥ gives them.
const isWord = (run: string) => new Set(run).size > 1;

// What a text holds in these alphabets. letters: those of each alphabet that makes a word there. long: whether one of the
// words has three letters or more.
function lettersIn(cut: readonly Weighed[]): { letters: ReadonlySet<string>; long: boolean } {
  const text = cut.map(piece => piece.char ?? ' ').join('');
  const runs = ALPHABETS.map(alphabet => text.match(alphabet) ?? []).filter(found => found.some(isWord)).flat();
  return { letters: new Set(runs.join('')), long: runs.some(run => run.length > 2 && isWord(run)) };
}

// Whether a character is one of everyday Japanese text: of rows 1 to 47 of JIS X 0208, which hold the signs, the kana,
// the full-width forms and the 2,965 most common Chinese characters, or an emoji. Row 13 is left out: the standard leaves
// it empty and decoders fill it with ㍍ and its like, while キツネ♪♪ ends in the bytes of one. The rows are read at the
// first use.
let isInRows: ((char: string) => boolean) | undefined;
function isEveryday(char: string): boolean {
  isInRows ??= readRows();
  return isInRows(char) || /^[\u{1f300}-\u{1faff}]$/u.test(char);
}
function readRows(): (char: string) => boolean {
  const bytes: number[] = [];
  for (let row = 1; row <= 47; row++) if (row !== 13) for (let cell = 1; cell <= 94; cell++) bytes.push(0xa0 + row, 0xa0 + cell);
  try {
    // With —, − and 〜, as many programs write the signs for whose cells the decoder gives ―, － and ～.
    const rows = new Set('—−〜' + new TextDecoder('euc-jp').decode(Uint8Array.from(bytes)));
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
// between two Chinese characters; another sign, as in ©2024, after a character of ASCII, which the opening quote is too.
function isPlaced(char: string, before: string, after: string): boolean {
  if (MARK.test(char)) return ASCII.test(before);
  if (!SIGN.test(char)) return LETTER.test(before) || LETTER.test(after);
  return ASCII.test(before) || /^[A-Za-z0-9\uff10-\uff19]$/.test(after) || (CHINESE.test(before) && CHINESE.test(after));
}

// A string or comment of a code, with its offset there and its pieces.
interface Text { start: number; text: string; comment: boolean; cut: readonly Weighed[] }
// back: the text with its characters back, or as it is where nothing tells that PICO-8 rewrote it. certain: it can be
// nothing else than rewritten text, as no character outside PICO-8's set stands in it and it holds a kana that PICO-8
// lacks; or, where no kana stands in it, characters of three bytes or four that make six bytes or more, or a word of three
// letters or more; or anything in a plain code. kana: a kana stands in it. sequences: how many of its pieces may be a
// character. told: one of them is none that a text in kana makes.
interface Judged { back: string; certain: boolean; kana: boolean; sequences: number; told: boolean }

// Which sequences of a text are its characters, and whether they carry it. PICO-8's kana make sequences by themselves:
// the last katakana of a word and two hiragana after it one of three bytes, as アイテムなし ends in those of 쮥; a
// katakana and a hiragana a pair, as カか has those of џ; two hiragana a low pair, which starts below 0xcc, as れた has
// those of é. PICO-8's signs after a katakana do too: ライフ♥♥ ends in the bytes of 燇, and ウ⬆️ has those of Δ. So:
// - One is clear where it is known, and where it is a kana that PICO-8 lacks, as one with a voicing mark: its bytes are
//   PICO-8's ネ and one of ▒, 🐱 and ⬇️, which no kana text and hardly any data hold one after the other. U+200D, U+20E3,
//   U+FE0E and U+FE0F are clear too, as no text holds their ヌ█♪, ヌ⬇️こ, ヤま🅾️ and ヤま◆, and no font holds them to make
//   them known. A clear one counts.
// - Where no kana stands in the text, PICO-8's own outside a sequence or one that it lacks, one of three bytes or four
//   counts, as in Chinese and Korean, and a pair where its alphabet makes a word in the text, as in Russian. カか キき
//   and アは1 イは2, as tables and choices are written, make none.
// - Where a kana stands, one that is not clear counts only in a comment, whose characters no generated file tells, or
//   where nothing is known at all, and only with three bytes or four, as a character of everyday Japanese text.
// - A low pair, a letter with an accent or a sign as × or ©, counts where it is known or beside two others that count. But
//   in a text with kana, Chinese characters or full-width forms it has to be placed as such a character is, and one that
//   is not known counts only as · × ÷ or °, and where no kana stands: 倒れた！ has the bytes of é.
// - One that is not known and has … alone after its first byte, as 吐 is ハ……, may be a laugh or a sigh. It counts nowhere
//   with three bytes, and with two only beside others, as А, オ…, starts many a Russian word.
// The characters carry the text where they weigh at least as much as what is left, and where there are two of them or a
// clear one.
// plain: PICO-8 rewrote text of the code, and no kana stands in any of it, so that it is in no language with kana, as
// restoreTokens tells. Then each pair and each sigh counts too, in a text with Chinese characters or full-width forms a low
// pair only where it is placed as above and is known or one of · × ÷ °; and one character alone carries its text, as 是.
function judge({ text, comment, cut }: Text, known: ReadonlySet<string>, plain: boolean): Judged {
  const sequences = cut.filter(isSequence), reads = (piece: Weighed | undefined) => piece?.char ?? piece?.text ?? '';
  const lacked = sequences.some(({ char }) => KANA.test(char));
  const kana = lacked || cut.some(piece => !isSequence(piece) && (piece.weight > 0 || KANA.test(piece.text)));
  const east = kana || cut.some(piece => EAST.test(reads(piece)));
  const isClear = ({ char }: Sequence) => known.has(char) || KANA.test(char) || FORM.test(char);
  const isLow = ({ bytes }: Sequence) => bytes[0] < 0xcc;
  const isSigh = ({ char, bytes }: Sequence) => !plain && !known.has(char) && bytes.slice(1).every(byte => byte === 0x90);
  const { letters, long } = lettersIn(cut);
  const highCounts = (piece: Sequence) => {
    if (isClear(piece)) return true;
    if (piece.bytes.length === 2) return !kana && (plain || letters.has(piece.char));
    return !isSigh(piece) && (!kana || ((comment || known.size === 0) && isEveryday(piece.char)));
  };
  // Whether the code, or two others in the text, speak for a low pair.
  const backed = plain || sequences.filter(piece => !isLow(piece) && highCounts(piece)).length >= 2;
  const isInPlace = ({ char }: Sequence, i: number) => isPlaced(char, reads(cut[i - 1]), reads(cut[i + 1]));
  const lowCounts = (piece: Sequence, i: number) => (east
    ? isInPlace(piece, i) && (known.has(piece.char) || (SIGN.test(piece.char) && !kana && backed))
    : known.has(piece.char) || backed);
  const counts = (piece: Sequence, i: number) => (isLow(piece) ? lowCounts(piece, i) : highCounts(piece));
  const counted = cut.filter((piece, i): piece is Sequence => isSequence(piece) && counts(piece, i));
  const taken = counted.every(isSigh) ? [] : counted, characters = new Set<Weighed>(taken);
  const weight = weightOf(taken) + (CLEAR - 1) * weightOf(taken.filter(isClear)), rest = weightOf(cut) - weightOf(taken);
  const carried = weight >= rest && (plain || taken.length >= 2 || taken.some(isClear));
  const back = carried ? cut.map(piece => (characters.has(piece) ? piece.char : piece.text)).join('') : text;
  // A katakana and two signs prove nothing, as ヘ♥♥ヘ♥♥ is a laugh, nor do they tell.
  const holdsHiragana = ({ bytes }: Sequence) => bytes.length > 2 && bytes.slice(1).some(isKana);
  const proven = weightOf(taken.filter(({ bytes }) => bytes.length > 2)) >= 6 && taken.some(holdsHiragana);
  // Whether a sequence is none that a text in kana makes, as わに and わし make ů and ť. A low pair is none where it is of
  // LATIN and two letters of ASCII stand side by side in the text, as in È finita and ¡Hola!, or where it is a letter with an
  // accent or one of · × ÷ ° and stands in its place. One of FORM says nothing, as ♥️ stands beside わに in any game.
  const inAscii = /[A-Za-z]{2}/.test(text);
  const tells = (piece: Sequence, i: number) => (isLow(piece)
    ? !isSigh(piece) && ((inAscii && LATIN.test(piece.char)) || (!MARK.test(piece.char) && isInPlace(piece, i)))
    : holdsHiragana(piece) && !FORM.test(piece.char));
  return {
    // The bytes would change where an arrow came to stand before a U+FE0F.
    back: back === text || sameBytes(bytesOf(back), bytesOf(text)) ? back : text,
    certain: !cut.some(piece => piece.outside) && (plain || lacked || (!kana && (proven || long))),
    kana,
    sequences: sequences.filter(piece => !isSigh(piece)).length,
    told: letters.size > 0 || cut.some((piece, i) => isSequence(piece) && tells(piece, i)),
  };
}

// The code with each string and comment restored as a whole. known: the characters outside PICO-8's set that the cart is
// known to hold. stays: whether the line of that index is left as it is. saved: whether PICO-8 can have written the code
// as it was read, before anything was put back. Any other code was written, or continued after a save, by its author: a
// text of it that holds a character outside PICO-8's set is theirs as it stands, and another comes back only where it is
// certain.
export function restoreTokens(code: string, known: ReadonlySet<string>, stays: (line: number) => boolean, saved: boolean): string {
  const texts = tokensOf(code).map(({ kind, start, end }): Text => {
    const text = code.slice(start, end);
    return { start, text, comment: kind === 'comment', cut: weigh(text) };
  });
  const judged = texts.map(text => judge(text, known, false));
  // Whether PICO-8 surely rewrote text of the code: it saved it with two sequences or more that are no sigh, one of which no
  // kana make, or a text is certain.
  const isRewritten = saved
    ? judged.reduce((sum, { sequences }) => sum + sequences, 0) >= 2 && judged.some(({ told }) => told)
    : judged.some(({ certain }) => certain);
  const plain = isRewritten && !judged.some(({ kana }) => kana);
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
