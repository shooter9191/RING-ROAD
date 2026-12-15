# 冠军之路｜202 人像素形象与攻防转换部署手册

**部署目标**　[75ae4953a6ea2c7fb2bde02fec945b1d4771a1ac](https://github.com/shooter9191/RING-ROAD/commit/75ae4953a6ea2c7fb2bde02fec945b1d4771a1ac)　·　[GitHub 功能分支](https://github.com/shooter9191/RING-ROAD/tree/feat/court-transition-202)　·　Cloudflare Pages 项目 `ring-road`

## 交给接手 AI

> 从私有仓库 shooter9191/RING-ROAD 的 feat/court-transition-202 分支取得本文指定的完整代码提交。先在新目录跑全套测试和构建。获得预览部署授权后，发布到既有 Cloudflare Pages 项目的 preview 分支，回传专属地址、桌面和手机实拍及只读检查结果。正式发布需要单独授权。不要合并 main、清空排行榜、修改 KV 或把离线试训页当成生产入口。出现异常时报告失败步骤与实际版本。

本手册所在的提交可以晚于上面的代码提交。**发布锁定上面的代码 SHA**。交付时 GitHub 的 main 为 b200e0d，另有 4 个立绘切片相关提交。原机的 feat/player-rendering 曾回退到 d6725bf。本版从 b6f7270 独立开发，先接入 202 人头像，再加入攻防转换。发布前确认线上是否有其他必须保留的功能。如果需要合并，必须对新提交重新构建、测试和预览。

## 1　独立取码

在 Windows PowerShell 中使用已获仓库读取权限的账号、Git 和 Node.js。交付时的本地测试环境为 Node.js 24.24.0。下面的命令按顺序在同一会话执行，非零退出码先排查。

```powershell
$ErrorActionPreference = 'Stop'
$sha = '75ae4953a6ea2c7fb2bde02fec945b1d4771a1ac'
$dir = Join-Path (Get-Location) ('ring-release-' + [guid]::NewGuid().ToString('N'))
git clone --no-checkout --branch feat/court-transition-202 https://github.com/shooter9191/RING-ROAD.git $dir
if ($LASTEXITCODE -ne 0) { throw '克隆失败，检查仓库权限' }
Set-Location -LiteralPath $dir
git switch --detach $sha
if ($LASTEXITCODE -ne 0 -or (git rev-parse HEAD) -ne $sha) { throw '发布版本不符' }
git log -1 --oneline
git log --oneline HEAD..origin/main
Get-Content -Encoding utf8 AGENTS.md, docs/FACES_202.md, wrangler.toml
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw '回归失败' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw '构建失败' }
```

游戏使用原生 ES 模块。以下检查确认 198 人图集及原四人资源均来自指定版本。共用渲染器在 js/ui/court-pixel.js，退防和分路在 js/ui/court-play.js，计分与镜头时序在 js/screens/game.js，模拟器仅向投失事件附加已有的篮板球员 ID。

```powershell
$files = @('index.html','js/screens/game.js','js/ui/court-pixel.js','js/ui/court-play.js',
  'js/ui/highlight.js','js/sim/engine.js','js/data/face-atlas.js',
  'assets/stars/roster-9259366128.png','assets/stars/jordan.png','assets/stars/oneal.png',
  'assets/stars/iverson.png','assets/stars/harden.png')
function Test-RingRoadBuild {
  if ((git rev-parse HEAD) -ne $sha -or (git status --porcelain)) { throw '工作区或版本已改变' }
  if (!(Test-Path functions/api/leaderboard.js) -or !(Test-Path wrangler.toml)) { throw '请回到仓库根目录' }
  foreach ($f in $files) {
    if ((Get-FileHash -LiteralPath $f).Hash -ne (Get-FileHash -LiteralPath "dist/$f").Hash) { throw "产物不符 $f" }
  }
}
Test-RingRoadBuild
```

本地试玩可运行 `npm.cmd run dev`，打开 [快速比赛入口](http://localhost:5178/?dev=1&fill=1&reveal=0&screen=game)。可用 `node tools/preview202/pack.mjs` 生成离线选人版 Ring-Road-202.html。该文件跳过选秀、不写本机正式存档，不能用于检验经营数值或线上榜单。线上站点从常规首页进入。

## 2　检查发布环境

在仓库根目录运行。使用现有 Wrangler 登录，或由部署环境安全提供凭据。不要把令牌写进文档、聊天或 Git。

```powershell
npx.cmd wrangler --version
npx.cmd wrangler whoami
npx.cmd wrangler pages project list
npx.cmd wrangler pages deployment list --project-name ring-road
```

- 确认账号、既有项目 ring-road、生产分支 main 和 [正式域名](https://ring-road-13k.pages.dev/)。记录可回滚的上一次成功生产部署 ID、URL、时间及版本。确认没有并行发布任务。
- 核对 wrangler.toml 和控制台中的 LB 绑定。本版没有单独的 env.preview 覆盖，预览可能共用正式排行榜。若已有不同的预览绑定，先核实差异。仅用 GET 检查，禁止测试写榜。参见 [Pages 配置作用范围](https://developers.cloudflare.com/pages/functions/wrangler-configuration/)。
- 从仓库根执行命令，静态文件取自 dist，Functions 来自同级 functions/api。不要只拖放 dist。参见 [Functions 目录要求](https://developers.cloudflare.com/pages/functions/get-started/) 和 [Wrangler Pages 命令](https://developers.cloudflare.com/workers/wrangler/commands/pages/)。

## 3　预览和验收

获得预览授权后执行。保存命令返回的本次部署专属 URL。

```powershell
Test-RingRoadBuild
npx.cmd wrangler pages deploy dist --project-name ring-road --branch preview --commit-hash $sha
if ($LASTEXITCODE -ne 0) { throw '预览发布失败' }
```

以下脚本只读取站点。若站点配置了 Cloudflare Access，使用获授权的会话完成相同检查，保留访问保护。

```powershell
function Test-RingRoadSite([string]$BaseUrl) {
  $base = $BaseUrl.TrimEnd('/')
  $tmp = New-TemporaryFile
  try {
    foreach ($f in $files) {
      Invoke-WebRequest -Uri "$base/$f" -OutFile $tmp.FullName -ErrorAction Stop
      if ((Get-FileHash $tmp.FullName).Hash -ne (Get-FileHash "dist/$f").Hash) { throw "线上文件不同 $f" }
    }
    $board = Invoke-RestMethod -Uri "$base/api/leaderboard" -ErrorAction Stop
    if ($board.ok -ne $true -or $board.top -isnot [array]) { throw '榜单 GET 异常' }
    Write-Output "已核对 $base 的关键文件和榜单 GET"
  } finally {
    Remove-Item -LiteralPath $tmp.FullName
  }
}
$preview = Read-Host '粘贴预览专属 URL'
Test-RingRoadSite $preview
```

在独立浏览器配置文件里验证，避免调试入口覆盖已有存档。分别检查桌面 1440×900 和手机 390×844。

- [ ] 首页正常。为预览专属 URL 加上 `/?dev=1&fill=1&reveal=0&screen=game`，观察双方各五人。确认新头像、原四人和对手身份，缺图时仍能显示球员。
- [ ] 慢速观察至少一次双方各自进球。球落筐才更新比分与战报。得分方退防，另一方在底线外发球，后卫接球运过半场，两翼拉开，发球人跟进。发球后镜头跟球，球不会回到刚得分的人手里。
- [ ] 投失后核对篮板归属，失误后就地转换。看转播栏的落位、掩护、空切、传球、出手及快进提示。比赛仍按每节精选回合播放，节末和独立集锦不额外发球。
- [ ] 换人、暂停、继续、跳节、叫暂停及慢中快三档均能正常执行。控制台无新增报错。记录预览 URL、SHA、部署 ID、截图及未通过项。

## 4　正式发布与回滚

仅在用户明确批准正式上线、预览已通过且生产分支确认为 main 后执行。沿用同一目录、同一份构建和 Wrangler 版本。运行前再次确认记录的旧生产部署仍可回滚。

```powershell
Test-RingRoadBuild
Test-RingRoadSite $preview
npx.cmd wrangler pages deploy dist --project-name ring-road --branch main --commit-hash $sha
if ($LASTEXITCODE -ne 0) { throw '正式发布失败' }
Test-RingRoadSite 'https://ring-road-13k.pages.dev'
```

发布后复测正式首页和普通比赛，回传实际生产部署 ID。若出现白屏、脚本或图集不符、比赛卡住、榜单异常，按授权在 Cloudflare 控制台的 Workers & Pages 中进入 ring-road，打开 Deployments，选发布前记录的成功生产部署，执行 Rollback 并确认。对照旧版本恢复后的首页、比赛和榜单 GET 验证。不要用新版本文件哈希检查旧站。回滚站点不会撤销外部数据写入。详见 [Cloudflare Pages 回滚说明](https://developers.cloudflare.com/pages/configuration/rollbacks/)。
