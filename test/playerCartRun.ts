import { blankMemory, MEMORY_SIZE } from '../src/cart/memory';
import { readP8 } from '../src/cart/p8';
import { REQUEST_FILE, requestCart } from '../src/pico8/playerProtocol';
import type { PlayItem } from '../src/sound/playable';

// fengari, a Lua 5.3 VM in JavaScript, comes without types; these are the calls used here.
type LuaState = object;
interface Fengari {
  lua: {
    lua_pushjsfunction(L: LuaState, f: (L: LuaState) => number): void;
    lua_setglobal(L: LuaState, name: Uint8Array): void;
    lua_getglobal(L: LuaState, name: Uint8Array): number;
    lua_pcall(L: LuaState, args: number, results: number, handler: number): number;
    lua_pushinteger(L: LuaState, n: number): void;
    lua_pushboolean(L: LuaState, b: boolean): void;
    lua_pushstring(L: LuaState, s: Uint8Array): void;
    lua_tojsstring(L: LuaState, index: number): string | null;
    lua_gettop(L: LuaState): number;
    lua_settop(L: LuaState, index: number): void;
    LUA_OK: number;
  };
  lauxlib: {
    luaL_newstate(): LuaState;
    luaL_loadstring(L: LuaState, source: Uint8Array): number;
    luaL_checkinteger(L: LuaState, arg: number): number;
    luaL_checkstring(L: LuaState, arg: number): Uint8Array;
    luaL_checkstack(L: LuaState, space: number, message: Uint8Array | null): void;
  };
  lualib: { luaL_openlibs(L: LuaState): void };
  to_luastring(text: string): Uint8Array;
}
const { lua, lauxlib, lualib, to_luastring } = require('fengari') as Fengari;

// What the channels show in a frame, as stat reads it (m3 §3): the sfx on each channel, stat(46)–stat(49), the note of
// each, stat(50)–stat(53), the pattern, stat(54), and whether music plays, stat(57). A channel that plays nothing reads
// -1, as does the pattern while no music plays.
export interface Channels { sfx?: readonly number[]; notes?: readonly number[]; pattern?: number; music?: boolean }

// The __lua__ part of a cart, with PICO-8's compound assignments, such as f+=1, written as Lua 5.3 reads them. A
// compound assignment of any other form would be left for Lua to refuse, so none is allowed.
function luaOf(cart: string): string {
  const lines = cart.split('\n');
  const from = lines.indexOf('__lua__') + 1;
  const to = lines.findIndex((line, i) => i >= from && /^__\w+__$/.test(line));
  const code = lines.slice(from, to < 0 ? undefined : to).join('\n');
  const rewritten = code.replace(/\b([a-z_]\w*)\+=(\d+)\b/g, '$1=$1+$2');
  if (/[-+*/%.^|&]=/.test(rewritten.replace(/[<>~=]=/g, ''))) throw new Error('The cart has a compound assignment that luaOf does not rewrite.');
  return rewritten;
}

// The player cart run frame by frame in fengari, with the functions of PICO-8 that it calls supplied here: reload reads
// the request file as the host last wrote it, peek reads the memory and poke writes it, chr and ord turn codes into
// text and back, stat reads the channels the test gives for the frame, sfx and music are recorded, and so is each line
// that serial writes to stdout. A call that PICO-8 would not answer here is a problem, as is a write to stdout that is
// not one line, and so is printh, whose lines on Windows reach the host only where the process that started PICO-8
// has a console (m3 §10).
export class PlayerCartRun {
  private readonly L = lauxlib.luaL_newstate();
  // PICO-8's memory as the cart has left it, which a test may read.
  readonly memory = new Uint8Array(0x8000);
  // The request file as PICO-8 loads it, all zero before the host writes a request: no request, number 0.
  private file: Uint8Array = new Uint8Array(MEMORY_SIZE);
  private channels: Channels = {};
  private done: string[] = [];
  private readonly problems: string[] = [];

