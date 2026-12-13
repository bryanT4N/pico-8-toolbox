import * as assert from 'assert';
import * as fs from 'fs';
import * as zlib from 'zlib';
import { build } from '../src/text/build';
import { PixelFont, readFont } from '../src/text/font';
import { countTokens } from '../src/text/tokens';
import { fixture } from './helpers';

// An expected output of the prototype: the fonts in the order build takes them, wanted and missing as one string each.
interface GoldenFont { file: string; code: number; wanted: string; glyphs: number; missing: string; bytes: number }
interface Golden { styled: boolean; fonts: GoldenFont[]; bytes: number; tokens: number; stream: string }

const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const bytesOf = (name: string) => fs.readFileSync(fixture(`text/${name}`));
const goldenOf = (name: string): Golden => JSON.parse(UTF8.decode(bytesOf(`golden/${name}.json`)));
const CASES = fs.readdirSync(fixture('text/golden')).filter(file => file.endsWith('.json')).map(file => file.slice(0, -'.json'.length));

function fontOf(name: string): PixelFont {
  const font = readFont(new Uint8Array(bytesOf(name)), zlib.inflateSync);
  if ('refusal' in font) throw new Error(`${name} refused as ${font.refusal}`);
  return font;
}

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
      assert.equal(Buffer.from(built.bytes).toString('hex'), golden.stream);
      assert.equal(built.bytes.length, golden.bytes);
      const lua = bytesOf(`golden/${name}.lua`);
      assert.equal(built.code, UTF8.decode(lua));
      assert.ok(Buffer.from(built.code, 'utf8').equals(lua));
      assert.deepEqual(built.glyphs, golden.fonts.map(f => f.glyphs));
      assert.deepEqual(built.missing, golden.fonts.map(f => [...f.missing]));
      assert.deepEqual(built.shares, golden.fonts.map(f => f.bytes));
      assert.equal(countTokens(built.code), golden.tokens);
    });
  }

  it('reaches none of its stops for any font of the fixtures, plain or styled, with every character of every case and font', () => {
    const files = fs.readdirSync(fixture('text')).filter(file => /\.(bdf|ttf|woff)$/.test(file));
    const codes = files.filter(file => file.endsWith('.bdf')).flatMap(file => bytesOf(file).toString('latin1').split('\n')
      .filter(line => line.startsWith('ENCODING ')).map(line => Number(line.slice(9))));
    const chars = [...new Set([...CASES.flatMap(name => goldenOf(name).fonts.flatMap(f => [...f.wanted])), ...codes.map(code => String.fromCodePoint(code))])];
    let read = 0;
    for (const file of files) {
      const font = readFont(new Uint8Array(bytesOf(file)), zlib.inflateSync);
      if ('refusal' in font) continue;
      read++;
      for (const styled of [false, true]) {
        const built = build([{ font, chars, code: 1 }, { font: fontOf('sample-7.bdf'), chars, code: 2 }], styled);
        assert.ok(built.bytes.length > 0 && built.code !== '', `${file}, styled ${styled}`);
      }
    }
    // Seven of the BDF files, and sample-12 as TrueType outlines, as WOFF and as a strike.
    assert.equal(read, 10);
  });

  it('counts a glyph that advances by 20 and one that advances by 0 as missing', () => {
    const built = build([{ font: fontWith([['A', 20], ['B', 0], ['C', 5]]), chars: ['A', 'B', 'C', 'D'], code: 1 }], false);
    assert.deepEqual(built.missing, [['A', 'B', 'D']]);
    assert.deepEqual(built.glyphs, [1]);
    assert.equal(built.shares[0], built.bytes.length);
  });

  it('gives an empty code and an empty stream where no font has a glyph for a character wanted', () => {
    const none = fontWith([['A', 5]]);
    const built = build([{ font: none, chars: ['B', 'C'], code: 1 }, { font: none, chars: [], code: 2 }], true);
    assert.deepEqual(built, { bytes: new Uint8Array(0), code: '', glyphs: [0, 0], missing: [['B', 'C'], []], shares: [0, 0] });
    assert.deepEqual(build([], false), { bytes: new Uint8Array(0), code: '', glyphs: [], missing: [], shares: [] });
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
