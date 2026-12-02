import type { HostMessage, RevealTarget, TabId, ViewData, ViewMessage, WebviewStrings } from '../view/protocol';
import type { Info, InfoTarget } from '../view/describe';
import { mapTile } from '../cart/memory';
import { describeCells, describeMusic, describeSfx, describeSprites } from '../view/describe';
import { dropStaleSelections, openTarget, parseViewState, TabCounts, tabCounts } from '../view/viewState';
import { element } from './dom';
import { fromBase64 } from './draw';
import { LabelTab } from './label';
import { MapTab } from './map';
import { MusicTab } from './music';
import { SfxTab } from './sfx';
import { createShell, InfoEvents, Shell } from './shell';
import { SpriteTab } from './sprites';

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
// A view built again scrolls to its selection on the first render, after the tab has put back its saved scroll, so that
// a reveal still wins over the saved scroll. The map makes its selections in view and keeps the scroll it saved; a link
// to it scrolls to the cells the link highlights.
let scrollToSelection = true;
let scrollToHighlight = false;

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
  const sprites = new SpriteTab(strings, shell.content, {
    zoom: zoom => change(() => { state.sprites.zoom = zoom; }),
    grid: grid => change(() => { state.sprites.grid = grid; }),
    flag: flag => change(() => { state.flag = flag; }),
    select: selection => change(() => { state.sprites.selection = selection; }),
    // A scroll changes nothing to draw.
    scroll: scroll => {
      state.sprites.scroll = scroll;
      save();
    },
  });
  const map = new MapTab(strings, shell.content, {
    zoom: zoom => change(() => { state.map.zoom = zoom; }),
    grid: grid => change(() => { state.map.grid = grid; }),
    flag: flag => change(() => { state.flag = flag; }),
    select: selection => change(() => { state.map.selection = selection; }),
    scroll: scroll => {
      state.map.scroll = scroll;
      save();
    },
  });
  const sfx = new SfxTab(strings, shell.content, {
    filter: filter => change(() => { state.sfx.filter = filter; }),
    select: n => change(() => { state.sfx.selection = n; }),
  });
  const music = new MusicTab(strings, { select: selection => change(() => { state.music.selection = selection; }) });
  const label = new LabelTab(strings, { zoom: state.label.zoom }, { zoom: zoom => change(() => { state.label.zoom = zoom; }) });
  // The tabs stay in the page while hidden, since an element taken out of the page loses its scroll position.
  const notice = element('p', 'notice');
  shell.content.append(notice, sprites.element, map.element, sfx.element, music.element, label.element);
  return { shell, notice, sprites, map, sfx, music, label };
}

// The notice of the shown tab when its section cannot be read, or else the drawing of the tab. A tab is shown before it
// draws, since a hidden element has no layout to scroll or to keep the middle of the map by.
function tabView(ui: Ui, { data, memory }: Shown, scroll: { selection: boolean; highlight: boolean }): string | (() => void) {
  const { graphics, sound } = data.analysis;
  switch (state.tab) {
    case 'sprites':
      if (data.notices.graphics !== undefined || !graphics) return data.notices.graphics ?? '';
      return () => {
        ui.sprites.element.hidden = false;
        ui.sprites.render({ memory, shared: data.shared, state: state.sprites, flag: state.flag, dpr: devicePixelRatio });
        if (scroll.selection) ui.sprites.scrollToSelected();
      };
    case 'map':
      if (data.notices.graphics !== undefined || !graphics) return data.notices.graphics ?? '';
      return () => {
        ui.map.element.hidden = false;
        ui.map.render({ memory, rows: graphics.mapRows, state: state.map, flag: state.flag, dpr: devicePixelRatio });
        if (scroll.highlight) ui.map.scrollToHighlight();
      };
    case 'sfx':
      if (data.notices.sound !== undefined || !sound) return data.notices.sound ?? '';
      return () => {
        ui.sfx.element.hidden = false;
        ui.sfx.render({ memory, sound, state: state.sfx, dpr: devicePixelRatio });
      };
    case 'music':
      if (data.notices.sound !== undefined || !sound) return data.notices.sound ?? '';
      return () => {
        ui.music.element.hidden = false;
        ui.music.render({ memory, sound, selected: state.music.selection });
        if (scroll.selection) ui.music.scrollToSelected();
      };
    case 'label':
      if (data.label.kind === 'unreadable') return data.notices.label ?? '';
      return () => {
        ui.label.element.hidden = false;
        ui.label.render({ label: data.label, zoom: state.label.zoom });
      };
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
  const scroll = { selection: scrollToSelection, highlight: scrollToHighlight };
  scrollToSelection = scrollToHighlight = false;
  const view = tabView(ui, shown, scroll);
  const notice = typeof view === 'string' ? view : undefined;
  if (notice !== undefined) {
    ui.notice.hidden = false;
    ui.notice.textContent = notice;
  }
  // A tab whose section cannot be read has nothing for its tools to act on.
  shell.tools.hidden = notice !== undefined;
  shell.showInfo(notice === undefined ? infoOf(shown) : undefined, infoEvents);
  const showsShared = notice === undefined && (state.tab === 'sprites' || state.tab === 'map');
  shell.showShared(showsShared ? shown.data.shared : undefined);
  // The header and the info line take their height first, so that a tab fits and scrolls in the room they leave.
  if (typeof view === 'function') view();
}

// A target can come before the first show, so open only sets the state, the tab and the selection or, for a link to the
// map, the highlight, and the next render scrolls to the selection or to the highlighted cells.
function open(target: InfoTarget | RevealTarget): void {
  change(() => {
    openTarget(state, target);
    scrollToSelection = true;
    scrollToHighlight = target.tab === 'map';
    if (shown) dropStaleSelections(state, shown.data.analysis, shown.data.shared);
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

// A window moved to a screen of another pixel density can keep its size in CSS pixels, which the ResizeObserver of a
// tab watches, so only this query sees the change.
function watchPixelRatio(): void {
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => {
    watchPixelRatio();
    render();
  }, { once: true });
}

watchPixelRatio();

// VS Code sets the colours of a new theme on the html element, and the canvases are drawn with them.
new MutationObserver(render).observe(document.documentElement, { attributes: true, attributeFilter: ['style'] });

window.addEventListener('message', (event: MessageEvent<HostMessage>) => {
  const message = event.data;
  switch (message.type) {
    case 'show': {
      ui ??= buildUi(message.strings);
      const { data, strings } = message;
      const memory = fromBase64(data.memory);
      shown = { data, memory, strings, counts: tabCounts(memory, data.analysis, data.shared) };
      change(() => dropStaleSelections(state, data.analysis, data.shared));
      break;
    }
    case 'notCart':
      if (ui) disposeUi(ui);
      ui = undefined;
      shown = undefined;
      toolsOf = undefined;
      document.body.replaceChildren(element('p', 'notice', message.message));
      break;
    case 'reveal':
      open(message.target);
      break;
  }
});

vscode.postMessage({ type: 'ready' });
