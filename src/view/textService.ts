import * as path from 'path';
import { isDeepStrictEqual } from 'util';
import * as vscode from 'vscode';
import { includedFile } from '../code/includes';
import { lsApiVersion, lsCartStrings, lsPresent } from '../code/ls';
import type { CartStrings } from '../code/ls';
import { generate } from '../text/generate';
import type { FontInput, Generated } from '../text/generate';
import { recordLine } from '../text/generated';
import type { TextRecord } from '../text/generated';
import { CodeReads, filesOf, keyOf } from './codeReads';
import type { CartReads } from './codeReads';
import type { FontFiles, FontState } from './fontFiles';
import type { TextFontShown, TextShown } from './protocol';
import { generatedFile, generatedIncludes, MAX_FONTS, recordOf, settingOf } from './textSettings';
import type { GeneratedIncludes, TextFont, TextSetting, TextSettingStore } from './textSettings';

// A string literal of the cart's code: file, the uri of the file it starts in, as PICO-8-LS gives it; raw and value, as
// the characters that the cart wants are told by them (m7 Call 6).
export interface TextString { file: string; raw: string; value: string }

// The reading of the strings of a cart's code (m7 Call 9). read: the literals in reading order, without those of the
// cart's own generated file. needsLs: no PICO-8-LS gives version 4 of its interface; install: VS Code has none at all,
// kept in the reading so that its coming or going is another reading. unreadable: no answer, a cart that PICO-8-LS did
// not read, or code cut by an error before any reading.
export type TextReading = { kind: 'read'; strings: TextString[] } | { kind: 'needsLs'; install: boolean } | { kind: 'unreadable' };

// The state of a cart's text, for the text of the cart given (m7 Call 9). setting: the cart's fonts as stored, or taken
// from a record, or none. fonts: each font of the setting, by code, with the state of its file. reading: the latest
// reading, undefined before the first. includes: the generated files that the text includes. record: that of the
// setting, which Generate writes; none without a font. generated: what Generate would give, while the setting has a
// font, every font reads and the reading is read. generate: Generate would change something, as the cart does not
// include its own generated file or that file's record differs from the setting's.
export interface TextState {
  setting: TextSetting;
  fonts: { font: TextFont; state: FontState }[];
  reading: TextReading | undefined;
  includes: GeneratedIncludes;
  record: TextRecord | undefined;
  generated: Generated | undefined;
  generate: boolean;
}

// What the service keeps of a cart besides its reading: what generate last gave the cart, with what it was given, which
// the state of a cart whose reading, fonts and included files have not changed gives again without building the stream
// again.
interface CartText extends CartReads<TextReading> {
  generated?: { reading: TextReading; left: string | undefined; fonts: FontInput[]; result: Generated };
}

const uriKey = (uri: string) => keyOf(vscode.Uri.parse(uri).fsPath);

const UNREADABLE: TextReading = { kind: 'unreadable' };

// The reading of an answer (m7 Call 9). The cart's own generated file may be missing, as before the first Generate or
// once deleted by hand, and its strings are the generated code's, which no text of the cart writes. A cart being typed
// into is cut and whole by turns, so a syntax error or another missing include keeps the last reading.
function readingOf(cart: vscode.Uri, answer: CartStrings | undefined, last: TextReading | undefined): TextReading {
  if (answer === undefined || answer.incomplete.some(part => part.kind === 'not-read')) return UNREADABLE;
  const own = keyOf(generatedFile(cart.fsPath, process.platform));
  const whole = answer.incomplete.every(part => {
    const file = part.kind === 'missing-include' ? includedFile(cart.fsPath, part.name, process.platform) : undefined;
    return file !== undefined && keyOf(file) === own;
  });
  if (!whole) return last?.kind === 'read' ? last : UNREADABLE;
  const strings = answer.strings.filter(s => uriKey(s.file) !== own).map(({ file, raw, value }) => ({ file, raw, value }));
  return { kind: 'read', strings };
}

// The text of a generated file on the disk, for its record; undefined where it cannot be read. Generate, its Undo, the
// keeping in step and PICO-8 read and write the file on the disk, and a document of it may hold an older text, or
// outlive its deleted file (m7 Call 9).
async function diskText(file: string): Promise<string | undefined> {
  try {
    return new TextDecoder().decode(await vscode.workspace.fs.readFile(vscode.Uri.file(file)));
  } catch {
    return undefined;
  }
}

const sameInputs = (a: readonly FontInput[], b: readonly FontInput[]) =>
  a.length === b.length && a.every((input, k) => input.code === b[k].code && input.font === b[k].font && input.only === b[k].only);

// The state of the text of every cart that a view shows (m7 Calls 8 and 9): the latest reading of the strings of each
// cart's code, read and awaited as the palette is, its fonts, and what Generate would give. onDidChange also tells that
// the fonts of a cart changed, or its generated file as Generate wrote it.
export class TextService extends CodeReads<TextReading, CartText> {
  constructor(readonly settings: TextSettingStore, readonly files: FontFiles) {
    super();
    this.subscriptions.push(settings.onDidChange(uri => this.changed.fire(uri)));
  }

  // The fonts of the cart as stored, or none.
  setting(cart: vscode.Uri): TextSetting {
    return this.settings.get(cart) ?? { fonts: [] };
  }

