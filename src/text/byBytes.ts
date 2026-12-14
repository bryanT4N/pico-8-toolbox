// Text that PICO-8 rewrote, brought back by the bytes of a code's strings and comments alone (m7 flow Call 8, findings 57).
//
// PICO-8 holds code as bytes. A character outside its set, as 你, goes in as the bytes of its UTF-8, and a save writes each
// of them as a character of the set, here ノやき. This file puts such characters back. It has to guess: the set holds kana,
// and kana side by side can have the bytes of a character by chance. PICO-8 reads the same bytes either way, so a wrong
// guess alone changes no game. But it writes an odd character over the developer's own kana or data, and the fonts then
// draw it.
//
// The bytes from 0x80 up:
//
//   byte          in PICO-8's set       in UTF-8
//   0x80 to 0x99  signs, █ to ▥         a later byte
//   0x9a to 0xbf  hiragana, あ to よ     a later byte
//   0xc2 to 0xcb  hiragana, る to ょ     the first of two: a Latin letter with an accent, or a sign as × and ©
//   0xcc to 0xdf  katakana, ア to ト     the first of two: a letter of another alphabet, as Я
//   0xe0 to 0xef  katakana, ナ to ヤ     the first of three: a Chinese or Korean character, a kana the set lacks, most signs
//   0xf0 to 0xf4  katakana, ユ to ル     the first of four: an emoji or a rare Chinese character
//   the others    ら, り, レ to ョ, ◜, ◝  none
//
// So れた, the end of many a verb, has the bytes of é, カか those of џ, and アイテムなし ends in those of 쮥. Signs after a
// katakana do it too: ライフ♥♥ ends in the bytes of 燇, and ウ⬆️ has those of Δ.
//
// The terms:
//
// - A text: one string or comment of the code.
// - A sequence: characters of the set side by side whose bytes are the UTF-8 of one character outside it, its original. A
//   text is cut into its sequences and the characters between them, its pieces.
// - A low pair: a sequence of two that starts with る to ょ, as れた. Two hiragana make one, so text in kana is full of them.
// - A kana stands in a text: one of the set that is in no sequence, or one that the set lacks, as ガ and ー, as it is or as
//   a sequence. The text is then taken for Japanese, and its sequences may be kana as well.
// - A character is known where the cart is known to hold it, as from its generated file.
// - A clear sequence: one whose original is known, is a kana that the set lacks, or is a part of an emoji. One alone can
//   carry a text.
// - A sigh: a sequence with … (0x90) alone after its first character whose original is not known. ハ……, a laugh, has the
//   bytes of 吐, and オ…, a gasp, those of А.
//
// The order of the work: stateOf tells, of the code as it was read, whether PICO-8 can have written it (saved) and whether
// its text is in no language with kana (plain). restoreTokens then goes through the strings and comments: textsOf cuts each
// into its pieces, charactersOf picks the sequences that are its characters, and restored puts these back where they carry
// the text.
import { tokensOf } from '../code/tokens';
import { bytesOf, read, sameBytes } from './p8scii';
import { Piece, pieces } from './restore';

// A piece of a text. outside: it is a character outside PICO-8's set as it stands. original: that of a sequence. weight: of
// a sequence the count of its bytes; of any other piece the count of the set's kana in it, which speak against a text that
// PICO-8 rewrote.
interface Weighed { text: string; bytes: readonly number[]; outside: boolean; original: string | undefined; weight: number }
type Sequence = Weighed & { original: string };
const isSequence = (piece: Weighed): piece is Sequence => piece.original !== undefined;
const weightOf = (cut: readonly Weighed[]) => cut.reduce((sum, piece) => sum + piece.weight, 0);
// What a piece reads, a sequence as its original.
const reads = (piece: Weighed | undefined) => piece?.original ?? piece?.text ?? '';
// The set's kana, あ to ョ.
const isKana = (byte: number) => byte >= 0x9a && byte <= 0xfd;

const UTF8 = new TextDecoder();

// The original of a piece, undefined where it is no sequence. ネ🐱け, one piece with the bytes of ア, is none: PICO-8 holds ア
// as one byte of its own and never writes it so.
function originalOf({ char: outside, bytes }: Piece): string | undefined {
  if (outside || bytes.length === 1) return undefined;
  const original = UTF8.decode(new Uint8Array(bytes));
  return sameBytes(bytesOf(original), bytes) ? original : undefined;
}

