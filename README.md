# PICO-8 Toolbox

English | [简体中文](README.zh-CN.md)

PICO-8 Toolbox is a Visual Studio Code extension for PICO-8 carts and the companion of [PICO-8 Lua Language Server](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls) (PICO-8-LS). It shows the sprites, map, sound effects, music and label of a cart, and gives a call for the selected item to copy into code, such as `spr(3, x, y)` or `music(8)`. Where the first argument of a call to `spr`, `sfx` or `music` is a literal number, it previews the sprite, sound effect, song or pattern that the number names. It reads `.p8` and `.p8.png` files itself, so viewing a cart does not need PICO-8. It calls PICO-8 to play sounds and to run, export and convert carts.

Version 0.1.0 edits only the sound effects and the music of a `.p8` cart. Its sound tools copy songs and sound effects between carts, replace them and arrange them inside a cart (see [Sound tools](#sound-tools)). With PICO-8-LS 0.8.2 or later, an edit that moves sound effects or songs also changes the literal numbers in code that play them. The files of an export or a conversion are made by PICO-8, and open documents are saved before a run or an export only when the user agrees.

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
- The info bar at the bottom describes the selection in three lines (see [Info bar](#info-bar)). On the SFX and Music tabs it also shows the result of each operation of the sound tools (see [Results](#results)).

The header and the info bar keep one height on every tab, for every selection and result and at every width. Switching tabs or selecting an item therefore leaves the size of the content unchanged, and the height of the content depends on the height of the view alone. Each tab works in a view of 360 × 400 pixels, so a cart view can sit beside code or beside a second cart. The view keeps its tab, selections, filters, zoom and scroll position while it is hidden.

### Info bar

The info bar has three lines of fixed height:

1. The title of the selection and its call to copy. On the Sprites and Map tabs, the status item Shared memory stands at the right end of this line. On the SFX and Music tabs, the right end holds the button Play, which plays the selection (see [Listening](#listening)), and the button More Actions… (⋯), which opens the menu of the sound tools, while something is selected, while a result shows, while the view plays, or while there is sound to paste into a `.p8`. While a result can be undone, Undo stands left of Play.
2. The properties of the item itself.
3. Its relations to other items, and the actions that apply to it.

Facts on one line are separated by middle dots. No line wraps: a line too long for the view ends in an ellipsis, and pointing at it shows the whole line as a tooltip. With nothing selected, line 1 says No selection in a muted colour, and lines 2 and 3 are empty. While a tab shows a notice, all three lines are empty. On the SFX and Music tabs, the result of an operation takes the place of the three lines for a while (see [Results](#results)).

| Selection | Line 1 | Line 2 | Line 3 |
| --- | --- | --- | --- |
| A sprite | Sprite n, `spr(n, x, y)` | Its position on the sheet and its flags | The number of map cells that use it |
| A block of sprites | Sprites n to m, `spr(n, x, y, w, h)` | Its position, its size in pixels and its size in sprites | Nothing |
| A map cell | Cell x, y, `mget(x, y)` | Its sprite and the sprite's flags | The number of cells that use the sprite and, if there are several, Highlight them |
| An area of cells | Cells x, y to x, y, `map(cx, cy, x, y, w, h)` | Its size in cells | Nothing |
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

A list of numbers is written once, in order and without repeats. Each run of consecutive numbers is written as a range, as in SFX 4, 11–14, 16–19. On line 3 the instruments come first: they are at most SFX 0 to 7, so a cut line loses only the end of a longer list.

A fact in the colour of a link opens what it names. On line 3, each number or range of sound effects or patterns is a link to its first item. Channel numbers are plain text, and so is line 2 of a song. On line 2, the sprite of a map cell opens that sprite, except a sprite from 128 to 255 while the shared memory is set to Map or taken as the map from the code. The song of a pattern opens that song. The number of map cells that use a sprite opens the map with those cells highlighted. For a map cell, Highlight them marks every cell that uses the same sprite, and Clear highlight removes the marks. A click on the call copies it to the clipboard.

### Sprites

The Sprites tab shows the sprite sheet with the column numbers 0 to F above it and the number of the first sprite of each row at its left. Its tools are:

- Flags: one toggle for each flag from 0 to 7, in the flag colours. A pressed flag dims the sprites that lack it, and pressing it again clears the filter. The Map tab shares the filter.
- Grid: lines between the sprites.
- Zoom: Zoom out, the zoom as a percentage, Zoom in, and Fit. Fit shows the whole sheet at the largest whole zoom that fits. Past Fit, the sheet scrolls with the wheel or the trackpad.

Pointing at a sprite shows its number. A click selects a sprite, and a drag selects a block. The arrow keys move the selection, Shift with an arrow key resizes it, and Escape clears it. A dashed line marks where sprites 128 to 255 begin, the part of the sheet that shares memory with the map (see [Shared memory](#shared-memory)).

### Map

The Map tab draws the map with its sprites, between rulers that number the columns and the rows. Cells of sprite 0 stay black, since `map()` does not draw sprite 0. The tools are those of Sprites. The flag filter dims the cells whose sprite lacks the flag. Fit picks the largest zoom step that shows the whole map, or the smallest step where none does. The view moves over the map in these ways:

- The wheel and the trackpad scroll the map. Ctrl with the wheel zooms one step around the pointer.
- A drag with the middle button, or with the left button while Space is held, pans the map.
- The minimap at the bottom right shows the whole map and frames the part in view. A click or a drag on the minimap moves the view there.

Pointing at a cell shows its column, its row and its sprite. A click selects a cell and a drag selects an area; the arrow keys, Shift and Escape work as on Sprites. When the map shows rows 0 to 31, a band under row 31 says how to show rows 32 to 63.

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

Sprites 128 to 255 and map rows 32 to 63 are the same memory, and a cart may use it for either. The cart does not record which, and PICO-8 Toolbox does not guess it from the data. The status item Shared memory sits at the right end of line 1 of the info bar on the Sprites and Map tabs. It opens a menu that sets this for each cart: Not set, Sprites or Map. When line 1 has no room for the title, the call and the whole item, the item takes a short form that shows only the setting, or the use taken from the code with a code icon, and its arrow. Its tooltip gives the whole status.

With PICO-8-LS 0.8.2 or later, while the setting is Not set, PICO-8 Toolbox takes the use from the code of a `.p8` cart. A call counts only when PICO-8-LS finds that it surely reaches PICO-8's own function, and only with a literal number, rounded down, in the argument that says where. A sprite from 128 to 255 in `spr`, `fget` or `fset` shows sprites, and so does the sheet y of `sspr`, its second argument, from 64 to 127. A row from 32 to 63, the second argument of `map`, `mget` or `mset`, shows the map, unless the first argument of `mget` or `mset`, the column, is a literal number off the map, outside 0 to 127 once rounded down. When the code shows one use alone, the view takes it: the status item then reads Shared memory: map (from code), for example, or map with a code icon in the short form, and Not set in the menu says From code: map. PICO-8 Toolbox reads the code again when the view opens, when the cart changes and when a file that the cart includes is saved. While the code has a syntax error, the last use taken stays. Code that shows both uses or neither leaves Not set. So does a `.p8.png` cart, whose code PICO-8-LS does not read, and so does VS Code without PICO-8-LS 0.8.2 or later. A setting chosen in the menu wins over the code.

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

Paste names what it would place and the cart it came from, as in Paste: Song at pattern 0 (coin-cave.p8). The keys act from anywhere in the view, a tab or the info bar included, except while a menu is open. Space is the exception on a focused button or link, which it presses as it does everywhere else, so that the tabs and the chips can still be pressed from the keyboard. The view keeps the keys of the items that apply, so VS Code does not also act on them. While something is selected, it also keeps Alt with an arrow key on the SFX tab, and Alt+← and Alt+→ on the Music tab, doing nothing where no move applies, so that these keys never run VS Code's Go Back or Go Forward from a selection there. Other keys, and those of other grey items, reach VS Code as usual. Escape closes a result, and pressed again clears the selection.

### Copy and paste

To move sound between two carts, open their cart views side by side, for example with Split Editor. Copy takes the selected songs or sound effects as they are at that moment, so that a later change of the source does not change what is pasted. A copy carries what it needs to play as it did:

- the patterns of each copied song, and the sound effects that those patterns name on channels that are on or off, placeholders excepted (see [Sound effect states](#sound-effect-states));
- for a copy of sound effects, the selected ones;
- every sound effect that any of these uses as an instrument, and the instruments of those in turn.

The result of a copy names what it carries, as in Copied the song at pattern 0 on line 1 and 4 patterns and 4 SFX, with instrument SFX 6 on line 2. Copy also writes one line to the system clipboard, such as `PICO-8 Toolbox: song at pattern 0 from coin-cave.p8`. Paste works only while the clipboard still holds that line: after anything else is copied, in VS Code or in another program, there is nothing to paste. The copy itself lives in the VS Code window where it was made: in another window Paste is grey, and Copy to Another Cart… reaches any cart through Browse….

Paste takes songs or sound effects on either tab, with or without a selection, then shows the tab of what it placed, with that selected. Line 1 of its result says what was pasted, with the call of one song or one sound effect, as in Pasted the song `music(16)`. Line 2 lists what it added and the identical sound effects that it used in place of copies, as in added patterns 16–19, SFX 20–23 · shared instrument: SFX 6. Line 3 says same numbers as in the source cart, or lists the numbers that changed, as in renumbered: patterns 0–3 → 16–19 · SFX 8–11 → 20–23.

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

A copy of songs replaces only a song, and a copy of sound effects only sound effects; otherwise line 1 says what to select, as in To replace a song, select it on the Music tab first.

### Arranging inside a cart

In a `.p8`, sound effects and songs can be moved to make room, above all in SFX 0 to 7, or to tidy the cart.

- A drag of the selected sound effects moves them in a row, with the tile held landing on the tile under the pointer, and the sound effects that were there take the places left, in their order. Apart from the selection this swaps the two runs, onto empty sound effects it moves the selection, and where the two overlap the run shifts and the sound effects pushed out fill the other end. Scattered sound effects land on numbers in a row. A drag that starts on a sound effect outside the selection moves that one alone. Alt with an arrow key moves one sound effect, or a run, by one place, or by a row of the grid; scattered sound effects do not move with the keys.
- A drag on any pattern of a song moves the whole song, and the pattern held lands on the pattern under the pointer. The patterns it lands on must be free or its own, and its old patterns become empty. Move Earlier and Move Later swap the selected song with the song before or after it: the two songs and the patterns between them are written again as the later song, the patterns between and the earlier song, at the same total length. A song that ends because the next pattern is empty, or at pattern 63, gets the stop flag on its last pattern where a move or a swap puts it right before a pattern that plays, as a paste does. Patterns move only with their song.
- Clear empties the selected sound effects, as PICO-8 writes an empty one. A sound effect that a pattern, an instrument or a literal in code still uses is cleared only after a dialog lists those uses, as in SFX 9 is still in use. Clear it?
- Delete Song turns the patterns of the song into empty ones. When some sound effects are then used by nothing, a list offers to clear them with the song (Select the SFX to clear with the song). They are picked when PICO-8-LS 0.8.2 or later read all of the code, and unpicked otherwise. Line 3 of the result names each `music` call that no longer plays anything, as in music(8) in main.lua, line 40, no longer plays anything.

A move changes the sound effect numbers in every pattern, on channels on and off but not in placeholders, and the instrument numbers in the notes of every sound effect without the waveform flag. The note bytes of a sound effect with the flag are the samples of a waveform instrument, and stay as they are. A move is refused when an instrument would leave SFX 0 to 7, as in Can't move: SFX 6 is an instrument, when sound effects or patterns would pass 63, and when a song or a `music` call with a literal number would play differently, which also keeps songs from running on into each other. While a drag goes on, the tiles dragged fade, and the tiles they would land on are framed in the accent colour, or in the error colour where they cannot land. The frames during a drag are a first judgement from the cart; after the drop the full playback check and the calls in code decide, and the result says why a move was refused. Escape cancels a drag.

### Numbers in code

With PICO-8-LS 0.8.2 or later, an edit that moves sound effects or songs also changes the numbers in code that play them. It changes the first argument of each call to `sfx` or `music`, in the cart and in the files it includes, where that argument is a literal number and the sound effect or pattern it reaches has moved, whether or not PICO-8-LS is sure that the call reaches PICO-8's own function. The new number is written in decimal. A number reaches a sound effect or a pattern as PICO-8 plays it: rounded down, then for `sfx`, -1 and -2 reach none, -3 and below reach 0, and 64 and above reach 63; for `music`, -1 reaches none, -2 and below reach 0, and 64 and above reach 63. So `sfx(-5)` plays SFX 0, and becomes `sfx(5)` when SFX 0 moves to 5. A paste and a replace change no code, except where the button of a refused paste moves sound effects first.

Before an edit that changes code, a dialog asks first where PICO-8-LS could not read all of the code, as after a syntax error, since the calls it could not read do not change. A second dialog asks where a file to change is also included by other carts. Either can cancel the edit, and then nothing changes. The result links to the places in code that changed, as in 2 places in code, which opens a list of them. Line 3 names what was not checked: calls whose argument is not a literal number, as in Not checked: 1 call without a number, and code that PICO-8-LS could not read. When PICO-8-LS has not read the latest text of a file within a second, the operation is not done.

Without PICO-8-LS 0.8.2 or later, or when it gives no answer, every operation works without changing code, and line 3 says numbers in code not checked, with the link Install PICO-8-LS where VS Code does not have it. No literal is then known, so a paste can take a number that code plays.

### Results

Every operation, a copy and a refusal included, shows its result in place of the three lines of the info bar until the next selection, a click on a tile, Escape or the next operation. The result of a copy also closes once something else is copied. A refusal shows on the tab where it was asked, and any other result on the tab of what was placed or moved, so that a song pasted on the SFX tab shows on Music.

1. ✓ and what was done, with a call to copy where one song or one sound effect was placed or moved, or ⚠ and why nothing was done. Undo stands at the right end, left of Play and More Actions….
2. What else changed, removals first, so that a narrow view still shows them; for a refusal, the numbers involved. Each group of numbers is a link that selects the group.
3. The numbers that changed and what was not checked in code, or the button that makes room.

### Listening

The SFX and Music tabs play the selection through PICO-8. The button Play, at the right end of line 1 of the info bar beside More Actions…, plays it, and so do Space and the first item of the menu. While the view plays, the button shows Stop, and a click on it stops the sound, whatever is selected. Space and the first item of the menu stop the sound when the selection is what plays, or when nothing is selected, and otherwise play the selection, so that Space with another selection plays that one. The first item reads Stop where it would stop when the menu opens, and Play otherwise. An open menu keeps the items it opened with, so its first item still reads Stop after the sound has ended, and then does nothing. A held Space acts once. A click on Play with the mouse leaves the keys with the content, so that the next Space follows the selection.

A sound effect plays as `sfx(n)` plays it. Several sound effects play one after another in ascending order, and the empty ones among them are left out. A song plays from its first pattern, as its call `music(n)` does, and several songs play one after another in ascending order, each once the one before has ended. A pattern plays as `music(n)` with its number does, so that playback goes on from it to the patterns after it as PICO-8 plays them. A sound effect or a song that loops plays until it is stopped, and what follows it in the selection is then not reached.

Play plays the cart as the view shows it, with the unsaved changes of a `.p8`, and plays a `.p8.png` as well. When the sound effects or the music of the cart change, as after a paste, an Undo or an edit of the text, or when the cart can no longer be read, the sound stops. A change of the code alone leaves it playing.

Play is grey where the selection has nothing to play, with the reason as its tooltip: Nothing to play: SFX n is empty, Nothing to play: the selected SFX are empty, or Nothing to play: all four channels of pattern n are off. The first item of the menu is then grey too, and Space plays nothing. With nothing selected, Play is grey as well.

While a sound plays, the SFX tab marks the tile of each sound effect that a channel plays, and the Music tab the tile of the pattern that plays: the tile has a frame in the accent colour inside its border, and its number stands on that colour. Where a tile of the SFX tab shows its graph, a line marks the note that plays. A sound effect that plays only as an instrument is not marked. The marks and the button change the size or the place of nothing in the view.

The first play starts PICO-8, which takes about six seconds. Meanwhile Play shows a turning icon with the tooltip Starting PICO-8…, a click on it cancels the play, and a play asked for meanwhile takes its place. Later plays start at once. PICO-8 keeps running until the last cart view closes, until ten minutes have passed with nothing playing, or until the window of VS Code closes. The ten minutes count from the end of the last sound, so a song left looping is never cut off. When PICO-8 cannot be started, does not start within 30 seconds, closes before it plays, cannot be given the sound to play, does not answer a play within 5 seconds, or is closed because its window opened on the desktop, an error message says why. When it ends for any other reason, the sound stops. In either case the next play starts PICO-8 again.

PICO-8 runs with a home folder of its own, so it plays with its default settings and volume, and leaves the PICO-8 folder of the user and its settings as they are. PICO-8 Toolbox makes the home folder inside a folder whose name begins with `pico-8-toolbox-player-`. That folder is in the temporary folder, or on Windows, where the path of the temporary folder has characters outside ASCII, in the temporary folder of Windows, `%SystemRoot%\Temp`. PICO-8 Toolbox removes it once PICO-8 has ended; where the extension host is ended by force, or a file in it cannot be deleted, it stays there.

On Windows, PICO-8 runs on a desktop of its own that Windows never shows, so no window opens and the focus stays in VS Code. Windows PowerShell starts it there. Where PICO-8 cannot be started there, for example where a policy does not let PowerShell run, PICO-8 Toolbox starts PICO-8 directly, as it does on macOS and Linux, with the arguments for a small window of its own, and writes the reason to the PICO-8 Toolbox channel of the Output panel. Starting PICO-8 directly is untested on every platform.

One cart view plays at a time. A play in another view stops the sound of the first, whose button shows Play again. A view that is hidden plays on, and a view that closes stops what it plays.

On Windows, PICO-8 reads each character outside ASCII in its arguments as `?`, so its home folder cannot be in a temporary folder whose path has such characters, as under a user name written in them. PICO-8 Toolbox then makes the folder in `%SystemRoot%\Temp`. Where that path has such characters too, or no folder can be made there, Play shows a message that asks for the environment variables TEMP and TMP to be set to a folder whose path has only ASCII characters, and does not start PICO-8.

### Writing and Undo

Each operation makes one edit of the open document of the cart and of the code files it changes, which are then unsaved, as after typing. In the cart the edit replaces only the rows of `__sfx__` and `__music__` that change, and leaves every other line as it was. A row that the cart leaves out is written with the values that PICO-8 reads for it, and a missing section goes where PICO-8 puts it.

Undo reverts the whole edit, in every file it changed. It turns grey once any of those documents has changed since. VS Code's own Undo (Ctrl+Z) works as well.

PICO-8 keeps the cart it loaded in memory, and saving there writes the whole file. After the first edit in a VS Code window, a notification therefore says If this cart is open in PICO-8, load it there again. Saving it from PICO-8 would overwrite this change. Its button Don't Show Again hides it in every window from then on.

In a cart of version 10 or older, or without a version, PICO-8 takes the slide off every silent note unless some note uses an instrument or some sound effect has its byte 66 or 67 at 0x40 or above. An edit that adds the first such note or byte also rewrites the rows whose text still holds those slides, so that PICO-8 reads the cart as the view shows it. An edit after which PICO-8 would take a slide off a silent note is refused, since no text of the rows can keep that slide: a paste of such a note into a cart where PICO-8 removes them, or an edit that removes the last such note or byte. Line 1 then says Can't change the cart: PICO-8 would then take the slides off the silent notes of this old cart.

### Not in this version

- Dragging between two cart views. Copy and paste take its place.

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
