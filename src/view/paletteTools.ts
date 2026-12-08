import { entryCall, givenPalette, palCall, paletteEdits, readPalette } from '../code/palette';
import type { CartSource, CartViewDeps } from './cartView';
import { codeOf, nextId, writable } from './operations';
import type { Operations } from './operations';
import { isVersion } from './protocol';
import type { ViewMessage } from './protocol';
import { wordPaletteResult } from './results';
import type { PaletteOutcome } from './results';
import { resultStrings } from './strings';

// The tools of the Palette panel of one cart view: Write to Code, which rewrites the pal calls of the code to the palette
// tried as an edit of the operations that every tab of the view shares, and Copy pal Call (m5 palette Calls 17 and 19).
export class PaletteTools {
  constructor(private readonly source: CartSource, private readonly deps: CartViewDeps, private readonly operations: Operations) {}

  // false: the message is neither writePalette nor copyPalCall. A write needs a cart that can be written and the version
  // of the show it was sent from. Once it has ended, whatever it did, the code is read at once, so that the show in which
  // the code sets the palette written follows the result without the wait of a change; the operation has left the queue
  // by then, so that the next one does not wait for PICO-8-LS (m5 palette Call 6). A copy works for a .p8.png as well.
  async handle(message: ViewMessage): Promise<boolean> {
    switch (message.type) {
      case 'writePalette':
        if (writable(this.source)) {
          await this.operations.written(isVersion(message.version) ? message.version : undefined, 'sprites', () => this.write());
          await this.deps.codePalettes.read(this.source.uri).then(undefined, error => this.operations.report(error));
        }
        return true;
      case 'copyPalCall':
        await this.operations.queued(() => this.copy(), 'sprites', 'copy');
        return true;
      default:
        return false;
    }
  }

  // One edit of the code, on the Sprites tab, which reads no section and writes no row: the edits that make the code that
  // PICO-8-LS read set the palette stored for the cart, after the questions about code. Where the answer holds no code,
  // where nothing is stored, and where nothing can be rewritten, as where the code changed after the view showed it, it
  // ends without a result (m5 palette Call 17).
  private async write(): Promise<void> {
    await this.operations.edit<never>({
      tab: 'sprites',
      action: 'change',
      sections: [],
      write: () => [],
      plan: async ({ memory }, answer) => {
        const code = codeOf(answer), tried = this.deps.palette.get(this.source.uri);
        if (code === undefined || tried === undefined) return undefined;
        const reading = readPalette(code), edits = paletteEdits(reading, tried);
        if (reading.kind !== 'set' || reading.target === undefined || edits === undefined || edits.length === 0) return undefined;
        // Line 1 names the first range rewritten, by colour, as paletteEdits orders them, and line 2 what was written.
        const calls = reading.target.kind === 'table' ? [palCall(tried)]
          : tried.flatMap((value, colour) => (value === reading.values[colour] ? [] : [entryCall(colour, value)]));
        const [first] = edits;
        const outcome: PaletteOutcome = { kind: 'written', file: first.file, line: first.range.start.line + 1, calls };
        return { next: memory, edits, renumbers: true, result: id => wordPaletteResult(id, outcome, resultStrings()) };
      },
      // A write has no refusal of its own.
      refused: (id, refusal) => refusal,
    });
  }

  // The call of the current palette, the one tried or else the one that the code sets as last read, written to the
  // system clipboard as a text that is no copy of the window. A .p8.png has no reading of its code (m5 palette Calls 9
  // and 19).
  private async copy(): Promise<void> {
    const code = writable(this.source) ? this.deps.codePalettes.last(this.source.uri) : undefined;
    const call = palCall(this.deps.palette.get(this.source.uri) ?? givenPalette(code));
    await this.deps.clipboard.writeText(call);
    this.operations.show(wordPaletteResult(nextId(), { kind: 'copied', call }, resultStrings()));
  }
}
