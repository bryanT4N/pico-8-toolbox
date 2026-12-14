// The character set of a BDF or PCF font (m7 flow Call 14). The codes of older Chinese, Japanese and Korean fonts are those
// of a set of their own, which the runtime's decoders turn into Unicode.

// The decoder of each set, by the set's registry without its year, or by registry and encoding where the parts of a
// standard are sets of their own. ISO 8859-1 is missing, as its codes are Unicode's. TIS-620 is part 11 of ISO 8859.
const DECODERS: ReadonlyMap<string, string> = new Map([
  ['gb2312', 'gb18030'], ['gbk', 'gb18030'], ['gb18030', 'gb18030'], ['big5', 'big5'], ['big5hkscs', 'big5'],
  ['jisx0201', 'shift_jis'], ['jisx0208', 'euc-jp'], ['ksc5601', 'euc-kr'], ['tis620', 'iso-8859-11'], ['koi8-r', 'koi8-r'], ['koi8-u', 'koi8-u'],
  ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16].map((n): [string, string] => [`iso8859-${n}`, `iso-8859-${n}`]),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n): [string, string] => [`microsoft-cp125${n}`, `windows-125${n}`]),
  // No runtime has a decoder for these, the first of which is the Johab of KS C 5601.
  ['ksc5601.1992-3', 'johab'], ['jisx0212', 'jisx0212'], ['jisx0213', 'jisx0213'], ['cns11643', 'cns11643'],
]);

// Signs whose code in a set stands for two characters of Unicode, in pairs, by the decoder: the tables of Unicode and of
// Windows, or those of two editions of a standard, have a different one each, and people type the one or the other.
const PAIRS: ReadonlyMap<string, string> = new Map([
  ['euc-jp', '〜～‖∥−－¢￠£￡¬￢—―'], ['shift_jis', '\\¥~‾'], ['gb18030', '·・—―'], ['big5', '‧•﹑､¯‾～∼⊕♁⊙☉∕／﹨＼￥¥￠¢￡£'],
]);

// What a font holds for each character, from what it holds for each code. Its properties name the set, or else its full name
// does; the codes of a set that is not known are taken for Unicode. Undefined where the runtime has no decoder for the set.
export function byCharacter<T>(byCode: ReadonlyMap<number, T>, property: (name: string) => string | number | undefined): ReadonlyMap<number, T> | undefined {
  const named = namedSet(String(property('FONT')));
  const registry = String(property('CHARSET_REGISTRY') || named[0]).toLowerCase();
  const encoding = String(property('CHARSET_ENCODING') || named[1]).toLowerCase();
  const label = DECODERS.get(`${registry}-${encoding}`) ?? DECODERS.get(registry.split('.', 1)[0]);
  if (label === undefined) return byCode;
  let decode: (bytes: Uint8Array) => string;
  try {
    const decoder = new TextDecoder(label);
    decode = bytes => decoder.decode(bytes);
  } catch {
    return undefined;
  }
  const characterOf = (code: number): number | undefined => {
    if (code > 0xffff) return undefined;
    // ISO 8859 leaves 0x80 to 0x9F empty, where the pages of Windows that decode some of its parts have signs.
    if (code >= 0x80 && code < 0xa0 && label.startsWith('iso')) return undefined;
    // KOI8-U has two signs of KOI8-R here (RFC 2319), where its decoder has letters.
    if (label === 'koi8-u' && (code === 0xae || code === 0xbe)) return code === 0xae ? 0x255d : 0x256c;
    // GB 2312, JIS X 0208 and KS C 5601 are also given without the high bits of their two bytes; no code of two bytes of
    // another set lacks both.
    const full = code < 0x100 || code & 0x8080 ? code : code | 0x8080;
    const characters = [...decode(Uint8Array.from(full < 0x100 ? [full] : [full >> 8, full & 255]))];
    return characters.length === 1 && characters[0] !== '\ufffd' ? characters[0].codePointAt(0) : undefined;
  };

  const held = new Map<number, T>();
  for (const [code, value] of byCode) {
    const character = characterOf(code);
    if (character !== undefined) held.set(character, value);
  }
  // Where the font has only one sign of a pair, its glyph is that of the other too.
  const signs = PAIRS.get(label) ?? '';
  for (let i = 0; i < signs.length; i++) {
    const sign = signs.charCodeAt(i), value = held.get(signs.charCodeAt(i ^ 1));
    if (value !== undefined && !held.has(sign)) held.set(sign, value);
  }
  return held;
}

// The registry and the encoding in the full name of a font (X Logical Font Description), empty for any other name. A full
// name has 255 characters at most, starts with a hyphen and has 14 fields, or more where a field has a hyphen in itself.
function namedSet(name: string): string[] {
  const fields = name.length < 256 ? name.split('-') : [];
  return fields[0] === '' && fields.length > 14 ? fields.slice(-2) : ['', ''];
}
