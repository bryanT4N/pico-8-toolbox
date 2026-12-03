import Module = require('module');

export class Disposable {
  constructor(private readonly callOnDispose: () => void) {}
  dispose(): void { this.callOnDispose(); }
}

export class EventEmitter<T> {
  private readonly listeners = new Set<(value: T) => void>();
  readonly event = (listener: (value: T) => void) => {
    this.listeners.add(listener);
    return new Disposable(() => this.listeners.delete(listener));
  };
  fire(value: T): void { [...this.listeners].forEach(listener => listener(value)); }
  dispose(): void { this.listeners.clear(); }
}

export interface StubUri { scheme: string; path: string; fsPath: string; toString(): string }

export function stubUri(path: string, fsPath = path): StubUri {
  return { scheme: 'file', path, fsPath, toString: () => 'file://' + path };
}

export class Range {
  constructor(readonly startLine: number, readonly startCharacter: number, readonly endLine: number, readonly endCharacter: number) {}
}

export class MarkdownString {
  isTrusted?: boolean | { readonly enabledCommands: readonly string[] };
  constructor(readonly value = '') {}
}

export class Hover {
  constructor(readonly contents: MarkdownString, readonly range?: Range) {}
}

export const TextEditorRevealType = { Default: 0, InCenter: 1, InCenterIfOutsideViewport: 2, AtTop: 3 };

export const ProgressLocation = { SourceControl: 1, Window: 10, Notification: 15 };

export class TabInputText {
  constructor(readonly uri: StubUri) {}
}

export class TabInputCustom {
  constructor(readonly uri: StubUri, readonly viewType: string) {}
}

export interface StubDocument { uri: StubUri; getText(): string; isDirty?: boolean; save?(): Promise<boolean> }

// A document of the text, with its lines as VS Code counts them: a text that ends in a line break has an empty last line.
export function textDocument(uri: StubUri, text: string) {
  const lines = text.split(/\r?\n/);
  return {
    uri,
    getText: () => text,
    lineCount: lines.length,
    lineAt: (line: number) => ({ text: lines[line], range: new Range(line, 0, line, lines[line].length) }),
  };
}

export interface Notification { kind: 'information' | 'warning' | 'error'; message: string; modal: boolean; items: string[] }

export interface StubTabGroup { viewColumn: number; tabs: { input: unknown; group: StubTabGroup }[] }

export function tabGroup(viewColumn: number, inputs: unknown[]): StubTabGroup {
  const group: StubTabGroup = { viewColumn, tabs: [] };
  group.tabs = inputs.map(input => ({ input, group }));
  return group;
}

// The file bytes that workspace.fs.readFile gives, by uri. A folder lists the files under it.
export const disk = new Map<string, Uint8Array>();

interface StubExtension { isActive: boolean; exports: unknown; activate(): Promise<unknown> }

// PICO-8-LS as extensions.getExtension gives it once a test installs it.
let pico8Ls: StubExtension | undefined;

// An extension whose activation fails is not active unless the test says so.
export function installLs(exports: unknown, options: { active?: boolean; failActivate?: boolean } = {}): { activations: number } {
  const installed = { activations: 0 };
  const isActive = options.active ?? !options.failActivate;
  const extension: StubExtension = {
    isActive,
    exports: isActive ? exports : undefined,
    activate: async () => {
      installed.activations++;
      if (options.failActivate) throw new Error('PICO-8-LS failed to activate');
      extension.isActive = true;
      extension.exports = exports;
      return exports;
    },
  };
  pico8Ls = extension;
  return installed;
}

