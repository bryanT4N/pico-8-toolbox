import type { CodeRegion, SharedRegion } from '../cart/cart';
import type { CartAnalysis } from '../analysis/usage';

export type TabId = 'sprites' | 'map' | 'sfx' | 'music' | 'label';

// On the sprite sheet x and y count columns and rows of sprites, 0–15; on the map they count cells.
export type Rect = { x: number; y: number; w: number; h: number };

// songs is a selection of two songs or more, in ascending order.
export type MusicSelection = { kind: 'song'; song: number } | { kind: 'pattern'; pattern: number } | { kind: 'songs'; songs: number[] };

export type RevealTarget = { tab: 'sprites'; sprite: number } | { tab: 'sfx'; sfx: number } | { tab: 'music'; selection: MusicSelection };

// What a sound operation reads its sfx or songs from, and what it selects when it is done; songs are indexes into the
// analysis.
export type SoundTarget = { tab: 'sfx'; sfx: number[] } | { tab: 'music'; selection: MusicSelection };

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

// memory and the indexes of a label are base64. shared is the region that the view draws: the setting, or while the
// setting is Not set, the region that the code shows, if any.
export interface ViewData {
  fileName: string;
  format: 'p8' | 'p8png';
  memory: string;
  label: LabelData;
  notices: { graphics?: Notice; sound?: Notice; label?: Notice };
  shared: SharedRegion;
  sharedSetting: SharedRegion;
  sharedFromCode?: CodeRegion;
  analysis: CartAnalysis;
}

// What the status item of the shared memory shows.
export interface SharedStatus { setting: SharedRegion; fromCode?: CodeRegion }

// A string with {0}, {1}, … gets its values in the webview.
export type StringKey =
  | 'sharedSprites'
  | 'sharedMap'
  | 'sharedUndecided'
  | 'tabSprites'
  | 'tabMap'
  | 'tabSfx'
  | 'tabMusic'
  | 'tabLabel'
  | 'zoom'
  | 'flags'
  | 'sprite'
  | 'noFlags'
  | 'sfx'
  | 'stateEmpty'
  | 'stateMusic'
  | 'stateInstrument'
  | 'stateUnused'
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
  | 'mapCellsOne'
  | 'mapCellsMany'
  | 'notOnMap'
  | 'empty'
  | 'spriteZero'
  | 'sharedRows'
  | 'boundaryTitle'
  | 'boundaryShared'
  | 'boundaryMap'
  | 'cell'
  | 'cells'
  | 'cellsSize'
  | 'cellSprite'
  | 'cellSpriteZero'
  | 'sameSpriteOne'
  | 'sameSpriteMany'
  | 'highlight'
  | 'clearHighlight'
  | 'hoverCell'
  | 'visibleCells'
  | 'mapSize'
  | 'rowsBelow'
  | 'filterAll'
  | 'patternOne'
  | 'patternMany'
  | 'channelMany'
  | 'channelOnly'
  | 'pair'
  | 'patternsChannelOne'
  | 'patternsChannelMany'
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
  | 'sharedStatus'
  | 'sharedFromCode'
  | 'sharedMenuTitle'
  | 'sharedUndecidedItem'
  | 'sharedUndecidedDesc'
  | 'sharedUndecidedFromCode'
  | 'sharedSpritesItem'
  | 'sharedSpritesDesc'
  | 'sharedMapItem'
  | 'sharedMapDesc'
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
  | 'readErrorTitle';

export type WebviewStrings = Record<StringKey, string>;

export type HostMessage =
  | { type: 'show'; data: ViewData; strings: WebviewStrings }
  | { type: 'notCart'; message: string; format: ViewData['format']; strings: WebviewStrings }
  | { type: 'readError'; message: string; strings: WebviewStrings }
  | { type: 'reveal'; target: RevealTarget };

// run, goToLine and openAsText come from the buttons of the empty label and of the notices; line counts from 1.
export type ViewMessage =
  | { type: 'ready' }
  | { type: 'setShared'; shared: SharedRegion }
  | { type: 'copy'; text: string }
  | { type: 'run' }
  | { type: 'goToLine'; line: number }
  | { type: 'openAsText' };
