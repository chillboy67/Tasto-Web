# 曲目独立验收记录：圣诞快乐，劳伦斯先生

- **曲目 ID**：`follow-merry-christmas-mr-lawrence`
- **候选清单对应**：音乐文件夹「Merry Christmas Mr Lawrence 钢琴跟练」
- **授权与来源文件**：[follow-merry-christmas-mr-lawrence.provenance.json](./follow-merry-christmas-mr-lawrence.provenance.json)
- **原始谱源**：`Merry Christmas Mr Lawrence 钢琴跟练/成片制作/ready-v2/events.json`
- **规范谱面文件**：`public/songs/scores/follow-merry-christmas-mr-lawrence.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 工作区跟练工程已核验逐音事件。
- 类型：跟练工程双手钢琴谱（覆盖该跟练文件夹内已有事件，不冒充出版全曲谱）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：Db major · 4/4 · ♩ = 120 BPM
- **体量**：共 16 小节，257 个音符事件，24 个休止事件，总时长 32.0 秒。
- **音域与手部分布**：Gb3–C7（左手 17 个独立音高，右手 14 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `follow-merry-christmas-mr-lawrence-opening`：开篇乐段（第 1–8 小节）
- `follow-merry-christmas-mr-lawrence-highlight`：核心段落（第 5–16 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区跟练谱源登记与逐音编码
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
