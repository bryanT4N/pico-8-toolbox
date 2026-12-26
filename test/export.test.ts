import * as assert from 'assert';
import { ChildProcess } from 'child_process';
import { once } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  defaultExportName, ExportFormat, ExportOutcome, ExportRequest, exportBaseName, exportTargets, exportWithPico8, interpretExport, pico8Outputs, takenAlong,
} from '../src/pico8/export';
import { cartText, fixture, repoFile } from './helpers';
import childProcess = require('child_process');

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
  // What PICO-8 prints of code that it cannot compress into a cartridge, in an export to .p8.png and in one to HTML or a
  // binary, whose files it writes all the same, with an empty game in them (findings 42).
  const TOO_LARGE = ['could not compress code', 'failed: code block too large'];
  const WITH_CODE = ['html', 'bin', 'p8png'] as const;
  it('reads code that is too large by what PICO-8 printed, with and without the files there', () => {
    for (const format of WITH_CODE) {
      const files = pico8Outputs(format, 'g');
      for (const said of TOO_LARGE) {
        for (const created of [[], files]) {
          const printed = [`EXPORT: ${files[0]}`, said, ...created, ''].join('\r\n');
          assert.deepEqual(interpretExport(format, 'g', printed, created), { kind: 'tooLarge' }, `${format}, ${said}, ${created.length} files`);
        }
      }
    }
  });
  it('reads an included file that is not there before the size of the code, which PICO-8 then names too, and gives what it printed, with and without the files there', () => {
    const missing = ['could not #include file:', 'enemies.lua'];
    for (const format of WITH_CODE) {
      const files = pico8Outputs(format, 'g');
      for (const after of [[], ...TOO_LARGE.map(said => [said])]) {
        for (const created of [[], files]) {
          const printed = [...missing, '', ...after, ...created];
          assert.deepEqual(interpretExport(format, 'g', [`EXPORT: ${files[0]}`, ...printed, ''].join('\r\n'), created),
            { kind: 'failed', output: printed.join('\n').trim() }, `${format}, ${after}, ${created.length} files`);
        }
      }
    }
  });
  it('names the further cart that PICO-8 gives by its number, and reads one that it did not find as a failure, with the files there', () => {
    const files = ['g.html', 'g.js'], further = ['art.p8', 'level1.p8'];
    const read = (...printed: string[]) =>
      interpretExport('html', 'g', ['EXPORT: g.html in/art.p8 in/level1.p8', 'exporting 3 carts', ...printed, 'g.js', 'g.html', ''].join('\r\n'), files, further);
    assert.deepEqual(read(), { kind: 'ok' });
    assert.deepEqual(read(TOO_LARGE[1], '  (cart #2)'), { kind: 'tooLarge', cart: 'level1.p8' });
    assert.deepEqual(read(TOO_LARGE[1]), { kind: 'tooLarge' });
    assert.deepEqual(read('could not #include file:', 'enemies.lua', '  (cart #1)'),
      { kind: 'failed', output: 'could not #include file:\nenemies.lua\n  (art.p8)\ng.js\ng.html' });
    assert.deepEqual(read('** in/level1.p8 not found'), { kind: 'failed', output: '** in/level1.p8 not found\ng.js\ng.html' });
    assert.deepEqual(interpretExport('html', 'g', 'EXPORT: g.html in/1.p8\ntoo many carts! max: 32\n', [], further), { kind: 'failed', output: 'too many carts! max: 32' });
  });
  it('goes by the files alone for the sprite sheet and a .p8, for which PICO-8 neither compresses the code nor reads an included file', () => {
    for (const format of ['sheet', 'p8'] as const) {
      const files = pico8Outputs(format, 'cart');
      for (const said of ['exported spritesheet', 'could not #include file:\nenemies.lua', ...TOO_LARGE]) {
        assert.deepEqual(interpretExport(format, 'cart', `EXPORT: ${files[0]}\n${said}\n`, files), { kind: 'ok' });
        assert.deepEqual(interpretExport(format, 'cart', `EXPORT: ${files[0]}\n${said}\n`, []), { kind: 'failed', output: said });
      }
    }
  });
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
    const carts = ['basic', 'my game', 'a,b', '-g', '游戏', 'my.game', 'x-1', '', 'cave 洞穴 2', '_x_'];
    assert.deepEqual(carts.map(cart => defaultExportName('html', cart)),
      ['basic.html', 'my_game.html', 'a_b.html', 'g.html', 'cart.html', 'my.game.html', 'x-1.html', 'cart.html', 'cave_2.html', '_x_.html']);
    for (const format of ['html', 'bin'] as const) {
      for (const cart of carts) assert.notEqual(exportBaseName(format, defaultExportName(format, cart)), undefined, `${format} ${cart}`);
    }
    assert.deepEqual(['my game', '游戏', ''].map(cart => defaultExportName('p8png', cart)), ['my game.p8.png', '游戏.p8.png', 'cart.p8.png']);
    assert.equal(defaultExportName('sheet', 'my game'), 'my game.png');
  });
  it('takes along the carts that the exported game finds by their file names, and tells the others apart by what keeps it from that', () => {
    const cart = (name: string, isLoaded = false) => ({ path: `/g/${name}`, name, isLoaded });
    const sorted = (format: ExportFormat, ...carts: ReturnType<typeof cart>[]) =>
      Object.values(takenAlong('game.p8', carts, format)).map(some => some.map(({ name }) => name));
    const plain = ['art.p8', 'level-1.p8', 'data/maps/one.p8', 'label.p8.png'].map(name => cart(name)), loaded = [cart('end.p8', true), cart('sub/end2.p8', true)];
    assert.deepEqual(sorted('html', ...plain, ...loaded), [[...plain, ...loaded].map(({ name }) => name), [], []]);
    assert.deepEqual(sorted('bin', ...plain, ...loaded), [[...plain, loaded[0]].map(({ name }) => name), [], ['sub/end2.p8']]);
    for (const format of ['html', 'bin'] as const) {
      const misnamed = ['level 1.p8', 'a,b.p8', '关卡.p8', 'a`b.p8', 'a${b}.p8', 'maps/ART.p8', 'sub/game.p8'];
      assert.deepEqual(sorted(format, plain[0], ...misnamed.map(name => cart(name)), cart('../shared/four.p8'), cart('sub/../five.p8')),
        [['art.p8'], misnamed, ['../shared/four.p8', 'sub/../five.p8']]);
    }
  });
  it('gives PICO-8 the further carts after the name of the export, and tells the one whose code is too large', async () => {
    const lua = (length: number) => Buffer.from(cartText([['__lua__', ['-'.repeat(length)]]])), further = ['art.p8', 'level1.p8'];
    const files = new Map([['game.p8', lua(10)], ['art.p8', lua(10)], ['level1.p8', lua(50)]]);
    for (const format of ['html', 'bin'] as const) {
      const [first] = pico8Outputs(format, 'g'), dest = path.join(destRoot, first), more = { cartPath: 'in/game.p8', files, further };
      assert.deepEqual(await exportTo(format, dest, more), { kind: 'ok', files: pico8Outputs(format, dest.slice(0, -path.extname(dest).length)) });
      process.env.FAKE_LIMIT = '30';
      try {
        assert.deepEqual(await exportTo(format, dest, more), { kind: 'tooLarge', cart: 'level1.p8' });
        assert.deepEqual(await exportTo(format, dest, { ...more, files: new Map([...files, ['game.p8', lua(50)]]) }), { kind: 'tooLarge' });
      } finally { delete process.env.FAKE_LIMIT; }
      const many = Array.from({ length: 32 }, (_, k) => `${k}.p8`);
      assert.deepEqual(await exportTo(format, dest, { ...more, files: new Map([...files, ...many.map((name): [string, Buffer] => [name, lua(1)])]), further: many }),
        { kind: 'failed', output: 'too many carts! max: 32' });
    }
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
  it('tells a cart that PICO-8 did not open for the characters in its path, which it prints as ? on Windows', async () => {
    const opening = (cartPath: string, platform: NodeJS.Platform) =>
      exportWithPico8({ pico8, cartPath, format: 'sheet', destination: path.join(destRoot, 'g.png'), timeoutMs: 10000, tempRoot, platform });
    process.env.FAKE_PICO8 = 'cannotload';
    try {
      assert.deepEqual(await opening('D:\\??\\game.p8', 'win32'), { kind: 'notOpened' });
      assert.deepEqual(await opening('D:\\games\\game.p8', 'win32'), { kind: 'failed', output: 'could not load D:\\games\\game.p8' });
      assert.deepEqual(await opening('/games/what?/game.p8', 'linux'), { kind: 'failed', output: 'could not load /games/what?/game.p8' });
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
  // A cart and the file that it includes, as a packed copy gives them.
  const packedCart = () => new Map(Object.entries({ 'game.p8': cartText([['__lua__', ['#include 1-a.lua']]]), '1-a.lua': 'a=1\n' }).map(([name, text]) => [name, Buffer.from(text)]));
  it('exports the cart of the files that it is given, which lie in a folder of the temporary folder', async () => {
    const dest = path.join(destRoot, 'my game.p8.png'), files = packedCart();
    assert.deepEqual(await exportTo('p8png', dest, { cartPath: 'in/game.p8', files }), { kind: 'ok', files: [dest] });
    assert.equal(fs.readFileSync(dest, 'utf8'), 'in/game.p8');
    files.delete('1-a.lua');
    assert.deepEqual(await exportTo('p8png', path.join(destRoot, 'other.p8.png'), { cartPath: 'in/game.p8', files }),
      { kind: 'failed', output: 'could not #include file:\n1-a.lua\ncould not compress code' });
    assert.deepEqual([fs.readdirSync(destRoot), fs.readdirSync(tempRoot)], [['my game.p8.png'], []]);
  });
  it('reports files of a packed cart that cannot be written, and starts no PICO-8', async () => {
    const full = Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    await patched(fs.promises, 'writeFile', async () => { throw full; }, async () => {
      const outcome = await exportTo('p8png', path.join(destRoot, 'c.p8.png'), { pico8: { file: 'no-pico8', args: [] }, cartPath: 'in/game.p8', files: packedCart() });
      assert.equal(path.basename(where(outcome)), 'in');
      assert.equal((outcome as { error: string }).error, full.message);
    });
    assert.deepEqual([fs.readdirSync(destRoot), fs.readdirSync(tempRoot)], [[], []]);
  });
  it('makes the folder of a packed cart in the temporary folder of Windows where PICO-8 on Windows opens nothing in the own one, whose path has characters outside ASCII', async () => {
    const own = path.join(tempRoot, '张三'), windowsTemp = path.join(tempRoot, 'windows');
    fs.mkdirSync(own); fs.mkdirSync(windowsTemp);
    const { spawn } = childProcess, folders: string[] = [];
    const started = ((file: string, args: readonly string[], options: childProcess.SpawnOptions) => {
      folders.push(path.dirname(String(options.cwd)));
      return spawn(file, args, options);
    }) as unknown as typeof childProcess.spawn;
    const packed = { cartPath: 'in/game.p8', files: packedCart() };
    await patched(childProcess, 'spawn', started, async () => {
      for (const [k, more] of [{ ...packed, platform: 'win32' as const }, { platform: 'win32' as const }, { ...packed, platform: 'linux' as const }].entries()) {
        assert.equal((await exportTo('p8png', path.join(destRoot, `${k}.p8.png`), { tempRoot: own, windowsTemp, ...more })).kind, 'ok');
      }
    });
    // PICO-8 reads a cart by its whole path and only writes into the folder, whatever the path of that is.
    assert.deepEqual(folders, [windowsTemp, own, own]);
    assert.deepEqual([fs.readdirSync(own), fs.readdirSync(windowsTemp)], [[], []]);
  });
});
