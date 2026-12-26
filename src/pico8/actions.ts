import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import { includedFiles, pathKey } from '../code/includes';
import { lsCartCode, showingWait } from '../code/ls';
import { readText } from '../commands/openCartView';
import type { CartSource } from '../view/cartView';
import { pathForPico8 } from './cartPath';
import {
  defaultExportName, EXPORT_EXTENSIONS, ExportFormat, ExportOutcome, ExportRequest, exportBaseName, exportTargets, exportWithPico8, holdsCode,
  nameInExport, needsLabel, PACKED_FOLDER, takenAlong, takesFurther,
} from './export';
import { furtherCarts } from './furtherCarts';
import type { FurtherCart } from './furtherCarts';
import { locatePico8, pico8Program } from './locate';
import { packCart } from './pack';
import type { OwnTexts, PackedCart } from './pack';

const EXPORT_TIMEOUT_MS = 2 * 60 * 1000;

// inStep: brings the generated file of a cart in step with the cart's code on the disk (m7 flow Call 11). ownTexts: the text of
// each generated file of a cart for the cart's code on the disk alone, by the file's path, as packCart takes it (m7 review F2).
// openedAs: the path by which PICO-8 is given a file.
export interface Pico8ActionsOptions {
  args?: readonly string[];
  platform?: NodeJS.Platform;
  isFile?: (file: string) => boolean;
  inStep?: (cart: vscode.Uri) => Promise<void>;
  ownTexts?: (cart: vscode.Uri) => Promise<OwnTexts>;
  openedAs?: typeof pathForPico8;
}

type Job = 'export' | 'convert';

// What comes of an export. PICO-8 is not started where the code has more characters than it exports, nor where the glyphs
// cannot be read, with the name of the file that they lack: it would export a broken game without a word. cart: the name of
// the further cart whose code that is; none for the game's own. noRoom: the cart's own code fits, but its text does not (m7
// review F3); stores: as Cause of pack.ts has it.
type CartOutcome = ExportOutcome | { kind: 'unreadable'; file: string } | { kind: 'tooLong'; cart?: string } | { kind: 'noRoom'; stores: boolean };

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

