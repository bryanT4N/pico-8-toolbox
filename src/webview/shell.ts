import type { PartUse } from '../cart/parts';
import type { SharedSettingShown, TabId, WebviewStrings } from '../view/protocol';
import type { Info, InfoPart, InfoTarget } from '../view/describe';
import type { TabCounts } from '../view/viewState';
import { format, partText } from '../view/describe';
import { element, icon, overflows, px } from './dom';
import { PopupMenu } from './menu';

// shared is a pick of a use in the options of the shared memory. play is a press of the Play button of the sound tabs,
// which plays or stops; a press of a grey Play is not passed on. more opens the menu of the tab from its button, with
// back, which takes the focus when the menu closes: the content after a click with the mouse, and the button after a
// press from the keyboard (Call 12); a press of a grey More is not passed on either.
export interface ShellEvents {
  tab(tab: TabId): void;
  shared(use: PartUse): void;
  play(): void;
  more(button: HTMLButtonElement, back: HTMLElement): void;
}

// places lists the places in code of a result's code part, undo undoes the operation of a result, fix answers the
// refusal of a result with its button and does the operation it refused, install installs PICO-8-LS, place opens the
// code where it sets a colour of the palette, or with palt where it makes it transparent or opaque (m5 palette Call 13,
// m6 Call 7), and include opens the cart at the line that includes its generated file (m7 Call 10).
export interface InfoEvents {
  link(target: InfoTarget): void;
  highlight(): void;
  copy(text: string): void;
  places(id: number): void;
  undo(id: number): void;
  fix(id: number): void;
  install(): void;
  place(colour: number, palt: boolean): void;
  include(): void;
}

// The buttons at the right of line 1: Play on the SFX and Music tabs, and More, and Undo left of them while a result
// that can be undone shows, grey once its operation can no longer be undone (design 6.2, 7.1, Call 29; m4 design 7.1).
// undo.id names that operation. Play shows the play icon, the stop icon, or the spinner while PICO-8 starts, and title
// is its tooltip; a Play that cannot be pressed is grey, and its title says why (Calls 9, 10). More is grey where its
// menu would have nothing, as on the Text page with no font selected (m7 Call 12).
export interface Line1Buttons {
  play?: { shows: 'play' | 'stop' | 'starting'; enabled: boolean; title: string };
  undo?: { id: number; enabled: boolean };
  more: boolean;
}

// What cannot be shown, why, and the button that helps, if any.
export interface NoticeView {
  glyph: 'warning' | 'fileX' | 'letter';
  title: string;
  text: string;
  button?: { text: string; secondary?: boolean; press(): void };
}

export interface Shell {
  readonly tools: HTMLElement;
  readonly content: HTMLElement;
  setTabs(active: TabId, counts: TabCounts): void;
  showNotice(notice: NoticeView | undefined): void;
  showInfo(info: Info | undefined, events: InfoEvents): void;
  showShared(shared: SharedSettingShown): void;
  // Opens the options of the shared memory above More; back takes the focus when they close.
  openShared(back: HTMLElement): void;
  showButtons(buttons: Line1Buttons | undefined): void;
  // Fits the tabs, the tools and the info bar to the width of the window; tabStep, if given, is the shown tab's own step
  // in fitting the tools.
  fit(tabStep?: () => void): void;
  // A button that copies code as the call of line 1 does, for the codes of the fonts on the Text page (m7 Call 12).
  codeButton(code: string): HTMLButtonElement;
}

const COPIED_MS = 1200;

// The steps that make the tabs smaller, in this order, while they overflow their row: they leave out their icons, their
// padding narrows, and their counts go, which stay in their tooltips and labels.
const TAB_STEPS = ['tabs-compact', 'tabs-narrow', 'tabs-no-counts'] as const;

// The steps that make the tools smaller, in this order, while they overflow their row, each with what it acts on: the
// SFX state chips drop their names, the Flags label goes, and Fit shows its icon in place of its word. Then comes the
// tab's own step, and last TIGHT, which narrows the gaps between the groups of tools and the flag buttons, and drops the
// separators, in tools of more than one group. A step with nothing to act on in the tools of the shown tab is not taken:
// the steps before the tab's own one are measured against the fit it kept from an earlier render, so on Music, whose
// tools none of them acts on, they would come and go from one render to the next.
const TOOL_STEPS = [['f-names', '.chip .cname'], ['f-label', '.group.flags .glabel'], ['f-fit', '.fitbtn']] as const;
const TIGHT = ['f-tight', ':scope > * + *'] as const;

