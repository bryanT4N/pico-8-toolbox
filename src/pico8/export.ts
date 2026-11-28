import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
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

// PICO-8 0.2.7 cuts an output name at its first space and on Windows reads each character outside ASCII as ?, so
// such a base is refused. The formats that do not keep their names are made under a fixed name and copied.
export function exportBaseName(format: ExportFormat, chosenFileName: string): string | undefined {
  if (!keepsNames(format)) return 'cart';
  const base = chosenFileName.slice(0, chosenFileName.length - path.extname(chosenFileName).length);
  return /^[\x21-\x7e]+$/.test(base) ? base : undefined;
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

export type ExportOutcome = { kind: 'ok'; files: string[] } | { kind: 'noLabel' } | { kind: 'unsafeName' }
  | { kind: 'notStarted'; error: string } | { kind: 'timedOut' } | { kind: 'failed'; output: string };

type Run = { kind: 'exited'; output: string } | { kind: 'notStarted'; error: string } | { kind: 'timedOut' };

function runPico8(pico8: Pico8Command, args: string[], cwd: string, timeoutMs: number): Promise<Run> {
  return new Promise(resolve => {
    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(pico8.file, [...pico8.args, ...args], { cwd, windowsHide: true });
    } catch (error) {
      // On Windows, spawn throws instead of emitting error for a file that is not a program.
      resolve({ kind: 'notStarted', error: (error as Error).message });
      return;
    }
    const chunks: Buffer[] = [];
    child.stdout.on('data', (chunk: Buffer) => chunks.push(chunk));
    child.stderr.on('data', (chunk: Buffer) => chunks.push(chunk));
    let timedOut = false;
    // A run that times out still waits for PICO-8 to end, since Windows does not remove the working folder of a
    // running process.
    const timer = setTimeout(() => { timedOut = true; child.kill(); }, timeoutMs);
    // Node does not promise an exit event after an error event, such as the one for a missing file, so the error
    // ends the run.
    child.on('error', error => { clearTimeout(timer); resolve({ kind: 'notStarted', error: error.message }); });
    child.on('close', () => {
      clearTimeout(timer);
      resolve(timedOut ? { kind: 'timedOut' } : { kind: 'exited', output: Buffer.concat(chunks).toString() });
    });
  });
}

// PICO-8 0.2.7 writes nothing for an absolute output path and writes a relative one into its working folder, so it
// exports into a fresh temporary folder and the files are copied from there.
export async function exportWithPico8(request: ExportRequest): Promise<ExportOutcome> {
  const { format, destination } = request;
  const base = exportBaseName(format, path.basename(destination));
  if (base === undefined) return { kind: 'unsafeName' };
  const dir = await fs.promises.mkdtemp(path.join(request.tempRoot ?? os.tmpdir(), 'pico-8-toolbox-'));
  try {
    const run = await runPico8(request.pico8, [request.cartPath, '-export', base + EXPORT_EXTENSIONS[format]], dir, request.timeoutMs);
    if (run.kind !== 'exited') return run;
    const check = interpretExport(format, base, run.output, await fs.promises.readdir(dir));
    if (check.kind !== 'ok') return check;
    const files: string[] = [];
    for (const output of pico8Outputs(format, base)) {
      const target = keepsNames(format) ? path.join(path.dirname(destination), output) : destination;
      await fs.promises.rm(target, { recursive: true, force: true });
      await fs.promises.cp(path.join(dir, output), target, { recursive: true });
      files.push(target);
    }
    return { kind: 'ok', files };
  } finally {
    await fs.promises.rm(dir, { recursive: true, force: true });
  }
}
