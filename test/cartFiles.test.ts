// The stub goes first, so that the glue below finds it in place of the vscode module.
import {
  cartDisk, changeOnDisk, changeWorkspaceFolders, closeDocument, disk, globRegExp, host, openDocument, ownWatches, RelativePattern, resetHost,
  StubUri, stubUri, tell,
} from './vscodeStub';
import * as assert from 'assert';
import * as vscode from 'vscode';
import { CartFiles } from '../src/view/cartFiles';
import { cartText, settle } from './helpers';

const uri = (path: string) => stubUri(path);
const WS = '/ws', OUT = '/out', PICO8 = '/pico-8/carts';
const A = uri('/ws/a.p8'), B = uri('/ws/sub/b.p8'), LIB = uri('/ws/sub/lib.lua'), D = uri('/out/d.p8'), E = uri('/out/e.p8');
const asUri = (file: StubUri) => file as unknown as vscode.Uri;
// A cart whose code includes this file.
const including = (name: string) => cartText([['__lua__', [`#include ${name}`, 'print("hi")']]]);

// CartFiles, with the paths of what it found, of the files that it reported changed and of the open carts that an own watch
// told of, in order.
function cartFiles(platform?: NodeJS.Platform, pico8Folder?: () => Promise<string>) {
  const files = new CartFiles(cartDisk, pico8Folder, platform);
  const found: string[] = [], changed: string[] = [], written: string[] = [];
  files.onDidFind(cart => found.push(cart.path));
  files.onDidChangeFile(file => changed.push(file.path));
  files.onDidWrite(cart => written.push(cart.path));
  return { files, found, changed, written };
}

// The watchers of VS Code made and not disposed, each as its pattern, a relative one as its base and pattern.
const watching = () => host.watchers.filter(w => !w.disposed).map(w => (typeof w.pattern === 'string' ? w.pattern : `${w.pattern.baseUri.path} ${w.pattern.pattern}`));

