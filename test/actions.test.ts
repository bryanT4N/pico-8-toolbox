// The stub goes first, so that the glue below finds it in place of the vscode module.
import { host, installLs, ProgressLocation, resetHost, StubDocument, stubUri, TabInputCustom } from './vscodeStub';
import * as assert from 'assert';
import { once } from 'events';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import type * as vscode from 'vscode';
import { readP8Png } from '../src/cart/p8png';
import { convertCommand, exportCommand, runCommand, showCodeCommand } from '../src/commands/cartCommands';
import { Pico8Actions, Pico8ActionsOptions } from '../src/pico8/actions';
import { ExportFormat, takesFurther } from '../src/pico8/export';
import { defaultPico8Paths } from '../src/pico8/locate';
import { packCart } from '../src/pico8/pack';
import { bytesOf } from '../src/text/p8scii';
import { countTokens } from '../src/text/tokens';
import { LoadedCart } from '../src/view/cartView';
import { loadP8 } from '../src/view/providers';
import { RecentCarts } from '../src/view/recent';
import { cartText, codeOf, delay, fixture, fontOf, generatedFiles, generateFor, goldenText, lsApi, repoFile } from './helpers';
import childProcess = require('child_process');

const FAKE = repoFile('test', 'fake-pico8.js');
const SETTING = 'pico-8-toolbox.pico8Path';
const WAITING = 'Waiting for PICO-8-LS to read the workspace…';
const LABEL = 'Exporting HTML or a binary needs the cart\'s label. Run the cart in PICO-8, press CTRL-7 to capture the label, then CTRL-S to save the cart.';
const NO_LABEL = ['error', LABEL, 'Run in PICO-8'];
const UNSAFE = 'PICO-8 Toolbox does not export HTML or a binary under a name that has spaces, commas or characters outside ASCII, or that starts with a hyphen. Choose another name.';

const fileUri = (file: string) => stubUri(file.replace(/\\/g, '/'), file) as unknown as vscode.Uri;
const said = () => host.notifications.map(n => [n.kind, n.message, ...n.items]);
const answerFirst = (message: string, items: readonly string[]) => items[0];

// A real PICO-8 may be installed at one of its usual places, and no test starts it.
const isFile = (file: string) => !defaultPico8Paths(process.platform, os.homedir()).includes(file)
  && (fs.statSync(file, { throwIfNoEntry: false })?.isFile() ?? false);

// The fake PICO-8 is a script, so Node stands in for PICO-8 and the script goes before PICO-8's own arguments.
const actionsWith = (options: Pico8ActionsOptions = {}) => new Pico8Actions({ args: [FAKE], isFile, ...options });

function p8Source(file: string) {
  return { uri: fileUri(file), format: 'p8' as const, load: async () => loadP8({ getText: () => fs.readFileSync(file, 'latin1') }) };
}

function imageSource(file: string) {
  return {
    uri: fileUri(file),
    format: 'p8png' as const,
    load: async (): Promise<LoadedCart> => {
      const read = readP8Png(fs.readFileSync(file));
      if (read.kind !== 'cart') throw new Error('not a cart image');
      return { kind: 'cart', cart: read.cart };
    },
  };
}

function textDocument(file: string, text: string, isDirty: boolean, saved: string[], saves = true): StubDocument {
  return { uri: stubUri(file.replace(/\\/g, '/'), file), getText: () => text, isDirty, save: async () => { saved.push(path.basename(file)); return saves; } };
}

// A run returns once PICO-8 has started, and the fake writes ran.json a moment later.
async function ranWith(folder: string): Promise<unknown> {
  const ran = path.join(folder, 'ran.json');
  for (let i = 0; i < 250 && !fs.existsSync(ran); i++) await new Promise(resolve => setTimeout(resolve, 20));
  return JSON.parse(fs.readFileSync(ran, 'utf8'));
}

// Replaces a property for the length of a run. The glue looks it up on the same object at each call.
async function patched<T, K extends keyof T>(target: T, key: K, replacement: T[K], run: () => Promise<void>): Promise<void> {
  const original = target[key];
  target[key] = replacement;
  try { await run(); } finally { target[key] = original; }
}

// PICO-8 is given two minutes, which a test shortens to 300 ms.
function shortenedTimer(): typeof setTimeout {
  type Timer = (callback: (...args: unknown[]) => void, ms?: number, ...args: unknown[]) => NodeJS.Timeout;
  const setTimer = global.setTimeout as unknown as Timer;
  const shortened: Timer = (callback, ms, ...args) => setTimer(callback, ms === 120000 ? 300 : ms, ...args);
  return shortened as unknown as typeof setTimeout;
}

const refuseOldCopies = (rm: typeof fs.promises.rm) => async (target: fs.PathLike, options?: fs.RmOptions) => {
  if (String(target).endsWith('.old')) throw Object.assign(new Error('EBUSY: resource busy or locked'), { code: 'EBUSY' });
  return rm(target, options);
};

