import * as vscode from 'vscode';
import { Unreadable } from '../cart/cart';
import { rowShape } from '../cart/p8';
import { PNG_HEIGHT, PNG_WIDTH } from '../cart/p8png';
import { WebviewStrings } from './protocol';

export function webviewStrings(): WebviewStrings {
  return {
    sharedSprites: vscode.l10n.t('sprites'),
    sharedMap: vscode.l10n.t('map'),
    sharedUndecided: vscode.l10n.t('not set'),
    tabSprites: vscode.l10n.t('Sprites'),
    tabMap: vscode.l10n.t('Map'),
    tabSfx: vscode.l10n.t('SFX'),
    tabMusic: vscode.l10n.t('Music'),
    tabLabel: vscode.l10n.t('Label'),
    zoom: vscode.l10n.t('Zoom'),
    flags: vscode.l10n.t('Flags'),
    sprite: vscode.l10n.t('Sprite {0}'),
    noFlags: vscode.l10n.t('no flags'),
    sfx: vscode.l10n.t('SFX {0}'),
    stateEmpty: vscode.l10n.t('Empty'),
    stateMusic: vscode.l10n.t('In music'),
    stateInstrument: vscode.l10n.t('Instrument'),
    stateUnused: vscode.l10n.t('Not in music'),
    speed: vscode.l10n.t('speed {0}'),
    waveformInstrument: vscode.l10n.t('waveform instrument'),
    waveformFlag: vscode.l10n.t('waveform flag'),
    noSongs: vscode.l10n.t('No songs'),
    pattern: vscode.l10n.t('Pattern {0}'),
    loopStart: vscode.l10n.t('Loop start'),
    loopEnd: vscode.l10n.t('Loop end'),
    stop: vscode.l10n.t('Stop'),
    listSeparator: vscode.l10n.t(', '),
    flag: vscode.l10n.t('Flag {0}'),
    grid: vscode.l10n.t('Grid'),
    zoomOut: vscode.l10n.t('Zoom out'),
    zoomIn: vscode.l10n.t('Zoom in'),
    fit: vscode.l10n.t('Fit'),
    copy: vscode.l10n.t('Copy'),
    copied: vscode.l10n.t('Copied'),
    noSelection: vscode.l10n.t('No selection'),
    spriteBlock: vscode.l10n.t('Sprites {0} to {1}'),
    position: vscode.l10n.t('x {0}, y {1}'),
    size: vscode.l10n.t('{0} × {1}'),
    pixelSize: vscode.l10n.t('{0} × {1} px'),
    flagsText: vscode.l10n.t('flags'),
    mapCellsOne: vscode.l10n.t('{0} map cell'),
    mapCellsMany: vscode.l10n.t('{0} map cells'),
    notOnMap: vscode.l10n.t('not on the map'),
    empty: vscode.l10n.t('empty'),
    spriteZero: vscode.l10n.t('map() leaves cells with sprite 0 empty'),
    sharedRows: vscode.l10n.t('same memory as map rows {0}–{1}'),
    boundaryTitle: vscode.l10n.t('Sprites 128–255'),
    boundaryShared: vscode.l10n.t('Same memory as map rows 32–63.'),
    boundaryMap: vscode.l10n.t('Used as map rows 32–63 in this cart.'),
    cell: vscode.l10n.t('Cell {0}, {1}'),
    cells: vscode.l10n.t('Cells {0}, {1} to {2}, {3}'),
    cellsSize: vscode.l10n.t('{0} × {1} cells'),
    cellSprite: vscode.l10n.t('sprite {0}'),
    cellSpriteZero: vscode.l10n.t('sprite 0, drawn as empty'),
    sameSpriteOne: vscode.l10n.t('{0} cell uses it'),
    sameSpriteMany: vscode.l10n.t('{0} cells use it'),
    highlight: vscode.l10n.t('Highlight them'),
    clearHighlight: vscode.l10n.t('Clear highlight'),
    hoverCell: vscode.l10n.t('{0}, {1} · sprite {2}'),
    visibleCells: vscode.l10n.t('Columns {0}–{1}, rows {2}–{3}'),
    mapSize: vscode.l10n.t('128 × {0}'),
    rowsBelow: vscode.l10n.t('Rows 32–63 share memory with sprites 128–255. Choose Map under Shared memory to show them.'),
    filterAll: vscode.l10n.t('All'),
    patternOne: vscode.l10n.t('pattern {0}'),
    patternMany: vscode.l10n.t('patterns {0}'),
    channelMany: vscode.l10n.t('channels {0}'),
    channelOnly: vscode.l10n.t('channel {0} only'),
    pair: vscode.l10n.t('{0}, {1}'),
    // The patterns that play an sfx and its channels, as one phrase. A template of its own, unlike pair, lets the Chinese
    // say the relation with a verb.
    patternsChannelOne: vscode.l10n.t('{0}, channel {1}'),
    patternsChannelMany: vscode.l10n.t('{0}, channels {1}'),
    // The sfx of a song or a pattern, as a list template. English reads as the list alone; Chinese carries a verb.
    usesSfx: vscode.l10n.t('{0} {1}'),
    mutedIn: vscode.l10n.t('muted in {0}'),
    instrumentOf: vscode.l10n.t('instrument of SFX {0}'),
    instrumentsList: vscode.l10n.t('instruments SFX {0}'),
    loopRange: vscode.l10n.t('loop {0}–{1}'),
    lengthNotes: vscode.l10n.t('length {0}'),
    songs: vscode.l10n.t('Songs'),
    songChipLoops: vscode.l10n.t('Song at pattern {0}, loops'),
    songChipStops: vscode.l10n.t('Song at pattern {0}, stops'),
    moreSongs: vscode.l10n.t('{0} more songs'),
    songAt: vscode.l10n.t('Song at pattern {0}'),
    thenBack: vscode.l10n.t('{0}, then back to {1}'),
    thenStops: vscode.l10n.t('{0}, then stops'),
    channelMutedIn: vscode.l10n.t('channel {0} muted in {1}'),
    mutedSfx: vscode.l10n.t('muted SFX {0}'),
    mutedSfxChannel: vscode.l10n.t('{0} (channel {1})'),
    mutedSfxChannels: vscode.l10n.t('{0} (channels {1})'),
    inSongAt: vscode.l10n.t('in the song at {0}'),
    loopStartFact: vscode.l10n.t('loop start'),
    loopEndFact: vscode.l10n.t('loop end'),
    stopFact: vscode.l10n.t('stop'),
    sharedStatus: vscode.l10n.t('Shared memory: {0}'),
    sharedFromCode: vscode.l10n.t('{0} (from code)'),
    sharedMenuTitle: vscode.l10n.t('Sprites 128–255 and map rows 32–63 are the same memory. How does this cart use it?'),
    sharedUndecidedItem: vscode.l10n.t('Not set'),
    sharedUndecidedDesc: vscode.l10n.t('Shown as sprites until you choose.'),
    sharedUndecidedFromCode: vscode.l10n.t('From code: {0}.'),
    sharedSpritesItem: vscode.l10n.t('Sprites'),
    sharedSpritesDesc: vscode.l10n.t('The map shows rows 0–31.'),
    sharedMapItem: vscode.l10n.t('Map'),
    sharedMapDesc: vscode.l10n.t('The map shows 64 rows; sprites 128–255 are greyed out.'),
    labelTitle: vscode.l10n.t('Label {0} × {1}'),
    cartImageTitle: vscode.l10n.t('Cart image {0} × {1}'),
    noLabel: vscode.l10n.t('No label'),
    noLabelTitle: vscode.l10n.t('This cart has no label yet'),
    labelStep1: vscode.l10n.t('Run the cart in PICO-8.'),
    labelStep2: vscode.l10n.t('When the screen looks right, press CTRL-7.'),
    labelStep3: vscode.l10n.t('Save the cart with CTRL-S. The label then shows here.'),
    runInPico8: vscode.l10n.t('Run in PICO-8'),
    exportsNeedLabel: vscode.l10n.t('HTML and binary exports need a label.'),
    graphicsUnreadable: vscode.l10n.t('The sprites and the map can\'t be shown'),
    soundUnreadable: vscode.l10n.t('The sound effects and the music can\'t be shown'),
    labelUnreadable: vscode.l10n.t('The label can\'t be shown'),
    goToLine: vscode.l10n.t('Go to line {0}'),
    notCartTitle: vscode.l10n.t('This file isn\'t a PICO-8 cart'),
    openAsText: vscode.l10n.t('Open as text'),
    readErrorTitle: vscode.l10n.t('This file can\'t be read'),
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
