import * as assert from 'assert';
import { defaultPico8Paths, locatePico8, pico8CanOpen } from '../src/pico8/locate';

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
    assert.deepEqual(locatePico8('D:/p8/pico8.exe', 'win32', 'C:/Users/u', is('C:/Program Files/pico-8/pico8.exe')), { kind: 'settingMissing', path: 'D:/p8/pico8.exe' });
    assert.deepEqual(locatePico8('', 'win32', 'C:/Users/u', is('C:/Program Files (x86)/pico-8/pico8.exe')), { kind: 'found', path: 'C:/Program Files (x86)/pico-8/pico8.exe' });
    assert.deepEqual(locatePico8('', 'linux', '/home/u', is()), { kind: 'notFound', tried: ['/home/u/pico-8/pico8'] });
  });
  it('knows that PICO-8 on Windows cannot open a path outside ASCII', () => {
    assert.equal(pico8CanOpen('C:/Users/Leixuan Tan/game.p8', 'win32'), true);
    assert.equal(pico8CanOpen('C:/游戏/game.p8', 'win32'), false);
    assert.equal(pico8CanOpen('/home/u/游戏/game.p8', 'linux'), true);
  });
});
