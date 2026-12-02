import type { HostMessage, TabId, ViewData, ViewMessage, WebviewStrings } from '../view/protocol';
import type { Info, InfoTarget } from '../view/describe';
import { FIRST_SHARED_SPRITE, mapTile, spriteFlags } from '../cart/memory';
import { blankSprite, describeCells, describeMusic, describeSfx, describeSprites } from '../view/describe';
import { parseViewState } from '../view/viewState';
import { element } from './dom';
import { fromBase64 } from './draw';
import { LabelTab } from './label';
import { MapTab } from './map';
import { MusicTab } from './music';
import { SfxTab } from './sfx';
import { createShell, InfoEvents, Shell, TabCounts } from './shell';
import { SpriteTab, spriteSelectable } from './sprites';

interface VsCodeApi {
  postMessage(message: ViewMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

interface Ui {
  shell: Shell;
  notice: HTMLElement;
  sprites: SpriteTab;
  map: MapTab;
  sfx: SfxTab;
  music: MusicTab;
  label: LabelTab;
}

interface Shown { data: ViewData; memory: Uint8Array; strings: WebviewStrings; counts: TabCounts }

const vscode = acquireVsCodeApi();
// VS Code rebuilds the webview each time its tab is shown again, so the view state is saved with every change.
const state = parseViewState(vscode.getState());

let ui: Ui | undefined;
let shown: Shown | undefined;
let toolsOf: TabId | undefined;
let scrollToSelection = false;

function change(update: () => void): void {
  update();
  save();
  render();
}

function save(): void {
  vscode.setState(state);
}

function buildUi(strings: WebviewStrings): Ui {
  const shell = createShell(strings, {
    tab: tab => change(() => { state.tab = tab; }),
    shared: shared => vscode.postMessage({ type: 'setShared', shared }),
  });
  const sprites = new SpriteTab(strings, { zoom: state.sprites.zoom }, {
    zoom: zoom => change(() => { state.sprites.zoom = zoom; }),
    select: selection => change(() => { state.sprites.selection = selection; }),
  });
  const map = new MapTab(strings, { zoom: state.map.zoom }, {
    zoom: zoom => change(() => { state.map.zoom = zoom; }),
    select: selection => change(() => { state.map.selection = selection; }),
  });
  const sfx = new SfxTab(strings, { select: n => change(() => { state.sfx.selection = n; }) });
  const music = new MusicTab(strings, { select: selection => change(() => { state.music.selection = selection; }) });
  const label = new LabelTab(strings, { zoom: state.label.zoom }, { zoom: zoom => change(() => { state.label.zoom = zoom; }) });
  // The tabs stay in the page while hidden, since an element taken out of the page loses its scroll position.
  const notice = element('p', 'notice');
  shell.content.append(notice, sprites.element, map.element, sfx.element, music.element, label.element);
  return { shell, notice, sprites, map, sfx, music, label };
}

// A section that cannot be read has no count.
function tabCounts({ analysis: { graphics, sound }, shared }: ViewData, memory: Uint8Array): TabCounts {
  let sprites = 0;
  for (let sprite = 0; sprite < 256; sprite++) {
    if (spriteSelectable(sprite, shared) && (spriteFlags(memory, sprite) !== 0 || !blankSprite(memory, sprite))) sprites++;
  }
  return {
    sprites: graphics ? sprites : undefined,
    sfx: sound?.sfx.filter(usage => usage.state !== 'empty').length,
    music: sound?.songs.length,
  };
}

// A new setting of the shared region, a shorter map or fewer songs can leave a saved selection on something the cart
// no longer shows, and describe would read past the end of the analysis.
function dropStaleSelections({ analysis: { graphics, sound }, shared }: ViewData): void {
  const { sprites, map, music } = state;
  if (music.selection?.kind === 'song' && sound && music.selection.song >= sound.songs.length) music.selection = undefined;
  if (map.selection && graphics && map.selection.y + map.selection.h > graphics.mapRows) map.selection = undefined;
  if (shared !== 'map') return;
  const firstSharedRow = FIRST_SHARED_SPRITE >> 4;
  if (sprites.selection && sprites.selection.y + sprites.selection.h > firstSharedRow) sprites.selection = undefined;
  if (map.highlight !== null && map.highlight >= FIRST_SHARED_SPRITE) map.highlight = null;
}

// A tab is shown before it draws, since a hidden element has no layout to scroll or to keep the middle of the map by.
function renderTab(ui: Ui, { data, memory }: Shown, scroll: boolean): string | undefined {
  const { graphics, sound } = data.analysis;
  switch (state.tab) {
    case 'sprites':
      if (data.notices.graphics !== undefined || !graphics) return data.notices.graphics ?? '';
      ui.sprites.element.hidden = false;
      ui.sprites.render({ memory, shared: data.shared, selection: state.sprites.selection, zoom: state.sprites.zoom });
      if (scroll) ui.sprites.scrollToSelected();
      return undefined;
    case 'map':
      if (data.notices.graphics !== undefined || !graphics) return data.notices.graphics ?? '';
      ui.map.element.hidden = false;
      ui.map.render({ memory, rows: graphics.mapRows, selection: state.map.selection, zoom: state.map.zoom });
      return undefined;
    case 'sfx':
      if (data.notices.sound !== undefined || !sound) return data.notices.sound ?? '';
      ui.sfx.element.hidden = false;
      ui.sfx.render({ memory, sound, selected: state.sfx.selection });
      if (scroll) ui.sfx.scrollToSelected();
      return undefined;
    case 'music':
      if (data.notices.sound !== undefined || !sound) return data.notices.sound ?? '';
      ui.music.element.hidden = false;
      ui.music.render({ memory, sound, selected: state.music.selection });
      if (scroll) ui.music.scrollToSelected();
      return undefined;
    case 'label':
      if (data.label.kind === 'unreadable') return data.notices.label ?? '';
      ui.label.element.hidden = false;
      ui.label.render({ label: data.label, zoom: state.label.zoom });
      return undefined;
  }
}

function infoOf({ data, memory, strings }: Shown): Info | undefined {
  const input = { memory, analysis: data.analysis, shared: data.shared, strings };
  switch (state.tab) {
    case 'sprites': return describeSprites(state.sprites.selection, input);
    case 'map': return describeCells(state.map.selection, state.map.highlight, input);
    case 'sfx': return describeSfx(state.sfx.selection, input);
    case 'music': return describeMusic(state.music.selection, input);
    case 'label': return undefined;
  }
}

function render(): void {
  if (!ui || !shown) return;
  const { shell } = ui;
  shell.setTabs(state.tab, shown.counts);
  // Putting the same tools back would take the focus from the one in use.
  if (toolsOf !== state.tab) {
    toolsOf = state.tab;
    shell.tools.replaceChildren(...ui[state.tab].tools());
  }
  for (const pane of [ui.notice, ui.sprites.element, ui.map.element, ui.sfx.element, ui.music.element, ui.label.element]) pane.hidden = true;
  const scroll = scrollToSelection;
  scrollToSelection = false;
  const notice = renderTab(ui, shown, scroll);
  if (notice !== undefined) {
    ui.notice.hidden = false;
    ui.notice.textContent = notice;
  }
  shell.showInfo(notice === undefined ? infoOf(shown) : undefined, infoEvents);
  const showsShared = notice === undefined && (state.tab === 'sprites' || state.tab === 'map');
  shell.showShared(showsShared ? shown.data.shared : undefined);
}

// A target can come before the first show, so it only sets the tab and the selection, and the next render scrolls.
function open(target: InfoTarget): void {
  change(() => {
    state.tab = target.tab;
    switch (target.tab) {
      case 'sprites':
        state.sprites.selection = { x: target.sprite % 16, y: target.sprite >> 4, w: 1, h: 1 };
        break;
      case 'map':
        state.map.highlight = target.highlight;
        break;
      case 'sfx':
        state.sfx.selection = target.sfx;
        break;
      case 'music':
        state.music.selection = target.selection;
        break;
    }
    scrollToSelection = true;
    if (shown) dropStaleSelections(shown.data);
  });
}

const infoEvents: InfoEvents = {
  link: open,
  highlight: () => change(() => {
    const selection = state.map.selection;
    if (!shown || !selection) return;
    const sprite = mapTile(shown.memory, selection.x, selection.y);
    state.map.highlight = state.map.highlight === sprite ? null : sprite;
  }),
  copy: text => vscode.postMessage({ type: 'copy', text }),
};

function clearSelection(tab: TabId): void {
  switch (tab) {
    case 'sprites':
      state.sprites.selection = undefined;
      break;
    case 'map':
      state.map.selection = undefined;
      break;
    case 'sfx':
      state.sfx.selection = undefined;
      break;
    case 'music':
      state.music.selection = undefined;
      break;
  }
}

function disposeUi({ sprites, map, sfx, music, label }: Ui): void {
  for (const tab of [sprites, map, sfx, music, label]) tab.dispose();
}

document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && !event.defaultPrevented && ui && shown) change(() => clearSelection(state.tab));
});

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const message = event.data;
  switch (message.type) {
    case 'show': {
      ui ??= buildUi(message.strings);
      const memory = fromBase64(message.data.memory);
      shown = { data: message.data, memory, strings: message.strings, counts: tabCounts(message.data, memory) };
      change(() => dropStaleSelections(message.data));
      break;
    }
    case 'notCart':
      if (ui) disposeUi(ui);
      ui = undefined;
      shown = undefined;
      toolsOf = undefined;
      document.body.replaceChildren(element('p', 'notice', message.message));
      break;
    case 'reveal': {
      const target = message.target;
      open(target.tab === 'music' ? { tab: 'music', selection: { kind: 'pattern', pattern: target.pattern } } : target);
      break;
    }
  }
});

vscode.postMessage({ type: 'ready' });