  constructor(cart: string) {
    const L = this.L;
    lualib.luaL_openlibs(L);
    const define = (name: string, f: (L: LuaState) => number) => {
      lua.lua_pushjsfunction(L, f);
      lua.lua_setglobal(L, to_luastring(name));
    };
    define('reload', L => {
      const [to, from, length] = [1, 2, 3].map(arg => lauxlib.luaL_checkinteger(L, arg));
      const name = lua.lua_tojsstring(L, 4);
      if (name !== REQUEST_FILE) this.problems.push(`reload of ${name}`);
      else this.memory.set(this.file.subarray(from, from + length), to);
      return 0;
    });
    define('peek', L => {
      lua.lua_pushinteger(L, this.memory[lauxlib.luaL_checkinteger(L, 1)]);
      return 1;
    });
    define('poke', L => {
      const address = lauxlib.luaL_checkinteger(L, 1);
      for (let arg = 2; arg <= lua.lua_gettop(L); arg++) this.memory[address + arg - 2] = lauxlib.luaL_checkinteger(L, arg);
      return 0;
    });
    define('chr', L => {
      lua.lua_pushstring(L, Uint8Array.of(lauxlib.luaL_checkinteger(L, 1)));
      return 1;
    });
    // ord(s, i, n) gives the codes of n characters from the 1-based i.
    define('ord', L => {
      const text = lauxlib.luaL_checkstring(L, 1);
      const [from, count] = [2, 3].map(arg => lauxlib.luaL_checkinteger(L, arg));
      if (from < 1 || count < 0 || from - 1 + count > text.length) {
        this.problems.push(`ord(${JSON.stringify(String.fromCharCode(...text))}, ${from}, ${count}), which reaches outside the text`);
        return 0;
      }
      lauxlib.luaL_checkstack(L, count, null);
      for (const code of text.subarray(from - 1, from - 1 + count)) lua.lua_pushinteger(L, code);
      return count;
    });
    // serial(0x805, address, length) writes the bytes at address to stdout. Each write is to be one line, which ends
    // with its only line feed.
    define('serial', L => {
      const [channel, address, length] = [1, 2, 3].map(arg => lauxlib.luaL_checkinteger(L, arg));
      if (channel !== 0x805) {
        this.problems.push(`serial(0x${channel.toString(16)})`);
        return 0;
      }
      const text = String.fromCharCode(...this.memory.subarray(address, address + length));
      if (text.length !== length || !text.endsWith('\n') || text.indexOf('\n') !== length - 1) {
        this.problems.push(`serial of ${JSON.stringify(text)}, which is not one line`);
      } else {
        this.done.push(text.slice(0, -1));
      }
      return 0;
    });
    define('stat', L => {
      const n = lauxlib.luaL_checkinteger(L, 1), { sfx = [], notes = [], pattern = -1, music = false } = this.channels;
      if (n === 57) lua.lua_pushboolean(L, music);
      else if (n >= 46 && n <= 49) lua.lua_pushinteger(L, sfx[n - 46] ?? -1);
      else if (n >= 50 && n <= 53) lua.lua_pushinteger(L, notes[n - 50] ?? -1);
      else if (n === 54) lua.lua_pushinteger(L, pattern);
      else this.problems.push(`stat(${n})`);
      return n >= 46 && n <= 54 || n === 57 ? 1 : 0;
    });
    for (const name of ['sfx', 'music']) {
      define(name, L => {
        if (lua.lua_gettop(L) !== 1) this.problems.push(`${name} with ${lua.lua_gettop(L)} arguments`);
        this.done.push(`${name}(${lauxlib.luaL_checkinteger(L, 1)})`);
        return 0;
      });
    }
    define('printh', L => {
      this.problems.push(`printh(${JSON.stringify(lua.lua_tojsstring(L, 1))})`);
      return 0;
    });
    this.call(lauxlib.luaL_loadstring(L, to_luastring(luaOf(cart))), 'the cart does not load');
    this.call(lua.lua_pcall(L, 0, 0, 0), 'the cart does not run');
  }

  // The host writes a request as it does for PICO-8 (Call 1); one with no items plays nothing.
  request(seq: number, items: readonly PlayItem[]): void {
    const read = readP8(requestCart(seq, items, blankMemory()));
    if (read.kind !== 'cart') throw new Error('requestCart did not make a cart');
    this.file = read.cart.memory;
  }

  // One frame of PICO-8 with the channels showing what is given: the calls of sfx and music, as sfx(20), and the lines
  // printed, in the order the cart made them.
  frame(channels: Channels = {}): string[] {
    this.channels = channels;
    this.done = [];
    lua.lua_getglobal(this.L, to_luastring('_update'));
    this.call(lua.lua_pcall(this.L, 0, 0, 0), '_update failed');
    if (this.problems.length > 0) throw new Error(`The cart made calls that the player must not make: ${this.problems.join(', ')}`);
    return this.done;
  }

  frames(...each: Channels[]): string[][] {
    return each.map(channels => this.frame(channels));
  }

  private call(status: number, what: string): void {
    if (status === lua.LUA_OK) return;
    const message = lua.lua_tojsstring(this.L, -1);
    lua.lua_settop(this.L, 0);
    throw new Error(`${what}: ${message}`);
  }
}
