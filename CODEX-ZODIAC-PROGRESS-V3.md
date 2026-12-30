# 十二星座狼人杀 第三轮整改进度 V3

日期 2026-12-29。当前分支 `12-xingzuo`。本轮保留全部未提交修改、原始素材和既有输出，没有推送或发布。

## 执行范围

按根目录 `plan.md` 连续执行阶段 0、A、B、C、D、E、F。使用真实 M 组网页录制、旧 N/G 批次可用文件、离线回放、请求替身和现有本机授权资源。未启动新付费对局，未调用收费合成，未删除原件。

主运行目录为 `output/zodiac-review/v3/implementation-20261229-201229`。最新复测目录为 `final-verification/20261229-133113-597`。修订样片和媒体检查位于 `deliverables/revised/`。

## 34 项任务状态

|任务|状态|证据摘要|
|---|---|---|
|0.1|通过|基线快照、分支、HEAD、状态、源码指纹与差异已保存|
|0.2|通过|verify-zodiac-v3.ps1 支持 Manifest/Latest 并冻结输入|
|0.3|部分|M/N/G 分批运行，N 批次原 MP4 缺失但未中断|
|0.4|通过|M 组事件、视角、配对、导入和导演检查完成|
|A.1|通过|决胜技能、跨轮票型、事实纠错和终局事件已进入导演|
|A.2|通过|评分分项、证据链、必要前情和揭晓时点已保存|
|A.3|部分|网页制作台已验证 M3/M6，第二候选与失效选题流程仍缺完整人工签收|
|A.4|部分|修订 M6 已移除提问中的终局泄漏，公开/上帝回放仍待完整人工复核|
|A.5|通过|座号置换、时码平移、关键证据移除、错误身份变体通过|
|A.6|部分|M3/M6 修订 MP4/SRT/timeline/edition 已导出，声音和人工批准未完成|
|B.1|通过|请求日志保存逻辑动作、请求号、尝试次数和失败类型|
|B.2|通过|超时、手动重试、迟到响应、格式错误替身回放完成|
|B.3|部分|离线恢复通过，真实 API 断线/刷新/重启尚未实战|
|B.4|通过|M5 两段等待仅压缩无信息区间并保留两端事件|
|B.5|部分|四个 MP4 可解码且每段保留 5 秒，缺有声 SRT/逐帧最终签收|
|C.1|通过|12 人星座取证、改票、受压、扮狼配置已测试|
|C.2|部分|48 份匿名输入和盲评键已生成，缺真实模型输出|
|C.3|部分|M 组发言统计和重复观点检查完成，缺 30 局自然对照|
|C.4|部分|1000 种子与固定/轮换输入已跑，缺真实轮换行为分布|
|C.5|部分|决策历史隔离和猎人/夜间规则有离线证据，模型调用为 0|
|D.1|通过|经典模式默认关闭，实验模式预算、轮数和权限已测试|
|D.2|部分|浏览器上下文送达和公开过滤通过，缺真实 API 跨轮/断线/换视角|
|D.3|部分|超时/格式错误回退经典流程通过，网页恢复路径待验证|
|D.4|部分|经典/实验离线对照已交付，缺真实收益数据|
|E.1|部分|N4-H1 目标时段与报号读法已锁定|
|E.2|部分|5 句本机 Qwen 局部候选生成并机器匹配，未混入最终成片|
|E.3|部分|旧批和新批数字检查有证据，最终混音复核未完成|
|E.4|待验证|盲听矩阵已生成，人工结果为空|
|E.5|未通过|无最终混音、连续试听、封面和平台预览|
|F.1|通过|Node 42/42+26/26，Python 35/35，npm test 967/967，lint/diff-check 通过|
|F.2|部分|冻结清单、版本文件、关键帧和样片已保存，平台裁切未人工确认|
|F.3|部分|M6/M3/M5/N4-H1/N2-H1 样片已交付，正式有声版缺失|
|F.4|部分|V2 25 项回归已对照，旧 EPERM 和人工边界保留|
|F.5|通过|回退压缩包、状态和差异文件已保存，releaseReady=false|

## 已交付样片

- M6 修订样片 `output/zodiac-review/v3/implementation-20261229-201229/deliverables/revised/M6/preview.mp4`
- M3 修订样片 `output/zodiac-review/v3/implementation-20261229-201229/deliverables/revised/M3/preview.mp4`
- M6/M3 的 `subtitles.srt`、`timeline.json`、`edition.json`、`audio-review.json` 同目录保存
- M5 等待对照 `deliverables/M5/wait-1-before.mp4`、`wait-1-after.mp4`、`wait-2-before.mp4`、`wait-2-after.mp4`
- N4-H1 与 N2-H1 旧样片 `deliverables/E/legacy-samples/N4-H1/preview.mp4`、`N2-H1/preview.mp4`
- N4 局部本机声轨候选 `deliverables/E/local-repair/voice/`，只用于内部试听，未接入最终混音

## 关键证据

- 固定 M 组 `fixed-20261229-205939-419`
- 最近完局 `latest-20261229-205939-419`
- 请求恢复 `deliverables/B/request-replay/request-replay.json`
- C 阶段材料 `deliverables/C/`
- D 阶段材料 `deliverables/D/comparison.json` 与 `deliverables/D/browser-real/`
- 修订媒体检查 `deliverables/revised/final-media-check.json`
- N4 重录计划 `deliverables/E/legacy-samples/N4-H1/redub-plan.json`
- 进度和验收报告 `CODEX-ZODIAC-PROGRESS-V3.md`、`CODEX-ZODIAC-ACCEPTANCE-V3.md`

## 测试与复测

执行命令和日志位于 `output/zodiac-review/v3/implementation-20261229-201229/final-verification/20261229-133113-597/`。

- 录制专项 Node 42/42 通过
- V3 导演、协商、声音、总验收专项 Node 26/26 通过
- wolf-video-cut Python 35/35 通过
- `npm.cmd test` 967/967 通过
- `npm.cmd run lint` 通过
- `git diff --check` 通过
- `scripts/zodiac-v3-final-media-check.py` 检查 M6/M3 解码、尺寸、H.264、24fps、PTS、SRT ≤1ms、音轨存在和揭晓顺序。两条均通过机器检查

## 当前阻碍

1. M5 对照片段没有音轨，计划要求的最终有声时码和逐帧落点不能签收。
2. C 阶段缺真实新模型输出和每组至少 30 局自然数据，不能判断长期人格差异。
3. D 阶段缺真实 API 协商对局，不能判断策略收益或完整恢复路径。
4. E 阶段没有最终授权配音混音，未完成连续试听、盲听、封面、平台预览和人工批准。
5. N 批次原 MP4 缺失，N4-H1/N2-H1 只能复核已有旧样片，不能声称旧原片重新跳播通过。

所有正式发布状态保持 `releaseReady=false`。
