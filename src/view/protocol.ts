import type { SharedRegion } from '../cart/cart';
import type { CartAnalysis } from '../analysis/usage';

export type TabId = 'sprites' | 'map' | 'sfx' | 'music' | 'label';

// On the sprite sheet x and y count columns and rows of sprites, 0–15; on the map they count cells.
export type Rect = { x: number; y: number; w: number; h: number };

export type MusicSelection = { kind: 'song'; song: number } | { kind: 'pattern'; pattern: number };

export type RevealTarget = { tab: 'sprites'; sprite: number } | { tab: 'sfx'; sfx: number } | { tab: 'music'; pattern: number };

type RevealField<T extends RevealTarget['tab']> = Exclude<keyof Extract<RevealTarget, { tab: T }>, 'tab'>;

const REVEAL_RANGES: { [T in RevealTarget['tab']]: { field: RevealField<T>; count: number } } = {
  sprites: { field: 'sprite', count: 256 },
  sfx: { field: 'sfx', count: 64 },
  music: { field: 'pattern', count: 64 },
};

export function isRevealTarget(value: unknown): value is RevealTarget {
  if (typeof value !== 'object' || value === null) return false;
  const target = value as Record<string, unknown>;
  if (typeof target.tab !== 'string' || !Object.hasOwn(REVEAL_RANGES, target.tab)) return false;
  const { field, count } = REVEAL_RANGES[target.tab as RevealTarget['tab']];
  const index = target[field];
  return Number.isInteger(index) && (index as number) >= 0 && (index as number) < count;
}

export type LabelData = { kind: 'indexes'; data: string } | { kind: 'image'; dataUri: string } | { kind: 'none' } | { kind: 'unreadable' };

// memory and the indexes of a label are base64.
export interface ViewData {
  fileName: string;
  format: 'p8' | 'p8png';
  memory: string;
  label: LabelData;
  notices: { graphics?: string; sound?: string; label?: string };
  shared: SharedRegion;
  analysis: CartAnalysis;
}

// A string with {0}, {1}, … gets its values in the webview.
export type StringKey =
  | 'sharedRegion'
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
  | 'cellHover'
  | 'selectHint'
  | 'flagList'
  | 'noFlags'
  | 'mapCells'
  | 'codeNotChecked'
  | 'mapCell'
  | 'column'
  | 'row'
  | 'tile'
  | 'sfx'
  | 'sfxHint'
  | 'waveform'
  | 'stateEmpty'
  | 'stateMusic'
  | 'stateInstrument'
  | 'stateUnused'
  | 'speed'
  | 'loop'
  | 'length'
  | 'noLoop'
  | 'waveformInstrument'
  | 'instruments'
  | 'noInstruments'
  | 'usedAsInstrumentBy'
  | 'patterns'
  | 'inSong'
  | 'outsideSongs'
  | 'muted'
  | 'noPattern'
  | 'songRange'
  | 'songPattern'
  | 'loops'
  | 'stops'
  | 'songSfx'
  | 'noSongs'
  | 'musicHint'
  | 'pattern'
  | 'emptyPattern'
  | 'channel'
  | 'loopStart'
  | 'loopEnd'
  | 'stop'
  | 'notInSong'
  | 'noLabel'
  | 'listSeparator'
  | 'factSeparator'
  | 'flag'
  | 'grid'
  | 'zoomOut'
  | 'zoomIn'
  | 'fit'
  | 'copy'
  | 'copied'
  | 'hintSprites'
  | 'spriteBlock'
  | 'position'
  | 'size'
  | 'pixelSize'
  | 'blockPosition'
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
  | 'hintMap'
  | 'cell'
  | 'cells'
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
  | 'hintSfx'
  | 'filterAll'
  | 'patternOne'
  | 'patternMany'
  | 'channelOne'
  | 'channelMany'
  | 'channelOnly'
  | 'pair'
  | 'mutedIn'
  | 'playsInstrument'
  | 'instrumentOf'
  | 'loopRange'
  | 'lengthNotes'
  | 'hintMusic'
  | 'songs'
  | 'songChipLoops'
  | 'songChipStops'
  | 'songAt'
  | 'thenBack'
  | 'thenStops'
  | 'channelMutedIn'
  | 'channelMuted'
  | 'sfxList'
  | 'instrumentList'
  | 'inSongAt'
  | 'loopStartFact'
  | 'loopEndFact'
  | 'stopFact'
  | 'sharedStatus'
  | 'sharedMenuTitle'
  | 'sharedUndecidedItem'
  | 'sharedUndecidedDesc'
  | 'sharedSpritesItem'
  | 'sharedSpritesDesc'
  | 'sharedMapItem'
  | 'sharedMapDesc'
  | 'labelHint'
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
  | 'openAsText';

export type WebviewStrings = Record<StringKey, string>;

export type HostMessage =
  | { type: 'show'; data: ViewData; strings: WebviewStrings }
  | { type: 'notCart'; message: string; strings: WebviewStrings }
  | { type: 'reveal'; target: RevealTarget };

export type ViewMessage =
  | { type: 'ready' }
  | { type: 'setShared'; shared: SharedRegion };
