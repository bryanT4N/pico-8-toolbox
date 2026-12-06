# PICO-8 Toolbox

English | [简体中文](README.zh-CN.md)

PICO-8 Toolbox is a Visual Studio Code extension for PICO-8 carts and the companion of [PICO-8 Lua Language Server](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls) (PICO-8-LS). It shows the sprites, map, sound effects, music and label of a cart, and gives a call for the selected item to copy into code, such as `spr(3, x, y)` or `music(8)`. Where the first argument of a call to `spr`, `sfx` or `music` is a literal number, it previews the sprite, sound effect, song or pattern that the number names. It reads `.p8` and `.p8.png` files itself, so viewing a cart does not need PICO-8. It calls PICO-8 to play sounds and to run, export and convert carts.

Version 0.1.0 edits the sound effects, the music, the sprites with their flags, and the map of a `.p8` cart. Its sound tools copy songs and sound effects between carts, replace them and arrange them inside a cart (see [Sound tools](#sound-tools)). Its sprite and map tools copy sprites and map regions between carts, replace them and clear them, and move sprites inside a cart (see [Sprite and map tools](#sprite-and-map-tools)). With PICO-8-LS 0.8.2 or later, an edit that moves sound effects, songs or sprites also changes the literal numbers of the calls in code that use them. The files of an export or a conversion are made by PICO-8, and open documents are saved before a run or an export only when the user agrees.

PICO-8 Toolbox needs VS Code 1.90 or later. Its interface is in English, and in Simplified Chinese when that is the display language of VS Code.

## Cart view

### Opening a cart

- A `.p8.png` file opens in the cart view. To see the image itself, choose Open With… in the Explorer context menu, then Image Preview.
- A `.p8` file opens in the text editor. The Open Cart View button in its editor title bar opens the cart view of the same document beside it. Open Cart View is also in the Explorer context menu of `.p8` files and in the Command Palette. When the cart view of the file is open already, Open Cart View shows it.
- On a `.lua` file, Open Cart View opens the cart that includes it, found as [Previews in code](#previews-in-code) describes. When several carts include it, a list offers them, the most recently viewed first. The button appears on `.lua` files only while PICO-8 Toolbox is active (see [Previews in code](#previews-in-code)), so Lua projects without carts do not get it.

The cart view of a `.p8` follows the text of its document, unsaved edits included. The cart view of a `.p8.png` reloads when the file changes on disk. A file that is not a cart shows the reason, and for a `.p8` the button Open as text, which opens the file in the text editor. A file that cannot be read shows the error.

### Title bar

The editor title bar of a cart view holds Run in PICO-8, the Export menu and, for a `.p8`, Show Code. Show Code shows the text of the cart in the editor group that has it open, or else beside the view. For a `.p8.png`, Convert to .p8 is in the More Actions menu (…) of the title bar. Running, exporting and converting are described under [PICO-8](#pico-8).

### Layout

The cart view has three parts: the header, the content and the info bar.

- The header has two rows at every width. The first holds the tabs Sprites, Map, SFX, Music and Label, and the second the tools of the shown tab, from the left. Sprites counts the sprites that have a flag or a pixel other than colour 0, SFX the sound effects that are not empty, and Music the songs.
- Each row of the header is a single line. When the tools do not fit their row, they get smaller in this order:
  1. The state chips of SFX show only their dot and count.
  2. The label Flags goes.
  3. Fit shows an icon in place of its name.
  4. The song chips of Music that do not fit go into a menu (see [Music](#music)).
  5. The gaps between groups of tools narrow, their separators go and the flag buttons get narrower.

  The state chips and Fit keep their names as tooltips, and the flag buttons keep their own, Flag 0 to Flag 7. When the tabs do not fit their row, they leave out their icons, then take less padding, and in the narrowest views keep their counts only in their tooltips.
- When the shown tab has nothing for its tools to act on, as with a notice, the row of tools stays empty and keeps its height.
- Under the header, the content of the shown tab starts at the top of the content area. The sprite sheet, the label and the grids of SFX and Music are centred across the area, and the map fills it. A notice stands in the middle of the area. Pixel art is drawn without blur at any display scale. No part of the view shows a scrollbar.
- The info bar at the bottom describes the selection in three lines (see [Info bar](#info-bar)). On the Sprites, Map, SFX and Music tabs it also shows the result of each operation of the tools (see [Results](#results)).

The header and the info bar keep one height on every tab, for every selection and result and at every width. Switching tabs or selecting an item therefore leaves the size of the content unchanged, and the height of the content depends on the height of the view alone. Each tab works in a view of 360 × 400 pixels, so a cart view can sit beside code or beside a second cart. The view keeps its tab, selections, filters, zoom and scroll position while it is hidden.

### Info bar

The info bar has three lines of fixed height:

1. The title of the selection and its call to copy. The right end holds the same buttons on the Sprites, Map, SFX and Music tabs: Undo, while a result can be undone; Play, on the SFX and Music tabs, which plays the selection (see [Listening](#listening)); and More Actions… (⋯), which opens the menu of the tab. On the Sprites and Map tabs, More Actions… shows unless the tab shows a notice. On the SFX and Music tabs, Play and More Actions… show while something is selected, while a result shows, while the view plays, or while there is something to paste into a `.p8`.
2. The properties of the item itself.
3. Its relations to other items, and the actions that apply to it.

Facts on one line are separated by middle dots. No line wraps: a line too long for the view ends in an ellipsis, and pointing at it shows the whole line as a tooltip. With nothing selected, line 1 says No selection in a muted colour, and lines 2 and 3 are empty. While a tab shows a notice, all three lines are empty. The result of an operation takes the place of the three lines for a while (see [Results](#results)).

| Selection | Line 1 | Line 2 | Line 3 |
| --- | --- | --- | --- |
| A sprite | Sprite n, `spr(n, x, y)` | Its position on the sheet and its flags | The number of map cells that use it |
| A block of sprites | Sprites n to m, `spr(n, x, y, w, h)` | Its position, its size in pixels and its size in sprites | The number of map cells that use any of its sprites, or not on the map |
| A map cell | Cell x, y, `mget(x, y)` | Its sprite and the sprite's flags | The number of cells that use the sprite and, if there are several, Highlight them |
| An area of cells | Cells x, y to x, y, `map(cx, cy, x, y, w, h)` | Its size in cells | The sprites that its cells use, as in uses 13 sprites: 1, 3, 16–18, 25–26, 32–35, 48–49, or all cells are empty |
| A sound effect | SFX n, `sfx(n)` | Its state, its speed, its loop or length, and, where its waveform flag is set, waveform instrument for SFX 0 to 7 or waveform flag for the others | Its instruments, the patterns and channels that play it, the sound effects that use it as an instrument, and the patterns that hold it on a channel that is off |
| Several sound effects | SFX n–m for a run, or the number of sound effects, as in 3 SFX | How many are in each state | Their instruments, the patterns that hold any of them, and the sound effects that use any of them as an instrument |
| A song | Song at pattern n, `music(n)` | Its patterns and where playback goes after them, its channels, and each channel that is off in some of its patterns, with those patterns | Its instruments and its sound effects |
| Several songs | The number of songs, as in 2 songs | Their patterns | Their instruments and their sound effects |
| A pattern | Pattern n, `music(n)` | Its song and its flags | Its sound effects, and the sound effects that its channels that are off hold muted, with those channels |
| The Label tab | Label 128 × 128, or Cart image 160 × 205 for a `.p8.png` | Nothing | Nothing |

Some items differ from the table:

- Sprite 0: line 2 gives only its position, and its flags if it has any. Line 3 says that `map()` leaves its cells empty.
- An empty sprite other than sprite 0, one with no flags and only pixels of colour 0: line 2 says empty in place of its flags. Line 3 gives the number of map cells that use it, or nothing if no cell does.
- A sprite that is not empty and that no map cell uses: line 3 says not on the map.
- A cell of sprite 0: line 2 says sprite 0, drawn as empty, and line 3 is empty.
- An empty pattern: it has no call, and its line 2 says empty.
- The Label tab of a `.p8` without a label: line 1 says No label in a muted colour.

While the shared memory is Not set and no use of it is taken from the code, line 3 of a sprite from 128 to 255 also names the map rows that share its memory (see [Shared memory](#shared-memory)).

A list of numbers is written once, in order and without repeats. Each run of consecutive numbers is written as a range, as in SFX 4, 11–14, 16–19. In a list of sprites whose numbers are links, a run is split where a row of the sheet ends, as in sprites 14–15, 16–17, so that each part is a block that a click can select. On line 3 the instruments come first: they are at most SFX 0 to 7, so a cut line loses only the end of a longer list.

A fact in the colour of a link opens what it names. On line 3, each number or range of sound effects or patterns is a link to its first item. Channel numbers are plain text, and so is line 2 of a song. On line 2, the sprite of a map cell opens that sprite, except a sprite from 128 to 255 while the shared memory is set to Map or taken as the map from the code. The song of a pattern opens that song. The number of map cells that use a sprite, or any sprite of a block, opens the map with those cells highlighted. Each number or range of the sprites that an area of cells uses opens the Sprites tab with those sprites selected, again except sprites from 128 to 255 while the shared memory is the map. For a map cell, Highlight them marks every cell that uses the same sprite, and Clear highlight removes the marks. A click on the call copies it to the clipboard.

### Results

Every operation of the [sound tools](#sound-tools) and of the [sprite and map tools](#sprite-and-map-tools), a copy and a refusal included, shows its result in place of the three lines of the info bar until the next selection, a click on a tile, a sprite or a cell, Escape or the next operation. The result of a copy also closes once something else is copied. A refusal shows on the tab where it was asked, and any other result on the tab of what was placed, moved or changed, so that a song pasted on the SFX tab shows on Music.

1. ✓ and what was done, or ⚠ and why nothing was done. What was done comes with a call to copy where one song or one sound effect was placed or moved, and where a group of sprites or a map region was placed as a whole. Undo stands at the right end, left of the other buttons.
2. What else changed, removals first, so that a narrow view still shows them; for a refusal, the numbers involved. The numbers in the colour of a link select what they name.
3. The numbers that changed, what a change of sprites affects, the calls whose rectangle a move did not move as a whole, and what was not checked in code; for a refusal, a button where the operation can go on in another way.

### Sprites

The Sprites tab shows the sprite sheet with the column numbers 0 to F above it and the number of the first sprite of each row at its left. Its tools are:

- Flags: one toggle for each flag from 0 to 7, in the flag colours. A pressed flag dims the sprites that lack it, and pressing it again clears the filter. The Map tab shares the filter.
- Grid: lines between the sprites.
- Zoom: Zoom out, the zoom as a percentage, Zoom in, and Fit. Fit shows the whole sheet at the largest whole zoom that fits. Past Fit, the sheet scrolls with the wheel or the trackpad.

Pointing at a sprite shows its number. A click selects a sprite, and a drag selects a block. In a `.p8`, a drag that starts inside the selection moves the selected sprites instead (see [Moving sprites](#moving-sprites)). Shift with a click selects the block from where the selection started to the sprite clicked. Ctrl+A (⌘A on macOS), or Select All in the menu of the tab, selects every sprite that can be selected. The arrow keys move the selection, Shift with an arrow key resizes it, and Escape clears it. A dashed line marks where sprites 128 to 255 begin, the part of the sheet that shares memory with the map (see [Shared memory](#shared-memory)).

### Map

The Map tab draws the map with its sprites, between rulers that number the columns and the rows. Cells of sprite 0 stay black, since `map()` does not draw sprite 0. The tools are those of Sprites. The flag filter dims the cells whose sprite lacks the flag. Fit picks the largest zoom step that shows the whole map, or the smallest step where none does. The view moves over the map in these ways:

- The wheel and the trackpad scroll the map. Ctrl with the wheel zooms one step around the pointer.
- A drag with the middle button, or with the left button while Space is held, pans the map.
- The minimap at the bottom right shows the whole map and frames the part in view. A click or a drag on the minimap moves the view there.

Pointing at a cell shows its column, its row and its sprite. A click selects a cell and a drag selects an area; Shift with a click, the arrow keys, Shift with an arrow key and Escape work as on Sprites, and Select All takes the whole map as shown. When the map shows rows 0 to 31, a band under row 31 says Rows 32–63 hidden. Under these words it has a link in the words of the menu, such as Shared Memory: Not set, which opens the options of the shared memory.

### SFX

The SFX tab shows the 64 sound effects as tiles in 4, 6 or 8 columns, which make 16, 11 or 8 rows. With 6 columns, the last row holds 4 tiles. The size of the view and the width of a digit in the editor font alone set the columns and the size of the tiles. Each tile is between 1.25 and 2.5 times as wide as it is high. Of the three layouts the view takes the one with the largest tiles among those whose tiles have room for the row of four channel boxes of the Music tab; where none has, among those whose tiles have room for the graph described below; and where none has that either, of all three. A view of one size in one font therefore always shows the same grid, whatever its size was before, and a graph or a row of boxes that shows keeps showing as the view grows. The grid stands at the top of the content area, centred across.

A tile shows its number at the top left and a dot in the colour of its state at the top right (see [Sound effect states](#sound-effect-states)). Both keep their place at every size. Under them is a graph of the pitch and the volume of each note, where the tile has room for the whole graph; otherwise the tile shows none. A sound effect with the waveform flag, bit 7 of its byte 66, shows a wave in place of the graph, with the words waveform instrument beside or under the wave where they fit. Only SFX 0 to 7 can be instruments, so from SFX 8 on the words are waveform flag. An empty sound effect shows only its number, on a dashed border.

The tools are chips for All and the four states, each with its count. The chip of a state dims the tiles of the other states, which keep their places; pressing it again, or pressing All, shows every tile. A click selects a sound effect. Shift with a click selects a run, from where the selection started to the sound effect clicked, and Ctrl with a click (⌘ on macOS) adds a sound effect to the selection or takes it out, so that scattered sound effects can be selected together. The arrow keys move the selection through the grid: left and right in reading order, up and down by a row; with Shift they extend the run. In a `.p8`, a drag moves the selected sound effects (see [Arranging inside a cart](#arranging-inside-a-cart)).

### Music

The Music tab shows the 64 patterns as tiles, in the grid that the SFX tab has at the same size. The tile of a pattern in a song has a band in the colour of the song along its top edge. A song takes its colour from its first pattern, and takes the next colour where the song before it has the same one, so that two songs side by side never read as one band. A paste, a move or a delete of a song therefore leaves the colours of the other songs as they were, except a song right after it that takes the next colour, or no longer takes it, and in the same way the songs after that one. The number is at the top left, and icons for the loop start, loop end and stop flags are at the top right. A pattern with both a loop start and a loop end shows one loop icon. The icons get smaller in narrow tiles and are left out where two of them do not fit beside the number.

Under the number, where they fit whole, are the sound effects of the four channels in boxes, with a dashed box for a channel that is off. The boxes take one row of four, or two rows of two where one row does not fit. A pattern that PICO-8 gives an untouched slot (no flags, and every channel off with sound effects 1 to 4) is empty: its tile has a dashed border and only its number.

The tools are a chip for each song, named by the range of its patterns, with a loop or a stop icon (see [Songs](#songs)). The chips take one row. When they do not all fit, a last chip, +N, lists the other songs in a menu. A chip selects its song and outlines its patterns. A click on a tile selects a pattern, and the arrow keys move the selection through the grid. Ctrl with a click on a chip or on a pattern of a song (⌘ on macOS) adds the song to the selection or takes it out. In a `.p8`, a drag on any pattern of a song moves the song (see [Arranging inside a cart](#arranging-inside-a-cart)).

### Label

The Label tab shows the label of a `.p8`, from its `__label__` section, or the whole image of a `.p8.png`, with the zoom tools of Sprites. Line 1 of the info bar gives its size: Label 128 × 128, or Cart image 160 × 205 for a `.p8.png`. For a `.p8` without a label, the tab lists the three steps that take one and offers Run in PICO-8.

### Shared memory

Sprites 128 to 255 and map rows 32 to 63 are the same memory, and a cart may use it for either. The cart does not record which, and PICO-8 Toolbox does not guess it from the data. The menu of the Sprites and Map tabs has an item for it under a separator, which names the setting, as in Shared Memory: Not set. The item opens the options that set this for each cart: Not set, Sprites or Map. The link under row 31 of the map opens the same options.

With PICO-8-LS 0.8.2 or later, while the setting is Not set, PICO-8 Toolbox takes the use from the code of a `.p8` cart. A call counts only when PICO-8-LS finds that it surely reaches PICO-8's own function, and only by arguments that are literal numbers, rounded down. A call shows sprites when the sprites it uses (see [Sprites in code](#sprites-in-code)) include one from 128 to 255, as `spr(112, x, y, 1, 2)` does, which draws sprites 112 and 128. An `sspr` whose rectangle is not known shows sprites by its sheet y alone, its second argument, from 64 to 127. A row from 32 to 63, the second argument of `map`, `mget` or `mset`, shows the map, unless the first argument of `mget` or `mset`, the column, is a literal number off the map, outside 0 to 127 once rounded down. A `map` from a row of 0 to 31 shows the map as well when its height, its sixth argument, takes it to row 32 or past it. When the code shows one use alone, the view takes it: the item of the menu then reads Shared Memory: Map (from code), for example, and Not set in its options says From code: map. PICO-8 Toolbox reads the code again when the view opens, when the cart changes and when a file that the cart includes is saved. While the code has a syntax error, the last use taken stays. Code that shows both uses or neither leaves Not set. So does a `.p8.png` cart, whose code PICO-8-LS does not read, and so does VS Code without PICO-8-LS 0.8.2 or later. A setting chosen in the menu wins over the code.

- With Map, or with Not set and the map taken from the code, the Map tab shows 64 rows. Sprites 128 to 255 are hatched, cannot be selected and are not counted on the Sprites tab.
- Otherwise the Map tab shows rows 0 to 31. With Not set and no use taken from the code, line 3 of a sprite from 128 to 255 names the map rows that share its memory.

The setting starts as Not set. It is kept in VS Code's workspace storage, not in the cart. The previews in code follow the setting, not the use taken from the code.

### Sound effect states

Each sound effect has one state, the first of these that applies:

1. **In music**: a pattern names it on a channel that is on, or on a channel that is off where the number is not a placeholder.
2. **Instrument**: a note of a sound effect names it as its instrument.
3. **Empty**: it has no notes and its settings are the defaults.
4. **Not in music**: every other sound effect. No pattern or instrument uses it, so only code can play it.

A channel that is off and holds the number one above its own, channel 0 with 1 to channel 3 with 4, holds a placeholder and names no sound effect. PICO-8 writes an empty pattern as 41 42 43 44, these four numbers on channels that are off, and when one channel is turned on, the other three keep theirs. Any other number on a channel that is off names its sound effect, which the pattern then holds muted. A channel muted on purpose with exactly its placeholder number therefore names nothing, and the sound tools leave its number as it is.

### Songs

PICO-8 has no song numbers: `music(n)` starts playback at pattern n. The Music tab finds the songs by following the patterns as PICO-8 0.2.7 plays them. Playback moves on to the next pattern. A loop end goes back to the nearest pattern at or before it with a loop start, or to pattern 0 if there is none. Playback stops at a stop flag, at a pattern with every channel off, and after pattern 63. A stop flag wins over a loop end on the same pattern. A song starts at a pattern that has a channel on and is either pattern 0 or the pattern after one where playback stops or goes back. It spans the patterns that playback reaches from there. Songs that overlap are joined into one, which then starts at more than one pattern. A song is named by its first pattern, as in Song at pattern 8.

### Lines that cannot be read

PICO-8 does not report a data line that lacks the form it writes. It reads an unknown character as 0, fills a row only in part from a short line and cuts a long line. PICO-8 Toolbox does not show content guessed in this way. A data line may have the wrong length, a character that PICO-8 does not write there, or no row left in its section. The tabs of that section then show a notice in place of their content. The notice says what is wrong with the line and names it. For a `.p8`, its button Go to line shows the line in the text editor. `__gfx__`, `__gff__` and `__map__` belong to the Sprites and Map tabs, `__sfx__` and `__music__` to the SFX and Music tabs, and `__label__` to the Label tab. The other tabs are shown as usual. A blank line is read as PICO-8 reads it: its row keeps the default.

## Sound tools

The SFX and Music tabs copy songs and sound effects from one cart and paste them into another, or into the same cart, and replace a song or sound effects with a copy. In a `.p8` they also move, clear and delete sound effects and songs. A `.p8.png` cannot be written, so its cart view only copies and plays.

The operations act on the selection (see [SFX](#sfx) and [Music](#music)), where a selected pattern stands for its song. Play is the exception: it plays from the selected pattern itself (see [Listening](#listening)). More Actions… (⋯) at the right end of line 1 of the info bar, or a right-click on a tile, opens the menu of the tab; a right-click on a tile outside the selection selects that tile first. The menu shows the keys of each item and greys the items that cannot apply now.

| Item | Tab | Keys | Keys on macOS |
| --- | --- | --- | --- |
| Play / Stop | SFX, Music | Space | Space |
| Copy | SFX, Music | Ctrl+C | ⌘C |
| Paste | SFX, Music | Ctrl+V | ⌘V |
| Paste and Replace | SFX, Music | Ctrl+Shift+V | ⇧⌘V |
| Copy to Another Cart… | SFX, Music | | |
| Clear | SFX | Delete | ⌘⌫ |
| Move Earlier, Move Later | Music | Alt+←, Alt+→ | ⌥←, ⌥→ |
| Delete Song | Music | Delete | ⌘⌫ |

Paste names what it would place and the cart it came from, as in Paste: Song at pattern 0 (coin-cave.p8). The keys act from anywhere in the view, a tab or the info bar included, except while a menu is open. Space is the exception on a focused button or link, which it presses as it does everywhere else, so that the tabs and the chips can still be pressed from the keyboard. The view keeps the keys of the items that apply, so VS Code does not also act on them. It keeps the keys of Paste and Replace whenever there is a copy to paste, also while the item is grey; line 1 then says what to select first (see [Replace](#replace)). While something is selected, it also keeps Alt with an arrow key on the Sprites and SFX tabs, and Alt+← and Alt+→ on the Music tab, doing nothing where no move applies, as in a `.p8.png`, so that these keys never run VS Code's Go Back or Go Forward from a selection there. Other keys, and those of other grey items, reach VS Code as usual. Ctrl+A (⌘A on macOS) is the exception: the view keeps it on every tab, so that it never selects the text of the view, and it selects something only on the Sprites and Map tabs (see [Sprites](#sprites)). Escape closes a result, and pressed again clears the selection.

### Copy and paste

To move sound between two carts, open their cart views side by side, for example with Split Editor. Copy takes the selected songs or sound effects as they are at that moment, so that a later change of the source does not change what is pasted. A copy carries what it needs to play as it did:

- the patterns of each copied song, and the sound effects that those patterns name on channels that are on or off, placeholders excepted (see [Sound effect states](#sound-effect-states));
- for a copy of sound effects, the selected ones;
- every sound effect that any of these uses as an instrument, and the instruments of those in turn.

The result of a copy names what it carries, as in Copied the song at pattern 0 on line 1 and 4 patterns and 4 SFX, with instrument SFX 6 on line 2. Copy also writes one line to the system clipboard, such as `PICO-8 Toolbox: song at pattern 0 from coin-cave.p8`. Paste works only while the clipboard still holds that line: after anything else is copied, in VS Code or in another program, there is nothing to paste. The copy itself lives in the VS Code window where it was made: in another window Paste is grey, and Copy to Another Cart… reaches any cart through Browse….

Paste takes songs or sound effects on any of the Sprites, Map, SFX and Music tabs, with or without a selection, then shows the tab of what it placed, with that selected. Line 1 of its result says what was pasted, with the call of one song or one sound effect, as in Pasted the song `music(16)`. Line 2 lists what it added and the identical sound effects that it used in place of copies, as in added patterns 16–19, SFX 20–23 · reused instrument: SFX 6. Line 3 says same numbers as in the source cart, or lists the numbers that changed, as in renumbered: patterns 0–3 → 16–19 · SFX 8–11 → 20–23.

Copy to Another Cart… pastes into another cart, whose view need not be open. It lists the `.p8` files of the workspace, those viewed most recently in the cart view first and the rest by path, then Browse…. The cart view of the cart chosen opens beside this one, and the paste and its result happen there. The system clipboard is left as it was.

### Where a paste puts things

Paste places the instruments, then the sound effects, then the patterns. Each takes the first of these that applies:

1. An identical one that the target holds already: an instrument or a sound effect whose bytes are the same once the instrument numbers in its notes are matched. It is used in place of a copy. In the cart that the copy came from, sound effects are always copied, since a copy there is made to be changed; instruments are still shared.
2. Its own number, where that is free in the target. The patterns of a song keep their numbers only when all of them are free and no song before them would run on into the pasted one.
3. The lowest free number. Instruments go in SFX 0 to 7, the only sound effects that a note can use as instruments. Other sound effects go from SFX 8 up, and into what is left of 0 to 7 only when 8 to 63 are full. A song goes to the first run of free patterns that is long enough and where no song before it would run on into it.

A sound effect is free when it is empty and no literal number in code reaches it. A pattern is free when it holds exactly 41 42 43 44 with no flags, lies outside the range of every song, even where a loop jumps over it, and no literal number in code reaches it (see [Numbers in code](#numbers-in-code)). When a free sound effect or pattern is selected, the paste starts there: the copied sound effects take the free numbers from it up, and a song starts at that pattern or is not pasted. A selection that is not free does not change where things go.

The patterns placed then name the new numbers of their sound effects, and the notes the new numbers of their instruments. A song that loops back to pattern 0 for want of a loop start gets a loop start on its first pattern when it lands elsewhere, which keeps its playback. Likewise, a song that ends because the next pattern is empty, or at pattern 63, gets the stop flag on its last pattern when it lands right before a pattern that plays. A paste is checked by following playback as PICO-8 plays it: each song of the target and each `music` call with a literal number must play as before, and the pasted song as it did in its cart. A paste changes no code, since it takes only numbers that no literal reaches.

### When a paste does not fit

A paste that does not fit changes nothing. Line 1 of the result says why, line 2 gives the numbers involved, and line 3 holds a button where one step makes room:

- No room for an instrument: 0–7 are all taken. Line 2 names the instruments of the copy, which must go in 0–7, and the sound effects in 0–7 of the target that are not instruments. When moving some of those to the lowest free numbers from 8 up lets the paste fit, line 3 offers a button such as Move SFX 3 to 40, then paste. It moves them, with the numbers in patterns, notes and code that name them, and then pastes, in one edit that one Undo reverts.
- No room: 2 SFX slots short. Line 2 gives how many sound effects are needed and free, and those that are not empty but that no pattern, instrument or literal in code uses, as in SFX 40–45 are not used. A click selects them, to check and clear them before pasting again.
- No room: no 4 free patterns in a row. Line 2 gives the longest run of free patterns.
- Can't paste: wherever the song goes, another song would play differently. Runs of free patterns long enough exist, but the song would change the playback of another song in each of them. Where it is the pasted song that would play differently in each of them, line 1 says Can't paste: wherever the song goes, it would not play as in its cart.

### Replace

Paste and Replace puts the copy in place of the selection, so that whatever played the old sound plays the new one. It asks nothing first: the result says what changed, and Undo reverts it.

- Sound effects: the copied sound effects overwrite the selected ones, in order, when the selection counts as many; otherwise they overwrite the numbers from the lowest selected one on. Past SFX 63 the replace is refused. The instruments they need are placed as a paste places them. Line 2 names what now sounds different: the songs that play the overwritten sound effects, the sound effects that play one of them as an instrument, and the places in code that play either, as in affected: the song at pattern 0, SFX 21 · 2 places in code.
- A song: select one song, or a pattern of it, and replace it with a copy of one song. The new song starts at the first pattern of the old one, so `music(n)` in code needs no change, and the patterns of the old song become empty. The sound effects and instruments that only the old song used are cleared, as in cleared SFX 14, no longer used, and the new song's sound effects take their numbers first, so that it usually keeps the old numbers. This needs PICO-8-LS 0.8.2 or later to have read all of the code, since a call could still play them; otherwise they stay, and line 3 names them, as in kept SFX 9 (code not checked). A new song longer than the old one needs free patterns after it, and otherwise line 1 says how many more it needs.

A copy of songs replaces only a song, and a copy of sound effects only sound effects; otherwise line 1 says what to select, as in To replace a song, select it on the Music tab first. With nothing selected, or with several songs selected, Paste and Replace is grey, and its keys still answer on line 1.

### Arranging inside a cart

In a `.p8`, sound effects and songs can be moved to make room, above all in SFX 0 to 7, or to tidy the cart.

- A drag of the selected sound effects moves them in a row, with the tile held landing on the tile under the pointer, and the sound effects that were there take the places left, in their order. Apart from the selection this swaps the two runs, onto empty sound effects it moves the selection, and where the two overlap the run shifts and the sound effects pushed out fill the other end. Scattered sound effects land on numbers in a row. A drag that starts on a sound effect outside the selection moves that one alone. Alt with an arrow key moves one sound effect, or a run, by one place, or by a row of the grid; scattered sound effects do not move with the keys.
- A drag on any pattern of a song moves the whole song, and the pattern held lands on the pattern under the pointer. The patterns it lands on must be free or its own, and its old patterns become empty. Move Earlier and Move Later swap the selected song with the song before or after it: the two songs and the patterns between them are written again as the later song, the patterns between and the earlier song, at the same total length. A song that ends because the next pattern is empty, or at pattern 63, gets the stop flag on its last pattern where a move or a swap puts it right before a pattern that plays, as a paste does. Patterns move only with their song.
- Clear empties the selected sound effects, as PICO-8 writes an empty one. A sound effect that a pattern, an instrument or a literal in code still uses is cleared only after a dialog lists those uses, as in SFX 9 is still in use. Clear it?
- Delete Song turns the patterns of the song into empty ones. When some sound effects are then used by nothing, a list offers to clear them with the song (Select the SFX to clear with the song). They are picked when PICO-8-LS 0.8.2 or later read all of the code, and unpicked otherwise. Line 3 of the result names each `music` call that no longer plays anything, as in music(8) in main.lua, line 40, no longer plays anything.

A move changes the sound effect numbers in every pattern, on channels on and off but not in placeholders, and the instrument numbers in the notes of every sound effect without the waveform flag. The note bytes of a sound effect with the flag are the samples of a waveform instrument, and stay as they are. A move is refused when an instrument would leave SFX 0 to 7, as in Can't move: SFX 6 is an instrument, when sound effects or patterns would pass 63, and when a song or a `music` call with a literal number would play differently, which also keeps songs from running on into each other. While a drag goes on, the tiles dragged fade, and the tiles they would land on are framed in the accent colour, or in the error colour where they cannot land. The frames during a drag are a first judgement from the cart; after the drop the full playback check and the calls in code decide, and the result says why a move was refused. Escape cancels a drag.

### Numbers in code

With PICO-8-LS 0.8.2 or later, an edit that moves sound effects or songs also changes the numbers in code that play them. It changes the first argument of each call to `sfx` or `music`, in the cart and in the files it includes, where that argument is a literal number and the sound effect or pattern it reaches has moved, whether or not PICO-8-LS is sure that the call reaches PICO-8's own function. The new number is written in decimal. A number reaches a sound effect or a pattern as PICO-8 plays it: rounded down, then for `sfx`, -1 and -2 reach none, -3 and below reach 0, and 64 and above reach 63; for `music`, -1 reaches none, -2 and below reach 0, and 64 and above reach 63. So `sfx(-5)` plays SFX 0, and becomes `sfx(5)` when SFX 0 moves to 5. A paste and a replace change no code, except where the button of a refused paste moves sound effects first.

Before an edit that changes code, a dialog asks first where PICO-8-LS could not read all of the code, as after a syntax error, since the calls it could not read do not change. A second dialog asks where a file to change is also included by other carts. Either can cancel the edit, and then nothing changes. The result links to the places in code that changed, as in 2 places in code, which opens a list of them. Line 3 names what was not checked: calls whose argument is not a literal number, as in Not checked: 1 call with an argument that is not a number, and code that PICO-8-LS could not read. When PICO-8-LS has not read the latest text of a file within a second, the operation is not done.

Without PICO-8-LS 0.8.2 or later, or when it gives no answer, every operation works without changing code, and line 3 says numbers in code not checked, with the link Install PICO-8-LS where VS Code does not have it. No literal is then known, so a paste can take a number that code plays.

### Listening

The SFX and Music tabs play the selection through PICO-8. The button Play, at the right end of line 1 of the info bar beside More Actions…, plays it, and so do Space and the first item of the menu. While the view plays, the button shows Stop, and a click on it stops the sound, whatever is selected. Space and the first item of the menu stop the sound when the selection is what plays, or when nothing is selected, and otherwise play the selection, so that Space with another selection plays that one. The first item reads Stop where it would stop when the menu opens, and Play otherwise. An open menu keeps the items it opened with, so its first item still reads Stop after the sound has ended, and then does nothing. A held Space acts once. A click on Play with the mouse leaves the keys with the content, so that the next Space follows the selection.

A sound effect plays as `sfx(n)` plays it. Several sound effects play one after another in ascending order, and the empty ones among them are left out. A song plays from its first pattern, as its call `music(n)` does, and several songs play one after another in ascending order, each once the one before has ended. A pattern plays as `music(n)` with its number does, so that playback goes on from it to the patterns after it as PICO-8 plays them. A sound effect or a song that loops plays until it is stopped, and what follows it in the selection is then not reached.

Play plays the cart as the view shows it, with the unsaved changes of a `.p8`, and plays a `.p8.png` as well. When the sound effects or the music of the cart change, as after a paste, an Undo or an edit of the text, or when the cart can no longer be read, the sound stops. A change of the code alone leaves it playing.

Play is grey where the selection has nothing to play, with the reason as its tooltip: Nothing to play: SFX n is empty, Nothing to play: the selected SFX are empty, or Nothing to play: all four channels of pattern n are off. The first item of the menu is then grey too, and Space plays nothing. With nothing selected, Play is grey as well.

While a sound plays, the SFX tab marks the tile of each sound effect that a channel plays, and the Music tab the tile of the pattern that plays: the tile has a frame in the accent colour inside its border, and its number stands on that colour. Where a tile of the SFX tab shows its graph, a line marks the note that plays. A sound effect that plays only as an instrument is not marked. The marks and the button change the size or the place of nothing in the view.

The first play starts PICO-8, which takes about six seconds. Meanwhile Play shows a turning icon with the tooltip Starting PICO-8…, a click on it cancels the play, and a play asked for meanwhile takes its place. Later plays start at once. PICO-8 keeps running until the last cart view closes, until ten minutes have passed with nothing playing, or until the window of VS Code closes. The ten minutes count from the end of the last sound, so a song left looping is never cut off. When PICO-8 cannot be started, does not start within 30 seconds, closes before it plays, cannot be given the sound to play, does not answer a play within 5 seconds, or is closed because its window opened on the desktop, an error message says why. When it ends for any other reason, the sound stops. In either case the next play starts PICO-8 again.

PICO-8 runs with a home folder of its own, so it plays with its default settings and volume, and leaves the PICO-8 folder of the user and its settings as they are. PICO-8 Toolbox makes the home folder inside a folder whose name begins with `pico-8-toolbox-player-`. That folder is in the temporary folder, or on Windows, where the path of the temporary folder has characters outside ASCII, in the temporary folder of Windows, `%SystemRoot%\Temp`. PICO-8 Toolbox removes it once PICO-8 has ended; where the extension host is ended by force, or a file in it cannot be deleted, it stays there.

On Windows, PICO-8 runs on a desktop of its own that Windows never shows, so no window opens and the focus stays in VS Code. Windows PowerShell starts it there. Where PICO-8 cannot be started there, for example where a policy does not let PowerShell run, PICO-8 Toolbox starts PICO-8 directly, as it does on macOS and Linux, and writes the reason to the PICO-8 Toolbox channel of the Output panel. Started directly, PICO-8 has a small window of its own on the desktop.

One cart view plays at a time. A play in another view stops the sound of the first, whose button shows Play again. A view that is hidden plays on, and a view that closes stops what it plays.

On Windows, PICO-8 reads each character outside ASCII in its arguments as `?`, so its home folder cannot be in a temporary folder whose path has such characters, as under a user name written in them. PICO-8 Toolbox then makes the folder in `%SystemRoot%\Temp`. Where that path has such characters too, or no folder can be made there, Play shows a message that asks for the environment variables TEMP and TMP to be set to a folder whose path has only ASCII characters, and does not start PICO-8.

### Writing and Undo

Each operation makes one edit of the open document of the cart and of the code files it changes, which are then unsaved, as after typing. In the cart the edit replaces only the rows of `__sfx__` and `__music__` that change, and leaves every other line as it was. A row that the cart leaves out is written with the values that PICO-8 reads for it, and a missing section goes where PICO-8 puts it.

Undo reverts the whole edit, in every file it changed. It turns grey once any of those documents has changed since. VS Code's own Undo (Ctrl+Z) works as well.

PICO-8 keeps the cart it loaded in memory, and saving there writes the whole file. After the first edit in a VS Code window, a notification therefore says If this cart is open in PICO-8, load it there again. Saving it from PICO-8 would overwrite this change. Its button Don't Show Again hides it in every window from then on.

In a cart of version 10 or older, or without a version, PICO-8 takes the slide off every silent note unless some note uses an instrument or some sound effect has its byte 66 or 67 at 0x40 or above. An edit that adds the first such note or byte also rewrites the rows whose text still holds those slides, so that PICO-8 reads the cart as the view shows it. An edit after which PICO-8 would take a slide off a silent note is refused, since no text of the rows can keep that slide: a paste of such a note into a cart where PICO-8 removes them, or an edit that removes the last such note or byte. Line 1 then says Can't change the cart: PICO-8 would then take the slides off the silent notes of this old cart.

### What the sound tools do not do

- Dragging sound effects or songs between two cart views. Copy and paste take its place.

## Sprite and map tools

The Sprites and Map tabs copy sprites and map regions from one cart and paste them into another, or into the same cart, replace sprites or a map region with a copy, and clear them. In a `.p8`, the Sprites tab also moves sprites to another place on the sheet (see [Moving sprites](#moving-sprites)). A sprite always travels with its flags, and a map region with the sprites that its cells use. A `.p8.png` cannot be written, so its cart view only copies.

The operations act on the selection (see [Sprites](#sprites) and [Map](#map)). More Actions… (⋯) at the right end of line 1 of the info bar, or a right-click on the sheet or the map, opens the menu of the tab; a right-click outside the selection selects that sprite or cell first. The menu shows the keys of each item and greys the items that cannot apply now.

| Item | Keys | Keys on macOS |
| --- | --- | --- |
| Copy | Ctrl+C | ⌘C |
| Paste | Ctrl+V | ⌘V |
| Paste and Replace | Ctrl+Shift+V | ⇧⌘V |
| Copy to Another Cart… | | |
| Select All | Ctrl+A | ⌘A |
| Clear | Delete | ⌘⌫ |
| Shared Memory | | |
| Update the Map When Sprites Move | | |

Paste names what it would place and the cart it came from, as in Paste: 4 sprites (coin-cave.p8) or Paste: 16 × 16 map cells (coin-cave.p8). The last two items stand under a separator. Shared Memory names its setting, as in Shared Memory: Not set, and opens its options (see [Shared memory](#shared-memory)). Update the Map When Sprites Move is in the menu of the Sprites tab of a `.p8` only (see [Moving sprites](#moving-sprites)). The keys act from anywhere in the view, as those of the sound tools do (see [Sound tools](#sound-tools)). On the Map tab, Space still pans the map.

### Copying sprites and map regions

To move sprites or a map region between two carts, open their cart views side by side, for example with Split Editor. Copy takes the selection as it is at that moment, so that a later change of the source does not change what is pasted:

- of sprites, the selected rectangle of the sheet, with the pixels and the flags of every sprite in it. A paste places only its sprites that are not empty, so a rectangle can frame a group of any shape; a replace also empties the sprites under its empty ones (see [Replacing sprites and map regions](#replacing-sprites-and-map-regions));
- of a map region, the value of each cell, with the pixels and the flags of every sprite that those values name. Sprite 0 is excepted, since a cell of 0 is empty. While the region is selected, line 3 of the info bar lists these sprites, as in uses 13 sprites: 1, 3, 16–18, 25–26, 32–35, 48–49.

The result of a copy names what it carries: Copied 4 sprites on line 1, which counts the sprites that are not empty, and pixels and flags of sprites 32–33, 48–49 on line 2, or Copied the map region and 16 × 16 cells, with the 13 sprites they use. Copy also writes one line to the system clipboard, such as `PICO-8 Toolbox: 16 x 16 map cells at 4,6 from coin-cave.p8`, and Paste works only while the clipboard still holds that line, as for sound (see [Copy and paste](#copy-and-paste)). The window keeps one copy, of sound or of sprites or of a map region. Paste on any of the four tabs pastes it, then shows the tab of what it placed.

Nothing is copied where the selected sprites or the selected cells are all empty. Nothing is copied either where the cart uses sprites 128 to 255 as map rows and a selected cell holds a value from 128 to 255, which names no sprite there.

Copy to Another Cart… works as on the SFX and Music tabs: the cart view of the cart chosen opens beside this one, and the paste and its result happen there, as with nothing selected.

### How a paste places sprites

Paste places the sprites of the copy that are not empty as one group, which keeps its size, its shape and its arrangement. A thing of 16 × 16 pixels is four sprites that `spr(n, x, y, 2, 2)` draws as one rectangle of the sheet, so the group moves as a whole: each sprite keeps its distance in columns and rows from the others. The numbers stay the same where they can. Paste takes the first of these that applies:

1. The selected place. When Paste is asked on the Sprites tab and the top left of the selection is a free sprite, the group goes there. Where it does not fit there, nothing is pasted, and line 1 says why: No room: no free place of 2 × 2 from sprite 100, with the sprites there that are taken on line 2; Can't paste: 2 × 2 sprites from sprite 47 reach past the sprite sheet; or, where the group would reach sprites 128 to 255 in a cart that uses them as map rows, Can't paste: this cart uses sprites 128–255 as map rows. A selected sprite with content is no place, and neither is a selection on another tab.
2. An identical group that the target holds already: the same arrangement with the same pixels and flags, at the same numbers or else at the lowest. Nothing is written. Line 1 says Already here with the call of that group, and line 2 says sprites 34–35, 50–51 are the same as the copy; nothing changed.
3. Its own numbers, where the group fits there.
4. The lowest place where it fits, counted from sprite 0 by the top left of its rectangle. Every number then changes by the same amount.

A group fits a place when the whole rectangle of the copy lies inside the sheet of 16 × 16 sprites and each of its sprites lands on a free sprite, or on a sprite that is identical already and is left as it is. The arrangement is counted in the columns and rows of the sheet, not in numbers. Nothing lies to the right of column F, so a group never wraps onto the next row, and a group of 2 × 2 cannot start in column F.

A sprite is free when it is empty, with no flags and only pixels of colour 0, is not sprite 0, is the value of no map cell, and is used by no call in code (see [Sprites in code](#sprites-in-code)). In the cart that the copy came from, a paste makes a second copy, so no sprite counts as identical there: no identical group is looked for, and the group lands on free sprites only.

Line 1 of the result gives the call of the pasted group, as in Pasted `spr(34, x, y, 2, 2)`. Line 2 lists the sprites added and, after them, the identical sprites of the target that the group landed on and left as they were, as in added sprites 34–35, 50 · reused sprite 51. Line 3 says same numbers as in the source cart, or gives the change, as in renumbered: sprite 32 → 34 (each number plus 2). The view shows the Sprites tab with the rectangle of the pasted group selected. A paste changes no map cell and no code, since it writes only free sprites, which nothing names.

### How a paste places a map region

A region goes to the top left of the selection when Paste is asked on the Map tab with a selection, and otherwise to the cells it came from. Where a region belongs is a matter of the level, so Paste does not look for empty cells elsewhere. The view then shows the Map tab, moves to the region and selects it.

The sprites that the region uses come with it:

- A value whose sprite the target holds already, identical, at the same number keeps its number, and nothing is written for it.
- The other sprites are placed as one group that keeps its arrangement on the sheet, as a paste of sprites places it: on an identical group elsewhere, else at their own numbers, else at the lowest place where the group fits, counted from sprite 1. A thing drawn from several sprites therefore stays whole, whatever its shape.
- Where numbers change, the pasted cells are written with the new ones.

Different values always get different numbers, also where two sprites of the source are identical, since the code of the source may tell them apart by number. A cell of 0 stays 0, which `map()` does not draw, and no sprite of a region is put on number 0. An empty sprite that cells name keeps its number where the sprite of that number in the target is empty too, and otherwise takes a free sprite of its own.

Line 1 of the result gives the call of the region, as in Pasted `map(16, 0, x, y, 16, 16)`. Line 2 lists the sprites added and the identical sprites used in place of copies, as in added sprites 3, 25, 32–35, 48–49 · reused sprites 1, 16–18, 26. Line 3 says same numbers as in the source cart, or gives the change, as in renumbered: sprite 3 → 35 (each number plus 32). Each group of numbers on line 2 is a link that selects it on the Sprites tab.

### When a paste asks first

A paste that cannot go on as asked changes nothing. Line 1 of the result says why, line 2 gives the numbers involved, and line 3 holds a button where the paste can go on in another way. One thing is asked at a time: the button agrees to it, and the next comes up only where it applies. In a cart whose use of the shared memory is set or taken from the code, they come in this order:

1. Can't paste: past the edge of the map. Line 2 names the column or the row, as in 16 × 16 cells from cell 120, 0 reach past column 127. There is no button.
2. Can't paste: the target cells have content. Line 2 counts them, as in 66 of cells 4, 6 to 19, 21 are not empty, and Replace These Cells goes on as a replace (see [Replacing sprites and map regions](#replacing-sprites-and-map-regions)).
3. No place keeps the arrangement.
   - For a group of sprites, line 1 says No room: no free place of 2 × 2. Line 2 gives the free sprites and the largest free place, as in 16 free sprites · the largest free place is 2 × 1, at sprite 100, and a click selects that place. Place One by One puts each sprite on the lowest free sprite. The arrangement is then given up: line 1 says Pasted 4 sprites, with no call, line 3 lists every new number, as in renumbered: sprite 32 → 9 · 33 → 20 · 48 → 37 · 49 → 54, and the view selects the sprite with the lowest of them.
   - For the sprites of a region, line 1 says Can't paste: the sprites it uses cannot keep their arrangement, and line 2 says 13 sprites to place, free: 16. Place the Sprites One by One then gives each sprite an identical sprite elsewhere, else its own number where that is free, else the lowest free sprite.
   - Either button is there only when the free sprites are enough. A copy of one sprite has no arrangement to give up: where no sprite is free, line 1 says No room: no free sprite, and there is no button.

While the shared memory is Not set and the code shows no use, a fourth can come up: Can't paste: the use of the shared memory is not set (see [Two uses of the shared memory](#two-uses-of-the-shared-memory)). It does not keep to this order: it stands before item 3 where only one use has room for the sprites, and in place of item 1 where only a map of 64 rows can hold the region.

### Replacing sprites and map regions

Paste and Replace puts the copy over the selection of the tab that the copy belongs to, from its top left; the size of the selection does not matter. It asks nothing first: the result says what changed, and Undo reverts it. Without a selection there, line 1 says To replace sprites, select the place on the Sprites tab first, or To replace map cells, select the place on the Map tab first. While the tab shown has no selection, Paste and Replace is grey, and its keys still answer on line 1.

- Sprites: the rectangle of the target becomes the copied rectangle, with its pixels and flags, and an empty sprite of the copy empties the sprite under it. The map cells and the calls that name these numbers then show the new sprites, with no change of their own. Only the sprites that differ are written. Line 1 says Replaced with the call. Line 2 names the sprites emptied, then the others changed, as in cleared sprites 13–15 · changed sprites 32–33, 48–49, and then how many sprites changed their flags. Line 3 names what now looks different, as in affected: 8 map cells · 2 places in code, where the places in code open a list of the calls. A replace that would change nothing says Already here, as a paste does. To make the sheet of one cart the same as that of another, copy the whole sheet with Select All and replace at sprite 0.
- A map region: every cell of the region is overwritten, also by the cells of 0 of the copy. The sprites it uses come with it as in a paste, and may ask to be placed one by one. Line 3 adds how many cells with content were overwritten, as in same numbers as in the source cart · over 66 cells that had content. The sprites that the overwritten cells used stay as they are, since code may still draw them.

A replace is refused where the rectangle of sprites would reach past the sheet, where the region would reach past the map, and where the cart uses sprites 128 to 255 as map rows and the replace would change a sprite there.

### Clearing sprites and map regions

Clear empties the selection of a `.p8`.

- Sprites: the pixels and the flags of the selected sprites become 0. Where map cells or calls in code still use some of them, a dialog asks first and counts those uses, as in Sprites 32–33 are still in use. Clear them? with 3 map cells · 1 place in code. Line 2 of the result names the sprites cleared, and line 3 what the clear affected.
- A map region: the selected cells become 0. No dialog asks, since the map shows what happened and Undo reverts it. Line 2 says how many cells had content, as in 16 × 16 cells, 66 of them had content.

A selection with nothing to clear is left as it is, with no result.

### Moving sprites

In a `.p8`, the Sprites tab moves the selected block of sprites to another place on the sheet, to make room or to put sprites that belong together side by side. The sprites take their pixels and their flags with them, and the map cells and the calls in code that use them follow.

- A drag that starts inside the selection moves the block, and the sprite held lands on the sprite under the pointer, as far as the block stays on the sheet. While the drag goes on, the block fades and its new place is framed in the accent colour, or in the error colour where it cannot land. A release on the block's own place moves nothing, and Escape cancels the drag. A press inside the selection that is released within 4 pixels selects the pressed sprite, as a click does.
- Alt with an arrow key moves the block by one column or one row. A key that is held down moves it once.

Where the new place lies apart from the old one, the sprites that were there go to the old place in the same arrangement. Line 1 of the result then says Swapped, as in Swapped the 4 sprites at 32 and at 40, or, where the new place had no content, Moved, as in Moved 4 sprites to sprite 36. Where the two places overlap along a row or a column, the block shifts, and the sprites that it passes go to its other end; line 1 says Moved then too. A place that overlaps the old one in both directions cannot take the block. The result selects the block at its new place.

Sprite 0 never moves, neither as part of the block nor as one of the sprites that give way, since a map cell of 0 is an empty cell. A drag shows the error frame there, and the keys answer Can't move: sprite 0 stands for an empty map cell.

A move changes the map and the code with the sprites, in one edit that Undo reverts:

- Every map cell that names a moved sprite gets its new number. Line 2 counts these cells, as in 8 map cells · 2 places in code.
- With PICO-8-LS 0.8.2 or later, the literal numbers of the calls that use a moved sprite change, in the cart and in the files it includes (see [Sprites in code](#sprites-in-code) for the sprites of a call). `fget(n)`, `fset(n)` and `mset(x, y, v)` get the new number of the sprite they name. A `spr` or an `sspr` changes where the rectangle it draws from lies wholly inside the block, or wholly inside the sprites that gave way, so that it draws the same picture as before: `spr` gets the new number of its sprite, and `sx` and `sy` of `sspr` move by 8 pixels for each column and row. A new value is written in decimal. Line 2 links to the literals that changed, as in 2 places in code. The two dialogs that the sound tools show before code changes come here as well (see [Numbers in code](#numbers-in-code)).
- A `spr` or an `sspr` whose rectangle does not move as a whole is left as written, and its picture changes. There are three cases: the rectangle holds moved sprites and others, such as `spr(32, x, y, 3, 2)` when sprites 32 to 33 and 48 to 49 move; it lies across the block and the sprites that gave way; or the edge of the sheet cuts it. A dialog asks before the move, as in 1 call in code draws a rectangle that does not move as a whole. Its picture will change. Move anyway? with the file and the line of each such call. Move goes on, and line 3 of the result then links to these calls, as in 1 call draws a rectangle that did not move as a whole.

Any other use of a sprite number in code stays as written: a number that code compares with the result of `mget`, works out, or keeps in a table or a variable. No result can name these, so a cart that has them needs a look at its code after a move. A `spr` whose n is a literal number while its w or its h is not is left as written too, and line 3 counts it, as in Not checked: 1 call with an argument that is not a number.

Update the Map When Sprites Move, the last item of the menu of the Sprites tab, is on for each cart until it is turned off, and has a check mark while it is on. It is for a cart whose map keeps other data than sprite numbers. While it is off, a move changes no map cell and leaves the v of every `mset` as written, and still changes the other calls. Line 2 then says what was left, as in 24 map cells not updated · 1 mset call not updated · 2 places in code. The switch is kept in VS Code's workspace storage, as the shared memory setting is.

In a cart that uses sprites 128 to 255 as map rows, the Sprites tab selects only sprites 0 to 127, and a block stays among them under the drag and with the keys. While the shared memory is Not set and its two uses would give different results, as where the block goes into sprites 128 to 255 or where this memory holds the number of a sprite that moves, nothing changes and the result asks for the use, with Use as Sprites and Move or Use as Map and Move (see [Two uses of the shared memory](#two-uses-of-the-shared-memory)).

### Two uses of the shared memory

Sprites 128 to 255 and map rows 32 to 63 are the same memory (see [Shared memory](#shared-memory)). With the setting Sprites, or the sprites use taken from the code, the tools treat sprites 128 to 255 as any others, and the map has rows 0 to 31. With Map, or the map use taken from the code, the map has 64 rows. Sprites 128 to 255 are then no free sprites, no identical sprite is looked for among them and no number is kept there. A replace or a clear that would change one of them is refused, as in Can't replace: this cart uses sprites 128–255 as map rows, and so is a paste at a selected place from which the group would reach them. A move keeps its block among sprites 0 to 127.

While the setting is Not set and the code shows no use, the view shows this memory as sprites, and a copy reads it so. An operation that changes the cart is worked out under both uses. Where both give the same cart and the same result, it is done and the setting stays Not set. That is the usual case: the two uses differ only where this memory holds something, or where the operation reaches sprites 128 to 255 or rows 32 to 63. Otherwise nothing changes. Where neither use completes, the result is the refusal of the sprites use, as the view shows the cart, except for a region that only a map of 64 rows can hold. That region, and any operation that at least one use completes, asks for the use. Line 1 says that the use of the shared memory is not set, after Can't paste, Can't replace, Can't clear or Can't move as the operation was. Line 2 says where the two uses differ. Line 3 has a button for each use under which the operation completes, named after the operation, as in Use as Sprites and Paste, Use as Sprites and Replace, Use as Sprites and Clear or Use as Sprites and Move. After such a button, a clear of sprites that are still in use asks in its dialog as it always does. For a paste:

| Line 2 | When | Buttons |
| --- | --- | --- |
| no room in sprites 1–127; the sprites would go into sprites 128–255, in the shared memory | The sprites find a place only with sprites 128 to 255. | Use as Sprites and Paste |
| sprites 128–255 are in the shared memory | The group at the selected place reaches sprites 128 to 255. A replace or a clear that would change sprites there says the same, and so does a move that takes a sprite from or to them. | Use as Sprites and Paste |
| rows 32–35 are in the shared memory | Only a map of 64 rows can hold the region. | Use as Map and Paste, or none where the paste would stop under the map use as well |
| the two uses give different results | Any other difference. | One for each use under which the paste completes |

Where there is no button, set the use first, with Shared Memory in the menu, and paste again. A button saves the setting and then does the operation, and line 2 of the result begins with shared memory set to Sprites or shared memory set to Map. Undo reverts the cart and leaves the setting, which the menu can change.

### Sprites in code

A paste, a replace and a clear change no code; a move changes the calls that use the sprites it moves (see [Moving sprites](#moving-sprites)). With PICO-8-LS 0.8.2 or later, the tools read the calls in the cart and in the files it includes to know which sprites the code uses. A sprite that a call uses is not free, so a paste never takes it, and a replace or a clear names the calls that use the sprites it changed.

- `spr(n, x, y, w, h)` uses the sprites under the rectangle that it draws: from the top left of sprite n, `flr(w * 8)` pixels wide and `flr(h * 8)` pixels high, cut at the edge of the sheet. Without w and h it uses sprite n.
- `sspr(sx, sy, sw, sh, …)` uses the sprites under its rectangle of pixels.
- `fget(n)` and `fset(n)` use sprite n.
- `mset(x, y, v)` uses the sprite of the value that PICO-8 stores in the cell, the low 8 bits of v rounded down, unless that is 0.

The arguments that decide the sprites of a call are n, w and h of `spr`, the first four of `sspr`, n of `fget` and `fset`, and v of `mset`. They count only as literal numbers. A sprite number n and the four arguments of `sspr` are rounded down, and a sprite number outside 0 to 255 names no sprite. A call counts whether or not PICO-8-LS is sure that it reaches PICO-8's own function. Where one of these arguments is written as anything else, the sprites of the call are not known, and line 3 of the result counts the call, as in Not checked: 1 call with an argument that is not a number. A `spr` whose n is a literal number while its w or its h is not is counted there too, and still counts as a use of sprite n.

Line 3 also says when PICO-8-LS could not read all of the code. When PICO-8-LS has not read the latest text of a file within a second, an operation that changes the cart is not done. Without PICO-8-LS 0.8.2 or later, or when it gives no answer, the tools work all the same, and line 3 says numbers in code not checked, with the link Install PICO-8-LS where VS Code does not have it. No call is then known, so a paste can take a sprite that code draws, and a move changes no call. The results of a copy and of a clear of a map region say nothing about code. Code can also use a sprite number in ways that are never checked, as when it compares the result of `mget` with a number or works a sprite number out in a variable.

### Writing sprites and the map

Each operation makes one edit of the open document of the cart and, for a move, of the code files it changes, which Undo reverts, as the sound tools do (see [Writing and Undo](#writing-and-undo)). The edit replaces only the rows of `__gfx__`, `__gff__` and `__map__` that change, and leaves every other line as it was. A row that the cart leaves out is written with the values that PICO-8 reads for it, and a missing section goes where PICO-8 puts it. Map rows 32 to 63 are written in rows 64 to 127 of `__gfx__`, where PICO-8 keeps them. `__label__` is never changed. The notification that asks to load the cart again in PICO-8 comes after the first edit, as described there.

While a line of `__gfx__`, `__gff__` or `__map__` cannot be read (see [Lines that cannot be read](#lines-that-cannot-be-read)), the Sprites and Map tabs show a notice and have nothing to select. A paste into such a cart changes nothing, and line 1 says Can't paste: the sprite and map data of this cart cannot be read.

### What the sprite and map tools do not do

- Drawing pixels, editing single cells and setting flags. PICO-8's own editors do these.
- Dragging sprites or map regions between two cart views. Copy and paste take its place.
- Moving a map region inside a cart. A copy pasted into the same cart gives a second region.
- PICO-8's own clipboard format, and sprites from image files.

## Previews in code

Pointing at the number in a call such as `spr(1, x, y)`, `sfx(8)` or `music(0)` shows a preview of the item it names. The preview gives the title and the facts of the item's info bar in the cart view: the properties of line 2, then the relations of line 3. The preview of a sprite adds the sprite enlarged, and that of a sound effect adds the graph of its notes, which a sound effect with the waveform flag does not have. For `music`, a number at which a song starts gives the song, and any other number gives the pattern.

The number must be the first argument and a literal: decimal, or hexadecimal or binary with `0x` or `0b`. A number above 255 for `spr`, or above 63 for `sfx` and `music`, gets no preview. Each preview has a Show in Cart View link, which opens the cart view and selects the item. While the shared memory is Not set and the cart view takes the map from the code, the link of a sprite from 128 to 255 opens the Sprites tab without selecting it. While the shared memory is set to Map, a sprite from 128 to 255 gets a note in place of the preview. So does a call into a section that cannot be read. Neither note has a link. Previews read the current text of the cart, unsaved changes included.

Previews work in `.p8` files and in `.lua` files. A `.lua` file has no data of its own, so its previews come from a cart that includes it with an `#include` line. With PICO-8-LS 0.8.2 or later, the carts of a `.lua` file are the `.p8` files that PICO-8-LS finds to include it, directly or through another included file, then the `.p8` files of the `.lua` file's folder that include it and that PICO-8-LS does not name. PICO-8-LS reads the `.p8` files of the workspace folders, except those that `files.exclude` hides and those in a folder inside a workspace folder whose name starts with a dot, and the `.p8` files open in VS Code. For a `.lua` file outside every workspace folder, the `.p8` files of its folder that include it come first, then the other carts that PICO-8-LS names. Without PICO-8-LS, or when it does not answer, the carts are the `.p8` files of its folder that include it. Each group of carts is in path order. PICO-8-LS answers once it has read the workspace, which can take a few seconds in a large workspace after VS Code starts. A command that waits for it for more than half a second, such as Open Cart View on a `.lua` file, shows a notification until the answer comes. When several carts include the file, the preview uses the one viewed most recently in the cart view during the session, or else the first. The preview names the cart it uses. A cart in the folder of the `.lua` file is named by its file name. A cart in another folder of the workspace is named with its folder there, as `game/main.p8`, and a cart at the root of a workspace folder with the name of that folder, as `ws/main.p8`. A cart outside the workspace is named by its full path. The list of Open Cart View shows the same folder beside the cart's name.

Previews do not need PICO-8-LS. PICO-8 Toolbox starts in a workspace that holds a `.p8` file, when a cart view opens, or when one of its commands runs. With PICO-8-LS, opening a `.p8` file or a PICO-8 Lua file also starts it. The previews work from then on.

## PICO-8

### Finding PICO-8

Playing sounds from the cart view, running, exporting and converting use PICO-8. PICO-8 Toolbox starts the program named by the setting `pico-8-toolbox.pico8Path`, which must be an absolute path. When the setting names no file, PICO-8 Toolbox reports this and does not look elsewhere. On macOS, the setting may name `PICO-8.app`, and PICO-8 Toolbox then starts the program inside it. When the setting is empty, PICO-8 Toolbox looks in the usual places:

| Platform | Usual places |
| --- | --- |
| Windows | `C:/Program Files/pico-8/pico8.exe`, `C:/Program Files (x86)/pico-8/pico8.exe` |
| macOS | `/Applications/PICO-8.app/Contents/MacOS/pico8` |
| Linux | `~/pico-8/pico8` |

When PICO-8 is not found, or the setting is not an absolute path to a file, the message offers Select PICO-8…. It opens a file dialog and writes the chosen file to the setting in the user settings. The command PICO-8: Select PICO-8… does the same at any time. The run, export, conversion or play that led to the message then goes on with the chosen file. A play is dropped instead when, before the answer, the view asks to play or stop again, the sound of the cart changes or the view closes, so that a message answered late starts no sound.

The setting is machine-scoped. VS Code ignores it in the settings of a workspace, so a workspace cannot choose the program that PICO-8 Toolbox starts.

On macOS and Linux, PICO-8 Toolbox knows only the usual places above, and its use of PICO-8 there is untested.

### Run

Run in PICO-8 starts PICO-8 with the cart. It is in the editor title bar of the cart view and of the text editor of a `.p8` file, and in the Explorer context menu of `.p8` and `.p8.png` files. The Command Palette offers it while the active editor shows a `.p8` or `.p8.png` file, and the Label tab of a cart without a label offers it as a button. On a `.lua` file, the title bar has it while PICO-8 Toolbox is active. There it runs the cart that includes the file, chosen as Open Cart View chooses it. PICO-8 reads the cart and the files it includes from the disk. When any of them has unsaved changes, PICO-8 Toolbox first asks to save them (Save All and Run).

### Export

The Export menu in the editor title bar of the cart view offers four formats:

- HTML: `<name>.html` and `<name>.js`;
- Binary: the folder `<name>.bin`, with the stand-alone programs that PICO-8 makes;
- `.p8.png`, for a `.p8` cart;
- Sprite sheet: a PNG image of the sprite sheet.

The Command Palette offers the same exports while the active editor shows a `.p8` or `.p8.png` file. A save dialog chooses the file of an HTML, `.p8.png` or sprite sheet export. A binary export asks for a folder instead (Export Here) and writes `<name>.bin` there, named after the cart. Before an export replaces a file or folder that no dialog asked about, PICO-8 Toolbox asks. Examples are the `.js` file of an HTML export and an earlier `<name>.bin`. When a `.p8` cart or a file it includes has unsaved changes, PICO-8 Toolbox first asks to save them (Save All and Export).

PICO-8 exports into a new temporary folder, and PICO-8 Toolbox copies the result to the destination, so the destination folder may have any name. PICO-8 Toolbox judges an export by the files that PICO-8 makes. A finished export shows a message with Show in Folder, and a failed one says what went wrong. PICO-8 Toolbox stops an export or a conversion that takes longer than two minutes.

HTML and binary exports need the label of the cart. A `.p8` has one when its `__label__` section has at least one line, and a `.p8.png` always has one. To capture a label, run the cart in PICO-8, press CTRL-7, then save the cart. Without a label, PICO-8 Toolbox does not start the export and says how to capture one.

PICO-8 cuts an export name at its first space, reads a name with a comma as a list of carts, and drops a name that starts with a hyphen. On Windows it also reads each character outside ASCII as `?`. HTML and binary exports keep the names that PICO-8 gives their files. PICO-8 Toolbox therefore refuses such a name for HTML on every platform. The name it offers for HTML, and the name of a binary export, come from the name of the cart. In them, each space, comma, character outside ASCII and leading hyphen becomes `_`. A `.p8.png` or sprite sheet export takes any name, since PICO-8 exports it under a fixed name and PICO-8 Toolbox copies it.

On Windows, PICO-8 cannot open a cart whose path has characters outside ASCII, such as Chinese characters. PICO-8 Toolbox then says so and does not start PICO-8. The cart view shows such a cart as usual. To run, export or convert it, rename or move it so that its path has only ASCII characters.

### Convert

Convert to .p8 turns a `.p8.png` into a `.p8`. It is in the More Actions menu (…) of the title bar of a `.p8.png`'s cart view and in the Explorer context menu of `.p8.png` files. The Command Palette offers it while the active editor shows a `.p8.png` file. PICO-8 converts the cart, and PICO-8 Toolbox writes the result to `<name>.p8` beside the `.p8.png` and opens it. When `<name>.p8` exists, PICO-8 Toolbox asks whether to replace it or to save the result under another name (Save As…). It does not replace a `.p8` that is open with unsaved changes; that file must be saved or closed first.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `pico-8-toolbox.pico8Path` | `""` | Absolute path of the PICO-8 executable. When it is empty, PICO-8 Toolbox looks in the usual places. It cannot be set in the settings of a workspace. |

## License

PICO-8 is made by Lexaloffle Games. PICO-8 Toolbox is released under the MIT license, as stated in [LICENSE](LICENSE). It includes [pngjs](https://github.com/lukeapage/pngjs), which is also under the MIT license; its notice is in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
