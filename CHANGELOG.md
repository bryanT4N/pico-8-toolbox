# Changelog

This file lists the main changes in each version of PICO-8 Toolbox, in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## 0.1.0

### Added

- A cart view for `.p8` and `.p8.png` files. A `.p8.png` file opens in it by default. Open Cart View opens a `.p8` file, or the cart that includes a `.lua` file, in it beside the text editor.
- Sprites, Map, SFX, Music and Label tabs, with the details of the selected sprite, map cell, sound effect, pattern or song.
- A state for each sound effect, and songs found by following the patterns as PICO-8 0.2.7 plays them.
- A shared region setting for each cart (Sprites, Map or Not set), which decides whether the view and the previews treat the shared memory as map rows 32 to 63. It is kept in VS Code's workspace storage.
- Previews of the sprite, sound effect or song that the literal first argument of `spr`, `sfx` or `music` names, in `.p8` files and in the `.lua` files that a cart in the same folder includes.
- Show in Cart View, a link in each preview that selects the item in the cart view.
- Running a cart and converting a `.p8.png` to `.p8` with PICO-8, from the cart view, the Explorer context menu and the Command Palette.
- Exporting a cart with PICO-8 as HTML, a binary, a `.p8.png` or a sprite sheet, from the cart view.
- Select PICO-8…, which sets the path of the PICO-8 executable.
- An interface in English and Simplified Chinese.
