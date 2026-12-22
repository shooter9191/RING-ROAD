# 时期卡史实来源

- 202 位球员，606 张可玩卡。532 张有历史常规赛记录：209 张经典或手写卡、198 张新秀、125 张生涯末期。74 张仍是游戏推演，不把最近一个赛季误称为生涯末季。
- 图鉴与阵容档案的球队、赛季按收录记录显示；不从游戏球队列表的首尾推断首末站。图鉴年代按赛季开始年份划分；未核实的时期卡可在「全部」查看，不归入具体年代。这些档案展示不改六维、总评、薪资、比赛与选秀数据、原卡 ID 或旧档格式。生涯荣誉与该季场均分开。
- NBA/BAA/ABA 常规赛，不用季后赛或季中数据。新秀取首个有出场记录的赛季；经典取原卡指定赛季；手写分队时期用该队记录；有多个球队的普通时期用来源的全季合计，列出所有球队，不把合计挂到单一球队。
- 末季按较早的最后记录处理，标签指所收录联盟的末季，不代表球员退出所有联赛。最近赛季没有出场不能证明已退役。例外：NBA 已确认 [克里斯·保罗退役](https://www.nba.com/news/chris-paul-announces-nba-retirement)，最后出场为 2025–26 快船。2026–27 未结束，不入库。
- 缺失不是零。早年 NBA 抢断、盖帽尚未官方统计；ABA 依据原始行是否有记录。年龄沿用来源的赛季年龄。

## 复现

来源：[发布者数据集（CC0）](https://www.kaggle.com/datasets/sumitrodatta/nba-aba-baa-stats)，转录自 Basketball-Reference。下载[固定版本 Player Per Game.csv](https://raw.githubusercontent.com/sumitrodatta/bball-reference-datasets/2193619c0ebb671b8a3ce495edfbeaa666726e5c/Data/Player%20Per%20Game.csv)，用 `python3 tools/build-edition-history.py "/path/to/Player Per Game.csv"` 刷新。CSV 的 SHA-256 在生成文件里。代码用标准化姓名唯一匹配，四个别名或重名须显式认定，未匹配或歧义报错。

## 官方交叉核查

- [贾巴尔新秀季](https://www.nba.com/news/best-rookie-seasons-nba-history)、[弗拉格 2025–26](https://www.nba.com/news/starting-5-april-28-2026)、[NBA 历史统计说明](https://www.nba.com/stats/help/faq)。
- [乔丹最佳防守球员年份](https://www.nba.com/news/history-defensive-player-of-the-year-winners)、[科比历季数据](https://www.nba.com/lakers/history/alumni/kobe-bryant)及[球衣号码](https://pr.nba.com/kobe-bryant-jersey-retirement-numbers/)、[单场历史得分榜](https://www.nba.com/news/most-points-scored-by-a-player-in-an-nba-game)。
- [奥尼尔魔术时期数据](https://cdn.nba.com/teams/uploads/sites/1610612753/2022/11/orlando-magic-media-guide-2022-23.pdf#page=83)及[共享全明星 MVP](https://www.nba.com/news/history-season-review-1999-00)。
- [詹姆斯 2012–13 命中率](https://www.nba.com/stats/leaders?Season=2012-13&SeasonType=Regular+Season)、[库里 2022 总决赛数据](https://www.nba.com/playoffs/2022/the-finals/stats)、[杜兰特 2016–17 数据](https://www.nba.com/warriors/news/curry-durant-green-allnbateams-20170518)。
