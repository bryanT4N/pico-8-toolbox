import type { SharedRegion } from '../cart/cart';
import type { GraphicsAnalysis, SfxUsage, SoundAnalysis } from '../analysis/usage';
import type { MusicSelection, WebviewStrings } from '../view/protocol';
import { mapTile, spriteFlags } from '../cart/memory';
import { sfxHeader, sfxLoop } from '../analysis/sfx';
import { channelOn, channelSfx, isDefaultPattern, patternAt } from '../analysis/music';
import { format } from '../view/describe';
import { songFacts, songIndexOf, songTitle } from './music';
import { stateText } from './sfx';
import { spriteSelectable } from './sprites';

export type GraphicsSelection = { kind: 'sprite'; sprite: number } | { kind: 'cell'; column: number; row: number };

function block(heading: string, lines: string[]): HTMLElement {
  const section = document.createElement('section');
  const title = document.createElement('h3');
  title.textContent = heading;
  section.append(title);
  for (const line of lines) {
    const p = document.createElement('p');
    p.textContent = line;
    section.append(p);
  }
  return section;
}

function showHint(panel: HTMLElement, text: string): void {
  const hint = document.createElement('p');
  hint.className = 'hint';
  hint.textContent = text;
  panel.replaceChildren(hint);
}

export interface GraphicsDetailInput {
  selection: GraphicsSelection | undefined;
  memory: Uint8Array;
  graphics: GraphicsAnalysis;
  shared: SharedRegion;
  strings: WebviewStrings;
}

function spriteBlock(sprite: number, input: GraphicsDetailInput): HTMLElement {
  const { strings, graphics } = input;
  const flags = spriteFlags(input.memory, sprite);
  const set = [0, 1, 2, 3, 4, 5, 6, 7].filter(i => (flags >> i) & 1);
  return block(format(strings.sprite, sprite), [
    set.length > 0 ? format(strings.flagList, set.join(strings.listSeparator)) : strings.noFlags,
    format(strings.mapCells, graphics.mapCells[sprite], graphics.mapRows - 1),
    strings.codeNotChecked,
  ]);
}

export function renderGraphicsDetail(panel: HTMLElement, input: GraphicsDetailInput): void {
  const { selection, strings } = input;
  if (!selection) {
    showHint(panel, strings.selectHint);
    return;
  }
  if (selection.kind === 'sprite') {
    panel.replaceChildren(spriteBlock(selection.sprite, input));
    return;
  }
  const tile = mapTile(input.memory, selection.column, selection.row);
  const cell = block(strings.mapCell, [
    format(strings.column, selection.column), format(strings.row, selection.row), format(strings.tile, tile),
  ]);
  panel.replaceChildren(cell, ...(spriteSelectable(tile, input.shared) ? [spriteBlock(tile, input)] : []));
}

export interface SoundDetailInput {
  memory: Uint8Array;
  sound: SoundAnalysis;
  strings: WebviewStrings;
}

function patternLines(usage: SfxUsage, { sound, strings }: SoundDetailInput): string[] {
  const uses = [...usage.patterns.map(p => ({ p, muted: false })), ...usage.mutedPatterns.map(p => ({ p, muted: true }))]
    .sort((a, b) => a.p - b.p);
  if (uses.length === 0) return [strings.noPattern];
  const bySong = new Map<number, string[]>();
  for (const { p, muted } of uses) {
    const song = songIndexOf(sound.songs, p);
    bySong.set(song, [...(bySong.get(song) ?? []), muted ? format(strings.muted, p) : String(p)]);
  }
  const order = (song: number) => (song < 0 ? Infinity : song);
  return [...bySong]
    .sort(([a], [b]) => order(a) - order(b))
    .map(([song, items]) => (song < 0 ? format(strings.outsideSongs, items.join(strings.listSeparator)) : format(strings.inSong, song, items.join(strings.listSeparator))));
}

export function renderSfxDetail(panel: HTMLElement, input: SoundDetailInput & { sfx: number | undefined }): void {
  const { sfx, memory, sound, strings } = input;
  if (sfx === undefined) {
    showHint(panel, strings.sfxHint);
    return;
  }
  const usage = sound.sfx[sfx];
  const header = sfxHeader(memory, sfx);
  const loop = sfxLoop(header);
  const facts = [
    stateText(usage.state, strings),
    format(strings.speed, header.speed),
    loop.kind === 'loop' ? format(strings.loop, loop.start, loop.end) : loop.kind === 'length' ? format(strings.length, loop.notes) : strings.noLoop,
    ...(header.waveform ? [strings.waveformInstrument] : []),
    usage.instruments.length > 0 ? format(strings.instruments, usage.instruments.join(strings.listSeparator)) : strings.noInstruments,
    ...(usage.usedAsInstrumentBy.length > 0 ? [format(strings.usedAsInstrumentBy, usage.usedAsInstrumentBy.join(strings.listSeparator))] : []),
  ];
  panel.replaceChildren(block(format(strings.sfx, sfx), facts), block(strings.patterns, [...patternLines(usage, input), strings.codeNotChecked]));
}

function patternBlock(p: number, { memory, sound, strings }: SoundDetailInput): HTMLElement {
  const lines: string[] = [];
  if (isDefaultPattern(memory, p)) {
    lines.push(strings.emptyPattern);
  } else {
    const pattern = patternAt(memory, p);
    pattern.channels.forEach((c, i) => lines.push(format(strings.channel, i, channelOn(c) ? channelSfx(c) : format(strings.muted, channelSfx(c)))));
    const flags = ([[pattern.loopStart, strings.loopStart], [pattern.loopEnd, strings.loopEnd], [pattern.stop, strings.stop]] as const)
      .filter(([set]) => set)
      .map(([, name]) => name);
    lines.push(flags.length > 0 ? format(strings.flagList, flags.join(strings.listSeparator)) : strings.noFlags);
  }
  const song = songIndexOf(sound.songs, p);
  lines.push(song < 0 ? strings.notInSong : songTitle(song, sound.songs[song], strings));
  return block(format(strings.pattern, p), lines);
}

export function renderMusicDetail(panel: HTMLElement, input: SoundDetailInput & { selection: MusicSelection | undefined }): void {
  const { selection, sound, strings } = input;
  if (!selection) {
    showHint(panel, strings.musicHint);
    return;
  }
  if (selection.kind === 'pattern') {
    panel.replaceChildren(patternBlock(selection.pattern, input));
    return;
  }
  const song = sound.songs[selection.song];
  panel.replaceChildren(block(songTitle(selection.song, song, strings), songFacts(selection.song, sound, strings)));
}
