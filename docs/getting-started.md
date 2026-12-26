# Your first line of Chinese text

English ｜ [简体中文](getting-started.zh-CN.md)

This tutorial starts with an empty cart, shows 你好，世界 ("Hello, world" in Chinese) in PICO-8, and exports the cart as a web page. Text in other languages works in the same way, with a font that has their characters.

<p><img src="images/first-line-web.png" alt="A web page in a browser. The PICO-8 screen is dark blue, with 你好，世界 in white in the middle" width="440"></p>

You need:

- PICO-8
- VS Code with [PICO-8 Toolbox](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-toolbox) installed

## 1. Download a pixel font

PICO-8 has no Chinese characters of its own. They come from a pixel font. This tutorial uses [Fusion Pixel Font](https://github.com/TakWolf/fusion-pixel-font), which is free for commercial works.

1. Download the [12-pixel monospaced version](https://github.com/TakWolf/fusion-pixel-font/releases/download/2026.11.10/fusion-pixel-font-12px-monospaced-ttf.woff2-v2026.11.10.zip) of Fusion Pixel Font. The file is about 7 MB.
2. Extract the downloaded file. The tutorial uses `fusion-pixel-12px-monospaced-zh_hans.ttf.woff2`, which has the characters of Simplified Chinese.

## 2. Create a cart

1. Start PICO-8 and enter these two commands. The first saves the empty cart `hello.p8`, and the second opens the folder that holds it.

   ```
   save hello
   folder
   ```

2. Close PICO-8, and open `hello.p8` in VS Code.

The editor shows three lines. The last one is `__lua__`, and the code starts on the line after it.

## 3. Add the font

1. Click the **Open Cart View** icon in the editor title bar. The cart view opens beside the code. An icon shows its name when you point at it.
2. In the cart view, select the **Text** tab, click **Add Font…**, and choose the font file from step 1.

The font appears on the **Text** tab, and the code has a new line, `#include hello.text.lua`. The info bar tells about how much more text the cart can hold.

## 4. Show text

1. Enter this code after the `#include` line, and press Ctrl+S to save it.

   ```lua
   function _draw()
    cls(1)
    print("你好，世界",34,58,7)
   end
   ```

2. Click the **Run in PICO-8** icon in the editor title bar. If VS Code reports that it did not find PICO-8, click **Select PICO-8…** and choose the program file of PICO-8.

<p><img src="images/first-line.png" alt="On the left, the code of hello.p8. On the right, the Text tab of the cart view, which lists the added font" width="880"></p>

PICO-8 starts and shows 你好，世界 in white in the middle of a dark blue screen. Each character is 12 pixels wide, so the five characters are 60 pixels wide. On the screen of 128 pixels, text of that width is centred when it starts at x = 34.

From now on, when you write a new character in the code, PICO-8 Toolbox automatically adds the picture of the character to the cart.

## 5. Export a web page

A cart needs a label, which is its cover picture, before you can export it as a web page.

1. In the PICO-8 window that runs the cart, press Ctrl+7 to take the current screen as the label. Then press Ctrl+S to save the cart.
2. In VS Code, go back to the cart view, click the **Export** icon in its title bar, and choose **Export HTML…**. Save the page under the suggested name.
3. In the message that follows, click **Show in Folder**. Open `hello.html` in a browser, and click the play button on the page.

The page shows the same picture as PICO-8. The two files `hello.html` and `hello.js` are the complete work. Players do not install the font, PICO-8, or PICO-8 Toolbox.

## Next steps

- [Text guide](text.md): choose a font and a size, lay out text, show dialogue one character at a time, and store text in one or more carts.
- [Asset guide](assets.md): find the number of an asset, copy assets between carts, move them, and import sprites from an image.
- [Reference](manual.md): the interface, the shortcuts, the rules, and the limits.
