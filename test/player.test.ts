import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { MEMORY_SIZE, MUSIC, sfxBase } from '../src/cart/memory';
import { readP8 } from '../src/cart/p8';
import { directLauncher, Launcher, Player, PlayerFailure, PlayerOptions, PlayerState, PlayListener } from '../src/pico8/player';
import { PLAYER_CART } from '../src/pico8/playerCart';
import type { PlayItem } from '../src/sound/playable';
import { delay, designCart, fixture, repoFile } from './helpers';

const FAKE = repoFile('test', 'fake-player.js');
const PICO8 = process.execPath;
const memory = designCart().memory;
const sfx = (n: number): PlayItem => ({ kind: 'sfx', sfx: n });
const STARTING: PlayerState = { state: 'starting' };
const STOPPED: PlayerState = { state: 'stopped' };
const playing = (...channels: { sfx: number; note: number }[]): PlayerState => ({ state: 'playing', channels, pattern: null });
const note0 = (n: number) => ({ sfx: n, note: 0 });

type Heard = PlayerState | { failed: PlayerFailure };
const isState = (heard: Heard, state: PlayerState['state']) => 'state' in heard && heard.state === state;

class Listener implements PlayListener {
  readonly heard: Heard[] = [];
  readonly times: number[] = [];
  state(state: PlayerState): void { this.heard.push(state); this.times.push(performance.now()); }
  failed(failed: PlayerFailure): void { this.heard.push({ failed }); this.times.push(performance.now()); }
  // The time at which the view was told stopped, at or after the entry `from`.
  async stopped(from = 0, ms = 3000): Promise<number> {
    const at = await until('the view to be told stopped', () => {
      const i = this.heard.findIndex((heard, k) => k >= from && isState(heard, 'stopped'));
      return i < 0 ? undefined : i;
    }, ms);
    return this.times[at];
  }
  async told(state: PlayerState, from = 0): Promise<void> {
    await until(`the view to be told ${JSON.stringify(state)}`,
      () => this.heard.slice(from).some(heard => JSON.stringify(heard) === JSON.stringify(state)) || undefined);
  }
}

async function until<T>(what: string, check: () => T | undefined, ms = 3000): Promise<T> {
  const end = performance.now() + ms;
  for (;;) {
    const value = check();
    if (value !== undefined) return value;
    if (performance.now() > end) throw new Error(`Timed out after ${ms} ms waiting for ${what}.`);
    await delay(5);
  }
}

function readJson(file: string): any {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

function alive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === 'EPERM';
  }
}

const cartsOf = (folder: string) => path.join(folder, 'home', 'carts');
const seenIn = (folder: string): { seq: number; kind: number; items: number[] }[] | undefined => readJson(path.join(cartsOf(folder), 'seen.json'));
const refusal = (code: string) => Object.assign(new Error(`${code}: the rename was refused`), { code });

// The launcher of the player, which also keeps every line the fake prints.
const recording = (lines: string[]): Launcher => (spec, events) =>
  directLauncher(spec, { ...events, line: text => { lines.push(text); events.line(text); } });

// A rename that records its calls, refuses those the test picks, and can wait before or after it renames.
function renamer() {
  const calls: { from: string; to: string; at: number }[] = [];
  const rig = {
    calls,
    refuse: undefined as ((call: number) => string | undefined) | undefined,
    waitBeforeMs: 0,
    waitAfterMs: 0,
    rename: async (from: string, to: string) => {
      calls.push({ from, to, at: performance.now() });
      const code = rig.refuse?.(calls.length);
      if (code !== undefined) throw refusal(code);
      if (rig.waitBeforeMs > 0) await delay(rig.waitBeforeMs);
      await fs.promises.rename(from, to);
      if (rig.waitAfterMs > 0) await delay(rig.waitAfterMs);
    },
  };
  return rig;
}

