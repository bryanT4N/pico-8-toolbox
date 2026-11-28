import * as vscode from 'vscode';
import { SharedRegion } from '../cart/cart';

const KEY = 'pico-8-toolbox.sharedRegion:';

export class SharedRegionStore implements vscode.Disposable {
  private readonly changed = new vscode.EventEmitter<vscode.Uri>();
  readonly onDidChange: vscode.Event<vscode.Uri> = this.changed.event;

  constructor(private readonly state: vscode.Memento) {}

  get(uri: vscode.Uri): SharedRegion {
    return this.state.get<SharedRegion>(KEY + uri.toString()) ?? 'undecided';
  }

  set(uri: vscode.Uri, value: SharedRegion): Thenable<void> {
    return this.state.update(KEY + uri.toString(), value).then(() => this.changed.fire(uri));
  }

  dispose(): void {
    this.changed.dispose();
  }
}
