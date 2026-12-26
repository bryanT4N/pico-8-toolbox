# 第一行中文

[English](getting-started.md) ｜ 简体中文

本教程从一个空白卡带开始，在 PICO-8 中显示「你好，世界」，再将它导出为网页。

<p><img src="images/first-line-web.png" alt="浏览器中的网页。PICO-8 的画面为深蓝色，中央是白色的「你好，世界」" width="440"></p>

需要的软件：

- PICO-8
- VS Code，已安装 [PICO-8 Toolbox](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-toolbox)

## 1. 下载像素字体

PICO-8 自带的字符中没有汉字，汉字由像素字体提供。本教程使用[缝合像素字体](https://github.com/TakWolf/fusion-pixel-font)，它可以免费用于商业作品。

1. 下载缝合像素字体的 [12 像素等宽版本](https://github.com/TakWolf/fusion-pixel-font/releases/download/2026.11.10/fusion-pixel-font-12px-monospaced-ttf.woff2-v2026.11.10.zip)，大小约 7 MB。
2. 解压下载的文件。教程使用其中的 `fusion-pixel-12px-monospaced-zh_hans.ttf.woff2`，它包含简体中文。

## 2. 新建卡带

1. 启动 PICO-8，依次输入以下两条命令。第一条保存空白卡带 `hello.p8`，第二条打开它所在的文件夹。

   ```
   save hello
   folder
   ```

2. 关闭 PICO-8，在 VS Code 中打开 `hello.p8`。

编辑器显示三行文本，最后一行是 `__lua__`，代码从下一行开始。

## 3. 添加字体

1. 单击编辑器标题栏中的「打开卡带视图」图标，卡带视图在代码旁边打开。鼠标停在图标上时显示图标的名称。
2. 在卡带视图中选择「文字」页，单击「添加字体…」，选择第 1 步得到的字体文件。

字体出现在「文字」页中，代码中增加了一行 `#include hello.text.lua`。信息栏显示卡带还可以写多少字。

## 4. 显示文字

1. 在 `#include` 一行之后输入以下代码，按 Ctrl+S 保存。

   ```lua
   function _draw()
    cls(1)
    print("你好，世界",34,58,7)
   end
   ```

2. 单击编辑器标题栏中的「在 PICO-8 中运行」图标。VS Code 提示未找到 PICO-8 时，单击「选择 PICO-8…」，选择 PICO-8 的程序。

<p><img src="images/first-line.zh-CN.png" alt="左侧是 hello.p8 的代码，右侧是卡带视图的「文字」页，其中列出刚添加的字体" width="880"></p>

PICO-8 启动，深蓝色的画面中央是白色的「你好，世界」。每个字宽 12 像素，五个字宽 60 像素，在宽 128 像素的屏幕上从 x = 34 处开始绘制即为居中。

此后在代码中写入任何字，字形都会自动加入卡带。

## 5. 导出为网页

导出网页的卡带须有标签，即卡带的封面图。

1. 在正在运行卡带的 PICO-8 窗口中按 Ctrl+7，将当前画面截取为标签，再按 Ctrl+S 保存卡带。
2. 回到 VS Code 的卡带视图，单击标题栏中的「导出」图标，选择「导出 HTML…」，以默认的名称保存。
3. 在随后出现的消息中单击「在文件夹中显示」，用浏览器打开 `hello.html`，单击网页中的播放按钮。

网页显示与 PICO-8 中相同的画面。`hello.html` 与 `hello.js` 两个文件就是完整的作品，玩家不需要安装字体、PICO-8 或 PICO-8 Toolbox。

## 后续阅读

- [中文文字指南](text.zh-CN.md)：选择字体与字号，排版，逐字显示对话，估算一个卡带能写多少字，使用多个卡带。
- [素材指南](assets.zh-CN.md)：查找素材的编号，在卡带之间复制素材，移动素材，从图片导入精灵。
- [参考手册](manual.zh-CN.md)：界面、快捷键、规则与限额。
