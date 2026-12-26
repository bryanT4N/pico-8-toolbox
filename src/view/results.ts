import * as path from 'path';
import { detectSongs, songIndexOf } from '../analysis/music';
import { isEmptySfx } from '../analysis/sfx';
import { analyzeSound } from '../analysis/usage';
import type { ImageClip } from '../art/clip';
import type { Action, EditRefusal } from '../cart/refusal';
import type { CodeEdit } from '../code/codeEdit';
import type { Call } from '../code/ls';
import type { Arranged } from '../sound/arrange';
import { mappingRuns } from '../sound/moves';
import type { Pasted, SoundClip } from '../sound/paste';
import type { Refusal } from '../sound/refusal';
import { ascending, span } from '../sound/slots';
import type { FontRefusal } from '../text/font';
import { format, imageSelectionTitle, list, listItems, ranges, runText, songsTarget, text, textFaults } from './describe';
import type { InfoPart, InfoTarget, ListItem } from './describe';
import type { FontChange } from './fontChanges';
import type { Clip, EditTab, OperationResult, ResultTab, SoundTarget, TextFileShown } from './protocol';
import type { resultStrings } from './strings';

export type ResultStrings = ReturnType<typeof resultStrings>;

// What an operation found in code (design 5, Call 18). none: it does not depend on code. absent: PICO-8-LS is not
// installed, and unread: it gave no answer. checked: the literals rewritten, the calls that could reach a changed slot
// but whose argument has no value, and whether some code could not be read.
export type CodeNote =
  | { kind: 'none' }
  | { kind: 'absent' } | { kind: 'unread' }
  | { kind: 'checked'; edits: CodeEdit[]; unnumbered: Call[]; partial: boolean };

// What an operation did or why it was not done, for wordResult. songs of a move or a swap are the first patterns of the
// songs before it, the selected song first; what a replace of sfx affects: the songs, as indexes into the analysis,
// which the replace leaves as it was, the sfx that play an overwritten one as an instrument, and the calls in code to
// either; sfx of a clear are those it cleared, and selected those it was asked to clear; song of a deleted song is its
// first pattern, and silenced the music calls that it left playing nothing. Each operation done but a copy carries what
// it found in code, as a clear or a delete cannot tell, without PICO-8-LS, whether code still plays what it removed, and
// its result has to say so. undone is the Undo of an operation of tab.
export type Outcome =
  | { kind: 'copied'; clip: SoundClip }
  | { kind: 'pasted'; clip: SoundClip; pasted: Pasted; code: CodeNote }
  | { kind: 'replaced'; clip: SoundClip; pasted: Pasted; affected: Affected; code: CodeNote }
  | { kind: 'movedSfx'; selected: number[]; arranged: Arranged; code: CodeNote }
  | { kind: 'movedSong' | 'swappedSongs'; songs: number[]; arranged: Arranged; code: CodeNote }
  | { kind: 'cleared'; sfx: number[]; selected: number[]; code: CodeNote }
  | { kind: 'deletedSong'; song: number; cleared: number[]; silenced: Call[]; code: CodeNote }
  | { kind: 'undone'; tab: ResultTab }
  | { kind: 'refused'; tab: EditTab; action: Action; refusal: Refusal };

export interface Affected { songs: number[]; sfx: number[]; calls: number }

export type Words = Pick<OperationResult, 'summary' | 'call' | 'changed' | 'notes'>;

const isRun = (numbers: readonly number[]) => numbers.every((n, i) => n === numbers[0] + i);
// A map of a move holds only the slots that moved.
const after = (map: ReadonlyMap<number, number>, slot: number) => map.get(slot) ?? slot;
// The tab of what a copy of either family holds; a copy from an image holds sprites (m5 image Call 12).
export const tabOf = (clip: { kind: Clip['kind'] }): EditTab => (clip.kind === 'songs' ? 'music' : clip.kind === 'image' ? 'sprites' : clip.kind);

// A link to an sfx of a group selects the whole group (design 7.6, Call 25).
const sfxGroup = (all: readonly number[]) => (sfx: number): InfoTarget => (all.length > 1 ? { tab: 'sfx', sfx, all: [...all] } : { tab: 'sfx', sfx });

function sfxList(template: string, numbers: readonly number[]): InfoPart[] {
  const all = ascending(numbers);
  return list(template, all, sfxGroup(all));
}

// A group of patterns selects the songs of memory that hold its patterns; a group in no song is words alone.
function patternList(template: string, patterns: readonly number[], memory: Uint8Array, strings: ResultStrings): InfoPart[] {
  if (patterns.length === 0) return [];
  const songs = songsTarget(detectSongs(memory), patterns);
  return songs === undefined ? [text(format(template, ranges(patterns, strings.listSeparator)))] : list(template, patterns, () => songs);
}

