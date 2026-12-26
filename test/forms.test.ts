import * as assert from 'assert';
import * as fs from 'fs';
import type { Run } from '../src/cart/runs';
import { blankMemory, MUSIC, SFX } from '../src/cart/memory';
import { beside, dataFilesOf, formOf, inCode, packed, readForm } from '../src/text/forms';
import type { TextCode } from '../src/text/forms';
import { fileText, recordLine } from '../src/text/generated';
import { literal } from '../src/text/p8scii';
import { countTokens } from '../src/text/tokens';
import { firstDiff, fixture, randomOf, withRest } from './helpers';

// An expected output of the two further forms, which differ from the form with the data in the code in the Lua of the data
// alone, which PICO-8 drew as that form (q17a.js): the case of golden/ that it is made of; the name of the file beside the
// cart, or the runs of the cart, each its address and its length; and whether the cart calls reload.
type Pairs = [number, number][];
type Expected = { golden: string; guard: boolean; tokens: number } & ({ form: 'beside'; file: string } | { form: 'packed'; runs: Pairs });

const textIn = (name: string) => fs.readFileSync(fixture(`text/${name}`), 'utf8');
const casesIn = (folder: string) => fs.readdirSync(fixture(`text/${folder}`)).filter(file => file.endsWith('.json')).map(file => file.slice(0, -'.json'.length));
const GOLDEN = casesIn('golden'), FORMS = casesIn('golden-forms');
const runsOf = (pairs: Pairs): Run[] => pairs.map(([address, length]) => ({ address, length }));

// The text of a case of golden/, its code cut around the line that holds its stream.
function textOfCase(name: string): TextCode {
  const stream = Uint8Array.from(Buffer.from(JSON.parse(textIn(`golden/${name}.json`)).stream, 'hex'));
  const parts = textIn(`golden/${name}.lua`).split(`local n,d,p,r,c={},${literal(stream)},1,1>>>16,0\n`);
  assert.equal(parts.length, 2, name);
  return { stream, before: parts[0], after: parts[1] };
}

// The text of a case with a stream of that many random bytes in place of its own.
function textOfLength(length: number): TextCode {
  const random = randomOf(length);
  return { ...textOfCase('one-plain'), stream: Uint8Array.from({ length }, () => random.below(256)) };
}

const NOTHING: TextCode = { stream: new Uint8Array(0), before: '', after: '' };
// What the sheet, the map, the flags and the sfx of a file beside a cart hold.
const FILE_BYTES = 16896;
const named = (number: number) => `a.text${number}.p8`;
const NOT_FOUND = ' not found.\\nto export, use the commands\\nof pico-8 toolbox"';

