import * as vscode from 'vscode';
import { Unreadable } from '../cart/cart';
import { rowShape } from '../cart/p8';
import { PNG_HEIGHT, PNG_WIDTH } from '../cart/p8png';
import { WebviewStrings } from './protocol';

export function webviewStrings(): WebviewStrings {
  return {
    tabSprites: vscode.l10n.t('Sprites'),
    tabMap: vscode.l10n.t('Map'),
    tabSfx: vscode.l10n.t('SFX'),
    tabMusic: vscode.l10n.t('Music'),
    tabLabel: vscode.l10n.t('Label'),
    tabText: vscode.l10n.t('Text'),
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
    onMap: vscode.l10n.t('on the map'),
    notOnMap: vscode.l10n.t('not on the map'),
    empty: vscode.l10n.t('empty'),
    spriteZero: vscode.l10n.t('map() leaves cells with sprite 0 empty'),
    boundaryTitle: vscode.l10n.t('Sprites 128–255'),
    boundaryShared: vscode.l10n.t('Same memory as map rows 32–63.'),
    cell: vscode.l10n.t('Cell {0}, {1}'),
    cells: vscode.l10n.t('Cells {0}, {1} to {2}, {3}'),
    cellsSize: vscode.l10n.t('{0} × {1} cells'),
    cellSprite: vscode.l10n.t('sprite {0}'),
    cellSpriteZero: vscode.l10n.t('sprite 0, drawn as empty'),
    otherCellsUseIt: vscode.l10n.t('other cells use it as well'),
    onlyThisCellUsesIt: vscode.l10n.t('only this cell uses it'),
    highlight: vscode.l10n.t('Highlight them'),
    clearHighlight: vscode.l10n.t('Clear highlight'),
    hoverCell: vscode.l10n.t('{0}, {1} · sprite {2}'),
    visibleCells: vscode.l10n.t('Columns {0}–{1}, rows {2}–{3}'),
    mapSize: vscode.l10n.t('128 × {0}'),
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
    // The options of the shared memory: their title, which names the sprites and the map rows of the parts that they act
    // on, and the three uses, which the menu's item names as well (m5 design 3.3).
    sharedMenuTitle: vscode.l10n.t('Sprites {0} and map rows {1} share the same memory. Select how this cart uses it.'),
    sharedSpritesItem: vscode.l10n.t('Sprites'),
    sharedMapItem: vscode.l10n.t('Map'),
    sharedOtherItem: vscode.l10n.t('Other Data'),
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
    // shared memory and names the use of the parts that they act on, or Set by Row where their uses differ, the switch of
    // the Sprites tab, and what Paste names when the clipboard holds sprites, map cells or one sprite copied from an image
    // (m5 image Call 12).
    selectAll: vscode.l10n.t('Select All'),
    sharedMemoryItem: vscode.l10n.t('Shared Memory: {0}'),
    sharedByRow: vscode.l10n.t('Set by Row'),
    updateMap: vscode.l10n.t('Update the Map When Sprites Move'),
    spritesCount: vscode.l10n.t('{0} sprites'),
    oneSprite: vscode.l10n.t('1 sprite'),
    mapCellsClip: vscode.l10n.t('{0} × {1} map cells'),
    // Line 3 of a selected map region: the sprites its cells use, each run a link.
    usesSprite: vscode.l10n.t('uses sprite {0}'),
    usesSprites: vscode.l10n.t('uses {0} sprites: {1}'),
    allCellsEmpty: vscode.l10n.t('all cells are empty'),
    // The panels under the sprite sheet: the title of Palette and the labels of its three grids; the label of a cell,
    // which is line 1 of its info as well, with its number and the #rrggbb of the colour that it shows, and that colour's
    // number where it is another; and the row in the sheet's place where the room that the panels leave does not hold it
    // (m5 palette Calls 11, 13 and 16).
    palette: vscode.l10n.t('Palette'),
    currentPalette: vscode.l10n.t('Current Palette'),
    standardColours: vscode.l10n.t('Standard Colours'),
    hiddenColours: vscode.l10n.t('Hidden Colours'),
    colour: vscode.l10n.t('Colour {0} ({1})'),
    colourShown: vscode.l10n.t('Colour {0} shown as colour {1} ({2})'),
    noRoomForSheet: vscode.l10n.t('Sprite sheet: no room to show it'),
    // Apply All beside the standard and the hidden colours, with their tooltips; lines 2 and 3 of a selected cell, and
    // the refusal of a colour clicked with no cell selected; the panel's last line, which says where the current palette
    // stands against the code, and its buttons, Revert with its tooltip and before it Write to Code or Copy pal Call
    // (m5 palette Calls 13 to 15).
    applyAll: vscode.l10n.t('Apply All'),
    applyStandard: vscode.l10n.t('Set the current palette to colours 0–15'),
    applyHidden: vscode.l10n.t('Set the current palette to colours 128–143'),
    colourUsed: vscode.l10n.t('used on the sprite sheet'),
    colourNotUsed: vscode.l10n.t('not used on the sprite sheet'),
    setIn: vscode.l10n.t('set in {0}, line {1}'),
    codeSetsColour: vscode.l10n.t('the code sets colour {0} in {1}, line {2}'),
    noPalCall: vscode.l10n.t('no pal call sets this colour'),
    selectColourFirst: vscode.l10n.t('Select a colour of the current palette first'),
    setByCode: vscode.l10n.t('Set by the code'),
    codeSetsNone: vscode.l10n.t('No pal call in the code sets the display palette.'),
    codeUnreadable: vscode.l10n.t('The display palette that the code sets cannot be read.'),
    paletteNeedsLs: vscode.l10n.t('Reading the palette from the code needs PICO-8-LS 0.8.4 or later.'),
    differsFromCode: vscode.l10n.t('Differs from the code.'),
    revert: vscode.l10n.t('Revert'),
    revertToCode: vscode.l10n.t('Show the palette that the code sets'),
    revertToStandard: vscode.l10n.t('Show the standard palette'),
    writeToCode: vscode.l10n.t('Write to Code'),
    copyPalCall: vscode.l10n.t('Copy pal Call'),
    // The transparent colours: the one item of the menu of a cell of the current palette, by whether the colour is
    // transparent now; on line 2 of a cell, that the colour is transparent now, and on line 3 where the code makes it
    // transparent or opaque; the button of the last line that copies the palt calls of the colours tried, and its
    // sentence where the code's transparent colours cannot be read (m6 design 2.5 and 2.6, m6 Calls 5, 7 and 8).
    makeTransparent: vscode.l10n.t('Make Transparent'),
    makeOpaque: vscode.l10n.t('Make Opaque'),
    transparentWhenDrawn: vscode.l10n.t('transparent when drawn'),
    madeTransparentIn: vscode.l10n.t('made transparent in {0}, line {1}'),
    madeOpaqueIn: vscode.l10n.t('made opaque in {0}, line {1}'),
    copyPaltCall: vscode.l10n.t('Copy palt Call'),
    transparencyUnreadable: vscode.l10n.t('The transparent colours that the code sets cannot be read.'),
    // The switch of the Palette panel's header row, as its tooltip and its name (m6 Call 9).
    showTransparency: vscode.l10n.t('Show Transparency'),
    // The palette presets: the title of a saved one, with its number from 1; the one button of an empty one; and the
    // tooltip and name of the icon button of a saved one that puts the current palette in its place, beside Clear (m6
    // design 4).
    preset: vscode.l10n.t('Preset {0}'),
    savePreset: vscode.l10n.t('Save Current Palette'),
    replacePreset: vscode.l10n.t('Replace with Current Palette'),
    // The panel Import from Image: its title, the button of its header row and the line of its body while no image is
    // chosen (m5 image Call 7).
    importFromImage: vscode.l10n.t('Import from Image'),
    chooseImage: vscode.l10n.t('Choose Image…'),
    imageFormats: vscode.l10n.t('PNG, GIF and BMP images.'),
    // The tools of the image: the label of the stepper of the scale, its value, which is also the label of each of its
    // buttons, and the value's tooltip, and the two switches, each as its label and its tooltip (m5 image Calls 4 and
    // 7).
    scale: vscode.l10n.t('Resample'),
    scaleValue: vscode.l10n.t('1/{0}'),
    scaleTip: vscode.l10n.t('Every {0} × {0} pixels of the image make 1 pixel'),
    snapToGrid: vscode.l10n.t('Snap to the 8-Pixel Grid'),
    showInPalette: vscode.l10n.t('Show in the Cart\'s Palette'),
    // The label of the row of Colour Mapping; the name of its button, with at {0} the name of the method on the button,
    // CIEDE2000 and PICO-8 the same in every language; and the items of its menu, of which the checked one is also the
    // tooltip of the button (import fixes brief 1, m6 brief 9).
    mappingLabel: vscode.l10n.t('Colour Mapping'),
    colourMapping: vscode.l10n.t('Colour Mapping: {0}'),
    matchPico8: vscode.l10n.t('PICO-8 (as PICO-8\'s own import)'),
    matchCiede2000: vscode.l10n.t('CIEDE2000 (by perceived colour difference)'),
    // The labels of the two strips under the tools of an image: the colours of the picture over the colours that they map
    // to (m6 design 3.2).
    stripImage: vscode.l10n.t('Image'),
    stripMapped: vscode.l10n.t('Mapped'),
    // The tooltip of a colour of the lower strip that is set by hand, with at {0} the one it has otherwise; and the
    // button under the 16 colours of the popup that takes the entry set by hand away (m6 brief 9).
    setByHand: vscode.l10n.t('{0}, set by hand'),
    resetToAutomatic: vscode.l10n.t('Reset to Automatic'),
    // The info lines of the image: with nothing selected the file's name and size, the size after scaling and how a part
    // of it gets into the cart; with a selection where it starts and its size in sprites, and that all its pixels are
    // transparent, or the colour that its transparent pixels become (m5 image Call 11, m6 Call 14).
    imageSize: vscode.l10n.t('{0}: {1} × {2} pixels'),
    imageScaled: vscode.l10n.t('resampled 1/{0}: {1} × {2} pixels'),
    imageImport: vscode.l10n.t('Select an area and drag it to the sprite sheet to import it'),
    imageSprite: vscode.l10n.t('{0}: 1 sprite from pixel {1}, {2}'),
    imageSprites: vscode.l10n.t('{0}: {1} × {2} sprites from pixel {3}, {4}'),
    allTransparent: vscode.l10n.t('all pixels are transparent'),
    transparentTo: vscode.l10n.t('transparent pixels become colour {0}'),
    // The Text page (m7 Call 12, m7 flow Call 10): its tool; a font's tile, with its size and PICO-8's own font last; the
    // info lines, without a font, with nothing selected, with the limits that the cart is over (m7 review F4), where the text
    // takes more than one cart and of a font, whose numbers {0} the page groups by thousands; the menu of a font; the text files,
    // with their tool, and why the files {0}, one or more, cannot be read; and the names of the bars of the room that are not those
    // of tabs (m7 room).
    addFont: vscode.l10n.t('Add Font…'),
    noFont: vscode.l10n.t('No font'),
    fontUse: vscode.l10n.t('Add a pixel font to print Chinese, Japanese and other text'),
    getFont: vscode.l10n.t('Get a Pixel Font'),
    fontDefault: vscode.l10n.t('Default'),
    fontPixels: vscode.l10n.t('{0} px'),
    pico8Font: vscode.l10n.t('PICO-8\'s font'),
    moreText: vscode.l10n.t('room for about {0} more characters of text'),
    tokenCount: vscode.l10n.t('{0} tokens'),
    overTokens: vscode.l10n.t('{0} tokens over PICO-8\'s limit'),
    overCart: vscode.l10n.t('{0} bytes over the cart\'s capacity'),
    overCharacters: vscode.l10n.t('{0} characters over PICO-8\'s limit'),
    beyondCart: vscode.l10n.t('{0} bytes over one cart\'s capacity, too large for .p8.png'),
    beyondCharacters: vscode.l10n.t('{0} characters over one cart\'s limit, too long for .p8.png'),
    includedIn: vscode.l10n.t('included in {0}, line {1}'),
    byteCount: vscode.l10n.t('{0} bytes'),
    onlyAfter: vscode.l10n.t('only the characters written after {0}'),
    onlyAfterItem: vscode.l10n.t('Only the Characters Written After {0}'),
    notInFont: vscode.l10n.t('not in the font: {0}'),
    fontNotFound: vscode.l10n.t('The font file cannot be found'),
    setDefaultFont: vscode.l10n.t('Set as Default Font'),
    removeFont: vscode.l10n.t('Remove Font'),
    addTexts: vscode.l10n.t('Add Text File…'),
    textFiles: vscode.l10n.t('Text files'),
    removeText: vscode.l10n.t('Remove'),
    moreTexts: vscode.l10n.t('{0} more'),
    textNotFound: vscode.l10n.t('{0} cannot be found'),
    textUnreadable: vscode.l10n.t('{0} cannot be read'),
    textNotUtf8: vscode.l10n.t('{0} cannot be read as UTF-8'),
    roomTokens: vscode.l10n.t('Tokens'),
    roomCode: vscode.l10n.t('Code'),
    roomShared: vscode.l10n.t('Shared'),
  };
}

