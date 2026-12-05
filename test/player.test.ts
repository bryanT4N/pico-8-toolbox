import * as assert from 'assert';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { MEMORY_SIZE, MUSIC, sfxBase } from '../src/cart/memory';
import { readP8 } from '../src/cart/p8';
import { directLauncher, Launcher, Player, PlayerFailure, PlayerOptions, PlayerState, PlayListener } from '../src/pico8/player';
import { PLAYER_CART } from '../src/pico8/playerCart';
import type { PlayItem } from '../src/sound/playable';
import { alive, delay, designCart, fixture, repoFile, until } from './helpers';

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
  // What the view's own code does on each tell, once the tell is recorded.
  react: ((heard: Heard) => void) | undefined;
  state(state: PlayerState): void { this.hear(state); }
  failed(failed: PlayerFailure): void { this.hear({ failed }); }
  private hear(heard: Heard): void {
    this.heard.push(heard);
    this.times.push(performance.now());
    this.react?.(heard);
  }
  // The time at which the view was told stopped, at or after the entry `from`.
  async stopped(from = 0): Promise<number> {
    const at = await until('the view to be told stopped', () => {
      const i = this.heard.findIndex((heard, k) => k >= from && isState(heard, 'stopped'));
      return i < 0 ? undefined : i;
    });
    return this.times[at];
  }
  async told(state: PlayerState, from = 0): Promise<void> {
    await until(`the view to be told ${JSON.stringify(state)}`,
      () => this.heard.slice(from).some(heard => JSON.stringify(heard) === JSON.stringify(state)) || undefined);
  }
}

function readJson(file: string): any {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch {
    return undefined;
  }
}

// Every path under root, or undefined when the player removed a folder during the walk.
function walk(root: string): string[] | undefined {
  try {
    return fs.readdirSync(root, { recursive: true }).map(String);
  } catch {
    return undefined;
  }
}

const cartsOf = (folder: string) => path.join(folder, 'home', 'carts');
const seenIn = (folder: string): { seq: number; kind: number; items: number[] }[] | undefined => readJson(path.join(cartsOf(folder), 'seen.json'));
const renameError = (code: string) => Object.assign(new Error(`${code}: rename failed`), { code });

// The number, the kind and the items of the request in a file the player wrote (Call 1).
function requestIn(file: string): { seq: number; kind: number; items: number[] } {
  const read = readP8(fs.readFileSync(file, 'latin1'));
  if (read.kind !== 'cart') throw new Error(`${file} does not hold a cart.`);
  const head = read.cart.memory;
  return { seq: head[0], kind: head[1], items: Array.from(head.subarray(3, 3 + head[2])) };
}

// The launcher of the player, which also keeps every line the fake prints.
const recording = (lines: string[]): Launcher => (spec, events) =>
  directLauncher(spec, { ...events, line: text => { lines.push(text); events.line(text); } });

// A launcher that starts the fake as the player's own does, and that show() makes end it and tell windowShown in
// place of its exit, as the hidden desktop's launcher does where the helper ended a program with a window on the
// user's desktop.
function windowing() {
  const rig = {
    show: () => {},
    launcher: ((spec, events) => {
      let shown = false;
      const launch = directLauncher(spec, { ...events, exit: () => { if (shown) events.windowShown(); else events.exit(); } });
      rig.show = () => { shown = true; launch.kill(); };
      return launch;
    }) as Launcher,
  };
  return rig;
}

// A launcher that counts its calls.
function counting() {
  const launches = { count: 0, launcher: ((spec, events) => { launches.count++; return directLauncher(spec, events); }) as Launcher };
  return launches;
}

// A rename that records each call with the request it renames, fails the calls the test picks, and can wait for a
// condition before or after it renames.
function renamer() {
  type Request = ReturnType<typeof requestIn>;
  const calls: { from: string; to: string; at: number; request: Request }[] = [];
  const rig = {
    calls,
    fail: undefined as ((call: number) => string | undefined) | undefined,
    before: undefined as (() => Promise<unknown>) | undefined,
    after: undefined as ((request: Request) => Promise<unknown>) | undefined,
    rename: async (from: string, to: string) => {
      const call = { from, to, at: performance.now(), request: requestIn(from) };
      calls.push(call);
      const code = rig.fail?.(calls.length);
      if (code !== undefined) throw renameError(code);
      await rig.before?.();
      await fs.promises.rename(from, to);
      await rig.after?.(call.request);
    },
  };
  return rig;
}

