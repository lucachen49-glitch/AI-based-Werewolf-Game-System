# 十二星座狼人杀与剪辑技能整改进度

2026-12-25 开始。按根目录计划 v1.0 推进。游戏在 12-xingzuo，起点 6d5d01b。剪辑使用本机已安装的 C:/Users/13216/.codex/skills/wolf-video-cut，目录可写且无独立 Git。全程离线测试，不调用付费服务、不启动收费对局、不上传或清理素材。所有阶段的证据目录均相对 output/zodiac-review/，该目录不入 Git。每阶段 snapshot/game 和 snapshot/skill 保留当时源码，sha256.json 记录指纹，game.patch 和 skill.patch 为相邻阶段的改动。回退先检查是否有后续用户改动，仅对阶段差异逐文件逆向应用或取上一阶段快照比对恢复。绝不整库还原，勿将空白目录或旧版素材覆盖现有数据。

## 0　已固定基线

- 14 个已跟踪文件有改动，暂存区为空。4 个未跟踪文件为计划、recording-manifest.cjs、recording-manifest.test.cjs、voice-models.cjs。0/run1 有 status、stat、staged-stat、untracked、initial.patch 和 Skill 校验表。0/snapshot 备份 218 份源码，0/originals.json 和 0/original-audio.csv 保护录像、日志和历史声音。
- 运行计划第九节的三组 node --test（35、169、132）、封面离线测试（5）、npm test（925）全过，均 0 失败 0 跳过。git diff --check 通过。npm run lint 原有 1 项 app-config.js:522 不安全 innerHTML，后续修正，不关闭规则。日志在 0/run1。
- 用项目 output/edit-tools/Scripts/python.exe -X utf8 -B test-support/wolf-video-cut/local_samples.py output/zodiac-review/0/verified 复现失败。三局按计划 G1–G3 编号，84、104、134 条，3 秒包装仅余 48、69、88 条，117 条未移动。投票删等待后仍为 5 秒。三份 ready 完局磁盘台词仍为 recording，104 段人物指纹不符且无分页。814 处数值中旧匹配器漏 397 处。详见 0/verified/sample-check.json、unmatched.json。
- 19 局完整日志，10 好人胜、9 狼胜，首夜全平安，17 次首验 6–8，13 次首刀 6 或 10。已定位 D:/狼人杀剪辑/20-星座十二人小红书-20261220，94 段中 31 段速度超过 1.5。另一个 12 月 21 日项目仅 50 段，未混算。本阶段未抽帧、试听或做平台预览。
- 下一步 A，先定协议与双端失败用例，再处理状态与实测分页。

## A　04、01、05 已完成双端回归

- 字典 docs/recording-protocol.md，共用 test-support/recording-v3.json 和真实可解码短片。新写 v4，旧稿保留原始 raw、旧指纹、状态及迁移差异。录制服务在合成、重启、补传环节串行原子更新，区分归档、剪辑与成片审核。保留 WebM，校验 MP4 内容、末批数量、投票及人物。实测页按 UTF-16 记录。修复基线模型选择框安全报错。
- A/red 先见 4 项游戏失败及 Python 4 项未通过，追加的末批、分页、DOM 用例也先复现。A/run1 下三组回归 39、170、134，npm test 932、Python 4、离线封面 5 全过，均 0 失败 0 跳过。lint 和 diff 检查通过。重启测试最初使用的假字节被真实检查拒绝，改用可解码 MP4。
- 项目 Python 执行 test-support/wolf-video-cut/verify_imports.py output/zodiac-review/A/real，核验样本 G1–G3 的 ID、原文和逐票顺序 84/104/134，三局完整 322 条，205 有声、117 仅字幕。原件未改写。104 段人物缺分页，全部旧稿保留复核标记。新样例磁盘、下载和 Python 导入一致。未做人工试听、实机录屏或平台预览。
- 外部 Skill 已写入实际安装目录。变更文件见 A 下两份补丁。回退参照 0/snapshot，新版录制数据需保留。下一步 B，先做 B1–B6、短样实渲和完整解码。
## B 02、03 已完成修正与回归（2026-12-25）

