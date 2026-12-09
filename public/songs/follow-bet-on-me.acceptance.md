# 曲目独立验收记录：Bet On Me

- **曲目 ID**：`follow-bet-on-me`
- **候选清单对应**：音乐文件夹跟练工程：Bet On Me 钢琴跟练
- **授权与来源文件**：[follow-bet-on-me.provenance.json](./follow-bet-on-me.provenance.json)
- **原始谱源**：`Bet On Me 钢琴跟练/素材/w-b-1.png`
- **规范谱面文件**：`scores/follow-bet-on-me.score.json`
- **验收记录日期**：2026-12-10
- **当前内容状态**：`published`（自动化全量校验已通过）

## 1. 授权与来源核验（Gate 1）
- 按人人钢琴 EOP-19086 公开双手简谱（3 页）与五线谱（4 页）逐小节转写第 1–37 小节完整双手谱。
- 类型：完整双手钢琴谱（覆盖该来源文件的全部小节）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：B major · 4/4 · ♩ = 76 BPM
- **体量**：共 37 小节，735 个音符事件，7 个休止事件，总时长 116.84 秒。
- **音域与手部分布**：E2–D#6（左手 13 个独立音高，右手 13 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `follow-bet-on-me-opening`：开篇乐段（第 1–8 小节）
- `follow-bet-on-me-highlight`：核心段落（第 14–21 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区完整谱源登记与逐音编码
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：已入库发布（2026-12-10）。
