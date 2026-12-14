// The stub goes first, so that the glue below finds it in place of the vscode module.
import { changeOnDisk, disk, host, resetHost, stubUri } from './vscodeStub';
import * as assert from 'assert';
import { createHash } from 'crypto';
import * as fs from 'fs';
import type * as vscode from 'vscode';
import * as zlib from 'zlib';
import { FontStore } from '../src/view/fontStore';
import { storedTables, woff2File } from './fontHelpers';
import { fakeClock, fixture } from './helpers';

const COPIES = 'file:///storage/fonts/', PATHS = 'file:///storage/fontPaths/';
const uriOf = (file: string) => stubUri(file) as unknown as vscode.Uri;
const keyOf = (file: string) => uriOf(file).toString();
const sample = (name: string) => new Uint8Array(fs.readFileSync(fixture(`text/${name}`)));
const TWELVE = sample('sample-12.bdf'), TEN = sample('sample-10.bdf'), EIGHT = sample('sample-8.bdf');
// The first eight hexadecimal digits of the SHA-1, which name a font's file.
const idOf = (bytes: Uint8Array) => createHash('sha1').update(bytes).digest('hex').slice(0, 8);
const ID12 = idOf(TWELVE), ID10 = idOf(TEN), ID8 = idOf(EIGHT);

