import { ChildProcess, spawn } from 'child_process';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import * as vscode from 'vscode';
import { includedFiles, pathKey } from '../code/includes';
import { activeTabUri, readText } from '../commands/openCartView';
import type { CartSource } from '../view/cartView';
import { EXPORT_EXTENSIONS, ExportFormat, ExportOutcome, exportBaseName, exportTargets, exportWithPico8, needsLabel } from './export';
import { locatePico8, pico8CanOpen } from './locate';

const EXPORT_TIMEOUT_MS = 2 * 60 * 1000;

export interface Pico8ActionsOptions {
  // Arguments put before PICO-8's own.
  args?: readonly string[];
  platform?: NodeJS.Platform;
  isFile?: (file: string) => boolean;
}

const messageOf = (error: unknown) => error instanceof Error ? error.message : String(error);

function isFileOnDisk(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

const exists = (file: string) => fs.promises.stat(file).then(() => true, () => false);

const fileName = (uri: vscode.Uri) => path.posix.basename(uri.path);

function cartFormat(uri: vscode.Uri): CartSource['format'] | undefined {
  if (/\.p8\.png$/i.test(uri.path)) return 'p8png';
  return /\.p8$/i.test(uri.path) ? 'p8' : undefined;
}

// The name of the cart without .p8 or .p8.png, for the files made from it.
const cartBase = (cartPath: string) => path.basename(cartPath).replace(/\.p8(\.png)?$/i, '');

const notStartedMessage = (error: string) => vscode.l10n.t('PICO-8 could not be started: {0}', error);

const labelMessage = () =>
  vscode.l10n.t('Exporting HTML or a binary needs the cart\'s label. Run the cart in PICO-8, press CTRL-7 to capture the label, and save the cart.');

const unsafeNameMessage = () => vscode.l10n.t(
  'PICO-8 cannot export HTML or a binary under a name that has spaces, commas or characters outside ASCII, or that starts with a hyphen. Choose another name.');

function problemMessage(outcome: Exclude<ExportOutcome, { kind: 'ok' }>, name: string): string {
  switch (outcome.kind) {
    case 'noLabel':
      return labelMessage();
    case 'unsafeName':
      return unsafeNameMessage();
    case 'notStarted':
      return notStartedMessage(outcome.error);
    case 'timedOut':
      return vscode.l10n.t('PICO-8 did not finish the export within 2 minutes.');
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
  const loaded = await cart.load().catch(() => undefined);
  return loaded?.kind !== 'cart' || loaded.cart.hasLabel;
}

export class Pico8Actions {
  private readonly args: readonly string[];
  private readonly platform: NodeJS.Platform;
  private readonly isFile: (file: string) => boolean;

  constructor(options: Pico8ActionsOptions = {}) {
    this.args = options.args ?? [];
    this.platform = options.platform ?? process.platform;
    this.isFile = options.isFile ?? isFileOnDisk;
  }

  async run(cart: Pick<CartSource, 'uri' | 'format'>): Promise<void> {
    const cartPath = this.openablePath(cart.uri);
    if (cartPath === undefined) return;
    const pico8 = await this.findPico8();
    if (pico8 === undefined || !await this.saveChanges(cart, vscode.l10n.t('Save All and Run'))) return;
    const error = await start(pico8, [...this.args, '-run', cartPath], path.dirname(cartPath));
    if (error !== undefined) void vscode.window.showErrorMessage(notStartedMessage(error));
  }

  async export(cart: Pick<CartSource, 'uri' | 'format' | 'load'>, format: ExportFormat): Promise<void> {
    const cartPath = this.openablePath(cart.uri);
    if (cartPath === undefined) return;
    if (needsLabel(format) && !await hasLabel(cart)) {
      void vscode.window.showErrorMessage(labelMessage());
      return;
    }
    const pico8 = await this.findPico8();
    if (pico8 === undefined || !await this.saveChanges(cart, vscode.l10n.t('Save All and Export'))) return;
    const chosen = (await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(path.dirname(cartPath), cartBase(cartPath) + EXPORT_EXTENSIONS[format])),
      filters: saveFilters(format),
    }))?.fsPath;
    if (chosen === undefined) return;
    const base = exportBaseName(format, path.basename(chosen));
    if (base === undefined) {
      void vscode.window.showErrorMessage(unsafeNameMessage());
      return;
    }
    const targets = exportTargets(format, base, chosen);
    for (const target of targets) if (!await this.mayReplace(target, chosen)) return;
    const name = path.basename(targets[0]);
    const outcome = await this.exportWith(pico8, cartPath, format, chosen, name);
    if (outcome.kind !== 'ok') {
      void vscode.window.showErrorMessage(problemMessage(outcome, name));
      return;
    }
    const [file] = outcome.files;
    const show = vscode.l10n.t('Show in Folder');
    const answer = vscode.window.showInformationMessage(vscode.l10n.t('Exported {0}.', path.basename(file)), show);
    if (outcome.leftovers) {
      void vscode.window.showWarningMessage(vscode.l10n.t('The old export could not be removed and is still at {0}.', listed(outcome.leftovers)));
    }
    if (await answer === show) await vscode.commands.executeCommand('revealFileInOS', vscode.Uri.file(file));
  }

  // The .p8 goes beside the .p8.png, named after it.
  async convert(image: Pick<CartSource, 'uri'>): Promise<void> {
    const cartPath = this.openablePath(image.uri);
    if (cartPath === undefined) return;
    const pico8 = await this.findPico8();
    if (pico8 === undefined) return;
    const beside = path.join(path.dirname(cartPath), path.basename(cartPath).replace(/\.p8\.png$/i, '') + EXPORT_EXTENSIONS.p8);
    const destination = await this.convertDestination(beside);
    if (destination === undefined) return;
    const name = path.basename(destination);
    const outcome = await this.exportWith(pico8, cartPath, 'p8', destination, name);
    if (outcome.kind !== 'ok') {
      void vscode.window.showErrorMessage(problemMessage(outcome, name));
      return;
    }
    if (outcome.leftovers) {
      void vscode.window.showWarningMessage(vscode.l10n.t('The old file could not be removed and is still at {0}.', listed(outcome.leftovers)));
    }
    await vscode.window.showTextDocument(vscode.Uri.file(outcome.files[0]));
  }

  async selectPico8(): Promise<string | undefined> {
    const picked = await vscode.window.showOpenDialog({
      canSelectFiles: true,
      canSelectFolders: false,
      canSelectMany: false,
      filters: this.platform === 'win32' ? { 'PICO-8': ['exe'] } : undefined,
    });
    if (!picked || picked.length === 0) return undefined;
    const file = picked[0].fsPath;
    try {
      await vscode.workspace.getConfiguration('pico-8-toolbox').update('pico8Path', file, vscode.ConfigurationTarget.Global);
    } catch (error) {
      void vscode.window.showErrorMessage(vscode.l10n.t('The setting pico-8-toolbox.pico8Path could not be written: {0}', messageOf(error)));
    }
    return file;
  }

  private openablePath(uri: vscode.Uri): string | undefined {
    if (uri.scheme !== 'file') {
      void vscode.window.showErrorMessage(vscode.l10n.t('PICO-8 can only open carts saved on this computer.'));
      return undefined;
    }
    if (!pico8CanOpen(uri.fsPath, this.platform)) {
      void vscode.window.showErrorMessage(vscode.l10n.t(
        'PICO-8 cannot open a cart whose path has characters outside ASCII: {0}. Move the cart to a folder whose path has only ASCII characters.', uri.fsPath));
      return undefined;
    }
    return uri.fsPath;
  }

  private async findPico8(): Promise<string | undefined> {
    const setting = vscode.workspace.getConfiguration('pico-8-toolbox').get<unknown>('pico8Path');
    const found = locatePico8(typeof setting === 'string' ? setting : '', this.platform, os.homedir(), this.isFile);
    if (found.kind === 'found') return found.path;
    const message = found.kind === 'notFound'
      ? vscode.l10n.t('PICO-8 was not found in its usual locations. Select the PICO-8 executable to run, export and convert carts.')
      : vscode.l10n.t('The file named in the setting pico-8-toolbox.pico8Path does not exist: {0}', found.path);
    const select = vscode.l10n.t('Select PICO-8…');
    return await vscode.window.showErrorMessage(message, select) === select ? this.selectPico8() : undefined;
  }

  // PICO-8 reads the cart and the files it includes from the disk.
  private async saveChanges(cart: Pick<CartSource, 'uri' | 'format'>, action: string): Promise<boolean> {
    if (cart.format !== 'p8') return true;
    const cartPath = cart.uri.fsPath;
    // A cart that cannot be read includes nothing here, and PICO-8 reports that it cannot load it.
    const text = await readText(cartPath).catch(() => '');
    const files = new Set([cartPath, ...includedFiles(cartPath, text, this.platform)].map(file => pathKey(file, this.platform)));
    const unsaved = vscode.workspace.textDocuments.filter(document =>
      document.isDirty && document.uri.scheme === 'file' && files.has(pathKey(document.uri.fsPath, this.platform)));
    if (unsaved.length === 0) return true;
    const names = listed(unsaved.map(document => fileName(document.uri)));
    const message = unsaved.length === 1 ? vscode.l10n.t('{0} has unsaved changes.', names) : vscode.l10n.t('{0} have unsaved changes.', names);
    if (await vscode.window.showWarningMessage(message, { modal: true }, action) !== action) return false;
    // VS Code reports a save that fails.
    return (await Promise.all(unsaved.map(document => document.save()))).every(saved => saved);
  }

  // The save dialog asks before it replaces the file chosen in it, but PICO-8 also writes the .js of an HTML export,
  // the folder of a binary export, and a file named after the base when the chosen name has another extension.
  private async mayReplace(target: string, chosen: string): Promise<boolean> {
    const stat = await fs.promises.stat(target).catch(() => undefined);
    if (!stat || (stat.isFile() && pathKey(target, this.platform) === pathKey(chosen, this.platform))) return true;
    const replace = vscode.l10n.t('Replace');
    return await vscode.window.showWarningMessage(vscode.l10n.t('{0} already exists. Replace it?', path.basename(target)), { modal: true }, replace) === replace;
  }

  private async convertDestination(beside: string): Promise<string | undefined> {
    if (!await exists(beside)) return beside;
    const replace = vscode.l10n.t('Replace');
    const saveAs = vscode.l10n.t('Save As…');
    const answer = await vscode.window.showWarningMessage(vscode.l10n.t('{0} already exists.', path.basename(beside)), { modal: true }, replace, saveAs);
    if (answer === replace) return beside;
    if (answer !== saveAs) return undefined;
    return (await vscode.window.showSaveDialog({ defaultUri: vscode.Uri.file(beside), filters: saveFilters('p8') }))?.fsPath;
  }

  private exportWith(pico8: string, cartPath: string, format: ExportFormat, destination: string, name: string): Thenable<ExportOutcome> {
    return vscode.window.withProgress(
      { location: vscode.ProgressLocation.Notification, title: vscode.l10n.t('Exporting {0} with PICO-8…', name) },
      () => exportWithPico8({ pico8: { file: pico8, args: this.args }, cartPath, format, destination, timeoutMs: EXPORT_TIMEOUT_MS }));
  }
}

// The explorer passes the file that was clicked, and the command palette passes nothing, so the file of the active
// editor is taken.
export async function runCommand(actions: Pico8Actions, uri: vscode.Uri | undefined): Promise<void> {
  const target = uri ?? activeTabUri();
  const format = target && cartFormat(target);
  if (target && format) return actions.run({ uri: target, format });
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a .p8 or .p8.png file to run it in PICO-8.'));
}

export async function convertCommand(actions: Pico8Actions, uri: vscode.Uri | undefined): Promise<void> {
  const target = uri ?? activeTabUri();
  if (target && cartFormat(target) === 'p8png') return actions.convert({ uri: target });
  void vscode.window.showInformationMessage(vscode.l10n.t('Open a .p8.png file to convert it to .p8.'));
}
