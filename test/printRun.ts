import type { TextCode } from '../src/text/forms';
import { decode } from '../src/text/rangeCoder';

// fengari, a Lua 5.3 VM in JavaScript, comes without types; these are the calls used here.
type LuaState = object;
interface Fengari {
  lua: {
    lua_pushjsfunction(L: LuaState, f: (L: LuaState) => number): void;
    lua_setglobal(L: LuaState, name: Uint8Array): void;
    lua_getglobal(L: LuaState, name: Uint8Array): number;
    lua_pcall(L: LuaState, args: number, results: number, handler: number): number;
    lua_pushinteger(L: LuaState, n: number): void;
    lua_pushstring(L: LuaState, s: Uint8Array): void;
    lua_tojsstring(L: LuaState, index: number): string | null;
    lua_settop(L: LuaState, index: number): void;
    LUA_OK: number;
  };
  lauxlib: {
    luaL_newstate(): LuaState;
    luaL_loadstring(L: LuaState, source: Uint8Array): number;
    luaL_checkstring(L: LuaState, arg: number): Uint8Array;
  };
  lualib: { luaL_openlibs(L: LuaState): void };
  to_luastring(text: string): Uint8Array;
}
const { lua, lauxlib, lualib, to_luastring } = require('fengari') as Fengari;

// The control codes that PICO-8 writes as \ and a sign in a string.
const ESCAPES: Record<string, number> = { '*': 1, '#': 2, '-': 3, '|': 4, '+': 5, '^': 6 };

// The code of the generated print as Lua 5.3 reads it: PICO-8's escapes of control codes in strings, its integer division,
// its compound assignments and its if whose condition in brackets takes the rest of the line.
function asLua53(code: string): string {
  return code.split('\n').map(line => {
    let out = '', at = 0;
    for (const string of line.matchAll(/"(?:[^"\\]|\\[\s\S])*"/g)) {
      out += line.slice(at, string.index).replace(/\\/g, '//').replace(/([A-Za-z_]\w*)(\.\.|\+|-|\|)=/g, '$1=$1$2');
      out += string[0].replace(/\\([\s\S])/g, (all, c: string) => (c in ESCAPES ? `\\${String(ESCAPES[c]).padStart(3, '0')}` : all));
      at = string.index + string[0].length;
    }
    out += line.slice(at).replace(/\\/g, '//').replace(/([A-Za-z_]\w*)(\.\.|\+|-|\|)=/g, '$1=$1$2');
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
// The bytes of a value of the list as the code writes it, with PICO-8's escapes of one sign.
const bytesIn = (written: string) => [...written.replace(/\\([*#\-|+^b])/g, (_, c: string) => String.fromCharCode(c === 'b' ? 8 : ESCAPES[c]))]
  .map(c => c.charCodeAt(0));

// The print of a generated code run in fengari as far as it hands a text on to PICO-8's print, which gives what it was handed:
// the code after the stream is read, with the glyphs of the stream put in by the keys that it gives, each with its pieces
// as the code makes them, of no ink, since where things are drawn is what is looked at. One run keeps the state of its
// code from one print to the next.
export function printOf(text: TextCode): (s: readonly number[]) => number[] {
  const [, list, each] = /^local q=split"([^"\n]*)"\nfor i=1,#q,(18|19) do\n/m.exec(text.after)!, values = list.split(','), size = Number(each);
  const classes = [];
  for (let i = 0; i < values.length; i += size) classes.push({ w: Number(values[i]), h: Number(values[i + 1]), count: Number(values[i + 2]) });
  const keys = decode(text.stream, classes)!;
  let fill = '';
  classes.forEach((_, k) => {
    const v = values.slice(k * size, k * size + size), [t0, t1, tx, r0, r1, ry, oc] = v.slice(5, 12).map(Number);
    const [pre, gap, mid, post] = v.slice(12, 16).map(bytesIn), length = (24 - Number(v[4])) / 8;
    const pieces: number[] = [];
    for (const row of steps(r0, r1, ry)) {
      if (row > r0) pieces.push(...mid);
      steps(t0, t1, tx).forEach(() => pieces.push(6, oc, 0, 0, 0, 0, 0, 0, 0, 0, ...gap));
    }
    const glyph = literal([...pre, ...pieces, ...post]), table = size === 19 ? `G[${v[18]}]` : 'g';
    for (const key of keys[k]) {
      const ks = Array.from({ length }, (_, b) => Math.floor(key / 256 ** (length - 1 - b)) % 256);
      fill += `${table}[${literal(ks)}]=${glyph}\n${Number(v[17]) > 0 ? `${table}[${literal([6, 105, ...ks])}]=${glyph}\n` : ''}u[${ks[0]}]=${length + Number(v[16])}\n`;
    }
  });
  const runtime = text.after.slice(/^local (g0,)?H,P,Q/m.exec(text.after)!.index);
  const L = lauxlib.luaL_newstate();
  let handed: Uint8Array | undefined;
  const call = (status: number, what: string) => {
    if (status === lua.LUA_OK) return;
    const message = lua.lua_tojsstring(L, -1);
    lua.lua_settop(L, 0);
    throw new Error(`${what}: ${message}`);
  };
  lualib.luaL_openlibs(L);
  lua.lua_pushjsfunction(L, L => {
    handed = lauxlib.luaL_checkstring(L, 1);
    return 0;
  });
  lua.lua_setglobal(L, to_luastring('print'));
  call(lauxlib.luaL_loadstring(L, to_luastring(PRELUDE + asLua53(text.before) + fill + asLua53(runtime))), 'the code does not load');
  call(lua.lua_pcall(L, 0, 0, 0), 'the code does not run');
  return s => {
    handed = undefined;
    lua.lua_getglobal(L, to_luastring('print'));
    lua.lua_pushstring(L, Uint8Array.from(s));
    lua.lua_pushinteger(L, 0);
    lua.lua_pushinteger(L, 0);
    call(lua.lua_pcall(L, 3, 0, 0), `print of ${String.fromCharCode(...s)}`);
    return [...handed!];
  };
}
