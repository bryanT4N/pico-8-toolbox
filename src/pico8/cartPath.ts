// The path by which PICO-8 is given a file. On Windows, PICO-8 0.2.7 opens a path with characters outside ASCII only where the
// language of the system has them. Windows keeps a short name of ASCII characters for each file of the system volume, and of
// other volumes where someone turned that on, by which PICO-8 opens it on every computer.
import { execFile } from 'child_process';
import * as fs from 'fs';
import { opensAnywhere } from './locate';
import { POWERSHELL } from './powershell';

// Prints the path of short names, in which a part without one has its own. The bytes go out as UTF-8 by themselves, since
// PowerShell writes a text in the encoding of its console.
const SCRIPT = `
$path = (New-Object -ComObject Scripting.FileSystemObject).GetFile($env:PICO8_TOOLBOX_PATH).ShortPath
$bytes = [Text.Encoding]::UTF8.GetBytes($path)
[Console]::OpenStandardOutput().Write($bytes, 0, $bytes.Length)`;
const TIMEOUT_MS = 20 * 1000;

function askWindows(file: string): Promise<string | undefined> {
  const options = { encoding: 'utf8' as const, env: { ...process.env, PICO8_TOOLBOX_PATH: file }, windowsHide: true, timeout: TIMEOUT_MS };
  return new Promise(resolve => {
    execFile(POWERSHELL, ['-NoProfile', '-NonInteractive', '-Command', SCRIPT], options, (error, output) => resolve(error ? undefined : output));
  });
}

// The paths found, by the files' own, since a start of PowerShell takes about half a second.
const found = new Map<string, string>();

function isSameFile(a: string, b: string): boolean {
  try {
    const [one, other] = [a, b].map(file => fs.statSync(file, { bigint: true }));
    return one.ino === other.ino && one.dev === other.dev;
  } catch {
    return false;
  }
}

// The file's own path where it has only ASCII characters, on macOS and Linux, and where Windows does not answer. ask: what
// SCRIPT prints for the file, undefined where it fails.
export async function pathForPico8(file: string, platform: NodeJS.Platform, ask = askWindows): Promise<string> {
  if (opensAnywhere(file, platform)) return file;
  const known = found.get(file);
  if (known !== undefined && isSameFile(known, file)) return known;
  const answer = await ask(file);
  if (answer === undefined) return file;
  // A name of ASCII stays, so that PICO-8 shows it in full.
  const short = answer.split('\\');
  const opened = file.split(/[\\/]/).map((name, k) => (opensAnywhere(name, platform) ? name : short[k] || name)).join('\\');
  found.set(file, opened);
  return opened;
}
