import * as vscode from 'vscode';
import { HostMessage, isRevealTarget, RevealTarget } from './protocol';

export class CartPanels implements vscode.Disposable {
  // The panels of a cart, in the order they were last active, the most recent last.
  private readonly byKey = new Map<string, Set<vscode.WebviewPanel>>();
  private readonly pending = new Map<string, RevealTarget>();
  private readonly refreshed = new vscode.EventEmitter<string>();
  readonly onDidRefresh: vscode.Event<string> = this.refreshed.event;

  register(key: string, panel: vscode.WebviewPanel): vscode.Disposable {
    const panels = this.byKey.get(key) ?? new Set();
    panels.add(panel);
    this.byKey.set(key, panels);
    const activation = panel.onDidChangeViewState(() => {
      if (panel.active && panels.delete(panel)) panels.add(panel);
    });
    return new vscode.Disposable(() => {
      activation.dispose();
      panels.delete(panel);
      if (panels.size > 0 || this.byKey.get(key) !== panels) return;
      this.byKey.delete(key);
      // A target left for a view that has closed would otherwise select something in the next view of the cart.
      this.pending.delete(key);
    });
  }

  panels(key: string): readonly vscode.WebviewPanel[] {
    return [...(this.byKey.get(key) ?? [])];
  }

  refresh(key: string): void {
    this.refreshed.fire(key);
  }

  // Both reveal methods ignore a target that is not a RevealTarget in range, since a command can pass any value.
  reveal(key: string, target: RevealTarget): boolean {
    const panel = this.panels(key).at(-1);
    if (!panel || !isRevealTarget(target)) return false;
    // The cart view does not retain its webview while hidden, so a hidden panel gets the target after the ready
    // that its new webview sends.
    if (panel.visible) {
      this.pending.delete(key);
      const message: HostMessage = { type: 'reveal', target };
      void panel.webview.postMessage(message);
    } else {
      this.revealWhenReady(key, target);
    }
    panel.reveal();
    return true;
  }

  revealWhenReady(key: string, target: RevealTarget): void {
    if (isRevealTarget(target)) this.pending.set(key, target);
  }

  takePendingReveal(key: string): RevealTarget | undefined {
    const target = this.pending.get(key);
    this.pending.delete(key);
    return target;
  }

  dispose(): void {
    this.refreshed.dispose();
  }
}
