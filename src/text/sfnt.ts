// The tables of a TrueType or an OpenType file, or of a WOFF 1 file, whose tables are inflated with the function given
// (m7 Call 3). A table that runs out of the file, or that does not inflate to its length, makes the file unreadable.

// Each table by its tag, as a view of its bytes.
export type Tables = ReadonlyMap<string, DataView>;

export function readTables(bytes: Uint8Array, inflate: (data: Uint8Array) => Uint8Array): Tables | 'unreadable' {
  try {
    const view = viewOf(bytes);
    return tagAt(view, 0) === 'wOFF' ? woffTables(bytes, view, inflate) : sfntTables(bytes, view);
  } catch {
    return 'unreadable';
  }
}

// A table that the font cannot be read without; throws where the font has none.
export function tableOf(tables: Tables, tag: string): DataView {
  const table = tables.get(tag);
  if (!table) throw new RangeError(`no ${tag} table`);
  return table;
}

function sfntTables(bytes: Uint8Array, view: DataView): Tables {
  const tables = new Map<string, DataView>();
  for (let i = 0; i < view.getUint16(4); i++) {
    const record = 12 + i * 16;
    tables.set(tagAt(view, record), viewOf(part(bytes, view.getUint32(record + 8), view.getUint32(record + 12))));
  }
  return tables;
}

function woffTables(bytes: Uint8Array, view: DataView, inflate: (data: Uint8Array) => Uint8Array): Tables {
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

export function viewOf(bytes: Uint8Array): DataView {
  return new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
}

export function tagAt(view: DataView, offset: number): string {
  return String.fromCharCode(view.getUint8(offset), view.getUint8(offset + 1), view.getUint8(offset + 2), view.getUint8(offset + 3));
}

// The bytes of a table; throws where they run out of those that hold them.
export function part(bytes: Uint8Array, offset: number, length: number): Uint8Array {
  if (offset + length > bytes.length) throw new RangeError('a table past the end of the file');
  return bytes.subarray(offset, offset + length);
}