describe('the carts and their files on the disk', () => {
  const made: CartFiles[] = [];
  const make = (platform?: NodeJS.Platform, pico8Folder?: () => Promise<string>) => {
    const made1 = cartFiles(platform, pico8Folder);
    made.push(made1.files);
    return made1;
  };
  // Files with a text of their own, as they lie on the disk before anything is watched.
  const onDisk = (...files: StubUri[]) => files.forEach(file => disk.set(file.toString(), new TextEncoder().encode(cartText([]))));
  afterEach(() => { made.splice(0).forEach(files => files.dispose()); });
  afterEach(resetHost);

  it('finds the carts of the workspace folders once after start, which returns at once', async () => {
    host.workspaceFolders = [WS];
    host.files = [A, B, uri('/ws/c.p8.png'), uri('/elsewhere/x.p8')];
    const { files, found } = make();
    await settle();
    assert.deepStrictEqual(found, []);
    files.start();
    const atStart = [...found];
    await settle();
    // Neither a change on disk nor a document of a cart of the workspace finds it again.
    changeOnDisk(A, 'x');
    openDocument(B, '');
    await settle();
    assert.deepStrictEqual([atStart, found], [[], ['/ws/a.p8', '/ws/sub/b.p8']]);
    assert.deepStrictEqual([A, B, D, LIB, uri('/ws/c.p8.png')].map(file => files.knows(asUri(file))), [true, true, false, false, false]);
  });

  it('finds nothing once it is disposed', async () => {
    host.workspaceFolders = [WS];
    host.files = [A];
    onDisk(D, E);
    const { files, found } = make();
    files.start();
    openDocument(D, '');
    files.dispose();
    await settle();
    assert.deepStrictEqual([found, watching(), ownWatches()], [['/out/d.p8'], [], []]);
  });

  describe('outside the workspace folders', () => {
    it('finds every .p8 of the folder of an open cart once, the open one at once, and none of the folders below it', async () => {
      host.workspaceFolders = [WS];
      onDisk(D, E, uri('/out/F.P8'), uri('/out/lib.lua'), uri('/out/g.p8.png'), uri('/out/sub/h.p8'), uri('/other/i.p8'));
      openDocument(D, '');
      const { files, found } = make();
      files.start();
      const atStart = [...found];
      await settle();
      openDocument(E, '');
      closeDocument(openDocument(uri('/out/F.P8'), ''));
      await settle();
      assert.deepStrictEqual([atStart, found], [['/out/d.p8'], ['/out/d.p8', '/out/e.p8', '/out/F.P8']]);
    });

    it('knows every cart of the folder while one of them is open, and none after the last closes', async () => {
      host.workspaceFolders = [WS];
      onDisk(D, E);
      const { files, found } = make();
      files.start();
      const known = () => [D, E, uri('/out/new.p8'), uri('/out/lib.lua'), uri('/out/sub/h.p8')].map(file => files.knows(asUri(file)));
      const open = () => [D, E].map(file => files.isOpen(asUri(file)));
      const before = known(), first = openDocument(D, ''), second = openDocument(E, '');
      await settle();
      const both = [known(), watching()], areOpen = [open()];
      closeDocument(first);
      const one = [known(), watching()];
      areOpen.push(open());
      closeDocument(second);
      assert.deepStrictEqual(before, [false, false, false, false, false]);
      for (const while1 of [both, one]) assert.deepStrictEqual(while1, [[true, true, true, false, false], ['**/*.{p8,lua}', '/out *.{p8,lua}']]);
      assert.deepStrictEqual([known(), watching(), host.watchers.length], [before, ['**/*.{p8,lua}'], 2]);
      assert.deepStrictEqual([...areOpen, open()], [[true, true], [false, true], [false, false]]);
      // The folder is at hand anew with the next cart of it that opens.
      openDocument(E, '');
      await settle();
      assert.deepStrictEqual(found, ['/out/d.p8', '/out/e.p8', '/out/e.p8', '/out/d.p8']);
      // A document of another scheme and one of a file that is not a cart are no carts.
      openDocument({ ...uri('/x/y.p8'), scheme: 'git', toString: () => 'git:/x/y.p8' }, '');
      openDocument(uri('/x/lib.lua'), '');
      assert.deepStrictEqual([found.length, watching()], [4, ['**/*.{p8,lua}', '/out *.{p8,lua}']]);
    });
  });

  it('reports at once each .p8 and .lua changed, created or deleted in the workspace folders and in the folder of an open cart outside them', () => {
    host.workspaceFolders = [WS];
    const { files, changed } = make();
    files.start();
    changeOnDisk(A, 'x');
    changeOnDisk(LIB, 'x');
    changeOnDisk(uri('/ws/notes.txt'), 'x');
    changeOnDisk(uri('/out/lib.lua'), 'x');
    const before = [...changed];
    openDocument(D, '');
    // The folder's watcher reports every cart of that folder, a new one too, and nothing of its subfolders.
    changeOnDisk(uri('/out/lib.lua'), 'y');
    changeOnDisk(E, 'x');
    changeOnDisk(uri('/out/sub/f.lua'), 'x');
    changeOnDisk(A, undefined);
    assert.deepStrictEqual(before, ['/ws/a.p8', '/ws/sub/lib.lua']);
    assert.deepStrictEqual(changed, ['/ws/a.p8', '/ws/sub/lib.lua', '/out/lib.lua', '/out/e.p8', '/ws/a.p8']);
  });

  it('works the watchers out again when the workspace folders change, and finds the carts of a folder added', async () => {
    host.workspaceFolders = [WS];
    host.files = [A, D, uri('/out/f.p8')];
    onDisk(D, uri('/out/f.p8'));
    const { files, found } = make('win32');
    files.start();
    openDocument(D, '');
    await settle();
    found.length = 0;
    const outside = ownWatches();
    changeWorkspaceFolders([WS, OUT]);
    await settle();
    const added = { found: found.splice(0), watching: watching(), own: ownWatches() };
    changeWorkspaceFolders([WS]);
    await settle();
    assert.deepStrictEqual(outside, ['/out']);
    assert.deepStrictEqual(added, { found: ['/out/d.p8', '/out/f.p8'], watching: ['**/*.{p8,lua}'], own: ['/out/**'] });
    // The open cart is outside them again, with the carts of its folder.
    assert.deepStrictEqual([watching(), ownWatches()], [['**/*.{p8,lua}', '/out *.{p8,lua}'], ['/out']]);
    assert.deepStrictEqual([found, files.knows(asUri(D)), files.knows(asUri(uri('/out/f.p8')))], [['/out/d.p8', '/out/f.p8'], true, true]);
  });

  it('disposes its watchers and hears no more documents at its disposal', () => {
    host.workspaceFolders = [WS];
    const { files, found, changed, written } = make();
    files.start();
    openDocument(D, '');
    openDocument(A, '');
    const own = ownWatches().length;
    files.dispose();
    openDocument(E, '');
    changeOnDisk(A, 'x');
    tell(A);
    assert.deepStrictEqual([own, watching(), ownWatches(), found, changed, written], [2, [], [], ['/out/d.p8'], [], []]);
  });

  describe('the own watches of the open carts (m7 flow Call 8)', () => {
    const C = uri('/ws/sub/c.p8');

    it('is on Windows one of the whole workspace folder for every open cart below it, and one of the folder of a cart outside, and goes with the last of them', () => {
      host.workspaceFolders = [WS, '/ws2'];
      const { files } = make('win32');
      files.start();
      const none = ownWatches();
      const open = [A, B, C, D, E].map(cart => openDocument(cart, ''));
      const all = ownWatches();
      open.slice(0, 2).forEach(closeDocument);
      closeDocument(open[3]);
      const rest = ownWatches();
      closeDocument(open[2]);
      closeDocument(open[4]);
      assert.deepStrictEqual([none, all, rest, ownWatches()], [[], ['/ws/**', '/out'], ['/ws/**', '/out'], []]);
      assert.equal(host.ownWatches.length, 2);
    });

    it('is on Windows that of the outer folder where one workspace folder lies in another, as VS Code watches the outer one alone', () => {
      host.workspaceFolders = ['/ws/sub', WS];
      const { files } = make('win32');
      files.start();
      openDocument(B, '');
      assert.deepStrictEqual(ownWatches(), ['/ws/**']);
    });

    it('is on the other systems one of the folder of each open cart, once for two carts of a folder, and goes with the last of them', () => {
      for (const platform of ['linux', 'darwin'] as const) {
        resetHost();
        host.workspaceFolders = [WS];
        const { files } = make(platform);
        files.start();
        const open = [A, B, C, D].map(cart => openDocument(cart, ''));
        const all = ownWatches();
        closeDocument(open[1]);
        const one = ownWatches();
        closeDocument(open[2]);
        assert.deepStrictEqual([all, one, ownWatches()], [['/ws', '/ws/sub', '/out'], ['/ws', '/ws/sub', '/out'], ['/ws', '/out']], platform);
      }
    });

    it('tells of an open cart alone, on Windows whatever the case of its name', () => {
      host.workspaceFolders = [WS];
      const { files, written } = make('win32');
      files.start();
      openDocument(B, '');
      openDocument(D, '');
      for (const file of [A, LIB, C, B, E, D]) tell(file);
      const [inside] = host.ownWatches;
      inside.changed('\\WS\\Sub\\B.P8');
      assert.deepStrictEqual(written, ['/ws/sub/b.p8', '/out/d.p8', '/ws/sub/b.p8']);
      const posix = make('linux');
      posix.files.start();
      tell(B);
      host.ownWatches.at(-1)!.changed('/ws/sub/B.p8');
      assert.deepStrictEqual(posix.written, ['/ws/sub/b.p8']);
    });

    it('tells of every open cart below the watch where the system lost the name', () => {
      host.workspaceFolders = [WS];
      const { files, written } = make('win32');
      files.start();
      for (const cart of [A, B, D]) openDocument(cart, '');
      const [inside, outside] = host.ownWatches;
      inside.changed(undefined);
      const below = written.splice(0);
      outside.changed(undefined);
      assert.deepStrictEqual([below, written], [['/ws/a.p8', '/ws/sub/b.p8'], ['/out/d.p8']]);
    });

    it('begins a watch that ended anew once VS Code reports a change of an open cart below it, and not before', () => {
      host.workspaceFolders = [WS];
      const { files, written, changed } = make('win32');
      files.start();
      openDocument(B, '');
      host.ownWatches[0].ended();
      const ended = ownWatches();
      changeOnDisk(A, 'x');
      changeOnDisk(LIB, 'x');
      const others = ownWatches();
      changeOnDisk(B, 'x');
      tell(B);
      assert.deepStrictEqual([ended, others, ownWatches()], [[], [], ['/ws/**']]);
      assert.deepStrictEqual([written, changed], [['/ws/sub/b.p8'], ['/ws/a.p8', '/ws/sub/lib.lua', '/ws/sub/b.p8']]);
    });

    it('tries a watch that cannot begin again at the next report alone', async () => {
      host.workspaceFolders = [WS];
      const { files } = make('win32');
      host.watchFails = () => true;
      files.start();
      openDocument(A, '');
      await settle();
      const tried = [host.ownWatches.length, ownWatches()];
      changeOnDisk(A, 'x');
      await settle();
      const again = [host.ownWatches.length, ownWatches()];
      host.watchFails = () => false;
      changeOnDisk(A, 'y');
      assert.deepStrictEqual([tried, again, host.ownWatches.length, ownWatches()], [[1, []], [2, []], 3, ['/ws/**']]);
    });

    it('is none under /Volumes/ on macOS, where a drive of the network may lie', () => {
      const cart = uri('/Volumes/share/a.p8');
      for (const [platform, own] of [['darwin', []], ['linux', ['/Volumes/share']]] as const) {
        resetHost();
        const { files, found } = make(platform);
        files.start();
        openDocument(cart, '');
        assert.deepStrictEqual([ownWatches(), found], [own, ['/Volumes/share/a.p8']], platform);
      }
    });
  });

  describe('the folder in which PICO-8 keeps its carts (m7 flow Call 8, findings 58)', () => {
    const X = uri(`${PICO8}/x.p8`), Y = uri(`${PICO8}/y.p8`), NEW = uri(`${PICO8}/lark2.p8`);
    const inFolder = (folder = PICO8) => make('win32', async () => folder);

    it('is not looked at before a cart at hand includes a generated file, and nothing in it is read then', async () => {
      host.workspaceFolders = [WS];
      onDisk(X, Y);
      let asked = 0;
      const { files, found, changed } = make('win32', async () => { asked++; return PICO8; });
      files.start();
      await settle();
      changeOnDisk(X, including('lark.text.lua'));
      await settle();
      const before = [asked, watching()];
      files.watchPico8Folder();
      files.watchPico8Folder();
      await settle();
      assert.deepStrictEqual([before, asked, watching()], [[0, ['**/*.{p8,lua}']], 1, ['**/*.{p8,lua}', `${PICO8} *.{p8,lua}`]]);
      assert.deepStrictEqual([host.cartReads, host.fileReads, found, changed, files.knows(asUri(X))], [[], [], [], [], false]);
    });

    it('has a cart that is written there read and forgotten where its code includes no .text.lua', async () => {
      onDisk(X, Y);
      const { files, found, changed } = inFolder();
      files.start();
      files.watchPico8Folder();
      await settle();
      for (const text of [including('lib.lua'), cartText([['__lua__', ['-- see lark.text.lua', '--[[', '#include lark.text.lua', ']]']]]), 'no cart']) {
        changeOnDisk(NEW, text);
        changeOnDisk(X, text);
        await settle();
      }
      changeOnDisk(uri(`${PICO8}/lark.text.lua`), 'x');
      changeOnDisk(NEW, undefined);
      await settle();
      assert.deepStrictEqual([...new Set(host.cartReads)], [NEW.path, X.path]);
      assert.deepStrictEqual([found, changed, [X, Y, NEW].map(cart => files.knows(asUri(cart)))], [[], [], [false, false, false]]);
    });

    it('is at hand as a whole from the writing of a cart on that includes one, the written cart first, each cart found once', async () => {
      host.workspaceFolders = [WS];
      onDisk(X, Y, uri(`${PICO8}/sub/z.p8`));
      const { files, found, changed } = inFolder();
      files.start();
      files.watchPico8Folder();
      await settle();
      changeOnDisk(NEW, including('Lark.TEXT.lua'));
      await settle();
      const reads = host.cartReads.splice(0);
      assert.deepStrictEqual([reads, found, changed], [[NEW.path], [NEW.path, X.path, Y.path], [NEW.path]]);
      assert.deepStrictEqual([X, Y, NEW, uri(`${PICO8}/sub/z.p8`)].map(cart => files.knows(asUri(cart))), [true, true, true, false]);
      // From then on as any folder at hand.
      changeOnDisk(X, including('lib.lua'));
      changeOnDisk(uri(`${PICO8}/lark.text.lua`), 'x');
      closeDocument(openDocument(Y, ''));
      await settle();
      assert.deepStrictEqual([host.cartReads, found.length, changed.slice(1), files.knows(asUri(Y))], [[], 3, [X.path, `${PICO8}/lark.text.lua`], true]);
    });

    it('is at hand while one of its carts is open, and no longer than that where none was written that includes one', async () => {
      onDisk(X, Y);
      const { files, found } = inFolder();
      files.start();
      files.watchPico8Folder();
      const open = openDocument(X, '');
      await settle();
      const during = [found.slice(), files.knows(asUri(Y)), watching()];
      closeDocument(open);
      changeOnDisk(Y, including('lib.lua'));
      await settle();
      assert.deepStrictEqual(during, [[X.path, Y.path], true, ['**/*.{p8,lua}', `${PICO8} *.{p8,lua}`]]);
      assert.deepStrictEqual([found.length, files.knows(asUri(Y)), watching()], [2, false, during[2]]);
    });

    it('adds nothing where it lies in a workspace folder, until that is no workspace folder any more', async () => {
      host.workspaceFolders = ['/pico-8'];
      host.files = [X];
      onDisk(X, Y);
      const { files, found, changed } = inFolder();
      files.start();
      files.watchPico8Folder();
      await settle();
      changeOnDisk(NEW, including('lark.text.lua'));
      await settle();
      assert.deepStrictEqual([host.cartReads, found, changed, watching()], [[], [X.path], [NEW.path], ['**/*.{p8,lua}']]);
      changeWorkspaceFolders([WS]);
      await settle();
      assert.deepStrictEqual([watching(), files.knows(asUri(NEW))], [['**/*.{p8,lua}', `${PICO8} *.{p8,lua}`], false]);
    });

    it('adds nothing where it is not there', async () => {
      host.workspaceFolders = [WS];
      const { files, found, changed } = inFolder('/nowhere');
      files.start();
      files.watchPico8Folder();
      await settle();
      assert.deepStrictEqual([found, changed, host.cartReads, files.knows(asUri(X))], [[], [], [], false]);
      // Nor where the product is given none.
      const without = make('win32');
      without.files.start();
      without.files.watchPico8Folder();
      await settle();
      assert.deepStrictEqual([without.found, without.changed], [[], []]);
    });
  });
});

