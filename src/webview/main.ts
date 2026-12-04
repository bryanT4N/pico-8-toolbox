import type { Clip, HostMessage, Notice, OperationResult, RevealTarget, SoundTarget, TabId, ViewData, ViewMessage, WebviewStrings } from '../view/protocol';
import type { Info, InfoTarget } from '../view/describe';
import { mapTile } from '../cart/memory';
import { songIndexOf } from '../analysis/music';
import { describeCells, describeLabel, describeMusic, describeSfxSet, describeSprites, format } from '../view/describe';
import { ARROW_STEPS, clickSfx, dropStaleSelections, openTarget, parseViewState, selectedSfx, selectSfx, TabCounts, tabCounts } from '../view/viewState';
import { MAC, primaryKey } from './dom';
import { fromBase64 } from './draw';
import { LabelTab } from './label';
import { MapTab } from './map';
import { ActionMenu, MenuAction } from './menu';
import { MusicTab, selectedSongs } from './music';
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
  menu: ActionMenu;
  sprites: SpriteTab;
  map: MapTab;
  sfx: SfxTab;
  music: MusicTab;
  label: LabelTab;
}

// version is that of the cart's document that the data was read from, which every message that writes names.
interface Shown { data: ViewData; memory: Uint8Array; strings: WebviewStrings; counts: TabCounts; version: number }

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
// The result of the last operation, shown on its tab until it is dismissed, and whether it is that of a copy, which the
// id of the clipboard names; what a paste would place; and the operation that Undo would undo (design 6.2, 7.6).
let result: OperationResult | undefined;
let resultIsCopy = false;
let clipboard: Clip | null = null;
let undoable: number | null = null;

function change(update: () => void): void {
  update();
  save();
  render();
}

function save(): void {
  vscode.setState(state);
}

// A selection, a click on a tile, Escape and the next operation close the result (design 7.6).
function dismiss(): void {
  result = undefined;
  resultIsCopy = false;
}

function operate(message: ViewMessage): void {
  change(dismiss);
  vscode.postMessage(message);
}

// The sound tab shown, where its section can be read; the other tabs, and one that shows a notice, take no sound keys.
function soundTab(): 'sfx' | 'music' | undefined {
  if (!shown || (state.tab !== 'sfx' && state.tab !== 'music')) return undefined;
  return shown.data.notices.sound || !shown.data.analysis.sound ? undefined : state.tab;
}

// What the operations of the shown sound tab act on: the selected sfx, in order, or the selected song, songs or pattern.
function soundTarget(): SoundTarget | undefined {
  if (state.tab === 'sfx') {
    const sfx = selectedSfx(state.sfx);
    return sfx.length > 0 ? { tab: 'sfx', sfx } : undefined;
  }
  if (state.tab === 'music' && state.music.selection) return { tab: 'music', selection: state.music.selection };
  return undefined;
}

// The song of a selection of one song, or of a pattern in a song; -1 for none, and for several songs.
function selectedSong(): number {
  const selection = state.music.selection, songs = shown?.data.analysis.sound?.songs ?? [];
  if (selection === undefined || selection.kind === 'songs') return -1;
  return selection.kind === 'song' ? selection.song : songIndexOf(songs, selection.pattern);
}

// What a copy takes: the selected sfx, or on Music songs, a pattern standing for its song; a pattern of no song has
// nothing to copy (design 2.3).
function copyTarget(target: SoundTarget | undefined): SoundTarget | undefined {
  if (target?.tab !== 'music') return target;
  return target.selection.kind === 'songs' || selectedSong() >= 0 ? target : undefined;
}

// What the clipboard holds, in the words of the menu's Paste: one song by its first pattern, one sfx or a run by number,
// and several songs or scattered sfx by count.
function clipWords(clip: Clip, strings: WebviewStrings): string {
  if (clip.kind === 'songs') return clip.songs.length === 1 ? format(strings.songAt, clip.songs[0]) : format(strings.songCount, clip.songs.length);
  const first = clip.sfx[0], last = clip.sfx[clip.sfx.length - 1];
  if (clip.sfx.length === 1) return format(strings.sfx, first);
  return last - first + 1 === clip.sfx.length ? format(strings.sfxRange, first, last) : format(strings.sfxCount, clip.sfx.length);
}

