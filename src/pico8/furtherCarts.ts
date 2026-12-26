// The further carts of a game: those that its code reads with reload or brings in with load. The code writes their names whole,
// as "art.p8", or puts them together, as "level"..n..".p8", so the carts that are there tell which ones it means.
import * as path from 'path';
import { cartFormat } from '../cart/cart';
import { pathKey } from '../code/includes';
import { codeOf, pasted } from '../code/pasted';
import { bodyOf, tokensOf } from '../code/tokens';
import { isDataCart } from '../text/generated';

// name: as the code writes it, with its folder. isLoaded: load names it, and not reload alone.
export interface FurtherCart { path: string; name: string; isLoaded: boolean }

// A piece of a name: a string of the code, or undefined for a value that the code works out as it runs.
type Piece = string | undefined;

// How many words and numbers a value may hold.
const VALUE_WORDS = 3;

const lower = (text: string) => text.toLowerCase();

const isMadeOf = (text: string, words: ReadonlySet<string>, count: number): boolean => text === ''
  || (count > 0 && Array.from({ length: text.length }, (_, k) => k + 1).some(end =>
    (/^\d+$/.test(text.slice(0, end)) || words.has(lower(text.slice(0, end)))) && isMadeOf(text.slice(end), words, count - 1)));

// The name as these pieces write it, undefined where they do not make it up. A value holds a letter, or words of the code's
// strings and numbers, so that "level"..n..".p8" takes level2.p8 and leaves the copy level2_old.p8.
function writtenBy(name: string, pieces: readonly Piece[], words: ReadonlySet<string>): string | undefined {
  if (pieces.length === 0) return name === '' ? '' : undefined;
  const [piece, ...others] = pieces;
  const ends = piece === undefined ? Array.from({ length: name.length + 1 }, (_, end) => end) : [piece.length];
  for (const end of ends) {
    const text = name.slice(0, end);
    const fits = piece === undefined ? /^[a-z]$/i.test(text) || isMadeOf(text, words, VALUE_WORDS) : lower(text) === lower(piece);
    const rest = fits ? writtenBy(name.slice(end), others, words) : undefined;
    if (rest !== undefined) return (piece ?? text) + rest;
  }
  return undefined;
}

// A path from a folder without the ./ that names the folder itself.
const fromFolder = (name: string) => name.replace(/(^|\/)(?:\.\/)+/g, '$1');

const STRING = '\x01';

// A name of a cart in the code. isShort: load has it without its extension, and it is that of a .p8.png, which PICO-8 takes only
// where there is no .p8 of the name.
interface CartName { pieces: Piece[]; isLoaded: boolean; isShort?: boolean }

// The folders in which a code names carts, from its own; and what it calls the cart of a path from there, undefined for a cart
// that it does not name. files: those of the cart's folder.
interface Names { folders: Set<string>; nameOf(file: string, files: readonly string[]): Omit<FurtherCart, 'path'> | undefined }

