import type * as vscode from 'vscode';
import { DEFAULT_MATCHING, isMatching } from '../art/fit';
import type { Matching } from '../art/fit';
import { GlobalSetting } from './globalSetting';

// How the colours of an image are mapped to a palette, for the whole extension: by CIEDE2000 unless PICO-8's rule is
// stored (m6 brief 9).
export class MatchingStore extends GlobalSetting<Matching> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.colourMapping', stored => (isMatching(stored) ? stored : DEFAULT_MATCHING));
  }
}
