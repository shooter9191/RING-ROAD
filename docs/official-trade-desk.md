# 标准十场试用：正式交易桌
基线：`b503b27`。界面与交互分别参考 #58（`c4bb8cc`）和 #59（`5a6adff`），没有合入旧库存的合同、关注或成交写入。
* 浏览时读取目标球队当年的合同席位，不以综合预测首发。健康与实际出场另由比赛决定。第六席之后是替补；遇到 7 人/9 人待补裁时，如实列出现有人数。
* 双方筹码与估值、AI 105% 要价、实际帽额分开。单项补价是重验后的选项，不提交交易；可撤回再决定。星标按精确时期卡跟随所属球队；待签和未在名单的卡不能跳回原队。
* 成交后，从正式双边回执读取两侧球员与签的去向、原约、当时估值；拿不到的旧数据标「未记录」。只读自己的真实交易，不把 AI 间交易、假历史或市场候选写入历史。仍由原成交动作负责签约、工资、补贴和存储版本校验；关注变更也应先持久保存再改屏幕。
* 无开关切换，无版本号改动。不改变旧制赛果、报价/成交或旧制交易台；十五场与挑战同样不启用。
* 数值与回执回归：`node tools/official-desk-check.mjs`。手机两入口实测需先以 `FIXTURE_DIR=/tmp/old node tools/official-activation-career.mjs` 存下种子 73 的真实赛果，再运行 `D1_FIXTURES=/tmp/old DESK_FIXTURES=/tmp/desk node tools/official-desk-check.mjs` 和 `DESK_FIXTURES=/tmp/desk CHROMIUM_EXECUTABLE=... node tools/official-desk-browser.mjs`。两个临时目录需先创建；无外部请求、不会写排行榜。
