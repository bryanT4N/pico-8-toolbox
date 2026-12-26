// Stands in for pico8.exe in the tests, run as <cart> -export <name> or as -run <cart>. Like PICO-8 0.2.7, an export
// prints EXPORT: <name> whether or not it writes anything, writes the name relative to the working folder, writes
// nothing for an absolute name and cuts the name at its first space. FAKE_PICO8 picks another export: hang never
// exits and ignores SIGTERM, as a hung SDL program does; late exports after half a second; nolabel prints the message
// of an HTML export without a label; silent writes nothing; and cannotload prints what PICO-8 prints for a cart it
// cannot load, before any EXPORT line. A run writes its arguments to ran.json in its working folder.
// An export of a .p8 to .p8.png, HTML or a binary reads the files that the #include lines of the cart name, from the
// cart's folder. Where one is not there, or where the code has more than FAKE_LIMIT characters with them, it prints what
// PICO-8 0.2.7 prints then, and writes no .p8.png, but the HTML page and the binary's folder all the same. HTML and a binary
// take further carts, whose names follow that of the export. It stops at the first cart that it cannot export, and gives the
// number of a further one.
const fs = require('fs');
const path = require('path');

const [cart, , asked] = process.argv.slice(2);

// missing: the name of the first included file that is not there. The files of a further cart are looked for in the folder of
// the game's cart too.
function readCode(file) {
  if (!/\.p8$/i.test(file)) return { length: 0 };
  const [, code = ''] = fs.readFileSync(file, 'latin1').split(/^__(?:lua|gfx|label|gff|map|sfx|music)__/m);
  let missing;
  const whole = code.replace(/^[ \t]*#include (.*?)[ \t\r]*$/gm, (line, name) => {
    const file = path.join(path.dirname(cart), name.split(':')[0]);
    if (fs.existsSync(file)) return fs.readFileSync(file, 'latin1');
    missing = missing ?? name;
    return '';
  });
  return { missing, length: whole.length };
}

function exportCart() {
  if (path.isAbsolute(asked)) return;
  const [name, ...further] = asked.split(' ');
  const printed = [];
  const tooLong = length => length > Number(process.env.FAKE_LIMIT || Infinity);
  const { missing, length } = /\.(html|bin|p8\.png)$/.test(name) ? readCode(cart) : { length: 0 };
  const over = tooLong(length);
  if (further.length > 31) return console.log('too many carts! max: 32');
  if (further.length > 0) printed.push(`exporting ${further.length + 1} carts`);
  if (missing !== undefined) printed.push('could not #include file:', missing);
  else if (!over) {
    for (const [k, file] of further.entries()) {
      const isThere = fs.existsSync(file), code = isThere ? readCode(file) : undefined, number = `  (cart #${k + 1})`;
      if (!isThere) printed.push(`** ${file} not found`);
      else if (code.missing !== undefined) printed.push('could not #include file:', code.missing, number);
      else if (tooLong(code.length)) printed.push('failed: code block too large', number);
      else continue;
      break;
    }
  }
  if (name.endsWith('.html')) {
    const js = name.slice(0, -'.html'.length) + '.js';
    fs.writeFileSync(js, '');
    fs.writeFileSync(name, cart);
    if (over) printed.push('failed: code block too large');
    printed.push(js, name);
  } else if (name.endsWith('.bin')) {
    const zip = name.slice(0, -'.bin'.length) + '_windows.zip';
    fs.mkdirSync(name);
    if (over || missing !== undefined) printed.push('failed: code block too large');
    else {
      fs.writeFileSync(path.join(name, zip), '');
      printed.push(name, zip, 'ok');
    }
  } else if (over || missing !== undefined) printed.push('could not compress code');
  else {
    fs.writeFileSync(name, cart);
    printed.push(name);
  }
  for (const line of printed) console.log(line);
}

const mode = process.env.FAKE_PICO8;
if (cart === '-run') {
  // A test reads ran.json as soon as it exists, so it is written under another name and renamed when complete.
  fs.writeFileSync('ran.json.part', JSON.stringify(process.argv.slice(2)));
  fs.renameSync('ran.json.part', 'ran.json');
} else if (mode === 'cannotload') {
  console.log('could not load ' + cart);
  process.exitCode = 1;
} else {
  console.log('EXPORT: ' + asked);
  if (mode === 'hang') {
    process.on('SIGTERM', () => {});
    setInterval(() => {}, 1000);
  } else if (mode === 'late') setTimeout(exportCart, 500);
  else if (mode === 'nolabel') console.log('please capture a label first');
  else if (mode !== 'silent') exportCart();
}
