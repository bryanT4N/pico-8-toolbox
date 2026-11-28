import type { SharedRegion } from '../cart/cart';
import type { HostMessage, RevealTarget, TabId, ViewData, ViewExportFormat, ViewMessage, WebviewStrings } from '../view/protocol';
import { mapTile } from '../cart/memory';
import { GraphicsSelection, renderGraphicsDetail, renderMusicDetail, renderSfxDetail } from './detail';
import { fromBase64 } from './draw';
import { LabelTab } from './label';
import { MapTab } from './map';
import { MusicSelection, MusicTab } from './music';
import { SfxTab } from './sfx';
import { SpriteTab, spriteSelectable } from './sprites';

interface VsCodeApi {
  postMessage(message: ViewMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

// VS Code rebuilds the webview each time its tab is shown again, so the selections are saved with the tab and zooms.
interface ViewState { tab: TabId; spriteZoom: number; mapZoom: number; labelZoom: number; showFlags: boolean; selections: Selections }

interface Ui {
  exportP8png: HTMLButtonElement;
  convert: HTMLButtonElement;
  code: HTMLButtonElement;
  shared: HTMLSelectElement;
  fileName: HTMLElement;
  tabs: Map<TabId, HTMLButtonElement>;
  notice: HTMLElement;
  detail: HTMLElement;
  sprites: SpriteTab;
  map: MapTab;
  sfx: SfxTab;
  music: MusicTab;
  label: LabelTab;
}

interface Shown { data: ViewData; memory: Uint8Array; strings: WebviewStrings }

// Sprites and map share one selection, since a map cell selects its sprite too.
interface Selections { graphics?: GraphicsSelection; sfx?: number; music?: MusicSelection }

const vscode = acquireVsCodeApi();
const TABS: readonly TabId[] = ['sprites', 'map', 'sfx', 'music', 'label'];
const state: ViewState = {
  tab: 'sprites', spriteZoom: 4, mapZoom: 1, labelZoom: 3, showFlags: false, selections: {}, ...(vscode.getState() as Partial<ViewState> | undefined),
};
if (!TABS.includes(state.tab)) state.tab = 'sprites';

let ui: Ui | undefined;
let shown: Shown | undefined;
const selections = state.selections;
let scrollToSelection = false;

function save(): void {
  vscode.setState(state);
}

function element<K extends keyof HTMLElementTagNameMap>(tag: K, className: string, ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  node.className = className;
  node.append(...children);
  return node;
}

// The menu closes when an item is chosen, on Escape, and when the focus leaves it, as it does on a click elsewhere.
function buildExportMenu(strings: WebviewStrings): { anchor: HTMLElement; p8png: HTMLButtonElement } {
  const button = element('button', 'export', strings.export + ' ▾');
  button.setAttribute('aria-haspopup', 'true');
  const menu = element('div', 'menu');
  const anchor = element('div', 'menu-anchor', button, menu);
  const setOpen = (open: boolean) => {
    menu.hidden = !open;
    button.setAttribute('aria-expanded', String(open));
  };
  setOpen(false);
  button.addEventListener('click', () => setOpen(menu.hidden));
  anchor.addEventListener('focusout', event => { if (!anchor.contains(event.relatedTarget as Node | null)) setOpen(false); });
  anchor.addEventListener('keydown', event => {
    if (event.key !== 'Escape' || menu.hidden) return;
    setOpen(false);
    button.focus();
  });
  const item = (format: ViewExportFormat, text: string) => {
    const choice = element('button', 'menu-item', text);
    choice.addEventListener('click', () => {
      setOpen(false);
      vscode.postMessage({ type: 'export', format });
    });
    return choice;
  };
  const p8png = item('p8png', strings.exportP8png);
  menu.append(item('html', strings.exportHtml), item('bin', strings.exportBin), p8png, item('sheet', strings.exportSheet));
  return { anchor, p8png };
}

function buildUi(strings: WebviewStrings): Ui {
  const run = element('button', 'run', strings.run);
  run.addEventListener('click', () => vscode.postMessage({ type: 'run' }));
  const exportMenu = buildExportMenu(strings);
  const convert = element('button', 'convert', strings.convert);
  convert.addEventListener('click', () => vscode.postMessage({ type: 'convert' }));

  const code = element('button', 'code', strings.code);
  code.addEventListener('click', () => vscode.postMessage({ type: 'showCode' }));

  const shared = element('select', 'shared');
  const regions: [SharedRegion, string][] = [['sprites', strings.sharedSprites], ['map', strings.sharedMap], ['undecided', strings.sharedUndecided]];
  for (const [value, text] of regions) shared.add(new Option(text, value));
  shared.addEventListener('change', () => vscode.postMessage({ type: 'setShared', shared: shared.value as SharedRegion }));

  const fileName = element('span', 'file-name');
  const toolbar = element('div', 'toolbar', run, exportMenu.anchor, convert, code, element('label', '', strings.sharedRegion + ' ', shared), fileName);

  const tabs = new Map<TabId, HTMLButtonElement>();
  const tabBar = element('div', 'tabs');
  tabBar.setAttribute('role', 'tablist');
  const titles: [TabId, string][] = [
    ['sprites', strings.tabSprites], ['map', strings.tabMap], ['sfx', strings.tabSfx], ['music', strings.tabMusic], ['label', strings.tabLabel],
  ];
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
    select: sprite => { selections.graphics = { kind: 'sprite', sprite }; save(); render(); },
  });
  const map = new MapTab(strings, { zoom: state.mapZoom }, {
    zoom: zoom => { state.mapZoom = zoom; save(); render(); },
    select: cell => { selections.graphics = { kind: 'cell', ...cell }; save(); render(); },
  });
  const sfx = new SfxTab(strings, { select: n => { selections.sfx = n; save(); render(); } });
  const music = new MusicTab(strings, { select: selection => { selections.music = selection; save(); render(); } });
  const label = new LabelTab(strings, { zoom: state.labelZoom }, { zoom: zoom => { state.labelZoom = zoom; save(); render(); } });