function noticeParts({ glyph, title, text, button }: NoticeView): HTMLElement[] {
  const parts: HTMLElement[] = [element('div', `nglyph ${glyph}`, icon(glyph)), element('h2', 'ntitle', title), element('p', 'ntext', text)];
  if (button) {
    const node = element('button', button.secondary ? 'btn secondary' : 'btn', button.text);
    node.addEventListener('click', () => button.press());
    parts.push(node);
  }
  return parts;
}

export function noticePanel(notice: NoticeView): HTMLElement {
  return element('div', 'notice', ...noticeParts(notice));
}

// The options of the shared memory, which the item below the separator of the menu of Sprites and Map opens above More;
// the button of the menu stays hidden (m4 design 7.1). Each option is the name of a use, with no description under it,
// below the title that names the parts that they act on (m5 design 3.3).
function sharedOptions(strings: WebviewStrings, content: HTMLElement, pick: (use: PartUse) => void) {
  const choices: [PartUse, string][] = [['sprites', strings.sharedSpritesItem], ['map', strings.sharedMapItem], ['other', strings.sharedOtherItem]];
  const button = element('button');
  button.hidden = true;
  const title = element('div', 'mtitle');
  title.id = 'shared-menu-title';
  const items = choices.map(([, name]) => {
    const item = element('button', 'mitem', element('span', 'ck', icon('check', 14)), element('span', '', name));
    item.setAttribute('role', 'menuitemradio');
    return item;
  });

  const check = (use: PartUse | undefined) => {
    choices.forEach(([each], index) => items[index].setAttribute('aria-checked', String(each === use)));
  };
  const show = (value: SharedSettingShown) => {
    title.textContent = value.title;
    check(value.use);
  };
  // A pick checks the use at once, before the host shows the cart under it (m5 Call 10).
  const options = new PopupMenu('status', button, content, index => {
    const [use] = choices[index];
    check(use);
    pick(use);
  });
  options.menu.setAttribute('aria-labelledby', title.id);
  options.setItems(items, title);
  return { menu: options, show };
}

// The words of a template around {0}, with the nodes at {0}.
function around(template: string, ...nodes: (Node | string)[]): (Node | string)[] {
  const [before, after = ''] = template.split('{0}');
  return [before, ...nodes, after].filter(node => node !== '');
}