describe('PICO-8 actions', () => {
  let dir: string;
  let spawned: { file: string; args: readonly string[]; options: childProcess.SpawnOptions }[];
  const spawn = childProcess.spawn;
  const copy = (name: string, from = fixture('basic.p8')) => {
    const file = path.join(dir, name);
    fs.copyFileSync(from, file);
    return file;
  };

  let started: childProcess.ChildProcess[];
  let unrefed: childProcess.ChildProcess[];

  beforeEach(() => {
    dir = fs.mkdtempSync(path.join(os.tmpdir(), 'actions-'));
    host.settings.set(SETTING, process.execPath);
    spawned = [];
    started = [];
    unrefed = [];
    childProcess.spawn = ((file: string, args: readonly string[], options: childProcess.SpawnOptions) => {
      spawned.push({ file, args, options });
      const child = spawn(file, args, options);
      started.push(child);
      const unref = child.unref;
      child.unref = () => { unrefed.push(child); unref.call(child); };
      return child;
    }) as unknown as typeof childProcess.spawn;
  });
  // Windows does not remove the working folder of a running process, and a run does not wait for PICO-8 to end.
  afterEach(async () => {
    childProcess.spawn = spawn;
    await Promise.all(started.filter(child => child.pid !== undefined && child.exitCode === null && child.signalCode === null)
      .map(child => once(child, 'exit')));
    delete process.env.FAKE_PICO8;
    resetHost();
    fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  });

  describe('run', () => {
    it('starts PICO-8 with -run in the folder of the cart, and does not keep the extension host waiting for it', async () => {
      const cart = copy('basic.p8');
      await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      assert.deepEqual(spawned, [{ file: process.execPath, args: [FAKE, '-run', cart], options: { cwd: dir, detached: true, stdio: 'ignore' } }]);
      assert.deepEqual(unrefed, started);
      assert.deepEqual(await ranWith(dir), ['-run', cart]);
      assert.deepEqual(host.notifications, []);
    });
    it('saves the cart and the files it includes that have unsaved changes, once the user agrees, and only then runs', async () => {
      const text = cartText([['__lua__', ['#include main.lua', '#include lib/util.lua']]]);
      const cart = path.join(dir, 'game.p8');
      fs.writeFileSync(cart, text);
      const saved: string[] = [];
      host.documents = [textDocument(cart, text, false, saved), textDocument(path.join(dir, 'main.lua'), '', true, saved),
        textDocument(path.join(dir, 'lib', 'util.lua'), '', true, saved), textDocument(path.join(dir, 'other.lua'), '', true, saved)];
      await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      assert.deepEqual(host.notifications, [{ kind: 'warning', message: 'main.lua, util.lua have unsaved changes.', modal: true, items: ['Save All and Run'] }]);
      assert.deepEqual([saved, spawned], [[], []]);
      host.answer = answerFirst;
      await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      assert.deepEqual([saved, spawned.length], [['main.lua', 'util.lua'], 1]);
      await ranWith(dir);
      host.notifications = [];
      saved.length = 0;
      host.documents = [textDocument(cart, text, true, saved, false)];
      await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      assert.deepEqual(said(), [['warning', 'game.p8 has unsaved changes.', 'Save All and Run']]);
      // VS Code reports a save that fails, and PICO-8 would read the old file.
      assert.deepEqual([saved, spawned.length], [['game.p8'], 1]);
    });
    it('asks to save the files PICO-8-LS reads for the cart, and those of its own reading when PICO-8-LS cannot read the cart', async () => {
      const text = cartText([['__lua__', ['#include main.lua']]]);
      const cart = path.join(dir, 'game.p8');
      fs.writeFileSync(cart, text);
      const saved: string[] = [];
      host.documents = [textDocument(cart, text, false, saved), textDocument(path.join(dir, 'main.lua'), '', true, saved),
        textDocument(path.join(dir, 'lib.lua'), '', true, saved)];
      const answer = (code: unknown) => installLs(lsApi({ cartCode: async () => code }));
      answer(codeOf([fileUri(cart).toString(), fileUri(path.join(dir, 'lib.lua')).toString()]));
      await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      answer(codeOf([], [], [{ kind: 'not-read', message: 'the parser failed on this file' }]));
      await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      assert.deepEqual(said(), [['warning', 'lib.lua has unsaved changes.', 'Save All and Run'], ['warning', 'main.lua has unsaved changes.', 'Save All and Run']]);
    });
    it('shows nothing while PICO-8-LS answers within 500 ms, and a notification from then on until a later answer comes', async function () {
      this.timeout(5000);
      const cart = path.join(dir, 'game.p8');
      fs.writeFileSync(cart, cartText([['__lua__', ['#include main.lua']]]));
      host.documents = [textDocument(path.join(dir, 'main.lua'), '', true, [])];
      const answerAfter = (ms: number) =>
        installLs(lsApi({ cartCode: () => delay(ms).then(() => codeOf([fileUri(cart).toString(), fileUri(path.join(dir, 'main.lua')).toString()])) }));
      answerAfter(100);
      await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      assert.deepEqual(host.progress, []);
      answerAfter(800);
      const running = actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      await delay(600);
      assert.deepEqual([host.progress, said()], [[{ title: WAITING, location: ProgressLocation.Notification, closed: false }],
        [['warning', 'main.lua has unsaved changes.', 'Save All and Run']]]);
      await running;
      assert.deepEqual(host.progress, [{ title: WAITING, location: ProgressLocation.Notification, closed: true }]);
      assert.deepEqual(said(), [['warning', 'main.lua has unsaved changes.', 'Save All and Run'], ['warning', 'main.lua has unsaved changes.', 'Save All and Run']]);
    });
    it('does not wait for PICO-8-LS when no file has unsaved changes', async () => {
      const cart = copy('basic.p8');
      host.documents = [textDocument(cart, fs.readFileSync(cart, 'latin1'), false, [])];
      // As PICO-8-LS does before the end of its first scan.
      installLs(lsApi({ cartCode: () => new Promise(() => undefined) }));
      await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      assert.deepEqual([spawned.map(s => s.args), host.notifications], [[[FAKE, '-run', cart]], []]);
      await ranWith(dir);
    });
    it('reports a PICO-8 that cannot be started', async () => {
      host.settings.set(SETTING, fixture('basic.p8'));
      await actionsWith().run({ uri: fileUri(copy('basic.p8')), format: 'p8' });
      assert.deepEqual(host.notifications.map(n => n.kind), ['error']);
      assert.match(host.notifications[0].message, /^PICO-8 could not be started: \S/);
    });
    it('does not start PICO-8 on a cart that is not saved on this computer', async () => {
      const remote = Object.assign(stubUri('/carts/basic.p8'), { scheme: 'vscode-vfs' }) as unknown as vscode.Uri;
      await actionsWith().run({ uri: remote, format: 'p8' });
      assert.deepEqual([said(), spawned], [[['error', 'PICO-8 can only open carts saved on this computer.']], []]);
    });
    it('names the characters in the path as the cause where PICO-8 cannot open a cart for them', async () => {
      const cart = copy('basic.p8'), actions = actionsWith({ platform: 'win32', openedAs: async () => 'D:\\??\\???.p8' });
      host.saveDialog = () => fileUri(path.join(dir, 'out.p8.png'));
      process.env.FAKE_PICO8 = 'cannotload';
      await actions.export(p8Source(cart), 'p8png');
      await actions.convert({ uri: fileUri(path.join(dir, 'cover.p8.png')) });
      const cause = 'PICO-8 cannot open the cart on this computer because of characters in its path. Rename or move the cart so that the path has only ASCII characters.';
      assert.deepEqual(said(), [['error', cause], ['error', cause]]);
    });
    it('gives PICO-8 the path by which it opens the cart, for a run, an export and a conversion, and uses the cart\'s own for all else', async () => {
      const folder = path.join(dir, '游戏'), opened = (name: string) => path.join(dir, 'B104~1', name);
      fs.mkdirSync(folder);
      const cart = path.join(folder, '贪吃蛇.p8'), image = path.join(folder, '封面.p8.png');
      fs.copyFileSync(fixture('basic.p8'), cart);
      const actions = actionsWith({ openedAs: async file => opened(file === cart ? 'E480~1.P8' : 'P8CE32~1.PNG') });
      await actions.run({ uri: fileUri(cart), format: 'p8' });
      assert.deepEqual(await ranWith(folder), ['-run', opened('E480~1.P8')]);
      host.saveDialog = () => fileUri(path.join(dir, '导出.png'));
      await actions.export(p8Source(cart), 'sheet');
      await actions.convert({ uri: fileUri(image) });
      assert.deepEqual(spawned.map(({ args }) => args), [
        [FAKE, '-run', opened('E480~1.P8')], [FAKE, opened('E480~1.P8'), '-export', 'cart.png'], [FAKE, opened('P8CE32~1.PNG'), '-export', 'cart.p8']]);
      assert.deepEqual(host.dialogs.map(({ options }) => (options as vscode.SaveDialogOptions).defaultUri?.fsPath), [path.join(folder, '贪吃蛇.png')]);
      assert.equal(fs.readFileSync(path.join(folder, '封面.p8'), 'utf8'), opened('P8CE32~1.PNG'));
    });
  });

  describe('finding PICO-8', () => {
    it('offers to select PICO-8 when it is not in its usual places, writes the setting for the user and goes on with the file selected', async () => {
      host.settings.clear();
      host.answer = answerFirst;
      host.openDialog = () => [fileUri(process.execPath)];
      const cart = copy('basic.p8');
      await actionsWith({ isFile: () => false, platform: 'win32' }).run({ uri: fileUri(cart), format: 'p8' });
      assert.deepEqual(said(), [['error', 'PICO-8 was not found in its usual locations. Select the PICO-8 executable.', 'Select PICO-8…']]);
      assert.deepEqual(host.dialogs, [{ kind: 'open', options: { canSelectFiles: true, canSelectFolders: false, canSelectMany: false, filters: { 'PICO-8': ['exe'] } } }]);
      assert.deepEqual(host.settingWrites, [[SETTING, process.execPath, 1]]);
      assert.deepEqual(spawned.map(s => s.file), [process.execPath]);
      await ranWith(dir);
    });
    it('reports a setting that does not name a file, and stops unless a file is selected', async () => {
      const missing = path.join(dir, 'pico8.exe');
      const cart = copy('basic.p8');
      for (const setting of [missing, dir]) {
        host.settings.set(SETTING, setting);
        await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      }
      assert.deepEqual(said(), [missing, dir].map(setting => ['error', `The setting pico-8-toolbox.pico8Path does not name a file: ${setting}`, 'Select PICO-8…']));
      assert.deepEqual([host.dialogs, spawned], [[], []]);
      host.answer = answerFirst;
      await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      assert.deepEqual([host.dialogs.length, host.settingWrites, spawned], [1, [], []]);
    });
    it('refuses a setting that is not an absolute path, even one that names a file from the folder of the extension host', async () => {
      const relative = path.relative(process.cwd(), process.execPath);
      assert.equal(path.isAbsolute(relative) || !isFile(relative), false);
      const cart = copy('basic.p8');
      for (const setting of [relative, 'pico8']) {
        host.settings.set(SETTING, setting);
        await actionsWith().run({ uri: fileUri(cart), format: 'p8' });
      }
      assert.deepEqual(said(), [relative, 'pico8'].map(setting => ['error', `The setting pico-8-toolbox.pico8Path must be an absolute path: ${setting}`, 'Select PICO-8…']));
      assert.deepEqual([host.dialogs, spawned], [[], []]);
    });
    it('takes the program inside a macOS application bundle that is selected', async () => {
      host.openDialog = () => [stubUri('/Applications/PICO-8.app')];
      assert.equal(await actionsWith({ platform: 'darwin' }).selectPico8(), '/Applications/PICO-8.app/Contents/MacOS/pico8');
      assert.deepEqual(host.settingWrites, [[SETTING, '/Applications/PICO-8.app/Contents/MacOS/pico8', 1]]);
    });
    it('selects any file outside Windows, and keeps the file selected when the setting cannot be written', async () => {
      host.openDialog = () => [fileUri(process.execPath)];
      host.settingError = new Error('settings.json has errors');
      assert.equal(await actionsWith({ platform: 'linux' }).selectPico8(), process.execPath);
      assert.equal(host.dialogs[0].options.filters, undefined);
      assert.deepEqual(said(), [['error', 'The setting pico-8-toolbox.pico8Path could not be written: settings.json has errors']]);
    });
  });

  describe('export', () => {
    it('exports HTML under the name PICO-8 gives it and shows the file in its folder', async () => {
      const cart = copy('basic.p8');
      const out = path.join(dir, 'out');
      fs.mkdirSync(out);
      host.saveDialog = () => fileUri(path.join(out, 'game.htm'));
      host.answer = answerFirst;
      await actionsWith().export(p8Source(cart), 'html');
      const [dialog] = host.dialogs;
      assert.deepEqual([dialog.kind, dialog.options.defaultUri.fsPath, dialog.options.filters], ['save', path.join(dir, 'basic.html'), { HTML: ['html'] }]);
      assert.deepEqual(host.progress.map(shown => shown.title), ['Exporting game.html with PICO-8…']);
      assert.deepEqual(said(), [['information', 'Exported game.html.', 'Show in Folder']]);
      assert.deepEqual(host.executed.map(([command, uri]) => [command, (uri as vscode.Uri).fsPath]), [['revealFileInOS', path.join(out, 'game.html')]]);
      assert.deepEqual(fs.readdirSync(out).sort(), ['game.html', 'game.js']);
    });
    it('offers the name of the cart with the extension of the format, and a filter for it, with a name for HTML that PICO-8 accepts', async () => {
      const cart = copy('basic.p8');
      const spaced = copy('my game.p8');
      const image = copy('Game.P8.PNG', fixture('basic.p8.png'));
      const asked: unknown[] = [];
      const ask = async (source: Parameters<Pico8Actions['export']>[0], format: ExportFormat) => {
        host.dialogs = [];
        await actionsWith().export(source, format);
        const { defaultUri, filters } = host.dialogs[0].options;
        asked.push([path.basename(defaultUri.fsPath), filters]);
      };
      await ask(p8Source(cart), 'p8png');
      await ask(p8Source(cart), 'sheet');
      await ask(p8Source(spaced), 'html');
      await ask(p8Source(spaced), 'p8png');
      await ask(imageSource(image), 'html');
      await ask(imageSource(image), 'sheet');
      assert.deepEqual(asked, [
        ['basic.p8.png', { '.p8.png': ['p8.png'] }], ['basic.png', { 'Sprite sheet': ['png'] }],
        ['my_game.html', { HTML: ['html'] }], ['my game.p8.png', { '.p8.png': ['p8.png'] }],
        ['Game.html', { HTML: ['html'] }], ['Game.png', { 'Sprite sheet': ['png'] }]]);
      assert.deepEqual([host.notifications, spawned], [[], []]);
    });
    it('asks for the folder of a binary export, writes the binary there under a name PICO-8 accepts, and asks before it replaces one', async () => {
      const cart = copy('my game.p8');
      const out = path.join(dir, 'out');
      fs.mkdirSync(out);
      await actionsWith().export(p8Source(cart), 'bin');
      assert.deepEqual(host.dialogs.map(({ kind, options }) => [kind, { ...options, defaultUri: options.defaultUri.fsPath }]), [['open',
        { canSelectFiles: false, canSelectFolders: true, canSelectMany: false, defaultUri: dir, openLabel: 'Export Here' }]]);
      assert.deepEqual([spawned, fs.readdirSync(out)], [[], []]);
      host.openDialog = () => [fileUri(out)];
      host.answer = answerFirst;
      await actionsWith().export(p8Source(cart), 'bin');
      assert.deepEqual(said(), [['information', 'Exported my_game.bin.', 'Show in Folder']]);
      assert.deepEqual([fs.readdirSync(out), fs.readdirSync(path.join(out, 'my_game.bin'))], [['my_game.bin'], ['my_game_windows.zip']]);
      host.answer = () => undefined;
      host.notifications = [];
      await actionsWith().export(p8Source(cart), 'bin');
      fs.rmSync(path.join(out, 'my_game.bin'), { recursive: true });
      fs.writeFileSync(path.join(out, 'my_game.bin'), 'a file');
      await actionsWith().export(p8Source(cart), 'bin');
      assert.deepEqual(host.notifications.map(n => [n.message, n.modal, ...n.items]), Array(2).fill(['my_game.bin already exists. Replace it?', true, 'Replace']));
      assert.deepEqual([spawned.length, fs.readFileSync(path.join(out, 'my_game.bin'), 'utf8')], [1, 'a file']);
    });
    it('does not start PICO-8 for HTML or a binary of a .p8 without a label', async () => {
      const cart = path.join(dir, 'nolabel.p8');
      fs.writeFileSync(cart, cartText([['__lua__', ['print(1)']]]));
      await actionsWith().export(p8Source(cart), 'html');
      await actionsWith().export(p8Source(cart), 'bin');
      assert.deepEqual(said(), [NO_LABEL, NO_LABEL]);
      assert.deepEqual([host.dialogs, spawned], [[], []]);
      await actionsWith().export(p8Source(cart), 'sheet');
      assert.equal(host.dialogs.length, 1);
    });
    it('runs the cart from the message that it needs a label', async () => {
      const cart = path.join(dir, 'nolabel.p8');
      fs.writeFileSync(cart, cartText([['__lua__', ['print(1)']]]));
      host.answer = answerFirst;
      await actionsWith().export(p8Source(cart), 'html');
      assert.deepEqual([said(), spawned.map(({ args }) => args)], [[NO_LABEL], [[FAKE, '-run', cart]]]);
      await ranWith(dir);
    });
    it('saves the cart once the user agrees, before it asks where to export', async () => {
      const cart = copy('basic.p8');
      const saved: string[] = [];
      host.documents = [textDocument(cart, fs.readFileSync(cart, 'latin1'), true, saved)];
      await actionsWith().export(p8Source(cart), 'html');
      assert.deepEqual([said(), saved, host.dialogs], [[['warning', 'basic.p8 has unsaved changes.', 'Save All and Export']], [], []]);
      host.answer = answerFirst;
      await actionsWith().export(p8Source(cart), 'html');
      assert.deepEqual([saved, host.dialogs.length], [['basic.p8'], 1]);
    });
    it('checks the label before it looks for PICO-8 or asks to save, and looks for PICO-8 before it asks where to export', async () => {
      const unlabelled = path.join(dir, 'nolabel.p8');
      fs.writeFileSync(unlabelled, cartText([['__lua__', ['print(1)']]]));
      const cart = copy('basic.p8');
      const saved: string[] = [];
      host.documents = [textDocument(unlabelled, fs.readFileSync(unlabelled, 'latin1'), true, saved), textDocument(cart, fs.readFileSync(cart, 'latin1'), true, saved)];
      host.settings.clear();
      const noPico8 = actionsWith({ isFile: () => false });
      await noPico8.export(p8Source(unlabelled), 'html');
      await noPico8.export(p8Source(cart), 'html');
      await noPico8.export(p8Source(cart), 'bin');
      const notFound = ['error', 'PICO-8 was not found in its usual locations. Select the PICO-8 executable.', 'Select PICO-8…'];
      assert.deepEqual(said(), [NO_LABEL, notFound, notFound]);
      assert.deepEqual([host.dialogs, saved, spawned], [[], [], []]);
    });
    it('asks before PICO-8 replaces a file other than the one chosen in the save dialog, and starts PICO-8 only when told to', async () => {
      const cart = copy('basic.p8');
      const html = path.join(dir, 'game.html'), js = path.join(dir, 'game.js');
      fs.writeFileSync(html, 'old html');
      fs.writeFileSync(js, 'old js');
      const exportAs = async (chosen: string, format: ExportFormat) => {
        host.notifications = [];
        host.saveDialog = () => fileUri(chosen);
        await actionsWith().export(p8Source(cart), format);
        return host.notifications.map(n => [n.message, n.modal, ...n.items]);
      };
      assert.deepEqual(await exportAs(html, 'html'), [['game.js already exists. Replace it?', true, 'Replace']]);
      assert.deepEqual(await exportAs(path.join(dir, 'game.htm'), 'html'), [['game.html already exists. Replace it?', true, 'Replace']]);
      assert.deepEqual([spawned, fs.readFileSync(html, 'utf8'), fs.readFileSync(js, 'utf8')], [[], 'old html', 'old js']);
      host.answer = answerFirst;
      assert.deepEqual(await exportAs(html, 'html'), [['game.js already exists. Replace it?', true, 'Replace'], ['Exported game.html.', false, 'Show in Folder']]);
      assert.deepEqual([spawned.length, fs.readFileSync(js, 'utf8')], [1, '']);
    });
    it('refuses an HTML name with a space, a comma, a leading hyphen or characters outside ASCII, before it starts PICO-8', async () => {
      const cart = copy('basic.p8');
      for (const name of ['my game.html', 'a,b.html', '-g.html', '游戏.html']) {
        host.saveDialog = () => fileUri(path.join(dir, name));
        await actionsWith().export(p8Source(cart), 'html');
      }
      assert.deepEqual(said(), Array(4).fill(['error', UNSAFE]));
      assert.deepEqual(spawned, []);
    });
    it('reports what went wrong when PICO-8 does not export', async function () {
      this.timeout(10000);
      const cart = copy('basic.p8');
      const exportAs = async (mode: string | undefined, chosen: string, format: ExportFormat = 'p8png') => {
        if (mode) process.env.FAKE_PICO8 = mode;
        else delete process.env.FAKE_PICO8;
        host.notifications = [];
        host.saveDialog = () => fileUri(chosen);
        await actionsWith().export(p8Source(cart), format);
        return said();
      };
      const image = path.join(dir, 'basic.p8.png');
      assert.deepEqual(await exportAs('silent', image), [['error', 'PICO-8 did not create basic.p8.png and printed nothing.']]);
      assert.deepEqual(await exportAs('cannotload', image), [['error', `PICO-8 did not create basic.p8.png. It printed: could not load ${cart}`]]);
      assert.deepEqual(await exportAs('nolabel', path.join(dir, 'game.html'), 'html'), [NO_LABEL]);
      await patched(global, 'setTimeout', shortenedTimer(), async () =>
        assert.deepEqual(await exportAs('hang', image), [['error', 'PICO-8 did not finish the export within 2 minutes.']]));
      const file = path.join(dir, 'file');
      fs.writeFileSync(file, '');
      const [[kind, message]] = await exportAs(undefined, path.join(file, 'c.p8.png'));
      assert.equal(kind, 'error');
      assert.ok(message.startsWith(`PICO-8 Toolbox could not write ${path.join(file, 'c.p8.png')}: `), message);
      host.settings.set(SETTING, fixture('basic.p8'));
      assert.match((await exportAs(undefined, image))[0][1], /^PICO-8 could not be started: \S/);
      assert.equal(fs.existsSync(image), false);
    });
    it('names the old files it moved aside and could not remove', async () => {
      const cart = copy('basic.p8');
      const image = path.join(dir, 'c.p8.png');
      fs.writeFileSync(image, 'old');
      host.saveDialog = () => fileUri(image);
      await patched(fs.promises, 'rm', refuseOldCopies(fs.promises.rm), () => actionsWith().export(p8Source(cart), 'p8png'));
      const leftover = path.join(dir, fs.readdirSync(dir).find(name => name.endsWith('.old'))!);
      assert.deepEqual(said(), [['information', 'Exported c.p8.png.', 'Show in Folder'], ['warning', `The old export could not be removed and is still at ${leftover}.`]]);
    });
  });

  describe('a cart that includes a generated file', () => {
    const TOO_LARGE = ['error', 'The code of game.p8 is over PICO-8\'s limit of 15,616 compressed bytes, so it cannot be exported.'];
    const TOO_LONG = ['error', 'The code of game.p8 is over PICO-8\'s limit of 65,535 characters, so it cannot be exported.'];
    // For a .p8.png alone: HTML and a binary take carts along that hold the glyphs.
    const NO_ROOM = ['error', 'The text does not fit in one cart, so the game cannot be exported to .p8.png. HTML and binary exports can hold several carts.'];
    const NO_ROOM_STORES = ['error', 'The text does not fit in one cart, so the game cannot be exported to .p8.png. The code calls cstore, so blank sprites, map and sound effects are not used for glyph data. HTML and binary exports can hold several carts.'];
    const ONE = goldenText('one-plain');
    const OUTPUTS = { html: 'game.html', bin: 'game.bin', p8png: 'game.p8.png', sheet: 'game.png' };
    const WITH_CODE = ['html', 'bin', 'p8png'] as const;
    // The files of a packed copy that PICO-8 finds in its working folder at each start, and the folder exported into.
    let given: (Record<string, string> | undefined)[];
    let out: string;
    const filesIn = (folder: string) => (!fs.existsSync(folder) ? undefined
      : Object.fromEntries(fs.readdirSync(folder).map(name => [name, fs.readFileSync(path.join(folder, name), 'latin1')])));

    beforeEach(() => {
      const started = childProcess.spawn;
      childProcess.spawn = ((file: string, args: readonly string[], options: childProcess.SpawnOptions) => {
        given.push(filesIn(path.join(String(options.cwd), 'in')));
        return started(file, args, options);
      }) as unknown as typeof childProcess.spawn;
      given = [];
    });
    afterEach(() => { delete process.env.FAKE_LIMIT; });

    // A cart with a label, in a folder of its own with these files, the first of which its code includes.
    function textCart(files: Record<string, string>, ...code: string[]): string {
      const folder = fs.mkdtempSync(path.join(dir, 'cart-'));
      const cart = cartText([['__lua__', [`#include ${Object.keys(files)[0]}`, ...code]], ['__label__', Array(128).fill('0'.repeat(128))]]);
      for (const [name, text] of Object.entries({ 'game.p8': cart, ...files })) fs.writeFileSync(path.join(folder, name), text);
      return path.join(folder, 'game.p8');
    }
    // Exports a cart into a new folder, and gives the cart that PICO-8 was told to export at each start, with the files of its
    // packed copy. Whatever comes of it, the cart's folder is as it was, and the folders that PICO-8 worked in are gone.
    async function exported(source: ReturnType<typeof p8Source | typeof imageSource>, format: keyof typeof OUTPUTS, options: Pico8ActionsOptions = {}) {
      const folder = path.dirname(source.uri.fsPath), before = filesIn(folder);
      [spawned, given, host.notifications] = [[], [], []];
      out = fs.mkdtempSync(path.join(dir, 'out-'));
      host.openDialog = () => [fileUri(out)];
      host.saveDialog = () => fileUri(path.join(out, OUTPUTS[format]));
      await actionsWith(options).export(source, format);
      assert.deepEqual(filesIn(folder), before);
      assert.deepEqual(spawned.map(({ options: { cwd } }) => fs.existsSync(String(cwd))), spawned.map(() => false));
      return spawned.map(({ args }, k) => [args[1], given[k]]);
    }
    // The files of the copies that are made of the cart for a format, with the cart's own text of its generated files where own
    // gives it.
    async function copiesOf(cart: string, format: ExportFormat, own: ReadonlyMap<string, string> = new Map()) {
      const packing = await packCart(cart, file => fs.promises.readFile(file).catch(() => undefined), process.platform, own, takesFurther(format) ? [] : undefined);
      const made = packing.kind === 'readable' ? await Promise.all(packing.copies.map(copy => copy())) : [];
      return made.flatMap(copy => (copy === undefined ? [] : [Object.fromEntries([...copy.files].map(([name, bytes]) => [name, Buffer.from(bytes).toString('latin1')]))]));
    }
    // The copy whose glyphs are in the cart's blank parts, the last for a .p8.png, or in carts of their own, the last but one for
    // the other formats.
    const packedOf = async (...args: Parameters<typeof copiesOf>) => (await copiesOf(...args)).at(takesFurther(args[1]) ? -2 : -1);
    // A file that brings this many characters into the code where it is included: PICO-8 puts two line feeds after it, and the
    // line that includes it has a break of its own.
    const notesOf = (characters: number) => ({ 'notes.lua': '-'.repeat(characters - 3) });
    const done = (format: keyof typeof OUTPUTS) => [['information', `Exported ${OUTPUTS[format]}.`, 'Show in Folder']];

    it('waits for its file to be in step, after what is unsaved was saved and before PICO-8 starts, and goes on where that fails', async () => {
      const run = async (cart: string, options: Pico8ActionsOptions) => {
        spawned = [];
        await actionsWith(options).run({ uri: fileUri(cart), format: 'p8' });
        await ranWith(path.dirname(cart));
      };
      const exports = WITH_CODE.map(format => (cart: string, options: Pico8ActionsOptions) => exported(p8Source(cart), format, options));
      host.answer = answerFirst;
      for (const start of [run, ...exports]) {
        const cart = textCart(generatedFiles('game', ONE, 'code')), saved: string[] = [], steps: unknown[] = [];
        host.documents = [textDocument(cart, fs.readFileSync(cart, 'latin1'), true, saved)];
        await start(cart, { inStep: async uri => {
          steps.push([uri.fsPath, ...saved]);
          await delay(20);
          steps.push(`${spawned.length} started`);
        } });
        assert.deepEqual([steps, spawned.length], [[[cart, 'game.p8'], '0 started'], 1]);
        host.documents = [];
        for (const inStep of [async () => { throw new Error('EPERM'); }, () => { throw new Error('EPERM'); }]) {
          host.notifications = [];
          await start(textCart(generatedFiles('game', ONE, 'code')), { inStep });
          assert.deepEqual([spawned.length, host.notifications.filter(({ kind }) => kind !== 'information')], [1, []]);
        }
      }
    });

    it('is exported as it is with the data in its code, and again as its packed copy only where PICO-8 says that the code is too large', async () => {
      const files = generatedFiles('game', ONE, 'code'), cart = textCart(files);
      for (const format of WITH_CODE) {
        assert.deepEqual(await exported(p8Source(cart), format), [[cart, undefined]]);
        assert.deepEqual(said(), done(format));
      }
      process.env.FAKE_LIMIT = String(Buffer.byteLength(files['game.text.lua']));
      for (const format of WITH_CODE) {
        assert.deepEqual(await exported(p8Source(cart), format), [[cart, undefined], ['in/game.p8', await packedOf(cart, format)]]);
        assert.deepEqual(said(), done(format));
        assert.ok(fs.readdirSync(out).includes(OUTPUTS[format]));
      }
    });

    it('is exported as its packed copy at once with the data beside it', async () => {
      const cart = textCart({ ...generatedFiles('game', ONE, 'beside'), 'util.lua': 'u=1\n' }, '#include util.lua');
      for (const format of WITH_CODE) {
        assert.deepEqual(await exported(p8Source(cart), format), [['in/game.p8', await packedOf(cart, format)]]);
        assert.deepEqual([said(), spawned[0].args[3]], [done(format), format === 'p8png' ? 'cart.p8.png' : `${OUTPUTS[format]} in/3-glyphs.p8`]);
      }
    });

    it('is not exported where a generated file or the file of its glyphs cannot be read, and the message names that file', async () => {
      const whole = generatedFiles('game', ONE, 'code'), { 'menu.text.lua': menu } = generatedFiles('menu', ONE, 'beside');
      const cases: [string, string][] = [
        [textCart({ 'menu.text.lua': menu }), 'menu.text.p8'], [textCart({ 'game.text.lua': whole['game.text.lua'].slice(0, 2000) }), 'game.text.lua'],
        [textCart({ ...whole, 'menu.text.lua': menu }, '#include menu.text.lua'), 'menu.text.p8'], [textCart(whole, '#include menu.text.lua'), 'menu.text.lua'],
      ];
      for (const [cart, name] of cases) {
        for (const format of WITH_CODE) {
          assert.deepEqual(await exported(p8Source(cart), format), []);
          assert.deepEqual([said(), fs.readdirSync(out)], [[['error', `${name} cannot be read, so the cart cannot be exported.`]], []]);
        }
      }
    });

    it('is exported with 65,535 characters in its code, and is not with more, of which PICO-8 makes a broken game without a word', async () => {
      const whole = textCart(notesOf(65535)), long = textCart(notesOf(65536));
      for (const format of WITH_CODE) {
        assert.deepEqual(await exported(p8Source(whole), format), [[whole, undefined]]);
        assert.deepEqual(said(), done(format));
        assert.deepEqual(await exported(p8Source(long), format), []);
        assert.deepEqual([said(), fs.readdirSync(out)], [[TOO_LONG], []]);
      }
      // PICO-8 names the file that is not there, which the length of the others must not hide.
      assert.equal((await exported(p8Source(textCart(notesOf(65536), '#include gone.lua')), 'html')).length, 1);
      assert.deepEqual(said(), [['error', 'PICO-8 did not create game.html. It printed: could not #include file:\ngone.lua\ngame.js\ngame.html']]);
    });

    it('is exported as its packed copy at once where it has more than 65,535 characters with the data in its code, unless the copy has more too', async function () {
      this.timeout(20000);
      const files = generatedFiles('game', ONE, 'code'), other = bytesOf(files['game.text.lua']).length + 3;
      const cartWith = (characters: number, more = files) => textCart({ ...more, ...notesOf(characters) }, '#include notes.lua');
      const whole = cartWith(65535 - other), long = cartWith(65536 - other);
      for (const format of WITH_CODE) {
        assert.deepEqual(await exported(p8Source(whole), format), [[whole, undefined]]);
        assert.deepEqual(await exported(p8Source(long), format), [['in/game.p8', await packedOf(long, format)]]);
        assert.deepEqual(said(), done(format));
        // For a .p8.png the message names the text where PICO-8 exports the cart without its generated file, and the code where that
        // has more than 65,535 characters by itself, for which PICO-8 is not started. With the glyphs in other carts it is the code.
        for (const form of ['code', 'beside'] as const) {
          const cases: [number, string[], number][] = [format === 'p8png' ? [65000, NO_ROOM, 1] : [65000, TOO_LONG, 0], [65536, TOO_LONG, 0]];
          for (const [notes, message, starts] of cases) {
            assert.equal((await exported(p8Source(cartWith(notes, generatedFiles('game', ONE, form))), format)).length, starts);
            assert.deepEqual([said(), fs.readdirSync(out)], [[message], []]);
          }
        }
      }
    });

    // m7 review F2: its generated file holds the characters of another cart too, which the export leaves out.
    it('is exported with its own characters, as a copy with them in its code and as its packed copy where PICO-8 finds that too large', async function () {
      this.timeout(30000);
      const font = fontOf('sample-12.bdf'), textOf = (characters: string) => generateFor([{ code: 1, font, only: false }], [`"${characters}"`]).text;
      const ownLua = generatedFiles('game', textOf('你好'), 'code')['game.text.lua'];
      const ownIn = (cart: string) => new Map([[path.join(path.dirname(cart), 'game.text.lua'), ownLua]]);
      const shared = textCart(generatedFiles('game', textOf('你好世界'), 'code')), own = ownIn(shared), ownTexts = async () => own;
      for (const format of WITH_CODE) {
        const [inCode, packed] = await copiesOf(shared, format, own);
        assert.deepEqual(await exported(p8Source(shared), format, { ownTexts }), [['in/game.p8', inCode]]);
        assert.deepEqual(said(), done(format));
        // The fake PICO-8 counts the copy's generated code and the two line feeds around the line that includes it.
        process.env.FAKE_LIMIT = String(packed['1-game.text.lua'].length + 2);
        assert.deepEqual(await exported(p8Source(shared), format, { ownTexts }), [['in/game.p8', inCode], ['in/game.p8', packed]]);
        assert.deepEqual(said(), done(format));
        delete process.env.FAKE_LIMIT;
      }
      // A file beside the cart goes into the blank parts at once, and a cart whose file holds its own text alone is exported as it is.
      const beside = textCart(generatedFiles('game', textOf('你好世界'), 'beside')), alone = textCart(generatedFiles('game', textOf('你好'), 'code'));
      assert.deepEqual(await exported(p8Source(beside), 'p8png', { ownTexts: async () => ownIn(beside) }), [['in/game.p8', await packedOf(beside, 'p8png', ownIn(beside))]]);
      assert.deepEqual(await exported(p8Source(alone), 'p8png', { ownTexts: async () => ownIn(alone) }), [[alone, undefined]]);
    });

    it('is exported by the form that its file has once that is in step', async () => {
      const cart = textCart(generatedFiles('game', ONE, 'code')), moved = generatedFiles('game', ONE, 'beside');
      const inStep = async () => { for (const [name, text] of Object.entries(moved)) fs.writeFileSync(path.join(path.dirname(cart), name), text); };
      host.saveDialog = () => fileUri(path.join(dir, 'game.p8.png'));
      await actionsWith({ inStep }).export(p8Source(cart), 'p8png');
      assert.deepEqual([spawned.map(({ args }) => args[1]), given], [['in/game.p8'], [await packedOf(cart, 'p8png')]]);
    });

    it('reports code that is too large in a cart without glyphs to pack, as PICO-8 says', async function () {
      this.timeout(10000);
      process.env.FAKE_LIMIT = '100';
      const own = textCart({ 'game.text.lua': `print("${'a'.repeat(100)}")\n` });
      for (const format of WITH_CODE) {
        assert.equal((await exported(p8Source(own), format)).length, 1);
        assert.deepEqual([said(), fs.readdirSync(out)], [[TOO_LARGE], []]);
      }
    });

    // Where PICO-8 finds the cart too large as it is, and its packed copy as well, or there is none, as one that would have more
    // tokens than PICO-8 runs, it judges a copy of the cart without its generated file (m7 review F3, Ruling 7). The fake PICO-8
    // counts the characters of the code with the included files in their places: of that copy, the notes and the breaks of the
    // cart's three lines, or its x=1 lines and the breaks of all its lines. Its limit is that count here, which the copy fits and
    // the cart with its text does not.
    it('an export to .p8.png whose own code fits but whose text does not names the text', async function () {
      this.timeout(30000);
      const files = generatedFiles('game', ONE, 'code'), lines = Math.floor((8192 - countTokens(files['game.text.lua'])) / 3), notes = { 'notes.lua': '-'.repeat(2000) };
      const carts: [string, number, number, string[]][] = [
        [textCart({ ...files, ...notes }, '#include notes.lua'), 2003, 3, ['1-notes.lua', 'game.p8']],
        [textCart({ ...generatedFiles('game', ONE, 'beside'), ...notes }, '#include notes.lua'), 2003, 2, ['1-notes.lua', 'game.p8']],
        [textCart(files, ...Array<string>(lines).fill('x=1')), 2 + 4 * lines, 2, ['game.p8']],
      ];
      // The folders that the export makes, those of PICO-8's judgement among them, which are gone after it.
      const made: string[] = [], mkdtemp = fs.promises.mkdtemp;
      await patched(fs.promises, 'mkdtemp', (async (prefix: string) => {
        const folder = await mkdtemp(prefix);
        made.push(folder);
        return folder;
      }) as typeof fs.promises.mkdtemp, async () => {
        for (const [cart, own, starts, names] of carts) {
          process.env.FAKE_LIMIT = String(own);
          const given = await exported(p8Source(cart), 'p8png'), judged = (given.at(-1)?.[1] ?? {}) as Record<string, string>;
          assert.deepEqual([given.length, Object.keys(judged).sort(), judged['game.p8']?.includes('#include game.text.lua')], [starts, names, false]);
          assert.deepEqual([said(), fs.readdirSync(out)], [[NO_ROOM], []]);
        }
      });
      assert.deepEqual([made.length > 0, made.filter(folder => fs.existsSync(folder))], [true, []]);
    });

    it('an export to .p8.png whose own code fits but whose text does not names cstore where it keeps blank parts out', async () => {
      process.env.FAKE_LIMIT = '100';
      // A cart without sections has every part blank.
      const cart = textCart(generatedFiles('game', ONE, 'beside'), 'cstore(0,0,64)');
      assert.equal((await exported(p8Source(cart), 'p8png')).length, 2);
      assert.deepEqual([said(), fs.readdirSync(out)], [[NO_ROOM_STORES], []]);
    });

    it('an export whose own code is over the limit keeps the code\'s message, for HTML and a binary without a copy of it to judge', async function () {
      this.timeout(20000);
      // The fake PICO-8's limit one character under the cart's own code: the notes and the breaks of the cart's three lines.
      process.env.FAKE_LIMIT = '2002';
      for (const [form, starts] of [['code', 3], ['beside', 2]] as const) {
        const cart = textCart({ ...generatedFiles('game', ONE, form), 'notes.lua': '-'.repeat(2000) }, '#include notes.lua');
        for (const format of WITH_CODE) {
          const given = await exported(p8Source(cart), format), last = Object.keys(given.at(-1)?.[1] ?? {});
          assert.deepEqual([given.length, last.some(name => name.endsWith('game.text.lua'))], [starts, format !== 'p8png']);
          assert.deepEqual([said(), fs.readdirSync(out)], [[TOO_LARGE], []]);
        }
      }
    });

    it('fails at once where another included file is not there, with what PICO-8 printed, and exports nothing', async () => {
      process.env.FAKE_LIMIT = '100';
      const after = { html: 'failed: code block too large\ngame.js\ngame.html', bin: 'failed: code block too large', p8png: 'could not compress code' };
      for (const form of ['code', 'beside'] as const) {
        for (const format of WITH_CODE) {
          assert.equal((await exported(p8Source(textCart(generatedFiles('game', ONE, form), '#include gone.lua:1')), format)).length, 1);
          assert.deepEqual([said(), fs.readdirSync(out)],
            [[['error', `PICO-8 did not create ${OUTPUTS[format]}. It printed: could not #include file:\ngone.lua:1\n${after[format]}`]], []]);
        }
      }
    });

    it('is neither packed nor waited for in the export of its sprite sheet, and a .p8.png never is', async () => {
      const waited: string[] = [], inStep = async (uri: vscode.Uri) => { waited.push(uri.fsPath); };
      const cart = textCart(generatedFiles('game', ONE, 'beside')), image = path.join(fs.mkdtempSync(path.join(dir, 'image-')), 'game.p8.png');
      fs.copyFileSync(fixture('basic.p8.png'), image);
      assert.deepEqual(await exported(p8Source(cart), 'sheet', { inStep }), [[cart, undefined]]);
      for (const format of [...WITH_CODE, 'sheet'] as const) assert.deepEqual(await exported(imageSource(image), format, { inStep }), [[image, undefined]]);
      await actionsWith({ inStep }).run({ uri: fileUri(image), format: 'p8png' });
      await ranWith(path.dirname(image));
      assert.deepEqual(waited, []);
    });
  });

  // The further carts that the code of a game names: an export to HTML or a binary takes them along.
  describe('a game of several carts', () => {
    const LABEL_ROWS = Array(128).fill('0'.repeat(128));
    const cartWith = (...code: string[]) => cartText([['__lua__', code], ['__label__', LABEL_ROWS]]);
    // The game in a folder of its own, with these files beside it.
    function gameWith(files: Record<string, string>, ...code: string[]): string {
      const folder = fs.mkdtempSync(path.join(dir, 'game-'));
      for (const [name, text] of Object.entries({ 'game.p8': cartWith(...code), ...files })) {
        fs.mkdirSync(path.dirname(path.join(folder, name)), { recursive: true });
        fs.writeFileSync(path.join(folder, name), text);
      }
      return path.join(folder, 'game.p8');
    }
    // What PICO-8 is asked to export at each start, and what is said then.
    async function exported(cart: string, format: ExportFormat, options: Pico8ActionsOptions = {}) {
      const out = fs.mkdtempSync(path.join(dir, 'out-'));
      [spawned, host.notifications] = [[], []];
      host.openDialog = () => [fileUri(out)];
      host.saveDialog = () => fileUri(path.join(out, { html: 'game.html', bin: 'game.bin', p8png: 'game.p8.png', sheet: 'game.png', p8: 'game.p8' }[format]));
      await actionsWith(options).export(p8Source(cart), format);
      return [spawned.map(({ args }) => args.slice(1)), said()];
    }
    const SHOW = 'Show in Folder';
    afterEach(() => { delete process.env.FAKE_LIMIT; });

    it('takes them along to HTML and a binary, where the message names them, and says of a .p8.png that it holds only one', async () => {
      const cart = gameWith({ 'art.p8': cartWith('x=1'), 'data/level1.p8': cartWith('x=1'), 'other.p8': cartWith() },
        'reload(0,0,0x2000,"art.p8")', 'reload(0,0,0x1000,"data/level"..n..".p8")');
      for (const format of ['html', 'bin'] as const) {
        assert.deepEqual(await exported(cart, format), [[['in/game.p8', '-export', `game.${format} in/art.p8 in/level1.p8`]],
          [['information', `Exported game.${format}, which includes art.p8, data/level1.p8.`, SHOW]]]);
      }
      assert.deepEqual(await exported(cart, 'p8png'), [[[cart, '-export', 'cart.p8.png']],
        [['information', 'Exported game.p8.png. The game also reads art.p8, data/level1.p8, but a .p8.png holds only one cart.', SHOW]]]);
      assert.deepEqual(await exported(cart, 'sheet'), [[[cart, '-export', 'cart.png']], [['information', 'Exported game.png.', SHOW]]]);
    });

    it('names three of them where there are more than four, and how many more there are', async () => {
      const levels = (count: number) => Object.fromEntries(Array.from({ length: count }, (_, k) => [`level${k + 1}.p8`, cartWith()]));
      const messageOf = async (count: number) => (await exported(gameWith(levels(count), 'reload(0,0,1,"level"..n..".p8")'), 'html'))[1];
      assert.deepEqual(await messageOf(4), [['information', 'Exported game.html, which includes level1.p8, level2.p8, level3.p8, level4.p8.', SHOW]]);
      assert.deepEqual(await messageOf(12), [['information', 'Exported game.html, which includes level1.p8, level2.p8, level3.p8 and 9 more carts.', SHOW]]);
    });

    it('leaves out those that the exported game would not find, and says for each what keeps it from that', async () => {
      const cart = gameWith({ 'art.p8': cartWith(), 'level 1.p8': cartWith(), 'sub/end.p8': cartWith(), '../shared.p8': cartWith() },
        'reload(0,0,1,"art.p8")', 'reload(0,0,1,"level "..n..".p8")', 'load("sub/end.p8")', 'reload(0,0,1,"../shared.p8")');
      const misnamed = ['warning', 'The export does not include level 1.p8 because of the file name. Use only letters from A to Z, digits and underscores, and no name twice in one game.'];
      const misplaced = (names: string) => ['warning',
        `The export does not include ${names}, because the exported game would not find a cart in that folder. Move such a cart to the folder of game.p8, and leave the folder out of its name in the code.`];
      assert.deepEqual(await exported(cart, 'html'), [[['in/game.p8', '-export', 'game.html in/art.p8 in/end.p8']],
        [['information', 'Exported game.html, which includes art.p8, sub/end.p8.', SHOW], misnamed, misplaced('../shared.p8')]]);
      assert.deepEqual(await exported(cart, 'bin'), [[['in/game.p8', '-export', 'game.bin in/art.p8']],
        [['information', 'Exported game.bin, which includes art.p8.', SHOW], misnamed, misplaced('sub/end.p8, ../shared.p8')]]);
      // A .p8.png takes none along, so that its message has them all.
      assert.deepEqual((await exported(cart, 'p8png'))[1].map(([kind]) => kind), ['information']);
    });

    it('names the cart whose code is over a limit of PICO-8', async () => {
      const long = gameWith({ 'art.p8': cartWith('x=1'), 'level1.p8': cartWith('#include level.lua'), 'level.lua': '-'.repeat(65536) }, 'reload(0,0,1,"level1.p8")', 'load("art")');
      assert.deepEqual(await exported(long, 'html'), [[], [['error', 'The code of level1.p8 is over PICO-8\'s limit of 65,535 characters, so it cannot be exported.']]]);
      process.env.FAKE_LIMIT = '100';
      const large = gameWith({ 'art.p8': cartWith('x=1'), 'level1.p8': cartWith(`-- ${'a'.repeat(100)}`) }, 'reload(0,0,1,"level1.p8")', 'load("art")');
      const [starts, messages] = await exported(large, 'html');
      assert.deepEqual([starts.length, messages], [1, [['error', 'The code of level1.p8 is over PICO-8\'s limit of 15,616 compressed bytes, so it cannot be exported.']]]);
    });

    it('brings the generated files of each cart that it takes along in step, and exports the text that each has of them', async () => {
      const ONE = goldenText('one-plain'), TWO = goldenText('two-styled-small');
      const cart = gameWith({ 'art.p8': cartWith('#include art.text.lua'), ...generatedFiles('art', ONE, 'code'), 'title.p8.png': '' },
        '#include game.text.lua', 'load("art")', 'load("title.p8.png")');
      const folder = path.dirname(cart), steps: string[] = [];
      for (const [name, text] of Object.entries(generatedFiles('game', ONE, 'code'))) fs.writeFileSync(path.join(folder, name), text);
      const options = {
        inStep: async (uri: vscode.Uri) => { steps.push(`step ${path.basename(uri.fsPath)}`); },
        ownTexts: async (uri: vscode.Uri) => {
          steps.push(`text ${path.basename(uri.fsPath)}`);
          return new Map(path.basename(uri.fsPath) === 'art.p8' ? [[path.join(folder, 'art.text.lua'), generatedFiles('art', TWO, 'code')['art.text.lua']]] : []);
        },
      };
      const given: string[] = [], start = childProcess.spawn;
      childProcess.spawn = ((file: string, args: readonly string[], { cwd }: childProcess.SpawnOptions) => {
        const copies = path.join(String(cwd), 'in');
        for (const name of fs.readdirSync(copies).sort()) if (name.endsWith('.text.lua')) given.push(fs.readFileSync(path.join(copies, name), 'latin1'));
        return start(file, args, { cwd });
      }) as unknown as typeof childProcess.spawn;
      await exported(cart, 'html', options);
      assert.deepEqual(steps, ['step game.p8', 'text game.p8', 'step art.p8', 'text art.p8', 'text title.p8.png']);
      assert.deepEqual(given.map(text => [ONE, TWO].findIndex(({ after }) => text.includes(after))), [0, 1]);
      childProcess.spawn = start;
      steps.length = 0;
      await exported(cart, 'p8png', options);
      assert.deepEqual(steps, ['step game.p8', 'text game.p8']);
    });

    it('asks to save them and the files that they include before a run and an export, by the names in the texts that are open', async () => {
      const cart = gameWith({ 'art.p8': cartWith(), 'art.lua': 'x=1', 'end.p8': cartWith(), 'other.p8': cartWith() }, 'load("art")');
      const folder = path.dirname(cart), saved: string[] = [], open = (name: string, text: string) => textDocument(path.join(folder, name), text, true, saved);
      host.documents = [open('game.p8', cartWith('load("art") load("end")')), open('art.p8', cartWith('#include art.lua')), open('art.lua', 'x=2'), open('end.p8', cartWith()),
        open('other.p8', cartWith())];
      const asked = async (start: () => Promise<void>) => {
        [host.notifications, saved.length] = [[], 0];
        await start();
        return [said()[0], [...saved]];
      };
      const answers: string[][] = [];
      host.answer = (_message, items) => { answers.push([...items]); return undefined; };
      const message = 'game.p8, art.p8, art.lua, end.p8 have unsaved changes.';
      assert.deepEqual(await asked(() => actionsWith().run({ uri: fileUri(cart), format: 'p8' })), [['warning', message, 'Save All and Run'], []]);
      host.answer = answerFirst;
      assert.deepEqual(await asked(() => exported(cart, 'html').then(() => undefined)), [['warning', message, 'Save All and Export'], ['game.p8', 'art.p8', 'art.lua', 'end.p8']]);
    });
  });

  describe('convert', () => {
    it('writes the .p8 beside the .p8.png and opens it', async () => {
      const image = copy('Game.P8.PNG', fixture('basic.p8.png'));
      await actionsWith().convert({ uri: fileUri(image) });
      const p8 = path.join(dir, 'Game.p8');
      assert.deepEqual(spawned.map(s => s.args), [[FAKE, image, '-export', 'cart.p8']]);
      assert.equal(fs.readFileSync(p8, 'utf8'), image);
      assert.deepEqual(host.progress.map(shown => shown.title), ['Converting Game.P8.PNG with PICO-8…']);
      assert.deepEqual(host.shownDocuments.map(({ target }) => (target as vscode.Uri).fsPath), [p8]);
      assert.deepEqual([host.dialogs, host.notifications], [[], []]);
    });
    it('asks before it replaces a .p8, and can save the .p8 under another name', async () => {
      const image = copy('basic.p8.png', fixture('basic.p8.png'));
      const p8 = path.join(dir, 'basic.p8'), other = path.join(dir, 'other.p8');
      fs.writeFileSync(p8, 'old');
      await actionsWith().convert({ uri: fileUri(image) });
      assert.deepEqual(host.notifications, [{ kind: 'warning', message: 'basic.p8 already exists.', modal: true, items: ['Replace', 'Save As…'] }]);
      assert.deepEqual([spawned, host.dialogs], [[], []]);
      host.answer = (message, items) => items[1];
      host.saveDialog = () => fileUri(other);
      await actionsWith().convert({ uri: fileUri(image) });
      const [dialog] = host.dialogs;
      assert.deepEqual([dialog.kind, dialog.options.defaultUri.fsPath, dialog.options.filters], ['save', p8, { '.p8': ['p8'] }]);
      assert.deepEqual([fs.readFileSync(other, 'utf8'), fs.readFileSync(p8, 'utf8')], [image, 'old']);
      host.answer = answerFirst;
      await actionsWith().convert({ uri: fileUri(image) });
      assert.equal(fs.readFileSync(p8, 'utf8'), image);
      assert.deepEqual(host.shownDocuments.map(({ target }) => (target as vscode.Uri).fsPath), [other, p8]);
    });
    it('names the old .p8 it could not remove, and reports a conversion that fails without opening anything', async () => {
      const image = copy('basic.p8.png', fixture('basic.p8.png'));
      fs.writeFileSync(path.join(dir, 'basic.p8'), 'old');
      host.answer = answerFirst;
      await patched(fs.promises, 'rm', refuseOldCopies(fs.promises.rm), () => actionsWith().convert({ uri: fileUri(image) }));
      const leftover = path.join(dir, fs.readdirSync(dir).find(name => name.endsWith('.old'))!);
      assert.deepEqual(said().slice(1), [['warning', `The old file could not be removed and is still at ${leftover}.`]]);
      assert.equal(host.shownDocuments.length, 1);
      fs.rmSync(path.join(dir, 'basic.p8'));
      host.notifications = [];
      process.env.FAKE_PICO8 = 'silent';
      await actionsWith().convert({ uri: fileUri(image) });
      assert.deepEqual([said(), host.shownDocuments.length], [[['error', 'PICO-8 did not create basic.p8 and printed nothing.']], 1]);
    });
    it('speaks of converting when PICO-8 does not finish within its time', async () => {
      const image = copy('basic.p8.png', fixture('basic.p8.png'));
      process.env.FAKE_PICO8 = 'hang';
      await patched(global, 'setTimeout', shortenedTimer(), () => actionsWith().convert({ uri: fileUri(image) }));
      assert.deepEqual(said(), [['error', 'PICO-8 did not finish the conversion within 2 minutes.']]);
    });
    it('does not replace a .p8 that is open with unsaved changes, and reports a converted file that cannot be opened', async () => {
      const image = copy('basic.p8.png', fixture('basic.p8.png'));
      const p8 = path.join(dir, 'basic.p8'), other = path.join(dir, 'other.p8');
      const saved: string[] = [];
      host.documents = [textDocument(p8, 'unsaved', true, saved), textDocument(other, 'unsaved', true, saved)];
      await actionsWith().convert({ uri: fileUri(image) });
      fs.writeFileSync(p8, 'old');
      host.answer = (message, items) => items[1];
      host.saveDialog = () => fileUri(other);
      host.documents = [textDocument(other, 'unsaved', true, saved)];
      await actionsWith().convert({ uri: fileUri(image) });
      assert.deepEqual(said(), [['error', 'Save or close basic.p8 first.'], ['warning', 'basic.p8 already exists.', 'Replace', 'Save As…'],
        ['error', 'Save or close other.p8 first.']]);
      assert.deepEqual([spawned, saved, fs.readFileSync(p8, 'utf8'), fs.existsSync(other)], [[], [], 'old', false]);
      host.notifications = [];
      host.documents = [];
      host.openError = new Error('the editor is busy');
      await actionsWith().convert({ uri: fileUri(image) });
      assert.deepEqual(said(), [['warning', 'basic.p8 already exists.', 'Replace', 'Save As…'], ['error', 'other.p8 was written, but it could not be opened: the editor is busy']]);
      assert.equal(fs.readFileSync(other, 'utf8'), image);
    });
  });

  describe('commands', () => {
    it('take the file clicked in the explorer, else the file of the active editor, and say which files they take', async () => {
      const cart = copy('basic.p8');
      fs.mkdirSync(path.join(dir, 'image'));
      const image = copy(path.join('image', 'basic.p8.png'), fixture('basic.p8.png'));
      const recent = new RecentCarts();
      await runCommand(actionsWith(), recent, fileUri(image));
      host.activeTab = new TabInputCustom(stubUri(cart.replace(/\\/g, '/'), cart), 'pico-8-toolbox.cart');
      await runCommand(actionsWith(), recent, undefined);
      assert.deepEqual(spawned.map(s => s.args.at(-1)), [image, cart]);
      await Promise.all([ranWith(dir), ranWith(path.dirname(image))]);
      host.activeTab = undefined;
      await runCommand(actionsWith(), recent, undefined);
      await runCommand(actionsWith(), recent, fileUri(path.join(dir, 'notes.txt')));
      await convertCommand(actionsWith(), fileUri(cart));
      await exportCommand(actionsWith(), fileUri(path.join(dir, 'notes.txt')), 'html');
      await showCodeCommand(fileUri(image));
      assert.deepEqual(said(), [
        ['information', 'Open a .p8 or .p8.png file to run it in PICO-8.'], ['information', 'Open a .p8 or .p8.png file to run it in PICO-8.'],
        ['information', 'Open a .p8.png file to convert it to .p8.'], ['information', 'Open a .p8 or .p8.png file to export it.'],
        ['information', 'Open the cart view of a .p8 file to show its code.']]);
      host.activeTab = new TabInputCustom(stubUri(image.replace(/\\/g, '/'), image), 'pico-8-toolbox.cartImage');
      await convertCommand(actionsWith(), undefined);
      assert.deepEqual(host.shownDocuments.map(({ target }) => (target as vscode.Uri).fsPath), [path.join(dir, 'image', 'basic.p8')]);
    });
  });
});
