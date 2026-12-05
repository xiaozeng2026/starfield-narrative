# PHYSICS-CLAIMS · 答辩科学声明总表

本文档是 `docs/physics/README.md` 断言分级表的完整展开版，供大赛答辩直接引用。
原则只有一条：**「严格成立」「近似成立」「艺术处理」三栏绝不混用。**
凡被问到的数字，都必须能落到以下三者之一：事实卡编号、`docs/physics/数值总表.md` 节号、`src/physics/` 的纯函数与其测试。

---

## 0. 分级定义

| 分级 | 含义 | 答辩口径 |
|---|---|---|
| **严格成立** | 在标注的适用条件下，公式与数值正确、可复算 | 可以给出公式，可以当场用计算器复算 |
| **近似成立** | 公式本身正确，但本作使用了某种简化条件 | 必须先说条件，再说结论 |
| **艺术处理** | 为叙事、交互或游戏平衡而改，不是物理结论 | 必须主动声明「这是设计值，不是科学结论」 |

复算基准：`docs/physics/数值总表.md` 是唯一取数来源；代码实现位于 `src/physics/`，每个函数都有对应测试。

---

## 1. 严格成立

| 编号 | 科学声明 | 公式 / 关键数值 | 适用条件 | 依据 |
|---|---|---|---|---|
| S-01 | 维恩位移：峰值波长反比于表面温度 | $\lambda_{\max}=b/T$，$b=2.897771955\times10^{-3}\ \mathrm{m\cdot K}$。太阳 5772 K → **502 nm**；4500 K → 644 nm；3000 K → 966 nm | 近似黑体连续谱；$T$ 为有效温度，不是核心温度 | FC-01；F-1；数值总表 §一、§3.3；`src/physics/wien.ts` |
| S-02 | 光度由半径与温度决定 | $L=4\pi R^2\sigma T^4$，故 $L/L_\odot=(R/R_\odot)^2(T/T_\odot)^4$ | 球对称辐射体 | FC-01；F-2；`src/physics/luminosity.ts` |
| S-03 | 宜居带按光度平方根缩放 | $a_{\mathrm{HZ}}=a_{\mathrm{HZ},\odot}\sqrt{L/L_\odot}$。太阳保守宜居带 **0.99–1.70 AU** | Kopparapu et al. 2013 保守边界；只判定液态水可能存在的必要条件 | FC-01；F-3；`src/physics/habitableZone.ts` |
| S-04 | 引力弹弓：行星参考系速率不变，速度变化来自行星公转 | $\Delta v=2v_\infty\sin(\delta/2)$，上限 $2v_\infty$。一维核对：行星 12 km/s、$v_\infty=6$ km/s、偏转 180° → 日心 6 → 18 km/s，$\Delta v=12$ km/s | 二体、冲量近似；必须在安全高度外掠过 | FC-02；F-4；数值总表 §3.5；`src/physics/gravityAssist.ts` |
| S-05 | 史瓦西半径 | $r_s=2GM/c^2$。$M=10^8M_\odot$ → $2.9532\times10^{11}$ m ≈ **1.974 AU** | 不旋转、不带电的黑洞 | FC-03；F-5；数值总表 §3.1；`src/physics/schwarzschild.ts` |
| S-06 | 史瓦西时间膨胀，且只取决于 $r/r_s$ | $\Delta t_{\text{远}}=\Delta t_{\text{近}}/\sqrt{1-r_s/r}$。本地 8 个月时，$k=1.2/1.5/2.5/10$ → **1.633 / 1.155 / 0.861 / 0.703 年** | 静止观者；$r>r_s$；远处观者静止于无穷远 | FC-03；F-6；数值总表 §3.2；`src/physics/timeDilation.ts` |
| S-07 | 潮汐加速度对史瓦西黑洞反比于质量平方 | $a\approx 2GML/r^3$；因 $r_s\propto M$，故 $a\propto 1/M^2$。人身高 $L=2$ m、$r=1.2r_s$：$10M_\odot$ → $1.19\times10^8$ m/s²；$10^8M_\odot$ → $1.19\times10^{-6}$ m/s² | $L\ll r$；忽略吸积盘与潮汐加热 | FC-03；F-7；数值总表 §3.9；`src/physics/tidal.ts` |
| S-08 | 凌星深度等于半径比的平方 | $\delta=(R_p/R_*)^2$。1% → $R_p/R_*=0.1$，约为 1 个木星（0.1005 $R_\odot$） | 中心凌星；恒星与行星均为圆面 | FC-04；F-8；数值总表 §3.6；`src/physics/transit.ts` |
| S-09 | 开普勒第三定律 | $P^2=a^3/(M/M_\odot)$，$P$ 年、$a$ AU。8 年 ↔ 4 AU | 圆轨道近似，$e\ll1$ | FC-04；F-9；数值总表 §3.7 |
| S-10 | 凌星概率 | $p\approx R_*/a$。太阳半径、1 AU → **0.465%** | 轨道方向随机 | FC-04；F-10；数值总表 §3.8 |
| S-11 | 表面重力加速度 | $g=GM_p/R_p^2$。地球：$M_\oplus=5.9722\times10^{24}$ kg、$R_\oplus=6.371\times10^6$ m → **9.820 m/s²** | 球对称，忽略自转离心项 | FC-04；**F-11**；数值总表 §3.10；`src/physics/surfaceGravity.ts` |
| S-12 | 球体平均密度 | $\bar\rho=M_p/(\frac{4}{3}\pi R_p^3)=3g/(4\pi G R_p)$。地球 → **5.513×10³ kg/m³** | 球对称，忽略自转离心项 | FC-04；**F-12**；数值总表 §3.10；`src/physics/surfaceGravity.ts` |

