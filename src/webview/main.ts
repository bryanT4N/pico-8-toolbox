import type { HostMessage, Notice, RevealTarget, TabId, ViewData, ViewMessage, WebviewStrings } from '../view/protocol';
import type { Info, InfoTarget } from '../view/describe';
import { mapTile } from '../cart/memory';
import { describeCells, describeLabel, describeMusic, describeSfx, describeSprites, format } from '../view/describe';
import { dropStaleSelections, openTarget, parseViewState, TabCounts, tabCounts } from '../view/viewState';
import { fromBase64 } from './draw';
import { LabelTab } from './label';
import { MapTab } from './map';
import { MusicTab } from './music';
import { SfxTab } from './sfx';
import { createShell, InfoEvents, noticePanel, NoticeView, Shell } from './shell';
import { SpriteTab } from './sprites';

interface VsCodeApi {
  postMessage(message: ViewMessage): void;
  getState(): unknown;
  setState(state: unknown): void;
}

declare function acquireVsCodeApi(): VsCodeApi;

interface Ui {
  shell: Shell;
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
// A reveal or a link sets these for the next render, which scrolls to the selection it made or, for a link to the map,
// to the cells it highlights. A view built again keeps the scroll it saved.
let scrollToSelection = false;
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
  const music = new MusicTab(strings, shell.content, { select: selection => change(() => { state.music.selection = selection; }) });
  const label = new LabelTab(strings, shell.content, {
    zoom: zoom => change(() => { state.label.zoom = zoom; }),
    scroll: scroll => {
      state.label.scroll = scroll;
      save();
    },
    run: () => vscode.postMessage({ type: 'run' }),
  });
  // The tabs stay in the page while hidden, since an element taken out of the page loses its scroll position.
  shell.content.append(sprites.element, map.element, sfx.element, music.element, label.element);
  return { shell, sprites, map, sfx, music, label };
}

// The notice of a section that cannot be read; the button shows its line in the text of a .p8, which a .p8.png lacks.
function unreadable(title: string, notice: Notice | undefined, { data, strings }: Shown): NoticeView {
  const line = notice?.line;
  return {
    glyph: 'warning',
    title,
    text: notice?.text ?? '',
    button: line !== undefined && data.format === 'p8'
      ? { text: format(strings.goToLine, line), press: () => vscode.postMessage({ type: 'goToLine', line }) } : undefined,
  };
}

// The notice of the shown tab when its section cannot be read, or else the drawing of the tab. A tab is shown before it
// draws, since a hidden element has no layout to scroll or to keep the middle of the map by.
function tabView(ui: Ui, shown: Shown, scroll: { selection: boolean; highlight: boolean }): NoticeView | (() => void) {
  const { data, memory, strings } = shown;
  const { graphics, sound } = data.analysis;
  switch (state.tab) {
    case 'sprites':
      if (data.notices.graphics || !graphics) return unreadable(strings.graphicsUnreadable, data.notices.graphics, shown);
      return () => {
        ui.sprites.element.hidden = false;
        ui.sprites.render({ memory, shared: data.shared, state: state.sprites, flag: state.flag, dpr: devicePixelRatio });
        if (scroll.selection) ui.sprites.scrollToSelected();
      };
    case 'map':
      if (data.notices.graphics || !graphics) return unreadable(strings.graphicsUnreadable, data.notices.graphics, shown);
      return () => {
        ui.map.element.hidden = false;
        ui.map.render({ memory, rows: graphics.mapRows, state: state.map, flag: state.flag, dpr: devicePixelRatio });
        if (scroll.highlight) ui.map.scrollToHighlight();
      };
    case 'sfx':
      if (data.notices.sound || !sound) return unreadable(strings.soundUnreadable, data.notices.sound, shown);
      return () => {
        ui.sfx.element.hidden = false;
        ui.sfx.render({ memory, sound, state: state.sfx, dpr: devicePixelRatio });
      };
    case 'music':
      if (data.notices.sound || !sound) return unreadable(strings.soundUnreadable, data.notices.sound, shown);
      return () => {
        ui.music.element.hidden = false;
        ui.music.render({ memory, sound, state: state.music });
      };
    case 'label': {
      const label = data.label;
      if (label.kind === 'unreadable') return unreadable(strings.labelUnreadable, data.notices.label, shown);
      return () => {
        ui.label.element.hidden = false;
        ui.label.render({ label, state: state.label, dpr: devicePixelRatio });
      };
    }
  }
}

function infoOf({ data, memory, strings }: Shown): Info | undefined {
  const input = { memory, analysis: data.analysis, shared: data.shared, strings };
  switch (state.tab) {
    case 'sprites': return describeSprites(state.sprites.selection, input);
    case 'map': return describeCells(state.map.selection, state.map.highlight, input);
    case 'sfx': return describeSfx(state.sfx.selection, input);
    case 'music': return describeMusic(state.music.selection, input);
    // A label that cannot be read shows a notice, and a notice leaves the info bar empty.
    case 'label': return data.label.kind === 'unreadable' ? undefined : describeLabel(data.label.kind, strings);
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
  for (const pane of [ui.sprites.element, ui.map.element, ui.sfx.element, ui.music.element, ui.label.element]) pane.hidden = true;
  const scroll = { selection: scrollToSelection, highlight: scrollToHighlight };
  scrollToSelection = scrollToHighlight = false;
  const view = tabView(ui, shown, scroll);
  const notice = typeof view === 'function' ? undefined : view;
  shell.showNotice(notice);
  // A tab whose section cannot be read, and the Label tab of a cart without a label, have nothing for the tools to act on;
  // the tools keep their row, so that the content keeps its size.
  shell.tools.classList.toggle('idle', notice !== undefined || (state.tab === 'label' && shown.data.label.kind === 'none'));
  shell.showInfo(notice === undefined ? infoOf(shown) : undefined, infoEvents);
  const showsShared = notice === undefined && (state.tab === 'sprites' || state.tab === 'map');
  shell.showShared(showsShared ? { setting: shown.data.sharedSetting, fromCode: shown.data.sharedFromCode } : undefined);
  if (typeof view === 'function') view();
  fit();
}

// The tabs and the tools fit their rows, and a cut line of the info bar gets its words as its tooltip, after the tab has
// drawn and at each new width.
function fit(): void {
  if (!ui) return;
  const music = ui.music;
  ui.shell.fit(state.tab === 'music' ? () => music.fitSongs() : undefined);
}

window.addEventListener('resize', fit);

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

// A file that is not a cart, or cannot be read, has no tabs to show: its notice takes the whole view.
function showInstead(notice: NoticeView): void {
  if (ui) disposeUi(ui);
  ui = undefined;
  shown = undefined;
  toolsOf = undefined;
  document.body.replaceChildren(noticePanel(notice));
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
    case 'notCart': {
      const { strings } = message;
      showInstead({
        glyph: 'fileX',
        title: strings.notCartTitle,
        text: message.message,
        button: message.format === 'p8' ? { text: strings.openAsText, secondary: true, press: () => vscode.postMessage({ type: 'openAsText' }) } : undefined,
      });
      break;
    }
    case 'readError':
      showInstead({ glyph: 'warning', title: message.strings.readErrorTitle, text: message.message });
      break;
    case 'reveal':
      open(message.target);
      break;
  }
});

vscode.postMessage({ type: 'ready' });
