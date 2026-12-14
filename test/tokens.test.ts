import * as assert from 'assert';
import { mentions, tokensOf } from '../src/code/tokens';

// The tokens of a code in order, each as its text under its kind.
const slices = (code: string) => tokensOf(code).map(({ kind, start, end }) => ({ [kind]: code.slice(start, end) }));

function check(...cases: [code: string, ...tokens: Record<string, string>[]][]): void {
  for (const [code, ...tokens] of cases) assert.deepStrictEqual(slices(code), tokens, JSON.stringify(code));
}

describe('the strings and comments of code', () => {
  it('takes a short string to its closing quote, whatever a backslash escapes in it', () => check(
    ['x="a" -- c', { string: '"a"' }, { comment: '-- c' }],
    ['a=\'b\\\'c\'', { string: '\'b\\\'c\'' }],
    ['a="b\\\\"c="d"', { string: '"b\\\\"' }, { string: '"d"' }],
    ['a="b\\\nc"', { string: '"b\\\nc"' }],
  ));

  it('ends a short string that its line leaves open with the line, and reads the next line anew', () => check(
    ['a="open\nb="c"', { string: '"open' }, { string: '"c"' }],
    ['a="open', { string: '"open' }],
    ['a="open\\', { string: '"open\\' }],
  ));

  it('takes a short string past the blanks and line breaks that follow a \\z, as Lua reads it', () => check(
    ['a="a\\z\n  你好"', { string: '"a\\z\n  你好"' }],
    ['a="a\\z \t\r\n\v\f\n  b" c="d"', { string: '"a\\z \t\r\n\v\f\n  b"' }, { string: '"d"' }],
    // A z that the backslash before it does not escape is a letter.
    ['a="a\\\\z\nb="c"', { string: '"a\\\\z' }, { string: '"c"' }],
  ));

  it('takes a long string to the bracket of its own level, over lines, and one that nothing closes to the end of the code', () => check(
    ['a=[[a\nb]]c="d"', { string: '[[a\nb]]' }, { string: '"d"' }],
    ['a=[==[a]]b]==]', { string: '[==[a]]b]==]' }],
    ['a=[[open\nb="c"\n-- d', { string: '[[open\nb="c"\n-- d' }],
  ));

  it('finds no string in an index', () => check(['t[i]=t[ [[k]] ]', { string: '[[k]]' }], ['t[i]'], ['t[='], ['']));

  it('takes a comment over lines only where its long bracket is closed, and any other to the end of its line', () => check(
    ['--[[ a\nb ]]c="d"', { comment: '--[[ a\nb ]]' }, { string: '"d"' }],
    ['--[=[ a ]]\nb ]=]c="d"', { comment: '--[=[ a ]]\nb ]=]' }, { string: '"d"' }],
    ['--[[ open\nc="d"', { comment: '--[[ open' }, { string: '"d"' }],
    ['// "a"\nb="c"', { comment: '// "a"' }, { string: '"c"' }],
    ['//[[ a\nb="c" ]]', { comment: '//[[ a' }, { string: '"c"' }],
  ));

  it('opens nothing at a quote in a comment, and no comment in a string', () => check(
    ['-- it\'s "so\nb="c"', { comment: '-- it\'s "so' }, { string: '"c"' }],
    ['a="--[[ //" b=\'-- c\'', { string: '"--[[ //"' }, { string: '\'-- c\'' }],
  ));
});

describe('a word that code mentions', () => {
  const cases: [code: string, mentioned: boolean][] = [
    ['reload(0,0,1)', true], ['local r=reload', true], ['_ENV["reload"]()', true], ['x=1\n reload() -- again', true],
    ['', false], ['x=1', false], ['reloads()', false], ['_reload()', false], ['p.reload2=1', false],
    ['-- reload()', false], ['x=1 // reload()', false], ['--[[\nreload()\n]] x=1', false], ['--[==[ a ]] reload() ]==]', false],
    // What looks like a comment in a string is none, and a long bracket that nothing closes hides its line alone.
    ['x="--" reload()', true], ['--[[ open\nreload()', true], ['-- reload()\n--[[ reload ]] reload()', true],
  ];
  for (const [code, mentioned] of cases) it(`${JSON.stringify(code)}: ${mentioned}`, () => assert.strictEqual(mentions(code, 'reload'), mentioned));
});
