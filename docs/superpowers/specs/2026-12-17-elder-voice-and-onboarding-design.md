# 漂泊老者沧桑人声配音与新手玩法引导设计方案（EGM 修订版 v2）

- **日期**：2026-12-17
- **基线提交**：`73b4c0b`（36 个测试文件 / 330 项测试通过，`app=77.00 kB gzip`，`async=16.59 kB gzip`，`css=8.17 kB gzip`）
- **EGM 审批状态**：已完成 6 路 EGM Goldfish 评审（`egm-zoom-out`、`egm-design`、`egm-comprehension`、`egm-codebase-details`、`egm-inventive-catalyst`、`egm-implementation-readiness`）与 `egm-synthesizer` 综合裁决；**7 项 P0 阻塞项与 5 项 P1 重要项已全部吸纳修订**。待用户确认语音合规来源并签批后，进入 `writing-plans`。

---

## 1. 背景与源码级根因诊断

用户在真实试玩后反馈两点直接痛点：
1. **“没玩一会就弹出重新开始，1~4 关没看明白怎么玩”**；
2. **“希望加入‘漂泊在外的老者’沧桑感人声来朗读叙事文字”**。

经对照工作区源码逐行复核，确认为以下四处可验证根因：

| 编号 | 现象 | 实测源码位置 | 根因说明 |
|---|---|---|---|
| P-01 | 玩家分不清幕次，误把顶栏 `1 / 2 / 3` 当成选章 | `src/ui/app.ts:223-296, 390-404`、`styles/tokens.css:1746-1749` | 顶栏仅显示 `航段 01 / 17`；`叙事深度 1 / 2 / 3` 在移动端被隐藏了文字标签，只剩孤立数字 `1 2 3` 且无 hover 提示。 |
| P-02 | 1~4 关不知道任务目标，且 5 个谜题/抉择节点台词被遮蔽 | `src/ui/puzzle1.ts:42-52`、`src/ui/puzzle2.ts:36-47`、`src/ui/puzzle4.ts:101-135`、`styles/tokens.css:1602-1606` | 谜题 1/2/4 均无一句话任务目标说明；谜题 4 的「O₂ 有凹陷」易被零基础读者误解为“缺少氧气”；同时 `.app[data-mode="puzzle"\|"choice"] .stage` 为 `opacity: 0; pointer-events: none;`，导致 5 个节点的叙事台词本身不可见。 |
| P-03 | 新手容易 90 秒内暴毙并被清档打回第一幕 | `src/config/balance.ts:28-148`、`src/ui/puzzle3.ts:17-21`、`src/ui/app.ts:322, 567-591, 1273-1285`、`src/game/fullFlow.test.ts:117-141` | (1) 飞行提示未告知撞陨石扣 `0.15 km/s`、加速更费油及 `< 0.2 km/s` 即滞留；(2) `puzzle3.ts` 离井预警阈值 `2.80 km/s` 漏算第二段巡航 `-0.08 km/s`（`2.82 km/s` 无红字预警却在自动巡航中死亡）；(3) 硬失败后 `showDeath()` 直接 `clearRunArchives()` 迫使从 `01 / 17` 重头来过。 |
| P-04 | 全篇 17 条主线短文本在无声音节奏牵引下极快翻完 | `content/act1.ts`、`act2.ts`、`act3.ts`、`endings.ts` | 17 条 depth-1 主线共 `881 字符 / 757 汉字`（单句 `8~84` 字符），加 6 条结局共 **`1,479 字符 / 1,266 汉字`**，缺乏声音叙事停顿。 |

---

## 2. EGM 四大架构终审裁决（已定案）

