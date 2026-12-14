import * as assert from 'assert';
import * as fs from 'fs';
import { CODE_CHARACTERS, codeSize } from '../src/text/codeSize';
import { fixture, randomOf } from './helpers';

// Codes as the bytes that PICO-8 holds for them: size is what PICO-8 0.2.7 gives each in its .p8.rom export, worked what the
// probe codesize.js works out.
const SIZES: { name: string; size: number; worked: number; code: string }[] = JSON.parse(fs.readFileSync(fixture('text/sizes.json'), 'utf8'));
const REPEATS = 'code that repeats';

describe('the compressed size of code', () => {
  it('has the 10 expected outputs', () => assert.deepEqual([SIZES.length, SIZES.filter(code => code.name === REPEATS).length], [10, 1]));

  for (const { name, size, worked, code } of SIZES) {
    it(`of ${name} is the size expected, ${name === REPEATS ? 'a tenth' : 'at most 2%'} under PICO-8's`, () => {
      const got = codeSize(Buffer.from(code, 'base64')), under = 1 - got / size;
      assert.equal(got, worked);
      // Code made of the same few lines over and over, which no game has (findings 45).
      if (name === REPEATS) assert.equal(Math.round(under * 100), 10);
      else assert.ok(under <= 0.02, `${got} of ${size} bytes`);
    });
  }

  it('is nothing for no code', () => assert.equal(codeSize([]), 0));

  it('is the length of code that does not get smaller', () => {
    const random = randomOf(47);
    assert.equal(codeSize(Uint8Array.from({ length: CODE_CHARACTERS }, () => random.below(256))), 65535);
    for (const code of ['x', 'x=1', 'print(1)']) assert.equal(codeSize([...code].map(char => char.charCodeAt(0))), code.length, code);
  });

  it('counts what stands again at most 32,768 bytes back once, and what is further back as new', () => {
    // Bytes without a 0, which a block of plain bytes cannot hold, so that all of them lie in one.
    const random = randomOf(71), bytes = Array.from({ length: 32769 }, () => 1 + random.below(255));
    const again = (back: number) => codeSize([...bytes.slice(0, back), ...bytes.slice(0, 600)]);
    assert.ok(again(32768) > 32768 && again(32768) < 32768 + 60, String(again(32768)));
    assert.equal(again(32769), 32769 + 600);
  });
});
