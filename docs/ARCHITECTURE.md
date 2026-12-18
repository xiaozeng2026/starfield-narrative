# 视界之外 · 系统架构

> 版本：v1.2.0  
> 统计日期：2026-12-18  
> 本轮更新：2026-12-18（老者朗读语音接入、新手引导与四关简报、谜题 3 阈值修正为 `2.90 km/s`、纯内存黑匣子回退、SW `v1.2.0` 音频旁路）。测试、构建、预算与行数均于当日重新执行或重新扫描；历史基线数字不再混入本节。  
> 扫描口径：仓库内 `.ts` / `.js` / `.mjs` / `.css` / `.html` / `.json` / `.md` / `.yml` / `.svg` / `.webmanifest` 文本文件，排除 `node_modules/`、`dist/`、`.git/`、截图缓存；行数为文件物理行数（含空行）。本文档自身不计入统计。  
> 指标口径：全部来自本机实跑 `npm run verify`（`npm test && npm run build && npm run check:budget`）的真实输出，未写入任何估算值。

---

## 1. 架构理念与单向依赖红线

### 1.1 为什么零 UI 框架

项目只保留 `three` 一个运行时依赖，没有 React / Vue / Svelte，也没有路由与状态管理库。

原因不是“反框架”，而是这个作品的约束决定的：

- **包体预算硬性可控**：非首屏弹窗、`surfaceSurvey`、第三幕 3D 地表（`surfaceScene`）与 Canvas 2D 降级渲染按需动态分包后，业务主入口在预算门禁中实测 75.50 kB gzip，主样式 8.38 kB gzip；引入框架与运行时会让 80 kB / 15 kB 的门禁失去意义。
- **没有 hydration 与虚拟 DOM 的时序问题**：叙事推进、打字机、谜题结算、EVA 面板都是明确的 DOM 生命周期，直接 `createElement` / `replaceChildren` 比声明式 diff 更容易验证“谁在什么时候挂载、谁被销毁”。
- **离线与子路径部署简单**：`base: "./"` + 原生模块 + 相对路径静态资源即可，不需要框架特有的构建约定。
- **答辩现场可解释**：每一层都能落到具体文件和函数，而不是“框架内部行为”。

UI 层是唯一的组合根：它可以直接调用物理、状态机、场景与声景；反过来，任何下层都不允许导入 `src/ui/`。

### 1.2 为什么物理与状态机零 DOM、零 Three.js

`src/physics/` 与 `src/game/` 不引用 `window`、`document`、Three.js，也不读取 UI 状态。

这样做的直接收益：

- 可以在 Node / Vitest 中直接跑纯函数测试，不需要浏览器、WebGL 或 DOM 桩。
- 物理复算与叙事分支可以脱离渲染独立验证；2026-12-18 本次实测为 42 个测试文件、375 项测试全部在 Node 环境通过。
- 3D 场景或 Canvas 2D 降级只消费状态，不参与“事实计算”，避免渲染层反过来改写科学结论。

`src/physics/` 内部只依赖自己的常数文件；`src/game/` 依赖 `src/config/`、`src/physics/` 与自身类型；`src/ui/` 才把它们组合起来。

### 1.3 三层科学断言隔离

科学口径不是一句“基于真实物理”，而是三层物理隔离：

| 层 | 位置 | 职责 | 不允许出现的东西 |
|---|---|---|---|
| 学术事实层 | `docs/physics/FC-01~04`、`docs/physics/数值总表.md`、`docs/physics/PHYSICS-CLAIMS.md` | 给出公式、常数、适用条件、参考文献；把断言分为严格成立 / 近似成立 / 艺术处理 | 未登记的口径、无法复算的数字 |
| 数值实现层 | `src/physics/*.ts` | 只实现事实卡与数值总表里的公式；纯函数、无副作用、有单测 | 游戏平衡值、UI 文案、渲染参数 |
| 规则与表现层 | `src/config/balance.ts`、`content/`、`src/game/`、`src/scene3d/`、`src/audio/`、`src/ui/` | 游戏平衡、剧本、谜题、视觉与声音 | 把设计值伪装成物理结论 |

`PHYSICS-CLAIMS.md` 当前登记 12 条严格成立（S-01–S-12）、9 条近似成立（A-01–A-09）、13 条艺术处理（R-01–R-13）。答辩时三类口径不得混用；视觉与声音的夸张一律归入艺术处理。

### 1.4 单向依赖红线（按真实 import 统计）

