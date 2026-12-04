import * as vscode from 'vscode';
import { textOf } from './providers';

export interface Replacement { uri: vscode.Uri; range: vscode.Range; text: string }

// inverse[i] puts back the original text of the range that replacement i replaced, and its range is where the new text
// of that replacement lies; versions holds each document's version right after the edit, by uri string.
export interface AppliedEdit { inverse: Replacement[]; versions: Map<string, number> }

// The offset of a position in a text, with lines broken as VS Code breaks them.
function offsetIn(text: string, position: vscode.Position): number {
  const breaks = /\r\n|\r|\n/g;
  let start = 0;
  for (let line = 0; line < position.line; line++) {
    const found = breaks.exec(text);
    if (found === null) return text.length;
    start = found.index + found[0].length;
  }
  const next = breaks.exec(text);
  return Math.min(start + position.character, next === null ? text.length : next.index);
}

// Applies the replacements as one WorkspaceEdit, which VS Code undoes as one step (design 6.1), and keeps what undoes
// it. Replacements of one document must not overlap. A code file that is not open is read from the disk, as the edit
// opens it from there. Each range of the inverse lies in the new text: the ranges of a document, in order, move by what
// the replacements before them added or removed. undefined: VS Code did not apply the edit.
export async function applyReplacements(replacements: readonly Replacement[]): Promise<AppliedEdit | undefined> {
  type Span = { index: number; start: number; end: number; text: string };
  const documents = new Map<string, { uri: vscode.Uri; text: string; spans: Span[] }>();
  for (const [index, { uri, range, text }] of replacements.entries()) {
    const key = uri.toString();
    let document = documents.get(key);
    if (document === undefined) documents.set(key, document = { uri, text: await textOf(uri), spans: [] });
    document.spans.push({ index, start: offsetIn(document.text, range.start), end: offsetIn(document.text, range.end), text });
  }
  const edit = new vscode.WorkspaceEdit();
  for (const { uri, range, text } of replacements) edit.replace(uri, range, text);
  if (!await vscode.workspace.applyEdit(edit)) return undefined;

  const inverse: Replacement[] = [];
  const versions = new Map<string, number>();
  for (const [key, { uri, text, spans }] of documents) {
    const document = await vscode.workspace.openTextDocument(uri);
    versions.set(key, document.version);
    let moved = 0;
    for (const span of [...spans].sort((a, b) => a.start - b.start || a.end - b.end)) {
      const start = span.start + moved;
      const range = new vscode.Range(document.positionAt(start), document.positionAt(start + span.text.length));
      inverse[span.index] = { uri, range, text: text.slice(span.start, span.end) };
      moved += span.text.length - (span.end - span.start);
    }
  }
  return { inverse, versions };
}

// Undo applies only to the documents as the edit left them: a later change of any of them would make the inverse
// ranges point at other text (design 6.2, Call 21). A document closed since has lost its version.
export function stillApplied(edit: AppliedEdit): boolean {
  return [...edit.versions].every(([key, version]) =>
    vscode.workspace.textDocuments.find(document => document.uri.toString() === key)?.version === version);
}
