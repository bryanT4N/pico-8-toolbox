import * as vscode from 'vscode';

// A setting that each cart keeps in the state given, under the key followed by the cart's uri. read gives the
// setting's value for what is stored there, which may be nothing or a value that the setting does not take.
export class CartSetting<T> implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange: vscode.Event<vscode.Uri> = this.changed.event;

  constructor(private readonly state: vscode.Memento, private readonly key: string, private readonly read: (stored: unknown) => T) {}

  // The key of the cart's setting in the state.
  keyOf(uri: vscode.Uri): string {
    return this.key + uri.toString();
  }

  get(uri: vscode.Uri): T {
    return this.read(this.state.get<unknown>(this.keyOf(uri)));
  }

  set(uri: vscode.Uri, value: T): Thenable<void> {
    return this.state.update(this.keyOf(uri), value).then(() => this.changed.fire(uri));
  }

  dispose(): void {
    this.changed.dispose();
  }
}