| 层 | 允许导入 | 明确禁止 |
|---|---|---|
| 学术事实层 `docs/physics/` | 无代码导入关系 | 不被任何源码 import |
| 纯物理层 `src/physics/` | 仅 `src/physics/` 内部常数 | `src/config/`、`src/game/`、`src/ui/`、`src/scene3d/`、`three` |
| 平衡与剧本层 `src/config/`、`content/` | `config` 无 import；`content` 仅导入 `content/schema` 与 `src/game/types` 的类型 | DOM、Three.js、UI |
| 领域规则层 `src/game/` | `src/physics/`、`src/config/`、自身类型 | DOM、Three.js、`src/ui/` |
| 感官引擎层 `src/scene3d/`、`src/audio/` | `three`、`src/config/balance`（仅飞行配速）、内部模块；`audio` 无 import | `src/ui/`、`src/game/`、`content/` |
| 交互编排层 `src/ui/` | 以上全部 + `styles/` 的类名约定 | 不允许被下层反向导入 |
| 工程交付层 `public/`、`scripts/`、`.github/` | 文件与构建产物 | 不参与运行期模块图 |

关键红线：

1. `src/physics/` 不 import `three`，也不 import `src/config/`。
2. `src/game/` 不 import 任何 DOM / Three.js。
3. `src/scene3d/` 与 `src/audio/` 不 import `src/ui/`、`src/game/`、`content/`。
4. 只有 `src/ui/` 可以同时看到“状态、物理、场景、声音”，它是唯一组合根。

---

## 2. 六层总体分层架构

```mermaid
flowchart TB
  subgraph L1["① 学术事实层 · docs/physics"]
    A1["FC-01 光谱与维恩位移"]
    A2["FC-02 引力弹弓"]
    A3["FC-03 时间膨胀"]
    A4["FC-04 凌星与大气光谱"]
    A5["数值总表.md"]
    A6["PHYSICS-CLAIMS.md<br/>S / A / R 三类断言"]
  end

  subgraph L2["② 纯物理层 · src/physics"]
    B1["constants.ts"]
    B2["wien / luminosity / spectralClass"]
    B3["habitableZone / transit / gravityAssist"]
    B4["schwarzschild / timeDilation / tidal / surfaceGravity"]
  end

  subgraph L3["③ 领域规则与剧本层 · src/config + content + src/game"]
    C1["balance.ts<br/>游戏平衡假设"]
    C2["act1 / act2 / act3 / endings"]
    C3["state / reducer / resolve / types / quiz"]
    C4["spectrum / slingshot / dive / planetChoice"]
  end

  subgraph L4["④ 交互编排与安全层 · src/ui + styles"]
    D1["app.ts<br/>唯一组合根"]
    D2["titleScreen / player / typewriter"]
    D3["puzzle1~4 / ending / resources / surfaceSurvey"]
    D4["storage / settings / sanitize / quizModal / missionReport / codex"]
    D5["tokens.css"]
  end

  subgraph L5["⑤ 感官引擎层 · src/scene3d + src/audio"]
    E1["index.ts / sceneShared / overlays<br/>Three.js 控制器 + 按需 canvas2dFallback"]
    E2["cockpit / environments / starfield / nebula"]
    E3["flight / surface / quality / cinemaPass"]
    E4["soundEngine.ts<br/>Web Audio 程序化声景"]
  end

  subgraph L6["⑥ 工程交付层 · public + scripts + .github"]
    F1["manifest / sw.js / icons / _headers"]
    F2["check-budget.mjs"]
    F3["ci.yml"]
  end

  A1 --> B2
  A2 --> B4
  A3 --> B4
  A4 --> B3
  A5 --> B1
  A6 -. "答辩口径，不被代码导入" .-> B2

  B1 --> C4
  B2 --> C4
  B4 --> C4
  C1 --> C3
  C2 --> C3
  C4 --> C3

  C3 --> D1
  C2 --> D1
  D2 --> D1
  D3 --> D1
  D4 --> D1
  D5 -. "样式类名" .-> D1

  D1 --> E1
  D1 --> E2
  D1 --> E3
  D1 --> E4
  E1 --> E2
  E1 --> E3

  E1 --> F1
  F2 --> F1
  F3 --> F2
```

说明：图中箭头表示“主要调用 / 消费方向”，不是 TypeScript 模块解析图。`docs/physics` 不被源码 import，只作为人工核对依据；`public/` 是构建产物与部署配置，不进入运行期模块图。

---

## 3. 核心运行期数据流与容错时序