// What the editor holds and answers, which a test sets, and what the glue asked of it, which a test reads.
// messages holds the text of the information messages, and notifications every message with its buttons.
export const host = {
  documents: [] as StubDocument[],
  // The paths of the workspace folders, in order.
  workspaceFolders: [] as string[],
  tabGroups: [] as StubTabGroup[],
  activeTab: undefined as unknown,
  pick: (items: readonly unknown[]): unknown => undefined,
  answer: (message: string, items: readonly string[]): string | undefined => undefined,
  openDialog: (options: unknown): unknown => undefined,
  saveDialog: (options: unknown): unknown => undefined,
  settings: new Map<string, unknown>(),
  settingError: undefined as Error | undefined,
  openError: undefined as Error | undefined,
  commandError: undefined as Error | undefined,
  executed: [] as unknown[][],
  messages: [] as string[],
  notifications: [] as Notification[],
  dialogs: [] as { kind: 'open' | 'save'; options: any }[],
  settingWrites: [] as unknown[][],
  // Each progress shown, with closed set once its task ends.
  progress: [] as { title: string; location: unknown; closed: boolean }[],
  shownDocuments: [] as { target: unknown; options: unknown }[],
  revealed: [] as { range: unknown; type: unknown }[],
  quickPicks: [] as { items: readonly unknown[]; options: unknown }[],
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  hoverProviders: [] as { selector: unknown; provider: unknown }[],
  customEditors: [] as string[],
  clipboard: [] as string[],
  // workspace.onDidSaveTextDocument, which a test fires for a document that it saves.
  saved: new EventEmitter<StubDocument>(),
};

export function resetHost(): void {
  disk.clear();
  pico8Ls = undefined;
  host.documents = [];
  host.workspaceFolders = [];
  host.tabGroups = [];
  host.activeTab = undefined;
  host.pick = () => undefined;
  host.answer = () => undefined;
  host.openDialog = () => undefined;
  host.saveDialog = () => undefined;
  host.settings.clear();
  host.settingError = undefined;
  host.openError = undefined;
  host.commandError = undefined;
  host.executed = [];
  host.messages = [];
  host.notifications = [];
  host.dialogs = [];
  host.settingWrites = [];
  host.progress = [];
  host.shownDocuments = [];
  host.revealed = [];
  host.quickPicks = [];
  host.commands.clear();
  host.hoverProviders = [];
  host.customEditors = [];
  host.clipboard = [];
  host.saved.dispose();
}

// A message can take an options object, such as { modal: true }, before its buttons.
function notify(kind: Notification['kind']) {
  return async (message: string, ...rest: unknown[]) => {
    const options = typeof rest[0] === 'object' && rest[0] !== null ? rest.shift() as { modal?: boolean } : {};
    const items = rest as string[];
    host.notifications.push({ kind, message, modal: options.modal === true, items });
    if (kind === 'information') host.messages.push(message);
    return host.answer(message, items);
  };
}

const FILE = 1;
const registration = () => new Disposable(() => undefined);