function isFileOnDisk(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

const exists = (file: string) => fs.promises.stat(file).then(() => true, () => false);

const readFile = (file: string) => fs.promises.readFile(file).catch(() => undefined);

const disk = {
  read: (file: string) => readFile(file).then(bytes => bytes && new TextDecoder().decode(bytes)),
  list: (folder: string) => fs.promises.readdir(folder).catch((): string[] => []),
};

const fileName = (uri: vscode.Uri) => path.posix.basename(uri.path);

const cartBase = (cartPath: string) => path.basename(cartPath).replace(/\.p8(\.png)?$/i, '');

const notStartedMessage = (error: string) => vscode.l10n.t('PICO-8 could not be started: {0}', error);

const labelMessage = () => vscode.l10n.t(
  'Exporting HTML or a binary needs the cart\'s label. Run the cart in PICO-8, press CTRL-7 to capture the label, then CTRL-S to save the cart.');

const unsafeNameMessage = () => vscode.l10n.t(
  'PICO-8 Toolbox does not export HTML or a binary under a name that has spaces, commas or characters outside ASCII, or that starts with a hyphen. Choose another name.');

// cartName, name: of the cart, and of the file that PICO-8 was to make of it.
function problemMessage(outcome: Exclude<CartOutcome, { kind: 'ok' }>, cartName: string, name: string, job: Job): string {
  switch (outcome.kind) {
    case 'noLabel':
      return labelMessage();
    case 'unsafeName':
      return unsafeNameMessage();
    case 'notStarted':
      return notStartedMessage(outcome.error);
    case 'timedOut':
      return job === 'convert'
        ? vscode.l10n.t('PICO-8 did not finish the conversion within 2 minutes.')
        : vscode.l10n.t('PICO-8 did not finish the export within 2 minutes.');
    case 'notOpened':
      return vscode.l10n.t('PICO-8 cannot open the cart on this computer because of characters in its path. Rename or move the cart so that the path has only ASCII characters.');
    case 'tooLarge':
      return vscode.l10n.t('The code of {0} is over PICO-8\'s limit of 15,616 compressed bytes, so it cannot be exported.', outcome.cart ?? cartName);
    case 'tooLong':
      return vscode.l10n.t('The code of {0} is over PICO-8\'s limit of 65,535 characters, so it cannot be exported.', outcome.cart ?? cartName);
    case 'noRoom':
      return outcome.stores
        ? vscode.l10n.t('The text does not fit in one cart, so the game cannot be exported to .p8.png. The code calls cstore, so blank sprites, map and sound effects are not used for glyph data. HTML and binary exports can hold several carts.')
        : vscode.l10n.t('The text does not fit in one cart, so the game cannot be exported to .p8.png. HTML and binary exports can hold several carts.');
    case 'unreadable':
      return vscode.l10n.t('{0} cannot be read, so the cart cannot be exported.', outcome.file);
    case 'failed':
      return outcome.output === ''
        ? vscode.l10n.t('PICO-8 did not create {0} and printed nothing.', name)
        : vscode.l10n.t('PICO-8 did not create {0}. It printed: {1}', name, outcome.output);
    case 'notWritten':
      return vscode.l10n.t('PICO-8 Toolbox could not write {0}: {1}', outcome.path, outcome.error);
  }
}

function formatName(format: ExportFormat): string {
  switch (format) {
    case 'html': return vscode.l10n.t('HTML');
    case 'bin': return vscode.l10n.t('Binary');
    case 'p8png': return vscode.l10n.t('.p8.png');
    case 'sheet': return vscode.l10n.t('Sprite sheet');
    case 'p8': return vscode.l10n.t('.p8');
  }
}

const saveFilters = (format: ExportFormat) => ({ [formatName(format)]: [EXPORT_EXTENSIONS[format].slice(1)] });

const listed = (files: readonly string[]) => files.join(vscode.l10n.t(', '));

const listedCarts = (carts: readonly string[]) => (carts.length <= 4 ? listed(carts)
  : vscode.l10n.t('{0} and {1} more carts', listed(carts.slice(0, 3)), carts.length - 3));

// Resolves with the error of a start that fails. PICO-8 is started detached so that it does not end with the extension
// host, and its output is not read.
function start(file: string, args: readonly string[], cwd: string): Promise<string | undefined> {
  return new Promise(resolve => {
    let child: ChildProcess;
    try {
      child = spawn(file, args, { cwd, detached: true, stdio: 'ignore' });
    } catch (error) {
      // On Windows, spawn throws instead of emitting error for a file that is not a program.
      resolve(messageOf(error));
      return;
    }
    child.unref();
    child.once('spawn', () => resolve(undefined));
    child.once('error', error => resolve(error.message));
  });
}

// A cart that does not load is left to PICO-8, which reports it.
async function hasLabel(cart: Pick<CartSource, 'load'>): Promise<boolean> {
  const loaded = await cart.load();
  return loaded.kind !== 'cart' || loaded.cart.hasLabel;
}

export class Pico8Actions {
  private readonly args: readonly string[];
  private readonly platform: NodeJS.Platform;
  private readonly isFile: (file: string) => boolean;
  private readonly inStep: Pico8ActionsOptions['inStep'];
  private readonly ownTexts: Pico8ActionsOptions['ownTexts'];
  private readonly openedAs: typeof pathForPico8;

  constructor(options: Pico8ActionsOptions = {}) {
    this.args = options.args ?? [];
    this.platform = options.platform ?? process.platform;
    this.isFile = options.isFile ?? isFileOnDisk;
    this.inStep = options.inStep;
    this.ownTexts = options.ownTexts;
    this.openedAs = options.openedAs ?? pathForPico8;
  }

  async run(cart: Pick<CartSource, 'uri' | 'format'>): Promise<void> {
    const opened = await this.openable(cart.uri);
    if (opened === undefined) return;
    const pico8 = await this.locate();
    if (pico8 === undefined || !await this.saveChanges(cart, vscode.l10n.t('Save All and Run'))) return;
    await this.bringInStep(cart);
    const error = await start(pico8, [...this.args, '-run', opened], path.dirname(cart.uri.fsPath));
    if (error !== undefined) void vscode.window.showErrorMessage(notStartedMessage(error));
  }

  async export(cart: Pick<CartSource, 'uri' | 'format' | 'load'>, format: ExportFormat): Promise<void> {
    const opened = await this.openable(cart.uri), cartPath = cart.uri.fsPath;
    if (opened === undefined) return;
    if (needsLabel(format) && !await hasLabel(cart)) return this.askForLabel(cart);
    const pico8 = await this.locate();
    if (pico8 === undefined || !await this.saveChanges(cart, vscode.l10n.t('Save All and Export'))) return;
    const destination = format === 'bin' ? await this.binaryDestination(cartPath) : await this.fileDestination(cartPath, format);
    if (destination === undefined) return;
    const base = exportBaseName(format, path.basename(destination));
    if (base === undefined) {
      void vscode.window.showErrorMessage(unsafeNameMessage());
      return;
    }
    const targets = exportTargets(format, base, destination);
    const asked = format === 'bin' ? undefined : destination;
    for (const target of targets) if (!await this.mayReplace(target, asked)) return;
    const name = path.basename(targets[0]);
    const holdsGame = cart.format === 'p8' && holdsCode(format), cartName = path.basename(cartPath);
    const further = holdsGame ? await furtherCarts(cartPath, disk, this.platform) : [];
    const { taken, misnamed, misplaced } = takenAlong(cartName, takesFurther(format) ? further : [], format);
    const request = this.request(pico8, opened, format, destination);
    const outcome = await this.withPico8(vscode.l10n.t('Exporting {0} with PICO-8…', name),
      () => (holdsGame ? this.exportGame(cart, taken, request) : exportWithPico8(request)));
    if (outcome.kind === 'noLabel') return this.askForLabel(cart);
    if (outcome.kind !== 'ok') {
      void vscode.window.showErrorMessage(problemMessage(outcome, cartName, name, 'export'));
      return;
    }
    const [file] = outcome.files, exported = path.basename(file);
    const pathsOf = (carts: readonly FurtherCart[]) => listedCarts(carts.map(one => path.relative(path.dirname(cartPath), one.path).split(path.sep).join('/')));
    const show = vscode.l10n.t('Show in Folder');
    const answer = vscode.window.showInformationMessage(
      further.length > 0 && !takesFurther(format) ? vscode.l10n.t('Exported {0}. The game also reads {1}, but a .p8.png holds only one cart.', exported, pathsOf(further))
        : taken.length > 0 ? vscode.l10n.t('Exported {0}, which includes {1}.', exported, pathsOf(taken))
          : vscode.l10n.t('Exported {0}.', exported), show);
    if (misnamed.length > 0) {
      void vscode.window.showWarningMessage(vscode.l10n.t(
        'The export does not include {0} because of the file name. Use only letters from A to Z, digits and underscores, and no name twice in one game.', pathsOf(misnamed)));
    }
    if (misplaced.length > 0) {
      void vscode.window.showWarningMessage(vscode.l10n.t(
        'The export does not include {0}, because the exported game would not find a cart in that folder. Move such a cart to the folder of {1}, and leave the folder out of its name in the code.', pathsOf(misplaced), cartName));
    }
    if (outcome.leftovers) {
      void vscode.window.showWarningMessage(vscode.l10n.t('The old export could not be removed and is still at {0}.', listed(outcome.leftovers)));
    }
    if (await answer === show) await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(file));
  }

  async convert(image: Pick<CartSource, 'uri'>): Promise<void> {
    const opened = await this.openable(image.uri), cartPath = image.uri.fsPath;
    if (opened === undefined) return;
    const pico8 = await this.locate();
    if (pico8 === undefined) return;
    const destination = await this.convertDestination(path.join(path.dirname(cartPath), cartBase(cartPath) + EXPORT_EXTENSIONS.p8));
    if (destination === undefined) return;
    const name = path.basename(destination);
    const outcome = await this.withPico8(vscode.l10n.t('Converting {0} with PICO-8…', path.basename(cartPath)),
      () => exportWithPico8(this.request(pico8, opened, 'p8', destination)));
    if (outcome.kind !== 'ok') {
      void vscode.window.showErrorMessage(problemMessage(outcome, path.basename(cartPath), name, 'convert'));
      return;
    }
    if (outcome.leftovers) {
      void vscode.window.showWarningMessage(vscode.l10n.t('The old file could not be removed and is still at {0}.', listed(outcome.leftovers)));
    }
    try {
      await vscode.window.showTextDocument(vscode.Uri.file(outcome.files[0]));
    } catch (error) {
      void vscode.window.showErrorMessage(vscode.l10n.t('{0} was written, but it could not be opened: {1}', name, messageOf(error)));
    }
  }

  async selectPico8(): Promise<string | undefined> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      filters: this.platform === 'win32' ? { 'PICO-8': ['exe'] } : undefined,
    });
    if (!picked || picked.length === 0) return undefined;
    const file = pico8Program(picked[0].fsPath, this.platform);
    try {
      await vscode.workspace.getConfiguration('pico-8-toolbox').update('pico8Path', file, vscode.ConfigurationTarget.Global);
    } catch (error) {
      void vscode.window.showErrorMessage(vscode.l10n.t('The setting pico-8-toolbox.pico8Path could not be written: {0}', messageOf(error)));
    }
    return file;
  }

  // The PICO-8 to start: the one the setting names; where the setting is empty, one at its usual locations; else the
  // file that the person selects from the message that says why none was found, undefined where none is selected.
  async locate(): Promise<string | undefined> {
    const setting = vscode.workspace.getConfiguration('pico-8-toolbox').get<unknown>('pico8Path');
    const found = locatePico8(typeof setting === 'string' ? setting : '', this.platform, os.homedir(), this.isFile);
    let message: string;
    switch (found.kind) {
      case 'found':
        return found.path;
      case 'notFound':
        message = vscode.l10n.t('PICO-8 was not found in its usual locations. Select the PICO-8 executable.');
        break;
      case 'settingRelative':
        message = vscode.l10n.t('The setting pico-8-toolbox.pico8Path must be an absolute path: {0}', found.path);
        break;
      case 'settingNotFile':
        message = vscode.l10n.t('The setting pico-8-toolbox.pico8Path does not name a file: {0}', found.path);
        break;
    }
    const select = vscode.l10n.t('Select PICO-8…');
    return await vscode.window.showErrorMessage(message, select) === select ? this.selectPico8() : undefined;
  }

  // The path by which PICO-8 is given the cart; undefined, once a message has said so, where the cart is not on this computer.
  private async openable(uri: vscode.Uri): Promise<string | undefined> {
    if (uri.scheme !== 'file') {
      void vscode.window.showErrorMessage(vscode.l10n.t('PICO-8 can only open carts saved on this computer.'));
      return undefined;
    }
    return this.openedAs(uri.fsPath, this.platform);
  }

  // PICO-8 captures the label, so the message runs the cart in it.
  private async askForLabel(cart: Pick<CartSource, 'uri' | 'format'>): Promise<void> {
    const run = vscode.l10n.t('Run in PICO-8');
    if (await vscode.window.showErrorMessage(labelMessage(), run) === run) await this.run(cart);
  }

  // The files of the cart's code: those PICO-8-LS gives, or, when it gives no answer or cannot read the cart, those that
  // the #include lines of the cart name.
  private async codeFiles(cart: vscode.Uri): Promise<string[]> {
    const code = await showingWait(lsCartCode(cart));
    if (code !== undefined && !code.incomplete.some(entry => entry.kind === 'not-read')) {
      return code.files.map(file => vscode.Uri.parse(file.uri).fsPath);
    }
    // A cart that cannot be read includes nothing here, and PICO-8 reports that it cannot load it.
    const text = await readText(cart.fsPath).catch(() => '');
    return includedFiles(cart.fsPath, text, this.platform);
  }

  // The further carts of the game and the files that they include, as the texts that are open here name them.
  private async furtherFiles(cartPath: string): Promise<string[]> {
    const open = new Map(vscode.workspace.textDocuments.filter(({ uri }) => uri.scheme === 'file')
      .map(document => [pathKey(document.uri.fsPath, this.platform), document]));
    const read = async (file: string) => open.get(pathKey(file, this.platform))?.getText() ?? disk.read(file);
    const further = await furtherCarts(cartPath, { ...disk, read }, this.platform);
    const included = await Promise.all(further.map(async cart => includedFiles(cart.path, await read(cart.path) ?? '', this.platform)));
    return [...further.map(cart => cart.path), ...included.flat()];
  }

  // PICO-8 reads the carts of the game and the files that they include from the disk.
  private async saveChanges(cart: Pick<CartSource, 'uri' | 'format'>, action: string): Promise<boolean> {
    if (cart.format !== 'p8') return true;
    const dirty = vscode.workspace.textDocuments.filter(document => document.isDirty && document.uri.scheme === 'file');
    // With no unsaved file, the answer of PICO-8-LS, which can wait for its first scan, would change nothing.
    if (dirty.length === 0) return true;
    const files = new Set([cart.uri.fsPath, ...await this.codeFiles(cart.uri), ...await this.furtherFiles(cart.uri.fsPath)]
      .map(file => pathKey(file, this.platform)));
    const unsaved = dirty.filter(document => files.has(pathKey(document.uri.fsPath, this.platform)));
    if (unsaved.length === 0) return true;
    const names = listed(unsaved.map(document => fileName(document.uri)));
    const message = unsaved.length === 1 ? vscode.l10n.t('{0} has unsaved changes.', names) : vscode.l10n.t('{0} have unsaved changes.', names);
    if (await vscode.window.showWarningMessage(message, { modal: true }, action) !== action) return false;
    // VS Code reports a save that fails.
    return (await Promise.all(unsaved.map(document => document.save()))).every(saved => saved);
  }

  private async fileDestination(cartPath: string, format: ExportFormat): Promise<string | undefined> {
    const chosen = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(path.dirname(cartPath), defaultExportName(format, cartBase(cartPath)))),
      filters: saveFilters(format),
    });
    return chosen?.fsPath;
  }

  // A binary export is a folder, and the Windows save dialog opens a folder whose name is typed into it, so it could
  // not choose the folder that the previous export left. The user picks the folder to export into instead.
  private async binaryDestination(cartPath: string): Promise<string | undefined> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: false,
      canSelectFolders: true,
      canSelectMany: false,
      defaultUri: vscode.Uri.file(path.dirname(cartPath)),
      openLabel: vscode.l10n.t('Export Here'),
    });
    if (!picked || picked.length === 0) return undefined;
    return path.join(picked[0].fsPath, defaultExportName('bin', cartBase(cartPath)));
  }

  // The save dialog asks before it replaces the file chosen in it, but PICO-8 also writes the .js of an HTML export,
  // the folder of a binary export, and a file named after the base when the chosen name has another extension.
  private async mayReplace(target: string, asked: string | undefined): Promise<boolean> {
    const stat = await fs.promises.stat(target).catch(() => undefined);
    if (!stat) return true;
    if (asked !== undefined && stat.isFile() && pathKey(target, this.platform) === pathKey(asked, this.platform)) return true;
    const replace = vscode.l10n.t('Replace');
    return await vscode.window.showWarningMessage(vscode.l10n.t('{0} already exists. Replace it?', path.basename(target)), { modal: true }, replace) === replace;
  }

  // VS Code keeps the unsaved text of an open document when its file changes on disk, and saving that text would undo
  // the conversion.
  private refusesUnsaved(file: string): boolean {
    const key = pathKey(file, this.platform);
    const unsaved = vscode.workspace.textDocuments.some(document =>
      document.isDirty && document.uri.scheme === 'file' && pathKey(document.uri.fsPath, this.platform) === key);
    if (unsaved) void vscode.window.showErrorMessage(vscode.l10n.t('Save or close {0} first.', path.basename(file)));
    return unsaved;
  }

  private async convertDestination(beside: string): Promise<string | undefined> {
    if (this.refusesUnsaved(beside)) return undefined;
    if (!await exists(beside)) return beside;
    const replace = vscode.l10n.t('Replace');
    const saveAs = vscode.l10n.t('Save As…');
    const answer = await vscode.window.showWarningMessage(vscode.l10n.t('{0} already exists.', path.basename(beside)), { modal: true }, replace, saveAs);
    if (answer === replace) return beside;
    if (answer !== saveAs) return undefined;
    const chosen = (await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(beside), filters: saveFilters('p8') }))?.fsPath;
    return chosen === undefined || this.refusesUnsaved(chosen) ? undefined : chosen;
  }

  // PICO-8 runs and exports the text that was just saved, whose characters the generated file then has. Where that fails,
  // the files on the disk are run or exported as they are.
  private async bringInStep(cart: Pick<CartSource, 'uri' | 'format'>): Promise<void> {
    if (cart.format !== 'p8') return;
    try {
      await this.inStep?.(cart.uri);
    } catch {
      // Whoever brings the file in step reports its failure.
    }
  }

  private request(pico8: string, cartPath: string, format: ExportFormat, destination: string): ExportRequest {
    return { pico8: { file: pico8, args: this.args }, cartPath, format, destination, timeoutMs: EXPORT_TIMEOUT_MS, platform: this.platform };
  }

  // PICO-8 exports the cart itself where that is all of the game, and else its copies, one after the other, as long as it finds
  // their code too large (m7 flow Call 11, m7 review F2). Where none fits, the message of a cart with glyph data names what
  // takes the room, its own code or its text (m7 review F3); any other is what PICO-8 found. further: the further carts that
  // the export takes along.
  private async exportGame(cart: Pick<CartSource, 'uri' | 'format'>, further: readonly FurtherCart[], request: ExportRequest): Promise<CartOutcome> {
    const own = await this.ownTextsOf(cart), taken = [];
    for (const one of further) {
      const source = { uri: vscode.Uri.file(one.path), format: cartFormat(one.path)! };
      taken.push({ path: one.path, name: nameInExport(one), own: await this.ownTextsOf(source) });
    }
    const packing = await packCart(cart.uri.fsPath, readFile, this.platform, own, takesFurther(request.format) ? taken : undefined);
    if (packing.kind === 'unreadable') return packing;
    // A cart that is not exported as it is has a copy, unless that is too long.
    let outcome: CartOutcome = packing.isWhole ? await exportWithPico8(request) : { kind: 'tooLong', cart: packing.longest };
    for (const copyOf of packing.copies) {
      if (outcome.kind !== 'tooLarge' && outcome.kind !== 'tooLong') return outcome;
      const copy = await copyOf();
      if (copy !== undefined) outcome = await exportWithPico8(this.copyRequest(request, copy));
    }
    if (outcome.kind !== 'tooLarge' && outcome.kind !== 'tooLong') return outcome;
    return await packing.cause(copy => this.fits(request, copy)) ?? outcome;
  }

  // The cart's own text of its generated files, once they are in step with it; none where it cannot be told, so that they are
  // exported as they stand.
  private async ownTextsOf(cart: Pick<CartSource, 'uri' | 'format'>): Promise<OwnTexts> {
    await this.bringInStep(cart);
    try {
      return await this.ownTexts?.(cart.uri) ?? new Map();
    } catch {
      // Whoever tells the text reports its failure.
      return new Map();
    }
  }

  // The export of a copy of the cart, which PICO-8 reads from a folder of its own.
  private copyRequest(request: ExportRequest, copy: PackedCart): ExportRequest {
    return { ...request, cartPath: `${PACKED_FOLDER}/${copy.cart}`, files: copy.files, further: copy.further };
  }

  // Whether PICO-8 exports a copy of the cart as the request asks: the judge of what takes the room of a cart that it does not
  // export (m7 review F3, Ruling 7). The export goes into a folder of the tool's own, which is taken away after, never to the
  // person's destination. Only PICO-8's answer that the copy is too large makes the cart's own code the cause; any other
  // answer, and a folder that cannot be made, leaves the text as the cause.
  private async fits(request: ExportRequest, copy: PackedCart): Promise<boolean> {
    const folder = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'pico-8-toolbox-')).catch(() => undefined);
    if (folder === undefined) return true;
    try {
      const destination = path.join(folder, path.basename(request.destination));
      return (await exportWithPico8({ ...this.copyRequest(request, copy), destination })).kind !== 'tooLarge';
    } finally {
      await fs.promises.rm(folder, { recursive: true, force: true, maxRetries: 5 }).catch(() => undefined);
    }
  }

  private withPico8(title: string, work: () => Promise<CartOutcome>): Thenable<CartOutcome> {
    return vscode.window.withProgress({ location: vscode.ProgressLocation.Notification, title }, work);
  }
}
