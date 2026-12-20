# 招牌技第三批 · 像素演出清单（给 GPT）

> v0.29.0 已上数值、触发、横幅与战报文字（`js/data/signatures.js` 登记、
> `js/sim/engine.js` 按 key 触发）。像素演出未做，按分工归 GPT：
> 在 `js/ui/signature-motion.js` 的 finishes / styleFinish 里按 key 补动作，
> 风格与前 30 种一致（动作 + 出手点 + 轨迹），不改触发与数值。
> 事件以 `ev.sig`（招牌技名）到达画面层，`motionKey` 已能按名查 key。

| 球员 | key | 招牌技 | 演出要点 |
|---|---|---|---|
| 威尔特·张伯伦 | wilt_hundred | 百分先生 | 指尖挑篮/单手扣，轨迹压平 |
| 拉里·伯德 | bird_talk | 大鸟垃圾话 | 出手前停顿一拍，解说带垃圾话 |
| 奥斯卡·罗伯特森 | oscar_engine | 三双引擎 | 背身碾压后分球 |
| 朱利叶斯·欧文 | drj_glide | 博士滑翔 | 罚球线起跳滑翔，滞空最长 |
| 杰里·韦斯特 | west_logo | Logo 先生 | 高弧线压哨出手 |
| 卡尔·马龙 | mailman_roll | 邮差挡拆 | 挡拆顺下铁肘开路，单手扣 |
| 摩西·马龙 | moses_putback | 二次进攻之王 | 连跳补篮，篮板落点动画 |
| 斯科蒂·皮蓬 | pippen_lock | 蝙蝠侠领防 | 长臂掏球，一条龙 |
| 查尔斯·巴克利 | barkley_coast | 飞猪快攻 | 自己运球过半场，屁股开路 |
| 大卫·罗宾逊 | admiral_block | 海军上将 | 正面大帽，敬礼收尾（可选） |
| 扬尼斯·阿德托昆博 | giannis_euro | 希腊怪兽 | 三步跨半场，欧洲步变向 |
| 约翰·斯托克顿 | stockton_pnr | 挡拆手术刀 | 击地传球穿人缝 |
| 史蒂夫·纳什 | nash_wind | 风之子 | 绕挡拆不减速，单脚抛投 |
| 伊赛亚·托马斯 | isiah_smile | 微笑刺客 | 低重心变向，笑脸解说 |
| 杰森·基德 | kidd_outlet | 长传快攻 | 四分卫长传，队友直接上篮 |
| 凯文·麦克海尔 | mchale_fridge | 低位冰箱 | 上下步晃起防守 |
| 帕特里克·尤因 | ewing_mid | 大猩猩中投 | 面框中投，落地怒吼 |
| 克里斯·保罗 | cp3_mismatch | 小打大 | 绕掩护急停中投 |

验收：18 种逐条在转播里见到专属动作；横幅/战报时序不变；
`npm test` + `npm run build` 全绿；版本号按 AGENTS.md 升第三位。
