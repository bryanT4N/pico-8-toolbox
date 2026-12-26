// The three forms of the generated code, which differ in the Lua of their data alone (m7 flow Calls 7 and 11), a port of the
// prototype forms.js. On PICO-8 they draw the same and leave the cart's memory as the cart has it (findings 43, 44 and 47).
// - In the code: the stream of glyphs is a string of the code.
// - Beside: it lies in cart files beside the cart, as many as it needs, where the code would be too large with it. The code
//   reads each of them from the disk over the cart's memory, takes the next part of the stream from there and reads the cart's
//   own memory back at the end.
// - Packed: it lies in the blank parts of a cart that is exported. The code reads them and puts their zeros back, and where
//   the cart calls reload, puts them back after each reload too.
// What the blank parts of a cart do not take of a packed stream stays in the code. The form beside has the reload of the packed
// form, with no runs to blank, and never takes fewer tokens than that form, so that a game that runs under development has the
// tokens for its export.
import { fill } from '../cart/blank';
import { place } from '../cart/runs';
import type { Run } from '../cart/runs';
import { blankMemory, MEMORY_SIZE, MUSIC, SFX } from '../cart/memory';
import { generatedStart, hasConflict, isGenerated } from './generated';
import { bytesOf, literal, literalBytes, textOf } from './p8scii';

// The generated code without the Lua of its data: the stream of glyphs, and the code before and after that Lua, its lines
// ended by line feeds. All three are empty where no font has a glyph for a character wanted, which needs no code.
export interface TextCode { stream: Uint8Array; before: string; after: string }

// A file beside the cart holds its part of the stream in its sheet, map and flags, which lie one after the other, then in its
// sfx.
const FILE: readonly Run[] = [{ address: 0, length: MUSIC }, { address: SFX, length: MEMORY_SIZE - SFX }];
const FILE_SIZE = FILE.reduce((sum, run) => sum + run.length, 0);
// What a game says after the name of a file that is not there: it was not kept with the cart, or PICO-8 itself exported the
// cart, which cannot take the file along.
const NOT_FOUND = ' not found.\nto export, use the commands\nof pico-8 toolbox';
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

// A stream that one file takes. Version 0.2.0 left in the code what one file does not take of a longer stream, which is still
// read.
function fromFile(name: string, stream: Uint8Array): string {
  const runs = place(FILE, stream.length), end = Math.max(0, ...runs.map(run => run.address + run.length));
  return `if (reload(0,0,${end},${literal(bytesOf(name))})<${end}) cls() stop${literal(bytesOf(name + NOT_FOUND))}
${fromRuns(runs)}${fromCode(runs, stream)}reload(0,0,${end})
`;
}

// A stream in several files, each run of a file with the file's name before it, one to a line, as a name can hold a comma.
function fromFiles(names: readonly string[], stream: Uint8Array): string {
  const runs = names.flatMap((name, k) => place(FILE, stream.length - k * FILE_SIZE).flatMap(run => [name, run.address, run.length]));
  return `local n,d,p,r,c,m={},"",1,1>>>16,0,split(${literal(bytesOf(runs.join('\n')))},"\\n")
for i=1,#m,3 do
 if (reload(0,m[i+1],m[i+2],m[i])<m[i+2]) cls() stop(m[i]..${literal(bytesOf(NOT_FOUND))})
 d..=chr(peek(0,m[i+2]))
end
reload()
`;
}

const fromBeside = (text: TextCode, names: readonly string[], reloads: boolean) =>
  around(text, (names.length === 1 ? fromFile(names[0], text.stream) : fromFiles(names, text.stream)) + (reloads ? 'm={}\n' + RELOAD : ''));

// nameOf: the path of each file from the cart's folder, by its number from 1 on; reloads: the cart's code names reload.
// memories: what each file holds.
export function beside(text: TextCode, nameOf: (number: number) => string, reloads: boolean): { code: string; memories: Uint8Array[] } {
  const parts = Array.from({ length: Math.ceil(text.stream.length / FILE_SIZE) }, (_, k) => text.stream.subarray(k * FILE_SIZE, (k + 1) * FILE_SIZE));
  return { code: fromBeside(text, parts.map((_, k) => nameOf(k + 1)), reloads), memories: parts.map(part => fill(blankMemory(), FILE, part)) };
}

// runs: the blank parts of the cart that hold the stream's first bytes, as place gives them; without one the whole stream
// stays in the code.
export function packed(text: TextCode, runs: readonly Run[], reloads: boolean): string {
  if (runs.length === 0) return inCode(text);
  return around(text, `${fromRuns(runs, ' memset(m[i],0,m[i+1])')}${fromCode(runs, text.stream)}${reloads ? RELOAD : ''}`);
}