function namesIn(code: string): Names {
  const tokens = tokensOf(code);
  // The code with blank comments, and its strings without what they hold, all at their places.
  let plain = '', at = 0;
  for (const { kind, start, end } of tokens) {
    plain += code.slice(at, start) + (kind === 'string' ? STRING : ' ').repeat(end - start);
    at = end;
  }
  plain += code.slice(at);

  const strings = tokens.filter(({ kind }) => kind === 'string').map(({ start, end }) => ({ start, text: bodyOf(code.slice(start, end)) }));
  const written = strings.flatMap(({ text }) => text.split(/(?:\\[nrt]|[\s,;|:])+/).map(fromFolder)), words = new Set(written.map(lower));

  // A string that stands alone between these places.
  const pieceIn = (start: number, end: number): Piece => {
    const alone = /^(\s*)(\x01+)\s*$/.exec(plain.slice(start, end));
    if (alone === null) return undefined;
    const from = start + alone[1].length;
    return fromFolder(bodyOf(code.slice(from, from + alone[2].length)));
  };
  // The pieces that .. joins in the expression that ends here.
  const joinedBefore = (end: number): Piece[] => {
    const pieces: Piece[] = [];
    let depth = 0, from = end, last = end;
    while (from > 0) {
      const char = plain[from - 1];
      if (depth === 0 && /[([{,;=<>?]/.test(char)) break;
      if (/[)\]}]/.test(char)) depth++;
      else if (/[([{]/.test(char)) depth--;
      else if (depth === 0 && plain.slice(from - 2, from) === '..') {
        pieces.unshift(pieceIn(from, last));
        last = --from - 1;
      }
      from--;
    }
    return [pieceIn(from, last), ...pieces];
  };
  // The end of the first argument of a call, from behind its bracket.
  const argumentEnd = (start: number) => {
    let depth = 0, end = start;
    for (; end < plain.length; end++) {
      if (depth === 0 && /[,)]/.test(plain[end])) break;
      if (/[([{]/.test(plain[end])) depth++;
      else if (/[)\]}]/.test(plain[end])) depth--;
    }
    return end;
  };

  const isCart = (piece: Piece) => piece !== undefined && cartFormat(piece) !== undefined;
  const names: CartName[] = written.filter(isCart).map(word => ({ pieces: [word], isLoaded: false }));
  for (const { start, text } of strings) {
    const before = plain.slice(0, start).trimEnd();
    if (isCart(text)) names.push({ pieces: [...(before.endsWith('..') ? joinedBefore(before.length - 2) : []), fromFolder(text)], isLoaded: false });
  }
  // load takes a name without its extension too. A function of the game can have its name.
  const loads = /\bfunction\s+load\b/.test(plain) ? [] : plain.matchAll(/(?<![\w.:])load\s*(?:\((?!\s*\))|\x01+)/g);
  for (const call of loads) {
    const end = call.index + call[0].length;
    const pieces = call[0].endsWith(STRING) ? [pieceIn(call.index + 'load'.length, end)] : joinedBefore(argumentEnd(end));
    if (isCart(pieces.at(-1))) names.push({ pieces, isLoaded: true });
    else names.push({ pieces: [...pieces, '.p8'], isLoaded: true }, { pieces: [...pieces, '.p8.png'], isLoaded: true, isShort: true });
  }

  const inFolders = [...strings.map(({ text }) => text), ...written].filter(text => /^[^/\n]+\//.test(text));
  return {
    folders: new Set(['', ...inFolders.map(text => text.slice(0, text.lastIndexOf('/')))]),
    nameOf(file, files) {
      const hasP8 = () => files.some(other => lower(`${other}.png`) === lower(path.posix.basename(file)));
      const found = names.flatMap(({ pieces, isLoaded, isShort }) => {
        const name = writtenBy(file, pieces, words);
        return name === undefined || (isShort && hasP8()) ? [] : [{ name, isLoaded }];
      });
      return found.length === 0 ? undefined : { name: found[0].name, isLoaded: found.some(({ isLoaded }) => isLoaded) };
    },
  };
}

const byNumber = new Intl.Collator('en', { numeric: true }).compare;

// The further carts of the cart at this path, and those that they name in turn. The files that hold the glyphs of a cart are
// none of them. read: the text of a file, undefined where there is none; list: the names of the files of a folder.
export async function furtherCarts(cartPath: string, disk: { read(file: string): Promise<string | undefined>; list(folder: string): Promise<string[]> },
  platform: NodeJS.Platform): Promise<FurtherCart[]> {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const found: FurtherCart[] = [], known = new Set([pathKey(cartPath, platform)]);
  const follow = async (cart: string, text: string): Promise<void> => {
    const { folders, nameOf } = namesIn(codeOf(await pasted(cart, text, disk.read, platform)));
    // reload takes a name from the folder of the cart that runs, load from the folder of the game.
    for (const from of new Set([paths.dirname(cart), paths.dirname(cartPath)])) {
      for (const folder of folders) {
        const files = (await disk.list(paths.join(from, folder))).sort(byNumber);
        for (const file of files) {
          const at = paths.join(from, folder, file), format = cartFormat(file);
          const named = format === undefined || known.has(pathKey(at, platform)) ? undefined : nameOf(folder === '' ? file : `${folder}/${file}`, files);
          if (named === undefined) continue;
          known.add(pathKey(at, platform));
          const further = format === 'p8' ? await disk.read(at) : undefined;
          if (further !== undefined && isDataCart(further)) continue;
          found.push({ path: at, ...named });
          if (further !== undefined) await follow(at, further);
        }
      }
    }
  };
  const text = await disk.read(cartPath);
  if (text !== undefined) await follow(cartPath, text);
  return found;
}
