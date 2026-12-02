# Changelog

This file lists the main changes in each version of PICO-8 Toolbox, in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.1.0

### Added

- A cart view for `.p8` and `.p8.png` files. A `.p8.png` file opens in it by default. Open Cart View opens a `.p8` file, or the cart that includes a `.lua` file, in it beside the text editor.
- Sprites, Map, SFX, Music and Label tabs, each of which works in a view of 480 × 400 pixels and shows no scrollbar.
- A flag filter, a grid and zoom on the Sprites and Map tabs, a filter by state on the SFX tab, a chip for each song on the Music tab, and zoom on the Label tab.
- Map navigation with the wheel and the trackpad, zoom with Ctrl and the wheel, panning with the middle button or Space, and a minimap.
- An info line that describes the selected sprite, block of sprites, map cell, area of cells, sound effect, song or pattern, with links to related items and a call to copy, such as `spr(32, x, y, 2, 2)` or `map(16, 4, x, y, 12, 6)`.
- A state for each sound effect, and songs found by following the patterns as PICO-8 0.2.7 plays them.
- A shared memory setting for each cart (Not set, Sprites or Map), which decides whether the view and the previews treat sprites 128 to 255 as map rows 32 to 63. It is kept in VS Code's workspace storage.
- Notices in place of what cannot be shown: a data section with a line that cannot be read, with the line and, for a `.p8`, Go to line; a file that is not a cart, with Open as text for a `.p8`; a file that cannot be read; and the label of a cart without one, with the steps that take a label and Run in PICO-8.
- Previews in code of the sprite, sound effect, song or pattern that the literal first argument of `spr`, `sfx` or `music` names, with the facts of the info line and a Show in Cart View link, in `.p8` files and in the `.lua` files that a cart in the same folder includes.
- Run in PICO-8, an Export menu (HTML, binary, `.p8.png` and sprite sheet) and Show Code in the editor title bar of the cart view, and Convert to .p8 for a `.p8.png`, each also in the Command Palette. PICO-8 runs, exports and converts the cart. Run in PICO-8 is also in the title bar of `.p8` files and of the `.lua` files that a cart includes, and Run in PICO-8 and Convert to .p8 are in the Explorer context menu.
- Select PICO-8…, which sets the path of the PICO-8 executable.
- An interface in English and Simplified Chinese.
