import * as vscode from 'vscode';

export interface Replacement { uri: vscode.Uri; range: vscode.Range; text: string }

// inverse[i] puts back the original text of the range that replacement i replaced, and its range is where the new text
// of that replacement lies. versions holds each document's version right after the edit, by uri string, or NaN where
// the text is not the one the edit made, because another change came before applyEdit resolved; the inverse ranges
// would then point at other text, so Undo has nothing to put back.
export interface AppliedEdit { inverse: Replacement[]; versions: Map<string, number> }

// The offset where each line of a text starts, with lines broken as VS Code breaks them.
function lineStarts(text: string): number[] {
  const starts = [0];
  for (const found of text.matchAll(/\r\n|\r|\n/g)) starts.push(found.index! + found[0].length);
  return starts;
}

function positionIn(starts: readonly number[], offset: number): vscode.Position {
  let line = starts.length - 1;
  while (starts[line] > offset) line--;
  return new vscode.Position(line, offset - starts[line]);
}

// Applies the replacements as one WorkspaceEdit, which VS Code undoes as one step (design 6.1), and keeps what undoes
// it. Every document of the edit must be open at the version that expected gives, which its ranges were made for;
// nothing awaits between that check and the edit, so that no change can come between them. changed: the uri of a
// document that is not, and nothing was applied. undefined: VS Code did not apply the edit. Replacements of one document
// must not overlap. Offsets and texts come from each document itself, and the inverse is worked out on the text that
// the edit makes, so that a later change cannot move its ranges.
export async function applyReplacements(replacements: readonly Replacement[], expected: ReadonlyMap<string, number>):
  Promise<AppliedEdit | { changed: string } | undefined> {
  type Span = { index: number; start: number; end: number; text: string };
  const documents = new Map<string, { document: vscode.TextDocument; text: string; spans: Span[] }>();
  for (const [index, { uri, range, text }] of replacements.entries()) {
    const key = uri.toString();
    let entry = documents.get(key);
    if (entry === undefined) {
      const document = vscode.workspace.textDocuments.find(open => open.uri.toString() === key);
      if (document === undefined || document.version !== expected.get(key)) return { changed: key };
      documents.set(key, entry = { document, text: document.getText(), spans: [] });
    }
    entry.spans.push({ index, start: entry.document.offsetAt(range.start), end: entry.document.offsetAt(range.end), text });
  }
  const edit = new vscode.WorkspaceEdit();
  for (const { uri, range, text } of replacements) edit.replace(uri, range, text);
  if (!await vscode.workspace.applyEdit(edit)) return undefined;

  const inverse: Replacement[] = [];
  const versions = new Map<string, number>();
  for (const [key, { document, text, spans }] of documents) {
    const ordered = [...spans].sort((a, b) => a.start - b.start || a.end - b.end);
    let after = '', at = 0;
    for (const span of ordered) {
      after += text.slice(at, span.start) + span.text;
      at = span.end;
    }
    after += text.slice(at);
    const starts = lineStarts(after);
    let moved = 0;
    for (const span of ordered) {
      const start = span.start + moved;
      const range = new vscode.Range(positionIn(starts, start), positionIn(starts, start + span.text.length));
      inverse[span.index] = { uri: document.uri, range, text: text.slice(span.start, span.end) };
      moved += span.text.length - (span.end - span.start);
    }
    versions.set(key, document.getText() === after ? document.version : NaN);
  }
  return { inverse, versions };
}

// Undo applies only to the documents as the edit left them: a later change of any of them would make the inverse
// ranges point at other text (design 6.2, Call 21). A document closed since has lost its version.
export function stillApplied(edit: AppliedEdit): boolean {
  return [...edit.versions].every(([key, version]) =>
    vscode.workspace.textDocuments.find(document => document.uri.toString() === key)?.version === version);
}
