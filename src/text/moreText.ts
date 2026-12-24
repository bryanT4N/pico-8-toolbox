// About how much more text a cart holds. The text itself lies in the code and is what fills it, while the glyphs of its distinct
// characters can lie in the blank parts of the cart.
import type { CodeSize, Content } from './fileTexts';

// Running text of a script, measured on prose: the bytes that a character takes in PICO-8's compressed code, and a in
// a * n ** GROWTH, the number of distinct characters among n. A text soon has all the letters of an alphabet.
interface Script { bytes: number; distinct: number }
const IDEOGRAPHS: Script = { bytes: 2, distinct: 3.2 }, KANA: Script = { bytes: 1.25, distinct: 2.2 }, LETTERS: Script = { bytes: 0.8, distinct: 0 };
const GROWTH = 0.67;
// The characters of PICO-8 that one character of a text is at most.
const CHARACTERS = 3;

// The script that the cart writes in or, before it writes a character that PICO-8 lacks, the one that its default font is for.
function scriptOf({ fonts: [{ font }], want: { all, outside } }: Content): Script {
  if (all.some(char => char >= '\u3041' && char <= '\u30ff')) return KANA;
  const isLetters = outside.size > 0 ? [...outside].every(char => char < '\u2e80') : ['一', '가'].every(char => font.glyph(char.codePointAt(0)!) === undefined);
  return isLetters ? LETTERS : IDEOGRAPHS;
}

// The number of characters, rounded down to two digits. free: what the code has left for text and for the data of the glyphs, as
// far as the blank parts, of that many bytes, do not take it.
export function moreText(content: Content, free: CodeSize, blank: number): number {
  const { fonts, want, generated: { text: { stream } } } = content, { bytes, distinct } = scriptOf(content);
  const used = want.all.filter(char => char > '~').length, written = distinct === 0 ? 0 : (used / distinct) ** (1 / GROWTH);
  // A glyph takes about as many bytes as its font has pixels in height, in every font that holds all the characters.
  const glyph = fonts.reduce((sum, { font, only }) => sum + (only ? 0 : font.size), 0);
  const fits = (length: number) => {
    const added = Math.max(0, distinct * (written + length) ** GROWTH - used);
    return bytes * length + Math.max(0, stream.length + glyph * added - blank) <= free.bytes;
  };
  let fitting = 0, over = Math.max(0, Math.floor(free.characters / CHARACTERS)) + 1;
  while (over - fitting > 1) {
    const middle = (fitting + over) >> 1;
    if (fits(middle)) fitting = middle;
    else over = middle;
  }
  const unit = 10 ** Math.max(0, String(fitting).length - 2);
  return fitting - fitting % unit;
}
