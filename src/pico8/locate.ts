import * as path from 'path';

export type Pico8Lookup =
  | { kind: 'found'; path: string }
  | { kind: 'settingRelative'; path: string }
  | { kind: 'settingNotFile'; path: string }
  | { kind: 'notFound'; tried: string[] };

export function defaultPico8Paths(platform: NodeJS.Platform, home: string): string[] {
  switch (platform) {
    case 'win32': return ['C:/Program Files/pico-8/pico8.exe', 'C:/Program Files (x86)/pico-8/pico8.exe'];
    case 'darwin': return ['/Applications/PICO-8.app/Contents/MacOS/pico8'];
    case 'linux': return [path.posix.join(home, 'pico-8', 'pico8')];
    default: return [];
  }
}

// macOS shows PICO-8 as the bundle PICO-8.app, and the program that starts is the one inside it.
export function pico8Program(file: string, platform: NodeJS.Platform): string {
  return platform === 'darwin' && /\.app\/?$/i.test(file) ? path.posix.join(file, 'Contents', 'MacOS', 'pico8') : file;
}

// A path that is not absolute is read against a working folder: the check reads it against the folder of the
// extension host and the start against the folder PICO-8 runs in, so the two could name different files. On Windows
// a path with no drive, such as \pico-8\pico8.exe, is read against the drive of the working folder.
function isAbsolute(file: string, platform: NodeJS.Platform): boolean {
  return platform === 'win32' ? /^([a-z]:[\\/]|[\\/]{2})/i.test(file) : path.posix.isAbsolute(file);
}

// A setting that does not name a file is reported rather than passed over, so that the user does not run another
// PICO-8 than the one they chose.
export function locatePico8(setting: string, platform: NodeJS.Platform, home: string, isFile: (p: string) => boolean): Pico8Lookup {
  if (setting !== '') {
    if (!isAbsolute(setting, platform)) return { kind: 'settingRelative', path: setting };
    const program = pico8Program(setting, platform);
    return isFile(program) ? { kind: 'found', path: program } : { kind: 'settingNotFile', path: setting };
  }
  const tried = defaultPico8Paths(platform, home);
  const found = tried.find(isFile);
  return found === undefined ? { kind: 'notFound', tried } : { kind: 'found', path: found };
}

// PICO-8 0.2.7 on Windows reads each character outside ASCII in its arguments as ?, so it cannot load such a
// cart ("could not load").
export function pico8CanOpen(cartPath: string, platform: NodeJS.Platform): boolean {
  return platform !== 'win32' || !/[^\x00-\x7f]/.test(cartPath);
}

// The folder in which a temporary folder that PICO-8 reads from is made: the temporary folder given or, where PICO-8 opens
// nothing in it, as on Windows under a user name with characters outside ASCII, the temporary folder of Windows; undefined
// where PICO-8 opens nothing there either. PICO-8 0.2.7 on Windows does not open a cart in such a folder by a name from its
// working folder either.
export function readableTempRoot(tempRoot: string, platform: NodeJS.Platform, windowsTemp?: string): string | undefined {
  const roots = [tempRoot, windowsTemp ?? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Temp')];
  return roots.find(root => pico8CanOpen(root, platform));
}
