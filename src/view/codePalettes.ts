import { isDeepStrictEqual } from 'util';
import * as vscode from 'vscode';
import { includedFile, pathKey } from '../code/includes';
import { lsApiVersion, lsCartCode } from '../code/ls';
import type { CartCode } from '../code/ls';
import { decidePalette } from '../code/palette';
import type { CodePalette } from '../code/palette';
import { decideTransparency } from '../code/transparency';
import type { CodeTransparency } from '../code/transparency';

// How long the text of a cart's code stands still before the cart is read again, and the longest that soon waits for an
// answer (m5 palette Call 6).
const WAIT_MS = 300;

// What the service keeps of a cart. key: the path key of the cart. reading and transparency: the readings of the
// palette and of the transparent colours, both from one answer, the latter none while the former needs PICO-8-LS (m6
// Call 2). files: the path keys of the files of its code after the cart. request: the number of its latest read, whose
// promise latest is. watches: how many watches it has, and timer its one wait.
interface CartReadings {
  uri: vscode.Uri;
  key: string;
  reading?: CodePalette;
  transparency?: CodeTransparency;
  files: Set<string>;
  request: number;
  latest?: Promise<CodePalette>;
  watches: number;
  timer?: ReturnType<typeof setTimeout>;
}

const keyOf = (file: string) => pathKey(file, process.platform);

// The files whose text the reading of the cart depends on, after the cart: those of the answer, and for each missing
// include the file that its name gives, so that a change of its text made in VS Code starts the wait, as a change of
// any file of the code does; a closed file changed on disk, as by a checkout, is read when a view opens or a write ends
// (m5 palette Call 6, Ruling 17).
function filesOf(cart: vscode.Uri, code: CartCode): Set<string> {
  const files = code.files.slice(1).map(file => vscode.Uri.parse(file.uri).fsPath);
  for (const part of code.incomplete) {
    const file = part.kind === 'missing-include' ? includedFile(cart.fsPath, part.name, process.platform) : undefined;
    if (file !== undefined) files.push(file);
  }
  return new Set(files.map(keyOf));
}

// The latest reading of the palette that each cart's code sets (m5 palette Calls 5 and 6), and of its transparent
// colours (m6 Call 2).
export class CodePalettes implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  // A reading of a cart is another than before.
  readonly onDidChange: vscode.Event<vscode.Uri> = this.changed.event;
  private readonly carts = new Map<string, CartReadings>();
  private readonly subscriptions: vscode.Disposable[];

  constructor() {
    this.subscriptions = [
      vscode.workspace.onDidChangeTextDocument(({ document }) => this.textChanged(document.uri)),
      // PICO-8-LS may have come, gone or changed its version.
      vscode.extensions.onDidChange(() => {
        for (const readings of this.carts.values()) if (readings.watches > 0) void this.read(readings.uri);
      }),
    ];
  }

  // undefined before the first reading of the cart.
  last(cart: vscode.Uri): CodePalette | undefined {
    return this.carts.get(cart.toString())?.reading;
  }

  // undefined before the first reading of the cart, and while no PICO-8-LS gives version 3 of the interface.
  lastTransparency(cart: vscode.Uri): CodeTransparency | undefined {
    return this.carts.get(cart.toString())?.transparency;
  }

  // Asks PICO-8-LS now and gives the latest reading of the cart's palette, with which lastTransparency then gives that of
  // its transparent colours. Only the answer of the cart's latest read counts, and an earlier read gives what the latest
  // gives (m5 palette Call 6). An answer that is missing leaves the files to watch as they were.
  read(cart: vscode.Uri): Promise<CodePalette> {
    const readings = this.readingsOf(cart);
    const request = ++readings.request;
    const latest = (async (): Promise<CodePalette> => {
      const version = await lsApiVersion();
      const needsLs = version === undefined || version < 3;
      const code = needsLs ? undefined : await lsCartCode(cart);
      if (request !== readings.request) return readings.latest!;
      if (code !== undefined) readings.files = filesOf(cart, code);
      const reading: CodePalette = needsLs ? { kind: 'needsLs' } : decidePalette(code, readings.reading);
      const transparency = needsLs ? undefined : decideTransparency(code, readings.transparency);
      const before = readings.reading, transparencyBefore = readings.transparency;
      readings.reading = reading;
      readings.transparency = transparency;
      if (before === undefined || !isDeepStrictEqual([before, transparencyBefore], [reading, transparency])) this.changed.fire(readings.uri);
      return reading;
    })();
    readings.latest = latest;
    return latest;
  }

  // The reading of the cart once PICO-8-LS answers, or after WAIT_MS the latest reading as it is then, for which a show
  // and a hover wait no longer (m5 palette Call 6).
  soon(cart: vscode.Uri): Promise<CodePalette | undefined> {
    return new Promise(resolve => {
      const timer = setTimeout(() => resolve(this.last(cart)), WAIT_MS);
      void this.read(cart).then(reading => {
        clearTimeout(timer);
        resolve(reading);
      });
    });
  }

  // While a cart is watched, a change of the text of its code is followed by one read, once that text has stood still
  // for WAIT_MS. The last disposal of the cart's watches ends a wait that runs (m5 palette Call 6).
  watch(cart: vscode.Uri): vscode.Disposable {
    const readings = this.readingsOf(cart);
    readings.watches++;
    let watching = true;
    return new vscode.Disposable(() => {
      if (!watching) return;
      watching = false;
      if (--readings.watches === 0) clearTimeout(readings.timer);
    });
  }

  dispose(): void {
    for (const readings of this.carts.values()) clearTimeout(readings.timer);
    this.subscriptions.forEach(subscription => subscription.dispose());
    this.changed.dispose();
  }

  private readingsOf(cart: vscode.Uri): CartReadings {
    const id = cart.toString();
    let readings = this.carts.get(id);
    if (readings === undefined) {
      readings = { uri: cart, key: keyOf(cart.fsPath), files: new Set(), request: 0, watches: 0 };
      this.carts.set(id, readings);
    }
    return readings;
  }

  // A cart has one wait, which each change of the text of its code starts anew (m5 palette Call 6). Only a document of a
  // file is that text: another scheme at the same path, as the other side of a diff, is not.
  private textChanged(document: vscode.Uri): void {
    if (document.scheme !== 'file') return;
    const key = keyOf(document.fsPath);
    for (const readings of this.carts.values()) {
      if (readings.watches === 0 || (readings.key !== key && !readings.files.has(key))) continue;
      clearTimeout(readings.timer);
      readings.timer = setTimeout(() => void this.read(readings.uri), WAIT_MS);
    }
  }
}
