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

export class TabInputCustom {
  constructor(readonly uri: StubUri, readonly viewType: string) {}
}

export interface StubTabGroup { viewColumn: number; tabs: { input: unknown; group: StubTabGroup }[] }

export function tabGroup(viewColumn: number, inputs: unknown[]): StubTabGroup {
  const group: StubTabGroup = { viewColumn, tabs: [] };
  group.tabs = inputs.map(input => ({ input, group }));
  return group;
}

// The file bytes that workspace.fs.readFile gives, by uri. A folder lists the files under it.
export const disk = new Map<string, Uint8Array>();

// What the editor holds and answers, which a test sets, and what the glue asked of it, which a test reads.
export const host = {
  documents: [] as { uri: StubUri; getText(): string }[],
  tabGroups: [] as StubTabGroup[],
  pick: (items: readonly unknown[]): unknown => undefined,
  executed: [] as unknown[][],
  messages: [] as string[],
  quickPicks: [] as { items: readonly unknown[]; options: unknown }[],
  commands: new Map<string, (...args: unknown[]) => unknown>(),
  hoverProviders: [] as { selector: unknown; provider: unknown }[],
  customEditors: [] as string[],
};

export function resetHost(): void {
  disk.clear();
  host.documents = [];
  host.tabGroups = [];
  host.pick = () => undefined;
  host.executed = [];
  host.messages = [];
  host.quickPicks = [];
  host.commands.clear();
  host.hoverProviders = [];
  host.customEditors = [];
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
  ViewColumn: { Beside: -2 },
  Uri: {
    joinPath: (base: StubUri, ...parts: string[]) => stubUri([base.path, ...parts].join('/')),
    // As on Windows, a path with backslashes becomes a uri path with slashes.
    file: (fsPath: string) => stubUri(fsPath.replace(/\\/g, '/'), fsPath),
    // The scheme comes before the first colon, and the path after it and any //.
    parse: (value: string): StubUri => {
      const [, scheme, path] = /^([^:]*):(?:\/\/)?(.*)$/.exec(value)!;
      return { scheme, path, fsPath: path, toString: () => value };
    },
  },
  l10n: { t: (message: string, ...values: unknown[]) => message.replace(/\{(\d+)\}/g, (match, i: string) => String(values[Number(i)] ?? match)) },
  workspace: {
    get textDocuments() { return host.documents; },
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
    tabGroups: { get all() { return host.tabGroups; } },
    showInformationMessage: async (message: string) => { host.messages.push(message); return undefined; },
    showQuickPick: async (items: readonly unknown[], options: unknown) => {
      host.quickPicks.push({ items, options });
      return host.pick(items);
    },
    registerCustomEditorProvider: (viewType: string) => { host.customEditors.push(viewType); return registration(); },
  },
  commands: {
    executeCommand: async (...args: unknown[]) => { host.executed.push(args); },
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
