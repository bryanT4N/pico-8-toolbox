import { ChildProcessWithoutNullStreams, spawn } from 'child_process';
import * as path from 'path';
import type { LaunchEvents, LaunchSpec } from './player';
import { LineSplitter } from './playerProtocol';

// A launch on the hidden desktop, with what the helper has told of it: the program's pid and the desktop's name come
// with PLAYER started.
export interface HiddenLaunch {
  kill(): void;
  readonly helperPid: number | undefined;
  readonly programPid: number | undefined;
  readonly desktop: string | undefined;
}

// libuv looks for a program named without a folder in the working folder before PATH (search_path in its
// process.c), so PowerShell is named by its own path.
const POWERSHELL = path.join(process.env.SystemRoot ?? 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const KILL_AFTER_MS = 2000;

// What the launch knows of the helper. Before PLAYER started the helper has started nothing, so its end then means
// the program could not be started on a desktop of its own; after it, the end of the helper means the end of the
// program, which the helper ended itself where it printed PLAYER window. Once over, the launch tells nothing more.
type Phase = { kind: 'opening'; failure: string | undefined } | { kind: 'started'; window: boolean } | { kind: 'over' };

// Runs the program through media/hidden-desktop.ps1 (Call 7) and turns what the helper prints into the events of a
// launch: the program's lines, its exit, windowShown in place of the exit where the helper ended it for a window on the
// user's desktop, or unavailable where the helper could not start it.
export function hiddenLauncher(helper: string): (spec: LaunchSpec, events: LaunchEvents) => HiddenLaunch {
  return (spec, events) => {
    let phase: Phase = { kind: 'opening', failure: undefined };
    const launch: { -readonly [K in keyof HiddenLaunch]: HiddenLaunch[K] } =
      { kill: () => {}, helperPid: undefined, programPid: undefined, desktop: undefined };
    const unavailable = (reason: string) => {
      if (phase.kind !== 'opening') return;
      phase = { kind: 'over' };
      events.unavailable(reason);
    };

    let child: ChildProcessWithoutNullStreams;
    try {
      child = spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', helper], { windowsHide: true });
    } catch (error) {
      // The event comes after the launch is returned, as directLauncher's does.
      process.nextTick(() => unavailable(error instanceof Error ? error.message : String(error)));
      return launch;
    }
    launch.helperPid = child.pid;

    const heard = (line: string) => {
      if (phase.kind === 'opening') {
        const started = /^PLAYER started (\d+) (\S+)$/.exec(line);
        const failed = /^PLAYER failed (.+)$/.exec(line);
        if (started !== null) {
          launch.programPid = Number(started[1]);
          launch.desktop = started[2];
          phase = { kind: 'started', window: false };
        } else if (failed !== null) {
          phase.failure = failed[1];
        }
      } else if (phase.kind === 'started') {
        if (line === 'PLAYER window') phase.window = true;
        else if (!/^PLAYER exited \d+$/.test(line)) events.line(line);
      }
    };
    const splitter = new LineSplitter();
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => { for (const line of splitter.push(chunk)) heard(line); });
    // PowerShell writes why it did not run the helper to its error output, as for a script that a policy does not let
    // run, and the helper then prints no PLAYER line; the last line written there is kept as the reason.
    let lastError: string | undefined;
    const errors = new LineSplitter();
    child.stderr.setEncoding('utf8');
    child.stderr.on('data', (chunk: string) => {
      for (const line of errors.push(chunk)) if (line.trim() !== '') lastError = line.trim();
    });
    // A helper that could not be started has no pid; one that started emits error only when a kill fails.
    child.on('error', error => { if (child.pid === undefined) unavailable(error.message); });
    // close comes after the output has ended, so every line is passed on before exit. The helper prints PLAYER failed
    // just before it exits, and is waited for so that nothing of it is left when the player starts PICO-8 otherwise.
    child.on('close', code => {
      if (phase.kind === 'opening') {
        unavailable(phase.failure ?? lastError ?? `the helper exited with code ${code}`);
      } else if (phase.kind === 'started') {
        const shown = phase.window;
        phase = { kind: 'over' };
        if (shown) events.windowShown();
        else events.exit();
      }
    });
    // A helper that has ended breaks the pipe of its input, and the error of a write would otherwise be thrown.
    child.stdin.on('error', () => undefined);
    child.stdin.write(JSON.stringify({ program: spec.program, args: spec.args, cwd: spec.cwd }) + '\n');

    // The close of its input makes the helper end the program and exit (Call 7). The kill of a helper that still runs
    // 2 s later ends the program through its job. This is the one call that could throw out of the player's
    // dispose, so it never throws.
    launch.kill = () => {
      if (phase.kind === 'over') return;
      try {
        child.stdin.end();
        const timer = setTimeout(() => { child.kill(); }, KILL_AFTER_MS);
        child.once('close', () => clearTimeout(timer));
      } catch {
        // A helper that cannot be told to end still ends with Node, whose job ends the processes it spawns
        // (uv__init_global_job_handle in libuv's process.c).
      }
    };
    return launch;
  };
}