// The pieces of a text; one alone of a text in ASCII, as most comments are, in which PICO-8 rewrote nothing.
function weigh(text: string): Weighed[] {
  if (!/[^\0-\x7f]/.test(text)) return [{ text, bytes: [], outside: false, original: undefined, weight: 0 }];
  return pieces(read(text)).map(piece => {
    const { bytes, char: outside } = piece, original = originalOf(piece);
    const weight = original !== undefined ? bytes.length : outside ? 0 : bytes.filter(isKana).length;
    return { text: piece.text, bytes, outside, original, weight };
  });
}

// Classes of one character each. KANA: a kana, the set's own or one that it lacks. EAST: one that tells a text in Japanese
// or Chinese as well: a Chinese character, a sign as 《 or ㎏, or a full-width form as ！.
const KANA = /^[\u3040-\u30ff]$/, CHINESE = /^[\u4e00-\u9fff]$/;
const EAST = /^[\u3000-\u303f\u3200-\u33ff\u4e00-\u9fff\uff00-\uffef]$/;
// LATIN: one of Latin-1 beyond ASCII, a letter with an accent or a sign. Of its signs SIGN holds the four that stand between
// Chinese characters or before a digit too, as in 字形·数据 and 剑×5, and MARK the others, as © and £.
const ASCII = /^[\x20-\x7e]$/, LETTER = /^[A-Za-z]$/, LATIN = /^[\u00a0-\u00ff]$/;
const SIGN = /^[·×÷°]$/, MARK = /^[\u00a1-\u00af\u00b1-\u00b6\u00b8-\u00bf]$/;
// What joins two emoji, puts a key around a digit, or chooses the form of a sign, as in ♥️. No font holds one, so nothing
// makes it known.
const EMOJI_PART = /^[\u200d\u20e3\ufe0e\ufe0f]$/;

// The letters of everyday text in Greek, Cyrillic, Hebrew, Arabic and Armenian, as many as stand side by side.
const ALPHABETS = [/[\u0386-\u03ce]+/g, /[\u0400-\u045f\u0490\u0491]+/g, /[\u05d0-\u05ea]+/g,
  /[\u0621-\u064a\u067e\u0686\u0698\u06a9\u06af\u06cc]+/g, /[\u0531-\u0587]+/g];
// A word is two letters of an alphabet or more, not all of them the same, as サ♥サ♥サ♥ gives them.
const isWord = (run: string) => new Set(run).size > 1;

// What the originals of a text's sequences make in these alphabets. letters: those of each alphabet that makes a word.
// longWord: one of the words has three letters or more.
function lettersIn(cut: readonly Weighed[]): { letters: ReadonlySet<string>; longWord: boolean } {
  const originals = cut.map(piece => piece.original ?? ' ').join('');
  const runs = ALPHABETS.map(alphabet => originals.match(alphabet) ?? []).filter(found => found.some(isWord)).flat();
  return { letters: new Set(runs.join('')), longWord: runs.some(run => run.length > 2 && isWord(run)) };
}

// Whether a character is one of everyday Japanese text: an emoji, or one of rows 1 to 47 of JIS X 0208, which hold the
// signs, the kana, the full-width forms and the 2,965 most common Chinese characters. Row 13 is left out: the standard
// leaves it empty and decoders fill it with ㍍ and its like, while キツネ♪♪ ends in the bytes of one.
const isInRows = readRows();
const isEveryday = (char: string) => isInRows(char) || /^[\u{1f300}-\u{1faff}]$/u.test(char);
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

// A string or comment of a code, its offset there and its pieces. outside: a character outside PICO-8's set stands in it as
// it is. kana: a kana stands in it. letters and longWord: what lettersIn gives.
interface Text {
  start: number; text: string; comment: boolean; cut: readonly Weighed[];
  outside: boolean; kana: boolean; letters: ReadonlySet<string>; longWord: boolean;
}

function textsOf(code: string): Text[] {
  return tokensOf(code).map(({ kind, start, end }) => {
    const text = code.slice(start, end), cut = weigh(text);
    const kana = cut.some(piece => KANA.test(reads(piece)) || (!isSequence(piece) && piece.weight > 0));
    return { start, text, comment: kind === 'comment', cut, outside: cut.some(piece => piece.outside), kana, ...lettersIn(cut) };
  });
}

const isLowPair = ({ bytes }: Sequence) => bytes[0] < 0xcc;
// A kana that the set lacks starts as ネ and ▒, 🐱 or ⬇️, and the parts of an emoji are ヌ█♪, ヌ⬇️こ, ヤま🅾️ and ヤま◆: no text
// in kana and hardly any data holds these side by side.
const isClear = ({ original }: Sequence, known: ReadonlySet<string>) =>
  known.has(original) || KANA.test(original) || EMOJI_PART.test(original);