describe('the player', function () {
  this.timeout(10000);

  const everyPid = new Set<number>();
  let pids: number[];
  let players: Player[];
  let roots: string[];
  const env = new Map<string, string | undefined>();

  beforeEach(() => { pids = []; players = []; roots = []; });
  afterEach(async () => {
    for (const player of players) player.dispose();
    const sessionsLeft = () => roots.flatMap(root => fs.readdirSync(root, { recursive: true }).map(String))
      .filter(name => path.basename(name).startsWith('pico-8-toolbox-player-'));
    try {
      await until('every fake of the test to end', () => pids.every(pid => !alive(pid)) || undefined);
      await until('the player to remove every session folder', () => sessionsLeft().length === 0 || undefined);
    } finally {
      for (const [name, value] of env) {
        if (value === undefined) delete process.env[name];
        else process.env[name] = value;
      }
      env.clear();
      for (const root of roots) fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 });
    }
  });
  after(() => assert.deepEqual([...everyPid].filter(alive), [], 'fakes still running after the suite'));

  function fake(vars: Record<string, string>): void {
    for (const [name, value] of Object.entries(vars)) {
      if (!env.has(name)) env.set(name, process.env[name]);
      process.env[name] = value;
    }
  }

  function newRoot(): string {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'player-test-'));
    roots.push(root);
    return root;
  }

  function rig(options: PlayerOptions = {}) {
    const root = options.tempRoot ?? newRoot();
    const player = new Player({ args: [FAKE], tempRoot: root, ...options });
    players.push(player);
    const view = {};
    const listener = new Listener();
    player.open(view, listener);
    const play = (items: PlayItem[], m = memory) => player.play(view, PICO8, m, items);
    return { player, root, view, listener, play };
  }

  // The session folder under root once the fake in it has written ran.json.
  function started(root: string): Promise<{ folder: string; pid: number; ran: any }> {
    return until(`PICO-8 to start under ${root}`, () => {
      for (const name of fs.readdirSync(root)) {
        const folder = path.join(root, name);
        const ran = readJson(path.join(cartsOf(folder), 'ran.json'));
        if (ran === undefined) continue;
        pids.push(ran.pid);
        everyPid.add(ran.pid);
        return { folder, pid: ran.pid as number, ran };
      }
      return undefined;
    });
  }

  // The time at which the process has ended and its folder is gone.
  const ended = (pid: number, folder: string, ms = 3000) =>
    until(`process ${pid} to end and ${folder} to go`, () => !alive(pid) && !fs.existsSync(folder) ? performance.now() : undefined, ms);

  it('starts PICO-8 on the first play in a fresh folder that holds its home, its desktop folder, the player and the request', async () => {
    const { root, play } = rig();
    play([sfx(3)]);
    const { folder: S, ran } = await started(root);
    assert.deepEqual(fs.readdirSync(root), [path.basename(S)]);
    assert.match(path.basename(S), /^pico-8-toolbox-player-[^\\/]{6}$/);
    const carts = cartsOf(S);
    assert.deepEqual(ran.args, ['-home', path.join(S, 'home'), '-desktop', path.join(S, 'desk'),
      '-windowed', '1', '-width', '256', '-height', '256', '-run', path.join(carts, 'player.p8')]);
    assert.equal(ran.cwd, carts);
    assert.equal(ran.request, true);
    assert.ok(fs.statSync(path.join(S, 'desk')).isDirectory());
    assert.equal(fs.readFileSync(path.join(carts, 'player.p8'), 'latin1'), PLAYER_CART);
  });

  it('says starting until PICO-8 is ready, then playing, each frame, and stopped at the end', async () => {
    const { root, listener, play } = rig();
    play([sfx(3)]);
    await started(root);
    await listener.stopped();
    assert.deepEqual(listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED]);
  });

  it('plays at once on a PICO-8 that is ready, without saying starting', async () => {
    const { root, listener, play } = rig();
    play([sfx(3)]);
    await started(root);
    await listener.stopped();
    const from = listener.heard.length;
    play([sfx(4)]);
    assert.deepEqual(listener.heard.slice(from), [playing()]);
    await listener.stopped(from);
    assert.deepEqual(listener.heard.slice(from), [playing(), playing(note0(4)), STOPPED]);
  });

  it('keeps the latest of the plays asked while PICO-8 starts', async () => {
    fake({ FAKE_READY_MS: '300' });
    const { root, listener, play } = rig();
    play([sfx(3)]);
    play([sfx(4)]);
    const { folder } = await started(root);
    play([sfx(5)]);
    await listener.stopped();
    assert.deepEqual(listener.heard, [STARTING, playing(), playing(note0(5)), STOPPED]);
    // PICO-8 never took the earlier requests, so it never played them for a frame.
    assert.deepEqual(seenIn(folder)!.map(({ kind, items }) => ({ kind, items })), [{ kind: 1, items: [5] }]);
  });

  it('renames each request over req.p8 from a file beside it, with the next sequence number', async () => {
    const renames = renamer();
    const { root, listener, play } = rig({ rename: renames.rename });
    const second = memory.slice();
    for (let i = 0; i < 68; i++) second[sfxBase(20) + i] = (i * 37 + 5) & 0xff;
    play([sfx(3)]);
    const { folder: S } = await started(root);
    await listener.stopped();
    play([sfx(9), sfx(20)], second);
    await listener.stopped(listener.heard.length);
    play([sfx(4)]);
    await listener.stopped(listener.heard.length);
    const carts = cartsOf(S);
    assert.deepEqual(renames.calls.map(({ from, to }) => [from, to]),
      Array(3).fill([path.join(carts, 'req.p8.tmp'), path.join(carts, 'req.p8')]));
    assert.deepEqual(seenIn(S)!.map(r => r.seq), [1, 2, 3]);
    const read = readP8(fs.readFileSync(path.join(carts, 'seen-2.p8'), 'latin1'));
    assert.equal(read.kind, 'cart');
    if (read.kind !== 'cart') return;
    assert.ok(Buffer.from(read.cart.memory.subarray(MUSIC, MEMORY_SIZE)).equals(second.subarray(MUSIC, MEMORY_SIZE)));
    assert.deepEqual(Array.from(read.cart.memory.subarray(0, 6)), [2, 1, 2, 9, 20, 0]);
  });

  it('tries a refused rename again every 10 ms, and fails the play after 50 refusals', async () => {
    const renames = renamer();
    const { root, listener, play } = rig({ rename: renames.rename });
    renames.refuse = call => call <= 2 ? 'EPERM' : undefined;
    play([sfx(3)]);
    const first = await started(root);
    await listener.stopped();
    assert.equal(renames.calls.length, 3);
    assert.deepEqual(listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED]);

    renames.calls.length = 0;
    renames.refuse = () => 'EBUSY';
    const from = listener.heard.length;
    play([sfx(4)]);
    await listener.stopped(from);
    assert.equal(renames.calls.length, 50);
    const span = renames.calls[49].at - renames.calls[0].at;
    assert.ok(span >= 49 * 9, `50 tries took ${Math.round(span)} ms`);
    assert.deepEqual(listener.heard.slice(from),
      [playing(), { failed: { kind: 'notSent', error: 'EBUSY: the rename was refused' } }, STOPPED]);
    await ended(first.pid, first.folder);

    renames.refuse = undefined;
    const again = listener.heard.length;
    play([sfx(5)]);
    assert.deepEqual(listener.heard.slice(again), [STARTING]);
    const second = await started(root);
    assert.notEqual(second.folder, first.folder);
    await listener.stopped(again);
    assert.deepEqual(listener.heard.slice(again), [STARTING, playing(), playing(note0(5)), STOPPED]);
  });

  it('ends PICO-8 when a stop cannot be written, and reports no failure', async () => {
    fake({ FAKE_PLAYER: 'loop' });
    const renames = renamer();
    const { player, root, view, listener, play } = rig({ rename: renames.rename });
    play([sfx(3)]);
    const { folder, pid } = await started(root);
    await listener.told(playing(note0(3)));
    renames.refuse = () => 'EBUSY';
    const from = listener.heard.length;
    player.stop(view);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
    await ended(pid, folder, 2000);
    assert.equal(renames.calls.length, 1 + 50);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
  });

  it('writes only the latest request when others arrive while one is being written', async () => {
    const lines: string[] = [];
    // A's request lands at once and its rename returns 50 ms later, so PICO-8 plays A while C waits.
    const renames = renamer();
    renames.waitAfterMs = 50;
    const { root, listener, play } = rig({ launcher: recording(lines), rename: renames.rename });
    play([sfx(1)]);
    const { folder } = await started(root);
    await listener.stopped();
    const from = listener.heard.length;
    play([sfx(2)]);
    play([sfx(3)]);
    play([sfx(4)]);
    await listener.stopped(from);
    assert.equal(renames.calls.length, 3);
    const seen = seenIn(folder)!;
    assert.deepEqual(seen.map(r => r.seq), [1, 2, 3]);
    assert.deepEqual([seen[1].items, seen[2].items], [[2], [4]]);
    assert.ok(lines.includes('INFO: frame 2 2 -1 -1 -1 0 -1 -1 -1 -1'), `lines: ${lines}`);
    assert.deepEqual(listener.heard.slice(from), [playing(), playing(), playing(), playing(note0(4)), STOPPED]);
  });

  it('ignores the frames and the end of an earlier request', async () => {
    fake({ FAKE_PLAYER: 'stale' });
    const { root, listener, play } = rig();
    play([sfx(3)]);
    const { folder } = await started(root);
    await listener.stopped();
    const from = listener.heard.length;
    play([sfx(4)]);
    await listener.told(playing(note0(4)), from);
    await until('PICO-8 to take the second request', () => seenIn(folder)?.length === 2 || undefined);
    await delay(60);
    assert.deepEqual(listener.heard.slice(from), [playing(), playing(note0(4))]);
  });

  it('stops with a request that plays nothing, and says stopped at once', async () => {
    fake({ FAKE_PLAYER: 'loop' });
    const lines: string[] = [];
    // The stop lands 100 ms after it is asked, so the frames of the items after the first still arrive.
    const renames = renamer();
    renames.waitBeforeMs = 100;
    const { player, root, view, listener, play } = rig({ launcher: recording(lines), rename: renames.rename });
    const other = {};
    player.open(other, new Listener());
    play([sfx(3), sfx(4), sfx(5)]);
    const { folder } = await started(root);
    await listener.told(playing(note0(3)));
    const linesBefore = lines.length;
    const from = listener.heard.length;
    player.stop(view);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
    await until('PICO-8 to take the stop', () => seenIn(folder)?.at(-1)?.kind === 0 || undefined);
    assert.ok(lines.slice(linesBefore).some(line => / 4 -1 -1 -1 0 /.test(line)), `lines after the stop: ${lines.slice(linesBefore)}`);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);

    const renamed = renames.calls.length;
    player.stop(other);
    player.stop(view);
    await delay(60);
    assert.equal(renames.calls.length, renamed);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
  });

  it('says stopped to the view that played when another view plays, and ignores its stop afterwards', async () => {
    fake({ FAKE_PLAYER: 'loop' });
    const renames = renamer();
    const { player, root, view, listener, play } = rig({ rename: renames.rename });
    const other = {};
    const otherListener = new Listener();
    player.open(other, otherListener);
    play([sfx(3)]);
    await started(root);
    await listener.told(playing(note0(3)));
    const from = listener.heard.length;
    player.play(other, PICO8, memory, [sfx(4)]);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
    assert.deepEqual(otherListener.heard, [playing()]);
    await otherListener.told(playing(note0(4)));
    const renamed = renames.calls.length;
    player.stop(view);
    await delay(60);
    assert.equal(renames.calls.length, renamed);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
    assert.deepEqual(otherListener.heard, [playing(), playing(note0(4))]);
  });

  it('ends PICO-8 and removes its folder after the idle time with nothing playing, and never while a sound plays', async () => {
    fake({ FAKE_PLAYER: 'loop' });
    const looping = rig({ idleMs: 150 });
    const playedAt = performance.now();
    looping.play([sfx(3)]);
    const first = await started(looping.root);
    await delay(playedAt + 400 - performance.now());
    assert.ok(alive(first.pid));
    assert.ok(!looping.listener.heard.some(heard => isState(heard, 'stopped')));
    const stoppedAt = performance.now();
    looping.player.stop(looping.view);
    await ended(first.pid, first.folder, 400 - (performance.now() - stoppedAt));
    assert.equal(looping.listener.heard.filter(heard => isState(heard, 'stopped')).length, 1);

    fake({ FAKE_PLAYER: '' });
    const { root, listener, play } = rig({ idleMs: 150 });
    play([sfx(3)]);
    const second = await started(root);
    const soundEnded = await listener.stopped();
    const secondEnded = await ended(second.pid, second.folder, 400 - (performance.now() - soundEnded));
    assert.ok(secondEnded - soundEnded >= 140, `PICO-8 ended ${Math.round(secondEnded - soundEnded)} ms after the sound`);

    let from = listener.heard.length;
    play([sfx(3)]);
    const third = await started(root);
    const firstSound = await listener.stopped(from);
    await delay(firstSound + 100 - performance.now());
    from = listener.heard.length;
    play([sfx(4)]);
    assert.deepEqual(listener.heard.slice(from), [playing()]);
    const lastSound = await listener.stopped(from);
    const thirdEnded = await ended(third.pid, third.folder, 400 - (performance.now() - lastSound));
    assert.ok(thirdEnded - lastSound >= 140, `PICO-8 ended ${Math.round(thirdEnded - lastSound)} ms after its last sound`);
  });

  it('ends PICO-8 when the last view closes, and on dispose', async () => {
    fake({ FAKE_PLAYER: 'loop' });
    const { player, root, view, listener, play } = rig();
    const other = {};
    player.open(other, new Listener());
    play([sfx(3)]);
    const { folder, pid } = await started(root);
    await listener.told(playing(note0(3)));
    player.close(view);
    assert.deepEqual(listener.heard.at(-1), STOPPED);
    await until('PICO-8 to take the stop', () => seenIn(folder)?.at(-1)?.kind === 0 || undefined);
    assert.ok(alive(pid));
    player.close(other);
    await ended(pid, folder, 2000);

    const second = rig();
    second.play([sfx(3)]);
    const disposed = await started(second.root);
    second.player.dispose();
    await ended(disposed.pid, disposed.folder, 2000);
  });

  it('starts PICO-8 again at the next play after it exited, and says stopped to the view that played', async () => {
    fake({ FAKE_PLAYER: 'dies' });
    const { root, listener, play } = rig();
    play([sfx(3)]);
    const first = await started(root);
    await listener.stopped();
    assert.deepEqual(listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED]);
    await ended(first.pid, first.folder);

    fake({ FAKE_PLAYER: '' });
    const from = listener.heard.length;
    play([sfx(4)]);
    assert.deepEqual(listener.heard.slice(from), [STARTING]);
    const second = await started(root);
    assert.notEqual(second.folder, first.folder);
    assert.notEqual(second.pid, first.pid);
    await listener.stopped(from);
    assert.deepEqual(listener.heard.slice(from), [STARTING, playing(), playing(note0(4)), STOPPED]);
  });

  it('fails a start with no ready line in time, and one whose PICO-8 exits first', async () => {
    fake({ FAKE_PLAYER: 'never' });
    const never = rig({ startTimeoutMs: 200 });
    never.play([sfx(3)]);
    const { folder, pid } = await started(never.root);
    await never.listener.stopped();
    assert.deepEqual(never.listener.heard, [STARTING, { failed: { kind: 'startTimedOut' } }, STOPPED]);
    await ended(pid, folder);

    fake({ FAKE_PLAYER: 'diesEarly' });
    const early = rig();
    early.play([sfx(3)]);
    await early.listener.stopped();
    assert.deepEqual(early.listener.heard, [STARTING, { failed: { kind: 'exitedEarly' } }, STOPPED]);
    await until('the session folder to go', () => fs.readdirSync(early.root).length === 0 || undefined);

    fake({ FAKE_PLAYER: '' });
    const notProgram = rig();
    notProgram.player.play(notProgram.view, fixture('basic.p8'), memory, [sfx(3)]);
    await notProgram.listener.stopped();
    const [, failure] = notProgram.listener.heard as [PlayerState, { failed: PlayerFailure }];
    assert.equal(failure.failed.kind, 'notStarted');
    assert.ok(failure.failed.kind === 'notStarted' && failure.failed.error.length > 0);
    assert.deepEqual(notProgram.listener.heard, [STARTING, failure, STOPPED]);
    await until('the session folder to go', () => fs.readdirSync(notProgram.root).length === 0 || undefined);

    const throwing = rig({ launcher: () => { throw new Error('the launcher broke'); } });
    throwing.play([sfx(3)]);
    await throwing.listener.stopped();
    assert.deepEqual(throwing.listener.heard, [STARTING, { failed: { kind: 'notStarted', error: 'the launcher broke' } }, STOPPED]);
    await until('the session folder to go', () => fs.readdirSync(throwing.root).length === 0 || undefined);
  });

  it('refuses on Windows a temporary folder whose path has characters outside ASCII, before PICO-8 starts', async () => {
    const root = path.join(newRoot(), '试听');
    fs.mkdirSync(root);
    let launches = 0;
    const launcher: Launcher = (spec, events) => { launches++; return directLauncher(spec, events); };
    const windows = rig({ tempRoot: root, platform: 'win32', launcher });
    windows.play([sfx(3)]);
    await windows.listener.stopped();
    const [, failure] = windows.listener.heard as [PlayerState, { failed: PlayerFailure }];
    assert.ok(failure.failed.kind === 'tempPath', JSON.stringify(failure));
    assert.equal(path.dirname(failure.failed.path), root);
    assert.match(path.basename(failure.failed.path), /^pico-8-toolbox-player-/);
    assert.deepEqual(windows.listener.heard, [STARTING, failure, STOPPED]);
    assert.equal(launches, 0);
    assert.deepEqual(fs.readdirSync(root, { recursive: true }).filter(name => String(name).endsWith('ran.json')), []);
    await until('the session folder to go', () => fs.readdirSync(root).length === 0 || undefined);

    const linux = rig({ tempRoot: root, platform: 'linux' });
    linux.play([sfx(3)]);
    await started(root);
    await linux.listener.stopped();
    assert.deepEqual(linux.listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED]);
  });
});
