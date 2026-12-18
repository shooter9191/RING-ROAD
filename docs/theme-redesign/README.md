# 夜场金旗 × 王朝画报 · 样张

执行约束见 [审美执行手册](../ART_DIRECTION.md)。这里的图用于校准颜色、字体角色、留白和线条语言，不是可选的皮肤。

## 设计定稿参考

- [A 夜场金旗 · 赛季页定稿](00-reference-A-arena.png)：深青球馆、巨大暖金圆光、象牙白重标题、联赛金主操作、右侧暖纸节目单。
- [B 王朝画报 · 赛季页定稿](00-reference-B-journal.png)：暖纸、墨青衬线报头、朱砂印、照片档案、报纸分栏。它证明阅读内容可以完全离开“深色卡片后台”。

## 已落地界面

| 画面 | 样张 | 主题分工 |
|---|---|---|
| 封面 | [01-cover-arena.png](01-cover-arena.png) | A：保留原主视觉插画；导航、模式卡、主入口统一深青 / 金 / 象牙白 |
| 建队 | [02-team-arena.png](02-team-arena.png) | A：金环球衣预览，选中项金框，队色只染球衣与识别块 |
| 赛季主页 | [03-season-hybrid.png](03-season-hybrid.png) | 混合：比赛指挥区和赛程为 A；赛季目标纸签、右栏节目单、排名表为 B |
| 临场 HUD | [04-live-game.png](04-live-game.png) | A：深青记分牌与战报、金切角 CTA；像素球场保持原样 |
| 盲选档案 | [05-draft-journal.png](05-draft-journal.png) | B：整页选秀球探报纸，五张候选卡一列排开，顶部与底部读取条为墨青 |
| 冠军结算 | [06-champion-journal.png](06-champion-journal.png) | B：暖纸战报 + 深青冠军特刊牌 + 原色球员肖像 + 朱红细线 |
| 交易市场 | [07-trade-arena.png](07-trade-arena.png) | A：夜场经营台；头像原色，报价卡用金线/队色细条，主 CTA 金切角 |
| 休赛期开赛名单 | [08-offseason-arena-paper.png](08-offseason-arena-paper.png) | 混合：A 的深青步骤条与名册条目；纸面净胜变化条和补强建议散页 |
| 手机盲选 | [09-mobile-draft-journal.png](09-mobile-draft-journal.png) | B：390px 纸面选秀，名单、薪金条、候选卡单列可读 |
| 手机赛季 | [10-mobile-season.png](10-mobile-season.png) | 混合：390px 下记分海报、目标纸签和赛程按阅读顺序重排 |
| 赛季分享长图 | [11-share-report.png](11-share-report.png) | A：1080×1440 Canvas 报头、暖金光晕、深青底与金线，队徽只占小面积队色 |

页面实现样张均由 Chromium/Edge 实际打开 `index.html` 截取（桌面 1440×1000、手机 390×844，DPR 1），分享长图为 `js/ui/share-card.js` 真实 Canvas 输出（1080×1440）。开发填充的球员工资、对手、赛季目标数值是用来检验排版的测试数据，不等于某个真实存档。设计定稿图是开工前的两张原型渲染，实际落地在保留其色彩、字体角色和线条语言的前提下，把 B 的纸面节目单接入了真实赛季右栏、目标签和结算数据。

## 配色与字体速查

- A：底 `#04161d / #061e26 / #0a252d`；金 `#f7ba46 / #ffe19a / #bf7a20`；象牙 `#f4e8cf`；正文 `#eef1e8`；次字 `#a8bbb6`；正/负 `#6cd2aa / #ff8d73`。
- B：纸 `#f4e8cf / #ead8b8 / #e6d2ae`；墨 `#10262b / #31444a / #6e6754`；朱砂 `#b23926`；规则线 `rgba(16,38,43,.27)`。
- 字体：中文重标题/正文 `RT Noto Sans SC`，纸面报头/大标题 `RT Noto Serif SC`，英文刊头/比分/数据 `Barlow Condensed`。本地 woff2 在 `assets/fonts/`，禁止依赖外链字体。

## 复验

```powershell
npm.cmd test
npm.cmd run build
```

本目录只存样张和说明，不参与构建。新增功能时不要修改这里的旧图来“追认”新风格；先按手册完成，再新增对应样张。
