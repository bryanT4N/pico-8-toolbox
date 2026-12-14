import * as assert from 'assert';
import { cartsFolder } from '../src/pico8/cartsFolder';

// A part of the config.txt that PICO-8 0.2.7 writes on Windows at its first start, with this line for its root folder.
const config = (root: string) => ['// - - - - - - - -', '// Configuration for pico-8', '', 'window_size 0 0 // window width, height', '',
  '// Desktop for saving screenshots etc. Defaults to $HOME/Desktop', 'desktop_path ', '', '// Location of pico-8\'s root folder', root, '', '',
  '// Location of cartridge save data', 'cdata_path C:/Users/a b/AppData/Roaming/pico-8/cdata/', ''].join('\r\n');

// The folder for a config.txt of this text, or for none, and the file that was read for it.
async function folderOf(platform: NodeJS.Platform, text: string | undefined, env: NodeJS.ProcessEnv = {}, home = platform === 'win32' ? 'C:\\Users\\a b' : '/home/a') {
  const read: string[] = [];
  const folder = await cartsFolder(platform, env, home, async file => {
    read.push(file);
    if (text === undefined) throw new Error('no such file');
    return text;
  });
  return { folder, read };
}

describe('the folder in which PICO-8 keeps its carts', () => {
  it('is the root_path of config.txt in the data folder of PICO-8 on each system, without the slash at its end', async () => {
    const env = { APPDATA: 'C:\\Users\\a b\\AppData\\Roaming' };
    assert.deepEqual(await folderOf('win32', config('root_path C:/Users/a b/AppData/Roaming/pico-8/carts/'), env),
      { folder: 'C:\\Users\\a b\\AppData\\Roaming\\pico-8\\carts', read: ['C:\\Users\\a b\\AppData\\Roaming\\pico-8\\config.txt'] });
    assert.deepEqual(await folderOf('darwin', config('root_path /Users/a/My Games/')),
      { folder: '/Users/a/My Games', read: ['/home/a/Library/Application Support/pico-8/config.txt'] });
    assert.deepEqual(await folderOf('linux', config('root_path /srv/p8')), { folder: '/srv/p8', read: ['/home/a/.lexaloffle/pico-8/config.txt'] });
  });

  it('is carts in the data folder where there is no config.txt, or where its root_path is missing, empty, or no whole path', async () => {
    const texts = [undefined, '', config(''), config('root_path '), config('root_path .'), config('root_path carts/'), config('my_root_path /x/')];
    for (const text of texts) {
      assert.equal((await folderOf('linux', text)).folder, '/home/a/.lexaloffle/pico-8/carts', JSON.stringify(text));
      assert.equal((await folderOf('darwin', text)).folder, '/home/a/Library/Application Support/pico-8/carts', JSON.stringify(text));
      assert.equal((await folderOf('win32', text, { APPDATA: 'D:\\data' })).folder, 'D:\\data\\pico-8\\carts', JSON.stringify(text));
    }
  });

  it('finds the data folder of Windows without APPDATA, and takes a comment after the path for none of it', async () => {
    assert.equal((await folderOf('win32', undefined)).folder, 'C:\\Users\\a b\\AppData\\Roaming\\pico-8\\carts');
    assert.equal((await folderOf('win32', config('root_path D:/p8/ // all of them'))).folder, 'D:\\p8');
    // A folder of the network starts with two slashes itself.
    assert.equal((await folderOf('win32', config('root_path //server/share/p8/'))).folder, '\\\\server\\share\\p8');
  });

  it('is carts in the data folder where the path is written in other bytes than UTF-8', async () => {
    const text = new TextDecoder().decode(Uint8Array.from([...Buffer.from('root_path C:/Users/'), 0xd5, 0xc5, ...Buffer.from('/carts/\r\n')]));
    assert.equal((await folderOf('win32', text, { APPDATA: 'D:\\data' })).folder, 'D:\\data\\pico-8\\carts');
  });
});