```mermaid
sequenceDiagram
  autonumber
  actor P as "玩家"
  participant APP as "app.ts · 交互编排"
  participant PL as "player / 谜题组件"
  participant RD as "game/run · applyRunAction"
  participant PH as "src/physics · 纯函数复算"
  participant ST as "runStorage.ts · sfs:v2"
  participant SC as "scene3d · 3D / 2D"
  participant AU as "soundEngine"
  participant WD as "低帧看门狗"

  P->>APP: pointerdown / keydown（首次手势）
  APP->>AU: unlock()
  AU-->>APP: AudioContext resume 或静默降级

  P->>APP: Space / 点击推进
  APP->>APP: 守卫 frozen / surveyActive / flying / titleOpen / settingsOpen
  APP->>PL: player.advance()
  PL-->>APP: NarrativeLine（含 id 与 depth）
  APP->>APP: renderText + typewriter.play()
  APP->>SC: setEnvironment(按节点)
  APP->>AU: setAtmosphere(按环境)
  APP->>ST: saveRunArchive(snapshot)（稳定节点）
  ST->>ST: 原型污染 / 白名单 / validateRunState 检查
  ST-->>APP: ok 或 write-failed 顶部提示

  P->>PL: 提交谜题答案
  PL-->>APP: RunActionResult
  APP->>RD: dispatchRun(action)
  RD->>PH: spectralClass / elapsedMonthsFar / habitableZone 等
  PH-->>RD: 复算数值
  RD-->>APP: 新 RunState + events
  APP->>APP: 检查 end.kind / player.setNodeId
  APP->>SC: 更新环境 / 飞行 / EVA
  APP->>AU: setThrust / playSolved / playImpact
  APP->>ST: 持久化稳定节点

  alt WebGL 上下文丢失
    SC->>SC: preventDefault + 清理失效 WebGL 资源
    SC->>SC: fallbackToCanvas2D() 挂载 2D 实例
    SC->>SC: 恢复 environment / diveFocus
    SC->>SC: 若 activeFlight / activeSurface 非空，自动续跑
  end

  alt 连续 3 个 1 秒窗口平均 FPS &lt; 38
    SC->>WD: 累积窗口（跳过 deltaSeconds &gt; 0.25）
    WD->>SC: stepDownQuality(tier)
    SC-->>APP: onAutoQualityDowngrade(nextTier)
    APP->>APP: 顶部提示条 + 还原按钮
    APP->>ST: 保存设置
  end
```

关键防线：

- 任何回调中停飞、停 EVA、切后台，都先打断后续派发；`flight.ts` 在油耗与碰撞回调后再次检查 `active`。
- 存档不是 `JSON.parse(...) as SavedRun`，而是 `sfs:v2` 原型污染、白名单与 `validateRunState` 校验；`sfs:v1` 起航节点歧义、损坏或版本不支持时保留原档并提供原始 JSON 导出，不猜测、不静默清档。
- 画质降档只改 DPR、Bloom、微尘与流星可见性，不重建场景、不丢当前剧情或飞行状态。

---

## 4. 三幕全链路状态拓扑

```mermaid
flowchart TD
  T["开场封面<br/>星野活背景"] --> A1["a1-01-wake"]
  A1 --> A2["a1-02-why-you"]
  A2 --> A3["a1-03-alarm"]
  A3 --> A4["a1-04-resources"]
  A4 --> A5["a1-05-why-here<br/>谜题 1 · 光谱定星"]
  A5 --> A6["a1-06-transition"]
  A6 --> F1["飞行段 · toWell"]
  F1 --> B1["b2-01-arrival"]
  B1 --> B2["b2-02-slingshot<br/>谜题 2 · 引力弹弓"]
  B2 --> B3["b2-03-observation"]
  B3 --> B4["b2-04-dive-choice<br/>谜题 3 · 史瓦西时间膨胀"]
  B4 --> B5["b2-05-settlement"]
  B5 --> B5b["b2-05b-silence"]
  B5b --> B6["b2-06-transition"]
  B6 --> F2["飞行段 · toPlanet"]
  F2 --> C1["c3-01-candidates"]
  C1 --> C2["c3-02-reading<br/>谜题 4 · 凌星与大气"]
  C2 --> EVA["EVA 勘测<br/>S-01 / S-02 / S-03"]
  EVA --> C3["c3-03-broadcast"]
  C3 --> C4["c3-04-choice"]

  C4 -->|发送坐标| E1["结局 · settle"]
  C4 -->|取消发送| E2["结局 · solo"]
  C4 -->|返航<br/>满足解锁条件| E3["结局 · third"]

  A5 -. 资源 / 认知 / 时间硬失败 .-> H["resolveEnding"]
  B4 -. 结算后硬失败 .-> H
  C2 -. 结算后硬失败 .-> H
  C4 -. 抉择前硬失败 .-> H
  H -->|燃料 &lt; 0.2| H1["结局 · stalled"]
  H -->|认知 &lt; 20| H2["结局 · blind"]
  H -->|时间 ≤ 0| H3["结局 · late"]
```

统计依据：

- 叙事 id 共 17 个：`content/act1.ts` 6 个、`content/act2.ts` 7 个（含 `b2-05b-silence`）、`content/act3.ts` 4 个。
- 4 个谜题入口：`a1-05-why-here`、`b2-02-slingshot`、`b2-04-dive-choice`、`c3-02-reading`（`app.ts` 常量）。
- 2 个飞行段：`FlightLeg = "toWell" | "toPlanet"`，分别在 `a1-06-transition` 与 `b2-06-transition` 之后触发。
- EVA 站点：`S-01`、`S-02`、`S-03`，仅在 `c3-02-reading` 谜题完成后进入。
- 结局：`stalled / blind / late / settle / solo / third` 共 6 个；`choice` 是最终抉择的中间态，不是结局。

