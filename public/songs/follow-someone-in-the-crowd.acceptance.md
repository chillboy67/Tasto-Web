# 曲目独立验收记录：Someone in the Crowd

- **曲目 ID**：`follow-someone-in-the-crowd`
- **候选清单对应**：音乐文件夹「Someone-in-the-Crowd-钢琴跟练」
- **授权与来源文件**：[follow-someone-in-the-crowd.provenance.json](./follow-someone-in-the-crowd.provenance.json)
- **原始谱源**：`Someone-in-the-Crowd-钢琴跟练/Someone-in-the-Crowd-新版钢琴跟练.mp4`
- **规范谱面文件**：`public/songs/scores/follow-someone-in-the-crowd.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 跟练成片可见下落音符逐帧提取。
- 类型：跟练工程双手钢琴谱（覆盖该跟练文件夹内已有事件/成片，不冒充出版全曲谱）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：Eb major · 4/4 · ♩ = 116.3 BPM
- **体量**：共 8 小节，164 个音符事件，78 个休止事件，总时长 16.51 秒。
- **音域与手部分布**：Ab1–Bb5（左手 8 个独立音高，右手 15 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `follow-someone-in-the-crowd-opening`：开篇乐段（第 1–8 小节）
- `follow-someone-in-the-crowd-highlight`：核心段落（第 2–8 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区跟练谱源登记与逐音编码
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
