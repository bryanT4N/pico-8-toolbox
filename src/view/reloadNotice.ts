import * as vscode from 'vscode';

const HIDE = 'pico-8-toolbox.hideReloadNotice';

// PICO-8 keeps the cart it loaded in memory, and saving it there writes the whole file, so after the first write of a
// window the person is told once, for every view, to load the cart again; Don't Show Again holds for every window
// after (design 6.2, Call 22).
export class ReloadNotice {
  private shown = false;

  constructor(private readonly globalState: vscode.Memento) {}

  afterWrite(): void {
    if (this.shown) return;
    this.shown = true;
    if (this.globalState.get(HIDE) === true) return;
    const hide = vscode.l10n.t('Don\'t Show Again');
    const message = vscode.l10n.t('If this cart is open in PICO-8, load it there again. Saving it from PICO-8 would overwrite this change.');
    // A failed store shows the notice again in the next window, which is all that it can cost.
    void Promise.resolve(vscode.window.showInformationMessage(message, hide))
      .then(answer => (answer === hide ? this.globalState.update(HIDE, true) : undefined))
      .then(undefined, () => undefined);
  }
}
