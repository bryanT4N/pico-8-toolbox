import type { Matching } from '../art/fit';
import type { ArtTarget, Rect } from '../art/target';
import { MAP_ROWS, PART_COUNT } from '../cart/parts';
import type { PartUse } from '../cart/parts';
import type { Run } from '../cart/runs';
import type { CartAnalysis } from '../analysis/usage';
import type { MusicSelection, SoundTarget } from '../sound/target';
import type { InfoPart } from './describe';

export type { ArtTarget, Rect } from '../art/target';
export type { MusicSelection, SoundTarget } from '../sound/target';

// The Text page is a sixth tab, which a view of a .p8.png has not (m7 Call 12).
export type TabId = 'sprites' | 'map' | 'sfx' | 'music' | 'label' | 'text';

// The tabs whose content the operations copy, paste, replace and clear.
export type EditTab = 'sprites' | 'map' | 'sfx' | 'music';

// The tab where a result shows: one whose content the operations change, or the Text page, where Add Font… and Remove
// Font show theirs (m7 flow Call 10).
export type ResultTab = EditTab | 'text';

export type RevealTarget = { tab: 'sprites'; sprite: number } | { tab: 'sfx'; sfx: number } | { tab: 'music'; selection: MusicSelection };

export function isIndex(value: unknown, count: number): value is number {
  return Number.isInteger(value) && (value as number) >= 0 && (value as number) < count;
}

export function fields(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null ? value as Record<string, unknown> : {};
}

// A command link and a saved view state can hold any value, so a selection from either is checked and copied.
export function musicSelection(value: unknown): MusicSelection | undefined {
  const { kind, song, pattern, songs } = fields(value);
  if (kind === 'song' && isIndex(song, 64)) return { kind, song };
  if (kind === 'pattern' && isIndex(pattern, 64)) return { kind, pattern };
  if (kind === 'songs' && Array.isArray(songs) && songs.length >= 2 && songs.every(s => isIndex(s, 64)) && new Set(songs).size === songs.length) {
    return { kind, songs: [...songs].sort((a, b) => a - b) };
  }
  return undefined;
}

// Sfx numbers from a message, at least one, in ascending order and each once.
export function sfxNumbers(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || !value.every(sfx => isIndex(sfx, 64))) return undefined;
  return [...new Set(value as number[])].sort((a, b) => a - b);
}

// The parts of the shared memory that a setParts message names: distinct whole numbers from 0 to 7, at least one.
export function partList(value: unknown): number[] | undefined {
  if (!Array.isArray(value) || value.length === 0 || !value.every(part => isIndex(part, PART_COUNT))) return undefined;
  return new Set(value).size === value.length ? [...value as number[]] : undefined;
}

// A panel under the sheet of the Sprites tab, Palette above Import from Image. In code a panel is a SheetPanel, since
// panels names the webview panels of CartPanels (m5 palette Call 10, m5 image Call 6).
export type SheetPanel = 'palette' | 'image';

const SHEET_PANELS: readonly SheetPanel[] = ['palette', 'image'];

// The panels that a message or a store names: those of the names it knows, each once at its first place, in the order
// given, which is the order in which they were expanded, and none for anything that is not a list (m5 image Call 6).
export function sheetPanelList(value: unknown): SheetPanel[] {
  if (!Array.isArray(value)) return [];
  const panels: SheetPanel[] = [];
  for (const name of value) if (SHEET_PANELS.includes(name) && !panels.includes(name)) panels.push(name);
  return panels;
}

// The version of the cart's document that the view last showed, which every message that writes names but undo: a whole
// number, and 0 for a cart without a document.
export function isVersion(value: unknown): value is number {
  return Number.isInteger(value) && (value as number) >= 0;
}

// A message can hold any value, so a target from one is checked and copied.
export function soundTarget(value: unknown): SoundTarget | undefined {
  const { tab, sfx, selection } = fields(value);
  if (tab === 'sfx') {
    const numbers = sfxNumbers(sfx);
    return numbers === undefined ? undefined : { tab, sfx: numbers };
  }
  const music = tab === 'music' ? musicSelection(selection) : undefined;
  return music === undefined ? undefined : { tab: 'music', selection: music };
}

