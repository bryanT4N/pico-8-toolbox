import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { pathForPico8 } from '../src/pico8/cartPath';

const answering = (answer: string | undefined) => {
  const asked: string[] = [];
  return { asked, ask: async (file: string) => { asked.push(file); return answer; } };
};

describe('the path by which PICO-8 is given a file', () => {
  const windows = process.platform === 'win32' ? it : it.skip;
  let dir: string;
  beforeEach(() => { dir = fs.mkdtempSync(path.join(os.tmpdir(), 'cart-path-')); });
  afterEach(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 }));

  it('is the file\'s own where its characters are ASCII, and on macOS and Linux, without a question to Windows', async () => {
    const { asked, ask } = answering(undefined);
    assert.equal(await pathForPico8('C:\\Some One\\game.p8', 'win32', ask), 'C:\\Some One\\game.p8');
    assert.deepEqual([await pathForPico8('/Users/u/游戏/game.p8', 'darwin', ask), await pathForPico8('/home/u/游戏/game.p8', 'linux', ask)],
      ['/Users/u/游戏/game.p8', '/home/u/游戏/game.p8']);
    assert.deepEqual(asked, []);
  });
  it('has the short names of Windows for the parts outside ASCII alone', async () => {
    const { ask } = answering('C:\\Users\\SOMEON~1\\B104~1\\LONGNA~1\\E480~1.P8');
    assert.equal(await pathForPico8('c:\\Users\\Some One\\我的 游戏\\long name here\\金币洞穴.p8', 'win32', ask), 'c:\\Users\\Some One\\B104~1\\long name here\\E480~1.P8');
    assert.equal(await pathForPico8('c:/Users/Some One/我的 游戏/long name here/game.p8', 'win32', ask), 'c:\\Users\\Some One\\B104~1\\long name here\\game.p8');
  });
  it('is the file\'s own where Windows keeps no short names, or does not answer', async () => {
    const file = 'D:\\游戏\\game.p8';
    for (const answer of [file, '', undefined]) assert.equal(await pathForPico8(file, 'win32', answering(answer).ask), file, answer);
  });
  windows('asks Windows once for a file, and again where the path found names another file by then', async () => {
    const file = path.join(dir, '游戏.p8'), short = path.join(dir, 'short.p8'), { asked, ask } = answering(short);
    fs.writeFileSync(file, 'the cart');
    fs.linkSync(file, short);
    assert.deepEqual([await pathForPico8(file, 'win32', ask), await pathForPico8(file, 'win32', ask), asked.length], [short, short, 1]);
    fs.rmSync(short);
    fs.writeFileSync(short, 'another cart');
    await pathForPico8(file, 'win32', ask);
    assert.equal(asked.length, 2);
  });
  windows('names the same file on this computer', async () => {
    const file = path.join(dir, '我的 游戏', '金币洞穴.p8');
    fs.mkdirSync(path.dirname(file));
    fs.writeFileSync(file, 'the cart');
    assert.equal(fs.readFileSync(await pathForPico8(file, 'win32'), 'utf8'), 'the cart');
  });
});