| 裁决项 | 终审定案 | 关键依据与明确取舍 |
|---|---|---|
| **Choice A：音频传输与主包预算** | **主包同步单实例 `<audio>`（~70 行 / ~0.6 kB）+ 异步拆出第三幕冷路径 `src/ui/surfaceSurvey.ts`（569 行，主包释放 ~3–5 kB）** | 否决动态 `import(voicePlayer)`（会打断 iOS/微信同步手势激活链）与 `fetch+decodeAudioData`（`file://` 离线包 CORS 失效）。首次点击「唤醒舰桥」同步以真实首句 `./audio/voice/a1-01-wake.mp3` 解锁复用 `<audio>`，零 `data:` URI、不冲突 `CSP media-src 'self'`；`sw.js` 旁路 `/audio/` 与 `Range`，接受断网静默降级为纯文本。 |
| **Choice B：合规语音来源（学术诚信红线）** | **严禁使用逆向抓取微软云端的 `edge-tts` 或将其谎称为“离线合成”** | 必须从以下 3 条合规路径中由用户选定其一（运行时均统一读取 `./audio/voice/<id>.mp3`，支持零代码替换）：① 开源可公开再分发本机离线 TTS（Apache-2.0 `Kokoro-82M` / `CosyVoice2` 或 MIT `Piper` / `MeloTTS`）+ `ffmpeg` 精修；② 团队/志愿者真人朗读（仅 1,266 汉字、约 5 分钟）+ `ffmpeg` 沧桑/无线电处理；③ 正规官方授权商用 TTS（确认可静态再分发并如实标注）。 |
| **Choice C：设置项与控制面（YAGNI）** | **不新增 `settings.voiceEnabled`，收敛至既有 `soundEnabled + volume` + 界面单枚朗读按钮** | 零修改 `sfs:settings:v1` 协议、设置弹窗零增高；将既有开关改名为「舰桥声景与老者朗读」并修复 `settings.ts:192-196` 拖动滑块耦合语义；iOS 上 `volume <= 0.001` 强制 `audio.muted = true` 兜底只读 `volume`。 |
| **Choice D：早死体验与科学严谨兼顾** | **采纳「纯内存幕级黑匣子回退（重算本幕）」+ 幕次感知零剧透复盘 + 阈值修至 `2.90 km/s`** | 完整保留「滞留 / 迟到 / 失明」硬失败结局与科学后果；仅在 `app.ts` 内存中缓存本幕入口 `RunState` 不可变快照（第一幕 `a1-05-why-here`，第二幕 `b2-01-arrival`），不写入 `sfs:v2`、不改 `RUN_CONTENT_VERSION = "1.1.0"`。数学核验：即便以 `0.21 km/s` 存活下限入第二幕，经正确弹弓（`+1.5`）+ `1.2 r_s` 下潜（`+2.4`，剩 `0.37 yr`、认知 `82`）→ 离井与巡航（`-2.68`）后仍余 `1.43 km/s`，100% 有解且可解锁「第三种」。 |

---

## 3. 目标、非目标与反目标

### 3.1 目标（Goals）
1. **新手零猜测上手 1~4 关**：顶栏标清幕次，深度按钮中文化为 `故事 / 简述 / 数据`，4 个谜题全部补齐不剧透的一句话任务简报，飞行提示写明擦碰扣油与自动巡航，修正谜题 3 离井燃料红线至 `≥ 2.90 km/s`，硬失败提供分幕次无剧透复盘与「黑匣子回退 · 重算本幕」。
2. **合规、稳健的「漂泊老者」沧桑人声系统**：按 23 条权威音频清单（**22 条沧桑老者记录者 + 1 条无线电通告**）制作 `32 kbps / 24 kHz` 单声道 MP3（约 `1.0~1.2 MB`）；覆盖所有叙事节点、谜题/抉择态及 6 个结局的可达控制按钮；集成独立 `bedDuckGain` 背景压低与全量异常捕获（绝不触发致命错误横幅）。
3. **严守全仓红线**：单运行时依赖 `three`、`app ≤ 80 kB`（拆出 `surfaceSurvey.ts` 后目标控制在 `≤ 76 kB`）、`async ≤ 25 kB`、`css ≤ 15 kB`、零 `backdrop-filter`、零改动 `src/physics/*.ts` 与 `sfs:v2` 契约、既有 330 项单测零弱化。

### 3.2 非目标（Non-Goals）
- 不引入后端或在线实时 TTS；
- 不为 `简述 / 数据`（depth 2 / 3）额外生成 34 条语音；
- 不取消硬失败机制，不扩增 `STORY_NODES` 17 节点数量；
- 不把 `.mp3` 写入 SW 离线预缓存（PWA 离线保证壳、文字与 Web Audio 声景 100% 可玩，语音为有网增强层）。

### 3.3 反目标（Anti-Goals）
- 绝不使用无再分发授权的 `edge-tts` 或虚假宣称“离线合成”；
- 绝不在任何引导或硬失败复盘里剧透物理答案（如“选西侧”、“选 ARC-219”）；
- 绝不让 `audio.play()` 的 `AbortError` / `NotAllowedError` / `NotSupportedError` 变成未捕获 Promise 拒绝而弹出 `#fatal-recovery-bar`；
- 绝不破坏 `390×844` 移动端顶栏高度（`≤ 147px` 不撞 `.quality-toast` 的 `top: 154px`）及结局页顶部滚动可读性。

