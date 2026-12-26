# Text guide

English ｜ [简体中文](text.zh-CN.md)

This guide shows how to use Chinese text in a PICO-8 game. If your cart has no font yet, first complete the tutorial [Your first line of Chinese text](getting-started.md). The steps in this guide also apply to Japanese, Korean, Russian, and other text that PICO-8 cannot show. The sections describe the differences.

- [Get a font](#fonts)
- [Choose a size](#choose-a-size)
- [Lay out text](#lay-out-text)
- [Show dialogue one character at a time](#show-dialogue-one-character-at-a-time)
- [Use several fonts](#use-several-fonts)
- [Store text and glyphs](#store-text-and-glyphs)
- [Draw long text faster](#draw-long-text-faster)
- [Keep the files and publish the game](#keep-the-files-and-publish-the-game)
- [Solve common problems](#solve-common-problems)

<a id="fonts"></a>

## Get a font

**Add Font…** takes pixel fonts in the TTF, OTF, WOFF, WOFF2, BDF, and PCF formats. The line height can be at most 16 pixels. The following fonts have been tested in PICO-8 Toolbox. Their sizes are in pixels:

| Font | Sizes | Characters | License |
| --- | --- | --- | --- |
| [Fusion Pixel Font](https://github.com/TakWolf/fusion-pixel-font/releases/latest) | 8, 10, 12 | Simplified Chinese, Traditional Chinese, Japanese, Korean, and at 12 pixels also Russian | OFL 1.1 |
| [BoutiqueBitmap9x9](https://github.com/scott0107000/BoutiqueBitmap9x9/releases/latest) | 10 | Simplified Chinese, Traditional Chinese, Japanese, Russian | OFL 1.1 |
| [Cubic 11](https://github.com/ACh-K/Cubic-11/tree/main/fonts/ttf) | 12 | Traditional Chinese, common Simplified Chinese, Japanese, Russian | OFL 1.1 |
| [Zpix](https://github.com/SolidZORO/zpix-pixel-font/releases/latest) | 12 | Simplified Chinese, Traditional Chinese, Japanese, Russian | Commercial use needs a paid license |
| [Galmuri](https://github.com/quiple/galmuri/releases/latest) | 8, 10, 12 | Korean, Japanese | OFL 1.1 |
| [GNU Unifont](https://unifoundry.com/unifont/) | 16 | Most of the world's scripts | OFL 1.1 or GPL 2 |

OFL 1.1 allows the use of a font in commercial games. Before you publish your game, read the license of the font that you use.

If you have no special requirement, use Fusion Pixel Font at 12 pixels. The names of the archives on its download page have these parts:

- `8px`, `10px`, and `12px` are the sizes.
- `monospaced` is the version with characters of fixed width. At 12 pixels, 10 lines fit on a screen. `proportional` is the version with characters of different widths. Its lines are taller, so 8 lines fit on a screen at 12 pixels.
- `ttf.woff2` is a file format. Archives of this format are smaller.

The font files in an archive are for different languages. `zh_hans` is for Simplified Chinese. `zh_hant`, `zh_tw`, and `zh_hk` are for Traditional Chinese. `ja` is for Japanese, and `ko` is for Korean.

The download page of GNU Unifont lists several files. Use `unifont-<version>.otf`.

A font can lack a few characters. If a font lacks characters that the cart uses, the font has a warning icon on the **Text** tab. Select the font, and the info bar lists the missing characters.

## Choose a size

<p><img src="images/font-sizes.png" alt="The Chinese words for 'the key to the library' in fonts of 8, 10, 12, and 16 pixels" width="384"></p>

| Size | Columns × rows on a screen | Suitable for |
| --- | --- | --- |
| 8 pixels | 16 × 16 | Short words in the game's interface. Characters with many strokes are hard to read |
| 10 pixels | 12 × 12 | Body text that does not fit on one screen at 12 pixels |
| 12 pixels | 10 × 10 | Dialogue and descriptions |
| 16 pixels | 8 × 8 | Titles |

With a font of 8, 10, or 12 pixels, a cart holds about the same number of characters. Choose one of these sizes by how clear its characters are. With a font of 16 pixels, a cart holds about a fifth fewer characters.

## Lay out text

### Centre text

`print` returns the x coordinate of the right end of the text. First draw the text outside the screen to get its width. Then use the width to draw the text in the middle of the screen:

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

To wrap text automatically, write `\^r` and one character at the start of the text. This character stands for the position where the text wraps, in units of 4 pixels. For example, `u` stands for 30 units, so `\^ru` wraps the text at x = 120:

```lua
print("\^ru外面的雪下了三天三夜，炉子上有热汤。",4,4,7)
```

An automatic line break can put a punctuation mark at the start of a line. In dialogue and descriptions, set the line breaks with `\n`.

### Change the colour

`\f` and the number of a colour change the colour of the text that follows:

```lua
print("获得 \f9金币\f7 十枚",4,4,7)
```

### Enlarge and outline text

`\^w\^t` at the start of the text makes the text twice as wide and twice as tall. `\^w` alone makes it wider, and `\^t` alone makes it taller. With `\^w\^t`, a character in a font of 16 pixels is 32 × 32 pixels, which is suitable for titles.

An outline of one pixel needs three parts at the start of the text: `\^o`, the colour of the outline, and `ff`. The colour is one hexadecimal digit. For example, `\^o8ff` draws a red outline:

```lua
print("\^w\^t藏书阁",28,12,10)
print("\^o0ff外面的雪下了",22,52,7)
print("\^w\^t\^o8ff藏书阁",28,80,7)
```

### Combine Chinese characters and numbers

Write the Chinese characters and the numbers in the same `print` call. Both then have the same font and the same baseline:

```lua
print("金币："..coins,4,4,10)
```

PICO-8's own font draws text that has only English letters, digits, and symbols, as it did before you added a font. To use the added font for such text, write `\^f1` at its start.

### Draw a button

In the monospaced version of Fusion Pixel Font, each character has one empty column of pixels on its right and one empty row above it. When you draw the background, take these empty pixels into account. The text then has the same distance to all four sides of the background. The following code is for a font of 12 pixels:

```lua
function button(s,x,y,c)
 local r=print(s,x,-128)
 rectfill(x-4,y-3,r+2,y+15,c) -- 4 pixels on each side
 print(s,x,y,7)
end
```

For a font of 10 pixels, change `y+15` to `y+13`, and for a font of 8 pixels, to `y+11`. Do not start or end the text of a button with a punctuation mark. The strokes of a punctuation mark take only half the width of a character, and the other half is empty. With such a mark, the distances to the left and right sides are not equal.

## Show dialogue one character at a time

![Text appears in a dialogue box one character at a time, and then the next page takes its place](images/dialogue.gif)

The following code shows two pages of dialogue. Press ❎ to go to the next page:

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

`#s` and `sub` count bytes, and a Chinese character takes three bytes. At each step, the function `first` goes to the first byte of the next character, so it never cuts a Chinese character. The text can contain control codes, such as `\f9` and `\^f2`.

In the `print` call, `\^f1` keeps the dialogue in the added font at all times. Without `\^f1`, dialogue that starts with a digit, an English letter, or an ellipsis first shows in PICO-8's own font. It changes to the added font when the first Chinese character appears.

If the game does not have to run while the text appears, write `\^d2` at the start of the text. PICO-8 then pauses for 2 frames after each character:

```lua
print("\^d2你终于醒了。",4,4,7)
```

For Japanese text, use `\^d`. A kana takes only one byte in PICO-8, so the function `first` can show adjacent kana at the same time.

## Use several fonts

The following steps show body text in a font of 12 pixels and titles in a font of 16 pixels:

1. First add the font of the body text, and then add the font of the titles. The font that you add first is the default font, and its code is `\^f1`. The code of the second font is `\^f2`.
2. On the **Text** tab, select the font of the titles. In the **More Actions…** menu at the right end of the info bar, choose **Only the Characters Written After \\^f2**. Without this setting, a font contains all the characters that the cart uses, and takes more room.
3. Write `\^f2` before the title. The code of a font applies only to the `print` call that contains it. Text with Chinese characters but without the code of a font uses the default font:

   ```lua
   print("\^f2第一章",40,20,7)
   print("山路",52,44,7)
   ```

One text can change its font several times. `\^f0` stands for PICO-8's own font. The second font adds about 100 tokens to the cart.

## Store text and glyphs

A game needs two kinds of data to show Chinese characters. The **text** is the words of the game. You write it in the strings of the code, or you store it in other carts. The **glyphs** are the pictures of the characters. The glyph of each different character is stored only once. PICO-8 Toolbox stores the glyphs automatically, and you choose where to store the text.

### Carts and memory

PICO-8 reads a cart into memory and then runs the game. Carts and memory have the following capacities:

| Place | Capacity | Content |
| --- | --- | --- |
| Code of a cart | 15,616 bytes after compression | The program and the text, and also the glyphs if there is enough capacity |
| Assets of a cart | 17,152 bytes | Sprites, map, sound effects, and music |
| Base RAM | 64 KB | The assets of the current cart, the screen, and the draw state. The game can use the 32 KB from 0x8000 to 0xffff for its own data |
| Lua RAM | 2 MB | The program and all variables, which include the text and the glyphs |

The number of characters is limited by the capacity of the carts, not by the capacity of the memory. Lua RAM is as large as 64 carts, so it can hold the text of several carts at the same time.

A game can use another cart in two ways:

- **`reload`** copies the assets of another cart into base RAM, and the current program continues. A cart that stores text in the place of its assets is called a data cart. The game copies the text to 0x8000, converts it to a string, and keeps the string in a variable. It then reads the next data cart in the same way.
- **`load`** ends the current program and runs another cart. All variables are cleared, so the game passes the data that the next cart needs as an argument.

When the game starts, it reads all the glyphs into Lua RAM. 1,000 glyphs at 12 pixels take about 150 KB and about 1 second, and the screen freezes during this time. If the text has many different characters, draw a loading screen before the `#include` line. At that point the game has not read the glyphs yet, so the loading screen can use only PICO-8's own characters:

```lua
cls(1)
print("loading...",44,61,6)
flip()
#include game.text.lua
```

### Choose where to store the text

The room that the code and the assets take decides whether one cart can hold all the text. If the code and the assets each take half of their capacity, a cart holds about 3,300 characters. For other cases, see [Use one cart](#use-one-cart).

| Text | Place of the text | What to do | Export formats |
| --- | --- | --- | --- |
| One cart can hold the text | The code of the game's cart | [Use one cart](#use-one-cart) | Web page, binaries, and `.p8.png` |
| One cart cannot hold the text, and the text appears in order, as in a story with chapters | The code of the cart for each chapter | [Make one cart for each chapter](#make-one-cart-for-each-chapter) | Web page and binaries |
| One cart cannot hold the text, and the game can need any part of it at any time, as in a quiz or a bestiary | Data carts | [Use data carts](#use-data-carts) | Web page and binaries |

In all three cases, PICO-8 Toolbox automatically stores the glyphs in separate carts if the code does not have enough capacity for them. These carts are called glyph carts. The exported web page and binaries contain all the carts that the game reads. The game can read at most 31 carts, which include the glyph carts. A `.p8.png` can contain only one cart, so glyphs that do not fit in the code go into blank sprites, map, and sound effects instead.

### Use one cart

Write the text directly in the code. The info bar of the **Text** tab shows how many more characters you can write, as in "room for about 6,900 more characters of text". The number changes with the code and the assets. With a font of 12 pixels, you can write the following number of characters. The numbers apply to every export format, and they take the room for the glyphs into account:

| Cart | Approximate number of characters |
| --- | --- |
| Almost empty | 7,000 |
| The code and the assets each take half of their capacity | 3,300 |
| The code and the assets each take three quarters of their capacity | 1,600 |

The text, the glyphs, and the code that draws the text take the following room:

- **Text.** The size after compression counts, which is about 2 bytes for each character. Repeated characters count too. 1,000 characters take about an eighth of the code's capacity.
- **Glyphs.** Only different characters count. Each glyph at 12 pixels takes about 12 bytes. A text of 1,000 characters has about 230 to 340 different characters, and a text of 5,000 characters has about 550 to 930.
- **Code that draws the text.** It takes 695 tokens and a tenth of the code's capacity. Outlined text, enlarged text, and other styles take more tokens. See [Tokens](manual.md#tokens) in the reference.

If there is not enough room, do the following in this order:

1. Shorten the text and the code.
2. Set the second font to **Only the Characters Written After \\^f2**. See [Use several fonts](#use-several-fonts).
3. Replace rare characters with characters that the text already uses.
4. If you export to `.p8.png`, keep some sprites, map cells, or sound effects blank for the glyphs.

### Make one cart for each chapter

When you run the game in PICO-8, `load` can read only carts in PICO-8's folder of carts. Keep the folder of your project there. To open PICO-8's folder of carts, type `folder` in PICO-8.

1. Write the code that all chapters share into a `.lua` file. Include this file in each cart with `#include`.
2. Add the font to each cart.
3. Use `load` to go to the next chapter. The third argument is the data for the next chapter, such as the player's health and coins:

   ```lua
   load("chapter2.p8",nil,hp..","..coins)
   ```

4. At the start of the code of the next chapter, use `stat(6)` to get the data. If you run this chapter directly, there is no data, and the variables keep their initial values:

   ```lua
   hp,coins=3,0
   if (stat(6)!="") hp,coins=unpack(split(stat(6)))
   ```

5. Export the cart of the first chapter. The exported game contains the later chapters.

### Use data carts

A data cart holds about 5,700 Chinese characters.

1. In the folder of the game's cart, make the file `story.lua`. Write the text into it, with one paragraph on each line:

   ```lua
   story=[[外面的雪下了三天。
   炉子上有热汤。
   先喝一碗吧。]]
   ```

2. Open the cart view of the game's cart. On the **Text** tab, click **Add Text File…** and choose `story.lua`. PICO-8 Toolbox then makes glyphs for the characters in `story`, and updates them automatically when the file changes.
3. In the same folder, make the cart `pack.p8`. Write the following code into it:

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

   Click **Run in PICO-8** in the editor title bar. PICO-8 stores the text in `story.p8` in the same folder, and makes this cart if it does not exist. Each time you change `story.lua`, run `pack.p8` again.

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

If the text is larger than one data cart, divide it into several files. For example, `story1.lua` has the variable `story1`, and `story2.lua` has the variable `story2`. Add all the files on the **Text** tab. In `pack.p8`, include all the files with `#include`, and store the text of each file in its own data cart:

```lua
pack(story1,"story1.p8")
pack(story2,"story2.p8")
```

If the text of each file fills a data cart, one `pack.p8` can include at most three files. For more files, make another cart that stores the other files in the same way.

Read all the data carts when the game starts. If the game reads a data cart later, PICO-8 can pause. In tests with an exported web page, the longest pause was about 2 seconds. After the game reads a full data cart, its text takes 20 to 45 KB of Lua RAM. `stories[2][1]` is the first paragraph of the second file:

```lua
stories={}
for n=1,2 do
 stories[n]=read_lines("story"..n..".p8")
end
```

## Draw long text faster

In a game at 60 frames per second, a Chinese character takes about 0.4% of a frame to draw. If there is little text, you do not need the following method. A full screen of text at 12 pixels takes about 40%. You can draw such text once, keep it in memory, and copy it to the screen in every frame:

```lua
function _init()
 poke(0x5f55,0xe0) -- from now on, draw to the memory at 0xe000
 cls()
 print("外面的雪下了三天，\n炉子上有热汤。",8,2,7)
 poke(0x5f55,0x60) -- draw to the screen again
end

function _draw()
 cls(1)
 memcpy(0x6000+90*64,0xe000,28*64) -- copy 28 rows of pixels to the screen, starting at row 90
end
```

## Keep the files and publish the game

- PICO-8 Toolbox makes the file `<cart>.text.lua` in the folder of the cart, and updates it automatically when the code changes. If the code does not have enough capacity for the glyphs, there is also the glyph cart `<cart>.text.p8`. If one glyph cart is not enough, `<cart>.text2.p8` and `<cart>.text3.p8` follow. When you move or copy the cart, move or copy these files with it. If you use version control, commit these files with the cart. After you rename the cart, these files keep their names, and you do not need to change them.
- PICO-8's code editor shows Chinese characters as other symbols. When you save in PICO-8, the Chinese characters in the cart file change too. PICO-8 Toolbox restores them automatically, so you can edit assets in PICO-8 and save as usual. If VS Code was not running when you saved, the characters are restored when you next open the cart or its project.
- When you continue the work on another computer, the existing text of the cart shows without the font file. New characters need the font file. Put the font file in the folder of the project, and PICO-8 Toolbox uses it automatically.
- Before you export the game as a web page or as binaries, the cart needs a label. See [Your first line of Chinese text](getting-started.md#5-export-a-web-page). To export the game, use the **Export** icon in the title bar of the cart view. The exported web page, binaries, and `.p8.png` contain the glyphs, so you do not need to publish `<cart>.text.lua` or the glyph carts with them. Files that you export with PICO-8's `export` command do not contain the glyphs in the glyph carts.
- If the game reads other carts, the message after the export lists the carts that the exported files contain.

## Solve common problems

| Problem | Cause | Solution |
| --- | --- | --- |
| A character does not show | The font does not have the character | Select the font on the **Text** tab to see the missing characters. Use another character or another font |
| A character that `chr` makes, or that the game reads from a data cart, does not show | Only characters in the strings of the code or in an added text file have glyphs | Write the characters into any string, or use the **Text** tab to add a text file that contains them |
| Text cut with `sub` ends in wrong characters | `sub` counts bytes and has cut a Chinese character | Use the function `first`. See [Show dialogue one character at a time](#show-dialogue-one-character-at-a-time) |
| Chinese in the pause menu shows as other symbols | PICO-8's own font draws the text of `menuitem` | Use English in the menu, or draw your own menu in the game. With your own menu, run `if (btn(6)) poke(0x5f30,1)` in `_update`. A short press of P or Enter then does not open the pause menu |
| The screen freezes for some seconds when the game starts | The game reads the glyphs when it starts. More different characters take more time | Draw a loading screen. See [Carts and memory](#carts-and-memory) |