- 先写的 test_timeline.py、test_checks.py、test_render.py、test_caption_pts.py 和后续 test_frame_review.py 覆盖无包装、3 秒片头、删除等待、弃票、平票、PK 复投、全员 PK、连续投票、多处删减、错票、遮挡、旧清单、VFR 源 PTS 及 OCR 未完成复核。新增 measure_vote_frames.py 支持直接由 inventory/source 生成真实源帧测量，保留未解决行，显式复核只接受候选帧、文字、帧指纹、复核人和理由都匹配的记录。release_gate.py 对缺失当前投票帧证据保持阻断。
- 外部 Skill 使用同一份事件清单、字幕导出和时间转换，片头预告使用独立 ID 与原事件引用。删除区间要求分类、理由、证据和复核状态。SRT、CSV、画面检查绑定源片、计划、成片和实现指纹。发现逐帧验证器把“实际落在事件起始帧”误判为错误，修正为在 ±1 输出帧内接受任一已匹配落点，未扩大事件时间容差。
- 真实 G1/G2/G3 分别覆盖 36、35、46 条字幕专用事件，实际输出解码 24346、25454、38098 帧。B/aligned/G1..G3/media-check.json 均无问题，完整组合视频已生成。逐帧复核 presentation-verify3.log 显示 G1 36、G2 35、G3 46 条全部落点偏差 0 帧、0 issues，方法为 115 条 exact_ocr、2 条 Codex frame inspection。G1 与 G2 的两条 OCR 未完成摘要保留了原始帧 SHA 和复核说明，未伪造 OCR。
- B 阶段回归 output/zodiac-review/B/run1/results.json 为 recording 39、behaviors 170、voices 134、cover 5、python 19、full 932、lint 0、diff 0，失败 0、跳过 0。短样 render4/short 已做实际 VFR 渲染、完整解码、SRT/CSV/字幕 OCR 校验，报告无问题。短样试听材料存在，但本轮没有把局部试听当作全片连续视听或发布批准。
- 原始录像、历史日志、已有配音和源帧未改写。回退使用 B/snapshot 和 B/game.patch、B/skill.patch，先核对后续用户修改再按文件撤销。下一步 C，先为 06–10 补失败测试，再改数字、候选排序、重复观点、人格策略和语速报告。


## C　06–10 已完成双端回归

- 数字读法已拆分为座号、数量、轮次、成语及歧义分类。三局旧样本 397 处未覆盖数字已生成 `output/zodiac-review/C/number-classification.json`，其中 191 处保留人工复核，未把推测写成已读证据。
- 首夜候选排序支持可注入随机过程，合法目标集合保持不变。发言重复观点、人物行为差异和每轮字数预算均有失败测试与回归。
- 配音报告记录原始时长、目标语速、实测语速、变速倍数和异常原因，超过阈值保留复核记录。
- C 目录保留游戏回归 157 项、Skill 回归 24 项及红测日志。效果项仍区分离线候选排序和真实新局，不启动付费对局。
## D　11–16 已完成双端回归（2026-12-25）

- 11 以 `characterId` 绑定人物音色，换游戏身份不换音色，旁白仍固定 Aiden。共用音色保留同句、相邻对白、密集报号三类盲听矩阵，人工试听结果仍标待复核。Skill 的 `apply_voice_profiles.py` 同时兼容 `character_id` 与 `characterId`，迁移测试通过。
- 12 实验狼队协商接入引擎状态。经典模式默认关闭，实验模式限制轮数、预算、消息长度和收件人，死亡狼人及非狼人视图不返回私聊，最终行动幂等。未启动收费对局。
- 13 决策记录只引用行动当时的公开事件，拒绝私有夜间事件，不记录内部思考。投票、查验、守护、狼刀等入口统一保存公开序号和摘要。
- 14 导演模块只读取已结束对局，输出主题、来源事件、必要前情、视角、最早揭晓时刻、结尾问题和不确定事项。15 评分新增改变胜负、狼人集体冲票、可验证纠错、人物争论、幽默接梗和普通投票权重，证据不足会降分，每局最多 5 个主题。G2 固定剧情 fixture 已纳入回归。
- 16 `target_platform` 与 `content_mode` 已贯通录制启动、服务端状态、录制清单、台词导出、录像库标签、Skill 导入、时间线项目配置和发布前清单校验。过期画幅、字幕、标题或审核结果不能复用。旧录制无该字段时仍可兼容读取。
- 阶段 D 回归 `output/zodiac-review/D/run1/results.json`，录制 42、行为 170、声音 134、封面 5、Python Skill 28、全量 947、lint 0、diff 0，失败 0、跳过 0。D 快照和补丁在 `output/zodiac-review/D/`。
- 未做全片连续试听、真实平台预览和人工盲听结论确认。以上状态只代表代码和离线样例验收，不代表正式发布批准。

