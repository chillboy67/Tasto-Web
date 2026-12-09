# 曲目独立验收记录：告白之夜

- **曲目 ID**：`follow-confession-night`
- **候选清单对应**：音乐文件夹跟练工程：告白之夜 钢琴跟练
- **授权与来源文件**：[follow-confession-night.provenance.json](./follow-confession-night.provenance.json)
- **原始谱源**：`scores/follow-full/confession_night_vbne7zp3.json`
- **规范谱面文件**：`scores/follow-confession-night.score.json`
- **验收记录日期**：2026-12-10
- **当前内容状态**：`published`（自动化全量校验已通过）

## 1. 授权与来源核验（Gate 1）
- 来自即琴公开完整谱（Whitle 编曲，D 大调，4 页，83 小节）结构化音符提取的完整双手谱。
- 类型：完整双手钢琴谱（覆盖该来源文件的全部小节）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：D major · 4/4 · ♩ = 69 BPM
- **体量**：共 83 小节，1606 个音符事件，105 个休止事件，总时长 288.7 秒。
- **音域与手部分布**：F1–D7（左手 36 个独立音高，右手 38 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `follow-confession-night-opening`：开篇乐段（第 1–8 小节）
- `follow-confession-night-highlight`：核心段落（第 27–42 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区完整谱源登记与逐音编码
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：已入库发布（2026-12-10）。