// A run of length whole cells from start, at least one, that ends inside count.
const within = (start: unknown, length: unknown, count: number) =>
  isIndex(start, count) && Number.isInteger(length) && (length as number) >= 1 && (start as number) + (length as number) <= count;

// A target of the Sprites or Map tab from a message, checked and copied as soundTarget does: a rectangle of whole
// numbers, of a width and a height from 1, inside the 16 × 16 sprites of the sheet or the 128 × 64 cells of the map.
export function artTarget(value: unknown): ArtTarget | undefined {
  const { tab, rect } = fields(value);
  const size = tab === 'sprites' ? [16, 16] : tab === 'map' ? [128, MAP_ROWS] : undefined;
  const { x, y, w, h } = fields(rect);
  if (size === undefined || !within(x, w, size[0]) || !within(y, h, size[1])) return undefined;
  const copy = { x: x as number, y: y as number, w: w as number, h: h as number };
  return tab === 'sprites' ? { tab, rect: copy } : { tab: 'map', rect: copy };
}

// A link reveals one song or one pattern, never several songs.
export function isRevealTarget(value: unknown): value is RevealTarget {
  const target = fields(value);
  switch (target.tab) {
    case 'sprites': return isIndex(target.sprite, 256);
    case 'sfx': return isIndex(target.sfx, 64);
    case 'music': {
      const selection = musicSelection(target.selection);
      return selection !== undefined && selection.kind !== 'songs';
    }
    default: return false;
  }
}

export type LabelData = { kind: 'indexes'; data: string } | { kind: 'image'; dataUri: string } | { kind: 'none' } | { kind: 'unreadable' };

// Why a section cannot be read, and its line in the .p8, counted from 1.
export type Notice = { text: string; line: number };

// memory and the indexes of a label are base64. uses are those of the eight parts of the cart's shared memory,
// part 0 first, which the view draws the cart under (m5 design 3.1). Like mapFollows, the cart's switch Update the Map
// When Sprites Move, the view shows them as the host sends them and never keeps them (m4 move Call 6, m5 Call 10), and
// so it shows the cart's palette and the panels under the sheet that the cart has expanded (m5 palette Calls 1 and 10),
// and how the colours of an image are mapped, which holds for every cart (import fixes brief 1), with the picks of the
// cart, each a colour of 24 bits and the entry set by hand for it (m6 brief 9), whether the transparent
// colours show as a chequered ground, for every cart as well (m6 Call 9), and the four palette presets of the machine,
// each the 16 values of a palette or null for an empty slot (m6 Call 15). text is the text of the cart, which a .p8.png
// has not (m7 flow Call 10).
export interface ViewData {
  fileName: string;
  format: 'p8' | 'p8png';
  memory: string;
  label: LabelData;
  notices: { graphics?: Notice; sound?: Notice; label?: Notice };
  uses: PartUse[];
  mapFollows: boolean;
  analysis: CartAnalysis;
  palette: PaletteData;
  expanded: SheetPanel[];
  matching: Matching;
  picks: [number, number][];
  showTransparency: boolean;
  presets: (number[] | null)[];
  text?: TextShown;
}

// A font of the cart as a view shows it (m7 flow Call 10): its code, the name of its file, its size in pixels, which a
// font that is not found has not, and whether it holds only the characters written after its code; once they are worked
// out, its share of the glyph data in bytes and the characters outside PICO-8's set that it lacks.
export interface TextFontShown { code: number; name: string; size?: number; only: boolean; bytes?: number; missing: string[] }

// Why nothing is known of what a text file holds on the disk.
export type TextFault = 'notFound' | 'unreadable' | 'notUtf8';

// A text file whose characters the fonts of a cart hold. file: as the record of the generated file names it, by which it is taken
// off; path: where it lies.
export interface TextFileShown { file: string; name: string; path: string; fault?: TextFault }

