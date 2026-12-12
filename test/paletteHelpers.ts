import type { Arg, Call, CartCode, TableItem } from '../src/code/ls';
import { codeOf, range } from './helpers';

// The cart whose code the calls of pal are in.
export const A = 'file:///carts/a.p8';

// The palette of the cart garden.p8 of the storyboard.
export const GARDEN: readonly number[] = [0, 129, 2, 131, 4, 5, 6, 7, 8, 9, 10, 139, 12, 13, 14, 15];

// An item of a table: a number, or undefined, is a positional item; [k, v] is [k] = v; ['name', v] is name = v, which has
// no key. A v of undefined leaves the item without a value.
type ItemOf = number | undefined | [number | 'name', number | undefined];

// An argument of pal before pal puts it on its line.
export interface ArgOf { value?: number; table?: ItemOf[]; split?: (number | undefined)[]; spreads?: true }

// A literal number.
export const lit = (value: number): ArgOf => ({ value });
// An argument that is not literal.
export const expr = (): ArgOf => ({});
// A last argument that is not literal and may pass more values, as f() or ...
export const more = (): ArgOf => ({ spreads: true });
// A table constructor.
export const tbl = (...items: ItemOf[]): ArgOf => ({ table: items });
// split on a string literal with the separator ","; an undefined item has no value.
export const spl = (...values: (number | undefined)[]): ArgOf => ({ split: values });

const withValue = <T extends object>(item: T, value: number | undefined): T & { value?: number } =>
  (value === undefined ? item : { ...item, value });

// A certain pal call in A on the line, counted from 0. Each argument and each item has columns of its own, and an
// argument's range holds those of its items, so that no two ranges are equal.
export function pal(line: number, ...args: ArgOf[]): Call {
  let column = 'pal('.length;
  const next = () => range(line, column, ++column);
  const placed = args.map(({ value, table, split, spreads }): Arg => {
    const start = column++;
    let positional = 0;
    const items = table?.map((item): TableItem => {
      const at = next();
      if (!Array.isArray(item)) return withValue({ positional: true, key: ++positional, range: at }, item);
      const [key, itemValue] = item;
      return withValue(key === 'name' ? { positional: false, range: at } : { positional: false, key, range: at }, itemValue);
    });
    const splitItems = split?.map(itemValue => withValue({ range: next() }, itemValue));
    const arg: Arg = { range: range(line, start, column++) };
    if (value !== undefined) arg.value = value;
    if (items !== undefined) arg.table = items;
    if (splitItems !== undefined) arg.split = { separator: ',', items: splitItems };
    if (spreads) arg.spreads = true;
    return arg;
  });
  return { name: 'pal', file: A, range: range(line, 0, column), certain: true, args: placed };
}

// An argument of palt as PICO-8-LS gives it: a number is a literal number with its value, true and false are the literal
// true and false, null is nil, which has the truth false, and undefined any other expression (m6 Call 1).
export type PaltArg = number | boolean | null | undefined;

// A certain palt call in A on the line, counted from 0, each argument with columns of its own.
export function palt(line: number, ...args: PaltArg[]): Call {
  let column = 'palt('.length;
  const placed = args.map((given): Arg => {
    const arg: Arg = { range: range(line, column, column + 1) };
    column += 2;
    if (typeof given === 'number') arg.value = given;
    else if (given !== undefined) arg.truth = given ?? false;
    return arg;
  });
  return { name: 'palt', file: A, range: range(line, 0, column), certain: true, args: placed };
}

// The call where the code may give the name pal another function.
export const unsure = (call: Call): Call => ({ ...call, certain: false });

// The call in another file.
export const inFile = (file: string, call: Call): Call => ({ ...call, file });

// The call at the file and range of the first, as the second reading of a call that a file pasted in twice leaves open.
export const atRangeOf = (first: Call, call: Call): Call => ({ ...call, file: first.file, range: first.range });

// The complete code of A, holding these calls.
export const codeWith = (...calls: Call[]): CartCode => codeOf([A], calls);
