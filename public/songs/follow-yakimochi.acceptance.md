# 曲目独立验收记录：ヤキモチ

- **曲目 ID**：`follow-yakimochi`
- **候选清单对应**：音乐文件夹「ヤキモチ 钢琴跟练」
- **授权与来源文件**：[follow-yakimochi.provenance.json](./follow-yakimochi.provenance.json)
- **原始谱源**：`ヤキモチ 钢琴跟练/新谱库检索-20261207/B站-lemondemelan-公开谱图/谱图-1.jpg`
- **规范谱面文件**：`public/songs/scores/follow-yakimochi.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 第 1–8 小节沿用已核验 B 调移调事件；第 9–68 小节按 BiBiPiano 公开谱图 +5 半音转写。
- 类型：完整双手钢琴谱（68 小节，F♯ 谱图移调至 B 大调）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：B major · 4/4 · ♩ = 77 BPM
- **体量**：共 68 小节，1010 个音符事件，2 个休止事件，总时长 211.95 秒。
- **音域与手部分布**：B2–Gb6（左手 12 个独立音高，右手 15 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `follow-yakimochi-opening`：开篇乐段（第 1–8 小节）
- `follow-yakimochi-highlight`：核心段落（第 22–37 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区完整谱源登记与逐音编码
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