---

## 5. 全仓模块代码级解剖

> 行数为本机扫描的物理行数；`public/icons/*.png` 为二进制，用字节数列出。`public/_headers` 无扩展名，单独补录。`node_modules/`、`dist/`、截图缓存不计入。

### 5.1 入口与根配置

| 文件 | 行数 | 职责 |
|---|---:|---|
| `src/main.ts` | 1 | 浏览器入口，导入并启动 `src/ui/app.ts` |
| `index.html` | 26 | 页面骨架、PWA meta、manifest、图标与主题色 |
| `package.json` | 21 | 版本 1.1.0、脚本、唯一运行时依赖 `three` |
| `tsconfig.json` | 14 | TypeScript 严格模式配置 |
| `vite.config.ts` | 34 | `base: "./"`、three vendor 分包 |
| `CHANGELOG.md` | 50 | v1.0.0 → v1.2.0-rc 变更记录 |
| `README.md` | 101 | 评委入口文档：项目动机、3 张实机画面、30 秒启动、架构速览、科学三级口径、实测指标与已知边界 |
| `SPEC.md` | 431 | 需求规格与验收标准 |
| `SPEC.旧版-备份.md` | 60 | 旧版规格备份 |
| `先读我.md` | 39 | 仓库阅读入口说明 |
| `TRAE-提示词手册.md` | 497 | 协作提示词手册 |
| `pnpm-lock.yaml` | 918 | 依赖锁定（不计入源码行数统计） |

### 5.2 学术事实层 `docs/`

| 文件 | 行数 | 职责 |
|---|---:|---|
| `docs/physics/README.md` | 82 | 事实卡索引、断言分级与使用规则 |
| `docs/physics/数值总表.md` | 270 | 唯一取数来源：常数、四档、候选行星、平衡值 |
| `docs/physics/PHYSICS-CLAIMS.md` | 134 | 答辩用 S / A / R 三类声明总表与参考文献 |
| `docs/physics/FC-01-恒星光谱与维恩位移.md` | 123 | 黑体、维恩位移、光谱型与宜居带事实卡 |
| `docs/physics/FC-02-引力弹弓.md` | 110 | 飞掠几何、Δv 与行星参考系事实卡 |
| `docs/physics/FC-03-时间膨胀.md` | 146 | 史瓦西半径、时间膨胀、潮汐事实卡 |
| `docs/physics/FC-04-凌星法与大气光谱.md` | 157 | 凌星深度、开普勒定律、表面重力与生命信号事实卡 |
| `docs/排期.md` | 67 | 项目阶段排期 |
| `docs/整改方案-2026-12-06.md` | 203 | R1–R6 整改方案、证据口径与执行状态 |
| `docs/DEFENSE-CARD.md` | 82 | 报名页 194 字简介、一页式科学边界答辩卡、90~120 秒演示脚本、高频追问与真机终核清单 |
| `docs/PLAYTEST-REPORT.md` | 63 | 5~10 名首次试玩者真实时长、卡点与前后测学习增益汇总模板（待真人采集） |
| `docs/screenshots/01-bridge-act1.png` | 538,378 B | 实机截图 1：第一幕驾驶舱、银河流星彗星与光谱定星 |
| `docs/screenshots/02-blackhole-golden.png` | 330,945 B | 实机截图 2：第二幕黑洞暖金视界与船壳自阴影 |
| `docs/screenshots/03-codex-science.png` | 161,046 B | 实机截图 3：天体图鉴实时现算与严格/近似/艺术三类徽章 |
| `docs/superpowers/specs/2026-12-02-first-person-cockpit-design.md` | 149 | 第一人称驾驶舱设计说明 |

### 5.3 纯物理层 `src/physics/`