const isSigh = ({ original, bytes }: Sequence, known: ReadonlySet<string>) =>
  !known.has(original) && bytes.slice(1).every(byte => byte === 0x90);

// Whether the original of the low pair at i would stand there in its place: a letter with an accent beside a letter of
// ASCII, as in café; · × ÷ or ° after a character of ASCII, before a letter or a digit, or between two Chinese characters;
// and any other sign after a character of ASCII, such as the quote before ©2024.
function isInPlace(cut: readonly Weighed[], i: number): boolean {
  const original = reads(cut[i]), before = reads(cut[i - 1]), after = reads(cut[i + 1]);
  if (MARK.test(original)) return ASCII.test(before);
  if (!SIGN.test(original)) return LETTER.test(before) || LETTER.test(after);
  return ASCII.test(before) || /^[A-Za-z0-9\uff10-\uff19]$/.test(after) || (CHINESE.test(before) && CHINESE.test(after));
}

// The sequences of a text that count as its characters. plain: the code is in no language with kana, as stateOf tells. Then
// nothing is a sigh, and a pair needs no others to speak for it.
function charactersOf({ comment, cut, kana, letters }: Text, known: ReadonlySet<string>, plain: boolean): Sequence[] {
  const sighs = (piece: Sequence) => !plain && isSigh(piece, known);
  // Whether a sequence that is no low pair counts.
  const highCounts = (piece: Sequence) => {
    if (isClear(piece, known)) return true;
    // A katakana and one character after it, as tables and choices in kana have them, カか キき and アは1 イは2. It counts only
    // where no kana stands, and there in a plain code or as a letter of an alphabet that makes a word in the text.
    if (piece.bytes.length === 2) return !kana && (plain || letters.has(piece.original));
    if (sighs(piece)) return false;
    // A katakana and two or three after it. It counts where no kana stands, as in Chinese and Korean. Where one stands it
    // has to be of everyday Japanese text, and in a comment, whose characters no font makes known, or in a cart of which
    // nothing is known.
    return !kana || ((comment || known.size === 0) && isEveryday(piece.original));
  };
  // A low pair counts where it is known, in a plain code, or beside two sequences that count and are no low pairs. In text
  // in Japanese or Chinese, which a kana or one of EAST tells, it has to be in its place as well, and one that is not known
  // counts only as one of · × ÷ and °, and only where no kana stands: 倒れた！ has the bytes of é.
  const backed = plain || cut.filter(piece => isSequence(piece) && !isLowPair(piece) && highCounts(piece)).length >= 2;
  const east = kana || cut.some(piece => EAST.test(reads(piece)));
  const lowCounts = ({ original }: Sequence, i: number) => (east
    ? isInPlace(cut, i) && (known.has(original) || (backed && !kana && SIGN.test(original)))
    : known.has(original) || backed);
  const counts = (piece: Sequence, i: number) => (isLowPair(piece) ? lowCounts(piece, i) : highCounts(piece));
  const counted = cut.filter((piece, i): piece is Sequence => isSequence(piece) && counts(piece, i));
  // Sighs alone are gasps, as オ…カ…, while beside others А, オ…, starts many a Russian word.
  return counted.every(sighs) ? [] : counted;
}

// Whether a sequence of three or four has a hiragana after its katakana. Others prove nothing, as ヘ♥♥ヘ♥♥ is a laugh.
const holdsHiragana = ({ bytes }: Sequence) => bytes.length > 2 && bytes.slice(1).some(isKana);

// Whether PICO-8 surely rewrote a text, of which these are the characters, whoever wrote the code: it holds a kana that the
// set lacks as a sequence; or no kana stands in it, and it holds a word of three letters or more, or characters of three
// bytes or four that make six bytes or more, one of them with a hiragana.
function isRewritten({ cut, kana, longWord }: Text, characters: readonly Sequence[]): boolean {
  if (cut.some(piece => isSequence(piece) && KANA.test(piece.original))) return true;
  const large = characters.filter(({ bytes }) => bytes.length > 2);
  return !kana && (longWord || (weightOf(large) >= 6 && large.some(holdsHiragana)));
}

