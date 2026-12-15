// The three forms of the generated code, which differ in the Lua of their data alone (m7 flow Calls 7 and 11), a port of the
// prototype forms.js. On PICO-8 they draw the same and leave the cart's memory as the cart has it (findings 43, 44 and 47).
// - In the code: the stream of glyphs is a string of the code.
// - Beside: it lies in a cart file beside the cart, where the code would be too large with it. The code reads that file from
//   the disk over the cart's memory, takes the stream from there and reads the cart's own memory back.
// - Packed: it lies in the blank parts of a cart that is exported. The code reads them and puts their zeros back, and where
//   the cart calls reload, puts them back after each reload too.
// What the memory does not take of a stream stays in the code. The form beside reads its data by the loop of the packed
// form and has the same reload, with no runs to blank, so that a game that runs under development has the tokens for its
// export.
import { fill } from '../cart/blank';
import { place } from '../cart/runs';
import type { Run } from '../cart/runs';
import { blankMemory, MEMORY_SIZE, MUSIC, SFX } from '../cart/memory';
import { generatedStart, hasConflict, isGenerated } from './generated';
import { bytesOf, literal, literalBytes, textOf } from './p8scii';

// The generated code without the Lua of its data: the stream of glyphs, and the code before and after that Lua, its lines
// ended by line feeds. All three are empty where no font has a glyph for a character wanted, which needs no code.
export interface TextCode { stream: Uint8Array; before: string; after: string }

// The file beside the cart holds the stream in its sheet, map and flags, which lie one after the other, then in its sfx.
const FILE: readonly Run[] = [{ address: 0, length: MUSIC }, { address: SFX, length: MEMORY_SIZE - SFX }];
// What a game does where the file of the name is not there: it was not kept with the cart, or PICO-8 itself exported the
// cart, which cannot take the file along.
const notFound = (name: string) => `cls() stop${literal(bytesOf(`${name} not found.\nto export, use the commands\nof pico-8 toolbox`))}`;
// m holds the runs of the data. A reload that names a file reads that cart, which has no data in its blank parts. It is set
// by rawset as print is (build.ts).
const RELOAD = `local l=reload
rawset(_ENV,"reload",function(...)
 local v,d,s,n,f=l(...),...
 if not f then
  d=d or 0 s=s or 0 n=n or 0x4300
  for i=1,#m,2 do
   local a,e=max(s,m[i]),min(s+n,m[i]+m[i+1])
   if (a<e) memset(d+a-s,0,e-a)
  end
 end
 return v
end)
`;

const around = ({ stream, before, after }: TextCode, data: string) => (stream.length === 0 ? '' : before + data + after);

// The stream's first bytes from the runs, with what else is done at each run. The runs are one string, so that any number
// of them costs the same tokens.
const fromRuns = (runs: readonly Run[], also = '') => `local n,d,p,r,c,m={},"",1,1>>>16,0,split"${runs.flatMap(run => [run.address, run.length]).join(',')}"
for i=1,#m,2 do d..=chr(peek(m[i],m[i+1]))${also} end
`;

// What the runs do not take of the stream.
function fromCode(runs: readonly Run[], stream: Uint8Array): string {
  const taken = runs.reduce((sum, run) => sum + run.length, 0);
  return taken < stream.length ? `d..=${literal(stream.subarray(taken))}\n` : '';
}

export function inCode(text: TextCode): string {
  return around(text, `local n,d,p,r,c={},${literal(text.stream)},1,1>>>16,0\n`);
}

// name: the path of the file from the cart's folder; memory: what the file holds. reloads: the cart's code names reload.
export function beside(text: TextCode, name: string, reloads: boolean): { code: string; memory: Uint8Array } {
  const runs = place(FILE, text.stream.length), end = Math.max(0, ...runs.map(run => run.address + run.length));
  const data = `if (reload(0,0,${end},${literal(bytesOf(name))})<${end}) ${notFound(name)}
${fromRuns(runs)}${fromCode(runs, text.stream)}reload(0,0,${end})
${reloads ? 'm={}\n' + RELOAD : ''}`;
  return { code: around(text, data), memory: fill(blankMemory(), runs, text.stream) };
}