| 文件 | 行数 | 职责 |
|---|---:|---|
| `src/physics/constants.ts` | 59 | G、c、σ、维恩常数、AU、太阳参数等 |
| `src/physics/wien.ts` | 14 | 维恩位移：峰值波长 |
| `src/physics/luminosity.ts` | 34 | 光度与半径、温度关系 |
| `src/physics/spectralClass.ts` | 32 | 光谱型分档 |
| `src/physics/habitableZone.ts` | 19 | 宜居带按光度平方根缩放 |
| `src/physics/transit.ts` | 54 | 凌星深度、半径比、轨道周期 |
| `src/physics/gravityAssist.ts` | 23 | 引力弹弓 Δv（含边界校验与防溢出） |
| `src/physics/schwarzschild.ts` | 11 | 史瓦西半径 |
| `src/physics/timeDilation.ts` | 39 | 远近观者时间换算（含有限值与负时长校验） |
| `src/physics/tidal.ts` | 23 | 潮汐加速度 |
| `src/physics/surfaceGravity.ts` | 39 | 表面重力与平均密度 |
| `src/physics/constants.test.ts` | 44 | 常数与单位测试 |
| `src/physics/wien.test.ts` | 30 | 维恩位移测试 |
| `src/physics/luminosity.test.ts` | 44 | 光度测试 |
| `src/physics/spectralClass.test.ts` | 32 | 光谱型测试 |
| `src/physics/habitableZone.test.ts` | 28 | 宜居带测试 |
| `src/physics/transit.test.ts` | 69 | 凌星与周期测试 |
| `src/physics/gravityAssist.test.ts` | 102 | 弹弓公式与输入边界测试 |
| `src/physics/schwarzschild.test.ts` | 18 | 史瓦西半径测试 |
| `src/physics/timeDilation.test.ts` | 86 | 时间膨胀公式与边界测试 |
| `src/physics/tidal.test.ts` | 51 | 潮汐测试 |
| `src/physics/surfaceGravity.test.ts` | 90 | 表面重力与密度测试 |

### 5.4 平衡、剧本与领域规则

| 文件 | 行数 | 职责 |
|---|---:|---|
| `src/config/balance.ts` | 152 | 燃料、时间、认知、四档 r/r_s 等 [v0] 平衡假设 |
| `src/config/balance.test.ts` | 106 | 平衡常量与区间测试 |
| `content/schema.ts` | 9 | `NarrativeLine` 类型 |
| `content/act1.ts` | 124 | 第一幕 6 个叙事 id × 三档深度 |
| `content/act2.ts` | 134 | 第二幕 7 个叙事 id（含 b2-05b） |
| `content/act3.ts` | 84 | 第三幕 4 个叙事 id |
| `content/endings.ts` | 23 | 6 个结局文本 |
| `content/fill.ts` | 15 | 模板占位符填充 |
| `content/fill.test.ts` | 42 | 模板填充测试 |
| `src/game/types.ts` | 87 | 状态、动作、事件、结局类型 |
| `src/game/state.ts` | 19 | 单局初始状态 |
| `src/game/reducer.ts` | 128 | 不可变状态转移与谜题结算入口（含领域抉择校验） |
| `src/game/resolve.ts` | 43 | 硬结局判定与第三选项解锁 |
| `src/game/puzzles/fixtures.ts` | 99 | 恒星、行星与候选行星构造数据 |
| `src/game/puzzles/spectrum.ts` | 35 | 谜题 1 光谱定星结算 |
| `src/game/puzzles/slingshot.ts` | 51 | 谜题 2 弹弓方向结算 |
| `src/game/puzzles/dive.ts` | 77 | 谜题 3 下潜档位结算 |
| `src/game/puzzles/planetChoice.ts` | 74 | 谜题 4 候选行星判读结算 |
| `src/game/state.test.ts` | 16 | 初始状态测试 |
| `src/game/reducer.test.ts` | 227 | 状态机转移与领域校验测试 |
| `src/game/resolve.test.ts` | 93 | 结局判定测试 |
| `src/game/puzzles/spectrum.test.ts` | 54 | 光谱谜题测试 |
| `src/game/puzzles/slingshot.test.ts` | 49 | 弹弓谜题测试 |
| `src/game/puzzles/dive.test.ts` | 94 | 下潜谜题测试 |
| `src/game/puzzles/fuelSettlement.test.ts` | 229 | 燃料实际到账、上限截断与惩罚下限回归测试 |
| `src/game/puzzles/planetChoice.test.ts` | 73 | 候选行星谜题测试 |
| `src/game/quiz.ts` | 305 | 航前 / 航后科普认知题库与纯函数评估、独立存储解析 |
| `src/game/quiz.test.ts` | 94 | 题库口径、评分与存储解析测试 |
| `src/game/playtestTelemetry.ts` | 337 | 零后端纯前端匿名试玩计时、卡点统计、前后测逐题回执格式化与安全反序列化 |
| `src/game/playtestTelemetry.test.ts` | 109 | 试玩回执格式化、未测占位、往返解析与原型污染防护测试 |
| `src/game/fullFlow.test.ts` | 143 | 全链路状态机回归 |
| `src/game/run/index.ts` | 48 | `src/game/run/` 领域模块统一导出入口 |
| `src/game/run/types.ts` | 145 | 17 节点、飞行/勘测/下潜/结束态与 `RunEvent` 类型 |
| `src/game/run/state.ts` | 93 | 初始 `RunState`、节点下标与阶段推导 |
| `src/game/run/validate.ts` | 531 | 资源、节点、飞行、下潜、勘测、结束态一致性检查 |
| `src/game/run/actions.ts` | 433 | 统一 `applyRunAction` 动作入口与结束态防护 |
| `src/game/run/constants.ts` | 53 | 推演配额、第二段 correction 流程与离井安全阈值常量 |
| `src/game/run/run.test.ts` | 527 | 初始状态、阶段推导与一致性检查测试 |
| `src/game/run/applyRunAction.test.ts` | 817 | 全流程动作、原子飞行、勘测与结束态拒绝测试 |