### 1.1 三颗候选行星的可复算量（严格按 S-11 / S-12 现算）

`massKg` 是任务内构造值（见 A-09）；给定质量与半径后，$g$ 与 $\bar\rho$ 的计算本身严格成立。

| 行星 | 构造质量 $M_p$ (kg) | 半径 $R_p$ (m) | $g$ (m/s²) | $\bar\rho$ (kg/m³) |
|---|---|---|---|---|
| ARC-219 b | $1.01\times10^{25}$ | $7.650\times10^{6}$ | 11.52 | 5.39×10³ |
| ARC-219 c | $1.90\times10^{27}$ | $9.838\times10^{7}$ | 13.10 | 4.76×10² |
| ARC-219 d | $5.9722\times10^{24}$ | $6.371\times10^{6}$ | 9.820 | 5.513×10³ |

EVA 地表仪器面板中的重力与密度不是写死的，而是由 `src/physics/surfaceGravity.ts` 用上表输入现算。

---

## 2. 近似成立

| 编号 | 声明 | 使用的近似 / 条件 | 偏离方向 | 依据 |
|---|---|---|---|---|
| A-01 | 开普勒第三定律用于轨道半径反推 | 圆轨道，$e\ll1$ | 偏心率大时周期与距离关系偏离 | FC-04 |
| A-02 | 恒星当黑体处理，用维恩位移定温 | 无强磁场、强星风、尘埃包裹 | 真实谱峰值略移，颜色感觉被眼感光曲线拉偏 | FC-01 |
| A-03 | 时间膨胀按静止观者计算 | 飞船悬停，不绕行 | 绕行需叠加狭义相对论速度项，方向相反、部分抵消 | FC-03 |
| A-04 | 忽略潮汐加热与吸积盘辐射 | 无活跃吸积 | 吸积盘会带来额外辐照，改变环境 | FC-03 |
| A-05 | 光谱型分档采用人为边界 | O 型 >30000 K；其余下限含、上限不含（G：5200–6000 K） | 边界是连续谱上的人为约定，不是物理突变 | FC-01 |
| A-06 | 宜居带只判断液态水可能性 | 保守边界 0.99–1.70 AU（太阳） | 不保证宜居；大气、磁场、自转、地质均未计入 | FC-01 |
| A-07 | 凌星深度只给半径比 | 轨道接近侧向；中心凌星 | 不给质量；质量需径向速度等独立方法 | FC-04 |
| A-08 | 凌星光谱判据看热力学不平衡 | O₂ 与 CH₄ 同时存在且量级不平衡 | 单看 O₂ 不够；云层、雾霾、恒星活动会干扰 | FC-04 |
| A-09 | 候选行星 `massKg` 被当作已知输入 | 构造质量，非实测 | 真实系外行星质量需径向速度、凌星时序变化等独立观测 | 数值总表 §3.10；FC-04 |

