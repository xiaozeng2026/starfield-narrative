# 视界之外：12 分钟深空物理抉择

版本 `v1.2.0`（仓库名 `starfield-narrative`）。一个运行在浏览器里的 3D 交互式天文科普作品，只依赖 `three`，不使用前端 UI 框架。

相关文档：[答辩卡与演示脚本](docs/DEFENSE-CARD.md)、[系统架构](docs/ARCHITECTURE.md)、[科学声明总表](docs/physics/PHYSICS-CLAIMS.md)、[真人试玩实测模板](docs/PLAYTEST-REPORT.md)。

## 作品做什么

这是一趟大约 12 分钟的单人星际航行。玩家扮演深空导航员，在四个物理推理节点上读仪表、算代价、做决定：

1. 看连续谱峰值波长（维恩位移），从三颗恒星里选出类太阳宿主星。
2. 选行星公转绕飞侧（引力弹弓），节省后续航段燃料。
3. 在 `10⁸ M☉` 黑洞外选四档下潜深度（史瓦西时间膨胀），用船队流逝的岁月换剩余燃料。
4. 结合凌星深度和大气透射谱线（`O₂` 与 `CH₄` 共存），从三颗候选行星里挑出目标，降落地表实测表面重力与平均密度。

所有计算都在后台由 `src/physics/` 实时运行。判断错了，飞船会燃料见底、倒计时归零，或落到不适合停留的星球。航程前后各有一套 4 题科普快测，通关后可以对比前后分差，也能在本地生成一张 `1080×1920` 的结案档案图。

## 实机画面

| 第一幕：驾驶舱与光谱定星 | 第二幕：黑洞暖金视界 | 天体图鉴与三层科学边界 |
|---|---|---|
| ![第一幕驾驶舱与光谱定星](docs/screenshots/01-bridge-act1.png) | ![第二幕黑洞暖金视界](docs/screenshots/02-blackhole-golden.png) | ![天体与物理原理图鉴](docs/screenshots/03-codex-science.png) |

![第三幕：第一人称 EVA 地表三站采样](docs/screenshots/04-eva-surface.png)

## 30 秒跑起来

环境要求 `Node.js 20+`，无需后端或数据库。

```bash
npm install
npm run dev
```

启动后访问 `http://localhost:5173`。

运行全量检查（单元测试、TypeScript 类型检查、生产构建与体积门禁）：

```bash
npm run verify
```

本地预览生产包：

```bash
npm run build
npx vite preview --port 4173 --host 127.0.0.1
```

静态托管（Cloudflare Pages 或 Vercel）设置构建命令为 `npm run build`、输出目录为 `dist`。所有资源使用 `./` 相对路径，自带 `public/sw.js` 离线缓存和 `public/_headers` 安全头。

## 3 分钟快速检视路线

1. 在封面点「航前科普快测（4 题）」完成摸底，或展开「科学口径与数据出处」看三级边界。
2. 点「天体与原理图鉴」（封面、舰桥顶栏和结局页都能打开）。四张卡片对应 `FC-01` 到 `FC-04`，数值全部由 `src/physics/` 现算。点「切到舰桥 3D 实景预览」可以把背后场景直接切到恒星、冰环巨星、黑洞或候选行星，关闭后恢复原航段。
3. 点「唤醒舰桥」走主线：第一幕完成光谱定星与陨石带驾驶；第二幕做引力弹弓与黑洞四档下潜；第三幕筛选 `ARC-219 b/c/d` 并进入第一人称地表 EVA 采样，最后决定是否发送坐标。
4. 到达结局后做「航后科普复测」看前后变化，再点「生成结案海报（PNG）」预览或保存 `1080×1920` 档案图。

## 架构概览

代码只依赖 `three` 一个运行时包，按单向依赖分成五层。物理计算和游戏状态机不接触 DOM 或 Three.js，可以直接在 Node 下跑完单元测试。

```mermaid
flowchart LR
  L1["docs/physics/<br/>事实卡 FC-01~04<br/>三层科学声明"] -. "人工核对" .-> L2
  L2["src/physics/<br/>11 个纯物理模块<br/>零 DOM / 零 Three"] --> L3["src/game/<br/>状态机 + 4 关谜题 + 测验<br/>零 DOM / 零 Three"]
  L3 --> L4["src/ui/<br/>组合根 app.ts<br/>按需拆包弹窗 + 焦点陷阱"]
  L4 --> L5["src/scene3d/ & src/audio/<br/>Three.js 场景 / 2D 降级<br/>Web Audio 程序化声景"]
```

渲染层提供电影、均衡、省电三档画质，连续 3 秒低于 `38 fps` 会自动降档；WebGL 上下文丢失时自动切到 Canvas 2D 续跑当前飞行或 EVA。规范存档（`sfs:v2`，支持确定性迁移旧版 `sfs:v1`）与测验存档（`sfs:quiz:v1`）均做跨字段一致性校验、白名单字段检查与原型污染防护，写入失败会给出非侵入提示。完整文件清单见 [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)。

## 科学口径分级

所有科学表述严格按三档区分，完整 34 条声明与 16 篇文献见 [docs/physics/PHYSICS-CLAIMS.md](docs/physics/PHYSICS-CLAIMS.md)：

