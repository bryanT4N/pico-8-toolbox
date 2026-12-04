import * as vscode from 'vscode';
import type { SoundClip } from '../sound/paste';
import type { Clip } from './protocol';

// The line that a copy writes to the system clipboard, in fixed English, so that a person who pastes it elsewhere sees
// what it stands for (design 2.3, Call 23).
export function clipMarker(clip: SoundClip): string {
  const what = clip.kind === 'songs'
    ? (clip.songs.length === 1 ? `song at pattern ${clip.songs[0].first}` : `${clip.songs.length} songs`)
    : (clip.sfx.length === 1 ? `SFX ${clip.sfx[0]}` : `${clip.sfx.length} SFX`);
  return `PICO-8 Toolbox: ${what} from ${clip.file}`;
}

function summaryOf(clip: SoundClip, id: number): Clip {
  return clip.kind === 'songs'
    ? { id, kind: 'songs', songs: clip.songs.map(song => song.first), file: clip.file }
    : { id, kind: 'sfx', sfx: [...clip.sfx], file: clip.file };
}

// The last copy of the window, which a paste takes only while the system clipboard still holds its line: a later copy
// of anything else, here or in another program, leaves nothing to paste (design 2.3). id is that of the copy's result,
// which every view closes once the clipboard holds something else.
export class SoundClipboard implements vscode.Disposable {
  private last: { clip: SoundClip; holds: Clip } | undefined;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange: vscode.Event<void> = this.changed.event;

  async set(clip: SoundClip, id: number): Promise<Clip> {
    await vscode.env.clipboard.writeText(clipMarker(clip));
    const holds = summaryOf(clip, id);
    this.last = { clip, holds };
    this.changed.fire();
    return holds;
  }

  async current(): Promise<SoundClip | undefined> {
    const last = this.last;
    if (last === undefined) return undefined;
    return await vscode.env.clipboard.readText() === clipMarker(last.clip) ? last.clip : undefined;
  }

  async summary(): Promise<Clip | null> {
    const last = this.last;
    return last !== undefined && await this.current() === last.clip ? last.holds : null;
  }

  dispose(): void {
    this.changed.dispose();
  }
}
