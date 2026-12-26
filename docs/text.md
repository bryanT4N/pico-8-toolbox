# Text guide

English ｜ [简体中文](text.zh-CN.md)

This guide shows how to use Chinese text in a PICO-8 game. If your cart has no font yet, first follow [Your first line of Chinese text](getting-started.md). The same steps apply to Japanese, Korean, Russian and other text that PICO-8 cannot show.

- [Get a font](#fonts)
- [Choose a size](#choose-a-size)
- [Lay out text](#lay-out-text)
- [Show dialogue one character at a time](#show-dialogue-one-character-at-a-time)
- [Use several fonts](#use-several-fonts)
- [Estimate the room for text](#estimate-the-room-for-text)
- [Use several carts](#use-several-carts)
- [Draw long text faster](#draw-long-text-faster)
- [Keep the files and publish the game](#keep-the-files-and-publish-the-game)
- [Solve common problems](#solve-common-problems)

<a id="fonts"></a>

## Get a font

**Add Font…** takes pixel fonts in the TTF, OTF, WOFF, WOFF2, BDF and PCF formats, with a line up to 16 pixels high. These fonts have been tested in PICO-8 Toolbox. Their sizes are in pixels:

| Font | Sizes | Characters | License |
| --- | --- | --- | --- |
| [Fusion Pixel Font](https://github.com/TakWolf/fusion-pixel-font/releases/latest) | 8, 10, 12 | Simplified Chinese, Traditional Chinese, Japanese, Korean, and at 12 pixels also Russian | OFL 1.1 |
| [BoutiqueBitmap9x9](https://github.com/scott0107000/BoutiqueBitmap9x9/releases/latest) | 10 | Simplified Chinese, Traditional Chinese, Japanese, Russian | OFL 1.1 |
| [Cubic 11](https://github.com/ACh-K/Cubic-11/tree/main/fonts/ttf) | 12 | Traditional Chinese, common Simplified Chinese, Japanese, Russian | OFL 1.1 |
| [Zpix](https://github.com/SolidZORO/zpix-pixel-font/releases/latest) | 12 | Simplified Chinese, Traditional Chinese, Japanese, Russian | Commercial use needs a paid license |
| [Galmuri](https://github.com/quiple/galmuri/releases/latest) | 8, 10, 12 | Korean, Japanese | OFL 1.1 |
| [GNU Unifont](https://unifoundry.com/unifont/) | 16 | Most of the world's scripts | OFL 1.1 or GPL 2 |

OFL 1.1 allows the use of a font in commercial works. Before you publish your work, read the license of the font that you use.

If you have no special requirement, use Fusion Pixel Font at 12 pixels. The names of the archives on its download page tell them apart:

- `8px`, `10px` and `12px` are the sizes.
- `monospaced` is the version with characters of equal width. At 12 pixels, 10 lines fit on a screen. `proportional` is the version with characters of different widths. Its lines are higher, and at 12 pixels 8 lines fit on a screen.
- `ttf.woff2` is a file format. Archives of this format are smaller.

The font files in an archive differ in the forms of the characters. `zh_hans` is for Simplified Chinese, `zh_hant`, `zh_tw` and `zh_hk` are for Traditional Chinese, `ja` is for Japanese, and `ko` is for Korean.

The download page of GNU Unifont lists several files. Use `unifont-<version>.otf`.

A font can lack a few characters. If the code uses characters that a font lacks, the font has a warning mark on the **Text** tab. Select the font, and the info bar lists these characters.

## Choose a size

<p><img src="images/font-sizes.png" alt="The Chinese words for the key of the library in fonts of 8, 10, 12 and 16 pixels" width="384"></p>

| Size | Columns × rows on a screen | Suitable for |
| --- | --- | --- |
| 8 pixels | 16 × 16 | Labels and short words. Characters with many strokes are hard to read |
| 10 pixels | 12 × 12 | Body text that does not fit at 12 pixels |
| 12 pixels | 10 × 10 | Dialogue and descriptions |
| 16 pixels | 8 × 8 | Titles |

With a font of 8 to 12 pixels, a cart holds about the same amount of text, so choose the size that you can read well. With a font of 16 pixels, it holds about a fifth less.

## Lay out text

### Centre text

`print` returns the x coordinate of the right end of the text. Draw the text outside the screen once to get its width, and then draw it in the middle of the screen:

```lua
function print_center(s,y,c)
 local w=print(s,0,-128)
 print(s,64-w/2,y,c)
end
```

### Break lines and write vertically

`\n` starts a new line. If you write `\n` after every character, the text is vertical:

```lua
print("外面的雪下了\n三天三夜。",4,4,7)
print("春\n眠\n不\n觉\n晓",112,4,7)
```

If you write `\^r` and a character at the start of the text, the text wraps by itself at a given position. `\^ru` wraps the text at x = 120. The character `u` stands for 30, and each unit is 4 pixels:

```lua
print("\^ru外面的雪下了三天三夜，炉子上有热汤。",4,4,7)
```

This wrap can put a punctuation mark at the start of a line. For dialogue and descriptions, set each line break with `\n`.

### Change the colour

`\f` and the number of a colour change the colour of the text that follows:

```lua
print("获得 \f9金币\f7 十枚",4,4,7)
```

### Enlarge and outline text

`\^w\^t` at the start of the text makes it twice as wide and twice as high. `\^w` alone makes it wider, and `\^t` alone makes it higher.

To give the text an outline of one pixel, write `\^o`, a colour and `ff` at its start. The colour is one hexadecimal digit. For example, `\^o8ff` draws a red outline:

```lua
print("\^w\^t藏书阁",28,12,10)
print("\^o0ff外面的雪下了",22,52,7)
print("\^w\^t\^o8ff藏书阁",28,80,7)
```

### Combine text and numbers

Write the text and the number in the same `print` call. Both then have the same font and the same baseline:

```lua
print("金币："..coins,4,4,10)
```

PICO-8 draws text that has only English letters, digits and symbols in its own font, as it did before you added a font. To use the added font for such text, write `\^f1` at its start.

## Show dialogue one character at a time

![Text appears in a dialogue box one character at a time, and then the next page takes its place](images/dialogue.gif)

This code shows two pages of dialogue. The ❎ button goes to the next page:

```lua
pages={
 "你终于醒了。\n外面的雪下了\n三天三夜。",
 "炉子上有热汤。\n先喝一碗吧。",
}
page,shown=1,0

-- the first n characters of s
function first(s,n)
 local i=1
 while n>=1 and i<=#s do
  repeat i+=1 until (ord(s,i) or 0)&0xc0!=0x80
  n-=1
 end
 return sub(s,1,i-1)
end

function _update()
 shown+=.5 -- 15 characters a second
 if (btnp(❎) and page<#pages) page+=1 shown=0
end

function _draw()
 cls(1)
 rectfill(3,84,124,125,0)
 rect(3,84,124,125,6)
 print("\^f1"..first(pages[page],shown),8,87,7)
end
```

`#s` and `sub` count bytes, and a Chinese character takes three bytes. The function `first` goes to the first byte of the next character at each step, so the text never ends in half a character. The text can contain control codes such as `\f9` and `\^f2`.

In the `print` call, `\^f1` keeps the dialogue in the added font. Without it, dialogue that starts with a digit, an English letter or an ellipsis starts in PICO-8's own font. The font then changes at the first Chinese character.

If the game does not have to run while the text appears, write `\^d2` at the start of the text. PICO-8 then pauses for 2 frames after each character:

```lua
print("\^d2你终于醒了。",4,4,7)
```

For Japanese text, `\^d` is the better choice. A kana takes only one byte in PICO-8, so the function `first` can show several kana at the same time.

## Use several fonts

For example, to show body text in a font of 12 pixels and titles in a font of 16 pixels:

1. Add the font of the body text first, and then the font of the titles. The font that you add first is the default font. Its code is `\^f1`, and the code of the second font is `\^f2`.
2. On the **Text** tab, select the font of the titles. In the **More Actions…** menu at the right end of the info bar, choose **Only the Characters Written After \\^f2**. Without this setting, a font holds all the characters that the cart uses and takes more room.
3. Write `\^f2` before the title. The code of a font applies only to this `print` call, and text without a code uses the default font:

   ```lua
   print("\^f2第一章",40,20,7)
   print("山路",52,44,7)
   ```

The same text can change its font several times. `\^f0` is PICO-8's own font. The second font adds about 100 tokens to the code.

## Estimate the room for text

The info bar of the **Text** tab tells about how many more characters the cart can hold. This number changes with the code and the assets. With a font of 12 pixels, a cart holds at least the following amount in every export format. The room for the glyphs is taken into account:

| Cart | Characters that fit, about |
| --- | --- |
| Almost empty | 7,000 |
| Half of the code and half of the assets used | 3,300 |
| Three quarters of the code and of the assets used | 1,600 |

The text takes two kinds of room:

- **The text** takes part of the code's capacity. PICO-8 counts the size after compression, which is about 2 bytes for each character. Repeated characters count too. 1,000 characters take about an eighth of the code's capacity.
- **The glyphs** are counted by different characters. Each is stored once, in about 12 bytes at 12 pixels. A text of 1,000 characters has about 230 to 340 different characters, and a text of 5,000 characters has about 550 to 930. If the code does not have enough capacity, PICO-8 Toolbox stores the glyphs in a separate cart. An export to `.p8.png` stores them in blank sprites, map and sound effects instead.

The code that draws the text takes another 695 tokens and a tenth of the code's capacity. Styles such as outlined or enlarged text take more tokens. See [Tokens](manual.md#tokens) in the reference.

If there is not enough room, first shorten the text and the code. If there is still not enough room, the next step depends on the format of your export:

- **Web page or binaries.** [Use several carts](#use-several-carts).
- **`.p8.png`.** Reduce the room that the glyphs take, in this order: let the second font hold only the characters written after its code, replace rare characters with characters that the text uses already, and leave sprites, map or sound effects blank.

## Use several carts

If one cart cannot hold all your text, divide the text among several carts. The exported web page and binaries contain all the carts that the game reads, up to 31. This number includes the carts that hold glyphs. A `.p8.png` can contain only one cart.

Choose a way by how the text appears in the game:

| Text | Way |
| --- | --- |
| Text that appears in order, such as the story of each chapter | [Make one cart for each chapter](#make-one-cart-for-each-chapter) |
| Text of which any part can appear at any time, such as quiz questions | [Store the text in a data cart](#store-the-text-in-a-data-cart) |

You do not need to arrange the glyphs. If the code does not have enough capacity, PICO-8 Toolbox stores the glyphs in a separate cart, or in several if one is not enough.

### Make one cart for each chapter

1. Write the code that all chapters share into a `.lua` file. Include this file in each cart with `#include`.
2. Add the font to each cart.
3. Use `load` to go to the next chapter. The third argument is the data for that chapter, such as the number of lives and coins:

   ```lua
   load("chapter2.p8",nil,hp..","..coins)
   ```

4. At the start of the next chapter, use `stat(6)` to get the data. If you run this chapter on its own, there is no data, and the first line sets the values:

   ```lua
   hp,coins=3,0
   if (stat(6)!="") hp,coins=unpack(split(stat(6)))
   ```

5. Export the cart of the first chapter. The exported game contains all the later chapters.

When you run the game in PICO-8, `load` finds only carts that are in PICO-8's own folder of carts, so keep the folder of your project there. To open PICO-8's folder of carts, type `folder` in PICO-8.

### Store the text in a data cart

A data cart holds about 5,700 Chinese characters.

1. In the folder of the game's cart, make a file `story.lua`. Write the text into it, with one paragraph on each line:

   ```lua
   story=[[外面的雪下了三天。
   炉子上有热汤。
   先喝一碗吧。]]
   ```

2. Open the cart view of the game's cart. On the **Text** tab, click **Add Text File…** and choose `story.lua`. All the characters in this file then have glyphs, and the glyphs are updated with the file.
3. In the same folder, make a cart `pack.p8` with the following code. Then click **Run in PICO-8** in the editor title bar. PICO-8 stores the text in `story.p8` in the same folder, and makes this cart if it does not exist. Run `pack.p8` again each time you change `story.lua`:

   ```lua
   #include story.lua

   function pack(text,name)
    assert(#text<=17150,name..": text too long")
    poke2(0x8000,#text)
    for i=1,#text do
     poke(0x8001+i,ord(text,i))
    end
    cstore(0,0x8000,#text+2,name)
    print(name..": "..#text.." bytes")
   end

   pack(story,"story.p8")
   ```

4. Read the text in the game. `lines[1]` is the first paragraph:

   ```lua
   function read_lines(name)
    reload(0x8000,0,0x4300,name)
    local s,n="",%0x8000
    for i=0,n-1,4096 do
     s..=chr(peek(0x8002+i,min(4096,n-i)))
    end
    return split(s,"\n",false)
   end

   lines=read_lines("story.p8")
   ```

If the text does not fit in one data cart, divide it into several files, such as `story1.lua` with the variable `story1` and `story2.lua` with the variable `story2`. Add all the files on the **Text** tab. In `pack.p8`, include all the files and store each one:

```lua
pack(story1,"story1.p8")
pack(story2,"story2.p8")
```

One `pack.p8` can include up to three full files. For more files, make another cart like it. A full data cart takes about 100 KB of Lua memory after the game reads it, and there are only 2 MB in all. Read one data cart when you need it, as in `lines=read_lines("story"..n..".p8")`.

## Draw long text faster

In a game at 60 frames per second, a Chinese character takes about 0.4% of a frame to draw. Short text needs no special care. A full screen of text takes about 40%. You can draw it once, and then copy it to the screen in every frame:

```lua
function _init()
 poke(0x5f55,0xa0) -- draw to the memory from 0xa000
 cls()
 print("外面的雪下了三天，\n炉子上有热汤。",8,2,7)
 poke(0x5f55,0x60) -- draw to the screen again
end

function _draw()
 cls(1)
 memcpy(0x6000+90*64,0xa000,28*64) -- copy 28 lines to line 90 of the screen
end
```

## Keep the files and publish the game

- PICO-8 Toolbox makes the file `<cart>.text.lua` beside the cart and updates it with the code. A cart with much text also has `<cart>.text.p8`, which holds glyphs. If more room is needed, `<cart>.text2.p8` and `<cart>.text3.p8` follow. When you move or copy the cart, move or copy these files with it. Under version control, commit them with the cart. When you rename the cart, they keep their names.
- PICO-8's code editor shows Chinese characters as other symbols, and a save in PICO-8 also changes them in the cart file. PICO-8 Toolbox restores the characters by itself, so you can edit assets in PICO-8 and save as usual. If VS Code was not running at the time, it restores them when you next open the project or the cart.
- On another computer, the text that the cart has already shows without the font. New characters need the font file. Put the font file in the folder of the project, and PICO-8 Toolbox finds it by itself.
- To publish the game, use the **Export** icon in the title bar of the cart view. A cart needs a label before you can export it as a web page or as binaries. See [Your first line of Chinese text](getting-started.md#5-export-a-web-page). The exported web page, binaries and `.p8.png` contain the glyphs, and you can publish them without any other file. PICO-8's own `export` command leaves out the glyphs in `<cart>.text.p8`.
- If the game reads other carts, the exported web page and binaries contain these carts too. The result of the export lists their names.

## Solve common problems

| Problem | Cause | Solution |
| --- | --- | --- |
| A character does not show | The font does not have the character | Select the font on the **Text** tab to see the characters that it lacks. Use another character or another font |
| A character made by `chr` or read from a data cart does not show | Only characters in the strings of the code or in a text file that you added have glyphs | Write the characters that you use into any string, or add a text file with these characters on the **Text** tab |
| Shortened text ends in wrong characters | `sub` counts bytes and has cut a character | Use the function `first` from this guide |
| Chinese in the pause menu shows as other symbols | PICO-8 draws the text of `menuitem` in its own font | Use English in that menu, or draw your own menu in the game |
