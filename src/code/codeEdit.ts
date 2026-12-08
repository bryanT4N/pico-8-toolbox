import type { LsRange } from './ls';

// The text of one literal number in code, an argument of a call or an item of a table or of a split string given to
// pal, and the text that replaces it, which holds no line break: afterEdits of src/view/operations.ts relies on it to
// find a place after the edit (m5 palette Calls 17 and 18). range: the literal's, which can span lines, as a minus and
// its number on two lines do, and lies wholly in file, since a literal that does not has no value.
export interface CodeEdit { file: string; range: LsRange; text: string }