---

## 3. 艺术处理

> 答辩时被问到以下任一项，先明确说「这是艺术处理」，再解释设计理由。不要试图把它说成严格物理结论。

| 编号 | 处理 | 现实是什么 | 为什么改 | 依据 |
|---|---|---|---|---|
| R-01 | 引力弹弓只省 **1.5 km/s** | 真实收益是几到十几 km/s，一次可把 Δv 预算翻几倍 | 按真实值给，燃料经济系统立刻失效 | FC-02「本作中的处理」；`SLING_FUEL_SAVED_KMS` |
| R-02 | 观测任务固定为本地 **8 个月** | 真实观测可以是几小时到几年 | 固定时长才能让四档 $r/r_s$ 的代价可比 | FC-03；SPEC §四 |
| R-03 | 认知值 **0–100** | 无对应物理量 | 纯游戏机制，用于表达「靠近视界的人撑不住」 | 数值总表 §四；SPEC §四 |
| R-04 | 三颗候选行星数据为构造 | 真实候选行星参数来自 NASA Exoplanet Archive | 为谜题可解性调整，参数区间保持真实感 | FC-04；数值总表 §3.10 |
| R-05 | 三颗候选行星的 `massKg` 为构造值 | 真实质量需独立观测给出 | 只为 $g$ 与 $\bar\rho$ 提供可复算输入，不是实测质量 | 数值总表 §3.10 |
| R-06 | EVA 表面勘测场景 | 真实系外行星表面勘测需要着陆器与长期任务 | 叙事与交互设计，不代表已具备的观测能力 | README 艺术处理表 |
| R-07 | 背景星空为程序化分布 + 冷白/冷灰蓝微调 | 真实夜空由具体恒星的实测方位与亮度决定 | 遵循 SPEC 冷灰美术约束，避免引入外部星表；星点坐标非真实星表坐标 | README 艺术处理表 |
| R-08 | 程序化陨石带 | 真实小行星分布、轨道与碰撞概率来自巡天观测与模型 | 为第一视角躲避玩法服务；密度、速度、碰撞判定均为设计值 | README 艺术处理表 |
| R-09 | 驾驶舱内设与视角微动 | 真实航天器结构与舷窗视角并非如此 | 低面数冷灰框架只服务空间感与美术约束，不代表真实型号 | README 艺术处理表 |
| R-10 | 黑洞径向视觉畸变 | 史瓦西光线弯曲需逐像素测地线积分 | 实时预算内只保留光子环与径向亮度梯度，是视觉近似，不是物理求解 | README 艺术处理表；SPEC §二 |
| R-11 | 四档下潜的「省燃料」列（2.4 / 1.6 / 0.9 / 0.2 km/s） | 无对应的真实燃料兑换关系 | 设计值，用于让四档产生真实分层；**时间代价那一列才是算出来的** | 数值总表 §四；SPEC §四 |
| R-12 | `ARC-104`、`ARC-219`、`ARC-308`、`ARC-219 b/c/d` | 真实星表无这些编号 | 本任务虚构的巡天编号，不对应 Hipparcos / Gaia / Kepler 等目录 | README 编号说明 |
| R-13 | 驾驶舱自由飞行、软边界与磁吸停靠 | 非牛顿轨道力学，也不是真实交会对接 | 12 分钟内可学会的手感优先；燃料账本承担「自由的价格」 | SPEC §二、§六 |

---

## 4. 学术参考文献

### 4.1 物理与天文

