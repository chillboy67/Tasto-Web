# 曲目独立验收记录：All I Want for Christmas Is You

- **曲目 ID**：`west-17-all-i-want-christmas`
- **候选清单对应**：`热门歌曲清单.md` #17
- **授权与来源文件**：[west-17-all-i-want-christmas.provenance.json](./west-17-all-i-want-christmas.provenance.json)
- **原始正规下载谱源**：`scores/16-20_欧美流行/17_All_I_Want_for_Christmas_Is_You_Mariah_Carey/eop_1518.eopm`
- **规范谱面文件**：`public/songs/scores/west-17-all-i-want-christmas.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 项目方通过正规渠道下载至 `scores/16-20_欧美流行/17_All_I_Want_for_Christmas_Is_You_Mariah_Carey/eop_1518.eopm` 并明确授权用于本钢琴模拟器内置曲库。
- 类型：完整双手钢琴谱。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：C major · 4/4 · ♩ = 70 BPM
- **体量**：共 77 小节，1022 个音符事件，130 个休止事件，总时长 4:24。
- **音域与手部分布**：E1–E5（左手 20 个独立音高，右手 23 个独立音高；超电脑键盘容量音高自动经 `resolveSongBindingsSafe` 降级并支持外接 MIDI 键盘）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `west-17-all-i-want-christmas-opening`：开篇乐段（第 1–8 小节）（第 1–8 小节，tick `0–15360`，与主谱同源）
- `west-17-all-i-want-christmas-highlight`：核心段落（第 26–41 小节）（第 26–41 小节，tick `48000–78720`，与主谱同源）

## 4. 发布门禁（Gate 5）
- [x] 正规渠道下载来源登记与授权确认
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
