import * as path from 'path';

export type Pico8Lookup = { kind: 'found'; path: string } | { kind: 'settingMissing'; path: string } | { kind: 'notFound'; tried: string[] };

export function defaultPico8Paths(platform: NodeJS.Platform, home: string): string[] {
  switch (platform) {
    case 'win32': return ['C:/Program Files/pico-8/pico8.exe', 'C:/Program Files (x86)/pico-8/pico8.exe'];
    case 'darwin': return ['/Applications/PICO-8.app/Contents/MacOS/pico8'];
    case 'linux': return [path.posix.join(home, 'pico-8', 'pico8')];
    default: return [];
  }
}

// A setting that names a missing file is reported rather than passed over, so that the user does not run another
// PICO-8 than the one they chose.
export function locatePico8(setting: string, platform: NodeJS.Platform, home: string, isFile: (p: string) => boolean): Pico8Lookup {
  if (setting !== '') return isFile(setting) ? { kind: 'found', path: setting } : { kind: 'settingMissing', path: setting };
  const tried = defaultPico8Paths(platform, home);
  const found = tried.find(isFile);
  return found === undefined ? { kind: 'notFound', tried } : { kind: 'found', path: found };
}

// PICO-8 0.2.7 on Windows reads each character outside ASCII in its arguments as ?, so it cannot load such a
// cart ("could not load").
export function pico8CanOpen(cartPath: string, platform: NodeJS.Platform): boolean {
  return platform !== 'win32' || !/[^\x00-\x7f]/.test(cartPath);
}