  // Asks PICO-8-LS now and gives the latest reading of the cart. Only the answer of the cart's latest read counts, and
  // an earlier read gives what the latest gives. An answer that is missing leaves the files to watch as they were.
  read(cart: vscode.Uri): Promise<TextReading> {
    const entry = this.entryOf(cart);
    const request = ++entry.request;
    const latest = (async (): Promise<TextReading> => {
      const version = await lsApiVersion();
      const needsLs = version === undefined || version < 4;
      const answer = needsLs ? undefined : await lsCartStrings(cart);
      if (request !== entry.request) return entry.latest!;
      if (answer !== undefined) entry.files = filesOf(cart, answer);
      const reading: TextReading = needsLs ? { kind: 'needsLs', install: !lsPresent() } : readingOf(cart, answer, entry.reading);
      if (entry.reading === undefined || !isDeepStrictEqual(entry.reading, reading)) {
        entry.reading = reading;
        this.changed.fire(entry.uri);
      }
      return entry.reading;
    })();
    entry.latest = latest;
    return latest;
  }

  // The state of the cart changed outside the service, as when Generate or its Undo wrote its generated file.
  refresh(cart: vscode.Uri): void {
    this.changed.fire(cart);
  }

  // The state of the cart for its text as given. A cart whose setting is not stored takes it from the record of its own
  // generated file where its text includes it, else from that of the first other generated file that it includes, and
  // stores it, once; a store that fails is tried again by the next state (m7 Call 8).
  async state(cart: vscode.Uri, cartText: string): Promise<TextState> {
    const platform = process.platform;
    const includes = await generatedIncludes(cart.fsPath, cartText, platform, diskText);
    const setting = this.settings.get(cart) ?? await this.fromRecord(cart, includes) ?? { fonts: [] };
    const fonts = await Promise.all(setting.fonts.map(async font => ({ font, state: await this.files.state(font.file) })));
    const reading = this.last(cart);
    const record = recordOf(setting, cart.fsPath, platform);
    const generated = this.generated(this.entryOf(cart), setting, fonts, reading, includes);
    const ownRecord = includes.own?.record;
    const generate = generated !== undefined && record !== undefined && (ownRecord === undefined || recordLine(ownRecord.record) !== recordLine(record));
    return { setting, fonts, reading, includes, record, generated, generate };
  }

  // The state of the cart's text as a view of it shows it (m7 Call 9).
  async shown(cart: vscode.Uri, cartText: string): Promise<TextShown> {
    const reading = this.last(cart);
    if (reading?.kind === 'needsLs') return { kind: 'needsLs', install: reading.install };
    return textShown(await this.state(cart, cartText));
  }

  private async fromRecord(cart: vscode.Uri, includes: GeneratedIncludes): Promise<TextSetting | undefined> {
    const found = includes.own?.record ?? includes.other?.record;
    if (found === undefined) return undefined;
    const setting = settingOf(found.record, cart.fsPath, process.platform);
    await Promise.resolve(this.settings.set(cart, setting)).then(undefined, () => undefined);
    return setting;
  }

  // What Generate would give: the default font first, then the others by code, from the literals of the reading without
  // those of the first included generated file of another name, whether Generate would replace it or not, since they
  // are generated code either way (m7 Calls 9 and 10).
  private generated(entry: CartText, setting: TextSetting, fonts: TextState['fonts'], reading: TextReading | undefined,
    includes: GeneratedIncludes): Generated | undefined {
    if (reading?.kind !== 'read' || fonts.length === 0) return undefined;
    const ordered = [...fonts.filter(({ font }) => font.code === setting.default), ...fonts.filter(({ font }) => font.code !== setting.default)];
    const inputs: FontInput[] = [];
    for (const { font, state } of ordered) {
      if (typeof state === 'string') return undefined;
      inputs.push({ code: font.code, font: state, only: font.only === true });
    }
    const left = includes.other === undefined ? undefined : keyOf(includes.other.path);
    const kept = entry.generated;
    if (kept !== undefined && kept.reading === reading && kept.left === left && sameInputs(kept.fonts, inputs)) return kept.result;
    const literals = reading.strings.filter(s => left === undefined || uriKey(s.file) !== left).map(({ raw, value }) => ({ raw, value }));
    const result = generate(inputs, literals);
    entry.generated = { reading, left, fonts: inputs, result };
    return result;
  }
}

// The state as a view shows it: the fonts by code, with their sizes or the problems of their files, and what Generate
// would give (m7 Call 9).
export function textShown(state: TextState): TextShown {
  const { setting, fonts, reading, includes, generated } = state;
  const shownFonts = fonts.map(({ font, state: read }): TextFontShown => {
    const share = generated?.fonts.find(entry => entry.code === font.code);
    return {
      code: font.code,
      name: path.basename(font.file),
      ...(typeof read === 'string' ? { problem: read } : { size: read.size }),
      only: font.only === true,
      ...(share === undefined ? {} : { bytes: share.bytes }),
      missing: share?.missing ?? [],
    };
  });
  return {
    kind: 'fonts',
    fonts: shownFonts,
    ...(setting.default === undefined ? {} : { default: setting.default }),
    canAdd: setting.fonts.length < MAX_FONTS,
    code: reading === undefined ? 'notRead' : reading.kind === 'read' ? 'read' : 'unreadable',
    generate: state.generate,
    ...(includes.own?.record === undefined ? {} : { file: { name: includes.name, line: includes.own.line + 1 } }),
    ...(generated === undefined ? {} : { bytes: generated.bytes, tokens: generated.tokens }),
  };
}
