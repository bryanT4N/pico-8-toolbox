import { allChannelsOff } from '../analysis/music';
import type { SoundAnalysis } from '../analysis/usage';
import type { MusicSelection, SoundTarget } from './target';

export type PlayItem = { kind: 'sfx'; sfx: number } | { kind: 'music'; pattern: number };
export type Playable =
  | { kind: 'items'; items: PlayItem[] }              // one kind throughout, 1–64 items (Call 8)
  | { kind: 'nothing'; why: 'emptySfx'; sfx: number[] }
  | { kind: 'nothing'; why: 'allOff'; pattern: number }
  | { kind: 'nothing'; why: 'none' };                 // a song the cart does not have

// What Play plays for a music selection: a song plays from its first pattern, a pattern plays directly as
// music(n) does, and several songs play each in ascending order (Call 8).
function musicPlayable(memory: Uint8Array, sound: SoundAnalysis, selection: MusicSelection): Playable {
  if (selection.kind === 'pattern') {
    const { pattern } = selection;
    if (allChannelsOff(memory, pattern)) return { kind: 'nothing', why: 'allOff', pattern };
    return { kind: 'items', items: [{ kind: 'music', pattern }] };
  }
  if (selection.kind === 'song') {
    const song = sound.songs[selection.song];
    if (song === undefined) return { kind: 'nothing', why: 'none' };
    return { kind: 'items', items: [{ kind: 'music', pattern: song.first }] };
  }
  // 'songs': each song in ascending order; skip those the cart does not have.
  const items: PlayItem[] = [];
  for (const idx of selection.songs) {
    const song = sound.songs[idx];
    if (song !== undefined) items.push({ kind: 'music', pattern: song.first });
  }
  if (items.length === 0) return { kind: 'nothing', why: 'none' };
  return { kind: 'items', items };
}

// What Play plays for a target: selected sfx that hold sound in ascending order, or a music selection (Call 8).
export function playable(memory: Uint8Array, sound: SoundAnalysis, target: SoundTarget): Playable {
  if (target.tab === 'sfx') {
    const items: PlayItem[] = target.sfx
      .filter(s => sound.sfx[s].state !== 'empty')
      .map(s => ({ kind: 'sfx' as const, sfx: s }));
    if (items.length === 0) return { kind: 'nothing', why: 'emptySfx', sfx: target.sfx };
    return { kind: 'items', items };
  }
  return musicPlayable(memory, sound, target.selection);
}

// Two selections are the same when both are defined and name the same tab, kind and indexes.
export function sameTarget(a: SoundTarget | undefined, b: SoundTarget | undefined): boolean {
  if (a === undefined || b === undefined) return false;
  if (a.tab !== b.tab) return false;
  if (a.tab === 'sfx' && b.tab === 'sfx') {
    return a.sfx.length === b.sfx.length && a.sfx.every((n, i) => n === b.sfx[i]);
  }
  if (a.tab === 'music' && b.tab === 'music') {
    const sa = a.selection, sb = b.selection;
    if (sa.kind !== sb.kind) return false;
    if (sa.kind === 'song' && sb.kind === 'song') return sa.song === sb.song;
    if (sa.kind === 'pattern' && sb.kind === 'pattern') return sa.pattern === sb.pattern;
    if (sa.kind === 'songs' && sb.kind === 'songs') {
      return sa.songs.length === sb.songs.length && sa.songs.every((n, i) => n === sb.songs[i]);
    }
  }
  return false;
}