describe('the player', function () {
  this.timeout(10000);

  const everyPid = new Set<number>();
  let pids: Set<number>;
  let players: Player[];
  let roots: string[];
  const env = new Map<string, string | undefined>();

  beforeEach(() => { pids = new Set(); players = []; roots = []; });
  afterEach(async () => {
    let disposed = false;
    void Promise.all(players.map(player => player.dispose())).then(() => { disposed = true; });
    try {
      await until('every player to end its PICO-8 and remove its folder', () => disposed || undefined);
      assert.deepEqual([...pids].filter(alive), [], 'fakes running after dispose settled');
      for (const root of roots) {
        const left = (await until(`a walk of ${root}`, () => walk(root))).filter(name => path.basename(name).startsWith('pico-8-toolbox-player-'));
        assert.deepEqual(left, [], 'session folders left after dispose settled');
      }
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
    // No test makes a folder in the temporary folder of Windows itself.
    const player = new Player({ args: [FAKE], tempRoot: root, windowsTemp: path.join(root, 'no-windows-temp'), ...options });
    players.push(player);
    const view = {};
    const listener = new Listener();
    player.open(view, listener);
    const play = (items: PlayItem[], m = memory) => player.play(view, PICO8, m, items);
    return { player, root, view, listener, play };
  }

  // The session folder under root whose fake has written ran.json, if there is one. Its pid is kept for the checks
  // after the test and after the suite.
  function ranUnder(root: string): { folder: string; pid: number; ran: any } | undefined {
    for (const name of fs.readdirSync(root)) {
      const folder = path.join(root, name);
      const ran = readJson(path.join(cartsOf(folder), 'ran.json'));
      if (ran === undefined) continue;
      pids.add(ran.pid);
      everyPid.add(ran.pid);
      return { folder, pid: ran.pid as number, ran };
    }
    return undefined;
  }

  const started = (root: string) => until(`PICO-8 to start under ${root}`, () => ranUnder(root));

  // The time at which the process has ended and its folder is gone.
  const ended = (pid: number, folder: string) =>
    until(`process ${pid} to end and ${folder} to go`, () => !alive(pid) && !fs.existsSync(folder) ? performance.now() : undefined);

  const emptied = (root: string) => until(`the session folder under ${root} to go`, () => fs.readdirSync(root).length === 0 || undefined);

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

  it('answers every play at once, one that the same view makes again during the start included', async () => {
    const { root, listener, play } = rig();
    play([sfx(3)]);
    play([sfx(4)]);
    assert.deepEqual(listener.heard, [STARTING, STARTING]);
    await started(root);
    await listener.stopped();
    assert.deepEqual(listener.heard, [STARTING, STARTING, playing(), playing(note0(4)), STOPPED]);
    const from = listener.heard.length;
    play([sfx(5)]);
    assert.deepEqual(listener.heard.slice(from), [playing()]);
    await listener.stopped(from);
  });

  it('keeps the latest of the plays asked while PICO-8 starts', async () => {
    fake({ FAKE_READY_MS: '300' });
    const renames = renamer();
    const { root, listener, play } = rig({ rename: renames.rename });
    play([sfx(3)]);
    play([sfx(4)]);
    const { folder } = await started(root);
    play([sfx(5)]);
    await listener.stopped();
    assert.deepEqual(listener.heard, [STARTING, STARTING, STARTING, playing(), playing(note0(5)), STOPPED]);
    // The play of sfx 4 replaced that of sfx 3 while the folder was made, so only its request went before the start.
    assert.deepEqual(renames.calls.map(call => call.request.items), [[4], [5]]);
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
    renames.fail = call => call <= 2 ? 'EPERM' : undefined;
    play([sfx(3)]);
    const first = await started(root);
    await listener.stopped();
    assert.equal(renames.calls.length, 3);
    assert.deepEqual(listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED]);

    renames.calls.length = 0;
    renames.fail = () => 'EBUSY';
    let from = listener.heard.length;
    play([sfx(4)]);
    await listener.stopped(from);
    assert.equal(renames.calls.length, 50);
    const span = renames.calls[49].at - renames.calls[0].at;
    assert.ok(span >= 49 * 9, `50 tries took ${Math.round(span)} ms`);
    assert.deepEqual(listener.heard.slice(from), [playing(), { failed: { kind: 'notSent', error: 'EBUSY: rename failed' } }, STOPPED]);
    await ended(first.pid, first.folder);

    renames.fail = undefined;
    from = listener.heard.length;
    play([sfx(5)]);
    assert.deepEqual(listener.heard.slice(from), [STARTING]);
    const second = await started(root);
    assert.notEqual(second.folder, first.folder);
    await listener.stopped(from);
    assert.deepEqual(listener.heard.slice(from), [STARTING, playing(), playing(note0(5)), STOPPED]);

    renames.calls.length = 0;
    renames.fail = () => 'ENOENT';
    from = listener.heard.length;
    play([sfx(6)]);
    await listener.stopped(from);
    assert.equal(renames.calls.length, 1);
    assert.deepEqual(listener.heard.slice(from), [playing(), { failed: { kind: 'notSent', error: 'ENOENT: rename failed' } }, STOPPED]);
    await ended(second.pid, second.folder);

    const cold = renamer();
    cold.fail = () => 'EACCES';
    const launches = counting();
    const unstarted = rig({ rename: cold.rename, launcher: launches.launcher });
    unstarted.play([sfx(3)]);
    await unstarted.listener.stopped();
    assert.equal(cold.calls.length, 50);
    assert.deepEqual(unstarted.listener.heard, [STARTING, { failed: { kind: 'notSent', error: 'EACCES: rename failed' } }, STOPPED]);
    await emptied(unstarted.root);
    assert.equal(launches.count, 0);
  });

  it('ends PICO-8 when a stop cannot be written, and reports no failure', async () => {
    fake({ FAKE_PLAYER: 'loop' });
    const renames = renamer();
    const { player, root, view, listener, play } = rig({ rename: renames.rename });
    play([sfx(3)]);
    const { folder, pid } = await started(root);
    await listener.told(playing(note0(3)));
    renames.fail = () => 'EBUSY';
    const from = listener.heard.length;
    player.stop(view);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
    await until('the 50 refusals of the stop', () => renames.calls.length === 1 + 50 || undefined);
    await ended(pid, folder);
    assert.equal(renames.calls.length, 1 + 50);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
  });

  it('writes only the latest request when others arrive while one is being written', async () => {
    const lines: string[] = [];
    const renames = renamer();
    const { root, listener, play } = rig({ launcher: recording(lines), rename: renames.rename });
    play([sfx(1)]);
    const { folder } = await started(root);
    await listener.stopped();
    // From here a rename returns once PICO-8 has taken the request and printed its first frame, so the frame of A
    // reaches the player while C waits and has no number yet.
    renames.after = request => until(`PICO-8 to play request ${request.seq}`, () =>
      seenIn(folder)?.some(r => r.seq === request.seq) && lines.some(line => line.startsWith(`INFO: frame ${request.seq} `)) || undefined);
    const from = listener.heard.length;
    play([sfx(2)]);
    play([sfx(3)]);
    play([sfx(4)]);
    await listener.stopped(from);
    assert.deepEqual(renames.calls.map(call => [call.request.seq, call.request.items]), [[1, [1]], [2, [2]], [3, [4]]]);
    const seen = seenIn(folder)!;
    assert.deepEqual(seen.map(r => r.seq), [1, 2, 3]);
    assert.deepEqual([seen[1].items, seen[2].items], [[2], [4]]);
    assert.deepEqual(listener.heard.slice(from), [playing(), playing(), playing(), playing(note0(4)), STOPPED]);
  });

  it('ignores the frames and the end of an earlier request', async () => {
    fake({ FAKE_PLAYER: 'stale' });
    const lines: string[] = [];
    const { root, listener, play } = rig({ launcher: recording(lines) });
    play([sfx(3)]);
    await started(root);
    await listener.stopped();
    const from = listener.heard.length;
    play([sfx(4)]);
    await listener.told(playing(note0(4)), from);
    // The fake prints the late lines of the first request before the frame of the second on the same stream, so they
    // reached the player before the frame the view was told of.
    assert.equal(lines.filter(line => line === 'INFO: frame 1 3 -1 -1 -1 0 -1 -1 -1 -1').length, 2);
    assert.equal(lines.filter(line => line === 'INFO: end 1').length, 2);
    assert.deepEqual(listener.heard.slice(from), [playing(), playing(note0(4))]);
  });

  it('stops with a request that plays nothing, and says stopped at once', async () => {
    fake({ FAKE_PLAYER: 'loop' });
    const lines: string[] = [];
    const renames = renamer();
    const { player, root, view, listener, play } = rig({ launcher: recording(lines), rename: renames.rename });
    const other = {};
    player.open(other, new Listener());
    // Twelve items print their frames over 330 ms, and the stop lands only once the last has been printed, so frames
    // of the play still arrive after the stop.
    play(Array.from({ length: 12 }, (_, i) => sfx(3 + i)));
    const { folder } = await started(root);
    await listener.told(playing(note0(3)));
    const lastFrame = (line: string) => / 14 -1 -1 -1 0 /.test(line);
    renames.before = () => until('the frame of the last item', () => lines.some(lastFrame) || undefined);
    const linesBefore = lines.length;
    const from = listener.heard.length;
    player.stop(view);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
    await until('PICO-8 to take the stop', () => seenIn(folder)?.at(-1)?.kind === 0 || undefined);
    assert.ok(lines.slice(linesBefore).some(lastFrame), `lines after the stop: ${lines.slice(linesBefore)}`);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);

    // Writes run in order, so had a stop below written a request, the next play would be the second write.
    renames.before = undefined;
    const renamed = renames.calls.length;
    player.stop(other);
    player.stop(view);
    play([sfx(20)]);
    await listener.told(playing(note0(20)), from);
    assert.equal(renames.calls.length, renamed + 1);
    assert.deepEqual(listener.heard.slice(from), [STOPPED, playing(), playing(note0(20))]);
  });

  it('says stopped to the view that played when another view plays, and ignores its stop afterwards', async () => {
    fake({ FAKE_PLAYER: 'loop' });
    const renames = renamer();
    const { player, root, view, listener, play } = rig({ rename: renames.rename });
    const other = {};
    const otherListener = new Listener();
    player.open(other, otherListener);
    const playOther = (n: number) => player.play(other, PICO8, memory, [sfx(n)]);
    play([sfx(3)]);
    await started(root);
    await listener.told(playing(note0(3)));
    let from = listener.heard.length;
    playOther(4);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
    assert.deepEqual(otherListener.heard, [playing()]);
    await otherListener.told(playing(note0(4)));
    // Writes run in order, so had the stop written a request, the next play would be the second write.
    const renamed = renames.calls.length;
    player.stop(view);
    playOther(5);
    await otherListener.told(playing(note0(5)));
    assert.equal(renames.calls.length, renamed + 1);
    assert.deepEqual(listener.heard.slice(from), [STOPPED]);
    assert.deepEqual(otherListener.heard, [playing(), playing(note0(4)), playing(), playing(note0(5))]);

    // A view whose listener plays again when it is told stopped takes PICO-8 back, since it is told after the view
    // that took PICO-8 has been told playing.
    play([sfx(6)]);
    await listener.told(playing(note0(6)), from);
    listener.react = heard => {
      if (isState(heard, 'stopped')) { listener.react = undefined; play([sfx(8)]); }
    };
    from = listener.heard.length;
    let otherFrom = otherListener.heard.length;
    playOther(7);
    await listener.told(playing(note0(8)), from);
    assert.deepEqual(listener.heard.slice(from), [STOPPED, playing(), playing(note0(8))]);
    assert.deepEqual(otherListener.heard.slice(otherFrom), [playing(), STOPPED]);

    // A view made to play again by the listener of the view that takes PICO-8 from it is not told stopped afterwards.
    otherListener.react = heard => {
      if (isState(heard, 'playing')) { otherListener.react = undefined; play([sfx(10)]); }
    };
    from = listener.heard.length;
    otherFrom = otherListener.heard.length;
    playOther(9);
    await listener.told(playing(note0(10)), from);
    assert.deepEqual(listener.heard.slice(from), [playing(), playing(note0(10))]);
    assert.deepEqual(otherListener.heard.slice(otherFrom), [playing(), STOPPED]);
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
    looping.player.stop(looping.view);
    await ended(first.pid, first.folder);
    assert.equal(looping.listener.heard.filter(heard => isState(heard, 'stopped')).length, 1);

    fake({ FAKE_PLAYER: '' });
    const { root, listener, play } = rig({ idleMs: 500 });
    play([sfx(3)]);
    const second = await started(root);
    const firstSound = await listener.stopped();
    await delay(firstSound + 100 - performance.now());
    // The second sound lasts longer than the idle time, so an idle time still counted from the first would end PICO-8
    // while it plays.
    const from = listener.heard.length;
    play(Array.from({ length: 20 }, (_, i) => sfx(i)));
    assert.deepEqual(listener.heard.slice(from), [playing()]);
    const secondSound = await listener.stopped(from);
    assert.deepEqual(listener.heard.at(-2), playing(note0(19)));
    await delay(secondSound + 250 - performance.now());
    assert.ok(alive(second.pid));
    assert.deepEqual(fs.readdirSync(root), [path.basename(second.folder)]);
    await ended(second.pid, second.folder);
  });

  it('ends PICO-8 when the last view closes, and on dispose', async () => {
    fake({ FAKE_PLAYER: 'loop' });
    const { player, root, view, listener, play } = rig();
    const other = {};
    const otherListener = new Listener();
    player.open(other, otherListener);
    // Each view plays again when told stopped, which a view that closes must never be.
    listener.react = heard => { if (isState(heard, 'stopped')) play([sfx(5)]); };
    otherListener.react = heard => { if (isState(heard, 'stopped')) player.play(other, PICO8, memory, [sfx(6)]); };
    play([sfx(3)]);
    const { folder, pid } = await started(root);
    await listener.told(playing(note0(3)));
    const heard = listener.heard.length;
    player.close(view);
    assert.equal(listener.heard.length, heard);
    await until('PICO-8 to take the stop', () => seenIn(folder)?.at(-1)?.kind === 0 || undefined);
    assert.ok(alive(pid));
    player.play(other, PICO8, memory, [sfx(4)]);
    await otherListener.told(playing(note0(4)));
    const otherHeard = otherListener.heard.length;
    player.close(other);
    assert.equal(otherListener.heard.length, otherHeard);
    await ended(pid, folder);
    assert.deepEqual(fs.readdirSync(root), [], 'a session folder is there after the last close');
    assert.deepEqual([listener.heard.length, otherListener.heard.length], [heard, otherHeard]);

    // At dispose, neither a listener that throws when told stopped nor one that plays again can keep the promise from
    // being returned or start a PICO-8 that nothing would end.
    const reactions: ((playAgain: () => void) => void)[] = [
      () => { throw new Error('the view broke'); },
      playAgain => playAgain(),
    ];
    for (const reaction of reactions) {
      const disposed = rig();
      disposed.listener.react = heard => { if (isState(heard, 'stopped')) reaction(() => disposed.play([sfx(4)])); };
      disposed.play([sfx(3)]);
      const { folder: S, pid: p } = await started(disposed.root);
      await disposed.listener.told(playing(note0(3)));
      const before = disposed.listener.heard.length;
      let disposing: Promise<void> | undefined;
      assert.doesNotThrow(() => { disposing = disposed.player.dispose(); });
      await disposing;
      assert.ok(!alive(p), 'PICO-8 runs after dispose settled');
      assert.ok(!fs.existsSync(S), 'the session folder is there after dispose settled');
      assert.deepEqual(fs.readdirSync(disposed.root), [], 'another session folder is there after dispose settled');
      assert.equal(disposed.listener.heard.length, before);
      // With no PICO-8 left, a second dispose settles before any timer runs.
      assert.equal(await Promise.race([disposed.player.dispose().then(() => 'settled'), delay(0).then(() => 'waiting')]), 'settled');
    }
  });

  it('ends PICO-8 when the last view closes while it starts', async () => {
    const launches = counting();
    const renames = renamer();
    let letRename = () => {};
    renames.before = () => new Promise<void>(resolve => { letRename = resolve; });
    const writing = rig({ launcher: launches.launcher, rename: renames.rename });
    writing.play([sfx(3)]);
    await until('the rename of the first request', () => renames.calls.length === 1 || undefined);
    writing.player.close(writing.view);
    letRename();
    await emptied(writing.root);
    assert.equal(launches.count, 0);
    assert.deepEqual(writing.listener.heard, [STARTING]);

    fake({ FAKE_READY_MS: '300' });
    const launched = rig();
    launched.play([sfx(3)]);
    const { folder, pid } = await started(launched.root);
    launched.player.close(launched.view);
    await ended(pid, folder);
    assert.deepEqual(launched.listener.heard, [STARTING]);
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
    const playsAgain = async ({ root, listener, play }: ReturnType<typeof rig>) => {
      fake({ FAKE_PLAYER: '' });
      const from = listener.heard.length;
      play([sfx(4)]);
      assert.deepEqual(listener.heard.slice(from), [STARTING]);
      await started(root);
      await listener.stopped(from);
      assert.deepEqual(listener.heard.slice(from), [STARTING, playing(), playing(note0(4)), STOPPED]);
    };

    // The start timeout applies to the next play too, whose start it must leave room for on a busy machine.
    fake({ FAKE_PLAYER: 'never' });
    const never = rig({ startTimeoutMs: 1000 });
    never.play([sfx(3)]);
    let pid: number | undefined;
    await until('the start to time out', () => {
      pid ??= ranUnder(never.root)?.pid;
      return never.listener.heard.some(heard => isState(heard, 'stopped')) || undefined;
    });
    assert.deepEqual(never.listener.heard, [STARTING, { failed: { kind: 'startTimedOut' } }, STOPPED]);
    // The player removes the folder only after PICO-8 has exited. A fake killed before it wrote ran.json has no pid.
    await emptied(never.root);
    if (pid !== undefined) assert.ok(!alive(pid), `PICO-8 (${pid}) runs after its folder went`);
    await playsAgain(never);

    fake({ FAKE_PLAYER: 'diesEarly' });
    const early = rig();
    early.play([sfx(3)]);
    await early.listener.stopped();
    assert.deepEqual(early.listener.heard, [STARTING, { failed: { kind: 'exitedEarly' } }, STOPPED]);
    await emptied(early.root);
    await playsAgain(early);

    // This view plays again as soon as it hears why the start failed, so it is told starting then, and not stopped.
    fake({ FAKE_PLAYER: '' });
    const notProgram = rig();
    notProgram.listener.react = heard => {
      if ('failed' in heard) { notProgram.listener.react = undefined; notProgram.play([sfx(4)]); }
    };
    notProgram.player.play(notProgram.view, fixture('basic.p8'), memory, [sfx(3)]);
    const again = await started(notProgram.root);
    await notProgram.listener.stopped();
    const [, failure] = notProgram.listener.heard as [PlayerState, { failed: PlayerFailure }];
    assert.ok(failure.failed.kind === 'notStarted' && failure.failed.error.length > 0, JSON.stringify(failure));
    assert.deepEqual(notProgram.listener.heard, [STARTING, failure, STARTING, playing(), playing(note0(4)), STOPPED]);
    await until('the folder of the failed start to go', () => fs.readdirSync(notProgram.root).length === 1 || undefined);
    assert.deepEqual(fs.readdirSync(notProgram.root), [path.basename(again.folder)]);

    // A listener that throws when told stopped leaves neither the folder nor an unhandled rejection behind.
    const unhandled: unknown[] = [];
    const keep = (reason: unknown) => { unhandled.push(reason); };
    process.on('unhandledRejection', keep);
    try {
      const throwing = rig({ launcher: () => { throw new Error('the launcher broke'); } });
      throwing.listener.react = heard => { if (isState(heard, 'stopped')) throw new Error('the view broke'); };
      throwing.play([sfx(3)]);
      await throwing.listener.stopped();
      assert.deepEqual(throwing.listener.heard, [STARTING, { failed: { kind: 'notStarted', error: 'the launcher broke' } }, STOPPED]);
      await emptied(throwing.root);
      assert.deepEqual(unhandled, []);
    } finally {
      process.off('unhandledRejection', keep);
    }
  });

  it('fails the play with windowShown where the window of PICO-8 opened on the desktop, while it starts and once it is ready', async () => {
    fake({ FAKE_PLAYER: 'never' });
    const atStart = windowing();
    const starting = rig({ launcher: atStart.launcher });
    starting.play([sfx(3)]);
    const first = await started(starting.root);
    atStart.show();
    await starting.listener.stopped();
    assert.deepEqual(starting.listener.heard, [STARTING, { failed: { kind: 'windowShown' } }, STOPPED]);
    await ended(first.pid, first.folder);

    fake({ FAKE_PLAYER: 'loop' });
    const once = windowing();
    const ready = rig({ launcher: once.launcher });
    ready.play([sfx(3)]);
    const second = await started(ready.root);
    await ready.listener.told(playing(note0(3)));
    once.show();
    await ready.listener.stopped();
    assert.deepEqual(ready.listener.heard, [STARTING, playing(), playing(note0(3)), { failed: { kind: 'windowShown' } }, STOPPED]);
    await ended(second.pid, second.folder);
  });

  // Node's timers do not fire early, but the clocks of the test and of the timer can differ by a millisecond.
  const atLeast = (ms: number, wanted: number) => assert.ok(ms >= wanted - 5, `${Math.round(ms)} ms, not ${wanted}`);

  it('ends PICO-8 where no line of a play comes within the time after its request is written on a ready PICO-8, and starts it again at the next play', async () => {
    fake({ FAKE_PLAYER: 'silent' });
    const renames = renamer();
    let renamedAt = 0;
    renames.after = async () => { renamedAt = performance.now(); };
    const { player, root, view, listener, play } = rig({ answerTimeoutMs: 500, rename: renames.rename });
    play([sfx(3)]);
    const first = await started(root);
    await listener.told(playing());
    // A stop clears the wait of the play it stops, and PICO-8 runs on.
    player.stop(view);
    await delay(800);
    assert.deepEqual(listener.heard, [STARTING, playing(), STOPPED]);
    assert.ok(alive(first.pid));
    const from = listener.heard.length;
    play([sfx(4)]);
    const stoppedAt = await listener.stopped(from);
    assert.deepEqual(listener.heard.slice(from), [playing(), { failed: { kind: 'notAnswering' } }, STOPPED]);
    assert.deepEqual(renames.calls.map(call => call.request.seq), [1, 2, 3]);
    atLeast(stoppedAt - renamedAt, 500);
    await ended(first.pid, first.folder);

    fake({ FAKE_PLAYER: '' });
    const again = listener.heard.length;
    play([sfx(5)]);
    const second = await started(root);
    assert.notEqual(second.pid, first.pid);
    await listener.stopped(again);
    assert.deepEqual(listener.heard.slice(again), [STARTING, playing(), playing(note0(5)), STOPPED]);
  });

  it('waits from ready for the first play, whose request is written before PICO-8 starts, and takes a line that comes just in time', async () => {
    fake({ FAKE_PLAYER: 'silent' });
    const silent = rig({ answerTimeoutMs: 500 });
    silent.play([sfx(3)]);
    await started(silent.root);
    await silent.listener.told(playing());
    const stoppedAt = await silent.listener.stopped();
    assert.deepEqual(silent.listener.heard, [STARTING, playing(), { failed: { kind: 'notAnswering' } }, STOPPED]);
    atLeast(stoppedAt - silent.listener.times[1], 500);

    // The fake prints the first line of each request 800 ms after it takes the request.
    fake({ FAKE_PLAYER: '', FAKE_ANSWER_MS: '800' });
    const late = rig({ answerTimeoutMs: 1000 });
    late.play([sfx(3)]);
    await started(late.root);
    await late.listener.stopped();
    assert.deepEqual(late.listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED]);
    const from = late.listener.heard.length;
    late.play([sfx(4)]);
    await late.listener.stopped(from);
    assert.deepEqual(late.listener.heard.slice(from), [playing(), playing(note0(4)), STOPPED]);
  });

  it('clears the wait of a play that a newer play takes the place of', async () => {
    fake({ FAKE_PLAYER: 'silent' });
    const renames = renamer();
    const { root, listener, play } = rig({ answerTimeoutMs: 500, rename: renames.rename });
    play([sfx(3)]);
    await started(root);
    await listener.told(playing());
    // The write of the newer play is held past the end of the first play's wait.
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    renames.before = () => held;
    const from = listener.heard.length;
    play([sfx(4)]);
    await delay(800);
    assert.deepEqual(listener.heard.slice(from), [playing()]);
    const releasedAt = performance.now();
    release();
    const stoppedAt = await listener.stopped(from);
    assert.deepEqual(listener.heard.slice(from), [playing(), { failed: { kind: 'notAnswering' } }, STOPPED]);
    atLeast(stoppedAt - releasedAt, 500);
  });

  // A folder whose path has characters outside ASCII, as a temporary folder under a user name in Chinese has.
  function chineseRoot(): string {
    const root = path.join(newRoot(), '试听');
    fs.mkdirSync(root);
    return root;
  }

  it('makes its folder on Windows in the temporary folder of Windows where the path of the temporary folder has characters outside ASCII, and removes it at the end of the session', async () => {
    const root = chineseRoot();
    const windowsTemp = newRoot();
    const { player, view, listener, play } = rig({ tempRoot: root, platform: 'win32', windowsTemp });
    play([sfx(3)]);
    const { folder, pid, ran } = await started(windowsTemp);
    assert.equal(ran.args[ran.args.indexOf('-home') + 1], path.join(folder, 'home'));
    await listener.stopped();
    assert.deepEqual(listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED]);
    assert.deepEqual(fs.readdirSync(root), []);
    player.close(view);
    await ended(pid, folder);
    assert.deepEqual([fs.readdirSync(windowsTemp), fs.readdirSync(root)], [[], []]);
  });

  it('fails with the temporary folder as its path, before PICO-8 starts, where the temporary folder of Windows cannot be used either', async () => {
    const root = chineseRoot();
    const unusable = { 'one whose path has characters outside ASCII': chineseRoot(), 'one that does not exist': path.join(newRoot(), 'missing') };
    for (const [which, windowsTemp] of Object.entries(unusable)) {
      const launches = counting();
      const { listener, play } = rig({ tempRoot: root, platform: 'win32', windowsTemp, launcher: launches.launcher });
      play([sfx(3)]);
      await listener.stopped();
      assert.deepEqual(listener.heard, [STARTING, { failed: { kind: 'tempPath', path: root } }, STOPPED], which);
      assert.equal(launches.count, 0, which);
      assert.deepEqual([fs.readdirSync(root), fs.existsSync(windowsTemp) ? fs.readdirSync(windowsTemp) : []], [[], []], which);
    }
  });

  it('uses a temporary folder whose path is ASCII as before on Windows, and the temporary folder on other platforms whatever its path', async () => {
    const windowsTemp = newRoot();
    const windows = rig({ platform: 'win32', windowsTemp });
    windows.play([sfx(3)]);
    await started(windows.root);
    await windows.listener.stopped();
    assert.deepEqual(windows.listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED]);

    for (const platform of ['linux', 'darwin'] as const) {
      const other = rig({ tempRoot: chineseRoot(), platform, windowsTemp });
      other.play([sfx(3)]);
      await started(other.root);
      await other.listener.stopped();
      assert.deepEqual(other.listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED], platform);
    }
    assert.deepEqual(fs.readdirSync(windowsTemp), []);
  });

  it('starts PICO-8 directly where it cannot be started on the hidden desktop, unless the player is told not to', async () => {
    // What the hidden desktop's launcher tells where Add-Type is refused: it starts nothing.
    const noDesktop: Launcher = (_spec, events) => {
      process.nextTick(() => events.unavailable('add-type'));
      return { kill: () => undefined };
    };
    // What each player's onVisible was told, by the name of the case.
    const told: Record<string, string[]> = { visible: [], hiddenOnly: [], linux: [], win32: [], direct: [] };
    const onVisible = (name: string) => (reason: string) => { told[name].push(reason); };
    const visible = rig({ launcher: noDesktop, onVisible: onVisible('visible') });
    visible.play([sfx(3)]);
    await started(visible.root);
    await visible.listener.stopped();
    assert.deepEqual(visible.listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED]);

    const hiddenOnly = rig({ launcher: noDesktop, allowVisible: false, onVisible: onVisible('hiddenOnly') });
    // The folder is still there when the view hears why, since it goes only after the work has stopped.
    let ranWhenFailed: string[] | undefined;
    hiddenOnly.listener.react = heard => {
      if ('failed' in heard) ranWhenFailed = walk(hiddenOnly.root)?.filter(name => path.basename(name) === 'ran.json');
    };
    hiddenOnly.play([sfx(3)]);
    await hiddenOnly.listener.stopped();
    assert.deepEqual(hiddenOnly.listener.heard, [STARTING, { failed: { kind: 'notStarted', error: 'add-type' } }, STOPPED]);
    assert.deepEqual(ranWhenFailed, []);
    await emptied(hiddenOnly.root);

    // A helper that does not exist would fail, and with allowVisible false nothing would start in its place.
    const linux = rig({ platform: 'linux', allowVisible: false, helper: repoFile('media', 'no-such-helper.ps1'), onVisible: onVisible('linux') });
    linux.play([sfx(3)]);
    await started(linux.root);
    await linux.listener.stopped();
    assert.deepEqual(linux.listener.heard, [STARTING, playing(), playing(note0(3)), STOPPED]);

    // On Windows the same options take the hidden desktop's launcher, whose helper cannot run, so nothing starts.
    const win32 = rig({ platform: 'win32', allowVisible: false, helper: repoFile('media', 'no-such-helper.ps1'), onVisible: onVisible('win32') });
    let ranWhenFailedOnWin32: string[] | undefined;
    win32.listener.react = heard => {
      if ('failed' in heard) ranWhenFailedOnWin32 = walk(win32.root)?.filter(name => path.basename(name) === 'ran.json');
    };
    win32.play([sfx(3)]);
    await win32.listener.stopped();
    const failure = win32.listener.heard.find(heard => 'failed' in heard) as { failed: PlayerFailure } | undefined;
    assert.equal(failure?.failed.kind, 'notStarted', JSON.stringify(win32.listener.heard));
    assert.deepEqual(ranWhenFailedOnWin32, []);
    await emptied(win32.root);

    // A player that may start PICO-8 directly but never tries the hidden desktop has no fallback to tell.
    const direct = rig({ platform: 'linux', helper: repoFile('media', 'no-such-helper.ps1'), onVisible: onVisible('direct') });
    direct.play([sfx(3)]);
    await started(direct.root);
    await direct.listener.stopped();
    // Only the fallback to the direct start is told, once, with the reason the launcher gave.
    assert.deepEqual(told, { visible: ['add-type'], hiddenOnly: [], linux: [], win32: [], direct: [] });
  });
});
