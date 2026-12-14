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

// The marks of what plays and the states of the Play button, each with the properties its rules may declare, which move
// and resize nothing (Calls 9, 10, 13): a mark sets the style and colour of a border, a shadow, a background, a radius
// and a colour; a state of Play sets an animation, a background, a colour and the cursor. The line over a graph must be
// absolutely placed and let the pointer through to its tile; its other properties are not checked. A kind with no rule
// is listed too, since a selector that no longer matches the stylesheet would otherwise pass unseen.
function playRulesThatTakeRoom(css: string): string[] {
  const rules = styleRules(css);
  const kinds: { name: string; matches: (selector: string) => boolean; allowed: string[] }[] = [
    { name: '[data-playing]', matches: s => s.includes('[data-playing]'), allowed: ['border-style', 'border-color', 'box-shadow', 'background', 'border-radius', 'color'] },
    { name: '.abtn.starting svg', matches: s => s.includes('.abtn.starting svg'), allowed: ['animation', 'background', 'color', 'cursor'] },
    { name: '.abtn[aria-disabled="true"]', matches: s => s.includes('.abtn[aria-disabled="true"]'), allowed: ['animation', 'background', 'color', 'cursor'] },
  ];
  const fails = kinds.flatMap(({ name, matches, allowed }) => {
    const found = rules.filter(rule => rule.selectors.some(matches));
    if (found.length === 0) return [`no rule of ${name}`];
    return found.flatMap(rule => [...rule.declarations.keys()].filter(p => !allowed.includes(p)).map(p => `${rule.selectors.join(', ')} declares ${p}`));
  });
  const line = rules.filter(rule => rule.selectors.includes('.gr .ph'));
  if (line.length === 0) fails.push('no rule of .gr .ph');
  for (const rule of line) {
    if (rule.declarations.get('position') !== 'absolute') fails.push('.gr .ph is not position: absolute');
    if (rule.declarations.get('pointer-events') !== 'none') fails.push('.gr .ph is not pointer-events: none');
  }
  return fails;
}

describe('the stylesheet', () => {
  it('hides the scrollbars of every element that can scroll, by scrollbar-width and by ::-webkit-scrollbar', () => {
    assert.deepStrictEqual(visibleScrollbars(fs.readFileSync(repoFile('media', 'cart.css'), 'utf8')), []);
  });

  it('marks what plays and turns the play button without a property that takes room', () => {
    assert.deepStrictEqual(playRulesThatTakeRoom(fs.readFileSync(repoFile('media', 'cart.css'), 'utf8')), []);
  });

  // Once the tabs leave out their icons the list spans its row and the tabs share what is left over, each centred, and
  // in a view wide enough for the icons nothing of this applies (m7 Call 13).
  it('spans the row with the tab list only once the tabs have left out their icons', () => {
    const rules = styleRules(fs.readFileSync(repoFile('media', 'cart.css'), 'utf8'));
    const declared = (selector: string) => rules.filter(rule => rule.selectors.includes(selector)).flatMap(rule => [...rule.declarations]);
    assert.deepStrictEqual(declared('.tabs-compact .tabs'), [['width', '100%']]);
    assert.deepStrictEqual(declared('.tabs-compact .tab').sort(), [['flex', '1 1 auto'], ['justify-content', 'center']]);
    const spanning = rules.filter(rule => rule.selectors.some(s => /\.tabs?\b/.test(s) && !s.startsWith('.tabs-compact'))
      && (rule.declarations.get('width') === '100%' || /^1\b/.test(rule.declarations.get('flex') ?? '')));
    assert.deepStrictEqual(spanning.map(rule => rule.selectors.join(', ')), []);
  });

  // A selected font of the Text page has the ring of a selected tile of the SFX tab (m7 Call 12).
  it('rings a selected font as a selected tile', () => {
    const rules = styleRules(fs.readFileSync(repoFile('media', 'cart.css'), 'utf8'));
    const shadow = (selector: string) => rules.find(rule => rule.selectors.includes(selector))?.declarations.get('box-shadow');
    assert.equal(shadow('.tx-font[aria-selected="true"]'), shadow('.tile[aria-selected="true"]::before'));
    assert.notEqual(shadow('.tile[aria-selected="true"]::before'), undefined);
  });

  // PICO-8's tile, which is never selected and opens no menu, has no frame under the pointer that would promise a click.
  it('frames under the pointer only a font that can be selected', () => {
    const rules = styleRules(fs.readFileSync(repoFile('media', 'cart.css'), 'utf8'));
    const hovers = rules.flatMap(rule => rule.selectors).filter(selector => selector.startsWith('.tx-font') && selector.includes(':hover'));
    assert.deepStrictEqual(hovers, ['.tx-font:not([aria-disabled="true"]):hover']);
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