describe('the forms of the generated code', () => {
  it('have the 15 expected outputs', () => assert.equal(FORMS.length, 15));

  for (const name of FORMS) {
    it(`give the code and the tokens expected for ${name}`, () => {
      const expected: Expected = JSON.parse(textIn(`golden-forms/${name}.json`)), text = textOfCase(expected.golden);
      const code = expected.form === 'beside' ? beside(text, () => expected.file, expected.guard).code : packed(text, runsOf(expected.runs), expected.guard);
      assert.equal(code, textIn(`golden-forms/${name}.lua`));
      assert.equal(countTokens(code), expected.tokens);
    });
  }

  // The memory of each file beside the cart, and the lines that read the stream from them.
  const written = (text: TextCode, reloads = false) => {
    const { code, memories } = beside(text, named, reloads);
    return { memories, lines: code.slice(text.before.length, code.length - text.after.length).split('\n') };
  };
  const memoryOf = (part: Uint8Array) => {
    const memory = blankMemory();
    memory.set(part.subarray(0, MUSIC));
    memory.set(part.subarray(MUSIC), SFX);
    return memory;
  };

  it('lay a stream from the sheet to the flags of the file beside the cart, then into its sfx', () => {
    const cases: [number, string, number][] = [
      [1, '0,1', 1], [MUSIC, '0,12544', 0x3100], [MUSIC + 1, '0,12544,12800,1', 0x3201], [FILE_BYTES, '0,12544,12800,4352', 0x4300],
    ];
    for (const [length, runs, end] of cases) {
      const text = textOfLength(length), { memories, lines } = written(text);
      assert.deepEqual([memories.length, memories[0].length, firstDiff(memories[0], memoryOf(text.stream))], [1, 0x4300, undefined], `${length} bytes`);
      assert.deepEqual(lines, [
        `if (reload(0,0,${end},"a.text1.p8")<${end}) cls() stop"a.text1.p8${NOT_FOUND}`, `local n,d,p,r,c,m={},"",1,1>>>16,0,split"${runs}"`,
        'for i=1,#m,2 do d..=chr(peek(m[i],m[i+1])) end', `reload(0,0,${end})`, '',
      ], `${length} bytes`);
    }
  });

  it('lay what one file does not take of a stream into as many more as it needs, and none of it in the code', () => {
    const cases: [number, string[]][] = [
      [FILE_BYTES + 1, ['a.text1.p8,0,12544', 'a.text1.p8,12800,4352', 'a.text2.p8,0,1']],
      [2 * FILE_BYTES, ['a.text1.p8,0,12544', 'a.text1.p8,12800,4352', 'a.text2.p8,0,12544', 'a.text2.p8,12800,4352']],
      [2 * FILE_BYTES + MUSIC + 7, ['a.text1.p8,0,12544', 'a.text1.p8,12800,4352', 'a.text2.p8,0,12544', 'a.text2.p8,12800,4352', 'a.text3.p8,0,12544', 'a.text3.p8,12800,7']],
    ];
    for (const [length, runs] of cases) {
      const text = textOfLength(length), { memories, lines } = written(text);
      const parts = Array.from({ length: Math.ceil(length / FILE_BYTES) }, (_, k) => memoryOf(text.stream.subarray(k * FILE_BYTES, (k + 1) * FILE_BYTES)));
      assert.deepEqual([memories.length, memories.map((memory, k) => firstDiff(memory, parts[k]))], [parts.length, parts.map(() => undefined)], `${length} bytes`);
      assert.deepEqual(lines, [
        `local n,d,p,r,c,m={},"",1,1>>>16,0,split("${runs.join(',').replace(/,/g, '\\n')}","\\n")`, 'for i=1,#m,3 do',
        ` if (reload(0,m[i+1],m[i+2],m[i])<m[i+2]) cls() stop(m[i].."${NOT_FOUND})`, ' d..=chr(peek(0,m[i+2]))', 'end', 'reload()', '',
      ], `${length} bytes`);
      assert.deepEqual(written(text, true).lines.slice(0, 8), [...lines.slice(0, 6), 'm={}', 'local l=reload'], `${length} bytes`);
    }
  });

  it('never take fewer tokens beside the cart than packed into it, with and without a rest in the code', () => {
    const texts = [...FORMS.filter(name => name.endsWith('-packed')).map(name => textOfCase(name.slice(0, -'-packed'.length))), ...[17100, 40000].map(textOfLength)];
    assert.equal(texts.length, 5);
    for (const text of texts) {
      for (const reloads of [false, true]) {
        const { length } = text.stream, tokens = countTokens(beside(text, named, reloads).code);
        for (const runs of [[[0, length]], [[0, length - 1]], [[768, 64], [8832, 64]], []] as Pairs[]) {
          const exported = countTokens(packed(text, runsOf(runs), reloads));
          assert.ok(tokens >= exported, `${length} bytes, reload ${reloads}: ${tokens} tokens beside and ${exported} packed into ${JSON.stringify(runs)}`);
        }
      }
    }
  });

  it('keep the data in the code of a cart without a blank part, and give no code where no font has a glyph wanted', () => {
    const text = textOfCase('one-plain'), runs = runsOf([[768, 64]]);
    for (const reloads of [false, true]) {
      assert.equal(packed(text, [], reloads), inCode(text));
      assert.deepEqual([packed(NOTHING, runs, reloads), packed(NOTHING, [], reloads)], ['', '']);
      assert.deepEqual(beside(NOTHING, named, reloads), { code: '', memories: [] });
    }
  });
});

