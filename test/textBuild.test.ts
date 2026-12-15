import * as assert from 'assert';
import * as fs from 'fs';
import { build, drawnFrom, heldBy } from '../src/text/build';
import { PixelFont, readFont } from '../src/text/font';
import { inCode, readForm } from '../src/text/forms';
import type { TextCode } from '../src/text/forms';
import { bytesOf as bytesOfText } from '../src/text/p8scii';
import { countTokens } from '../src/text/tokens';
import { fixture, fontOf, randomOf, unpack } from './helpers';
import { printOf } from './printRun';

// An expected output of the generated code, made by the prototype and made again by build where PICO-8's punctuation changed
// the stream (m7 review F8), or made by build for the code that scales (m7 review F7): the fonts in the order build takes
// them, wanted and missing as one string each.
interface GoldenFont { file: string; code: number; wanted: string; glyphs: number; missing: string; bytes: number }
interface Golden { styled: boolean; scaled?: boolean; fonts: GoldenFont[]; bytes: number; tokens: number; stream: string }

const UTF8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });
const bytesOf = (name: string) => fs.readFileSync(fixture(`text/${name}`));
const goldenOf = (name: string): Golden => JSON.parse(UTF8.decode(bytesOf(`golden/${name}.json`)));
const CASES = fs.readdirSync(fixture('text/golden')).filter(file => file.endsWith('.json')).map(file => file.slice(0, -'.json'.length));

// The values of the list of classes of a code, and how many each class has.
function listOf(text: TextCode): { values: string[]; each: number } {
  const [, list, each] = /^local q=split"([^"\n]*)"\nfor i=1,#q,(18|19) do\n/m.exec(text.after)!;
  return { values: list.split(','), each: Number(each) };
}