## E　17–21 初始检查点

- 已先完成 18 独立重放与猜狼版泄密扫描，随后完成 17、19、20、21 并进入回归。

## E　17–21 已完成双端回归（2026-12-25）

- 18 通过 `perspective-replay.cjs` 独立重放，先过滤私有事件再渲染，猜狼视角删除夜间行动、私有字段与揭晓前身份，导出声明 `aiRequests: 0`。`spectatorExport` 已调用同一重放契约。
- 17 `duel-history.cjs` 只从真实点名和回应生成双人对峙，原话、轮次及事件 ID 保留。9:16 与横屏使用同一事件来源，未把构图通过写成平台预览。
- 19 `audience-quiz.cjs` 支持身份标记、四狼预测、改判历史、跳过、刷新恢复、唱票前锁定、终局计分和称号。观战工具栏已加入竞猜弹窗。查看上帝视角会标记本局不计盲猜，竞猜状态不进入 Agent 上下文或结算。
- 20 `emotion.cjs` 只读取公开话语和压力状态，支持怀疑、惊讶、得意、紧张、委屈并可关闭回退中性。录制元数据保存情绪字段，真实音色辨识仍待人工试听。
- 21 `cover-packaging.cjs` 分离栏目群像和单集冲突模板，单集最多三位人物，每次三组有证据标题候选并做剧透检查。Skill 侧 `presentation_contract.py` 同步公开重放和封面证据契约。
- E/run1 的 recording 42、behaviors 170、voices 134、cover 5、Python 33、full 958、lint 0、diff 0 均通过。证据在 `output/zodiac-review/E/run1/`。未做全片连续试听、人工盲听和真实平台预览。

## F　22–25 已完成双端回归（2026-12-25）

- 22 新增 `production-management.cjs` 与 `production-studio.js`。制作项目按局保存素材、配音、字幕、选题、成片步骤、失败原因、证据和机器/人工/发布三态。恢复只重跑失败或输入指纹变化的步骤，保留已计费标记，并用对局 ID 防止同目录并发。
- 23 新增 `storage-manager.cjs`。D 盘素材、音频、OCR 和输出路径可配置，旧路径可并列访问。清理默认只生成预览，保护原片、台词、批准录音和成片、运行中工程、共享缓存、连接点、目录外路径。没有执行实际删除。
- 24 新增 `season-mvp.cjs` 与 Skill 侧 `season_stats.py`。按人物 ID 统计局数、阵营、胜率、生存、关键票、技能、推理和伪装分，公布版本化公式，以 `gameId` 去重并排除测试、演练、未完成和无胜方局，支持并列 MVP 复算。
- 25 新增 `content-review.cjs` 与 Skill 侧 `content_review.py`。内容记录关联局 ID、平台、视角、版本、标题、封面、时长和选题，缺失指标显示“未知”，实验校验限制一次只改一个主要变量，建议接口不自动发布或干预胜负。
- Skill `video_workflow.py` 在初始化时写入 `production-state.json`，准备阶段更新步骤指纹和状态，命令异常会写入失败步骤与错误原因，便于只重跑受影响步骤。`references/production-management.md` 与游戏端字段同步。
- F/run1 的 recording 42、behaviors 170、voices 134、cover 5、Python 33、full 958、lint 0、diff 0 均通过。快照、补丁和校验在 `output/zodiac-review/F/`。未执行清理、付费调用、发布或真实平台预览。