// The keys of the menu's items, as the menu writes them (design 7.4). On macOS ⌘⌫ deletes, as in VS Code's lists, and so
// does the Delete key, which a laptop gives as fn+Delete.
type Shortcut = 'copy' | 'paste' | 'replace' | 'delete' | 'earlier' | 'later';
const SHORTCUT_LABELS: Record<Shortcut, string> = MAC
  ? { copy: '⌘C', paste: '⌘V', replace: '⇧⌘V', delete: '⌘⌫', earlier: '⌥←', later: '⌥→' }
  : { copy: 'Ctrl+C', paste: 'Ctrl+V', replace: 'Ctrl+Shift+V', delete: 'Delete', earlier: 'Alt+←', later: 'Alt+→' };

// The shortcut of a key with exactly its modifiers.
function shortcutOf(event: KeyboardEvent): Shortcut | undefined {
  if (MAC ? event.ctrlKey : event.metaKey) return undefined;
  if (primaryKey(event)) {
    const key = event.key.toLowerCase();
    if (event.altKey) return undefined;
    if (key === 'c' && !event.shiftKey) return 'copy';
    if (MAC && event.key === 'Backspace' && !event.shiftKey) return 'delete';
    return key === 'v' ? (event.shiftKey ? 'replace' : 'paste') : undefined;
  }
  if (event.shiftKey) return undefined;
  if (!event.altKey) return event.key === 'Delete' ? 'delete' : undefined;
  return event.key === 'ArrowLeft' ? 'earlier' : event.key === 'ArrowRight' ? 'later' : undefined;
}

interface SoundAction extends MenuAction { shortcut?: Shortcut; writes: boolean }

// The menu of a sound tab, in the groups of design 7.3, for the selection, or for none while the clipboard holds
// something to paste. An item that cannot apply now is grey. A .p8.png, which cannot be written, has only Copy and Copy
// to Another Cart…. Either tab pastes songs or sfx, and Paste names what it would place. Paste and Replace needs a
// selection to replace, and several songs are not one song that a copy could replace; the host says why a selection of
// another kind than the copy cannot be replaced.
function soundActions(target: SoundTarget | undefined, strings: WebviewStrings, png: boolean): SoundAction[][] {
  const tab = state.tab === 'music' ? 'music' : 'sfx', version = shown?.version ?? 0;
  const post = (message: ViewMessage) => () => operate(message);
  const action = (label: string, enabled: boolean, run: () => void, shortcut?: Shortcut, writes = false): SoundAction =>
    ({ label, keys: shortcut && SHORTCUT_LABELS[shortcut], enabled, run, shortcut, writes });
  const copied = copyTarget(target);
  const several = target?.tab === 'music' && target.selection.kind === 'songs';
  const copying = [
    action(strings.copy, copied !== undefined, () => { if (copied) operate({ type: 'copySound', target: copied }); }, 'copy'),
    action(clipboard ? format(strings.pasteWhat, clipWords(clipboard, strings), clipboard.file) : strings.paste, clipboard !== null,
      post({ type: 'paste', tab, at: target, replace: false, version }), 'paste', true),
    action(strings.pasteReplace, clipboard !== null && target !== undefined && !several, post({ type: 'paste', tab, at: target, replace: true, version }), 'replace', true),
    action(strings.copyToCart, copied !== undefined, () => { if (copied) operate({ type: 'copyToCart', target: copied }); }),
  ];
  let groups: SoundAction[][];
  if (tab === 'sfx') {
    const sfx = target?.tab === 'sfx' ? target.sfx : [];
    groups = [copying, [action(strings.clear, sfx.length > 0, post({ type: 'clearSfx', sfx, version }), 'delete', true)]];
  } else {
    const song = selectedSong(), songs = shown?.data.analysis.sound?.songs.length ?? 0;
    groups = [
      copying,
      [
        action(strings.moveEarlier, song > 0, post({ type: 'swapSong', song, with: 'earlier', version }), 'earlier', true),
        action(strings.moveLater, song >= 0 && song < songs - 1, post({ type: 'swapSong', song, with: 'later', version }), 'later', true),
      ],
      [action(strings.deleteSong, song >= 0, post({ type: 'deleteSong', song, version }), 'delete', true)],
    ];
  }
  return groups.map(group => group.filter(item => !png || !item.writes)).filter(group => group.length > 0);
}

