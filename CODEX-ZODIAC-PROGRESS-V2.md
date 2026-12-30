# 十二星座第二轮实施日志

2026-12-27，12-xingzuo，6d5d01b 加现场改动。证据以下相对 output/zodiac-review/v2，源素材只读。start/status.txt、stat.txt、staged.txt、untracked.txt、snapshot 和 sha256.json 保存起点。外部目录为用户主目录 .codex/skills/wolf-video-cut。恢复时先核对 red/originals.json 和阶段源码指纹，使用新的 Run，按差异逐文件回退，不能用 HEAD 覆盖现场。

## R0
verify-zodiac-review.ps1 -Stage final -Run v2-start 返回 0，958/958、剪辑 33、封面替身 5，未跳过。临时目录指向项目内 start/tmp，未再遇链接 EPERM。verify-zodiac-v2.ps1 -Run red -Scope baseline 返回 1，red/raw.json、probe.log、frames.json 复现 N2 类型冲突、连续号码漏检、11 名其他玩家越权、两名狼人越权、导演六局全空、竞猜锁局及平民误判、统计零人。7 张坏帧工具栏相关度 0.96 以上，旧 G2 负相关。33 份原件和 279 份源码分别留指纹。下一步 R1 真实标签页取景，先检一段再继续。

## R1
保留 output/six1225/run.cjs 仅作反例。替代入口 scripts/capture-zodiac.cjs 由 -Scope capture 驱动，使用独立浏览器及隔离录制根目录，进入录制确认、正常裁剪、MediaRecorder、分块、服务合成及 MP4 解码。cap1 发现窗口变化后丢帧，cap2 逐页比对拦截，cap3 超时，cap4 和 cap5 已通过手动猜狼 20 页实帧。125% 初次受阻，后续继续。批录保留阻断。回退只对照 start 快照的 recording-surface.js、recording.js、recording-api.cjs、app-agent.js。
## R2
-Scope import -Run import1 返回 0。实际剪辑安装目录已修改 recording_protocol.py。源稿 5/6，规范导入 6/6，见 import1/import.json、inputs/N2/changes.json 和每局 links、public、god、base、opening。191 条中只修 1 条，日志索引 36，幂等检查通过。公开排除 35、28、32、0、0、0。重放按白名单发出，游戏摘要和狼队消息按本人及在场收件人过滤。新旧时间线 782+322，3,092 页复原通过。旧版 isPublishableRecording 测试按 V2 改为必须具备三态证据，补否定用例。专项曾有 1 项旧 VM 无 requestAnimationFrame，已保留回调兼容，待全量复跑。下一步 R3 网页证据定位，R4 数字校验同步进行。

## R3
-Run web1 -Scope director 返回 0。使用 server.cjs 的真实网页、只读录像库、zodiac-topics.js、zodiac-api.cjs、zodiac-director.cjs。七条真实录像从列表点击，N4 唯一票、N2 连续三轮复投、旧 G2 纠错均在第一位，网页打开 26 个证据节点。见 web1/director 排序、时码及横竖屏实图。N4 第二轮 399.204 秒还找到 1 号本人解释，样片将保留。变换座号和时钟、删除原话的反例通过。原稿的私有提示事件接口被拒。下一步 R4。
## R4 本机预览链已接入
red/numbers.json 复现 45 组遗漏。本机 game_numbers.py、prepare_redub_audio.py、verify_numbers.py、mix_redub.py 已改。import1/numbers.json 正序、错序、删号各 46 组，unmatched.json 356 处中 55 处识别、301 暂列歧义。已用本地 speech.cpp Qwen3 与 Whisper-small 做临时声轨及独立识别，未联网或付费。第一版旁白空格报号识别异常，retakes 仅重做三句；录音、人耳和成片验收分别记录。

## R5
node scripts/zodiac-behavior.cjs output/zodiac-review/v2/import1 返回 0。engine.js、app-agent.js、zodiac.js 及决策、协商模块已接入。1000 组种子、固定和轮换配置、48 场景、模拟请求和行动摘要见 import1。旧局 226/228 条常规发言在对应轮次目标内。协商默认关，实验路径只传有限意向。离线差异不能签收新模型表现。下一步 R6 真实网页制作和竞猜。
R1 续查 cap14 的 125% WebM 第 6.689 秒已有首句，MP4 帧率被推断为 1，8 秒才命中，自动检查报错并暂停后续批次。修正合成时基后跑 cap15。

## R6

