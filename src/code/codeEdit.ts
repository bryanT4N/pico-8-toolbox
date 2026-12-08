import type { LsRange } from './ls';

// The text of one argument of a call in code, a literal number, or the table or the split of a pal call, and the text
// that replaces it, which holds no line break: afterEdits of src/view/operations.ts relies on it to find a place after
// the edit (m5 palette Call 18). range: the argument's, which can span lines and lies wholly in file, since an argument
// that does not has no value, table or split.
export interface CodeEdit { file: string; range: LsRange; text: string }
