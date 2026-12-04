# Changelog

This file lists the main changes in each version of PICO-8 Toolbox, in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.1.0

### Added

- A cart view for `.p8` and `.p8.png` files. A `.p8.png` file opens in it by default. Open Cart View opens a `.p8` file, or the cart that includes a `.lua` file, in it beside the text editor.
- Sprites, Map, SFX, Music and Label tabs, each of which works in a view of 360 × 400 pixels and shows no scrollbar.
- Tools on each tab: a flag filter, a grid and zoom on Sprites and Map, a filter by state on SFX, a chip for each song on Music, and zoom on Label. Where the view is narrow, the tools get smaller in a fixed order.
- SFX and Music grids of 4, 6 or 8 columns, which the size of the view and the editor font choose.
- Map navigation with the wheel and the trackpad, zoom with Ctrl and the wheel, panning with the middle button or Space, and a minimap.
- An info bar of three lines that describes the selected sprite, block of sprites, map cell, area of cells, sound effect or sound effects, song or songs, or pattern. It writes each list once, with runs of numbers as ranges. It links to related items and gives a call to copy, such as `spr(32, x, y, 2, 2)` or `map(16, 4, x, y, 12, 6)`.
- A state for each sound effect, and songs found by following the patterns as PICO-8 0.2.7 plays them.
- Song colours taken from the first pattern of each song, with the next colour where the song before has the same one, so that a paste or a delete of a song leaves the colours of the other songs as they were.
- Sound tools on the SFX and Music tabs. Copy and Paste carry songs and sound effects, with the sound effects and instruments they need, from one cart to another, keeping their numbers where these are free, and Paste and Replace puts a copy in place of a song or of sound effects. Copy to Another Cart… pastes into another cart, whose view need not be open. In a `.p8`, sound effects and songs move by dragging, with Alt and the arrow keys, or with Move Earlier and Move Later, and Clear and Delete Song remove them. With PICO-8-LS 0.8.2 or later, the literal numbers of `sfx` and `music` calls follow a move. Each operation is one edit that its result in the info bar can undo, and a refusal says why and, where one step makes room, offers it as a button.
- A shared memory setting for each cart (Not set, Sprites or Map), which decides whether the view and the previews treat sprites 128 to 255 as map rows 32 to 63. It is kept in VS Code's workspace storage. While it is Not set, the cart view of a `.p8` takes the use that the calls in its code show, as PICO-8-LS 0.8.2 or later reports them, and says that the use comes from the code.
- Notices in place of what cannot be shown. The notice of a data section with a line that cannot be read names the line, and for a `.p8` offers Go to line. The notice of a file that is not a cart gives the reason, and for a `.p8` offers Open as text. A file that cannot be read shows the error. The Label tab of a cart without a label lists the steps that take one and offers Run in PICO-8.
- Previews in code. Pointing at the literal first argument of `spr`, `sfx` or `music` shows the facts of the sprite, sound effect, song or pattern that it names. Each preview has a Show in Cart View link. Previews work in `.p8` files and in the `.lua` files that a cart includes, where the carts of a `.lua` file are the `.p8` files of its folder that include it and, with PICO-8-LS 0.8.2 or later, the `.p8` files of the workspace, and those open in VS Code, that PICO-8-LS finds to include it, directly or through another included file.
- Run in PICO-8, an Export menu (HTML, binary, `.p8.png` and sprite sheet) and Show Code in the editor title bar of the cart view. For a `.p8.png`, Convert to .p8 is in its More Actions menu. PICO-8 runs, exports and converts the cart, and the Command Palette offers these actions too. Run in PICO-8 is also in the title bar of the text editor of `.p8` files. While PICO-8 Toolbox is active, it is in the title bar of `.lua` files too, where it runs the cart that includes the file. Run in PICO-8 and Convert to .p8 are also in the Explorer context menu.
- Select PICO-8…, which sets the path of the PICO-8 executable.
- An interface in English and Simplified Chinese. The Chinese is formal written Chinese in the register of VS Code's Simplified Chinese interface, with one term for each thing.