### 5.5 交互编排与安全层 `src/ui/`

| 文件 | 行数 | 职责 |
|---|---:|---|
| `src/ui/app.ts` | 1939 | 唯一组合根：封面、推进、谜题、飞行、自动巡航、EVA、存档、试玩回执、设置、声景与老者朗读接线、动态弹窗 |
| `src/ui/titleScreen.ts` | 239 | 开场封面、继续/开始、科学口径抽屉（含声音与素材来源）、旧档警告与原始 JSON 导出 |
| `src/ui/player.ts` | 114 | 叙事行游标、深度切换与 `setNodeId` |
| `src/ui/typewriter.ts` | 107 | 逐字播放、`onTick`、瞬时全文 |
| `src/ui/puzzle1.ts` | 158 | 光谱定星交互与零剧透任务简报，经注入回调提交 |
| `src/ui/puzzle2.ts` | 136 | 引力弹弓交互（含折叠态隐藏简报），经注入回调提交 |
| `src/ui/puzzle3.ts` | 466 | 时间膨胀下潜交互、直白“时间换燃料”交换确认条与 `2.90 km/s` 离井燃料预警 |
| `src/ui/puzzle4.ts` | 383 | 凌星与大气判读交互与零基础简报，经注入回调提交 |
| `src/ui/ending.ts` | 376 | 结局面板、结局朗读按钮、分幕次零剧透复盘与黑匣子回退入口 |
| `src/ui/resources.ts` | 133 | 燃料 / 时间 / 认知遥测 |
| `src/ui/surfaceSurvey.ts` | 569 | EVA 站点面板、采样、轨道探针 |
| `src/ui/storage.ts` | 268 | 旧版 `sfs:v1` 原始读写兼容层 |
| `src/ui/runStorage.ts` | 525 | `sfs:v2` 规范存档、跨字段校验、旧档迁移（含写入失败保留）与原档导出 |
| `src/ui/runStorage.test.ts` | 253 | 往返、拒绝、歧义迁移、迁移写入失败与原档保留测试 |
| `src/ui/settings.ts` | 342 | `sfs:settings:v1`、设置弹窗（含焦点陷阱）、导出与重开 |
| `src/ui/focusTrap.ts` | 92 | 模态框无障碍焦点陷阱（Tab 循环锁定与关闭归还焦点） |
| `src/ui/focusTrap.test.ts` | 26 | 焦点陷阱端点循环与越界拉回单元测试 |
| `src/ui/quizModal.ts` | 327 | 航前 / 航后科普快测模态框（按需分包、焦点陷阱与 Space 隔离） |
| `src/ui/missionReport.ts` | 737 | 结案任务报告、1080×1920 离屏海报、移动端 Web Share/Blob 导出与试玩回执复制（按需分包） |
| `src/ui/missionReport.test.ts` | 105 | 任务报告数值、Web Share 优先与 Blob 下载降级测试 |
| `src/ui/sanitize.ts` | 27 | 行星命名清洗 |
| `src/ui/storage.test.ts` | 210 | 存档损坏、越界、伪造 id、隐私模式测试 |
| `src/ui/settings.test.ts` | 75 | 设置回落与存储异常测试 |
| `src/ui/sanitize.test.ts` | 34 | 控制字符、零宽字符、代理对截断测试 |
| `src/ui/codex.ts` | 421 | 天体与物理原理图鉴面板（按需分包、按 ID 查 fixture + 3D 实景联动） |
| `src/ui/codex.test.ts` | 34 | 图鉴实时物理复算一致性与三层口径测试 |

### 5.6 感官引擎层 `src/scene3d/`