// The runs of one group inside a list of several, the first carrying the group's words, as 'SFX {0}' carries 20–23 in
// 'added patterns 16–19, SFX 20–23'.
function groupItems(template: string, numbers: readonly number[], target: (first: number) => InfoTarget): ListItem[] {
  return listItems(numbers, target).map((item, i) => (i === 0 ? { ...item, template } : item));
}

// The name of a file from its URI, which vscode.Uri.toString() writes with escapes.
export function fileName(uri: string): string {
  const name = uri.slice(uri.lastIndexOf('/') + 1);
  try {
    return decodeURIComponent(name);
  } catch {
    return name;
  }
}

// A call as the result names it: its literal, its file and its line counted from 1.
const callPlace = (call: Call, slot: number): [number, string, number] =>
  [call.args[0]?.value ?? slot, fileName(call.file), call.range.start.line + 1];

// The words for count places in code, as a result and a question before a clear give them.
export const placesCount = (count: number, strings: ResultStrings) => format(count === 1 ? strings.placeInCode : strings.placesInCode, count);

// The link that lists the places in code. Its words are template with the count at {0}, and all of them are the link.
export function placesInCode(id: number, count: number, strings: ResultStrings, template = '{0}'): InfoPart[] {
  return count > 0 ? [{ kind: 'code', text: format(template, placesCount(count, strings)), id }] : [];
}

// The literals that an operation rewrote in code, which its places in code count.
export const editCount = (code: CodeNote) => (code.kind === 'checked' ? code.edits.length : 0);

// The words for count patterns, with their numbers at {0}, as any list of patterns in a result or in a dialog names them.
export const patternsTemplate = (count: number, strings: ResultStrings) => (count === 1 ? strings.pattern : strings.patterns);

// Line 3 says what was not checked in code: the calls, as a link that lists them, and the code that PICO-8-LS could not
// read, or all of it, with the link that installs PICO-8-LS where it is missing (design 5).
export function codeNotes(id: number, code: CodeNote, strings: ResultStrings): InfoPart[] {
  switch (code.kind) {
    case 'none': return [];
    case 'absent': return [text(strings.codeNotChecked), { kind: 'install', text: strings.installLs }];
    case 'unread': return [text(strings.codeNotChecked)];
    case 'checked': {
      const count = code.unnumbered.length;
      const calls: InfoPart[] = count === 0 ? []
        : [{ kind: 'code', text: format(count === 1 ? strings.notCheckedOne : strings.notCheckedMany, count), id, unchecked: true }];
      return [...calls, ...(code.partial ? [text(strings.codePartlyRead)] : [])];
    }
  }
}

// Pairs of source and target numbers as runs: '0–3 → 16–19, 12 → 21'.
function mapping(pairs: readonly (readonly [number, number])[], strings: ResultStrings): string {
  return mappingRuns(pairs).map(run => format(strings.mapping, runText(run.from), runText(run.to))).join(strings.listSeparator);
}

// The numbers that the placement changed, patterns before sfx (design 2.5). Only a paste chose every number, so only a
// paste says that it kept them all.
function renumbering(patterns: Iterable<readonly [number, number]>, sfx: Iterable<readonly [number, number]>, strings: ResultStrings,
  sayKept: boolean): InfoPart[] {
  const changed = (pairs: Iterable<readonly [number, number]>) => [...pairs].filter(([from, to]) => from !== to);
  const patternPairs = changed(patterns), sfxPairs = changed(sfx);
  const parts = [
    ...(patternPairs.length > 0 ? [format(patternsTemplate(patternPairs.length, strings), mapping(patternPairs, strings))] : []),
    ...(sfxPairs.length > 0 ? [format(strings.sfx, mapping(sfxPairs, strings))] : []),
  ];
  if (parts.length === 0) return sayKept ? [text(strings.sameNumbers)] : [];
  parts[0] = format(strings.renumbered, parts[0]);
  return parts.map(text);
}

// The new patterns and sfx as one list, each group selecting itself: the patterns select the songs placed on them.
function addedPart(pasted: Pasted, strings: ResultStrings): InfoPart[] {
  const { patterns, sfx } = pasted.added;
  const songs = songsTarget(detectSongs(pasted.memory), patterns);
  if (patterns.length > 0 && songs === undefined) throw new Error('the patterns of a paste lie in no song');
  const items = [
    ...(songs === undefined ? [] : groupItems(patternsTemplate(patterns.length, strings), patterns, () => songs)),
    ...groupItems(strings.sfx, sfx, sfxGroup(sfx)),
  ];
  return items.length > 0 ? [{ kind: 'list', template: strings.added, items }] : [];
}

