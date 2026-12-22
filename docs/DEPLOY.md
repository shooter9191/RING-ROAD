# DEPLOY — 部署手册

项目：**ring-road** ｜ 线上：https://ring-road-13k.pages.dev/

---

## 日常发布：`npm run release`（唯一入口）

项目是 Direct Upload，发布由同一个 `npm run release` 驱动（本地或 GitHub Actions 手动运行），**不要裸 `git push` 或直接调 `wrangler` 发布**。

```bash
npm run release:sync   # 开工 / 发布前先查：远端有新提交就取下来，本地未提交时不动
npm run check:release  # 只读：本地 HEAD、GitHub main、上次基线、待发布文件
npm run release        # 核对基线 → 测试和构建 → 上传并全量验证预览 → 更新 GitHub main → 上传并全量验证生产
```

`npm run release` 的顺序和护栏：

1. 读取 GitHub `main` 最新提交，与本地 `HEAD` 的文件树比较。远端前进了就停止并提示先 `release:sync`；本地与远端都有改动也停止，**绝不覆盖别人的提交**。
2. 工作区必须干净；先跑完整 `npm test`、再 `npm run build`。测试期间远端若变化，本次不上传。
3. 从同一份 `dist/` 递归生成完整清单：HTML、包括动态引入在内的 JS、所有 CSS、字体、图片等资源；不依赖刚同步过的 Git diff。Pages 的 `_headers` 等控制文件不作为可下载资源，只参与本地构建指纹。
4. 先上传 `preview`，在本次不可变部署地址及预览别名逐个核验所有文件的 SHA-256，同时复核已删除路径。两处任一文件错误、别名滞后或本地内容期间改变，即停止，**不会调用生产上传**。
5. 预览过关后再次检查 GitHub main，然后才非强制发布 GitHub main、上传同一构建到 `main`，并校验生产部署地址及生产别名。生产上传后的验证若失败会报错，不代表自动回滚。

`npm run deploy:preview` 只发布并验证预览，不动 GitHub main 或生产；`npm run deploy:prod` 不另传预览，但必须持有同一代码树和构建的预览凭据，并在生产上传前重新完整验证两处预览。可直接运行 `npm run release` 顺序完成两端。

同步基线记在本机 `.git/ring-road-release.json`（不提交、跟这台机器走）。GitHub API 不通时工具会直接报错停下，不会悄悄拿旧版发布。`docs/DEPLOY.md` 和 `AGENTS.md` 是规矩；脚本是执行者。

---

## 部署方式（背景与手动兜底）

### A. GitHub Actions（推荐：只在需要发布时手动触发）

保留现有 Direct Upload 项目，不转换 Git 集成、不重建项目。不改域名、Functions 或 KV 绑定。参照 [Cloudflare 官方 Direct Upload CI 指南](https://developers.cloudflare.com/pages/how-to/use-direct-upload-with-continuous-integration/)。

首次由仓库所有者配置：

1. Cloudflare 控制台创建限定该账户的 API Token，仅授予 `Account → Cloudflare Pages → Edit`。不要授予 Workers KV Storage 权限或管理员权限。Pages Edit 是账户级权限，包含项目管理操作；不要复制到聊天、代码或日志，可以按需设置过期时间并轮换。
2. GitHub 仓库 → Settings → Environments → New environment，名称填 `cloudflare-pages`。在 Deployment branches and tags 中选择 Selected branches and tags，只允许分支 `main`。如账户支持，可设置 required reviewers。
3. 在该 Environment 的 Environment secrets 中添加 `CLOUDFLARE_ACCOUNT_ID`（项目所属账户 ID）、`CLOUDFLARE_API_TOKEN`（上一步生成的令牌），不要放在仓库源码或普通变量中。
4. GitHub 仓库 → Actions → **Publish Ring Road (manual)** → **Run workflow**，选择 `main`。仅手动触发，不会因为 push 或 PR 自动上线；流程依次运行 `release:sync`、`check:release` 和 `release`。
5. 查看该次运行日志，只有预览的部署地址和别名全部核验通过，才上传正式服；正式部署地址和别名也必须核验通过才算成功。失败应停止并检查实际线上版本，不能假定已经回滚。

CI 的 GitHub 权限为只读，不能替团队推送或覆盖代码；同一时间仅允许一个发布任务运行。完整拉取历史以核查删除路径，使用现有发布脚本，不重复实现验收逻辑。令牌缺失、非 `main` 分支或版本基线有变化时不发布。首次启用仍需进行真实的预览和生产验收。

### B. Direct Upload（本地手动发）

如果已有有效 Wrangler 登录，可继续通过 `npm run release` 完成。仅有静态文件的后台拖拽上传无法处理本项目的 Pages Functions，因此不能用于正式发布。排查底层工具时参考上方完整流程，不以单独的 Wrangler 命令代替正式发布。

---

## 构建

```bash
npm run build     # = node tools/build-dist.mjs
```

产物 `dist/`，包含 `index.html / css/ / js/ / assets/ / functions 由 Pages 自动处理`。
构建脚本带**护栏**：关键 CSS/JS 文件过小或缺关键选择器会直接中止（防「文件被写空还上线」）。

## 本地开发

```bash
npm run dev       # http://localhost:5178
npm test          # 回归：冒烟 + 8 季王朝闭环
```

本地没有 Wrangler 时，联网接口会失败 → 界面自动退回「未联网 · 只显示本机记录」，单机玩不受影响。

## KV 数据（唯一不可再生的东西）

| 键 | 内容 |
|---|---|
| `scores` | 王朝排行榜（分数/季数/冠军/球衣） |
| `teams` | 挑战殿堂（最强阵容） |
| `pvp` | 挑战战绩 |

```bash
npm run backup:kv      # → docs/kv-backup-YYYY-MM-DD-HHmm.json
```

**清空/改写前必须先备份。**

## 回滚

- **Git 集成**：Cloudflare 后台 → Deployments → 选上一个成功部署 → **Rollback**（未验证，标注「未验证」）
- **Direct Upload**：`git checkout <上一个 commit>` → `npm run deploy`
- KV 数据回滚：用备份文件 `npx wrangler kv key put teams --path <file> --namespace-id <id> --remote`

## 权限（给别人部署时给什么）

Cloudflare 的 Pages / KV 权限是**账户级**，不能只授权单项目。最小给法：

| 权限 | 能做什么 | 建议 |
|---|---|---|
| **Account → Cloudflare Pages → Edit** | 部署、删项目、改环境变量 | 日常协作给这个 |
| Account → Workers KV Storage → Edit | 读/改/清排行榜数据 | **默认不给** |
| 账户成员 + Administrator | 一切 | 别给 |

部署本身**不需要** KV 写权限（Functions 用绑定，不走 token）。

## 安全注意

- `functions/api/_util.js` 的 `SECRET` 是**签名盐**（前端可见，防刷用，不是密钥）。
  改它需要前后端同时发版，否则旧客户端上传全部 `bad sig`。
- 不要提交 `.env`、`docs/kv-backup-*.json`、`docs/screenshots/`。
- 排行榜数据清空不可恢复，先备份。
