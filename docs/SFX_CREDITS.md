# 音效与球场贴图来源

扣篮录音依照 CC BY 3.0 使用，游戏内「一分钟看懂规则」提供署名。其他现场采样和木地板贴图使用 CC0。文件随 `assets/sfx/`、`assets/court/` 分发。

## 音效（assets/sfx/）

| 仓库文件 | 用途 | 原素材 | 作者 | 来源 | 许可 |
|---|---|---|---|---|---|
| `dunk.wav` | 扣篮触筐 | Basketball Players Drippling and Dunking，剪取 52.49–52.92 秒，转单声道 24 kHz、归一化、首尾淡化 | IESP | https://freesound.org/people/IESP/sounds/340028/ | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| `swish.mp3` | 空心入网 | Basketball Swish（0.5s 整段） | vhschool2019 | https://freesound.org/people/vhschool2019/sounds/716930/ | CC0 |
| `rim.mp3` | 打铁（砸筐） | Sports Basketball Hit Basket Missed（0.00–0.52s） | amsaenz03 | https://freesound.org/people/amsaenz03/sounds/788261/ | CC0 |
| `backboard.mp3` | 打板 / 封盖 | Basketball backboard.wav（0–0.58s） | PerMagnusLindborg | https://freesound.org/people/PerMagnusLindborg/sounds/324247/ | CC0 |
| `dribble1.mp3`–`dribble4.mp3` | 运球拍地，四段轮换 | basketball bounce.wav（4.02s / 6.22s / 8.42s / 10.57s 起各 0.40s） | toddcircle | https://freesound.org/people/toddcircle/sounds/451642/ | CC0 |
| `crowd.mp3` | 观众底噪循环（8.30s） | Fans at Basketball Game (Crowd)（0–9s，0.7s 交叉淡化接环） | phillyfan972 | https://freesound.org/people/phillyfan972/sounds/412160/ | CC0 |
| `cheer1.mp3` | 欢呼（2.15s） | crowd large cheer arena stadium hockey game Montreal Canadiens Habs chant applause whistle.flac（16.15–18.30s） | kyles | https://freesound.org/people/kyles/sounds/629884/ | CC0 |
| `cheer2.mp3` | 欢呼（3.80s） | Fans at Basketball Game (Crowd)（104.6–108.4s） | phillyfan972 | https://freesound.org/people/phillyfan972/sounds/412160/ | CC0 |

## 球场贴图（assets/court/）

| 仓库文件 | 来源 | 许可 |
|---|---|---|
| `floor.webp` | ambientCG WoodFloor051 的 Color 贴图，缩到 960×960 存 WebP（q80） | CC0（https://ambientcg.com/view?id=WoodFloor051） |

## 说明

- 现场录音来自 Freesound，未采样 NBA 转播画面或解说。加载失败时退回 WebAudio 合成音。
- 贴图加载失败 / 离线演示（`import.meta.url` 为 data: URL）时，球场退回原来的纯色木板 + 条纹。