function reusedParts({ instruments, sfx }: Pasted['reused'], strings: ResultStrings): InfoPart[] {
  return [...sfxList(instruments.length === 1 ? strings.reusedInstrument : strings.reusedInstruments, instruments), ...sfxList(strings.reusedSfx, sfx)];
}

// The two sides of moves of sfx, run by run, so that each source lines up with its target: '3, 5' to '40, 41' (design
// 2.7).
function moveSides(pairs: Iterable<readonly [number, number]>): { from: [number, number][]; to: [number, number][] } {
  const runs = mappingRuns(pairs);
  return { from: runs.map(run => run.from), to: runs.map(run => run.to) };
}

// The moves that the fix made before the paste (design 2.7), linking where the sfx went.
function fixMovesPart(moved: Arranged | undefined, strings: ResultStrings): InfoPart[] {
  if (moved === undefined || moved.sfx.size === 0) return [];
  const { from, to } = moveSides(moved.sfx);
  const group = sfxGroup(ascending(moved.sfx.values()));
  const template = format(strings.movedFirst, from.map(runText).join(strings.listSeparator), '{0}');
  return [{ kind: 'list', template, items: to.map(run => ({ text: runText(run), target: group(run[0]) })) }];
}

function copied(clip: SoundClip, strings: ResultStrings): Words {
  const { contents } = clip;
  const sfxText = ranges(clip.sfx, strings.listSeparator);
  const summary = clip.kind === 'songs'
    ? (clip.songs.length === 1 ? format(strings.copiedSong, clip.songs[0].first) : format(strings.copiedSongs, clip.songs.length))
    : (isRun(clip.sfx) ? format(strings.copiedSfx, sfxText) : format(strings.copiedSfxMany, clip.sfx.length));
  const base = clip.kind === 'songs'
    ? format(contents.patterns.length === 1 ? strings.patternsAndSfxOne : strings.patternsAndSfx, contents.patterns.length, contents.sfx.length)
    : format(strings.sfx, sfxText);
  // A part has one list of links: the instruments that the copy carries besides what was selected, which the view
  // shows nowhere else, or else the copied sfx.
  const instruments = contents.instruments.filter(s => !clip.sfx.includes(s));
  const changed = instruments.length > 0
    ? sfxList(format(instruments.length === 1 ? strings.withInstrument : strings.withInstruments, base, '{0}'), instruments)
    : clip.kind === 'sfx' ? sfxList(strings.sfx, clip.sfx) : [text(base)];
  return { summary, changed, notes: [] };
}

// The call of the one song or sfx that the operation placed (design 2.5).
function pastedWords(clip: SoundClip, pasted: Pasted, strings: ResultStrings): Pick<Words, 'summary' | 'call'> {
  if (clip.kind === 'songs') {
    return clip.songs.length === 1
      ? { summary: strings.pastedSong, call: `music(${after(pasted.patterns, clip.songs[0].first)})` }
      : { summary: format(strings.pastedSongs, clip.songs.length) };
  }
  return clip.sfx.length === 1
    ? { summary: strings.pastedSfxOne, call: `sfx(${after(pasted.sfx, clip.sfx[0])})` }
    : { summary: format(strings.pastedSfxMany, clip.sfx.length) };
}

// The moves of the fix and the literals they changed come first, as nothing else shows them.
function pastedResult(id: number, clip: SoundClip, pasted: Pasted, code: CodeNote, strings: ResultStrings): Words {
  return {
    ...pastedWords(clip, pasted, strings),
    changed: [
      ...fixMovesPart(pasted.moved, strings),
      ...placesInCode(id, editCount(code), strings),
      ...addedPart(pasted, strings),
      ...reusedParts(pasted.reused, strings),
    ],
    notes: [...renumbering(pasted.patterns, pasted.sfx, strings, true), ...codeNotes(id, code, strings)],
  };
}

