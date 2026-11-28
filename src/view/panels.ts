import * as vscode from 'vscode';

export class CartPanels implements vscode.Disposable {
  private readonly byKey = new Map<string, Set<vscode.WebviewPanel>>();
  private readonly refreshed = new vscode.EventEmitter<string>();
  readonly onDidRefresh: vscode.Event<string> = this.refreshed.event;

  register(key: string, panel: vscode.WebviewPanel): vscode.Disposable {
    const panels = this.byKey.get(key) ?? new Set();
    panels.add(panel);
    this.byKey.set(key, panels);
    return new vscode.Disposable(() => {
      panels.delete(panel);
      if (panels.size === 0 && this.byKey.get(key) === panels) this.byKey.delete(key);
    });
  }

  panels(key: string): readonly vscode.WebviewPanel[] {
    return [...(this.byKey.get(key) ?? [])];
  }

  refresh(key: string): void {
    this.refreshed.fire(key);
  }

  dispose(): void {
    this.refreshed.dispose();
  }
}
