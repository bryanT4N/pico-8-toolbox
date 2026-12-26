<div align="center">

<img src="img/icon.png" alt="" width="128">

# PICO-8 Toolbox

[English](README.md) ｜ 简体中文

[![VS Code 1.90+](https://img.shields.io/badge/VS_Code-1.90%2B-007ACC)](https://code.visualstudio.com/)
[![license MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)

</div>

PICO-8 Toolbox 是用于 PICO-8 卡带的 Visual Studio Code 扩展，它提供一些开发者所需要但在 PICO-8 环境里不方便做到的功能。PICO-8 Toolbox 使开发者能够在项目中方便地查看和编辑各类资产，在多个卡带之间快速复制和移动素材，还可以轻松导入外部的图像素材或像素字体（支持中文等 UTF-8 字符）使用。

**[从 Visual Studio Marketplace 安装](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-toolbox)**

![两个卡带并排。garden.p8 中，在「从图片导入」面板导入的图片上选中精灵，图片的颜色映射到卡带的调色板。coin-cave.p8 中，这些精灵已粘贴进来，「调色板」面板展开，信息栏可撤销。](docs/images/two-carts.zh-CN.png)

## 功能

- 对 `.p8` 与 `.p8.png` 文件提供运行、导出和转换功能，以及卡带视图。
- 卡带视图分页显示精灵、地图、音效、音乐和标签内容，为开发者选中的部分给出可复制的调用文本，例如 `spr(3, x, y)`、`sfx(9)`、`music(0)`。
- 可以在卡带内和卡带之间复制、粘贴和替换精灵、地图区域、音效和歌曲，开发者在项目内移动素材将会自动更新地图以及 `spr(3, x, y)` 这类调用中的数字引用。
- 可以从 PNG、GIF、BMP 图片选取和导入精灵素材，且提供调色板工具，允许开发者手动调整颜色映射。
- 可以从 TTF 等格式的字体文件导入行高不超过 16px 的自定义字体（例如 12px 的中文字体）在项目中使用，且提供了包含接近原生的 `print` 方法在内的全套解决方案。

## 快速开始

1. 从 VS Code 的「扩展」视图或 Marketplace 安装 PICO-8 Toolbox。VS Code 同时安装 PICO-8 Lua 的语言服务器 [PICO-8-LS](https://marketplace.visualstudio.com/items?itemName=bryanT4N.pico-8-ls)，PICO-8 Toolbox 通过它获取代码中的调用。
2. 打开 `.p8.png` 文件，它直接在卡带视图中打开。`.p8` 文件则在编辑器标题栏中选择「打开卡带视图」。
3. 播放声音以及运行、导出和转换需要 PICO-8。PICO-8 Toolbox 在常见的安装位置查找 PICO-8。PICO-8 在其他位置时，在 PICO-8 Toolbox 显示的消息中选择「选择 PICO-8…」。

## 文档

- [第一行中文](docs/getting-started.zh-CN.md)：从空白卡带开始，在 PICO-8 中显示中文，再导出为网页。
- [中文文字指南](docs/text.zh-CN.md)：选择字体与字号，排版，逐字显示对话，估算一个卡带能写多少字，使用多个卡带。
- [素材指南](docs/assets.zh-CN.md)：查找素材的编号，在卡带之间复制素材，移动素材，从图片导入精灵，更改调色板。
- [参考手册](docs/manual.zh-CN.md)：命令、界面、快捷键、规则与限额。

## 环境要求

- VS Code 1.90 或更高版本。
- PICO-8 程序，用于播放声音以及运行、导出和转换（在 macOS 和 Linux 上未经测试）。查看和编辑卡带不需要 PICO-8。

## 问题反馈

请在 [GitHub Issues](https://github.com/bryanT4N/pico-8-toolbox/issues) 中报告问题。

## 许可证

PICO-8 Toolbox 以 [MIT 许可证](LICENSE)发布。它包含 pngjs，其许可声明见 [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)。
