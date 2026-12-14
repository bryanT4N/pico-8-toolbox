import * as assert from 'assert';
import * as fs from 'fs';
import { build, drawnFrom, heldBy } from '../src/text/build';
import { PixelFont, readFont } from '../src/text/font';
import { inCode, readForm } from '../src/text/forms';
import type { TextCode } from '../src/text/forms';
import { countTokens } from '../src/text/tokens';
import { fixture, fontOf, randomOf, unpack } from './helpers';

// An expected output of the prototype: the fonts in the order build takes them, wanted and missing as one string each.
interface GoldenFont { file: string; code: number; wanted: string; glyphs: number; missing: string; bytes: number }
interface Golden { styled: boolean; fonts: GoldenFont[]; bytes: number; tokens: number; stream: string }

const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const bytesOf = (name: string) => fs.readFileSync(fixture(`text/${name}`));
const goldenOf = (name: string): Golden => JSON.parse(UTF8.decode(bytesOf(`golden/${name}.json`)));
const CASES = fs.readdirSync(fixture('text/golden')).filter(file => file.endsWith('.json')).map(file => file.slice(0, -'.json'.length));

// A font of 8 rows whose glyph for each code point given has that advance and a column of ink.
function fontWith(advances: [string, number][]): PixelFont {
  const byCode = new Map(advances.map(([ch, advance]) => [ch.codePointAt(0)!, advance]));
  return {
    size: 8, ascent: 7, descent: 1,
    glyph: code => {
      const advance = byCode.get(code);
      return advance === undefined ? undefined : { advance, w: 1, h: 3, x: 0, y: 0, rows: [1, 1, 1] };
    },
  };
}

describe('the stream and the code of text', () => {
  it('has the 21 expected outputs', () => assert.equal(CASES.length, 21));

  for (const name of CASES) {
    it(`gives the stream, the code, the glyphs, the missing characters and the shares expected for ${name}`, () => {
      const golden = goldenOf(name);
      const built = build(golden.fonts.map(f => ({ font: fontOf(f.file), chars: [...f.wanted], code: f.code })), golden.styled);
      assert.equal(Buffer.from(built.text.stream).toString('hex'), golden.stream);
      assert.equal(built.text.stream.length, golden.bytes);
      const lua = bytesOf(`golden/${name}.lua`), code = inCode(built.text);
      assert.equal(code, UTF8.decode(lua));
      assert.ok(Buffer.from(code, 'utf8').equals(lua));
      assert.deepEqual(built.glyphs, golden.fonts.map(f => f.glyphs));
      assert.deepEqual(built.missing, golden.fonts.map(f => [...f.missing]));
      assert.deepEqual(built.shares, golden.fonts.map(f => f.bytes));
      assert.equal(countTokens(code), golden.tokens);
    });
  }

  it('reaches none of its stops for any font of the fixtures, plain or styled, with every character of every case and font', () => {
    const files = fs.readdirSync(fixture('text')).filter(file => /\.(bdf|ttf|otf|woff2?|gz)$/.test(file));
    const codes = files.filter(file => file.endsWith('.bdf')).flatMap(file => bytesOf(file).toString('latin1').split('\n')
      .filter(line => line.startsWith('ENCODING ')).map(line => Number(line.slice(9))));
    const chars = [...new Set([...CASES.flatMap(name => goldenOf(name).fonts.flatMap(f => [...f.wanted])), ...codes.map(code => String.fromCodePoint(code))])];
    let read = 0;
    for (const file of files) {
      const font = readFont(new Uint8Array(bytesOf(file)), unpack);
      if ('refusal' in font) continue;
      read++;
      for (const styled of [false, true]) {
        const built = build([{ font, chars, code: 1 }, { font: fontOf('sample-7.bdf'), chars, code: 2 }], styled);
        assert.ok(built.text.stream.length > 0 && inCode(built.text) !== '', `${file}, styled ${styled}`);
      }
    }
    // Seven of the BDF files, and sample-12 in eleven other forms.
    assert.equal(read, 18);
  });

  it('counts a glyph that advances by 20 and one that advances by 0 as missing', () => {
    const built = build([{ font: fontWith([['A', 20], ['B', 0], ['C', 5]]), chars: ['A', 'B', 'C', 'D'], code: 1 }], false);
    assert.deepEqual(built.missing, [['A', 'B', 'D']]);
    assert.deepEqual(built.glyphs, [1]);
    assert.equal(built.shares[0], built.text.stream.length);
  });

  it('gives an empty code and an empty stream where no font has a glyph for a character wanted', () => {
    const none = fontWith([['A', 5]]), text = { stream: new Uint8Array(0), before: '', after: '' };
    const built = build([{ font: none, chars: ['B', 'C'], code: 1 }, { font: none, chars: [], code: 2 }], true);
    assert.deepEqual(built, { text, glyphs: [0, 0], missing: [['B', 'C'], []], shares: [0, 0] });
    assert.deepEqual(build([], false), { text, glyphs: [], missing: [], shares: [] });
    assert.equal(inCode(text), '');
  });

  it('draws a character that PICO-8 holds as the bytes of one before it with that one\'s glyph, and leaves out U+0000', () => {
    const font = fontWith([['A', 5], ['\u{1d622}', 6], ['\0', 5]]);
    const alone = build([{ font, chars: ['A'], code: 1 }], false);
    const built = build([{ font, chars: ['A', '\u{1d622}', '\0'], code: 1 }], false);
    assert.deepEqual(built, alone);
    assert.deepEqual(built.glyphs, [1]);
    assert.deepEqual(built.missing, [[]]);
  });
});

