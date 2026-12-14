// What the writes of the tool's own files share: the generated files, the shelves of the global storage and the versions kept
// (m7 flow Task 10).
import * as fs from 'fs';

// A file that a window left as it ended while it wrote is one of this suffix and older than TEMP_MS; a younger one may be
// a write under way.
export const TEMP_MS = 60 * 1000;
export const isTemp = (name: string): boolean => name.endsWith('.tmp');

export const delay = (ms: number): Promise<void> => new Promise(resolve => setTimeout(resolve, ms));

// The rename that puts a file of the tool's own in its place: Node's, which replaces the file there in one step, where VS Code's
// deletes it first, so that a crash between the two would leave none (m7 flow Ruling 84). The stand-in of the tests puts one
// of its own disk here.
export const ownFiles = { rename: (from: string, to: string): Promise<void> => fs.promises.rename(from, to) };

// Windows refuses a rename while another program has the file open without sharing its deletion, as PICO-8 reading it, or an
// antivirus program looking at a new file, so a refused one is tried again every RENAME_MS, RENAME_TRIES times in all. rename:
// ownFiles.rename by default; the versions pass Node's own, as they lie on the real disk in the tests too.
const RENAME_MS = 10, RENAME_TRIES = 50;
const isRefused = (error: unknown) => ['EBUSY', 'EPERM', 'EACCES'].includes((error as NodeJS.ErrnoException).code ?? '');

export async function renamed(from: string, to: string, rename: (from: string, to: string) => Promise<void> = ownFiles.rename): Promise<void> {
  for (let tries = 1; ; tries++) {
    try {
      return await rename(from, to);
    } catch (error) {
      if (!isRefused(error) || tries === RENAME_TRIES) throw error;
    }
    await delay(RENAME_MS);
  }
}
