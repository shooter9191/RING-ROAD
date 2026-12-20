# HANDOFF

> **历史快照，非现行操作手册。** 下文保留 2026-12-13 的交接记录。仓库可见性、权限、测试与部署方式以当前实际配置为准。
> 不要把历史「待确认」当作操作指令，也不要据此关闭保护、直推 main、改部署方式或邀请成员。接手入口见 [MODEL_HANDOFF.md](MODEL_HANDOFF.md) 与 [AGENTS.md](../AGENTS.md)。

- 填写人：上一手 DSH（2026-12-13）
- 日期：2026-12-13
- 对应 commit：**尚无 git 仓库**（见「待确认」第 1 条）
- 线上 URL：https://ring-road-13k.pages.dev/

> 下面的「待确认」只是当时的记录，不是目前需要仓库所有者处理的事项。

## 1. 仓库与权限

| 项 | 值 |
|---|---|
| 仓库 URL | **https://github.com/shooter9191/RING-ROAD**（private，已验证可访问） |
| Git 托管（GitHub / GitLab / 其他） | GitHub |
| 默认分支 | `main` |
| 可见性 | private |
| 已邀请账号 | **ZYX-UG（已确认为 Write 协作者）** |
| 邀请权限 | Write |
| main 是否允许直接 push | 约定 **是**（需关闭分支保护） |
| main 是否要求 PR | 约定 **否** |
| 是否用 LFS / submodule | 否 |
| 仓库大致体积 | 约 2 MB（不含 `dist/`、`docs/screenshots/`、`assets` 字体 125 KB） |

## 2. 本地运行

| 项 | 值 |
|---|---|
| 朋友机器 OS | 待确认（本项目在 Windows 上开发，macOS / Linux 同样可用） |
| Node 版本要求 | **Node 18+，推荐 20+**（开发机实测 v24.21.0） |
| 包管理器 + 版本 | npm（`package.json` 无依赖，`npm install` 只为了拿 `wrangler`） |
| 安装命令 | `npm install`（无依赖时也会生成 lockfile，可跳过） |
| 开发命令 | `npm run dev` → `node tools/serve.mjs` |
| 开发端口 / 访问地址 | **5178** → http://localhost:5178 |
| 构建命令 | `npm run build` → `node tools/build-dist.mjs`（产物 `dist/`） |
| 构建产物目录 | `dist/` |
| 测试 / lint 命令 | `npm test`（= `tools/check-fixes.mjs` + `tools/league-check.mjs 8`）；无 lint |
| 是否需要后端 | **否**（纯静态 + Cloudflare Pages Functions，函数在 `functions/`，本地由 `wrangler pages dev` 或直接连同线上接口调试） |
| 后端怎么起 | 本地没有 Wrangler 模拟时，页面会自动退回「未联网 · 只显示本机记录」模式，不影响玩 |
| 是否需要数据库 | **否**；线上数据在 Cloudflare KV（三张榜） |
| 数据库怎么起 / 迁移 | 无迁移；KV 键：`scores` / `teams` / `pvp` |
| 是否需要第三方 API / 模型 key | **否** |
| 用的是谁的账号 / 额度 | Cloudflare 免费计划（Pages + KV） |

### 环境变量（只写名字，不要写真实值）

| 名称 | 用途 | 本地假值示例 | 真实值在哪 |
|---|---|---|---|
| `CLOUDFLARE_API_TOKEN` | `npm run deploy` 直传 Pages 用 | `cf_fake_token_replace_me` | 平台 / 密码管理器（**不要进仓库**） |
| `KV_NAMESPACE_ID` | `npm run backup:kv` 指定命名空间（有默认值） | `00000000000000000000000000000000` | `wrangler.toml` |
| `WRANGLER` | 备份脚本跳过 npx，指向本地 wrangler.js | 空 | 本机路径 |
| `PORT` | 本地开发端口 | `5178` | 无 |

> 运行时**不需要**任何环境变量。`.env.example` 已给出全部键名。

## 3. 部署

| 项 | 值 |
|---|---|
| 托管平台 | **Cloudflare Pages** |
| 项目名 / 团队名 | 项目 `ring-road`；账户 `c0bd983bcfd178afe636bc8f03b89d26` |
| 线上 URL | https://ring-road-13k.pages.dev/ |
| 是否已连接 Git 自动部署 | ❌ **否——当前是 Direct Upload（wrangler 直传）** ⚠️ 见下方「关键差异」 |
| Production Branch | `main`（约定） |
| Preview 部署规则 | `npm run deploy:preview` 会推 `preview` 分支（手动，非 Git 集成） |
| 平台构建命令 | `node tools/build-dist.mjs`（若切 Git 集成，填这个） |
| 平台输出目录 | `dist` |
| 平台根目录设置 | 仓库根目录（非 monorepo） |
| 自定义域名 | 无（只有 `*.pages.dev`） |
| DNS 在哪管理 | 不涉及 |
| 回滚方式 | Cloudflare 后台 → Pages → 项目 → Deployments → 选一个历史部署 → **Rollback**（未在本仓库验证，标注「未验证」） |
| 平台环境变量（只列名字） | 无 |
| 平台套餐 / 额度限制 | 免费：每月约 500 次构建、单文件 25 MiB、单次部署 2 万个文件 |
| 已邀请的平台成员 | 待确认（清单约定邀请 `524889292@qq.com`） |
| 成员角色 | 待确认（建议 Pages 相关最低档，别给 Administrator） |