// Whether the first scan of the print of a code of one font takes a text for the font's: at a byte that starts a key of
// several bytes, or one of a class marked .5, whose glyph the font then has. The keys, their lengths and the marks are those of
// the code, the characters of its stream read class by class. The texts given hold no control code.
function takesForFont(text: TextCode, font: PixelFont, s: string): boolean {
  const { values, each } = listOf(text), chars = drawnFrom(text, [font])![0], length = new Map<number, number>();
  for (let i = 0, at = 0; i < values.length; at += Number(values[i + 2]), i += each) {
    for (const ch of chars.slice(at, at + Number(values[i + 2]))) length.set(bytesOfText(ch)[0], bytesOfText(ch).length + Number(values[i + 16]));
  }
  return bytesOfText(s).some(byte => (length.get(byte) ?? 0) > 1);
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
  it('has the 23 expected outputs', () => assert.equal(CASES.length, 23));

  for (const name of CASES) {
    it(`gives the stream, the code, the glyphs, the missing characters and the shares expected for ${name}`, () => {
      const golden = goldenOf(name);
      const built = build(golden.fonts.map(f => ({ font: fontOf(f.file), chars: [...f.wanted], code: f.code })), golden.styled, golden.scaled);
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

  it('reaches none of its stops for any font of the fixtures, plain, styled or scaled, with every character of every case and font', () => {
    const files = fs.readdirSync(fixture('text')).filter(file => /\.(bdf|ttf|otf|woff2?|gz)$/.test(file));
    const codes = files.filter(file => file.endsWith('.bdf')).flatMap(file => bytesOf(file).toString('latin1').split('\n')
      .filter(line => line.startsWith('ENCODING ')).map(line => Number(line.slice(9))));
    const chars = [...new Set([...CASES.flatMap(name => goldenOf(name).fonts.flatMap(f => [...f.wanted])), ...codes.map(code => String.fromCodePoint(code))])];
    let read = 0;
    for (const file of files) {
      const font = readFont(new Uint8Array(bytesOf(file)), unpack);
      if ('refusal' in font) continue;
      read++;
      for (const [styled, scaled] of [[false, false], [true, false], [true, true]]) {
        const built = build([{ font, chars, code: 1 }, { font: fontOf('sample-7.bdf'), chars, code: 2 }], styled, scaled);
        assert.ok(built.text.stream.length > 0 && inCode(built.text) !== '', `${file}, styled ${styled}, scaled ${scaled}`);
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

  it('leaves a text to PICO-8 where PICO-8\'s own punctuation is all that a font has of it, and takes one with Chinese or kana', () => {
    const font = fontOf('sample-12.bdf');
    for (const styled of [false, true]) {
      const { text } = build([{ font, chars: [...'「」、。゛゜…你好あab'], code: 1 }], styled);
      assert.deepEqual(['loading…', '「ok」', 'a、b。c゛゜', '你好…', 'あ'].map(s => takesForFont(text, font, s)), [false, false, false, true, true], `styled ${styled}`);
    }
  });
});

describe('the scaled code under wide, tall and pinball print', () => {
  const ESCAPES: Record<string, number> = { '^': 6, '#': 2, '-': 3, '|': 4, '+': 5, b: 8 };
  // The bytes of a string as the code writes it, with P8SCII's escapes of one character.
  const bytesIn = (written: string) => bytesOfText(written.replace(/\\([-^#|+b])/g, (_, c: string) => String.fromCharCode(ESCAPES[c])));
  const from = (s: string) => [...s].map(c => c.charCodeAt(0));
  const steps = (first: number, last: number, step: number) => {
    const all: number[] = [];
    for (let v = first; step > 0 ? v <= last : v >= last; v += step) all.push(v);
    return all;
  };
  // sc of the code, with the table of spans that the code holds: each control code from 1 to 5 takes v\4 bytes and is made
  // twice where m has a bit of v, across 1 and down 2; a one-off character takes 10 bytes and any other byte one.
  function doubled(text: TextCode, k: number[], m: number): number[] {
    if (m < 1) return k;
    const [, spans] = /ord\("((?:\\\d+)+)",c\) or 4/.exec(text.after)!, table = [...spans.matchAll(/\\(\d+)/g)].map(([, v]) => Number(v));
    const o: number[] = [];
    for (let i = 0; i < k.length;) {
      const v = k[i] === 6 && (k[i + 1] | 2) === 46 ? 40 : table[k[i] - 1] ?? 4, t = k.slice(i, i + (v >> 2));
      o.push(...t, ...((m & v) > 0 ? t : []));
      i += v >> 2;
    }
    return o;
  }
  // Where PICO-8 puts the blanks, one-off characters and characters of a text, and the cursor after it: a move goes as
  // written, and everything drawn is sx times as wide and sy times as high and advances sx times as far (findings 62).
  function layout(k: number[], sx: number, sy: number): string[] {
    const put: string[] = [], param = (i: number) => k[i] - (k[i] >= 97 ? 87 : 48) - 16;
    let x = 0, y = 0, width = 4, last = 4;
    const draw = (what: string, advance: number) => {
      put.push(`${what} at ${x},${y}`);
      last = advance * sx;
      x += last;
    };
    for (let i = 0; i < k.length;) {
      const c = k[i], command = String.fromCharCode(k[i + 1]);
      if (c === 3 || c === 5) x += param(i + 1);
      if (c === 4 || c === 5) y += param(i + c - 3);
      if (c === 6 && (command === '.' || command === ',')) draw('piece', 8);
      else if (c === 6 && command === 'x') width = param(i + 2) + 16;
      else if (c === 8) x -= last;
      else if (c === 32) draw(`blank ${width}`, width);
      else if (c > 32) draw(`character ${c}`, c >= 128 ? 8 : 4);
      i += c === 3 || c === 4 ? 2 : c === 5 ? 3 : c === 6 ? ({ '.': 10, ',': 10, '-': 3, x: 3, y: 3, d: 3 }[command] ?? 2) : 1;
    }
    return [...put, `cursor at ${x},${y}`];
  }
  // The same layout drawn plain and then scaled.
  const scaled = (plain: string[], sx: number, sy: number) => plain.map(line => line.replace(/at (-?\d+),(-?\d+)$/, (_, x, y) => `at ${x * sx},${y * sy}`));

  for (const files of [['sample-12.bdf'], ['sample-16.bdf'], ['sample-8.bdf'], ['sample-6x8.bdf'], ['sample-7.bdf'], ['sample-12.bdf', 'sample-8.bdf']]) {
    it(`draws each glyph and each of PICO-8's characters of ${files.join(' and ')} scaled, wide, tall and both, with every style`, () => {
      const chars = [' ', 'a', 'W', '你', '好', '…', '　'];
      const { text } = build(files.map((file, k) => ({ font: fontOf(file), chars, code: k + 1 })), true, true);
      const { values, each } = listOf(text);
      // A table as PICO-8 splits it, at the bytes | that remain once the escapes are read, \| being a move.
      const tables = [...text.after.matchAll(/split\("([^"]*)","\|",false\)/g)].map(([, list]) => String.fromCharCode(...bytesIn(list)).split('|').map(from));
      const [P, Q] = [tables.slice(0, files.length), tables.slice(files.length)];
      const strings: number[][] = [];
      for (let i = 0; i < values.length; i += each) {
        const [t0, t1, tx, r0, r1, ry, oc] = values.slice(i + 5, i + 12).map(Number), [pre, gap, mid, post] = values.slice(i + 12, i + 16).map(bytesIn);
        const font = each === 19 ? Number(values[i + 18]) - 1 : 0, pieces: number[] = [];
        for (const row of steps(r0, r1, ry)) {
          if (row > r0) pieces.push(...mid);
          steps(t0, t1, tx).forEach(() => pieces.push(6, oc, 3, 4, 5, 6, 46, 44, 5, 3, ...gap));
        }
        const k = [...pre, ...pieces, ...post], head = k.slice(0, 24), rest = k.slice(24);
        const underline = [8, ...P[font][12], ...k.slice(9, 13), ...Q[font][12]];
        strings.push(k, [...head, ...underline, ...from('\x06i'), ...rest, ...from('\x06-o'), ...rest]);
      }
      P.forEach((before, font) => before.forEach((p, t) => strings.push([...p, t % 2 ? 135 : 97, ...Q[font][t]])));
      for (const up of Q) for (const down of P) strings.push([...up[0], ...down[0]]);
      for (const k of strings) {
        const plain = layout(k, 1, 1);
        for (const [m, sx, sy] of [[1, 2, 1], [2, 1, 2], [3, 2, 2]]) assert.deepEqual(layout(doubled(text, k, m), sx, sy), scaled(plain, sx, sy), `${String.fromCharCode(...k)} in mode ${m}`);
      }
    });
  }

  interface Placed { what: string; x: number; y: number; sx: number; sy: number }
  interface Layout { put: Placed[]; x: number; y: number }
  // Where PICO-8 puts what a whole text draws, as layout does, with wide, tall and pinball print as the text's codes switch
  // them: a text is drawn across by 2 while wide or pinball is on and down by 2 while tall or pinball is on, and \^-w and
  // \^-t leave pinball on (findings 62). Each thing comes with the scale it is drawn at; x and y are the cursor at the end.
  function placed(k: number[]): Layout {
    const put: Placed[] = [], on = new Set<string>(), param = (i: number) => k[i] - (k[i] >= 97 ? 87 : 48);
    let x = 0, y = 0, width = 4, last = 4;
    const sx = () => (on.has('w') || on.has('p') ? 2 : 1), sy = () => (on.has('t') || on.has('p') ? 2 : 1);
    const draw = (what: string, advance: number) => {
      put.push({ what, x, y, sx: sx(), sy: sy() });
      last = advance * sx();
      x += last;
    };
    // The bytes that each control code and each command of \^ here takes.
    const SIZES: Record<number, number> = { 2: 2, 3: 2, 4: 2, 5: 3, 8: 1 }, COMMANDS: Record<string, number> = { '.': 10, ',': 10, '-': 3, x: 3, y: 3, d: 3, o: 5 };
    for (let i = 0; i < k.length;) {
      const c = k[i], command = String.fromCharCode(k[i + 1]), size = c === 6 ? COMMANDS[command] ?? 2 : c < 16 ? SIZES[c] : 1;
      if (size === undefined || (c === 6 && !(command in COMMANDS) && !'wtpiu#b'.includes(command))) throw new Error(`no place for ${c} ${command}`);
      if (c === 3 || c === 5) x += param(i + 1) - 16;
      if (c === 4 || c === 5) y += param(i + c - 3) - 16;
      if (c === 6 && (command === '.' || command === ',')) draw('piece', 8);
      else if (c === 6 && 'wtp'.includes(command)) on.add(command);
      else if (c === 6 && command === '-') on.delete(String.fromCharCode(k[i + 2]));
      else if (c === 6 && command === 'x') width = param(i + 2);
      else if (c === 8) x -= last;
      else if (c === 32) draw(`blank ${width}`, width);
      else if (c >= 16) draw(`character ${c}`, c >= 128 ? 8 : 4);
      i += size;
    }
    return { put, x, y };
  }
  const FONTS = [['sample-12.bdf', 'sample-8.bdf'], ['sample-12.bdf']];
  const codeOf = (files: string[]) =>
    build(files.map((file, k) => ({ font: fontOf(file), chars: [...'你好，世界大小字中ab cd'], code: k + 1 })), true, true).text;
  // What PICO-8 places of each text without wide, tall and pinball print and with them, as the code of the fonts prints it.
  // Each text is printed by a run of the code of its own and by one run that printed the texts before it, which leave the
  // code with another deepest font at times; both must hand on the same.
  function bothOf(files: string[], cases: [string, string][]): Layout[][] {
    const text = codeOf(files), shared = printOf(text);
    return cases.map(pair => pair.map(s => {
      const once = printOf(text)(bytesIn(s));
      assert.deepEqual(shared(bytesIn(s)), once, `${s} after other texts`);
      return placed(once);
    }));
  }

  it('draws a text of one or two fonts under wide, tall, both and pinball as the plain text scaled from its top', () => {
    const texts = ['你好，世界', '\\^f2你好世界', 'ab你好cd', '大\\^f2小\\^f1大', '\\^f0ab\\^f1你', '\\^f2小字\\^f1大'];
    for (const files of FONTS) {
      for (const [codes, sx, sy] of [['\\^w', 2, 1], ['\\^t', 1, 2], ['\\^w\\^t', 2, 2], ['\\^p', 2, 2]] as const) {
        // The codes also stand after the font's code that starts the text.
        const cases = [...texts.map((s): [string, string] => [s, codes + s]), ['\\^f2你好世界', `\\^f2${codes}你好世界`] as [string, string]];
        bothOf(files, cases).forEach(([plain, got], k) => {
          const say = `${files.length} fonts: ${cases[k][1]}`;
          assert.deepEqual(got.put.map(({ what, x, y }) => `${what} at ${x},${y}`), plain.put.map(({ what, x, y }) => `${what} at ${x * sx},${y * sy}`), say);
          assert.deepEqual([got.x, got.y], [plain.x * sx, plain.y * sy], say);
        });
      }
    }
  });

  it('stands glyphs drawn at one height on one baseline, the plain one or the one doubled from the text\'s top, where tall or pinball print switch inside a text', () => {
    const cases: [string, string][] = [['你好\\^f2小字大字\\^f1中', '你好\\^f2小字\\^t大字\\^f1中'], ['大\\^f2小字\\^f1中', '\\^t大\\^f2小\\^-t字\\^f1中'],
      ['\\^f2小大', '\\^f2小\\^t大'], ['你\\^f2好字', '\\^p你\\^f2好\\^-p字'], ['小\\^f2字\\^f1大', '小\\^f2\\^t字\\^-t\\^f1\\^t大'],
      ['\\#2大\\^f2小\\^f1大', '\\^t\\#2大\\^f2小\\^-t\\^f1大'], ['\\^i你\\^f2好', '\\^i你\\^p\\^f2好'], ['\\^u大\\^f2小', '\\^u大\\^t\\^f2小']];
    for (const files of FONTS) {
      bothOf(files, cases).forEach(([plain, got], k) => {
        const say = `${files.length} fonts: ${cases[k][1]}`;
        assert.ok(got.put.some(({ sy }) => sy > 1) && got.put.some(({ sy }) => sy < 2), say);
        assert.deepEqual(got.put.map(({ what, y, sy }) => `${what} at ${y / sy}`), plain.put.map(({ what, y }) => `${what} at ${y}`), say);
        assert.deepEqual([got.y, plain.y], [0, 0], say);
      });
    }
  });

  it('keeps pinball print on where wide or tall print ends, and ends it alone with \\^-p', () => {
    const cases: [string, string][] = [['你好', '\\^p你\\^-w好'], ['你好', '\\^p你\\^-t好'], ['你好', '\\^w\\^p你\\^-p好'], ['你好', '\\^t\\^p你\\^-p好'], ['你好', '\\^p你\\^-p好']];
    // The scale of the first thing drawn of each text and of its last, across and down, as PICO-8 draws them.
    const scales = [[2, 2], [2, 2], [2, 2], [2, 2], [2, 2], [2, 1], [2, 2], [1, 2], [2, 2], [1, 1]];
    for (const files of FONTS) {
      const both = bothOf(files, cases);
      assert.deepEqual(both.map(([, got]) => [got.put[0], got.put[got.put.length - 1]].map(({ sx, sy }) => [sx, sy])).flat(), scales, `${files.length} fonts`);
      both.forEach(([plain, got], k) => {
        const say = `${files.length} fonts: ${cases[k][1]}`, across = new Set(got.put.map(({ sx }) => sx)).size === 1;
        got.put.forEach((p, i) => {
          assert.equal(p.y, plain.put[i].y * p.sy, `${say}: ${i} down`);
          if (across) assert.equal(p.x, plain.put[i].x * p.sx, `${say}: ${i} across`);
        });
        // Where the scale across changes, a glyph's things lie as the plain glyph's, scaled from its cell.
        const cell = got.put.findIndex(({ sx }) => sx !== got.put[0].sx);
        if (cell > 0) got.put.slice(cell).forEach((p, i) => assert.equal(p.x - got.put[cell].x, (plain.put[cell + i].x - plain.put[cell].x) * p.sx, `${say}: ${cell + i} across`));
      });
    }
  });

  it('builds the code that scales only where it is asked for, and the styled code without it as before', () => {
    for (const files of FONTS) {
      const fonts = files.map((file, k) => ({ font: fontOf(file), chars: [...'你好ab'], code: k + 1 }));
      const [styled, scaling, alone] = [build(fonts, true), build(fonts, true, true), build(fonts, false, true)];
      assert.deepEqual([styled.text.after.includes('local function sc('), scaling.text.after.includes('local function sc(')], [false, true]);
      assert.deepEqual(alone, scaling);
      assert.ok(countTokens(inCode(scaling.text)) > countTokens(inCode(styled.text)));
    }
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
      assert.deepEqual(build(fonts.map((font, k) => ({ font, chars: drawn![k], code: golden.fonts[k].code })), golden.styled, golden.scaled).text, text);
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
