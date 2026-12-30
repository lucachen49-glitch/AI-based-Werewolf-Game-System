# 录制交接 v1 · 事件 v4

外层 version 固定为 1。历史 eventSchemaVersion 1–3 和缺版本按旧稿读取。新录制写 4。共享用例在 test-support/recording-v3.json，游戏接口补齐后同一份数据由 Python 导入。原件只读。

| 字段                                           | 约定                                                                                                                                                                                       |
| ---------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| recordingId / recordingStatus / complete       | 录制 UUID、录制服务状态与完局标记。complete 只在 ready 且完局时成立。gameId 是局标识，不用平台版号替代                                                                                     |
| perspective / cast                             | public 或 god，cast 按 seat 对应人物 id 和 name。不得用当局身份选声                                                                                                                        |
| manifest                                       | schemaVersion、录制号、status、complete、perspective、hasMp4、mediaSha256、materialReady、entries。清单按 startedMs、sequence、id 排序，逐项核验原片摘要、ID、事件指纹、音频模式及起止毫秒 |
| archiveReadable / materialReady / releaseReady | 可读取、可剪辑、成片通过审核相互独立。保留 WebM 不妨碍可剪辑。录制端 releaseReady 恒为 false。publishable 是旧客户端的素材状态别名。成片必须通过独立发布检查                               |
| id / sequence / round / phase / stage          | 事件唯一标识、序号、轮次、阶段、首投 initial 或 pk 或 lastWords。syncRevision 是同一事件的递增同步号                                                                                       |
| kind / eventKind / audioMode                   | dialogue 或 commentary。只有 voting、vote-reveal、vote-summary、pk 旁白默认为 caption_only，PK 本人仍为 voice                                                                              |
| seat / characterId / voter / target            | 原始座号从 0 开始，对外从 1 开始。逐票必须有 voter、target。null 表示合法弃票，没资格者不产生逐票记录。eligibleVoters 和 pkCandidates 记录当次范围                                         |
| text / spokenText / captionPages               | 原文和配音读法分存。页 start、end 使用 JS UTF-16 码元左闭右开，text 是实际显示的字符串，firstMs、lastMs 按录像时钟计时。丢页列为疑点，不补造分页                                           |
| startedMs / endedMs / durationMs               | 录像毫秒，不含录制暂停。导入的 start / end 为秒，可另加已记录偏移。源值在 raw 保留                                                                                                         |
| eventFingerprint                               | 规范化后对双方约定的事件字段作按键递归排序的紧凑 UTF-8 JSON SHA-256，缺省值见 recording-manifest.cjs 和 recording_protocol.py。忽略同步号，包含分页、票型、角色、可见范围和动作证据        |
| visibility / protectedIntervals / waits        | 公开或上帝可见。区间为源毫秒，携带原因和证据，等待需另行确认无动作。选题及情绪推断不写回事件                                                                                               |

旧稿导入保留原始值、文件摘要和迁移记录。旧投票旁白即便旧默认值是 voice 也按实际事件类型迁移，不能由文本猜票。缺清单、旧状态冲突、无实测分页须复核。新稿损坏报录制号或事件 ID 和冲突原因，不能静默覆盖。
