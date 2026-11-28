import type { SharedRegion } from '../cart/cart';
import type { HostMessage, TabId, ViewData, ViewMessage, WebviewStrings } from '../view/protocol';
import { mapTile } from '../cart/memory';
import { renderDetail, Selection } from './detail';
import { MapTab } from './map';
import { SpriteTab, spriteSelectable } from './sprites';

interface VsCodeApi {
  postMessage(message: ViewMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

interface ViewState { tab: TabId; spriteZoom: number; mapZoom: number; showFlags: boolean }

interface Ui {
  code: HTMLButtonElement;
  shared: HTMLSelectElement;
  fileName: HTMLElement;
  tabs: Map<TabId, HTMLButtonElement>;
  notice: HTMLElement;
  detail: HTMLElement;
  sprites: SpriteTab;
  map: MapTab;
}

interface Shown { data: ViewData; memory: Uint8Array; strings: WebviewStrings }

const vscode = acquireVsCodeApi();
const TABS: readonly TabId[] = ['sprites', 'map'];
const state: ViewState = { tab: 'sprites', spriteZoom: 4, mapZoom: 1, showFlags: false, ...(vscode.getState() as Partial<ViewState> | undefined) };
if (!TABS.includes(state.tab)) state.tab = 'sprites';

let ui: Ui | undefined;
let shown: Shown | undefined;
let selection: Selection | undefined;

function save(): void {
  vscode.setState(state);
}

function fromBase64(text: string): Uint8Array {
  const binary = atob(text);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

function buildUi(strings: WebviewStrings): Ui {
  const code = element('button', 'code', strings.code);
  code.addEventListener('click', () => vscode.postMessage({ type: 'showCode' }));

  const shared = element('select', 'shared');
  const regions: [SharedRegion, string][] = [['sprites', strings.sharedSprites], ['map', strings.sharedMap], ['undecided', strings.sharedUndecided]];
  for (const [value, text] of regions) shared.add(new Option(text, value));
  shared.addEventListener('change', () => vscode.postMessage({ type: 'setShared', shared: shared.value as SharedRegion }));

  const fileName = element('span', 'file-name');
  const toolbar = element('div', 'toolbar', code, element('label', '', strings.sharedRegion + ' ', shared), fileName);

  const tabs = new Map<TabId, HTMLButtonElement>();
  const tabBar = element('div', 'tabs');
  tabBar.setAttribute('role', 'tablist');
  const titles: [TabId, string][] = [['sprites', strings.tabSprites], ['map', strings.tabMap]];
  for (const [id, title] of titles) {
    const tab = element('button', 'tab-button', title);
    tab.setAttribute('role', 'tab');
    tab.addEventListener('click', () => { state.tab = id; save(); render(); });
    tabs.set(id, tab);
    tabBar.append(tab);
  }

  const sprites = new SpriteTab(strings, { zoom: state.spriteZoom, showFlags: state.showFlags }, {
    zoom: zoom => { state.spriteZoom = zoom; save(); render(); },
    showFlags: show => { state.showFlags = show; save(); render(); },
    select: sprite => { selection = { kind: 'sprite', sprite }; render(); },
  });
  const map = new MapTab(strings, { zoom: state.mapZoom }, {
    zoom: zoom => { state.mapZoom = zoom; save(); render(); },
    select: cell => { selection = { kind: 'cell', ...cell }; render(); },
  });

  // The tabs stay in the page while hidden, since an element taken out of the page loses its scroll position.
  const notice = element('p', 'notice');
  const detail = element('div', 'detail');
  document.body.replaceChildren(toolbar, tabBar, element('div', 'main', element('div', 'content', notice, sprites.element, map.element), detail));
  return { code, shared, fileName, tabs, notice, detail, sprites, map };
}

function selectedSprite(memory: Uint8Array, shared: SharedRegion): number | undefined {
  if (!selection) return undefined;
  const sprite = selection.kind === 'sprite' ? selection.sprite : mapTile(memory, selection.column, selection.row);
  return spriteSelectable(sprite, shared) ? sprite : undefined;
}

function render(): void {
  if (!ui || !shown) return;
  const { data, memory, strings } = shown;
  ui.code.hidden = data.format !== 'p8';
  ui.shared.value = data.shared;
  ui.fileName.textContent = data.fileName;
  for (const [id, tab] of ui.tabs) tab.setAttribute('aria-selected', String(id === state.tab));

  const graphics = data.analysis.graphics;
  const unreadable = data.notices.graphics !== undefined || !graphics;
  ui.notice.hidden = !unreadable;
  ui.notice.textContent = data.notices.graphics ?? '';
  ui.sprites.element.hidden = unreadable || state.tab !== 'sprites';
  ui.map.element.hidden = unreadable || state.tab !== 'map';
  if (unreadable) {
    ui.detail.replaceChildren();
    return;
  }
  if (state.tab === 'sprites') {
    ui.sprites.render({ memory, shared: data.shared, selected: selectedSprite(memory, data.shared), zoom: state.spriteZoom, showFlags: state.showFlags });
  } else {
    ui.map.render({ memory, rows: graphics.mapRows, selected: selection?.kind === 'cell' ? selection : undefined, zoom: state.mapZoom });
  }
  renderDetail(ui.detail, { selection, memory, graphics, shared: data.shared, strings });
}

// A new setting of the shared region or a shorter map can leave the selection on something that is not shown.
function dropHiddenSelection(data: ViewData): void {
  if (selection?.kind === 'sprite' && !spriteSelectable(selection.sprite, data.shared)) selection = undefined;
  const rows = data.analysis.graphics?.mapRows;
  if (selection?.kind === 'cell' && rows !== undefined && selection.row >= rows) selection = undefined;
}

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const message = event.data;
  switch (message.type) {
    case 'show':
      ui ??= buildUi(message.strings);
      shown = { data: message.data, memory: fromBase64(message.data.memory), strings: message.strings };
      dropHiddenSelection(message.data);
      render();
      break;
    case 'notCart':
      ui = undefined;
      shown = undefined;
      document.body.replaceChildren(element('p', 'notice', message.message));
      break;
  }
});

vscode.postMessage({ type: 'ready' });
