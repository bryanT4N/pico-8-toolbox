import * as assert from 'assert';
import { ChildProcess } from 'child_process';
import { once } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { defaultExportName, ExportFormat, ExportOutcome, ExportRequest, exportBaseName, exportTargets, exportWithPico8, interpretExport, pico8Outputs } from '../src/pico8/export';
import { fixture, repoFile } from './helpers';

// Replaces a method for the length of a run. The export module looks the method up on the same object at each call.
async function patched<T, K extends keyof T>(target: T, key: K, replacement: T[K], run: () => Promise<void>): Promise<void> {
  const original = target[key];
  target[key] = replacement;
  try { await run(); } finally { target[key] = original; }
}

const where = (outcome: ExportOutcome) => outcome.kind === 'notWritten' ? outcome.path : outcome.kind;

describe('export', () => {
  const pico8 = { file: process.execPath, args: [repoFile('test', 'fake-pico8.js')] };
  let tempRoot: string;
  let destRoot: string;
  const exportTo = (format: ExportFormat, destination: string, more: Partial<ExportRequest> = {}) =>
    exportWithPico8({ pico8, cartPath: fixture('basic.p8'), format, destination, timeoutMs: 10000, tempRoot, ...more });
  beforeEach(() => {
    tempRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'export-temp-'));
    destRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'export-dest-'));
  });
  afterEach(() => {
    fs.rmSync(tempRoot, { recursive: true, force: true, maxRetries: 5 });
    fs.rmSync(destRoot, { recursive: true, force: true, maxRetries: 5 });
  });

  it('reads what PICO-8 printed', () => {
    assert.deepEqual(interpretExport('html', 'g', 'EXPORT: g.html\ng.js\ng.html\n', ['g.html', 'g.js']), { kind: 'ok' });
    assert.deepEqual(interpretExport('bin', 'g', 'EXPORT: g.bin\nno icon found\nplease capture a label or use -i\n', []), { kind: 'noLabel' });
    assert.deepEqual(interpretExport('html', 'g', 'EXPORT: g.html\nplease capture a label first\n', []), { kind: 'noLabel' });
    assert.deepEqual(interpretExport('p8png', 'cart', 'EXPORT: C:/x/out.p8.png\n', []), { kind: 'failed', output: '' });
    assert.deepEqual(interpretExport('sheet', 'cart', 'EXPORT: cart.png\nexported spritesheet\n', ['cart.png']), { kind: 'ok' });
  });
  it('reads the CRLF line breaks that PICO-8 prints on Windows', () =>
    assert.deepEqual(interpretExport('html', 'g', 'EXPORT: g.html\r\ng.js\r\ng.html\r\n', ['g.js']), { kind: 'failed', output: 'g.js\ng.html' }));
  it('names the files PICO-8 makes', () => {
    assert.deepEqual(pico8Outputs('html', 'g'), ['g.html', 'g.js']);
    assert.deepEqual(pico8Outputs('bin', 'g'), ['g.bin']);
    assert.equal(exportBaseName('html', 'my game.html'), undefined);
    assert.equal(exportBaseName('bin', '游戏.bin'), undefined);
    assert.equal(exportBaseName('bin', 'game.bin'), 'game');
    assert.equal(exportBaseName('p8png', 'my cart.p8.png'), 'cart');
    assert.equal(exportBaseName('html', 'a,b.html'), undefined);
    assert.equal(exportBaseName('bin', '-g.bin'), undefined);
    assert.equal(exportBaseName('html', 'my-game.html'), 'my-game');
    const d = (name: string) => path.join('d', name);
    assert.deepEqual(exportTargets('html', 'game', d('game.htm')), [d('game.html'), d('game.js')]);
    assert.deepEqual(exportTargets('bin', 'game', d('game.exe')), [d('game.bin')]);
    assert.deepEqual(exportTargets('p8png', 'cart', d('my cart.p8.png')), [d('my cart.p8.png')]);
  });
  it('offers a name for HTML and a binary that PICO-8 accepts, and the name of the cart for the other formats', () => {
    const carts = ['basic', 'my game', 'a,b', '-g', '游戏', 'my.game', 'x-1', ''];
    assert.deepEqual(carts.map(cart => defaultExportName('html', cart)),
      ['basic.html', 'my_game.html', 'a_b.html', '_g.html', '__.html', 'my.game.html', 'x-1.html', 'cart.html']);
    for (const format of ['html', 'bin'] as const) {
      for (const cart of carts) assert.notEqual(exportBaseName(format, defaultExportName(format, cart)), undefined, `${format} ${cart}`);
    }
    assert.deepEqual(['my game', '游戏', ''].map(cart => defaultExportName('p8png', cart)), ['my game.p8.png', '游戏.p8.png', 'cart.p8.png']);
    assert.equal(defaultExportName('sheet', 'my game'), 'my game.png');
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
  it('ends a run that does not end with SIGKILL, which a hung PICO-8 cannot ignore', async () => {
    const kill = ChildProcess.prototype.kill;
    const signals: unknown[] = [];
    process.env.FAKE_PICO8 = 'hang';
    try {
      await patched(ChildProcess.prototype, 'kill', function (this: ChildProcess, signal?: NodeJS.Signals | number) {
        signals.push(signal);
        return kill.call(this, signal);
      }, async () => assert.deepEqual(await exportTo('html', path.join(destRoot, 'g.html'), { timeoutMs: 300 }), { kind: 'timedOut' }));
    } finally { delete process.env.FAKE_PICO8; }
    assert.deepEqual(signals, ['SIGKILL']);
  });
  it('reports a run that outlasts its time and cannot be killed as timed out, and judges a run that ended first by its files', async function () {
    this.timeout(10000);
    const kill = ChildProcess.prototype.kill;
    const unkilled: ChildProcess[] = [];
    try {
      process.env.FAKE_PICO8 = 'hang';
      await patched(ChildProcess.prototype, 'kill', function (this: ChildProcess) {
        unkilled.push(this);
        this.emit('error', Object.assign(new Error('kill EPERM'), { code: 'EPERM' }));
        return false;
      }, async () => assert.deepEqual(await exportTo('html', path.join(destRoot, 'g.html'), { timeoutMs: 300 }), { kind: 'timedOut' }));
      // kill returns false without an error when the process has already ended.
      process.env.FAKE_PICO8 = 'late';
      await patched(ChildProcess.prototype, 'kill', () => false, async () =>
        assert.equal((await exportTo('html', path.join(destRoot, 'g.html'), { timeoutMs: 100 })).kind, 'ok'));
    } finally {
      delete process.env.FAKE_PICO8;
      for (const child of unkilled) {
        const exited = once(child, 'exit');
        kill.call(child, 'SIGKILL');
        await exited;
      }
    }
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
    assert.deepEqual(fs.readdirSync(destRoot), ['game.bin']);
  });
  it('replaces the .js beside an HTML export', async () => {
    fs.writeFileSync(path.join(destRoot, 'game.js'), 'old');
    assert.equal((await exportTo('html', path.join(destRoot, 'game.html'))).kind, 'ok');
    assert.equal(fs.readFileSync(path.join(destRoot, 'game.js'), 'utf8'), '');
    assert.deepEqual(fs.readdirSync(destRoot).sort(), ['game.html', 'game.js']);
  });
  it('leaves the old files as they were when one cannot be moved aside or a new one cannot be copied', async () => {
    const html = path.join(destRoot, 'game.html'), js = path.join(destRoot, 'game.js');
    fs.writeFileSync(html, 'old html'); fs.writeFileSync(js, 'old js');
    const refused = Object.assign(new Error('EPERM: operation not permitted'), { code: 'EPERM' });
    const notWritten = { kind: 'notWritten', path: js, error: refused.message };
    const { rename, cp } = fs.promises;
    await patched(fs.promises, 'rename', async (from: fs.PathLike, to: fs.PathLike) => {
      if (from === js) throw refused;
      return rename(from, to);
    }, async () => assert.deepEqual(await exportTo('html', html), notWritten));
    await patched(fs.promises, 'cp', async (from: string | URL, to: string | URL, options?: fs.CopyOptions) => {
      if (to === js) throw refused;
      return cp(from, to, options);
    }, async () => assert.deepEqual(await exportTo('html', html), notWritten));
    assert.equal(fs.readFileSync(html, 'utf8'), 'old html'); assert.equal(fs.readFileSync(js, 'utf8'), 'old js');
    assert.deepEqual(fs.readdirSync(destRoot).sort(), ['game.html', 'game.js']); assert.deepEqual(fs.readdirSync(tempRoot), []);
  });
  it('reports a destination or a temporary folder that cannot be written', async () => {
    const file = path.join(destRoot, 'file'); fs.writeFileSync(file, '');
    assert.equal(where(await exportTo('p8png', path.join(file, 'c.p8.png'))), path.join(file, 'c.p8.png'));
    assert.equal(where(await exportTo('html', path.join(file, 'g.html'))), path.join(file, 'g.html'));
    assert.equal(where(await exportTo('p8png', path.join(destRoot, 'c.p8.png'), { tempRoot: file })), file);
    await patched(fs.promises, 'readdir', (async () => { throw new Error('EIO: i/o error'); }) as unknown as typeof fs.promises.readdir, async () =>
      assert.equal(path.dirname(where(await exportTo('p8png', path.join(destRoot, 'c.p8.png')))), tempRoot));
    assert.deepEqual(fs.readdirSync(destRoot), ['file']); assert.deepEqual(fs.readdirSync(tempRoot), []);
  });
  it('reports a finished export as done when its temporary folder cannot be removed', async () => {
    const rm = fs.promises.rm;
    await patched(fs.promises, 'rm', async (target: fs.PathLike, options?: fs.RmOptions) => {
      if (String(target).startsWith(tempRoot)) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
      return rm(target, options);
    }, async () => assert.equal((await exportTo('p8png', path.join(destRoot, 'c.p8.png'))).kind, 'ok'));
    assert.equal(fs.readFileSync(path.join(destRoot, 'c.p8.png'), 'utf8'), fixture('basic.p8'));
  });
  it('lists an old copy that cannot be removed once the new export is in place', async () => {
    const dest = path.join(destRoot, 'c.p8.png'); fs.writeFileSync(dest, 'old');
    const rm = fs.promises.rm;
    let outcome: ExportOutcome | undefined;
    await patched(fs.promises, 'rm', async (target: fs.PathLike, options?: fs.RmOptions) => {
      if (String(target).endsWith('.old')) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
      return rm(target, options);
    }, async () => { outcome = await exportTo('p8png', dest); });
    const leftovers = fs.readdirSync(destRoot).filter(f => f !== 'c.p8.png').map(f => path.join(destRoot, f));
    assert.equal(leftovers.length, 1);
    assert.deepEqual(outcome, { kind: 'ok', files: [dest], leftovers });
    assert.equal(fs.readFileSync(dest, 'utf8'), fixture('basic.p8')); assert.equal(fs.readFileSync(leftovers[0], 'utf8'), 'old');
  });
});
