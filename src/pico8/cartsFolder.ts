import * as path from 'path';

// The folder in which PICO-8 keeps its carts: the root_path of config.txt in its data folder, which PICO-8 writes there at
// its first start, else carts in the data folder. A PICO-8 that was started with a cart from elsewhere, as Run starts it,
// puts a cart that it saves under another name there (m7 flow Call 8, findings 58). read gives the text of a file, and
// rejects where it cannot. A root_path that is no whole path counts from where PICO-8 is started, so it names no folder
// here, and neither does one written in other bytes than UTF-8.
export async function cartsFolder(platform: NodeJS.Platform, env: NodeJS.ProcessEnv, home: string,
  read: (file: string) => Promise<string>): Promise<string> {
  const paths = platform === 'win32' ? path.win32 : path.posix;
  const data = platform === 'win32' ? paths.join(env.APPDATA ?? paths.join(home, 'AppData', 'Roaming'), 'pico-8')
    : platform === 'darwin' ? paths.join(home, 'Library', 'Application Support', 'pico-8')
      : paths.join(home, '.lexaloffle', 'pico-8');
  const config = await read(paths.join(data, 'config.txt')).catch(() => '');
  // The other lines of config.txt have comments after their values.
  const root = /^root_path[ \t]+(.*?)(?:[ \t]+\/\/.*)?[ \t]*\r?$/m.exec(config)?.[1] ?? '';
  // dirname drops the slash that PICO-8 ends the path with, but not that of the root of a drive.
  return paths.isAbsolute(root) && !root.includes('\ufffd') ? paths.dirname(paths.join(root, 'cart')) : paths.join(data, 'carts');
}
