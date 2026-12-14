import { createHash, randomBytes } from 'crypto';
import * as vscode from 'vscode';

// A temporary file that is older was left by a window that ended while it wrote.
const TEMP_MS = 60 * 1000;
const isTemp = (name: string) => name.endsWith('.tmp');

// What the tool remembers by itself of one kind, a file for each thing in a folder of the extension's global storage, named
// by the SHA-1 of its key (m7 flow Call 5). The global state is for what a person sets: each window writes it whole, as it
// knows it, so that a write which no click started could take out what was just set in another window. Here two windows
// write over each other's only where they remember the same thing. Of the files those written last are kept.
// Nothing rests on what is remembered alone: what cannot be read counts as not remembered, a failure is written to the
// log, and no method rejects. A file is written whole beside its place under a name of its own and renamed there, so that a
// crash leaves what was there, or nothing between VS Code's deletion of the file and the rename (m7 flow Task 10); a reader still
// looks whether it is whole, as it may meet a file of an earlier build.
export class Shelf {
  private readonly folder: vscode.Uri;

  constructor(storage: vscode.Uri, name: string, private readonly kept: number, private readonly log: Pick<vscode.LogOutputChannel, 'error'>) {
    this.folder = vscode.Uri.joinPath(storage, name);
    void this.prune();
  }

  async read(key: string): Promise<Uint8Array | undefined> {
    return this.contents(this.fileOf(key));
  }

  async write(key: string, bytes: Uint8Array): Promise<void> {
    const file = this.fileOf(key), temp = vscode.Uri.joinPath(this.folder, `${this.nameOf(key)}.${randomBytes(4).toString('hex')}.tmp`);
    try {
      await vscode.workspace.fs.writeFile(temp, bytes);
      await vscode.workspace.fs.rename(temp, file, { overwrite: true });
    } catch (error) {
      await vscode.workspace.fs.delete(temp).then(undefined, () => undefined);
      this.log.error(`${file.fsPath} could not be written:`, error);
    }
  }

  // Whether the file is there is asked first, as most carts of a workspace have none, and which error a missing file gives
  // is VS Code's to choose. Another window may delete it after the question, so an error counts only where it still stands.
  async forget(key: string): Promise<void> {
    const file = this.fileOf(key);
    if (await this.time(file) === undefined) return;
    try {
      await vscode.workspace.fs.delete(file);
    } catch (error) {
      if (await this.time(file) !== undefined) this.log.error(`${file.fsPath} could not be deleted:`, error);
    }
  }

  // Everything remembered, what was written last first.
  async all(): Promise<Uint8Array[]> {
    const contents = await Promise.all((await this.files()).map(({ file }) => this.contents(file)));
    return contents.filter(bytes => bytes !== undefined);
  }

  private nameOf(key: string): string {
    return createHash('sha1').update(key).digest('hex');
  }

  private fileOf(key: string): vscode.Uri {
    return vscode.Uri.joinPath(this.folder, this.nameOf(key));
  }

  private async contents(file: vscode.Uri): Promise<Uint8Array | undefined> {
    try {
      return await vscode.workspace.fs.readFile(file);
    } catch {
      return undefined;
    }
  }

  // When the file was written, undefined where there is none.
  private async time(file: vscode.Uri): Promise<number | undefined> {
    try {
      return (await vscode.workspace.fs.stat(file)).mtime;
    } catch {
      return undefined;
    }
  }

  // The files of the folder, the one written last first; none where there is no folder yet. temps: the temporary files instead.
  private async files(temps = false): Promise<{ file: vscode.Uri; time: number }[]> {
    let names: [string, vscode.FileType][];
    try {
      names = await vscode.workspace.fs.readDirectory(this.folder);
    } catch {
      return [];
    }
    const files = names.filter(([name, type]) => (type & vscode.FileType.File) !== 0 && isTemp(name) === temps).map(([name]) => vscode.Uri.joinPath(this.folder, name));
    const written = await Promise.all(files.map(async file => ({ file, time: await this.time(file) ?? 0 })));
    return written.sort((a, b) => b.time - a.time);
  }

  private async prune(): Promise<void> {
    const left = (await this.files(true)).filter(({ time }) => Date.now() - time > TEMP_MS);
    for (const { file } of [...(await this.files()).slice(this.kept), ...left]) await vscode.workspace.fs.delete(file).then(undefined, () => undefined);
  }
}