// The words of the results of the sound tools and of the tools of the Sprites and Map tabs, which the host puts in a
// result message. A count of one and of more have their own words.
export function resultStrings() {
  return {
    swappedSfx: vscode.l10n.t('Swapped SFX {0} and {1}'),
    cantMoveInstrument: vscode.l10n.t('Can\'t move: SFX {0} is an instrument'),
    instrumentsStay: vscode.l10n.t('instruments stay in 0–7'),
    usedBySfx: vscode.l10n.t('used by SFX {0}'),
    pattern: vscode.l10n.t('pattern {0}'),
    patterns: vscode.l10n.t('patterns {0}'),
    placeInCode: vscode.l10n.t('{0} place in code'),
    placesInCode: vscode.l10n.t('{0} places in code'),
    notCheckedOne: vscode.l10n.t('Not checked: {0} call with an argument that is not a number'),
    notCheckedMany: vscode.l10n.t('Not checked: {0} calls with an argument that is not a number'),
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
    reusedInstrument: vscode.l10n.t('reused instrument: SFX {0}'),
    reusedInstruments: vscode.l10n.t('reused instruments: SFX {0}'),
    reusedSfx: vscode.l10n.t('reused SFX {0}'),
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
    // The sentence of what a move of sfx updated with them, with the patterns and the sfx whose notes it rewrote at {0}
    // and the link to the places in code at {1}, or either alone at {0}; and that of a move of songs, which updates the
    // places in code alone. Their Chinese names the sfx or pattern numbers where a move of sprites names sprite numbers,
    // so each message has a comment.
    alsoUpdatedSoundAnd: vscode.l10n.t({ message: 'also updated: {0} and {1}', comment: 'sound' }),
    alsoUpdatedSound: vscode.l10n.t({ message: 'also updated: {0}', comment: 'sound, memory' }),
    alsoUpdatedSoundCode: vscode.l10n.t({ message: 'also updated: {0}', comment: 'sound, code' }),
    alsoUpdatedMusicCode: vscode.l10n.t({ message: 'also updated: {0}', comment: 'music, code' }),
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
    cantClear: vscode.l10n.t('Can\'t clear: {0}'),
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
    graphicsUnreadable: vscode.l10n.t('the sprite and map data of this cart cannot be read'),
    slidesBack: vscode.l10n.t('PICO-8 would then take the slides off the silent notes of this old cart'),
    codeNotRead: vscode.l10n.t('PICO-8-LS has not read the latest text of {0}'),
    notApplied: vscode.l10n.t('VS Code did not apply the edit'),
    changedMeanwhile: vscode.l10n.t('{0} changed while the edit was being prepared'),
    fileUnavailable: vscode.l10n.t('{0} could not be opened'),
    sectionInRange: vscode.l10n.t('the code to replace in {0}, from line {1}, holds a section header line'),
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
    // Why the host refuses an image that a view chose, or forgets one that the view could not decode (m5 image Call 2).
    imageUnreadable: vscode.l10n.t('The image cannot be read'),
    imageTooLarge: vscode.l10n.t('The image is larger than 4096 × 4096 pixels'),
    imageTooManyBytes: vscode.l10n.t('The image file is larger than 16 MB'),
    // A copy from an image: line 1, formatted with the count, which the Chinese writes at {0} for one sprite as well, and
    // line 2, the words of line 1 of the info bar for the selection, the file's name at {0} (m5 image Call 12).
    copiedImageSprite: vscode.l10n.t('Copied 1 sprite from the image'),
    copiedImageSprites: vscode.l10n.t('Copied {0} sprites from the image'),
    imageSprite: vscode.l10n.t('{0}: 1 sprite from pixel {1}, {2}'),
    imageSprites: vscode.l10n.t('{0}: {1} × {2} sprites from pixel {3}, {4}'),
    // The operations of the Sprites and Map tabs: a copy.
    copiedSprite: vscode.l10n.t('Copied sprite {0}'),
    copiedSprites: vscode.l10n.t('Copied {0} sprites'),
    pixelsOfSprite: vscode.l10n.t('pixels and flags of sprite {0}'),
    pixelsOfSprites: vscode.l10n.t('pixels and flags of sprites {0}'),
    copiedMap: vscode.l10n.t('Copied the map region'),
    mapWithSprite: vscode.l10n.t('{0} × {1} cells, with the sprite they use'),
    mapWithSprites: vscode.l10n.t('{0} × {1} cells, with the {2} sprites they use'),
    // A paste. Line 1 of a result that has a call is a verb, and the call after it; a paste placed one by one has no call
    // and says how many sprites it placed. A list of sprites names them once, before its first run or its first mapping.
    pasted: vscode.l10n.t('Pasted'),
    pastedSprite: vscode.l10n.t('Pasted {0} sprite'),
    pastedSprites: vscode.l10n.t('Pasted {0} sprites'),
    spriteOne: vscode.l10n.t('sprite {0}'),
    spritesMany: vscode.l10n.t('sprites {0}'),
    reusedSprite: vscode.l10n.t('reused sprite {0}'),
    reusedSprites: vscode.l10n.t('reused sprites {0}'),
    spriteMapping: vscode.l10n.t('sprite {0} → {1}'),
    spriteShiftUp: vscode.l10n.t('sprite {0} → {1} (each number plus {2})'),
    spriteShiftDown: vscode.l10n.t('sprite {0} → {1} (each number minus {2})'),
    alreadyHere: vscode.l10n.t('Already here'),
    sameAsCopyOne: vscode.l10n.t('sprite {0} is the same as the copy; nothing changed'),
    sameAsCopy: vscode.l10n.t('sprites {0} are the same as the copy; nothing changed'),
    // A replace and a clear. A replace of sprites names the sprites it emptied, then the others it changed, and a replace
    // or a clear of sprites names the map where its cells show one of them. The size of a cleared region has words of its
    // own in Chinese, apart from those of a selection.
    replaced: vscode.l10n.t('Replaced'),
    clearedSpriteOne: vscode.l10n.t('cleared sprite {0}'),
    clearedSpritesMany: vscode.l10n.t('cleared sprites {0}'),
    changedSprite: vscode.l10n.t('changed sprite {0}'),
    changedSprites: vscode.l10n.t('changed sprites {0}'),
    theMap: vscode.l10n.t('the map'),
    flagsChangedOne: vscode.l10n.t('the flags of {0} sprite changed'),
    flagsChanged: vscode.l10n.t('the flags of {0} sprites changed'),
    overContent: vscode.l10n.t('over cells that had content'),
    clearedSprite: vscode.l10n.t('Cleared sprite {0}'),
    clearedSprites: vscode.l10n.t('Cleared {0} sprites'),
    clearedMap: vscode.l10n.t('Cleared the map region'),
    clearedCells: vscode.l10n.t({ message: '{0} × {1} cells', comment: 'result' }),
    // A move of sprites inside a cart; the sentence of what was updated with it, with the rows of the map at {0} and the
    // link to the places in code at {1}, or at {0} where it names no row; the sentence of what was left while the map
    // does not follow, with the mset calls in place of the link (m5 Call 17); and the link to the calls whose rectangle
    // did not move as a whole.
    movedSprite: vscode.l10n.t('Moved sprite {0} to {1}'),
    movedSprites: vscode.l10n.t('Moved {0} sprites to sprite {1}'),
    swappedSprite: vscode.l10n.t('Swapped sprites {0} and {1}'),
    swappedSprites: vscode.l10n.t('Swapped the {2} sprites at {0} and at {1}'),
    alsoUpdatedMapAnd: vscode.l10n.t('also updated: map rows {0} and {1}'),
    alsoUpdatedMap: vscode.l10n.t('also updated: map rows {0}'),
    alsoUpdated: vscode.l10n.t('also updated: {0}'),
    notUpdatedMapAnd: vscode.l10n.t('not updated: map rows {0} and {1}'),
    notUpdatedMap: vscode.l10n.t('not updated: map rows {0}'),
    notUpdated: vscode.l10n.t('not updated: {0}'),
    // Formatted with the count, which the Chinese writes at {0}.
    msetCallOne: vscode.l10n.t('1 mset call'),
    msetCalls: vscode.l10n.t('{0} mset calls'),
    partlyMovedOne: vscode.l10n.t('{0} call draws a rectangle that did not move as a whole'),
    partlyMoved: vscode.l10n.t('{0} calls draw rectangles that did not move as a whole'),
    // Why a copy, a paste, a replace or a clear of sprites or map cells, or a move of sprites, was refused, and the
    // buttons that answer it. A reason that a replace can give as well comes without its "Can't paste:", which the
    // result puts before it. A copy refused for the parts that its cells name names their sprites at {0}.
    emptySprites: vscode.l10n.t('the selected sprites are empty'),
    emptyCells: vscode.l10n.t('the selected cells are empty'),
    cellsNameMapRows: vscode.l10n.t('the cells name sprites {0}, which this cart uses as map rows'),
    cellsNameOtherData: vscode.l10n.t('the cells name sprites {0}, which this cart uses for other data'),
    noFreeSprite: vscode.l10n.t('No room: no free sprite'),
    noFreePlace: vscode.l10n.t('No room: no free place of {0} × {1}'),
    noFreePlaceFrom: vscode.l10n.t('No room: no free place of {1} × {2} from sprite {0}'),
    freeSprite: vscode.l10n.t('{0} free sprite'),
    freeSprites: vscode.l10n.t('{0} free sprites'),
    largestPlace: vscode.l10n.t('the largest free place is {0} × {1}, at sprite {2}'),
    placeOneByOne: vscode.l10n.t('Place One by One'),
    cannotKeepArrangement: vscode.l10n.t('the sprites it uses cannot keep their arrangement'),
    placeSpritesOneByOne: vscode.l10n.t('Place the Sprites One by One'),
    spriteTaken: vscode.l10n.t('sprite {0} is taken'),
    spritesTaken: vscode.l10n.t('sprites {0} are taken'),
    cellsHaveContent: vscode.l10n.t('the target cells have content'),
    targetCells: vscode.l10n.t('cells {0}'),
    cellRange: vscode.l10n.t('{0}, {1} to {2}, {3}'),
    replaceCells: vscode.l10n.t('Replace These Cells'),
    pastMapEdge: vscode.l10n.t('past the edge of the map'),
    pastColumn: vscode.l10n.t('{0} × {1} cells from cell {2}, {3} reach past column 127'),
    pastRow: vscode.l10n.t('{0} × {1} cells from cell {2}, {3} reach past row {4}'),
    spriteToPlace: vscode.l10n.t('{0} sprite to place, free: {1}'),
    spritesToPlace: vscode.l10n.t('{0} sprites to place, free: {1}'),
    replaceNeedsSprites: vscode.l10n.t('To replace sprites, select the place on the Sprites tab first'),
    replaceNeedsCells: vscode.l10n.t('To replace map cells, select the place on the Map tab first'),
    pastSheet: vscode.l10n.t('{1} × {2} sprites from sprite {0} reach past the sprite sheet'),
    // An operation that would cross into parts of another use, with their sprites or their map rows at {0} (m5 Call 4).
    usesSpritesAsMap: vscode.l10n.t('this cart uses sprites {0} as map rows'),
    usesSpritesForOther: vscode.l10n.t('this cart uses sprites {0} for other data'),
    usesRowsAsSprites: vscode.l10n.t('this cart uses rows {0} as sprites'),
    usesRowsForOther: vscode.l10n.t('this cart uses rows {0} for other data'),
    spriteZeroStays: vscode.l10n.t('sprite 0 stands for an empty map cell'),
    // Write to Code and Copy pal Call of the Palette panel, with the calls written or the call copied on line 2 (m5
    // palette Calls 17 and 19).
    wrotePalette: vscode.l10n.t('Wrote the palette to {0}, line {1}'),
    copiedCall: vscode.l10n.t('Copied the call'),
    // Line 1 of a change of a palette preset, which names it by its number from 1 (m6 Call 16).
    savedPreset: vscode.l10n.t('Saved the current palette to Preset {0}'),
    replacedPreset: vscode.l10n.t('Replaced Preset {0} with the current palette'),
    clearedPreset: vscode.l10n.t('Cleared Preset {0}'),
    // Add Font… and Remove Font of the Text page: line 1, and line 2 where the #include line was added, with the link to
    // it at {0}, which is the cart's name and the line, or removed, with the cart's name (m7 flow Call 10).
    addedFont: vscode.l10n.t('Added the font'),
    removedFont: vscode.l10n.t('Removed the font'),
    fileLine: vscode.l10n.t('{0}, line {1}'),
    addedInclude: vscode.l10n.t('added #include to {0}'),
    removedInclude: vscode.l10n.t('removed the #include from {0}'),
    // Add Text File… and the removal of a text file: line 1, with the name of the file, or how many were added, and why the
    // files {0}, one or more, were not.
    addedText: vscode.l10n.t('Added the text file {0}'),
    addedTexts: vscode.l10n.t('Added {0} text files'),
    removedText: vscode.l10n.t('Removed the text file {0}'),
    textNotFound: vscode.l10n.t('{0} cannot be found'),
    textUnreadable: vscode.l10n.t('{0} cannot be read'),
    textNotUtf8: vscode.l10n.t('{0} cannot be read as UTF-8'),
    // A change of the fonts that would leave the cart a font that is not found, with the name of its file (m7 flow Call
    // 10).
    fontMissing: vscode.l10n.t('The font file {0} cannot be found'),
    // Why Add Font refuses a file (m7 Call 8, m7 flow Call 14), with the link to where a font is to be had.
    fontFormat: vscode.l10n.t('This font format cannot be read'),
    fontNotPixel: vscode.l10n.t('The font is not a pixel font'),
    fontTooTall: vscode.l10n.t('The font\'s line is higher than 16 pixels'),
    fontTooLarge: vscode.l10n.t('The font file is larger than 64 MB'),
    fontUnreadable: vscode.l10n.t('The font file cannot be read'),
    getFont: vscode.l10n.t('Get a Pixel Font'),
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
