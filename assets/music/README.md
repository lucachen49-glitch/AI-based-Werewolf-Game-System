# 庄园夜曲

十二星座局复用项目自制的五段循环配乐。开场和无胜方收尾使用 `snow-arrival`，入夜和狼人胜利用 `bloodmoon-night`，白天、讨论和遗言用 `candle-intrigue`，投票和 PK 用 `verdict-pulse`，好人胜利用 `dawn-accord`。胜负揭晓时另配各自的结局音效。曲目按公开事件切换，遗言阶段的目标音量为音乐设定值的 45%。制作说明见 `STORY-SCORES.txt`。

`manor-nocturne.ogg` 是项目内原创合成的 64 秒悬疑氛围循环，源音频由制作脚本生成并以 Ogg Vorbis 格式发布：柔和和弦、稀疏钟琴、缓慢起落，无人声、无外部采样。制作脚本为 `scripts/generate-music.py`，运行 `python scripts/generate-music.py` 可复现。只在制作时生成，播放无需网络或密钥。

默认音量 15%，与音效独立。人声播放时降至设定音量的 22%，随后平滑恢复。开始对局后循环，暂停时暂停，继续时接续；重置、换房、结束对局停止。开关和音量保存在浏览器。
