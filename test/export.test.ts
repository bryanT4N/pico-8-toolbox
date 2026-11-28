import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { exportBaseName, exportWithPico8, interpretExport, pico8Outputs } from '../src/pico8/export';
import { fixture, repoFile } from './helpers';

describe('export', () => {
  const pico8 = { file: process.execPath, args: [repoFile('test', 'fake-pico8.js')] };
  let tempRoot: string;
  let destRoot: string;
  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'export-temp-'));
    destRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'export-dest-'));
  });
  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true });
    fs.rmSync(destRoot, { recursive: true, force: true });
  });

  it('reads what PICO-8 printed', () => {
    assert.deepEqual(interpretExport('html', 'g', 'EXPORT: g.html\ng.js\ng.html\n', ['g.html', 'g.js']), { kind: 'ok' });
    assert.deepEqual(interpretExport('bin', 'g', 'EXPORT: g.bin\nno icon found\nplease capture a label or use -i\n', []), { kind: 'noLabel' });
    assert.deepEqual(interpretExport('html', 'g', 'EXPORT: g.html\nplease capture a label first\n', []), { kind: 'noLabel' });
    assert.deepEqual(interpretExport('p8png', 'cart', 'EXPORT: C:/x/out.p8.png\n', []), { kind: 'failed', output: '' });
    assert.deepEqual(interpretExport('sheet', 'cart', 'EXPORT: cart.png\nexported spritesheet\n', ['cart.png']), { kind: 'ok' });
  });
  it('names the files PICO-8 makes', () => {
    assert.deepEqual(pico8Outputs('html', 'g'), ['g.html', 'g.js']);
    assert.deepEqual(pico8Outputs('bin', 'g'), ['g.bin']);
    assert.equal(exportBaseName('html', 'my game.html'), undefined);
    assert.equal(exportBaseName('bin', '游戏.bin'), undefined);
    assert.equal(exportBaseName('bin', 'game.bin'), 'game');
    assert.equal(exportBaseName('p8png', 'my cart.p8.png'), 'cart');
  });
  it('exports HTML into a folder whose path has spaces and non-ASCII characters', async () => {
    const dest = path.join(destRoot, 'a b 中文', 'game.html'); fs.mkdirSync(path.dirname(dest));
    const outcome = await exportWithPico8({ pico8, cartPath: fixture('basic.p8'), format: 'html', destination: dest, timeoutMs: 10000, tempRoot });
    assert.deepEqual(outcome, { kind: 'ok', files: [dest, path.join(path.dirname(dest), 'game.js')] });
    assert.ok(fs.existsSync(dest)); assert.deepEqual(fs.readdirSync(tempRoot), []);
  });
  it('exports a .p8.png under a name with a space', async () => {
    const dest = path.join(destRoot, 'my cart.p8.png');
    assert.equal((await exportWithPico8({ pico8, cartPath: fixture('basic.p8'), format: 'p8png', destination: dest, timeoutMs: 10000, tempRoot })).kind, 'ok');
    assert.equal(fs.readFileSync(dest, 'utf8'), fixture('basic.p8'));
  });
  it('refuses an HTML name with a space before starting PICO-8', async () => {
    assert.deepEqual(await exportWithPico8({ pico8, cartPath: fixture('basic.p8'), format: 'html', destination: path.join(destRoot, 'my game.html'), timeoutMs: 10000, tempRoot }), { kind: 'unsafeName' });
    assert.deepEqual(fs.readdirSync(destRoot), []);
  });
  it('reports a missing label, a run that creates nothing and a run that does not end', async () => {
    const run = (mode: string, timeoutMs = 10000) => { process.env.FAKE_PICO8 = mode;
      return exportWithPico8({ pico8, cartPath: fixture('basic.p8'), format: 'html', destination: path.join(destRoot, 'g.html'), timeoutMs, tempRoot }); };
    try {
      assert.deepEqual(await run('nolabel'), { kind: 'noLabel' });
      assert.deepEqual(await run('silent'), { kind: 'failed', output: '' });
      assert.deepEqual(await run('hang', 500), { kind: 'timedOut' });
    } finally { delete process.env.FAKE_PICO8; }
    assert.deepEqual(fs.readdirSync(tempRoot), []);
  });
  it('reports a PICO-8 that cannot be started', async () => {
    const missing = { file: path.join(destRoot, 'no-pico8.exe'), args: [] };
    const outcome = await exportWithPico8({ pico8: missing, cartPath: fixture('basic.p8'), format: 'p8png', destination: path.join(destRoot, 'c.p8.png'), timeoutMs: 10000, tempRoot });
    assert.equal(outcome.kind, 'notStarted');
    assert.match((outcome as { error: string }).error, /ENOENT/);
    const notProgram = { file: fixture('basic.p8'), args: [] };
    assert.equal((await exportWithPico8({ pico8: notProgram, cartPath: fixture('basic.p8'), format: 'p8png', destination: path.join(destRoot, 'c.p8.png'), timeoutMs: 10000, tempRoot })).kind, 'notStarted');
    assert.deepEqual(fs.readdirSync(tempRoot), []); assert.deepEqual(fs.readdirSync(destRoot), []);
  });
  it('replaces an existing binary folder', async () => {
    const dest = path.join(destRoot, 'game.bin'); fs.mkdirSync(dest); fs.writeFileSync(path.join(dest, 'old.txt'), '');
    await exportWithPico8({ pico8, cartPath: fixture('basic.p8'), format: 'bin', destination: dest, timeoutMs: 10000, tempRoot });
    assert.deepEqual(fs.readdirSync(dest), ['game_windows.zip']);
  });
});
