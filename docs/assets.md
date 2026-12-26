# Asset guide

English ｜ [简体中文](assets.zh-CN.md)

This guide shows how to find, copy, move, and import assets in the cart view. You still draw sprites, edit the map, and write sounds in PICO-8.

A `.p8.png` file opens directly in the cart view. A `.p8` file opens in the text editor. Click the **Open Cart View** icon in its title bar, and the cart view opens beside the code. You can view, play, and copy the assets of a `.p8.png` file. To change them, first choose **Convert to .p8** in the **…** menu in the title bar of the cart view.

- [Find a number](#find-a-number)
- [Copy from another cart](#copy-from-another-cart)
- [Move assets](#move-assets)
- [Import sprites from an image](#import-sprites-from-an-image)
- [Change the palette](#change-the-palette)
- [Use sprites 128 to 255 and the lower half of the map](#use-sprites-128-to-255-and-the-lower-half-of-the-map)
- [Use PICO-8 at the same time](#use-pico-8-at-the-same-time)

## Find a number

1. On the **Sprites**, **Map**, **SFX**, or **Music** tab, click an asset. On the **Sprites** and **Map** tabs, you can also drag to select a block.
2. The first line of the info bar gives the call that uses it, such as `spr(3, x, y)`. Click the call to copy it, and paste it into the code.

<p><img src="images/find-number.png" alt="The Sprites tab. Sprite 3 is selected, and the info bar shows spr(3, x, y), its position and flag, and the link on the map" width="480"></p>

On the **SFX** and **Music** tabs, press Space to play the selection. PICO-8 plays the sound, so the first time takes a few seconds.

- **Find an asset from its number.** Point at the number in `spr(3)`, `sfx(9)`, or `music(0)` in the code to see the asset and a **Show in Cart View** link.
- **Find a sprite on the map.** Select the sprite, and click **on the map** in the info bar. The **Map** tab marks every cell that uses the sprite. Press Esc to remove the marks.

## Copy from another cart

1. Open the cart views of both carts in the same VS Code window.
2. Select the asset in the source cart, and press Ctrl+C. To copy a song, click any of its patterns on the **Music** tab.
3. Click the view of the target cart, and press Ctrl+V.

If the target cart is not open, you can also use the **More Actions…** menu at the right end of the source cart's info bar. Choose **Copy to Another Cart…**, and then choose the target cart.

<p><img src="images/copy-sprites.png" alt="Two carts side by side. On the left, sprites 3 to 5 of coin-cave.p8 are selected. On the right, garden.p8 has the pasted sprites 41 to 43, and the info bar lists the new sprites and their change of numbers" width="880"></p>

An asset is copied together with what it uses:

| Copied asset | Copied with it |
| --- | --- |
| Sprites | Their flags |
| Map region | The sprites that it uses |
| Sound effects | The sound effects that they use as instruments |
| Song | All its patterns, sound effects, and instruments |

- **The place of the copy.** A paste does not overwrite an asset. If you select a free place first, the asset goes there. Otherwise PICO-8 Toolbox chooses a free place. A map region goes to the top left corner of the selection. If nothing is selected, it goes to the same position as in the source cart.
- **Assets that the target has already.** The paste uses an identical asset of the target cart instead of adding a second one.
- **New numbers.** If a number changes, the info bar lists the old and the new number, as in "renumbered: sprite 3 → 41". The pasted map region or song already uses the new numbers.
- **An update of an existing asset.** Select the asset to update, and press Ctrl+Shift+V to overwrite it. Its number stays the same, so the code and the map need no change.
- **Undo.** Click **Undo** in the info bar, or press Ctrl+Z in VS Code.

## Move assets

- **Sprites and sound effects.** Select them, and drag from inside the selection to the new place, or press Alt with an arrow key. If the new place holds assets, the two swap places.
- **Songs.** Drag a song to free patterns, or press Alt+← and Alt+→ to swap it with the song before or after it.

<p><img src="images/move-sprites.png" alt="The Sprites tab after a move of 9 sprites to sprite 51. The info bar says that the sprite numbers in map rows 0–31 and in one place of the code were updated" width="480"></p>

The numbers in the cart follow the move:

| Moved asset | Numbers that are updated |
| --- | --- |
| Sprites | The map, and calls of `spr`, `sspr`, `fget`, `fset`, and `mset` |
| Sound effects | Patterns, the instruments of notes, and calls of `sfx` |
| Songs | Calls of `music` |

In the code, only numbers that are written out are updated, as in `spr(1,x,y)`. You need to change these numbers yourself:

- Numbers that the code calculates, as in `spr(1+frame,x,y)`. The info bar gives the number of such calls after "Not checked". Click it to go through them one by one.
- Numbers in a variable or a table, as in `player={sprite=1}`.
- Numbers that are compared with the result of `mget`, as in `mget(x,y)==16`.

If the map holds data other than sprite numbers, first turn off **Update the Map When Sprites Move**. It is in the **More Actions…** menu of the info bar on the **Sprites** tab.

## Import sprites from an image

1. On the **Sprites** tab, expand **Import from Image**, click **Choose Image…**, and choose a PNG, GIF, or BMP image.
2. Drag on the image to select the part to import.
3. Drag the selection to a free place in the sprite sheet above, or press Ctrl+C and paste it into any cart.

<p><img src="images/import-image.png" alt="The Import from Image panel. Its upper part shows the colours of the image and the mapped colours, its lower part the image, with a block selected" width="480"></p>

- **Enlarged images.** Many pixel art images were enlarged by a whole number when they were exported. PICO-8 Toolbox detects the factor and imports the image at its original size.
- **Colours.** Each colour of the image becomes the closest colour of the cart's palette. If you want another colour, click the colour in the **Mapped** row and choose one.
- **Transparent and black pixels.** Transparent pixels of the image stay transparent. Black in the image becomes colour 0, which PICO-8 does not draw by default. If you need black pixels, click the black in the **Mapped** row and choose a colour that you do not use. Then make that colour black in the [palette](#change-the-palette).
- **Images that are not aligned.** If the drawings do not lie on a grid of 8 pixels, click the **Snap to the 8-Pixel Grid** icon to turn it off. The selection can then start at any pixel.

## Change the palette

PICO-8 has 16 hidden colours besides the 16 standard ones. The **Palette** panel of the **Sprites** tab is for trying them:

1. Expand **Palette**, and click the colour to replace under **Current Palette**.
2. Click a colour under **Standard Colours** or **Hidden Colours**. The sprite sheet and the map show the new colour at once.
3. When you are satisfied, click **Write to Code** to update the `pal` call in the code. If that button is not there, click **Copy pal Call**, and paste the call into `_init`.

To give up the colours that you tried, click **Revert**.

To make a colour transparent or opaque, right-click it under **Current Palette**. **Copy palt Call** then gives the call for the code.

## Use sprites 128 to 255 and the lower half of the map

In PICO-8, sprites 128 to 255 and map rows 32 to 63 are the same memory, which can have only one of the two uses. The cart file does not record the use, and PICO-8 Toolbox takes the memory as sprites by default. For a cart that uses it as map, set this once:

1. On the **Sprites** or **Map** tab, choose **Shared Memory** in the **More Actions…** menu of the info bar.
2. Choose **Map**.

If only a part of it is map, select that part on the **Sprites** tab before these steps. The setting applies to whole rows of the sprite sheet, and each of them is four rows of the map. The setting is kept in VS Code and does not change the cart.

## Use PICO-8 at the same time

A change in the cart view is the same as a change in the editor. It is written to the file when you save. PICO-8 does not load a changed file automatically. When you use the same cart on both sides:

- After you save in VS Code, load the cart again in PICO-8 before you go on editing there.
- After you save in PICO-8, VS Code shows the new content automatically.
