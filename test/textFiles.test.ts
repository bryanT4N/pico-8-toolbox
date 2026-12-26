// The stub goes first, so that the glue below finds it in place of the vscode module.
import { changeOnDisk, closeDocument, disk, host, saveDocument, stubUri } from './vscodeStub';
import * as assert from 'assert';
import type * as vscode from 'vscode';
import { wanted } from '../src/text/characters';
import { CODE_BYTES } from '../src/text/codeSize';
import { sizeOf } from '../src/text/fileTexts';
import { beside, formOf, inCode, packed } from '../src/text/forms';
import { generate } from '../src/text/generate';
import { dataCart, dataName, fileText, recordLine } from '../src/text/generated';
import type { TextRecord } from '../src/text/generated';
import { countTokens } from '../src/text/tokens';
import type { TextShown } from '../src/view/protocol';
import { writeOrLeave } from '../src/view/textFiles';
import type { Followed } from '../src/view/textFiles';
import { asSaved, cartText, withRest } from './helpers';
import {
  bytesAdded, changesSince, chinese, EIGHT, encode, gameOf, generatedFor, holding, holdingBeside, logged, lua, MARK, NOISE, opened, putFont, RECORD, recordOf, TEN,
  textAt, textHooks, TWELVE, type, uriOf, Window, windowOn, writeCart, writes,
} from './textHarness';

const A = stubUri('/ws/lark.p8'), B = stubUri('/ws/lark-2.p8'), LIB = stubUri('/ws/lib.lua');
const OWN = stubUri('/ws/lark.text.lua'), DATA = stubUri('/ws/lark.text.p8');

describe('what a step does with the text it works out and the file\'s text', () => {
  // The steps of one file in turn, each with the text it works out and the file's text, from nothing kept; each gives
  // [write, log], and what is kept after a step that writes is kept as a write would leave it.
  function steps(...turns: [string, string][]): [boolean, boolean][] {
    let kept: Followed | undefined;
    return turns.map(([text, file]) => {
      const next = writeOrLeave(kept, text, file);
      kept = next.followed;
      return [next.write, next.log];
    });
  }

  it('replaces a text of the file that is not its own last write once, and its own last write each time', () => {
    // The first step has no last write; then the code changes twice, the file holding the follow's own write each time.
    assert.deepStrictEqual(steps(['T1', 'S'], ['T1', 'T1'], ['T2', 'T1'], ['T3', 'T2']), [[true, false], [false, false], [true, false], [true, false]]);
  });

  it('leaves the file where a text that it replaced comes back, logs that once, and again only after it found the file in step', () => {
    assert.deepStrictEqual(steps(['T', 'S'], ['T', 'X'], ['T', 'S'], ['T', 'X'], ['T', 'S']),
      [[true, false], [true, false], [false, true], [false, false], [false, false]]);
    assert.deepStrictEqual(steps(['T', 'S'], ['T', 'S'], ['T', 'T'], ['T', 'S']), [[true, false], [false, true], [false, false], [false, true]]);
  });

  it('forgets the texts it replaced once the text it works out changes, and does not log again before it finds the file in step', () => {
    assert.deepStrictEqual(steps(['T', 'S'], ['T', 'S'], ['U', 'S'], ['U', 'S']), [[true, false], [false, true], [true, false], [false, false]]);
  });

  it('counts a text that it found in step as its own, as after its own write of it', () => {
    // Found in step at the first step, then the code changes, and the earlier text is put back twice.
    assert.deepStrictEqual(steps(['T1', 'T1'], ['T2', 'T1'], ['T2', 'T1'], ['T2', 'T1']), [[false, false], [true, false], [true, false], [false, true]]);
  });

  it('ends two writers of two texts after four writes at most, in every order of their steps', () => {
    // Each writer takes a step at each turn where the order says so; a write puts its text into the one file.
    for (const order of ['ababab', 'aabbab', 'abbaab', 'baabab', 'abaabb', 'bbaaab']) {
      let file = 'S', writes = 0, logs = 0;
      const kept: Record<string, Followed | undefined> = {};
      for (let round = 0; round < 10; round++) {
        for (const writer of order) {
          const next = writeOrLeave(kept[writer], writer.toUpperCase(), file);
          kept[writer] = next.followed;
          if (next.write) {
            file = writer.toUpperCase();
            writes++;
          }
          if (next.log) logs++;
        }
      }
      assert.ok(writes <= 4 && logs === 1, `${order}: ${writes} writes, ${logs} lines`);
    }
  });
});