1. Wien, W. (1893). *Sitzungsberichte der Königlich Preußischen Akademie der Wissenschaften*, 55.（维恩位移）
2. Schwarzschild, K. (1916). "Über das Gravitationsfeld eines Massenpunktes nach der Einsteinschen Theorie." *Sitzungsberichte der Königlich Preußischen Akademie der Wissenschaften*, 189–196.（史瓦西解）
3. Bate, R. R., Mueller, D. D., & White, J. E. (1971). *Fundamentals of Astrodynamics*. Dover.（飞掠与双曲轨道）
4. Vallado, D. A. (2013). *Fundamentals of Astrodynamics and Applications*, 4th ed.（引力辅助）
5. Carroll, B. W., & Ostlie, D. A. (2006). *An Introduction to Modern Astrophysics*, 2nd ed.（光谱型与恒星物理）
6. Carroll, S. (2019). *Spacetime and Geometry: An Introduction to General Relativity*. Cambridge University Press.（史瓦西度规与固有时）
7. Kopparapu, R. K. et al. (2013). "Habitable Zones Around Main-Sequence Stars: New Estimates." *ApJ* 765, 131.（宜居带保守边界）
8. Seager, S., & Mallén-Ornelas, G. (2003). "A Unique Solution of Planet and Star Parameters from an Extrasolar Planet Transit Light Curve." *ApJ* 585, 1038.（凌星光变）
9. Seager, S., & Sasselov, D. D. (2000). "Theoretical Transmission Spectra during Extrasolar Giant Planet Transits." *ApJ* 537, 916.（透射光谱）
10. Lovelock, J. E. (1965). "A Physical Basis for Life Detection Experiments." *Nature* 207, 568–570.（热力学不平衡判据）
11. Winn, J. N. (2010). "Exoplanet Transits and Occultations." In *Exoplanets*, University of Arizona Press.（凌星概率与几何）

### 4.2 常数与数据源

12. CODATA 2018 推荐值：<https://physics.nist.gov/cuu/Constants/>（访问 2026-11-24）
13. IAU 2015 Resolution B3（标称太阳与行星常数）：<https://www.iau.org/static/resolutions/IAU2015_English.pdf>（访问 2026-11-24）
14. IAU 2012 Resolution B2（天文单位定义）
15. NASA Planetary Fact Sheet：<https://nssdc.gsfc.nasa.gov/planetary/factsheet/>（访问 2026-11-24）
16. NASA Exoplanet Archive：<https://exoplanetarchive.ipac.caltech.edu/>（访问 2026-11-24；仅用于参数区间参考，关卡数据为构造值）

---

## 5. 答辩速查（可当场复算的六个数）

| 问题 | 算式 | 答案 |
|---|---|---|
| 太阳峰值波长 | $2.897771955\times10^{-3}/5772$ | 502 nm（绿光） |
| $k=1.5$ 时本地 8 个月，远处过去多久 | $8\times1.732051/12$ | 1.155 年（先得月，再除 12） |
| $10^8M_\odot$ 的史瓦西半径 | $2GM/c^2$ | $2.953\times10^{11}$ m ≈ 1.974 AU |
| 凌星深度 1%，行星半径是恒星的多少 | $\sqrt{0.01}$ | 10%，≈1 个木星 |
| 引力弹弓一维核对 | $12-6=6$；$12+6=18$；$18-6=12=2v_\infty$ | Δv = 12 km/s |
| 地球表面重力与平均密度 | $GM_\oplus/R_\oplus^2$；$3g/(4\pi GR_\oplus)$ | 9.820 m/s²；5.513×10³ kg/m³ |

**三个高频追问的固定回答：**

1. **「为什么弹弓只省 1.5 km/s？」**
   艺术处理。真实收益是公里每秒到十几公里每秒，按真实值给会让燃料经济崩掉；物理方向（内侧掠过加速、行星参考系速率不变）是对的，量级压缩了。
2. **「为什么非要用超大质量黑洞？」**
   严格成立：潮汐加速度 $\propto M/r^3$，而 $r_s\propto M$，所以 $\propto1/M^2$。恒星质量黑洞在 $1.2r_s$ 处会把人瞬间撕碎，只有超大质量黑洞才允许「悬停观测」。
3. **「认知值是科学量吗？」**
   不是。艺术处理，纯游戏机制。科学上只保留「越靠近视界，时间代价越大」这一条严格结论。
