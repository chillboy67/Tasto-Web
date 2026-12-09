# 曲目独立验收记录：エバーグリーン

- **曲目 ID**：`acg-13-evergreen`
- **候选清单对应**：`热门歌曲清单.md` #13
- **授权与来源文件**：[acg-13-evergreen.provenance.json](./acg-13-evergreen.provenance.json)
- **原始谱源**：`scores/11-15_日韩与ACG/13_エバーグリーン_Official髭男dism/sheet720_ClGhCcQKPkA.mp4`
- **规范谱面文件**：`public/songs/scores/acg-13-evergreen.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 工作区已保存 シータピアノ 公开滚动谱视频，并按可见蓝（左手）/绿（右手）下落块在命中线逐帧提取。
- 类型：完整双手钢琴跟练谱（视频下落音符转写，不冒充出版谱）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：C major · 4/4 · ♩ = 161 BPM
- **体量**：共 229 小节，3419 个音符事件，1553 个休止事件，总时长 5:41。
- **音域与手部分布**：C1–G7（左手 36 个独立音高，右手 38 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `acg-13-evergreen-opening`：开篇乐段（第 1–8 小节）
- `acg-13-evergreen-highlight`：核心段落（第 41–56 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区可见谱源登记与逐帧下落音符提取
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