describe('the fonts kept', () => {
  const made: FontStore[] = [];
  const errors: string[] = [];
  let time = 0;

  // A store of a window, on the storage that every window of a computer has; another one is another computer's.
  function store(storage = '/storage'): FontStore {
    const fonts = new FontStore(uriOf(storage), { error: message => { errors.push(String(message)); } });
    made.push(fonts);
    return fonts;
  }
  // A font file written by another program, each time later than any file before.
  function put(file: string, bytes: Uint8Array | string): void {
    disk.set(keyOf(file), typeof bytes === 'string' ? new TextEncoder().encode(bytes) : bytes);
    host.mtimes.set(keyOf(file), ++time);
  }
  async function added(fonts: FontStore, file: string): Promise<string> {
    const found = await fonts.add(uriOf(file));
    return 'refusal' in found ? found.refusal : `${found.id} ${found.font.size}`;
  }
  async function found(fonts: FontStore, file: string, id?: string, folder = '/ws'): Promise<string | undefined> {
    const font = await fonts.find({ code: 1, file, ...(id === undefined ? {} : { id }) }, folder);
    return font && `${font.id} ${font.font.size}`;
  }
  const copies = () => [...disk.keys()].filter(key => key.startsWith(COPIES)).map(key => key.slice(COPIES.length)).sort();
  const paths = () => [...disk.keys()].filter(key => key.startsWith(PATHS)).length;
  const readsOf = (file: string) => host.fileReads.filter(read => read.toString() === keyOf(file)).length;

  beforeEach(() => {
    errors.length = 0;
    time = 0;
    // As on a disk, a file written by the extension has the time of its write.
    host.writing = file => { host.mtimes.set(file.toString(), ++time); };
  });
  afterEach(() => { made.splice(0).forEach(fonts => fonts.dispose()); });
  afterEach(resetHost);
  afterEach(() => { assert.deepStrictEqual(errors, []); });

  it('gives an added font with its id, the start of the SHA-1 of its file, and keeps a copy of the file', async () => {
    put('/fonts/a.bdf', TWELVE);
    const fonts = store();
    assert.equal(await added(fonts, '/fonts/a.bdf'), `${ID12} 12`);
    assert.deepStrictEqual([copies(), paths()], [[ID12], 1]);
    assert.deepStrictEqual(new Uint8Array(zlib.inflateSync(disk.get(COPIES + ID12)!)), TWELVE);
  });

  it('refuses a file that is no pixel font, and one that is not there, and keeps nothing of them', async () => {
    put('/fonts/broken.bdf', 'STARTFONT 2.1\n');
    put('/fonts/start.ttc', sample('start-collection.ttc'));
    const fonts = store();
    assert.deepStrictEqual([await added(fonts, '/fonts/broken.bdf'), await added(fonts, '/fonts/start.ttc'), await added(fonts, '/fonts/gone.bdf')],
      ['unreadable', 'format', 'unreadable']);
    assert.deepStrictEqual([copies(), paths()], [[], 0]);
  });

  it('finds a font that was added and then deleted, or moved, by its id, in a later window too', async () => {
    put('/fonts/a.bdf', TWELVE);
    put('/fonts/b.bdf', TEN);
    const fonts = store();
    await added(fonts, '/fonts/a.bdf');
    await added(fonts, '/fonts/b.bdf');
    disk.delete(keyOf('/fonts/a.bdf'));
    disk.delete(keyOf('/fonts/b.bdf'));
    put('/elsewhere/b.bdf', TEN);
    const later = store();
    assert.deepStrictEqual([await found(fonts, 'a.bdf', ID12), await found(fonts, 'b.bdf', ID10)], [`${ID12} 12`, `${ID10} 10`]);
    assert.deepStrictEqual([await found(later, 'a.bdf', ID12), await found(later, 'b.bdf', ID10)], [`${ID12} 12`, `${ID10} 10`]);
    // The name counts for nothing.
    assert.equal(await found(later, 'b.bdf', ID12), `${ID12} 12`);
  });

  it('finds a font that was changed where it lies with its new id, and the copy of the old one is gone', async () => {
    put('/fonts/a.bdf', TWELVE);
    const fonts = store();
    await added(fonts, '/fonts/a.bdf');
    put('/fonts/a.bdf', TEN);
    assert.equal(await found(fonts, 'a.bdf', ID12), `${ID10} 10`);
    assert.deepStrictEqual([copies(), paths()], [[ID10], 1]);
    // Another file that records the old id finds it by that.
    assert.equal(await found(fonts, 'a.bdf', ID12, '/other'), `${ID10} 10`);
    assert.equal(await found(store(), 'a.bdf', ID12), `${ID10} 10`);
  });

  it('finds a font that was redrawn while its project was closed by the id that the project knows', async () => {
    put('/fonts/a.bdf', TWELVE);
    await added(store(), '/fonts/a.bdf');
    // Other projects are open as it is redrawn, again and again.
    for (const [bytes, before] of [[TEN, ID12], [EIGHT, ID10]] as const) {
      put('/fonts/a.bdf', bytes);
      await found(store(), 'a.bdf', before);
    }
    const redrawn = [await found(store(), 'a.bdf', ID12), await found(store(), 'a.bdf', ID10)];
    disk.delete(keyOf('/fonts/a.bdf'));
    assert.deepStrictEqual([...redrawn, await found(store(), 'a.bdf', ID12), await found(store(), 'a.bdf', ID8), copies()],
      [...Array.from({ length: 4 }, () => `${ID8} 8`), [ID8]]);
  });

  it('knows the last thousand ids of a path, and asks for them before it looks at the file', async () => {
    const old = Array.from({ length: 1000 }, (_, k) => k.toString(16).padStart(8, '0'));
    put('/fonts/a.bdf', TWELVE);
    await added(store(), '/fonts/a.bdf');
    const [entry] = [...disk.keys()].filter(key => key.startsWith(PATHS));
    disk.set(entry, new TextEncoder().encode(JSON.stringify({ path: '/fonts/a.bdf', id: ID12, before: old })));
    put('/fonts/a.bdf', TEN);
    // With that look the id of the font before is one of the thousand, and the oldest goes.
    assert.deepStrictEqual([await found(store(), 'a.bdf', old[999]), await found(store(), 'a.bdf', old[999]), await found(store(), 'a.bdf', old[998])],
      [`${ID10} 10`, undefined, `${ID10} 10`]);
  });

  it('keeps the copy of a font that lies at another path too', async () => {
    put('/fonts/a.bdf', TWELVE);
    put('/more/c.bdf', TWELVE);
    const fonts = store();
    await added(fonts, '/more/c.bdf');
    await added(fonts, '/fonts/a.bdf');
    put('/fonts/a.bdf', TEN);
    assert.equal(await found(fonts, 'a.bdf', ID12), `${ID10} 10`);
    assert.deepStrictEqual(copies(), [ID12, ID10].sort());
    assert.equal(await found(fonts, 'c.bdf', ID12), `${ID12} 12`);
  });

  it('gives the copy where the file at the path is no pixel font any more', async () => {
    put('/fonts/a.bdf', TWELVE);
    put('/ws/b.bdf', TEN);
    const fonts = store();
    await added(fonts, '/fonts/a.bdf');
    await found(fonts, 'b.bdf', ID10);
    put('/fonts/a.bdf', 'STARTFONT 2.1\n');
    put('/ws/b.bdf', 'STARTFONT 2.1\n');
    assert.deepStrictEqual([await found(fonts, 'a.bdf', ID12), await found(fonts, 'b.bdf', ID10)], [`${ID12} 12`, `${ID10} 10`]);
    assert.deepStrictEqual(copies(), [ID12, ID10].sort());
  });

  it('finds a font recorded without an id beside the folder\'s file, below it and above it, and nowhere else', async () => {
    put('/ws/a.bdf', TWELVE);
    put('/ws/fonts/b.bdf', TEN);
    put('/fonts/c.bdf', EIGHT);
    const fonts = store();
    await added(fonts, '/fonts/c.bdf');
    assert.deepStrictEqual([await found(fonts, 'a.bdf'), await found(fonts, 'fonts/b.bdf'), await found(fonts, '../a.bdf', undefined, '/ws/carts'),
      await found(fonts, 'c.bdf')], [`${ID12} 12`, `${ID10} 10`, `${ID12} 12`, undefined]);
  });

  it('never takes another font of the same file name for one that it does not know, also where another window adds that', async () => {
    put('/v1/pixel.bdf', TEN);
    const first = store(), second = store();
    await added(first, '/v1/pixel.bdf');
    const older = await found(second, 'pixel.bdf', ID10), unknown = await found(second, 'pixel.bdf', ID12);
    put('/v2/pixel.bdf', TWELVE);
    await added(first, '/v2/pixel.bdf');
    assert.deepStrictEqual([older, unknown, await found(second, 'pixel.bdf', ID12), await found(second, 'pixel.bdf', ID10), await found(second, 'pixel.bdf', ID8)],
      [`${ID10} 10`, undefined, `${ID12} 12`, `${ID10} 10`, undefined]);
  });

  it('gives the font that was picked where another one lies at its path in the project, and the one there where it is that font redrawn', async () => {
    put('/fonts/a.bdf', TWELVE);
    put('/ws/a.bdf', TEN);
    const fonts = store();
    // Nothing else is known of the id.
    const unknown = await found(fonts, 'a.bdf', ID12);
    await added(fonts, '/fonts/a.bdf');
    const picked = [await found(fonts, 'a.bdf', ID12), await found(store(), 'a.bdf', ID12)], there = await found(fonts, 'a.bdf', ID10);
    // The copy of the picked one goes before the other font too.
    disk.delete(keyOf('/fonts/a.bdf'));
    const copied = await found(store(), 'a.bdf', ID12);
    // The font in the project is the one that was picked for another folder too, and then it is redrawn.
    put('/ws/b.bdf', TWELVE);
    await found(fonts, 'b.bdf', ID12);
    put('/ws/b.bdf', EIGHT);
    assert.deepStrictEqual([unknown, ...picked, there, copied, await found(store(), 'b.bdf', ID12), await found(store(), 'b.bdf', ID12)],
      [`${ID10} 10`, `${ID12} 12`, `${ID12} 12`, `${ID10} 10`, `${ID12} 12`, `${ID8} 8`, `${ID8} 8`]);
  });

  it('finds only the font in the project on another computer, and one that another window added', async () => {
    put('/fonts/a.bdf', TWELVE);
    put('/ws/fonts/b.bdf', TEN);
    await added(store(), '/fonts/a.bdf');
    const other = store('/other-storage');
    assert.deepStrictEqual([await found(other, 'a.bdf', ID12), await found(other, 'fonts/b.bdf', ID10)], [undefined, `${ID10} 10`]);
    const window = store();
    assert.equal(await found(window, 'c.bdf', ID8), undefined);
    put('/fonts/c.bdf', EIGHT);
    await added(store(), '/fonts/c.bdf');
    assert.equal(await found(window, 'c.bdf', ID8), `${ID8} 8`);
  });

  describe('by its name in the workspace folder, where neither its path nor the store gives it (m7 flow Ruling 63)', () => {
    // Files of the workspace folder /ws, which a search finds; how many searches there were.
    const searches = { count: 0 };
    function inWorkspace(...files: [string, Uint8Array][]): void {
      host.workspaceFolders = ['/ws'];
      host.searching = () => { searches.count++; };
      for (const [file, bytes] of files) {
        put(file, bytes);
        host.files.push(uriOf(file));
      }
    }
    beforeEach(() => { searches.count = 0; });
    const told = (fonts: FontStore) => {
      const times = { count: 0 };
      fonts.onDidChange(() => { times.count++; });
      return times;
    };
    const waited = async (fonts: FontStore, file: string, id: string, folder = '/ws/game') => {
      const font = await fonts.find({ code: 1, file, id }, folder, true);
      return font && `${font.id} ${font.font.size}`;
    };

    it('finds a font added from outside it on another computer, where it lies in the project, by its id, and never another font of its name', async () => {
      put('/home/me/Downloads/sample-12.bdf', TWELVE);
      await added(store(), '/home/me/Downloads/sample-12.bdf');
      inWorkspace(['/ws/old/sample-12.bdf', TEN], ['/ws/fonts/sample-12.bdf', TWELVE], ['/ws/fonts/other.bdf', EIGHT]);
      const other = store('/other-storage');
      assert.deepStrictEqual([await waited(other, 'sample-12.bdf', ID12), await waited(other, '../fonts/sample-12.bdf', ID12), await waited(other, 'sample-12.bdf', ID8)],
        [`${ID12} 12`, `${ID12} 12`, undefined]);
    });

    it('keeps the font that it found so as any font found, and no other font of the name', async () => {
      inWorkspace(['/ws/old/sample-12.bdf', TEN], ['/ws/fonts/sample-12.bdf', TWELVE]);
      const found = await waited(store(), 'sample-12.bdf', ID12), before = searches.count;
      const later = await waited(store(), 'sample-12.bdf', ID12);
      assert.deepStrictEqual([found, later, before, searches.count], [`${ID12} 12`, `${ID12} 12`, 1, 1]);
      assert.deepStrictEqual([copies(), paths()], [[ID12], 1]);
    });

    it('searches nowhere without a workspace folder or an id, and for nothing that its path or the store gives', async () => {
      put('/ws/fonts/sample-12.bdf', TWELVE);
      host.files.push(uriOf('/ws/fonts/sample-12.bdf'));
      host.searching = () => { searches.count++; };
      const fonts = store();
      const without = [await waited(fonts, 'sample-12.bdf', ID12), await fonts.find({ code: 1, file: 'sample-12.bdf' }, '/ws/game', true)];
      host.workspaceFolders = ['/ws'];
      const noId = await fonts.find({ code: 1, file: 'sample-12.bdf' }, '/ws/game', true), byPath = await waited(fonts, '../fonts/sample-12.bdf', ID12);
      assert.deepStrictEqual([without, noId, byPath, searches.count], [[undefined, undefined], undefined, `${ID12} 12`, 0]);
      assert.equal(await waited(fonts, 'sample-12.bdf', ID12), `${ID12} 12`);
      assert.deepStrictEqual([searches.count, host.watchers.length], [0, 0]);
    });

    it('gives nothing at once to a step that does not wait, and tells once the search has found the font', async () => {
      let release = () => {};
      const held = new Promise<void>(resolve => { release = resolve; });
      inWorkspace(['/ws/fonts/sample-12.bdf', TWELVE]);
      host.searching = () => held;
      const fonts = store(), times = told(fonts);
      const first = await fonts.find({ code: 1, file: 'sample-12.bdf', id: ID12 }, '/ws/game');
      release();
      await held;
      for (let k = 0; k < 20 && times.count === 0; k++) await new Promise(resolve => setImmediate(resolve));
      assert.deepStrictEqual([first, times.count, await found(fonts, 'sample-12.bdf', ID12, '/ws/game')], [undefined, 1, `${ID12} 12`]);
    });

    it('searches once for an entry until a file of its name in the workspace folder changes, and tells then', async () => {
      inWorkspace();
      const fonts = store(), times = told(fonts);
      const none = [await waited(fonts, 'sample-12.bdf', ID12), await waited(fonts, 'sample-12.bdf', ID12), await found(fonts, 'sample-12.bdf', ID12)];
      const once = searches.count;
      // Another file comes, of another name, then one of the name.
      changeOnDisk(stubUri('/ws/fonts/other.bdf'), TEN);
      const still = [times.count, await waited(fonts, 'sample-12.bdf', ID12), searches.count];
      changeOnDisk(stubUri('/ws/fonts/sample-12.bdf'), TWELVE);
      host.files.push(uriOf('/ws/fonts/sample-12.bdf'));
      const then = times.count;
      assert.deepStrictEqual([none, once, still, then, await waited(fonts, 'sample-12.bdf', ID12), searches.count],
        [[undefined, undefined, undefined], 1, [0, undefined, 1], 1, `${ID12} 12`, 2]);
    });
  });

  it('keeps 64 paths, those used last, and the copies that they name', async () => {
    // Each font is sample-12 with a comment of its own.
    const numbered = (k: number) => new TextEncoder().encode(new TextDecoder().decode(TWELVE).replace('\n', `\nCOMMENT ${k}\n`));
    const fonts = store();
    for (let k = 0; k < 64; k++) {
      put(`/fonts/${k}.bdf`, numbered(k));
      await added(fonts, `/fonts/${k}.bdf`);
    }
    // A later window uses the first again, of which only the copy is left, so that the second is the one used longest ago.
    disk.delete(keyOf('/fonts/0.bdf'));
    const later = store();
    await found(later, '0.bdf', idOf(numbered(0)));
    put('/fonts/64.bdf', numbered(64));
    const before = [copies().length, paths()];
    await added(later, '/fonts/64.bdf');
    for (let k = 0; k < 65; k++) disk.delete(keyOf(`/fonts/${k}.bdf`));
    const last = store();
    assert.deepStrictEqual([before, copies().length, paths()], [[64, 64], 64, 64]);
    assert.deepStrictEqual([await found(last, '0.bdf', idOf(numbered(0))), await found(last, '1.bdf', idOf(numbered(1))), await found(last, '64.bdf', idOf(numbered(64)))],
      [`${idOf(numbered(0))} 12`, undefined, `${idOf(numbered(64))} 12`]);
  });

  it('refuses a font file over 64 MB unread as too large', async () => {
    put('/fonts/a.bdf', TWELVE);
    host.sizes.set(keyOf('/fonts/a.bdf'), 64 * 1024 * 1024 + 1);
    assert.deepStrictEqual([await added(store(), '/fonts/a.bdf'), readsOf('/fonts/a.bdf')], ['tooLarge', 0]);
  });

  it('unpacks a WOFF, a WOFF 2 and a font in gzip, each to 64 MB in all at most', async () => {
    const fonts = store();
    const sizeOf = async (name: string, bytes: Uint8Array) => {
      put(`/fonts/${name}`, new Uint8Array(bytes));
      const font = await fonts.add(uriOf(`/fonts/${name}`));
      return 'refusal' in font ? font.refusal : font.font.size;
    };
    for (const name of ['sample-12.woff', 'sample-12.woff2', 'sample-12.pcf.gz']) assert.equal(await sizeOf(name, sample(name)), 12, name);
    // A BDF with so many blank lines after it.
    const bdf = (lines: number) => zlib.gzipSync(Buffer.concat([TWELVE, Buffer.alloc(lines, '\n')]), { level: 1 });
    assert.deepEqual([await sizeOf('a.bdf.gz', bdf(1 << 20)), await sizeOf('b.bdf.gz', bdf(1 << 26))], [12, 'unreadable']);
    // sample-12.woff with so many tables more, which are all the same 2 MB in the file.
    const woff = (more: number) => {
      const font = sample('sample-12.woff'), count = new DataView(font.buffer).getUint16(12), end = 44 + count * 20;
      const zeros = zlib.deflateSync(new Uint8Array(1 << 21)), bytes = new Uint8Array(font.length + more * 20 + zeros.length), view = new DataView(bytes.buffer);
      bytes.set(font.subarray(0, end));
      bytes.set(font.subarray(end), end + more * 20);
      bytes.set(zeros, font.length + more * 20);
      view.setUint16(12, count + more);
      for (let i = 0; i < count; i++) view.setUint32(48 + i * 20, view.getUint32(48 + i * 20) + more * 20);
      for (let i = 0; i < more; i++) [0x78000000 + i, font.length + more * 20, zeros.length, 1 << 21].forEach((v, k) => view.setUint32(end + i * 20 + k * 4, v));
      return bytes;
    };
    assert.deepEqual([await sizeOf('a.woff', woff(10)), await sizeOf('b.woff', woff(40))], [12, 'unreadable']);
    // sample-12.ttf as a WOFF 2 with a table of so many bytes more.
    const woff2 = (more: number) => woff2File([...storedTables(sample('sample-12.ttf')), { tag: 'more', data: new Uint8Array(more) }]);
    assert.deepEqual([await sizeOf('a.woff2', woff2(1 << 20)), await sizeOf('b.woff2', woff2(1 << 26))], [12, 'unreadable']);
  });

  it('counts a copy that is damaged as not there', async () => {
    put('/fonts/a.bdf', TWELVE);
    put('/fonts/b.bdf', TEN);
    put('/fonts/c.bdf', EIGHT);
    for (const name of ['a', 'b', 'c']) await added(store(), `/fonts/${name}.bdf`);
    for (const name of ['a', 'b', 'c']) disk.delete(keyOf(`/fonts/${name}.bdf`));
    disk.set(COPIES + ID12, disk.get(COPIES + ID12)!.subarray(0, 1000));
    // A whole font, but another one than that of the id.
    disk.set(COPIES + ID10, disk.get(COPIES + ID8)!);
    const fonts = store();
    assert.deepStrictEqual([await found(fonts, 'a.bdf', ID12), await found(fonts, 'b.bdf', ID10), await found(fonts, 'c.bdf', ID8)], [undefined, undefined, `${ID8} 8`]);
  });

  it('gives a BDF one id with the line breaks of every system, and another file that differs in its carriage returns another', async () => {
    const crlf = (bytes: Uint8Array) => new Uint8Array(Buffer.from(Buffer.from(bytes).toString('latin1').replace(/\n/g, '\r\n'), 'latin1'));
    put('/fonts/a.bdf', crlf(TWELVE));
    const gz = new Uint8Array(zlib.gzipSync(TWELVE)), gzCrlf = new Uint8Array(zlib.gzipSync(crlf(TWELVE)));
    put('/fonts/a.bdf.gz', gz);
    put('/fonts/b.bdf.gz', gzCrlf);
    const fonts = store();
    assert.deepStrictEqual([await added(fonts, '/fonts/a.bdf'), await added(fonts, '/fonts/a.bdf.gz'), await added(fonts, '/fonts/b.bdf.gz')],
      [`${ID12} 12`, `${idOf(gz)} 12`, `${idOf(gzCrlf)} 12`]);
    const ttf = sample('sample-12.ttf'), at = ttf.length, more = new Uint8Array([...ttf, 13, 10]), less = new Uint8Array([...ttf, 10]);
    assert.ok(at > 0);
    put('/fonts/c.ttf', more);
    put('/fonts/d.ttf', less);
    assert.deepStrictEqual([await added(fonts, '/fonts/c.ttf'), await added(fonts, '/fonts/d.ttf')], [`${idOf(more)} 12`, `${idOf(less)} 12`]);
  });

  it('reads a font once for each size and time of its file, and a copy once', async () => {
    put('/ws/a.bdf', TWELVE);
    put('/fonts/b.bdf', TEN);
    const fonts = store();
    const font = async (file: string, id: string) => (await fonts.find({ code: 1, file, id }, '/ws'))!.font;
    const first = await font('a.bdf', ID12), again = await font('a.bdf', ID12), once = readsOf('/ws/a.bdf');
    // The same file written again, as by a checkout, is the same font.
    put('/ws/a.bdf', TWELVE);
    const written = await font('a.bdf', ID12);
    assert.deepStrictEqual([again === first, once, written === first, readsOf('/ws/a.bdf')], [true, 1, true, 2]);
    await added(store(), '/fonts/b.bdf');
    disk.delete(keyOf('/fonts/b.bdf'));
    const copy = await font('b.bdf', ID10);
    assert.equal(await font('b.bdf', ID10), copy);
    assert.equal(host.fileReads.filter(read => read.toString() === COPIES + ID10).length, 1);
  });

  it('gives a font whose copy cannot be written all the same, and says so in the log', async () => {
    put('/fonts/a.bdf', TWELVE);
    host.writing = () => { throw new Error('the disk is full'); };
    assert.equal(await added(store(), '/fonts/a.bdf'), `${ID12} 12`);
    assert.deepStrictEqual(errors.splice(0).map(message => message.replace(/^.*( could not be written:)$/, '$1')), [' could not be written:', ' could not be written:']);
  });

  describe('looked at on the disk', () => {
    const clock = fakeClock();
    beforeEach(() => clock.install());
    afterEach(() => clock.uninstall());
    const told = (fonts: FontStore) => {
      const times = { count: 0 };
      fonts.onDidChange(() => { times.count++; });
      return times;
    };

    it('tells within two seconds that a font file it found at a path has changed, by looks one after the other that end with it, and watches no folder', async () => {
      put('/fonts/a.bdf', TWELVE);
      put('/ws/b.bdf', TEN);
      const fonts = store();
      await added(fonts, '/fonts/a.bdf');
      await found(fonts, 'b.bdf', ID10);
      const times = told(fonts);
      await clock.tick(10_000);
      const still = times.count;
      put('/fonts/a.bdf', EIGHT);
      await clock.tick(2000);
      const first = times.count;
      // Each change is told once, and those of one look together.
      await clock.tick(10_000);
      put('/fonts/a.bdf', TWELVE);
      put('/ws/b.bdf', EIGHT);
      await clock.tick(2000);
      const both = times.count;
      fonts.dispose();
      put('/fonts/a.bdf', TEN);
      await clock.tick(10_000);
      assert.deepStrictEqual([still, first, both, times.count, host.watchers], [0, 1, 2, 2, []]);
    });

    it('tells that a font file went, came back, or came where the project names it', async () => {
      put('/ws/a.bdf', TWELVE);
      const fonts = store();
      await found(fonts, 'a.bdf', ID12);
      await found(fonts, 'fonts/b.bdf', ID10);
      const times = told(fonts), counts: number[] = [];
      const change = async (run: () => void) => {
        run();
        await clock.tick(2000);
        counts.push(times.count);
      };
      await change(() => disk.delete(keyOf('/ws/a.bdf')));
      await change(() => put('/ws/a.bdf', TWELVE));
      await change(() => put('/ws/fonts/b.bdf', TEN));
      assert.deepStrictEqual([counts, await found(fonts, 'fonts/b.bdf', ID10)], [[1, 2, 3], `${ID10} 10`]);
    });

    it('reads a font file again that could not be read when it was asked for', async () => {
      put('/ws/a.bdf', TWELVE);
      const fonts = store(), times = told(fonts);
      host.reading = () => { throw new Error('in use by another program'); };
      const locked = await found(fonts, 'a.bdf', ID12);
      host.reading = () => undefined;
      await clock.tick(2000);
      assert.deepStrictEqual([locked, times.count, await found(fonts, 'a.bdf', ID12)], [undefined, 1, `${ID12} 12`]);
      assert.deepStrictEqual(errors.splice(0).map(message => message.slice(-'a.bdf could not be read:'.length)), ['a.bdf could not be read:']);
    });
  });
});
