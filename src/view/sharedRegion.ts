import * as vscode from 'vscode';
import { isSharedRegion, SharedRegion } from '../cart/cart';

const KEY = 'pico-8-toolbox.sharedRegion:';

export class SharedRegionStore implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange: vscode.Event<vscode.Uri> = this.changed.event;

  constructor(private readonly state: vscode.Memento) {}

  get(uri: vscode.Uri): SharedRegion {
    const stored = this.state.get<unknown>(KEY + uri.toString());
    return isSharedRegion(stored) ? stored : 'undecided';
  }

  set(uri: vscode.Uri, value: SharedRegion): Thenable<void> {
    return this.state.update(KEY + uri.toString(), value).then(() => this.changed.fire(uri));
  }

  dispose(): void {
    this.changed.dispose();
  }
}
