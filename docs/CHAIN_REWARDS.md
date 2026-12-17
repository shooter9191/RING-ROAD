# 挑战链非数值奖励 · 维护说明

## 原则

- 挑战链（`chain-cap` 紧箍咒 / `chain-nostar` 没有超巨 / `chain-twin` 双塔到底 / `chain-old` 上古时代）通关只给**收藏、文字、外观**：
  链环、称号、球队皮肤、篮球皮肤、冠军特刊、链上纪事、证书、挑战码、铁链四连、图鉴链环标、年鉴章节。
- **没有任何数值奖励**：不改工资帽、球员属性、手感、概率、交易/续约、列表分数、榜单与签名。`tools/chain-check.mjs` 用断言锁住
  「奖励定义里不能出现 bonus/buff/capLimit/概率等字段」和「`recordChainResult()` 不改 run 的 roster/cap/season/system/training」。
- 外观只改颜色与画面：皮肤＝配色 + 球场滤镜（`body[data-chain-skin]`）；篮球＝球面/球缝/高光/描边颜色（`setBallSkin`）。

## 数据与存储

`js/data/chain-rewards.js`（纯逻辑，无 DOM 依赖）：

- `CHAIN_REWARDS`：四关的链环/称号/皮肤/篮球 id、主色、条件说明（`rule`）、引语与纪事标题。
- `CHAIN_TITLES`：`cap/nostar/twin/old` 四关称号 + `master`（链上宗师，四关全通）+ `iron`（铁链不坏）+ `echo`（回响猎手，用挑战码攻克 2 个不同关卡）。
- `CHAIN_SKINS`：`cap/nostar/twin/old/full`；`CHAIN_BALLS`：`classic/cap/nostar/twin/old/full`。
- `r2r.chain.v1`：
  ```
  { v, stages:{ [stageId]: {clearedAt, lastClearAt, seed, manager, team, record, condition, quote, roster, clearCount} },
    activeTitle, activeSkin, activeBall, chosen:{title,skin,ball},
    gauntlet:{active,next,cleared,wins,tries,broken,brokenAt,startedAt,completedAt},
    echoes:[{code,stage,won,at,manager,team,record,attempts}] }
  ```
- 解锁规则：通关某关 → 该关链环+称号+皮肤+篮球；四关全通 → 链环印 + 链上宗师 + 链环金全套；铁链四连完成 → 铁链不坏；
  用挑战码攻克 ≥2 个不同码 → 回响猎手。未手动选过称号/皮肤/篮球时自动换上最新解锁的；手动选过（`chosen.*`）就不再被覆盖。
- 首通展品：`stages[id]` 只在第一次通关时写入（阵容/种子/经理/比分/日期）；之后重打只 `clearCount++` 与 `lastClearAt`。
- 挑战码：`RR<1-4>-<seed 的 36 进制大写>`；`parseChainCode()` 容许大小写、空格与「- _ :」变体；按码开局 = 同一关条件 + `run.seed` 同种子 + `run.chainCode`。结果页记入 `echoes`（同一码只一条，失败也记，`attempts` 累加；`run.chainResultLogged` 防止重复渲染重复记）。
- 铁链四连：四关全通后 `startGauntlet()` 才可用；`App.startChainStage/App.startChainGauntlet` 用它开局并写 `run.chainGauntlet = {index}`；结果页推进 `gauntlet.next`，没夺冠记 `broken + brokenAt`；四连带 `wins++`。
- 存储异常：坏 JSON / 越权 active 项回落默认；`localStorage` 抛错时 `loadChain()` 返回空、`saveChain()` 返回 false，记录函数仍返回事件不抛错。

## 介入点

| 位置 | 作用 |
|---|---|
| `js/screens/chain.js` | 链上陈列柜：四环、称号/皮肤/篮球切换、展品卡、挑战码/回响、铁链、合订本/证书入口 |
| `js/ui/chain-paper.js` | 冠军特刊（1080×1440）、链上宗师证书（1440×1020）画布 + 弹窗保存 |
| `js/data/chain-lore.js` | 四关纪事 + 终章文本 |
| `js/ui/chain-look.js` | 进界面时应用篮球皮肤 + `body[data-chain-skin]` + `--chain-ring` |
| `js/ui/court-pixel.js` | `setBallSkin()` / court API `setBallSkin`；`drawBall` 读皮肤颜色 |
| `js/ui/theme.js`、`chrome.js`、`game.js`、`highlight.js`、`lineup.js`、`season.js`、`social.js`、`stats.js`、`bracket.js`、`legacy.js`、`team.js`、`state.js`、`share-card.js` | 队色读取统一 `paletteOf(run)`；建队页换配色会 `dropActiveSkin()` |
| `js/screens/result.js` | 调 `recordChainResult(run, champion)`；渲染「入柜奖励块」（链环/新奖励/挑战码/铁链，按钮去陈列柜/特刊/下一关铁链） |
| `js/main.js`、`index.html`、`js/ui/cover.js` | 路由、页脚入口与称号/链环进度、挑战弹窗奖励行与陈列柜入口、`App.startChainStage/startChainGauntlet` |
| `js/screens/codex.js` | 链环标 + 「链上战将」计数/详情徽记 |
| `js/screens/almanac.js` | 「链上纪事」章节（无存档也显示） |
| `css/chain.css` | 陈列柜、奖励块、图鉴/年鉴/社媒徽记、球场滤镜、建队页皮肤提示、手机适配 |

## 维护注意

- 新增奖励时只加文字/颜色/称号/展品；不要给 `run` 加数值字段或改比赛/经营逻辑。
- 皮肤配色只写在 `CHAIN_SKINS[].palette` 与 `css/chain.css`；新增皮肤记得给 `unlockedSkins` 条件与 `unlockHintSkin` 文案。
- 篮球皮肤颜色键固定为 `base/seam/hi/outline`；`drawBall` 只读这四个。
- 挑战码格式变了要同时改 `chainCodeOf` / `parseChainCode` 与 `tools/chain-check.mjs`。
- 测试：`npm test`（含 `tools/chain-check.mjs`）；本地试玩 `npm run dev`，入口：首页页脚「链上陈列柜」或挑战模式弹窗。
