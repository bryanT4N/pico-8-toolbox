// The character set of a BDF or PCF font (m7 flow Call 14). The codes of older Chinese, Japanese and Korean fonts are those
// of a set of their own, which the runtime's decoders turn into Unicode.

// The Unicode character of a code of a font, undefined for a code that its set does not hold.
export type Charset = (code: number) => number | undefined;

// The decoder of each set, by the set's registry without its year, or by registry and encoding where the parts of a
// standard are sets of their own. ISO 8859-1 is missing, as its codes are Unicode's.
const DECODERS: ReadonlyMap<string, string> = new Map([
  ['gb2312', 'gbk'], ['gbk', 'gbk'], ['gb18030', 'gb18030'], ['big5', 'big5'], ['big5hkscs', 'big5-hkscs'],
  ['jisx0201', 'shift_jis'], ['jisx0208', 'euc-jp'], ['ksc5601', 'euc-kr'], ['tis620', 'windows-874'], ['koi8-r', 'koi8-r'], ['koi8-u', 'koi8-u'],
  ...[2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 13, 14, 15, 16].map((n): [string, string] => [`iso8859-${n}`, `iso-8859-${n}`]),
  ...[0, 1, 2, 3, 4, 5, 6, 7, 8].map((n): [string, string] => [`microsoft-cp125${n}`, `windows-125${n}`]),
  // No runtime has a decoder for these, the first of which is the Johab of KS C 5601.
  ['ksc5601.1992-3', 'johab'], ['jisx0212', 'jisx0212'], ['jisx0213', 'jisx0213'], ['cns11643', 'cns11643'],
]);

// The set that the properties of a font name, or else the last two fields of its FONT name; the codes of a set that is not
// known are taken for Unicode. Undefined where the runtime has no decoder for the set.
export function charsetOf(property: (name: string) => string | number | undefined): Charset | undefined {
  const fields = /-([^-]*)-([^-]*)$/.exec(String(property('FONT'))) ?? ['', '', ''];
  const registry = String(property('CHARSET_REGISTRY') || fields[1]).toLowerCase();
  const encoding = String(property('CHARSET_ENCODING') || fields[2]).toLowerCase();
  const label = DECODERS.get(`${registry}-${encoding}`) ?? DECODERS.get(registry.split('.', 1)[0]);
  if (label === undefined) return code => code;
  let decode: (bytes: Uint8Array) => string;
  try {
    const decoder = new TextDecoder(label);
    decode = bytes => decoder.decode(bytes);
  } catch {
    return undefined;
  }
  return code => {
    if (code > 0xffff) return undefined;
    // GB 2312, JIS X 0208 and KS C 5601 are also given without the high bits of their two bytes; no code of two bytes of
    // another set lacks both.
    const full = code < 0x100 || code & 0x8080 ? code : code | 0x8080;
    const characters = [...decode(Uint8Array.from(full < 0x100 ? [full] : [full >> 8, full & 255]))];
    return characters.length === 1 && characters[0] !== '\ufffd' ? characters[0].codePointAt(0) : undefined;
  };
}
