# 冠军之路｜连续攻防与每日挑战部署交接

**本次只交付 GitHub 分支，尚未部署到 Cloudflare。**

- [新分支 feat/paired-plays-daily](https://github.com/shooter9191/RING-ROAD/tree/feat/paired-plays-daily) 基于上一版 407da8d，包含 202 人像素形象和攻防转换。分支头另有交接文档提交。
- [待部署代码 094bbfb870d6d3505fb47ce4571552ad72d4e9b0](https://github.com/shooter9191/RING-ROAD/commit/094bbfb870d6d3505fb47ce4571552ad72d4e9b0)。请按下文的 SHA 检出。旧手册 DEPLOY_202.md 指向上一版。
- 项目为 Cloudflare Pages 的 `ring-road`，正式域名为 [ring-road-13k.pages.dev](https://ring-road-13k.pages.dev/)。本次交付没有核对云端当前部署，发布前现场确认。

## 给接手 AI

> 先核对用户的发布授权。仅要求验收时，只在本地测试。需要发布预览时，先核对已有项目、生产分支、KV 与回滚点。收到正式上线授权后才发布生产。保留既有的排行榜、签名字段顺序和绑定。反馈 SHA、测试结果、截图及实际部署地址。不要合并 main 或把单文件演示上传为站点。

## 1　取码与本地测试

在新目录用 PowerShell 执行，使用能读取该私有仓库的 GitHub 登录。测试环境为 Node.js 24.24.0，游戏运行无需额外安装前端包。各段沿用同一会话。

```powershell
$ErrorActionPreference = 'Stop'
$sha = '094bbfb870d6d3505fb47ce4571552ad72d4e9b0'
$dir = Join-Path (Get-Location) ('ring-pairs-' + [guid]::NewGuid().ToString('N'))
git clone --no-checkout --branch feat/paired-plays-daily https://github.com/shooter9191/RING-ROAD.git $dir
if ($LASTEXITCODE -ne 0) { throw '克隆失败，请核对权限' }
Set-Location -LiteralPath $dir
git switch --detach $sha
if ($LASTEXITCODE -ne 0 -or (git rev-parse HEAD) -ne $sha) { throw '代码版本不符' }
Get-Content -Encoding utf8 AGENTS.md, wrangler.toml
git log --oneline HEAD..origin/main
npm.cmd test
if ($LASTEXITCODE -ne 0) { throw '测试失败' }
npm.cmd run build
if ($LASTEXITCODE -ne 0) { throw '构建失败' }
$files = @('index.html','css/screens.css','js/main.js','js/screens/game.js','js/sim/engine.js',
  'js/ui/court-pixel.js','js/ui/court-play.js','js/ui/audio.js','js/ui/highlight.js',
  'js/ui/daily.js','js/ui/online.js','js/screens/result.js','js/data/face-atlas.js',
  'assets/stars/roster-9259366128.png')
function Test-RingPairsBuild {
  if ((git rev-parse HEAD) -ne $sha -or (git status --porcelain)) { throw '工作区或版本有变' }
  if (!(Test-Path functions/api/daily.js) -or !(Test-Path wrangler.toml)) { throw '缺少 Pages Functions 或配置' }
  foreach ($f in $files) {
    if ((Get-FileHash $f).Hash -ne (Get-FileHash "dist/$f").Hash) { throw "构建不一致 $f" }
  }
}
Test-RingPairsBuild
```

本地离线试训运行 `node tools/preview202/pack.mjs`，打开 Ring-Road-202.html 任选首发。试训版不联网，不含正式选秀及每日榜入口。普通首页用 `npm.cmd run dev` 启动，访问 [本地首页](http://localhost:5178/) 或 [直达比赛](http://localhost:5178/?dev=1&fill=1&reveal=0&screen=game)。

**注意本地榜单连接**　js/ui/online.js 默认让 localhost 连接正式接口。测试提交用 `node tools/online-check.mjs` 的内存 KV。手动验证提交时，在独立浏览器配置中将 r2r.api 指向已隔离的测试服务，或拦截并模拟接口。不要向真实榜单发送测试成绩。

## 2　版本变化与验收

| 项目 | 预期现象 |
|---|---|
| 精选攻防 | 每节三个时间窗，每组一攻一防，第一球退防、接应、推进后直接接第二攻。换发起人会传球。第二球交代球权后再快进。节末、暂停和关键时刻的决策优先。 |
| 跑位 | 双高位、传切、反跑、外弹、底角上提、假掩护顺下、快攻跟进。变化由回合种子决定，同一场重放可能相同。检查两队、不同战术和 202 人试训。 |
| 美术 | 全场与最后一投共用悬臂篮架、橙色篮圈与交叉球网。检查左右、入网、扣篮回弹及手机裁切。 |
| 声音 | 在投篮、发球、长暂停时跳节。集锦点「跳到最后」后直接结算。跳过最后一投、退出、再开一场，核对无旧声且下一场正常出声。 |
| 每日三次 | 确认新局且存档成功扣一次，取消覆盖、刷新与续玩不扣。三次用完仍可续玩和看榜。本机日期零点换种子。每周冲刺不扣每日次数。 |
| 日榜 | 参照王朝榜显示队名、经理名、战绩与分数，突出本人，底部显示个人最高、排名和余次。无签名显示匿名经理。不同分数的三局只保留最高，重复提交同一签名不重复扣服务端次数。 |

验收桌面 1440×900 与手机 390×844。截图注明模拟榜单或真实只读数据。联调重点为前端与 Functions 同步发布。新日榜签名在原字段末尾按需附加 manager，旧数据缺失的经理名无法追溯。后端继续复用绑定 LB，按挑战日期和设备保存最多三个不同的提交签名，配额记录保留七天。新开局次数由浏览器存储记录，清空站点数据或换浏览器会改变本机身份。KV 并发写入不保证严格原子性。

## 3　授权后部署预览

从仓库根目录运行命令，保留同级的 functions 和 dist。参见 [Pages Functions 的目录规则](https://developers.cloudflare.com/pages/functions/get-started/)、[Wrangler 配置](https://developers.cloudflare.com/pages/functions/wrangler-configuration/) 和 [部署命令](https://developers.cloudflare.com/workers/wrangler/commands/pages/)。

```powershell
npx.cmd wrangler --version
npx.cmd wrangler whoami
npx.cmd wrangler pages project list
npx.cmd wrangler pages deployment list --project-name ring-road
```

核对账号、production 分支 main、预览分支 preview、当前正式部署 ID、域名和配置。比对当前生产代码是否有需保留的独立改动。确认没有并行发布。现有 wrangler.toml 未单独覆盖预览 KV，预览可能和正式站共用排行榜。保留现有命名空间与用户数据。发现配置差异先核实。取得预览部署授权后执行下一段。

```powershell
Test-RingPairsBuild
npx.cmd wrangler pages deploy dist --project-name ring-road --branch preview --commit-hash $sha
if ($LASTEXITCODE -ne 0) { throw '预览发布失败' }
```

粘贴命令返回的专属 URL，下面只做 GET 检查。如果站点启用 Access，使用已授权的登录会话验证。

```powershell
function Test-RingPairsSite([string]$BaseUrl) {
  $base = $BaseUrl.TrimEnd('/')
  $tmp = New-TemporaryFile
  try {
    foreach ($f in $files) {
      Invoke-WebRequest -Uri "$base/$f" -OutFile $tmp.FullName -ErrorAction Stop
      if ((Get-FileHash $tmp.FullName).Hash -ne (Get-FileHash "dist/$f").Hash) { throw "线上文件不符 $f" }
    }
    $day = Get-Date -Format 'yyyy-MM-dd'
    foreach ($path in @('/api/leaderboard',"/api/daily?period=daily&key=$day")) {
      $result = Invoke-RestMethod -Uri "$base$path" -ErrorAction Stop
      if ($result.ok -ne $true -or $result.top -isnot [array]) { throw "榜单接口异常 $path" }
    }
  } finally {
    Remove-Item -LiteralPath $tmp.FullName
  }
}
$preview = Read-Host '本次预览专属 URL'
Test-RingPairsSite $preview
```

## 4　正式发布与回滚

仅在用户明确要求正式上线、预览验收通过且确认生产分支为 main 后执行。先记录控制台可回滚的旧生产部署 ID 和 URL，沿用同一提交、产物与 Wrangler 版本。

```powershell
Test-RingPairsBuild
Test-RingPairsSite $preview
npx.cmd wrangler pages deploy dist --project-name ring-road --branch main --commit-hash $sha
if ($LASTEXITCODE -ne 0) { throw '生产发布失败' }
Test-RingPairsSite 'https://ring-road-13k.pages.dev'
```

若出现白屏、比赛卡死、榜单异常或签名错误，按授权在 Workers & Pages 的 ring-road 项目中，打开 Deployments，选此前成功的生产部署并执行 Rollback。按旧版内容复测首页、比赛及榜单 GET。站点回滚不会撤销 KV 或浏览器数据，勿清榜。参见 [Cloudflare 回滚说明](https://developers.cloudflare.com/pages/configuration/rollbacks/)。
