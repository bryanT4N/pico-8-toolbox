import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { blankMemory } from '../cart/memory';
import type { PlayItem } from '../sound/playable';
import { hiddenLauncher } from './hiddenDesktop';
import { pico8CanOpen } from './locate';
import { PLAYER_CART } from './playerCart';
import { LineSplitter, nextSeq, parseLine, REQUEST_FILE, requestCart } from './playerProtocol';

export interface LaunchSpec { program: string; args: string[]; cwd: string }
export interface LaunchEvents {
  line(text: string): void;
  exit(): void;                       // the program ended after it started
  windowShown(): void;                // the program was ended because it had a window on the user's desktop; told in place of exit
  failed(error: string): void;        // the program could not be started
  unavailable(reason: string): void;  // the program could not be started on a hidden desktop; nothing was started
}
// A launcher tells its events only after it has returned, so that the player holds the launch when it hears of it.
export type Launcher = (spec: LaunchSpec, events: LaunchEvents) => { kill(): void };

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

// The player cart writes its lines to stdout (m3 §10). The error output is read too, so that its pipe never fills;
// what comes there is no line of the player. An SDL program such as PICO-8 takes SIGTERM as a quit request, which a
// hung one never reads. windowsHide hides the console window that Windows would otherwise create for the program
// (Node's documentation of child_process.spawn), but not PICO-8's own window, which stays visible on its desktop
// (m3 §10).
export const directLauncher: Launcher = (spec, events) => {
  let child: ChildProcessWithoutNullStreams;
  try {
    child = spawn(spec.program, spec.args, { cwd: spec.cwd, windowsHide: true });
  } catch (error) {
    // On Windows, spawn throws instead of emitting error for a file that is not a program. The event still comes
    // later, as for any other program, so the player always holds the launch when it hears of it.
    process.nextTick(() => events.failed(messageOf(error)));
    return { kill: () => undefined };
  }
  for (const stream of [child.stdout, child.stderr]) {
    const splitter = new LineSplitter();
    stream.setEncoding('utf8');
    stream.on('data', (chunk: string) => { for (const line of splitter.push(chunk)) events.line(line); });
  }
  // A program that cannot start emits error and then close; one that started emits error only when a kill fails.
  // close comes after both streams have ended, so every line is passed on before exit.
  let over = false;
  child.on('error', error => {
    if (child.pid === undefined && !over) { over = true; events.failed(error.message); }
  });
  child.on('close', () => {
    if (!over) { over = true; events.exit(); }
  });
  return { kill: () => { child.kill('SIGKILL'); } };
};

export type PlayerState = { state: 'stopped' } | { state: 'starting' }
  | { state: 'playing'; channels: { sfx: number; note: number }[]; pattern: number | null };
export type PlayerFailure =
  | { kind: 'notStarted'; error: string } | { kind: 'startTimedOut' } | { kind: 'exitedEarly' }
  | { kind: 'notSent'; error: string } | { kind: 'tempPath'; path: string } | { kind: 'notAnswering' }
  | { kind: 'windowShown' };
export interface PlayListener { state(state: PlayerState): void; failed(failure: PlayerFailure): void }   // failed, then stopped, unless the listener plays again on hearing the failure
export interface PlayerOptions {
  args?: readonly string[];           // before PICO-8's own: the fake's script in tests, -volume 0 in probes
  helper?: string;                    // media/hidden-desktop.ps1; used on win32
  allowVisible?: boolean;             // default true (Call 6)
  onVisible?: (reason: string) => void;   // why PICO-8 could not be started on a hidden desktop, told just before it is started directly instead
  launcher?: Launcher;                // instead of the platform's
  tempRoot?: string; platform?: NodeJS.Platform;
  windowsTemp?: string;               // the temporary folder of Windows, %SystemRoot%\Temp, used on win32 where tempRoot's path is not ASCII
  idleMs?: number; startTimeoutMs?: number; answerTimeoutMs?: number;   // 600000, 30000 and 5000
  rename?: (from: string, to: string) => Promise<void>;
}

