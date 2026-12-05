// Stands in for a program in the tests of the hidden desktop, run as <fake-args.js> <arguments>. It prints its
// arguments and its working folder as one line of JSON, whose characters outside ASCII are written as \u escapes so
// that the line reads the same whatever the code page, and then waits, as PICO-8 does.
const json = JSON.stringify({ args: process.argv.slice(2), cwd: process.cwd() });
process.stdout.write(json.replace(/[^\x00-\x7f]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0')) + '\n');
// A fake left behind by a test run that was killed ends by itself.
setTimeout(() => {}, 60000);
