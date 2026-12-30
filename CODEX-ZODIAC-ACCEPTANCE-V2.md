# 十二星座第二轮整改 V2.0 验收

验收日期为 2026-12-28。执行分支为 `12-xingzuo`，基线提交为 `6d5d01b`。本报告以 `CODEX-ZODIAC-REMEDIATION-V2.md` 和 `CODEX-ZODIAC-PLAN.md` 为依据，保留用户已有改动、原始录像、原始台词和所有失败目录。

## 总体结论

- 六局权威数据已复测。6 个唯一游戏 ID，782 个事件，256 段发言，251 张选票，30 次汇总。
- R0、R2、R3、R4、R5、R6、R7 的机器检查和真实网页或实际媒体证据已形成。R1 的四种真实录制组合在 `cap16` 通过。
- 最终全量运行 `v2-final-20261228-191019-655` 中，原始指纹、composition、import、privacy、director、audio、behavior、studio、delivery 通过。capture 在当前桌面会话中因可见窗口超时失败，未被改写为通过。已有 `cap16` 真实网页四组合证据仍有效。
- 当前没有正式发布版本。所有样片保持 `releaseReady=false` 和 `humanReviewed=false`。真实付费配音、连续人工试听、同模型新对局、平台发布页预览和人工封面选择列为待验证。

## 25 项逐项结果

状态只使用“通过”“部分”“未通过”“待验证”。“通过”表示本项所列机器、网页或媒体范围已经满足，仍可能受发布门禁约束。

| 编号 | 项目 | 状态 | 已验收证据 | 剩余风险或边界 |
|---:|---|---|---|---|
| 01 | 录制完成与发布标记 | 通过 | `recording-manifest.cjs`、42 项录制回归、`cap16` 四组合、清单三态检查 | `releaseReady=false` 是发布门禁结果，不是录制失败。人工复核后才能改变 |
| 02 | 片头包装不漏票 | 通过 | 时间线回归、六局事件映射、B 实际导出 `b-example/short` | 完整六局最终配音成片仍未制作 |
| 03 | 等待压缩后不错位 | 通过 | B3 实际 MP4，5 秒源时码删前置 2 秒后为 3 秒，加 3 秒片头后为 6 秒 | 仅验证本地样片和六局重绘，不代表平台预览通过 |
| 04 | 游戏与剪辑数据协议 | 通过 | 六局规范导入 6/6，N2 私有猎人提示迁移，JS 与 Python 事件检查 | 旧外部工程仍需按兼容清单逐个迁移 |
| 05 | 字幕分页与事件指纹 | 通过 | 782 条事件、3,092 页复原，录制和导出指纹测试，`cap16` 多页实帧 | 原始录屏中被截掉的像素不能恢复，重绘片段已标注来源 |
| 06 | 数字读法与核验 | 部分 | 连续座号 46/46 正反例、交换和删除座号报警、共用音色和本地 ASR 检查 | 356 处数字仍是歧义或待核，7 句机器报号分歧需人工复听 |
| 07 | 首验和首刀偏好 | 部分 | 1,000 组固定种子合法性和候选集检查 | 六局真实数据仍有座位集中，未以强制分票或新局掩盖 |
| 08 | 减少重复观点 | 部分 | 讨论索引、重复检查、轮次字数目标和 26 项行为回归 | 未完成 12 人同场景盲评，不能宣称人物重复率已改善 |
| 09 | 人格影响判断和行动 | 部分 | 固定与轮换人物配置、48 场景、取证和改票规则检查 | 尚无隐藏姓名和星座的人工辨识结果 |
| 10 | 配音变速与总时长 | 待验证 | 已有语速和时长检查模块，交付报告记录音频段 | 未连续人工试听最终混音，也未批准临时声轨为最终配音 |
| 11 | 星座声音档案 | 待验证 | `character-voice-profiles.cjs` 和同句、相邻对白、密集报号矩阵 | 共用音色的盲听仍需人工完成 |
| 12 | 狼队战术协商 | 部分 | 默认关闭、预算、超时回退、幂等和权限隔离回归通过 | 未在新模型或新付费对局中实战验证实验协商 |
| 13 | 当时可见决策证据 | 部分 | 行动证据记录、公开序号过滤、私有信息隔离和上下文回归 | 六局真实请求未产生足够的新增查验和狼刀证据样本 |
| 14 | 赛后综艺导演 | 通过 | 真实网页 N4 唯一票、N2 三轮 PK、旧 G2 纠错主题，26 个证据节点 | 标题和结尾问题仍需人工审阅 |
| 15 | 高光评分与自动选题 | 部分 | 关键票、PK、纠错、集体冲票评分和最多 5 个主题回归 | 未做完整人工选题比较，普通同票只保留为低证据主题 |
| 16 | 内容模式与平台分开 | 通过 | `target_platform`、`content_mode`、缓存指纹和跨平台旧模板拒绝测试 | 尚未打开真实平台发布页 |
| 17 | 双人对峙与历史证词 | 部分 | 真实 N4 和旧 G2 证据定位，双人点名回应模块和构图检查 | 仍需人工确认小屏和横屏观看效果 |
| 18 | 同局双视角独立重放 | 部分 | 公开与上帝权限过滤、重放不请求 AI、私有事件扫描 | 已有六局为三局上帝和三局猜狼配对，缺同一游戏 ID 的双视角原始录制对照 |
| 19 | 观众竞猜 | 通过 | 真实网页选择、唱票前锁定、刷新、跳过、改判、四狼预测、终局计分和上帝视角失格 | 竞猜成绩不进入 AI 上下文，导出视频只保留可选问题停顿 |
| 20 | 表情与情绪配音 | 部分 | 公开话语和压力触发、关闭回退中性、不能读真实阵营的回归 | 真实音色可辨性和连续音画同步仍待人工试听 |
| 21 | 栏目与单集封面 | 待验证 | 栏目图和单集模板、标题证据约束、封面逻辑检查 | 未调用付费生图，未做平台预览和人工选封面 |
| 22 | 制作管理页面 | 通过 | `studio8` 真实网页，六局目录、断点续跑、单句变更重跑、平台切换拒绝 | 仍保持不收费和不发布 |
| 23 | 存储与缓存管理 | 通过 | 真实网页只读存储预览、保护原片和运行中工程、路径失效与空间不足回归 | 本次没有执行实际清理，避免触碰用户素材 |
| 24 | 赛季与 MVP | 通过 | 六局去重、12 个角色、72 条证据、公式复算、并列 MVP 检查 | 评分只基于已有六局，不能外推长期赛季表现 |
| 25 | 内容数据复盘 | 部分 | 本地复盘页面、缺失指标显示“未知”、同平台同类型和单变量校验 | 没有真实平台指标、窗口和发布页数据，不评估留存变化 |

