import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type { FurtherCart } from './furtherCarts';
import { readableTempRoot } from './locate';

export type ExportFormat = 'html' | 'bin' | 'p8png' | 'sheet' | 'p8';

export const EXPORT_EXTENSIONS: Record<ExportFormat, string> = { html: '.html', bin: '.bin', p8png: '.p8.png', sheet: '.png', p8: '.p8' };

export function needsLabel(format: ExportFormat): boolean {
  return format === 'html' || format === 'bin';
}

export function pico8Outputs(format: ExportFormat, base: string): string[] {
  return format === 'html' ? [base + '.html', base + '.js'] : [base + EXPORT_EXTENSIONS[format]];
}

// An HTML export loads its .js by name and a binary export names the files in its folder after the base, so these
// two keep the names PICO-8 gives them.
const keepsNames = (format: ExportFormat) => format === 'html' || format === 'bin';

// PICO-8 0.2.7 cuts a name in the argument of an export at its first space, reads one with a comma as a list of carts, and on
// Windows may read a character outside ASCII as ?.
const isReadWhole = (name: string) => /^[\x21-\x7e]+$/.test(name) && !name.includes(',');

// PICO-8 drops a name that starts with a hyphen too. The formats that do not keep their names are made under a fixed name and
// copied.
export function exportBaseName(format: ExportFormat, chosenFileName: string): string | undefined {
  if (!keepsNames(format)) return 'cart';
  const base = chosenFileName.slice(0, chosenFileName.length - path.extname(chosenFileName).length);
  return isReadWhole(base) && !base.startsWith('-') ? base : undefined;
}

// The name offered for an export, which exportBaseName accepts: under the formats that keep their names, the parts of the
// cart's name between the characters that it refuses, joined by _.
export function defaultExportName(format: ExportFormat, cartBase: string): string {
  const accepted = () => cartBase.split(/[^\x21-\x7e]|,/).filter(part => part !== '').join('_').replace(/^-+/, '');
  return ((keepsNames(format) ? accepted() : cartBase) || 'cart') + EXPORT_EXTENSIONS[format];
}

export function exportTargets(format: ExportFormat, base: string, destination: string): string[] {
  return keepsNames(format) ? pico8Outputs(format, base).map(o => path.join(path.dirname(destination), o)) : [destination];
}

// Whether the export holds the cart's code, with its included files pasted in, which PICO-8 has to compress. The sprite
// sheet holds none, and a .p8 keeps its #include lines.
export function holdsCode(format: ExportFormat): boolean {
  return format === 'html' || format === 'bin' || format === 'p8png';
}

// Whether PICO-8 takes further carts along into the export.
export const takesFurther = (format: ExportFormat): boolean => format === 'html' || format === 'bin';

export const nameInExport = (cart: FurtherCart): string => cart.name.slice(cart.name.lastIndexOf('/') + 1);

