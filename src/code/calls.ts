export type CallKind = 'spr' | 'sfx' | 'music';

// start and end are the columns of the number: start <= character < end.
export interface CallAt { kind: CallKind; value: number; start: number; end: number }

const LIMITS: Record<CallKind, number> = { spr: 255, sfx: 63, music: 63 };

// PICO-8 0.2.7 also reads 0X, 0B and upper-case hex digits in a number.
const CALL = /(spr|sfx|music)\( *(0[xX][0-9a-fA-F]+|0[bB][01]+|[0-9]+) *[,)]/dg;

export function callAt(line: string, character: number): CallAt | undefined {
  for (const match of line.matchAll(CALL)) {
    if (/[A-Za-z0-9_.:]/.test(line[match.index - 1] ?? '')) continue;
    const [start, end] = match.indices![2];
    if (character < start || character >= end) continue;
    const kind = match[1] as CallKind;
    const value = Number(match[2]);
    return value <= LIMITS[kind] ? { kind, value, start, end } : undefined;
  }
  return undefined;
}
