import * as path from 'path';
import * as vscode from 'vscode';
import { cartFormat } from '../cart/cart';
import { keyOf } from '../view/cartFiles';
import type { KeptVersion } from '../view/keptVersions';
import type { CutWrite, TextRestore } from '../view/textRestore';
import { activeTabUri } from './openCartView';

// The scheme of the read-only documents of the versions kept, and the context key that shows Restore This Version in the title
// bar of a diff with one of them (m7 flow Task 10).
export const KEPT_SCHEME = 'pico-8-toolbox-kept';
const KEPT_DIFF = 'pico-8-toolbox.keptDiff';

type Kept = Pick<TextRestore, 'versions' | 'keptBytes' | 'restoreKept'>;

const two = (value: number) => String(value).padStart(2, '0');
// The local date and time, as YYYY-MM-DD HH:MM:SS.
export function timeOf(time: number): string {
  const at = new Date(time);
  return `${at.getFullYear()}-${two(at.getMonth() + 1)}-${two(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}:${two(at.getSeconds())}`;
}

// The version as a document of its own, with the path of the cart, so that it reads as a cart.
const keptUri = (cart: vscode.Uri, version: KeptVersion) => vscode.Uri.from({ scheme: KEPT_SCHEME, path: cart.path, query: version.name });

// The active tab, as a diff whose original side is a version kept.
function keptDiff(): { kept: vscode.Uri; cart: vscode.Uri } | undefined {
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  return input instanceof vscode.TabInputTextDiff && input.original.scheme === KEPT_SCHEME ? { kept: input.original, cart: input.modified } : undefined;
}

// The diff of the version against the cart's file; its title is not translated.
export function showKept(cart: vscode.Uri, version: KeptVersion): Thenable<unknown> {
  const name = path.basename(cart.fsPath);
  return vscode.commands.executeCommand('vscode.diff', keptUri(cart, version), cart, `${name} (${timeOf(version.time)}) ↔ ${name}`);
}

// The explorer passes the file that was clicked and the title bar the file of its editor, and the command palette passes
// nothing, so the cart of the active editor is taken, of a diff the file on its right.
export async function compareKept(kept: Kept, uri: vscode.Uri | undefined): Promise<void> {
  const cart = uri ?? keptDiff()?.cart ?? activeTabUri();
  if (cart === undefined || cart.scheme !== 'file' || cartFormat(cart.path) !== 'p8') return;
  const name = path.basename(cart.fsPath), versions = await kept.versions(cart);
  if (versions.length === 0) {
    void vscode.window.showInformationMessage(vscode.l10n.t('No version of {0} from before the toolbox\'s changes is kept.', name));
    return;
  }
  const items = versions.map(version => ({ label: timeOf(version.time), version }));
  const picked = await vscode.window.showQuickPick(items, { placeHolder: vscode.l10n.t('Select a version of {0} to compare with the file', name) });
  if (picked !== undefined) await showKept(cart, picked.version);
}

// Refused while a document of the cart has unsaved changes, which the write would leave behind as another program's. The title
// bar of another group, whose editor shows another file, passes that file, and the button does nothing there.
export async function restoreKept(kept: Kept, uri: vscode.Uri | undefined): Promise<void> {
  const diff = keptDiff();
  if (diff === undefined || (uri !== undefined && uri.toString() !== diff.cart.toString())) return;
  const name = path.basename(diff.cart.fsPath), key = keyOf(diff.cart.fsPath);
  if (vscode.workspace.textDocuments.some(({ uri, isDirty }) => isDirty && uri.scheme === 'file' && keyOf(uri.fsPath) === key)) {
    void vscode.window.showErrorMessage(vscode.l10n.t('Save or revert the changes of {0} first.', name));
    return;
  }
  // The version as the list shows it, before the write keeps the cart's bytes as one of its own.
  const version = (await kept.versions(diff.cart).catch((): KeptVersion[] => [])).find(({ name: kept }) => kept === diff.kept.query);
  if (version !== undefined && await kept.restoreKept(diff.cart, version.name)) {
    void vscode.window.showInformationMessage(vscode.l10n.t('{0} is restored to the version of {1}.', name, timeOf(version.time)));
  } else {
    void vscode.window.showErrorMessage(vscode.l10n.t('{0} could not be restored. Try again in a moment.', name));
  }
}

// The one message that the safe writes show by themselves: a write that was cut off, whose cart another program has changed since.
export async function tellCut({ cart, version }: CutWrite): Promise<void> {
  const compare = vscode.l10n.t('Compare with the Version Before');
  const answer = await vscode.window.showWarningMessage(vscode.l10n.t('Writing back the text of {0} was cut off, and the file has changed since.', path.basename(cart.fsPath)), compare);
  if (answer === compare) await showKept(cart, version);
}

// The documents of the versions, as UTF-8; an empty one where the version is gone.
export class KeptDocuments implements vscode.TextDocumentContentProvider {
  constructor(private readonly kept: Kept) {}

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    return new TextDecoder().decode(await this.kept.keptBytes(uri.query) ?? new Uint8Array());
  }
}

// The context key that Restore This Version shows by, from the active tab, also one that VS Code restored as it started.
export function followKeptDiff(): vscode.Disposable[] {
  let isShown = false;
  const update = () => {
    const isKept = keptDiff() !== undefined;
    if (isKept === isShown) return;
    isShown = isKept;
    void vscode.commands.executeCommand('setContext', KEPT_DIFF, isKept);
  };
  update();
  return [vscode.window.tabGroups.onDidChangeTabs(update), vscode.window.tabGroups.onDidChangeTabGroups(update)];
}
