import * as fs from 'fs';
import * as os from 'os';
import * as vscode from 'vscode';
import { openCartView } from './commands/openCartView';
import { convertCommand, exportCommand, runCommand, showCodeCommand } from './commands/cartCommands';
import { compareKept, followKeptDiff, KEPT_SCHEME, KeptDocuments, restoreKept, tellCut } from './commands/keptCommands';
import { SHOW_IN_CART_VIEW, showInCartView } from './commands/showInCartView';
import { CartHoverProvider, HOVER_SELECTOR } from './hover/hoverProvider';
import { Pico8Actions } from './pico8/actions';
import { cartsFolder } from './pico8/cartsFolder';
import { Player } from './pico8/player';
import { CartClipboard } from './view/cartClipboard';
import { nodeDisk } from './view/cartDisk';
import type { CartDisk } from './view/cartDisk';
import { CartFiles } from './view/cartFiles';
import { movedToGlobal } from './view/cartState';
import { CartViewDeps, refreshOnSettings } from './view/cartView';
import { CodePalettes } from './view/codePalettes';
import { FontFolderStore } from './view/fontFolder';
import { FontStore } from './view/fontStore';
import { ImageFolderStore } from './view/imageFolder';
import { MAP_FOLLOWS_KEY, MapFollowsStore } from './view/mapFollows';
import { MatchingStore } from './view/matching';
import { PALETTE_KEY, PaletteStore } from './view/paletteStore';
import { CartPanels } from './view/panels';
import { PART_USES_KEY, PartUsesStore } from './view/partUses';
import { PICKS_KEY, PicksStore } from './view/picksStore';
import { PresetStore } from './view/presets';
import { CART_IMAGE_VIEW, CART_VIEW, CartImageEditorProvider, CartTextEditorProvider } from './view/providers';
import { RecentCarts } from './view/recent';
import { ReloadNotice } from './view/reloadNotice';
import { SHEET_PANELS_KEY, SheetPanelsStore } from './view/sheetPanels';
import { ShowTransparencyStore } from './view/showTransparency';
import { TextFiles } from './view/textFiles';
import { TextRestore } from './view/textRestore';
import { TRANSPARENCY_KEY, TransparencyStore } from './view/transparencyStore';

// The one player of the window (Call 15). It is not among the subscriptions: VS Code disposes those without waiting,
// and PICO-8's folder can go only after PICO-8 has exited, so deactivate ends it (Call 16).
let player: Player | undefined;

// The services of the text of the carts at hand, on the disk and with the global storage of the extension (m7 flow Calls 4
// to 9). PICO-8 writes a character that it lacks as several of its own, and a cart without the #include line that came
// after it had loaded the cart: TextRestore puts both back at once, from what the storage remembers, the same in every
// window, and tells the carts as they then stand. TextFiles keeps the generated file of every cart in step with the code
// of the carts that include it, from the record that it holds and the fonts of which FontStore keeps a copy. They are made
// in one turn, and the carts are found once all of them listen, since none is told twice; nothing waits for that. pico8Folder
// gives the folder in which PICO-8 keeps its carts.
export function textServices(disk: CartDisk, storage: vscode.Uri, log: Pick<vscode.LogOutputChannel, 'error' | 'warn'>,
  pico8Folder?: () => Promise<string>, platform: NodeJS.Platform = process.platform) {
  const cartFiles = new CartFiles(disk, pico8Folder, platform);
  const restore = new TextRestore(cartFiles, disk, storage, log);
  const fonts = new FontStore(storage, log);
  const text = new TextFiles(restore, cartFiles, fonts, storage, log);
  cartFiles.start();
  return { cartFiles, restore, fonts, text };
}

// The git that VS Code's git extension uses, which tells whether git tracks a cart (m7 flow Ruling 64); none without that
// extension, or where it is turned off or has found no git.
async function gitPath(): Promise<string | undefined> {
  const git = vscode.extensions.getExtension<{ getAPI(version: 1): { git: { path: string } } }>('vscode.git');
  try {
    return git && (git.isActive ? git.exports : await git.activate()).getAPI(1).git.path;
  } catch {
    return undefined;
  }
}