### Cloudflare Pages 专项

| 项 | 值 |
|---|---|
| 项目类型 | **Direct Upload（当前）** —— 交接清单要求 **Git 集成** |
| Git 提供商 | 待确认（约定 GitHub） |
| 仓库 + 生产分支 | 待确认 / `main` |
| 构建命令 | `node tools/build-dist.mjs` |
| 输出目录 | `dist` |
| 根目录（monorepo 时） | 无 |
| Preview 分支规则 | 建议：所有非生产分支 |
| 是否有 Pages Functions | **是**（`functions/api/`：`leaderboard.js` / `teams.js` / `records.js` / `_util.js`） |
| 是否有独立 Worker / D1 / KV | **KV**：命名空间 `cd808baf249849ed809c7c946e69ae49`，绑定名 `LB` |
| Cloudflare 账户邀请 | 待确认（约定 `524889292@qq.com`） |
| 免费额度注意 | 见上 |

**关键差异（必须处理）**：
当前项目是 **Direct Upload**——**push 到 GitHub 不会自动上线**。想按清单做到「push 即上线」，需要仓库所有者本人在
Cloudflare 后台把项目改成 **Git 集成**（Pages → 项目 → Settings → Build & deployments → Connect to Git），
并填构建命令 `node tools/build-dist.mjs`、输出目录 `dist`、生产分支 `main`。
**改之前**先确认 KV 绑定 `LB` 仍然存在（Git 集成构建会读 `wrangler.toml` 的 `[[kv_namespaces]]`）。

## 4. 项目上下文

一句话：**浏览器里的 NBA 王朝经理游戏**——工资帽盲选 8 位历史传奇，10 场常规赛 → 季后赛 → 最多 15 季王朝，
退休球衣挂穹顶，最后按穹顶总分上传联网排行榜。

- 技术栈：原生 ES module + 纯 CSS，零运行时依赖；Cloudflare Pages 静态托管 + Pages Functions + KV。
- 详见 `docs/PROJECT_MEMORY.md`（模块、数据流、设计决策、已知坑、待办）。

## 5. 协作约定

- 分支命名：`feat/xxx`、`fix/xxx`（Preview 会自动出部署）
- commit 信息：中文一句话，动词开头（例：`修：比分牌滚出视口`）
- 谁负责 merge：两人都行；约定**直接 push `main`**（清单要求，需关闭分支保护）
- 谁负责上线：push 即上线（Git 集成）或 `npm run deploy`（Direct Upload）
- 是否允许直接 push main：**是**
- 改完是否必须更新 CHANGELOG：**是**（根目录 `CHANGELOG.md`，按日期倒序追加）
- 代码风格 / lint / format：无 lint；2 空格缩进、UTF-8
- 不要引入的依赖：构建工具链（webpack/vite/React/TS）
- 不要改的目录 / 文件：`dist/`、`docs/screenshots/`、`.wrangler/`、`tools/build-dist.mjs` 的护栏、
  `wrangler.toml` 的 KV id、签名字段顺序（见 `AGENTS.md`）

## 6. 安全检查

- [x] 当前文件无 `.env` / 密钥（已扫描 `sk-` / `ghp_` / `AKIA` / `PRIVATE KEY` / token 赋值）
- [x] `.gitignore` 覆盖 `.env`、`dist`、`node_modules`、`.wrangler`、`docs/screenshots`
- [ ] git 历史无密钥 —— **暂无 git 历史，首次提交前请再跑一次扫描**
- 备注：
  - `functions/api/_util.js` 里有 `SECRET = 'ring-road-sig-v1-2026'`。**这不是密钥**，是防刷签名的盐，
    前端可见；它的作用只是提高伪造成本 + 绑定设备，不承担保密职责。**改它会作废旧客户端的签名**，需要前后端同时发版。
  - `wrangler.toml` 里的 KV `id` 不是密钥（只是命名空间标识），但改错会读不到数据。

## 7. 待确认

1. **仓库还没建**：本机没有 git 仓库，也没有 git 可执行文件。需要所有者：装 Git（或 GitHub Desktop）→
   `git init` → 建私有 GitHub 仓库 → 首次提交 → 邀请 `ZYX-UG`（Write）。
2. **Cloudflare Pages 项目类型**：现在是 Direct Upload，需要改成 Git 集成（否则 push 不部署）。
3. **Cloudflare 账户邀请**（可选）：`524889292@qq.com`，角色待定。
4. **`ZYX-UG` 是否为 GitHub 用户名**：需在 `https://github.com/ZYX-UG` 确认不是 404。
5. `main` 分支保护是否已关闭（允许直接 push）。
6. 朋友机器 OS / Node 版本（文档按 Node 20+ 写）。
7. 仓库 URL 发过来后，把本文件第 1 节补全。
