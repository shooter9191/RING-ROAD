# AGENTS.md — 冠军之路（给接手者的硬约定）

> 这份文件是给「另一个 DSH / 另一个人」看的。先读 `docs/MODEL_HANDOFF.md`、`docs/PROJECT_MEMORY.md` 和 `docs/ART_DIRECTION.md`。
> `docs/HANDOFF.md` 是历史交接快照，不是当前待办或操作授权。

## 审美硬约束（所有新功能 / 改界面必须先过）

**《审美执行手册》是强制的，不是建议**：[docs/ART_DIRECTION.md](docs/ART_DIRECTION.md)。

- 全站只有两种视觉语言：**A 夜场金旗**（深青 + 金动作 + 象牙白，负责比赛与经营操作）和 **B 王朝画报**（暖纸 + 墨青 + 朱红，负责球探 / 新闻 / 终场 / 结算 / 数据 / 荣誉等阅读内容）。
- 新界面、新状态、新弹层、新 toast、新分享图、新画布都必须先选 A 或 B，再照手册的令牌、字体、组件和禁止清单做；不能只给主画面换色而留下旧弹窗、默认按钮、裸表格。
- 不要用旧紫渐变 / 紫色斜杠 / 全站米色 / 队色大涂抹；不要把纸张滤镜或主题滤镜套到头像、队徽、像素球场和人物画布上。
- A 的联赛金只用 `--rb-gold*`；`--amber*` 会被球队色覆盖，只能做身份点缀。B 内容在 body 级弹层里也要显式落在 `[data-theme="paper"]` 作用域。
- 交付前至少 `npm test` + `npm run build`，并在 1440×1000 与 390×844 真浏览器验主路径、弹层、空 / 禁用 / 长文案 / 横向溢出。未过手册不算完成。

## 玩法规则以现行实现为准

- 第四节剩余 ≤3 分钟且分差 ≤9 分可触发临场「关键三分钟」。不要沿用旧版「最后两分钟、对手明牌」口径。
- 赛前、节间、战术板和关键面板只展示教练组解读，不直接显示对手真实计划或克制矩阵。赛后才揭晓隐藏计划；临场与快进共用对手调整逻辑。
- 核对规则先读 `js/sim/engine.js`、`js/screens/season.js`、`js/screens/game.js`、`js/screens/result.js`；日期较早的日志只记录当时行为，不是恢复旧玩法的依据。

## 常用命令

```bash
npm run dev      # 本地起服务 → http://localhost:5178
npm test         # 回归：300 场冒烟 + 8 季王朝闭环（必须全绿）
npm run build    # 构建 dist/（带护栏，样式/脚本被写空会中止）
npm run release:sync # 开工先查并同步 GitHub main；多人提交不会漏
npm run check:release # 只读查看本地 / GitHub main / 上次发布基线
npm run release  # 一条命令发布：核对基线 → 测试和构建 → 上传预览并全量校验 → GitHub main → 上传生产并全量校验
npm run backup:kv# 备份线上三张榜到 docs/kv-backup-*.json
```

不要再用裸 `git push` / `wrangler pages deploy` 发版。它们会跳过「线上版本必须包含远端最新提交」的检查。
`npm run deploy` 等同 `npm run release`；`deploy:prod` / `deploy:preview` 只用于明确只发一端。
若 `release:sync` 报本地与远端都有改动，不能强推或覆盖，必须先人工合并再发布。详见 `docs/DEPLOY.md`。

## 更新日志与版本号（每次改完都要做）

改完任何玩家可见的内容，必须把记录和版本一起更新；漏写不算完成。

1. 在 `js/data/changelog.js` 的 `UPDATES` **顶部**新增一条，字段：`date`、`tag`、`version`、`title`、`summary`、`details`。旧记录只留不改，不重排、不重编号。
2. 版本号规则：第一条更新是 `0.1.0`。**大改**（新玩法 / 新模式、长期新系统、画面或引擎大换代、重大规则或内容包）升第二位并清零第三位（如 `0.24.2` → `0.25.0`）；**其余**新功能、页面、动画、数值调整、视觉细化和修复都只升第三位（如 `0.24.2` → `0.24.3`）。拿不准按小改算。
3. 同步三处：`js/data/version.js` 的 `APP_VERSION`、`package.json` 的 `version`、`js/data/changelog.js` 最新一条的 `version`，三者必须相同。
4. 在 `CHANGELOG.md` 顶部补一节，和 `js/data/changelog.js` 的内容对应。
5. 顺序：`UPDATES` 是新在上，同一天内最新在最前；校验脚本按日期从旧到新、同一天按原记录倒序还原真实顺序，不要简单整个反转。
6. 提交前跑 `npm test`（含 `tools/version-check.mjs`，检查版本连续和同步）和 `npm run build`。校验报错先修，不要绕过或删掉。

## 硬约束（改之前先知会）

1. **没有构建工具链**：原生 ES module + 纯 CSS，不要引入 webpack / vite / React / TypeScript。
   加依赖前先说明理由；当前唯一外部依赖是部署用的 `wrangler`（不进运行时代码）。
2. **`wrangler.toml` 里的 KV `id` 不能改**：改了线上排行榜就读到空命名空间。
3. **签名协议的字段顺序两端必须一致**：
   - 客户端 `js/ui/online.js`（`submitScore` / `submitChallenge` / `submitRecord`）
   - 服务端 `functions/api/_util.js` + 三个 handler
   顺序对不上 → 所有上传变成 `bad sig` → 线上显示「未联网」。
4. **服务端验签用客户端原样发来的值**（clamp / 取整 / 补默认值一律放到验签之后做）；客户端签的就是发出去的值。
   先规范化再验签会把合法成绩（0 分、49+ 件球衣、分差 >99、超长名字）算成 `bad sig`。
5. **`best` 字段是「最高的一件球衣评分」，不是球员综合分**（上限 2000），客户端先 clamp 再签。
5. **`tools/build-dist.mjs` 的构建护栏不要删**：它拦过「style.css 被整份覆盖成 1KB 还照样上线」的事故。
6. **不要用整写（write）覆盖已有大文件**，用编辑替换目标片段。
7. **排行榜 / 挑战殿堂的数据不要手动清**，除非先 `npm run backup:kv`。
8. 界面文案是中文，保持口语化；不要加英文营销词。

## 代码风格

- 2 空格缩进，UTF-8，中文注释直接写中文。
- 单文件职责：一个 `js/screens/x.js` 一个界面；共享 UI 在 `js/ui/`、模拟在 `js/sim/`。
- 新增界面：`js/screens/x.js` 导出 `render(host, app, payload)`，并在 `js/main.js` 的 `SCREENS` 注册。
- 改数值前后跑 `npm test`；改平衡再跑 `tools/league-check.mjs`、`tools/dynasty-check.mjs`。

## 不要动的地方

- `dist/`（构建产物，已在 .gitignore）
- `docs/screenshots/`（验证截图，会越来越大）
- `.wrangler/`（本地 wrangler 状态）
- 线上 KV 数据（除了通过 `/api` 接口）
