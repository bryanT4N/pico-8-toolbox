import type { SharedRegion } from '../cart/cart';
import type { TabId, WebviewStrings } from '../view/protocol';
import type { Info, InfoPart, InfoTarget } from '../view/describe';
import type { TabCounts } from '../view/viewState';
import { format } from '../view/describe';
import { element, icon } from './dom';
import { PopupMenu } from './menu';

export interface ShellEvents {
  tab(tab: TabId): void;
  shared(shared: SharedRegion): void;
}

export interface InfoEvents {
  link(target: InfoTarget): void;
  highlight(): void;
  copy(text: string): void;
}

// What cannot be shown, why, and the button that helps, if any.
export interface NoticeView {
  glyph: 'warning' | 'fileX';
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
  showShared(shared: SharedRegion | undefined): void;
}

const COPIED_MS = 1200;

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

function sharedStatus(strings: WebviewStrings, pick: (shared: SharedRegion) => void) {
  const regionText: Record<SharedRegion, string> = { undecided: strings.sharedUndecided, sprites: strings.sharedSprites, map: strings.sharedMap };
  const choices: [SharedRegion, string, string][] = [
    ['undecided', strings.sharedUndecidedItem, strings.sharedUndecidedDesc],
    ['sprites', strings.sharedSpritesItem, strings.sharedSpritesDesc],
    ['map', strings.sharedMapItem, strings.sharedMapDesc],
  ];
  const label = element('span');
  const title = element('div', 'mtitle', strings.sharedMenuTitle);
  title.id = 'shared-menu-title';
  const items = choices.map(([, name, description]) => {
    const item = element('button', 'mitem', element('span', 'ck', icon('check', 14)), element('span', '', name), element('span', 'd', description));
    item.setAttribute('role', 'menuitemradio');
    return item;
  });

  const show = (shared: SharedRegion | undefined) => {
    status.element.hidden = shared === undefined;
    if (shared === undefined) {
      status.close();
      return;
    }
    label.textContent = format(strings.sharedStatus, regionText[shared]);
    choices.forEach(([region], index) => items[index].setAttribute('aria-checked', String(region === shared)));
  };
  const status = new PopupMenu('status', element('button', 'sitem', label, icon('chevronUp')), index => {
    const [region] = choices[index];
    show(region);
    pick(region);
  });
  status.menu.setAttribute('aria-labelledby', title.id);
  status.setItems(items, title);
  return { element: status.element, show };
}

export function createShell(strings: WebviewStrings, events: ShellEvents): Shell {
  const names: [TabId, string][] = [
    ['sprites', strings.tabSprites], ['map', strings.tabMap], ['sfx', strings.tabSfx], ['music', strings.tabMusic], ['label', strings.tabLabel],
  ];
  const tabList = element('div', 'tabs');
  tabList.setAttribute('role', 'tablist');
  const tabs = names.map(([id, name]) => {
    const count = element('span', 'n');
    const button = element('button', 'tab', icon(id), name, count);
    button.id = `tab-${id}`;
    button.setAttribute('role', 'tab');
    button.addEventListener('click', () => events.tab(id));
    tabList.append(button);
    return { id, button, count };
  });
  const tools = element('div', 'tools');

  // A notice takes the place of a tab whose section cannot be read.
  const notice = element('div', 'notice');
  notice.hidden = true;
  const content = element('div', 'content', notice);
  content.tabIndex = 0;
  content.setAttribute('role', 'tabpanel');

  const facts = element('div', 'facts');
  facts.setAttribute('aria-live', 'polite');
  const status = sharedStatus(strings, events.shared);
  const info = element('div', 'info', facts, status.element);
  document.body.replaceChildren(element('div', 'vhead', tabList, tools), content, info);

  // The parts call the latest events, since an unchanged info line is not built again.
  let infoEvents: InfoEvents | undefined;
  let shownInfo = '';
  let shownNotice = '';
  let copiedTimer: ReturnType<typeof setTimeout> | undefined;

  const codeButton = (code: string) => {
    const mark = element('span', 'cp', icon('copy'));
    const button = element('button', 'codebtn', code, mark);
    button.title = strings.copy;
    button.addEventListener('click', () => {
      infoEvents?.copy(code);
      mark.replaceChildren(icon('check'));
      button.title = strings.copied;
      clearTimeout(copiedTimer);
      copiedTimer = setTimeout(() => {
        mark.replaceChildren(icon('copy'));
        button.title = strings.copy;
      }, COPIED_MS);
    });
    return button;
  };

  const partNode = (part: InfoPart): Node => {
    switch (part.kind) {
      case 'text':
        return element('span', '', part.text);
      case 'flags':
        return element('span', 'fdots', element('span', '', part.text), ...part.flags.map(flag => element('span', `fdot flag-${flag}`, String(flag))));
      case 'state':
        return element('span', 'state', element('span', `dot st-${part.state}`), part.text);
      // Following a link or toggling the highlight builds the line again, which takes the focus from the button.
      case 'link': {
        const link = element('button', 'linkbtn', part.text);
        link.addEventListener('click', () => {
          infoEvents?.link(part.target);
          content.focus({ preventScroll: true });
        });
        return link;
      }
      case 'highlight': {
        const toggle = element('button', 'lbtn', part.text);
        toggle.addEventListener('click', () => {
          infoEvents?.highlight();
          facts.querySelector<HTMLElement>('.lbtn')?.focus();
        });
        return toggle;
      }
    }
  };

  return {
    tools,
    content,
    setTabs(active, counts) {
      for (const { id, button, count } of tabs) {
        button.setAttribute('aria-selected', String(id === active));
        const n = id === 'map' || id === 'label' ? undefined : counts[id];
        count.hidden = n === undefined;
        count.textContent = n === undefined ? '' : String(n);
      }
      content.setAttribute('aria-labelledby', `tab-${active}`);
    },
    // As with the info line, a notice is built again only when it changes, which keeps the focus on its button.
    showNotice(value) {
      notice.hidden = value === undefined;
      const key = JSON.stringify(value) ?? '';
      if (key === shownNotice) return;
      shownNotice = key;
      notice.replaceChildren(...(value === undefined ? [] : noticeParts(value)));
    },
    // Building the line again would announce it again and drop the focus from a link in it.
    showInfo(value, events) {
      infoEvents = events;
      info.hidden = value === undefined;
      const key = JSON.stringify(value) ?? '';
      if (key === shownInfo) return;
      shownInfo = key;
      clearTimeout(copiedTimer);
      if (value === undefined) {
        facts.replaceChildren();
      } else if (value.kind === 'hint') {
        facts.replaceChildren(element('span', '', value.text));
      } else {
        const nodes: Node[] = [element('span', 'what', value.title)];
        for (const part of value.parts) {
          const dot = element('span', 'mid', '·');
          dot.setAttribute('aria-hidden', 'true');
          nodes.push(dot, partNode(part));
        }
        if (value.code !== undefined) nodes.push(codeButton(value.code));
        facts.replaceChildren(...nodes);
      }
    },
    showShared: status.show,
  };
}
