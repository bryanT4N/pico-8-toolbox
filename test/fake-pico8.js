// Stands in for pico8.exe in the export tests, run as <cart> -export <name>. Like PICO-8 0.2.7, it prints
// EXPORT: <name> whether or not it writes anything, writes the name relative to the working folder, writes nothing
// for an absolute name and cuts the name at its first space. FAKE_PICO8 picks another run: hang never exits and
// ignores SIGTERM, as a hung SDL program does; late exports after half a second; nolabel prints the message of an
// HTML export without a label; and silent writes nothing.
const fs = require('fs');
const path = require('path');

const [cart, , asked] = process.argv.slice(2);

function exportCart() {
  if (path.isAbsolute(asked)) return;
  const name = asked.split(' ')[0];
  const printed = [];
  if (name.endsWith('.html')) {
    const js = name.slice(0, -'.html'.length) + '.js';
    fs.writeFileSync(js, '');
    fs.writeFileSync(name, cart);
    printed.push(js, name);
  } else if (name.endsWith('.bin')) {
    const zip = name.slice(0, -'.bin'.length) + '_windows.zip';
    fs.mkdirSync(name);
    fs.writeFileSync(path.join(name, zip), '');
    printed.push(name, zip, 'ok');
  } else {
    fs.writeFileSync(name, cart);
    printed.push(name);
  }
  for (const line of printed) console.log(line);
}

console.log('EXPORT: ' + asked);
const mode = process.env.FAKE_PICO8;
if (mode === 'hang') {
  process.on('SIGTERM', () => {});
  setInterval(() => {}, 1000);
} else if (mode === 'late') setTimeout(exportCart, 500);
else if (mode === 'nolabel') console.log('please capture a label first');
else if (mode !== 'silent') exportCart();
