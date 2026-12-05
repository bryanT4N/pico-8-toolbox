// Stands in for PICO-8 running the player cart in the tests, run as <fake-player.js> <PICO-8's arguments>. It
// prints RUNNING: <cart> on stdout, which PICO-8 0.2.7 prints under -x (m3 §1) and not with -run (m3 §10), as a line
// on the stream of the player's lines that is none of them; the player cart writes its lines on stdout (m3 §10). Like
// the cart it prints ready once and takes no request before it; it then looks at req.p8 every 5 ms, and for a new
// number prints one frame line per item, 30 ms apart, and the end line. FAKE_READY_MS delays ready (20 ms by
// default), and FAKE_ANSWER_MS the first frame line of each request, and the lines after it with it (0 ms by default).
// FAKE_PLAYER picks another player: loop never prints an end; never prints no ready; dies exits with code 3 after its
// first frame line; diesEarly prints boom on stderr and exits before ready; stale prints, for each request after the
// first, a frame line and the end line of the request before it, then the frame lines of the new one and no end line;
// silent takes each request and prints nothing for it.
// Beside the cart it writes ran.json (its arguments, working folder, pid and whether req.p8 was there), seen.json (the
// number, kind and items of each request it took) and seen-<n>.p8 (the text of request n).
const fs = require('fs');
const path = require('path');

const args = process.argv.slice(2);
const cart = args[args.indexOf('-run') + 1];
const folder = path.dirname(cart);
const request = path.join(folder, 'req.p8');
const mode = process.env.FAKE_PLAYER;
const readyMs = Number(process.env.FAKE_READY_MS || 20);
const answerMs = Number(process.env.FAKE_ANSWER_MS || 0);

// A test reads these files while the fake runs, so each is written under another name and renamed when complete. A
// reader on Windows can hold the target for a moment, so a refused rename is tried again.
function writeWhole(name, text) {
  const file = path.join(folder, name);
  fs.writeFileSync(file + '.part', text);
  for (let tries = 1; ; tries++) {
    try {
      fs.renameSync(file + '.part', file);
      return;
    } catch (error) {
      if (tries === 100) throw error;
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 5);
    }
  }
}

function say(line, then) {
  process.stdout.write(line + '\n', then);
}

// The head of __gfx__ holds the number, the kind and the items, each byte written low nibble first (Call 1).
function readHead(text) {
  const lines = text.split('\n');
  const at = lines.indexOf('__gfx__');
  const digits = lines[at + 1] + lines[at + 2];
  const byte = i => parseInt(digits[2 * i + 1] + digits[2 * i], 16);
  return { seq: byte(0), kind: byte(1), items: Array.from({ length: byte(2) }, (_, i) => byte(3 + i)) };
}

const frameLine = (head, item) => head.kind === 1
  ? `frame ${head.seq} ${item} -1 -1 -1 0 -1 -1 -1 -1`
  : `frame ${head.seq} 0 -1 -1 -1 0 -1 -1 -1 ${item}`;

const seen = [];
let timers = [];
let framesPrinted = 0;

function play(head) {
  for (const timer of timers) clearTimeout(timer);
  timers = [];
  const before = seen[seen.length - 2];
  const late = mode === 'stale' && before !== undefined;
  if (late && before.items.length > 0) {
    say(frameLine(before, before.items[0]));
    say('end ' + before.seq);
  }
  if (head.kind === 0 || mode === 'silent') return;
  head.items.forEach((item, i) => timers.push(setTimeout(() => {
    framesPrinted++;
    if (mode === 'dies' && framesPrinted === 1) say(frameLine(head, item), () => process.exit(3));
    else say(frameLine(head, item));
  }, answerMs + 30 * i)));
  if (mode !== 'loop' && !late) timers.push(setTimeout(() => say('end ' + head.seq), answerMs + 30 * head.items.length));
}

// Windows refuses a rename over a file that is open, and a Node timer of 5 ms fires on each 15.6 ms tick of the system
// clock, as the player's own retries do. A fake that read req.p8 at every tick would hold it open at each retry, so it
// reads the file only when a rename has put a new one in place, which stat tells without holding it.
let seq = 0;
let lastFile = '';
function poll() {
  let text;
  try {
    const stat = fs.statSync(request, { bigint: true });
    const file = `${stat.ino} ${stat.mtimeNs} ${stat.size}`;
    if (file === lastFile) return;
    text = fs.readFileSync(request, 'latin1');
    lastFile = file;
  } catch {
    return;
  }
  const head = readHead(text);
  if (head.seq === seq) return;
  seq = head.seq;
  seen.push(head);
  writeWhole(`seen-${head.seq}.p8`, text);
  writeWhole('seen.json', JSON.stringify(seen));
  play(head);
}

writeWhole('ran.json', JSON.stringify({ args, cwd: process.cwd(), pid: process.pid, request: fs.existsSync(request) }));
process.stdout.write('RUNNING: ' + cart + '\n');
// A fake left behind by a test run that was killed ends by itself.
setTimeout(() => process.exit(), 60000).unref();
if (mode === 'diesEarly') {
  process.stderr.write('boom\n', () => process.exit(1));
} else if (mode === 'never') {
  setInterval(() => {}, 1000);
} else {
  setTimeout(() => {
    say('ready');
    poll();
    setInterval(poll, 5);
  }, readyMs);
}
