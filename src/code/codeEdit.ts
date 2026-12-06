import type { LsRange } from './ls';

// A literal in code and its new text. range: the literal's, which lies wholly in file, since an argument that does not
// has no value.
export interface CodeEdit { file: string; range: LsRange; text: string }