// A replace removes before it adds, and line 2 says so in that order (design 7.6): a song's sfx that nothing uses any
// more and the patterns it overwrote; for sfx, the songs, the sfx that play them as instruments and the places in code
// that now play the new ones (design 2.6). The numbers the person chose to replace are not a renumbering: the song keeps
// the old one's place, and the copied sfx take the selected numbers. Line 1 gives the call of one song or one sfx, as
// after a paste (design 2.5).
function replacedResult(id: number, clip: SoundClip, pasted: Pasted, affected: Affected, code: CodeNote, strings: ResultStrings): Words {
  const { replaced } = pasted;
  if (replaced === undefined) throw new Error('a replace names what it replaced');
  const adds = [...addedPart(pasted, strings), ...reusedParts(pasted.reused, strings)];
  if ('song' in replaced) {
    const length = clip.songs[0].last - clip.songs[0].first + 1, before = replaced.before[1] - replaced.before[0] + 1;
    // A longer song has two patterns at least, as the old one had one at least.
    const template = length > before ? format(strings.patternsMore, '{0}', length - before)
      : length < before ? format(length === 1 ? strings.patternFewer : strings.patternsFewer, '{0}', before - length) : patternsTemplate(length, strings);
    return {
      summary: strings.replacedSong,
      call: `music(${replaced.song})`,
      changed: [
        ...sfxList(strings.clearedUnused, pasted.cleared),
        ...patternList(template, span(replaced.song, replaced.song + length - 1), pasted.memory, strings),
        ...adds,
      ],
      notes: [...renumbering([], pasted.sfx, strings, false), ...sfxList(strings.keptSfx, pasted.kept), ...codeNotes(id, code, strings)],
    };
  }
  // A replace changes no code, so the places in code that play the new sfx stay under affected, which the songs and then
  // the sfx open when there are any.
  const songs = detectSongs(pasted.memory);
  const items: ListItem[] = [
    ...affected.songs.map((song): ListItem => ({ text: format(strings.theSongAt, songs[song].first), target: { tab: 'music', selection: { kind: 'song', song } } })),
    ...groupItems(strings.sfx, affected.sfx, sfxGroup(affected.sfx)),
  ];
  const affects: InfoPart[] = items.length === 0 ? placesInCode(id, affected.calls, strings, strings.affected)
    : [{ kind: 'list', template: strings.affected, items }, ...placesInCode(id, affected.calls, strings)];
  return {
    summary: format(strings.replacedSfx, ranges(replaced.sfx, strings.listSeparator)),
    ...(replaced.sfx.length === 1 ? { call: `sfx(${replaced.sfx[0]})` } : {}),
    changed: [...affects, ...adds],
    notes: [...renumbering([], [...pasted.sfx].filter(([source]) => !clip.sfx.includes(source)), strings, false), ...codeNotes(id, code, strings)],
  };
}

// What a move of sfx rewrote besides the sfx, as words: the patterns that play a moved one, on a channel on or off, then
// the sfx whose notes play a moved one as an instrument (design 4.1); undefined where it rewrote neither.
function rewritten(arranged: Arranged, strings: ResultStrings): string | undefined {
  const moved = [...arranged.sfx.values()];
  if (moved.length === 0) return undefined;
  const { sfx } = analyzeSound(arranged.memory);
  const patterns = ascending(moved.flatMap(s => [...sfx[s].patterns, ...sfx[s].mutedPatterns]));
  const instruments = ascending(moved.filter(s => s < 8).flatMap(s => sfx[s].usedAsInstrumentBy));
  const sep = strings.listSeparator;
  const named = [
    ...(patterns.length > 0 ? [format(patternsTemplate(patterns.length, strings), ranges(patterns, sep))] : []),
    ...(instruments.length > 0 ? [format(strings.sfx, ranges(instruments, sep))] : []),
  ];
  return named.length > 0 ? named.join(sep) : undefined;
}

// The sentence of what a move of sfx updated with them, as that of a move of sprites (alsoUpdated of artResults.ts):
// what it rewrote in the cart's sound and the literals that changed in code, the link that lists them standing inside
// the sentence. A code part holds one link, so what it rewrote in the sound is words.
function sfxAlsoUpdated(id: number, sound: string | undefined, edits: number, strings: ResultStrings): InfoPart[] {
  if (edits === 0) return sound === undefined ? [] : [text(format(strings.alsoUpdatedSound, sound))];
  const template = sound === undefined ? strings.alsoUpdatedSoundCode : format(strings.alsoUpdatedSoundAnd, sound, '{0}');
  return [{ kind: 'code', text: placesCount(edits, strings), id, template }];
}

