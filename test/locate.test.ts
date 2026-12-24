import * as assert from 'assert';
import { defaultPico8Paths, locatePico8, opensAnywhere, pico8Program, readableTempRoot } from '../src/pico8/locate';

describe('finding PICO-8', () => {
  it('lists the usual places of PICO-8', () => {
    assert.deepEqual(defaultPico8Paths('win32', 'C:/Users/u'), ['C:/Program Files/pico-8/pico8.exe', 'C:/Program Files (x86)/pico-8/pico8.exe']);
    assert.deepEqual(defaultPico8Paths('darwin', '/Users/u'), ['/Applications/PICO-8.app/Contents/MacOS/pico8']);
    assert.deepEqual(defaultPico8Paths('linux', '/home/u'), ['/home/u/pico-8/pico8']);
    assert.deepEqual(defaultPico8Paths('freebsd', '/home/u'), []);
  });
  it('uses the setting alone when it is set', () => {
    const is = (...files: string[]) => (p: string) => files.includes(p);
    assert.deepEqual(locatePico8('D:/p8/pico8.exe', 'win32', 'C:/Users/u', is('D:/p8/pico8.exe')), { kind: 'found', path: 'D:/p8/pico8.exe' });
    assert.deepEqual(locatePico8('D:/p8/pico8.exe', 'win32', 'C:/Users/u', is('C:/Program Files/pico-8/pico8.exe')), { kind: 'settingNotFile', path: 'D:/p8/pico8.exe' });
    assert.deepEqual(locatePico8('', 'win32', 'C:/Users/u', is('C:/Program Files (x86)/pico-8/pico8.exe')), { kind: 'found', path: 'C:/Program Files (x86)/pico-8/pico8.exe' });
    assert.deepEqual(locatePico8('', 'linux', '/home/u', is()), { kind: 'notFound', tried: ['/home/u/pico-8/pico8'] });
  });
  it('refuses a setting that is not an absolute path, since it would be read against another folder when PICO-8 starts', () => {
    const any = () => true;
    const relative = (setting: string, platform: NodeJS.Platform) => locatePico8(setting, platform, '/home/u', any).kind;
    assert.deepEqual(['pico-8/pico8.exe', 'pico8.exe', '.\\pico8.exe', '\\pico-8\\pico8.exe', '/pico-8/pico8.exe', 'C:pico8.exe'].map(s => relative(s, 'win32')),
      Array(6).fill('settingRelative'));
    assert.deepEqual(['C:\\pico-8\\pico8.exe', 'c:/pico-8/pico8.exe', '\\\\server\\share\\pico8.exe', '//server/share/pico8.exe'].map(s => relative(s, 'win32')),
      Array(4).fill('found'));
    assert.deepEqual(['./pico8', 'pico-8/pico8', '~/pico-8/pico8', '/home/u/pico-8/pico8'].map(s => relative(s, 'linux')),
      ['settingRelative', 'settingRelative', 'settingRelative', 'found']);
    assert.deepEqual(locatePico8('pico-8/pico8.exe', 'win32', '', any), { kind: 'settingRelative', path: 'pico-8/pico8.exe' });
  });
  it('starts the program inside a macOS application bundle', () => {
    const program = '/Applications/PICO-8.app/Contents/MacOS/pico8';
    assert.deepEqual(['/Applications/PICO-8.app', '/Applications/PICO-8.app/', '/Applications/pico-8.APP'].map(file => pico8Program(file, 'darwin')),
      [program, program, '/Applications/pico-8.APP/Contents/MacOS/pico8']);
    assert.equal(pico8Program(program, 'darwin'), program);
    assert.equal(pico8Program('C:/Tools/PICO-8.app', 'win32'), 'C:/Tools/PICO-8.app');
    assert.deepEqual(locatePico8('/Applications/PICO-8.app', 'darwin', '/Users/u', file => file === program), { kind: 'found', path: program });
    assert.deepEqual(locatePico8('/Applications/PICO-8.app', 'darwin', '/Users/u', () => false), { kind: 'settingNotFile', path: '/Applications/PICO-8.app' });
  });
  it('knows that PICO-8 on Windows opens only a path of ASCII on every computer', () => {
    assert.equal(opensAnywhere('C:/Users/Some One/game.p8', 'win32'), true);
    assert.equal(opensAnywhere('C:/游戏/game.p8', 'win32'), false);
    assert.equal(opensAnywhere('/home/u/游戏/game.p8', 'linux'), true);
  });
  it('gives the temporary folder in which PICO-8 reads files: the own one, or that of Windows where it opens nothing there', () => {
    const own = 'C:\\Users\\张三\\Temp', windows = 'C:\\Windows\\Temp';
    assert.equal(readableTempRoot('C:\\Users\\u\\Temp', 'win32', windows), 'C:\\Users\\u\\Temp');
    assert.deepEqual([readableTempRoot(own, 'win32', windows), readableTempRoot(own, 'win32', own)], [windows, undefined]);
    assert.equal(readableTempRoot('/tmp/张三', 'linux', windows), '/tmp/张三');
  });
});