---

## 4. 模块一：玩法引导、四关简报、黑匣子回退与移动端契约

### 4.1 顶栏幕次与中文通道切换（`src/ui/app.ts` + `styles/tokens.css`）
- **紧凑幕次标题**：`missionLabel` 动态显示 `一幕·醒船` / `二幕·引力井` / `三幕·抉择`（4~5 字紧凑排版，`white-space: nowrap`），严保 `390×844` 顶栏高度 **`≤ 146px`**，绝不折行碰撞 `.quality-toast`（`top: 154px`）。
- **深度按钮中文化**：顶栏 3 个按钮由 `1 / 2 / 3` 改为 **`故事 / 简述 / 数据`**，设置 `button.dataset.depth = String(value)`，并将 `app.ts:1263` 的高亮判定从 `Number(button.textContent)` 改为 `Number(button.dataset.depth)`（移动端无需悬停即可直观区分，且不再误解为选章）。
  - `故事`（depth 1）：老者语音朗读（关闭打字机滴答声 + 压低底噪）；
  - `简述`（depth 2）：静默速读（立即停播老者语音）；
  - `数据`（depth 3）：终端日志排版 + 清脆打字机 `playTick()`。

### 4.2 谜题 1~4 任务简报（统一复用 `.puzzle-brief`，零剧透）
所有数值严格从 `src/config/balance.ts` 常量派生，杜绝硬编码漂移：
- **谜题 1（`src/ui/puzzle1.ts`）**：  
  `任务 · 宿主星筛选：对比三颗恒星的半径（R☉ 为太阳半径）与表面温度（K），选出辐射温和、最接近太阳的恒星（误判扣燃料 0.3 km/s，可重选）。`
- **谜题 2（`src/ui/puzzle2.ts`）**：  
  `任务 · 引力弹弓：行星正向右公转，仅一次机会——选出能借公转方向加速省油（+1.5 km/s）的一侧（选错损失时间 0.30 年）。`  
  同时将下方按钮文案明确为 **`西侧（公转后方）`** / **`东侧（公转前方）`**（与图中既有标注一致、不构成剧透），并在提交折叠态（`is-collapsed`）同步隐藏 `.puzzle-brief` 以让出 3D 掠过画面。
- **谜题 3（`src/ui/puzzle3.ts`）**：  
  1. 在 `.dive-premise` 首行补一句大白话任务：`任务 · 黑洞下潜：r/r_s 越小离黑洞越近，省油越多但远处船队老得越快；用时间换取飞离黑洞所需的燃料。`
  2. **修正离井安全预警算术缺陷（`puzzle3.ts:17-21`）**：将 `MIN_FUEL_TO_DEPART_WELL_KMS` 纳入第二段基础巡航耗油（`~0.08 km/s`），取安全阈值为 **`2.90 km/s`**（原 `2.80 km/s` 漏算巡航，导致 `2.82 km/s` 无预警却在自动巡航中死亡）。
- **谜题 4（`src/ui/puzzle4.ts`）**：  
  顶部补齐 `.puzzle-brief`：`任务 · 筛选宜居岩石行星：先点选一颗目标行星，再勾选 3 条支持依据（注：凌星深度越小代表行星半径越小；光谱“有凹陷”代表吸收线，即检出该气体）。`

### 4.3 飞行提示、启航说明与黑匣子回退（`src/ui/app.ts` + `src/ui/ending.ts`）
- **飞行中实时提示**（`app.ts:322` `flightHint`）：  
  `沿信标自动前进（约 13 秒）· 撞石 −0.15 km/s，油 < 0.2 滞留 · A/D 闪避 · W 加速（更耗油）· 可点「自动巡航」`
- **启航前一行说明**（`app.ts:1278-1283`）：
  - 第一段（`a1-06-transition`）：`按空格或点击启航（固定耗油 3.8 km/s，油 < 0.2 滞留；进入航行后可点「自动巡航」躲避陨石）。`
  - 第二段（`b2-06-transition`）：`按空格或点击启航（先自动补给 +2.0 km/s，离井与巡航净耗约 2.68 km/s；进入航行后可点「自动巡航」）。`
