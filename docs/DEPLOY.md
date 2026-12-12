# DEPLOY — 部署手册

项目：**ring-road** ｜ 线上：https://ring-road-13k.pages.dev/

---

## 两条部署方式（选一条）

### A. Git 集成（交接清单要求的方式）——push 即上线

> ⚠️ **当前项目还不是 Git 集成**，是 Direct Upload。要启用需要仓库所有者操作一次。

1. Cloudflare 后台 → **Workers & Pages** → 项目 `ring-road` → **Settings → Build & deployments**
2. **Connect to Git** → 选 GitHub → 授权 → 选仓库
3. 填：
   | 项 | 值 |
   |---|---|
   | Production branch | `main` |
   | Build command | `node tools/build-dist.mjs` |
   | Build output directory | `dist` |
   | Root directory | 留空（非 monorepo） |
4. 保存后推一次 `main`，看部署是否成功
5. 确认 **KV 绑定还在**：Settings → Functions → KV namespace bindings → `LB` → `cd808baf249849ed809c7c946e69ae49`
   （`wrangler.toml` 里也有 `[[kv_namespaces]]`，Git 集成构建会读它）

之后：`git push` → 1~3 分钟线上更新。Preview：推任何非 `main` 分支都会出预览地址。

### B. Direct Upload（现在的方式）——命令行手动发

```bash
# 一次性：生成一个只含 Pages: Edit 的 token（见「权限」）
export CLOUDFLARE_API_TOKEN=...        # Windows: $env:CLOUDFLARE_API_TOKEN="..."

npm run deploy           # 构建 + 直传生产分支
npm run deploy:preview   # 构建 + 直传 preview 分支
```

底层命令：
```bash
node tools/build-dist.mjs
npx wrangler pages deploy dist --project-name ring-road --branch main --commit-dirty=true
```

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