// runs: the blank parts of the cart that hold the stream's first bytes, as place gives them; without one the whole stream
// stays in the code.
export function packed(text: TextCode, runs: readonly Run[], reloads: boolean): string {
  if (runs.length === 0) return inCode(text);
  return around(text, `${fromRuns(runs, ' memset(m[i],0,m[i+1])')}${fromCode(runs, text.stream)}${reloads ? RELOAD : ''}`);
}

// The Lua of the data as inCode writes it, with the string of the stream, and as beside does, with the name of the file, the
// bytes that each of its two runs holds, the string of what they do not take, and the reload of a cart that calls it.
const IN_CODE = /^local n,d,p,r,c=\{\},(".*"),1,1>>>16,0\n/m;
const BESIDE = /^if \(reload\(0,0,\d+,(".*")\)<\d+\) .*\nlocal n,d,p,r,c,m=.*"0,(\d+)(?:,\d+,(\d+))?"\n.*\n(?:d\.\.=(".*")\n)?reload\(.*\)\n(m=\{\}\n[^]*?\nend\)\n)?/m;
// The start of the line that reads the data, in every form.
const READS = '\nlocal n,d,p,r,c';
// The end of the generated code: two lines that stand together nowhere else in it, which a code cut short lacks.
const END = '\nend)\nend\n';

// The developer's code around the generated code in its file, of a text that readForm gave of the whole file: what stands
// before the generated code's first line, and what follows these two lines.
export const codeAround = ({ before, after }: TextCode): { before: string; after: string } =>
  ({ before: before.slice(0, generatedStart(before)), after: after.slice(after.indexOf(END) + END.length) });

// A code cut around the Lua of its data, whatever its line breaks; undefined for a text without that Lua, for a code cut
// short, for one in which git left a conflict, wherever it is, and for one that holds the Lua twice, as where both versions
// of a conflict were kept.
function cut(code: string, lua: RegExp): { lua: RegExpExecArray; before: string; after: string } | undefined {
  const text = code.replace(/\r\n?/g, '\n'), found = lua.exec(text);
  if (found === null || hasConflict(text) || text.split(READS).length !== 2) return undefined;
  const after = text.slice(found.index + found[0].length);
  return after.includes(END) ? { lua: found, before: text.slice(0, found.index), after } : undefined;
}

// Whether a text is a generated file's without code, as where no font has a glyph wanted.
const holdsNoCode = (text: string) => isGenerated(text) && text.split(/\r\n?|\n/).every(line => line.trim() === '' || line.startsWith('-- '));

// The form of a generated code, or of the whole text of a generated file. One without code counts as in the code.
export function formOf(code: string): 'code' | 'beside' | undefined {
  if (holdsNoCode(code) || cut(code, IN_CODE) !== undefined) return 'code';
  return cut(code, BESIDE) === undefined ? undefined : 'beside';
}

// The data file that a generated code of the form beside reads, by its path from the cart's folder; undefined for any other.
export function dataFileOf(code: string): string | undefined {
  const name = formOf(code) === 'beside' ? literalBytes(cut(code, BESIDE)!.lua[1]) : undefined;
  return name && textOf(name);
}

// The text of a code in one of the forms under development; of the whole text of a generated file, before then holds the
// file's first lines too. data: the memory of the file beside the cart, as dataMemory gives it, without which the form
// beside gives undefined.
export function readForm(code: string, data?: Uint8Array): TextCode | undefined {
  if (holdsNoCode(code)) return { stream: new Uint8Array(0), before: '', after: '' };
  const own = cut(code, IN_CODE);
  if (own !== undefined) {
    const stream = literalBytes(own.lua[1]);
    return stream === undefined ? undefined : { stream, before: own.before, after: own.after };
  }
  const other = cut(code, BESIDE);
  if (data === undefined || other === undefined) return undefined;
  const { lua: [lua, file, low, high = '0', over = '""', reload], before, after } = other;
  const name = literalBytes(file), rest = literalBytes(over);
  if (name === undefined || rest === undefined) return undefined;
  const stream = Uint8Array.from([...data.subarray(0, Number(low)), ...data.subarray(SFX, SFX + Number(high)), ...rest]);
  const text = { stream, before, after };
  // Only the Lua that beside writes for this stream is read, so that its runs and its numbers are right.
  return beside(text, textOf(name), reload !== undefined).code === before + lua + after ? text : undefined;
}
