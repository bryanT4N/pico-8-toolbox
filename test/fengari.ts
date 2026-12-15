// fengari, a Lua 5.3 VM in JavaScript, comes without types; these are the calls that the tests make of it.
export type LuaState = object;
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
export const { lua, lauxlib, lualib, to_luastring } = require('fengari') as Fengari;
