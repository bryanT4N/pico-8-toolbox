import { clamp, element, icon } from './dom';

// A button that opens a menu of items: the options of the shared memory, and the songs that the Music tab's chips have no
// room for. Opening the menu gives the focus to its checked item, or else its first, and the arrows move it from item to
// item. Escape closes the menu and gives the focus back to the button without also clearing the tab's selection. The
// menu closes when the focus leaves it and its button, which a click anywhere else does. A pick closes the menu, gives
// the focus to the content where the item was clicked with the mouse, as a click on a tab does (Call 31), so that the
// keys act on what was picked, and back to the button where it was picked from the keyboard, then calls pick with the
// index of the item. A menu whose button is hidden, as that of the shared memory, which the menu of the Sprites and
// Map tabs opens, gives the focus back to the element it was opened with instead, and calls closed when it closes.
export class PopupMenu {
  readonly element: HTMLElement;
  readonly menu = element('div', 'menu');
  closed: (() => void) | undefined;
  private readonly button: HTMLButtonElement;
  private readonly content: HTMLElement;
  private readonly pick: (index: number) => void;
  private items: HTMLButtonElement[] = [];
  private back: HTMLElement | undefined;

  constructor(className: string, button: HTMLButtonElement, content: HTMLElement, pick: (index: number) => void) {
    this.button = button;
    this.content = content;
    this.pick = pick;
    button.setAttribute('aria-haspopup', 'menu');
    button.setAttribute('aria-expanded', 'false');
    this.menu.setAttribute('role', 'menu');
    // A click on the menu's title or padding gives the focus to the menu itself, so the menu stays open.
    this.menu.tabIndex = -1;
    this.menu.hidden = true;
    this.element = element('div', className, button, this.menu);
    button.addEventListener('click', () => (this.menu.hidden ? this.show() : this.close()));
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
      item.addEventListener('click', event => {
        this.close();
        if (event.detail > 0) this.content.focus({ preventScroll: true });
        else (this.back ?? this.button).focus();
        this.pick(index);
      });
    });
    this.menu.replaceChildren(...head, ...items);
  }

  close(): void {
    if (this.menu.hidden) return;
    this.menu.hidden = true;
    this.button.setAttribute('aria-expanded', 'false');
    this.closed?.();
  }

  // back, if given, takes the focus when the menu closes, in place of the button.
  show(back?: HTMLElement): void {
    this.back = back;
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
      (this.back ?? this.button).focus();
    } else {
      return;
    }
    // A key that the menu acts on goes no further than the menu, as in the menu of a tab: VS Code's webview page forwards
    // every keydown that reaches the window to the workbench, where Alt+← would also go back to the last editor and
    // Alt+→ forward (m4 move Call 10).
    event.preventDefault();
    event.stopPropagation();
  }
}

// An item of the menu of a tab: its words, the keys that do the same, which it shows at its right as VS Code's menus do,
// and whether it can be picked now. An item that cannot is grey and keeps its place, so that the menu keeps its height
// and its position (design 7.3). An item with checked is a switch, which shows a check at its left while it is on, or
// with choice one of a group of choices, of which the checked one is in force (import fixes brief 1).
export interface MenuAction { label: string; keys?: string; enabled: boolean; checked?: boolean; choice?: boolean; run(): void }

// The items of a menu, in groups with a line between two; and what opens it, a button, the button whose list it is, or a
// right-click at a point in CSS px of the window.
type MenuGroups = readonly (readonly MenuAction[])[];
type MenuOpener = HTMLElement | { listOf: HTMLElement } | { x: number; y: number };

// The room in CSS px that a layer keeps from the window's edges, and the popup of a colour of an image from the strips
// (m6 design 3.4).
export const MARGIN = 4;

// A layer over the view, drawn in the page, which a control or a point of the window opens; the control, if any, says by
// aria-expanded that the layer is open. The layer takes the focus from a click on its padding, so that the click keeps
// it open. Tab and Shift+Tab move the focus among the stops of the Tab key that it holds, and a Tab past either end
// closes it, as any Tab does where it holds none (m6 brief 9). It closes on Escape as well, when the focus leaves it
// but for its control, and on a press anywhere else, a press on the control being left to the control; Escape and Tab
// go no further than the layer. Closing gives the focus back to what it was given where the layer had it, or where
// nothing has it, and calls closed. The menu of a tab, whose items are no stops, and the popup of a colour of an image
// are such layers (m6 design 3.4).
export class Layer {
  closed: (() => void) | undefined;
  private anchor: HTMLElement | undefined;
  private back: HTMLElement | undefined;
  private readonly press = (event: PointerEvent) => {
    const target = event.target as Node | null;
    if (!this.element.contains(target) && !this.anchor?.contains(target)) this.close();
  };