- **纯内存幕级黑匣子回退（Choice D）**：
  - 在 `app.ts` 内存中维护 `actCheckpoint: { readonly actLabel: string; readonly run: RunState } | null`：
    - 首次进入 `a1-05-why-here` 时记录 `actLabel = "第一幕"`、`run = runState`；
    - 首次到达 `b2-01-arrival` 时更新为 `actLabel = "第二幕"`、`run = runState`；
    - 页面刷新或重开时自然清空（**绝不写入 `sfs:v2`**，零侵入存档契约）。
  - 触发硬失败（`stalled / blind / late`）进入结局页时，仍完整执行死因判定、结局文本与结局朗读，并在按钮区提供 **`黑匣子回退 · 重算本幕`**（仅当 `actCheckpoint !== null` 时显示），点击后恢复该幕快照继续游玩并保持原 `playtestTelemetry` 会话。
- **分幕次无剧透复盘提示**（`src/ui/ending.ts` `describeRecoveryHint(endingId, nodeId)`）：
  - `stalled` 且在第一幕（`a1-*`）：`复盘提示：第一关误判或首段撞石耗油过多会导致燃料跌破 0.2 km/s；飞行开始后可立刻点「自动巡航」零碰撞通过。`
  - `stalled` 且在第二幕/第三幕：`复盘提示：检查引力弹弓借力方向与黑洞下潜档位，下潜后需为逃离引力井与巡航留出至少 2.90 km/s 燃料，飞行中可开「自动巡航」。`
  - `late`：`复盘提示：引力弹弓选错会扣 0.30 年，下潜越深船队老去越快；可适当浅潜保住倒计时窗口。`
  - `blind`：`复盘提示：认知低于 20 将触发失明，下潜越深认知损耗越大，请留意认知余量。`

### 4.4 `390×844` 移动端防裁切 CSS 契约（`styles/tokens.css`）
1. **结局页防顶部截断**：`.ending-layer` 在内容超屏时将 `align-items: center` 改为 `align-items: flex-start`，子元素 `.ending-panel` 设 `margin: auto 0;`——短屏时依然垂直居中，高内容（含复盘提示 + 黑匣子回退按钮）时从顶部完整可滚，杜绝标题被向上裁切。
2. **`.stage` 底栏排版**：将 `hintEl` 与朗读按钮装入 `.stage-footer`（`display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between; gap: 6px 10px;`），按钮设 `flex-shrink: 0;` 且点击强制 `event.stopPropagation()` + `button.blur()`。
3. **顶栏与 `.quality-toast` 防撞**：窄屏下 `.mission-label` 紧凑单行、深度按钮 `故事/简述/数据` 紧凑排布，保证 `.topbar` 高度实测 `≤ 146px`，不与 `.quality-toast`（`top: 154px`）重叠。

---

## 5. 模块二：“漂泊老者”沧桑人声配音架构

### 5.1 叙事定位与 23 条权威音频清单（已逐行核验 0 占位符）
- **人设统一**：将老者声线明确定位为**「幸存孤船的航行日志记录者（沧桑画外旁白）」**，消除 `ai` 与 `self` 的指代分裂；并在 `.stage` 顶部加轻量化来源微标（`航行记录` / `舰长独白` / `续存局广播`），让玩家一眼分清谁在发声。
- **声线纠正（解决 `c3-03-broadcast` 错配）**：经逐字核对，`c3-03-broadcast` 深度 1 原文为旁白描写（“通告又来了……广播念完就停，没有重复。屏幕上的字留着，不闪”），**归入老者主叙事声线**；全篇仅 **`a1-03-alarm`**（真正的续存局广播正文）使用无线电带通滤波声线 → **22 条老者 + 1 条无线电 = 23 条**。

