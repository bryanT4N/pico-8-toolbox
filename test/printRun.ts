import type { TextCode } from '../src/text/forms';
import { bytesOf } from '../src/text/p8scii';
import { decode } from '../src/text/rangeCoder';
import { lauxlib, lua, lualib, to_luastring } from './fengari';

// The control codes that PICO-8 writes as \ and a sign in a string.
const ESCAPES: Record<string, number> = { '*': 1, '#': 2, '-': 3, '|': 4, '+': 5, '^': 6, b: 8 };

// The bytes that PICO-8 holds for a text as the code writes it, with its escapes of one sign.
export const bytesIn = (written: string): number[] => bytesOf(written.replace(/\\([*#\-|+^b])/g, (_, c: string) => String.fromCharCode(ESCAPES[c])));

// The code of the generated print as Lua 5.3 reads it: PICO-8's escapes of control codes in strings, its integer division,
// its compound assignments and its if whose condition in brackets takes the rest of the line.
function asLua53(code: string): string {
  const outside = (part: string) => part.replace(/\\/g, '//').replace(/([A-Za-z_]\w*)(\.\.|\+|-|\|)=/g, '$1=$1$2');
  return code.split('\n').map(line => {
    let out = '', at = 0;
    for (const string of line.matchAll(/"(?:[^"\\]|\\[\s\S])*"/g)) {
      out += outside(line.slice(at, string.index));
      out += string[0].replace(/\\([\s\S])/g, (all, c: string) => (c in ESCAPES && c !== 'b' ? `\\${String(ESCAPES[c]).padStart(3, '0')}` : all));
      at = string.index + string[0].length;
    }
    out += outside(line.slice(at));
    const head = /^(\s*)if \(/.exec(out);
    if (head === null) return out;
    let depth = 0, end = head[0].length - 1, quoted = false;
    for (; end < out.length; end++) {
      if (quoted) {
        if (out[end] === '\\') end++;
        else if (out[end] === '"') quoted = false;
      } else if (out[end] === '"') quoted = true;
      else if (out[end] === '(') depth++;
      else if (out[end] === ')' && --depth === 0) break;
    }
    const rest = out.slice(end + 1);
    return /^\s*then\b/.test(rest) ? out : `${head[1]}if ${out.slice(head[0].length - 1, end + 1)} then${rest} end`;
  }).join('\n');
}

// The functions of PICO-8 that the print calls, for the arguments it gives them: ord gives nothing outside the text, and an
// index counts by its whole part.
const PRELUDE = `function ord(s,i) i=math.floor(i or 1) if i<1 or i>#s then return nil end return string.byte(s,i) end
function sub(s,i,j) return string.sub(s,math.floor(i),j and math.floor(j) or -1) end
function chr(c) return string.char(c) end
function max(a,b) return math.max(a,b) end
function split(s,sep) local t,b={},1 while true do local e=string.find(s,sep,b,true) if not e then t[#t+1]=string.sub(s,b) return t end t[#t+1]=string.sub(s,b,e-1) b=e+1 end end
`;

const literal = (bytes: readonly number[]) => `"${bytes.map(b => `\\${String(b).padStart(3, '0')}`).join('')}"`;
const steps = (first: number, last: number, step: number) => {
  const all: number[] = [];
  for (let v = first; step > 0 ? v <= last : v >= last; v += step) all.push(v);
  return all;
};
// The 8 rows of each piece: bytes that read as moves and one-off characters wherever a piece is not passed over whole.
const ROWS = [3, 4, 5, 6, 46, 44, 5, 3];

// The glyphs that the stream of a code holds, each by the table of its font and its key, as the code makes them: the bytes
// of its string, with pieces as the class's list says and the rows above, and the length that print looks up for the first
// byte of its key, a half more for one that makes a text the font's. A class whose copy is drawn inverted has that copy too.
function glyphsOf(text: TextCode): { table: string; key: number[]; string: number[]; length: number; inverted: boolean }[] {
  const [, list, each] = /^local q=split"([^"\n]*)"\nfor i=1,#q,(18|19) do\n/m.exec(text.after)!, values = list.split(','), size = Number(each);
  const classes = Array.from({ length: values.length / size }, (_, k) => values.slice(k * size, k * size + size));
  const keys = decode(text.stream, classes.map(v => ({ w: Number(v[0]), h: Number(v[1]), count: Number(v[2]) })))!;
  return classes.flatMap((v, k) => {
    const [t0, t1, tx, r0, r1, ry, oc] = v.slice(5, 12).map(Number), [pre, gap, mid, post] = v.slice(12, 16).map(bytesIn);
    const pieces: number[] = [], length = (24 - Number(v[4])) / 8;
    for (const row of steps(r0, r1, ry)) {
      if (row > r0) pieces.push(...mid);
      steps(t0, t1, tx).forEach(() => pieces.push(6, oc, ...ROWS, ...gap));
    }
    return keys[k].map(key => ({
      table: size === 19 ? `G[${v[18]}]` : 'g', key: Array.from({ length }, (_, b) => Math.floor(key / 256 ** (length - 1 - b)) % 256),
      string: [...pre, ...pieces, ...post], length: length + Number(v[16]), inverted: Number(v[17]) > 0,
    }));
  });
}

// The print of a generated code run in fengari as far as it hands texts on to PICO-8's print: the code after the stream is
// read, with the glyphs of the stream put in. cart: Lua that the cart runs after the code, as one that puts a function of
// its own around print. Each call gives every text that PICO-8's print was handed, in order; one run keeps the state of the
// code from one call to the next.
export function printOf(text: TextCode, cart = ''): (s: readonly number[]) => number[][] {
  const fill = glyphsOf(text).map(({ table, key, string, length, inverted }) => `${table}[${literal(key)}]=${literal(string)}\n`
    + `${inverted ? `${table}[${literal([6, 105, ...key])}]=${literal(string)}\n` : ''}u[${key[0]}]=${length}\n`).join('');
  const runtime = text.after.slice(/^local (g0,)?H,P,Q/m.exec(text.after)!.index);
  const L = lauxlib.luaL_newstate(), handed: number[][] = [];
  const call = (status: number, what: string) => {
    if (status === lua.LUA_OK) return;
    const message = lua.lua_tojsstring(L, -1);
    lua.lua_settop(L, 0);
    throw new Error(`${what}: ${message}`);
  };
  lualib.luaL_openlibs(L);
  lua.lua_pushjsfunction(L, L => {
    handed.push([...lauxlib.luaL_checkstring(L, 1)]);
    return 0;
  });
  lua.lua_setglobal(L, to_luastring('print'));
  call(lauxlib.luaL_loadstring(L, to_luastring(`${PRELUDE}${asLua53(text.before)}${fill}${asLua53(runtime)}${cart}`)), 'the code does not load');
  call(lua.lua_pcall(L, 0, 0, 0), 'the code does not run');
  return s => {
    handed.length = 0;
    lua.lua_getglobal(L, to_luastring('print'));
    lua.lua_pushstring(L, Uint8Array.from(s));
    lua.lua_pushinteger(L, 0);
    lua.lua_pushinteger(L, 0);
    call(lua.lua_pcall(L, 3, 0, 0), `print of ${String.fromCharCode(...s)}`);
    return handed.map(bytes => [...bytes]);
  };
}
