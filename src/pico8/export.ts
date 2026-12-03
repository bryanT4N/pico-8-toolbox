import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import { randomBytes } from 'crypto';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';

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

// PICO-8 0.2.7 cuts an output name at its first space, reads a name with a comma as a list of carts, drops a name
// that starts with a hyphen, and on Windows reads each character outside ASCII as ?, so such a base is refused. The
// formats that do not keep their names are made under a fixed name and copied.
export function exportBaseName(format: ExportFormat, chosenFileName: string): string | undefined {
  if (!keepsNames(format)) return 'cart';
  const base = chosenFileName.slice(0, chosenFileName.length - path.extname(chosenFileName).length);
  return /^[\x21-\x7e]+$/.test(base) && !base.includes(',') && !base.startsWith('-') ? base : undefined;
}

// Under the formats that keep their names, each character that exportBaseName refuses becomes _, so that the name
// offered for an export is one it accepts.
export function defaultExportName(format: ExportFormat, cartBase: string): string {
  const name = cartBase === '' ? 'cart' : cartBase;
  const base = keepsNames(format) ? [...name].map(c => /[\x21-\x7e]/.test(c) && c !== ',' ? c : '_').join('').replace(/^-/, '_') : name;
  return base + EXPORT_EXTENSIONS[format];
}

export function exportTargets(format: ExportFormat, base: string, destination: string): string[] {
  return keepsNames(format) ? pico8Outputs(format, base).map(o => path.join(path.dirname(destination), o)) : [destination];
}

export type ExportCheck = { kind: 'ok' } | { kind: 'noLabel' } | { kind: 'failed'; output: string };

// PICO-8 0.2.7 prints "EXPORT: <name>" and exits 0 whether or not it writes anything, so the files it made decide.
// Without a label, HTML export prints "please capture a label first" and binary export "please capture a label or
// use -i".
export function interpretExport(format: ExportFormat, base: string, output: string, created: readonly string[]): ExportCheck {
  if (pico8Outputs(format, base).every(o => created.includes(o))) return { kind: 'ok' };
  if (output.includes('please capture a label')) return { kind: 'noLabel' };
  return { kind: 'failed', output: output.split(/\r?\n/).filter(line => !line.startsWith('EXPORT: ')).join('\n').trim() };
}

export interface Pico8Command {
  file: string;
  args: readonly string[];
}

export interface ExportRequest {
  pico8: Pico8Command;
  cartPath: string;
  format: ExportFormat;
  destination: string;
  timeoutMs: number;
  tempRoot?: string;
}

export type ExportOutcome = { kind: 'ok'; files: string[]; leftovers?: string[] } | { kind: 'noLabel' } | { kind: 'unsafeName' }
  | { kind: 'notStarted'; error: string } | { kind: 'timedOut' } | { kind: 'failed'; output: string }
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
// exports into a fresh temporary folder and the files are copied from there.
export async function exportWithPico8(request: ExportRequest): Promise<ExportOutcome> {
  const { format, destination } = request;
  const base = exportBaseName(format, path.basename(destination));
  if (base === undefined) return { kind: 'unsafeName' };
  const root = request.tempRoot ?? os.tmpdir();
  let dir: string;
  try {
    dir = await fs.promises.mkdtemp(path.join(root, 'pico-8-toolbox-'));
  } catch (error) {
    return notWritten(root, error);
  }
  try {
    const run = await runPico8(request.pico8, [request.cartPath, '-export', base + EXPORT_EXTENSIONS[format]], dir, request.timeoutMs);
    if (run.kind !== 'exited') return run;
    let created: string[];
    try {
      created = await fs.promises.readdir(dir);
    } catch (error) {
      return notWritten(dir, error);
    }
    const check = interpretExport(format, base, run.output, created);
    if (check.kind !== 'ok') return check;
    const sources = pico8Outputs(format, base).map(o => path.join(dir, o));
    return await replaceTargets(sources, exportTargets(format, base, destination));
  } finally {
    await removeQuietly(dir);
  }
}
