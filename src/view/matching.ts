import type * as vscode from 'vscode';
import { DEFAULT_MATCHING, isMatching } from '../art/fit';
import type { Matching } from '../art/fit';
import { GlobalSetting } from './globalSetting';

// How the colours of an image are mapped to a palette, for the whole extension: PICO-8's rule unless CIEDE2000 or Custom
// is stored (import fixes brief 1, m6 Call 13).
export class MatchingStore extends GlobalSetting<Matching> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.matching', stored => (isMatching(stored) ? stored : DEFAULT_MATCHING));
  }
}