// The Lua of the data as inCode writes it, with the string of the stream; as fromFile does, with the name of the file, the bytes
// that each of its two runs holds and the string of what they do not take; and as fromFiles does, with the string of the names
// and runs. The last two with the reload of a cart that calls it.
const IN_CODE = /^local n,d,p,r,c=\{\},(".*"),1,1>>>16,0\n/m;
const IN_FILE = /^if \(reload\(0,0,\d+,(".*")\)<\d+\) .*\nlocal n,d,p,r,c,m=.*"0,(\d+)(?:,\d+,(\d+))?"\n.*\n(?:d\.\.=(".*")\n)?reload\(.*\)\n(m=\{\}\n[^]*?\nend\)\n)?/m;
const IN_FILES = /^local n,d,p,r,c,m=.*split\((".*"),"\\n"\)\nfor .*\n.*\n.*\nend\nreload\(\)\n(m=\{\}\n[^]*?\nend\)\n)?/m;
// The start of the line that reads the data, in every form.
const READS = '\nlocal n,d,p,r,c';
// The end of the generated code: two lines that stand together nowhere else in it, which a code cut short lacks.
const END = '\nend)\nend\n';

// The developer's code around the generated code in its file, of a text that readForm gave of the whole file: what stands
// before the generated code's first line, and what follows these two lines.
export const codeAround = ({ before, after }: TextCode): { before: string; after: string } =>
  ({ before: before.slice(0, generatedStart(before)), after: after.slice(after.indexOf(END) + END.length) });

interface Cut { lua: RegExpExecArray; before: string; after: string }

// A code cut around the Lua of its data, whatever its line breaks; undefined for a text without that Lua, for a code cut
// short, for one in which git left a conflict, wherever it is, and for one that holds the Lua twice, as where both versions
// of a conflict were kept.
function cut(code: string, lua: RegExp): Cut | undefined {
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
  return filesIn(code) === undefined ? undefined : 'beside';
}

// The data files that a generated code reads, by their paths from the cart's folder in the order of their numbers; none for a
// code that is not of the form beside.
export const dataFilesOf = (code: string): string[] => filesIn(code)?.names ?? [];

// What a code of the form beside says of its data: the names of its files, how many bytes of the stream these hold, and the
// string of the rest, with the reload of a cart that calls it.
function filesIn(code: string): Cut & { names: string[]; length: number; rest: Uint8Array; reloads: boolean } | undefined {
  const one = cut(code, IN_FILE);
  if (one !== undefined) {
    const [, file, low, high = '0', over = '""', reload] = one.lua, name = literalBytes(file), rest = literalBytes(over);
    return name && rest && { ...one, names: [textOf(name)], length: Number(low) + Number(high), rest, reloads: reload !== undefined };
  }
  const several = cut(code, IN_FILES), list = several && literalBytes(several.lua[1]);
  if (several === undefined || list === undefined) return undefined;
  const values = textOf(list).split('\n'), column = (place: number) => values.filter((_, k) => k % 3 === place);
  return {
    ...several, names: [...new Set(column(0))], length: column(2).reduce((sum, length) => sum + Number(length), 0), rest: new Uint8Array(0),
    reloads: several.lua[2] !== undefined,
  };
}

// The text of a code in one of the forms under development; of the whole text of a generated file, before then holds the
// file's first lines too. memories: those of the files that dataFilesOf gives, in their order, as dataMemory gives them; the
// form beside gives undefined where one of them is missing.
export function readForm(code: string, memories: readonly (Uint8Array | undefined)[] = []): TextCode | undefined {
  if (holdsNoCode(code)) return { stream: new Uint8Array(0), before: '', after: '' };
  const own = cut(code, IN_CODE);
  if (own !== undefined) {
    const stream = literalBytes(own.lua[1]);
    return stream === undefined ? undefined : { stream, before: own.before, after: own.after };
  }
  const files = filesIn(code);
  if (files === undefined) return undefined;
  const { lua: [lua], before, after, names, length, rest, reloads } = files, parts = names.map((_, k) => memories[k]);
  if (!parts.every(memory => memory !== undefined)) return undefined;
  const held = parts.flatMap(memory => FILE.flatMap(run => [...memory.subarray(run.address, run.address + run.length)]));
  const text = { stream: Uint8Array.from([...held.slice(0, length), ...rest]), before, after };
  // Only the Lua that is written for this stream and these files is read, so that its runs and its numbers are right.
  return fromBeside(text, names, reloads) === before + lua + after ? text : undefined;
}
