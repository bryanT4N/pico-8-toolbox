// PICO-8's count of the tokens of code (m7 Call 5), a port of countTokens of PICO-8-LS (server/src/parser/lexer.ts)
// without its limit. PICO-8 counts with a lexer of its own that reads strings and comments as its scan for #include lines
// does: a --[[ or --[==[ that does not close hides the rest of its line only, and the tokens after it count (m2 q3). A
// character that is no token is one, and "#include " where a token can start hides the rest of its line. Each token
// counts one but for these:
const FREE_TOKENS = new Set([',', '.', ':', ';', '::', ')', ']', '}', 'local', 'end']);
// and a - or ~ right before a number after one of these, which counts with the number.
const JOINS_AFTER = new Set(['=', '(', ',', '{', '[', '==', '~=', '!=', '<', '>', '<=', '>=', '+', '-', '*', '/', '\\', '%', '^', '&', '|',
  '^^', '~', '<<', '>>', '>>>', '<<>', '>><', 'and', 'or', 'not', 'return', 'if', 'elseif', 'while', 'until', '?', '+=', '-=', '*=', '/=',
  '\\=', '%=', '^=', '..=', '|=', '&=', '^^=', '<<=', '>>=', '>>>=', '<<>=', '>><=']);
// The operators by their first character, the longest first.
const COUNTED_OPERATORS = new Map<number, string[]>();
for (const operator of ['>>>=', '<<>=', '>><=', '^^=', '>>>', '<<>', '>><', '..=', '...', '<<=', '>>=', '==', '~=', '!=', '<=', '>=', '<<', '>>',
  '^^', '..', '::', '+=', '-=', '*=', '/=', '\\=', '%=', '^=', '|=', '&=', '+', '-', '*', '/', '\\', '%', '^', '#', '&', '|', '~', '<', '>', '=',
  '(', ')', '{', '}', '[', ']', ';', ':', ',', '.', '@', '$', '?']) {
  const first = operator.charCodeAt(0);
  COUNTED_OPERATORS.set(first, [...COUNTED_OPERATORS.get(first) ?? [], operator]);
}

export function countTokens(code: string): number {
  let count = 0;
  // Where the token before starts and ends.
  let beforeStart = 0;
  let beforeEnd = 0;
  const length = code.length;
  for (let i = 0; i < length;) {
    const c = code.charCodeAt(i);
    if (c === 32 || c === 9 || c === 13 || c === 10) {
      i++;
      continue;
    }
    if ((c === 45 || c === 47) && code.charCodeAt(i + 1) === c) {
      i = (c === 45 ? longCommentEnd(code, i + 2) : undefined) ?? lineEnd(code, i);
      continue;
    }
    if (c === 35 && code.startsWith('include ', i + 1)) {
      i = lineEnd(code, i);
      continue;
    }
    const start = i;
    let free = false;
    const longString = c === 91 ? longBracketEnd(code, i) : undefined;
    if (c === 34 || c === 39) {
      i = shortStringEnd(code, i);
    } else if (longString !== undefined) {
      i = longString;
    } else if (isDecDigit(c) || (c === 46 && isDecDigit(code.charCodeAt(i + 1)))) {
      // A number takes its digits and every dot: 1..2 is one.
      const next = code.charCodeAt(i + 1) | 32;
      const isDigit = c === 48 && next === 120 ? isHexDigit : c === 48 && next === 98 ? isBinaryDigit : isDecDigit;
      i += isDigit === isDecDigit ? 1 : 2;
      while (isDigit(code.charCodeAt(i)) || code.charCodeAt(i) === 46) i++;
    } else if (isIdentifierStart(c)) {
      do {
        i++;
      } while (i < length && isIdentifierPart(code.charCodeAt(i)));
      // Of the names, only local and end are free.
      free = (i - start === 3 || i - start === 5) && FREE_TOKENS.has(code.slice(start, i));
    } else {
      const operator = COUNTED_OPERATORS.get(c)?.find(candidate => code.startsWith(candidate, i));
      i += operator?.length ?? 1;
      free = operator !== undefined && FREE_TOKENS.has(operator);
      if ((operator === '-' || operator === '~') && (isDecDigit(code.charCodeAt(i)) || (code.charCodeAt(i) === 46 && isDecDigit(code.charCodeAt(i + 1))))
        && JOINS_AFTER.has(code.slice(beforeStart, beforeEnd))) {
        free = true;
      }
    }
    beforeStart = start;
    beforeEnd = i;
    if (!free) count++;
  }
  return count;
}

function lineEnd(input: string, i: number): number {
  while (i < input.length && input.charCodeAt(i) !== 10 && input.charCodeAt(i) !== 13) i++;
  return i;
}

function shortStringEnd(input: string, i: number): number {
  const quote = input.charCodeAt(i);
  for (let j = i + 1; j < input.length; j++) {
    const c = input.charCodeAt(j);
    if (c === quote) return j + 1;
    if (c === 10 || c === 13) return j;
    if (c === 92) {
      // A line break as the lexer reads one: \r\n and \n\r are one.
      const next = input.charCodeAt(j + 1);
      const after = input.charCodeAt(j + 2);
      j += (next === 10 && after === 13) || (next === 13 && after === 10) ? 2 : 1;
    }
  }
  return input.length;
}

// The end of a long bracket that opens at i, past its close, or the end of input when it does not close; undefined when
// none opens at i.
function longBracketEnd(input: string, i: number): number | undefined {
  const end = longBracketClose(input, i);
  return end === -1 ? input.length : end;
}

// The end of a long bracket that opens at i and closes later in input, past its close, else undefined.
function longCommentEnd(input: string, i: number): number | undefined {
  const end = longBracketClose(input, i);
  return end === -1 ? undefined : end;
}

// Past the close of a long bracket that opens at i, or -1 when it does not close; undefined when none opens at i.
function longBracketClose(input: string, i: number): number | undefined {
  let j = i + 1;
  while (input.charCodeAt(j) === 61) j++;
  if (input.charCodeAt(i) !== 91 || input.charCodeAt(j) !== 91) return undefined;
  const close = ']' + '='.repeat(j - i - 1) + ']';
  const at = input.indexOf(close, j + 1);
  return at < 0 ? -1 : at + close.length;
}

function isDecDigit(charCode: number): boolean {
  return charCode >= 48 && charCode <= 57;
}

function isHexDigit(charCode: number): boolean {
  return (charCode >= 48 && charCode <= 57) || (charCode >= 97 && charCode <= 102) || (charCode >= 65 && charCode <= 70);
}

function isBinaryDigit(charCode: number): boolean {
  return charCode === 48 || charCode === 49;
}

// A name takes any character from 128 up, as PICO-8 takes any byte from 128 up.
function isIdentifierStart(charCode: number): boolean {
  return (charCode >= 65 && charCode <= 90) || (charCode >= 97 && charCode <= 122) || charCode === 95 || charCode >= 128;
}

function isIdentifierPart(charCode: number): boolean {
  return isIdentifierStart(charCode) || (charCode >= 48 && charCode <= 57);
}
