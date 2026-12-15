<div align="center">

<img src="img/icon.png" alt="" width="128">

# PICO-8 Toolbox

English ｜ [简体中文](README.zh-CN.md)

[![VS Code 1.90+](https://img.shields.io/badge/VS_Code-1.90%2B-007ACC)](https://code.visualstudio.com/)
[![license MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

PICO-8 Toolbox is a Visual Studio Code extension for PICO-8 carts. It shows the sprites, map, sound effects and music of a cart beside its code, copies them between carts, and previews in the code the sprite or sound that a call such as `spr(3, x, y)` names.

**[Install from the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-toolbox)**

![The Map tab of the cart view: a level drawn from the cart's sprites, a minimap in the corner, and the selected cell with its mget call in the info bar](docs/images/map.png)

## Features

- A cart view of `.p8` and `.p8.png` files, with tabs for the sprites, map, sound effects, music and label.
- A call to copy for each selection, such as `spr(3, x, y)`, `sfx(9)` or `music(0)`.
- Previews of the sprite, sound effect or song that the number in a `spr`, `sfx` or `music` call names.
- Copy, paste and replace of sprites, map regions, sound effects and songs, within a cart and between carts.
- Moves of sprites, sound effects and songs inside a `.p8`, with the map and the numbers in calls such as `spr(3, x, y)` updated to match.
- Sprites and the map drawn in the palette that the code sets with `pal` and `palt`. Other colours can be tried in the view and written back to the code.
- Sprites imported from PNG, GIF and BMP images, mapped to the cart's palette.
- Chinese and other text that PICO-8's font lacks, in pixel fonts of any size with a line up to 16 pixels high, such as 12-pixel Chinese fonts.
- Such text is written in `print` calls as usual. A font is added once, and the code that draws the text is generated and kept up to date as the code changes.
- Playing sound effects and songs, running, exporting and converting through PICO-8.

## Getting started

1. Install PICO-8 Toolbox from the Extensions view of VS Code or from the Marketplace. VS Code installs [PICO-8-LS](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls), a language server for PICO-8 Lua, together with it. PICO-8 Toolbox asks it for the calls in the code.
2. Open a `.p8.png` file, which opens in the cart view directly. For a `.p8` file, choose **Open Cart View** in the editor title bar.
3. To play sounds, run, export or convert, PICO-8 Toolbox needs PICO-8. It looks in the usual install locations. Where PICO-8 is elsewhere, choose **Select PICO-8…** in the message that it shows.

The [manual](docs/manual.md) describes each part in full.

## Requirements

- VS Code 1.90 or later.
- PICO-8, sold by Lexaloffle Games, to play sounds, run, export and convert. Viewing and editing a cart do not need it.
- The use of PICO-8 is tested on Windows. On macOS and Linux it is untested.

## Known issues

- On Windows, PICO-8 cannot open a cart whose path has characters outside ASCII, such as Chinese characters. Rename or move the cart to run, export or convert it.

Report other problems on [GitHub Issues](https://github.com/bryanT4N/pico-8-toolbox/issues).

## License

PICO-8 Toolbox is released under the [MIT license](LICENSE). It includes pngjs, whose notice is in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