export function activate(context: vscode.ExtensionContext): void {
  // The lines that a person may look for go to a channel of the Output panel, which the README names. The name is that
  // of the product and is not translated.
  const log = vscode.window.createOutputChannel('PICO-8 Toolbox', { log: true });
  const panels = new CartPanels();
  // The settings that each cart keeps lie in the global state, the same in every window, as the state of a workspace
  // does not outlive a window without a folder. What earlier builds left in the workspace state is moved there before
  // anything reads it, and activation does not wait until it is stored. A view that has shown its cart while the write
  // of another window had taken the settings out shows it again at the end (m7 flow Call 12).
  const cartSettings = [PART_USES_KEY, MAP_FOLLOWS_KEY, PALETTE_KEY, TRANSPARENCY_KEY, SHEET_PANELS_KEY, PICKS_KEY];
  const notMoved = (error: unknown) => { log.error('The settings of the carts could not be moved out of the workspace state:', error); };
  void movedToGlobal(context.workspaceState, context.globalState, cartSettings).then(undefined, notMoved).then(() => panels.refreshStale());
  const shared = new PartUsesStore(context.globalState);
  const mapFollows = new MapFollowsStore(context.globalState);
  const palette = new PaletteStore(context.globalState);
  const transparency = new TransparencyStore(context.globalState);
  const codePalettes = new CodePalettes();
  const sheetPanels = new SheetPanelsStore(context.globalState);
  const picks = new PicksStore(context.globalState);
  // A setting that a person changes is moved no further, now or at the next start; a try that is reverted would come
  // back.
  for (const store of [shared, mapFollows, palette, transparency, sheetPanels, picks]) {
    store.onDidChange(uri => void context.workspaceState.update(store.keyOf(uri), undefined).then(undefined, notMoved));
  }
  const pico8Folder = () => cartsFolder(process.platform, process.env, os.homedir(), file => fs.promises.readFile(file, 'utf8'));
  const { cartFiles, restore, fonts, text } = textServices(nodeDisk(gitPath), context.globalStorageUri, log, pico8Folder);
  // How the colours of an image are mapped, the folder of the image chosen last, Show Transparency, the palette presets
  // and the folder of the font file given last hold for every workspace (import fixes brief 1, m6 Calls 9 and 15, m7
  // Call 8).
  const matching = new MatchingStore(context.globalState);
  const showTransparency = new ShowTransparencyStore(context.globalState);
  const presets = new PresetStore(context.globalState);
  const imageFolder = new ImageFolderStore(context.globalState);
  const fontFolder = new FontFolderStore(context.globalState);
  const recent = new RecentCarts();
  // Run and the exports bring the generated files of the cart in step first, which makes their records the ones used last
  // (m7 flow Calls 5 and 11). An export carries the text of the cart's own strings of each of them (m7 review F2).
  const actions = new Pico8Actions({ inStep: cart => text.inStep(cart, true), ownTexts: cart => text.ownTexts(cart) });
  const clipboard = new CartClipboard();
  // The notice's Don't Show Again holds for every workspace (design 6.2).
  const notice = new ReloadNotice(context.globalState);
  player = new Player({
    helper: vscode.Uri.joinPath(context.extensionUri, 'media', 'hidden-desktop.ps1').fsPath,
    // The reason can be that the desktop could not be made or that the program could not be started on it, so the line
    // names neither (Call 6).
    onVisible: reason => log.warn(`PICO-8 could not be started on a hidden desktop, so it is started directly: ${reason}`),
  });
  const deps: CartViewDeps = {
    extensionUri: context.extensionUri, panels, shared, mapFollows, palette, transparency, codePalettes, sheetPanels, matching, picks,
    showTransparency, presets, imageFolder, text, fonts, fontFolder, recent, actions, clipboard, notice, player, log,
  };
  context.subscriptions.push(
    log,
    panels,
    shared,
    mapFollows,
    palette,
    transparency,
    codePalettes,
    sheetPanels,
    matching,
    picks,
    showTransparency,
    presets,
    imageFolder,
    cartFiles,
    restore,
    fonts,
    text,
    fontFolder,
    clipboard,
    refreshOnSettings(deps),
    vscode.window.registerCustomEditorProvider(CART_VIEW, new CartTextEditorProvider(deps)),
    vscode.window.registerCustomEditorProvider(CART_IMAGE_VIEW, new CartImageEditorProvider(deps), { supportsMultipleEditorsPerDocument: true }),
    vscode.commands.registerCommand('pico-8-toolbox.openCartView', (uri?: vscode.Uri) => openCartView(uri, recent)),
    vscode.commands.registerCommand(SHOW_IN_CART_VIEW, (cartUri: unknown, target: unknown) => showInCartView(panels, cartUri, target)),
    vscode.commands.registerCommand('pico-8-toolbox.run', (uri?: vscode.Uri) => runCommand(actions, recent, uri)),
    vscode.commands.registerCommand('pico-8-toolbox.convert', (uri?: vscode.Uri) => convertCommand(actions, uri)),
    vscode.commands.registerCommand('pico-8-toolbox.exportHtml', (uri?: vscode.Uri) => exportCommand(actions, uri, 'html')),
    vscode.commands.registerCommand('pico-8-toolbox.exportBin', (uri?: vscode.Uri) => exportCommand(actions, uri, 'bin')),
    vscode.commands.registerCommand('pico-8-toolbox.exportP8png', (uri?: vscode.Uri) => exportCommand(actions, uri, 'p8png')),
    vscode.commands.registerCommand('pico-8-toolbox.exportSheet', (uri?: vscode.Uri) => exportCommand(actions, uri, 'sheet')),
    vscode.commands.registerCommand('pico-8-toolbox.showCode', (uri?: vscode.Uri) => showCodeCommand(uri)),
    vscode.commands.registerCommand('pico-8-toolbox.selectPico8', () => actions.selectPico8()),
    vscode.languages.registerHoverProvider(HOVER_SELECTOR, new CartHoverProvider({ shared, palette, transparency, showTransparency, codePalettes, recent })),
    // The versions that the tool's writes replaced, and the one message that those writes show by themselves (m7 flow Task 10).
    vscode.workspace.registerTextDocumentContentProvider(KEPT_SCHEME, new KeptDocuments(restore)),
    vscode.commands.registerCommand('pico-8-toolbox.compareKept', (uri?: vscode.Uri) => compareKept(restore, uri)),
    vscode.commands.registerCommand('pico-8-toolbox.restoreKept', (uri?: vscode.Uri) => restoreKept(restore, uri)),
    restore.onDidCut(cut => void tellCut(cut)),
    ...followKeptDiff(),
  );
  // Open Cart View and Run on a .lua file wait for this key, so that Lua projects without carts, which do not activate
  // the extension, do not get the buttons.
  void vscode.commands.executeCommand('setContext', 'pico-8-toolbox.active', true);
}

// VS Code waits up to 5 s for this promise, which settles once PICO-8 has exited and its folder is removed (Call 16).
export function deactivate(): Promise<void> {
  return player?.dispose() ?? Promise.resolve();
}
