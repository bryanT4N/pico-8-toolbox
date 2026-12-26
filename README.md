<div align="center">

<img src="img/icon.png" alt="" width="128">

# PICO-8 Toolbox

English ｜ [简体中文](README.zh-CN.md)

[![VS Code 1.90+](https://img.shields.io/badge/VS_Code-1.90%2B-007ACC)](https://code.visualstudio.com/)
[![license MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

PICO-8 Toolbox is a Visual Studio Code extension for PICO-8 carts. It provides features that developers need but that aren't handy to use or achieve in the PICO-8 environment. With PICO-8 Toolbox, developers can view and edit every kind of asset, quickly copy and move assets between carts, and bring custom pixel fonts into a project with Chinese and other UTF-8 characters supported.

**[Install from the Visual Studio Marketplace](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-toolbox)**

![Two carts side by side. In garden.p8, sprites are selected in an image imported through Import from Image, its colours mapped to the cart's palette. In coin-cave.p8, the same sprites are pasted, with the Palette panel expanded and Undo in the info bar.](docs/images/two-carts.png)

## Features

- Running, exporting and converting of `.p8` and `.p8.png` files, and a cart view of them.
- The cart view shows the sprites, map, sound effects, music and label on separate tabs, and gives a call to copy for the selected part, such as `spr(3, x, y)`, `sfx(9)` or `music(0)`.
- Sprites, map regions, sound effects and songs can be copied, pasted and replaced within a cart and between carts. When assets move inside a project, the map and the numbers in calls such as `spr(3, x, y)` are updated automatically.
- Sprites can be selected and imported from PNG, GIF and BMP images, with palette tools to adjust the colour mapping by hand.
- Custom fonts with a line up to 16 px high, such as 12 px Chinese fonts, can be imported from TTF and other font files for use in a project, with a complete solution that includes a `print` close to the native one.

## Getting started

1. Install PICO-8 Toolbox from the Extensions view of VS Code or from the Marketplace. VS Code installs [PICO-8-LS](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls), a language server for PICO-8 Lua, together with it. PICO-8 Toolbox asks it for the calls in the code.
2. Open a `.p8.png` file, which opens in the cart view directly. For a `.p8` file, choose **Open Cart View** in the editor title bar.
3. To play sounds, run, export or convert, PICO-8 Toolbox needs PICO-8. It looks in the usual install locations. Where PICO-8 is elsewhere, choose **Select PICO-8…** in the message that it shows.

## Documentation

- [Your first line of Chinese text](docs/getting-started.md): start with an empty cart, show Chinese text in PICO-8, and export a web page.
- [Text guide](docs/text.md): choose a font and a size, lay out text, show dialogue one character at a time, estimate how much text a cart can hold, and use several carts.
- [Asset guide](docs/assets.md): find the number of an asset, copy assets between carts, move them, import sprites from an image, and change the palette.
- [Reference](docs/manual.md): the commands, the interface, the shortcuts, the rules and the limits.

## Requirements

- VS Code 1.90 or later.
- PICO-8, to play sounds, run, export and convert (untested on macOS and Linux). Viewing and editing a cart do not need it.

## Feedback

Report problems on [GitHub Issues](https://github.com/bryanT4N/pico-8-toolbox/issues).

## License

PICO-8 Toolbox is released under the [MIT license](LICENSE). It includes pngjs, whose notice is in [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md).