// The further carts that the exported game finds, and those that it does not find for their file names or for the folders by
// which the code names them. An export has all carts in one folder. PICO-8 0.2.7 finds a cart there by its file name, whatever
// folder stands before that but .., and in a program load finds none with a folder. A web page has the names in its script
// between backticks.
export function takenAlong(cartName: string, further: readonly FurtherCart[], format: ExportFormat) {
  const taken: FurtherCart[] = [], misnamed: FurtherCart[] = [], misplaced: FurtherCart[] = [], names = new Set([cartName.toLowerCase()]);
  for (const cart of further) {
    const name = nameInExport(cart), folders = cart.name.split('/').slice(0, -1);
    if (folders.includes('..') || (format === 'bin' && cart.isLoaded && folders.length > 0)) misplaced.push(cart);
    else if (!isReadWhole(name) || /`|\$\{/.test(name) || names.has(name.toLowerCase())) misnamed.push(cart);
    else {
      names.add(name.toLowerCase());
      taken.push(cart);
    }
  }
  return { taken, misnamed, misplaced };
}

// cart: the name of the further cart whose code is too large; none for the game's own.
export type ExportCheck = { kind: 'ok' } | { kind: 'noLabel' } | { kind: 'tooLarge'; cart?: string } | { kind: 'failed'; output: string };

// PICO-8 0.2.7 prints "EXPORT: <name>" and exits 0 whether or not it writes anything, so the files it made decide, but for
// two failures of an export that holds the code, after which it writes an HTML page and a binary with an empty game all the
// same (m7 flow Call 11). Where an included file is not there, it names the file and can then call the code too large too,
// which it is not, so that comes first.
// Without a label, HTML export prints "please capture a label first" and binary export "please capture a label or
// use -i".
// further: the names of the further carts in the order of the export. PICO-8 stops at the first one that it cannot export and
// prints its number, as "(cart #2)", but nothing for the game's own cart.
export function interpretExport(format: ExportFormat, base: string, output: string, created: readonly string[], further: readonly string[] = []): ExportCheck {
  const lines = output.split(/\r?\n/).filter(line => !/^(?:EXPORT: |exporting \d+ carts$)/.test(line));
  const named = lines.map(line => line.replace(/(?<=^ *\()cart #(\d+)(?=\)$)/, (number, k) => further[k - 1] ?? number));
  const failed: ExportCheck = { kind: 'failed', output: named.join('\n').trim() };
  if (holdsCode(format)) {
    if (/could not #include file:|^\*\* .* not found$/m.test(output)) return failed;
    if (/could not compress code|code block too large/.test(output)) {
      const cart = further[Number(/\(cart #(\d+)\)/.exec(output)?.[1]) - 1];
      return { kind: 'tooLarge', ...(cart === undefined ? {} : { cart }) };
    }
  }
  if (pico8Outputs(format, base).every(o => created.includes(o))) return { kind: 'ok' };
  return output.includes('please capture a label') ? { kind: 'noLabel' } : failed;
}

export interface Pico8Command {
  file: string;
  args: readonly string[];
}

// The folder of the temporary folder that holds the files of a packed cart.
export const PACKED_FOLDER = 'in';

// files: those of a packed cart, by their names (m7 flow Call 11). They are written into PACKED_FOLDER before PICO-8
// starts, and cartPath is then relative to the temporary folder, as in/game.p8. further: the names of the further carts among
// them. windowsTemp: where that folder can be made then, so that PICO-8 can read in it (readableTempRoot).
export interface ExportRequest {
  pico8: Pico8Command;
  cartPath: string;
  files?: ReadonlyMap<string, Uint8Array>;
  further?: readonly string[];
  format: ExportFormat;
  destination: string;
  timeoutMs: number;
  tempRoot?: string;
  platform?: NodeJS.Platform;
  windowsTemp?: string;
}

export type ExportOutcome = { kind: 'ok'; files: string[]; leftovers?: string[] } | { kind: 'noLabel' } | { kind: 'unsafeName' }
  | { kind: 'notStarted'; error: string } | { kind: 'timedOut' } | { kind: 'notOpened' } | { kind: 'tooLarge'; cart?: string } | { kind: 'failed'; output: string }
  | { kind: 'notWritten'; path: string; error: string };

type Run = { kind: 'exited'; output: string } | { kind: 'notStarted'; error: string } | { kind: 'timedOut' };

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

function runPico8(pico8: Pico8Command, args: string[], cwd: string, timeoutMs: number): Promise<Run> {
  return new Promise(resolve => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(pico8.file, [...pico8.args, ...args], { cwd, windowsHide: true });
    } catch (error) {
      // On Windows, spawn throws instead of emitting error for a file that is not a program.
      resolve({ kind: 'notStarted', error: messageOf(error) });
      return;
    }
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));
    let timedOut = false;
    // An SDL program such as PICO-8 takes SIGTERM as a quit request, which a hung one never reads. kill returns
    // false when the process has already ended, and close then reports that run. A killed run still waits for the
    // process to end, since Windows does not remove the working folder of a running process.
    const timer = setTimeout(() => { timedOut = child.kill('SIGKILL'); }, timeoutMs);
    // With no messages and no abort signal, a process that started emits error only when the kill fails. Node does
    // not promise an exit event after an error event, so the error ends the run.
    child.on('error', error => {
      clearTimeout(timer);
      resolve(child.pid === undefined ? { kind: 'notStarted', error: error.message } : { kind: 'timedOut' });
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve(timedOut ? { kind: 'timedOut' } : { kind: 'exited', output: Buffer.concat(chunks).toString() });
    });
  });
}

// Whether PICO-8 says that it did not open the cart for the characters in its path. It prints ? for each one that it cannot read,
// which Windows allows in no path.
const lacksCharacters = (output: string, platform: NodeJS.Platform) => platform === 'win32' && /^could not load .*\?/m.test(output);

const notWritten = (target: string, error: unknown): ExportOutcome => ({ kind: 'notWritten', path: target, error: messageOf(error) });

// A file or folder that Windows or a scanner still holds may refuse removal for a moment. What stays behind does not
// change what was exported, so this only tells whether the target is gone.
const removeQuietly = (target: string) =>
  fs.promises.rm(target, { recursive: true, force: true, maxRetries: 5 }).then(() => true, () => false);

// Each old target is moved aside before any new file is copied, and moved back when a step fails, so a failed export
// leaves the earlier one as it was. A recursive remove of a folder can fail halfway, after deleting part of it.
async function replaceTargets(sources: readonly string[], targets: readonly string[]): Promise<ExportOutcome> {
  const moved: { target: string; aside: string }[] = [];
  const undo = async (copied: readonly string[]) => {
    for (const target of copied) await removeQuietly(target);
    for (const { target, aside } of moved) await fs.promises.rename(aside, target).catch(() => undefined);
  };
  for (const target of targets) {
    const aside = path.join(path.dirname(target), `${path.basename(target)}.${randomBytes(4).toString('hex')}.old`);
    try {
      await fs.promises.rename(target, aside);
      moved.push({ target, aside });
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === 'ENOENT') continue;
      await undo([]);
      return notWritten(target, error);
    }
  }
  for (let i = 0; i < targets.length; i++) {
    try {
      await fs.promises.cp(sources[i], targets[i], { recursive: true });
    } catch (error) {
      await undo(targets.slice(0, i + 1));
      return notWritten(targets[i], error);
    }
  }
  const leftovers: string[] = [];
  for (const { aside } of moved) if (!await removeQuietly(aside)) leftovers.push(aside);
  return leftovers.length > 0 ? { kind: 'ok', files: [...targets], leftovers } : { kind: 'ok', files: [...targets] };
}

// PICO-8 0.2.7 writes nothing for an absolute output path and writes a relative one into its working folder, so it
// exports into a fresh temporary folder and the files are copied from there. A packed cart is read from that folder too.
export async function exportWithPico8(request: ExportRequest): Promise<ExportOutcome> {
  const { format, destination, files, further = [], platform = process.platform } = request;
  const base = exportBaseName(format, path.basename(destination));
  if (base === undefined) return { kind: 'unsafeName' };
  const own = request.tempRoot ?? os.tmpdir();
  const root = files === undefined ? own : readableTempRoot(own, platform, request.windowsTemp) ?? own;
  let dir: string;
  try {
    dir = await fs.promises.mkdtemp(path.join(root, 'pico-8-toolbox-'));
  } catch (error) {
    return notWritten(root, error);
  }
  try {
    if (files !== undefined) {
      const folder = path.join(dir, PACKED_FOLDER);
      try {
        await fs.promises.mkdir(folder);
        for (const [name, bytes] of files) await fs.promises.writeFile(path.join(folder, name), bytes);
      } catch (error) {
        return notWritten(folder, error);
      }
    }
    // PICO-8 takes the further carts in the same argument.
    const asked = [base + EXPORT_EXTENSIONS[format], ...further.map(name => `${PACKED_FOLDER}/${name}`)].join(' ');
    const run = await runPico8(request.pico8, [request.cartPath, '-export', asked], dir, request.timeoutMs);
    if (run.kind !== 'exited') return run;
    if (lacksCharacters(run.output, platform)) return { kind: 'notOpened' };
    let created: string[];
    try {
      created = await fs.promises.readdir(dir);
    } catch (error) {
      return notWritten(dir, error);
    }
    const check = interpretExport(format, base, run.output, created, further);
    if (check.kind !== 'ok') return check;
    const sources = pico8Outputs(format, base).map(o => path.join(dir, o));
    return await replaceTargets(sources, exportTargets(format, base, destination));
  } finally {
    await removeQuietly(dir);
  }
}