| # | 文件名（`public/audio/voice/`） | 对应节点 / 结局 | 原 `speaker` | 配音声线 | 字符 / 汉字 | 占位符 |
|---:|---|---|---|---|---:|---:|
| 1 | `a1-01-wake.mp3` | 第一幕 01 醒船 | `ai` | 老者主叙事 | 84 / 73 | 0 |
| 2 | `a1-02-why-you.mp3` | 第一幕 02 选定 | `ai` | 老者主叙事 | 50 / 44 | 0 |
| 3 | `a1-03-alarm.mp3` | 第一幕 03 续存局通告 | `broadcast` | **无线电通告** | 65 / 56 | 0 |
| 4 | `a1-04-resources.mp3` | 第一幕 04 三项账本 | `ai` | 老者主叙事 | 76 / 66 | 0 |
| 5 | `a1-05-why-here.mp3` | 第一幕 05 谜题 1 入口 | `self` | 老者主叙事（微降混响独白感） | 27 / 21 | 0 |
| 6 | `a1-06-transition.mp3` | 第一幕 06 启航一 | `ai` | 老者主叙事 | 18 / 15 | 0 |
| 7 | `b2-01-arrival.mp3` | 第二幕 07 抵达黑洞 | `ai` | 老者主叙事 | 36 / 32 | 0 |
| 8 | `b2-02-slingshot.mp3` | 第二幕 08 谜题 2 入口 | `ai` | 老者主叙事 | 67 / 59 | 0 |
| 9 | `b2-03-observation.mp3` | 第二幕 09 悬停观测 | `ai` | 老者主叙事 | 72 / 64 | 0 |
| 10 | `b2-04-dive-choice.mp3` | 第二幕 10 谜题 3 入口 | `ai` | 老者主叙事 | 73 / 62 | 0 |
| 11 | `b2-05-settlement.mp3` | 第二幕 11 钟差未读 | `ai` | 老者主叙事 | 39 / 35 | 0 |
| 12 | `b2-05b-silence.mp3` | 第二幕 12 沉默（仅 depth 1） | `self` | 老者主叙事（微降混响独白感） | 8 / 7 | 0 |
| 13 | `b2-06-transition.mp3` | 第二幕 13 启航二 | `ai` | 老者主叙事 | 48 / 42 | 0 |
| 14 | `c3-01-candidates.mp3` | 第三幕 14 候选档案 | `ai` | 老者主叙事 | 52 / 44 | 0 |
| 15 | `c3-02-reading.mp3` | 第三幕 15 谜题 4 入口 | `ai` | 老者主叙事 | 62 / 51 | 0 |
| 16 | `c3-03-broadcast.mp3` | 第三幕 16 通告描述 | `broadcast` | **老者主叙事**（附轻提示音） | 51 / 42 | 0 |
| 17 | `c3-04-choice.mp3` | 第三幕 17 最终抉择 | `ai` | 老者主叙事 | 53 / 44 | 0 |
| 18 | `ending-stalled.mp3` | 结局 · 滞留 | ending | 老者主叙事 | 95 / 84 | 0 |
| 19 | `ending-blind.mp3` | 结局 · 失明 | ending | 老者主叙事 | 106 / 90 | 0 |
| 20 | `ending-late.mp3` | 结局 · 迟到 | ending | 老者主叙事 | 93 / 81 | 0 |
| 21 | `ending-settle.mp3` | 结局 · 归顺 | ending | 老者主叙事 | 102 / 82 | 0 |
| 22 | `ending-solo.mp3` | 结局 · 独走 | ending | 老者主叙事 | 100 / 89 | 0 |
| 23 | `ending-third.mp3` | 结局 · 第三种 | ending | 老者主叙事 | 103 / 83 | 0 |
| **合计** | **23 个 `.mp3`** | **17 主线 + 6 结局** | — | **22 老者 + 1 无线电** | **1,479 / 1,266 汉字** | **0** |

### 5.2 合规音频制作管线与声学规范（`scripts/process-voice.mjs` / Python 辅助）
- **严禁 `edge-tts`**：由用户在下述 3 条合规来源中拍板一条作为原料：
  1. **开源可公开再分发本机离线 TTS**（如 Apache-2.0 `Kokoro-82M` / `CosyVoice2` 或 MIT `Piper` / `MeloTTS`）；
  2. **真人录制**（1,266 汉字约 5 分钟，原始 WAV/M4A 交给本机 `ffmpeg` 管线一键做沧桑舱内滤波与切片）；
  3. **官方正规授权商用 TTS**（核验静态再分发许可并如实标注）。
