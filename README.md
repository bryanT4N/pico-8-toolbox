# PICO-8 Toolbox

English | [简体中文](README.zh-CN.md)

PICO-8 Toolbox is a Visual Studio Code extension for PICO-8 carts and the companion of [PICO-8 Lua Language Server](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls) (PICO-8-LS). It shows the sprites, map, sound effects, music and label of a cart. Where the first argument of a call to `spr`, `sfx` or `music` is a literal number, it previews the sprite, sound effect or pattern that the number names. It reads `.p8` and `.p8.png` files itself, so viewing a cart does not need PICO-8. It calls PICO-8 to run, export and convert carts.

Version 0.1.0 does not edit carts. The files of an export or a conversion are made by PICO-8, and open documents are saved before a run or an export only when the user agrees.

The interface is in English, and in Simplified Chinese when that is the display language of VS Code.

## Cart view

### Opening a cart

- A `.p8.png` file opens in the cart view. To see the image itself, choose Open With… in the Explorer context menu, then Image Preview.
- A `.p8` file still opens in the text editor. The Open Cart View button in the editor title bar opens the cart view of the same document beside it. Open Cart View is also in the Explorer context menu of `.p8` files and in the Command Palette. When the cart view of the file is already open, Open Cart View shows it.
- On a `.lua` file, Open Cart View opens the cart that includes it. Such a cart is a `.p8` file in the same folder with an `#include` line that names the `.lua` file. When several carts include it, a list offers them, the most recently viewed first. The button appears on `.lua` files only while PICO-8 Toolbox is active (see [Previews in code](#previews-in-code)), so Lua projects without carts do not get it.

The cart view of a `.p8` follows the text of its document, unsaved edits included. The cart view of a `.p8.png` reloads when the file changes on disk. A file that is not a cart shows a message that says why.

The toolbar holds Run, Export, Convert to .p8 (for a `.p8.png`), Code (for a `.p8`, which shows the text of the cart), the Shared region menu and the file name.

### Tabs and details

- **Sprites** shows the 256 sprites of the sprite sheet, with zoom. Pointing at a sprite shows its number. The Flags option marks the flags of each sprite as coloured dots along its bottom row.
- **Map** draws the map with its sprites, with zoom. Dragging scrolls the map. Pointing at a cell shows its column, row and tile. Cells of tile 0 stay black, since `map()` does not draw sprite 0.
- **SFX** shows the 64 sound effects as cards, each with a small graph of the pitch and volume of its notes. The colour of a card gives its state. A waveform instrument shows the word Waveform in place of the graph.
- **Music** lists the songs of the cart and shows the 64 patterns. A pattern shows the sound effects of its four channels, dimmed where a channel is off, and the loop start, loop end and stop flags it has. An empty pattern shows only its number. It is the pattern that PICO-8 gives an untouched slot: no flags, and every channel off with sound effects 1 to 4.
- **Label** draws the `__label__` section of a `.p8`, or shows the image of a `.p8.png`. A `.p8` without a label shows how to capture one.

Selecting an item shows its details beside the tab:

- a sprite: its flags and the number of map cells that use it;
- a map cell: its column, row and tile, and the details of its sprite unless that sprite is in a shared region set to Map;
- a sound effect: its state, speed and loop, the instruments it uses, the sound effects that use it as an instrument, and the patterns that use it, grouped by song;
- a pattern: its channels, its flags and its song;
- a song: whether it loops or stops, and the sound effects and instruments it uses.

The details do not list the places in code that use an item. The details of a sprite or a sound effect say so.

### Sound effect states

Each sound effect has one state, the first of these that applies:

1. **Used by music**: a pattern that is not empty (see Music above) names it, on a channel that is on or off.
2. **Used as an instrument**: a note of a sound effect names it as its instrument.
3. **Empty**: it has no notes and its settings are the defaults.
4. **Has notes or settings but no pattern or instrument uses it, so code may use it**: every other sound effect.

### Songs

The Music tab finds the songs by following the patterns as PICO-8 0.2.7 plays them. Playback moves on to the next pattern. A loop end goes back to the nearest pattern at or before it with a loop start, or to pattern 0 if there is none. Playback stops at a stop flag, at a pattern with every channel off, and after pattern 63. A stop flag wins over a loop end on the same pattern. A song starts at a pattern that has a channel on and is either pattern 0 or the pattern after one where playback stops or goes back. It spans the patterns that playback reaches from there. Songs that overlap are joined into one. The list gives the patterns of each song, whether it loops or stops, and the sound effects and instruments it uses.

### Shared region

Sprites 128 to 255 and map rows 32 to 63 share the same memory, and a cart may use it for either. The cart does not record which, and PICO-8 Toolbox does not guess. The Shared region menu in the toolbar sets it for each cart: Sprites, Map or Not set.

- With Map, the Map tab shows 64 rows. Sprites 128 to 255 are dimmed and cannot be selected, and the preview of such a sprite says that it is in the shared region.
- With Sprites or Not set, the Map tab shows rows 0 to 31.

The setting starts as Not set. It is kept in VS Code's workspace storage, not in the cart.

### Lines that cannot be read

PICO-8 does not report a data line that lacks the form it writes. It reads an unknown character as 0, fills a row only in part from a short line and cuts a long line. PICO-8 Toolbox does not show content guessed in this way. A data line may have the wrong length, a character that PICO-8 does not write there, or no row left in its section. The tabs of that section then show a notice in place of their content, and the notice names the line. `__gfx__`, `__gff__` and `__map__` belong to the Sprites and Map tabs, `__sfx__` and `__music__` to the SFX and Music tabs, and `__label__` to the Label tab. The other tabs are shown as usual. A blank line is read as PICO-8 reads it: its row keeps the default.

## Previews in code

Pointing at the number in a call such as `spr(1, x, y)`, `sfx(8)` or `music(0)` shows a preview:

- for `spr`, the sprite enlarged and its flags;
- for `sfx`, its speed and loop and a graph of its notes, or the words Waveform instrument in place of the graph;
- for `music`, the pattern and the song that holds it, with whether the song loops or stops, or a note that no channel of the pattern is on.

The number must be the first argument and a literal: decimal, or hexadecimal or binary with `0x` or `0b`. A number above 255 for `spr`, or above 63 for `sfx` and `music`, gets no preview. Each preview has a Show in Cart View link, which opens the cart view and selects the item. A sprite in a shared region set to Map, and a section that cannot be read, get a note in place of the preview and no link. Previews read the current text of the cart, unsaved changes included.

Previews work in `.p8` files and in `.lua` files. A `.lua` file has no data of its own, so its previews come from a cart that includes it: a `.p8` file in the same folder with an `#include` line that names the `.lua` file. The preview names that cart. When several carts include the file, the preview uses the one viewed most recently in the cart view during the session, or else the first by file name.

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

Run starts PICO-8 with the cart. It is in the toolbar of the cart view, in the Explorer context menu of `.p8` and `.p8.png` files (Run in PICO-8), and in the Command Palette while a cart is in the active editor. PICO-8 reads the cart and the files it includes from the disk. When any of them has unsaved changes, PICO-8 Toolbox first asks to save them (Save All and Run).

### Export

Export, in the toolbar of the cart view, offers four formats:

- HTML: `<name>.html` and `<name>.js`;
- Binary: the folder `<name>.bin`, with the stand-alone programs that PICO-8 makes;
- `.p8.png`, for a `.p8` cart;
- Sprite sheet: a PNG image of the sprite sheet.

A save dialog chooses the file of an HTML, `.p8.png` or sprite sheet export. A binary export asks for a folder instead (Export Here) and writes `<name>.bin` there, named after the cart. Before an export replaces a file or folder that no dialog asked about, PICO-8 Toolbox asks. Examples are the `.js` file of an HTML export and an earlier `<name>.bin`. When a `.p8` cart or a file it includes has unsaved changes, PICO-8 Toolbox first asks to save them (Save All and Export).

PICO-8 exports into a new temporary folder, and PICO-8 Toolbox copies the result to the destination, so the destination folder may have any name. PICO-8 Toolbox judges an export by the files that PICO-8 makes. A finished export shows a message with Show in Folder, and a failed one says what went wrong. PICO-8 Toolbox stops an export or a conversion that takes longer than two minutes.

HTML and binary exports need the label of the cart. A `.p8` has one when its `__label__` section has at least one line, and a `.p8.png` always has one. To capture a label, run the cart in PICO-8, press CTRL-7, then save the cart. Without a label, PICO-8 Toolbox does not start the export and says how to capture one.

PICO-8 cuts an export name at its first space, reads a name with a comma as a list of carts, and drops a name that starts with a hyphen. On Windows it also reads each character outside ASCII as `?`. HTML and binary exports keep the names that PICO-8 gives their files. PICO-8 Toolbox therefore refuses such a name for HTML on every platform. The name it offers for HTML, and the name of a binary export, come from the name of the cart. In them, each space, comma, character outside ASCII and leading hyphen becomes `_`. A `.p8.png` or sprite sheet export takes any name, since PICO-8 exports it under a fixed name and PICO-8 Toolbox copies it.

On Windows, PICO-8 cannot open a cart whose path has characters outside ASCII, such as Chinese characters. PICO-8 Toolbox then says so and does not start PICO-8. The cart view still shows such a cart. To run, export or convert it, rename or move it so that its path has only ASCII characters.

### Convert

Convert to .p8 turns a `.p8.png` into a `.p8`. It is in the toolbar of the cart view of a `.p8.png`, in the Explorer context menu of `.p8.png` files, and in the Command Palette while a `.p8.png` is in the active editor. PICO-8 converts the cart, and PICO-8 Toolbox writes the result to `<name>.p8` beside the `.p8.png` and opens it. When `<name>.p8` exists, PICO-8 Toolbox asks whether to replace it or to save the result under another name (Save As…). It does not replace a `.p8` that is open with unsaved changes; that file must be saved or closed first.

## Settings

| Setting | Default | Description |
| --- | --- | --- |
| `pico-8-toolbox.pico8Path` | `""` | Absolute path of the PICO-8 executable. When it is empty, PICO-8 Toolbox looks in the usual places. It cannot be set in the settings of a workspace. |

## License

PICO-8 is made by Lexaloffle Games. PICO-8 Toolbox is released under the MIT license, as stated in [LICENSE](LICENSE). It includes [pngjs](https://github.com/lukeapage/pngjs), which is also under the MIT license; its notice is in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
