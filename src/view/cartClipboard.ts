import * as vscode from 'vscode';
import { topLeft } from '../art/sheet';
import type { CartClip } from './cartTools';
import type { Clip } from './protocol';

// What a copy holds, in the words of its line.
function markerWords(clip: CartClip): string {
  switch (clip.kind) {
    case 'songs': return clip.songs.length === 1 ? `song at pattern ${clip.songs[0].first}` : `${clip.songs.length} songs`;
    case 'sfx': return clip.sfx.length === 1 ? `SFX ${clip.sfx[0]}` : `${clip.sfx.length} SFX`;
    // The sprites that are not empty, and the first sprite of the rectangle.
    case 'sprites': return clip.sprites.length === 1 ? `sprite ${clip.sprites[0]}` : `${clip.sprites.length} sprites at ${topLeft(clip.rect)}`;
    case 'map': return `${clip.rect.w} x ${clip.rect.h} map cells at ${clip.rect.x},${clip.rect.y}`;
    // The squares that are not empty, and the source pixel of the block's top left (m5 image Call 12).
    case 'image': return `${clip.sprites === 1 ? '1 sprite' : `${clip.sprites} sprites`} at pixel ${clip.x},${clip.y}`;
  }
}

// The line that a copy writes to the system clipboard, in fixed English, so that a person who pastes it elsewhere sees
// what it stands for (design 2.3, m4 Call 7).
export function clipMarker(clip: CartClip): string {
  return `PICO-8 Toolbox: ${markerWords(clip)} from ${clip.file}`;
}

function summaryOf(clip: CartClip, id: number): Clip {
  switch (clip.kind) {
    case 'songs': return { id, kind: 'songs', songs: clip.songs.map(song => song.first), file: clip.file };
    case 'sfx': return { id, kind: 'sfx', sfx: [...clip.sfx], file: clip.file };
    case 'sprites': return { id, kind: 'sprites', sprites: [...clip.sprites], file: clip.file };
    case 'map': return { id, kind: 'map', w: clip.rect.w, h: clip.rect.h, file: clip.file };
    case 'image': return { id, kind: 'image', sprites: clip.sprites, file: clip.file };
  }
}

// The last copy of the window, of sound, of art or from an image, which a paste takes only while the system clipboard
// still holds its line: a later copy of anything else, here or in another program, leaves nothing to paste (design 2.3,
// m4 Call 22). id is that of the copy's result, which every view closes once the clipboard holds something else.
export class CartClipboard implements vscode.Disposable {
  private last: { clip: CartClip; holds: Clip } | undefined;
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange: vscode.Event<void> = this.changed.event;

  async set(clip: CartClip, id: number): Promise<Clip> {
    await vscode.env.clipboard.writeText(clipMarker(clip));
    const holds = summaryOf(clip, id);
    this.last = { clip, holds };
    this.changed.fire();
    return holds;
  }

  // A text that is no copy of the window, as a call, leaves nothing to paste, and every view is told so at once (m5
  // palette Call 19).
  async writeText(text: string): Promise<void> {
    await vscode.env.clipboard.writeText(text);
    this.last = undefined;
    this.changed.fire();
  }

  async current(): Promise<CartClip | undefined> {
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