const IDLE_MS = 10 * 60 * 1000;
const START_TIMEOUT_MS = 30 * 1000;
const ANSWER_TIMEOUT_MS = 5 * 1000;
const RENAME_TRIES = 50;
const RENAME_GAP_MS = 10;
// The errors with which Windows refuses a rename over a file that is open (Call 3).
const REFUSALS = new Set(['EPERM', 'EBUSY', 'EACCES']);
const STOPPED: PlayerState = { state: 'stopped' };
const playingNothingYet = (): PlayerState => ({ state: 'playing', channels: [], pattern: null });
// A request that plays nothing still holds sound rows, which the player loads and never plays.
const SILENCE = blankMemory();

const delay = (ms: number) => new Promise<void>(resolve => setTimeout(resolve, ms));
const cartsOf = (folder: string) => path.join(folder, 'home', 'carts');
const isRefusal = (error: unknown) => REFUSALS.has((error as NodeJS.ErrnoException | null | undefined)?.code ?? '');

// One press of Play. Its number is given when the write of its request begins (Call 2), and only the lines with
// that number speak for it. written: the write of its request has finished; answered: a line with its number has come.
interface Play { readonly view: object; seq: number | undefined; written: boolean; answered: boolean }
interface Request { readonly play: Play | undefined; readonly items: readonly PlayItem[]; readonly memory: Uint8Array }

// One PICO-8 with its session folder. Its work, the making of the folder and then the writes, runs one step at a time
// and stops once the player's state no longer holds the session, which is how a session ends.
interface Session {
  readonly program: string;
  folder: string | undefined;
  launch: { kill(): void } | undefined;
  readonly exited: Promise<void>;
  readonly markExited: () => void;
  readonly startTimer: NodeJS.Timeout;
  answerTimer: NodeJS.Timeout | undefined;   // the wait for the first line of the play that runs
  work: Promise<void>;
  working: boolean;               // the work runs, and takes a new request itself
  waiting: Request | undefined;   // the latest request whose write has not begun
}

// The view that starts or plays belongs to a running session, so there is none without a PICO-8.
type State =
  | { phase: 'none' }
  | { phase: 'starting' | 'ready'; session: Session; play: Play | undefined };

// One PICO-8 for the window, which plays for one view at a time (Calls 15 and 16).
export class Player {
  private readonly views = new Map<object, PlayListener>();
  private state: State = { phase: 'none' };
  private seq = 0;
  private idleTimer: NodeJS.Timeout | undefined;
  private disposed = false;
  private readonly removals = new Set<Promise<void>>();   // one for each ended session, until it is done

  constructor(private readonly options: PlayerOptions = {}) {}

  open(view: object, listener: PlayListener): void {
    if (!this.disposed) this.views.set(view, listener);
  }

  // The view goes before its play stops, so that its listener hears nothing more and cannot play again for a view that
  // is gone, which after the last close would start a PICO-8 that nothing ends.
  close(view: object): void {          // stops what the view plays, which hears nothing more; the last close ends PICO-8
    if (!this.views.delete(view)) return;
    if (this.views.size === 0) this.end();
    else this.stop(view);
  }

  play(view: object, pico8: string, memory: Uint8Array, items: readonly PlayItem[]): void {   // answered at once, every time: starting while PICO-8 starts, playing otherwise
    if (!this.views.has(view)) return;
    const play: Play = { view, seq: undefined, written: false, answered: false };
    const request: Request = { play, items, memory };
    const s = this.state;
    if (s.phase === 'none') {
      const session = this.newSession(pico8, request);
      this.state = { phase: 'starting', session, play };
      this.syncIdle();
      session.work = this.start(session);
      this.say(view, { state: 'starting' });
      return;
    }
    const before = s.play;
    s.play = play;
    clearTimeout(s.session.answerTimer);
    this.syncIdle();
    this.send(s.session, request);
    // Every play is answered, one that the same view makes again during the start included: a state carries no
    // target, so only the answer lets the view's owner tell it the target that now starts (Call 10). A ready PICO-8
    // answers within a frame, so a spinner would only flicker. The view that takes over is told first and the view
    // that played last, so that a listener of the view that played can play again on hearing stopped and keep PICO-8.
    this.say(view, s.phase === 'ready' ? playingNothingYet() : { state: 'starting' });
    if (before !== undefined && before.view !== view) this.sayStopped(before.view);
  }

