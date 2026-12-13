export function element<K extends keyof HTMLElementTagNameMap>(tag: K, className = '', ...children: (Node | string)[]): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

export const px = (value: number) => `${value}px`;

export const overflows = (el: HTMLElement) => el.scrollWidth > el.clientWidth + 0.5;

export const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(high, value));

// On macOS ⌘ does what Ctrl does elsewhere, and the menu writes ⌘ and ⌥ for Ctrl and Alt (design 7.2, 7.4).
export const MAC = navigator.platform.startsWith('Mac');
export const primaryKey = (event: MouseEvent | KeyboardEvent) => (MAC ? event.metaKey : event.ctrlKey);

type Shape = ['path' | 'rect' | 'circle', Record<string, number | string>];

const path = (d: string): Shape => ['path', { d }];
const rect = (x: number, y: number, width: number, height: number, rx = 0): Shape => ['rect', { x, y, width, height, rx }];
const circle = (cx: number, cy: number, r: number): Shape => ['circle', { cx, cy, r }];
const solid = ([tag, values]: Shape): Shape => [tag, { ...values, fill: 'currentColor', stroke: 'none' }];

// size is the drawn size in CSS pixels and box the side of the viewBox.
const ICONS = {
  sprites: { size: 14, box: 14, stroke: 1.3, shapes: [rect(1.5, 1.5, 4.5, 4.5), rect(8, 1.5, 4.5, 4.5), rect(1.5, 8, 4.5, 4.5), rect(8, 8, 4.5, 4.5)] },
  map: { size: 14, box: 14, stroke: 1.3, shapes: [path('M1.5 3l3.5-1.5 4 1.5 3.5-1.5v9.5L9 12.5 5 11l-3.5 1.5z'), path('M5 1.5V11M9 3v9.5')] },
  sfx: { size: 14, box: 14, stroke: 1.3, shapes: [path('M1 7h2l1.5-4 2.5 8 2-6 1.5 2H13')] },
  music: { size: 14, box: 14, stroke: 1.3, shapes: [path('M5 11V2.5l7-1.5v8.5'), circle(3.5, 11, 1.8), circle(10.5, 9.5, 1.8)] },
  label: { size: 14, box: 14, stroke: 1.3, shapes: [rect(1.5, 2, 11, 10, 1), path('M2 10l3-3 2.5 2.5L9.5 7l3 3')] },
  // The tab of the Text page, a T, and the glyph of its notices, the same T larger (m7 Call 12).
  text: { size: 14, box: 14, stroke: 1.3, shapes: [path('M2.5 4.5v-2h9v2M7 2.5v9M5 11.5h4')] },
  letter: { size: 28, box: 28, stroke: 1.8, shapes: [path('M6 9V5h16v4M14 5v18M10 23h8')] },
  copy: { size: 13, box: 16, stroke: 1.4, shapes: [rect(5.5, 5.5, 8, 8, 1.2), path('M10.5 3.5V3a1 1 0 0 0-1-1H3a1 1 0 0 0-1 1v6.5a1 1 0 0 0 1 1h.5')] },
  check: { size: 13, box: 16, stroke: 1.6, shapes: [path('M3 8.5l3 3 7-7')] },
  chevronUp: { size: 12, box: 12, stroke: 1.3, shapes: [path('M3 7.5l3-3 3 3')] },
  chevronRight: { size: 16, box: 16, stroke: 1.3, shapes: [path('M6 4l4 4-4 4')] },
  chevronDown: { size: 16, box: 16, stroke: 1.3, shapes: [path('M4 6l4 4 4-4')] },
  code: { size: 13, box: 16, stroke: 1.4, shapes: [path('M5 4.5L1.5 8 5 11.5M11 4.5l3.5 3.5-3.5 3.5M9.5 3l-3 10')] },
  grid: { size: 14, box: 14, stroke: 1.2, shapes: [rect(1.5, 1.5, 11, 11), path('M1.5 5.2h11M1.5 8.8h11M5.2 1.5v11M8.8 1.5v11')] },
  // The tools of the image: Snap to the 8-Pixel Grid, a grid with its first square filled, Show in the Cart's Palette,
  // an eye, and the chevron of a button that opens a list, that of Colour Mapping (m5 image Call 7, m6 brief 9).
  snap: { size: 14, box: 14, stroke: 1.2, shapes: [path('M1.5 7.5h11M7.5 1.5v11M1.5 1.5h11v11h-11z'), solid(rect(2.5, 2.5, 4, 4))] },
  eye: { size: 14, box: 14, stroke: 1.2, shapes: [path('M1 7c1.4-2.5 3.5-3.8 6-3.8S11.6 4.5 13 7c-1.4 2.5-3.5 3.8-6 3.8S2.4 9.5 1 7z'), circle(7, 7, 1.9)] },
  list: { size: 14, box: 14, stroke: 1.2, shapes: [path('M4 5.5l3 3 3-3')] },
  // The switch Show Transparency of the Palette panel: a square of the chequered ground (m6 Call 9).
  chequer: { size: 14, box: 14, stroke: 1.2, shapes: [rect(1.5, 1.5, 11, 11), solid(rect(2, 2, 5, 5)), solid(rect(7, 7, 5, 5))] },
  // The tick after the title of a group of the Palette panel that holds the current palette, narrower than check, and
  // the buttons of a saved preset, Replace with Current Palette, a disk, and Clear, a bin (m6 design 4).
  tick: { size: 8, box: 8, stroke: 1.5, shapes: [path('M.75 4.5l2.25 2.25 4.25-4.75')] },
  save: { size: 14, box: 14, stroke: 1.2, shapes: [path('M2 1.5h8l2.5 2.5v8.5h-10.5z'), path('M4.5 1.5v3.5h5v-3.5'), rect(4.5, 8, 5, 4.5)] },
  trash: { size: 14, box: 14, stroke: 1.2, shapes: [path('M1.5 3.5h11M5.5 3.5V2h3v1.5'), path('M3 3.5l.8 9h6.4l.8-9'), path('M5.8 6v4.5M8.2 6v4.5')] },
  zoomOut: { size: 14, box: 14, stroke: 1.4, shapes: [path('M3 7h8')] },
  zoomIn: { size: 14, box: 14, stroke: 1.4, shapes: [path('M3 7h8M7 3v8')] },
  fit: { size: 14, box: 14, stroke: 1.3, shapes: [path('M1.5 4.5v-3h3M9.5 1.5h3v3M12.5 9.5v3h-3M4.5 12.5h-3v-3'), rect(4.5, 4.5, 5, 5)] },
  wave: { size: 16, box: 16, stroke: 1.3, shapes: [path('M2 8c1.5-4.5 2.5-4.5 4 0s2.5 4.5 4 0 2.5-4.5 4 0')] },
  loop: { size: 12, box: 12, stroke: 1.3, shapes: [path('M9.6 4.6A3.6 3.6 0 1 0 10 7'), path('M10.2 2.2v2.6H7.6')] },
  stop: { size: 12, box: 12, stroke: 1.3, shapes: [solid(rect(2.5, 2.5, 7, 7, 1))] },
  loopStart: { size: 12, box: 12, stroke: 1.3, shapes: [path('M2.5 2v8'), path('M5 6h5M7.5 3.5L10 6 7.5 8.5')] },
  loopEnd: { size: 12, box: 12, stroke: 1.3, shapes: [path('M9.5 2v8'), path('M7 6H2M4.5 3.5L2 6l2.5 2.5')] },
  play: { size: 12, box: 12, stroke: 1, shapes: [solid(path('M3 1.5l7.5 4.5L3 10.5z'))] },
  warning: { size: 28, box: 28, stroke: 1.8, shapes: [path('M14 4L26 24H2z'), path('M14 11v6M14 20.5v.5')] },
  fileX: { size: 28, box: 28, stroke: 1.8, shapes: [path('M7 3h10l5 5v17H7z'), path('M17 3v5h5M11 15l6 6M17 15l-6 6')] },
  camera: { size: 40, box: 40, stroke: 1.8, shapes: [rect(5, 11, 30, 21, 3), circle(20, 21.5, 6), path('M14 11l2.5-4h7l2.5 4')] },
  more: { size: 16, box: 16, stroke: 1, shapes: [solid(circle(3.5, 8, 1.25)), solid(circle(8, 8, 1.25)), solid(circle(12.5, 8, 1.25))] },
  spinner: { size: 14, box: 16, stroke: 1.6, shapes: [path('M8 2a6 6 0 1 1-6 6')] },
  alert: { size: 14, box: 16, stroke: 1.3, shapes: [path('M8 2.2l6.3 11.3H1.7z'), path('M8 6.6v3.3M8 11.5v.4')] },
};

export type IconName = keyof typeof ICONS;

const SVG = 'http://www.w3.org/2000/svg';

// A title shows as the icon's tooltip; screen readers skip the icon and read the label of what holds it.
export function icon(name: IconName, size: number = ICONS[name].size, title?: string): SVGSVGElement {
  const { box, stroke, shapes } = ICONS[name];
  const svg = document.createElementNS(SVG, 'svg');
  const attributes = { width: size, height: size, viewBox: `0 0 ${box} ${box}`, fill: 'none', stroke: 'currentColor', 'stroke-width': stroke, 'aria-hidden': 'true' };
  for (const [key, value] of Object.entries(attributes)) svg.setAttribute(key, String(value));
  if (title !== undefined) svg.append(Object.assign(document.createElementNS(SVG, 'title'), { textContent: title }));
  for (const [tag, values] of shapes) {
    const shape = document.createElementNS(SVG, tag);
    for (const [key, value] of Object.entries(values)) shape.setAttribute(key, String(value));
    svg.append(shape);
  }
  return svg;
}