// Whether one sequence of a text in which no kana stands is surely a character. わに, a crocodile, has the bytes of ů and
// proves nothing. What does: a word of an alphabet; a sequence of three or four with a hiragana, but for a part of an emoji,
// as ♥️ stands beside わに too; and a low pair, no sigh, that is of LATIN in a text with two letters of ASCII side by side,
// as in È finita and ¡Hola!, or that is a letter with an accent or one of · × ÷ and ° in its place.
function holdsCharacter({ text, cut, letters }: Text, known: ReadonlySet<string>): boolean {
  const inAscii = /[A-Za-z]{2}/.test(text);
  return letters.size > 0 || cut.some((piece, i) => {
    if (!isSequence(piece)) return false;
    if (!isLowPair(piece)) return holdsHiragana(piece) && !EMOJI_PART.test(piece.original);
    return !isSigh(piece, known)
      && ((inAscii && LATIN.test(piece.original)) || (!MARK.test(piece.original) && isInPlace(cut, i)));
  });
}

// Whether PICO-8 can have written the code: it writes a cart's whole code at once and leaves no character outside its
// set.
export function isSaved(code: string): boolean {
  return read(code).every(item => item.bytes.length === 1);
}

// What a whole code tells of its texts. saved: as isSaved says; any other code was written, or continued after a save, by
// its author. plain: PICO-8 rewrote text of it and no kana stands in any of it, so that its text is in no language with
// kana.
export interface CodeState { saved: boolean; plain: boolean }

// The state of a code as it was read, without the lines that a person has typed since and before a surer step puts anything
// back (m7 flow Ruling 41): neither what has come back nor what was typed tells what PICO-8 wrote.
export function stateOf(code: string, known: ReadonlySet<string>): CodeState {
  const saved = isSaved(code), texts = textsOf(code);
  if (texts.some(text => text.kana)) return { saved, plain: false };
  // In a code of its author one text has to be surely rewritten.
  if (!saved) return { saved, plain: texts.some(text => !text.outside && isRewritten(text, charactersOf(text, known, false))) };
  // Any other may hold nothing that PICO-8 rewrote, as names={"わに","わし"} in a game that is else in English. So it has to
  // hold two sequences or more that are no sigh, and a text with one that is surely a character.
  const sequences = texts.flatMap(({ cut }) => cut.filter(isSequence)).filter(piece => !isSigh(piece, known));
  return { saved, plain: sequences.length >= 2 && texts.some(text => holdsCharacter(text, known)) };
}

// How many times its bytes a clear character weighs, so that 森, where it is known, carries 24 kana.
const CLEAR = 8;

// A text with its characters back, or as it is.
function restored(text: Text, known: ReadonlySet<string>, { saved, plain }: CodeState): string {
  // In a code of its author a text that holds a character outside the set is theirs as it stands, and any other comes back
  // only where PICO-8 surely rewrote it or the code is plain.
  if (!saved && text.outside) return text.text;
  const characters = charactersOf(text, known, plain), clear = characters.filter(piece => isClear(piece, known));
  if (!saved && !plain && !isRewritten(text, characters)) return text.text;
  // Characters carry a text where there are two of them, a clear one, or one in a plain code, as 是, and where they weigh at
  // least as much as what is left of it.
  if (characters.length < 2 && clear.length === 0 && !plain) return text.text;
  const weight = weightOf(characters) + (CLEAR - 1) * weightOf(clear), rest = weightOf(text.cut) - weightOf(characters);
  if (weight < rest) return text.text;
  const put = new Set<Weighed>(characters), back = text.cut.map(piece => (put.has(piece) ? piece.original : piece.text)).join('');
  // An arrow or U+1F17E that comes to stand before a U+FE0F is one character of the set with it, and so another byte.
  return back.includes('\ufe0f') && !sameBytes(bytesOf(back), bytesOf(text.text)) ? text.text : back;
}

// The code with each string and comment restored as a whole, but for the lines that stay. known: the characters outside
// PICO-8's set that the cart is known to hold. stays: whether the line of that index is left as it is. state: what stateOf
// tells of the code as it was read.
export function restoreTokens(code: string, known: ReadonlySet<string>, stays: (line: number) => boolean,
  state: CodeState): string {
  let out = '', at = 0, line = 0;
  for (const text of textsOf(code)) {
    const between = code.slice(at, text.start), rows = text.text.split('\n'), back = restored(text, known, state).split('\n');
    line += between.split('\n').length - 1;
    const first = line;
    out += between + rows.map((row, i) => (stays(first + i) ? row : back[i])).join('\n');
    line += rows.length - 1;
    at = text.start + text.text.length;
  }
  return out + code.slice(at);
}
