// The strings and comments of code, found by stepping over them, without parsing it (m7 flow Call 1).

// A string literal of any form, or a comment, by its offsets in the code; end is exclusive.
export interface Token { kind: 'string' | 'comment'; start: number; end: number }

const OPENS = /["'[]|--|\/\//g;

export function lineEnd(code: string, i: number): number {
  const end = code.indexOf('\n', i);
  return end < 0 ? code.length : end;
}

function shortStringEnd(code: string, i: number, asLua: boolean): number {
  for (let j = i + 1; j < code.length; j++) {
    if (code[j] === code[i]) return j + 1;
    if (code[j] === '\n') return j;
    if (code[j] !== '\\') continue;
    j++;
    if (asLua && code[j] === 'z') while (/[ \t\r\n\v\f]/.test(code[j + 1] ?? '')) j++;
  }
  return code.length;
}

// The long bracket that opens at i, if one does: end is after its closing bracket, undefined when the code does not
// close it.
function longBracketAt(code: string, i: number): { end: number | undefined } | undefined {
  let j = i + 1;
  while (code[j] === '=') j++;
  if (code[i] !== '[' || code[j] !== '[') return undefined;
  const close = ']' + '='.repeat(j - i - 1) + ']';
  const at = code.indexOf(close, j + 1);
  return { end: at < 0 ? undefined : at + close.length };
}

// The first string or comment that opens at from or after it. PICO-8 0.2.7 steps over them in its own way where it looks
// for #include lines: a short string ends at a line break that no \ escapes, a long string that is not closed runs to the
// end of the code, a -- comment is long only when the code closes the long bracket after it, else it runs to the end of
// its line, and so does a // comment, even when [[ follows. asLua: the same, but a short string goes on past the blanks
// and line breaks that follow a \z, as Lua reads it when the code runs.
export function nextToken(code: string, from: number, asLua: boolean): Token | undefined {
  OPENS.lastIndex = from;
  for (let open = OPENS.exec(code); open !== null; open = OPENS.exec(code)) {
    const start = open.index;
    if (open[0] === '"' || open[0] === '\'') return { kind: 'string', start, end: shortStringEnd(code, start, asLua) };
    if (open[0] !== '[') {
      const bracket = open[0] === '--' ? longBracketAt(code, start + 2) : undefined;
      return { kind: 'comment', start, end: bracket?.end ?? lineEnd(code, start) };
    }
    // A [ that opens no long bracket, as that of an index, is code.
    const bracket = longBracketAt(code, start);
    if (bracket !== undefined) return { kind: 'string', start, end: bracket.end ?? code.length };
  }
  return undefined;
}

// The strings and comments of the code in order, as Lua reads them.
export function tokensOf(code: string): Token[] {
  const tokens: Token[] = [];
  for (let token = nextToken(code, 0, true); token !== undefined; token = nextToken(code, token.end, true)) tokens.push(token);
  return tokens;
}

export const isQuoted = (literal: string): boolean => literal.startsWith('"') || literal.startsWith('\'');

// The text between the quotes or the long brackets of a literal, to its end where the closing one is missing, as in a
// literal that a file pasted in leaves open.
export function bodyOf(literal: string): string {
  if (isQuoted(literal)) return literal.length > 1 && literal.endsWith(literal[0]) ? literal.slice(1, -1) : literal.slice(1);
  const open = /^\[(=*)\[/.exec(literal);
  if (open === null) return literal;
  const close = ']' + open[1] + ']', body = literal.slice(open[0].length);
  return body.length >= close.length && body.endsWith(close) ? body.slice(0, -close.length) : body;
}

// Whether the word stands in the code as a whole word, anywhere but in a comment; in a string too, by which code can reach a
// function. The follow of a generated file and the export ask alike whether a cart names reload and cstore, so that a game
// takes no more tokens in its export than under development, and both speak of the same blank parts (m7 flow Calls 7, 11).
export function mentions(code: string, word: string): boolean {
  const whole = new RegExp(`\\b${word}\\b`);
  if (!whole.test(code)) return false;
  let bare = '', at = 0;
  for (const { kind, start, end } of tokensOf(code)) {
    if (kind !== 'comment') continue;
    bare += code.slice(at, start) + ' ';
    at = end;
  }
  return whole.test(bare + code.slice(at));
}
