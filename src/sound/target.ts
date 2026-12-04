// songs is a selection of two songs or more, in ascending order.
export type MusicSelection = { kind: 'song'; song: number } | { kind: 'pattern'; pattern: number } | { kind: 'songs'; songs: number[] };

// What a sound operation reads its sfx or songs from, and what it selects when it is done; songs are indexes into the
// analysis.
export type SoundTarget = { tab: 'sfx'; sfx: number[] } | { tab: 'music'; selection: MusicSelection };
