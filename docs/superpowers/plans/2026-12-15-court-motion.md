# Court Motion Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 临场回合能看出脚步、球权交接与战术意图。
**Architecture:** js/ui/court-pixel.js 沿用原导演与骨骼。把站位和控制球的计算分开，用相同的时钟和现有 seq 联动。
**Tech Stack:** ES modules、Canvas 2D、Node 18+。
**Spec:** [动作设计](../specs/2026-12-15-court-motion-design.md)

## Global Constraints

零新增依赖。每节三回合、模拟、随机数、存档、终场回放和线上数据不动。分支 feat/court-motion，不部署。

## Review Focus

- 高低帧率下同样时间移动距离相近。
- 向左进攻也能正确挡拆。
- 持球中锋避免给自己掩护。
- 连续转传后球要回到真正的出手人。
- 最后一拍转入投篮时不丢球，手机画面能看清出手。

### Task 1 脚步与控球

- [ ] 在 tools/court-motion-check.mjs 用真实 createPixelCourt 推进帧，检查 30/120Hz 位移差、球触地、两手交替与接球。用 node tools/court-motion-check.mjs 确认旧版失败。
- [ ] 调整 js/ui/court-pixel.js 的 tick、targetPose 和传球，按 dt 移动，球从手里出发，传球锁定起点并跟随接球手。
- [ ] 重跑同一测试，要求上述断言全部通过。

### Task 2 五人配合

- [ ] 在 tools/court-motion-check.mjs 加入左右镜像、换防延续、同位置阵容、连续传球与出手测试，先验证失败。
- [ ] 新增 js/ui/court-play.js 给导演计算战术目标，按 seq、角色与拍子分配位置。串联掩护、切出、顺下与防守轮转。让出手延续上拍的位置。
- [ ] 用相同命令确认回合完成。实机查看横竖屏动作，修正球权跳转、穿人和遮挡。

### Task 3 集成

- [ ] 把新回归接入 package.json，更新 CHANGELOG.md。npm test 与 npm run build 全绿，git diff --check 无报错后，提交「调：让临场控球脚步和攻防跑位跟随战术节奏」。
