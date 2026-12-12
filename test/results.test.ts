// The stub goes first, so that the strings below find it in place of the vscode module.
import { translated } from './vscodeStub';
import * as assert from 'assert';
import * as fs from 'fs';
import { detectSongs } from '../src/analysis/music';
import { analyzeSound } from '../src/analysis/usage';
import type { ImageClip } from '../src/art/clip';
import type { Call, CartCode } from '../src/code/ls';
import { deleteSong, moveSfx, moveSong, orphans, swapSongs } from '../src/sound/arrange';
import type { ArrangeResult, Arranged } from '../src/sound/arrange';
import { callsTo, renumberCalls, unnumberedCalls } from '../src/sound/codeEdits';
import { makeClip, paste, replace } from '../src/sound/paste';
import type { PasteInto, PasteResult, Pasted, SoundClip } from '../src/sound/paste';
import type { Action, Refusal } from '../src/sound/refusal';
import { codeSlots } from '../src/sound/slots';
import { format, partText } from '../src/view/describe';
import type { InfoPart } from '../src/view/describe';
import type { OperationResult, SoundTarget } from '../src/view/protocol';
import { wordEditRefusal, wordImageCopy, wordImageRefusal, wordPaletteResult, wordResult } from '../src/view/results';
import type { CodeNote, ImageRefusal, Outcome, PaletteOutcome, ResultStrings } from '../src/view/results';
import { resultStrings } from '../src/view/strings';
import { codeOf, memoryOf, musicRows, repoFile, sfxLine, sfxRows, span } from './helpers';

const en = resultStrings();
const zh = translated(JSON.parse(fs.readFileSync(repoFile('l10n', 'bundle.l10n.zh-cn.json'), 'utf8')), resultStrings);

const lines = (r: OperationResult, strings: ResultStrings) => [
  r.summary + (r.call ? ' ' + r.call : ''),
  r.changed.map(part => partText(part, strings)).join(' · '),
  r.notes.map(part => partText(part, strings)).join(' · '),
];

// The result of an outcome in both languages, which differ only in their words.
function word(outcome: Outcome, id = 7): { en: OperationResult; zh: OperationResult } {
  return { en: wordResult(id, outcome, en), zh: wordResult(id, outcome, zh) };
}

function says(outcome: Outcome, english: string[], chinese: string[]): OperationResult {
  const r = word(outcome);
  assert.deepStrictEqual(lines(r.en, en), english);
  assert.deepStrictEqual(lines(r.zh, zh), chinese);
  return r.en;
}

const SRC = 'file:///carts/source.p8', DST = 'file:///carts/target.p8', MAIN = 'file:///carts/main.lua';

const rowsOf = (slots: readonly number[], line: string): Record<number, string> => Object.fromEntries(slots.map(s => [s, line]));
const note = (pitch: string) => sfxLine('00100000', [pitch + '050']);

// An instrument; an sfx whose notes no sfx of the source has; and a pattern that is in no song and is not free: no
// channel is on, and its fourth flag (08) makes it differ from the default row (m3 §5).
const INSTRUMENT = sfxLine('00020000', ['18470', '18460', '18450', '18440']);
const OTHER = sfxLine('00070000', ['30050']);
const TAKEN = '08 41424344';

// The code was read in full and has nothing that the operation changes.
const CHECKED: CodeNote = { kind: 'checked', edits: [], unnumbered: 0, partial: false };

// The cart of design 2.3–2.5. Its song at 0–3 plays sfx 8–11 and loops back to pattern 0, and sfx 9 plays sfx 6 as an
// instrument (digit e). Nothing plays sfx 12, and the song at 8–9 plays sfx 13 and 14 and stops.
function source(rows: Record<number, string> = {}): Uint8Array {
  return memoryOf([
    ['__sfx__', sfxRows({
      6: INSTRUMENT,
      8: sfxLine('00100000', ['18050']),
      9: sfxLine('00100000', ['24e50', '27e50']),
      10: sfxLine('00100000', ['1c150']),
      11: sfxLine('00100000', ['1f250']),
      12: sfxLine('00140000', ['20350']),
      13: sfxLine('00140000', ['26050']),
      14: sfxLine('00140000', ['29050']),
      ...rows,
    })],
    ['__music__', musicRows({ 0: '00 08090a4b', 1: '00 08090a4b', 2: '00 08090a0b', 3: '02 08090a0b', 8: '00 0d0e4344', 9: '04 0d0e4344' })],
  ]);
}

// A song at 8–12 that plays sfx 9–12 and loops back to 8.
const fiveBars = () => memoryOf([
  ['__sfx__', sfxRows({ 9: note('20'), 10: note('21'), 11: note('22'), 12: note('23') })],
  ['__music__', musicRows({ 8: '01 090a0b0c', 9: '00 090a0b0c', 10: '00 090a0b0c', 11: '00 090a0b0c', 12: '02 090a0b0c' })],
]);

// A song of one pattern that plays sfx 8 and stops.
const oneBar = () => memoryOf([['__sfx__', sfxRows({ 8: note('30') })], ['__music__', musicRows({ 0: '04 08424344' })]]);

// The song at 0 of the design cart with a second instrument: sfx 9 plays sfx 6 and 7 (digits e and f).
const twoInstruments = () => clipOf(songAt(0), source({ 7: sfxLine('00020000', ['20470', '20460']), 9: sfxLine('00100000', ['24e50', '27f50']) }));

function clipOf(selection: SoundTarget, memory = source()): SoundClip {
  return makeClip(SRC, 'source.p8', memory, selection) ?? assert.fail('no clip');
}

const songAt = (song: number): SoundTarget => ({ tab: 'music', selection: { kind: 'song', song } });
const song0 = () => clipOf(songAt(0));
const sfxCopy = (sfx: number[]) => clipOf({ tab: 'sfx', sfx });
const into = (memory: Uint8Array, more: Partial<PasteInto> = {}): PasteInto => ({ memory, uri: DST, code: codeOf([DST]), ...more });

function pasted(result: PasteResult): Pasted {
  if (result.kind !== 'done') assert.fail('refused: ' + JSON.stringify(result.refusal));
  return result.pasted;
}

function arranged(result: ArrangeResult): Arranged {
  if (result.kind !== 'done') assert.fail('refused: ' + JSON.stringify(result.refusal));
  return result.arranged;
}

function refusalOf(result: ArrangeResult | PasteResult): Refusal {
  if (result.kind !== 'refused') assert.fail('not refused');
  return result.refusal;
}

// A call whose argument 0 has the value, or none for undefined; line counts from 0, as in LSP.
function call(name: 'sfx' | 'music', value: number | undefined, line: number, file = DST): Call {
  const range = { start: { line, character: 4 }, end: { line, character: 6 } };
  return { name, file, range, certain: true, args: [value === undefined ? { range } : { range, value }] };
}

// What a move found in the code: the literals it rewrote, the calls without a number and whether the answer was whole.
function checked(code: CartCode, done: Arranged): CodeNote {
  return { kind: 'checked', edits: renumberCalls(code, done.sfx, done.patterns), unnumbered: unnumberedCalls(code).length, partial: !code.complete };
}

// The song at 0–3 plays sfx 9, and sfx 4 holds notes that nothing plays.
const swapCart = () => memoryOf([
  ['__sfx__', sfxRows({ 4: note('20'), 9: note('18') })],
  ['__music__', musicRows({ 0: '01 09424344', 1: '00 09424344', 2: '00 09424344', 3: '02 09424344' })],
]);

// Sfx 9 plays sfx 6 as an instrument (digit e).
const instrumentCart = () => memoryOf([['__sfx__', sfxRows({ 6: INSTRUMENT, 9: sfxLine('00100000', ['24e50']) })]]);

// The song at 0 plays sfx 9 and stops; the song at 8–9 plays sfx 9 and 14 and stops.
const twoSongs = () => memoryOf([
  ['__sfx__', sfxRows({ 9: note('18'), 14: note('24') })],
  ['__music__', musicRows({ 0: '04 09424344', 8: '00 090e4344', 9: '04 090e4344' })],
]);