- **确定性 `ffmpeg` 声学后处理与编码**（本机已核实具备 `ffmpeg`）：
  - **老者主叙事滤镜链**：`-af "highpass=f=70,equalizer=f=150:width_type=o:width=1.2:g=3,equalizer=f=5500:width_type=o:width=1.5:g=-2.5,acompressor=threshold=-20dB:ratio=2.5:attack=15:release=180,loudnorm=I=-16:TP=-1.5:LRA=9"`
  - **无线电通告（`a1-03-alarm`）滤镜链**：`-af "highpass=f=380,lowpass=f=2800,acompressor=threshold=-24dB:ratio=4:attack=5:release=120,loudnorm=I=-17:TP=-1.5:LRA=6"`
  - **统一编码**：`32 kbps`、`24 kHz`、单声道 MP3（`-c:a libmp3lame -b:a 32k -ar 24000 -ac 1`），预计 23 条总计 **`~1.0~1.2 MB`**（以实测为准）。
  - **试听闸门与 Git 卫生**：先输出 3 条样片（`a1-01-wake`、`a1-03-alarm`、`ending-third`）到 `.gitignore` 忽略的 `.cache/voice-preview/` 目录交用户试听；定版后再一次性将 23 条提交至 `public/audio/voice/`，避免重复覆盖二进制导致 `.git` 历史膨胀。
  - **诚信披露**：在封面「科学口径与数据出处」/ `README.md` / `docs/ARCHITECTURE.md` 精确披露最终采用的引擎或配音者、许可证与 `ffmpeg` 滤镜，并注明支持同名 `.mp3` 替换。

### 5.3 极简同步语音引擎 `src/audio/voicePlayer.ts`（约 70 行，零外部依赖）
- **跨重启复用与同步手势解锁**：
  - 主包直接同步导入 `createVoicePlayer`，内部持有单个复用 `HTMLAudioElement`（支持注入 `createAudio` 工厂以便纯 Node Vitest 单元测试）；
  - 构造路径严格采用相对路径 `` `./audio/voice/${clipId}.mp3` ``（依赖 `document.baseURI` 兼容 `base: "./"` 子路径与 `file://`，**严禁** `new URL(..., import.meta.url)`）；用内部 `currentClipId` 判重，绝不比较 `audio.src`。
  - 点击「唤醒舰桥」或「继续上次航程」时**同步**触发首句 `play(clipId)` 完成 iOS/微信手势解锁，免去 `data:` 静音占位。
  - 停止播放仅调用 `audio.pause(); audio.currentTime = 0;`（**严禁**写 `audio.src = ""`）。
- **错误隔离（严守 `unhandledrejection` 零触发）**：
  - 全部 `audio.play()` 强制挂 `.catch((err) => ...)`：
    - `err?.name === "AbortError"` → 静默忽略（快速翻页正常现象，仅按 `playSeq` 丢弃旧回调）；
    - `err?.name === "NotAllowedError"` → 置 `state = "blocked"`，控件显示 `点击朗读`；
    - 其余错误 / `audio.onerror`（如 404 或断网）→ 置当前条为 `unavailable`（仅当前 `clipId` 生效，切下一节点自动重置恢复），绝不锁死整局、绝不抛未捕获异常。
- **全场景控制面覆盖（解决 11/23 隐藏节点缺控件问题）**：
  1. **常规叙事节点（12 个）**：`.stage-footer` 右侧放置单枚按钮（播放中 `停止朗读` → 空闲 `重听` → 受阻 `点击朗读` → 深度 2/3 显示 `切回故事听朗读` 一键切回 depth 1 并播放；`unavailable` 时隐藏）。
  2. **5 个谜题/抉择节点**（`a1-05-why-here`、`b2-02-slingshot`、`b2-04-dive-choice`、`c3-02-reading`、`c3-04-choice`）：由于 `.stage` 处于 `opacity: 0; pointer-events: none;`，进入谜题/抉择时**不自动播放被遮蔽的 `.stage` 语音**（或仅在玩家主动点击谜题简报行右侧的极简「听前情」小按钮时才朗读该节点并可随时点停），彻底消除“看不见台词却关不掉声音”的声画割裂！
  3. **6 个结局页**：在 `src/ui/ending.ts` 的 `.ending-kicker` 同行右侧放置极简朗读控制按钮（**零增加弹窗垂直高度**）；结局自动播仅在 `showDeath` / `showFinalEnding` 首次进入时触发（绝不放在 `renderEndingPanelFor` 中，防止航后复测重绘触发重播）。
  4. **统一播放门控**：严格判断 `player.getDepth() === 1`（绝不用 `change.line.depth === 1`，防止仅含 depth-1 的 `b2-05b-silence` 在 `简述/数据` 档误播）；进入飞行、EVA、图鉴/测验/海报弹窗、切后台（`document.hidden`）或重开时立即 `stop()`；打开「舰桥设置」弹窗时**不停止**，便于拖动音量条实时试听。
