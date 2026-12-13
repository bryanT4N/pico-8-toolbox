// The table directory of a TrueType file, or of a WOFF 1 file whose tables are inflated with the function given
// (m7 Call 3). A table that runs out of the file, or that does not inflate to its length, makes the file unreadable.

// Each table by its tag, as a view of its bytes.
export type Tables = ReadonlyMap<string, DataView>;

export function readTables(bytes: Uint8Array, inflate: (data: Uint8Array) => Uint8Array): Tables | 'format' | 'unreadable' {
  try {
    const view = viewOf(bytes);
    return tagAt(view, 0) === 'wOFF' ? woffTables(bytes, view, inflate) : sfntTables(bytes, view);
  } catch {
    return 'unreadable';
  }
}

function sfntTables(bytes: Uint8Array, view: DataView): Tables {
  const tables = new Map<string, DataView>();
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + i * 16;
    tables.set(tagAt(view, record), viewOf(part(bytes, view.getUint32(record + 8), view.getUint32(record + 12))));
  }
  return tables;
}

function woffTables(bytes: Uint8Array, view: DataView, inflate: (data: Uint8Array) => Uint8Array): Tables | 'format' {
  if (tagAt(view, 4) === 'OTTO') return 'format';
  const tables = new Map<string, DataView>();
  for (let i = 0; i < view.getUint16(12); i++) {
    const record = 44 + i * 20;
    const stored = part(bytes, view.getUint32(record + 4), view.getUint32(record + 8)), length = view.getUint32(record + 12);
    const data = stored.length < length ? inflate(stored) : stored;
    if (data.length !== length) throw new RangeError('a WOFF table of another length than its record says');
    tables.set(tagAt(view, record), viewOf(data));
  }
  return tables;
}

function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

function tagAt(view: DataView, offset: number): string {
  return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
}

function part(bytes: Uint8Array, offset: number, length: number): Uint8Array {
  if (offset + length > bytes.length) throw new RangeError('a table past the end of the file');
  return bytes.subarray(offset, offset + length);
}
