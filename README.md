# Tasto

Tasto 是一款浏览器 / 桌面双形态的钢琴弹奏与跟练软件：电脑键盘即琴键，简谱与五线谱同屏切换，按曲风自动换渐变主题，热门歌曲支持完整曲与爆火片段跟练。项目为 TRAE 全国大学生创造力大赛参赛作品。

当前版本（2026-12-10）：54 首完整曲（7 首内置离线 + 47 首云端按需）、102 个片段、3,092 小节、43,035 个音符；9 套曲风主题；23 个测试文件、173 项测试通过；离线清单版本 `f356a53602c4`。

## 功能一览

- **自由弹奏**：左手 `Z`–`M`、右手 `Q`–`U` 的分区键位（可在设置页改键），支持 Space 延音、鼠标与 MIDI 键盘。
- **歌曲跟练**：完整曲 / 片段两种范围，等待弹对、自由跟弹、示范播放三种模式，逐音评分与练习记录。
- **双谱面**：简谱（1–7 唱名）与五线谱（大谱表）共用同一份谱面数据，可随时切换。
- **曲风主题**：9 套低饱和渐变主题（夜航、霜雪、细雨、墨韵、林间、暖光、丝绒、晨曦、极简），随曲目自动切换，也可在顶栏浮层或设置页手动固定。
- **离线优先**：钢琴音色、乐谱字体与 7 首入门曲随包发布，断网可打开、可跟练。
- **云端曲库**：启动只拉取一份 `catalog.json`，点开某首才下载谱面，并按版本号 + SHA-256 校验后缓存到本地。

## 快速开始

要求：Node.js 20+（开发时使用 Node 22 验证）。

```bash
npm install
npm run dev          # 本地开发，默认 http://localhost:5173
npm run build        # 类型检查 + 生产构建（含曲库清单生成）
npm run preview      # 预览 dist/
npm run check        # typecheck + lint + 全部单元测试
```

桌面版（Electron）：

```bash
npm run desktop:start   # 构建后直接以桌面应用启动
npm run desktop:pack:mac
```

## 曲库与云端加载

### 分层结构

| 层 | 内容 | 是否依赖网络 |
| --- | --- | --- |
| 内置曲目 | 巴赫 BWV 846、帕赫贝尔《卡农》与 5 首原创主题练习小品，共 7 首 | 否，随包离线 |
| 云端曲库 | 47 首流行 / ACG / 古典完整谱 | 首次打开需下载，之后走本机缓存 |

启动流程：

1. 读取本机缓存的 `catalog.json`（如有）并立即渲染；
2. 拉取云端 `catalog.json` 并刷新列表；
3. 点开某首云端曲目时才下载 `<id>.score.json`；
4. 下载后校验文件大小与 SHA-256，写入 IndexedDB 缓存（记录版本号、哈希与来源地址）；
5. 网络不可用时：优先使用已缓存谱面，其次提示「云端曲库暂不可用，当前仅显示内置曲目」，内置曲目不受影响。

### 曲库根地址配置

根地址下需要同时存在：

```text
catalog.json
<id>.score.json
...（每首曲目一个文件）
```

仓库内对应目录为 [`scores/`](scores/)，`catalog.json` 由脚本生成：

```bash
npm run scores:catalog   # 扫描 scores/*.score.json，写入 sha256 / 字节数并做双向漏曲校验
```

配置方式（优先级从高到低）：

1. **设置页 → 云端曲库与本地缓存**：填写根地址后「保存并同步」，仅存本机 localStorage；
2. **构建期环境变量** `VITE_SCORE_BASE_URL`；
3. 未配置时回退到同源 `/scores/`（自托管静态站可直接把 `scores/` 放到站点根目录）。

示例：

```bash
VITE_SCORE_BASE_URL=https://raw.githubusercontent.com/<owner>/Tasto-Web/main/scores npm run build
```

### 把谱面托管到 GitHub

- 方式一（Raw）：把仓库 `scores/` 目录直接作为根地址，例如
  `https://raw.githubusercontent.com/<owner>/Tasto-Web/main/scores`。
  GitHub Raw 默认允许跨域 GET，适合评审期使用。
- 方式二（GitHub Pages）：将 `scores/` 发布为 Pages 站点，使用
  `https://<owner>.github.io/Tasto-Web/scores` 作为根地址。