describe('the generated files in step with the code', () => {
  const clock = textHooks();

  // A window to which the carts of these files of /ws have been told, once their first step has passed.
  async function started(files: Record<string, string>, window?: Window): Promise<Window> {
    for (const [file, text] of Object.entries(files)) disk.set(`file:///ws/${file}`, encode(text));
    const told = window ?? await windowOn();
    told.tell(...Object.keys(files).filter(file => /\.p8$/.test(file)).map(file => stubUri(`/ws/${file}`)));
    await clock.tick(300);
    return told;
  }
  // What a view shows of the text of a cart but for the room, which the tests of the room take.
  const withoutRoom = ({ room, more, ...shown }: TextShown) => shown;
  const shown = async (window: Window, cart = A) => withoutRoom(await window.text.shown(uriOf(cart), textAt(cart)!));

  it('hold a character 300 ms after it was typed, keep one that was taken out until the save, and let it go at once then', async () => {
    await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    const document = opened(A);
    type(document, lua('print("你好世")'));
    await clock.tick(299);
    const early = writes().length;
    await clock.tick(1);
    const typed = textAt(OWN);
    type(document, lua('print("你世")'));
    await clock.tick(1000);
    const unsaved = [textAt(OWN), writes().length];
    saveDocument(document);
    await clock.tick(0);
    assert.deepStrictEqual([early, typed, unsaved, textAt(OWN)], [0, holding('你好世'), [holding('你好世'), 1], holding('你世')]);
    // What CartTexts then tells of the save changes nothing, and neither does the service's own write.
    await clock.tick(1000);
    assert.equal(writes().length, 2);
  });

  it('hold what was typed and not saved only while it stands there: not after it was undone, nor after a close without a save', async () => {
    await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    const document = opened(A), texts: (string | undefined)[] = [];
    const after = async () => {
      await clock.tick(300);
      texts.push(textAt(OWN));
    };
    type(document, lua('print("你好世")'));
    await after();
    // An undo back to the saved text leaves no unsaved changes.
    type(document, lua('print("你好")'));
    document.isDirty = false;
    host.changed.fire({ document, contentChanges: [] });
    await after();
    type(document, lua('print("你好界")'));
    await after();
    document.isDirty = false;
    closeDocument(document);
    await after();
    assert.deepStrictEqual(texts, [holding('你好世'), holding('你好'), holding('你好界'), holding('你好')]);
  });

  it('hold the characters of every cart that includes them, a broken one too', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark-2.p8': lua('print("世界")'), 'lark.text.lua': holding('你好') });
    const texts = [textAt(OWN)];
    // Each of the second cart's faults, while the first one gets a new character.
    const faults: [string, string, string][] = [
      ['a syntax error', lua('if if', 'print("中")'), '中'], ['an unclosed string', lua('print("国', 'x=1'), '国'],
      ['an unclosed long string', lua('x=[[大', 'y=2'), '大'], ['an include that is not there', lua('#include gone.lua', 'print("小")'), '小'],
    ];
    const added = '开当得戏', expected = [holding('你好世界')];
    for (const [k, [, text, own]] of faults.entries()) {
      writeCart(window, B, text);
      await clock.tick(0);
      writeCart(window, A, lua(`print("你好${added[k]}")`));
      await clock.tick(0);
      texts.push(textAt(OWN));
      expected.push(holding(`你好${added[k]}${own}`));
    }
    assert.deepStrictEqual(texts, expected);
  });

  it('hold the strings of included Lua files and carts, and never those of generated files', async () => {
    const text = lua('#include lib.lua', '#include lib.p8', '#include old.text.lua', 'print("你好")');
    const window = await started({
      'lark.p8': text, 'lib.lua': 'x="世"\n', 'lib.p8': cartText([['__lua__', ['y="中"']], ['__gfx__', ['0'.repeat(128)]]]),
      'lark.text.lua': holding('你'), 'old.text.lua': holding('国'),
    });
    assert.deepStrictEqual([textAt(OWN), textAt(stubUri('/ws/old.text.lua'))], [holding('你好世中'), holding('你好世中')]);
    // Each file of the code is followed: on the disk, in an editor, and a cart as it is told.
    changeOnDisk(LIB, 'x="界"\n');
    await clock.tick(300);
    const onDisk = textAt(OWN);
    const library = opened(LIB);
    type(library, 'x="界大"\n');
    await clock.tick(300);
    const typed = textAt(OWN);
    const shared = stubUri('/ws/lib.p8');
    writeCart(window, shared, cartText([['__lua__', ['y="小"']]]));
    await clock.tick(0);
    assert.deepStrictEqual([onDisk, typed, textAt(OWN)], [holding('你好界中'), holding('你好界大中'), holding('你好界大小')]);
    type(library, 'x=1\n');
    saveDocument(library);
    await clock.tick(0);
    assert.equal(textAt(OWN), holding('你好小'));
  });

  it('keep the characters of a cart that PICO-8 has just written while its restored text is not told yet', async () => {
    const text = lua('#include lib.lua', '#include lib.p8', 'print("你好")'), shared = cartText([['__lua__', ['y="中"']]]);
    const window = await started({ 'lark.p8': text, 'lib.lua': 'x=1\n', 'lib.p8': shared, 'lark.text.lua': holding('你好中') });
    changeOnDisk(A, asSaved(text));
    changeOnDisk(stubUri('/ws/lib.p8'), asSaved(shared));
    changeOnDisk(LIB, 'x="世"\n');
    await clock.tick(300);
    const before = textAt(OWN);
    writeCart(window, stubUri('/ws/lib.p8'), shared);
    writeCart(window, A, text);
    await clock.tick(300);
    assert.deepStrictEqual([before, writes().length, textAt(OWN)], [holding('你好中世'), 1, holding('你好中世')]);
  });

  it('stay as git puts them there with the code, whose carts are told later where no editor holds them', async () => {
    const SHARED = stubUri('/ws/lib.p8');
    const textsOf = (own: string, cart: string, library: string): [typeof A, string][] => [
      [A, lua('#include lib.p8', '#include lib.lua', `print("${own}")`)], [SHARED, cartText([['__lua__', [`x="${cart}"`]]])], [LIB, `y="${library}"\n`],
    ];
    const files = Object.fromEntries(textsOf('你好', '中', '国').map(([file, text]) => [file.path.slice('/ws/'.length), text]));
    const window = await started({ ...files, 'lark.text.lua': holding('你好中国') });
    // What the cart, the cart that it includes and the Lua file that it includes write, and what the generated file holds, which
    // can be more, for a cart that only another computer has.
    const pulls = [
      ['你好世', '中', '国', '你好世中国'], ['你', '中', '国', '你中国'], ['你好', '中', '国', '你好中国界'], ['你好', '小', '国', '你好小国大'],
      ['你好', '小', '开', '你好小开得'], ['世', '中', '开', '世中开当'],
    ];
    for (const [own, cart, library, characters] of pulls) {
      const changed = textsOf(own, cart, library).filter(([file, text]) => textAt(file) !== text);
      changeOnDisk(OWN, holding(characters));
      await clock.tick(75);
      for (const [file, text] of changed) changeOnDisk(file, text);
      await clock.tick(320);
      window.tell(...changed.map(([file]) => file).filter(file => file !== LIB));
      await clock.tick(2000);
      assert.deepStrictEqual([textAt(OWN) === holding(characters), changesSince()], [true, []], characters);
    }
  });

  it('are not made again where they go with their cart or with the line that includes them', async () => {
    for (const text of [undefined, cartText([['__lua__', ['print("你好")']]])]) {
      const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
      changeOnDisk(OWN, undefined);
      changeOnDisk(A, text);
      await clock.tick(450);
      window.tell(A);
      await clock.tick(2000);
      assert.deepStrictEqual([textAt(OWN), writes()], [undefined, []]);
      window.text.dispose();
    }
  });

  it('wait a second at most where they and a cart were written by another program, as no cart is told that is as it was', async () => {
    await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    changeOnDisk(A, textAt(A));
    changeOnDisk(OWN, undefined);
    await clock.tick(999);
    const early = textAt(OWN);
    await clock.tick(1);
    assert.deepStrictEqual([early, textAt(OWN)], [undefined, holding('你好')]);
  });

  it('are not made where the folder of their carts was renamed or deleted, which VS Code does not tell', async () => {
    await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    for (const file of [A, OWN]) disk.delete(file.toString());
    // A font that is another makes every file take a step.
    putFont(TEN, '/fonts/sample-12.bdf');
    await clock.tick(3000);
    assert.deepStrictEqual(writes(), []);
  });

  it('are made right again where they were deleted, emptied or changed by hand, or where git left a conflict around the record', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    const right = holding('你好'), [first, record, ...code] = right.split('\n');
    const theirs = recordLine(recordOf(TEN));
    const damages: [string, string | undefined][] = [
      ['deleted', undefined], ['empty', ''], ['blank', '\n\r\n'], ['other code under its record', `${MARK}\n${record}\nx=1\n`],
      ['cut short', right.slice(0, right.length / 2)], ['the record in a conflict', [first, '<<<<<<< HEAD', record, '=======', theirs, '>>>>>>> menu', ...code].join('\n')],
      ['a conflict from the first line', ['<<<<<<< HEAD', first, record, ...code, '=======', first, theirs, ...code, '>>>>>>> menu'].join('\n')],
      ['no record that can be read', `${MARK}\n-- pico-8 toolbox text: {"fonts":\nx=1\n`], ['nothing but the mark', `${MARK}\n`],
      ['deleted again', undefined], ['and again', undefined], ['empty again', ''],
      // A crash before its data reached the disk (m7 flow Task 10).
      ['NUL bytes', '\0'.repeat(right.length)], ['NUL bytes after its first lines', `${first}\n${record}\n${'\0'.repeat(200)}`],
    ];
    for (const [name, text] of damages) {
      changeOnDisk(OWN, text);
      await clock.tick(300);
      assert.equal(textAt(OWN), right, name);
    }
    assert.equal(writes().length, damages.length);
    // The same after a start, with what the window before remembered.
    changeOnDisk(OWN, undefined);
    window.text.dispose();
    const later = await windowOn();
    later.tell(A);
    await clock.tick(0);
    assert.equal(textAt(OWN), right);
  });

  // m7 flow Ruling 84.
  it('take away a temporary file of their names that a window left as it ended, as they are looked at', async () => {
    await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    disk.set('file:///ws/lark.text.lua.tmp', encode('x=1'));
    host.mtimes.set('file:///ws/lark.text.lua.tmp', Date.now() - 2 * 60 * 1000);
    changeOnDisk(OWN, undefined);
    await clock.tick(300);
    assert.deepStrictEqual([disk.has('file:///ws/lark.text.lua.tmp'), textAt(OWN)], [false, holding('你好')]);
  });

  it('are never made of a file that the developer wrote, whose strings are the cart\'s own and which shows no font', async () => {
    const byHand = '-- the text of the game\nlocal d="世"\n', other = stubUri('/ws/menu.text.lua');
    const window = await started({ 'lark.p8': lua('#include menu.text.lua', 'print("你好")'), 'lark.text.lua': byHand, 'menu.text.lua': holding('你') });
    const text = textAt(A)!;
    assert.deepStrictEqual([textAt(OWN), textAt(other)], [byHand, holding('你好世')]);
    const only = lua('print("你好")');
    assert.deepStrictEqual([withoutRoom(await window.text.shown(uriOf(A), only)), (await window.text.shown(uriOf(A), text)).file], [{ fonts: [], canAdd: true, texts: [] }, { name: 'menu.text.lua', line: 6 }]);
    // Once it is gone, or generated, the name is the tool's.
    changeOnDisk(OWN, holding('你'));
    await clock.tick(300);
    assert.deepStrictEqual([textAt(OWN), textAt(other)], [holding('你好'), holding('你好世')]);
    changeOnDisk(OWN, byHand.replace('世', '界'));
    await clock.tick(300);
    assert.deepStrictEqual([textAt(OWN), textAt(other), writes()],
      [byHand.replace('世', '界'), holding('你好界'), ['menu.text.lua', 'lark.text.lua', 'menu.text.lua']]);
  });

  it('are left alone where they cannot be read, which the log says, as they may be the developer\'s', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")') });
    host.reading = file => { if (file.path === OWN.path) throw new Error('in use'); };
    changeOnDisk(OWN, '-- by hand\n');
    await clock.tick(5000);
    assert.deepStrictEqual([writes(), textAt(OWN), await shown(window)], [[], '-- by hand\n', { fonts: [], canAdd: true, texts: [] }]);
    // Once for the steps, which go on every second, and once for the view that asked.
    assert.ok(logged.length === 2 && logged.every(line => /lark\..*in use/.test(line)), logged.join('\n'));
    logged.length = 0;
    host.reading = () => undefined;
    await clock.tick(2000);
    assert.deepStrictEqual([writes(), textAt(OWN)], [[], '-- by hand\n']);
  });

  it('are made beside a cart that was moved or that PICO-8 saved elsewhere, as soon as it is told, with the characters of every cart there', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    const moved = stubUri('/ws/moved/lark.p8'), made = stubUri('/ws/moved/lark.text.lua');
    writeCart(window, A, undefined);
    writeCart(window, moved, lua('print("你好")'));
    await clock.tick(0);
    const first = textAt(made);
    // PICO-8 saves the moved cart under another name into its own folder, where a cart of the developer is already.
    const other = stubUri('/ws/carts/other.p8'), saved = stubUri('/ws/carts/lark2.p8'), beside = stubUri('/ws/carts/lark.text.lua');
    writeCart(window, other, lua('print("世界")'));
    writeCart(window, saved, lua('print("你好")'));
    await clock.tick(0);
    assert.deepStrictEqual([first, textAt(beside), textAt(OWN)], [holding('你好'), holding('你好世界'), holding('你好')]);
  });

  it('are made elsewhere with the fonts that a person changed or ran last under their name, whichever project a window read or showed last', async () => {
    putFont(TEN, '/fonts/sample-10.bdf');
    const FONTS = ['/fonts/sample-12.bdf', '/fonts/sample-10.bdf'], cart = (folder: string) => stubUri(`/ws/${folder}/lark.p8`);
    const files = {
      'one/lark.p8': lua('print("你好")'), 'one/lark.text.lua': holding('你好'), 'two/lark.p8': lua('print("你好")'), 'two/lark.text.lua': holding('你好', recordOf(TEN)),
    };
    const window = await started(files, await windowOn(FONTS));
    // A run of either, then a later window that reads the other one last and shows it, which asks for it in step too, while its
    // font is redrawn.
    const made: boolean[] = [];
    for (const [k, [used, other, record]] of ([['two', 'one', recordOf(TEN)], ['one', 'two', RECORD]] as const).entries()) {
      await window.text.inStep(uriOf(cart(used)), true);
      const later = await windowOn(FONTS);
      for (const folder of [used, other]) {
        later.tell(cart(folder));
        await clock.tick(1000);
      }
      await later.text.inStep(uriOf(cart(other)));
      if (other === 'two') putFont(EIGHT, '/fonts/sample-10.bdf');
      await clock.tick(3000);
      writeCart(later, stubUri(`/ws/copies-${k}/lark2.p8`), lua('print("你好")'));
      await clock.tick(0);
      made.push(textAt(stubUri(`/ws/copies-${k}/lark.text.lua`)) === holding('你好', record));
      later.text.dispose();
      later.fonts.dispose();
    }
    assert.deepStrictEqual([made, textAt(stubUri('/ws/two/lark.text.lua')) === holding('你好', recordOf(TEN))], [[true, true], false]);
  });

  // A step never changes the path of a font in the record: only a change of the fonts does (m7 flow Ruling 63).
  it('keep the path of a font as the record has it where they are made again elsewhere, and find the font all the same', async () => {
    putFont(TWELVE, '/ws/fonts/sample-12.bdf');
    const named = (file: string): TextRecord => ({ fonts: [{ code: 1, file, id: TWELVE.id }], default: 1 });
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好', named('fonts/sample-12.bdf')) }, await windowOn([]));
    writeCart(window, stubUri('/ws/levels/lark.p8'), lua('print("你")'));
    await clock.tick(0);
    assert.equal(textAt(stubUri('/ws/levels/lark.text.lua')), holding('你', named('fonts/sample-12.bdf')));
  });

  it('keep the paths of the fonts as the record has them where they were moved with the cart', async () => {
    putFont(TEN, '/ws/fonts/sample-10.bdf');
    const named = (file: string): TextRecord => ({ fonts: [{ code: 1, file, id: TEN.id }, { code: 2, file: 'sample-12.bdf', id: TWELVE.id }], default: 1 });
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好', named('fonts/sample-10.bdf')) });
    const moved = stubUri('/ws/levels/lark.p8'), own = stubUri('/ws/levels/lark.text.lua');
    for (const [from, to] of [[A, moved], [OWN, own]]) {
      const text = textAt(from);
      changeOnDisk(from, undefined);
      changeOnDisk(to, text);
    }
    changesSince();
    window.tell(moved);
    await clock.tick(410);
    window.tell(A);
    await clock.tick(300);
    assert.deepStrictEqual([textAt(own), textAt(OWN), changesSince()], [holding('你好', named('fonts/sample-10.bdf')), undefined, []]);
  });

  // The review's story recordMoves: a font added while the cart was open in a window without a folder is recorded by its base
  // name.
  it('are not written where the project is opened as a folder after its font was added in a window without one', async () => {
    putFont(TWELVE, '/ws/fonts/sample-12.bdf');
    await started({ 'carts/lark.p8': lua('print("你好")'), 'carts/lark.text.lua': holding('你好') }, await windowOn(['/ws/fonts/sample-12.bdf']));
    await clock.tick(1000);
    assert.deepStrictEqual([textAt(stubUri('/ws/carts/lark.text.lua')), writes()], [holding('你好'), []]);
  });

  // The review's story fontElsewhere: a font added from outside the project, laid into it on another computer.
  it('find a font that neither its path nor the store gives where it lies in the project, by its id, and hold up no step of another file meanwhile', async () => {
    let release = () => {};
    const held = new Promise<void>(resolve => { release = resolve; });
    putFont(TWELVE, '/ws/fonts/sample-12.bdf');
    putFont(TEN, '/ws/old/sample-12.bdf');
    host.files.push(uriOf('/ws/old/sample-12.bdf'), uriOf('/ws/fonts/sample-12.bdf'));
    host.searching = () => held;
    putFont(TEN, '/ws/other/sample-10.bdf');
    const other = stubUri('/ws/other/lark.p8'), beside = stubUri('/ws/other/lark.text.lua');
    const window = await started({
      'game/lark.p8': lua('print("你好")'), 'game/lark.text.lua': holding('你'), 'other/lark.p8': lua('print("世界")'), 'other/lark.text.lua': holding('世', recordOf(TEN)),
    }, await windowOn([], '/storage2'));
    writeCart(window, other, lua('print("世界大")'));
    await clock.tick(1000);
    const meanwhile = [textAt(stubUri('/ws/game/lark.text.lua')), textAt(beside)];
    release();
    await clock.tick(1000);
    assert.deepStrictEqual(meanwhile, [holding('你'), holding('世界大', recordOf(TEN))]);
    assert.equal(textAt(stubUri('/ws/game/lark.text.lua')), holding('你好'));
    assert.deepStrictEqual((await shown(window, stubUri('/ws/game/lark.p8'))).fonts.map(({ size }) => size), [12]);
  });

  it('are not made where a cart includes one that is not there and that nothing is remembered of, until one of its name is known', async () => {
    const window = await started({ 'sub/lark.p8': lua('print("你好")') }), sub = stubUri('/ws/sub/lark.p8');
    await clock.tick(1000);
    assert.deepStrictEqual([writes(), await shown(window, sub)], [[], { fonts: [], canAdd: true, texts: [] }]);
    // As where the carts of a clone are told in any order.
    disk.set(OWN.toString(), encode(holding('世界')));
    writeCart(window, A, lua('print("世界")'));
    await clock.tick(1000);
    assert.deepStrictEqual([writes(), textAt(stubUri('/ws/sub/lark.text.lua'))], [['sub/lark.text.lua'], holding('你好')]);
  });

  it('are made where a cart includes one that is not there once a change of the fonts of another cart makes one of its name known', async () => {
    putFont(TEN, '/fonts/sample-10.bdf');
    const window = await started({ 'sub/lark.p8': lua('print("你好")') }, await windowOn(['/fonts/sample-12.bdf', '/fonts/sample-10.bdf']));
    await clock.tick(1000);
    // The other cart is open, and its file has not taken a step yet when its fonts change.
    const two = recordOf(TWELVE, TEN), next = { ...two, default: 2 };
    disk.set(A.toString(), encode(lua('print("世界")')));
    disk.set(OWN.toString(), encode(holding('世界', two)));
    const change = await window.text.change(opened(A) as unknown as vscode.TextDocument, () => next);
    await clock.tick(1000);
    assert.deepStrictEqual([change !== undefined && 'edit' in change, textAt(stubUri('/ws/sub/lark.text.lua'))], [true, holding('你好', next)]);
  });

  it('are not written where code is moved about without a new character', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")', 'print("世界")'), 'lark.text.lua': holding('你好世界') });
    for (const text of [lua('print("世界")', 'x=1', 'print("你好")'), lua('print("世好")', '?"界你"'), lua('-- 中国', 'print("你好世界")')]) {
      writeCart(window, A, text);
      await clock.tick(300);
    }
    assert.deepStrictEqual(writes(), []);
  });

  it('are written at once where they lack a character or where their code was changed by hand, when they are first seen', async () => {
    putFont(TWELVE, '/ws/sample-12.bdf');
    for (const [name, text] of [['lacks', holding('你')], ['by hand', holding('你好').replace('local ', 'local  ')], ['no id', holding('你好').replace(/,"id":"[^"]*"/, '')]]) {
      const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': text });
      assert.equal(textAt(OWN), holding('你好'), name);
      window.text.dispose();
    }
  });

  it('are written once at the start, when many carts are told one after the other, and not at all where they are right', async () => {
    const names = Array.from({ length: 12 }, (_, k) => stubUri(`/ws/lark-${k}.p8`)), characters = '你好世界中国大小开当得戏';
    const start = async (generated: string) => {
      host.fileWrites = [];
      names.forEach((cart, k) => disk.set(cart.toString(), encode(lua(`print("${characters[k]}")`))));
      disk.set(OWN.toString(), encode(generated));
      const window = await windowOn();
      for (const cart of names) {
        window.tell(cart);
        await clock.tick(20);
      }
      await clock.tick(1000);
      window.text.dispose();
      return [writes().length, textAt(OWN) === generated, textAt(OWN) === holding(characters)];
    };
    assert.deepStrictEqual([await start(holding(characters)), await start(holding(`${characters}高量`)), await start(holding('你好'))],
      [[0, true, true], [0, true, false], [1, false, true]]);
  });

  // The numbers are those of the file as it stands meanwhile (m7 flow Ruling 59).
  it('are left while a font of theirs is not found, which is then shown without a size, and are in step once it is there', async () => {
    const record: TextRecord = { fonts: [{ code: 1, file: 'sample-12.bdf', id: TWELVE.id }, { code: 2, file: 'fonts/sample-10.bdf', id: TEN.id }], default: 1 };
    const before = holding('你', record);
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': before });
    const missing = await shown(window), left = textAt(OWN);
    putFont(TEN, '/ws/fonts/sample-10.bdf');
    await clock.tick(2000);
    const found = await shown(window);
    assert.deepStrictEqual([left, textAt(OWN)], [before, holding('你好', record)]);
    assert.deepStrictEqual(missing, {
      fonts: [{ code: 1, name: 'sample-12.bdf', size: 12, only: false, missing: [] }, { code: 2, name: 'sample-10.bdf', only: false, missing: [] }],
      default: 1, canAdd: true, texts: [], file: { name: 'lark.text.lua', line: 5 }, tokens: countTokens(before),
    });
    assert.deepStrictEqual(found.fonts.map(({ size }) => size), [12, 10]);
  });

  it('take up a font that its author has redrawn, and record its new id', async () => {
    await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    putFont(TEN, '/fonts/sample-12.bdf');
    await clock.tick(2000);
    assert.equal(textAt(OWN), holding('你好', { fonts: [{ code: 1, file: 'sample-12.bdf', id: TEN.id }], default: 1 }));
  });

  it('keep their line breaks, and take those of the cart where they are made', async () => {
    const crlf = (text: string) => text.replace(/\n/g, '\r\n');
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': crlf(holding('你')) });
    const kept = textAt(OWN);
    writeCart(window, A, crlf(lua('print("你好世")')));
    await clock.tick(0);
    const later = textAt(OWN);
    changeOnDisk(OWN, undefined);
    await clock.tick(300);
    const made = textAt(OWN);
    writeCart(window, A, lua('print("你好世")'));
    changeOnDisk(OWN, undefined);
    await clock.tick(300);
    assert.deepStrictEqual([kept, later, made, textAt(OWN)],
      [holding('你好', RECORD, '\r\n'), holding('你好世', RECORD, '\r\n'), holding('你好世', RECORD, '\r\n'), holding('你好世')]);
  });

  for (const [form, put] of [
    ['with their data in the code', (characters: string) => ({ lua: holding(characters), data: undefined })],
    ['with their data in a file beside them', (characters: string) => holdingBeside(characters)],
  ] as const) {
    it(`${form} are left where they hold more than is wanted, whoever put them there, until a character changes in VS Code or one is lacking`, async () => {
      const there = () => [textAt(OWN), textAt(DATA)];
      // git puts the files of another computer there.
      const pulled = async (characters: string) => {
        const { lua: code, data } = put(characters);
        changeOnDisk(DATA, data);
        changeOnDisk(OWN, code);
        changesSince();
        await clock.tick(1000);
        assert.deepStrictEqual([there(), changesSince()], [[code, data], []], characters);
      };
      const { lua: code, data } = put('你好世界');
      if (data !== undefined) disk.set(DATA.toString(), encode(data));
      const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': code });
      assert.deepStrictEqual([there(), changesSince()], [[code, data], []]);
      // Code is moved about, another cart comes with characters that the file has and goes again, PICO-8 saves the cart with less
      // text, and it is run.
      writeCart(window, A, lua('x=1', 'print("好你")'));
      writeCart(window, B, lua('print("世")'));
      await clock.tick(1000);
      writeCart(window, B, undefined);
      writeCart(window, A, lua('print("你")'));
      await window.text.inStep(uriOf(A));
      await clock.tick(1000);
      assert.deepStrictEqual([there(), changesSince()], [[code, data], []]);
      writeCart(window, A, lua('print("你好小")'));
      await clock.tick(0);
      assert.deepStrictEqual(there(), [holding('你好小'), undefined]);
      const document = opened(A), saved = async (text: string) => {
        type(document, text);
        saveDocument(document);
        await clock.tick(1000);
      };
      await pulled('你好小世国');
      const { lua: more, data: moreData } = put('你好小世国');
      await saved(lua('x=2', 'print("小你好")'));
      type(document, lua('x=2', 'print("小你")'));
      await clock.tick(1000);
      assert.deepStrictEqual([there(), changesSince()], [[more, moreData], []]);
      await saved(document.getText());
      assert.deepStrictEqual(there(), [holding('你小'), undefined]);
      await pulled('你小国');
      type(document, lua('x=2', 'print("小你大")'));
      await clock.tick(300);
      assert.deepStrictEqual(there(), [holding('你小大'), undefined]);
      await pulled('你小大国');
    });
  }

  // The controller's live story `moved` (m7 flow Ruling 72): a cart renamed outside VS Code is read as it is opened, then changed
  // and saved, and the cart of the old name is told gone before the save or after it.
  it('are made exact by a save in VS Code of a cart renamed outside it and read as it is opened', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")', 'print("游戏")'), 'lark-2.p8': lua('print("中国")'), 'lark.text.lua': holding('你好游戏中国') });
    const moved = stubUri('/ws/moved.p8'), text = textAt(A)!;
    writeCart(window, A, undefined);
    changeOnDisk(moved, text);
    await clock.tick(1000);
    const renamed = textAt(OWN), document = opened(moved);
    window.tell(moved);
    await clock.tick(100);
    type(document, text.replace('游戏', '中国'));
    saveDocument(document);
    await clock.tick(1000);
    assert.deepStrictEqual([renamed, textAt(OWN)], [holding('你好游戏中国'), holding('你好中国')]);
  });

  it('are made exact by a save in VS Code that comes before the cart of the old name is told gone', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")', 'print("游戏")'), 'lark-2.p8': lua('print("中国")'), 'lark.text.lua': holding('你好游戏中国') });
    const moved = stubUri('/ws/moved.p8'), text = textAt(A)!;
    // Both changes are reported, and the new cart is told at once, while the one that went is told some 300 ms later.
    changeOnDisk(A, undefined);
    writeCart(window, moved, text);
    await clock.tick(100);
    const document = opened(moved);
    type(document, text.replace('游戏', '中国'));
    saveDocument(document);
    await clock.tick(100);
    window.tell(A);
    await clock.tick(1000);
    assert.equal(textAt(OWN), holding('你好中国'));
  });

  // Save As in VS Code reaches the follow first by its save, and changes no character (m7 flow Rulings 42 and 72).
  it('are left as they are by Save As in VS Code of a cart, where they hold more than is wanted', async () => {
    await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好世界') });
    changesSince();
    const copy = stubUri('/ws/lark-backup.p8');
    changeOnDisk(copy, textAt(A));
    saveDocument(opened(copy));
    await clock.tick(1000);
    assert.deepStrictEqual([textAt(OWN), changesSince()], [holding('你好世界'), []]);
  });

  it('are not left where they hold more but lack the code for styles that the cart asks for', async () => {
    await started({ 'lark.p8': lua('print("\\^i你好")'), 'lark.text.lua': holding('你好世界') });
    const { text } = generatedFor(RECORD, ['"\\^i你好"']);
    assert.equal(textAt(OWN), fileText(recordLine(RECORD), inCode(text), '\n'));
  });

  // Wide, tall and pinball print have code of their own beside the other styles (m7 review F7).
  const holdingFor = (literal: string) => fileText(recordLine(RECORD), inCode(generatedFor(RECORD, [literal]).text), '\n');

  it('are not left where they hold more and the styles but lack the code for wide print that the cart asks for', async () => {
    await started({ 'lark.p8': lua('print("\\^w你好")'), 'lark.text.lua': holdingFor('"\\^i你好世界"') });
    assert.equal(textAt(OWN), holdingFor('"\\^w你好"'));
  });

  it('are left where they hold more and the code for wide print, which no cart asks for', async () => {
    await started({ 'lark.p8': lua('print("\\^i你好")'), 'lark.text.lua': holdingFor('"\\^w你好世界"') });
    assert.deepStrictEqual([textAt(OWN), writes()], [holdingFor('"\\^w你好世界"'), []]);
  });

  it('are written again with the code for wide print where it is typed into a cart that has the other styles', async () => {
    await started({ 'lark.p8': lua('print("\\^i你好")'), 'lark.text.lua': holdingFor('"\\^i你好"') });
    type(opened(A), lua('print("\\^i\\^w你好")'));
    await clock.tick(1000);
    assert.equal(textAt(OWN), holdingFor('"\\^i\\^w你好"'));
  });

  it('are written by the computer that has their font, and left by one that has another font of its file name', async () => {
    putFont(TEN, '/fonts2/sample-12.bdf');
    disk.set(A.toString(), encode(lua('print("你好")')));
    disk.set(OWN.toString(), encode(holding('你')));
    const other = await windowOn(['/fonts2/sample-12.bdf'], '/storage2');
    other.tell(A);
    await clock.tick(1000);
    const left = [textAt(OWN), (await shown(other)).fonts];
    const window = await windowOn(), texts: (string | undefined)[] = [];
    for (const text of ['你好', '你好世']) {
      disk.set(A.toString(), encode(lua(`print("${text}")`)));
      for (const { tell } of [other, window]) tell(A);
      await clock.tick(5000);
      texts.push(textAt(OWN));
    }
    assert.deepStrictEqual([left, texts, writes().length], [[holding('你'), [{ code: 1, name: 'sample-12.bdf', only: false, missing: [] }]], [holding('你好'), holding('你好世')], 2]);
  });

  it('are left by one window where the other holds a character that is not saved', async () => {
    const files = { 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') };
    const first = await started(files), document = opened(A);
    type(document, lua('print("你好世")'));
    await clock.tick(300);
    const typed = textAt(OWN);
    // The second window has no such document.
    document.isDirty = false;
    const second = await windowOn();
    second.tell(A);
    await clock.tick(5000);
    assert.deepStrictEqual([typed, textAt(OWN)], [holding('你好世'), holding('你好世')]);
    first.text.dispose();
  });

  it('read one cart\'s files and not those of 300 for a new character in one of them', async function () {
    this.timeout(20000);
    const names = Array.from({ length: 300 }, (_, k) => stubUri(`/ws/backups/lark-${k}.p8`)), own = stubUri('/ws/backups/lark.text.lua');
    const text = (k: number, more = '') => lua('#include lib.lua', `x=${k}`, `print("你好${more}")`);
    names.forEach((cart, k) => disk.set(cart.toString(), encode(text(k))));
    disk.set('file:///ws/backups/lib.lua', encode('y="世"\n'));
    disk.set(own.toString(), encode(holding('你')));
    const window = await windowOn();
    window.tell(...names);
    for (let k = 0; textAt(own) !== holding('你好世') && k < 100; k++) await clock.tick(300);
    const first = [textAt(own), host.fileReads.filter(read => read.path === '/ws/backups/lib.lua').length, host.fileReads.filter(read => read.path.endsWith('.p8')).length];
    host.fileReads = [];
    writeCart(window, names[7], text(7, '界'));
    await clock.tick(0);
    await window.text.inStep(uriOf(names[7]));
    const reads = host.fileReads.map(read => read.path).filter(read => read.startsWith('/ws/') && read !== own.path);
    assert.deepStrictEqual([first, textAt(own)], [[holding('你好世'), 1, 0], holding('你好世界')]);
    assert.ok(reads.length <= 2 && reads.every(read => read === '/ws/backups/lib.lua'), reads.join());
  });

  it('count no cart that is not at hand any more', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark-2.p8': lua('print("世界")'), 'lark.text.lua': holding('你好世界') });
    window.unknown.add(B.path);
    writeCart(window, A, lua('print("你好中")'));
    await clock.tick(0);
    assert.equal(textAt(OWN), holding('你好中'));
  });

  it('are in step once inStep settles, which Run asks for, whatever waits, and which fails for no cart', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    changeOnDisk(OWN, holding('你'));
    const document = opened(A);
    type(document, lua('print("你好世")'));
    saveDocument(document);
    await window.text.inStep(uriOf(A));
    const now = textAt(OWN);
    await window.text.inStep(uriOf('/elsewhere/other.p8'));
    host.writing = () => { throw new Error('the disk is full'); };
    changeOnDisk(OWN, holding('你'));
    await window.text.inStep(uriOf(A));
    // The step is tried again every second, and the log names the failure once.
    await clock.tick(5000);
    assert.equal(now, holding('你好世'));
    assert.ok(logged.length === 1 && logged[0].includes('the disk is full'), logged.join('\n'));
    logged.length = 0;
    host.writing = () => undefined;
    await clock.tick(1000);
    assert.equal(textAt(OWN), holding('你好世'));
  });

  it('follow the other carts where the reading of one fails, which the log says', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    // Nothing that is known to happen fails there, so an editor gives no text.
    host.documents.push({ uri: stubUri('/ws/odd.lua'), isDirty: true, getText: () => { throw new Error('odd'); } });
    writeCart(window, B, lua('#include odd.lua', 'print("世")'));
    writeCart(window, A, lua('print("你好界")'));
    await clock.tick(0);
    await window.text.inStep(uriOf(B));
    assert.equal(textAt(OWN), holding('你好界'));
    assert.ok(logged.length > 0 && logged.every(line => /lark-2\.p8 could not be read.*odd/.test(line)), logged.join('\n'));
    logged.length = 0;
  });

  it('hold no run up that asks while other carts are still read, neither one of a cart with text nor one of a cart without', async () => {
    const plain = stubUri('/ws/plain.p8'), names = Array.from({ length: 30 }, (_, k) => stubUri(`/ws/lark-${k}.p8`));
    disk.set(A.toString(), encode(lua('print("你好")')));
    disk.set(plain.toString(), encode(cartText([['__lua__', ['print("你好")']]])));
    disk.set(OWN.toString(), encode(holding('你')));
    names.forEach((cart, k) => {
      disk.set(cart.toString(), encode(lua(`#include slow-${k}.lua`, 'print("世")')));
      disk.set(`file:///ws/slow-${k}.lua`, encode('x=1\n'));
    });
    const window = await windowOn(), settled: string[] = [];
    // The files of the other carts lie where nothing answers.
    host.reading = file => (/slow/.test(file.path) ? new Promise<void>(() => undefined) : undefined);
    window.tell(...names, plain, A);
    await Promise.all([A, plain].map(cart => window.text.inStep(uriOf(cart)).then(() => settled.push(cart.path))));
    assert.deepStrictEqual([settled.sort(), textAt(OWN), host.fileReads.filter(({ path }) => /slow/.test(path)).length], [[A.path, plain.path], holding('你好'), 1]);
  });

  it('are worked for a run before those of other carts', async () => {
    const names = ['a', 'b', 'c', 'd'].map(name => stubUri(`/ws/${name}.p8`)), own = (name: string, text: string) => lua(text).replace('lark.text', `${name}.text`);
    const window = await started({
      ...Object.fromEntries(['a', 'b', 'c', 'd'].flatMap(name => [[`${name}.p8`, own(name, 'print("你")')], [`${name}.text.lua`, holding('你')]])),
    });
    names.forEach(cart => writeCart(window, cart, own(cart.path.slice(4, 5), 'print("好")')));
    await window.text.inStep(uriOf(names[3]));
    const first = writes();
    await clock.tick(0);
    assert.deepStrictEqual([first, writes().sort()], [['d.text.lua'], ['a', 'b', 'c', 'd'].map(name => `${name}.text.lua`)]);
  });

  it('are in step for a run whose cart was not told yet, as right after the start or after a save by PICO-8, and hold up none without text', async () => {
    const SHARED = stubUri('/ws/lib.p8'), plain = stubUri('/ws/plain.p8'), shared = (text: string) => cartText([['__lua__', [`x="${text}"`]]]);
    disk.set(A.toString(), encode(lua('#include lib.p8', 'print("你好")')));
    disk.set(SHARED.toString(), encode(shared('世')));
    disk.set(plain.toString(), encode(cartText([['__lua__', ['print("你好")']]])));
    disk.set(OWN.toString(), encode(holding('你')));
    const window = await windowOn();
    await Promise.all([A, plain, stubUri('/ws/none.p8')].map(cart => window.text.inStep(uriOf(cart))));
    const texts = [textAt(OWN)];
    window.tell(A, SHARED);
    await clock.tick(1000);
    for (const [cart, text] of [[A, lua('#include lib.p8', 'print("你好中")')], [SHARED, shared('界')]] as const) {
      window.restored.set(cart.path, text);
      changeOnDisk(cart, asSaved(text));
      await window.text.inStep(uriOf(A));
      texts.push(textAt(OWN));
    }
    assert.deepStrictEqual(texts, [holding('你好世'), holding('你好中世'), holding('你好中界')]);
  });

  it('are put right for a person who runs the cart, also where an older text came back time and again', async () => {
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好') });
    const texts: (string | undefined)[] = [];
    for (let k = 0; k < 3; k++) {
      changeOnDisk(OWN, holding('你'));
      await clock.tick(300);
      texts.push(textAt(OWN));
    }
    await window.text.inStep(uriOf(A));
    assert.deepStrictEqual([texts, textAt(OWN)], [[holding('你好'), holding('你'), holding('你')], holding('你好')]);
    assert.deepStrictEqual(logged.splice(0).map(line => line.replace(/^.* holds/, 'holds')),
      ['holds a text again that was already replaced once; it is left as it is until the code or its fonts change.']);
  });

  it('follow as a symbolic link to a file, and end with the service', async () => {
    host.links.add(OWN.toString());
    const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你') });
    const linked = textAt(OWN);
    const document = opened(A);
    type(document, lua('print("你好世")'));
    window.text.dispose();
    await clock.tick(1000);
    assert.deepStrictEqual([linked, textAt(OWN)], [holding('你好'), holding('你好')]);
  });

  describe('as a view shows them', () => {
    it('give each font with its size, its bytes and what it lacks, the tokens of the code, and the line that includes the file', async () => {
      putFont(TEN, '/ws/sample-10.bdf');
      const record: TextRecord = { fonts: [{ code: 2, file: 'sample-12.bdf', id: TWELVE.id }, { code: 1, file: 'sample-10.bdf', id: TEN.id, only: true }], default: 2 };
      const window = await started({ 'lark.p8': lua('print("你好龘")', 'print("\\^f1蛳字")'), 'lark.text.lua': holding('你', record) });
      const made = generate([{ code: 2, font: TWELVE.font, only: false }, { code: 1, font: TEN.font, only: true }], wanted(['"你好龘"', '"\\^f1蛳字"'], [2, 1]));
      assert.deepStrictEqual(await shown(window), {
        fonts: [
          { code: 1, name: 'sample-10.bdf', size: 10, only: true, bytes: made.fonts[1].bytes, missing: ['蛳'] },
          { code: 2, name: 'sample-12.bdf', size: 12, only: false, bytes: made.fonts[0].bytes, missing: ['龘'] },
        ],
        default: 2, canAdd: true, texts: [], file: { name: 'lark.text.lua', line: 5 }, tokens: countTokens(inCode(made.text)),
      });
    });

    it('give the fonts of the record before the first step, and no numbers, and a cart without a font the room of its code', async () => {
      disk.set(A.toString(), encode(lua('print("你好")')));
      disk.set(OWN.toString(), encode(holding('你好')));
      const window = await windowOn();
      const before = await shown(window), none = await window.text.shown(uriOf(A), cartText([['__lua__', ['x=1']]]));
      assert.deepStrictEqual([before, none], [
        { fonts: [{ code: 1, name: 'sample-12.bdf', size: 12, only: false, missing: [] }], default: 1, canAdd: true, texts: [], file: { name: 'lark.text.lua', line: 5 } },
        { fonts: [], canAdd: true, texts: [], room: { own: sizeOf('x=1').bytes, text: 0, runs: [], tokens: { own: countTokens('x=1'), text: 0 }, stores: false } },
      ]);
    });

    it('give the room of the code of a cart without a font with the files that it includes, and are told again as one changes', async () => {
      const cart = cartText([['__lua__', ['#include lib.lua', 'x=1']]]);
      const window = await started({ 'lark.p8': cart, 'lib.lua': 'y=2\n' }), told: string[] = [];
      window.text.onDidChange((changed: vscode.Uri) => told.push(changed.path));
      const before = (await window.text.shown(uriOf(A), cart)).room!, again = (await window.text.shown(uriOf(A), cart)).room!;
      type(opened(LIB), `y=2\n${'z=3\n'.repeat(40)}`);
      await clock.tick(1000);
      const after = (await window.text.shown(uriOf(A), cart)).room!;
      assert.deepStrictEqual([told, again, [before.text, after.text], after.own > before.own], [[A.path], before, [0, 0], true]);
    });

    it('give in the room the tokens of the cart\'s own code and of the generated code, and of the own code alone without a font', async () => {
      const window = await started({ 'lark.p8': lua('print("你好")', 'x=1'), 'lark.text.lua': holding('你好') });
      const { tokens, room } = await window.text.shown(uriOf(A), textAt(A)!);
      const none = await window.text.shown(uriOf('/ws/other.p8'), cartText([['__lua__', ['-- other', 'print("你好")', 'x=1']]]));
      const own = countTokens('print("你好")\nx=1');
      assert.deepStrictEqual([tokens, room!.tokens, none.room!.tokens], [countTokens(holding('你好')), { own, text: tokens }, { own, text: 0 }]);
    });

    it('tell a cart over 8,192 tokens with its text over in tokens alone, by as many as it is', async () => {
      const text = countTokens(holding('你好')), print = countTokens('print("你好")');
      // A line has three tokens: with the most lines that fit, the cart is at most two under the limit, and one line more is over.
      const most = Math.floor((8192 - text - print) / 3), cart = (lines: number) => lua('print("你好")', ...Array<string>(lines).fill('x=1'));
      const window = await started({ 'lark.p8': cart(most), 'lark.text.lua': holding('你好') });
      const fits = (await window.text.shown(uriOf(A), textAt(A)!)).over;
      writeCart(window, A, cart(most + 1));
      await clock.tick(1000);
      const { over, room } = await window.text.shown(uriOf(A), textAt(A)!);
      assert.deepStrictEqual([fits, over, room!.tokens], [undefined, { tokens: print + 3 * (most + 1) + text - 8192 }, { own: print + 3 * (most + 1), text }]);
    });

    it('can take no more than nine fonts', async () => {
      const record: TextRecord = { fonts: Array.from({ length: 9 }, (_, k) => ({ code: k + 1, file: 'sample-12.bdf', id: TWELVE.id })), default: 1 };
      const window = await started({ 'lark.p8': lua('print("你好")'), 'lark.text.lua': holding('你好', record) });
      const { canAdd, fonts } = await shown(window);
      assert.deepStrictEqual([canAdd, fonts.length], [false, 9]);
    });

    it('are told to the views of every cart that includes them, once for each change of what shows', async () => {
      const window = await started({ 'lark.p8': lua('print("你好")'), 'lark-2.p8': lua('x=1'), 'lark.text.lua': holding('你好') });
      const told: string[] = [];
      window.text.onDidChange((cart: vscode.Uri) => told.push(cart.path));
      const after = async (run: () => void) => {
        run();
        await clock.tick(2000);
        return told.splice(0).sort();
      };
      assert.deepStrictEqual([
        await after(() => writeCart(window, A, lua('print("你好世")'))),
        await after(() => writeCart(window, A, lua('y=2', 'print("你好世")'))),
        await after(() => putFont(EIGHT, '/fonts/sample-12.bdf')),
        await after(() => changeOnDisk(OWN, undefined)),
      ], [[B.path, A.path], [], [B.path, A.path], []]);
    });

    // m7 review F2: the page of a cart shows the glyph data of its own characters, not of those of the other carts of its file.
    it('show the glyph data of a cart\'s own characters as they change, also where the file that it shares stays as it is', async () => {
      const files = { 'lark.p8': lua('print("你好")'), 'lark-2.p8': lua('print("世界")'), 'lark.text.lua': holding('你好世界') };
      for (const [file, text] of Object.entries(files)) disk.set(`file:///ws/${file}`, encode(text));
      // Both carts are open from the start, as their views are.
      const [document] = [opened(A), opened(B)], window = await started(files), told: string[] = [];
      window.text.onDidChange((cart: vscode.Uri) => told.push(cart.path));
      type(document, lua('print("你好世")'));
      await clock.tick(1000);
      const { fonts: [{ bytes }] } = await window.text.shown(uriOf(A), document.getText());
      assert.deepStrictEqual([writes(), told, bytes], [[], [A.path], generatedFor(RECORD, ['"你好世"']).fonts[0].bytes]);
    });
  });

  // m7 review F2: the export of a cart carries the glyphs of its own characters, in the form in the code.
  it('give the export of a cart the text of its own characters for each file that it includes, and none where a font is not found', async () => {
    const files = { 'lark.p8': lua('print("你好")'), 'lark-2.p8': lua('print("世界")') }, two = recordOf(TWELVE, TEN);
    const ownTexts = async (window: Window, cart: typeof A) => [...await window.text.ownTexts(uriOf(cart))].map(([file, text]) => [file.replace(/\\/g, '/'), text]);
    const window = await started({ ...files, 'lark.text.lua': holding('你好世界') });
    assert.deepStrictEqual([await ownTexts(window, A), await ownTexts(window, B), textAt(OWN)], [[[OWN.path, holding('你好')]], [[OWN.path, holding('世界')]], holding('你好世界')]);
    window.text.dispose();
    const without = await started({ ...files, 'lark.text.lua': holding('你好世界', two) });
    assert.deepStrictEqual(await ownTexts(without, A), []);
  });
});