// Alt with an arrow moves one sfx or a run by a place, or by a row of the grid, as one run starting at to. Scattered sfx
// have no step, and a step that would leave 0–63 does nothing (design 4.1, Call 16).
function sfxMove(event: KeyboardEvent, columns: number, version: number): ViewMessage | undefined {
  const step = ARROW_STEPS[event.key];
  if (!step || !event.altKey || event.shiftKey || event.ctrlKey || event.metaKey || state.sfx.picked) return undefined;
  const sfx = selectedSfx(state.sfx);
  if (sfx.length === 0) return undefined;
  const to = sfx[0] + step.x + step.y * columns;
  return to >= 0 && to + sfx.length <= 64 ? { type: 'moveSfx', sfx, to, version } : undefined;
}

// The More button shows on a sound tab while something is selected or a result shows, or while the clipboard holds
// something to paste into a cart that can be written (design 7.1).
function moreShown(): boolean {
  if (!shown || soundTab() === undefined) return false;
  return soundTarget() !== undefined || result?.tab === state.tab || (clipboard !== null && shown.data.format === 'p8');
}

function openMenu(at: HTMLButtonElement | { x: number; y: number }): void {
  if (!ui || !shown || !moreShown()) return;
  if (ui.menu.open && at instanceof HTMLElement) {
    ui.menu.close();
    return;
  }
  ui.menu.show(soundActions(soundTarget(), shown.strings, shown.data.format === 'p8png'), at, at instanceof HTMLElement ? at : ui.shell.content);
}

// A menu of the view that is open takes the keys: the menu of a sound tab, the status item's, or that of +N.
const menuOpen = () => document.querySelector('.menu:not([hidden])') !== null;

function buildUi(strings: WebviewStrings): Ui {
  const shell = createShell(strings, {
    tab: tab => change(() => { state.tab = tab; }),
    shared: shared => vscode.postMessage({ type: 'setShared', shared }),
    more: openMenu,
  });
  const menu = new ActionMenu(strings.moreActions);
  document.body.append(menu.element);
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
    select: (n, how) => change(() => {
      dismiss();
      clickSfx(state.sfx, n, how);
    }),
    menu: openMenu,
  });
  const music = new MusicTab(strings, shell.content, {
    select: selection => change(() => {
      dismiss();
      state.music.selection = selection;
    }),
    // A selected pattern stands for its song when Ctrl+click adds another, and taking out all but one song leaves it.
    toggle: song => change(() => {
      dismiss();
      const selection = state.music.selection, songs = shown?.data.analysis.sound?.songs ?? [];
      const chosen = new Set(selection?.kind === 'pattern' ? [songIndexOf(songs, selection.pattern)].filter(k => k >= 0) : selectedSongs(selection));
      if (chosen.has(song)) chosen.delete(song);
      else chosen.add(song);
      const list = [...chosen].sort((a, b) => a - b);
      state.music.selection = list.length === 0 ? undefined : list.length === 1 ? { kind: 'song', song: list[0] } : { kind: 'songs', songs: list };
    }),
    menu: openMenu,
  });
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
  return { shell, menu, sprites, map, sfx, music, label };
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
  if (result && result.tab === state.tab) return { kind: 'result', result };
  switch (state.tab) {
    case 'sprites': return describeSprites(state.sprites.selection, input);
    case 'map': return describeCells(state.map.selection, state.map.highlight, input);
    case 'sfx': return describeSfxSet(selectedSfx(state.sfx), input);
    case 'music': return describeMusic(state.music.selection, input);
    // A label that cannot be read shows a notice, and a notice leaves the info bar empty.
    case 'label': return data.label.kind === 'unreadable' ? undefined : describeLabel(data.label.kind, strings);
  }
}