- **与 `soundEngine.ts` 独立总线 Ducking**：
  - 在 `soundEngine.ts` 新增 `bedDuckGain: GainNode`，让 `ambienceFilter` 与 `blackHoleGain` 共同汇入 `bedDuckGain → master`（UI 点击/提示音直连 `master` 不受压低）；
  - `setDucking(active)` 平滑调节 `bedDuckGain`（`0.25s` 压至 `0.45`，`0.35s` 恢复 `1.0`）；
  - 语音处于 `loading | playing` 时立即抑制打字机 `playTick()`，避免首句前 200ms 出现突兀“哒哒”声。
- **设置面板最小改动（`src/ui/settings.ts`）**：
  - 不改 `AppSettings` schema（保留 `sfs:settings:v1` 100% 向前兼容）；将开关项文案更新为「舰桥声景与老者朗读」，并同步 `audio.muted = !settings.soundEnabled || settings.volume <= 0.001`；修复拖动滑块时不再隐式篡改未变更的开关语义（与既有 `settings.test.ts` 保持全绿）。

### 5.4 冷路径异步拆包 + SW + CSP + 预算门禁
1. **释放主包预算（`src/ui/app.ts`）**：沿用既有的 `ensureCodexModal` 懒加载模式，将第三幕才进入的 **`src/ui/surfaceSurvey.ts`（569 行）** 改为动态 `import("./surfaceSurvey")`（附 `disposed / frozen` 竞态防线，进入 `c3-01-candidates` 时静默预取），预计为主包释放 `~3~4 kB gzip`，使主包在加入全部新文案与同步 `voicePlayer` 后仍稳稳低于 **`76~77 kB`**（门禁 `80 kB`），`async` 分包落在 **`~20~21 kB`**（门禁 `25 kB`）。
2. **`public/sw.js`（升级至 `starfield-narrative-v1.2.0`）**：
   - `fetch` 首行直接旁路音频与范围请求：`if (request.headers.has("range") || request.destination === "audio" || url.pathname.includes("/audio/")) return;`
   - 全站静态缓存严格校验 `response.status === 200 && response.type === "basic" && !(response.headers.get("content-type") ?? "").includes("text/html")`（防止 Cloudflare Pages SPA 200 HTML 污染非导航缓存），并补 `.catch(() => Response.error())` 消除离线控制台报错。
3. **`public/_headers`**：
   - CSP 显式增加 `media-src 'self';`；
   - 新增 `/audio/*` 响应头 `Cache-Control: public, max-age=3600, must-revalidate`（便于替换音频而不被 24 小时强缓存锁死）。
4. **`scripts/check-budget.mjs`**：
   - 保持既有 `80 / 25 / 15 kB` 三条红线不变；
   - 新增静态音频完整度与体量守卫（当 `dist/audio/voice/` 存在时校验 23 个规范 `.mp3` 文件齐全、单条 ≤ `150 KB`、总计 ≤ `2.0 MB`，并拦截 `/audio/` 根路径引用）。

---

## 6. 验证矩阵（纯 Node Vitest + 双视口浏览器实测）

1. **纯 Node 自动化单元测试（`npm run verify`）**：
   - `src/audio/voicePlayer.test.ts`（注入 `MockAudio`）：无 `Audio` 降级、`playSeq` 快速连切不叠音、`AbortError` 静默忽略、`NotAllowedError → blocked` 零未捕获拒绝、404/`onerror → unavailable` 且切下一句可恢复、`muted` 联动、`destroy()` 幂等；
   - `src/audio/soundEngine.test.ts`：覆盖 `setDucking(true/false)` 仅压低 `bedDuckGain` 与无 `AudioContext` 降级；
   - 内容与契约测试：校验 17 depth-1 + 6 结局 = 23 条 clip ID 完整、0 占位符、谜题 3 安全阈值 `≥ 2.90 km/s`、黑匣子回退与分幕次复盘无剧透；
   - 既有 330 项单测与预算门禁（`app ≤ 80 kB`、`async ≤ 25 kB`、`css ≤ 15 kB`）全绿。
