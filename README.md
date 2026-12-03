# PICO-8 Toolbox

English | [简体中文](README.zh-CN.md)

PICO-8 Toolbox is a Visual Studio Code extension for PICO-8 carts and the companion of [PICO-8 Lua Language Server](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls) (PICO-8-LS). It shows the sprites, map, sound effects, music and label of a cart, and gives a call for the selected item to copy into code, such as `spr(3, x, y)` or `music(8)`. Where the first argument of a call to `spr`, `sfx` or `music` is a literal number, it previews the sprite, sound effect, song or pattern that the number names. It reads `.p8` and `.p8.png` files itself, so viewing a cart does not need PICO-8. It calls PICO-8 to run, export and convert carts.

Version 0.1.0 does not edit carts. The files of an export or a conversion are made by PICO-8, and open documents are saved before a run or an export only when the user agrees.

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
- The info bar at the bottom describes the selection in three lines (see [Info bar](#info-bar)).

The header and the info bar keep one height on every tab, for every selection and at every width. Switching tabs or selecting an item therefore leaves the size of the content unchanged, and the height of the content depends on the height of the view alone. Each tab works in a view of 360 × 400 pixels, so a cart view can sit beside code or beside a second cart. The view keeps its tab, selections, filters, zoom and scroll position while it is hidden.

### Info bar

The info bar has three lines of fixed height:

1. The title of the selection and its call to copy. On the Sprites and Map tabs, the status item Shared memory stands at the right end of this line.
2. The properties of the item itself.
3. Its relations to other items, and the actions that apply to it.

Facts on one line are separated by middle dots. No line wraps: a line too long for the view ends in an ellipsis, and pointing at it shows the whole line as a tooltip. With nothing selected, line 1 says No selection in a muted colour, and lines 2 and 3 are empty. While a tab shows a notice, all three lines are empty.

| Selection | Line 1 | Line 2 | Line 3 |
| --- | --- | --- | --- |
| A sprite | Sprite n, `spr(n, x, y)` | Its position on the sheet and its flags | The number of map cells that use it |
| A block of sprites | Sprites n to m, `spr(n, x, y, w, h)` | Its position, its size in pixels and its size in sprites | Nothing |
| A map cell | Cell x, y, `mget(x, y)` | Its sprite and the sprite's flags | The number of cells that use the sprite and, if there are several, Highlight them |
| An area of cells | Cells x, y to x, y, `map(cx, cy, x, y, w, h)` | Its size in cells | Nothing |
| A sound effect | SFX n, `sfx(n)` | Its state, its speed, its loop or length, and whether it is a waveform instrument | Its instruments, the patterns and channels that play it, the sound effects that use it as an instrument, and the patterns that hold it on a channel that is off |
| A song | Song at pattern n, `music(n)` | Its patterns and where playback goes after them, its channels, and each channel that is off in some of its patterns, with those patterns | Its instruments and its sound effects |
| A pattern | Pattern n, `music(n)` | Its song and its flags | Its sound effects, and the sound effects on its channels that are off, with those channels |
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

A tile shows its number at the top left and a dot in the colour of its state at the top right (see [Sound effect states](#sound-effect-states)). Both keep their place at every size. Under them is a graph of the pitch and the volume of each note, where the tile has room for the whole graph; otherwise the tile shows none. A waveform instrument shows a wave in place of the graph, with its name beside or under the wave where the name fits. An empty sound effect shows only its number, on a dashed border.

The tools are chips for All and the four states, each with its count. The chip of a state dims the tiles of the other states, which keep their places; pressing it again, or pressing All, shows every tile. A click selects a sound effect. The arrow keys move the selection through the grid: left and right in reading order, up and down by a row.

### Music

The Music tab shows the 64 patterns as tiles, in the grid that the SFX tab has at the same size. The tile of a pattern in a song has a band in the colour of the song along its top edge. The number is at the top left, and icons for the loop start, loop end and stop flags are at the top right. A pattern with both a loop start and a loop end shows one loop icon. The icons get smaller in narrow tiles and are left out where two of them do not fit beside the number.

Under the number, where they fit whole, are the sound effects of the four channels in boxes, with a dashed box for a channel that is off. The boxes take one row of four, or two rows of two where one row does not fit. A pattern that PICO-8 gives an untouched slot (no flags, and every channel off with sound effects 1 to 4) is empty: its tile has a dashed border and only its number.

The tools are a chip for each song, named by the range of its patterns, with a loop or a stop icon (see [Songs](#songs)). The chips take one row. When they do not all fit, a last chip, +N, lists the other songs in a menu. A chip selects its song and outlines its patterns. A click on a tile selects a pattern, and the arrow keys move the selection through the grid.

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

1. **In music**: a pattern that is not empty (see [Music](#music)) names it, on a channel that is on or off.
2. **Instrument**: a note of a sound effect names it as its instrument.
3. **Empty**: it has no notes and its settings are the defaults.
4. **Not in music**: every other sound effect. No pattern or instrument uses it, so only code can play it.

### Songs

PICO-8 has no song numbers: `music(n)` starts playback at pattern n. The Music tab finds the songs by following the patterns as PICO-8 0.2.7 plays them. Playback moves on to the next pattern. A loop end goes back to the nearest pattern at or before it with a loop start, or to pattern 0 if there is none. Playback stops at a stop flag, at a pattern with every channel off, and after pattern 63. A stop flag wins over a loop end on the same pattern. A song starts at a pattern that has a channel on and is either pattern 0 or the pattern after one where playback stops or goes back. It spans the patterns that playback reaches from there. Songs that overlap are joined into one, which then starts at more than one pattern. A song is named by its first pattern, as in Song at pattern 8.

### Lines that cannot be read

PICO-8 does not report a data line that lacks the form it writes. It reads an unknown character as 0, fills a row only in part from a short line and cuts a long line. PICO-8 Toolbox does not show content guessed in this way. A data line may have the wrong length, a character that PICO-8 does not write there, or no row left in its section. The tabs of that section then show a notice in place of their content. The notice says what is wrong with the line and names it. For a `.p8`, its button Go to line shows the line in the text editor. `__gfx__`, `__gff__` and `__map__` belong to the Sprites and Map tabs, `__sfx__` and `__music__` to the SFX and Music tabs, and `__label__` to the Label tab. The other tabs are shown as usual. A blank line is read as PICO-8 reads it: its row keeps the default.

## Previews in code

Pointing at the number in a call such as `spr(1, x, y)`, `sfx(8)` or `music(0)` shows a preview of the item it names. The preview gives the title and the facts of the item's info bar in the cart view: the properties of line 2, then the relations of line 3. The preview of a sprite adds the sprite enlarged, and that of a sound effect adds the graph of its notes, which a waveform instrument does not have. For `music`, a number at which a song starts gives the song, and any other number gives the pattern.

The number must be the first argument and a literal: decimal, or hexadecimal or binary with `0x` or `0b`. A number above 255 for `spr`, or above 63 for `sfx` and `music`, gets no preview. Each preview has a Show in Cart View link, which opens the cart view and selects the item. While the shared memory is Not set and the cart view takes the map from the code, the link of a sprite from 128 to 255 opens the Sprites tab without selecting it. While the shared memory is set to Map, a sprite from 128 to 255 gets a note in place of the preview. So does a call into a section that cannot be read. Neither note has a link. Previews read the current text of the cart, unsaved changes included.

Previews work in `.p8` files and in `.lua` files. A `.lua` file has no data of its own, so its previews come from a cart that includes it with an `#include` line. With PICO-8-LS 0.8.2 or later, the carts of a `.lua` file are the `.p8` files that PICO-8-LS finds to include it, directly or through another included file, then the `.p8` files of the `.lua` file's folder that include it and that PICO-8-LS does not name. PICO-8-LS reads the `.p8` files of the workspace folders, except those that `files.exclude` hides and those in a folder inside a workspace folder whose name starts with a dot, and the `.p8` files open in VS Code. For a `.lua` file outside every workspace folder, the `.p8` files of its folder that include it come first, then the other carts that PICO-8-LS names. Without PICO-8-LS, or when it does not answer, the carts are the `.p8` files of its folder that include it. Each group of carts is in path order. PICO-8-LS answers once it has read the workspace, which can take a few seconds in a large workspace after VS Code starts. A command that waits for it for more than half a second, such as Open Cart View on a `.lua` file, shows a notification until the answer comes. When several carts include the file, the preview uses the one viewed most recently in the cart view during the session, or else the first. The preview names the cart it uses. A cart in the folder of the `.lua` file is named by its file name. A cart in another folder of the workspace is named with its folder there, as `game/main.p8`, and a cart at the root of a workspace folder with the name of that folder, as `ws/main.p8`. A cart outside the workspace is named by its full path. The list of Open Cart View shows the same folder beside the cart's name.

Previews do not need PICO-8-LS. PICO-8 Toolbox starts in a workspace that holds a `.p8` file, when a cart view opens, or when one of its commands runs. With PICO-8-LS, opening a `.p8` file or a PICO-8 Lua file also starts it. The previews work from then on.

## PICO-8

### Finding PICO-8

Running, exporting and converting use PICO-8. PICO-8 Toolbox starts the program named by the setting `pico-8-toolbox.pico8Path`, which must be an absolute path. When the setting names no file, PICO-8 Toolbox reports this and does not look elsewhere. On macOS, the setting may name `PICO-8.app`, and PICO-8 Toolbox then starts the program inside it. When the setting is empty, PICO-8 Toolbox looks in the usual places:

| Platform | Usual places |
| --- | --- |
| Windows | `C:/Program Files/pico-8/pico8.exe`, `C:/Program Files (x86)/pico-8/pico8.exe` |
| macOS | `/Applications/PICO-8.app/Contents/MacOS/pico8` |
| Linux | `~/pico-8/pico8` |

When PICO-8 is not found, or the setting is not an absolute path to a file, the message offers Select PICO-8…. It opens a file dialog and writes the chosen file to the setting in the user settings. The command PICO-8: Select PICO-8… does the same at any time.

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