// Selected sfx in a row that land apart from where they were, on slots that held sfx, swap with those (design 4.1); the
// slots they leave then hold what was there. Otherwise they move, and scattered sfx gather.
function movedSfxResult(id: number, selected: number[], arranged: Arranged, code: CodeNote, strings: ResultStrings): Words {
  const to = after(arranged.sfx, selected[0]);
  const landing = span(to, to + selected.length - 1);
  const run = isRun(selected);
  const swap = run && !landing.some(s => selected.includes(s)) && selected.some(s => !isEmptySfx(arranged.memory, s));
  const from = ranges(selected, strings.listSeparator), onto = ranges(landing, strings.listSeparator);
  const summary = !run ? format(strings.movedSfxMany, selected.length) : swap ? format(strings.swappedSfx, from, onto) : format(strings.movedSfx, from, onto);
  return {
    summary,
    ...(run && !swap && selected.length === 1 ? { call: `sfx(${to})` } : {}),
    changed: sfxAlsoUpdated(id, rewritten(arranged, strings), editCount(code), strings),
    notes: codeNotes(id, code, strings),
  };
}

// A song moves with its own patterns, so only the music literals change with it (design 4.3), and line 2 names them in
// a sentence of the form of a move of sfx.
function movedSongsResult(id: number, kind: 'movedSong' | 'swappedSongs', songs: number[], arranged: Arranged, code: CodeNote,
  strings: ResultStrings): Words {
  const first = after(arranged.patterns, songs[0]);
  const edits = editCount(code);
  return {
    ...(kind === 'movedSong'
      ? { summary: format(strings.movedSong, first), call: `music(${first})` }
      : { summary: format(strings.swappedSongs, ...ascending(songs)) }),
    changed: edits === 0 ? [] : [{ kind: 'code', text: placesCount(edits, strings), id, template: strings.alsoUpdatedMusicCode }],
    notes: codeNotes(id, code, strings),
  };
}

// What would play differently: a song or a music literal, another song wherever the pasted one goes, or the copied song
// itself (design 3.4, Call 10).
function playsDifferently({ action, cause, entry, at }: Extract<Refusal, { kind: 'playsDifferently' }>, strings: ResultStrings): string {
  if (cause === 'copy') return action === 'replace' ? strings.newSongChanges : at === undefined ? strings.copyChanges : format(strings.copyChangesAt, at);
  if (entry?.call) return format(strings.callPlaysDifferently, ...callPlace(entry.call, entry.pattern));
  if (entry) return format(strings.songPlaysDifferently, entry.song ?? entry.pattern);
  return at === undefined ? strings.anotherSongChanges : format(strings.anotherSongChangesAt, at);
}

// Line 1 of a refusal: what was asked, with the reason after it.
export function refusalSummary(action: Action, reason: string, strings: ResultStrings): string {
  const asked = { move: strings.cantMove, paste: strings.cantPaste, replace: strings.cantReplace, change: strings.cantChange, copy: strings.cantCopy, clear: strings.cantClear };
  return format(asked[action], reason);
}

// Why an operation of any tab was refused or failed, in line 1 alone: a section that it reads cannot be read, the writer
// refused the new rows, PICO-8-LS has not read the text, the code to replace runs across a line that starts a section,
// the edit could not be made, or the operation threw. A copy, which makes no edit, gets these words where a section it
// reads cannot be read or where it throws.
export function wordEditRefusal(id: number, tab: ResultTab, action: Action, refusal: EditRefusal, strings: ResultStrings): OperationResult {
  const cant = (reason: string) => refusalSummary(action, reason, strings);
  const only = (summary: string): OperationResult => ({ id, tab, outcome: 'refused', summary, changed: [], notes: [], undo: false });
  switch (refusal.kind) {
    case 'soundUnreadable': return only(cant(strings.soundUnreadable));
    case 'graphicsUnreadable': return only(cant(strings.graphicsUnreadable));
    case 'slides': return only(cant(strings.slidesBack));
    case 'staleCode': return only(cant(format(strings.codeNotRead, fileName(refusal.file))));
    // Whatever was asked, the edit of the cart is what failed, as where its code would replace a line that starts a
    // section (m5 palette Call 18).
    case 'sectionInRange': return only(format(strings.cantChange, format(strings.sectionInRange, fileName(refusal.file), refusal.line)));
    case 'notApplied': return only(format(strings.cantChange, strings.notApplied));
    case 'changedMeanwhile': return only(format(strings.cantChange, format(strings.changedMeanwhile, fileName(refusal.file))));
    case 'fileUnavailable': return only(format(strings.cantChange, format(strings.fileUnavailable, fileName(refusal.file))));
    // Whatever an operation that writes was asked to do, it failed to change the cart; a copy failed to copy.
    case 'unexpected': return only(format(action === 'copy' ? strings.cantCopy : strings.cantChange, strings.unexpectedError));
  }
}

// Why the host refuses an image that a view chose, or forgets one that the view could not decode (m5 image Call 2).
export type ImageRefusal = 'unreadable' | 'tooLarge' | 'tooManyBytes';

