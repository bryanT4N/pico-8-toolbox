<div align="center">

<img src="img/icon.png" alt="" width="128">

# PICO-8 Toolbox

[English](README.md) ｜ 简体中文

[![VS Code 1.90+](https://img.shields.io/badge/VS_Code-1.90%2B-007ACC)](https://code.visualstudio.com/)
[![license MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

PICO-8 Toolbox 是用于 PICO-8 卡带的 Visual Studio Code 扩展。它在代码旁显示卡带的精灵、地图、音效和音乐，在卡带之间复制这些内容，并在代码中预览 `spr(3, x, y)` 这类调用所指的精灵或声音。

**[从 Visual Studio Marketplace 安装](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-toolbox)**

![卡带视图的「地图」页：由卡带的精灵拼成的关卡，角落中的小地图，以及信息栏中选中的单元格及其 mget 调用](docs/images/map.zh-CN.png)

## 功能

- `.p8` 与 `.p8.png` 文件的卡带视图，分页显示精灵、地图、音效、音乐和标签。
- 为每项选中的内容给出可复制的调用，例如 `spr(3, x, y)`、`sfx(9)`、`music(0)`。
- 预览 `spr`、`sfx`、`music` 调用中的数字所指的精灵、音效或歌曲。
- 在卡带内和卡带之间复制、粘贴和替换精灵、地图区域、音效和歌曲。
- 在 `.p8` 中移动精灵、音效和歌曲，地图以及 `spr(3, x, y)` 这类调用中的数字随之更新。
- 按代码用 `pal` 与 `palt` 设置的调色板绘制精灵和地图。可在视图中试看其他颜色，并写回代码。
- 从 PNG、GIF、BMP 图片导入精灵，颜色映射到卡带的调色板。
- 用像素字体显示中文等 PICO-8 字体所没有的文字，行高不超过 16 像素的字号都可以使用，例如 12 像素的中文字体。
- 这些文字照常写在 `print` 调用中。字体只需添加一次，绘制文字的代码自动生成，并随代码自动更新。
- 通过 PICO-8 播放音效和歌曲，以及运行、导出和转换卡带。

## 快速开始

1. 从 VS Code 的「扩展」视图或 Marketplace 安装 PICO-8 Toolbox。VS Code 同时安装 PICO-8 Lua 的语言服务器 [PICO-8-LS](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls)，PICO-8 Toolbox 通过它获取代码中的调用。
2. 打开 `.p8.png` 文件，它直接在卡带视图中打开。`.p8` 文件则在编辑器标题栏中选择「打开卡带视图」。
3. 播放声音以及运行、导出和转换需要 PICO-8。PICO-8 Toolbox 在常见的安装位置查找 PICO-8。PICO-8 在其他位置时，在 PICO-8 Toolbox 显示的消息中选择「选择 PICO-8…」。

[使用手册](docs/manual.zh-CN.md)逐项说明各部分。

## 环境要求

- VS Code 1.90 或更高版本。
- PICO-8，由 Lexaloffle Games 出售，用于播放声音以及运行、导出和转换。查看和编辑卡带不需要 PICO-8。
- 调用 PICO-8 的功能在 Windows 上测试过，在 macOS 和 Linux 上未经测试。

## 已知问题

- 在 Windows 上，PICO-8 无法打开路径中含有非 ASCII 字符（例如汉字）的卡带。要运行、导出或转换这样的卡带，先将其重命名或移动。

其他问题请在 [GitHub Issues](https://github.com/bryanT4N/pico-8-toolbox/issues) 中报告。

## 许可证

PICO-8 Toolbox 以 [MIT 许可证](LICENSE)发布。它包含 pngjs，其许可声明见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
