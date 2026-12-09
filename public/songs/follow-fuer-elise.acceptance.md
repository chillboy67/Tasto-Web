# 曲目独立验收记录：致爱丽丝

- **曲目 ID**：`follow-fuer-elise`
- **候选清单对应**：音乐文件夹「致爱丽丝 钢琴跟练」
- **授权与来源文件**：[follow-fuer-elise.provenance.json](./follow-fuer-elise.provenance.json)
- **原始谱源**：`致爱丽丝 钢琴跟练/工程配置/events.json`
- **规范谱面文件**：`public/songs/scores/follow-fuer-elise.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 工作区跟练工程已核验逐音事件。
- 类型：跟练工程双手钢琴谱（覆盖该跟练文件夹内已有事件/成片，不冒充出版全曲谱）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：A minor · 3/8 · ♩ = 144 BPM
- **体量**：共 61 小节，200 个音符事件，83 个休止事件，总时长 38.12 秒。
- **音域与手部分布**：E2–E6（左手 13 个独立音高，右手 13 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `follow-fuer-elise-opening`：开篇乐段（第 1–8 小节）
- `follow-fuer-elise-highlight`：核心段落（第 20–35 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区跟练谱源登记与逐音编码
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
