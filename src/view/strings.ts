import * as vscode from 'vscode';
import { Unreadable } from '../cart/cart';
import { rowShape } from '../cart/p8';
import { PNG_HEIGHT, PNG_WIDTH } from '../cart/p8png';
import { WebviewStrings } from './protocol';

export function webviewStrings(): WebviewStrings {
  return {
    code: vscode.l10n.t('Code'),
    sharedRegion: vscode.l10n.t('Shared region'),
    sharedSprites: vscode.l10n.t('Sprites'),
    sharedMap: vscode.l10n.t('Map'),
    sharedUndecided: vscode.l10n.t('Not set'),
    tabSprites: vscode.l10n.t('Sprites'),
    tabMap: vscode.l10n.t('Map'),
    tabSfx: vscode.l10n.t('SFX'),
    tabMusic: vscode.l10n.t('Music'),
    tabLabel: vscode.l10n.t('Label'),
    zoom: vscode.l10n.t('Zoom'),
    flags: vscode.l10n.t('Flags'),
    sprite: vscode.l10n.t('Sprite {0}'),
    cellHover: vscode.l10n.t('{0}, {1}: tile {2}'),
    selectHint: vscode.l10n.t('Select a sprite or a map cell.'),
    flagList: vscode.l10n.t('Flags: {0}'),
    noFlags: vscode.l10n.t('Flags: none'),
    mapCells: vscode.l10n.t('Map cells: {0} (rows 0–{1})'),
    codeNotChecked: vscode.l10n.t('Code references are not checked.'),
    mapCell: vscode.l10n.t('Map cell'),
    column: vscode.l10n.t('Column {0}'),
    row: vscode.l10n.t('Row {0}'),
    tile: vscode.l10n.t('Tile {0}'),
    sfx: vscode.l10n.t('SFX {0}'),
    sfxHint: vscode.l10n.t('Select a sound effect.'),
    waveform: vscode.l10n.t('Waveform'),
    stateEmpty: vscode.l10n.t('Empty'),
    stateMusic: vscode.l10n.t('Used by music'),
    stateInstrument: vscode.l10n.t('Used as an instrument'),
    stateUnused: vscode.l10n.t('Has notes or settings but no pattern or instrument uses it, so code may use it'),
    speed: vscode.l10n.t('Speed {0}'),
    loop: vscode.l10n.t('Loop {0}–{1}'),
    length: vscode.l10n.t('Length {0}'),
    noLoop: vscode.l10n.t('No loop'),
    waveformInstrument: vscode.l10n.t('Waveform instrument'),
    instruments: vscode.l10n.t('Instruments: {0}'),
    noInstruments: vscode.l10n.t('Instruments: none'),
    usedAsInstrumentBy: vscode.l10n.t('Used as an instrument by SFX {0}'),
    patterns: vscode.l10n.t('Patterns'),
    inSong: vscode.l10n.t('Song {0}: {1}'),
    outsideSongs: vscode.l10n.t('Not in a song: {0}'),
    muted: vscode.l10n.t('{0} (muted)'),
    noPattern: vscode.l10n.t('No pattern uses it.'),
    songRange: vscode.l10n.t('Song {0}: patterns {1}–{2}'),
    songPattern: vscode.l10n.t('Song {0}: pattern {1}'),
    loops: vscode.l10n.t('Loops'),
    stops: vscode.l10n.t('Stops'),
    songSfx: vscode.l10n.t('SFX: {0}'),
    noSongs: vscode.l10n.t('This cart has no songs.'),
    musicHint: vscode.l10n.t('Select a song or a pattern.'),
    pattern: vscode.l10n.t('Pattern {0}'),
    emptyPattern: vscode.l10n.t('This pattern is empty.'),
    channel: vscode.l10n.t('Channel {0}: SFX {1}'),
    loopStart: vscode.l10n.t('Loop start'),
    loopEnd: vscode.l10n.t('Loop end'),
    stop: vscode.l10n.t('Stop'),
    notInSong: vscode.l10n.t('Not in a song.'),
    noLabel: vscode.l10n.t('This cart has no label. To capture one, run the cart in PICO-8, press CTRL-7, then save the cart.'),
    run: vscode.l10n.t('Run'),
    export: vscode.l10n.t('Export'),
    exportHtml: vscode.l10n.t('HTML'),
    exportBin: vscode.l10n.t('Binary'),
    exportP8png: vscode.l10n.t('.p8.png'),
    exportSheet: vscode.l10n.t('Sprite sheet'),
    convert: vscode.l10n.t('Convert to .p8'),
    listSeparator: vscode.l10n.t(', '),
    factSeparator: vscode.l10n.t(' · '),
  };
}

export function unreadableNotice(u: Unreadable): string {
  const section = `__${u.section}__`;
  const { width, capacity } = rowShape(u.section);
  switch (u.reason) {
    case 'length':
      return vscode.l10n.t('This part of the cart is not shown: line {0}, in {1}, does not have {2} characters.', u.line, section, width);
    case 'extraLine':
      return vscode.l10n.t('This part of the cart is not shown: line {0}, in {1}, comes after the {2} rows of the section.', u.line, section, capacity);
    case 'character':
      if (u.section === 'label') {
        return vscode.l10n.t('This part of the cart is not shown: line {0}, in {1}, has a character other than 0–9 and a–v.', u.line, section);
      }
      if (u.section === 'music') {
        return vscode.l10n.t('This part of the cart is not shown: line {0}, in {1}, is not two digits, a space and eight digits, each digit 0–9 or a–f.', u.line, section);
      }
      return vscode.l10n.t('This part of the cart is not shown: line {0}, in {1}, has a character other than 0–9 and a–f.', u.line, section);
  }
}

export function notCartMessage(read: { kind: 'notCart' } | { kind: 'notPng' } | { kind: 'wrongSize'; width: number; height: number }): string {
  switch (read.kind) {
    case 'notCart':
      return vscode.l10n.t('This file is not a PICO-8 cart: its first line does not begin with "pico-8 cartridge".');
    case 'notPng':
      return vscode.l10n.t('This file is not a PICO-8 cart image: it does not read as a PNG image.');
    case 'wrongSize':
      return vscode.l10n.t('This image is not a PICO-8 cart: it is {0}×{1} pixels, and a cart image is {2}×{3}.', read.width, read.height, PNG_WIDTH, PNG_HEIGHT);
  }
}

export function readErrorMessage(error: unknown): string {
  return vscode.l10n.t('The file cannot be read: {0}', error instanceof Error ? error.message : String(error));
}