  constructor(readonly element: HTMLElement) {
    element.tabIndex = -1;
    element.hidden = true;
    element.addEventListener('keydown', event => {
      if (event.key !== 'Escape' && event.key !== 'Tab') return;
      event.preventDefault();
      event.stopPropagation();
      const stops = Array.from(element.querySelectorAll<HTMLElement>('button:enabled')).filter(stop => stop.tabIndex >= 0);
      const at = stops.findIndex(stop => stop === document.activeElement);
      const next = event.key === 'Tab' ? stops[at + (event.shiftKey ? -1 : 1)] : undefined;
      if (next) next.focus({ preventScroll: true });
      else this.close();
    });
    element.addEventListener('focusout', event => {
      const next = event.relatedTarget as Node | null;
      if (!element.contains(next) && !this.anchor?.contains(next)) this.close();
    });
  }

  get open(): boolean {
    return !this.element.hidden;
  }

  // The control that opened the layer, while it is open.
  get opener(): HTMLElement | undefined {
    return this.open ? this.anchor : undefined;
  }

  // Shows the layer opened from anchor, none for a point of the window; back takes the focus when it closes.
  showFrom(anchor: HTMLElement | undefined, back: HTMLElement): void {
    this.anchor?.setAttribute('aria-expanded', 'false');
    this.anchor = anchor;
    this.back = back;
    anchor?.setAttribute('aria-expanded', 'true');
    this.element.hidden = false;
    document.addEventListener('pointerdown', this.press, true);
  }

  close(): void {
    if (this.element.hidden) return;
    this.element.hidden = true;
    this.anchor?.setAttribute('aria-expanded', 'false');
    document.removeEventListener('pointerdown', this.press, true);
    if (this.element.contains(document.activeElement) || document.activeElement === document.body) this.back?.focus({ preventScroll: true });
    this.closed?.();
  }

  // The layer lies where at gives for its size, and MARGIN px inside the window whatever at gives.
  place(at: (width: number, height: number) => { left: number; top: number }): void {
    const style = this.element.style;
    style.left = style.top = '0px';
    const { width, height } = this.element.getBoundingClientRect(), { left, top } = at(width, height);
    style.left = `${Math.round(clamp(left, MARGIN, innerWidth - width - MARGIN))}px`;
    style.top = `${Math.round(clamp(top, MARGIN, innerHeight - height - MARGIN))}px`;
  }
}

// The menu of the operations of a tab, which the More button of the info bar and a right-click on a tile, the sprite
// sheet or the map open, drawn in the page in the look of the menus above; the button Colour Mapping of the image opens
// it with the two methods (import fixes brief 1, m6 brief 9). From More it opens upward, its right edge at the
// button's; from a point it opens down and to the right, and upward or to the left where the window has no room that
// way; and as the list of a button it opens under the button, their left edges together, and over it where there is no
// room. Opening gives the focus to the choice in force, as the menus above give it to their checked item, or else to
// its first item that can be picked: a switch that is on does not take it, so that the menu of a tab opens on its first
// item (import fixes, review of Task 1). The arrows move it among the items that can be picked. It is a layer, which a
// pick closes as well.
export class ActionMenu extends Layer {
  private readonly label: string;
  private items: HTMLButtonElement[] = [];
  // What show was last given, and the name and the items as the menu shows them.
  private given: { groups: () => MenuGroups; at: MenuOpener; name: () => string } | undefined;
  private look = '';

  constructor(label: string) {
    super(element('div', 'menu actions'));
    this.label = label;
    this.element.setAttribute('role', 'menu');
    this.element.addEventListener('keydown', event => this.key(event));
  }

  // groups and name give the items and the name of the menu, the name of the tabs' menus unless given, when it opens and
  // at each refresh; back takes the focus when the menu closes.
  show(groups: () => MenuGroups, at: MenuOpener, back: HTMLElement, name = () => this.label): void {
    this.given = { groups, at, name };
    this.look = '';
    this.showFrom(at instanceof HTMLElement ? at : 'listOf' in at ? at.listOf : undefined, back);
    this.refresh();
    const inForce = this.items.find(item => item.matches('[role="menuitemradio"][aria-checked="true"]'));
    (inForce ?? this.items[0] ?? this.element).focus({ preventScroll: true });
  }

