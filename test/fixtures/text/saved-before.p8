pico-8 cartridge // http://www.pico-8.com
version 43
__lua__
-- 注释：中文注释，带符号「」和❎，还有全角标点。
s="你好，世界！按❎确认…"
t="カタカナ ひらがな ♥▶ ⬅️➡️🅾️"
u="emoji 😀, é, 한글, кириллица"
v="…、。「」 ¥•"
menu={"开始游戏","读取存档","设置"}
#include q9c-text.lua
?s
save("q9c-saved.p8")
printh("saved")