| 文件 | 行数 | 职责 |
|---|---:|---|
| `src/scene3d/index.ts` | 1348 | WebGL 场景控制器、自阴影与后处理管线、上下文丢失热切、低帧看门狗与按需降级调度 |
| `src/scene3d/canvas2dFallback.ts` | 1116 | Canvas 2D 降级渲染器（零 `three` 依赖，动态按需分包；支持飞行、自动巡航与 EVA 续跑） |
| `src/scene3d/overlays.ts` | 175 | 驾驶舱穹顶框与 EVA 宇航服头盔面罩 SVG 叠加层 |
| `src/scene3d/sceneShared.ts` | 224 | 场景层共享类型、画布样式、尺寸测量、飞行输入桥接与控制器工厂 |
| `src/scene3d/cinemaPass.ts` | 138 | 单 Pass 电影光学后处理：变形拉丝、暗部颗粒、暗角与边缘色散 |
| `src/scene3d/cockpit.ts` | 1164 | 倒角驾驶舱外廓、`PCFShadowMap` 实时自阴影、动态天体光照与冷灰 PBR 内设 |
| `src/scene3d/environments.ts` | 1319 | 恒星、行星、气态巨星旋涡、候选行星云影、冰尘环、黑洞与彗星 |
| `src/scene3d/starfield.ts` | 561 | 程序化星野、亮星衍射星芒、2D 星空绘制 |
| `src/scene3d/nebula.ts` | 139 | 程序化 fBM 星云穹顶 |
| `src/scene3d/flight.ts` | 383 | 两段第一视角航行纯逻辑、碰撞、油耗、ETA 计算与自动巡航避障 |
| `src/scene3d/surface.ts` | 132 | EVA 站点常量与第一人称步行纯状态机（零 `three` 依赖，3D 与 2D 共用） |
| `src/scene3d/surfaceScene.ts` | 945 | EVA 地表 3D 场景按需分包：大气穹顶、地形/岩石着色器、三座勘测站采样态灯环、着陆探索艇剪影、流星与微尘 |
| `src/scene3d/quality.ts` | 109 | 三档画质、硬件分档、DPR 钳制、逐级降档 |
| `src/scene3d/flight.test.ts` | 144 | 停飞重入、回调终止、大 dt 截断与自动巡航零碰撞测试 |
| `src/scene3d/quality.test.ts` | 64 | 分档、DPR、NaN、降档测试 |
| `src/scene3d/probe/index.html` | 57 | 场景探针页面 |
| `src/scene3d/probe/main.ts` | 209 | 场景探针入口 |
| `src/scene3d/probe/three-shim.d.ts` | 405 | 探针与扩展用 Three 类型垫片 |

### 5.7 声景层 `src/audio/`

| 文件 | 行数 | 职责 |
|---|---:|---|
| `src/audio/soundEngine.ts` | 516 | 零依赖 Web Audio 声景、解锁、可见性淡出、`bedDuckGain` 朗读压低、触觉反馈、幂等销毁 |
| `src/audio/soundEngine.test.ts` | 324 | 无 AudioContext、音量钳制、MockAudioContext `setDucking` 斜坡与 `playTick` 抑制、重复销毁测试 |
| `src/audio/voicePlayer.ts` | 205 | 同步单实例 `<audio>`、`playSeq` 防叠音、`AbortError / NotAllowedError / 404` 全量捕获 |

语音资产目录：`public/audio/voice/`（23 条 `32 kbps / 24 kHz / mono MP3`，合计 1.36 MB）。合成与后处理脚本为 `scripts/extract-voice-manifest.mjs`、`scripts/qwen_tts_synth.py`、`scripts/process-voice.mjs`，均不参与运行期打包。

### 5.8 样式与工程交付

| 文件 | 行数 / 字节 | 职责 |
|---|---:|---|
| `src/audio/voicePlayer.ts` | 232 | 同步单实例 `<audio>`、`playSeq` 防叠音、`ended` 归零、静音短路、`AbortError / NotAllowedError / 404` 全量捕获 |
| `src/audio/voicePlayer.test.ts` | 234 | 注入 `MockAudio` 的 13 项边界测试（含 `ended`、静音短路与监听解绑） |
| `src/audio/voiceManifest.test.ts` | 52 | 23 条语音清单、零占位符与 22 老者 + 1 无线电分组测试 |
| `src/game/actCheckpoint.ts` | 53 | 纯内存幕级黑匣子快照（不写 `sfs:v2`） |
| `src/game/actCheckpoint.test.ts` | 70 | 幕次快照记录与回退可用性测试 |
| `src/ui/ending.test.ts` | 62 | 分幕次零剧透复盘文案测试 |
| `src/ui/puzzle3.test.ts` | 28 | `2.90 km/s` 离井安全阈值测试 |
| `styles/tokens.css` | 3557 | 全站设计令牌、布局、谜题交换条、飞行巡航、EVA 移动端底置、朗读控件、设置与提示条样式 |
| `public/sw.js` | 112 | 绕过 sw.js 自身缓存、导航与 manifest 网络优先、音频与 Range 旁路、静态资源缓存优先、旧缓存清理 |
| `scripts/check-budget.mjs` | 177 | 路径、PWA 资产、vendor 分包、双 gzip 预算与 23 条语音体积门禁 |
| `public/manifest.webmanifest` | 33 | 相对路径 PWA manifest |
| `public/_headers` | 17 | CSP（含 `media-src 'self'`）、安全响应头与 `/audio/*` 缓存策略 |
| `public/icons/icon.svg` | 46 | 冷白光子环矢量图标 |
| `public/icons/icon-192.png` | 14,036 B | 192×192 图标 |
| `public/icons/icon-512.png` | 52,769 B | 512×512 图标 |
| `.github/workflows/ci.yml` | 39 | push / PR 串行执行类型检查、测试、构建与预算门禁 |