- 切换托管只需改根地址，无需改代码；缓存按根地址隔离，切换后不会误用旧地址的缓存。

## 部署

- Web：`npm run build` 后把 `dist/` 部署到任意静态托管；若使用同源曲库，把 `scores/` 一并复制到站点根目录；若使用独立托管，构建前设置 `VITE_SCORE_BASE_URL`。
- 桌面：`npm run desktop:pack:mac` / `desktop:pack:win`，安装包与演示视频通过 GitHub Releases 发布，不提交进仓库。
- `release/`、`dist/`、`node_modules/` 已在 `.gitignore` 中排除。

### 发布附件清单（GitHub Release）

`release/` 已按 2026-12-10 构建（离线清单版本 `f356a53602c4`、47 首云端曲库、9 套主题）重新打包，两个 zip 与 `SHA256SUMS.txt` 已就绪；视频与截图待重制后替换。

| 附件 | 当前状态 | 说明 |
| --- | --- | --- |
| `Tasto-1.0.0-web.zip` | 已打包（3.1 MB） | Web 静态包，含 `scores/`，解压即站点根目录 |
| `Tasto-1.0.0-arm64-mac.zip` | 已打包（116 MB） | macOS Apple Silicon，未签名 / 未公证 |
| `SHA256SUMS.txt` | 已生成 | 与两个 zip 对应 |
| `Tasto-封面-16x9.png` | 待重拍 | 现有封面是上一版主题与曲目数 |
| `Tasto-演示-16x9.mp4` | 待重录 | 现有成片是上一版（10 套主题、51 首） |

竖屏 9:16 视频不随本版本发布，只保留横屏成片与封面。

线上体验地址：<https://37opwmejnse6x4qulls.traesite.cn>（当前离线清单版本 `f356a53602c4`，`scores/catalog.json` 为 47 首，谱面按需加载）。

## 曲谱来源与版权声明

- **古典与公版**：巴赫 BWV 846（BGA 1866 底本）、帕赫贝尔《卡农》（DTB 1901 底本）等原作与底本均属公有领域，部分钢琴独奏编配为本项目原创。
- **原创练习曲**：5 首主题练习小品与「夜间巡航」等为本项目原创，允许随本应用分发。
- **流行 / ACG 曲目**：共 47 首，谱面由公开滚动谱视频逐帧转写或用户提供，来源渠道记录在各曲 `public/songs/<id>.provenance.json`。词曲著作权归原权利人所有。
- **使用限制**：本项目曲谱与音频仅用于学习、比赛评审与个人演示，**不得用于商业发行、付费分发或公开演出；商业使用需另行取得权利人授权**。
- 每首曲目的独立来源记录与验收记录位于 `public/songs/`，可在应用「曲目详情 → 曲目来源」中查看。

## 第三方素材许可

| 素材 | 来源 | 许可 |
| --- | --- | --- |
| 钢琴音色 | Salamander Grand Piano · Alexander Holm | CC BY 3.0（`public/samples/LICENSE-CC-BY-3.0.txt`） |
| 乐谱字体 | Bravura / Academico（Steinberg） | SIL OFL 1.1（`public/fonts/LICENSE-OFL-1.1.txt`） |
| React / VexFlow / Zod / Electron | 各项目 | MIT 等，详见依赖声明 |

完整说明见 [`素材许可证与来源.md`](素材许可证与来源.md)。

## 目录结构

```text
scores/                 # 云端曲库：catalog.json + <id>.score.json（可整体托管）
public/
  samples/              # 30 个钢琴采样与 CC BY 许可
  fonts/                # 本地乐谱字体与 OFL 许可
  songs/                # 每曲来源记录、验收记录与筛曲记录（不含谱面本体）
src/
  content/              # 曲库目录、云端加载、内置曲目、缓存校验
  audio/ input/ practice/ render/ pages/ storage/ theme/
scripts/
  build-score-catalog.mjs   # 生成 scores/catalog.json 并校验不漏曲目
  generate-offline-manifest.mjs
electron/               # 桌面外壳
```

## 许可证

项目源代码与原创曲谱、原创文档的著作权归作者所有，采用「源码可见、仅供学习与评审」的方式公开：允许为学习、研究与比赛评审而阅读、克隆和本地运行，**未经书面许可不得商业使用、再分发或用于付费产品**。第三方依赖与素材遵循各自许可证。详见 [`LICENSE`](LICENSE)。
