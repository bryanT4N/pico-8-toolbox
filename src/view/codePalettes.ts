import { isDeepStrictEqual } from 'util';
import type * as vscode from 'vscode';
import { lsApiVersion, lsCartCode } from '../code/ls';
import { decidePalette } from '../code/palette';
import type { CodePalette } from '../code/palette';
import { decideTransparency } from '../code/transparency';
import type { CodeTransparency } from '../code/transparency';
import { CodeReads, filesOf } from './codeReads';
import type { CartReads } from './codeReads';

// What the service keeps of a cart besides its reading of the palette: that of the transparent colours, from the same
// answer, none while the palette's needs PICO-8-LS (m6 Call 2).
interface CartReadings extends CartReads<CodePalette> {
  transparency?: CodeTransparency;
}

// The latest reading of the palette that each cart's code sets (m5 palette Calls 5 and 6), and of its transparent
// colours (m6 Call 2).
export class CodePalettes extends CodeReads<CodePalette, CartReadings> {
  // undefined before the first reading of the cart, and while no PICO-8-LS gives version 3 of the interface.
  lastTransparency(cart: vscode.Uri): CodeTransparency | undefined {
    return this.find(cart)?.transparency;
  }

  // Asks PICO-8-LS now and gives the latest reading of the cart's palette, with which lastTransparency then gives that of
  // its transparent colours. Only the answer of the cart's latest read counts, and an earlier read gives what the latest
  // gives (m5 palette Call 6). An answer that is missing leaves the files to watch as they were.
  read(cart: vscode.Uri): Promise<CodePalette> {
    const readings = this.entryOf(cart);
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
}