---

## 6. 工程防线与实测指标速查

### 6.1 当前实测指标（2026-12-18 重新执行）

> 本节测试数、构建体积与预算数字来自 2026-12-18 本次 `npm run verify`（在老者朗读语音接入、纯内存黑匣子回退与 SW `v1.2.0` 音频旁路之上，又完成第三幕 3D 地表冷路径拆包、采样态灯环与着陆艇、交互焦点修复、底噪前置衰减与驾驶舱联动）。

| 指标 | 实测值 | 来源 |
|---|---:|---|
| 测试文件 | 42 | `npm run verify` |
| 测试项 | 375 | `npm run verify` |
| 业务主包 gzip | 75.50 kB | `check-budget.mjs`（Node zlib；三弹窗、`surfaceSurvey`、`surfaceScene` 与 `canvas2dFallback` 按需拆包） |
| 业务异步分包 gzip | 26.32 kB（7 chunks） | `check-budget.mjs`（Node zlib） |
| 主样式 gzip | 8.38 kB | `check-budget.mjs`（Node zlib） |
| three-core gzip | 139.08 kB | `check-budget.mjs`（Node zlib） |
| 语音资产 | 23 条 / 1.36 MB，最大单条 99.8 kB | `check-budget.mjs` 语音守卫 |
| 构建体积（Vite 报告） | app 224.86 kB / gzip 77.61 kB；CSS 45.29 kB / gzip 8.62 kB；按需分包 canvas2dFallback 5.55 / surfaceScene 5.46 / missionReport 5.18 / codex 4.25 / surfaceSurvey 4.23 / quizModal 1.98 / surfaceGravity 0.29 kB gzip | `npm run build` |
| 预算上限 | 业务 80 kB、按需分包 28 kB、样式 15 kB；语音单条 150 kB、总量 2.0 MB | `scripts/check-budget.mjs` |
| 构建结果 | `tsc && vite build` 成功，预算门禁 PASS | `npm run verify` 退出码 0 |

### 6.2 防线与源码入口

| 防线 | 源码入口 | 行为 |
|---|---|---|
| 统一流程状态机 | `src/game/run/`（`applyRunAction`、`validateRunState`） | 正式应用唯一领域提交入口；校验阶段、一次性谜题、起航/补给与结束态不变量 |
| 规范存档与迁移 | `src/ui/runStorage.ts` → `loadRunArchive` / `saveRunArchive` | `sfs:v2` 跨字段一致性校验、`sfs:v1` 确定性迁移、歧义/损坏原档保留不猜测、写盘失败界面提示 |
| 输入净化 | `src/ui/sanitize.ts` → `sanitizePlanetName` | 剔控制/零宽字符、收拢空白、按码点截断 |
| 飞行回调重入 | `src/scene3d/flight.ts` | 停飞归零累加器；油耗/碰撞回调后立即检查 `active` |
| 切后台突发 | `src/scene3d/index.ts` 的 `visibilitychange` / `blur` 处理 | 清空键盘、摇杆、拖拽与帧基线；大帧间隔不进入低帧窗口 |
| WebGL 丢失 | `src/scene3d/index.ts` → `fallbackToCanvas2D` | 清理失效上下文、动态加载 `canvas2dFallback.ts` 挂载 2D、恢复环境与下潜焦点、续跑飞行/EVA |
| 低帧降档 | `src/scene3d/quality.ts`、`src/scene3d/index.ts` | 3 个 1 秒窗口 < 38 fps 自动降一档；每局最多一次；手动切档后尊重用户 |
| 无音频环境 | `src/audio/soundEngine.ts` | 无 `AudioContext` 时所有方法空操作；隐私/配额异常静默 |
| 隐私模式存储 | `src/ui/storage.ts`、`src/ui/settings.ts` | 读写全部 `try/catch`，失败不阻断剧情 |
| 离线与子路径 | `public/sw.js`、`vite.config.ts`、`src/ui/app.ts` | 相对路径 `./assets/`、SW 同源缓存、仅生产注册 |
| 包体门禁 | `scripts/check-budget.mjs` | 主包/样式 gzip 超限非零退出 |
| CI | `.github/workflows/ci.yml` | pnpm 冻结安装后串行执行 tsc → test → build → budget |
| 生产安全头 | `public/_headers` | CSP、`frame-ancestors 'none'`、nosniff、DENY、Referrer、Permissions、缓存策略 |

### 6.3 封板核对

- 本文提到的全部源码路径均在磁盘存在。
- 全部行数来自 2026-12-18 本机扫描输出；全部指标来自同日 `npm run verify` 真实输出。
- `npm run verify` 退出码 0，无类型错误、无测试失败、预算门禁 PASS，未引入代码回归。