// A refused image is a result of the Sprites tab with its sentence as line 1 and nothing else (m5 image Call 2).
export function wordImageRefusal(id: number, why: ImageRefusal, strings: ResultStrings): OperationResult {
  const summary = { unreadable: strings.imageUnreadable, tooLarge: strings.imageTooLarge, tooManyBytes: strings.imageTooManyBytes }[why];
  return { id, tab: 'sprites', outcome: 'refused', summary, changed: [], notes: [], undo: false };
}

// A copy from an image is a result of the Sprites tab, which changes nothing and selects nothing: line 1 counts the
// sprites that are not empty, and line 2 names the selection in the words of line 1 of the info bar (m5 image Call 12).
export function wordImageCopy(id: number, clip: ImageClip, strings: ResultStrings): OperationResult {
  const summary = format(clip.sprites === 1 ? strings.copiedImageSprite : strings.copiedImageSprites, clip.sprites);
  return { id, tab: 'sprites', outcome: 'done', summary, changed: [text(imageSelectionTitle(clip.file, clip, strings))], notes: [], undo: false };
}

// Line 1 says why, line 2 gives the numbers involved, and line 3 holds the button that makes room (design 2.7, 7.6). A
// refusal of the edit has the words it has on every tab.
function refusedResult(id: number, tab: EditTab, action: Action, refusal: Refusal, strings: ResultStrings): OperationResult {
  const refused = (words: Words): OperationResult => ({ id, tab, outcome: 'refused', ...words, undo: false });
  const cant = (reason: string) => refusalSummary(action, reason, strings);
  const only = (summary: string) => refused({ summary, changed: [], notes: [] });
  const sep = strings.listSeparator;
  // A replace places instruments and sfx as a paste does, and a refusal for want of sfx slots names the replace; a selected
  // start belongs to a paste alone. Only a paste places patterns (Call 9), and a replace that does not fit is
  // replaceLonger.
  const replacing = action === 'replace';
  switch (refusal.kind) {
    case 'instrumentLeaves':
      return refused({ summary: format(strings.cantMoveInstrument, refusal.sfx), changed: [text(strings.instrumentsStay), ...sfxList(strings.usedBySfx, refusal.usedBy)], notes: [] });
    case 'pastEnd': return only(cant(refusal.what === 'sfx' ? strings.pastSfx63 : strings.pastPattern63));
    case 'patternsTaken': {
      const [first, last] = refusal.patterns;
      return only(cant(format(first === last ? strings.patternTaken : strings.patternsTaken, runText(refusal.patterns))));
    }
    case 'playsDifferently': return only(cant(playsDifferently(refusal, strings)));
    case 'noInstrumentRoom': {
      // The instruments are numbers of the copy, not of this cart, so they are no links.
      const { instruments, notInstruments, fix } = refusal;
      const sides = fix === undefined ? undefined : moveSides(fix);
      const notes: InfoPart[] = sides === undefined ? [] : [{
        kind: 'fix', id, text: format(strings.fixMove, sides.from.map(runText).join(sep), sides.to.map(runText).join(sep)),
      }];
      return refused({
        summary: replacing ? strings.noRoomInstrumentReplace : strings.noRoomInstrument,
        changed: [text(format(strings.mustGoLow, ranges(instruments, sep))), ...sfxList(notInstruments.length === 1 ? strings.notInstrumentOne : strings.notInstrumentMany, notInstruments)],
        notes,
      });
    }
    case 'noSfxRoom': {
      const { need, free, from, unused } = refusal;
      const short = need - free;
      const summary = replacing ? format(short === 1 ? strings.noRoomSfxReplaceOne : strings.noRoomSfxReplaceMany, short)
        : from === undefined ? format(short === 1 ? strings.noRoomSfxOne : strings.noRoomSfxMany, short)
        : format(short === 1 ? strings.noRoomSfxFromOne : strings.noRoomSfxFromMany, from, short);
      return refused({ summary, changed: [text(format(strings.sfxToPlace, need, free)), ...sfxList(unused.length === 1 ? strings.unusedOne : strings.unusedMany, unused)], notes: [] });
    }
    case 'noPatternRoom': {
      // The longest run is free, so no song holds it to select. A song of one pattern is refused only where no pattern
      // is free, which line 1 says already.
      const { need, from, longest, left } = refusal;
      const one = longest !== undefined && longest[0] === longest[1];
      const run = left ? (one ? strings.longestRunLeftOne : strings.longestRunLeft) : one ? strings.longestRunOne : strings.longestRun;
      const changed = longest !== undefined ? [text(format(run, runText(longest)))]
        : from === undefined && need > 1 ? [text(strings.noFreePattern)] : [];
      const summary = from === undefined ? (need === 1 ? strings.noRoomPattern : format(strings.noRoomPatterns, need))
        : need === 1 ? format(strings.noRoomPatternFrom, from) : format(strings.noRoomPatternsFrom, from, need);
      return refused({ summary, changed, notes: [] });
    }
    case 'replaceNeedsSong': return only(strings.replaceNeedsSong);
    case 'replaceNeedsSfx': return only(strings.replaceNeedsSfx);
    case 'replaceOneSong': return only(cant(format(strings.copyHoldsSongs, refusal.songs)));
    case 'replaceLonger': return only(format(refusal.more === 1 ? strings.replaceLongerOne : strings.replaceLonger, refusal.more, refusal.after));
    default: return wordEditRefusal(id, tab, action, refusal, strings);
  }
}

