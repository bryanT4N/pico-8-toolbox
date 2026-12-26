import type {
  ArtTarget, Clip, HostMessage, Notice, OperationResult, Playback, Rect, RevealTarget, ResultTab, SharedSettingShown, SheetPanel, SoundTarget,
  TabId, TextFontShown, TextShown, ViewData, ViewMessage, WebviewStrings,
} from '../view/protocol';
import type { FitOptions, Fitted, Mapping, Matching, Pixels } from '../art/fit';
import type { Info, InfoTarget } from '../view/describe';
import type { ImageSelection } from '../view/imageSelect';
import type { Playable } from '../sound/playable';
import { fitPixels, stripEntries } from '../art/fit';
import { blockOf, detectScale, mostScale, sourcePicture } from '../art/picture';
import { mapTile } from '../cart/memory';
import { commonUse, mapRowRunsOf, PART_COUNT, spriteRunsOf } from '../cart/parts';
import { songIndexOf } from '../analysis/music';
import { holdsSfx } from '../sound/moves';
import { playable, sameTarget } from '../sound/playable';
import {
  describeCells, describeColour, describeImage, describeLabel, describeMusic, describeSfxSet, describeSprites, describeText, fontCode, format, runText,
  sfxTitle,
} from '../view/describe';
import { holdsSelection } from '../view/imageSelect';
import {
  ARROW_STEPS, blockInRun, clearShown, clickSfx, cornersRect, defaultViewState, dropPassedHighlight, dropStaleSelections, highlightsOnly, holdsSprites,
  mapRun, moveSelection, openTarget, operand, parseViewState, rectCorners, selectedSfx, selectSfx, settingScope, ShownOperation, shownSelection, ShownThere,
  spriteRect, spriteRun, TabCounts, tabCounts, toggleSong,
} from '../view/viewState';
import { decodeImage } from './decode';
import { MAC, primaryKey, px } from './dom';
import { fromBase64, toBase64 } from './draw';
import type { Picture } from './imagePanel';
import { pictureStrip } from './imagePanel';
import { LabelTab } from './label';
import { MapTab } from './map';
import { ActionMenu, MenuAction } from './menu';
import { MusicTab } from './music';
import { SfxTab } from './sfx';
import { createShell, InfoEvents, Line1Buttons, noticePanel, NoticeView, Shell } from './shell';
import { SpriteTab } from './sprites';
import { TextTab } from './text';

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
  text: TextTab;
}

// version is that of the cart's document that the data was read from, which every message that writes names but undo.
// mapping is the method of Colour Mapping with the entries set by hand in the cart (m6 brief 9). memory and the analysis
// of the sound stay from show to show while those of the cart are the same, so nothing in the view writes into them.
interface Shown { data: ViewData; memory: Uint8Array; strings: WebviewStrings; counts: TabCounts; version: number; mapping: Mapping }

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
// A region of the map that the next render brings into view, as after a paste of map cells (m4 design 7.7) or a link to
// a region.
let regionToShow: Rect | undefined;
// The result of the last operation, shown on its tab until it is dismissed, and whether it is that of a copy, which the
// id of the clipboard names; what a paste would place; and the operation that Undo would undo (design 6.2, 7.6).
let result: OperationResult | undefined;
let resultIsCopy = false;
let clipboard: Clip | null = null;
let undoable: number | null = null;
// The selection of a result names what the operation placed, as songs and patterns of the cart at the version that the
// result names, which comes with the show of that version or a later one; until then the view keeps showing the cart
// before the edit with its selection. A selection made in the view in the meantime takes its place; a cell of the
// palette and a selection in the image, which no result selects, and Escape, which clears what the view shows now, do
// not (m5 palette Call 12, m5 image Call 10).
let pending: { tab: ResultTab; select: SoundTarget | ArtTarget | null; version: number } | undefined;
// What takes the focus when the options of the shared memory, which the menu opens, close.
let menuBack: HTMLElement | undefined;
// The parts that the options of the shared memory act on, worked out when the menu of Sprites or Map opens and kept until
// the options close, whatever the selection does meanwhile (m5 Call 11).
let sharedScope: number[] = Array.from({ length: PART_COUNT }, (_, part) => part);
// What this view starts or plays, which only the host tells: a view never sets it when it asks to play or stop, so the
// button shows what the host has made of the last request (Call 10).
let playback: Playback = { state: 'stopped' };
// Whether the Sprites tab shows the sheet, as its room event last said: where the panels leave the sheet no room, its
// tools have nothing to act on (m5 palette Call 11).
let sheetShows = true;
// The panels under the sheet whose bodies show, as the bodies event of the Sprites tab last said, none before the first:
// only the tab's layout knows them, since they go by the height of the pane, and the toggles and what the info bar shows
// go by them (m5 image Calls 6 and 10).
let bodies: readonly SheetPanel[] = [];
// The image last chosen in the view once it is decoded, which the view keeps in memory and saves nothing of, and the
// count of the image messages: every message is decoded, and the count drops the result of a decode that a later
// message overtook (m5 image Calls 1 and 3).
let picture: Picture | undefined;
let images = 0;
// The selection in the image fitted to the current palette, kept for the source picture, the selection, the entries of
// the picture's strip colours and the transparent colours it was worked out from, so that it is worked out again only
// when one of them changes (m5 image Calls 5 and 11, import fixes brief 1, m6 Calls 10 and 12).
let selectionFit: { source: Pixels; key: string; fitted: Fitted } | undefined;

// What is there for the info bar to show beside the sprites: a cell while the body of Palette shows, and the image
// while a picture is decoded and its body shows (m5 image Call 10).
const there = (): ShownThere => ({ palette: bodies.includes('palette'), image: picture !== undefined && bodies.includes('image') });

function change(update: () => void): void {
  update();
  save();
  render();
}

function save(): void {
  vscode.setState(state);
}

// A selection, a click on a tile, Escape and the next operation close the result (design 7.6), and a show of other uses
// closes a refusal (m5 Call 10).
function dismiss(): void {
  result = undefined;
  resultIsCopy = false;
}

// The message goes first, so that nothing the render meets keeps it from the host.
function operate(message: ViewMessage): void {
  vscode.postMessage(message);
  change(dismiss);
}

// A selection made in the view takes the place of the one a result left pending.
function select(update: () => void): void {
  change(() => {
    dismiss();
    pending = undefined;
    update();
  });
}

// A selection of sprites scrolls into view, and one of map cells comes to the middle of the map, or its top left where it
// is larger than the view. A block of sprites is selected in its run of rows, as every selection is (m5 Call 12), and is
// the latest selection of its tab (m5 palette Call 12).
function applySelect(tab: ResultTab, target: SoundTarget | ArtTarget | null): void {
  if (target === null) clearSelection(tab);
  else if (target.tab === 'sfx') selectSfx(state.sfx, target.sfx);
  else if (target.tab === 'music') state.music.selection = target.selection;
  else if (target.tab === 'sprites') {
    state.sprites.selection = shown ? blockInRun(target.rect, shown.data.uses) : target.rect;
    state.sprites.latest = 'sprites';
    scrollToSelection = true;
  } else {
    state.map.selection = target.rect;
    if (shown) dropPassedHighlight(state.map, shown.memory);
    regionToShow = target.rect;
  }
}

// The Sprites or Map tab shown, where the sprites and the map can be read.
function artTab(): 'sprites' | 'map' | undefined {
  if (!shown || (state.tab !== 'sprites' && state.tab !== 'map')) return undefined;
  return shown.data.notices.graphics || !shown.data.analysis.graphics ? undefined : state.tab;
}

// What the operations of the shown Sprites or Map tab act on: the selected block of sprites or region of the map.
function artTarget(): ArtTarget | undefined {
  if (state.tab === 'sprites' && state.sprites.selection) return { tab: 'sprites', rect: state.sprites.selection };
  if (state.tab === 'map' && state.map.selection) return { tab: 'map', rect: state.map.selection };
  return undefined;
}

// The sound tab shown, where its section can be read; the other tabs, and one that shows a notice, take no sound keys.
function soundTab(): 'sfx' | 'music' | undefined {
  if (!shown || (state.tab !== 'sfx' && state.tab !== 'music')) return undefined;
  return shown.data.notices.sound || !shown.data.analysis.sound ? undefined : state.tab;
}

// The text of the cart where the Text page shows, and the font selected there (m7 Call 12).
function textPage(): TextShown | undefined {
  return state.tab === 'text' ? shown?.data.text : undefined;
}

