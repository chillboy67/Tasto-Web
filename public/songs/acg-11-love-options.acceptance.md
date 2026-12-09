# 曲目独立验收记录：Love Options

- **曲目 ID**：`acg-11-love-options`
- **候选清单对应**：`热门歌曲清单.md` #11
- **授权与来源文件**：[acg-11-love-options.provenance.json](./acg-11-love-options.provenance.json)
- **原始谱源**：`scores/11-15_日韩与ACG/11_Love_Options_BESTie/sheet720_jNyzrn9iEdQ.webm`
- **规范谱面文件**：`public/songs/scores/acg-11-love-options.score.json`
- **验收记录日期**：2026-12-09
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权与来源核验（Gate 1）
- 工作区已保存 MosicA 公开滚动谱视频，并按可见按下琴键亮度逐帧提取。
- 类型：完整双手钢琴跟练谱（视频点亮键位转写，不冒充出版谱）。

## 2. 完整谱结构与事件核验（Gate 2 & Gate 3）
- **调性与拍号**：C major · 4/4 · ♩ = 123 BPM
- **体量**：共 94 小节，1180 个音符事件，915 个休止事件，总时长 3:03。
- **音域与手部分布**：F#1–G#6（左手 12 个独立音高，右手 21 个独立音高）。
- **Schema 与双谱核验**：通过 `parseScore()` Schema v1 严格校验及 `buildScoreNotation()` 简谱/五线谱全小节解析核验。

## 3. 同源片段核对（Gate 4）
- `acg-11-love-options-opening`：开篇乐段（第 1–8 小节）
- `acg-11-love-options-highlight`：核心段落（第 25–40 小节）

## 4. 发布门禁（Gate 5）
- [x] 工作区可见谱源登记与逐帧点亮键位提取
- [x] 规范 ScoreModel 编码与 Schema v1 全量校验
- [x] 双谱记谱解析与片段边界核对
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