// What Write to Code wrote, or what Copy pal Call copied. file: the uri of the file of the first place rewritten, by
// colour, and line its line, from 1; calls: each colour that changed as its entry call, pal(c0,c1,1), whatever form the
// code has (m5 palette Calls 17 and 19).
export type PaletteOutcome =
  | { kind: 'written'; file: string; line: number; calls: string[] }
  | { kind: 'copied'; call: string };

// The result of the Palette panel, on the Sprites tab: line 1 says what was done, and line 2 gives the call. It names no
// selection, so that the selected cell stays (m5 palette Calls 12, 17 and 19). A write can be undone, a copy cannot.
export function wordPaletteResult(id: number, outcome: PaletteOutcome, strings: ResultStrings): OperationResult {
  const done = (summary: string, call: string, undo: boolean): OperationResult =>
    ({ id, tab: 'sprites', outcome: 'done', summary, changed: [text(call)], notes: [], undo });
  switch (outcome.kind) {
    case 'written': return done(format(strings.wrotePalette, fileName(outcome.file), outcome.line), outcome.calls.join(strings.listSeparator), true);
    case 'copied': return done(strings.copiedCall, outcome.call, false);
  }
}

// A change of a palette preset: the current palette saved to an empty slot or replacing a saved one, or a slot cleared.
export interface PresetOutcome { kind: 'saved' | 'replaced' | 'cleared'; slot: number }

// The result of a change of a preset, on the Sprites tab, whose line 1 names the preset by its number from 1. It names no
// selection, as the results of the Palette panel do not, and undo: whether the change stored anything (m6 Call 16).
export function wordPresetResult(id: number, outcome: PresetOutcome, strings: ResultStrings, undo: boolean): OperationResult {
  const template = outcome.kind === 'saved' ? strings.savedPreset : outcome.kind === 'replaced' ? strings.replacedPreset : strings.clearedPreset;
  return { id, tab: 'sprites', outcome: 'done', summary: format(template, outcome.slot + 1), changed: [], notes: [], undo };
}

// Why Add Font refuses a file: a refusal of the font's reader, or a file over the size that is read (m7 Call 8).
export type FontFileRefusal = FontRefusal | 'tooLarge';

// A refused font is a result of the Text tab with its sentence as line 1 (m7 Call 8) and the link to where a font is to be had.
export function wordFontRefusal(id: number, why: FontFileRefusal, strings: ResultStrings): OperationResult {
  const summary = {
    format: strings.fontFormat, notPixel: strings.fontNotPixel, tooTall: strings.fontTooTall, unreadable: strings.fontUnreadable,
    tooLarge: strings.fontTooLarge,
  }[why];
  return { id, tab: 'text', outcome: 'refused', summary, changed: [], notes: [{ kind: 'fontGuide', text: strings.getFont }], undo: false };
}

type UnreadText = Pick<TextFileShown, 'name' | 'fault'>;

// What a change made of the fonts of the cart, or where these are as many as before, of its text files.
function fontChangeSummary({ before, after }: Pick<FontChange, 'before' | 'after'>, strings: ResultStrings): string {
  const fonts = (after?.fonts.length ?? 0) - (before?.fonts.length ?? 0), textsOf = (record: typeof before) => record?.texts ?? [];
  if (fonts !== 0) return fonts < 0 ? strings.removedFont : strings.addedFont;
  const added = textsOf(after).filter(file => !textsOf(before).includes(file)), [removed] = textsOf(before).filter(file => !textsOf(after).includes(file));
  if (added.length > 1) return format(strings.addedTexts, added.length);
  if (added.length === 1) return format(strings.addedText, path.basename(added[0]));
  return removed === undefined ? strings.addedFont : format(strings.removedText, path.basename(removed));
}

