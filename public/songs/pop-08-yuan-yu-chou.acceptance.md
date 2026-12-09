# 曲目独立验收记录：愿与愁

- **曲目 ID**：`pop-08-yuan-yu-chou`
- **候选清单对应**：`热门歌曲清单.md` #8
- **授权与来源文件**：[pop-08-yuan-yu-chou.provenance.json](./pop-08-yuan-yu-chou.provenance.json)
- **原始正规下载谱源**：`scores/01-10_华语流行/08_愿与愁_林俊杰/eop_15295.eopm`
- **规范谱面文件**：`public/songs/scores/pop-08-yuan-yu-chou.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 项目方通过正规渠道下载至 `scores/01-10_华语流行/08_愿与愁_林俊杰/eop_15295.eopm` 并明确授权用于本钢琴模拟器内置曲库。
- 类型：完整双手钢琴谱。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：C major · 4/4 · ♩ = 72 BPM
- **体量**：共 70 小节，1269 个音符事件，54 个休止事件，总时长 3:53。
- **音域与手部分布**：E1–G5（左手 23 个独立音高，右手 19 个独立音高；超电脑键盘容量音高自动经 `resolveSongBindingsSafe` 降级并支持外接 MIDI 键盘）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `pop-08-yuan-yu-chou-opening`：开篇乐段（第 1–8 小节）（第 1–8 小节，tick `0–15360`，与主谱同源）
- `pop-08-yuan-yu-chou-highlight`：核心段落（第 24–39 小节）（第 24–39 小节，tick `44160–74880`，与主谱同源）

## 4. 发布门禁（Gate 5）
- [x] 正规渠道下载来源登记与授权确认
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