  // The tabs stay in the page while hidden, since an element taken out of the page loses its scroll position.
  const notice = element('p', 'notice');
  const detail = element('div', 'detail');
  const content = element('div', 'content', notice, sprites.element, map.element, sfx.element, music.element, label.element);
  document.body.replaceChildren(toolbar, tabBar, element('div', 'main', content, detail));
  return { exportP8png: exportMenu.p8png, convert, code, shared, fileName, tabs, notice, detail, sprites, map, sfx, music, label };
}

function selectedSprite(memory: Uint8Array, shared: SharedRegion): number | undefined {
  const selection = selections.graphics;
  if (!selection) return undefined;
  const sprite = selection.kind === 'sprite' ? selection.sprite : mapTile(memory, selection.column, selection.row);
  return spriteSelectable(sprite, shared) ? sprite : undefined;
}

// A tab is shown before it draws, since a hidden element has no layout to scroll or to keep the middle of the map by.
function renderTab(ui: Ui, { data, memory, strings }: Shown, scroll: boolean): string | undefined {
  const { graphics, sound } = data.analysis;
  switch (state.tab) {
    case 'sprites':
    case 'map':
      if (data.notices.graphics !== undefined || !graphics) return data.notices.graphics ?? '';
      if (state.tab === 'sprites') {
        ui.sprites.element.hidden = false;
        ui.sprites.render({ memory, shared: data.shared, selected: selectedSprite(memory, data.shared), zoom: state.spriteZoom, showFlags: state.showFlags });
        if (scroll) ui.sprites.scrollToSelected();
      } else {
        ui.map.element.hidden = false;
        const cell = selections.graphics?.kind === 'cell' ? selections.graphics : undefined;
        ui.map.render({ memory, rows: graphics.mapRows, selected: cell, zoom: state.mapZoom });
      }
      renderGraphicsDetail(ui.detail, { selection: selections.graphics, memory, graphics, shared: data.shared, strings });
      return undefined;
    case 'sfx':
      if (data.notices.sound !== undefined || !sound) return data.notices.sound ?? '';
      ui.sfx.element.hidden = false;
      ui.sfx.render({ memory, sound, selected: selections.sfx });
      if (scroll) ui.sfx.scrollToSelected();
      renderSfxDetail(ui.detail, { sfx: selections.sfx, memory, sound, strings });
      return undefined;
    case 'music':
      if (data.notices.sound !== undefined || !sound) return data.notices.sound ?? '';
      ui.music.element.hidden = false;
      ui.music.render({ memory, sound, selected: selections.music });
      if (scroll) ui.music.scrollToSelected();
      renderMusicDetail(ui.detail, { selection: selections.music, memory, sound, strings });
      return undefined;
    case 'label':
      if (data.label.kind === 'unreadable') return data.notices.label ?? '';
      ui.label.element.hidden = false;
      ui.label.render({ label: data.label, zoom: state.labelZoom });
      return undefined;
  }
}

