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
    // How many of several selected sfx are in each state, and how many sfx or songs are selected.
    countMusic: vscode.l10n.t('In music {0}'),
    countInstrument: vscode.l10n.t('Instrument {0}'),
    countUnused: vscode.l10n.t('Not in music {0}'),
    countEmpty: vscode.l10n.t('Empty {0}'),
    sfxCount: vscode.l10n.t('{0} SFX'),
    songCount: vscode.l10n.t('{0} songs'),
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
    rowsBelow: vscode.l10n.t('Rows 32–63 hidden'),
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
    // Templates around a list that read as the list alone in English, where Chinese needs a verb: the patterns that hold
    // any of several sfx, and the sfx of a song or a pattern.
    appearsIn: vscode.l10n.t('{0}'),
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
    sfxRange: vscode.l10n.t('SFX {0}–{1}'),
    // The menu of a tab, and Undo of a result. Paste names what it would place and the file it came from.
    moreActions: vscode.l10n.t('More Actions…'),
    undo: vscode.l10n.t('Undo'),
    paste: vscode.l10n.t('Paste'),
    pasteWhat: vscode.l10n.t('Paste: {0} ({1})'),
    pasteReplace: vscode.l10n.t('Paste and Replace'),
    copyToCart: vscode.l10n.t('Copy to Another Cart…'),
    clear: vscode.l10n.t('Clear'),
    moveEarlier: vscode.l10n.t('Move Earlier'),
    moveLater: vscode.l10n.t('Move Later'),
    deleteSong: vscode.l10n.t('Delete Song'),
    // The Play button and the first item of the menu, which reads Stop while the selection plays, and why Play is grey
    // where the selection has nothing to play (Call 9).
    play: vscode.l10n.t('Play'),
    starting: vscode.l10n.t('Starting PICO-8…'),
    playEmptySfx: vscode.l10n.t('Nothing to play: SFX {0} is empty'),
    playEmptySfxMany: vscode.l10n.t('Nothing to play: the selected SFX are empty'),
    playAllOff: vscode.l10n.t('Nothing to play: all four channels of pattern {0} are off'),
    // The menu of the Sprites and Map tabs: the shared-memory setting below its separator, which opens the options of the
    // shared memory, and what Paste names when the clipboard holds sprites or map cells.
    selectAll: vscode.l10n.t('Select All'),
    sharedMemoryItem: vscode.l10n.t('Shared Memory: {0}'),
    spritesCount: vscode.l10n.t('{0} sprites'),
    mapCellsClip: vscode.l10n.t('{0} × {1} map cells'),
    // Line 3 of a selected map region: the sprites its cells use, each run a link.
    usesSprite: vscode.l10n.t('uses sprite {0}'),
    usesSprites: vscode.l10n.t('uses {0} sprites: {1}'),
    allCellsEmpty: vscode.l10n.t('all cells are empty'),
  };
}

