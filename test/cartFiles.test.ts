// The stub goes first, so that the glue below finds it in place of the vscode module.
import {
  changeOnDisk, changeWorkspaceFolders, closeDocument, globRegExp, host, openDocument, RelativePattern, resetHost, StubUri, stubUri,
} from './vscodeStub';
import * as assert from 'assert';
import * as vscode from 'vscode';
import { CartFiles } from '../src/view/cartFiles';
import { settle } from './helpers';

const uri = (path: string) => stubUri(path);
const WS = '/ws', OUT = '/out';
const A = uri('/ws/a.p8'), B = uri('/ws/sub/b.p8'), LIB = uri('/ws/sub/lib.lua'), D = uri('/out/d.p8'), E = uri('/out/e.p8');
const asUri = (file: StubUri) => file as unknown as vscode.Uri;

// CartFiles, with the paths of what it found and of the files it reported changed, in order.
function cartFiles() {
  const files = new CartFiles();
  const found: string[] = [], changed: string[] = [];
  files.onDidFind(cart => found.push(cart.path));
  files.onDidChangeFile(file => changed.push(file.path));
  return { files, found, changed };
}

// The watchers made and not disposed, each as its pattern, a relative one as its base and pattern.
const watching = () => host.watchers.filter(w => !w.disposed).map(w => (typeof w.pattern === 'string' ? w.pattern : `${w.pattern.baseUri.path} ${w.pattern.pattern}`));

describe('the carts and their files on the disk', () => {
  const made: CartFiles[] = [];
  const make = () => {
    const made1 = cartFiles();
    made.push(made1.files);
    return made1;
  };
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
    const { files, found } = make();
    files.start();
    files.dispose();
    await settle();
    assert.deepStrictEqual([found, watching()], [[], []]);
  });

  it('knows a cart outside the workspace folders from the opening of its document to its closing, with one watcher of its folder', async () => {
    host.workspaceFolders = [WS];
    const open = openDocument(D, '');
    const { files, found } = make();
    files.start();
    const atStart = [...found];
    const other = openDocument(E, '');
    const both = watching();
    closeDocument(open);
    const knownAfterOne = [files.knows(asUri(D)), files.knows(asUri(E))];
    const afterOne = watching();
    closeDocument(other);
    assert.deepStrictEqual(atStart, ['/out/d.p8']);
    assert.deepStrictEqual(found, ['/out/d.p8', '/out/e.p8']);
    assert.deepStrictEqual([both, afterOne, watching()], [['**/*.{p8,lua}', '/out *.{p8,lua}'], ['**/*.{p8,lua}', '/out *.{p8,lua}'], ['**/*.{p8,lua}']]);
    assert.deepStrictEqual([knownAfterOne, files.knows(asUri(E))], [[false, true], false]);
    assert.equal(host.watchers.length, 2);
    // A document of another scheme and one of a file that is not a cart are no carts.
    openDocument({ ...D, scheme: 'git', toString: () => 'git:/out/d.p8' }, '');
    openDocument(uri('/out/lib.lua'), '');
    assert.deepStrictEqual([found.length, watching()], [2, ['**/*.{p8,lua}']]);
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
    // The folder's watcher reports every cart of that folder, open or not, and nothing of its subfolders.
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
    const { files, found } = make();
    files.start();
    openDocument(D, '');
    await settle();
    found.length = 0;
    changeWorkspaceFolders([WS, OUT]);
    await settle();
    const added = { found: [...found], watching: watching() };
    changeWorkspaceFolders([WS]);
    await settle();
    assert.deepStrictEqual(added, { found: ['/out/d.p8', '/out/f.p8'], watching: ['**/*.{p8,lua}'] });
    // The open cart is outside them again, and the other cart of its folder is no longer known.
    assert.deepStrictEqual([watching(), files.knows(asUri(D)), files.knows(asUri(uri('/out/f.p8')))], [['**/*.{p8,lua}', '/out *.{p8,lua}'], true, false]);
    assert.equal(found.length, 2);
  });

  it('disposes its watchers and hears no more documents at its disposal', () => {
    host.workspaceFolders = [WS];
    const { files, found, changed } = make();
    files.start();
    openDocument(D, '');
    files.dispose();
    openDocument(E, '');
    changeOnDisk(A, 'x');
    assert.deepStrictEqual([watching(), found, changed], [[], ['/out/d.p8'], []]);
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
