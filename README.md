# Tasto

Tasto 是一款支持浏览器与桌面端的钢琴弹奏和双谱跟练软件。电脑键盘可直接作为琴键弹奏，简谱与五线谱共用同一份谱面数据并随时切换，界面配色可按曲风自动变化，内置 54 首完整曲目与 102 个精选片段的跟练内容。本项目为 TRAE 全国大学生创造力大赛参赛作品。

- **在线体验**：<https://37opwmejnse6x4qulls.traesite.cn>
- **安装包下载**：Web 静态包与 macOS 桌面版见本仓库 [Releases](https://github.com/chillboy67/Tasto-Web/releases)

## 主要功能

- **自由弹奏**：采用左手 `Z`–`M`、右手 `Q`–`U` 的分区键位（可在设置页切换预设或自定义改键），支持 Space 延音、鼠标点弹与 Web MIDI 键盘输入。
- **歌曲跟练**：收录 54 首完整曲目（7 首内置离线 + 47 首云端按需加载）与 102 个精选片段，提供「等待弹对」「自由跟弹」「示范播放」三种模式，支持左右手分练、变速不变调、A/B 循环、逐音评分与本机练习记录。
- **简谱与五线谱同步**：简谱（1–7 唱名）与五线谱（大谱表）基于同一份谱面数据渲染，一键切换，与下落音符、琴键高亮及发声保持同步。
- **曲风主题**：提供 9 套低饱和渐变主题（夜航、霜雪、细雨、墨韵、林间、暖光、丝绒、晨曦、极简），可随曲目自动切换，也可在顶栏或设置页手动固定。
- **本地乐谱导入**：支持导入本地 MIDI 与 MusicXML 文件，所有解析均在本机完成，不上传任何数据。
- **离线优先与按需曲库**：30 个钢琴音色采样、本地乐谱字体与 7 首入门曲随包离线可用；其余 47 首云端曲目按需下载，经 SHA-256 校验后缓存至本机。

## 快速开始

环境要求：Node.js 20+（开发验证环境为 Node.js 22）。

```bash
npm install
npm run dev          # 启动本地开发服务器（默认 http://localhost:5173）
npm run build        # 生成曲库清单、类型检查并执行生产构建
npm run preview      # 本地预览 dist/ 构建产物
npm run check        # 运行类型检查、ESLint 与全部单元测试
```

桌面版（Electron）：

```bash
npm run desktop:start      # 构建后直接以桌面应用启动
npm run desktop:pack:mac   # 打包 macOS Apple Silicon 桌面版
npm run desktop:pack:win   # 打包 Windows 桌面版
```

### 使用提示

- 网页版需通过 HTTP/HTTPS 访问，请勿直接双击 `index.html`（`file://` 协议会限制音频与谱面加载）。
- 首次进入页面时，先点击页面或按下任意琴键即可解锁浏览器音频；Web MIDI 输入建议使用 Chrome 或 Edge。
- macOS 桌面安装包未进行开发者签名与公证，首次打开若被系统拦截，可在「系统设置 → 隐私与安全性」中选择「仍要打开」。

## 云端曲库与部署

### 曲库分层与加载机制

| 层级 | 内容 | 网络要求 |
| --- | --- | --- |
| 内置曲目（7 首） | 巴赫 BWV 846、帕赫贝尔《卡农》及 5 首原创主题练习小品 | 随包离线，无需联网 |
| 云端曲库（47 首） | 流行、ACG、欧美及古典完整谱 | 首次打开按需下载，之后读取本机缓存 |

加载流程：

1. 启动时先渲染本机缓存的 `catalog.json`（如有），同时拉取云端最新清单刷新列表；
2. 仅在点开具体曲目时才下载对应的 `<id>.score.json`；
3. 下载后校验文件字节数与 SHA-256，写入 IndexedDB 缓存（按来源地址隔离，切换地址不会串用缓存）；
4. 断网时优先使用已缓存谱面，未缓存的云端曲目会给出提示，7 首内置曲目始终可用。

### 曲库地址配置

曲库根目录下需包含 `catalog.json` 与各曲 `<id>.score.json`（对应本仓库的 [`scores/`](scores/) 目录）。修改谱面后可运行以下命令重新生成清单并做双向漏曲校验：

```bash
npm run scores:catalog
```

根地址读取优先级（从高到低）：

1. 应用内「设置 → 云端曲库与本地缓存」填写的自定义地址（仅存于本机 `localStorage`）；
2. 构建期环境变量 `VITE_SCORE_BASE_URL`（参考 [`.env.example`](.env.example)）；
3. 默认回退至同源 `/scores/`。

### 部署方式

- **同源静态部署**：执行 `npm run build` 后将 `dist/` 部署到静态托管服务，并把 `scores/` 置于站点根目录。
- **独立托管曲库**：构建前通过环境变量指定外部曲库地址（例如 GitHub Raw 或 GitHub Pages）：

```bash
VITE_SCORE_BASE_URL=https://raw.githubusercontent.com/chillboy67/Tasto-Web/main/scores npm run build
```

或使用 GitHub Pages：`https://chillboy67.github.io/Tasto-Web/scores`。

## 目录结构

```text
scores/                 # 云端曲库：catalog.json 与各曲 <id>.score.json
public/
  samples/              # 30 个钢琴音色采样及许可文件
  fonts/                # 本地乐谱字体及许可文件
  songs/                # 各曲来源记录、验收记录与筛曲记录
src/
  content/              # 曲库目录、内置曲目、云端加载与缓存校验
  audio/                # 采样引擎、单一音频时钟与节拍器
  input/                # 键盘映射与 Web MIDI 接入
  practice/             # 跟练状态机与逐音评分
  render/               # 简谱、五线谱、下落音符与琴键渲染
  score/                # 谱面校验与 MIDI / MusicXML 本地导入
  pages/ storage/ theme/ offline/
scripts/                # 曲库清单生成、离线清单生成等构建脚本
electron/               # Electron 桌面外壳
```

## 曲谱来源与第三方素材

- **古典与公版作品**：巴赫 BWV 846、帕赫贝尔《卡农》及肖邦、德彪西、莫扎特、贝多芬等古典原作属公有领域，部分钢琴独奏编配为本项目原创。
- **原创练习曲**：5 首主题练习小品与「夜间巡航」等为本项目原创。
- **流行、ACG 与现代纯音乐曲目**：其余 41 首曲谱由公开滚动谱视频逐帧转写或用户提供，来源记录保存在各曲 `public/songs/<id>.provenance.json`（可在应用「曲目详情 → 曲目来源」中查看）。词曲著作权归原权利人所有，**仅限学习、个人练习与比赛评审使用，不得用于商业发行、付费分发或公开演出**。

第三方素材许可一览：

| 素材 | 来源 | 许可证 |
| --- | --- | --- |
| 钢琴音色 | Salamander Grand Piano · Alexander Holm | CC BY 3.0（[`LICENSE-CC-BY-3.0.txt`](public/samples/LICENSE-CC-BY-3.0.txt)） |
| 乐谱字体 | Bravura / Academico（Steinberg） | SIL OFL 1.1（[`LICENSE-OFL-1.1.txt`](public/fonts/LICENSE-OFL-1.1.txt)） |
| 开源依赖 | React / VexFlow / Zod / Electron 等 | MIT 等，见各自依赖包 |

完整署名与来源说明见 [`素材许可证与来源.md`](素材许可证与来源.md)。

## 许可证

本项目源代码、原创曲谱与原创文档的著作权归作者所有，以「源码可见、仅供学习与评审」方式公开：允许为学习、研究与比赛评审阅读、克隆和本地运行，**未经书面许可不得商业使用、再分发或用于付费产品**。第三方依赖与素材遵循各自许可证，详见 [`LICENSE`](LICENSE)。