2. **双视口浏览器实测（`1280×800` + `390×844`，0 控制台报错、0 `#fatal-recovery-bar`）**：
   - `390×844`：顶栏幕次 + `故事/简述/数据` 高度 `≤ 146px`，不撞 `.quality-toast`（`top: 154px`）；
   - `390×844`：`.stage-footer` 与长启航提示无溢出，点朗读按钮不触发翻页；
   - `390×844`：第一幕与第二幕硬失败结局含复盘提示 + 黑匣子回退按钮 + 结局朗读按钮可完整滚动、顶部标题不裁切；
   - 全链路音画验证：首次点「唤醒舰桥」起播、`故事/简述/数据` 切换停播与一键回切、`b2-05b-silence` 在 `简述/数据` 静音、航后复测提交不重播结局语音、拦截音频 404 时静默降级零报错。

---

## 7. 待用户最终拍板（批准后立即进入 `writing-plans` 与实施）

### 7.0 最终实施决议（2026-12-18，已落地）

- **语音来源（Choice B）**：采用「真离线开源 TTS」两步方案，全程未使用 `edge-tts`、未截取任何影视原声：
  1. `Qwen/Qwen3-TTS-12Hz-1.7B-VoiceDesign`（Apache-2.0，原生 24 kHz）以纯文本指令原创生成老船长定妆母音 `take-A-captain`（84 字符）与无线电母带 `radio-01`（`a1-03-alarm`，65 字符）；
  2. `Qwen/Qwen3-TTS-12Hz-0.6B-Base`（Apache-2.0）以该母音做 `create_voice_clone_prompt(x_vector_only_mode=False)`，锁定同一声线批产 22 条老者台词。
  - 合规依据：两个权重仓库的 ModelScope 元数据均为 `License: apache-2.0`、仓库 `README.md` 含 `license: apache-2.0`；但**权重目录内没有独立 `LICENSE` 文件**（实测 `LICENSE` 请求 404），此项已在 README 与架构文档如实披露。
  - 实测量级：0.6B 单条 RTF 2.60–4.71、峰值显存 `2821–2881 MiB`；1.7B 母音单条 RTF 10.107、峰值显存 `4703 MiB`。
- **最终后期与编码**：老者统一 `cabin`（孤船舰桥轻空间感），无线电走 `380–2800 Hz` 带通；编码 `32 kbps / 24 kHz / mono MP3`。实测 23 条合计 **`1.36 MB`**、最大单条 `ending-settle.mp3` **`99.8 kB`**，均守住 `2.0 MB / 150 kB` 双门禁。
- **滤镜链（最终值，与 5.2 节初版不同，以实现为准）**：
  - `cabin`：`highpass=f=75,equalizer=f=180:width_type=o:width=1.2:g=2.5,equalizer=f=3200:width_type=o:width=1.2:g=-1.5,acompressor=threshold=-20dB:ratio=2.5:attack=15:release=180,aecho=0.88:0.9:35|75:0.14|0.06,loudnorm=I=-16:TP=-1.5:LRA=9`
  - `radio`：`highpass=f=380,lowpass=f=2800,acompressor=threshold=-24dB:ratio=4:attack=5:release=120,loudnorm=I=-17:TP=-1.5:LRA=6`
- **回归结果**：41 个测试文件 / 366 项测试全绿，`app=77.14 kB / async=20.98 kB / css=8.38 kB gzip`，SW 缓存名 `starfield-narrative-v1.2.0`。

### 7.1 原始待确认项（已由 7.0 决议回答，留档）

1. **合规语音来源（Choice B）**：请确认最终采用哪一种合规方式产出 23 条音频（共 1,266 汉字，约 5 分钟）：
   - **选项 1（推荐·真离线开源）**：本机部署开源可公开再分发离线 TTS（如 Apache-2.0 的 `Kokoro` / `CosyVoice` 或 MIT 的 `Piper` / `MeloTTS`）+ 本机 `ffmpeg` 沧桑调音，先出 3 条样片试听；
   - **选项 2（最真实·零版权争议）**：由你或朋友真人朗读 1,266 汉字（约 5 分钟）发我原始录音，我用本机 `ffmpeg` 统一做沧桑老者近场声学处理并按 23 条自动切片；
   - **选项 3（官方授权商用）**：使用你拥有合法静态再分发授权的商用 TTS 平台导出 23 条，我帮你接入 `ffmpeg` 精修与管线。
2. **整套 EGM 修订版 v2 设计方案是否签批通过**？（签批后我立刻按 `writing-plans` 拆解实施步骤并先出样片/落地代码。）