describe('the generated code read back', () => {
  // Each form under development of a text, with the memories of its files and the form that it is.
  const besideOf = (text: TextCode) => [false, true].map(reloads => ({ form: 'beside', ...beside(text, number => `my "game", ${number}.text.p8`, reloads) }));
  const formsOf = (text: TextCode) => [{ form: 'code', code: inCode(text), memories: [] }, ...besideOf(text)];
  const BREAKS = ['\n', '\r\n', '\r'];

  for (const name of GOLDEN) {
    it(`gives the text of ${name} from each form, whatever the line breaks`, () => {
      const text = textOfCase(name);
      for (const { form, code, memories } of formsOf(text)) {
        for (const eol of BREAKS) {
          const written = code.replace(/\n/g, eol);
          assert.equal(formOf(written), form);
          assert.deepEqual(readForm(written, memories), text, `${form}, ${JSON.stringify(eol)}`);
        }
      }
    });
  }

  it('gives a stream that reaches into the sfx of its file, and one in several files, whatever the line breaks', () => {
    for (const length of [1, MUSIC, MUSIC + 1, FILE_BYTES, FILE_BYTES + 1, 40000]) {
      const text = textOfLength(length);
      for (const { form, code, memories } of formsOf(text)) {
        for (const written of BREAKS.map(eol => code.replace(/\n/g, eol))) {
          assert.deepEqual([formOf(written), readForm(written, memories)], [form, text], `${form}, ${length} bytes`);
        }
      }
    }
  });

  it('gives a stream of which version 0.2.0 left a rest in the code beside one file', () => {
    const text = textOfLength(17100), code = withRest(text, 'a.text.p8'), { memories: [memory] } = beside(text, named, false);
    assert.deepEqual([formOf(code), dataFilesOf(code), readForm(code, [memory])], ['beside', ['a.text.p8'], text]);
  });

  it('reads the whole text of a generated file, whose first lines then stand before the data', () => {
    const text = textOfCase('two-styled-small'), record = recordLine({ fonts: [{ code: 1, file: 'a.bdf' }], default: 1 });
    const first = fileText(record, '', '\n');
    for (const { form, code, memories } of formsOf(text)) {
      const file = fileText(record, code, '\r\n');
      assert.deepEqual([formOf(file), readForm(file, memories)], [form, { ...text, before: first + text.before }]);
    }
  });

  it('gives the paths of the data files that the form beside reads, and none for any other code', () => {
    const nameOf = (number: number) => `../shared/my, "game".text${number}.p8`;
    for (const [text, count] of [[textOfCase('one-plain'), 1], [textOfLength(40000), 3]] as const) {
      const names = [1, 2, 3].slice(0, count).map(nameOf), { code } = beside(text, nameOf, true);
      assert.deepEqual([code, code.replace(/\n/g, '\r\n'), fileText('-- the first lines', code, '\n')].map(dataFilesOf), [names, names, names]);
      assert.deepEqual([inCode(text), packed(text, runsOf([[768, 64]]), true), code.slice(0, -20), ''].map(dataFilesOf), [[], [], [], []]);
    }
  });

  it('gives the text without a glyph from an empty code and from a generated file without code', () => {
    const record = recordLine({ fonts: [{ code: 1, file: 'a.bdf', only: true }], default: 1 });
    for (const written of ['', ...BREAKS.map(eol => fileText(record, inCode(NOTHING), eol))]) {
      assert.deepEqual([formOf(written), readForm(written)], ['code', NOTHING]);
    }
  });

  it('gives nothing for a code cut short anywhere', () => {
    for (const { form, code, memories } of [...formsOf(textOfCase('one-plain')), ...besideOf(textOfLength(17100))]) {
      for (let end = 1; end < code.length; end++) {
        const cut = code.slice(0, end);
        if (formOf(cut) !== undefined || readForm(cut, memories) !== undefined) assert.fail(`${form}: read ${end} of ${code.length} characters`);
      }
    }
  });

  it('gives nothing for the form beside the cart without the memory of one of its files, and for one that it does not write so', () => {
    const one = textOfCase('one-plain'), n = one.stream.length, guard = ['\n  d=d or 0 ', '\n  d=d or 1 '];
    const cases: [TextCode, string[][]][] = [
      [one, [[`split"0,${n}"`, `split"0,${n - 1}"`], [`reload(0,0,${n})`, `reload(0,0,${n - 1})`], guard]],
      [textOfLength(17100), [['\\n12800\\n4352', '\\n12800\\n4351'], ['\\na.text2.p8\\n0\\n204"', '"'],
        ['a.text2.p8', 'a.text1.p8'], ['\nreload()\n', '\nreload(0)\n'], ['stop(m[i]', 'stop(m[1]'], guard]],
    ];
    for (const [text, changed] of cases) {
      const { code, memories } = beside(text, named, true), without = memories.map((_, k) => memories.map((memory, at) => (at === k ? undefined : memory)));
      const cut = memories.map((_, k) => memories.map((memory, at) => (at === k ? memory.subarray(0, 100) : memory)));
      assert.deepEqual([readForm(code, memories), readForm(code), ...[...without, ...cut].map(some => readForm(code, some))], [text, ...Array(1 + 2 * memories.length).fill(undefined)]);
      for (const [from, to] of changed) {
        assert.ok(code.includes(from), from);
        assert.equal(readForm(code.replace(from, to), memories), undefined, to);
      }
    }
  });

  it('gives nothing for another Lua file and for a packed code', () => {
    const text = textOfCase('one-plain'), { memories } = beside(text, named, false);
    const others = ['x=1\nprint("你好")\n', '-- the text of the game\n', '-- the text of the game\n-- in two lines\n', 'do\nlocal g,u,_p={},{},print\nend\nend\n',
      fileText('-- pico-8 toolbox text: {}', 'x=1\n', '\n'), packed(text, runsOf([[768, text.stream.length]]), true)];
    for (const written of others) assert.deepEqual([formOf(written), readForm(written, memories)], [undefined, undefined], written.slice(0, 80));
  });

  const MARKS = ['<<<<<<< HEAD', '||||||| 091e08b', '=======', '>>>>>>> menu'];
  // What git writes where two versions of a file differ in one line; base: that line before both, as diff3 shows it too.
  const conflict = (lines: readonly string[], at: number, theirs: string, base?: string) =>
    [...lines.slice(0, at), MARKS[0], lines[at], ...(base === undefined ? [] : [MARKS[1], base]), MARKS[2], theirs, MARKS[3], ...lines.slice(at + 1), ''].join('\n');

  it('gives nothing for a generated file with a conflict of git, whichever line it is in, the record and the list of classes among them', () => {
    const text = textOfCase('one-plain'), records = ['fonts/a.bdf', 'a.bdf'].map(file => recordLine({ fonts: [{ code: 1, file }], default: 1 }));
    for (const { form, code, memories } of formsOf(text)) {
      const lines = fileText(records[0], code, '\n').split('\n').slice(0, -1), list = lines.findIndex(line => line.startsWith('local q=split"'));
      assert.equal(formOf(lines.join('\n') + '\n'), form);
      const merged = [
        ...lines.map((line, at) => conflict(lines, at, line + ' ')), conflict(lines, 1, records[1]), conflict(lines, 1, records[1], records[0]),
        conflict(lines, list, lines[list].replace(',94,', ',95,')), conflict(fileText(records[0], '', '\n').split('\n').slice(0, -1), 1, records[1]),
      ];
      const read = merged.flatMap(written => ['\n', '\r\n'].map(eol => written.replace(/\n/g, eol)))
        .filter(file => formOf(file) !== undefined || readForm(file, memories) !== undefined);
      // Where the marks stand in those that are read, by the line of the first.
      assert.deepEqual(read.map(file => file.split(/\r?\n/).indexOf(MARKS[0])), [], form);
    }
  });

  it('gives nothing for a generated file in which one mark of a conflict was left, whichever it is and wherever it stands', () => {
    const record = recordLine({ fonts: [{ code: 1, file: 'a.bdf' }], default: 1 });
    for (const { form, code, memories } of [...formsOf(textOfCase('one-plain')), ...besideOf(textOfLength(17100))]) {
      const lines = fileText(record, code, '\n').split('\n');
      for (const mark of MARKS) {
        const read = lines.map((_, at) => [...lines.slice(0, at), mark, ...lines.slice(at)].join('\n'))
          .filter(file => formOf(file) !== undefined || readForm(file, memories) !== undefined);
        assert.deepEqual(read.map(file => file.split('\n').indexOf(mark)), [], `${form}, ${mark}`);
      }
    }
  });

  it('gives nothing where both versions of the data were kept without the marks', () => {
    const text = textOfCase('one-plain'), other = textOfCase('kana-plain'), long = textOfLength(17100);
    const { code, memories } = beside(text, named, false), several = beside(long, named, false);
    const lua = (of: TextCode, form: string) => form.slice(of.before.length, form.length - of.after.length);
    const own = lua(text, inCode(text)), theirs = lua(other, inCode(other)), ownBeside = lua(text, code), inFiles = lua(long, several.code);
    for (const both of [own + theirs, own + ownBeside, ownBeside + own, ownBeside + ownBeside, ownBeside + inFiles, inFiles + ownBeside, inFiles + inFiles]) {
      const written = text.before + both + text.after;
      assert.deepEqual([formOf(written), readForm(written, memories), readForm(written, several.memories)], [undefined, undefined, undefined]);
    }
  });
});
