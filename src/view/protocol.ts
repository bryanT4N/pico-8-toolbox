import type { SharedRegion } from '../cart/cart';
import type { CartAnalysis } from '../analysis/usage';

export type TabId = 'sprites' | 'map' | 'sfx' | 'music' | 'label';

export type RevealTarget = { tab: 'sprites'; sprite: number } | { tab: 'sfx'; sfx: number } | { tab: 'music'; pattern: number };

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
  | 'code'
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
  | 'noLabel';

export type WebviewStrings = Record<StringKey, string>;

export type HostMessage =
  | { type: 'show'; data: ViewData; strings: WebviewStrings }
  | { type: 'notCart'; message: string; strings: WebviewStrings }
  | { type: 'reveal'; target: RevealTarget };

export type ViewMessage = { type: 'ready' } | { type: 'showCode' } | { type: 'setShared'; shared: SharedRegion };