// The text of a cart as a view shows it (m7 flow Call 10): its fonts, by code, with the default, and its text files, by name;
// canAdd: it has fewer than nine fonts. file: its generated file, with the line of the cart that includes it, counted from 1.
// Once they are worked out, or as the file stands where a font is not found (m7 flow Ruling 59), tokens: those of the generated
// code; over: how far the cart with its text is over what PICO-8 runs and exports, where it is; beyond: how far the text is over
// what one cart takes, where it lies in further carts, which an export to .p8.png cannot have; more: about how many more
// characters of text the one cart holds, where it takes the text and its fonts are found. room: what the text takes of the room
// of the cart, which the page shows in bars under the fonts, also without a font (m7 room).
export interface TextShown {
  fonts: TextFontShown[]; default?: number; canAdd: boolean; texts: TextFileShown[];
  file?: { name: string; line: number }; tokens?: number; over?: TextOver; beyond?: Omit<TextOver, 'tokens'>; more?: number; room?: TextRoomShown;
}

// How far a cart with its text is over each limit of PICO-8 that it is over (m7 review F4): the 8,192 tokens that PICO-8 runs,
// and the compressed bytes and the characters of the code that it exports. A limit that the cart is not over is left out.
export interface TextOver { tokens?: number; bytes?: number; characters?: number }

// The room that the text of a cart takes in an export (m7 room): own, the compressed bytes of the cart's own code; text,
// those that the generated code adds to them; runs, the blank parts of the memory that the export fills with the glyph
// data, none where the code holds the data. tokens: those of the cart's own code as PICO-8 runs it, its included files
// with it but not its generated files, and those of the generated code as it stands, 0 without its numbers (m7 review F4).
// stores: the cart's code calls cstore, so that the export puts nothing into the blank parts (m7 review F3).
export interface TextRoomShown { own: number; text: number; runs: Run[]; tokens: { own: number; text: number }; stores: boolean }

// A place where the code sets a colour, as a view shows it: the file's name, and the line counted from 1.
export interface CodePlaceShown { file: string; line: number }

// What the code says of the palette, as a view shows it: the reading of the code (m5 palette Call 5), with a colour that
// no call sets at the place null, or notRead for a .p8.png and for a .p8 before its first reading. The host finds the
// first setting call, which the last line of the Palette panel opens, in its own reading (import fixes brief 2).
export type CodePaletteShown =
  | { kind: 'set'; values: number[]; places: (CodePlaceShown | null)[] }
  | { kind: 'none' | 'unreadable' | 'needsLs' | 'notRead' };

// What the code says of the transparent colours, as a view shows it (m6 Call 3): the reading of the code, with where it
// makes each colour transparent or opaque, and null for a colour that no call sets; needsLs and notRead as for the
// palette, whose reading needs the same version of PICO-8-LS (m6 Call 2).
export type CodeTransparencyShown =
  | { kind: 'set'; places: ({ file: string; line: number; transparent: boolean } | null)[] }
  | { kind: 'none' | 'unreadable' | 'needsLs' | 'notRead' };

// The palette of a cart as a view draws it, which the view never keeps (m5 palette Call 1). current: the palette tried,
// else the one the code sets, else the standard one. tried: a palette is tried and differs from what shows without it
// (m5 palette Call 7). canWrite: Write to Code can make the code set the palette tried (m5 palette Call 17). transparent:
// the current transparent colours, those tried, else those that the code sets, else the default, and transparencyTried
// whether they are tried and differ from what shows without a try (m6 design 2.2, m6 Call 4).
export interface PaletteData {
  current: number[];
  tried: boolean;
  canWrite: boolean;
  code: CodePaletteShown;
  transparent: boolean[];
  transparencyTried: boolean;
  codeTransparency: CodeTransparencyShown;
}

// What the options of the shared memory show for the parts that they act on (m5 Call 11): the use that those parts have
// in common, which is checked, or none where their uses differ, and the title that names them.
export interface SharedSettingShown { use: PartUse | undefined; title: string }