2026-12-28 继续执行。真实网页制作台与竞猜流程已接通，使用六局只读目录，不新增对局、不上传、不发布。

- `studio8` 通过。修复验收脚本先展开“录入内容复盘”折叠面板，之前 `studio7` 的失败被保留为脚本操作错误证据。制作台网页完成六局目录读取、断点续跑、重复运行复用、单句修改触发 `lines/captions/render` 重跑、平台切换拒绝旧模板、存储只读预览和赛季统计。
- 竞猜真实网页流程完成首轮选择、唱票前锁定、刷新恢复、跳过、下一轮改判、四狼预测、终局计分及查看上帝视角后失去盲猜资格。证据在 `studio8/studio/quiz.json`、`locked.png`、`score.png`。
- 赛季统计按六个唯一游戏 ID 去重，统计 12 个角色，72 条角色证据，分数可由证据复算，重复导入不增加局数。`releaseReady` 保持 `false`。
- 制作台阶段没有调用付费服务，没有执行清理，没有把未知平台指标写成零值。`studio8/studio/task.json` 和 `season.json` 保留了运行结果。

## R7

2026-12-28 交付链完成实际媒体复测，仍保留人工边界。

- `delivery-20261228d` 通过。N4-H1、N2-H1、N4-S1、N4-G1、N2-G1、N4-F1 六个实际 MP4 均完成事件映射、SRT、帧、音轨、音频时长、座位区和字幕区检查。六局版本均为 1080×1920、H.264、AAC、24 fps，未把临时声轨标记为最终配音。
- 否定测试通过。故意漏票、错票、改时码和遮挡字幕均被拒绝。Windows 中文路径导致 OpenCV 直接读取失败的问题已修复为字节解码，不复制和不改动源帧。
- B 实际导出已生成于 `delivery-20261228d/b-example/short/preview/final.mp4`，同时生成 SRT、时间线、dialogue-map、cut-log、composition-map 和 `negative-tests.json`。源时码 5 秒在删去前置 2 秒后为 3 秒，加 3 秒片头后事件落在 6 秒，完整视频含片头、等待、发言和投票。
- 第 4 局猜狼版完整高光样片为 `D:/狼人杀剪辑/27-星座二轮复测/N4-H1/preview.mp4`。第 2 局连续三轮平票及猎人反击片段为 `D:/狼人杀剪辑/27-星座二轮复测/N2-H1/preview.mp4`。两份样片均保留 `releaseReady=false`、`humanReviewed=false`，声音含本机临时声轨或字幕专用段，不能作为正式发布结论。
- 六局复测统计仍为 782 个事件、256 段发言、251 张选票、30 次汇总。N2 猎人私有提示与公开 `hunter-result` 已分离，公开猜狼版未出现私有事件。

## 全量复测与阻碍

最终命令 `v2-final-20261228-191019-655` 中 composition、import、privacy、director、audio、behavior、studio、delivery 均通过，原始指纹检查通过。capture 阶段因当前桌面会话无法让 Playwright 保持可见窗口，`recordStart` 等待画框超时，失败日志保存在 `v2-final-20261228-191019-655/capture.log`。该失败没有覆盖已通过的真实网页证据。此前 `cap16` 已在四种真实组合中通过，包含手动猜狼、手动上帝、批录上帝和批录猜狼，1 倍与 1.25 倍浏览器缩放均有 20 页实帧和 MP4 解码证据。没有把最终全量 capture 的环境失败改写为通过。

## 复测入口

```powershell
# R0 到 R7 全量复测
$run = 'v2-final-' + (Get-Date -Format 'yyyyMMdd-HHmmss-fff')
.\scripts\verify-zodiac-v2.ps1 -Run $run -Scope all

# 只复测交付和实际 B 导出
.\scripts\verify-zodiac-v2.ps1 -Run delivery-$(Get-Date -Format yyyyMMdd-HHmmss) -Scope delivery

# 专项回归
node --test recording-manifest.test.cjs recording.test.cjs app-recording.test.cjs app-portrait.test.cjs
node --test zodiac-c.test.cjs zodiac-v2.test.cjs stage-d.test.cjs stage-e.test.cjs stage-f.test.cjs
```

## 当前边界

机器校验、真实网页操作、六局媒体解码和本地剪辑链已经完成。真实付费配音、连续人工试听、同模型新对局、平台发布页预览和人工封面选择没有执行，也没有标记通过。所有原始录像和原始台词仍保留，所有中间失败目录仍保留。
