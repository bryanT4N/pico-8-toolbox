import { element, icon } from './dom';

// A collapsible panel under the sprite sheet: a header row over its body (m5 palette Call 11). head is the header row.
// toggle is the button in it that holds the chevron, the title and what else is given, and fills the row's free width,
// so that a click anywhere on the row but on its controls toggles the panel; Enter and Space press it as they press any
// focused button, and it has no key handler of its own. controls, after the toggle, is the place for controls that are
// no part of it, empty unless a panel fills it. show says whether the body shows, which the tab's layout decides from
// the panels expanded and the room of the pane; a click on the toggle only asks the host to expand or collapse the
// panel (m5 palette Call 10, m5 image Call 6).
export interface PanelFrame {
  readonly element: HTMLElement;
  readonly head: HTMLElement;
  readonly toggle: HTMLButtonElement;
  readonly controls: HTMLElement;
  readonly body: HTMLElement;
  show(expanded: boolean): void;
}

export function panelFrame(title: string, toggle: () => void, ...inToggle: HTMLElement[]): PanelFrame {
  const chevron = element('span', 'pchev');
  const button = element('button', 'ptoggle', chevron, element('span', 'ptitle', title), ...inToggle);
  button.addEventListener('click', () => toggle());
  const controls = element('div', 'pcontrols');
  const head = element('div', 'phead', button, controls);
  const body = element('div', 'pbody');
  return {
    element: element('section', 'spanel', head, body),
    head,
    toggle: button,
    controls,
    body,
    // The chevron is put in only where the panel opens or closes, since a show that put it in anew between the press
    // and the release of a click on it would lose the click (main.ts).
    show(expanded) {
      if (button.getAttribute('aria-expanded') === String(expanded)) return;
      button.setAttribute('aria-expanded', String(expanded));
      chevron.replaceChildren(icon(expanded ? 'chevronDown' : 'chevronRight'));
      body.hidden = !expanded;
    },
  };
}