// A string with {0}, {1}, … gets its values in the webview.
export type StringKey =
  | 'tabSprites'
  | 'tabMap'
  | 'tabSfx'
  | 'tabMusic'
  | 'tabLabel'
  | 'tabText'
  | 'zoom'
  | 'flags'
  | 'sprite'
  | 'noFlags'
  | 'sfx'
  | 'stateEmpty'
  | 'stateMusic'
  | 'stateInstrument'
  | 'stateUnused'
  | 'countMusic'
  | 'countInstrument'
  | 'countUnused'
  | 'countEmpty'
  | 'sfxCount'
  | 'songCount'
  | 'speed'
  | 'waveformInstrument'
  | 'waveformFlag'
  | 'noSongs'
  | 'pattern'
  | 'loopStart'
  | 'loopEnd'
  | 'stop'
  | 'listSeparator'
  | 'flag'
  | 'grid'
  | 'zoomOut'
  | 'zoomIn'
  | 'fit'
  | 'copy'
  | 'copied'
  | 'noSelection'
  | 'spriteBlock'
  | 'position'
  | 'size'
  | 'pixelSize'
  | 'flagsText'
  | 'onMap'
  | 'notOnMap'
  | 'empty'
  | 'spriteZero'
  | 'boundaryTitle'
  | 'boundaryShared'
  | 'cell'
  | 'cells'
  | 'cellsSize'
  | 'cellSprite'
  | 'cellSpriteZero'
  | 'otherCellsUseIt'
  | 'onlyThisCellUsesIt'
  | 'highlight'
  | 'clearHighlight'
  | 'hoverCell'
  | 'visibleCells'
  | 'mapSize'
  | 'filterAll'
  | 'patternOne'
  | 'patternMany'
  | 'channelMany'
  | 'channelOnly'
  | 'pair'
  | 'patternsChannelOne'
  | 'patternsChannelMany'
  | 'appearsIn'
  | 'usesSfx'
  | 'mutedIn'
  | 'instrumentOf'
  | 'instrumentsList'
  | 'loopRange'
  | 'lengthNotes'
  | 'songs'
  | 'songChipLoops'
  | 'songChipStops'
  | 'moreSongs'
  | 'songAt'
  | 'thenBack'
  | 'thenStops'
  | 'channelMutedIn'
  | 'mutedSfx'
  | 'mutedSfxChannel'
  | 'mutedSfxChannels'
  | 'inSongAt'
  | 'loopStartFact'
  | 'loopEndFact'
  | 'stopFact'
  | 'sharedMenuTitle'
  | 'sharedSpritesItem'
  | 'sharedMapItem'
  | 'sharedOtherItem'
  | 'labelTitle'
  | 'cartImageTitle'
  | 'noLabel'
  | 'noLabelTitle'
  | 'labelStep1'
  | 'labelStep2'
  | 'labelStep3'
  | 'runInPico8'
  | 'exportsNeedLabel'
  | 'graphicsUnreadable'
  | 'soundUnreadable'
  | 'labelUnreadable'
  | 'goToLine'
  | 'notCartTitle'
  | 'openAsText'
  | 'readErrorTitle'
  | 'sfxRange'
  | 'moreActions'
  | 'undo'
  | 'paste'
  | 'pasteWhat'
  | 'pasteReplace'
  | 'copyToCart'
  | 'clear'
  | 'moveEarlier'
  | 'moveLater'
  | 'deleteSong'
  | 'play'
  | 'starting'
  | 'playEmptySfx'
  | 'playEmptySfxMany'
  | 'playAllOff'
  | 'selectAll'
  | 'sharedMemoryItem'
  | 'sharedByRow'
  | 'updateMap'
  | 'spritesCount'
  | 'oneSprite'
  | 'mapCellsClip'
  | 'usesSprite'
  | 'usesSprites'
  | 'allCellsEmpty'
  | 'palette'
  | 'currentPalette'
  | 'standardColours'
  | 'hiddenColours'
  | 'colour'
  | 'colourShown'
  | 'noRoomForSheet'
  | 'applyAll'
  | 'applyStandard'
  | 'applyHidden'
  | 'colourUsed'
  | 'colourNotUsed'
  | 'setIn'
  | 'codeSetsColour'
  | 'noPalCall'
  | 'selectColourFirst'
  | 'setByCode'
  | 'codeSetsNone'
  | 'codeUnreadable'
  | 'paletteNeedsLs'
  | 'differsFromCode'
  | 'revert'
  | 'revertToCode'
  | 'revertToStandard'
  | 'writeToCode'
  | 'copyPalCall'
  | 'makeTransparent'
  | 'makeOpaque'
  | 'transparentWhenDrawn'
  | 'madeTransparentIn'
  | 'madeOpaqueIn'
  | 'copyPaltCall'
  | 'transparencyUnreadable'
  | 'showTransparency'
  | 'preset'
  | 'savePreset'
  | 'replacePreset'
  | 'importFromImage'
  | 'chooseImage'
  | 'imageFormats'
  | 'scale'
  | 'scaleValue'
  | 'scaleTip'
  | 'snapToGrid'
  | 'showInPalette'
  | 'mappingLabel'
  | 'colourMapping'
  | 'matchPico8'
  | 'matchCiede2000'
  | 'stripImage'
  | 'stripMapped'
  | 'setByHand'
  | 'resetToAutomatic'
  | 'imageSize'
  | 'imageScaled'
  | 'imageImport'
  | 'imageSprite'
  | 'imageSprites'
  | 'allTransparent'
  | 'transparentTo'
  | 'addFont'
  | 'noFont'
  | 'fontUse'
  | 'getFont'
  | 'fontDefault'
  | 'fontPixels'
  | 'pico8Font'
  | 'moreText'
  | 'tokenCount'
  | 'overTokens'
  | 'overCart'
  | 'overCharacters'
  | 'beyondCart'
  | 'beyondCharacters'
  | 'includedIn'
  | 'byteCount'
  | 'onlyAfter'
  | 'onlyAfterItem'
  | 'notInFont'
  | 'fontNotFound'
  | 'setDefaultFont'
  | 'removeFont'
  | 'addTexts'
  | 'textFiles'
  | 'removeText'
  | 'moreTexts'
  | 'textNotFound'
  | 'textUnreadable'
  | 'textNotUtf8'
  | 'roomTokens'
  | 'roomCode'
  | 'roomShared';

