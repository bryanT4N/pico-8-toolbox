import * as path from 'path';
import * as vscode from 'vscode';
import { recordFile } from '../code/includes';
import { literalsOf, tellingStrings } from '../text/characters';
import { keyOf } from './cartFiles';
import { FileLooks, stampOf } from './fileLooks';
import type { TextFault } from './protocol';
import { Shelf } from './shelf';
import { decoded, documentOf } from './textCarts';

// The places of the text files of as many generated files are kept.
const KEPT_FILES = 256;
const UTF8 = new TextDecoder('utf-8', { fatal: true });

interface Contents { literals: readonly string[]; fault?: TextFault }
// A text file of a record. literals: what it holds on the disk, and in an editor with unsaved changes, as string literals of a
// code. version: that of the document with these changes.
export interface TextSource extends Contents { file: string; key: string; version: number | undefined }

// Of a Lua file only the strings are text, as of the code of a cart.
const literalsIn = (file: string, text: string) => (/\.lua$/i.test(file) ? tellingStrings(text) : literalsOf(text));

function contentsOf(file: string, bytes: Uint8Array): Contents {
  try {
    return { literals: literalsIn(file, UTF8.decode(bytes)) };
  } catch {
    return { literals: [], fault: 'notUtf8' };
  }
}

// Why the text of some of the files cannot be read, by their paths.
export async function faultsOf(files: readonly vscode.Uri[]): Promise<Map<string, TextFault>> {
  const faults = await Promise.all(files.map(file => vscode.workspace.fs.readFile(file).then(bytes => contentsOf(file.fsPath, bytes).fault, () => 'unreadable' as const)));
  return new Map(files.flatMap(({ fsPath }, k): [string, TextFault][] => (faults[k] === undefined ? [] : [[fsPath, faults[k]]])));
}

const unsaved = (key: string) => { const document = documentOf(key); return document?.isDirty ? document : undefined; };

// The text files that the records of generated files name: where each lies, what it holds, and when it is another.
export class TextSources implements vscode.Disposable {
  private readonly looks = new FileLooks();
  // A text file, or more than one, is another on the disk.
  readonly onDidChange: vscode.Event<void> = this.looks.onDidChange;
  // The paths of the text files outside the project, by the generated file whose record names them.
  private readonly outside: Shelf;
  // What each file held, with the stamp that it had.
  private readonly reads = new Map<string, { stamp: string; contents: Contents }>();

  constructor(storage: vscode.Uri, private readonly log: Pick<vscode.LogOutputChannel, 'error'>) {
    this.outside = new Shelf(storage, 'textPlaces', KEPT_FILES, log);
  }

  dispose(): void {
    this.looks.dispose();
  }

  // The names that the record of the generated file has for the text files at these paths. One outside the project has its base
  // name alone, as the generated file may be published (recordFile), and its path is kept here.
  async namesFor(generated: string, files: readonly string[]): Promise<string[]> {
    const root = vscode.workspace.getWorkspaceFolder(vscode.Uri.file(generated))?.uri.fsPath, folder = path.dirname(generated);
    const names = files.map(file => recordFile(generated, file, process.platform, root)), before = await this.outsideOf(generated);
    const outside = files.filter((file, k) => keyOf(path.join(folder, names[k])) !== keyOf(file));
    const next = [...before.filter(file => !names.includes(path.basename(file))), ...outside];
    if (next.join('\n') !== before.join('\n')) await this.outside.write(keyOf(generated), new TextEncoder().encode(next.join('\n')));
    return names;
  }

  // The paths of the text files that the record of the generated file names.
  async pathsOf(generated: string, names: readonly string[]): Promise<string[]> {
    const outside = names.some(name => !name.includes('/')) ? await this.outsideOf(generated) : [];
    return names.map(name => outside.find(file => path.basename(file) === name) ?? path.join(path.dirname(generated), name));
  }

  // What the text files that the record of the generated file names hold now.
  async read(generated: string, names: readonly string[]): Promise<TextSource[]> {
    return Promise.all((await this.pathsOf(generated, names)).map(async file => {
      const key = keyOf(file), { literals, fault } = await this.onDisk(file, key), document = unsaved(key);
      const edited = document === undefined ? [] : literalsIn(file, document.getText());
      return { file, key, literals: [...literals, ...edited], ...(fault && { fault }), version: document?.version };
    }));
  }

  private async outsideOf(generated: string): Promise<string[]> {
    return (decoded(await this.outside.read(keyOf(generated))) ?? '').split('\n').filter(file => file !== '');
  }

  // One that another program holds for a moment leaves what was known of it.
  private async onDisk(file: string, key: string): Promise<Contents> {
    const uri = vscode.Uri.file(file), stat = await this.looks.at(uri), stamp = stampOf(stat), known = this.reads.get(key);
    if (stat === undefined || (stat.type & vscode.FileType.Directory) !== 0) return { literals: [], fault: 'notFound' };
    if (known?.stamp === stamp) return known.contents;
    let bytes: Uint8Array;
    try {
      bytes = await vscode.workspace.fs.readFile(uri);
    } catch (error) {
      if (this.looks.failed(uri)) this.log.error(`${file} could not be read:`, error);
      return known?.contents ?? { literals: [], fault: 'unreadable' };
    }
    const contents = contentsOf(file, bytes);
    this.reads.set(key, { stamp, contents });
    return contents;
  }
}