// The result of a change of the fonts of a cart or of its text files, on the Text tab (m7 flow Call 10): line 1 says what was
// added or removed; line 2 that the #include line was added, as the link to it, with cart, the cart's name, and its line, or
// removed, where either was; line 3 which of the text files chosen with those that were added cannot be read, unread. It can be
// undone.
export function wordFontChange(id: number, change: Pick<FontChange, 'before' | 'after' | 'include'>, cart: string, strings: ResultStrings,
  unread: readonly UnreadText[] = []): OperationResult {
  const { include } = change;
  const changed: InfoPart[] = include === undefined ? []
    : include.kind === 'added' ? [{ kind: 'include', text: format(strings.fileLine, cart, include.line), template: strings.addedInclude }]
    : [text(format(strings.removedInclude, cart))];
  return { id, tab: 'text', outcome: 'done', summary: fontChangeSummary(change, strings), changed, notes: textFaults(unread, strings).map(text), undo: true };
}

// Add Text File… added nothing, as none of the files that the cart does not have yet can be read.
export function wordUnreadTexts(id: number, unread: readonly UnreadText[], strings: ResultStrings): OperationResult {
  const [summary, ...others] = textFaults(unread, strings);
  return { id, tab: 'text', outcome: 'refused', summary, changed: others.map(text), notes: [], undo: false };
}

// A change of a cart's fonts that would leave the cart a font whose file is not found is refused with the name of that
// file, on the Text tab, since that font's glyphs could not be drawn again (m7 flow Call 10). An Undo needs no font.
export function wordFontMissing(id: number, file: string, strings: ResultStrings): OperationResult {
  return { id, tab: 'text', outcome: 'refused', summary: format(strings.fontMissing, file), changed: [], notes: [], undo: false };
}

// The song that starts at first after the operation, as the view selects it.
function songTarget(memory: Uint8Array, first: number): SoundTarget {
  return { tab: 'music', selection: { kind: 'song', song: songIndexOf(detectSongs(memory), first) } };
}

// The three lines of the info bar after an operation (design 7.6, Call 25). Every operation that is done can be undone
// but a copy, which changes nothing, and an Undo; the selection follows what an operation placed or moved (Call 27).
export function wordResult(id: number, outcome: Outcome, strings: ResultStrings): OperationResult {
  const done = (tab: ResultTab, words: Words, select: SoundTarget | null | undefined, undo = true): OperationResult =>
    ({ id, tab, outcome: 'done', ...words, undo, ...(select === undefined ? {} : { select }) });
  switch (outcome.kind) {
    case 'copied':
      return done(tabOf(outcome.clip), copied(outcome.clip, strings), undefined, false);
    case 'pasted':
      return done(tabOf(outcome.clip), pastedResult(id, outcome.clip, outcome.pasted, outcome.code, strings), outcome.pasted.select);
    case 'replaced':
      return done(tabOf(outcome.clip), replacedResult(id, outcome.clip, outcome.pasted, outcome.affected, outcome.code, strings), outcome.pasted.select);
    case 'movedSfx': {
      const { selected, arranged, code } = outcome;
      return done('sfx', movedSfxResult(id, selected, arranged, code, strings), { tab: 'sfx', sfx: selected.map(s => after(arranged.sfx, s)) });
    }
    case 'movedSong':
    case 'swappedSongs': {
      const { kind, songs, arranged, code } = outcome;
      return done('music', movedSongsResult(id, kind, songs, arranged, code, strings), songTarget(arranged.memory, after(arranged.patterns, songs[0])));
    }
    // Clear keeps the selection it was asked on, empty sfx included (Call 27).
    case 'cleared': {
      const { sfx, selected, code } = outcome;
      const sorted = ascending(sfx);
      const summary = isRun(sorted) ? format(strings.clearedSfx, ranges(sorted, strings.listSeparator)) : format(strings.clearedSfxMany, sorted.length);
      return done('sfx', { summary, changed: [], notes: codeNotes(id, code, strings) }, { tab: 'sfx', sfx: selected });
    }
    case 'deletedSong': {
      const { song, cleared, silenced, code } = outcome;
      const notes = [...silenced.map(call => text(format(strings.noLongerPlays, ...callPlace(call, song)))), ...codeNotes(id, code, strings)];
      return done('music', { summary: format(strings.deletedSong, song), changed: sfxList(strings.clearedUnused, cleared), notes }, null);
    }
    // The cart is as it was before the operation, which nothing undoes again, and the selection stays.
    case 'undone':
      return done(outcome.tab, { summary: strings.undone, changed: [], notes: [] }, undefined, false);
    case 'refused':
      return refusedResult(id, outcome.tab, outcome.action, outcome.refusal, strings);
  }
}
