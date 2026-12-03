// Writes basic.p8 and sparse.p8 into this folder with LF line breaks.
const fs = require('fs');
const path = require('path');

const LABEL_DIGITS = '0123456789abcdefghijklmnopqrstuv';
const hex = (value, digits) => value.toString(16).padStart(digits, '0');
const range = (count, f) => Array.from({ length: count }, (_, i) => f(i));
const write = (name, lines) => fs.writeFileSync(path.join(__dirname, name), lines.join('\n') + '\n', 'latin1');
const head = ['pico-8 cartridge // http://www.pico-8.com', 'version 42'];

const gfxPixel = (x, y) => y < 64 ? ((x >> 3) + (y >> 3)) & 15 : (x * 7 + y * 3) & 15;
const flags = sprite => sprite === 1 ? 0x01 : sprite === 2 ? 0x85 : 0x00;
const labelRow = range(128, x => LABEL_DIGITS[(x >> 2) & 31]).join('');

const sfxRow = (header, notes) => (header + notes).padEnd(168, '0');
const sfx = range(64, () => sfxRow('00100000', ''));
sfx[0] = sfxRow('00018000', '00c07'.repeat(32));
sfx[1] = sfxRow('00100000', '18a50'.repeat(8));
sfx[2] = sfxRow('00100000', '24350'.repeat(4));
sfx[3] = sfxRow('00200000', '');
sfx[8] = sfxRow('00100000', '18970'.repeat(16) + '18900'.repeat(16));
sfx[9] = sfxRow('00100000', '30470'.repeat(32));
sfx[10] = sfxRow('00080000', '24670'.repeat(32));

const music = range(64, p => p >= 60 ? '00 0a444444' : '00 41424344');
music[0] = '01 08444444';
music[1] = '00 08444444';
music[2] = '02 08444444';
music[4] = '04 0a444444';

write('basic.p8', [
  ...head,
  '__lua__', '-- basic fixture', 'spr(1,0,0)', 'sfx(8)', 'music(0)',
  '__gfx__', ...range(128, y => range(128, x => hex(gfxPixel(x, y), 1)).join('')),
  '__gff__', ...range(2, r => range(128, s => hex(flags(r * 128 + s), 2)).join('')),
  '__map__', ...range(32, r => range(128, c => hex((c + 2 * r) & 0xff, 2)).join('')),
  '__label__', ...range(128, () => labelRow),
  '__sfx__', ...sfx,
  '__music__', ...music,
]);

write('sparse.p8', [
  ...head,
  '__lua__', '-- sparse fixture',
  '__gfx__', '0123456789abcdef'.repeat(8), '0'.repeat(128), 'fedcba9876543210'.repeat(8),
  '__label__', LABEL_DIGITS.repeat(4),
  '__sfx__', '00100000' + '30470'.repeat(32),
]);
