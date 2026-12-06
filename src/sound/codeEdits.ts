import type { CodeEdit } from '../code/codeEdit';
import type { Call, CartCode } from '../code/ls';
import { slotOfCall } from './slots';
import type { SlotCall } from './slots';

// Rewrites each literal whose slot moved with the new slot as a decimal integer, whatever its old form, such as 0x0c,
// -5 or 70; a literal whose slot stays is left alone (Call 19, design 5).
export function renumberCalls(code: CartCode, sfx: ReadonlyMap<number, number>, patterns: ReadonlyMap<number, number>): CodeEdit[] {
  const edits: CodeEdit[] = [];
  for (const call of code.calls) {
    const from = slotOfCall(call);
    if (from === undefined) continue;
    const to = (call.name === 'sfx' ? sfx : patterns).get(from);
    if (to === undefined || to === from) continue;
    edits.push({ file: call.file, range: call.args[0].range, text: String(to) });
  }
  return edits;
}

export function callsTo(code: CartCode, name: SlotCall, slots: ReadonlySet<number>): Call[] {
  return code.calls.filter(call => {
    const slot = slotOfCall(call);
    return call.name === name && slot !== undefined && slots.has(slot);
  });
}

// The sfx and music calls whose argument 0 has no value; their slots are not known, so a result names them as not
// checked (design 5).
export function unnumberedCalls(code: CartCode): Call[] {
  return code.calls.filter(call => (call.name === 'sfx' || call.name === 'music') && call.args[0]?.value === undefined);
}