function render(): void {
  if (!ui || !shown) return;
  const { data } = shown;
  ui.exportP8png.hidden = data.format !== 'p8';
  ui.convert.hidden = data.format !== 'p8png';
  ui.code.hidden = data.format !== 'p8';
  ui.shared.value = data.shared;
  ui.fileName.textContent = data.fileName;
  for (const [id, tab] of ui.tabs) tab.setAttribute('aria-selected', String(id === state.tab));

  for (const pane of [ui.notice, ui.sprites.element, ui.map.element, ui.sfx.element, ui.music.element, ui.label.element]) pane.hidden = true;
  ui.detail.hidden = state.tab === 'label';
  ui.detail.replaceChildren();
  const scroll = scrollToSelection;
  scrollToSelection = false;
  const notice = renderTab(ui, shown, scroll);
  if (notice !== undefined) {
    ui.notice.hidden = false;
    ui.notice.textContent = notice;
  }
}

// A new setting of the shared region, a shorter map or fewer songs can leave a selection on something that is not
// shown.
function dropHiddenSelection(data: ViewData): void {
  const graphics = selections.graphics;
  if (graphics?.kind === 'sprite' && !spriteSelectable(graphics.sprite, data.shared)) selections.graphics = undefined;
  const rows = data.analysis.graphics?.mapRows;
  if (graphics?.kind === 'cell' && rows !== undefined && graphics.row >= rows) selections.graphics = undefined;
  const songs = data.analysis.sound?.songs;
  if (selections.music?.kind === 'song' && songs && selections.music.song >= songs.length) selections.music = undefined;
}

// A reveal can come before the first show, so it only sets the tab and the selection, and the next render scrolls.
function reveal(target: RevealTarget): void {
  state.tab = target.tab;
  switch (target.tab) {
    case 'sprites':
      selections.graphics = { kind: 'sprite', sprite: target.sprite };
      break;
    case 'sfx':
      selections.sfx = target.sfx;
      break;
    case 'music':
      selections.music = { kind: 'pattern', pattern: target.pattern };
      break;
  }
  scrollToSelection = true;
  if (shown) dropHiddenSelection(shown.data);
  save();
  render();
}

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const message = event.data;
  switch (message.type) {
    case 'show':
      ui ??= buildUi(message.strings);
      shown = { data: message.data, memory: fromBase64(message.data.memory), strings: message.strings };
      dropHiddenSelection(message.data);
      save();
      render();
      break;
    case 'notCart':
      ui = undefined;
      shown = undefined;
      document.body.replaceChildren(element('p', 'notice', message.message));
      break;
    case 'reveal':
      reveal(message.target);
      break;
  }
});

vscode.postMessage({ type: 'ready' });
