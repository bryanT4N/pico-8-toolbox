# Reference

English ｜ [简体中文](manual.zh-CN.md)

This reference lists the commands, the interface, the rules, and the limits of PICO-8 Toolbox. The steps of common tasks are in [Your first line of Chinese text](getting-started.md), the [Text guide](text.md), and the [Asset guide](assets.md).

- [Requirements](#requirements)
- [Commands](#commands)
- [Cart view](#cart-view)
- [Shared memory](#shared-memory)
- [Sprites and map](#sprites-and-map)
- [Palette](#palette)
- [Import from an image](#import-from-an-image)
- [Sound effects and music](#sound-effects-and-music)
- [Text](#text)
- [Previews in code](#previews-in-code)
- [Export and conversion](#export-and-conversion)
- [Settings kept in VS Code](#settings-kept-in-vs-code)

## Requirements

| Software | Notes |
| --- | --- |
| VS Code | 1.90 or later. The interface is in Chinese when the display language is Simplified Chinese, and in English otherwise |
| PICO-8 | Needed to run, play, export, and convert. Tested with 0.2.7 on Windows, untested on macOS and Linux |
| PICO-8-LS | Installed together with PICO-8 Toolbox, which uses it to read and update the numbers and the palette in the code |

PICO-8 Toolbox looks for PICO-8 in these places:

| System | Place |
| --- | --- |
| Windows | `C:/Program Files/pico-8/pico8.exe`, `C:/Program Files (x86)/pico-8/pico8.exe` |
| macOS | `/Applications/PICO-8.app` |
| Linux | `~/pico-8/pico8` |

If PICO-8 is in another place, choose its program file with the command **Select PICO-8…**, or enter the absolute path in the setting `pico-8-toolbox.pico8Path`. The setting has no effect in the settings of a workspace.

On Windows, the path of a cart can have characters outside ASCII, such as Chinese characters. PICO-8 then shows the short name that the system provides, such as `E480~1.P8`. When you save in PICO-8, the name of the file stays the same. If PICO-8 shows `could not load`, move the cart to a folder whose path has only ASCII characters.

## Commands

| Command | Files | Place |
| --- | --- | --- |
| **Open Cart View** | `.p8`, `.lua` that a cart includes | Editor title bar |
| **Run in PICO-8** | `.p8`, `.p8.png`, `.lua` that a cart includes | Editor title bar |
| **Show Code** | `.p8` | Title bar of the cart view |
| **Export HTML…**, **Export Binary…**, **Export Sprite Sheet…** | `.p8`, `.p8.png` | **Export** menu in the title bar of the cart view |
| **Export .p8.png…** | `.p8` | **Export** menu in the title bar of the cart view |
| **Convert to .p8** | `.p8.png` | **…** menu in the title bar of the cart view |
| **Compare with a Version Before the Toolbox's Changes…** | `.p8` | **…** menu in the editor title bar |
| **Select PICO-8…** | Any | Command Palette |

- These commands are also in the Command Palette, where their names start with `PICO-8:`. **Open Cart View**, **Run in PICO-8**, **Convert to .p8**, and **Compare with a Version Before the Toolbox's Changes…** are also in the context menu of the Explorer.
- Running and exporting use the files on the disk. If the cart or a file that it includes has unsaved changes, PICO-8 Toolbox first asks if you want to save them.
- If several carts include a `.lua` file, you first choose the cart.

## Cart view

A `.p8.png` file opens directly in the cart view. A `.p8` file opens in the text editor, and **Open Cart View** shows its cart view beside the editor. The cart view shows the current content of the editor, with unsaved changes.

A change to a `.p8` in the cart view is the same as a change in the editor. You can undo it, and it is written to the file when you save. For a `.p8.png`, you can only view, play, and copy the content.

### Tabs

| Tab | Content | Number on the tab |
| --- | --- | --- |
| **Sprites** | The sprite sheet, and the panels **Palette** and **Import from Image** | Sprites that are not empty |
| **Map** | All 128 × 64 cells | None |
| **SFX** | The 64 sound effects | Sound effects that are not empty |
| **Music** | The songs, and the 64 patterns. The patterns of one song have a band of the same colour | Songs |
| **Label** | The label of a `.p8`, or the whole image of a `.p8.png` | None |
| **Text** | The fonts, and the room that the code and the assets take. A `.p8.png` does not have this tab | None |

**Flags** 0 to 7 at the top of the **Sprites** and **Map** tabs are filters. When you choose a flag, sprites and cells without that flag are dimmed. The buttons at the top of the **SFX** tab filter by [state](#states-of-a-sound-effect) in the same way.

### Selection and navigation

| Action | Effect |
| --- | --- |
| Click | Selects one item. When a pattern is selected, copying, moving, and deleting act on the whole song that it belongs to |
| Drag | Selects a block on the **Sprites** and **Map** tabs and in an image. If the drag starts on selected sprites, sound effects, or songs, it moves them |
| Shift+click, Shift+arrow keys | Extends or shrinks the selection |
| Ctrl+click | On the **SFX** and **Music** tabs, adds a sound effect or a song to the selection or removes it. On macOS, ⌘+click |
| Arrow keys | Moves the selection |
| Esc | Closes the result of an operation. When pressed again, clears the selection |
| Wheel | Scrolls the map, an image, and a sprite sheet that is zoomed in |
| Ctrl+wheel | Zooms the map and an image |
| Drag with the middle button, drag with Space held | Pans the map and an image |

### Menu and shortcuts

To open the menu of the current tab, click **More Actions…** at the right end of the info bar, or right-click the selection.

| Command | Tabs | Shortcut | Shortcut on macOS |
| --- | --- | --- | --- |
| **Play**, **Stop** | SFX, Music | Space | Space |
| **Copy** | Sprites, Map, SFX, Music | Ctrl+C | ⌘C |
| **Paste** | Sprites, Map, SFX, Music | Ctrl+V | ⌘V |
| **Paste and Replace** | Sprites, Map, SFX, Music | Ctrl+Shift+V | ⇧⌘V |
| **Copy to Another Cart…** | Sprites, Map, SFX, Music | None | None |
| **Select All** | Sprites, Map | Ctrl+A | ⌘A |
| **Clear** | Sprites, Map, SFX | Delete | ⌘⌫ |
| **Move Earlier**, **Move Later** | Music | Alt+←, Alt+→ | ⌥←, ⌥→ |
| **Delete Song** | Music | Delete | ⌘⌫ |
| **Shared Memory** | Sprites, Map | None | None |
| **Update the Map When Sprites Move** | Sprites | None | None |
| **Set as Default Font** | Text | None | None |
| **Only the Characters Written After \\^fN** | Text | None | None |
| **Remove Font** | Text | None | None |

Alt with an arrow key moves the selected sprites or sound effects by one place. On macOS, use ⌥ with an arrow key.

You can paste a copy into any cart in the same VS Code window. **Copy to Another Cart…** opens the cart that you choose and pastes at once. Its item **Browse…** is for carts outside the workspace.

### Info bar

The info bar shows the call of the selected item and these facts. Text in the colour of a link is a link. A click on the call copies it, and a click on a number shows the asset with that number.

| Selected item | Call | Other facts |
| --- | --- | --- |
| Sprites | `spr(n, x, y)`<br>`spr(n, x, y, w, h)` | Position, flags, use on the map |
| Map | `mget(x, y)`<br>`map(cx, cy, x, y, w, h)` | Size, sprites in use |
| Sound effect | `sfx(n)` | State, speed, length or loop, instruments, and what uses it |
| Song | `music(n)` | Patterns, what follows the end, channels, instruments, SFX |
| Pattern | `music(n)` | Song, flags, sound effect of each channel |
| Colour of the palette | None | Colour shown, transparency, place in the code that sets it |
| Font | None | Bytes that it takes, characters that it lacks |

The info bar also shows the result of an operation, until the next selection or operation. The result lists what was added, what was changed, and what was not checked, and it has an **Undo** button. If the operation was not carried out, the result gives the reason. If there is another way to go on, the result has a button for it.

### Carts with invalid data

If a line of data in a `.p8` does not have PICO-8's format, the tabs that use it show the reason. The button **Go to line N** opens the line. The other tabs work as usual.

## Shared memory

Sprites 128 to 255 and map rows 32 to 63 are the same memory. The cart file does not record what it is used for, so you set the use. A setting applies to a whole row of the sprite sheet, which is four rows of the map:

| Sprites | Map |
| --- | --- |
| 128–143 | Rows 32–35 |
| 144–159 | Rows 36–39 |
| 160–175 | Rows 40–43 |
| 176–191 | Rows 44–47 |
| 192–207 | Rows 48–51 |
| 208–223 | Rows 52–55 |
| 224–239 | Rows 56–59 |
| 240–255 | Rows 60–63 |

Each of these units has one of three uses:

| Use | **Sprites** tab | **Map** tab |
| --- | --- | --- |
| **Sprites** (default) | Available | Dimmed |
| **Map** | Dimmed | Available |
| **Other Data** | Dimmed | Dimmed |

You cannot select a dimmed part, and the operations of that tab do not change it.

**Shared Memory** in the menu sets the part that contains the selection. If nothing is selected, or if the selection is not in the shared memory, it sets all eight units. If you right-click a dimmed part, it sets that part with the adjacent units of the same use.

## Sprites and map

### Free places

A paste uses only free places. A sprite is a free place if it meets all these conditions:

- It has no flags, and all its pixels have colour 0.
- It is not sprite 0.
- No map cell uses it.
- No call in the code uses it.
- It is not in shared memory that the cart uses as map or for other data.

### Paste

Sprites go to the first of these places that applies. A block of sprites keeps its arrangement.

1. The selected free place.
2. Identical sprites that the cart already has. The paste then uses these sprites and writes nothing. This does not apply when you copy and paste in the same cart.
3. The same numbers as in the source cart.
4. The free place with the lowest numbers.

A map region goes to the top left corner of the selection. If nothing is selected, it goes to the same position as in the source cart. The sprites that the region uses are pasted by the rules above, and the cells get the new numbers.

If a paste is not possible as it is, the info bar gives the reason:

| Reason | What to do |
| --- | --- |
| past the edge of the map | Choose another position |
| this cart uses rows 48–55 as sprites | Choose another position, or change the use of the [shared memory](#shared-memory) |
| the target cells have content | Click **Replace These Cells**, or choose another position |
| no free place of 2 × 2 from sprite 100 | Select another free place, or clear the selection so that PICO-8 Toolbox chooses the place |
| no free place of 2 × 2 | Click **Place One by One** to put each sprite into a free place. The block then loses its arrangement |
| the sprites it uses cannot keep their arrangement | Click **Place the Sprites One by One**. The cells get the new number of each sprite |
| no free sprite | Clear sprites that you do not need |

### Paste and Replace

The copy overwrites the content from the top left corner of the selection. The size of the selection does not matter. Empty sprites and empty cells in the copy overwrite the content too. The numbers stay the same, so the map and the code use the new content at once. The info bar lists the places that are affected.

### Moves of sprites

| Old and new place | Result |
| --- | --- |
| They do not overlap | The sprites of the two places are swapped |
| They overlap along a row or a column | The sprites that the block passes go to its other side |
| They overlap in both directions | The move is not possible |

You cannot move sprite 0, because the number 0 stands for an empty cell on the map.

A move updates these numbers:

- The cells of map rows 0 to 31, and of the shared memory that is used as map.
- The [sprite numbers in the code](#sprite-numbers-in-the-code).

If you turn off **Update the Map When Sprites Move** in the menu, a move does not update the numbers on the map and in calls of `mset`. This option is for carts that store other data in the map.

If a move takes only a part of the rectangle that `spr` or `sspr` draws, PICO-8 Toolbox asks before the move. The call stays unchanged.

### Clear

**Clear** sets the pixels and the flags of the selected sprites to 0, or the selected map cells to 0. If the map or the code still uses the selected sprites, PICO-8 Toolbox asks first.

### Sprite numbers in the code

A number that is written out in one of these calls counts as a sprite number:

| Call | Sprites in use |
| --- | --- |
| `spr(n, x, y, w, h)` | The sprites that the drawn rectangle covers |
| `sspr(sx, sy, sw, sh, …)` | The sprites that the drawn rectangle covers |
| `fget(n, f)`, `fset(n, f, v)` | Sprite n |
| `mset(x, y, v)` | Sprite v |

A call with a variable or an expression as its argument is not updated. The info bar lists these calls after "Not checked". Numbers that are stored in a variable or a table, as in `n=5`, are neither updated nor listed. The same applies to numbers that are compared with the result of `mget`, as in `mget(x,y)==16`.

## Palette

The cart file does not store a palette. The cart view uses the first of these palettes that applies:

1. The colours that you try in the **Palette** panel.
2. The colours that the `pal` calls in the code set.
3. The standard colours of PICO-8.

The colours in a call need to be written out as numbers, as in `pal(11,138,1)`, `pal({[0]=0,129,2,131},1)`, or `pal(split"129,2,131",1)`. If the code sets one colour to different values, the cart view uses the standard colour. It takes the transparent colours from `palt` calls in the same way. By default, only colour 0 is transparent. The code in a `.p8.png` is not read.

| Button | Effect |
| --- | --- |
| **Write to Code** | Changes the numbers that set the colours in the code to the colours that you tried. Available if the code sets each changed colour in exactly one place |
| **Copy pal Call** | Copies a call that sets the current palette. Shown if **Write to Code** is not available |
| **Copy palt Call** | Copies a call that sets the current transparent colours |
| **Revert** | Gives up the colours and the transparent colours that you tried |
| **Apply All** | Uses all the colours of **Standard Colours**, of **Hidden Colours**, or of a preset |
| **Save Current Palette** | Saves the current palette as a preset. There are 4 presets |
| **Show Transparency** | Shows transparent pixels as a chequered pattern |

To make a colour transparent or opaque, right-click it under **Current Palette**.

## Import from an image

| Item | Rule |
| --- | --- |
| Format | PNG, BMP, and the first frame of a GIF |
| Size of the image | At most 4096 × 4096 pixels, and at most 16 MB |
| Selection | At most 16 × 16 sprites |
| **Resample** | PICO-8 Toolbox detects the factor of an enlarged image. You can also set it, from 1/1 to 1/16 |
| **Colour Mapping** | The default, "CIEDE2000", chooses the closest colour by the difference that people perceive. "PICO-8" is the same as in PICO-8's `import` command |
| Number of colours | An image with more than 32 colours is first reduced to 32 |
| Colours that you choose | Click a colour in the **Mapped** row, and choose a number. The choice also applies to the images that you choose later for the same cart |
| Transparency | A pixel with an opacity below 50% gets the transparent colour with the lowest number |
| Flags | Imported sprites have no flags |

The image is not stored in the cart. When you open the cart view again, you need to choose the image again.

## Sound effects and music

### States of a sound effect

| State | Meaning |
| --- | --- |
| **In music** | A pattern uses the sound effect |
| **Instrument** | A note uses the sound effect as its instrument |
| **Not in music** | The sound effect has content, but no pattern and no note uses it. Only the code can play it |
| **Empty** | The sound effect has no notes, and all its settings have their default values |

If several states apply, the cart view shows the one that comes first in the table.

### Songs

PICO-8 has no numbers for songs. PICO-8 Toolbox takes the patterns that play from one start pattern as one song. It names the song by the start pattern, as in "song at pattern 8". The code plays that song with `music(8)`.

### Playback

- PICO-8 plays the sound. It takes about 6 seconds to start the first time. After that, it plays at once.
- You hear the content with unsaved changes. Playback stops when the sound effect or the music changes.
- Several selected items play one after another. A looped sound plays until you stop it.
- Only one cart view plays sound at a time.
- PICO-8 starts with its default settings and volume. Your own PICO-8 settings stay unchanged. On Windows, no PICO-8 window shows.

### Paste

The sound effects and instruments that a sound effect or a song uses are pasted with it. Each one goes to the first of these places that applies:

1. The selected free place.
2. An identical sound effect or instrument that the cart already has. The paste then uses that one. When you copy and paste in the same cart, this applies only to instruments.
3. The same number as in the source cart.
4. The free place with the lowest number. Instruments can only go to SFX 0 to 7. Other sound effects go to SFX 8 to 63 as long as there is room.

A free place is a sound effect or a pattern that has no content and that no call in the code plays.

If a paste is not possible, the info bar gives the reason:

| Reason | What to do |
| --- | --- |
| SFX 0 to 7 are all taken | Click the button in the result, such as **Move SFX 3 to 40, then paste**. If there is no button, first clear an instrument that you do not need |
| SFX slots are short | Click the unused sound effects that the result lists, and clear those that you do not need |
| Free patterns in a row are short | Delete a song that you do not need, or move songs so that the free patterns are next to each other |
| Another song would play differently wherever the song goes | In PICO-8, set the stop flag at the end of the song before the free patterns |

### Paste and Replace

- **Sound effects.** If the number of selected sound effects is the same as in the copy, the copy overwrites them in order. Otherwise it overwrites from the lowest selected number.
- **Songs.** The new song starts at the first pattern of the old song, so the `music` calls in the code need no change. The sound effects of the old song that no other song, note, or code uses are cleared too. If the new song is longer, there need to be enough free patterns after the old song.

### Moves

- **Sound effects.** If the old and the new place do not overlap, the sound effects of the two places are swapped. If they overlap, the sound effects that the selection passes go to its other side. A sound effect that is used as an instrument cannot leave SFX 0 to 7.
- **Songs.** You can drag a song only to free patterns. **Move Earlier** and **Move Later** swap the song with the song next to it.
- **Numbers.** The numbers in patterns and notes, and the numbers that are written out in calls of `sfx` and `music`, are updated. A call with a variable or an expression as its argument is not updated. The info bar lists these calls after "Not checked".

A move that would change how another song plays is not carried out.

### Clear and delete

PICO-8 Toolbox asks before it clears a sound effect that is still in use. If some sound effects are no longer used after you delete a song, you can choose to clear them too.

## Text

### Font files

| Item | Requirement |
| --- | --- |
| Format | TTF, OTF, WOFF, WOFF2, BDF, PCF. Font collections (TTC) are not supported |
| Content | A pixel font. Its outlines lie on a pixel grid, or it contains bitmaps |
| Line height | At most 16 pixels |
| Number of fonts | At most 9 in a cart |

After you add a font, you can move or delete the font file. PICO-8 Toolbox keeps a copy on the computer. While the file is still in its place, changes to it take effect automatically.

### Codes and settings of fonts

| Item | Meaning |
| --- | --- |
| `\^f1` to `\^f9` | The text that follows uses this font. To copy the code of a font, click the code on the **Text** tab |
| `\^f0` | English letters, digits, and symbols that follow use PICO-8's own font |
| Default font | The font of text that has no code. It is the font that you added first, and you can change it in the menu |
| **Only the Characters Written After \\^fN** | The font holds only the characters written after its code. Without this setting, it holds all the characters that the cart uses |
| Warning icon | The font file cannot be found, or the font lacks characters that the cart uses. Select the font, and the info bar lists these characters |

### Text files

When you add a text file on the **Text** tab, its characters have glyphs, like the characters in the strings of the code. The file itself is not written to the cart.

| Item | Meaning |
| --- | --- |
| Format | Any text file in UTF-8, such as `.txt`, `.json`, `.csv`, or `.lua` |
| Updates | The glyphs are updated when the content of the file changes. Unsaved changes count too. If another program changes the file, they are updated within a few seconds |
| Characters | All the characters in the file, which include field names and comments. `\uXXXX` counts as the character that it stands for. In a `.lua` file, only the characters in the strings count |
| Codes of fonts | The second font holds the characters that follow `\^f2` on the same line |
| Warning icon | The file cannot be found or read, or it is not in UTF-8. The existing glyphs stay unchanged |
| Moved files | Add the file again. It takes the place of the entry that cannot be found |

### Rules of `print`

The added font draws the following text, and also the English letters and digits in it:

- Text with characters outside PICO-8's character set, such as Chinese characters.
- Text with the code of a font.
- Text with kana, but only if a string in the cart has both kana and kanji.

PICO-8's own font draws all other text, as it did before you added a font.

PICO-8's [control codes](https://www.lexaloffle.com/dl/docs/pico-8_manual.html#Appendix_A__P8SCII_Control_Codes), such as those for colours, line breaks, pauses, outlines, and wide text, also work with an added font. These are the exceptions:

- `\*` cannot repeat a character of an added font.
- `\^x` changes the width only of PICO-8's own characters.
- A style that `poke(0x5f58)` sets for all text applies only to PICO-8's own characters.
- PICO-8's own font draws the text of `menuitem`, which cannot use an added font.

Other rules:

- Only characters in the strings of the code or in a [text file](#text-files) have glyphs. If you build a character with `chr`, also write the character into a string or a text file.
- `#` and `sub` count bytes. A Chinese character takes 3 bytes. PICO-8's own characters, such as `。`, `、`, and kana, take 1 byte each. The [Text guide](text.md#show-dialogue-one-character-at-a-time) has a function that cuts text by characters.
- PICO-8 always draws the six button characters.
- VS Code always reads and writes `.p8` files and PICO-8's `.lua` files in UTF-8.

### Tokens

Tokens of the code that draws the text:

| Case | Tokens |
| --- | --- |
| One font | 695 |
| `\#`, `\^d`, `\^i`, `\^u`, `\^o`, or `\^x` is used | 897 |
| `\^w`, `\^t`, or `\^p` is used | 1,021 |
| A second font | About 100 more, or about 180 more if `\^w`, `\^t`, or `\^p` is used |
| Kana of PICO-8 are used together with kanji | 30 to 40 more |
| The glyphs are in `<cart>.text.p8` | 44 more, or 135 more if the code has `reload`. With several glyph carts, another 16 |
| The exported cart stores the glyphs in blank assets | 36 more, or 124 more if the code has `reload` |

### Room

The six bars on the **Text** tab show the room in the cart. Grey is what the code and the assets take, and blue is what the text takes. If the tokens are over the limit, the blue part of their bar turns red. If the code is over a limit, the blue parts of the other five bars turn red.

| Bar | Limit | Over the limit |
| --- | --- | --- |
| **Tokens** | 8,192 | The cart does not run |
| **Code** | 15,616 bytes after compression | The cart runs, but you cannot export it |
| Sprites 0–127, shared memory, map rows 0–31, notes of the sound effects | 4,096 bytes each | Not possible, because glyphs go only into blank parts |

Before compression, the code can have at most 65,535 characters. PICO-8 cannot load a cart with more.

The capacity of the cart decides where the glyphs are stored:

| Case | Place of the glyphs | Export formats |
| --- | --- | --- |
| The code has enough capacity | The code | All |
| The code does not have enough capacity, but one cart can hold the text | Glyph carts. In a `.p8.png`, blank sprites, map, and sound effects, as the six bars show | All |
| One cart cannot hold the text | Glyph carts | HTML and binary. The info bar says by how much the text is too large |

The exported web page and binaries contain the glyph carts. When a game starts from a `.p8.png`, it reads the glyphs from the blank assets and makes these parts blank again. A cart that has `cstore` in its code does not use blank assets.

The number of characters that the cart can still hold is an estimate. It is based on how many different characters ordinary text has.

When the game starts, it reads all the glyphs into Lua RAM. 1,000 glyphs at 12 pixels take about 150 KB and about 1 second. The [Text guide](text.md#carts-and-memory) describes the memory of PICO-8.

### Generated files

| File | Content |
| --- | --- |
| `<cart>.text.lua` | The glyphs, and the code that draws the text. The cart includes it with an `#include` line |
| `<cart>.text.p8`, followed by `<cart>.text2.p8` and `<cart>.text3.p8` | Glyph carts. PICO-8 Toolbox makes them if the code does not have enough capacity for the glyphs. Each holds about 1,500 glyphs at 12 pixels |

These files are updated automatically when the code changes. They are in the same folder as the cart, and belong under version control with it. When you remove the last font, the `#include` line is removed too. After you rename the cart, the `#include` line and the files with the old name stay valid, and you do not need to change them.

On another computer, the existing text of the cart shows without the font file. New characters need the font file, and PICO-8 Toolbox automatically uses a font file in the workspace.

### After PICO-8 saves the cart

When PICO-8 saves a cart, it replaces the characters in the code that are outside its character set with other characters. PICO-8 Toolbox restores them at once, and the text in the code stays the same. If VS Code was not running at the time, PICO-8 Toolbox restores them when you next open the project or the cart.

Before PICO-8 Toolbox rewrites a cart file, it keeps the version that it replaces. These versions are kept for 30 days, with at most 100 MB for all carts together. The latest version of each cart is always kept. **Compare with a Version Before the Toolbox's Changes…** lists these versions. **Restore This Version** in the title bar of the comparison brings one of them back.

## Previews in code

Point at the first argument of these calls to see the asset and a **Show in Cart View** link. The argument needs to be a decimal, hexadecimal, or binary number that is written out.

| Call | Asset |
| --- | --- |
| `spr` | The sprite |
| `sfx` | The sound effect |
| `music` | The song that starts at the pattern. If there is no such song, the pattern |

In a `.lua` file, the preview comes from the cart that includes the file. If several carts include it, the preview comes from the one that you viewed last, and gives the name of that cart.

## Export and conversion

| Format | Generated files | Source | Requirement |
| --- | --- | --- | --- |
| HTML | `<name>.html` and `<name>.js` | `.p8`, `.p8.png` | The cart has a label |
| Binary | The folder `<cart>.bin` | `.p8`, `.p8.png` | The cart has a label |
| `.p8.png` | The cart image | `.p8` | None |
| Sprite sheet | A PNG image | `.p8`, `.p8.png` | None |

- **Label.** Run the cart in PICO-8, press Ctrl+7 to take the label, and then press Ctrl+S to save the cart. Every `.p8.png` has a label.
- **The name of an HTML export.** Use only ASCII characters, without spaces and commas. The name cannot start with a hyphen.
- **Text.** The exported files contain the glyphs, so you do not need to publish `<cart>.text.lua` or the glyph carts with them. If you export with PICO-8's `export` or `save` command, the glyph carts are left out, and the game stops with a message when it starts.
- **Other carts.** The exported web page and binaries contain the other carts that the game reads, as [the table below](#other-carts) describes. A `.p8.png` contains only one cart.
- **Conversion.** **Convert to .p8** makes a `.p8` file with the same name beside the `.p8.png` and opens it. If the file exists already, PICO-8 Toolbox asks first.

### Other carts

| Item | Rule |
| --- | --- |
| Carts | Those that the code reads with `load` and `reload`, and those that these carts read in turn |
| Number | At most 31, which includes the glyph carts |
| Names in the code | Written out, as in `"art.p8"`, or made of strings and numbers, as in `"text"..n..".p8"` |
| File names | Only English letters, digits, and underscores, and no name twice in one game |
| Folders | A name cannot contain `..`. In binaries, `load` cannot read a cart in a subfolder |
| Code | At most 15,616 bytes after compression in each cart |

The message after the export lists the carts that the exported files contain. If there are more than four, the message lists the first three and gives the number of the others. If the number, a file name, a folder, or the code does not follow these rules, another message gives the reason.

PICO-8 Toolbox does not read the code in a `.p8.png`. If a `.p8.png` reads other carts with `load` and `reload`, the exported files do not contain these carts. To include them, convert the `.p8.png` to `.p8` first.

## Settings kept in VS Code

These settings are kept in VS Code on your computer and are not written to the cart. After you move or rename a cart, you need to make the settings of that cart again.

| Setting | Applies to |
| --- | --- |
| The use of the shared memory | One cart |
| **Update the Map When Sprites Move** | One cart |
| The colours and the transparent colours that you tried | One cart |
| The colours that you chose for an image | One cart |
| The presets of the palette | All carts |
| **Colour Mapping** | All carts |
| **Show Transparency** | All carts |
