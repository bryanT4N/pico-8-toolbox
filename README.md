# PICO-8 Toolbox

English | [简体中文](README.zh-CN.md)

PICO-8 Toolbox is a Visual Studio Code extension for PICO-8 carts and the companion of [PICO-8 Lua Language Server](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls) (PICO-8-LS), which the marketplace installs together with it. It shows the sprites, map, sound effects, music, label and palette of a cart, and gives a call for the selected item to copy into code, such as `spr(3, x, y)` or `music(8)`. Where the first argument of a call to `spr`, `sfx` or `music` is a literal number, it previews the sprite, sound effect, song or pattern that the number names. It reads `.p8` and `.p8.png` files itself, so viewing a cart does not need PICO-8. It calls PICO-8 to play sounds and to run, export and convert carts.

Version 0.1.0 edits the sound effects, the music, the sprites with their flags, and the map of a `.p8` cart. Its sound tools copy songs and sound effects between carts, replace them and arrange them inside a cart (see [Sound tools](#sound-tools)). Its sprite and map tools copy sprites and map regions between carts, replace them and clear them, and move sprites inside a cart (see [Sprite and map tools](#sprite-and-map-tools)). With PICO-8-LS 0.8.2 or later, an edit that moves sound effects, songs or sprites also changes the literal numbers of the calls in code that use them. The cart view draws the sprites and the map in the cart's palette and lets other colours and other transparent colours be tried without a change of the code; with PICO-8-LS 0.8.4 or later, that palette and its transparent colours are read from the code's `pal` and `palt` calls, and a tried palette can be written back into the code (see [Palette](#palette)). Sprites can also be brought in from a PNG, GIF or BMP image, mapped to the cart's palette (see [Import from an image](#import-from-an-image)). The Text tab gives a `.p8` cart Chinese, or any other text outside PICO-8's character set, drawn from pixel fonts that are added once (see [Text](#text)). The files of an export or a conversion are made by PICO-8, and open documents are saved before a run or an export only when the user agrees.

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

- The header has two rows at every width. The first holds the tabs Sprites, Map, SFX, Music and Label, and for a `.p8` also Text (see [Text](#text)), and the second the tools of the shown tab, from the left. Sprites counts the sprites that have a flag or a pixel other than colour 0, SFX the sound effects that are not empty, and Music the songs.
- Each row of the header is a single line. When the tools do not fit their row, they get smaller in this order:
  1. The state chips of SFX show only their dot and count.
  2. The label Flags goes.
  3. Fit shows an icon in place of its name.
  4. The song chips of Music that do not fit go into a menu (see [Music](#music)).
  5. The gaps between groups of tools narrow, their separators go and the flag buttons get narrower.

  The state chips and Fit keep their names as tooltips, and the flag buttons keep their own, Flag 0 to Flag 7. When the tabs do not fit their row, they leave out their icons, then take less padding, and in the narrowest views keep their counts only in their tooltips. Once they have left out their icons, the list of tabs spans its row and the tabs share the room that is left over.
- When the shown tab has nothing for its tools to act on, as with a notice, the row of tools stays empty and keeps its height.
- Under the header, the content of the shown tab starts at the top of the content area. The sprite sheet, the label and the grids of SFX and Music are centred across the area, and the map fills it. A notice stands in the middle of the area. Pixel art is drawn without blur at any display scale. No part of the view shows a scrollbar.
- On the Sprites tab, two panels stand under the sprite sheet: Palette (see [Palette](#palette)) and Import from Image (see [Import from an image](#import-from-an-image)). Each header row is one line that always shows, and a click on it expands its panel or collapses it. The sheet takes the room that the panels leave. Where that room does not hold the sheet at its smallest zoom, as in a view of 360 × 400 pixels with Palette expanded or with an image shown, one row takes the place of the sheet and reads Sprite sheet: no room to show it, and the tools of the tab are hidden until the sheet shows again. Where the view is too low for the bodies of both panels, the body of the panel expanded last shows, and the other panel shows its header row alone; both show again in a higher view.
- The info bar at the bottom describes the selection in three lines (see [Info bar](#info-bar)). On the Sprites, Map, SFX, Music and Text tabs it also shows the result of each operation of the tools (see [Results](#results)).

The header and the info bar keep one height on every tab, for every selection and result and at every width. Switching tabs or selecting an item therefore leaves the size of the content unchanged, and the height of the content depends on the height of the view alone. Each tab works in a view of 360 × 400 pixels, so a cart view can sit beside code or beside a second cart. The view keeps its tab, selections, filters, zoom and scroll position while it is hidden.

A selection has the same ring on every tab: a white band between two black edges, which lies outside what is selected, so that it reads in every theme and covers none of the selection. The pointer says what a press would do: a crosshair on the sprite sheet, the map and the picture of an image, where a drag selects; an open hand over what a drag would move, a closed hand during the drag and a no-entry sign where the content cannot land; an arrow where a press selects one item or does nothing, as over a tile, a colour of the current palette or a dimmed row; an arrow with a plus over a colour of Standard Colours, Hidden Colours or a preset, whose click puts it into the selected colour of the current palette; and the pointing hand only over buttons and links.

### Info bar

The info bar has three lines of fixed height:

1. The title of the selection and its call to copy. The right end holds the same buttons on the Sprites, Map, SFX, Music and Text tabs: Undo, while a result can be undone; Play, on the SFX and Music tabs, which plays the selection (see [Listening](#listening)); and More Actions… (⋯), which opens the menu of the tab. On the Sprites and Map tabs, More Actions… shows unless the tab shows a notice, and on the Text tab while a font is selected. On the SFX and Music tabs, Play and More Actions… show while something is selected, while a result shows, while the view plays, or while there is something to paste into a `.p8`.
2. The properties of the item itself.
3. Its relations to other items, and the actions that apply to it.

Facts on one line are separated by middle dots. No line wraps: a line too long for the view ends in an ellipsis, and pointing at it shows the whole line as a tooltip. With nothing selected, line 1 says No selection in a muted colour, and lines 2 and 3 are empty; the Text tab then shows the generated file instead (see the table). While a tab shows a notice, all three lines are empty. The result of an operation takes the place of the three lines for a while (see [Results](#results)).

| Selection | Line 1 | Line 2 | Line 3 |
| --- | --- | --- | --- |
| A sprite | Sprite n, `spr(n, x, y)` | Its position on the sheet and its flags | On the map, or not on the map |
| A block of sprites | Sprites n to m, `spr(n, x, y, w, h)` | Its position, its size in pixels and its size in sprites | On the map, where a map cell uses any of its sprites, or not on the map |
| A colour of the current palette | Colour n, or Colour n shown as colour m, with the RGB value of the colour shown | Whether the sprite sheet uses it, and whether it is transparent when drawn | Where the code sets it, and where the code makes it transparent or opaque |
| A selection in the picture of an image | The file, the size in sprites and the pixel where it starts, as in tiles-x4.png: 2 × 2 sprites from pixel 16, 0 | That all its pixels are transparent, or, where some are, the colour that they become | Nothing |
| A map cell | Cell x, y, `mget(x, y)` | Its sprite and the sprite's flags | Other cells use it as well, with Highlight them, or only this cell uses it |
| An area of cells | Cells x, y to x, y, `map(cx, cy, x, y, w, h)` | Its size in cells | The sprites that its cells use, as in uses 13 sprites: 1, 3, 16–18, 25–26, 32–35, 48–49, or all cells are empty |
| A sound effect | SFX n, `sfx(n)` | Its state, its speed, its loop or length, and, where its waveform flag is set, waveform instrument for SFX 0 to 7 or waveform flag for the others | Its instruments, the patterns and channels that play it, the sound effects that use it as an instrument, and the patterns that hold it on a channel that is off |
| Several sound effects | SFX n–m for a run, or the number of sound effects, as in 3 SFX | How many are in each state | Their instruments, the patterns that hold any of them, and the sound effects that use any of them as an instrument |
| A song | Song at pattern n, `music(n)` | Its patterns and where playback goes after them, its channels, and each channel that is off in some of its patterns, with those patterns | Its instruments and its sound effects |
| Several songs | The number of songs, as in 2 songs | Their patterns | Their instruments and their sound effects |
| A pattern | Pattern n, `music(n)` | Its song and its flags | Its sound effects, and the sound effects that its channels that are off hold muted, with those channels |
| The Label tab | Label 128 × 128, or Cart image 160 × 205 for a `.p8.png` | Nothing | Nothing |
| A font | The name of its file | Its bytes of the glyph data, and only the characters written after its code where it is set so; or that its file cannot be found | The characters of the code that it lacks, as in not in the font: 鲸, 鱼 |
| The Text tab with no font selected | The generated file | The bytes of the glyph data and the tokens of the code, as in Glyph data 1,092 bytes · 695 tokens, or how far the cart is over each of its limits, as in 103 tokens over PICO-8's limit | The line of the cart that includes the file, as a link |

Some items differ from the table:

- Sprite 0: line 2 gives only its position, and its flags if it has any. Line 3 says that `map()` leaves its cells empty.
- An empty sprite other than sprite 0, one with no flags and only pixels of colour 0: line 2 says empty in place of its flags. Line 3 says on the map where a map cell uses it, and nothing otherwise.
- A sprite that is not empty and that no map cell uses: line 3 says not on the map.
- A cell of sprite 0: line 2 says sprite 0, drawn as empty, and line 3 is empty.
- An empty pattern: it has no call, and its line 2 says empty.
- The Label tab of a `.p8` without a label: line 1 says No label in a muted colour.
- The Text tab of a cart without a font: line 1 says No font in a muted colour.

On the Sprites tab the info bar describes the selection made last: the selected sprites, the selected colour of the current palette (see [Palette](#palette)), or the image (see [Import from an image](#import-from-an-image)). Each selection keeps its ring. Where the bar shows the selected sprites or colour, Escape clears that selection, and the bar then shows another. Where it shows the image, Escape clears the image's selection, if there is one, and the bar goes back to the selected sprites, else the colour. For a colour:

- Line 1 names its number and the colour that it shows, as in Colour 11 shown as colour 139 (#00b543), or Colour 8 (#ff004d) for a number that shows its own colour.
- Line 2 says used on the sprite sheet or not used on the sprite sheet. It looks at sprites 0 to 127 and at the parts of the shared memory that the cart uses as sprites. Colour 0 has no such sentence, since every empty pixel is colour 0. Where the colour is transparent now, the line adds transparent when drawn, which for colour 0 stands alone.
- Line 3 is a link to the place where the code sets the colour, as in set in garden.p8, line 6. Where the colour tried differs from the one that the code sets, it reads the code sets colour 139 in garden.p8, line 6. Where the code was read and no call sets the colour, it reads no pal call sets this colour, and where the code was not read or its palette cannot be read it says nothing of the palette. Where a `palt` call of the code makes the colour transparent or opaque, a link names that call, as in made transparent in garden.p8, line 7, or made opaque in garden.p8, line 7.

A list of numbers is written once, in order and without repeats. Each run of consecutive numbers is written as a range, as in SFX 4, 11–14, 16–19. In a list of sprites whose numbers are links, a run is split where a row of the sheet ends, as in sprites 14–15, 16–17, so that each part is a block that a click can select. On line 3 the instruments come first: they are at most SFX 0 to 7, so a cut line loses only the end of a longer list.

A fact in the colour of a link opens what it names. On line 3, each number or range of sound effects or patterns is a link to its first item. Channel numbers are plain text, and so is line 2 of a song. On line 2, the sprite of a map cell opens that sprite, except a sprite in a part of the shared memory that the cart does not use as sprites (see [Shared memory](#shared-memory)). The song of a pattern opens that song. On the map, for a sprite or a block of sprites, opens the map with the cells that use them highlighted. Each number or range of the sprites that an area of cells uses opens the Sprites tab with those sprites selected, again except sprites in such a part. For a map cell, Highlight them marks every cell that uses the same sprite, and Clear highlight removes the marks; a cell whose sprite lies in such a part has neither. A click on the call copies it to the clipboard.

### Results

Every operation of the [sound tools](#sound-tools) and of the [sprite and map tools](#sprite-and-map-tools), a copy and a refusal included, shows its result in place of the three lines of the info bar until the next selection, a click on a tile, a sprite, a cell or the picture of an image, a new image, Escape or the next operation. The result of a copy also closes once something else is copied. A refusal shows on the tab where it was asked, and any other result on the tab of what was placed, moved or changed, so that a song pasted on the SFX tab shows on Music. Write to Code, Copy pal Call and Copy palt Call of the Palette panel, and a save, a replace or a clear of a palette preset, show their results in the same way (see [Palette](#palette)). So do an added and a removed font of the Text tab, and a font file that Add Font… refuses (see [Text](#text)).

1. ✓ and what was done, or ⚠ and why nothing was done. What was done comes with a call to copy where one song or one sound effect was placed or moved, and where a group of sprites or a map region was placed as a whole. Undo stands at the right end, left of the other buttons.
2. What else changed, removals first, so that a narrow view still shows them; for a refusal, the numbers involved. The numbers in the colour of a link select what they name.
3. The numbers that changed, what a change of sprites affects, what a move of sprites left as it was while the map does not follow, the calls whose rectangle a move did not move as a whole, and what was not checked in code; for a refusal, a button where the operation can go on in another way.

### Sprites

The Sprites tab shows the sprite sheet in the cart's current palette (see [Palette](#palette)), with the column numbers 0 to F above it and the number of the first sprite of each row at its left. Its tools are:

- Flags: one toggle for each flag from 0 to 7, in the flag colours. A pressed flag dims the sprites that lack it, and pressing it again clears the filter. The Map tab shares the filter.
- Grid: lines between the sprites.
- Zoom: Zoom out, the zoom as a percentage, Zoom in, and Fit. Fit shows the whole sheet at the largest whole zoom that fits the room above the Palette panel. Past Fit, the sheet scrolls with the wheel or the trackpad.

Pointing at a sprite shows its number. A click selects a sprite, and a drag selects a block. In a `.p8`, a drag that starts inside the selection moves the selected sprites instead (see [Moving sprites](#moving-sprites)). Shift with a click selects the block from where the selection started to the sprite clicked. The dimmed parts of the sheet (see [Shared memory](#shared-memory)) divide its rows into runs, and a selection stays inside the run where it started. Ctrl+A (⌘A on macOS), or Select All in the menu of the tab, selects the run that holds the selection, or the first run from the top where nothing is selected. The arrow keys move the selection, Shift with an arrow key resizes it, and Escape clears it, or first the selected colour of the palette while the info bar shows that colour (see [Info bar](#info-bar)). A dashed line marks where sprites 128 to 255 begin, the part of the sheet that shares memory with the map (see [Shared memory](#shared-memory)).

### Map

The Map tab draws the map with its sprites, in the cart's current palette (see [Palette](#palette)), between rulers that number the columns and the rows. Cells of sprite 0 show what colour 0 shows, black in the standard palette, since `map()` does not draw sprite 0, and the chequered ground while Show Transparency is pressed (see [Palette](#palette)). The tools are those of Sprites. The flag filter dims the cells whose sprite lacks the flag. Fit picks the largest zoom step that shows the whole map, or the smallest step where none does. The view moves over the map in these ways:

- The wheel and the trackpad scroll the map. Ctrl with the wheel zooms one step around the pointer.
- A drag with the middle button, or with the left button while Space is held, pans the map.
- The minimap at the bottom right shows the whole map and frames the part in view. A click or a drag on the minimap moves the view there.

Pointing at a cell shows its column, its row and its sprite. A click selects a cell and a drag selects an area; Shift with a click, the arrow keys, Shift with an arrow key, Escape and Select All work as on Sprites. The map always shows its 64 rows. The rows that the cart does not use as map are dimmed (see [Shared memory](#shared-memory)), and they divide the map into runs of rows as the dimmed parts divide the sheet.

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

Sprites 128 to 255 and map rows 32 to 63 are the same memory. PICO-8 keeps no record of what a cart uses it for, and a cart may use one stretch of it for sprites and another for the map. PICO-8 Toolbox takes this memory in eight parts, one for each row of the sprite sheet in it. A row of 16 sprites is 4 rows of the map: the first part is sprites 128 to 143, which are map rows 32 to 35, and the last is sprites 240 to 255, which are map rows 60 to 63. For each cart, every part has one of three uses: sprites, map, or other data, which marks a part that the cart uses in a way of its own.

A cart whose parts were never set is treated as using all eight for sprites. PICO-8 Toolbox guesses nothing from a cart's code or its map, and asks nothing. A cart that uses some of this memory as map therefore sets that first. Until then the tools take all of it as sprites: the Map tab shows those rows dimmed, and its operations neither count nor change them, while an operation of the Sprites tab can write there, as a paste that finds its free sprites among 128 to 255.

A part shows as usual only on the tab it belongs to: on the Sprites tab where it is used as sprites, and on the Map tab where it is used as map. On the other tab it is dimmed and hatched, and a part used for other data is dimmed on both. On a tab where a part is dimmed:

- It cannot be selected: a click there does nothing, and pointing at it shows nothing.
- It is not counted. The Sprites tab counts only sprites 0 to 127 and those of the parts used as sprites, and the map cells that use a sprite are those of rows 0 to 31 and of the parts used as map.
- Nothing is pasted, replaced, cleared or moved there on that tab. An operation that would reach it is refused, and line 1 names the part, as in Can't paste: this cart uses sprites 128–143 as map rows.

The dimmed parts divide the rows of the sheet and of the map into runs, and a selection stays inside one run (see [Sprites](#sprites) and [Map](#map)). Neither tab changes its size with the uses: the sheet always shows its 16 rows of sprites, and the map its 64 rows.

The menu of the Sprites and Map tabs sets the use. Its item under the separator names the use of the parts that it would set, as in Shared Memory: Sprites, or reads Shared Memory: Set by Row where those parts differ. It opens the options Sprites, Map and Other Data under a title that names what they act on, as in Sprites 128–191 and map rows 32–47 share the same memory. Select how this cart uses it. The options act on:

- the parts that the selection of the tab touches, each as a whole;
- after a right-click on a dimmed row, which clears the selection, the part under it and the parts next to it that have the same use;
- all eight parts, where nothing is selected or the selection lies outside the shared memory.

The uses are kept for each cart in VS Code's global storage, not in the cart, so setting them changes no file, and a `.p8.png` and a cart opened without a folder have them too. The previews in code follow them (see [Previews in code](#previews-in-code)).

### Palette

A cart file holds no palette. Which of PICO-8's 32 colours each of the 16 colour numbers shows is the display palette, a state of the running cart that its code sets with `pal`, usually once in `_init`, as in `pal({[0]=0,129,2,131,4,5,6,7,8,9,10,139,12,13,14,15},1)`. A number shows one of the standard colours, 0 to 15, or one of the hidden colours, 128 to 143.

Nor does a cart file hold its transparent colours. `spr`, `sspr` and `map` leave out the pixels of the colours that are transparent, by default colour 0 alone, and the code changes them with `palt`, as in `palt(14, true)`. A pixel is transparent by the number that the sprite holds, so the display palette does not change which pixels are left out.

The cart view has one current palette for each cart: the palette tried in the view, or else the palette that the code sets, or else the standard palette. In the same way it has one set of current transparent colours for each cart: those tried in the view, or else those that the code sets, or else colour 0 alone. The sprite sheet, the map with its minimap, and the sprite of a preview in code (see [Previews in code](#previews-in-code)) are drawn in the current palette. While Show Transparency is not pressed (see below), an empty map cell shows what colour 0 shows, as a pixel of colour 0 does. The label keeps its own colours, since it is the picture of a screen as it was saved, and the graphs of the sound effects keep theirs. The view shows one palette and one set of transparent colours for the whole cart and does not follow a cart that changes them while it runs.

With PICO-8-LS 0.8.4 or later, the palette is read from the `pal` calls in the cart and in the files it includes:

- A call sets the display palette where its argument p is the literal 1: the third argument of `pal(c0, c1, p)`, which sets one colour, and the second of `pal({…}, p)` and `pal(split"…", p)`, which set colours from a table. A p that rounds down to 1 counts, as 1.5 does. With another p, or with none, a call sets no display palette.
- In a table, the items at positions 1 to 15 set colours 1 to 15, and colour 0 is set by the sixteenth item or by the key `[0]`. The number of a colour is rounded down and only its low 4 bits count, and a value is rounded down and only its low 8 bits count. An item of a `split` string is read as `tonum` reads it: an item that is no number is 0, and an empty item at the end is an item too.
- A call may set the display palette, with no way to tell from its text, where its argument p is not a literal; where its first argument is not a literal, as in `pal(t, 1)`, so that the form of the call is unknown, and its second or third argument is a literal 1 or no literal; where p, or an argument before it, may come from a last argument that passes more values, as a function call or `...` does; and where the code assigns to the name `pal` or defines it again, so that the call is uncertain, and its arguments would set the display palette.
- The palette can be read where the code has no call that may set it, every colour and value of the calls that set it is a literal, and no colour is set to different values in different places. A colour that no call sets shows its standard colour. Otherwise the view draws in the standard palette, and the panel says The display palette that the code sets cannot be read.
- Where the code has no call of either kind and sets no transparent colour, the panel says No pal call in the code sets the display palette. The cart may still set one in a way that is not read, as through another name for `pal` or by a write to the memory at 0x5f10.
- `pal()` and `pal(1)`, which reset the display palette, are left out of the reading.

The transparent colours are read from the `palt` calls of the same files:

- `palt(c, t)` sets colour c: transparent where t is a number, 0 included, or `true`, and opaque where t is `false` or `nil`. The number of the colour is rounded down and only its low 4 bits count. Arguments after t change nothing.
- `palt(n)` sets every colour from n, rounded down: bit 15 sets colour 0 and bit 0 sets colour 15, so that `palt(0b1100000000000000)` makes colours 0 and 1 transparent and the others opaque.
- The transparent colours can be read where every argument that a `palt` call needs is a literal, a number or, for t, `true`, `false` or `nil`; where no call is uncertain, as where the code assigns to the name `palt` or defines it again; and where no colour is made transparent in one place and opaque in another. A colour that no call sets keeps its default. Otherwise the view shows the default, and the panel says The transparent colours that the code sets cannot be read.
- `palt()` and `pal()`, which set the transparent colours back to the default, are left out of the reading, since carts call them between draws. A cart that sets other transparent colours for different draws therefore shows them all together, or, where two of them differ for a colour, cannot be read.

The code is read when a cart view opens, and again 300 ms after the last change made in VS Code to the text of the cart or of a file of its code. A file that changes outside VS Code while no editor holds it, as in a checkout, is read the next time a cart view opens or a write to code ends. While a syntax error cuts the code, as in the middle of typing a statement, the view keeps the palette and the transparent colours it read last.

Without PICO-8-LS 0.8.4 or later, the view shows the standard palette and the default transparent colours, or those tried, and the panel says Reading the palette from the code needs PICO-8-LS 0.8.4 or later. The code of a `.p8.png` is not read: its view shows the standard palette and the default transparent colours, or those tried, and its panel says nothing about the code.

The Palette panel is under the sprite sheet on the Sprites tab (see [Layout](#layout)). Its header row shows the 16 colours of the current palette, also while the panel is collapsed, and at its right end the button Show Transparency (see below). Expanded, the panel shows three grids of 8 × 2 colours in number order: Current Palette, and under it Standard Colours and Hidden Colours side by side; right of them lie the four presets (see below). A transparent colour of Current Palette has a chequered triangle in its lower right corner, which the colours of the other grids never have. Pointing at a colour shows its number and its RGB value, as in 139 #00b543, and for a number of the current palette that shows another colour both numbers, as in 11: 139 #00b543. The last line of the panel says in one sentence how the current palette and its transparent colours relate to the code, the first of these that applies:

- Where the palette cannot be read or needs PICO-8-LS, the line says its sentence above.
- Where the transparent colours cannot be read, it says theirs.
- While colours or transparent colours are tried, it says Differs from the code.
- Where the code sets the palette or a transparent colour, it says Set by the code, a link to the first `pal` or `palt` call that does.
- Otherwise it says No pal call in the code sets the display palette.

The code of a `.p8.png` gives the line no sentence. With a colour of the current palette selected, line 3 of the info bar names the file and the line where the code sets it, and where the code makes it transparent or opaque.

A click on a colour of the current palette selects it, and the info bar describes it (see [Info bar](#info-bar)). A click on a standard or a hidden colour then makes the selected number show that colour. The selection stays, so that the next click tries another colour. With nothing selected in the current palette, such a click changes nothing, and line 1 of the info bar says Select a colour of the current palette first. Apply All, beside Standard Colours and beside Hidden Colours, sets the whole current palette to colours 0 to 15 or to colours 128 to 143. A right-click on a colour of the current palette selects it and opens a menu with one item, Make Transparent, or Make Opaque for a colour that is transparent now; the item tries that change. Each grid is one stop of the Tab key; inside a grid the arrow keys move the focus, Enter or Space presses the focused colour, and the menu key opens the menu of a focused colour of the current palette.

Trying changes no code. The tried palette and the tried transparent colours are kept for the cart in VS Code's global storage, and so is whether the panel is expanded: every view of the cart shows them, and they are there again when the cart is opened later. While colours or transparent colours are tried and the code was read, the last line says Differs from the code. Where the code could not be read, the line keeps its sentence. At its right end the line then holds its buttons: Write to Code or Copy pal Call where colours are tried, Copy palt Call where transparent colours are tried, and Revert last:

- Write to Code makes the code set the tried palette, in one edit that Undo reverts (see [Writing and Undo](#writing-and-undo)). Where each changed colour is set in exactly one place of the code by a number of its own, it replaces those numbers there, in decimal, and leaves the rest as it was: the form of the call, its comments and line breaks, and its count of tokens. Such a place is an item of a table, the second argument of `pal(c0, c1, 1)`, or an item of a `split` string that is written on one line, has two items or more and is not split by a digit; an item of a `split` is replaced whole, the blanks around its number with it. Where a changed colour has no such place, or two, Copy pal Call takes its place. Where a file to change is also included by other carts, a dialog asks first (see [Numbers in code](#numbers-in-code)). Line 1 of the result names the first place rewritten, as in Wrote the palette to garden.p8, line 6, and line 2 names each changed colour as a call, as in `pal(11,138,1)`. The button shows only for code that PICO-8-LS read whole, so not while a syntax error cuts the code or an included file is missing.
- Copy pal Call takes the place of Write to Code in every other case, and for a `.p8.png`. It copies a call that sets the current palette, as in `pal({[0]=0,129,2,131,4,5,6,7,8,9,10,138,12,13,14,15},1)`, to paste into the code. Line 1 of its result says Copied the call, and line 2 gives the call.
- Copy palt Call copies the `palt` calls that set the current transparent colours from the default, one for each colour that differs from it, in colour order, as in `palt(0,false) palt(14,true)`, or `palt()` where none differs. Line 1 of its result says Copied the call, and line 2 gives the calls. Transparent colours have no Write to Code; line 3 of the info bar links to the `palt` calls that set them.
- Revert drops the tried palette and the tried transparent colours, and the view shows those that the code sets, or else the standard palette and the default transparent colours.

A tried palette that equals what the view would show without it is dropped: once the code sets it, after Write to Code or after an edit of the text, or when the colours tried lead back to it. After Undo of a write, the view therefore shows the palette that the code sets again, not the one that was tried. Tried transparent colours are dropped in the same way, on their own: once the code sets them, or when the colours made transparent or opaque lead back to them.

Show Transparency, the button at the right end of the header row, shows the current transparent colours as `spr` draws them. It works while the panel is collapsed as well, and a click on it leaves the panel as it was. While it is pressed, the sprite sheet, the map with its minimap, the picture of an image in the cart's palette (see [Import from an image](#import-from-an-image)) and the sprite of a preview in code leave out every pixel of a transparent colour, and a chequered ground of grey squares, as under the picture of an image, shows there. The map also leaves out every cell of sprite 0, as `map()` does. On the sheet and the map the ground starts at their top left, so that it scrolls with them. Not pressed, they show every colour, as PICO-8's editors do. The setting holds for every cart and is off at first.

Four presets keep palettes for every cart. They lie right of the other groups in two rows of two, the first row beside Current Palette and the second beside Standard Colours and Hidden Colours. An empty preset is one button, Save Current Palette, which saves the current palette in it. A saved preset is a grid of 8 × 2 colours under its title, Preset 1 to Preset 4, with the icon buttons Replace with Current Palette and Clear, and Apply All, which sets the current palette to its colours. A click on one of its colours puts that colour into the selected colour of the current palette, as a standard colour does. A preset keeps the 16 colours alone, without the transparent colours. The presets are kept in VS Code's global storage, so that every cart of every workspace has the same four, and no cart holds them. The title of Standard Colours, Hidden Colours or a saved preset is followed by ✓ while the current palette has exactly its colours.

A save, a replace and a clear take place at once. Line 1 of the result says Saved the current palette to Preset 1, Replaced Preset 2 with the current palette or Cleared Preset 3, with Undo at its right end where the preset changed. Undo gives the preset back what it held, in the view of any cart, a `.p8.png` included, until the next edit or preset change of that view, or another change of the same preset in any view.

Where the view is narrow, the body of the panel is cut at its right edge and does not scroll across, so the presets show in part or not at all. The presets follow the other groups in the order of the Tab key, row by row. A preset that lies wholly past the edge leaves that order, and one cut part way keeps its place in it.

### Import from an image

The Import from Image panel, under the Palette panel on the Sprites tab, brings in sprites from pixel art drawn elsewhere, which is often exported enlarged and in colours other than PICO-8's.

Choose Image…, at the right of the panel's header row, opens a file dialog for PNG, GIF and BMP images; of a GIF the first frame is read. The dialog opens in the folder of the image chosen last, from any cart, or else in the cart's folder. A file that is none of these or cannot be read is refused with The image cannot be read, one wider or higher than 4096 pixels with The image is larger than 4096 × 4096 pixels, and a file of more than 16 MB with The image file is larger than 16 MB. The header row names the file. The image is not stored, in the cart or anywhere else: it stays while the cart view is open, and is chosen again after the cart is opened again. Two views of one cart each have their own.

With an image chosen, the panel has four rows over the picture, each with its name at the left. The row Resample has, from the left:

- The scale. Pixel art is often exported enlarged, each of its pixels a block of k × k pixels. The panel finds the largest k from 1 to 16 for which the width and the height are multiples of k and every block from the top left has one colour, shows the scale as 1/k, and takes each block as one pixel. The two buttons beside it step k by one; a scale set by hand takes the middle pixel of each block. A change of the scale clears the selection.
- Snap to the 8-Pixel Grid, pressed at first (see below).
- At the right end, Zoom out, the zoom as a percentage, Zoom in and Fit, as on the Sprites tab. The picture pans and zooms as the map does: the wheel and the trackpad scroll it, a drag with the middle button or with Space held pans it, and Ctrl with the wheel zooms around the pointer. Where the view is too narrow for the row, the percentage goes.

The row Colour Mapping has:

- The method that maps the colours, CIEDE2000 or PICO-8 (see below), whose button opens a menu of the two. The choice holds for every cart.
- Show in the Cart's Palette, pressed at first: the picture shows as an import gives it, in the cart's current palette (see [Palette](#palette)), over a chequered ground where it is transparent; while Show Transparency is pressed, the ground shows instead wherever a pixel takes a transparent colour, as `spr` draws it. Not pressed, it shows its own colours, over the same ground where they are transparent.

The other two rows are strips that show the colours of the whole picture at the current resampling: Image, the colours of its opaque pixels, and under it Mapped, the colour of the current palette that each of them takes, segment under segment. Each colour has a segment of one width. Pointing at a segment shows its colour: on Image its RGB value, as in #1d2b53, and on Mapped its entry and the colour that the entry shows, as on the Palette panel, as in 14 #ff77a8. The segment of a colour whose entry is set by hand (see below) has a white dot in its middle, and its tag says so, as in 14 #ff77a8, set by hand. A segment of Mapped whose entry is transparent has the chequered triangle of Current Palette, so that a black outline mapped to colour 0, transparent by default, shows as transparent. Transparent pixels have no segment.

Where the picture is shown large enough that each of its pixels takes two screen pixels or more, a grid line lies on every eighth pixel. A selection is a rectangle of whole squares of 8 × 8 pixels, up to 16 × 16 squares, inside the picture. With Snap to the 8-Pixel Grid pressed, a click selects the square of the grid under the pointer and a drag selects squares from there, and the arrow keys move the selection by a square. With it not pressed, a click starts the selection at the pixel under the pointer, so that sprites can be taken from any pixel; the arrow keys move it by one pixel, and the grid follows it. In both, Shift with an arrow key adds or takes away a row or a column of squares. The picture takes the arrow keys while it has the focus, which a click on it gives.

The colours are mapped to the current palette pixel by pixel, without dithering. A pixel of an alpha under 128 is transparent and takes the lowest colour that is transparent now (see [Palette](#palette)), colour 0 by default, or colour 0 where no colour is transparent. Any other pixel takes the colour of Image nearest to its own by the sum of the squared differences of red, green and blue, which for a picture of 32 colours or fewer is its own colour. That colour takes the entry of the current palette that is set by hand for it, or else the one that the method of Colour Mapping gives it:

- CIEDE2000, the default: the entry nearest by the colour difference that the eye perceives, which often keeps nearer to the picture where the palette has no colour close to one of it.
- PICO-8: the entry whose colour is nearest by the sum of the squared differences of red, green and blue, as PICO-8's own `import` does, which ignores transparency.

In both methods, of two entries equally near the lower wins, and a colour of the palette always takes its own entry. An opaque pixel can take a transparent colour, as a black outline can take colour 0; Show Transparency shows where. A square of 8 × 8 pixels becomes a sprite where it has an opaque pixel and, after the mapping, a pixel of a colour other than 0. Any other square is an empty sprite of the copy (see [Copying sprites and map regions](#copying-sprites-and-map-regions)): a square of transparent pixels alone, whatever colour they take, and one that takes colour 0 throughout.

A picture of more than 32 colours is first reduced to 32 colours at most, in the way PixelOver makes the palette of an image, and those are then mapped. The reduction is k-means in RGB, each colour weighted by its pixels, started as k-means++ starts it, with random numbers from a fixed seed, so that a picture gives the same colours each time and the entries set by hand keep their colours. Each colour of the result is the mean of the pixels nearest to it, rounded to whole values, and may be no colour of the picture. In a picture of more than 32,768 colours, such as a photograph, the colours whose red, green and blue agree in their top 5 bits are grouped first, and each group takes part as one colour, the mean of its pixels. The method PICO-8 therefore maps a picture of more than 32 colours otherwise than PICO-8's own `import` does, and one of 32 colours or fewer alike.

The colours of the strips lie in the order of a palette that PixelOver makes: the darkest first, by the L* of CIELAB, then each time the colour not yet placed that is nearest in CIELAB to the last one placed. Close colours thus lie side by side, and colours far from all others come last.

To set the entry of a colour by hand, click its segment of Mapped. The segment takes the ring of a selection, and a popup above the strips shows the 16 colours of the current palette, 8 × 2, the transparent ones marked as on Current Palette. While the popup is open, a moving dashed line in the picture goes around the pixels of the segment's colour, the ones that a choice changes. A click on one of the 16 colours sets its entry for the segment's colour and closes the popup. Reset to Automatic, under the colours, takes the entry set by hand away, so that the colour follows the method again, and closes the popup too; it is disabled where no entry is set. Escape, a click elsewhere or a second click on the segment closes the popup and changes nothing. With the keyboard, Mapped is one stop of the Tab key, the arrow keys move between its segments, and Enter or Space opens the popup. There Tab moves to Reset to Automatic where it is enabled, and otherwise closes the popup.

An entry set by hand stays when the method or the palette changes, and every other colour follows both. The entries set by hand are kept by the RGB value of the colour of the strip, for the cart, in VS Code's global storage, and hold for every image chosen in a view of the cart, so that the pictures of one set of art that share their colours need them set once.

While the info bar shows the image (see [Info bar](#info-bar)), line 1 gives the file's name, the size of the selection in sprites and the pixel where it starts, as in tiles-x4.png: 2 × 2 sprites from pixel 16, 0. Line 2 says all pixels are transparent where the selection has no opaque pixel, and where it has transparent pixels among others, the colour that they take, as in transparent pixels become colour 0; otherwise it is empty. Line 3 is empty. With nothing selected, line 1 gives the file's name and its size in pixels, as in tiles-x4.png: 256 × 192 pixels, and, where the scale is not 1, line 2 the size after resampling, as in resampled 1/4: 64 × 48 pixels.

The selection comes into the sprite sheet of a cart in two ways:

- Copy, with Ctrl+C or from the menu of a right-click on the picture, and then Paste or Paste and Replace on the Sprites tab of any cart (see [How a paste places sprites](#how-a-paste-places-sprites)).
- In a `.p8` whose sprite sheet shows, a drag from inside the selection onto the sheet. While the block is held, a frame shows where it would land: in the accent colour where every sprite there is free as far as the view can tell, and in the error colour where one is not. A release there pastes the block onto those sprites, as one edit that Undo reverts; Escape ends the drag. The view does not know the calls in code, so where a call uses one of those sprites, the release pastes nothing, and line 1 says No room, with the sprites taken on line 2, as for a paste onto a selected sprite.

A paste and a drop map the pixels as the cart they go into maps them when they run: through the strip of the whole picture, by that cart's current palette and transparent colours, with the entries set by hand for that cart, and by the method of Colour Mapping chosen then.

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

Paste names what it would place and the cart it came from, as in Paste: Song at pattern 0 (coin-cave.p8). The keys act from anywhere in the view, a tab or the info bar included, except while a menu is open. Space is the exception on a focused button or link, which it presses as it does everywhere else, so that the tabs and the chips can still be pressed from the keyboard. The view keeps the keys of the items that apply, so VS Code does not also act on them. It keeps the keys of Paste and Replace whenever there is a copy to paste, also while the item is grey; line 1 then says what to select first (see [Replace](#replace)). While something is selected, it also keeps Alt with an arrow key on the SFX tab and Alt+← and Alt+→ on the Music tab, and while sprites are selected on the sheet, Alt with an arrow key on the Sprites tab, whatever the info bar shows; it does nothing where no move applies, as in a `.p8.png` or while the bar shows a colour or an image, so that these keys never run VS Code's Go Back or Go Forward from a selection of sound effects, songs or sprites. A colour or an image selected alone on the Sprites tab does not keep them. Other keys, and those of other grey items, reach VS Code as usual. Ctrl+A (⌘A on macOS) is the exception: the view keeps it on every tab, so that it never selects the text of the view, and it selects something only on the Sprites and Map tabs (see [Sprites](#sprites)). Escape closes a result, and pressed again clears the selection.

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

A move changes the sound effect numbers in every pattern, on channels on and off but not in placeholders, and the instrument numbers in the notes of every sound effect without the waveform flag. The note bytes of a sound effect with the flag are the samples of a waveform instrument, and stay as they are. Line 2 of the result says so in one sentence, which names the patterns, the sound effects whose notes changed and the places in code, as in also updated: patterns 0–4, 8–11 and 2 places in code; for a song, whose patterns move with it, it names the places in code alone. A move is refused when an instrument would leave SFX 0 to 7, as in Can't move: SFX 6 is an instrument, when sound effects or patterns would pass 63, and when a song or a `music` call with a literal number would play differently, which also keeps songs from running on into each other. While a drag goes on, the tiles dragged fade, and the tiles they would land on have the ring of a selection with its middle band in the accent colour, or in the error colour where they cannot land. These frames are a first judgement from the cart; after the drop the full playback check and the calls in code decide, and the result says why a move was refused. Escape cancels a drag.

### Numbers in code

With PICO-8-LS 0.8.2 or later, an edit that moves sound effects or songs also changes the numbers in code that play them. It changes the first argument of each call to `sfx` or `music`, in the cart and in the files it includes, where that argument is a literal number and the sound effect or pattern it reaches has moved, whether or not PICO-8-LS is sure that the call reaches PICO-8's own function. The new number is written in decimal. A number reaches a sound effect or a pattern as PICO-8 plays it: rounded down, then for `sfx`, -1 and -2 reach none, -3 and below reach 0, and 64 and above reach 63; for `music`, -1 reaches none, -2 and below reach 0, and 64 and above reach 63. So `sfx(-5)` plays SFX 0, and becomes `sfx(5)` when SFX 0 moves to 5. A paste and a replace change no code, except where the button of a refused paste moves sound effects first.

Before an edit that changes code, a dialog asks first where PICO-8-LS could not read all of the code, as after a syntax error, since the calls it could not read do not change. A second dialog asks where a file to change is also included by other carts. Either can cancel the edit, and then nothing changes. The result links to the places in code that changed, as in 2 places in code, which opens a list of them. Line 3 names what was not checked: calls whose argument is not a literal number, as in Not checked: 1 call with an argument that is not a number, and code that PICO-8-LS could not read. When PICO-8-LS has not read the latest text of a file within a second, the operation is not done.

Without PICO-8-LS 0.8.2 or later, or when it gives no answer, every operation works without changing code, and line 3 says numbers in code not checked, with the link Install PICO-8-LS where VS Code does not have it. No literal is then known, so a paste can take a number that code plays.

### Listening

The SFX and Music tabs play the selection through PICO-8. The button Play, at the right end of line 1 of the info bar beside More Actions…, plays it, and so do Space and the first item of the menu. While the view plays, the button shows Stop, and a click on it stops the sound, whatever is selected. Space and the first item of the menu stop the sound when the selection is what plays, or when nothing is selected, and otherwise play the selection, so that Space with another selection plays that one. The first item reads Stop where it would stop when the menu opens, and Play otherwise. An open menu keeps the items it opened with, so its first item still reads Stop after the sound has ended, and then does nothing. A held Space acts once. A click on Play with the mouse leaves the keys with the content, so that the next Space follows the selection.

A sound effect plays as `sfx(n)` plays it. Several sound effects play one after another in ascending order, and the empty ones among them are left out. A song plays from its first pattern, as its call `music(n)` does, and several songs play one after another in ascending order, each once the one before has ended. A pattern plays as `music(n)` with its number does, so that playback goes on from it to the patterns after it as PICO-8 plays them. A sound effect or a song that loops plays until it is stopped, and what follows it in the selection is then not reached.

Play plays the cart as the view shows it, with the unsaved changes of a `.p8`, and plays a `.p8.png` as well. When the sound effects or the music of the cart change, as after a paste, an Undo or an edit of the text, or when the cart can no longer be read, the sound stops. A change of the code alone leaves it playing.

Play is grey where the selection has nothing to play, with the reason as its tooltip: Nothing to play: SFX n is empty, Nothing to play: the selected SFX are empty, or Nothing to play: all four channels of pattern n are off. The first item of the menu is then grey too, and Space plays nothing. With nothing selected, Play is grey as well.

While a sound plays, the SFX tab marks the tile of each sound effect that a channel plays, and the Music tab the tile of the pattern that plays: the tile has a frame in the accent colour inside its border, and its number stands on that colour. A selected tile that plays shows both marks, the ring outside its border and this frame inside it. Where a tile of the SFX tab shows its graph, a line marks the note that plays. A sound effect that plays only as an instrument is not marked. The marks and the button change the size or the place of nothing in the view.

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

The operations act on the selection (see [Sprites](#sprites) and [Map](#map)). More Actions… (⋯) at the right end of line 1 of the info bar, or a right-click on the sheet or the map, opens the menu of the tab; a right-click outside the selection selects that sprite or cell first, and one on a dimmed row clears the selection (see [Shared memory](#shared-memory)). The menu shows the keys of each item and greys the items that cannot apply now. On the Sprites tab, Copy, Copy to Another Cart…, Clear and the move with Alt and an arrow key act on what the info bar shows (see [Info bar](#info-bar)). While it shows a colour of the palette, which has none of these operations, they do nothing and their items are grey, though sprites are selected on the sheet. While it shows the image, Copy copies the image's selection, and the other three do nothing. Escape or a click on a sprite brings the sprites back to the bar. A right-click on the picture of an image opens a menu with Copy alone. Paste, Paste and Replace and Select All belong to the tab and act as described here whatever the bar shows: a paste goes by the selected sprites.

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

Paste names what it would place and the cart it came from, as in Paste: 4 sprites (coin-cave.p8) or Paste: 16 × 16 map cells (coin-cave.p8). The last two items stand under a separator. Shared Memory names the use of the parts that it would set, as in Shared Memory: Sprites, and opens its options (see [Shared memory](#shared-memory)). Update the Map When Sprites Move is in the menu of the Sprites tab of a `.p8` only (see [Moving sprites](#moving-sprites)). The keys act from anywhere in the view, as those of the sound tools do (see [Sound tools](#sound-tools)). On the Map tab, Space still pans the map.

### Copying sprites and map regions

To move sprites or a map region between two carts, open their cart views side by side, for example with Split Editor. Copy takes the selection as it is at that moment, so that a later change of the source does not change what is pasted:

- of sprites, the selected rectangle of the sheet, with the pixels and the flags of every sprite in it. A paste places only its sprites that are not empty, so a rectangle can frame a group of any shape; a replace also empties the sprites under its empty ones (see [Replacing sprites and map regions](#replacing-sprites-and-map-regions));
- of a map region, the value of each cell, with the pixels and the flags of every sprite that those values name. Sprite 0 is excepted, since a cell of 0 is empty. While the region is selected, line 3 of the info bar lists these sprites, as in uses 13 sprites: 1, 3, 16–18, 25–26, 32–35, 48–49.

The result of a copy names what it carries: Copied 4 sprites on line 1, which counts the sprites that are not empty, and pixels and flags of sprites 32–33, 48–49 on line 2, or Copied the map region and 16 × 16 cells, with the 13 sprites they use. Copy also writes one line to the system clipboard, such as `PICO-8 Toolbox: 16 x 16 map cells at 4,6 from coin-cave.p8`, and Paste works only while the clipboard still holds that line, as for sound (see [Copy and paste](#copy-and-paste)). The window keeps one copy, of sound or of sprites or of a map region. Paste on any of the four tabs pastes it, then shows the tab of what it placed.

A selection in the picture of an image is copied with its pixels (see [Import from an image](#import-from-an-image)). The result reads Copied 4 sprites from the image, with line 2 as line 1 of the info bar has it, as in tiles-x4.png: 2 × 2 sprites from pixel 16, 0, and the line on the system clipboard reads `PICO-8 Toolbox: 4 sprites at pixel 16,0 from tiles-x4.png`. Paste then names the file, as in Paste: 4 sprites (tiles-x4.png). Where every square of the selection is empty as this cart maps it (see [Import from an image](#import-from-an-image)), nothing is copied, and line 1 says Can't copy: the selected sprites are empty.

Nothing is copied where the selected sprites or the selected cells are all empty. Nothing is copied either where a selected cell holds the number of a sprite in a part of the shared memory that the cart uses as map or for other data, since that number names no sprite there; line 1 names the part, as in Can't copy: the cells name sprites 128–143, which this cart uses as map rows.

Copy to Another Cart… works as on the SFX and Music tabs: the cart view of the cart chosen opens beside this one, and the paste and its result happen there, as with nothing selected.

### How a paste places sprites

Paste places the sprites of the copy that are not empty as one group, which keeps its size, its shape and its arrangement. A thing of 16 × 16 pixels is four sprites that `spr(n, x, y, 2, 2)` draws as one rectangle of the sheet, so the group moves as a whole: each sprite keeps its distance in columns and rows from the others. The numbers stay the same where they can. Paste takes the first of these that applies:

1. The selected place. When Paste is asked on the Sprites tab and the top left of the selection is a free sprite, the group goes there. Where it does not fit there, nothing is pasted, and line 1 says why: No room: no free place of 2 × 2 from sprite 100, with the sprites there that are taken on line 2; Can't paste: 2 × 2 sprites from sprite 47 reach past the sprite sheet; or, where the group would reach a part of the shared memory that the cart uses as map or for other data, a line that names the part, as in Can't paste: this cart uses sprites 128–143 as map rows. A selected sprite with content is no place, and neither is a selection on another tab.
2. An identical group that the target holds already: the same arrangement with the same pixels and flags, at the same numbers or else at the lowest. Nothing is written. Line 1 says Already here with the call of that group, and line 2 says sprites 34–35, 50–51 are the same as the copy; nothing changed.
3. Its own numbers, where the group fits there.
4. The lowest place where it fits, counted from sprite 0 by the top left of its rectangle. Every number then changes by the same amount.

A group fits a place when the whole rectangle of the copy lies inside the sheet of 16 × 16 sprites and each of its sprites lands on a free sprite, or on a sprite that is identical already and is left as it is. The arrangement is counted in the columns and rows of the sheet, not in numbers. Nothing lies to the right of column F, so a group never wraps onto the next row, and a group of 2 × 2 cannot start in column F.

A sprite is free when it is empty, with no flags and only pixels of colour 0, is not sprite 0, lies in no part of the shared memory that the cart uses as map or for other data, is the value of no map cell, and is used by no call in code (see [Sprites in code](#sprites-in-code)). In the cart that the copy came from, a paste makes a second copy, so no sprite counts as identical there: no identical group is looked for, and the group lands on free sprites only.

Line 1 of the result gives the call of the pasted group, as in Pasted `spr(34, x, y, 2, 2)`. Line 2 lists the sprites added and, after them, the identical sprites of the target that the group landed on and left as they were, as in added sprites 34–35, 50 · reused sprite 51. Line 3 says same numbers as in the source cart, or gives the change, as in renumbered: sprite 32 → 34 (each number plus 2). The view shows the Sprites tab with the rectangle of the pasted group selected. A paste changes no map cell and no code, since it writes only free sprites, which nothing names.

A copy from an image is placed, replaced and undone as a copy from another cart. When the paste runs, its pixels are mapped as the cart it goes into maps them (see [Import from an image](#import-from-an-image)), and the new sprites have no flags. Line 3 of its result gives no change of numbers, since an image has none. Where every square is empty as that cart maps it, nothing is pasted, and line 1 says Can't paste: the selected sprites are empty.

### How a paste places a map region

A region goes to the top left of the selection when Paste is asked on the Map tab with a selection, and otherwise to the cells it came from. Where a region belongs is a matter of the level, so Paste does not look for empty cells elsewhere. The view then shows the Map tab, moves to the region and selects it.

The sprites that the region uses come with it:

- A value whose sprite the target holds already, identical, at the same number keeps its number, and nothing is written for it.
- The other sprites are placed as one group that keeps its arrangement on the sheet, as a paste of sprites places it: on an identical group elsewhere, else at their own numbers, else at the lowest place where the group fits, counted from sprite 1. A thing drawn from several sprites therefore stays whole, whatever its shape.
- Where numbers change, the pasted cells are written with the new ones.

Different values always get different numbers, also where two sprites of the source are identical, since the code of the source may tell them apart by number. A cell of 0 stays 0, which `map()` does not draw, and no sprite of a region is put on number 0. An empty sprite that cells name keeps its number where the sprite of that number in the target is empty too, and otherwise takes a free sprite of its own.

Line 1 of the result gives the call of the region, as in Pasted `map(16, 0, x, y, 16, 16)`. Line 2 lists the sprites added and the identical sprites used in place of copies, as in added sprites 3, 25, 32–35, 48–49 · reused sprites 1, 16–18, 26. Line 3 says same numbers as in the source cart, or gives the change, as in renumbered: sprite 3 → 35 (each number plus 32). Each group of numbers on line 2 is a link that selects it on the Sprites tab.

### When a paste asks first

A paste that cannot go on as asked changes nothing. Line 1 of the result says why, line 2 gives the numbers involved, and line 3 holds a button where the paste can go on in another way. One thing is asked at a time: the button agrees to it, and the next comes up only where it applies. They come in this order:

1. Can't paste: past the edge of the map. Line 2 names the column or the row, as in 16 × 16 cells from cell 120, 0 reach past column 127. There is no button.
2. Can't paste: this cart uses rows 48–55 as sprites, or the same line for other data. The region would lie on rows that the cart does not use as map (see [Shared memory](#shared-memory)), and line 1 names them. There is no button.
3. Can't paste: the target cells have content. Line 2 names them, as in cells 4, 6 to 19, 21, a link that selects them, and Replace These Cells goes on as a replace (see [Replacing sprites and map regions](#replacing-sprites-and-map-regions)).
4. No place keeps the arrangement.
   - For a group of sprites, line 1 says No room: no free place of 2 × 2. Line 2 gives the free sprites and the largest free place, as in 16 free sprites · the largest free place is 2 × 1, at sprite 100, and a click selects that place. Place One by One puts each sprite on the lowest free sprite. The arrangement is then given up: line 1 says Pasted 4 sprites, with no call, line 3 lists every new number, as in renumbered: sprite 32 → 9 · 33 → 20 · 48 → 37 · 49 → 54, and the view selects the sprite with the lowest of them.
   - For the sprites of a region, line 1 says Can't paste: the sprites it uses cannot keep their arrangement, and line 2 says 13 sprites to place, free: 16. Place the Sprites One by One then gives each sprite an identical sprite elsewhere, else its own number where that is free, else the lowest free sprite.
   - Either button is there only when the free sprites are enough. A copy of one sprite has no arrangement to give up: where no sprite is free, line 1 says No room: no free sprite, and there is no button.

### Replacing sprites and map regions

Paste and Replace puts the copy over the selection of the tab that the copy belongs to, from its top left; the size of the selection does not matter. It asks nothing first: the result says what changed, and Undo reverts it. Without a selection there, line 1 says To replace sprites, select the place on the Sprites tab first, or To replace map cells, select the place on the Map tab first. While the tab shown has no selection, Paste and Replace is grey, and its keys still answer on line 1.

- Sprites: the rectangle of the target becomes the copied rectangle, with its pixels and flags, and an empty sprite of the copy empties the sprite under it. The map cells and the calls that name these numbers then show the new sprites, with no change of their own. Only the sprites that differ are written. Line 1 says Replaced with the call. Line 2 names the sprites emptied, then the others changed, as in cleared sprites 13–15 · changed sprites 32–33, 48–49, and then how many sprites changed their flags. Line 3 names what now looks different, as in affected: the map · 2 places in code, where the places in code open a list of the calls. A replace that would change nothing says Already here, as a paste does. To make the sheet of one cart the same as that of another, copy the whole sheet with Select All and replace at sprite 0.
- A map region: every cell of the region is overwritten, also by the cells of 0 of the copy. The sprites it uses come with it as in a paste, and may ask to be placed one by one. Line 3 adds over cells that had content where it overwrote any, as in same numbers as in the source cart · over cells that had content. The sprites that the overwritten cells used stay as they are, since code may still draw them.

A replace is refused where the rectangle of sprites would reach past the sheet, where the region would reach past the map, and where it would change sprites or cells of a part of the shared memory that is dimmed on their tab, as in Can't replace: this cart uses sprites 128–143 as map rows.

### Clearing sprites and map regions

Clear empties the selection of a `.p8`.

- Sprites: the pixels and the flags of the selected sprites become 0. Where map cells or calls in code still use some of them, a dialog asks first and names those uses, as in Sprites 32–33 are still in use. Clear them? with the map · 1 place in code. Line 2 of the result names the sprites cleared, and line 3 what the clear affected.
- A map region: the selected cells become 0. No dialog asks, since the map shows what happened and Undo reverts it. Line 2 gives the size of the region, as in 16 × 16 cells.

A selection with nothing to clear is left as it is, with no result.

### Moving sprites

In a `.p8`, the Sprites tab moves the selected block of sprites to another place on the sheet, to make room or to put sprites that belong together side by side. The sprites take their pixels and their flags with them, and the map cells and the calls in code that use them follow.

- A drag that starts inside the selection moves the block, and the sprite held lands on the sprite under the pointer, as far as the block stays on the sheet and in its run of rows (see [Sprites](#sprites)). While the drag goes on, the block fades and its new place has the ring of a selection with its middle band in the accent colour, or in the error colour where it cannot land. A release on the block's own place moves nothing, and Escape cancels the drag. A press inside the selection that is released within 4 pixels selects the pressed sprite, as a click does.
- Alt with an arrow key moves the block by one column or one row, inside its run of rows. A key that is held down moves it once.

Where the new place lies apart from the old one, the sprites that were there go to the old place in the same arrangement. Line 1 of the result then says Swapped, as in Swapped the 4 sprites at 32 and at 40, or, where the new place had no content, Moved, as in Moved 4 sprites to sprite 36. Where the two places overlap along a row or a column, the block shifts, and the sprites that it passes go to its other end; line 1 says Moved then too. A place that overlaps the old one in both directions cannot take the block. The result selects the block at its new place.

Sprite 0 never moves, neither as part of the block nor as one of the sprites that give way, since a map cell of 0 is an empty cell. A drag shows the error frame there, and the keys answer Can't move: sprite 0 stands for an empty map cell.

A move changes the map and the code with the sprites, in one edit that Undo reverts:

- Every map cell that names a moved sprite gets its new number, in rows 0 to 31 and in the parts of the shared memory that the cart uses as map. Line 2 of the result says so in one sentence, which names those rows and the places in code that changed, as in also updated: map rows 0–31 and 2 places in code. The tool cannot tell a sprite number in the map from other data that a cart keeps there: in the rows it names, it changes every cell that holds the old number.
- With PICO-8-LS 0.8.2 or later, the literal numbers of the calls that use a moved sprite change, in the cart and in the files it includes (see [Sprites in code](#sprites-in-code) for the sprites of a call). `fget(n)`, `fset(n)` and `mset(x, y, v)` get the new number of the sprite they name. A `spr` or an `sspr` changes where the rectangle it draws from lies wholly inside the block, or wholly inside the sprites that gave way, so that it draws the same picture as before: `spr` gets the new number of its sprite, and `sx` and `sy` of `sspr` move by 8 pixels for each column and row. A new value is written in decimal. In the sentence of line 2, the places in code are a link to the literals that changed. The two dialogs that the sound tools show before code changes come here as well (see [Numbers in code](#numbers-in-code)).
- A `spr` or an `sspr` whose rectangle does not move as a whole is left as written, and its picture changes. There are three cases: the rectangle holds moved sprites and others, such as `spr(32, x, y, 3, 2)` when sprites 32 to 33 and 48 to 49 move; it lies across the block and the sprites that gave way; or the edge of the sheet cuts it. A dialog asks before the move, as in 1 call in code draws a rectangle that does not move as a whole. Its picture will change. Move anyway? with the file and the line of each such call. Move goes on, and line 3 of the result then links to these calls, as in 1 call draws a rectangle that did not move as a whole.

Any other use of a sprite number in code stays as written: a number that code compares with the result of `mget`, works out, or keeps in a table or a variable. No result can name these, so a cart that has them needs a look at its code after a move. A `spr` whose n is a literal number while its w or its h is not is left as written too, and line 3 counts it, as in Not checked: 1 call with an argument that is not a number.

Update the Map When Sprites Move, the last item of the menu of the Sprites tab, is on for each cart until it is turned off, and has a check mark while it is on. It is for a cart whose map keeps other data than sprite numbers, which turns it off before it moves sprites. While it is off, a move changes no map cell and leaves the v of every `mset` as written, and still changes the other calls. The result then has a second sentence of the same form for what was left: line 2 reads also updated: 1 place in code, for example, and line 3 not updated: map rows 0–31 and 1 mset call. Where nothing was updated, that second sentence stands on line 2. The switch is kept in VS Code's global storage, as the uses of the shared memory are.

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
- PICO-8's own clipboard format.

## Text

PICO-8 draws its own character set and nothing else. The Text tab of a `.p8` cart gives the cart Chinese, or any other text outside that set, drawn from pixel fonts that you add. Write the text in the code, as in `print("你好", 8, 8, 7)`, and add a font once. PICO-8 Toolbox then makes the file that draws the text, keeps it in step with the code, and takes back what a save by PICO-8 does to the text. A `.p8.png` has no Text tab.

### Fonts

Add Font… takes a pixel font as a BDF, PCF, TTF, OTF, WOFF or WOFF 2 file, and a BDF or PCF file also in gzip. The outlines of a TTF, OTF, WOFF or WOFF 2 file have to lie on a pixel grid, or the file has to hold bitmap strikes. The size comes from the file. A font whose line is higher than 16 pixels is refused, and so is a collection of fonts (TTC). A cart has up to nine fonts. Each has a code, from `\^f1` to `\^f9`: it takes the lowest free one when it is added and keeps it. The first font is the default. A file that lies where a font of the cart lies, or that has the name of one whose file cannot be found, takes that font's place, with its code.

Each font is a tile with its size and its code, which a click copies; the last tile is PICO-8's own font, `\^f0`, which a cart without a font shows alone. A tile with a warning mark has a file that cannot be found, or lacks characters that the code uses; the info bar names them. A click selects a font, Up and Down move the selection, and a click on the empty room of the tab or Escape clears it. The menu of the selected font, on More Actions… or a right-click, sets it as the default, makes it hold only the characters written after its code, or removes it. Every font holds all the characters of the cart unless it is set so. Each change takes effect at once, and Undo takes back an added or a removed font.

PICO-8 Toolbox keeps a copy of each font on the computer, so that its file can be moved or deleted afterwards. A change of the file is taken up while it stays where it was.

### The generated file

With the first font, PICO-8 Toolbox makes `<cart>.text.lua` beside the cart and adds one `#include` line to the cart's code, after its leading comment lines. That line is all that a font changes in the cart. With the last font removed, the line goes, and the file stays unused beside the cart until a font is added again. The file holds the glyphs of the characters that the string literals of the cart's code and of its included files use, and the code that draws them; the info bar gives its bytes and tokens. The code takes 695 tokens with one font, 897 once a string of the cart uses a delay, invert, a background, an underline, an outline or a width, and 1,021 once one uses wide, tall or pinball print; a second font adds about a hundred, or about 180 with wide, tall or pinball, and kana of PICO-8's own set beside kanji can add thirty to forty. With the glyphs beside the cart (see below) the code takes 44 tokens more, and 135 more where the cart's code names `reload`. An exported copy that holds the glyphs in its blank parts takes 36 tokens more than the code with the glyphs in it, and 124 more where the code names `reload`.

The file follows the code by itself: a new character is in it a moment after it is typed, also before the cart is saved. It serves every cart that includes it, so a cart that PICO-8 saves under another name, a backup and a renamed cart draw their text. The Text tab of each cart, and its export, count the characters of that cart alone. A change of the fonts of a cart whose `#include` line names another cart's file, as that of a copy saved under another name does, first gives the cart its own `<cart>.text.lua` and changes the line to it, so that the other cart keeps its look. A file that was deleted is made again. Keep it with the cart, also in version control: on another computer all text that was there is drawn, and a character that is new there, or a change of the fonts, needs the font, which is found where it lies in the workspace folder of the cart.

A cartridge holds 15,616 bytes of compressed code. Where a cart's code and the glyphs would be over that, the glyphs lie in a second file beside the first, `<cart>.text.p8`, which is kept with the cart in the same way. The game reads them from it while it is being made, and the export finds room for them in the cart's data (see [Export](#export)).

Under the fonts, six bars show the room of the cart while the game is being made: the tokens, out of 8,192; the code, out of the 15,616 compressed bytes; then sprites 0–127, the shared memory of sprites 128–255 and map rows 32–63, map rows 0–31, and the notes of the 64 sound effects, 4,096 bytes each. Grey is in use, blue is what the text takes, and the rest is blank. The tokens are those of the cart's code with the files that it includes, and those of the generated code as it stands. The other bars show the cart as it is exported. Where the glyphs lie in the generated file and the code has room for them, the blue lies in the code. Otherwise it lies in the blank parts where the export puts the glyphs, the longest first, and in the code that reads them; what stays blank is left for sprites, the map and sound effects. A cart whose code names `cstore` gives no blank part (see [Export](#export)), and its four bars of memory are dimmed. Where the cart is over a limit, the blue of the bars of that limit turns red, and the info bar says by how much: in tokens, in bytes of the cart's capacity, or in characters.

### In the code

PICO-8 Toolbox has VS Code read and write `.p8` files, and the `.lua` files that PICO-8-LS takes for PICO-8 Lua, in UTF-8, as PICO-8 does, whatever encoding is set for other files. `print` and `?` are called as before. A text is drawn in the default font, with every character that the font has, where it holds a character outside PICO-8's set, kana of PICO-8's set for which a glyph was generated, or a font code. PICO-8's own `「」、。゛゜…` do not make a text the font's, so an English text with `…` keeps PICO-8's look; in a text that is the font's, the font draws them. `\^f2` in the text chooses the font of that code from there on, and `\^f0` PICO-8's own for letters, digits and symbols. Every other text is drawn by PICO-8 exactly as before. The six button characters are always PICO-8's. Colours, the cursor, `\n`, the wrap, the delay, invert, the background, the underline, the outline, and wide, tall, pinball and stripey print hold for font text.

- A character is drawn only if a string literal of the code holds it. One that is built at run time, as with `chr`, has to be written into some string.
- A text of PICO-8's characters alone is drawn by PICO-8 at the top of its line, not on the font's baseline. Print a label and its number in one call, as in `print("金币:"..coins,2,2,7)`, and both stand on one baseline.
- `#` and `sub` count bytes. A Chinese character takes three, the first of which is 0xe0 or more, so a typewriter steps over it whole:

  ```lua
  -- the first n characters of s
  function first(s,n)
   local i=1
   for k=1,n do
    if (i>#s) break
    i+=ord(s,i)>=0xe0 and 3 or 1
   end
   return sub(s,1,i-1)
  end
  print(first("你好，世界",t\3),8,8,7)
  ```
- `\*` does not repeat a font character.
- `menuitem` labels, and whatever else PICO-8 draws itself, are in PICO-8's font.

### After a save by PICO-8

When PICO-8 saves a cart, it rewrites every character outside its set in the cart's own code as two to four of its own. PICO-8 Toolbox writes the characters back at once, so that the code keeps the text as it was written; the bytes that PICO-8 reads stay the same. A cart that git put there, as by a pull or a checkout, stays as git put it until it is opened, so that git shows no change that nobody made; its text counts for the generated file at once. This holds for the carts of the workspace folders, for those in the folder of a cart that is open, and for PICO-8's own folder of carts, where a cart saved under another name finds its generated file beside it. PICO-8 never rewrites included `.lua` files.

### Kept versions

Before PICO-8 Toolbox writes the text of a cart back, or the glyphs into a `.p8.png`, it keeps the file as it was, in its own storage on the computer, for 30 days. Where the kept versions take more than 100 MB in all, the oldest go first, but the newest version of each file stays. Compare with a Version Before the Toolbox's Changes…, in the More Actions menu of the editor title bar, in the Command Palette and in the Explorer context menu of a `.p8` or `.p8.png` file, lists the versions of the file by time. A chosen one opens in a comparison with the file, a `.p8.png` by its code. Any part of a `.p8` can be taken back from it, and Restore This Version in its title bar puts the whole version back.

A write-back does not change what PICO-8 reads. It is checked at the last moment, and one that would change more than the characters that PICO-8 rewrote and the `#include` line is not made. On Windows the cart is locked for the moment of the write, under a millisecond; a save in PICO-8 that falls into that moment shows SAVE FAILED, and the next save succeeds. A write-back that a crash or a power loss cut short is completed when VS Code starts again. Where the cart has been changed since, it is not put back, and a message offers the comparison.

## Previews in code

Pointing at the number in a call such as `spr(1, x, y)`, `sfx(8)` or `music(0)` shows a preview of the item it names. The preview gives the title and the facts of the item's info bar in the cart view: the properties of line 2, then the relations of line 3. The preview of a sprite adds the sprite enlarged, in the cart's current palette: the palette tried in the cart view, or else, with PICO-8-LS 0.8.4 or later, the palette that the code sets, or else the standard one (see [Palette](#palette)). While Show Transparency is pressed, its transparent colours show a chequered ground. The preview of a sound effect adds the graph of its notes, which a sound effect with the waveform flag does not have. For `music`, a number at which a song starts gives the song, and any other number gives the pattern.

The number must be the first argument and a literal: decimal, or hexadecimal or binary with `0x` or `0b`. A number above 255 for `spr`, or above 63 for `sfx` and `music`, gets no preview. Each preview has a Show in Cart View link, which opens the cart view and selects the item. A sprite in a part of the shared memory that the cart uses as map or for other data gets a note in place of the preview, as in Sprite 150 is in the shared memory, which this cart uses as map. So does a call into a section that cannot be read. Neither note has a link. Previews read the current text of the cart, unsaved changes included.

Previews work in `.p8` files and in `.lua` files. A `.lua` file has no data of its own, so its previews come from a cart that includes it with an `#include` line. With PICO-8-LS 0.8.2 or later, the carts of a `.lua` file are the `.p8` files that PICO-8-LS finds to include it, directly or through another included file, then the `.p8` files of the `.lua` file's folder that include it and that PICO-8-LS does not name. PICO-8-LS reads the `.p8` files of the workspace folders, except those that `files.exclude` hides and those in a folder inside a workspace folder whose name starts with a dot, and the `.p8` files open in VS Code. For a `.lua` file outside every workspace folder, the `.p8` files of its folder that include it come first, then the other carts that PICO-8-LS names. Without PICO-8-LS, or when it does not answer, the carts are the `.p8` files of its folder that include it. Each group of carts is in path order. PICO-8-LS answers once it has read the workspace, which can take a few seconds in a large workspace after VS Code starts. A command that waits for it for more than half a second, such as Open Cart View on a `.lua` file, shows a notification until the answer comes. When several carts include the file, the preview uses the one viewed most recently in the cart view during the session, or else the first. The preview names the cart it uses. A cart in the folder of the `.lua` file is named by its file name. A cart in another folder of the workspace is named with its folder there, as `game/main.p8`, and a cart at the root of a workspace folder with the name of that folder, as `ws/main.p8`. A cart outside the workspace is named by its full path. The list of Open Cart View shows the same folder beside the cart's name.

Previews do not need PICO-8-LS. PICO-8 Toolbox starts in a workspace that holds a `.p8` file, when a `.p8` file or a cart view opens, or when one of its commands runs. With PICO-8-LS, opening a PICO-8 Lua file also starts it. The previews work from then on.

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

PICO-8 exports into a new temporary folder, and PICO-8 Toolbox copies the result to the destination, so the destination folder may have any name. PICO-8 Toolbox judges an export by the files that PICO-8 makes. A finished export shows a message with Show in Folder, and a failed one says what went wrong. An export of a cart whose included file, or whose file of glyphs, is not there fails and names the file. PICO-8 Toolbox stops an export or a conversion that takes longer than two minutes.

PICO-8 exports no cart whose code takes more than 15,616 bytes compressed or is longer than 65,535 characters. An export holds the glyphs of the cart's own characters alone, also where its generated file serves other carts. Where the code has no room for them, PICO-8 Toolbox exports a copy of the cart that holds them in the blank sprites, map cells and sound effects. The game reads them at its start and blanks those parts again, so that its memory is that of the cart as made, and the cart itself stays as it is. A cart whose code names `cstore`, which can write there, keeps its data untouched, and the glyphs stay in its code. Where a cart cannot be exported, the message names what is over the limit: the cart's own code, or its text, and `cstore` where it keeps the blank parts out.

A `.p8.png` that PICO-8 itself saves of a cart whose glyphs lie in `<cart>.text.p8` would run only beside that file. Once PICO-8 has saved it, or when VS Code starts after such a save, PICO-8 Toolbox writes the glyphs into the `.p8.png`, keeps the file as PICO-8 wrote it (see [Kept versions](#kept-versions)), and says so; where the glyphs do not fit, the message says that. A `.p8.png` that git put there gets them when it is opened. HTML and binary exports that PICO-8's own `EXPORT` makes of such a cart cannot take `<cart>.text.p8` along; the game stops at its start and says to export it with PICO-8 Toolbox.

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
