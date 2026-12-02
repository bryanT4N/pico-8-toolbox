import { element } from './dom';

// A button that opens a menu of items: the shared-memory status item, and the songs that the Music tab's chips have no
// room for. Opening the menu gives the focus to its checked item, or else its first, and the arrows move it from item to
// item. Escape closes the menu and gives the focus back to the button without also clearing the tab's selection. The
// menu closes when the focus leaves it and its button, which a click anywhere else does. A pick closes the menu and gives
// the focus back to the button, then calls pick with the index of the item.
export class PopupMenu {
  readonly element: HTMLElement;
  readonly menu = element('div', 'menu');
  private readonly button: HTMLButtonElement;
  private readonly pick: (index: number) => void;
  private items: HTMLButtonElement[] = [];

  constructor(className: string, button: HTMLButtonElement, pick: (index: number) => void) {
    this.button = button;
    this.pick = pick;
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    this.menu.setAttribute('role', 'menu');
    // A click on the menu's title or padding gives the focus to the menu itself, so the menu stays open.
    this.menu.tabIndex = -1;
    this.menu.hidden = true;
    this.element = element('div', className, button, this.menu);
    button.addEventListener('click', () => (this.menu.hidden ? this.open() : this.close()));
    this.element.addEventListener('focusout', event => {
      if (!this.element.contains(event.relatedTarget as Node | null)) this.close();
    });
    this.element.addEventListener('keydown', event => this.key(event));
  }

  // The menu holds what comes before the items, such as a title, and then the items.
  setItems(items: readonly HTMLButtonElement[], ...head: Node[]): void {
    this.items = [...items];
    this.items.forEach((item, index) => {
      item.tabIndex = -1;
      item.addEventListener('click', () => {
        this.close();
        this.button.focus();
        this.pick(index);
      });
    });
    this.menu.replaceChildren(...head, ...items);
  }

  close(): void {
    this.menu.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
  }

  private open(): void {
    this.menu.hidden = false;
    this.button.setAttribute('aria-expanded', 'true');
    (this.items.find(item => item.getAttribute('aria-checked') === 'true') ?? this.items[0])?.focus();
  }

  private key(event: KeyboardEvent): void {
    if (this.menu.hidden) return;
    const { items } = this;
    const at = items.findIndex(item => item === document.activeElement);
    const step = event.key === 'ArrowDown' || event.key === 'ArrowRight' ? 1 : event.key === 'ArrowUp' || event.key === 'ArrowLeft' ? -1 : 0;
    if (step !== 0 && items.length > 0) {
      const next = at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length;
      items[next].focus();
    } else if (event.key === 'Escape') {
      this.close();
      this.button.focus();
      event.stopPropagation();
    } else {
      return;
    }
    event.preventDefault();
  }
}