// text: the view has a Text page, which a .p8.png has not (m7 Call 12).
export function createShell(strings: WebviewStrings, events: ShellEvents, text: boolean): Shell {
  const names: [TabId, string][] = [
    ['sprites', strings.tabSprites], ['map', strings.tabMap], ['sfx', strings.tabSfx], ['music', strings.tabMusic], ['label', strings.tabLabel],
    ...(text ? [['text', strings.tabText] as [TabId, string]] : []),
  ];
  const tabList = element('div', 'tabs');
  tabList.setAttribute('role', 'tablist');
  const tabs = names.map(([id, name]) => {
    const count = element('span', 'n');
    const button = element('button', 'tab', icon(id), name, count);
    button.id = `tab-${id}`;
    button.setAttribute('role', 'tab');
    // A tab clicked with the mouse gives the keys to the content, as clicking an editor tab focuses the editor, so that
    // they act on the tab at once (Call 31); a tab pressed from the keyboard keeps the focus.
    button.addEventListener('click', event => {
      events.tab(id);
      if (event.detail > 0) content.focus({ preventScroll: true });
    });
    tabList.append(button);
    return { id, name, button, count };
  });
  const tools = element('div', 'tools');

  // A notice takes the place of a tab whose section cannot be read.
  const notice = element('div', 'notice');
  notice.hidden = true;
  const content = element('div', 'content', notice);
  content.tabIndex = 0;
  content.setAttribute('role', 'tabpanel');

  // Three lines of one height whatever they hold, so that the content keeps its size. Each line that can be cut keeps its
  // words in data-text, its tooltip once cut.
  const left = element('div', 'ileft');
  const shared = sharedOptions(strings, content, events.shared);
  const line2 = element('div', 'iline l2');
  const line3 = element('div', 'iline l3');
  // Play and More have one size and one place in every state, so that Undo, which comes and goes left of them, moves
  // nothing else, and a new state of Play moves nothing at all.
  const undo = element('button', 'undo', strings.undo);
  const play = element('button', 'abtn play');
  const more = element('button', 'abtn more', icon('more'));
  more.title = strings.moreActions;
  more.setAttribute('aria-label', strings.moreActions);
  more.setAttribute('aria-haspopup', 'menu');
  more.setAttribute('aria-expanded', 'false');
  const buttons = element('div', 'acts', undo, play, more);
  buttons.hidden = true;
  let undoId: number | undefined;
  let playEnabled = false;
  let moreEnabled = false;
  let playShows: NonNullable<Line1Buttons['play']>['shows'] | undefined;
  undo.addEventListener('click', () => {
    if (undoId !== undefined && !undo.disabled) infoEvents?.undo(undoId);
  });
  // A click with the mouse on Play leaves the keys with the content, as a click on a tab does, so that the next Space
  // plays or stops rather than pressing Play again, and the menu of a click on More gives them to the content when it
  // closes; a press from the keyboard leaves the focus on the button (Call 12).
  play.addEventListener('click', event => {
    if (playEnabled) events.play();
    if (event.detail > 0) content.focus({ preventScroll: true });
  });
  more.addEventListener('click', event => {
    if (moreEnabled) events.more(more, event.detail > 0 ? content : more);
  });
  // More shows pressed while the options of the shared memory that its menu opened are open.
  buttons.append(shared.menu.element);
  shared.menu.closed = () => more.setAttribute('aria-expanded', 'false');
  const info = element('div', 'info', element('div', 'iline l1', left, buttons), line2, line3);
  // The three lines are a live region that a screen reader reads as they change. Undo, Play, More and the options of the
  // shared memory are left out of it: they come with the lines they act on, or change only as they are used.
  info.setAttribute('aria-live', 'polite');
  buttons.setAttribute('aria-live', 'off');
  // A line that the focus has scrolled to a link past its ellipsis goes back to its start once the focus leaves it.
  for (const line of [left, line2, line3]) {
    line.addEventListener('focusout', event => {
      if (!(event.relatedTarget instanceof Node && line.contains(event.relatedTarget))) line.scrollLeft = 0;
    });
  }
  const head = element('div', 'vhead', tabList, tools);
  document.body.replaceChildren(head, content, info);

  // The parts call the latest events, since an unchanged info bar is not built again.
  let infoEvents: InfoEvents | undefined;
  let shownInfo: string | undefined;
  let shownNotice = '';

  // A click with the mouse on a call's copy button, or on a link that lists places in code, that opens the code where it
  // sets a colour or that opens the page of PICO-8-LS, leaves the keys with the content, as a click on Play does (Call
  // 12). A click copies the whole call, however much of it the button shows; while line 1 is cut, the button's tooltip
  // is the whole line, which fitInfo keeps in data-title. Each button shows Copied for its own time, as the fonts of the
  // Text page each have one (m7 Call 12).
  const codeButton = (code: string) => {
    const mark = element('span', 'cp', icon('copy'));
    const button = element('button', 'codebtn', element('span', 'ctext', code), mark);
    button.title = button.dataset.title = strings.copy;
    let copiedTimer: ReturnType<typeof setTimeout> | undefined;
    button.addEventListener('click', event => {
      infoEvents?.copy(code);
      if (event.detail > 0) content.focus({ preventScroll: true });
      mark.replaceChildren(icon('check'));
      button.title = strings.copied;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => {
        mark.replaceChildren(icon('copy'));
        button.title = button.dataset.title ?? strings.copy;
      }, COPIED_MS);
    });
    return button;
  };

  // Following a link or toggling the highlight builds the bar again, which takes the focus from the button.
  const linkButton = (text: string, target: InfoTarget) => {
    const link = element('button', 'linkbtn', text);
    link.addEventListener('click', () => {
      infoEvents?.link(target);
      content.focus({ preventScroll: true });
    });
    return link;
  };

  const actionLink = (text: string, act: () => void) => {
    const link = element('button', 'linkbtn', text);
    link.addEventListener('click', event => {
      act();
      if (event.detail > 0) content.focus({ preventScroll: true });
    });
    return link;
  };

  // The fix runs an operation, whose result builds the bar again, so the keys go back to the content.
  const fixButton = (text: string, id: number) => {
    const button = element('button', 'lbtn fixbtn', text);
    button.addEventListener('click', () => {
      infoEvents?.fix(id);
      content.focus({ preventScroll: true });
    });
    return button;
  };

  const partNode = (part: InfoPart): HTMLElement => {
    switch (part.kind) {
      case 'text':
        return element('span', 'part', part.text);
      case 'flags':
        return element('span', 'part fdots', element('span', '', part.text), ...part.flags.map(flag => element('span', `fdot flag-${flag}`, String(flag))));
      case 'state':
        return element('span', 'part state', element('span', `dot st-${part.state}`), part.text);
      case 'link':
        return element('span', 'part', linkButton(part.text, part.target));
      case 'list': {
        const items = part.items.flatMap((item, i) => [
          ...(i > 0 ? [strings.listSeparator] : []), ...around(item.template ?? '{0}', item.target ? linkButton(item.text, item.target) : item.text),
        ]);
        return element('span', 'part', ...around(part.template, ...items));
      }
      case 'highlight': {
        const toggle = element('button', 'lbtn', part.text);
        toggle.addEventListener('click', () => {
          infoEvents?.highlight();
          info.querySelector<HTMLElement>('.part .lbtn')?.focus();
        });
        return element('span', 'part', toggle);
      }
      // The link alone is a button, with its template's words around it (m5 Call 17).
      case 'code':
        return element('span', 'part', ...around(part.template ?? '{0}', actionLink(part.text, () => infoEvents?.places(part.id))));
      case 'fix':
        return element('span', 'part', fixButton(part.text, part.id));
      case 'install':
        return element('span', 'part', actionLink(part.text, () => infoEvents?.install()));
      case 'place':
        return element('span', 'part', actionLink(part.text, () => infoEvents?.place(part.colour, part.palt === true)));
      case 'include':
        return element('span', 'part', ...around(part.template ?? '{0}', actionLink(part.text, () => infoEvents?.include())));
    }
  };

  // A line keeps its scroll when its parts change, so a line built again starts at its start, wherever a focused link
  // had scrolled it.
  const fill = (line: HTMLElement, words: string, ...nodes: Node[]) => {
    line.replaceChildren(...nodes);
    line.dataset.text = words;
    line.scrollLeft = 0;
    line.classList.toggle('call', nodes.some(node => node instanceof HTMLElement && node.classList.contains('codebtn')));
  };

  const fillParts = (line: HTMLElement, parts: InfoPart[]) => {
    const nodes = parts.flatMap((part, i) => {
      const node = partNode(part);
      if (i === 0) return [node];
      const dot = element('span', 'mid', '·');
      dot.setAttribute('aria-hidden', 'true');
      return [dot, node];
    });
    fill(line, parts.map(part => partText(part, strings)).join(' · '), ...nodes);
  };

  // Line 1 with a call (m4 design 7.1): the words before the call give way first, ending in an ellipsis, and the call
  // shows whole, since a call without its end reads as another call. Only a call wider than all the room that the line
  // leaves it, besides the words, is cut, inside its button. The line is cut where its words or its call are, as well as
  // where it overflows itself.
  const fitInfo = () => {
    for (const line of [left, line2, line3]) {
      const call = line.querySelector<HTMLElement>(':scope > .codebtn');
      const words = call ? line.querySelector<HTMLElement>(':scope > .what') : null;
      if (call && words) {
        call.style.maxWidth = '';
        const room = line.getBoundingClientRect().right - call.getBoundingClientRect().left + words.getBoundingClientRect().width;
        if (line.clientWidth > 0) call.style.maxWidth = px(Math.max(0, room));
      }
      const callText = call?.querySelector<HTMLElement>('.ctext') ?? null;
      const cut = overflows(line) || [words, callText].some(el => el !== null && overflows(el));
      if (cut) line.title = line.dataset.text ?? '';
      else line.removeAttribute('title');
      if (call) {
        call.dataset.title = cut ? line.dataset.text ?? '' : strings.copy;
        if (call.title !== strings.copied) call.title = call.dataset.title;
      }
    }
  };

  const fitTools = (tabStep?: () => void) => {
    head.classList.remove(...TAB_STEPS);
    for (const step of TAB_STEPS) {
      if (!overflows(tabList)) break;
      head.classList.add(step);
    }
    tools.classList.remove(...[...TOOL_STEPS, TIGHT].map(([step]) => step));
    for (const [step, target] of TOOL_STEPS) {
      if (!overflows(tools)) break;
      if (tools.querySelector(target)) tools.classList.add(step);
    }
    // The tab's own step shows all it can again before it fits.
    tabStep?.();
    const [tight, groups] = TIGHT;
    if (overflows(tools) && tools.querySelector(groups)) tools.classList.add(tight);
  };

  return {
    tools,
    content,
    setTabs(active, counts) {
      for (const { id, name, button, count } of tabs) {
        button.setAttribute('aria-selected', String(id === active));
        const n = id === 'sprites' || id === 'sfx' || id === 'music' ? counts[id] : undefined;
        count.hidden = n === undefined;
        count.textContent = n === undefined ? '' : String(n);
        if (n === undefined) {
          button.removeAttribute('title');
          button.removeAttribute('aria-label');
        } else {
          button.title = format(strings.pair, name, n);
          button.setAttribute('aria-label', button.title);
        }
      }
      content.setAttribute('aria-labelledby', `tab-${active}`);
    },
    // As with the info bar, a notice is built again only when it changes, which keeps the focus on its button.
    showNotice(value) {
      notice.hidden = value === undefined;
      const key = JSON.stringify(value) ?? '';
      if (key === shownNotice) return;
      shownNotice = key;
      notice.replaceChildren(...(value === undefined ? [] : noticeParts(value)));
    },
    // Building the bar again would announce it again and drop the focus from a link in it.
    showInfo(value, events) {
      infoEvents = events;
      const key = JSON.stringify(value) ?? '';
      if (key === shownInfo) return;
      shownInfo = key;
      if (value?.kind === 'item') {
        const { title, code } = value;
        if (code === undefined) fill(left, title, element('span', 'what', title));
        else fill(left, `${title} ${code}`, element('span', 'what', title), codeButton(code));
        fillParts(line2, value.properties);
        fillParts(line3, value.relations);
      } else if (value?.kind === 'result') {
        // A check before the summary of an operation done, a warning before the reason one was refused (design 7.6).
        const { outcome, summary, call, changed, notes } = value.result;
        const mark = element('span', `rmark ${outcome}`, outcome === 'done' ? icon('check', 14) : icon('alert'));
        if (call === undefined) fill(left, summary, mark, element('span', 'what', summary));
        else fill(left, `${summary} ${call}`, mark, element('span', 'what', summary), codeButton(call));
        fillParts(line2, changed);
        fillParts(line3, notes);
      } else {
        if (value === undefined) fill(left, '');
        else fill(left, value.text, element('span', 'none', value.text));
        fillParts(line2, value?.properties ?? []);
        fillParts(line3, value?.relations ?? []);
      }
      fitInfo();
    },
    showShared(value) {
      shared.show(value);
    },
    openShared(back) {
      more.setAttribute('aria-expanded', 'true');
      shared.menu.show(back);
    },
    // Play is grey by aria-disabled, which keeps the tooltip that says why, where a disabled button would show none
    // (Call 9). Its icon is put in only for a new state, so that a render does not start the spinner over.
    showButtons(value) {
      buttons.hidden = value === undefined;
      if (value === undefined) shared.menu.close();
      undoId = value?.undo?.id;
      undo.hidden = value?.undo === undefined;
      undo.disabled = value?.undo?.enabled !== true;
      // More is grey by aria-disabled, as Play is, and keeps the focus and its tooltip.
      moreEnabled = value?.more === true;
      if (moreEnabled) more.removeAttribute('aria-disabled');
      else more.setAttribute('aria-disabled', 'true');
      play.hidden = value?.play === undefined;
      if (value?.play) {
        const { shows, enabled, title } = value.play;
        playEnabled = enabled;
        if (enabled) play.removeAttribute('aria-disabled');
        else play.setAttribute('aria-disabled', 'true');
        play.title = title;
        if (shows !== playShows) {
          playShows = shows;
          play.replaceChildren(icon(shows === 'starting' ? 'spinner' : shows));
          play.classList.toggle('starting', shows === 'starting');
          play.setAttribute('aria-label', { play: strings.play, stop: strings.stop, starting: strings.starting }[shows]);
        }
      }
      fitInfo();
    },
    fit(tabStep) {
      fitTools(tabStep);
      fitInfo();
    },
    codeButton,
  };
}