describe('the characters that a generated code holds', () => {
  const textOf = (name: string): TextCode => readForm(UTF8.decode(bytesOf(`golden/${name}.lua`)))!;
  const OWN: string[] = JSON.parse(UTF8.decode(bytesOf('p8scii.json')));
  // The characters outside ASCII and PICO-8's set that a font of the case was asked for and has, by the fixture's own lists.
  const expectedOf = (name: string) => [...new Set(goldenOf(name).fonts
    .flatMap(({ wanted, missing }) => [...wanted].filter(ch => ![...missing].includes(ch) && ch.codePointAt(0)! >= 0x80 && !OWN.includes(ch))))].sort();
  const heldIn = (text: TextCode) => [...heldBy(text)].sort();
  // one-plain, whose second class has 5 by 11 pixels and 94 glyphs: its list with one of its numbers changed.
  const ONE = textOf('one-plain'), [LIST] = /(?<=local q=split")[^"]*/.exec(ONE.after)!;
  const withList = (list: string): TextCode => ({ ...ONE, after: ONE.after.replace(LIST, () => list) });
  const withField = (at: number, field: string) => withList(LIST.split(',').map((value, i) => (i === at ? field : value)).join(','));

  for (const name of CASES) {
    it(`are the ones that the fonts of ${name} were asked for and have, without PICO-8's own`, () =>
      assert.deepEqual(heldIn(textOf(name)), expectedOf(name)));
  }

  it('are 95 in a case with Chinese, one of them of two bytes, and one more where one has four', () =>
    assert.deepEqual(['ascii-plain', 'one-plain', 'astral-plain'].map(name => expectedOf(name).length), [0, 95, 96]));

  it('never are PICO-8\'s own, its control characters among them, whose glyphs a font may have', () => {
    const chars = ['¹', 'ᶠ', 'A', '\u{1d622}', 'あ', '…', '你', 'é', '⬅', '\u{20bb7}'];
    const { text, glyphs } = build([{ font: fontWith(chars.map(ch => [ch, 8])), chars, code: 1 }], false);
    assert.deepEqual([glyphs, heldIn(text)], [[9], ['é', '⬅', '你', '\u{20bb7}'].sort()]);
  });

  it('are none in an empty code and in one whose list of classes is damaged', () => {
    assert.deepEqual(LIST.split(',').slice(18, 21), ['5', '11', '94']);
    assert.equal(heldIn(withField(20, '94')).length, 95);
    const damaged = [
      { stream: new Uint8Array(0), before: '', after: '' }, { ...ONE, after: '' }, { ...ONE, after: ONE.after.replace(`${LIST}"`, () => LIST) },
      ...['0', '1', '17', '19', '-18'].map(step => ({ ...ONE, after: ONE.after.replace('#q,18 do', `#q,${step} do`) })),
      withList(''), withList(LIST.slice(0, 200)), withList(LIST.split(',').slice(0, 36).join(',')), withList(`${LIST},${LIST}`),
      ...['0', '17', '-5', '5.5', '1000000000', '', 'x', 'NaN', 'Infinity'].flatMap(size => [withField(18, size), withField(19, size)]),
      ...['0', '93', '95', '-94', '94.5', '32768', '1000000000', '1e300', '', 'x', 'NaN', 'Infinity'].map(count => withField(20, count)),
    ];
    damaged.forEach((text, k) => assert.deepEqual(heldIn(text), [], `${k}: ${text.after.slice(0, 400)}`));
  });

  it('are none where the stream is cut short, is of random bytes or is that of another code', () => {
    const random = randomOf(67);
    for (let end = 0; end < ONE.stream.length; end++) assert.deepEqual(heldIn({ ...ONE, stream: ONE.stream.subarray(0, end) }), [], `${end} bytes`);
    for (let length = 0; length < 3000; length += 7) assert.deepEqual(heldIn({ ...ONE, stream: Uint8Array.from({ length }, () => random.below(256)) }), []);
    for (const name of ['edge-plain', 'kana-plain', 'two-plain', 'astral-plain']) assert.deepEqual(heldIn({ ...ONE, stream: textOf(name).stream }), [], name);
  });

  for (const name of CASES) {
    it(`are told for each font of ${name}, PICO-8's own among them, and make the same code again`, () => {
      const golden = goldenOf(name), fonts = golden.fonts.map(f => fontOf(f.file)), text = textOf(name), drawn = drawnFrom(text, fonts);
      const expected = golden.fonts.map(({ wanted, missing }) => [...new Set([...wanted].filter(ch => ![...missing].includes(ch)))].sort());
      assert.deepEqual(drawn?.map(chars => [...chars].sort()), expected);
      assert.deepEqual(build(fonts.map((font, k) => ({ font, chars: drawn![k], code: golden.fonts[k].code })), golden.styled).text, text);
    });
  }

  it('are told for no font where the list or the stream is damaged, and where the code is of one font and not of two', () => {
    const font = fontOf('sample-12.bdf'), two = textOf('two-plain');
    const damaged = [{ stream: new Uint8Array(0), before: '', after: '' }, withField(20, '95'), { ...ONE, stream: ONE.stream.subarray(0, 100) }];
    assert.deepEqual([...damaged.map(text => drawnFrom(text, [font])), drawnFrom(ONE, [font, font]), drawnFrom(two, [font])],
      [undefined, undefined, undefined, undefined, undefined]);
  });

  it('are found among as many glyphs as a number of PICO-8 counts, in one font or in two, and none among more', () => {
    const chars = Array.from({ length: 32768 }, (_, k) => String.fromCodePoint(0x3400 + k)), font = fontWith(chars.map(ch => [ch, 8]));
    const heldOf = (first: number, second: number) => {
      const fonts = [chars.slice(0, first), chars.slice(first, first + second)].filter(some => some.length > 0);
      return heldBy(build(fonts.map((some, k) => ({ font, chars: some, code: k + 1 })), false).text).size;
    };
    assert.deepEqual([heldOf(32767, 0), heldOf(32768, 0), heldOf(16384, 16383), heldOf(16384, 16384)], [32767, 0, 32767, 0]);
  });
});

