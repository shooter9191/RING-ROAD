# PROJECT_MEMORY — 冠军之路（给接手者）

> 接手者先读 `AGENTS.md` 和 `docs/MODEL_HANDOFF.md`；当前行为以实现与最新变更为准，历史记录不作为待办。

## 一句话

浏览器里的 **NBA 王朝经理**：工资帽盲选 8 位历史传奇 → 15 场常规赛 → 8 强季后赛 → 休赛期经营 →
最多 15 季王朝，退休球衣挂上穹顶，最后按「穹顶总分」上传联网排行榜。

灵感来自 `bdcs2.estia.moe`（Major 之路 · Blind Draft），换成篮球并大幅精简。

[十五场王朝](SEASON15.md)已成为所有新模式的正式赛制。已有十场档打完当前赛季后安全切换并备份；混合赛历、实验和救火档不进正式榜。纯十五场标准王朝使用真实 AI 八人阵容与合同，归公共自由市场的卡不属于任何 AI 队。

## 技术栈

- **原生 ES module + 纯 CSS**，无打包器、无框架、零运行时依赖。
- 静态托管：**Cloudflare Pages**（`dist/`）。
- 服务端：**Pages Functions**（`functions/api/*.js`）+ **KV**（三张榜）。
- 数据全部在前端：存档在 `localStorage`，服务端只存排行榜。

## 目录

```
index.html          单页外壳：所有界面容器 + 顶栏占位
css/                分文件样式（style 基础 / screens 各界面 / game 比赛 / theme 覆盖层最后加载）
js/main.js          路由（App.go）、标题页、挑战选择、排行榜弹窗
js/state.js         存档（localStorage）、抽卡、赛程、数据累计
js/dynasty.js       老化、退役、续约、选秀、交易、王朝结算、球衣退役、联盟球星榜
js/sim/             引擎（回合模拟、战术矩阵、关键球）、评分、对手生成
js/screens/         各界面模块，各自导出 render(host, app, payload)
js/ui/              共享 UI：dom、chrome（顶栏/卡片/数据条）、court（2D 球场）、online（联网）、theme
js/data/            历史球员池、66 支冠军队、挑战、成就、图鉴
functions/api/      leaderboard / teams / records + _util（签名、限流、数值校验）
tools/              开发脚本：serve、build-dist、回归测试、无头模拟、部署/备份
data/raw/           原始数据（构建产物不包含）
```

## 核心数据流

1. `newRun()` 建一个 `run` 对象（JSON 可序列化），`saveState()` 写 `localStorage.r2r.save`。
2. 选秀 → `run.roster` 8 人；`run.lineup` 首发 5 + 板凳 3。
3. 常规赛：新档 15 场，旧档当季 10 场。`createGame()` 生成回合事件，界面播报；`finishGame()` 结算统计、伤病、战绩。
4. 当季赛程结束后 `simulateStandings()` → `ensureBracket()` 建 8 强对阵树。
5. 赛季结束 → `runOffseason()`：老化、退役、合同、选秀、交易、`run.history` 记一条。
6. 15 季或提前收尾 → `endDynasty()` 汇总 `run.legacy`（穹顶总分）→ 结算页自动上传（只有合资格的纯正式赛制按对应分榜上传）。
7. 上传：`js/ui/online.js` 用设备 ID + SHA-256 签名 POST；`functions/api/*` 验签 + 限流 + 数值校验 → KV。

## 2026-12-14 版本补充

- 新局从 `team` 阶段存档，原有 `system` 等阶段照常读取。首页展示与覆盖确认在 `js/ui/cover.js`。
- 选秀预算在 `js/sim/draft-budget.js`，只使用公开报价和签位。实际签约仍由 `pickCard()` 判断。
- `run.season.goal` 记录目标与已发奖励，进度从常规赛结果推导。已开打的旧档从下一季开放。赛季目标规则在 `js/sim/season-goals.js`。
- `js/sim/settle-game.js` 统一临场和快速模拟记账，季后赛晋级归对阵树。终场回放取引擎单独记录的 `lastAttempt`，不依赖精简播报。
- `npm test` 还检查选秀预算、特训和配色。长跑用 `node tools/dynasty-check.mjs 50` 与 `node tools/league-check.mjs 50`。

