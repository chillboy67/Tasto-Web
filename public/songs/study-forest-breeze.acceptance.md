# 曲目独立验收记录：林间微风

- **曲目 ID**：`study-forest-breeze`
- **关联来源文件**：[study-forest-breeze.provenance.json](./study-forest-breeze.provenance.json) · [original-studies.provenance.json](./original-studies.provenance.json)
- **谱面模块**：`src/content/studies.ts`
- **验收记录日期**：2026-12-08
- **当前内容状态**：`published`（自动化全量校验与人工主动试听验收均已通过，2026-12-09）

## 1. 授权核验（Gate 1）
- 本项目原创钢琴曲风主题练习小品，无第三方版权负担，权属清晰，允许随本应用分发。

## 2. 完整谱与事件核验（Gate 2 & Gate 3）
- **规格**：F major，6/8 拍，原速 92 BPM，共 4 个完整小节，音域 F2–F5。
- **Schema 与 VexFlow 核验**：通过 `parseScore()` 校验且全部 4 小节 VexFlow `voice.isComplete()` 为 `true`。
- **键位与双谱同源**：简谱、五线谱、下落音符与琴键共用同一事件模型，左右手音高均在电脑键盘分区容量内。

## 3. 同源片段核对（Gate 4）
- 片段 `study-forest-breeze-opening`：「轻盈摇曳（第 1–2 小节）」（第 1–2 小节），直接引用原曲事件对象。

## 4. 发布门禁（Gate 5）
- [x] 原创授权核验通过
- [x] 规范编码、逐小节与键位核对通过
- [x] 同源片段边界核对通过
- [x] **人工主动试听验收**：用户已亲自试听全部曲目并通过（2026-12-09）。
