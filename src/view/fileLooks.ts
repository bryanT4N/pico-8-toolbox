import * as vscode from 'vscode';
import { keyOf } from './cartFiles';

// How long it waits between two looks at the files.
const LOOK_MS = 2000;

export const statOf = (file: vscode.Uri) => vscode.workspace.fs.stat(file).then(stat => stat, () => undefined);
// What is another once a file was written, made or deleted.
export const stampOf = (stat: vscode.FileStat | undefined) => (stat === undefined ? '' : `${stat.size} ${stat.mtime}`);

// Looks again and again at the files that a service reads, wherever they lie: on Windows a watch of a folder keeps the folders
// above it from being renamed (findings 51), and nothing would tell a developer why after a file was added from there.
export class FileLooks implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  // One of the files, or more, is another, or is there where it was not.
  readonly onDidChange: vscode.Event<void> = this.changed.event;
  // The files looked at, with their stamps; none for a file that could not be read.
  private readonly looked = new Map<string, { uri: vscode.Uri; stamp: string | undefined }>();
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.changed.dispose();
  }

  // The file as it is now, undefined where it is not there. It is looked at from now on.
  async at(file: vscode.Uri): Promise<vscode.FileStat | undefined> {
    const key = keyOf(file.fsPath), stat = await statOf(file);
    if (!this.looked.has(key)) this.looked.set(key, { uri: file, stamp: stampOf(stat) });
    if (this.timer === undefined && !this.disposed) this.wait();
    return stat;
  }

  // The file could not be read, and is another once it can be. false: that is known since it was last read.
  failed(file: vscode.Uri): boolean {
    const key = keyOf(file.fsPath), isNew = this.looked.get(key)?.stamp !== undefined;
    this.looked.set(key, { uri: file, stamp: undefined });
    return isNew;
  }

  private wait(): void {
    this.timer = setTimeout(() => void this.look(), LOOK_MS);
  }

  // Looks at the files one after the other, tells once where one or more are others, and waits for the next look.
  private async look(): Promise<void> {
    let changed = false;
    for (const looked of this.looked.values()) {
      if (this.disposed) return;
      const stat = await statOf(looked.uri), stamp = stampOf(stat);
      if (stamp === looked.stamp) continue;
      if (looked.stamp === undefined && stat !== undefined && !await this.isReadable(looked.uri)) continue;
      looked.stamp = stamp;
      changed = true;
    }
    if (this.disposed) return;
    if (changed) this.changed.fire();
    this.wait();
  }

  private isReadable(file: vscode.Uri): PromiseLike<boolean> {
    return vscode.workspace.fs.readFile(file).then(() => true, () => false);
  }
}