function render(): void {
  if (!ui || !shown) return;
  const { shell } = ui;
  shell.setTabs(state.tab, shown.counts);
  // Putting the same tools back would take the focus from the one in use. A new tab closes the menu of the last.
  if (toolsOf !== state.tab) {
    ui.menu.close();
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
  // Undo shows with a result that can be undone, grey once the host no longer offers to undo its operation.
  const shownResult = result?.tab === state.tab ? result : undefined;
  shell.showButtons(moreShown() ? { undo: shownResult?.undo ? { id: shownResult.id, enabled: shownResult.id === undoable } : undefined } : undefined);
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

window.addEventListener('resize', () => {
  ui?.menu.close();
  fit();
});

// A target can come before the first show, so open only sets the state, the tab and the selection or, for a link to the
// map, the highlight, and the next render scrolls to the selection or to the highlighted cells.
function open(target: InfoTarget | RevealTarget): void {
  change(() => {
    dismiss();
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
  places: id => vscode.postMessage({ type: 'showPlaces', id }),
  undo: id => operate({ type: 'undo', id, version: shown?.version ?? 0 }),
  fix: id => operate({ type: 'fix', id, version: shown?.version ?? 0 }),
  install: () => vscode.postMessage({ type: 'installLs' }),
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
      selectSfx(state.sfx, []);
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

// Escape closes a result, or else clears the selection. On a sound tab the keys of the menu's items act from wherever
// the focus is in the view while no menu is open (design 7.4, Call 31), as their items would: a key whose item is grey
// does nothing. Ctrl+V pastes with nothing selected too, where design 2.4 puts what the clipboard holds. Ctrl+C with
// text selected in the page leaves the browser to copy the text. A key held down acts once, as its item does for one
// pick, rather than making edit after edit while it is held. A message names the selection as the view has it, which
// follows a move only once the host's result comes, and the version of the cart it showed, so that the host ignores a
// second move sent before the view shows the first.
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || !ui || !shown) return;
  if (event.key === 'Escape') {
    change(() => (result?.tab === state.tab ? dismiss() : clearSelection(state.tab)));
    return;
  }
  const tab = soundTab();
  if (tab === undefined || menuOpen()) return;
  const png = shown.data.format === 'p8png';
  const moved = tab === 'sfx' && !png ? sfxMove(event, ui.sfx.columns, shown.version) : undefined;
  const shortcut = moved ? undefined : shortcutOf(event);
  if (shortcut === 'copy' && getSelection()?.isCollapsed === false) return;
  const action = shortcut && soundActions(soundTarget(), shown.strings, png).flat().find(item => item.shortcut === shortcut);
  if (!moved && !action?.enabled) return;
  event.preventDefault();
  if (event.repeat) return;
  if (moved) operate(moved);
  else action?.run();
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
      shown = { data, memory, strings, counts: tabCounts(memory, data.analysis, data.shared), version: message.version };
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
    // The view shows the tab of the result, and the selection follows what the operation moved or placed, so that a song
    // pasted on the SFX tab shows on Music; null selects nothing, as after Delete Song, and none keeps the selection
    // (design 7.6, Call 27).
    case 'result':
      change(() => {
        result = message.result;
        resultIsCopy = clipboard?.id === result.id;
        state.tab = result.tab;
        const select = result.select;
        if (select === null) clearSelection(result.tab);
        else if (select?.tab === 'sfx') selectSfx(state.sfx, select.sfx);
        else if (select?.tab === 'music') state.music.selection = select.selection;
      });
      break;
    // The clipboard names the copy it holds by the id of its result. Once it holds another copy, made here or in another
    // view, or nothing, the result of the copy no longer says what a paste would place, and closes (design 7.6).
    case 'clipboard':
      clipboard = message.holds;
      if (result && clipboard?.id === result.id) resultIsCopy = true;
      else if (resultIsCopy) dismiss();
      render();
      break;
    case 'undoable':
      undoable = message.id;
      render();
      break;
  }
});

vscode.postMessage({ type: 'ready' });
