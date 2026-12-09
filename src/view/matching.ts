import type * as vscode from 'vscode';
import { DEFAULT_MATCHING, isMatching } from '../art/fit';
import type { Matching } from '../art/fit';
import { GlobalSetting } from './globalSetting';

// How the colours of an image are matched to a palette, for the whole extension; PICO-8's own matching unless the other
// is stored (import fixes brief 1).
export class MatchingStore extends GlobalSetting<Matching> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.matching', stored => (isMatching(stored) ? stored : DEFAULT_MATCHING));
  }
}