## 设计决策（为什么这么做）

| 决策 | 原因 |
|---|---|
| 纯静态 + 零依赖 | 部署简单、加载快、单人可维护；游戏逻辑全在前端，排行榜只是晒成绩 |
| 确定性随机（`mulberry32` + seed） | 同一 seed 可复现，方便平衡测试和「每日挑战」 |
| 比赛用「回合模拟」而非逐帧 | 节间可换人和部署；第四节剩余 ≤3 分钟且分差 ≤9 分可进入关键面板，选择打法与操刀球员 |
| 对手计划隐藏 | 对手根据比分在节间调整；赛前和临场只给教练组的估计，隐藏计划赛后揭晓，临场与快进共用调整逻辑 |
| 盲选 + 球探区间 | 信息不完全才有决策；花 $3M 买报告换确定性 |
| 15 季上限 | 轻量化：让「王朝」有终点，结算分才可比较；原来 50 季的选项/延长/半世纪成就已删除 |
| 伤病：带伤上 / 休养二选一 | 把「自动换人」变成决策；带伤=82% 且伤停 +1 |
| MVP 看联盟球星榜排名 | 队内比太容易，联盟比才有稀缺感 |
| 排行榜签名 + 限流 | 客户端不可信，但要做到「刷榜成本高于收益」 |
| 夜场金旗 × 王朝画报 | 联赛金标记夜场主操作（`--rb-gold*`）；球队色仅点缀身份（`--amber*`）；阅读内容走画报，详见 `docs/ART_DIRECTION.md` |

## 已知坑 / 不要动

1. **签名字段顺序两端必须一致**（`js/ui/online.js` ↔ `functions/api/*.js`）。改一处忘另一处 → 上传全挂、
   界面显示「未联网」。
2. **服务端验签必须用客户端原样发来的值**（不能先 clamp / 取整 / 补默认值再验）。2026-12-14 之前是先
   规范化再验签，结果 0 分王朝、49+ 件球衣、分差 >99、超长名字这些合法成绩全变成 `bad sig`，
   客户端又把它当成「未联网」，成绩永远只留在本机。规范化只能放在验签之后。
3. **客户端签的值必须就是发出去的值**（先取整 / 截断再签）。`best` = 最高球衣评分（0–2000），不是球员综合分。
4. **服务端拒绝 ≠ 没联网**：400/429/500 要把服务端的 `msg` 显示出来；只有 fetch 抛异常才是真没网。
   结算页没传上去时**不能**写 `legacySubmitted = true`，否则首页「补传」入口再也看不到它。
5. **`wrangler.toml` 的 KV id 不能改**。
6. **`tools/build-dist.mjs` 的护栏别删**（防「CSS 被写空还上线」）。
7. `tools/serve.mjs` 端口 5178；`开始游戏.cmd` 里写死了某台机器的 node 路径——换机器请用 `npm run dev`。
8. 界面文案是中文口语；`dist/` 不要提交。

## 2026-12-14 历史待办（非当前指令）

下面是当时的候选项，不代表现在仍未完成或已获授权；接手后先核对最新实现和本次任务。

1. 数据馆 7 张汇总卡做成仪表盘分层。
2. 殿堂页水印 / 网点再加一档。
3. 首发卡：位置色带 + 放大球衣号。
4. 内容扩充：新秀特质、更多冠军队配置。
5. Cloudflare Pages 改成 Git 集成（交接需要）。

## 兼容目标

桌面 Chrome / Edge / Safari 最新版，移动端窄屏（≤680px）可用；现代 CSS（`color-mix`、`clip-path`、`:has`）已使用。