// Sfx 20 plays sfx 0, 1, 2, 4, 6 and 7 as instruments (digits 8, 9, a, c, e, f); no note plays 3 or 5, and the song
// at pattern 50 plays sfx 3 and stops. Sfx 8–39 are taken and 40–63 free.
function fullLow(): Uint8Array {
  const low = sfxLine('00030000', ['0c050']);
  const user = sfxLine('00100000', ['18850', '18950', '18a50', '18c50', '18e50', '18f50']);
  return memoryOf([
    ['__sfx__', sfxRows({ ...rowsOf(span(0, 7), low), ...rowsOf(span(8, 39), OTHER), 20: user })],
    ['__music__', musicRows({ 50: '04 03424344' })],
  ]);
}

function listPart(part: InfoPart | undefined): Extract<InfoPart, { kind: 'list' }> {
  return part?.kind === 'list' ? part : assert.fail('not a list: ' + JSON.stringify(part));
}

describe('the words of results', () => {
  it('words a copy of a song', () => {
    const r = says({ kind: 'copied', clip: song0() },
      ['Copied the song at pattern 0', '4 patterns and 4 SFX, with instrument SFX 6', ''],
      ['已复制起始于模式 0 的歌曲', '共 4 个模式、4 个音效，另含乐器音效 6', '']);
    assert.deepStrictEqual([r.id, r.tab, r.outcome, r.undo, r.select], [7, 'music', 'done', false, undefined]);
    assert.deepStrictEqual(listPart(r.changed[0]).items.map(item => item.target), [{ tab: 'sfx', sfx: 6 }]);
  });

  it('words a copy of sfx, naming the instruments it carries besides them', () => {
    says({ kind: 'copied', clip: sfxCopy([9]) }, ['Copied SFX 9', 'SFX 9, with instrument SFX 6', ''], ['已复制音效 9', '音效 9，另含乐器音效 6', '']);
    says({ kind: 'copied', clip: sfxCopy([8, 9, 10]) }, ['Copied SFX 8–10', 'SFX 8–10, with instrument SFX 6', ''],
      ['已复制音效 8–10', '音效 8–10，另含乐器音效 6', '']);
    says({ kind: 'copied', clip: sfxCopy([6, 9]) }, ['Copied 2 SFX', 'SFX 6, 9', ''], ['已复制 2 个音效', '音效 6、9', '']);
    const r = says({ kind: 'copied', clip: sfxCopy([13, 8, 12]) }, ['Copied 3 SFX', 'SFX 8, 12–13', ''], ['已复制 3 个音效', '音效 8、12–13', '']);
    assert.equal(r.tab, 'sfx');
    assert.deepStrictEqual(listPart(r.changed[0]).items.map(item => item.target),
      [{ tab: 'sfx', sfx: 8, all: [8, 12, 13] }, { tab: 'sfx', sfx: 12, all: [8, 12, 13] }]);
  });

  it('words a paste of a song whose numbers changed', () => {
    // Patterns 0–15 and sfx 8–19 are taken, and sfx 6 already holds the copied instrument.
    const crowded = memoryOf([
      ['__sfx__', sfxRows({ 6: INSTRUMENT, ...rowsOf(span(8, 19), OTHER) })],
      ['__music__', musicRows(rowsOf(span(0, 15), TAKEN))],
    ]);
    const done = pasted(paste(song0(), into(crowded)));
    const r = says({ kind: 'pasted', clip: song0(), pasted: done, code: CHECKED },
      ['Pasted the song music(16)', 'added patterns 16–19, SFX 20–23 · reused instrument: SFX 6', 'renumbered: patterns 0–3 → 16–19 · SFX 8–11 → 20–23'],
      ['已粘贴歌曲 music(16)', '新增模式 16–19、音效 20–23 · 复用乐器音效 6', '编号变更：模式 0–3 → 16–19 · 音效 8–11 → 20–23']);
    assert.deepStrictEqual([r.tab, r.outcome, r.undo], ['music', 'done', true]);
    assert.deepStrictEqual(r.select, songAt(0));
    assert.equal(detectSongs(done.memory)[0].first, 16);
    assert.deepStrictEqual(listPart(r.changed[0]).items.map(item => item.target),
      [songAt(0), { tab: 'sfx', sfx: 20, all: [20, 21, 22, 23] }]);
  });

  it('words a paste that kept every number', () => {
    says({ kind: 'pasted', clip: song0(), pasted: pasted(paste(song0(), into(memoryOf([])))), code: CHECKED },
      ['Pasted the song music(0)', 'added patterns 0–3, SFX 6, 8–11', 'same numbers as in the source cart'],
      ['已粘贴歌曲 music(0)', '新增模式 0–3、音效 6、8–11', '编号与来源卡带一致']);
  });

  it('names the instruments and the sfx that a paste reused', () => {
    // The target holds both instruments of the copied song, and an sfx with the sound of the source's sfx 12 at 30.
    const instruments = memoryOf([['__sfx__', sfxRows({ 6: INSTRUMENT, 7: sfxLine('00020000', ['20470', '20460']) })]]);
    says({ kind: 'pasted', clip: twoInstruments(), pasted: pasted(paste(twoInstruments(), into(instruments))), code: CHECKED },
      ['Pasted the song music(0)', 'added patterns 0–3, SFX 8–11 · reused instruments: SFX 6–7', 'same numbers as in the source cart'],
      ['已粘贴歌曲 music(0)', '新增模式 0–3、音效 8–11 · 复用乐器音效 6–7', '编号与来源卡带一致']);
    const sound = memoryOf([['__sfx__', sfxRows({ 30: sfxLine('00140000', ['20350']) })]]);
    says({ kind: 'pasted', clip: sfxCopy([12]), pasted: pasted(paste(sfxCopy([12]), into(sound))), code: CHECKED },
      ['Pasted the SFX sfx(30)', 'reused SFX 30', 'renumbered: SFX 12 → 30'], ['已粘贴音效 sfx(30)', '复用音效 30', '编号变更：音效 12 → 30']);
  });

  it('words a paste of scattered sfx', () => {
    // Sfx 3, 7 and 12 play no instrument; the target's sfx 3 and 7 are free and 8–20 are taken.
    const scattered = memoryOf([['__sfx__', sfxRows({ 3: note('18'), 7: note('1c'), 12: note('1f') })]]);
    const clip = clipOf({ tab: 'sfx', sfx: [3, 7, 12] }, scattered);
    const done = pasted(paste(clip, into(memoryOf([['__sfx__', sfxRows(rowsOf(span(8, 20), OTHER))]]))));
    const r = says({ kind: 'pasted', clip, pasted: done, code: CHECKED },
      ['Pasted 3 SFX', 'added SFX 3, 7, 21', 'renumbered: SFX 12 → 21'],
      ['已粘贴 3 个音效', '新增音效 3、7、21', '编号变更：音效 12 → 21']);
    assert.deepStrictEqual([r.tab, r.select], ['sfx', { tab: 'sfx', sfx: [3, 7, 21] }]);
    assert.deepStrictEqual(listPart(r.changed[0]).items[1].target, { tab: 'sfx', sfx: 7, all: [3, 7, 21] });
  });

  it('words a paste made after its fix, with the moves and their places in code first', () => {
    const code = codeOf([DST], [call('sfx', 3, 10)]);
    const done = pasted(paste(song0(), into(fullLow(), { code, fix: true })));
    const moves = done.moved ?? assert.fail('no moves');
    const r = says({ kind: 'pasted', clip: song0(), pasted: done, code: checked(code, moves) },
      ['Pasted the song music(0)', 'moved SFX 3 to 40 first · 1 place in code · added patterns 0–3, SFX 3, 41–44', 'renumbered: SFX 6 → 3, 8–11 → 41–44'],
      ['已粘贴歌曲 music(0)', '音效 3 已移至 40 · 代码中 1 处 · 新增模式 0–3、音效 3、41–44', '编号变更：音效 6 → 3、8–11 → 41–44']);
    assert.deepStrictEqual(r.changed[1], { kind: 'code', text: '1 place in code', id: 7 });

    // Two instruments move two sfx, each source in line with its target.
    const two = pasted(paste(twoInstruments(), into(fullLow(), { fix: true })));
    const both = says({ kind: 'pasted', clip: twoInstruments(), pasted: two, code: CHECKED },
      ['Pasted the song music(0)', 'moved SFX 3, 5 to 40, 41 first · added patterns 0–3, SFX 3, 5, 42–45', 'renumbered: SFX 6 → 3, 7 → 5, 8–11 → 42–45'],
      ['已粘贴歌曲 music(0)', '音效 3、5 已移至 40、41 · 新增模式 0–3、音效 3、5、42–45', '编号变更：音效 6 → 3、7 → 5、8–11 → 42–45']);
    assert.deepStrictEqual(listPart(both.changed[0]).items.map(item => item.target),
      [{ tab: 'sfx', sfx: 40, all: [40, 41] }, { tab: 'sfx', sfx: 41, all: [40, 41] }]);
  });

  it('words a replace of a song, removals first', () => {
    // The target's song at 0 plays sfx 9 and stops, and its song at 8–11 plays sfx 10–14, which nothing else plays:
    // they are cleared, and the copied song's 10–12 keep their numbers while 9, whose number is taken, takes 13, which
    // leaves 14.
    const old = memoryOf([
      ['__sfx__', sfxRows({ 9: OTHER, 10: note('10'), 11: note('11'), 12: note('12'), 13: note('13'), 14: note('14') })],
      ['__music__', musicRows({ 0: '04 09424344', 8: '01 0a0b0c0d', 9: '00 0a0b0c0d', 10: '00 0e424344', 11: '02 0a0b0c0d' })],
    ]);
    const clip = clipOf(songAt(0), fiveBars());
    const done = pasted(replace(clip, into(old, { at: songAt(1) })));
    const r = says({ kind: 'replaced', clip, pasted: done, affected: { songs: [], sfx: [], calls: 0 }, code: CHECKED },
      ['Replaced the song music(8)', 'cleared SFX 14, no longer used · patterns 8–12 (1 more) · added SFX 10–13', 'renumbered: SFX 9 → 13'],
      ['已替换歌曲 music(8)', '清空不再使用的音效 14 · 模式 8–12（增加 1 个） · 新增音效 10–13', '编号变更：音效 9 → 13']);
    assert.deepStrictEqual([r.tab, r.undo, r.select], ['music', true, songAt(1)]);
    assert.deepStrictEqual(listPart(r.changed[1]).items.map(item => item.target), [songAt(1)]);
  });

  it('words a replace of a song that keeps the old song\'s sfx when the code was not read', () => {
    // The target's song at 8–12 plays sfx 9–12 and 14, which nothing else plays, and the copied song at 0–3 takes its
    // place with one pattern fewer.
    const pitch = (p: string) => sfxLine('00090000', [p + '050']);
    const old = memoryOf([
      ['__sfx__', sfxRows({ 8: OTHER, 9: pitch('10'), 10: pitch('11'), 11: pitch('12'), 12: pitch('13'), 14: pitch('14'), 20: OTHER })],
      ['__music__', musicRows({ 0: '04 14424344', 8: '01 090a0b0c', 9: '00 090a0b0c', 10: '00 0d0e4344', 11: '00 090a0b0c', 12: '02 090a0b0c' })],
    ]);
    const done = pasted(replace(song0(), into(old, { code: undefined, at: { tab: 'music', selection: { kind: 'pattern', pattern: 10 } } })));
    says({ kind: 'replaced', clip: song0(), pasted: done, affected: { songs: [], sfx: [], calls: 0 }, code: { kind: 'unread' } },
      ['Replaced the song music(8)', 'patterns 8–11 (1 fewer) · added SFX 6, 13, 15–17',
        'renumbered: SFX 8 → 13, 9–11 → 15–17 · kept SFX 9–12, 14 (code not checked) · numbers in code not checked'],
      ['已替换歌曲 music(8)', '模式 8–11（减少 1 个） · 新增音效 6、13、15–17',
        '编号变更：音效 8 → 13、9–11 → 15–17 · 保留音效 9–12、14（未检查代码） · 未检查代码中的编号']);
  });

  it('words a replace of sfx and what it affects', () => {
    // The song at 0 plays sfx 20 and stops, and code calls sfx(20) twice.
    const played = memoryOf([['__sfx__', sfxRows({ 20: OTHER })], ['__music__', musicRows({ 0: '04 14424344' })]]);
    const code = codeOf([DST], [call('sfx', 20, 3), call('sfx', 20, 7)]);
    const clip = sfxCopy([8]);
    const done = pasted(replace(clip, into(played, { code, at: { tab: 'sfx', sfx: [20] } })));
    const sound = analyzeSound(played);
    const songs = sound.songs.map((_, i) => i).filter(i => [...sound.songSfx[i], ...sound.songInstruments[i]].includes(20));
    const affected = { songs, sfx: [], calls: callsTo(code, 'sfx', new Set([20])).length };
    const r = says({ kind: 'replaced', clip, pasted: done, affected, code: CHECKED },
      ['Replaced SFX 20 sfx(20)', 'affected: the song at pattern 0 · 2 places in code', ''],
      ['已替换音效 20 sfx(20)', '受影响：起始于模式 0 的歌曲 · 代码中 2 处', '']);
    assert.deepStrictEqual([r.tab, r.select], ['sfx', { tab: 'sfx', sfx: [20] }]);
    assert.deepStrictEqual(listPart(r.changed[0]).items.map(item => item.target), [songAt(0)]);
    assert.deepStrictEqual(r.changed[1], { kind: 'code', text: '2 places in code', id: 7 });

    // No song plays sfx 30, and code calls it twice, or once: those places are what the replace affects, as it changes
    // no code.
    const called = memoryOf([['__sfx__', sfxRows({ 30: OTHER })]]);
    for (const [calls, english, chinese] of [[2, 'affected: 2 places in code', '受影响：代码中 2 处'], [1, 'affected: 1 place in code', '受影响：代码中 1 处']] as const) {
      const callers = codeOf([DST], span(1, calls).map(line => call('sfx', 30, line)));
      const onlyCode = pasted(replace(clip, into(called, { code: callers, at: { tab: 'sfx', sfx: [30] } })));
      const sound30 = analyzeSound(called);
      const noSongs = sound30.songs.map((_, i) => i).filter(i => [...sound30.songSfx[i], ...sound30.songInstruments[i]].includes(30));
      const words = says({ kind: 'replaced', clip, pasted: onlyCode, affected: { songs: noSongs, sfx: [], calls: callsTo(callers, 'sfx', new Set([30])).length }, code: CHECKED },
        ['Replaced SFX 30 sfx(30)', english, ''], ['已替换音效 30 sfx(30)', chinese, '']);
      assert.deepStrictEqual(words.changed, [{ kind: 'code', text: english, id: 7 }]);
    }

    // The sfx that play an overwritten sfx as an instrument follow the songs, as one group that selects itself, and lead
    // the line where no song plays it.
    const withSfx = says({ kind: 'replaced', clip, pasted: done, affected: { songs, sfx: [5, 21, 22, 25], calls: 2 }, code: CHECKED },
      ['Replaced SFX 20 sfx(20)', 'affected: the song at pattern 0, SFX 5, 21–22, 25 · 2 places in code', ''],
      ['已替换音效 20 sfx(20)', '受影响：起始于模式 0 的歌曲、音效 5、21–22、25 · 代码中 2 处', '']);
    const group = { tab: 'sfx', all: [5, 21, 22, 25] };
    assert.deepStrictEqual(listPart(withSfx.changed[0]).items.map(item => item.target), [songAt(0), { ...group, sfx: 5 }, { ...group, sfx: 21 }, { ...group, sfx: 25 }]);
    const sfxOnly = says({ kind: 'replaced', clip, pasted: done, affected: { songs: [], sfx: [21], calls: 0 }, code: CHECKED },
      ['Replaced SFX 20 sfx(20)', 'affected: SFX 21', ''], ['已替换音效 20 sfx(20)', '受影响：音效 21', '']);
    assert.deepStrictEqual(listPart(sfxOnly.changed[0]).items.map(item => item.target), [{ tab: 'sfx', sfx: 21 }]);
  });

  it('words the refusal without room for an instrument, with its fix', () => {
    const r = says({ kind: 'refused', tab: 'music', action: 'paste', refusal: refusalOf(paste(song0(), into(fullLow()))) },
      ['No room for an instrument: 0–7 are all taken', 'SFX 6 must go in 0–7 · SFX 3, 5 in 0–7 are not instruments', 'Move SFX 3 to 40, then paste'],
      ['无法粘贴乐器：音效 0–7 均已占用', '音效 6 须置于 0–7 · 其中音效 3、5 未用作乐器', '将音效 3 移至 40 并粘贴']);
    assert.deepStrictEqual([r.tab, r.outcome, r.undo, r.select], ['music', 'refused', false, undefined]);
    assert.deepStrictEqual(r.notes.at(-1), { kind: 'fix', text: 'Move SFX 3 to 40, then paste', id: 7 });

    // Two instruments need two sfx moved, written as design 2.7 writes them.
    says({ kind: 'refused', tab: 'music', action: 'paste', refusal: refusalOf(paste(twoInstruments(), into(fullLow()))) },
      ['No room for an instrument: 0–7 are all taken', 'SFX 6–7 must go in 0–7 · SFX 3, 5 in 0–7 are not instruments', 'Move SFX 3, 5 to 40, 41, then paste'],
      ['无法粘贴乐器：音效 0–7 均已占用', '音效 6–7 须置于 0–7 · 其中音效 3、5 未用作乐器', '将音效 3、5 移至 40、41 并粘贴']);
  });

  it('words the refusal without enough free sfx', () => {
    // Only 50 and 51 are free. Code plays every other sfx but 40–45, and 6, which the paste reuses.
    const taken = span(0, 63).filter(s => s !== 50 && s !== 51);
    const before = memoryOf([['__sfx__', sfxRows({ ...rowsOf(taken, OTHER), 6: INSTRUMENT })]]);
    const code = codeOf([DST], taken.filter(s => (s < 40 || s > 45) && s !== 6).map(s => call('sfx', s, 0)));
    const r = says({ kind: 'refused', tab: 'music', action: 'paste', refusal: refusalOf(paste(song0(), into(before, { code }))) },
      ['No room: 2 SFX slots short', '4 SFX to place, free slots: 2 · SFX 40–45 are not used', ''],
      ['无法粘贴：缺少 2 个空音效', '需要 4 个空音效，可用 2 个 · 音效 40–45 未被使用', '']);
    assert.deepStrictEqual(listPart(r.changed[1]).items.map(item => item.target), [{ tab: 'sfx', sfx: 40, all: span(40, 45) }]);
  });

  it('words a swap of sfx that changed code', () => {
    const code = codeOf([DST], [call('sfx', 9, 2), call('sfx', 4, 5), call('sfx', undefined, 8)]);
    const done = arranged(moveSfx(swapCart(), [9], 4, code));
    const r = says({ kind: 'movedSfx', selected: [9], arranged: done, code: checked(code, done) },
      ['Swapped SFX 9 and 4', 'also updated: patterns 0–3 and 2 places in code', 'Not checked: 1 call with an argument that is not a number'],
      ['已交换音效 9 与 4', '已同时更新模式 0–3 和代码中 2 处的音效编号', '未检查：1 处调用的参数不是字面量']);
    assert.deepStrictEqual([r.tab, r.undo, r.select], ['sfx', true, { tab: 'sfx', sfx: [4] }]);
    assert.deepStrictEqual(r.changed, [{ kind: 'code', text: '2 places in code', id: 7, template: 'also updated: patterns 0–3 and {0}' }]);
  });

  // Line 2 of a move of sfx is one sentence, as that of a move of sprites: the patterns that it rewrote, then the sfx
  // whose notes play a moved one as an instrument, both as words, then the places in code, the one link of the line.
  it('words what a move of sfx updated in one sentence', () => {
    // The songs at 0–4 and 8–11 play sfx 2 on channel 0 and sfx 9 on channel 1, sfx 6 plays sfx 2 as an instrument
    // (digit a), and nothing plays the notes of sfx 4.
    const memory = memoryOf([
      ['__sfx__', sfxRows({ 2: INSTRUMENT, 4: note('20'), 6: sfxLine('00100000', ['24a50']), 9: note('18') })],
      ['__music__', musicRows({ ...rowsOf([1, 2, 3, 9, 10], '00 02094344'), 0: '01 02094344', 4: '02 02094344', 8: '01 02094344', 11: '02 02094344' })],
    ]);
    const twice = (sfx: number) => codeOf([DST], [call('sfx', sfx, 3), call('sfx', sfx, 7)]);
    const move = (sfx: number, to: number, code?: CartCode): Outcome => {
      const done = arranged(moveSfx(memory, [sfx], to, code));
      return { kind: 'movedSfx', selected: [sfx], arranged: done, code: code === undefined ? CHECKED : checked(code, done) };
    };
    const both = says(move(9, 20, twice(9)),
      ['Moved SFX 9 to 20 sfx(20)', 'also updated: patterns 0–4, 8–11 and 2 places in code', ''],
      ['已将音效 9 移至 20 sfx(20)', '已同时更新模式 0–4、8–11 和代码中 2 处的音效编号', '']);
    assert.deepStrictEqual([both.changed, word(move(9, 20, twice(9))).zh.changed], [
      [{ kind: 'code', text: '2 places in code', id: 7, template: 'also updated: patterns 0–4, 8–11 and {0}' }],
      [{ kind: 'code', text: '代码中 2 处', id: 7, template: '已同时更新模式 0–4、8–11 和{0}的音效编号' }],
    ]);
    says(move(2, 3, twice(2)),
      ['Moved SFX 2 to 3 sfx(3)', 'also updated: patterns 0–4, 8–11, SFX 6 and 2 places in code', ''],
      ['已将音效 2 移至 3 sfx(3)', '已同时更新模式 0–4、8–11、音效 6 和代码中 2 处的音效编号', '']);
    const memoryAlone = says(move(9, 20),
      ['Moved SFX 9 to 20 sfx(20)', 'also updated: patterns 0–4, 8–11', ''], ['已将音效 9 移至 20 sfx(20)', '已同时更新模式 0–4、8–11 中的音效编号', '']);
    assert.deepStrictEqual(memoryAlone.changed, [{ kind: 'text', text: 'also updated: patterns 0–4, 8–11' }]);
    const codeAlone = says(move(4, 20, twice(4)),
      ['Moved SFX 4 to 20 sfx(20)', 'also updated: 2 places in code', ''], ['已将音效 4 移至 20 sfx(20)', '已同时更新代码中 2 处的音效编号', '']);
    assert.deepStrictEqual(codeAlone.changed, [{ kind: 'code', text: '2 places in code', id: 7, template: 'also updated: {0}' }]);
    says(move(4, 20), ['Moved SFX 4 to 20 sfx(20)', '', ''], ['已将音效 4 移至 20 sfx(20)', '', '']);
  });

  it('words moves of sfx to free slots, of a run, of scattered sfx and of an instrument', () => {
    const memory = swapCart();
    says({ kind: 'movedSfx', selected: [9], arranged: arranged(moveSfx(memory, [9], 20, undefined)), code: CHECKED },
      ['Moved SFX 9 to 20 sfx(20)', 'also updated: patterns 0–3', ''], ['已将音效 9 移至 20 sfx(20)', '已同时更新模式 0–3 中的音效编号', '']);
    says({ kind: 'movedSfx', selected: [8, 9], arranged: arranged(moveSfx(memory, [8, 9], 30, undefined)), code: CHECKED },
      ['Moved SFX 8–9 to 30–31', 'also updated: patterns 0–3', ''], ['已将音效 8–9 移至 30–31', '已同时更新模式 0–3 中的音效编号', '']);
    const gathered = says({ kind: 'movedSfx', selected: [4, 9], arranged: arranged(moveSfx(memory, [4, 9], 20, undefined)), code: CHECKED },
      ['Moved 2 SFX', 'also updated: patterns 0–3', ''], ['已移动 2 个音效', '已同时更新模式 0–3 中的音效编号', '']);
    assert.deepStrictEqual(gathered.select, { tab: 'sfx', sfx: [20, 21] });
    says({ kind: 'movedSfx', selected: [6], arranged: arranged(moveSfx(instrumentCart(), [6], 3, undefined)), code: CHECKED },
      ['Moved SFX 6 to 3 sfx(3)', 'also updated: SFX 9', ''], ['已将音效 6 移至 3 sfx(3)', '已同时更新音效 9 中的音效编号', '']);
  });

  it('names the patterns of every song in the sentence, and those in no song', () => {
    // Sfx 9 plays in the song at 0 and in the song at 8–9.
    const two = says({ kind: 'movedSfx', selected: [9], arranged: arranged(moveSfx(twoSongs(), [9], 20, undefined)), code: CHECKED },
      ['Moved SFX 9 to 20 sfx(20)', 'also updated: patterns 0, 8–9', ''], ['已将音效 9 移至 20 sfx(20)', '已同时更新模式 0、8–9 中的音效编号', '']);
    assert.deepStrictEqual(two.changed, [{ kind: 'text', text: 'also updated: patterns 0, 8–9' }]);

    // Sfx 11 is muted in pattern 30, which no song spans.
    const muted = memoryOf([['__sfx__', sfxRows({ 11: note('18') })], ['__music__', musicRows({ 30: '00 4b424344' })]]);
    says({ kind: 'movedSfx', selected: [11], arranged: arranged(moveSfx(muted, [11], 20, undefined)), code: CHECKED },
      ['Moved SFX 11 to 20 sfx(20)', 'also updated: pattern 30', ''], ['已将音效 11 移至 20 sfx(20)', '已同时更新模式 30 中的音效编号', '']);
  });

  it('words the refusal to move an instrument', () => {
    says({ kind: 'refused', tab: 'sfx', action: 'move', refusal: refusalOf(moveSfx(instrumentCart(), [6], 20, undefined)) },
      ['Can\'t move: SFX 6 is an instrument', 'instruments stay in 0–7 · used by SFX 9', ''],
      ['无法移动：音效 6 用作乐器', '乐器只能位于音效 0–7 · 用作音效 9 的乐器', '']);
  });

  it('notes the code as not checked, with the install link only when PICO-8-LS is absent', () => {
    const done = arranged(moveSfx(swapCart(), [9], 4, undefined));
    const absent = says({ kind: 'movedSfx', selected: [9], arranged: done, code: { kind: 'absent' } },
      ['Swapped SFX 9 and 4', 'also updated: patterns 0–3', 'numbers in code not checked · Install PICO-8-LS'],
      ['已交换音效 9 与 4', '已同时更新模式 0–3 中的音效编号', '未检查代码中的编号 · 安装 PICO-8-LS']);
    assert.deepStrictEqual(absent.notes[1], { kind: 'install', text: 'Install PICO-8-LS' });
    says({ kind: 'movedSfx', selected: [9], arranged: done, code: { kind: 'unread' } },
      ['Swapped SFX 9 and 4', 'also updated: patterns 0–3', 'numbers in code not checked'], ['已交换音效 9 与 4', '已同时更新模式 0–3 中的音效编号', '未检查代码中的编号']);
    const range = { start: { line: 4, character: 0 }, end: { line: 4, character: 3 } };
    const partial = codeOf([DST], [call('sfx', 9, 2)], [{ kind: 'syntax-error', file: DST, range, message: 'unexpected symbol' }]);
    const read = arranged(moveSfx(swapCart(), [9], 4, partial));
    says({ kind: 'movedSfx', selected: [9], arranged: read, code: checked(partial, read) },
      ['Swapped SFX 9 and 4', 'also updated: patterns 0–3 and 1 place in code', 'Not checked: code that PICO-8-LS could not read'],
      ['已交换音效 9 与 4', '已同时更新模式 0–3 和代码中 1 处的音效编号', '未检查：语言服务器未能读取的代码']);
  });

  // A song moves with its own patterns, so the sentence of line 2 names the places in code alone.
  it('words a move and a swap of songs and a clear of sfx', () => {
    const memory = twoSongs();
    const code = codeOf([DST, MAIN], [call('music', 8, 39, MAIN)]);
    const moved = arranged(moveSong(memory, 1, 20, code));
    const r = says({ kind: 'movedSong', songs: [8], arranged: moved, code: checked(code, moved) },
      ['Moved the song to pattern 20 music(20)', 'also updated: 1 place in code', ''], ['已将歌曲移至模式 20 music(20)', '已同时更新代码中 1 处的模式编号', '']);
    assert.deepStrictEqual([r.tab, r.select], ['music', songAt(1)]);
    const twice = codeOf([DST, MAIN], [call('music', 8, 39, MAIN), call('music', 8, 41, MAIN)]);
    const both = arranged(moveSong(memory, 1, 20, twice));
    const two = says({ kind: 'movedSong', songs: [8], arranged: both, code: checked(twice, both) },
      ['Moved the song to pattern 20 music(20)', 'also updated: 2 places in code', ''], ['已将歌曲移至模式 20 music(20)', '已同时更新代码中 2 处的模式编号', '']);
    assert.deepStrictEqual(two.changed, [{ kind: 'code', text: '2 places in code', id: 7, template: 'also updated: {0}' }]);
    // The song at 0 goes after the one at 8–9, to pattern 9, where it is the second song.
    const swapped = says({ kind: 'swappedSongs', songs: [0, 8], arranged: arranged(swapSongs(memory, 0, 1, undefined)), code: CHECKED },
      ['Swapped the songs at patterns 0 and 8', '', ''], ['已对调起始于模式 0 与模式 8 的歌曲', '', '']);
    assert.deepStrictEqual(swapped.select, songAt(1));
    const cleared = says({ kind: 'cleared', sfx: [9], selected: [9], code: CHECKED }, ['Cleared SFX 9', '', ''], ['已清空音效 9', '', '']);
    assert.deepStrictEqual([cleared.undo, cleared.select], [true, { tab: 'sfx', sfx: [9] }]);
    says({ kind: 'cleared', sfx: [9, 10], selected: [9, 10], code: CHECKED }, ['Cleared SFX 9–10', '', ''], ['已清空音效 9–10', '', '']);
    says({ kind: 'cleared', sfx: [4, 9], selected: [4, 9], code: { kind: 'unread' } }, ['Cleared 2 SFX', '', 'numbers in code not checked'],
      ['已清空 2 个音效', '', '未检查代码中的编号']);
    // Clear keeps every sfx selected, the empty ones that it left as they were included (Call 27).
    const run = says({ kind: 'cleared', sfx: [4, 5, 7, 8], selected: [4, 5, 6, 7, 8], code: CHECKED }, ['Cleared 4 SFX', '', ''], ['已清空 4 个音效', '', '']);
    assert.deepStrictEqual(run.select, { tab: 'sfx', sfx: [4, 5, 6, 7, 8] });
  });

  it('words a deleted song and the calls that no longer play', () => {
    const memory = twoSongs();
    const code = codeOf([DST, MAIN], [call('music', 8, 39, MAIN)]);
    const sound = analyzeSound(memory);
    const cleared = orphans(deleteSong(memory, 1), [...sound.songSfx[1], ...sound.songInstruments[1]], codeSlots(code));
    const silenced = callsTo(code, 'music', new Set(span(sound.songs[1].first, sound.songs[1].last)));
    const r = says({ kind: 'deletedSong', song: sound.songs[1].first, cleared, silenced, code: CHECKED },
      ['Deleted the song at pattern 8', 'cleared SFX 14, no longer used', 'music(8) in main.lua, line 40, no longer plays anything'],
      ['已删除起始于模式 8 的歌曲', '清空不再使用的音效 14', 'main.lua 第 40 行的 music(8) 不再播放任何内容']);
    assert.deepStrictEqual([r.tab, r.undo, r.call, r.select], ['music', true, undefined, null]);
  });

  it('names one pattern as a pattern', () => {
    // Pattern 0 is taken, so the song of one pattern goes to 1.
    const pastedOne = pasted(paste(clipOf(songAt(0), oneBar()), into(memoryOf([['__music__', musicRows({ 0: TAKEN })]]))));
    says({ kind: 'pasted', clip: clipOf(songAt(0), oneBar()), pasted: pastedOne, code: CHECKED },
      ['Pasted the song music(1)', 'added pattern 1, SFX 8', 'renumbered: pattern 0 → 1'],
      ['已粘贴歌曲 music(1)', '新增模式 1、音效 8', '编号变更：模式 0 → 1']);

    const onePattern = memoryOf([['__sfx__', sfxRows({ 9: note('18') })], ['__music__', musicRows({ 0: '04 09424344' })]]);
    says({ kind: 'movedSfx', selected: [9], arranged: arranged(moveSfx(onePattern, [9], 20, undefined)), code: CHECKED },
      ['Moved SFX 9 to 20 sfx(20)', 'also updated: pattern 0', ''], ['已将音效 9 移至 20 sfx(20)', '已同时更新模式 0 中的音效编号', '']);

    // The song of one pattern replaces the song at 8–9, which alone played sfx 14.
    const shorter = pasted(replace(clipOf(songAt(0), oneBar()), into(twoSongs(), { at: songAt(1) })));
    says({ kind: 'replaced', clip: clipOf(songAt(0), oneBar()), pasted: shorter, affected: { songs: [], sfx: [], calls: 0 }, code: CHECKED },
      ['Replaced the song music(8)', 'cleared SFX 14, no longer used · pattern 8 (1 fewer) · added SFX 8', ''],
      ['已替换歌曲 music(8)', '清空不再使用的音效 14 · 模式 8（减少 1 个） · 新增音效 8', '']);

    // Patterns 30 and 32 hold muted references and 31 is free: the move names the taken pattern 30 alone.
    const gaps = memoryOf([['__music__', musicRows({ 0: '00 08424344', 1: '00 09424344', 2: '04 0a424344', 30: '00 4b424344', 32: '00 4c424344' })]]);
    says({ kind: 'refused', tab: 'music', action: 'move', refusal: refusalOf(moveSong(gaps, 0, 30, undefined)) },
      ['Can\'t move: pattern 30 is not free', '', ''], ['无法移动：模式 30 不是空模式', '', '']);

    // The free patterns are 20 and 30, or 20–22, 30 and 31: the longest run is one pattern, or three.
    const takenBut = (free: number[]) => memoryOf([['__music__', musicRows(rowsOf(span(0, 63).filter(p => !free.includes(p)), TAKEN))]]);
    const single = says({ kind: 'refused', tab: 'music', action: 'paste', refusal: refusalOf(paste(song0(), into(takenBut([20, 30])))) },
      ['No room: no 4 free patterns in a row', 'the longest run is pattern 20', ''], ['无法粘贴：缺少连续 4 个空模式', '最长的连续空模式为 20', '']);
    // A free run lies in no song, so it is words alone.
    assert.deepStrictEqual(single.changed, [{ kind: 'text', text: 'the longest run is pattern 20' }]);
    says({ kind: 'refused', tab: 'music', action: 'paste', refusal: refusalOf(paste(song0(), into(takenBut([20, 21, 22, 30, 31])))) },
      ['No room: no 4 free patterns in a row', 'the longest run is patterns 20–22', ''], ['无法粘贴：缺少连续 4 个空模式', '最长的连续空模式为 20–22', '']);
  });

  it('names the replace in a refusal for want of room', () => {
    // The copied sfx 9 needs its instrument 6 in 0–7, where no slot is free.
    says({ kind: 'refused', tab: 'sfx', action: 'replace', refusal: refusalOf(replace(sfxCopy([9]), into(fullLow(), { at: { tab: 'sfx', sfx: [30] } }))) },
      ['Can\'t replace: no room for an instrument, 0–7 are all taken', 'SFX 6 must go in 0–7 · SFX 3, 5 in 0–7 are not instruments', ''],
      ['无法替换：乐器无空位，音效 0–7 均已占用', '音效 6 须置于 0–7 · 其中音效 3、5 未用作乐器', '']);

    // Every sfx but 10 is taken, and code plays all of them but 40 and 41. The song at 0 alone plays sfx 10, which the
    // replace clears, so the new song finds one free sfx.
    const allTaken = span(0, 63).filter(s => s !== 10);
    const crowded = memoryOf([['__sfx__', sfxRows({ ...rowsOf(allTaken, OTHER), 10: note('10') })], ['__music__', musicRows({ 0: '04 0a424344' })]]);
    const code = codeOf([DST], allTaken.filter(s => s !== 40 && s !== 41).map(s => call('sfx', s, 0)));
    says({ kind: 'refused', tab: 'music', action: 'replace', refusal: refusalOf(replace(clipOf(songAt(0), fiveBars()), into(crowded, { code, at: songAt(0) }))) },
      ['Can\'t replace: 3 SFX slots short', '4 SFX to place, free slots: 1 · SFX 40–41 are not used', ''],
      ['无法替换：缺少 3 个空音效', '需要 4 个空音效，可用 1 个 · 音效 40–41 未被使用', '']);
    const twoSfx = memoryOf([['__sfx__', sfxRows({ 9: note('20'), 10: note('21') })], ['__music__', musicRows({ 0: '04 090a4344' })]]);
    says({ kind: 'refused', tab: 'music', action: 'replace', refusal: refusalOf(replace(clipOf(songAt(0), twoSfx), into(crowded, { code, at: songAt(0) }))) },
      ['Can\'t replace: 1 SFX slot short', '2 SFX to place, free slots: 1 · SFX 40–41 are not used', ''],
      ['无法替换：缺少 1 个空音效', '需要 2 个空音效，可用 1 个 · 音效 40–41 未被使用', '']);
  });

  it('words an Undo, which has no Undo of its own and keeps the selection', () => {
    const r = says({ kind: 'undone', tab: 'music' }, ['Undid the change', '', ''], ['已撤销修改', '', '']);
    assert.deepStrictEqual([r.tab, r.outcome, r.undo, r.call, 'select' in r], ['music', 'done', false, undefined, false]);
  });

  // The result names no selection, so that the selected cell of the palette stays (m5 palette Call 17). A write names
  // each colour that it changed as its entry call, whatever form the code has (m5 palette Ruling 16). Each Chinese line
  // is built from its row of the String table, with the values of the English line in its places.
  it('words a write of the palette and a copy of its call', () => {
    const palette = (outcome: PaletteOutcome) => ({ en: wordPaletteResult(7, outcome, en), zh: wordPaletteResult(7, outcome, zh) });
    const written = palette({ kind: 'written', file: 'file:///carts/garden.p8', line: 6, calls: ['pal(11,138,1)'] });
    assert.deepStrictEqual([lines(written.en, en), lines(written.zh, zh)],
      [['Wrote the palette to garden.p8, line 6', 'pal(11,138,1)', ''], [format('已将调色板写入 {0} 第 {1} 行', 'garden.p8', 6), 'pal(11,138,1)', '']]);
    assert.deepStrictEqual([written.en.id, written.en.tab, written.en.outcome, written.en.undo, written.en.call, 'select' in written.en],
      [7, 'sprites', 'done', true, undefined, false]);
    const two = palette({ kind: 'written', file: 'file:///carts/garden.p8', line: 4, calls: ['pal(1,130,1)', 'pal(11,138,1)'] });
    assert.deepStrictEqual([lines(two.en, en), lines(two.zh, zh)], [
      ['Wrote the palette to garden.p8, line 4', 'pal(1,130,1), pal(11,138,1)', ''],
      [format('已将调色板写入 {0} 第 {1} 行', 'garden.p8', 4), 'pal(1,130,1)、pal(11,138,1)', ''],
    ]);
    // A copy gives the call of the whole palette.
    const call = 'pal({[0]=0,129,2,131,4,5,6,7,8,9,10,138,12,13,14,15},1)';
    const copied = palette({ kind: 'copied', call });
    assert.deepStrictEqual([lines(copied.en, en), lines(copied.zh, zh)], [['Copied the call', call, ''], ['已复制调用', call, '']]);
    assert.deepStrictEqual([copied.en.tab, copied.en.outcome, copied.en.undo, copied.en.call, 'select' in copied.en], ['sprites', 'done', false, undefined, false]);
  });

  it('words the refusals of an image', () => {
    const rows: [ImageRefusal, string, string][] = [
      ['unreadable', 'The image cannot be read', '无法读取该图片'],
      ['tooLarge', 'The image is larger than 4096 × 4096 pixels', '图片超过 4096 × 4096 像素'],
      ['tooManyBytes', 'The image file is larger than 16 MB', '图片文件超过 16 MB'],
    ];
    for (const [why, english, chinese] of rows) {
      const r = wordImageRefusal(7, why, en);
      assert.deepStrictEqual([lines(r, en), lines(wordImageRefusal(7, why, zh), zh)], [[english, '', ''], [chinese, '', '']], why);
      assert.deepStrictEqual([r.id, r.tab, r.outcome, r.undo, r.call, r.select], [7, 'sprites', 'refused', false, undefined, undefined]);
    }
  });

  // Line 1 counts the sprites that are not empty, and line 2 has the words of line 1 of the info bar for the selection
  // (m5 image Call 12). Each Chinese line is built from its row of the String table, with the values of the English line
  // in its places.
  it('words a copy from an image', () => {
    const copy = (x: number, y: number, w: number, h: number, sprites: number) => {
      const clip: ImageClip = { kind: 'image', uri: '', file: 'tiles-x4.png', x, y, w, h, pixels: new Uint8Array(256 * w * h), strip: [], sprites };
      const r = { en: wordImageCopy(7, clip, en), zh: wordImageCopy(7, clip, zh) };
      assert.deepStrictEqual([r.en.id, r.en.tab, r.en.outcome, r.en.undo, r.en.call, 'select' in r.en], [7, 'sprites', 'done', false, undefined, false]);
      return [lines(r.en, en), lines(r.zh, zh)];
    };
    const copied = (count: number) => format('已从图片复制 {0} 个精灵', count);
    const square = '{0}：自像素 {1}，{2} 起的 1 个精灵', squares = '{0}：自像素 {3}，{4} 起的 {1} × {2} 个精灵';
    assert.deepStrictEqual(copy(16, 0, 2, 2, 4), [['Copied 4 sprites from the image', 'tiles-x4.png: 2 × 2 sprites from pixel 16, 0', ''],
      [copied(4), format(squares, 'tiles-x4.png', 2, 2, 16, 0), '']]);
    assert.deepStrictEqual(copy(19, 34, 1, 1, 1), [['Copied 1 sprite from the image', 'tiles-x4.png: 1 sprite from pixel 19, 34', ''],
      [copied(1), format(square, 'tiles-x4.png', 19, 34), '']]);
    assert.deepStrictEqual(copy(16, 32, 2, 2, 2), [['Copied 2 sprites from the image', 'tiles-x4.png: 2 × 2 sprites from pixel 16, 32', ''],
      [copied(2), format(squares, 'tiles-x4.png', 2, 2, 16, 32), '']]);
  });

  it('words every other refusal', () => {
    const empty = memoryOf([]);
    // The song at 0–1 stops only because pattern 2 is off, and the song at 20–22 ends with the stop flag.
    const stops = memoryOf([['__music__', musicRows({ 0: '00 08424344', 1: '00 09424344', 20: '00 0a424344', 21: '00 0b424344', 22: '04 0c424344' })]]);
    // Pattern 0 plays sfx 0 and goes on into the next pattern; patterns 1–4 are the only free run.
    const playsOn = memoryOf([['__music__', musicRows({ 0: '00 00424344', ...rowsOf(span(5, 63), TAKEN) })]]);
    const takenBut = (free: number[]) => memoryOf([['__music__', musicRows(rowsOf(span(0, 63).filter(p => !free.includes(p)), TAKEN))]]);
    // A copied song of six patterns, and a target whose song at 8–11 has pattern 12 taken after it.
    const six = memoryOf([['__sfx__', sfxRows({ 8: note('18') })], ['__music__', musicRows({ ...rowsOf(span(0, 4), '00 08424344'), 5: '02 08424344' })]]);
    const short = memoryOf([
      ['__sfx__', sfxRows({ 9: OTHER })],
      ['__music__', musicRows({ 8: '01 09424344', 9: '00 09424344', 10: '00 09424344', 11: '02 09424344', 12: TAKEN })],
    ]);
    // Songs of six patterns at 0 and 8, each stopping.
    const sixes = memoryOf([['__sfx__', sfxRows({ 8: note('18') })], ['__music__', musicRows({
      ...rowsOf(span(0, 4), '00 08424344'), 5: '04 08424344', ...rowsOf(span(8, 12), '00 08424344'), 13: '04 08424344',
    })]]);
    // Songs of four patterns and of one, each stopping: from pattern 60 the first takes 60–63 and leaves the second none.
    const fourAndOne = memoryOf([
      ['__sfx__', sfxRows({ 8: note('18') })],
      ['__music__', musicRows({ 0: '00 08424344', 1: '00 08424344', 2: '00 08424344', 3: '04 08424344', 8: '04 08424344' })],
    ]);
    const atPattern = (pattern: number): SoundTarget => ({ tab: 'music', selection: { kind: 'pattern', pattern } });
    const both = clipOf({ tab: 'music', selection: { kind: 'songs', songs: [0, 1] } });
    const alone = (line: string) => [line, '', ''];
    const rows: { refusal: Refusal; action: Action; en: string[]; zh: string[] }[] = [
      { refusal: refusalOf(moveSfx(swapCart(), [8, 9], 63, undefined)), action: 'move', en: alone('Can\'t move: past SFX 63'), zh: alone('无法移动：超出音效 63') },
      { refusal: refusalOf(moveSong(stops, 0, 63, undefined)), action: 'move', en: alone('Can\'t move: past pattern 63'), zh: alone('无法移动：超出模式 63') },
      {
        refusal: refusalOf(replace(sfxCopy([8, 9]), into(empty, { at: { tab: 'sfx', sfx: [63] } }))), action: 'replace',
        en: alone('Can\'t replace: past SFX 63'), zh: alone('无法替换：超出音效 63'),
      },
      {
        refusal: refusalOf(moveSong(stops, 0, 21, undefined)), action: 'move',
        en: alone('Can\'t move: patterns 21–22 are not free'), zh: alone('无法移动：模式 21–22 不是空模式'),
      },
      {
        refusal: refusalOf(moveSong(stops, 1, 2, undefined)), action: 'move',
        en: alone('Can\'t move: the song at pattern 0 would play differently'), zh: alone('无法移动：起始于模式 0 的歌曲的播放将改变'),
      },
      {
        refusal: refusalOf(moveSong(stops, 0, 10, codeOf([MAIN], [call('music', 11, 4, MAIN)]))), action: 'move',
        en: alone('Can\'t move: music(11) in main.lua, line 5, would play differently'), zh: alone('无法移动：main.lua 第 5 行的 music(11) 的播放将改变'),
      },
      {
        refusal: refusalOf(paste(song0(), into(playsOn, { at: atPattern(1) }))), action: 'paste',
        en: alone('Can\'t paste: at pattern 1, another song would play differently'), zh: alone('无法粘贴：放入模式 1 将改变其他歌曲的播放'),
      },
      {
        refusal: refusalOf(paste(song0(), into(playsOn))), action: 'paste',
        en: alone('Can\'t paste: wherever the song goes, another song would play differently'), zh: alone('无法粘贴：歌曲放入任何空位都将改变其他歌曲的播放'),
      },
      // The copied song does not play as in its cart, at every place tried or at the selected one, or once it replaces the
      // song; a stop flag where it would play on into a song after it leaves the sound modules no such case to show.
      {
        refusal: { kind: 'playsDifferently', action: 'paste', cause: 'copy' }, action: 'paste',
        en: alone('Can\'t paste: wherever the song goes, it would not play as in its cart'), zh: alone('无法粘贴：歌曲放入任何空位后，播放都将与来源卡带不同'),
      },
      {
        refusal: { kind: 'playsDifferently', action: 'paste', cause: 'copy', at: 30 }, action: 'paste',
        en: alone('Can\'t paste: at pattern 30, the song would not play as in its cart'), zh: alone('无法粘贴：放入模式 30 后，歌曲的播放将与来源卡带不同'),
      },
      {
        refusal: { kind: 'playsDifferently', action: 'replace', cause: 'copy' }, action: 'replace',
        en: alone('Can\'t replace: the new song would not play as in its cart'), zh: alone('无法替换：新歌曲的播放将与来源卡带不同'),
      },
      {
        refusal: { kind: 'playsDifferently', action: 'replace', cause: 'entry', entry: { pattern: 12, song: 12 } }, action: 'replace',
        en: alone('Can\'t replace: the song at pattern 12 would play differently'), zh: alone('无法替换：起始于模式 12 的歌曲的播放将改变'),
      },
      {
        refusal: refusalOf(paste(song0(), into(takenBut([20, 21, 22, 30, 31])))), action: 'paste',
        en: ['No room: no 4 free patterns in a row', 'the longest run is patterns 20–22', ''], zh: ['无法粘贴：缺少连续 4 个空模式', '最长的连续空模式为 20–22', ''],
      },
      {
        refusal: refusalOf(paste(song0(), into(takenBut([])))), action: 'paste',
        en: ['No room: no 4 free patterns in a row', 'no free pattern', ''], zh: ['无法粘贴：缺少连续 4 个空模式', '无空模式', ''],
      },
      // Two songs of six patterns, where the only free run, 10–19 or 10–16, holds the first and leaves the second too few.
      {
        refusal: refusalOf(paste(clipOf({ tab: 'music', selection: { kind: 'songs', songs: [0, 1] } }, sixes), into(takenBut(span(10, 19))))), action: 'paste',
        en: ['No room: no 6 free patterns in a row', 'the longest run left after the songs before it is patterns 16–19', ''],
        zh: ['无法粘贴：缺少连续 6 个空模式', '放入前面的歌曲后，最长的连续空模式为 16–19', ''],
      },
      {
        refusal: refusalOf(paste(clipOf({ tab: 'music', selection: { kind: 'songs', songs: [0, 1] } }, sixes), into(takenBut(span(10, 16))))), action: 'paste',
        en: ['No room: no 6 free patterns in a row', 'the longest run left after the songs before it is pattern 16', ''],
        zh: ['无法粘贴：缺少连续 6 个空模式', '放入前面的歌曲后，最长的连续空模式为 16', ''],
      },
      {
        refusal: refusalOf(paste(clipOf(songAt(0), oneBar()), into(takenBut([])))), action: 'paste',
        en: alone('No room: no free pattern'), zh: alone('无法粘贴：无空模式'),
      },
      {
        refusal: refusalOf(paste(song0(), into(empty, { at: atPattern(62) }))), action: 'paste',
        en: alone('No room: no 4 free patterns in a row from pattern 62'), zh: alone('无法粘贴：自模式 62 起缺少连续 4 个空模式'),
      },
      {
        refusal: refusalOf(paste(clipOf({ tab: 'music', selection: { kind: 'songs', songs: [0, 1] } }, fourAndOne), into(takenBut(span(60, 63)), { at: atPattern(60) }))),
        action: 'paste', en: alone('No room: no free pattern from pattern 60'), zh: alone('无法粘贴：自模式 60 起无空模式'),
      },
      {
        refusal: refusalOf(paste(sfxCopy([8, 12]), into(empty, { at: { tab: 'sfx', sfx: [63] } }))), action: 'paste',
        en: ['No room: 1 SFX slot short from SFX 63', '2 SFX to place, free slots: 1', ''], zh: ['无法粘贴：自音效 63 起缺少 1 个空音效', '需要 2 个空音效，可用 1 个', ''],
      },
      {
        refusal: refusalOf(replace(song0(), into(empty, { at: { tab: 'sfx', sfx: [9] } }))), action: 'replace',
        en: alone('To replace a song, select it on the Music tab first'), zh: alone('请先在“音乐”页选择要替换的歌曲'),
      },
      {
        refusal: refusalOf(replace(sfxCopy([8]), into(empty, { at: songAt(0) }))), action: 'replace',
        en: alone('To replace SFX, select them on the SFX tab first'), zh: alone('请先在“音效”页选择要替换的音效'),
      },
      {
        refusal: refusalOf(replace(both, into(short, { at: songAt(0) }))), action: 'replace',
        en: alone('Can\'t replace: the copy holds 2 songs'), zh: alone('无法替换：复制的内容包含 2 首歌曲'),
      },
      {
        refusal: refusalOf(replace(clipOf(songAt(0), six), into(short, { at: songAt(0) }))), action: 'replace',
        en: alone('No room: the new song needs 2 more patterns after pattern 11'), zh: alone('无法替换：模式 11 之后需要 2 个空模式'),
      },
      {
        refusal: refusalOf(replace(clipOf(songAt(0), fiveBars()), into(short, { at: songAt(0) }))), action: 'replace',
        en: alone('No room: the new song needs 1 more pattern after pattern 11'), zh: alone('无法替换：模式 11 之后需要 1 个空模式'),
      },
      // The sound modules never refuse for these: the host and the writer do.
      {
        refusal: { kind: 'soundUnreadable' }, action: 'paste',
        en: alone('Can\'t paste: the sound data of this cart cannot be read'), zh: alone('无法粘贴：无法读取此卡带的声音数据'),
      },
      {
        refusal: { kind: 'slides' }, action: 'change',
        en: alone('Can\'t change the cart: PICO-8 would then take the slides off the silent notes of this old cart'),
        zh: alone('无法修改卡带：修改后 PICO-8 将去除此旧版卡带中静音音符的滑音'),
      },
      {
        refusal: { kind: 'staleCode', file: 'file:///carts/main%20loop.lua' }, action: 'move',
        en: alone('Can\'t move: PICO-8-LS has not read the latest text of main loop.lua'), zh: alone('无法移动：语言服务器尚未读取 main loop.lua 的最新内容'),
      },
      // Whatever was asked, what failed is the edit of the cart.
      {
        refusal: { kind: 'notApplied' }, action: 'paste',
        en: alone('Can\'t change the cart: VS Code did not apply the edit'), zh: alone('无法修改卡带：VS Code 未应用此修改'),
      },
      {
        refusal: { kind: 'changedMeanwhile', file: 'file:///carts/main%20loop.lua' }, action: 'move',
        en: alone('Can\'t change the cart: main loop.lua changed while the edit was being prepared'),
        zh: alone('无法修改卡带：main loop.lua 在准备修改期间已被更改'),
      },
      {
        refusal: { kind: 'fileUnavailable', file: 'file:///carts/lib.lua' }, action: 'move',
        en: alone('Can\'t change the cart: lib.lua could not be opened'), zh: alone('无法修改卡带：未能打开 lib.lua'),
      },
      {
        refusal: { kind: 'sectionInRange', file: 'file:///carts/garden.p8', line: 6 }, action: 'move',
        en: alone('Can\'t change the cart: the code to replace in garden.p8, from line 6, holds a section header line'),
        zh: alone(`无法修改卡带：${format('{0} 第 {1} 行起待替换的代码中包含段标题行', 'garden.p8', 6)}`),
      },
      // An operation that writes failed, whatever was asked, or a copy did.
      {
        refusal: { kind: 'unexpected' }, action: 'paste',
        en: alone('Can\'t change the cart: an unexpected error occurred'), zh: alone('无法修改卡带：出现意外错误'),
      },
      {
        refusal: { kind: 'unexpected' }, action: 'copy',
        en: alone('Can\'t copy: an unexpected error occurred'), zh: alone('无法复制：出现意外错误'),
      },
    ];
    for (const { refusal, action, en: english, zh: chinese } of rows) {
      const r = word({ kind: 'refused', tab: 'music', action, refusal });
      assert.deepStrictEqual([lines(r.en, en), lines(r.zh, zh)], [english, chinese], JSON.stringify(refusal));
      assert.deepStrictEqual([r.en.outcome, r.en.undo, r.en.call, r.en.select], ['refused', false, undefined, undefined]);
    }
  });

  it('words a cart whose sprite and map data cannot be read', () => {
    const rows: [Action, string, string][] = [
      ['paste', 'Can\'t paste: the sprite and map data of this cart cannot be read', '无法粘贴：无法读取此卡带的精灵和地图数据'],
      ['replace', 'Can\'t replace: the sprite and map data of this cart cannot be read', '无法替换：无法读取此卡带的精灵和地图数据'],
      ['clear', 'Can\'t clear: the sprite and map data of this cart cannot be read', '无法清空：无法读取此卡带的精灵和地图数据'],
      ['copy', 'Can\'t copy: the sprite and map data of this cart cannot be read', '无法复制：无法读取此卡带的精灵和地图数据'],
    ];
    for (const [action, english, chinese] of rows) {
      const worded = (strings: ResultStrings) => wordEditRefusal(7, 'sprites', action, { kind: 'graphicsUnreadable' }, strings);
      const r = worded(en);
      assert.deepStrictEqual([lines(r, en), lines(worded(zh), zh)], [[english, '', ''], [chinese, '', '']], action);
      assert.deepStrictEqual([r.id, r.tab, r.outcome, r.undo, r.call, r.select], [7, 'sprites', 'refused', false, undefined, undefined]);
    }
  });
});