  // PICO-8 stops what plays within a frame of a request that plays nothing (m3 §9.3), so the view is told at once.
  stop(view: object): void {           // nothing unless the view starts or plays
    const s = this.state;
    if (s.phase === 'none' || s.play?.view !== view) return;
    s.play = undefined;
    clearTimeout(s.session.answerTimer);
    this.syncIdle();
    this.send(s.session, { play: undefined, items: [], memory: SILENCE });
    this.say(view, STOPPED);
  }

  // The extension's deactivate returns this promise: VS Code waits for it but not for disposables, and the folder can
  // go only after PICO-8 has exited, so it would otherwise stay behind at every quit (Call 16). The views go first, so
  // that no listener can throw out of dispose or play again and start a PICO-8 that nothing would end.
  dispose(): Promise<void> {   // no view hears anything more; settles when PICO-8 has exited and its folder is removed
    this.disposed = true;
    this.views.clear();
    this.end();
    return Promise.all(this.removals).then(() => undefined);
  }

  private say(view: object, state: PlayerState): void {
    this.views.get(view)?.state(state);
  }

  // A listener told something earlier in the same change can have made this view start or play again, and then the
  // view has been told so, and stopped would no longer be true.
  private sayStopped(view: object): void {
    if (this.state.phase === 'none' || this.state.play?.view !== view) this.say(view, STOPPED);
  }

  private newSession(program: string, first: Request): Session {
    let markExited = () => {};
    const exited = new Promise<void>(resolve => { markExited = resolve; });
    const session: Session = {
      program, folder: undefined, launch: undefined, exited, markExited,
      startTimer: setTimeout(() => { if (this.isCurrent(session)) this.end({ kind: 'startTimedOut' }); },
        this.options.startTimeoutMs ?? START_TIMEOUT_MS).unref(),
      answerTimer: undefined, work: Promise.resolve(), working: true, waiting: first,
    };
    return session;
  }

  private isCurrent(session: Session): boolean {
    return this.state.phase !== 'none' && this.state.session === session;
  }

  // Every session ends here. The state is none, PICO-8 killed and the removal under way before any listener hears, so
  // a listener that plays again starts a new PICO-8, and one that throws can keep neither the old one nor its folder.
  // The view that started or played, if it is still open, hears why if PICO-8 failed and then stopped, unless its
  // listener played again on hearing why.
  private end(failure?: PlayerFailure): void {
    const s = this.state;
    if (s.phase === 'none') return;
    this.state = { phase: 'none' };
    this.syncIdle();
    const { session, play } = s;
    clearTimeout(session.startTimer);
    clearTimeout(session.answerTimer);
    session.launch?.kill();
    const removal = this.remove(session);
    this.removals.add(removal);
    void removal.then(() => this.removals.delete(removal));
    if (play === undefined) return;
    if (failure !== undefined) this.views.get(play.view)?.failed(failure);
    this.sayStopped(play.view);
  }

