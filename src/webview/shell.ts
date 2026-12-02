import type { SharedRegion } from '../cart/cart';
import type { TabId, WebviewStrings } from '../view/protocol';
import type { Info, InfoPart, InfoTarget } from '../view/describe';
import type { TabCounts } from '../view/viewState';
import { format } from '../view/describe';
import { element, icon } from './dom';

export interface ShellEvents {
  tab(tab: TabId): void;
  shared(shared: SharedRegion): void;
}

export interface InfoEvents {
  link(target: InfoTarget): void;
  highlight(): void;
  copy(text: string): void;
}

export interface Shell {
  readonly tools: HTMLElement;
  readonly content: HTMLElement;
  setTabs(active: TabId, counts: TabCounts): void;
  showInfo(info: Info | undefined, events: InfoEvents): void;
  showShared(shared: SharedRegion | undefined): void;
}

const COPIED_MS = 1200;

function sharedStatus(strings: WebviewStrings, pick: (shared: SharedRegion) => void) {
  const regionText: Record<SharedRegion, string> = { undecided: strings.sharedUndecided, sprites: strings.sharedSprites, map: strings.sharedMap };
  const choices: [SharedRegion, string, string][] = [
    ['undecided', strings.sharedUndecidedItem, strings.sharedUndecidedDesc],
    ['sprites', strings.sharedSpritesItem, strings.sharedSpritesDesc],
    ['map', strings.sharedMapItem, strings.sharedMapDesc],
  ];
  const label = element('span');
  const button = element('button', 'sitem', label, icon('chevronUp'));
  button.setAttribute('aria-haspopup', 'menu');
  button.setAttribute('aria-expanded', 'false');
  const title = element('div', 'mtitle', strings.sharedMenuTitle);
  title.id = 'shared-menu-title';
  const menu = element('div', 'menu', title);
  menu.setAttribute('role', 'menu');
  menu.setAttribute('aria-labelledby', title.id);
  menu.tabIndex = -1;
  menu.hidden = true;
  const status = element('div', 'status', button, menu);
  const items = choices.map(([region, name, description]) => {
    const item = element('button', 'mitem', element('span', 'ck', icon('check', 14)), element('span', '', name), element('span', 'd', description));
    item.setAttribute('role', 'menuitemradio');
    item.tabIndex = -1;
    menu.append(item);
    return { region, item };
  });

  const close = () => {
    menu.hidden = true;
    button.setAttribute('aria-expanded', 'false');
  };
  const show = (shared: SharedRegion | undefined) => {
    status.hidden = shared === undefined;
    if (shared === undefined) {
      close();
      return;
    }
    label.textContent = format(strings.sharedStatus, regionText[shared]);
    for (const { region, item } of items) item.setAttribute('aria-checked', String(region === shared));
  };

  for (const { region, item } of items) {
    item.addEventListener('click', () => {
      close();
      button.focus();
      show(region);
      pick(region);
    });
  }
  button.addEventListener('click', () => {
    if (!menu.hidden) {
      close();
      return;
    }
    menu.hidden = false;
    button.setAttribute('aria-expanded', 'true');
    (items.find(({ item }) => item.getAttribute('aria-checked') === 'true') ?? items[0]).item.focus();
  });
  // A click anywhere else moves the focus out of the status item, and so does leaving the webview. A click on the title
  // or the padding of the menu gives the focus to the menu itself, so the menu stays open.
  status.addEventListener('focusout', event => {
    if (!status.contains(event.relatedTarget as Node | null)) close();
  });
  status.addEventListener('keydown', event => {
    if (menu.hidden) return;
    const at = items.findIndex(({ item }) => item === document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step !== 0) {
      const next = at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length;
      items[next].item.focus();
    } else if (event.key === 'Escape') {
      close();
      button.focus();
      // The Escape that closes the menu does not also clear the selection.
      event.stopPropagation();
    } else {
      return;
    }
    event.preventDefault();
  });
  return { element: status, show };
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

  const content = element('div', 'content');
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