汇总为 11 项通过，11 项部分，3 项待验证，0 项未通过。部分与待验证项没有被包装成正式发布通过。

## 六局真实数据复测

权威配对文件为 `output/zodiac-review/final/audit-1226-a/games-audit.json`。六局均完成规范导入，事件、发言、选票和汇总数量保持一致。N2 的私有猎人提示与公开 `hunter-result` 分离，公开猜狼版不含私有提示。

| 版本 | 实际证据 | 结果 |
|---|---|---|
| N4-H1 | 第 4 局猜狼版，片头、提问、发言、唯一有效票、放逐、终局 | 通过机器媒体检查，未人工发布 |
| N2-H1 | 第 2 局第 3、4、5 轮连续平票，最终放逐和猎人开枪 | 通过机器媒体检查，未人工发布 |
| N4-S1 | 第 4 局短片版本 | 通过 |
| N4-G1 | 第 4 局上帝视角 | 通过 |
| N2-G1 | 第 2 局上帝视角 | 通过 |
| N4-F1 | 第 4 局全局重绘版本 | 通过 |

六个版本均检查了 1080×1920、H.264、AAC、24 fps、字幕 SRT、事件顺序、源时码、音频时长和公开隐私。机器检查通过不等于连续人工试听通过。

## 交付物索引

- 第 4 局猜狼版高光样片  [N4-H1 preview.mp4](D:/狼人杀剪辑/27-星座二轮复测/N4-H1/preview.mp4)
- 第 2 局连续三轮平票及猎人反击片段  [N2-H1 preview.mp4](D:/狼人杀剪辑/27-星座二轮复测/N2-H1/preview.mp4)
- B 实际导出 MP4  [delivery-20261228d final.mp4](C:/Users/13216/Documents/ChatGPT/web端狼人杀/output/zodiac-review/v2/delivery-20261228d/b-example/short/preview/final.mp4)
- B 导出证据  [negative-tests.json](C:/Users/13216/Documents/ChatGPT/web端狼人杀/output/zodiac-review/v2/delivery-20261228d/b-example/short/negative-tests.json)
- 六局交付报告  [delivery.json](C:/Users/13216/Documents/ChatGPT/web端狼人杀/output/zodiac-review/v2/delivery-20261228d/delivery.json)
- 制作台报告  [studio task.json](C:/Users/13216/Documents/ChatGPT/web端狼人杀/output/zodiac-review/v2/studio8/studio/task.json)
- 自动化总入口  [verify-zodiac-v2.ps1](C:/Users/13216/Documents/ChatGPT/web端狼人杀/scripts/verify-zodiac-v2.ps1)

## 自动化复测命令

```powershell
$run = 'v2-final-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
.\scripts\verify-zodiac-v2.ps1 -Run $run -Scope all

.\scripts\verify-zodiac-v2.ps1 -Run delivery-$(Get-Date -Format yyyyMMdd-HHmmss) -Scope delivery

node --test recording-manifest.test.cjs recording.test.cjs app-recording.test.cjs app-portrait.test.cjs
node --test zodiac-c.test.cjs zodiac-v2.test.cjs stage-d.test.cjs stage-e.test.cjs stage-f.test.cjs

& 'output/edit-tools/Scripts/python.exe' -X utf8 -B scripts/review-b-example.py output/zodiac-review/v2/delivery-20261228d/b-example/short
```

## 剩余风险与待验证

1. 最终全量的 capture 阶段在当前桌面会话无法保持可见窗口，导致画框采集超时。`output/zodiac-review/v2/v2-final-20261228-191019-655/capture.log` 保留失败原因。此前 `output/zodiac-review/v2/cap16` 四组合已真实网页通过，不能把本次环境失败改写成新的通过。
2. 本机临时声轨和 Whisper-small 只用于机器检查。7 句报号分歧、连续人工试听、同句盲听和最终混音批准仍待人工完成。
3. 没有新增付费对局、真实付费配音、新模型实战或平台发布页预览。相关项保持待验证。
4. 原始录像和台词未删除。所有 `output/zodiac-review/v2` 中的失败尝试继续保留。
