import { strict as assert } from 'assert';
import { disk, host, resetHost, stubUri } from './vscodeStub';
import { Shelf } from '../src/view/shelf';

const STORAGE = stubUri('/storage'), FOLDER = 'file:///storage/things/';
// The SHA-1 of 'a', which names the file of that key.
const A = FOLDER + '86f7e437faa5a7fce15d1ddcb9eaeaea377667b8';
const bytes = (text: string) => new TextEncoder().encode(text);
const settle = () => new Promise(resolve => setImmediate(resolve));
const errors: string[] = [];
const shelf = (kept = 8) => new Shelf(STORAGE as never, 'things', kept, { error: (message: string) => { errors.push(message); } } as never);

describe('what the tool remembers by itself', () => {
  beforeEach(() => {
    resetHost();
    errors.length = 0;
  });

  it('keeps each thing in a file of its own, which every window reads', async () => {
    const mine = shelf(), other = shelf();
    await mine.write('a', bytes('one'));
    await other.write('b', bytes('two'));
    assert.deepStrictEqual([...disk.keys()].map(key => key.startsWith(FOLDER)), [true, true]);
    assert.deepStrictEqual([await other.read('a'), await mine.read('b'), await mine.read('c')], [bytes('one'), bytes('two'), undefined]);
    assert.deepStrictEqual(disk.get(A), bytes('one'));
  });

  it('forgets one, and asks nothing of the disk but whether it is there where it is not', async () => {
    const mine = shelf();
    await mine.write('a', bytes('one'));
    await mine.forget('a');
    await mine.forget('a');
    assert.deepStrictEqual([disk.size, host.fileDeletes, errors], [0, [A], []]);
  });

  it('gives all, the one written last first', async () => {
    const mine = shelf();
    for (const key of ['a', 'b', 'c']) await mine.write(key, bytes(key));
    [...disk.keys()].forEach((file, k) => host.mtimes.set(file, [20, 30, 10][k]));
    assert.deepStrictEqual((await mine.all()).map(thing => new TextDecoder().decode(thing)), ['b', 'a', 'c']);
    assert.deepStrictEqual(await new Shelf(STORAGE as never, 'nothing', 8, { error: assert.fail } as never).all(), []);
  });

  it('keeps those written last when it starts', async () => {
    const mine = shelf();
    for (const key of ['a', 'b', 'c', 'd']) await mine.write(key, bytes(key));
    [...disk.keys()].forEach((file, k) => host.mtimes.set(file, [20, 40, 10, 30][k]));
    const later = shelf(2);
    for (let turns = 0; turns < 20; turns++) await settle();
    assert.deepStrictEqual((await later.all()).map(thing => new TextDecoder().decode(thing)), ['b', 'd']);
  });

  it('rejects nothing: a write that fails and a file that cannot be deleted go to the log, one that another window deleted does not', async () => {
    const mine = shelf();
    host.writing = () => { throw new Error('the disk is full'); };
    await mine.write('a', bytes('one'));
    host.writing = () => undefined;
    await mine.write('a', bytes('one'));
    host.deleting = () => { throw new Error('in use'); };
    await mine.forget('a');
    host.deleting = file => { disk.delete(file.toString()); };
    await mine.forget('a');
    assert.deepStrictEqual(errors.map(message => message.replace(/^.*(could not be .*):$/, '$1')), ['could not be written', 'could not be deleted']);
  });
});
