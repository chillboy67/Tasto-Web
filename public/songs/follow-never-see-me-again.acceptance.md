# 曲目独立验收记录：Never See Me Again

- **曲目 ID**：`follow-never-see-me-again`
- **候选清单对应**：音乐文件夹「Never See Me Again 钢琴跟练」
- **授权与来源文件**：[follow-never-see-me-again.provenance.json](./follow-never-see-me-again.provenance.json)
- **原始谱源**：`Never See Me Again 钢琴跟练/工程配置/events.json`
- **规范谱面文件**：`public/songs/scores/follow-never-see-me-again.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 工作区跟练工程已核验逐音事件。
- 类型：跟练工程双手钢琴谱（覆盖该跟练文件夹内已有事件/成片，不冒充出版全曲谱）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：F# major · 4/4 · ♩ = 178 BPM
- **体量**：共 16 小节，276 个音符事件，32 个休止事件，总时长 21.57 秒。
- **音域与手部分布**：Eb1–Ab6（左手 18 个独立音高，右手 18 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `follow-never-see-me-again-opening`：开篇乐段（第 1–8 小节）
- `follow-never-see-me-again-highlight`：核心段落（第 5–16 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区跟练谱源登记与逐音编码
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
