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

export interface StubUri { path: string; fsPath: string; toString(): string }

export function stubUri(path: string): StubUri {
  return { path, fsPath: path, toString: () => 'file://' + path };
}

// The file bytes that workspace.fs.readFile gives, by uri.
export const disk = new Map<string, Uint8Array>();

const vscode = {
  Disposable,
  EventEmitter,
  Uri: { joinPath: (base: StubUri, ...parts: string[]) => stubUri([base.path, ...parts].join('/')) },
  l10n: { t: (message: string, ...values: unknown[]) => message.replace(/\{(\d+)\}/g, (match, i: string) => String(values[Number(i)] ?? match)) },
  workspace: {
    fs: {
      readFile: async (uri: StubUri) => {
        const bytes = disk.get(uri.toString());
        if (!bytes) throw new Error('no file ' + uri.toString());
        return bytes;
      },
    },
  },
};

// The glue imports vscode, which only the extension host provides; a test imports this module before the glue.
const loader = Module as unknown as { _load(request: string, ...rest: unknown[]): unknown };
const load = loader._load;
loader._load = function (this: unknown, request: string, ...rest: unknown[]) {
  return request === 'vscode' ? vscode : load.call(this, request, ...rest);
};