const vscode = {
  Disposable,
  EventEmitter,
  Hover,
  MarkdownString,
  Range,
  TabInputCustom,
  TabInputText,
  ViewColumn: { Beside: -2 },
  TextEditorRevealType,
  ConfigurationTarget: { Global: 1, Workspace: 2, WorkspaceFolder: 3 },
  ProgressLocation,
  Uri: {
    joinPath: (base: StubUri, ...parts: string[]) => stubUri([base.path, ...parts].join('/')),
    // As on Windows, a path with backslashes becomes a uri path with slashes.
    file: (fsPath: string) => stubUri(fsPath.replace(/\\/g, '/'), fsPath),
    // The scheme comes before the first colon, and the path after it and any //. As in VS Code, a scheme with a character
    // that a scheme cannot have is an error.
    parse: (value: string): StubUri => {
      const [, scheme, path] = /^([^:]*):(?:\/\/)?(.*)$/.exec(value)!;
      if (!/^\w[\w\d+.-]*$/.test(scheme)) throw new Error('[UriError]: Scheme contains illegal characters.');
      return { scheme, path, fsPath: path, toString: () => value };
    },
  },
  l10n: { t: (message: string, ...values: unknown[]) => message.replace(/\{(\d+)\}/g, (match, i: string) => String(values[Number(i)] ?? match)) },
  env: { clipboard: { writeText: async (text: string) => { host.clipboard.push(text); } } },
  extensions: {
    // VS Code matches an extension id in any case.
    getExtension: (id: string) => (id.toLowerCase() === 'bryant4n.pico-8-ls' ? pico8Ls : undefined),
  },
  workspace: {
    get textDocuments() { return host.documents; },
    onDidSaveTextDocument: host.saved.event,
    getWorkspaceFolder: (uri: StubUri) => {
      const index = host.workspaceFolders.findIndex(folder => uri.path === folder || uri.path.startsWith(folder + '/'));
      if (index < 0) return undefined;
      const folder = host.workspaceFolders[index];
      return { uri: stubUri(folder), name: folder.slice(folder.lastIndexOf('/') + 1), index };
    },
    // As VS Code gives it for a single folder: the path in the workspace folder that holds it, with forward slashes,
    // or else the path as it is, which it also gives for a workspace folder itself.
    asRelativePath: (pathOrUri: string | StubUri) => {
      const fsPath = typeof pathOrUri === 'string' ? pathOrUri : pathOrUri.fsPath;
      const slashed = fsPath.replace(/\\/g, '/');
      const folder = host.workspaceFolders.find(root => slashed.startsWith(root + '/'));
      return folder === undefined ? fsPath : slashed.slice(folder.length + 1);
    },
    // VS Code would also open a document from its file; here a test opens every document that the glue asks for.
    openTextDocument: async (uri: StubUri) => {
      const document = host.documents.find(open => open.uri.toString() === uri.toString());
      if (!document) throw new Error('no document ' + uri.toString());
      return document;
    },
    getConfiguration: (section: string) => ({
      get: (key: string) => host.settings.get(`${section}.${key}`),
      update: async (key: string, value: unknown, target: unknown) => {
        if (host.settingError) throw host.settingError;
        host.settingWrites.push([`${section}.${key}`, value, target]);
        host.settings.set(`${section}.${key}`, value);
      },
    }),
    fs: {
      readFile: async (uri: StubUri) => {
        const bytes = disk.get(uri.toString());
        if (!bytes) throw new Error('no file ' + uri.toString());
        return bytes;
      },
      readDirectory: async (uri: StubUri) => {
        const prefix = uri.toString() + '/';
        return [...disk.keys()]
          .filter(key => key.startsWith(prefix) && !key.slice(prefix.length).includes('/'))
          .map(key => [key.slice(prefix.length), FILE]);
      },
    },
  },
  window: {
    tabGroups: {
      get all() { return host.tabGroups; },
      get activeTabGroup() { return { activeTab: host.activeTab === undefined ? undefined : { input: host.activeTab } }; },
    },
    showInformationMessage: notify('information'),
    showWarningMessage: notify('warning'),
    showErrorMessage: notify('error'),
    showOpenDialog: async (options: unknown) => { host.dialogs.push({ kind: 'open', options }); return host.openDialog(options); },
    showSaveDialog: async (options: unknown) => { host.dialogs.push({ kind: 'save', options }); return host.saveDialog(options); },
    showTextDocument: async (target: unknown, options?: unknown) => {
      if (host.openError) throw host.openError;
      host.shownDocuments.push({ target, options });
      return { document: target, revealRange: (range: unknown, type: unknown) => { host.revealed.push({ range, type }); } };
    },
    withProgress: async (options: { title: string; location: unknown }, task: (progress: { report(value: unknown): void }) => Promise<unknown>) => {
      const shown = { title: options.title, location: options.location, closed: false };
      host.progress.push(shown);
      try {
        return await task({ report: () => undefined });
      } finally {
        shown.closed = true;
      }
    },
    showQuickPick: async (items: readonly unknown[], options: unknown) => {
      host.quickPicks.push({ items, options });
      return host.pick(items);
    },
    registerCustomEditorProvider: (viewType: string) => { host.customEditors.push(viewType); return registration(); },
  },
  commands: {
    executeCommand: async (...args: unknown[]) => {
      host.executed.push(args);
      if (host.commandError) throw host.commandError;
    },
    registerCommand: (id: string, run: (...args: unknown[]) => unknown) => { host.commands.set(id, run); return registration(); },
  },
  languages: {
    registerHoverProvider: (selector: unknown, provider: unknown) => { host.hoverProviders.push({ selector, provider }); return registration(); },
  },
};

// The glue imports vscode, which only the extension host provides; a test imports this module before the glue.
const loader = Module as unknown as { _load(request: string, ...rest: unknown[]): unknown };
const load = loader._load;
loader._load = function (this: unknown, request: string, ...rest: unknown[]) {
  return request === 'vscode' ? vscode : load.call(this, request, ...rest);
};
