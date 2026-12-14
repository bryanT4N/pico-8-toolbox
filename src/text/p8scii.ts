// PICO-8's characters: the text that PICO-8 writes for each of its 256 bytes (PICO-8-LS's P8SCII_TEXT), and a text
// read as PICO-8 reads it.

export const TEXT: readonly string[] = [
  '\0', '¹', '²', '³', '⁴', '⁵', '⁶', '⁷', '⁸', '\t', '\n', 'ᵇ', 'ᶜ', '\r', 'ᵉ', 'ᶠ',
  '▮', '■', '□', '⁙', '⁘', '‖', '◀', '▶', '「', '」', '¥', '•', '、', '。', '゛', '゜',
  ' ', '!', '"', '#', '$', '%', '&', '\'', '(', ')', '*', '+', ',', '-', '.', '/',
  '0', '1', '2', '3', '4', '5', '6', '7', '8', '9', ':', ';', '<', '=', '>', '?',
  '@', 'A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L', 'M', 'N', 'O',
  'P', 'Q', 'R', 'S', 'T', 'U', 'V', 'W', 'X', 'Y', 'Z', '[', '\\', ']', '^', '_',
  '`', 'a', 'b', 'c', 'd', 'e', 'f', 'g', 'h', 'i', 'j', 'k', 'l', 'm', 'n', 'o',
  'p', 'q', 'r', 's', 't', 'u', 'v', 'w', 'x', 'y', 'z', '{', '|', '}', '~', '○',
  '█', '▒', '🐱', '⬇️', '░', '✽', '●', '♥', '☉', '웃', '⌂', '⬅️', '😐', '♪', '🅾️', '◆',
  '…', '➡️', '★', '⧗', '⬆️', 'ˇ', '∧', '❎', '▤', '▥', 'あ', 'い', 'う', 'え', 'お', 'か',
  'き', 'く', 'け', 'こ', 'さ', 'し', 'す', 'せ', 'そ', 'た', 'ち', 'つ', 'て', 'と', 'な', 'に',
  'ぬ', 'ね', 'の', 'は', 'ひ', 'ふ', 'へ', 'ほ', 'ま', 'み', 'む', 'め', 'も', 'や', 'ゆ', 'よ',
  'ら', 'り', 'る', 'れ', 'ろ', 'わ', 'を', 'ん', 'っ', 'ゃ', 'ゅ', 'ょ', 'ア', 'イ', 'ウ', 'エ',
  'オ', 'カ', 'キ', 'ク', 'ケ', 'コ', 'サ', 'シ', 'ス', 'セ', 'ソ', 'タ', 'チ', 'ツ', 'テ', 'ト',
  'ナ', 'ニ', 'ヌ', 'ネ', 'ノ', 'ハ', 'ヒ', 'フ', 'ヘ', 'ホ', 'マ', 'ミ', 'ム', 'メ', 'モ', 'ヤ',
  'ユ', 'ヨ', 'ラ', 'リ', 'ル', 'レ', 'ロ', 'ワ', 'ヲ', 'ン', 'ッ', 'ャ', 'ュ', 'ョ', '◜', '◝',
];

// The byte of each text that is not ASCII.
const OWN = new Map(TEXT.flatMap((text, byte) => (text.charCodeAt(0) >= 0x80 ? [[text, byte] as const] : [])));
const LONGEST = Math.max(...[...OWN.keys()].map(text => text.length));
const UTF8 = new TextEncoder();

// A character of a text, with the bytes PICO-8 holds for it; own where PICO-8 holds it as one byte of its own set.
export interface Item { text: string; bytes: number[]; own: boolean }

// The text as PICO-8 reads it (bytesAt of PICO-8-LS, m7 Call 2): at each place the longest text of TEXT that is not
// ASCII is its byte, a letter U+1D622 to U+1D63B is the byte of A to Z, and any other character is its UTF-8.
export function read(text: string): Item[] {
  const items: Item[] = [];
  for (let i = 0; i < text.length;) {
    const own = ownAt(text, i);
    if (own !== undefined) {
      items.push({ text: own, bytes: [OWN.get(own)!], own: true });
      i += own.length;
      continue;
    }
    const code = text.codePointAt(i)!, char = String.fromCodePoint(code);
    if (code >= 0x1d622 && code <= 0x1d63b) items.push({ text: char, bytes: [65 + code - 0x1d622], own: true });
    else items.push({ text: char, bytes: code < 0x80 ? [code] : [...UTF8.encode(char)], own: false });
    i += char.length;
  }
  return items;
}

function ownAt(text: string, i: number): string | undefined {
  for (let length = LONGEST; length > 0; length--) {
    const part = text.slice(i, i + length);
    if (part.length === length && OWN.has(part)) return part;
  }
  return undefined;
}

// No character of PICO-8's set holds ASCII beside other characters, so the ASCII of a text is its bytes: the code of a game is
// little else, and is looked up in an instant.
export function bytesOf(text: string): number[] {
  const bytes: number[] = [];
  for (const [run] of text.matchAll(/[\0-\x7f]+|[^\0-\x7f]+/g)) {
    if (run.charCodeAt(0) < 0x80) for (let i = 0; i < run.length; i++) bytes.push(run.charCodeAt(i));
    else for (const item of read(run)) bytes.push(...item.bytes);
  }
  return bytes;
}

// Whether two lists of bytes hold the same bytes.
export function sameBytes(a: ArrayLike<number>, b: ArrayLike<number>): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

export function textOf(bytes: ArrayLike<number>): string {
  return Array.from(bytes, byte => TEXT[byte]).join('');
}

// A string literal of PICO-8's code that holds the bytes: only 0, 10, 13, 34 and 92 need an escape, and 0 takes three
// digits where a digit follows it.
export function literal(bytes: ArrayLike<number>): string {
  let s = '"';
  for (let i = 0; i < bytes.length; i++) {
    const byte = bytes[i];
    if (byte === 0) s += i + 1 < bytes.length && bytes[i + 1] >= 48 && bytes[i + 1] <= 57 ? '\\000' : '\\0';
    else if (byte === 10) s += '\\n';
    else if (byte === 13) s += '\\r';
    else if (byte === 34) s += '\\"';
    else if (byte === 92) s += '\\\\';
    else s += TEXT[byte];
  }
  return s + '"';
}

const ESCAPED: Readonly<Record<string, string>> = { '0': '\0', '000': '\0', n: '\n', r: '\r', '"': '"', '\\': '\\' };

// The bytes of a string literal that literal wrote; undefined for any other text.
export function literalBytes(text: string): Uint8Array | undefined {
  const bytes = bytesOf(text.slice(1, -1).replace(/\\(000|0|[nr"\\])/g, (_, escape: string) => ESCAPED[escape]));
  return literal(bytes) === text ? Uint8Array.from(bytes) : undefined;
}
