# Changelog

This file lists the main changes in each version of PICO-8 Toolbox, in the style of [Keep a Changelog](https://keepachangelog.com/en/1.1.0/).

## Unreleased

### Added

- The Text tab takes text files, such as the story of a game in `.txt`, `.json` or `.lua`. The fonts of the cart then hold the characters in these files, and follow their changes.
- Exports to HTML and binaries take along the other carts that the game reads with `load` and `reload`, and the message after the export names them. The message after an export to `.p8.png` names the carts that it cannot take along.
- The guide to text explains the capacity of a cart and the memory of PICO-8, and shows how to store text in one cart, in one cart for each chapter, or in data carts.

### Changed

- Glyphs that do not fit in the code are kept in as many separate carts as they need, and exports to HTML and binaries take these carts along. An export to `.p8.png` still packs the glyphs into the blank data of the cart.
- The Text tab shows a cart as over its capacity only if no export can hold it. If only HTML and binary exports can, the info bar says by how much the text is too large for `.p8.png`.

## 0.2.0

### Changed

- The manual is now four documents: a tutorial, a guide to text, a guide to assets and a reference.
- The Text tab says about how many more characters of text the cart holds, in place of the bytes of the glyph data.
- The Text tab of a cart without a font, and the refusal of a font file, link to where to get a pixel font.
- The message that an export needs the cart's label has a button that runs the cart in PICO-8.
- The highlight of a sprite's cells on the map ends with Escape and with a selection of other cells.
- A drag no longer moves empty sprites or empty sound effects.
- The calls that a move, clear or paste did not check are a link in its result, which lists them.
- The info bar of an open image says how to import from it.

### Fixed

- On Windows, a cart in a folder or under a name with characters outside ASCII, such as Chinese ones, is no longer refused when it is run, exported or converted.
- The Text tab no longer says that the default font lacks a character that is written only after the code of another font.
- The label of the flag filter stays on one line in a narrow view.

## 0.1.1

### Changed

- A shorter description of the extension.

## 0.1.0

### Added

- A cart view of `.p8` and `.p8.png` files, with Sprites, Map, SFX, Music, Label and Text tabs and an info bar that gives a call to copy for each selection.
- Previews in code of the sprite, sound effect, song or pattern that the literal first argument of `spr`, `sfx` or `music` names, in `.p8` files and in the `.lua` files that a cart includes.
- Sound tools: copy, paste and replace of songs and sound effects between carts, and in a `.p8` moves, clears and deletes, which the literal numbers of `sfx` and `music` calls follow.
- Sprite and map tools: copy, paste, replace and clear of sprites and map regions between carts, and in a `.p8` moves of sprites, which the map and the literal numbers of the calls that use them follow.
- A use for each row of sprites that shares its memory with the map: sprites, map or other data.
- A Palette panel, which reads the display palette and the transparent colours from the code's `pal` and `palt` calls, tries other colours, writes them back to the code and keeps four presets.
- An Import from Image panel, which brings in sprites from PNG, GIF and BMP images, mapped to the cart's palette.
- Chinese and other text outside PICO-8's character set in `.p8` carts, drawn from pixel fonts by a generated file that follows the code. Exports hold the glyphs that the cart uses.
- Text that a save by PICO-8 rewrote in a cart's code is written back. The versions from before each write-back are kept for 30 days to compare and restore.
- Playing sound effects and songs, running, exporting (HTML, binary, `.p8.png` and sprite sheet) and converting through PICO-8, and Select PICO-8… to set its path.
- An interface in English and Simplified Chinese.
- PICO-8-LS, installed together with PICO-8 Toolbox.
