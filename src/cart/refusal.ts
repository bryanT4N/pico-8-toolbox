// What the user asked for when an operation was refused; the result opens with it ("Can't move: …").
export type Action = 'move' | 'paste' | 'replace' | 'change' | 'copy' | 'clear';

// Why an operation of any tab was refused or failed: a section that it reads cannot be read, the writer refused the new
// rows, PICO-8-LS has not read the text, the code to replace runs across a line that starts a section, the edit could not
// be made, or the operation threw. A copy makes no edit, so of these only an unreadable section and a throw can concern
// it.
export type EditRefusal =
  | { kind: 'soundUnreadable' }                                          // __sfx__ or __music__
  | { kind: 'graphicsUnreadable' }                                       // __gfx__, __gff__ or __map__
  | { kind: 'slides' }                                                   // writer, Call 26
  | { kind: 'staleCode'; file: string }                                  // Call 18
  | { kind: 'sectionInRange'; file: string; line: number }               // m5 palette Call 18; line from 1
  | { kind: 'notApplied' }                                               // VS Code refused the WorkspaceEdit
  | { kind: 'changedMeanwhile'; file: string }                           // a document kept changing before the edit
  | { kind: 'fileUnavailable'; file: string }                            // a code file of the edit could not be opened
  | { kind: 'unexpected' };                                              // an operation threw
