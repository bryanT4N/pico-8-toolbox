import type * as vscode from 'vscode';
import { paletteFrom, samePalette } from '../cart/palette';
import { GlobalSetting } from './globalSetting';

// The palette presets: four slots that the machine keeps for every cart, each the 16 values of a palette, which is saved
// without its transparent colours, or null while it is empty (m6 design 4, m6 Call 15).
export const PRESET_SLOTS = 4;
export type Preset = number[] | null;

const isSlot = (slot: unknown) => slot === null || paletteFrom(slot) !== undefined;

// What is stored is read only as four such slots; anything else is four empty slots.
export function presetsFrom(stored: unknown): Preset[] {
  if (!Array.isArray(stored) || stored.length !== PRESET_SLOTS || !stored.every(isSlot)) return Array.from({ length: PRESET_SLOTS }, () => null);
  return stored.map(slot => (slot === null ? null : [...slot]));
}

export const samePreset = (a: readonly number[] | null, b: readonly number[] | null) => (a === null || b === null ? a === b : samePalette(a, b));

// The presets with the slot holding value.
export const withPreset = (presets: readonly Preset[], slot: number, value: Preset): Preset[] =>
  presets.map((held, at) => (at === slot ? value : held));

export class PresetStore extends GlobalSetting<Preset[]> {
  constructor(state: vscode.Memento) {
    super(state, 'pico-8-toolbox.palettePresets', presetsFrom);
  }
}
