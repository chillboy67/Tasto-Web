# 曲目独立验收记录：蒲公英的约定

- **曲目 ID**：`follow-dandelion-promise`
- **候选清单对应**：音乐文件夹「蒲公英的约定 钢琴跟练」
- **授权与来源文件**：[follow-dandelion-promise.provenance.json](./follow-dandelion-promise.provenance.json)
- **原始谱源**：`蒲公英的约定 钢琴跟练/来源/公开MIDI/蒲公英的约定.mid`
- **规范谱面文件**：`public/songs/scores/follow-dandelion-promise.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 工作区已保存完整谱源，按可见结构化音符/分轨 MIDI 提取，不凭空猜测。
- 类型：完整双手钢琴谱（覆盖该来源文件的全部小节）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：C major · 4/4 · ♩ = 66 BPM
- **体量**：共 69 小节，1191 个音符事件，479 个休止事件，总时长 250.91 秒。
- **音域与手部分布**：F1–A5（左手 31 个独立音高，右手 22 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `follow-dandelion-promise-opening`：开篇乐段（第 1–8 小节）
- `follow-dandelion-promise-highlight`：核心段落（第 23–38 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区完整谱源登记与逐音编码
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