// The words of the results of the sound tools, which the host puts in a result message. A count of one and of more
// have their own words.
export function resultStrings() {
  return {
    swappedSfx: vscode.l10n.t('Swapped SFX {0} and {1}'),
    cantMoveInstrument: vscode.l10n.t('Can\'t move: SFX {0} is an instrument'),
    instrumentsStay: vscode.l10n.t('instruments stay in 0–7'),
    usedBySfx: vscode.l10n.t('used by SFX {0}'),
    pattern: vscode.l10n.t('pattern {0}'),
    patterns: vscode.l10n.t('patterns {0}'),
    instrumentsIn: vscode.l10n.t('instruments in SFX {0}'),
    placeInCode: vscode.l10n.t('{0} place in code'),
    placesInCode: vscode.l10n.t('{0} places in code'),
    notCheckedOne: vscode.l10n.t('Not checked: {0} call without a number'),
    notCheckedMany: vscode.l10n.t('Not checked: {0} calls without a number'),
    sfx: vscode.l10n.t('SFX {0}'),
    // A song named inside a line; the title of a song is the view's Song at pattern {0}.
    theSongAt: vscode.l10n.t('the song at pattern {0}'),
    listSeparator: vscode.l10n.t(', '),
    mapping: vscode.l10n.t('{0} → {1}'),
    // A copy, in the view it was made in.
    copiedSong: vscode.l10n.t('Copied the song at pattern {0}'),
    copiedSongs: vscode.l10n.t('Copied {0} songs'),
    copiedSfx: vscode.l10n.t('Copied SFX {0}'),
    copiedSfxMany: vscode.l10n.t('Copied {0} SFX'),
    patternsAndSfxOne: vscode.l10n.t('{0} pattern and {1} SFX'),
    patternsAndSfx: vscode.l10n.t('{0} patterns and {1} SFX'),
    withInstrument: vscode.l10n.t('{0}, with instrument SFX {1}'),
    withInstruments: vscode.l10n.t('{0}, with instruments SFX {1}'),
    // A paste and a replace.
    pastedSong: vscode.l10n.t('Pasted the song'),
    pastedSongs: vscode.l10n.t('Pasted {0} songs'),
    pastedSfxOne: vscode.l10n.t('Pasted the SFX'),
    pastedSfxMany: vscode.l10n.t('Pasted {0} SFX'),
    replacedSong: vscode.l10n.t('Replaced the song'),
    replacedSfx: vscode.l10n.t('Replaced SFX {0}'),
    added: vscode.l10n.t('added {0}'),
    sharedInstrument: vscode.l10n.t('shared instrument: SFX {0}'),
    sharedInstruments: vscode.l10n.t('shared instruments: SFX {0}'),
    sharedSfx: vscode.l10n.t('shared SFX {0}'),
    renumbered: vscode.l10n.t('renumbered: {0}'),
    sameNumbers: vscode.l10n.t('same numbers as in the source cart'),
    patternsMore: vscode.l10n.t('patterns {0} ({1} more)'),
    patternFewer: vscode.l10n.t('pattern {0} ({1} fewer)'),
    patternsFewer: vscode.l10n.t('patterns {0} ({1} fewer)'),
    clearedUnused: vscode.l10n.t('cleared SFX {0}, no longer used'),
    affected: vscode.l10n.t('affected: {0}'),
    movedFirst: vscode.l10n.t('moved SFX {0} to {1} first'),
    // A move, a clear and a delete inside a cart.
    movedSfx: vscode.l10n.t('Moved SFX {0} to {1}'),
    movedSfxMany: vscode.l10n.t('Moved {0} SFX'),
    movedSong: vscode.l10n.t('Moved the song to pattern {0}'),
    swappedSongs: vscode.l10n.t('Swapped the songs at patterns {0} and {1}'),
    clearedSfx: vscode.l10n.t('Cleared SFX {0}'),
    clearedSfxMany: vscode.l10n.t('Cleared {0} SFX'),
    deletedSong: vscode.l10n.t('Deleted the song at pattern {0}'),
    noLongerPlays: vscode.l10n.t('music({0}) in {1}, line {2}, no longer plays anything'),
    // Why an operation was refused: what was asked, with a reason at {0}.
    cantMove: vscode.l10n.t('Can\'t move: {0}'),
    cantPaste: vscode.l10n.t('Can\'t paste: {0}'),
    cantReplace: vscode.l10n.t('Can\'t replace: {0}'),
    cantChange: vscode.l10n.t('Can\'t change the cart: {0}'),
    cantCopy: vscode.l10n.t('Can\'t copy: {0}'),
    pastSfx63: vscode.l10n.t('past SFX 63'),
    pastPattern63: vscode.l10n.t('past pattern 63'),
    patternTaken: vscode.l10n.t('pattern {0} is not free'),
    patternsTaken: vscode.l10n.t('patterns {0} are not free'),
    songPlaysDifferently: vscode.l10n.t('the song at pattern {0} would play differently'),
    callPlaysDifferently: vscode.l10n.t('music({0}) in {1}, line {2}, would play differently'),
    anotherSongChanges: vscode.l10n.t('wherever the song goes, another song would play differently'),
    anotherSongChangesAt: vscode.l10n.t('at pattern {0}, another song would play differently'),
    copyChanges: vscode.l10n.t('wherever the song goes, it would not play as in its cart'),
    copyChangesAt: vscode.l10n.t('at pattern {0}, the song would not play as in its cart'),
    newSongChanges: vscode.l10n.t('the new song would not play as in its cart'),
    copyHoldsSongs: vscode.l10n.t('the copy holds {0} songs'),
    soundUnreadable: vscode.l10n.t('the sound data of this cart cannot be read'),
    slidesBack: vscode.l10n.t('PICO-8 would then take the slides off the silent notes of this old cart'),
    codeNotRead: vscode.l10n.t('PICO-8-LS has not read the latest text of {0}'),
    notApplied: vscode.l10n.t('VS Code did not apply the edit'),
    changedMeanwhile: vscode.l10n.t('{0} changed while the edit was being prepared'),
    fileUnavailable: vscode.l10n.t('{0} could not be opened'),
    unexpectedError: vscode.l10n.t('an unexpected error occurred'),
    // Why a paste or a replace found no room, and the button that makes room for a paste.
    noRoomInstrument: vscode.l10n.t('No room for an instrument: 0–7 are all taken'),
    noRoomInstrumentReplace: vscode.l10n.t('Can\'t replace: no room for an instrument, 0–7 are all taken'),
    mustGoLow: vscode.l10n.t('SFX {0} must go in 0–7'),
    notInstrumentOne: vscode.l10n.t('SFX {0} in 0–7 is not an instrument'),
    notInstrumentMany: vscode.l10n.t('SFX {0} in 0–7 are not instruments'),
    fixMove: vscode.l10n.t('Move SFX {0} to {1}, then paste'),
    noRoomSfxOne: vscode.l10n.t('No room: {0} SFX slot short'),
    noRoomSfxMany: vscode.l10n.t('No room: {0} SFX slots short'),
    noRoomSfxReplaceOne: vscode.l10n.t('Can\'t replace: {0} SFX slot short'),
    noRoomSfxReplaceMany: vscode.l10n.t('Can\'t replace: {0} SFX slots short'),
    noRoomSfxFromOne: vscode.l10n.t('No room: {1} SFX slot short from SFX {0}'),
    noRoomSfxFromMany: vscode.l10n.t('No room: {1} SFX slots short from SFX {0}'),
    sfxToPlace: vscode.l10n.t('{0} SFX to place, free slots: {1}'),
    unusedOne: vscode.l10n.t('SFX {0} is not used'),
    unusedMany: vscode.l10n.t('SFX {0} are not used'),
    noRoomPattern: vscode.l10n.t('No room: no free pattern'),
    noRoomPatterns: vscode.l10n.t('No room: no {0} free patterns in a row'),
    noRoomPatternFrom: vscode.l10n.t('No room: no free pattern from pattern {0}'),
    noRoomPatternsFrom: vscode.l10n.t('No room: no {1} free patterns in a row from pattern {0}'),
    longestRunOne: vscode.l10n.t('the longest run is pattern {0}'),
    longestRun: vscode.l10n.t('the longest run is patterns {0}'),
    longestRunLeftOne: vscode.l10n.t('the longest run left after the songs before it is pattern {0}'),
    longestRunLeft: vscode.l10n.t('the longest run left after the songs before it is patterns {0}'),
    noFreePattern: vscode.l10n.t('no free pattern'),
    replaceNeedsSong: vscode.l10n.t('To replace a song, select it on the Music tab first'),
    replaceNeedsSfx: vscode.l10n.t('To replace SFX, select them on the SFX tab first'),
    replaceLongerOne: vscode.l10n.t('No room: the new song needs {0} more pattern after pattern {1}'),
    replaceLonger: vscode.l10n.t('No room: the new song needs {0} more patterns after pattern {1}'),
    // What the operation did not check in code, and the link that installs PICO-8-LS.
    codeNotChecked: vscode.l10n.t('numbers in code not checked'),
    installLs: vscode.l10n.t('Install PICO-8-LS'),
    codePartlyRead: vscode.l10n.t('Not checked: code that PICO-8-LS could not read'),
    keptSfx: vscode.l10n.t('kept SFX {0} (code not checked)'),
    // Undo of the last operation, from its result.
    undone: vscode.l10n.t('Undid the change'),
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