describe('the two forms of the generated files', () => {
  const clock = textHooks();
  // The sizes of the cart's own code at which its sum with the generated code for 你好 is the number named.
  const added = bytesAdded('你好'), TEXT = ['print("你好")'];
  const game = (sum: number, lines: readonly string[] = TEXT, seed = 1) => lua(...gameOf(sum - added, lines, seed));
  const there = () => [textAt(OWN), textAt(DATA)], inCodeForm = [holding('你好'), undefined];
  const besideForm = (characters = '你好', reloads = false) => Object.values(holdingBeside(characters, reloads));
  const CHARACTERS = '一七三上下不世两个中为主之乙九也了二于五产人他以们会体作你使光八六出分到制力加动化十发可同后和四国在地多大好如始子字学定实家对小就工年';

  // A window with the cart and what is there of its files, once their first step has passed.
  async function started(cart: string, files: (string | undefined)[], others: Record<string, string> = {}): Promise<Window> {
    const [code, data] = files;
    const all = { 'lark.p8': cart, ...others, ...(code === undefined ? {} : { 'lark.text.lua': code }), ...(data === undefined ? {} : { 'lark.text.p8': data }) };
    for (const [file, text] of Object.entries(all)) disk.set(`file:///ws/${file}`, encode(text));
    const window = await windowOn();
    window.tell(...Object.keys(all).filter(file => /\.p8$/.test(file)).map(file => stubUri(`/ws/${file}`)));
    await clock.tick(1000);
    return window;
  }
  async function told(window: Window, cart: string | undefined, file = A): Promise<(string | undefined)[]> {
    writeCart(window, file, cart);
    await clock.tick(0);
    return there();
  }

  it('put the data beside the code over 15,460 bytes and back under 15,000, and leave the form as it is between', async () => {
    const window = await started(game(14000), inCodeForm);
    assert.deepStrictEqual([there(), changesSince()], [inCodeForm, []]);
    // Whether a Lua file names a data file that is not there, before each write and deletion and at the end.
    const bare: boolean[] = [], look = () => { bare.push(formOf(textAt(OWN)!) === 'beside' && textAt(DATA) === undefined); };
    const { writing, deleting } = host;
    host.writing = file => { look(); writing(file); };
    host.deleting = file => { look(); deleting(file); };
    const forms: [number, (string | undefined)[], string[]][] = [
      [15460, inCodeForm, []], [15461, besideForm(), ['lark.text.p8', 'lark.text.lua']], [15200, besideForm(), []], [15000, besideForm(), []],
      [14999, inCodeForm, ['lark.text.lua', '-lark.text.p8']], [15200, inCodeForm, []],
    ];
    for (const [sum, files, changes] of forms) assert.deepStrictEqual([await told(window, game(sum)), changesSince()], [files, changes], `${sum}`);
    await clock.tick(1000);
    look();
    assert.deepStrictEqual([there(), changesSince(), bare.includes(true)], [inCodeForm, [], false]);
  });

  it('put the data beside the code over 65,000 characters too, and back under 64,000', async () => {
    // One letter over and over takes next to no bytes.
    const others = sizeOf(`${holding('你好')}\n\n`).characters + sizeOf(`-- lark\n\n${TEXT[0]}\n--`).characters;
    const long = (sum: number) => lua(...TEXT, `--${'x'.repeat(sum - others)}`);
    const window = await started(long(60000), inCodeForm), forms: boolean[] = [];
    for (const sum of [65000, 65001, 64000, 63999]) forms.push((await told(window, long(sum)))[1] !== undefined);
    assert.deepStrictEqual(forms, [false, true, true, false]);
  });

  it('change the data in both files, the data file first and nothing between', async () => {
    const window = await started(game(15500), besideForm());
    assert.deepStrictEqual(changesSince(), []);
    assert.deepStrictEqual([await told(window, game(15500, ['print("你好世界")'])), changesSince()], [besideForm('你好世界'), ['lark.text.p8', 'lark.text.lua']]);
  });

  it('make again a data file or a Lua file that a crash left as NUL bytes, as their own (m7 flow Task 10)', async () => {
    const [code, data] = besideForm();
    for (const left of [[code, '\0'.repeat(data!.length)], ['\0'.repeat(code!.length), data]]) {
      const window = await started(game(15500), left);
      assert.deepStrictEqual(there(), besideForm());
      window.text.dispose();
    }
  });

  it('keep the data that the Lua file reads where the Lua file cannot be written', async () => {
    const window = await started(game(15500), besideForm()), { writing } = host;
    host.writing = file => {
      writing(file);
      if (file.path === OWN.path) throw new Error('in use');
    };
    const held = await told(window, game(15500, ['print("你好世界")']));
    assert.deepStrictEqual([held, logged.splice(0).map(line => /lark\.text\.lua could not be kept in step.*in use/.test(line))], [besideForm(), [true]]);
    host.writing = writing;
    await clock.tick(1000);
    assert.deepStrictEqual(there(), besideForm('你好世界'));
  });

  it('are in step where git has given the data file other line breaks', async () => {
    const [code, data] = besideForm();
    const crlf = [code!.replace(/\n/g, '\r\n'), data!.replace(/\n/g, '\r\n')];
    await started(game(15500), crlf);
    assert.deepStrictEqual([there(), changesSince()], [crlf, []]);
  });

  it('keep the data in the code where the carts lie in several folders or the developer wrote a file of the data file\'s name', async () => {
    const sub = stubUri('/ws/levels/lark.p8'), other = cartText([['__lua__', ['#include ../lark.text.lua']]]);
    const window = await started(game(15800), inCodeForm, { 'levels/lark.p8': other });
    const folders = [there(), changesSince()];
    const one = await told(window, undefined, sub);
    changesSince();
    const two = [await told(window, other, sub), changesSince()];
    await told(window, undefined, sub);
    const byHand = cartText([['__lua__', ['x=1']]]);
    changeOnDisk(DATA, byHand);
    await clock.tick(300);
    changesSince();
    const own = [await told(window, game(15900)), changesSince()];
    assert.deepStrictEqual([folders, one, two, own], [[inCodeForm, []], besideForm(), [inCodeForm, ['lark.text.lua', '-lark.text.p8']], [[holding('你好'), byHand], []]]);
  });

  it('name the data file by its path from the folder of the carts', async () => {
    const cart = game(15500).replace('#include lark.text.lua', '#include text/lark.text.lua');
    await started(cart, inCodeForm, { 'text/lark.text.lua': holding('你好') });
    const { lua: code, data } = holdingBeside('你好');
    assert.deepStrictEqual([textAt(stubUri('/ws/text/lark.text.lua')), textAt(stubUri('/ws/text/lark.text.p8')), there()],
      [code.replaceAll('lark.text.p8', 'text/lark.text.p8'), data, inCodeForm]);
  });

  it('keep the data out of a reload where the code of a cart names it, in whichever cart, but for a comment', async () => {
    const window = await started(game(15500), besideForm());
    const other = lua('function again() reload() end');
    assert.deepStrictEqual([await told(window, other, B), await told(window, lua('-- reload()'), B)], [besideForm('你好', true), besideForm()]);
    assert.deepStrictEqual(await told(window, game(15500, [...TEXT, 'reload(0,0,0x2000)'])), besideForm('你好', true));
  });

  it('are right again where the data file is deleted, emptied or damaged by hand, however often', async () => {
    const window = await started(game(15500), besideForm()), [code, data] = besideForm();
    for (const text of [undefined, '', data!.slice(0, data!.length / 2), undefined, '', data!.replace('__gfx__\n', '__gfx__\n<<<<<<< HEAD\n')]) {
      changeOnDisk(DATA, text);
      await clock.tick(300);
      assert.deepStrictEqual(there(), [code, data]);
    }
    // Where the Lua file is gone, the data file tells the form that it had.
    await told(window, game(15200));
    changeOnDisk(OWN, undefined);
    await clock.tick(300);
    assert.deepStrictEqual(there(), [code, data]);
  });

  it('take the form that what they hold needs where that is more than is wanted, and keep it', async () => {
    // With the two characters that the cart wants of them the sum would be under what takes the data back into the code.
    const codes = [...Buffer.from(TWELVE.bytes).toString('latin1').matchAll(/^ENCODING (\d+)/gm)].map(([, code]) => Number(code));
    const MANY = String.fromCodePoint(...codes.filter(code => code >= 0x4e00)), own = 15461 - bytesAdded(MANY);
    assert.ok(own + added < 15000, `${own + added}`);
    await started(lua(...gameOf(9000, TEXT)), [holding(MANY), undefined]);
    const left = [there(), changesSince()], document = opened(A);
    type(document, lua(...gameOf(own - 1, TEXT)));
    await clock.tick(300);
    const under = [there(), changesSince()];
    type(document, lua(...gameOf(own, TEXT)));
    await clock.tick(300);
    const over = [there(), changesSince()];
    // Back under the limit they stay, until a character changes.
    type(document, lua(...gameOf(9000, TEXT)));
    await clock.tick(300);
    const back = [there(), changesSince()];
    assert.deepStrictEqual([left, under, over, back],
      [[[holding(MANY), undefined], []], [[holding(MANY), undefined], []], [besideForm(MANY), ['lark.text.p8', 'lark.text.lua']], [besideForm(MANY), []]]);
    type(document, lua('print("你好世")'));
    saveDocument(document);
    await clock.tick(1000);
    assert.deepStrictEqual(there(), [holding('你好世'), undefined]);
  });

  describe('of a text whose data takes several files', () => {
    const RECORDED = recordOf(NOISE), NAMES = ['lark.text.lua', 'lark.text.p8', 'lark.text2.p8', 'lark.text3.p8'];
    const all = () => NAMES.map(name => textAt(stubUri(`/ws/${name}`)));
    const cart = (count: number) => lua(`print("${chinese(count)}")`);
    // The files for so many characters, as many as they need.
    function filesFor(count: number): (string | undefined)[] {
      const { code, memories } = beside(generatedFor(RECORDED, [`"${chinese(count)}"`]).text, number => dataName(NAMES[0], number), false);
      return NAMES.map((_, k) => (k === 0 ? fileText(recordLine(RECORDED), code, '\n') : memories[k - 1] && dataCart(memories[k - 1])));
    }
    const count = (files: readonly unknown[]) => files.filter(file => file !== undefined).length - 1;
    async function opens(cartText: string, files: readonly (string | undefined)[]): Promise<Window> {
      putFont(NOISE, '/fonts/noise.bdf');
      disk.set(A.toString(), encode(cartText));
      files.forEach((text, k) => { if (text !== undefined) disk.set(`file:///ws/${NAMES[k]}`, encode(text)); });
      const window = await windowOn(['/fonts/noise.bdf']);
      window.tell(A);
      await clock.tick(1000);
      return window;
    }
    const saves = async (document: ReturnType<typeof opened>, text: string) => {
      type(document, text);
      saveDocument(document);
      await clock.tick(1000);
      return [all(), changesSince()];
    };

    it('they are as many as it needs, which comes and goes with the text, and none is taken for a cart', async () => {
      const [one, two, three] = [450, 600, 1100].map(filesFor);
      assert.deepStrictEqual([one, two, three].map(count), [1, 2, 3]);
      await opens(cart(450), one);
      const opening = [all(), changesSince()], document = opened(A);
      assert.deepStrictEqual(opening, [one, []]);
      assert.deepStrictEqual(await saves(document, cart(600)), [two, ['lark.text.p8', 'lark.text2.p8', 'lark.text.lua']]);
      // The first is full, and the characters added come after its own.
      assert.deepStrictEqual(await saves(document, cart(1100)), [three, ['lark.text2.p8', 'lark.text3.p8', 'lark.text.lua']]);
      assert.deepStrictEqual(await saves(document, cart(450)), [one, ['lark.text.p8', 'lark.text.lua', '-lark.text3.p8', '-lark.text2.p8']]);
      assert.deepStrictEqual((await saves(document, lua('print("一")')))[1], ['lark.text.lua', '-lark.text.p8']);
    });

    it('they are right again where one is deleted, emptied or damaged by hand, and one that a crash left over goes', async () => {
      const files = filesFor(600);
      const window = await opens(cart(600), [...files.slice(0, 3), filesFor(1100)[3]]);
      assert.deepStrictEqual([all(), changesSince()], [files, ['-lark.text3.p8']]);
      for (const k of [1, 2]) {
        for (const text of [undefined, '', files[k]!.slice(0, files[k]!.length / 2)]) {
          changeOnDisk(stubUri(`/ws/${NAMES[k]}`), text);
          await clock.tick(300);
          assert.deepStrictEqual([all(), changesSince()], [files, [NAMES[k]]]);
        }
      }
      // A person who runs the cart has them put right at once.
      changeOnDisk(stubUri('/ws/lark.text2.p8'), undefined);
      await window.text.inStep(uriOf(A));
      assert.deepStrictEqual(all(), files);
    });

    it('the data stays in the code where the developer wrote a cart under one of the names that it needs, and beside where it needs none of these', async () => {
      const byHand = cartText([['__lua__', ['x=1']]]), one = filesFor(450), inTheCode = (count: number) => holding(chinese(count), RECORDED);
      await opens(cart(450), [...one.slice(0, 2), byHand]);
      const unneeded = [all(), changesSince()], document = opened(A);
      assert.deepStrictEqual(unneeded, [[...one.slice(0, 2), byHand, undefined], []]);
      assert.deepStrictEqual(await saves(document, cart(600)), [[inTheCode(600), undefined, byHand, undefined], ['lark.text.lua', '-lark.text.p8']]);
      // One whose number comes after a gap is not written over either.
      changeOnDisk(stubUri('/ws/lark.text2.p8'), undefined);
      changeOnDisk(stubUri('/ws/lark.text3.p8'), byHand);
      await clock.tick(300);
      assert.deepStrictEqual([all(), changesSince()], [[...filesFor(600).slice(0, 3), byHand], ['lark.text.p8', 'lark.text2.p8', 'lark.text.lua']]);
      assert.deepStrictEqual(await saves(document, cart(1100)), [[inTheCode(1100), undefined, undefined, byHand], ['lark.text.lua', '-lark.text2.p8', '-lark.text.p8']]);
    });

    it('those that version 0.2.0 wrote, with a rest in the code, are written anew, and stay while the font is not found', async () => {
      const { text } = generatedFor(RECORDED, [`"${chinese(600)}"`]), old = [fileText(recordLine(RECORDED), withRest(text, 'lark.text.p8'), '\n'), filesFor(600)[1]];
      const window = await opens(cart(600), old);
      assert.deepStrictEqual([all(), changesSince()], [filesFor(600), ['lark.text2.p8', 'lark.text.lua']]);
      window.text.dispose();
      for (const name of NAMES) disk.delete(`file:///ws/${name}`);
      disk.delete('file:///fonts/noise.bdf');
      const files = [...old, undefined, undefined];
      files.forEach((text, k) => { if (text !== undefined) disk.set(`file:///ws/${NAMES[k]}`, encode(text)); });
      const without = await windowOn([], '/storage2');
      without.tell(A);
      await clock.tick(1000);
      const { fonts, tokens } = await without.text.shown(uriOf(A), textAt(A)!);
      assert.deepStrictEqual([all(), changesSince(), fonts.map(({ name }) => name), tokens], [files, [], ['noise.bdf'], countTokens(old[0]!)]);
    });
  });

  it('go beside once the sizes of many carts are known, one after the other', async () => {
    const others = Object.fromEntries(Array.from({ length: 7 }, (_, k) => [`lark-${k}.p8`, game(k === 5 ? 15500 : 15100, TEXT, k + 2)]));
    const window = await started(game(15100), inCodeForm, others);
    assert.deepStrictEqual([there(), changesSince()], [besideForm(), ['lark.text.p8', 'lark.text.lua']]);
    // A cart of a hundred is typed into, and the others are known.
    assert.deepStrictEqual([await told(window, undefined, stubUri('/ws/lark-5.p8')), await told(window, game(14000))], [besideForm(), besideForm()]);
    for (const k of [0, 1, 2, 3, 4, 6]) await told(window, undefined, stubUri(`/ws/lark-${k}.p8`));
    assert.deepStrictEqual(there(), inCodeForm);
  });

  // m7 review F2: the file holds the characters of both carts, the page of each cart those of its own, and the tokens of the file.
  it('give each of two carts that share a file the glyph data, the shares, the missing characters and the room of its own characters', async () => {
    const window = await started(game(15500), besideForm('你好世界龘'), { 'lark-2.p8': lua('print("世界龘")') });
    for (const cart of [A, B]) opened(cart);
    const [a, b] = await Promise.all([A, B].map(cart => window.text.shown(uriOf(cart), textAt(cart)!)));
    const numbers = ({ tokens, fonts, room }: TextShown) => [tokens, fonts.map(font => [font.bytes, font.missing]), room!.runs];
    const own = (characters: string, missing: string[]) => {
      const { text, fonts } = generatedFor(RECORD, [`"${characters}"`]);
      return [countTokens(textAt(OWN)!), [[fonts[0].bytes, missing]], [{ address: 0, length: text.stream.length }]];
    };
    assert.deepStrictEqual([there(), numbers(a), numbers(b)], [besideForm('你好世界龘'), own('你好', []), own('世界龘', ['龘'])]);
  });

  describe('and the bytes that a cart lacks in its export', () => {
    const LINES = [`print("${CHARACTERS}")`], inside = bytesAdded(CHARACTERS), { text } = generatedFor(RECORD, [`"${CHARACTERS}"`]);
    // What the generated code adds to the cart's where the blank sheet of the cart takes its data.
    const outside = sizeOf(`${fileText(recordLine(RECORD), packed(text, [{ address: 0, length: text.stream.length }], false), '\n')}\n\n`).bytes;
    // What it adds where a further cart takes the data.
    const apartFor = (characters: string) =>
      sizeOf(`${fileText(recordLine(RECORD), beside(generatedFor(RECORD, [`"${characters}"`]).text, () => 'lark.text.p8', false).code, '\n')}\n\n`).bytes;
    const apart = apartFor(CHARACTERS);
    const large = (own: number, lines = LINES) => lua(...gameOf(own, lines));
    // The sections of a cart without a blank part: no row of the sheet, the flags or the map is free of data, nor an sfx.
    const FULL: [string, string[]][] = [
      ['__gfx__', Array.from({ length: 128 }, () => '1'.repeat(128))], ['__gff__', Array.from({ length: 2 }, () => '01'.repeat(128))],
      ['__map__', Array.from({ length: 32 }, () => '01'.repeat(128))], ['__sfx__', Array.from({ length: 64 }, () => `00100000${'18050'.repeat(32)}`)],
    ];
    const withSections = (cart: string, sections: [string, string[]][]) => cart + sections.flatMap(([name, rows]) => [name, ...rows]).join('\n') + '\n';
    // The blank part of a cart without sections that takes the data, the first of its sheet.
    const blank = [{ address: 0, length: text.stream.length }];
    const bytes = (over: number) => ({ bytes: over });
    // How far a shown text is over what PICO-8 exports of any kind, or over what one cart takes.
    const limits = ({ over, beyond }: TextShown) => ({ ...(over && { over }), ...(beyond && { beyond }) });

    it('are told where its blank parts do not take the data, as those that one cart lacks where a further cart takes it, and not where they do or where the code has room', async () => {
      assert.ok(inside - apart > 500 && apart > outside, `${[inside, apart, outside]}`);
      const window = await started(large(1000), besideForm(CHARACTERS)), document = opened(A), told: unknown[][] = [];
      // With the data in the code the cart takes: less than it can; a byte more; as much as fits without it; 7 bytes more.
      for (const own of [CODE_BYTES - inside, CODE_BYTES - inside + 1, CODE_BYTES - outside, CODE_BYTES - outside + 7]) {
        const cart = large(own);
        type(document, cart);
        await clock.tick(300);
        told.push(await Promise.all([cart, withSections(cart, FULL)].map(async shown => limits(await window.text.shown(uriOf(A), shown)))));
      }
      assert.deepStrictEqual(told, [[{}, {}], [{}, { beyond: bytes(1) }], [{}, { over: bytes(apart - outside) }], [{ over: bytes(7) }, { over: bytes(apart - outside + 7) }]]);
    });

    it('give the room that the text takes: in the code where it has room, else in the blank parts that the export fills, else with a further cart', async () => {
      const window = await started(large(1000), [holding(CHARACTERS), undefined]), document = opened(A), rooms: unknown[] = [];
      // With the data in the code the cart takes 200 bytes less than it can, under 15,460, where the data stays in the code, and a
      // byte more than it can.
      for (const own of [CODE_BYTES - inside - 200, CODE_BYTES - inside + 1]) {
        const cart = large(own);
        type(document, cart);
        await clock.tick(300);
        for (const shown of [cart, withSections(cart, FULL)]) {
          const numbers = await window.text.shown(uriOf(A), shown), { own, text, runs } = numbers.room!;
          rooms.push([own, text, runs, limits(numbers)]);
        }
      }
      const own = CODE_BYTES - inside - 200;
      assert.deepStrictEqual(rooms, [[own, inside, [], {}], [own, inside, [], {}], [own + 201, outside, blank, {}], [own + 201, apart, [], { beyond: bytes(1) }]]);
    });

    it('show a file beside the cart packed, where its data would fit the code, as the export packs it (m7 review F6)', async () => {
      const window = await started(large(1000), [holding(CHARACTERS), undefined]), document = opened(A), rooms: unknown[] = [];
      // With the data in the code the cart takes 50 bytes less than it can, over 15,460, where the data goes beside the code; 15,200,
      // where it stays there; and 14,999, where it comes back.
      for (const sum of [CODE_BYTES - 50, 15200, 14999]) {
        const cart = large(sum - inside);
        type(document, cart);
        await clock.tick(300);
        const { room, over } = await window.text.shown(uriOf(A), cart);
        rooms.push([there(), room!.text, room!.runs, over]);
      }
      assert.deepStrictEqual(rooms, [
        [besideForm(CHARACTERS), outside, blank, undefined], [besideForm(CHARACTERS), outside, blank, undefined], [[holding(CHARACTERS), undefined], inside, [], undefined],
      ]);
    });

    // m7 review F2: the characters that the file holds and the cart does not want are no text of the cart, which its export leaves
    // out; PICO-8 runs the file as it stands.
    it('are counted with the cart\'s own characters where the file holds more, and its tokens with what the file holds', async () => {
      // A byte more than a cart without a blank part takes with the data of its own characters in its code.
      const window = await started(large(CODE_BYTES - added + 1, TEXT), besideForm(CHARACTERS)), [code] = besideForm(CHARACTERS);
      opened(A);
      const numbers = await window.text.shown(uriOf(A), withSections(textAt(A)!, FULL)), { fonts, tokens, room } = numbers;
      assert.deepStrictEqual([there(), fonts[0].bytes, tokens, room!.text, limits(numbers)],
        [besideForm(CHARACTERS), generatedFor(RECORD, ['"你好"']).fonts[0].bytes, countTokens(code!), apartFor('你好'), { beyond: bytes(1) }]);
    });

    // The file is not worked out again on a computer without its font, and is counted as it stands there (m7 flow Ruling 59).
    it('are counted with what the file holds as it stands where its font is not found, as its tokens are', async () => {
      const [code, data] = besideForm(CHARACTERS);
      for (const [file, text] of [['lark.p8', large(CODE_BYTES - outside + 7, TEXT)], ['lark.text.lua', code], ['lark.text.p8', data]]) disk.set(`file:///ws/${file}`, encode(text!));
      const window = await windowOn([]);
      window.tell(A, DATA);
      await clock.tick(1000);
      opened(A);
      const { fonts, tokens, over } = await window.text.shown(uriOf(A), textAt(A)!);
      assert.deepStrictEqual([there(), fonts.map(({ size }) => size), tokens, over], [[code, data], [undefined], countTokens(code!), bytes(7)]);
      const { more } = await window.text.shown(uriOf(A), large(1000));
      assert.equal(more, undefined);
    });

    it('are none while the cart holds more text, of which the page says how much: less with a larger code, and without a blank part', async () => {
      const window = await started(large(1000), besideForm(CHARACTERS)), document = opened(A), shown: (number | undefined)[] = [];
      const carts = [large(1000), large(9000), withSections(large(9000), FULL), large(CODE_BYTES - outside), large(CODE_BYTES - outside + 7), withSections(large(CODE_BYTES - inside + 1), FULL)];
      for (const cart of carts) {
        type(document, cart);
        await clock.tick(300);
        const { more, over, beyond } = await window.text.shown(uriOf(A), cart);
        assert.equal(more === undefined, over !== undefined || beyond !== undefined);
        shown.push(more);
      }
      const [small, large9, full, last, ...none] = shown;
      assert.ok(small! > 5500 && small! < 7500 && large9! > 2000 && large9! < 3000 && full! < large9! && full! > 500, `${shown}`);
      assert.deepStrictEqual([last, none], [0, [undefined, undefined]]);
    });

    it('give a cart whose code names cstore no blank part, and say so, as of a cart without a font', async () => {
      const window = await started(large(CODE_BYTES - outside - 50, [...LINES, 'cstore(0,0,64)']), besideForm(CHARACTERS));
      opened(A);
      const { room } = await window.text.shown(uriOf(A), textAt(A)!);
      const none = (await window.text.shown(uriOf('/ws/other.p8'), cartText([['__lua__', ['cstore(0,0,64)']]]))).room;
      assert.deepStrictEqual([room!.runs, room!.stores, none!.runs, none!.stores], [[], true, [], true]);
    });

    it('are those without a blank part where the code names cstore, and are told again as code is typed', async () => {
      const window = await started(large(CODE_BYTES - outside - 50), besideForm(CHARACTERS)), document = opened(A), told: string[] = [];
      window.text.onDidChange((cart: vscode.Uri) => told.push(cart.path));
      const after = async (own: number, lines: string[]) => {
        const cart = large(own, lines);
        type(document, cart);
        await clock.tick(300);
        return [limits(await window.text.shown(uriOf(A), cart)), told.splice(0)];
      };
      const own = CODE_BYTES - outside - 50, less = CODE_BYTES - apart, saves = [...LINES, 'cstore(0,0,64)'], commented = [...LINES, '-- cstore(0,0,64)'];
      assert.deepStrictEqual([await after(own, saves), await after(less, saves), await after(own, commented)],
        [[{ over: bytes(apart - outside - 50) }, [A.path]], [{ beyond: bytes(inside - apart) }, [A.path]], [{}, [A.path]]]);
    });

    it('count the function that a cart whose code names reload gets', async () => {
      const lines = [...LINES, 'reload(0,0,64)'], window = await started(large(CODE_BYTES - outside, lines), besideForm(CHARACTERS, true));
      opened(A);
      const { over } = await window.text.shown(uriOf(A), textAt(A)!);
      assert.ok(over?.bytes !== undefined && over.bytes > 100 && over.bytes < 400 && over.tokens === undefined, JSON.stringify(over));
    });
  });
});