| 分级 | 口径规则 | 代表项 |
|---|---|---|
| 严格成立 | 标注条件下公式与数值准确，可当场复算 | `S-01` 维恩位移 $\lambda_{\max}=b/T$；`S-04` 引力弹弓 $\Delta v=2v_\infty\sin(\delta/2)$；`S-06` 史瓦西时间膨胀；`S-07` 潮汐加速度 $\propto 1/M^2$；`S-08` 凌星深度 $\delta=(R_p/R_*)^2$；`S-11/12` 表面重力与平均密度 |
| 近似成立 | 公式正确，但采用了简化前提 | `A-01` 圆轨道近似；`A-03` 静止悬停观者（未叠加绕行狭义相对论项）；`A-06` 保守宜居带仅作液态水必要条件；`A-08` `O₂ + CH₄` 热力学不平衡判据 |
| 艺术处理 | 为玩法平衡或手感调整，不作物理结论 | `R-01` 弹弓收益压到 `1.5 km/s`；`R-02` 本地观测固定 8 个月；`R-03` 认知值 `0~100`；`R-12` `ARC-104/219/308` 与 `ARC-219 b/c/d` 为虚构巡天编号 |

## 实测指标（`npm run verify`）

| 项目 | 实测结果 | 门禁上限 |
|---|---|---|
| 单元测试 | 42 个测试文件 / 375 项全部通过 | 既有物理测试未修改 |
| TypeScript 检查 | `tsc` 0 报错（`noUncheckedIndexedAccess`） | 无 `any`、无 `@ts-ignore` |
| 首屏业务主包（gzip） | `75.50 kB`（余量 `4.50 kB`） | ≤ `80 kB` |
| 按需拆包（gzip） | `canvas2dFallback 5.55 kB`、`surfaceScene 5.46 kB`、`missionReport 5.18 kB`、`codex 4.25 kB`、`surfaceSurvey 4.23 kB`、`quizModal 1.98 kB`、`surfaceGravity 0.29 kB`，共 7 块（合计 `26.32 kB`） | ≤ `28 kB`，弹窗、3D 地表与 2D 降级按需加载 |
| 主样式（gzip） | `8.38 kB` | ≤ `15 kB`，无 `backdrop-filter` |
| Three.js 分包（gzip） | `three-core 139.08 kB`、`three-addons 4.53 kB` | 独立 vendor 缓存 |
| 语音资产 | 23 条 MP3，合计 `1.36 MB`，最大单条 `ending-settle.mp3` `99.8 kB` | 单条 ≤ `150 kB`、总量 ≤ `2.0 MB` |
| 浏览器实测 | headless Chrome 双视口（`1280×800` / `390×844`）全流程：封面 → 快测 → 图鉴 3D → 三幕 → 三结局 → 航后复测 → 结案海报，Console Error / PageError 均 `0`，无横向溢出；移动端顶栏实测 `145 px`（门禁 `≤146 px`）；谜题 3 选 `r/r_s=10` 时红字预警原文为「燃料仅 2.82 km/s，下一航段需至少 2.90 km/s」 | 无控制台报错 |

## 老者朗读语音（离线合成）

23 条语音全部由本机开源模型离线生成，**未使用 `edge-tts`，未截取任何电影原声**，运行期直接读取 `./audio/voice/<clipId>.mp3`，同名文件可零代码替换：

1. `Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign`（Apache-2.0）以纯文本指令原创生成老船长定妆母音 `take-A-captain` 与无线电母带 `radio-01`，未经任何真人/影视音源克隆；
2. `Qwen/Qwen3-TTS-12Hz-0.6B-Base`（Apache-2.0）用该母音做 `voice_clone_prompt`，锁定同一声线批产 22 条老者台词；`a1-03-alarm` 沿用无线电母带做带通处理。

两个权重仓库的 ModelScope 元数据均为 `License: apache-2.0`，但**仓库目录内未提供独立 `LICENSE` 文件**（已实测 `LICENSE` 请求返回 404），故许可证依据为仓库元数据与 `README` 的 `license: apache-2.0` 声明。后处理为确定性 `ffmpeg` 链，编码统一 `32 kbps / 24 kHz / mono MP3`：

```bash
# 老者 cabin（孤船舰桥轻空间感）
highpass=f=75,equalizer=f=180:width_type=o:width=1.2:g=2.5,equalizer=f=3200:width_type=o:width=1.2:g=-1.5,acompressor=threshold=-20dB:ratio=2.5:attack=15:release=180,aecho=0.88:0.9:35|75:0.14|0.06,loudnorm=I=-16:TP=-1.5:LRA=9
# 无线电 a1-03-alarm
highpass=f=380,lowpass=f=2800,acompressor=threshold=-24dB:ratio=4:attack=5:release=120,loudnorm=I=-17:TP=-1.5:LRA=6
```

复现脚本：`scripts/extract-voice-manifest.mjs`（真源提取 23 条并断言）、`scripts/qwen_tts_synth.py`（合成）、`scripts/process-voice.mjs`（后处理与编码）。音频不进入 Service Worker 预缓存，断网时静默降级为纯文本。

## 已知边界

- 3D 场景中的星野、行星、陨石和驾驶舱全部由代码与 GLSL 生成，没有外部 `.glb` 高模或 4K 贴图，近景能看出程序化几何的硬表面感。
- 有三项需要在部署到公网 HTTPS 后用真机与真实试玩补齐：
  1. Chrome / Safari 下 `public/sw.js` 从旧缓存切到 `starfield-narrative-v1.2.0` 的实际升级与断网刷新（本地 headless 已实测缓存名切换与音频旁路，真实 Safari 升级未验证）；
  2. 真实 iOS Safari 和微信内置浏览器下，结案海报调起 Web Share 存相册及长按预览图保存的表现；
  3. 回收 5~10 名首次试玩者的匿名回执并汇总到 [docs/PLAYTEST-REPORT.md](docs/PLAYTEST-REPORT.md)（真实通关时长分布与航前/航后 4 题增益）。

协作者规则与提示词手册见 [先读我.md](先读我.md) 和 [TRAE-提示词手册.md](TRAE-提示词手册.md)。
