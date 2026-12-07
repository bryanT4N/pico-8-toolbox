// The widths of the bands of the selection ring, in device pixels: a black edge, a white band and a black edge, from
// the selected box outward (m5 design 2.1). It is bundled into the webview, so it imports nothing.
export interface RingBands { edge: number; middle: number; reach: number }

// cell is the device pixels of one sprite or one map cell. Around a cell under 16 the middle band is as wide as an edge.
export function ringBands(cell: number, dpr: number): RingBands {
  const edge = Math.max(1, Math.round(dpr));
  const middle = cell >= 16 ? Math.max(2, Math.round(2 * dpr)) : edge;
  return { edge, middle, reach: 2 * edge + middle };
}

// The room that a canvas of the ring has past what it rings: the reach of the widest ring at the pixel ratio (m5 Call
// 18).
export function ringMargin(dpr: number): number {
  return ringBands(16, dpr).reach;
}