  // Brings an open menu up to date after the cart was shown again, and places it anew, as its button may have moved.
  // Items that read as before stay, since the browser sends no click where what was pressed has left the page. A menu
  // that has no items any more, as that of a panel which has collapsed, closes (m7 flow Ruling 8).
  refresh(): void {
    if (!this.open || !this.given) return;
    const { groups, at, name } = this.given, made = groups(), label = name(), look = JSON.stringify([label, made]);
    if (made.length === 0) {
      this.close();
      return;
    }
    if (look !== this.look) {
      this.look = look;
      this.element.setAttribute('aria-label', label);
      this.fill(made);
    }
    this.put(at);
  }

  // Where the focus is on an item, it goes to the new item at the same place, or to the menu itself where that one
  // cannot be picked: the menu closes once the focus leaves it.
  private fill(groups: MenuGroups): void {
    const all = () => Array.from(this.element.querySelectorAll<HTMLButtonElement>('.mitem'));
    const focused = all().findIndex(item => item === document.activeElement);
    if (focused >= 0) this.element.focus({ preventScroll: true });
    const nodes: HTMLElement[] = [];
    this.items = [];
    // A menu with a switch keeps a column for its check at the left of every item, as VS Code's menus do.
    const checks = groups.some(group => group.some(action => action.checked !== undefined));
    this.element.classList.toggle('checks', checks);
    groups.forEach((group, g) => {
      if (g > 0) {
        const line = element('div', 'msep');
        line.setAttribute('role', 'separator');
        nodes.push(line);
      }
      for (const action of group) {
        const label = element('span', 'mlabel', action.label);
        label.dataset.text = action.label;
        const item = element('button', 'mitem', label, element('span', 'mkey', action.keys ?? ''));
        if (checks) item.prepend(element('span', 'ck', ...(action.checked ? [icon('check', 14)] : [])));
        item.setAttribute('role', action.checked === undefined ? 'menuitem' : action.choice ? 'menuitemradio' : 'menuitemcheckbox');
        if (action.checked !== undefined) item.setAttribute('aria-checked', String(action.checked));
        item.tabIndex = -1;
        if (action.enabled) this.items.push(item);
        else item.setAttribute('aria-disabled', 'true');
        item.addEventListener('click', () => {
          if (!action.enabled) return;
          this.close();
          action.run();
        });
        nodes.push(item);
      }
    });
    this.element.replaceChildren(...nodes);
    const same = all()[focused];
    if (same && this.items.includes(same)) same.focus({ preventScroll: true });
  }

  // A menu whose button is hidden by now, as More is once a sound has ended (Call 10), stays where it is.
  private put(at: MenuOpener): void {
    if (at instanceof HTMLElement && at.getClientRects().length === 0) return;
    this.place((width, height) => {
      if (at instanceof HTMLElement) {
        const r = at.getBoundingClientRect();
        return { left: r.right - width, top: r.top - MARGIN - height >= MARGIN ? r.top - MARGIN - height : r.bottom + MARGIN };
      }
      if ('listOf' in at) {
        const r = at.listOf.getBoundingClientRect();
        return { left: r.left, top: r.bottom + MARGIN + height + MARGIN <= innerHeight ? r.bottom + MARGIN : r.top - MARGIN - height };
      }
      return { left: at.x + width + MARGIN <= innerWidth ? at.x : at.x - width, top: at.y + height + MARGIN <= innerHeight ? at.y : at.y - height };
    });
    // A label too long for the menu at its widest ends in an ellipsis, with its words as its tooltip (design 7.3).
    this.element.querySelectorAll<HTMLElement>('.mlabel').forEach(label => {
      if (label.scrollWidth > label.clientWidth + 0.5) label.title = label.dataset.text ?? '';
      else label.removeAttribute('title');
    });
  }

  private key(event: KeyboardEvent): void {
    const { items } = this, at = items.findIndex(item => item === document.activeElement);
    const step = event.key === 'ArrowDown' ? 1 : event.key === 'ArrowUp' ? -1 : 0;
    if (step !== 0 && items.length > 0) {
      items[at < 0 ? (step > 0 ? 0 : items.length - 1) : (at + step + items.length) % items.length].focus();
    } else if (event.key === 'Home' || event.key === 'End') {
      items[event.key === 'Home' ? 0 : items.length - 1]?.focus();
    } else {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
  }
}