export type WebviewStrings = Record<StringKey, string>;

// What the last copy holds, which the menu's Paste names: the first patterns of its songs, or its sfx, and the file it
// came from. id is that of the copy's result, which a later copy closes.
export type Clip =
  | { id: number; kind: 'songs'; songs: number[]; file: string }
  | { id: number; kind: 'sfx'; sfx: number[]; file: string }
  // The sprites of a copied rectangle that are not empty, and the size of a copied map region.
  | { id: number; kind: 'sprites'; sprites: number[]; file: string }
  | { id: number; kind: 'map'; w: number; h: number; file: string }
  // A copy from an image: how many of its squares are not empty under the palette of the cart it was copied in, and the
  // name of the image's file (m5 image Call 12).
  | { id: number; kind: 'image'; sprites: number; file: string };

// The playback state of a cart view, which comes only from the host. starting covers a play only until the
// ready line of a player that was not yet ready; a ready player says playing at once (Call 10). pattern is
// the pattern music is currently playing (stat(54), Call 4); null when no music plays.
export type Playback =
  | { state: 'stopped' }
  | { state: 'starting'; target: SoundTarget }
  | { state: 'playing'; target: SoundTarget; channels: { sfx: number; note: number }[]; pattern: number | null };

// The result of an operation of the sound tabs, of the Sprites and Map tabs or of the Text page, which the host words.
// It takes the place of the three lines of the info bar of its tab until the next selection, a click on a tile, Escape
// or the next operation, or for a refusal a show of other uses (m5 Call 10): line 1 the summary, after a check for an
// operation done or a warning for one refused, line 2 what changed with it and line 3 the numbering and what was not
// checked. id names the operation for Undo, for the places in code that a part of kind code lists and for the button of
// a part of kind fix. call, if any, follows the summary as a button that copies it. select is what the selection
// becomes, as it follows what moved or what a paste placed, and the view shows its tab; null selects nothing, as after
// Delete Song, and none keeps the selection (design 7.6, Call 27).
// version, on the result of an operation that could edit the cart, is the version of the cart's document that select
// names: the one the edit gave it, or the one it had where the edit changed only other files or nothing; the view
// applies select once it shows that version or a later one, and at once without a version.
export interface OperationResult {
  id: number;
  tab: ResultTab;
  outcome: 'done' | 'refused';
  summary: string;
  call?: string;
  changed: InfoPart[];
  notes: InfoPart[];
  undo: boolean;
  select?: SoundTarget | ArtTarget | null;
  version?: number;
}

