# 曲目独立验收记录：時が止まった日

- **曲目 ID**：`acg-14-toki-ga-tomatta-hi`
- **候选清单对应**：`热门歌曲清单.md` #14
- **授权与来源文件**：[acg-14-toki-ga-tomatta-hi.provenance.json](./acg-14-toki-ga-tomatta-hi.provenance.json)
- **原始谱源**：`scores/11-15_日韩与ACG/14_時が止まった日_幾田りら/tutorial_5TIOnQhIqFA.mp4`
- **规范谱面文件**：`public/songs/scores/acg-14-toki-ga-tomatta-hi.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 工作区已保存 LUNIS SOUNDS 公开 Synthesia 教程视频，并按可见黄（左手）/品红（右手）下落块与点亮琴键逐帧提取。
- 类型：完整双手钢琴跟练谱（视频键位转写，不冒充出版谱）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：C major · 4/4 · ♩ = 90 BPM
- **体量**：共 91 小节，1470 个音符事件，354 个休止事件，总时长 4:03。
- **音域与手部分布**：D1–F6（左手 39 个独立音高，右手 28 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `acg-14-toki-ga-tomatta-hi-opening`：开篇乐段（第 1–8 小节）
- `acg-14-toki-ga-tomatta-hi-highlight`：核心段落（第 33–48 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区可见谱源登记与逐帧键位提取
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
