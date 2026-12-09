import * as vscode from 'vscode';

// A setting of the whole extension, which the global state keeps under the key, so that it holds for every cart and
// every workspace. read gives the setting's value for what is stored there, which may be nothing or a value that the
// setting does not take.
export class GlobalSetting<T> implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<void>();
  readonly onDidChange: vscode.Event<void> = this.changed.event;

  constructor(private readonly state: vscode.Memento, private readonly key: string, private readonly read: (stored: unknown) => T) {}

  get(): T {
    return this.read(this.state.get<unknown>(this.key));
  }

  set(value: T): Thenable<void> {
    return this.state.update(this.key, value).then(() => this.changed.fire());
  }

  dispose(): void {
    this.changed.dispose();
  }
}