describe('PICO-8 tokens', () => {
  // The counts PICO-8 0.2.7 gives for these lines (PICO-8-LS's test of its limits, less the 8,206 tokens of the lines
  // around them), and a --[[ that does not close, which hides the rest of its line only (m2 q3).
  const COUNTS: [string, number][] = [
    ['', 0], ['a=1', 3], ['a=-1', 3], ['a=- 1', 4], ['a=b-1', 5], ['f(-1)', 3], ['a=- -1', 4], ['a=~1', 3],
    ['a=b..-1', 6], ['a={1;-1}', 6], ['a=b.c', 4], ['b:c()', 3], ['f(1,2)', 4], ['a=t[1]', 5], ['a={b=1,[2]=3}', 10],
    ['function f(...) a=... end', 7], ['if a then elseif b then else end', 7], ['for k,v in pairs(t) do end', 8], ['repeat until a', 3],
    ['local a,b', 2], ['a=1;', 3], ['-- comment', 0], ['?"a",1', 3], ['a+=1', 3], ['goto l\n::l::', 3], ['if (a) b=1', 6],
    ['do end', 1], ['a=⬅️', 3], ['a="\\z\n  x"', 5], ['x=#include y=1', 2], ['s="#include x" y=1', 6], ['a=1 `', 4],
    ['--[[ a=1\nb=1', 3],
  ];
  for (const [code, count] of COUNTS) it(`counts ${JSON.stringify(code)} as ${count}`, () => assert.equal(countTokens(code), count));
});
