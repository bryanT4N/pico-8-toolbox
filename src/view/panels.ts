import * as vscode from 'vscode';
import type { SoundClip } from '../sound/paste';
import { HostMessage, isRevealTarget, RevealTarget } from './protocol';
import type { SoundTools } from './soundTools';

export class CartPanels implements vscode.Disposable {
  // The panels of a cart, in the order they were last active, the most recent last.
  private readonly byKey = new Map<string, Set<vscode.WebviewPanel>>();
  private readonly pending = new Map<string, RevealTarget>();
  // A paste of Copy to Another Cart waits for the view of its cart as a target waits (design 2.8).
  private readonly pendingPastes = new Map<string, SoundClip>();
  private readonly sound = new Map<string, SoundTools>();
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
      // A target or a paste left for a view that has closed would otherwise reach the next view of the cart.
      this.pending.delete(key);
      this.pendingPastes.delete(key);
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

  // The sound tools of the view of a cart that registered last, which a paste from another view uses.
  registerSound(key: string, tools: SoundTools): vscode.Disposable {
    this.sound.set(key, tools);
    return new vscode.Disposable(() => {
      if (this.sound.get(key) === tools) this.sound.delete(key);
    });
  }

  soundTools(key: string): SoundTools | undefined {
    return this.sound.get(key);
  }

  pasteWhenReady(key: string, clip: SoundClip): void {
    this.pendingPastes.set(key, clip);
  }

  takePendingPaste(key: string): SoundClip | undefined {
    const clip = this.pendingPastes.get(key);
    this.pendingPastes.delete(key);
    return clip;
  }

  dispose(): void {
    this.refreshed.dispose();
  }
}