function selectedFont(): TextFontShown | undefined {
  return textPage()?.fonts.find(font => font.code === state.text.font);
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

// The song of a selection of one song, or of a pattern in a song; -1 for none, for several songs and for a song past
// those shown.
function selectedSong(): number {
  const selection = state.music.selection, songs = shown?.data.analysis.sound?.songs ?? [];
  if (selection === undefined || selection.kind === 'songs') return -1;
  return selection.kind === 'song' ? (selection.song < songs.length ? selection.song : -1) : songIndexOf(songs, selection.pattern);
}

// What a copy takes: the selected sfx, or on Music songs, a pattern standing for its song; a pattern of no song has
// nothing to copy (design 2.3).
function copyTarget(target: SoundTarget | undefined): SoundTarget | undefined {
  if (target?.tab !== 'music') return target;
  return target.selection.kind === 'songs' || selectedSong() >= 0 ? target : undefined;
}

// What Play would play for the selection, or why it plays nothing; undefined with nothing selected (Calls 8, 9).
function selectionPlayable(): Playable | undefined {
  const target = soundTarget(), sound = shown?.data.analysis.sound;
  return target && shown && sound ? playable(shown.memory, sound, target) : undefined;
}

// Asks the host to play the selection, where it has anything to play, with the version of the show that the selection
// was counted on (Calls 8, 9, 11). The view changes nothing until the host answers with playback.
function play(): void {
  const target = soundTarget();
  if (target && shown && selectionPlayable()?.kind === 'items') vscode.postMessage({ type: 'play', target, version: shown.version });
}

function stop(): void {
  vscode.postMessage({ type: 'stop' });
}

// Space and the menu's first item stop when the selection is what this view starts or plays, or when nothing is
// selected while it does; otherwise they play the selection (Call 10).
function stopsNow(): boolean {
  if (playback.state === 'stopped') return false;
  const target = soundTarget();
  return target === undefined || sameTarget(target, playback.target);
}

// While this view starts or plays, the Play button stops whatever the selection, so that it does what it shows (Call 10).
function pressPlay(): void {
  if (playback.state === 'stopped') play();
  else stop();
}

// The Play button shows the spinner while this view starts, the stop icon while it plays, and the play icon otherwise.
// It is grey where the selection has nothing to play, with the reason as its tooltip, and where nothing is selected, as
// when the buttons show for a paste (Calls 9, 10).
function playButton(strings: WebviewStrings): Line1Buttons['play'] {
  if (playback.state === 'starting') return { shows: 'starting', enabled: true, title: strings.starting };
  if (playback.state === 'playing') return { shows: 'stop', enabled: true, title: strings.stop };
  const what = selectionPlayable();
  return { shows: 'play', enabled: what?.kind === 'items', title: what?.kind === 'nothing' ? nothingToPlay(what, strings) : strings.play };
}

// Why a selection plays nothing. A song that the cart does not have gives no reason: the view drops it from the
// selection when a show leaves it out.
function nothingToPlay(nothing: Extract<Playable, { kind: 'nothing' }>, strings: WebviewStrings): string {
  switch (nothing.why) {
    case 'emptySfx': return nothing.sfx.length === 1 ? format(strings.playEmptySfx, nothing.sfx[0]) : strings.playEmptySfxMany;
    case 'allOff': return format(strings.playAllOff, nothing.pattern);
    case 'none': return strings.play;
  }
}

// What the clipboard holds, in the words of the menu's Paste: one song by its first pattern, one sfx or a run by number,
// several songs or scattered sfx by count, one sprite by number, several by count, map cells by their size, and a copy
// from an image by the count of its sprites, which have no numbers (m5 image Call 12).
function clipWords(clip: Clip, strings: WebviewStrings): string {
  switch (clip.kind) {
    case 'songs': return clip.songs.length === 1 ? format(strings.songAt, clip.songs[0]) : format(strings.songCount, clip.songs.length);
    case 'sfx': return sfxTitle(clip.sfx, strings);
    case 'sprites': return clip.sprites.length === 1 ? format(strings.cellSprite, clip.sprites[0]) : format(strings.spritesCount, clip.sprites.length);
    case 'map': return format(strings.mapCellsClip, clip.w, clip.h);
    case 'image': return clip.sprites === 1 ? strings.oneSprite : format(strings.spritesCount, clip.sprites);
  }
}

// The keys of the menu's items, as the menu writes them (design 7.4). On macOS ⌘⌫ deletes, as in VS Code's lists, and so
// does the Delete key, which a laptop gives as fn+Delete.
type Shortcut = 'copy' | 'paste' | 'replace' | 'selectAll' | 'delete' | 'earlier' | 'later';
const SHORTCUT_LABELS: Record<Shortcut, string> = MAC
  ? { copy: '⌘C', paste: '⌘V', replace: '⇧⌘V', selectAll: '⌘A', delete: '⌘⌫', earlier: '⌥←', later: '⌥→' }
  : { copy: 'Ctrl+C', paste: 'Ctrl+V', replace: 'Ctrl+Shift+V', selectAll: 'Ctrl+A', delete: 'Delete', earlier: 'Alt+←', later: 'Alt+→' };

// The shortcut of a key with exactly its modifiers.
function shortcutOf(event: KeyboardEvent): Shortcut | undefined {
  if (MAC ? event.ctrlKey : event.metaKey) return undefined;
  if (primaryKey(event)) {
    const key = event.key.toLowerCase();
    if (event.altKey) return undefined;
    if (key === 'c' && !event.shiftKey) return 'copy';
    if (key === 'a' && !event.shiftKey) return 'selectAll';
    if (MAC && event.key === 'Backspace' && !event.shiftKey) return 'delete';
    return key === 'v' ? (event.shiftKey ? 'replace' : 'paste') : undefined;
  }
  if (event.shiftKey) return undefined;
  if (!event.altKey) return event.key === 'Delete' ? 'delete' : undefined;
  return event.key === 'ArrowLeft' ? 'earlier' : event.key === 'ArrowRight' ? 'later' : undefined;
}

// An item of the menu of a tab, with the shortcut that does the same and whether it writes the cart, which a .p8.png
// cannot.
interface TabAction extends MenuAction { shortcut?: Shortcut; writes: boolean }

// The keys the menu shows for an item are those of its shortcut.
function menuItem(label: string, enabled: boolean, run: () => void, shortcut?: Shortcut, writes = false): TabAction {
  return { label, keys: shortcut && SHORTCUT_LABELS[shortcut], enabled, run, shortcut, writes };
}

// The run of an item that sends the host this message.
function posting(message: ViewMessage): () => void {
  return () => operate(message);
}

// The block of a selection in the image, as a copy and a drop name it: the image's id, the selection's place and size,
// its pixels of the source picture, 8 a square, in base64, as the source picture has them (m5 image Calls 12 and 14),
// and the strip of the whole source picture, through which the host maps the block as the view shows it (m6 Call 11).
function imageBlock({ id, source }: Picture, { x, y, w, h }: ImageSelection): Omit<Extract<ViewMessage, { type: 'copyImage' }>, 'type'> {
  return { id, x, y, w, h, pixels: toBase64(blockOf(source, x, y, 8 * w, 8 * h).data), strip: pictureStrip(source) };
}

// The run of Copy where operand gives the image for it, which nothing else decides: it posts the selection as it was
// when the run was made, with the pixels read when it runs; undefined where the info bar shows something else, or the
// image with nothing selected in it (m5 image Calls 10 and 12).
function imageCopy(): (() => void) | undefined {
  const shown = picture, selection = state.image.selection;
  if (operand(state, there(), 'copy') !== 'image' || !shown || !selection) return undefined;
  return () => operate({ type: 'copyImage', ...imageBlock(shown, selection) });
}

// The key of an item of a tab's menu acts where its item would. That of Paste and Replace acts also where its item is
// grey for want of a selection that the copy could replace, whenever the clipboard holds a copy: the host then says on
// which tab to select first (design 2.8, last item). A .p8.png has no such item.
function keyActs(action: TabAction): boolean {
  return action.enabled || (action.shortcut === 'replace' && clipboard !== null);
}

// The menu of a sound tab, in the groups of design 7.3, for the selection, or for none while the clipboard holds
// something to paste or this view starts or plays. An item that cannot apply now is grey. The first, alone in its
// group, plays or stops as Space does, and reads Stop where Space would stop when the menu opens; it keeps what it reads
// and does it while the menu stays open, so that a Stop picked after the sound ended posts a stop that does nothing
// (Call 10). Its key reads Space on every platform. A .p8.png, which cannot be written, has only Play, Copy and Copy to
// Another Cart…. Either tab pastes songs or sfx, and Paste names what it would place. Paste and Replace is grey without a
// selection to replace, and with several songs, which are not one song that a copy could replace. Its key acts there all
// the same, so that the host says where to select first, as it says why a selection of another kind than the copy cannot
// be replaced (keyActs).
function soundActions(target: SoundTarget | undefined, strings: WebviewStrings, png: boolean): TabAction[][] {
  const tab = state.tab === 'music' ? 'music' : 'sfx', version = shown?.version ?? 0;
  const stops = stopsNow();
  const playOrStop: TabAction[] = [
    { label: stops ? strings.stop : strings.play, keys: 'Space', enabled: stops || selectionPlayable()?.kind === 'items', run: stops ? stop : play, writes: false },
  ];
  const copied = copyTarget(target);
  const several = target?.tab === 'music' && target.selection.kind === 'songs';
  const copying = [
    menuItem(strings.copy, copied !== undefined, () => { if (copied) operate({ type: 'copySound', target: copied }); }, 'copy'),
    menuItem(clipboard ? format(strings.pasteWhat, clipWords(clipboard, strings), clipboard.file) : strings.paste, clipboard !== null,
      posting({ type: 'paste', tab, at: target, replace: false, version }), 'paste', true),
    menuItem(strings.pasteReplace, clipboard !== null && target !== undefined && !several, posting({ type: 'paste', tab, at: target, replace: true, version }), 'replace', true),
    menuItem(strings.copyToCart, copied !== undefined, () => { if (copied) operate({ type: 'copyToCart', target: copied }); }),
  ];
  let groups: TabAction[][];
  if (tab === 'sfx') {
    const sfx = target?.tab === 'sfx' ? target.sfx : [];
    groups = [playOrStop, copying, [menuItem(strings.clear, sfx.length > 0, posting({ type: 'clearSfx', sfx, version }), 'delete', true)]];
  } else {
    const song = selectedSong(), songs = shown?.data.analysis.sound?.songs.length ?? 0;
    groups = [
      playOrStop,
      copying,
      [
        menuItem(strings.moveEarlier, song > 0, posting({ type: 'swapSong', song, with: 'earlier', version }), 'earlier', true),
        menuItem(strings.moveLater, song >= 0 && song < songs - 1, posting({ type: 'swapSong', song, with: 'later', version }), 'later', true),
      ],
      [menuItem(strings.deleteSong, song >= 0, posting({ type: 'deleteSong', song, version }), 'delete', true)],
    ];
  }
  return groups.map(group => group.filter(item => !png || !item.writes)).filter(group => group.length > 0);
}

// The words of the shared-memory setting in the menu of Sprites and Map: the name of the use that the parts of the
// options have in common, or Set by Row where their uses differ (m5 Call 11).
function sharedWords(strings: WebviewStrings): string {
  if (!shown) return '';
  switch (commonUse(shown.data.uses, sharedScope)) {
    case 'sprites': return strings.sharedSpritesItem;
    case 'map': return strings.sharedMapItem;
    case 'other': return strings.sharedOtherItem;
    case undefined: return strings.sharedByRow;
  }
}

// What the options of the shared memory show: the use that their parts have in common, checked, and the title that
// names the sprites and the map rows of those parts (m5 Call 11). They show the uses that the host sent last, so that a
// show of other uses while they are open checks what the host stored (m5 Call 10).
function sharedShown({ data, strings }: Shown): SharedSettingShown {
  const runs = (found: [number, number][]) => found.map(runText).join(strings.listSeparator);
  return {
    use: commonUse(data.uses, sharedScope),
    title: format(strings.sharedMenuTitle, runs(spriteRunsOf(sharedScope)), runs(mapRowRunsOf(sharedScope))),
  };
}

// The item of the shared memory opens the options above More.
function openShared(): void {
  if (!ui || !shown) return;
  ui.shell.showShared(sharedShown(shown));
  ui.shell.openShared(menuBack ?? ui.shell.content);
}

// Select All takes the run of rows of the sheet or of the map that holds the selection, or the first from the top with
// nothing selected (m5 Call 12). The sprites it selects are the latest selection of their tab (m5 palette Call 12).
function selectAll(): void {
  if (!shown?.data.analysis.graphics) return;
  if (state.tab === 'sprites') {
    const { top, bottom } = spriteRun(shown.data.uses, state.sprites.selection?.y);
    select(() => {
      state.sprites.selection = { x: 0, y: top, w: 16, h: bottom - top };
      state.sprites.latest = 'sprites';
    });
  } else if (state.tab === 'map') {
    const { top, bottom } = mapRun(shown.data.uses, state.map.selection?.y);
    const memory = shown.memory;
    select(() => {
      state.map.selection = { x: 0, y: top, w: 128, h: bottom - top };
      dropPassedHighlight(state.map, memory);
    });
  }
}

// The menu of the Sprites and Map tabs (m4 design 7.3): the operations on the selection, then below the separator the
// setting of the shared memory, which opens its options above More, and on Sprites the switch Update the Map When
// Sprites Move. Paste names what it would place, from whichever tab it was copied. Paste and Replace is grey without a
// selection to replace; its key acts there all the same, so that the host says where to select first (keyActs). A
// .p8.png, which cannot be written, has Copy, Copy to Another Cart…, Select All and the shared memory: its sprites do
// not move, so it has no switch either.
// On Sprites, Copy, Copy to Another Cart… and Clear act on what the info bar shows, as operand gives it: on the selected
// sprites, and on nothing while the bar shows a cell of the palette, so that they are grey and their keys post nothing;
// while it shows the image, Copy copies the image's selection, grey where it has none, and the other two are grey.
// Paste and Paste and Replace take their place from the selected sprites whatever the bar shows (m5 palette Call 12, m5
// image Call 10).
// The switch shows what the host sent and posts its change without operate, so that it closes no result; the host keeps
// it for the cart and shows every view of the cart again (m4 move Call 6).
function artActions(tab: 'sprites' | 'map', strings: WebviewStrings, png: boolean): TabAction[][] {
  const target = artTarget(), version = shown?.version ?? 0, mapFollows = shown?.data.mapFollows ?? true;
  const shownTarget = (operation: ShownOperation) => (tab === 'map' || operand(state, there(), operation) === 'sprites' ? target : undefined);
  const copied = shownTarget('copy'), image = tab === 'sprites' ? imageCopy() : undefined, toCart = shownTarget('copyToCart'), cleared = shownTarget('clear');
  const groups: TabAction[][] = [
    [
      menuItem(strings.copy, copied !== undefined || image !== undefined, () => {
        if (copied) operate({ type: 'copyArt', target: copied });
        else image?.();
      }, 'copy'),
      menuItem(clipboard ? format(strings.pasteWhat, clipWords(clipboard, strings), clipboard.file) : strings.paste, clipboard !== null,
        posting({ type: 'paste', tab, at: target, replace: false, version }), 'paste', true),
      menuItem(strings.pasteReplace, clipboard !== null && target !== undefined, posting({ type: 'paste', tab, at: target, replace: true, version }), 'replace', true),
      menuItem(strings.copyToCart, toCart !== undefined, () => { if (toCart) operate({ type: 'copyToCart', target: toCart }); }),
      menuItem(strings.selectAll, true, selectAll, 'selectAll'),
      menuItem(strings.clear, cleared !== undefined, () => { if (cleared) operate({ type: 'clearArt', target: cleared, version }); }, 'delete', true),
    ],
    [
      menuItem(format(strings.sharedMemoryItem, sharedWords(strings)), true, openShared),
      ...(tab === 'sprites' && !png
        ? [{ ...menuItem(strings.updateMap, true, () => vscode.postMessage({ type: 'setMapFollows', on: !mapFollows })), checked: mapFollows }] : []),
    ],
  ];
  return groups.map(group => group.filter(item => !png || !item.writes)).filter(group => group.length > 0);
}

// The menu of the Text page, which only a selected font has (m7 Call 12, m7 flow Call 10): Set as Default Font and the
// check Only the Characters Written After its code, both grey on the default font, which change the cart's fonts, as the
// page then shows, and close no result, as the switch of Sprites does; and Remove Font, which shows its result and so
// closes the one before, as an operation does.
function textActions(strings: WebviewStrings): TabAction[][] {
  const font = selectedFont();
  if (!font) return [];
  const { code, only } = font, isDefault = code === textPage()?.default;
  const onlyAfter = menuItem(format(strings.onlyAfterItem, fontCode(code)), !isDefault, () => vscode.postMessage({ type: 'setFontOnly', code, only: !only }));
  return [[
    menuItem(strings.setDefaultFont, !isDefault, () => vscode.postMessage({ type: 'setDefaultFont', code })),
    { ...onlyAfter, checked: only },
    menuItem(strings.removeFont, true, posting({ type: 'removeFont', code })),
  ]];
}

// Alt with an arrow and no other modifier: on Sprites a move of the block by a column or a row (m4 move Call 10), on
// SFX a move by a place or a row of the grid, on Music a swap with the song before or after (design 4.1, 4.3).
function altArrow(event: KeyboardEvent, tab: 'sprites' | 'sfx' | 'music'): boolean {
  if (!event.altKey || event.shiftKey || event.ctrlKey || event.metaKey) return false;
  return tab === 'music' ? event.key === 'ArrowLeft' || event.key === 'ArrowRight' : ARROW_STEPS[event.key] !== undefined;
}

// Alt with an arrow is taken on Sprites whenever sprites are selected, and on SFX and Music whenever something is
// selected there: also where its step does nothing, as while the info bar of Sprites shows a cell of the palette or the
// image (m5 palette Call 12, m5 image Call 10), on a .p8.png and while the menu of the tab is open, so that the same key
// never moves in one press and leaves the cart view in the next (m4 move Call 10). The options of the shared memory and
// the menu of +N take every arrow themselves, with Alt or without, before it comes here (PopupMenu of menu.ts); the
// viewport of the image lets it go on.
function takesAltArrow(event: KeyboardEvent): boolean {
  const tab = artTab() === 'sprites' ? 'sprites' : soundTab();
  if (tab === undefined || !altArrow(event, tab)) return false;
  return tab === 'sprites' ? state.sprites.selection !== undefined : soundTarget() !== undefined;
}

// Alt with an arrow moves the selected sprites by a column or a row, as one block whose top left goes to to, where the
// info bar shows them (m5 palette Call 12). A step that the selection could not take, past the sheet or out of its run
// of rows, does nothing (m4 move Call 3, m5 Call 12), and neither does one of a block that holds nothing; the host says
// what else keeps the block from moving, such as sprite 0 (m4 move Call 4).
function spriteMove(event: KeyboardEvent, version: number): ViewMessage | undefined {
  const step = ARROW_STEPS[event.key], rect = state.sprites.selection, graphics = shown?.data.analysis.graphics;
  if (!step || !altArrow(event, 'sprites') || !rect || !shown || !graphics || operand(state, there(), 'move') !== 'sprites') return undefined;
  if (!holdsSprites(rect, shown.memory, graphics.mapCells)) return undefined;
  const { x, y } = cornersRect(moveSelection(rectCorners(rect), step, spriteRun(shown.data.uses, rect.y)));
  return x === rect.x && y === rect.y ? undefined : { type: 'moveSprites', rect, to: y * 16 + x, version };
}

// Alt with an arrow moves one sfx or a run by a place, or by a row of the grid, as one run starting at to. Scattered sfx
// have no step, and a step that would leave 0–63 does nothing (design 4.1, Call 16), as does one of empty sfx alone.
function sfxMove(event: KeyboardEvent, columns: number, version: number): ViewMessage | undefined {
  const step = ARROW_STEPS[event.key];
  if (!step || !altArrow(event, 'sfx') || state.sfx.picked) return undefined;
  const sfx = selectedSfx(state.sfx), sound = shown?.data.analysis.sound;
  if (!sound || !holdsSfx(sound, sfx)) return undefined;
  const to = sfx[0] + step.x + step.y * columns;
  return to >= 0 && to + sfx.length <= 64 ? { type: 'moveSfx', sfx, to, version } : undefined;
}

// Play and More show on a sound tab while something is selected, a result shows or this view starts or plays, or while
// the clipboard holds something to paste into a cart that can be written (design 7.1, Call 10). More shows on Sprites and
// Map whenever they can be read (m4 design 7.1). On the Text page it shows with a font selected, and with none the page
// has no menu, so that the buttons show only for the Undo of a result (m7 flow Call 10).
function buttonsShown(): boolean {
  if (artTab() !== undefined) return true;
  if (textPage() !== undefined) return hasMenu() || (result?.tab === 'text' && result.undo);
  if (!shown || soundTab() === undefined) return false;
  return soundTarget() !== undefined || result?.tab === state.tab || playback.state !== 'stopped' || (clipboard !== null && shown.data.format === 'p8');
}

// Whether More shows with the buttons: everywhere but on the Text page with no font selected.
function hasMenu(): boolean {
  return textPage() === undefined || selectedFont() !== undefined;
}

// at is the More button or the point of a right-click, and back takes the focus when the menu closes: the content, or
// More where it was pressed from the keyboard (Call 12). A click on More closes the menu that it opened; the press gave
// More the focus, which goes where the menu would have given it. On Sprites and Map the menu works out the parts that
// the options of the shared memory act on: part, under a right-click on a dimmed row, else the selection (m5 Call 11).
// The menu of Sprites and Map follows what a show changes while it is open, such as the check of the switch; those of
// the other tabs keep their items, that of a sound tab also what its first item reads (Call 10).
function openMenu(at: HTMLButtonElement | { x: number; y: number }, back?: HTMLElement, part?: number): void {
  if (!ui || !shown || !buttonsShown() || !hasMenu()) return;
  const focus = back ?? ui.shell.content;
  if (ui.menu.open && at instanceof HTMLElement) {
    ui.menu.close();
    focus.focus({ preventScroll: true });
    return;
  }
  menuBack = focus;
  const art = artTab(), strings = shown.strings, png = shown.data.format === 'p8png';
  if (art) {
    sharedScope = settingScope(art, artTarget()?.rect, part, shown.data.uses);
    ui.menu.show(() => artActions(art, strings, png), at, focus);
  } else {
    const groups = textPage() ? textActions(strings) : soundActions(soundTarget(), strings, png);
    ui.menu.show(() => groups, at, focus);
  }
}

// A right-click on the sheet is a turn to the sprites, as a click is: the sprites selected after it are the latest
// selection of the Sprites tab, also where it fell inside the selection and selected nothing, so that the menu is
// theirs (m5 palette Call 12). A right-click on a dimmed row of Sprites or Map clears the selection of the tab, and the
// menu opens for the row's part (m5 Call 13).
function openArtMenu(at: { x: number; y: number }, part?: number): void {
  if (part !== undefined) select(() => clearSelection(state.tab));
  else if (state.tab === 'sprites') change(() => { state.sprites.latest = 'sprites'; });
  openMenu(at, undefined, part);
}

// A right-click on the picture is a turn to the image, as one on the sheet is a turn to the sprites: the image is the
// latest selection of the tab before its menu opens, also where the right-click selected nothing, so that the menu is
// its own. That menu has the one item Copy, which copies the image's selection as its key does, and opens through the
// menu of the view, not through openMenu, whose items are those of the tab and which works out the parts of the shared
// memory. It gives the focus back to what had it, the viewport of the picture, so that the arrows act on the picture
// again (m5 image Call 10). It has no item, and closes, once the picture no longer shows.
function openImageMenu(at: { x: number; y: number }): void {
  if (!ui || !shown) return;
  const strings = shown.strings;
  change(() => { state.sprites.latest = 'image'; });
  const copy = imageCopy(), focused = document.activeElement;
  const back = focused instanceof HTMLElement && focused !== document.body ? focused : ui.shell.content;
  ui.menu.show(() => (there().image ? [[menuItem(strings.copy, copy !== undefined, () => copy?.(), 'copy')]] : []), at, back);
}

// The menu of a cell of the current palette, which a right-click has selected: its one item tries the colour the other
// way, Make Transparent or Make Opaque, as a pick of a colour tries one, and the cell stays selected and the latest
// selection. The menu is named as the cell is, and gives the focus back to it (m6 Call 8). It has no item, and closes,
// once the cell no longer shows.
function openColourMenu(entry: number, at: { x: number; y: number }, cell: HTMLButtonElement): void {
  if (!ui || !shown) return;
  const strings = shown.strings;
  const groups = () => {
    const transparent = shown?.data.palette.transparent[entry];
    const run = () => {
      state.sprites.latest = 'entry';
      operate({ type: 'tryTransparent', entry, transparent: !transparent });
    };
    return there().palette ? [[menuItem(transparent ? strings.makeOpaque : strings.makeTransparent, true, run)]] : [];
  };
  ui.menu.show(groups, at, cell, () => cell.getAttribute('aria-label') ?? strings.palette);
}

// The menu of Colour Mapping is the list of its button, the two methods, the one in force checked and with the focus,
// and a pick posts the method, which the host stores and every view then shows (import fixes briefs 1 and 2, m6 brief
// 9). A click on the button closes the menu that it opened, as one on More does; the menu gives the focus back to the
// button. It has no item, and closes, once the button no longer shows.
function openMatchingMenu(button: HTMLButtonElement): void {
  if (!ui || !shown) return;
  if (ui.menu.open) {
    ui.menu.close();
    return;
  }
  const strings = shown.strings;
  const item = (matching: Matching, label: string): MenuAction =>
    ({ label, enabled: true, checked: matching === shown?.data.matching, choice: true, run: () => vscode.postMessage({ type: 'setMatching', matching }) });
  const groups = () => (there().image ? [[item('ciede2000', strings.matchCiede2000), item('pico8', strings.matchPico8)]] : []);
  ui.menu.show(groups, { listOf: button }, button, () => button.getAttribute('aria-label') ?? strings.mappingLabel);
}

// A menu of the view that is open takes the keys: the menu of a tab, the options of the shared memory, or that of +N.
const menuOpen = () => document.querySelector('.menu:not([hidden])') !== null;

// text: the view has a Text page, as a view of a .p8 has (m7 Call 12).
function buildUi(strings: WebviewStrings, text: boolean): Ui {
  const shell = createShell(strings, {
    tab: tab => change(() => { state.tab = tab; }),
    // A pick sets the use of the parts that the options act on and closes no result itself, as the switch does; the
    // show of the new uses closes a refusal (m5 Calls 10, 11).
    shared: use => vscode.postMessage({ type: 'setParts', parts: [...sharedScope], use }),
    play: pressPlay,
    more: openMenu,
  }, text);
  const menu = new ActionMenu(strings.moreActions);
  document.body.append(menu.element);
  const sprites = new SpriteTab(strings, shell.content, {
    zoom: zoom => change(() => { state.sprites.zoom = zoom; }),
    grid: grid => change(() => { state.sprites.grid = grid; }),
    flag: flag => change(() => { state.flag = flag; }),
    // A press, a drag, the arrows and a right-click select sprites, which are then the latest selection (m5 palette
    // Call 12).
    select: selection => select(() => {
      state.sprites.selection = selection;
      state.sprites.latest = 'sprites';
    }),
    // A scroll changes nothing to draw.
    scroll: scroll => {
      state.sprites.scroll = scroll;
      save();
    },
    menu: openArtMenu,
    move: (rect, to, version) => operate({ type: 'moveSprites', rect, to, version }),
    // A click on a header row asks the host for the opposite of what the panel shows, by the bodies that the tab last told
    // of: to expand a panel whose body does not show, which then shows in place of the other where the pane has no room
    // for both, and to collapse one whose body shows. It closes no result, as the switch of the menu does; the panel
    // changes with the show that follows (m5 palette Call 10, m5 image Call 6).
    palette: {
      toggle: () => vscode.postMessage({ type: 'setPanel', panel: 'palette', expanded: !bodies.includes('palette') }),
      // A click on a cell selects it and closes a result, as a selection of sprites does, and leaves the selection of
      // sprites that a result is still waiting to apply (m5 palette Call 12).
      select: entry => change(() => {
        dismiss();
        state.sprites.entry = entry;
        state.sprites.latest = 'entry';
      }),
      // A click on a standard or a hidden colour asks the host to try it in the selected cell, which stays selected and
      // is the latest selection. With no cell selected only the view knows why nothing changes, so it refuses as a
      // result of its own, with the id 0, which no result of the host has (m5 palette Calls 8, 12 and 15).
      pick: colour => {
        const entry = state.sprites.entry;
        if (entry === undefined) {
          change(() => {
            dismiss();
            result = { id: 0, tab: 'sprites', outcome: 'refused', summary: strings.selectColourFirst, changed: [], notes: [], undo: false };
          });
          return;
        }
        state.sprites.latest = 'entry';
        operate({ type: 'tryColour', entry, colour });
      },
      applyAll: hidden => operate({ type: 'tryAll', hidden }),
      revert: () => operate({ type: 'revertPalette' }),
      // Write to Code names the version of the show, as every message that writes does, and the host ignores it once the
      // cart has another (m5 palette Call 17).
      write: () => operate({ type: 'writePalette', version: shown?.version ?? 0 }),
      copyCall: () => operate({ type: 'copyPalCall' }),
      // The link opens the code and closes no result, as the links of a result do.
      showCode: () => vscode.postMessage({ type: 'showPaletteCode' }),
      menu: openColourMenu,
      copyPalt: () => operate({ type: 'copyPaltCall' }),
      // The switch holds for every cart and closes no result, as the method of Colour Mapping does; the host shows
      // every view again once it is stored (m6 Call 9).
      showTransparency: on => vscode.postMessage({ type: 'setShowTransparency', on }),
      // A preset is tried as a group is, and a change of one closes the result shown, whose place its own result takes
      // (m6 Calls 15 and 16).
      tryPreset: slot => operate({ type: 'tryPreset', slot }),
      savePreset: slot => operate({ type: 'savePreset', slot }),
      clearPreset: slot => operate({ type: 'clearPreset', slot }),
    },
    // Choose Image… asks the host to open its dialog and closes no result, which the host's answer does (m5 image Call 3).
    // The tools change the settings of the image and render, as those of the sheet do. A step of the scale shows another
    // source picture, whose pixels the selection and the grid's origin no longer name, so it clears the one and puts the
    // other back at 0, 0; the zoom stays (m5 image Call 4). A selection in the picture keeps the grid's origin that it
    // brings, makes the image the latest of the tab's three and closes a result, and leaves the selection of sprites that
    // a result is still waiting to apply, as a click on a cell does (m5 image Calls 9 and 10). A right-click on the
    // picture opens its menu. A drop on the sheet asks the host to paste the block of the selection from the sprite
    // named, in the cart at the version that its drag started on; the host pastes it there or stops (m5 image Call 14).
    image: {
      toggle: () => vscode.postMessage({ type: 'setPanel', panel: 'image', expanded: !bodies.includes('image') }),
      choose: () => vscode.postMessage({ type: 'chooseImage' }),
      scale: scale => change(() => {
        state.image.scale = scale;
        delete state.image.selection;
        state.image.origin = { x: 0, y: 0 };
        if (picture) picture = scaled(picture);
      }),
      snap: on => change(() => { state.image.snap = on; }),
      fitted: on => change(() => { state.image.fitted = on; }),
      matching: openMatchingMenu,
      // An entry set by hand holds for the cart and closes no result, as the method does; the host shows every view of
      // the cart again once it is stored (m6 brief 9).
      map: (rgb, entry) => vscode.postMessage({ type: 'setMapping', rgb, entry }),
      zoom: zoom => change(() => { state.image.zoom = zoom; }),
      // A scroll changes nothing to draw.
      scroll: scroll => {
        state.image.scroll = scroll;
        save();
      },
      select: (selection, origin) => change(() => {
        dismiss();
        state.image.selection = selection;
        state.image.origin = origin;
        state.sprites.latest = 'image';
      }),
      menu: openImageMenu,
      drop: (to, version) => {
        const selection = state.image.selection;
        if (picture && selection) operate({ type: 'pasteImage', ...imageBlock(picture, selection), to, version });
      },
    },
    // The tab says this when its sheet starts or stops showing, as it lays itself out inside a render or at a new size,
    // and the tools follow it without a render of their own.
    room: shows => {
      sheetShows = shows;
      shell.tools.classList.toggle('idle', !shows);
    },
    // The tab says this when the bodies that show change, as it lays itself out inside a render, which built the info bar
    // before, or at a new size, which renders nothing. What the bar shows goes by them, so the bar is built again as
    // render builds it, with its fit, and nothing else is (m5 image Calls 6 and 10).
    bodies: panels => {
      bodies = panels;
      if (!shown || state.tab !== 'sprites') return;
      shell.showInfo(infoOf(shown), infoEvents);
      fit();
    },
  });
  const map = new MapTab(strings, shell.content, {
    zoom: zoom => change(() => { state.map.zoom = zoom; }),
    grid: grid => change(() => { state.map.grid = grid; }),
    flag: flag => change(() => { state.flag = flag; }),
    select: (selection, dragging) => select(() => {
      state.map.selection = selection;
      if (!dragging && shown) dropPassedHighlight(state.map, shown.memory);
    }),
    scroll: scroll => {
      state.map.scroll = scroll;
      save();
    },
    menu: openArtMenu,
  });
  // A drop names the version of the show that its drag started on, as a key names that of the show it was pressed on.
  const sfx = new SfxTab(strings, shell.content, {
    filter: filter => change(() => { state.sfx.filter = filter; }),
    select: (n, how) => select(() => clickSfx(state.sfx, n, how)),
    menu: openMenu,
    move: (numbers, to, version) => operate({ type: 'moveSfx', sfx: numbers, to, version }),
  });
  const music = new MusicTab(strings, shell.content, {
    select: selection => select(() => { state.music.selection = selection; }),
    toggle: song => select(() => toggleSong(state.music, song, shown?.data.analysis.sound?.songs ?? [])),
    menu: openMenu,
    move: (song, to, version) => operate({ type: 'moveSong', song, to, version }),
  });
  const label = new LabelTab(strings, shell.content, {
    zoom: zoom => change(() => { state.label.zoom = zoom; }),
    scroll: scroll => {
      state.label.scroll = scroll;
      save();
    },
    run: () => vscode.postMessage({ type: 'run' }),
  });
  // A click on a font, the arrows and a click on the page's empty room select as on the SFX tab, and a right-click on a
  // font opens the menu at the pointer as there. Add Font… and Add Text File… ask the host for their dialogs and close no
  // result, which the host's answer does, as Choose Image… does (m7 Calls 8 and 12).
  const textTab = new TextTab(strings, shell.content, {
    select: font => select(() => { state.text = font === undefined ? {} : { font }; }),
    menu: openMenu,
    addFont: () => vscode.postMessage({ type: 'addFont' }),
    addTexts: () => vscode.postMessage({ type: 'addTexts' }),
    removeText: file => operate({ type: 'removeText', file }),
    codeButton: code => shell.codeButton(code),
  });
  // The tabs stay in the page while hidden, since an element taken out of the page loses its scroll position.
  shell.content.append(sprites.element, map.element, sfx.element, music.element, label.element, textTab.element);
  return { shell, menu, sprites, map, sfx, music, label, text: textTab };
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
function tabView(ui: Ui, shown: Shown, scroll: { selection: boolean; highlight: boolean; region?: Rect }): NoticeView | (() => void) {
  const { data, memory, strings, version, mapping } = shown;
  const { graphics, sound } = data.analysis;
  const writable = data.format === 'p8';
  switch (state.tab) {
    case 'sprites':
      if (data.notices.graphics || !graphics) return unreadable(strings.graphicsUnreadable, data.notices.graphics, shown);
      return () => {
        ui.sprites.element.hidden = false;
        ui.sprites.render({
          memory, uses: data.uses, mapCells: graphics.mapCells, palette: data.palette, expanded: data.expanded, state: state.sprites, picture, image: state.image,
          mapping, flag: state.flag, dpr: devicePixelRatio, version, writable, showTransparency: data.showTransparency, presets: data.presets,
        });
        if (scroll.selection) ui.sprites.scrollToSelected();
      };
    case 'map':
      if (data.notices.graphics || !graphics) return unreadable(strings.graphicsUnreadable, data.notices.graphics, shown);
      return () => {
        ui.map.element.hidden = false;
        ui.map.render({
          memory, uses: data.uses, palette: data.palette.current, clear: data.showTransparency ? data.palette.transparent : undefined, state: state.map,
          flag: state.flag, dpr: devicePixelRatio,
        });
        if (scroll.region) ui.map.showRegion(scroll.region);
        else if (scroll.highlight) ui.map.scrollToHighlight();
      };
    case 'sfx':
      if (data.notices.sound || !sound) return unreadable(strings.soundUnreadable, data.notices.sound, shown);
      return () => {
        ui.sfx.element.hidden = false;
        ui.sfx.render({ memory, sound, state: state.sfx, dpr: devicePixelRatio, version, writable, playback });
      };
    case 'music':
      if (data.notices.sound || !sound) return unreadable(strings.soundUnreadable, data.notices.sound, shown);
      return () => {
        ui.music.element.hidden = false;
        ui.music.render({ memory, sound, state: state.music, version, writable, playback });
      };
    case 'label': {
      const label = data.label;
      if (label.kind === 'unreadable') return unreadable(strings.labelUnreadable, data.notices.label, shown);
      return () => {
        ui.label.element.hidden = false;
        ui.label.render({ label, state: state.label, dpr: devicePixelRatio });
      };
    }
    // A view without the text of a cart has no Text tab, and its show takes it to another (m7 Call 12). The bars of a section
    // that cannot be read are dimmed (m7 room).
    case 'text': {
      const text = data.text;
      const unreadable = { graphics: data.notices.graphics !== undefined || !graphics, sound: data.notices.sound !== undefined || !sound };
      return () => {
        if (text === undefined) return;
        ui.text.element.hidden = false;
        ui.text.render({ text, memory, unreadable, font: state.text.font });
      };
    }
  }
}

// The selection in the image fitted to the current palette and transparent colours through the picture's strip by the
// mapping: its block of the source picture, which holds it.
function fittedSelection(source: Pixels, { x, y, w, h }: ImageSelection, palette: readonly number[], fit: FitOptions): Fitted {
  const entries = stripEntries(fit.strip, palette, fit.mapping);
  const key = `${x},${y},${w},${h}:${entries.join()}:${fit.transparent.join()}`;
  if (selectionFit?.source !== source || selectionFit.key !== key) {
    selectionFit = { source, key, fitted: fitPixels(blockOf(source, x, y, 8 * w, 8 * h), palette, fit) };
  }
  return selectionFit.fitted;
}

// The Sprites tab describes what the info bar shows: the sprites, a cell of the palette, or the image, with its selection
// fitted to the current palette and transparent colours through the picture's strip by the mapping (m5 palette Call 12,
// m5 image Calls 10 and 11, import fixes brief 1, m6 Calls 10 to 12).
function infoOf({ data, memory, strings, mapping }: Shown): Info | undefined {
  const input = { memory, analysis: data.analysis, uses: data.uses, strings };
  if (result && result.tab === state.tab) return { kind: 'result', result };
  switch (state.tab) {
    case 'sprites': {
      const entry = state.sprites.entry, shows = shownSelection(state, there());
      if (entry !== undefined && shows === 'entry') return describeColour(entry, data.palette, input);
      if (picture && shows === 'image') {
        const { name, file, scale, source } = picture, selection = state.image.selection;
        // Only a selection takes the strip here, so that a picture with nothing selected costs the bar no reduction.
        const fitted = selection && fittedSelection(source, selection, data.palette.current, {
          mapping, strip: pictureStrip(source), transparent: data.palette.transparent,
        });
        return describeImage({ name, file, scale, source, selection, fitted, sheet: data.format === 'p8' && sheetShows }, strings);
      }
      return describeSprites(state.sprites.selection, input);
    }
    case 'map': return describeCells(state.map.selection, state.map.highlight, input);
    case 'sfx': return describeSfxSet(selectedSfx(state.sfx), input);
    case 'music': return describeMusic(state.music.selection, input);
    // A label that cannot be read shows a notice, and a notice leaves the info bar empty.
    case 'label': return data.label.kind === 'unreadable' ? undefined : describeLabel(data.label.kind, strings);
    case 'text': {
      const text = textPage();
      return text && describeText(text, state.text.font, data.fileName, strings);
    }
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
  for (const pane of [ui.sprites.element, ui.map.element, ui.sfx.element, ui.music.element, ui.label.element, ui.text.element]) pane.hidden = true;
  const scroll = { selection: scrollToSelection, highlight: scrollToHighlight, region: regionToShow };
  scrollToSelection = scrollToHighlight = false;
  regionToShow = undefined;
  const view = tabView(ui, shown, scroll);
  const notice = typeof view === 'function' ? undefined : view;
  shell.showNotice(notice);
  // A tab whose section cannot be read, the Label tab of a cart without a label and the Sprites tab where the sheet has no
  // room (m5 palette Call 11) have nothing for the tools to act on; the tools keep their row, so that the content keeps its
  // size. The Sprites tab tells through room when its sheet starts or stops showing. The Text page has its tools also
  // without a font, since it shows PICO-8's own then (m7 room).
  shell.tools.classList.toggle('idle', notice !== undefined || (state.tab === 'label' && shown.data.label.kind === 'none')
    || (state.tab === 'sprites' && !sheetShows));
  shell.showInfo(notice === undefined ? infoOf(shown) : undefined, infoEvents);
  shell.showShared(sharedShown(shown));
  // Undo shows with a result that can be undone, grey once the host no longer offers to undo its operation.
  const shownResult = result?.tab === state.tab ? result : undefined;
  shell.showButtons(buttonsShown() ? {
    play: soundTab() ? playButton(shown.strings) : undefined,
    undo: shownResult?.undo ? { id: shownResult.id, enabled: shownResult.id === undoable } : undefined,
    more: hasMenu(),
  } : undefined);
  if (typeof view === 'function') view();
  if (ui.sprites.element.hidden) ui.sprites.hide();
  fit();
}

// The tabs and the tools fit their rows, and a cut line of the info bar gets its words as its tooltip, after the tab has
// drawn and at each new width.
function fit(): void {
  if (!ui) return;
  const music = ui.music;
  ui.shell.fit(state.tab === 'music' ? () => music.fitSongs() : undefined);
}

// Every grid of colour cells lies on whole device pixels with gaps of one width: cells of 20 CSS px rounded to device
// pixels, and gaps of the least whole number of device pixels not under the ratio, 1 at 100 % and 2 from 125 % to
// 200 %. The stylesheet reads both from the root (m6 design 5, m6 Call 17).
function gridSizes(): void {
  const dpr = devicePixelRatio, root = document.documentElement.style;
  root.setProperty('--pcell', px(Math.round(20 * dpr) / dpr));
  root.setProperty('--pgap', px(Math.ceil(dpr) / dpr));
}

gridSizes();

window.addEventListener('resize', () => {
  ui?.menu.close();
  gridSizes();
  fit();
});

// A target can come before the first show, so open only sets the state, the tab and the selection or, for a link to the
// map, the highlight, and the next render scrolls to the selection or to the highlighted cells.
function open(target: InfoTarget | RevealTarget): void {
  select(() => {
    openTarget(state, target);
    scrollToSelection = true;
    const region = target.tab === 'map' && 'region' in target ? target.region : undefined;
    scrollToHighlight = target.tab === 'map' && region === undefined;
    regionToShow = region;
    if (shown) dropStaleSelections(state, shown.data.analysis, shown.data.uses, shown.data.expanded, shown.data.text);
  });
}

const infoEvents: InfoEvents = {
  link: open,
  highlight: () => change(() => {
    const selection = state.map.selection;
    if (!shown || !selection) return;
    const sprite = mapTile(shown.memory, selection.x, selection.y);
    state.map.highlight = highlightsOnly(state.map.highlight, sprite) ? null : spriteRect(sprite);
  }),
  copy: text => vscode.postMessage({ type: 'copy', text }),
  places: (id, unchecked) => vscode.postMessage(unchecked ? { type: 'showPlaces', id, unchecked } : { type: 'showPlaces', id }),
  undo: id => operate({ type: 'undo', id }),
  fix: id => operate({ type: 'fix', id, version: shown?.version ?? 0 }),
  install: () => vscode.postMessage({ type: 'installLs' }),
  fontGuide: () => vscode.postMessage({ type: 'showFontGuide' }),
  include: () => vscode.postMessage({ type: 'showInclude' }),
  // The host finds the place, and the cell stays selected (m5 palette Call 13, m6 Call 7).
  place: (colour, palt) => vscode.postMessage(palt ? { type: 'showPaletteCode', colour, palt } : { type: 'showPaletteCode', colour }),
};

// Whether a tab other than Sprites has a selection, or the map a highlight, which Escape would clear.
function hasSelection(tab: Exclude<TabId, 'sprites'>): boolean {
  switch (tab) {
    case 'map': return state.map.selection !== undefined || state.map.highlight !== null;
    case 'sfx': return state.sfx.selection !== undefined;
    case 'music': return state.music.selection !== undefined;
    case 'label': return false;
    case 'text': return state.text.font !== undefined;
  }
}

// A result that selects nothing and a right-click on a dimmed row clear the selection of the tab: on Sprites the
// sprites, which leaves the cell of the palette and the image's selection, and on Map the highlight as well (m5 Call 13,
// m5 palette Call 12, m5 image Call 10).
function clearSelection(tab: TabId): void {
  switch (tab) {
    case 'sprites':
      state.sprites.selection = undefined;
      break;
    case 'map':
      state.map.selection = undefined;
      state.map.highlight = null;
      break;
    case 'sfx':
      selectSfx(state.sfx, []);
      break;
    case 'music':
      state.music.selection = undefined;
      break;
    case 'text':
      state.text = {};
      break;
  }
}

// Escape closes a result, or else moves on from the selection that the info bar shows, and something else shows: on the
// Sprites tab by clearShown, from the sprites, a cell of the palette or the image, with a selection or without (m5
// palette Call 12, m5 image Call 10), and elsewhere by clearing the tab's selection. false: there was nothing to close
// or to clear, and nothing changed.
function escape(): boolean {
  const tab = state.tab;
  if (result?.tab === tab) dismiss();
  else if (tab === 'sprites') return clearShown(state, there());
  else if (hasSelection(tab)) clearSelection(tab);
  else return false;
  return true;
}

function disposeUi({ sprites, map, sfx, music, label, text }: Ui): void {
  for (const tab of [sprites, map, sfx, music, label, text]) tab.dispose();
}

// A file that is not a cart, or cannot be read, has no tabs to show: its notice takes the whole view.
function showInstead(notice: NoticeView): void {
  if (ui) disposeUi(ui);
  ui = undefined;
  shown = undefined;
  toolsOf = undefined;
  // The Sprites tab of the view built next starts with its sheet shown and no body told of. The picture stays: the host
  // posts the image again only to a webview built again (m5 image Call 3).
  sheetShows = true;
  bodies = [];
  document.body.replaceChildren(noticePanel(notice));
}

// A new image, one whose id is not that of the settings saved, sets them back but for the two switches, and takes the
// info bar as a selection does: it is the latest of the tab's three, and a result closes, so that the refusal of one
// choice does not stand over the picture of the next (m5 image Calls 3 and 10).
function takeImage(id: number): void {
  if (state.image.id === id) return;
  const { snap, fitted } = state.image;
  state.image = { ...defaultViewState().image, id, snap, fitted };
  state.sprites.latest = 'image';
  dismiss();
}

// The picture at the scale shown: the one set by hand where the image can be scaled by it, else the one found. A saved
// scale is any of 1 to 16, and sourcePicture would give a side of 0 for one larger than a side of the image, so it is
// never asked for one (m5 image Call 4).
function scaled(picture: Omit<Picture, 'scale' | 'source'>): Picture {
  const set = state.image.scale, scale = set !== undefined && set <= mostScale(picture.file) ? set : picture.found;
  return { ...picture, scale, source: sourcePicture(picture.file, scale) };
}

// Escape closes a result, or else moves on from the selection that the info bar shows (escape), and the view takes it
// only where it did either. On a sound tab the keys of the menu's items act from wherever the focus is in the view while
// no menu is open (design 7.4, Call 31), as their items would: a key whose item is grey does nothing, but that of Paste
// and Replace, which acts whenever there is a copy, so that the host says where to select first (keyActs). Space, which
// plays or stops as the first item does, is the exception to where they act: on a button, a link or a field it presses
// or types as everywhere else, so that keyboard users can still press the tabs and the chips (Call 12).
// Ctrl+V pastes with nothing selected too, where design 2.4 puts what the clipboard holds. Ctrl+C with text selected in
// the page leaves the browser to copy the text. A key held down acts once, as its item does for one pick, rather than
// making edit after edit, or play and stop after each other, while it is held. A message names the selection as the
// view has it, which follows a move only once the host's result comes, and the version of the cart it showed, so that
// the host ignores a second move sent before the view shows the first.
// The keys that the view acts on go no further: VS Code's webview page forwards every keydown that reaches the window to
// the workbench, whatever the page did with it, where Alt+← would also go back to the last editor. Keys that the view
// does not act on go on as they came, but Alt with an arrow, which the view takes on Sprites whenever sprites are
// selected and on SFX and Music whenever something is selected there, moving it or doing nothing (takesAltArrow).
document.addEventListener('keydown', event => {
  if (event.defaultPrevented || !ui || !shown) return;
  const take = () => {
    event.preventDefault();
    event.stopPropagation();
  };
  if (event.key === 'Escape') {
    if (!escape()) return;
    take();
    save();
    render();
    return;
  }
  // Ctrl+A selects everything on Sprites and Map while no menu is open; elsewhere the view takes it and does nothing, so
  // that it never selects the text of the page (m4 design 7.4).
  const art = artTab();
  if (shortcutOf(event) === 'selectAll') {
    take();
    if (art !== undefined && !menuOpen() && !event.repeat) selectAll();
    return;
  }
  const altArrowTaken = takesAltArrow(event);
  if (menuOpen()) {
    if (altArrowTaken) take();
    return;
  }
  // On Sprites and Map the keys of the menu's items act as on a sound tab (m4 design 7.4), and on Sprites Alt with an
  // arrow moves the selected block; on Map, Space still pans.
  if (art !== undefined) {
    const png = shown.data.format === 'p8png';
    const moved = art === 'sprites' && !png ? spriteMove(event, shown.version) : undefined;
    const shortcut = moved ? undefined : shortcutOf(event);
    if (shortcut === 'copy' && getSelection()?.isCollapsed === false) return;
    const action = shortcut && artActions(art, shown.strings, png).flat().find(item => item.shortcut === shortcut);
    const acts = action !== undefined && keyActs(action);
    if (!moved && !acts && !altArrowTaken) return;
    take();
    if (event.repeat) return;
    if (moved) operate(moved);
    else if (acts) action.run();
    return;
  }
  const tab = soundTab();
  if (tab === undefined) return;
  const onControl = event.target instanceof Element && event.target.closest('button, a, input') !== null;
  if (event.key === ' ' && !event.altKey && !event.ctrlKey && !event.metaKey && !event.shiftKey && !onControl) {
    const stops = stopsNow();
    if (!stops && selectionPlayable()?.kind !== 'items') return;
    take();
    if (!event.repeat) (stops ? stop : play)();
    return;
  }
  const png = shown.data.format === 'p8png';
  const moved = tab === 'sfx' && !png ? sfxMove(event, ui.sfx.columns, shown.version) : undefined;
  const shortcut = moved ? undefined : shortcutOf(event);
  if (shortcut === 'copy' && getSelection()?.isCollapsed === false) return;
  const action = shortcut && soundActions(soundTarget(), shown.strings, png).flat().find(item => item.shortcut === shortcut);
  const acts = action !== undefined && keyActs(action);
  if (!moved && !acts && !altArrowTaken) return;
  take();
  if (event.repeat) return;
  if (moved) operate(moved);
  else if (acts) action.run();
});

// A window moved to a screen of another pixel density can keep its size in CSS pixels, which the resize event and the
// ResizeObserver of a tab follow, so only this query sees the change.
function watchPixelRatio(): void {
  matchMedia(`(resolution: ${devicePixelRatio}dppx)`).addEventListener('change', () => {
    watchPixelRatio();
    gridSizes();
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
      ui ??= buildUi(message.strings, message.data.text !== undefined);
      const { data, strings } = message;
      // Where the cart's memory is that of the last show, as after a change of a setting or of the code, the array
      // decoded for it stays, and so does the analysis of its sound where that is equal: for another of either, the SFX
      // and the Music tab fill every tile and chip anew. The browser sends no click where what was pressed has left the
      // page, and a show can come between the press and the release, as at the click that gives the window the focus
      // (m7 flow Ruling 8).
      const last = shown?.data.memory === data.memory ? shown : undefined, sound = last?.data.analysis.sound;
      const memory = last?.memory ?? fromBase64(data.memory);
      if (JSON.stringify(sound) === JSON.stringify(data.analysis.sound)) data.analysis.sound = sound;
      // A drop names the version of the show that its drag started on, which the host ignores once the cart has another,
      // so a show of another version ends a move of the sprites or of the tiles, and a drag of the image's selection onto
      // the sheet, as Escape does, and the sheet and the tiles show at once that it drops nothing. A drag that selects
      // posts nothing and names no version, and goes on through it. A show of other uses ends a drag of either kind on
      // the sheet and a drag that selects on the map, whose run of rows may be one no longer (m5 Call 12), and a drag
      // from the image, whose block may land elsewhere under those uses (m5 image Call 14): a move and a drag from the
      // image drop nothing, and a drag that selects keeps what it has selected so far. Nothing is posted for any. A show
      // of other uses also closes a result that is a refusal, whose words and button were made under the uses before,
      // and keeps one that is done, whose Undo is why a result stays (m5 Call 10).
      const otherVersion = shown !== undefined && shown.version !== message.version;
      const otherUses = shown?.data.uses.some((use, part) => use !== data.uses[part]) ?? false;
      if (otherUses) {
        ui.sprites.cancelDrag();
        ui.map.cancelDrag();
      } else if (otherVersion) ui.sprites.cancelMove();
      if (otherVersion) {
        ui.sfx.cancelDrag();
        ui.music.cancelDrag();
      }
      // The items of an open menu act on the cart of the last show: at its version, or for a .p8.png, which has none,
      // on its memory; under its uses; and on the Text tab on its fonts. Where one of these is another, the menu
      // closes. Any other show leaves it open and brings it up to date below: such a show follows the click that gives
      // the window the focus, which may just have opened the menu (m7 flow Ruling 8).
      const otherText = state.tab === 'text' && JSON.stringify(shown?.data.text) !== JSON.stringify(data.text);
      if (otherVersion || last === undefined || otherUses || otherText) ui.menu.close();
      shown = {
        data, memory, strings, counts: tabCounts(memory, data.analysis, data.uses), version: message.version,
        mapping: { matching: data.matching, picks: new Map(data.picks) },
      };
      change(() => {
        if (otherUses && result?.outcome === 'refused') dismiss();
        if (pending && message.version >= pending.version) {
          applySelect(pending.tab, pending.select);
          pending = undefined;
        }
        // A state saved with the Text tab shows Sprites in a view without a Text page (m7 Call 12).
        if (state.tab === 'text' && data.text === undefined) state.tab = 'sprites';
        dropStaleSelections(state, data.analysis, data.uses, data.expanded, data.text);
      });
      ui.menu.refresh();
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
    // (design 7.6, Call 27). The selection waits for the show of the version that the result names, unless the view
    // shows it already, as after a slow edit whose show came first or one that changed only an included file. A result of
    // the Text page shows on it, as on the other tabs (m7 Call 12).
    case 'result': {
      const { tab, select: selection, version } = message.result;
      change(() => {
        result = message.result;
        resultIsCopy = clipboard?.id === result.id;
        state.tab = tab;
        pending = undefined;
        if (selection === undefined) return;
        if (version !== undefined && (shown?.version ?? 0) < version) pending = { tab, select: selection, version };
        else applySelect(tab, selection);
      });
      break;
    }
    // The clipboard names the copy it holds by the id of its result. Once it holds another copy, made here or in another
    // view, or nothing, the result of the copy no longer says what a paste would place, and closes (design 7.6).
    case 'clipboard':
      ui?.menu.close();
      clipboard = message.holds;
      if (result && clipboard?.id === result.id) resultIsCopy = true;
      else if (resultIsCopy) dismiss();
      render();
      break;
    case 'undoable':
      undoable = message.id;
      render();
      break;
    // The platform decodes the image off the page's thread. A decoded image becomes the picture, so that the header row
    // names a file only once its picture shows; it takes the settings saved for its id, and shows at the scale set by hand
    // in them, else at the scale found for it. A saved selection that its source picture does not hold, as one saved for
    // another scale, goes. Of two images, the later counts: one that it replaced before its decoding ended shows nothing,
    // and is not refused. One that does not decode leaves no picture, and the host forgets it and refuses it (m5 image
    // Calls 1 to 4 and 9).
    case 'image': {
      const { id, name } = message, image = ++images;
      decodeImage(fromBase64(message.data)).then(file => {
        if (image !== images) return;
        const found = detectScale(file);
        change(() => {
          takeImage(id);
          picture = scaled({ id, name, file, found });
          const selection = state.image.selection;
          if (selection && !holdsSelection(picture.source, selection)) delete state.image.selection;
        });
      }, () => {
        if (image !== images) return;
        picture = undefined;
        vscode.postMessage({ type: 'imageFailed', id });
        render();
      });
      break;
    }
    // The player tells what plays about 30 times a second while it plays. A frame of the same play changes only the
    // channels or the pattern, and moves the marks alone, on both tabs, without a render (Call 13). Anything else
    // renders, as the buttons show what this view starts or plays. An open menu stays as it opened, with its items, also
    // where the buttons hide meanwhile: a sound ends within a second or two, and a menu that closed or changed then would
    // do so under the click meant for one of its items (Call 10). No state is assumed between two plays: the host can
    // tell a new play while another starts or plays.
    case 'playback': {
      const before = playback;
      playback = message.playback;
      if (ui && before.state === 'playing' && playback.state === 'playing' && sameTarget(before.target, playback.target)) {
        ui.sfx.showPlaying(playback);
        ui.music.showPlaying(playback);
        break;
      }
      render();
      break;
    }
  }
});

vscode.postMessage({ type: 'ready' });
