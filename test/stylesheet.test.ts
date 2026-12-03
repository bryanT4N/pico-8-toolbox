import * as assert from 'assert';
import * as fs from 'fs';
import { repoFile } from './helpers';

interface StyleRule { selectors: string[]; declarations: Map<string, string> }

// The style rules of a stylesheet, also those inside at-rules. Enough for media/cart.css: it has no nesting, and no
// comma or brace inside a selector or a value.
function styleRules(css: string): StyleRule[] {
  const text = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: StyleRule[] = [];
  const open: { prelude: string; start: number }[] = [];
  let from = 0;
  for (let i = 0; i < text.length; i++) {
    if (text[i] === '{') {
      const prelude = text.slice(from, i);
      open.push({ prelude: prelude.slice(prelude.lastIndexOf(';') + 1).trim(), start: i + 1 });
      from = i + 1;
    } else if (text[i] === '}') {
      const block = open.pop();
      if (block && !block.prelude.startsWith('@')) {
        const declarations = new Map<string, string>();
        for (const declaration of text.slice(block.start, i).split(';')) {
          const colon = declaration.indexOf(':');
          if (colon > 0) declarations.set(declaration.slice(0, colon).trim(), declaration.slice(colon + 1).trim());
        }
        rules.push({ selectors: block.prelude.split(',').map(s => s.trim()), declarations });
      }
      from = i + 1;
    }
  }
  return rules;
}

// VS Code's webview stylesheet sets scrollbar-color on html, which from Chromium 121 on turns off ::-webkit-scrollbar
// rules, and the Chromium of older VS Code versions has no scrollbar-width; so a scrolling element needs both.
function visibleScrollbars(css: string): string[] {
  const rules = styleRules(css);
  const hidden = new Set(rules.filter(rule => rule.declarations.get('display') === 'none').flatMap(rule => rule.selectors));
  const scrolls = (rule: StyleRule) => ['overflow', 'overflow-x', 'overflow-y'].some(p => /\b(auto|scroll)\b/.test(rule.declarations.get(p) ?? ''));
  return rules.filter(scrolls).flatMap(rule => [
    ...(rule.declarations.get('scrollbar-width') === 'none' ? [] : [`${rule.selectors.join(', ')} has no scrollbar-width: none`]),
    ...rule.selectors.filter(s => !hidden.has(`${s}::-webkit-scrollbar`)).map(s => `${s} has no ${s}::-webkit-scrollbar { display: none }`),
  ]);
}

describe('the stylesheet', () => {
  it('hides the scrollbars of every element that can scroll, by scrollbar-width and by ::-webkit-scrollbar', () => {
    assert.deepStrictEqual(visibleScrollbars(fs.readFileSync(repoFile('media', 'cart.css'), 'utf8')), []);
  });

  it('finds a scrolling rule without either way of hiding, also inside an at-rule and a selector list', () => {
    const css = `
      /* .gone { overflow: auto; } */
      .a { overflow: auto; scrollbar-width: none; }
      .a::-webkit-scrollbar { display: none; }
      .b, .c { overflow-y: scroll; }
      .c::-webkit-scrollbar { display: none; }
      @container (max-width: 560px) { .d { overflow: hidden auto; } }
      .e { overflow: hidden; }`;
    assert.deepStrictEqual(visibleScrollbars(css), [
      '.b, .c has no scrollbar-width: none',
      '.b has no .b::-webkit-scrollbar { display: none }',
      '.d has no scrollbar-width: none',
      '.d has no .d::-webkit-scrollbar { display: none }',
    ]);
  });
});
