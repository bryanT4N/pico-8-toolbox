import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { HiddenLaunch, hiddenLauncher } from '../src/pico8/hiddenDesktop';
import type { LaunchSpec } from '../src/pico8/player';
import { alive, delay, repoFile, until } from './helpers';

const launcher = hiddenLauncher(repoFile('media', 'hidden-desktop.ps1'));
const FAKE_PLAYER = repoFile('test', 'fake-player.js');
const FAKE_ARGS = repoFile('test', 'fake-args.js');
const FAKE_WINDOW = repoFile('test', 'fake-window.ps1');
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
// A start of the helper costs a start of PowerShell and a compile of its C#.
const HELPER_MS = 20000;
const windows = process.platform === 'win32' ? it : it.skip;

interface Heard { lines: string[]; exits: number; windows: number; failed: string[]; unavailable: string[] }
const over = (heard: Heard) => heard.exits + heard.windows + heard.failed.length + heard.unavailable.length > 0;

describe('the hidden desktop', function () {
  this.timeout(30000);

  const everyPid = new Set<number>();
  const everyFolder: string[] = [];
  let launches: { launch: HiddenLaunch; heard: Heard }[];

  beforeEach(() => { launches = []; });
  afterEach(async () => {
    try {
      for (const { launch } of launches) launch.kill();
      // A helper ends its program when its input closes, and is killed 2 s later if it still runs.
      await until('every helper and its program to end', () => launches.every(({ launch, heard }) =>
        over(heard) && [launch.helperPid, launch.programPid].every(pid => pid === undefined || !alive(pid))) || undefined, 5000);
    } finally {
      // A program that still runs holds its working folder, which then stays and is reported after the suite, so
      // that the error of this hook is the program's.
      for (const folder of everyFolder) {
        try {
          fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5 });
        } catch {
        }
      }
    }
  });
  after(() => {
    assert.deepEqual([...everyPid].filter(alive), [], 'helpers or programs still running after the suite');
    assert.deepEqual(everyFolder.filter(folder => fs.existsSync(folder)), [], 'folders left after the suite');
  });

  function newFolder(): string {
    const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'hidden-desktop-test-'));
    everyFolder.push(folder);
    return folder;
  }

  function start(spec: LaunchSpec, use = launcher) {
    const heard: Heard = { lines: [], exits: 0, windows: 0, failed: [], unavailable: [] };
    const launch = use(spec, {
      line: text => { heard.lines.push(text); },
      exit: () => { heard.exits++; },
      windowShown: () => { heard.windows++; },
      failed: error => { heard.failed.push(error); },
      unavailable: reason => { heard.unavailable.push(reason); },
    });
    launches.push({ launch, heard });
    if (launch.helperPid !== undefined) everyPid.add(launch.helperPid);
    return { launch, heard };
  }

  // The fake player, which runs until it is ended, as PICO-8 does.
  function startPlayer() {
    const folder = newFolder();
    const cart = path.join(folder, 'player.p8');
    return { folder, cart, ...start({ program: process.execPath, args: [FAKE_PLAYER, '-run', cart], cwd: folder }) };
  }

  async function programOf(launch: HiddenLaunch, heard: Heard): Promise<number> {
    const pid = await until('the helper to start the program', () => {
      if (over(heard)) throw new Error(`The launch ended before the program started: ${JSON.stringify(heard)}`);
      return launch.programPid;
    }, HELPER_MS);
    everyPid.add(pid);
    return pid;
  }

  // The fake player prints nothing after ready while no request comes, so from then on a pipe broken by the end of
  // the helper cannot end it, as it would end a Node program that prints into it.
  const ready = (heard: Heard) => until('INFO: ready', () => heard.lines.includes('INFO: ready') || undefined, HELPER_MS);

  windows('runs a program on a desktop of its own and relays what it prints', async () => {
    const { folder, cart, launch, heard } = startPlayer();
    const pid = await programOf(launch, heard);
    await ready(heard);
    assert.ok(alive(pid));
    assert.equal(JSON.parse(fs.readFileSync(path.join(folder, 'ran.json'), 'utf8')).pid, pid);
    assert.equal(launch.desktop, `pico-8-toolbox-${launch.helperPid}`);
    // PICO-8 prints RUNNING: on stdout and the lines of printh on stderr (m3 §1), and the helper relays both.
    assert.ok(heard.lines.includes(`RUNNING: ${cart}`), JSON.stringify(heard.lines));
    launch.kill();
    await until('the launch to end', () => over(heard) || undefined, 5000);
    assert.deepEqual(heard.lines.filter(line => line.startsWith('PLAYER')), []);
  });

  windows('ends the program when its input closes', async () => {
    const { launch, heard } = startPlayer();
    const pid = await programOf(launch, heard);
    await ready(heard);
    const killedAt = performance.now();
    launch.kill();
    const goneAt = await until(`program ${pid} to end`, () => alive(pid) ? undefined : performance.now(), 3000);
    const overAt = await until('the launch to end', () => over(heard) ? performance.now() : undefined, 3000);
    // Before the kill of the helper 2 s later, only the close of its input can have ended the program, and the launch
    // is over only once the helper has exited.
    assert.ok(goneAt - killedAt < 2000, `the program ended ${Math.round(goneAt - killedAt)} ms after kill()`);
    assert.ok(overAt - killedAt < 2000, `the launch ended ${Math.round(overAt - killedAt)} ms after kill()`);
    await until(`helper ${launch.helperPid} to end`, () => !alive(launch.helperPid!) || undefined, 3000);
    // Nothing more is told once the helper has ended.
    await delay(100);
    assert.deepEqual({ exits: heard.exits, windows: heard.windows, failed: heard.failed, unavailable: heard.unavailable }, { exits: 1, windows: 0, failed: [], unavailable: [] });
  });

  windows('ends the program when the helper itself is killed', async () => {
    const { launch, heard } = startPlayer();
    const pid = await programOf(launch, heard);
    await ready(heard);
    process.kill(launch.helperPid!);
    await until(`program ${pid} to end`, () => !alive(pid) || undefined, 3000);
    await until('the launch to end', () => over(heard) || undefined, 3000);
    assert.deepEqual({ exits: heard.exits, windows: heard.windows, failed: heard.failed, unavailable: heard.unavailable }, { exits: 1, windows: 0, failed: [], unavailable: [] });
  });

  windows('passes the program, its arguments and its folder whole, spaces, quotes and Chinese characters included', async () => {
    const cwd = path.join(newFolder(), '玩 家');
    fs.mkdirSync(cwd);
    const args = ['a b', 'c"d', '路径', 'e\\', 'f\\"g', ''];
    const { launch, heard } = start({ program: process.execPath, args: [FAKE_ARGS, ...args], cwd });
    await programOf(launch, heard);
    const printed = await until('fake-args.js to print', () => heard.lines[0], HELPER_MS);
    assert.deepEqual(JSON.parse(printed), { args, cwd });
  });

  windows('says the hidden desktop is unavailable, with the helper\'s reason, where the program cannot be started', async () => {
    const folder = newFolder();
    const { launch, heard } = start({ program: path.join(folder, 'no-such-program.exe'), args: [], cwd: folder });
    await until('the launch to end', () => over(heard) || undefined, HELPER_MS);
    await until(`helper ${launch.helperPid} to end`, () => !alive(launch.helperPid!) || undefined, 3000);
    // Nothing more is told once the helper has ended.
    await delay(100);
    assert.deepEqual(heard, { lines: [], exits: 0, windows: 0, failed: [], unavailable: ['CreateProcess error 2'] });
  });

  windows('gives the last line of the helper\'s error output as the reason where it ends without a PLAYER line', async () => {
    // PowerShell itself refuses a script file that does not exist, on its error output, as it refuses one that a policy
    // does not let run.
    const folder = newFolder();
    const missing = path.join(folder, 'no-such-helper.ps1');
    const { launch, heard } = start({ program: process.execPath, args: [FAKE_PLAYER], cwd: folder }, hiddenLauncher(missing));
    await until('the launch to end', () => over(heard) || undefined, HELPER_MS);
    await until(`helper ${launch.helperPid} to end`, () => !alive(launch.helperPid!) || undefined, 3000);
    assert.deepEqual({ lines: heard.lines, exits: heard.exits, windows: heard.windows, failed: heard.failed, reasons: heard.unavailable.length }, { lines: [], exits: 0, windows: 0, failed: [], reasons: 1 });
    assert.ok(heard.unavailable[0].includes(path.basename(missing)), heard.unavailable[0]);
  });

  windows('ends a program that has a window on the user\'s desktop, and tells that in place of its exit', async () => {
    const folder = newFolder();
    const { launch, heard } = start({ program: POWERSHELL, args: ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', FAKE_WINDOW], cwd: folder });
    const pid = await programOf(launch, heard);
    // The fake says INFO: no desktop or INFO: no window, with the error, where it cannot make its window.
    const fakeFailed = () => {
      const failure = heard.lines.find(line => line.startsWith('INFO: no '));
      if (failure !== undefined) throw new Error(`fake-window.ps1 could not make its window: ${failure}`);
    };
    // The line is looked for first, since it and the helper's end can both have come since the last look.
    await until('INFO: window', () => {
      if (heard.lines.includes('INFO: window')) return true;
      fakeFailed();
      if (over(heard)) throw new Error(`The launch ended before the window was made: ${JSON.stringify(heard)}`);
      return undefined;
    }, HELPER_MS);
    // The fake ends by itself only 15 s after it starts, so within 3 s only the helper's window check can end it while
    // its input stays open.
    await until(`program ${pid} to end`, () => { fakeFailed(); return !alive(pid) || undefined; }, 3000).catch(error => {
      throw new Error(`${error.message} It printed ${JSON.stringify(heard.lines)}.`);
    });
    await until('the launch to end', () => over(heard) || undefined, 3000);
    await delay(100);
    assert.deepEqual({ exits: heard.exits, windows: heard.windows, failed: heard.failed, unavailable: heard.unavailable }, { exits: 0, windows: 1, failed: [], unavailable: [] });
    assert.deepEqual(heard.lines.filter(line => line.startsWith('PLAYER')), []);
  });
});