describe('the stub\'s file system watcher', () => {
  afterEach(resetHost);

  // The paths that a watcher of the pattern reports of the files changed.
  function reported(pattern: vscode.GlobPattern, files: StubUri[]): string[] {
    const watcher = vscode.workspace.createFileSystemWatcher(pattern);
    const seen: string[] = [];
    watcher.onDidChange(file => seen.push(file.path));
    for (const file of files) changeOnDisk(file, 'x');
    watcher.dispose();
    return seen;
  }

  it('reports nothing outside the workspace folders for a string pattern, as VS Code\'s does', () => {
    const files = [uri('/ws/a.p8'), uri('/ws/sub/b.p8'), uri('/wsx/c.p8'), uri('/carts/d.p8'), uri('/ws/e.lua')];
    for (const file of files) changeOnDisk(file, '');
    const none = reported('**/*.p8', files);
    host.workspaceFolders = [WS];
    assert.deepStrictEqual([none, reported('**/*.p8', files)], [[], ['/ws/a.p8', '/ws/sub/b.p8']]);
  });

  it('reports a folder of a relative pattern, its subfolders only through **', () => {
    const files = [uri('/out/a.p8'), uri('/out/sub/b.p8'), uri('/out/c.lua'), uri('/other/d.p8')];
    for (const file of files) changeOnDisk(file, '');
    const base = vscode.Uri.file('/out');
    assert.deepStrictEqual([reported(new vscode.RelativePattern(base, '*.{p8,lua}'), files), reported(new vscode.RelativePattern(base, '**/*.p8'), files)],
      [['/out/a.p8', '/out/c.lua'], ['/out/a.p8', '/out/sub/b.p8']]);
  });

  it('reads the globs of VS Code', () => {
    const cases: [string, string, boolean][] = [
      ['**/*.{p8,lua}', 'a.p8', true], ['**/*.{p8,lua}', 'x/y/a.lua', true], ['**/*.{p8,lua}', 'a.p8.png', false],
      ['*.p8', 'x/a.p8', false], ['a?.p8', 'ab.p8', true], ['[[]x].p8', '[x].p8', true], ['[!a]b', 'cb', true], ['[!a]b', 'ab', false],
      ['a[0-9].p8', 'a5.p8', true], ['a.p8', 'aXp8', false],
    ];
    assert.deepStrictEqual(cases.map(([glob, path]) => globRegExp(glob).test(path)), cases.map(([, , expected]) => expected));
  });

  it('gives of the files of a search those that its pattern takes, a string pattern in the workspace folder of a file or else in its whole path', async () => {
    host.workspaceFolders = [WS];
    host.files = [uri('/out/a.p8'), uri('/out/sub/b.p8'), uri('/ws/c.p8'), uri('/ws/d/e.p8'), uri('/ws/f.lua')];
    const search = async (pattern: vscode.GlobPattern) => (await vscode.workspace.findFiles(pattern)).map(file => file.path);
    assert.deepStrictEqual([await search('**/*.p8'), await search('*.p8'), await search(new RelativePattern(uri('/out'), '**/*.p8') as unknown as vscode.RelativePattern)], [
      ['/out/a.p8', '/out/sub/b.p8', '/ws/c.p8', '/ws/d/e.p8'],
      ['/ws/c.p8'],
      ['/out/a.p8', '/out/sub/b.p8'],
    ]);
  });
});
