import type { WebviewStrings } from '../view/protocol';
import { format } from '../view/describe';
import { element, icon, IconName } from './dom';

// Each tab that shows pixel art picks its own next zoom.
export interface ZoomToolEvents {
  zoomOut(): void;
  zoomIn(): void;
  fit(): void;
}

export interface ArtToolEvents extends ZoomToolEvents {
  flag(flag: number | null): void;
  grid(grid: boolean): void;
}

// zoom is the text of the zoom level.
export interface ArtToolState { flag: number | null; grid: boolean; zoom: string; fitting: boolean }

export interface ZoomTools {
  readonly element: HTMLElement;
  show(zoom: string, fitting: boolean): void;
}

export interface ArtTools {
  readonly elements: HTMLElement[];
  show(state: ArtToolState): void;
}

let flagGroups = 0;

export function iconButton(name: IconName, label: string, click: () => void): HTMLButtonElement {
  const button = element('button', 'ibtn', icon(name));
  button.title = label;
  button.setAttribute('aria-label', label);
  button.addEventListener('click', click);
  return button;
}

// The zoom of a tab that shows pixel art: zoom out, the level, zoom in and Fit.
export function zoomTools(strings: WebviewStrings, events: ZoomToolEvents): ZoomTools {
  const level = element('span', 'zlvl');
  // Fit shows its icon in place of its word where the tools are short of room (Shell.fit).
  const fit = element('button', 'tbtn fitbtn', element('span', 'ftext', strings.fit), icon('fit'));
  fit.title = strings.fit;
  fit.setAttribute('aria-label', strings.fit);
  fit.addEventListener('click', () => events.fit());
  const group = element('div', 'group', iconButton('zoomOut', strings.zoomOut, () => events.zoomOut()), level,
    iconButton('zoomIn', strings.zoomIn, () => events.zoomIn()), fit);
  group.setAttribute('role', 'group');
  group.setAttribute('aria-label', strings.zoom);
  return {
    element: group,
    show(zoom, fitting) {
      level.textContent = zoom;
      fit.setAttribute('aria-pressed', String(fitting));
    },
  };
}

// The tools of the Sprites and the Map tabs: the flag filter, the grid and the zoom.
export function artTools(strings: WebviewStrings, events: ArtToolEvents): ArtTools {
  let shown: ArtToolState | undefined;
  const label = element('span', 'glabel', strings.flags);
  label.id = `flags-${++flagGroups}`;
  const flags = [0, 1, 2, 3, 4, 5, 6, 7].map(flag => {
    const button = element('button', `flagbtn flag-${flag}`, element('span', '', String(flag)));
    button.title = format(strings.flag, flag);
    button.setAttribute('aria-label', button.title);
    button.addEventListener('click', () => events.flag(shown?.flag === flag ? null : flag));
    return button;
  });
  const flagGroup = element('div', 'group flags', label, ...flags);
  flagGroup.setAttribute('role', 'group');
  flagGroup.setAttribute('aria-labelledby', label.id);
  const grid = iconButton('grid', strings.grid, () => events.grid(!shown?.grid));
  const zoom = zoomTools(strings, events);
  return {
    elements: [flagGroup, element('div', 'vsep'), grid, element('div', 'vsep'), zoom.element],
    show(state) {
      shown = state;
      flags.forEach((button, flag) => button.setAttribute('aria-pressed', String(state.flag === flag)));
      grid.setAttribute('aria-pressed', String(state.grid));
      zoom.show(state.zoom, state.fitting);
    },
  };
}