  // The work may still be writing into the folder, and Windows keeps the working folder of a running program, so the
  // folder goes once the work has stopped, even when a listener threw in it, and PICO-8 has exited. A file that a
  // scanner holds for a moment may refuse removal at first (as export.ts removes its folder). This never rejects, so
  // that dispose can wait for it.
  private async remove(session: Session): Promise<void> {
    await session.work.catch(() => undefined);
    if (session.launch !== undefined) await session.exited;
    if (session.folder !== undefined) await fs.promises.rm(session.folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
  }

  // The idle time counts only while no view starts or plays, so a song left looping is never cut off (Call 16).
  private syncIdle(): void {
    const idle = this.state.phase !== 'none' && this.state.play === undefined;
    if (!idle) {
      clearTimeout(this.idleTimer);
      this.idleTimer = undefined;
    } else if (this.idleTimer === undefined) {
      this.idleTimer = setTimeout(() => { this.idleTimer = undefined; this.end(); }, this.options.idleMs ?? IDLE_MS).unref();
    }
  }

  private async start(session: Session): Promise<void> {
    if (await this.makeFolder(session)) await this.writeRequests(session);
  }

  // PICO-8 gets a home and a desktop folder of its own and never touches the user's (Call 6).
  private async makeFolder(session: Session): Promise<boolean> {
    const tempRoot = this.options.tempRoot ?? os.tmpdir();
    try {
      const folder = session.folder = await this.newFolder(tempRoot);
      if (!this.isCurrent(session)) return false;
      if (folder === undefined) {
        this.end({ kind: 'tempPath', path: tempRoot });
        return false;
      }
      await fs.promises.mkdir(cartsOf(folder), { recursive: true });
      await fs.promises.mkdir(path.join(folder, 'desk'));
      await fs.promises.writeFile(path.join(cartsOf(folder), 'player.p8'), PLAYER_CART);
      return this.isCurrent(session);
    } catch (error) {
      if (this.isCurrent(session)) this.end({ kind: 'notStarted', error: messageOf(error) });
      return false;
    }
  }

  // PICO-8 0.2.7 on Windows reads each character outside ASCII in its arguments as ?, and a misread -home could send it
  // to the user's own home (Call 6). Where the path of the temporary folder has such characters, as under a user name
  // written in them, the folder is made in the temporary folder of Windows instead. Where that cannot be done either,
  // this gives undefined, and the play fails with the user's temporary folder, which the user can change.
  private async newFolder(tempRoot: string): Promise<string | undefined> {
    const platform = this.options.platform ?? process.platform;
    const make = (root: string) => fs.promises.mkdtemp(path.join(root, 'pico-8-toolbox-player-'));
    if (pico8CanOpen(tempRoot, platform)) return make(tempRoot);
    const windowsTemp = this.options.windowsTemp ?? path.join(process.env.SystemRoot ?? 'C:\\Windows', 'Temp');
    return pico8CanOpen(windowsTemp, platform) ? make(windowsTemp).catch(() => undefined) : undefined;
  }

  private send(session: Session, request: Request): void {
    session.waiting = request;
    if (session.working) return;
    session.working = true;
    session.work = this.writeRequests(session);
  }

  // One write runs at a time and takes the latest request when it begins, so a request replaced while the folder was
  // made or another write ran is never written. The first request is in place before PICO-8 starts. A request that
  // cannot be written ends PICO-8, so that no earlier sound plays on behind a view that says stopped. The play that
  // runs then fails as not sent, whether the request was its own or one it waited behind; with no play, as after a
  // stop, nothing fails, since ending PICO-8 does what a stop asks (Call 3).
  private async writeRequests(session: Session): Promise<void> {
    for (let request = session.waiting; request !== undefined && this.isCurrent(session); request = session.waiting) {
      session.waiting = undefined;
      this.seq = nextSeq(this.seq);
      if (request.play !== undefined) request.play.seq = this.seq;
      const error = await this.writeRequest(session, this.seq, request);
      if (!this.isCurrent(session)) return;
      if (error !== undefined) {
        this.end(this.state.phase !== 'none' && this.state.play !== undefined ? { kind: 'notSent', error } : undefined);
        return;
      }
      if (request.play !== undefined) {
        request.play.written = true;
        this.awaitAnswer(session, request.play);
      }
      if (session.launch === undefined) this.launch(session);
    }
    session.working = false;
  }

  // PICO-8 can read a file written in place half-written (m3 §9.3), so the request is renamed over it from a file
  // beside it. A refused rename is tried again every 10 ms, 50 times in all, and one that fails otherwise is not tried
  // again (Call 3).
  private async writeRequest(session: Session, seq: number, request: Request): Promise<string | undefined> {
    const target = path.join(cartsOf(session.folder!), REQUEST_FILE);
    const temp = target + '.tmp';
    try {
      await fs.promises.writeFile(temp, requestCart(seq, request.items, request.memory));
    } catch (error) {
      return messageOf(error);
    }
    const rename = this.options.rename ?? fs.promises.rename;
    for (let tries = 1; ; tries++) {
      if (!this.isCurrent(session)) return undefined;
      try {
        await rename(temp, target);
        return undefined;
      } catch (error) {
        if (!isRefusal(error) || tries === RENAME_TRIES) return messageOf(error);
      }
      await delay(RENAME_GAP_MS);
    }
  }

  // PICO-8 runs the player from its folder, as measured (m3 §9.3), at PICO-8's own volume (design 8). On Windows it
  // starts on a hidden desktop when the player has the helper (Call 6).
  private launch(session: Session): void {
    const folder = session.folder!;
    const args = [...this.options.args ?? [], '-home', path.join(folder, 'home'), '-desktop', path.join(folder, 'desk'),
      '-windowed', '1', '-width', '256', '-height', '256', '-run', path.join(cartsOf(folder), 'player.p8')];
    const { launcher, helper } = this.options;
    const hidden = (this.options.platform ?? process.platform) === 'win32' && helper !== undefined;
    this.launchWith(session, { program: session.program, args, cwd: cartsOf(folder) },
      launcher ?? (hidden ? hiddenLauncher(helper) : directLauncher));
  }

  private launchWith(session: Session, spec: LaunchSpec, launcher: Launcher): void {
    const notStarted = (error: string) => {
      session.markExited();
      if (this.isCurrent(session)) this.end({ kind: 'notStarted', error });
    };
    try {
      session.launch = launcher(spec, {
        line: text => this.heard(session, text),
        exit: () => {
          session.markExited();
          // PICO-8 does not exit by itself (m3 §8.1). Before ready it failed to start; after, its view stops, and the
          // next play starts another (Call 16).
          if (this.isCurrent(session)) this.end(this.state.phase === 'starting' ? { kind: 'exitedEarly' } : undefined);
        },
        // The helper ended PICO-8 because its window was on the user's desktop (Call 7). That is a failure of its own
        // at whatever phase it comes, so that the person who saw the window is told why it went.
        windowShown: () => {
          session.markExited();
          if (this.isCurrent(session)) this.end({ kind: 'windowShown' });
        },
        failed: notStarted,
        // A launcher that could not start the program on a hidden desktop started nothing, so the direct start that may
        // follow is the session's launch from then on, and the only one whose exit counts. Started that way, PICO-8 is
        // given the arguments of a small window of its own (Call 6, design 11.13). Started directly on Windows, its
        // window is visible (m3 §10); what it shows on macOS and Linux has not been observed. A player made with
        // allowVisible false never falls back to it.
        // The reason goes to onVisible just before that start, so that a person who sees a window can be told why.
        unavailable: reason => {
          if (this.isCurrent(session) && this.options.allowVisible !== false) {
            this.options.onVisible?.(reason);
            this.launchWith(session, spec, directLauncher);
          } else {
            notStarted(reason);
          }
        },
      });
    } catch (error) {
      notStarted(messageOf(error));
    }
  }

  // A ready PICO-8 prints the first line of a request within a few frames of its write: the player cart waits at most
  // 4 frames for quiet channels and prints a frame line on the frame after the call. A play that has no line within
  // 5 s of the later of its write and ready therefore has a PICO-8 that has stopped answering, as a hung one does, so
  // PICO-8 is ended with the play's failure, and the next play starts another. A stop, a newer play and the end of the
  // session clear the wait.
  private awaitAnswer(session: Session, play: Play): void {
    const s = this.state;
    if (s.phase !== 'ready' || s.session !== session || s.play !== play || !play.written || play.answered) return;
    clearTimeout(session.answerTimer);
    session.answerTimer = setTimeout(() => {
      if (this.isCurrent(session) && this.state.phase !== 'none' && this.state.play === play) this.end({ kind: 'notAnswering' });
    }, this.options.answerTimeoutMs ?? ANSWER_TIMEOUT_MS).unref();
  }

  private heard(session: Session, text: string): void {
    const s = this.state;
    const line = parseLine(text);
    if (s.phase === 'none' || s.session !== session || line === undefined) return;
    if (line.kind === 'ready') {
      if (s.phase !== 'starting') return;
      clearTimeout(session.startTimer);
      this.state = { phase: 'ready', session, play: s.play };
      if (s.play !== undefined) {
        this.awaitAnswer(session, s.play);
        this.say(s.play.view, playingNothingYet());
      }
      return;
    }
    // Only the lines of the request of the play that runs count (Call 2). A play has no number while its request
    // waits, so the lines of a request it replaced tell nothing even before its own write begins.
    if (s.play === undefined || s.play.seq !== line.seq) return;
    s.play.answered = true;
    clearTimeout(session.answerTimer);
    const { view } = s.play;
    if (line.kind === 'frame') {
      this.say(view, { state: 'playing', channels: line.channels, pattern: line.pattern });
      return;
    }
    s.play = undefined;
    this.syncIdle();
    this.say(view, STOPPED);
  }
}