// version is that of the cart's document that the data of a show was read from, 0 for a .p8.png. clipboard says what a
// paste would place, or null for nothing, as the host reads the line that a copy wrote to the system clipboard. undoable
// is the id of the operation that Undo would undo, or null while none can be (design 6.2).
export type HostMessage =
  | { type: 'show'; data: ViewData; strings: WebviewStrings; version: number }
  | { type: 'notCart'; message: string; format: ViewData['format']; strings: WebviewStrings }
  | { type: 'readError'; message: string; strings: WebviewStrings }
  | { type: 'reveal'; target: RevealTarget }
  | { type: 'result'; result: OperationResult }
  | { type: 'clipboard'; holds: Clip | null }
  | { type: 'undoable'; id: number | null }
  // The image last chosen in the view, which the host keeps while the view lives and posts again after the first show
  // that follows a ready: id is that of its choice, name the file's name and data the file's bytes in base64 (m5 image
  // Call 3).
  | { type: 'image'; id: number; name: string; data: string }
  | { type: 'playback'; playback: Playback };

// setParts comes from the options of the shared memory and sets the use of the parts it names (m5 Call 10). run,
// goToLine and openAsText come from the buttons of the empty label and of the notices; line counts from 1. The
// rest come from the sound tabs and from Sprites and Map, and the host answers each operation that it runs to its end
// with a result, but not one that the person cancels in its question or that finds nothing to do, and not play or stop,
// which the host answers with playback. A paste with nothing selected places what the clipboard holds where design 2.4
// puts it, and tab is the tab it was asked on. Songs are indexes into the analysis (Call 17). undo, fix and showPlaces
// name the operation of a result; installLs comes from its link. A message that writes names the version of the show
// that the view acted on, and the host ignores it once the cart has another, as when an earlier message's edit has
// moved what this one names. undo names none: it acts on no selection, and the host checks the versions that its own
// edit left (Call 21), so an Undo sent before the view shows the edit still undoes it. play names the version of the
// show it was sent from; the host ignores a play whose version is not the document's, since the target counts songs and
// sfx as that show had them, and a play on a newer text would play and mark something other than the selection
// (Call 11). stop names none: it acts on no selection and stops whatever this view plays.
// setPanel expands or collapses a panel under the sheet for the cart (m5 palette Call 10). tryColour and tryAll name a
// change of the cart's palette, not the palette, which the host applies to the palette it has: entry is the entry of the
// current palette, colour one of the 32, and hidden picks colours 128–143 over 0–15 (m5 palette Call 8); tryTransparent
// so names a change of its transparent colours, entry made transparent or opaque (m6 Calls 4 and 8); and revertPalette
// gives up both tries. showPaletteCode opens the code where it sets the colour, with palt where it makes the colour
// transparent or opaque, or without a colour the first call that sets the palette or a transparent colour (m5 palette
// Calls 13 and 14, m6 Calls 5 and 7). writePalette writes the palette tried to the code, and names the version of the
// show as every message that writes does; copyPalCall copies the pal call of the current palette, and copyPaltCall the
// palt calls of the current transparent colours (m5 palette Calls 17 and 19, m6 Call 6). setMatching sets how the
// colours of an image are mapped, and setShowTransparency whether the transparent colours show as a chequered ground,
// each for every cart (import fixes brief 1, m6 Call 9). setMapping sets the entry of a colour of 24 bits by hand for
// the cart, or with null takes it away, so that the colour takes the entry of the method again (m6 brief 9). savePreset
// stores the current palette in a slot of the presets, empty or saved, and clearPreset empties it, each an operation
// that Undo can undo; tryPreset tries the colours of a saved slot as tryAll tries a group; slot counts from 0 (m6 Calls
// 15 and 16).
export type ViewMessage =
  | { type: 'ready' }
  | { type: 'setParts'; parts: number[]; use: PartUse }
  | { type: 'setMapFollows'; on: boolean }
  | { type: 'setPanel'; panel: SheetPanel; expanded: boolean }
  | { type: 'tryColour'; entry: number; colour: number }
  | { type: 'tryAll'; hidden: boolean }
  | { type: 'revertPalette' }
  | { type: 'showPaletteCode'; colour?: number; palt?: true }
  | { type: 'writePalette'; version: number }
  | { type: 'copyPalCall' }
  | { type: 'tryTransparent'; entry: number; transparent: boolean }
  | { type: 'copyPaltCall' }
  | { type: 'setMatching'; matching: Matching }
  | { type: 'setMapping'; rgb: number; entry: number | null }
  | { type: 'setShowTransparency'; on: boolean }
  | { type: 'savePreset' | 'clearPreset' | 'tryPreset'; slot: number }
  | { type: 'copy'; text: string }
  | { type: 'run' }
  | { type: 'goToLine'; line: number }
  | { type: 'openAsText' }
  // chooseImage opens the dialog of Choose Image…, and imageFailed names an image that the view could not decode, which
  // the host forgets (m5 image Calls 2 and 3).
  | { type: 'chooseImage' }
  | { type: 'imageFailed'; id: number }
  // A copy of a selection of the image, and its drop on the sheet, which pastes it at the sprite to: each names the image
  // by its id, the source pixel of the block's top left, its size in squares, 1–16 each way, its 8w × 8h pixels of red,
  // green, blue and alpha in base64, as the source picture has them, and the strip of the whole picture (m5 image Calls
  // 12 and 14, m6 Call 11).
  | { type: 'copyImage'; id: number; x: number; y: number; w: number; h: number; pixels: string; strip: number[] }
  | { type: 'pasteImage'; id: number; x: number; y: number; w: number; h: number; pixels: string; strip: number[]; to: number; version: number }
  | { type: 'copySound'; target: SoundTarget }
  | { type: 'paste'; tab: EditTab; at?: SoundTarget | ArtTarget; replace: boolean; version: number }
  | { type: 'copyToCart'; target: SoundTarget | ArtTarget }
  // The operations of the Sprites and Map tabs: a copy of a rectangle of sprites or of cells, its clearing, and the move
  // of a rectangle of sprites whose top left sprite becomes sprite to.
  | { type: 'copyArt'; target: ArtTarget }
  | { type: 'clearArt'; target: ArtTarget; version: number }
  | { type: 'moveSprites'; rect: Rect; to: number; version: number }
  | { type: 'moveSfx'; sfx: number[]; to: number; version: number }
  | { type: 'moveSong'; song: number; to: number; version: number }
  | { type: 'swapSong'; song: number; with: 'earlier' | 'later'; version: number }
  | { type: 'clearSfx'; sfx: number[]; version: number }
  | { type: 'deleteSong'; song: number; version: number }
  | { type: 'undo'; id: number }
  | { type: 'fix'; id: number; version: number }
  | { type: 'showPlaces'; id: number; unchecked?: true }
  | { type: 'installLs' }
  | { type: 'play'; target: SoundTarget; version: number }
  | { type: 'stop' }
  // The Text page (m7 flow Call 10): Add Font… opens the dialog of a font file; removeFont, setDefaultFont and setFontOnly
  // change the cart's fonts, each named by its code; addTexts opens the dialog of Add Text File…, and removeText takes the text
  // file of this name in the record off it; showInclude opens the cart at the line that includes its generated file;
  // showFontGuide opens the documentation on pixel fonts.
  | { type: 'addFont' }
  | { type: 'removeFont' | 'setDefaultFont'; code: number }
  | { type: 'setFontOnly'; code: number; only: boolean }
  | { type: 'addTexts' }
  | { type: 'removeText'; file: string }
  | { type: 'showInclude' }
  | { type: 'showFontGuide' };
