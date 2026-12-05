/**
 * 关卡素材：三颗恒星、三颗行星。
 *
 * 只存**可观测量**（半径、温度、周期、行星半径、谱线有无）。
 * 派生量（峰值波长、光度、宜居带、凌星深度、轨道半径）一律由 src/physics/ 现算。
 * **严禁在这里写死结果**——否则谜题就退化成查表，玩家不用算也能选。
 *
 * 数值已用物理层核对（见每段注释）。改动任何一个数，要重跑那段核对。
 */

export interface StarFixture {
  readonly id: string;
  readonly label: string;
  /** 半径，单位 太阳半径 */
  readonly radiusOverSun: number;
  /** 表面有效温度，单位 K */
  readonly temperatureK: number;
}

export interface PlanetFixture {
  readonly id: string;
  readonly label: string;
  /** 行星半径，单位 m */
  readonly planetRadiusM: number;
  /** 构造质量，单位 kg（任务内设计值，非真实系外行星实测质量） */
  readonly massKg: number;
  /** 轨道周期，单位 年 */
  readonly periodYears: number;
  /** 透射光谱里是否检出 O₂ */
  readonly hasO2: boolean;
  /** 透射光谱里是否检出 CH₄ */
  readonly hasCh4: boolean;
}

/**
 * 谜题 1 的三颗候选恒星。
 *
 * 正确项判定规则（不用 flag，用物理）：光谱型为 G（5200–6000 K）。
 * 三条曲线的派生量（FC-01 公式反推）：
 *   甲 0.30 R☉ / 3200 K → λmax 905.6 nm，L/L☉ 0.0085，宜居带 0.091–0.157 AU（太冷）
 *   乙 1.00 R☉ / 5800 K → λmax 499.6 nm，L/L☉ 1.0195，宜居带 1.000–1.717 AU（正好）
 *   丙 2.50 R☉ / 12000 K → λmax 241.5 nm，L/L☉ 116.76，宜居带 10.698–18.370 AU（太热）
 */
export const STARS: readonly StarFixture[] = [
  { id: "star-a", label: "ARC-104", radiusOverSun: 0.3, temperatureK: 3200 },
  { id: "star-b", label: "ARC-219", radiusOverSun: 1.0, temperatureK: 5800 },
  { id: "star-c", label: "ARC-308", radiusOverSun: 2.5, temperatureK: 12000 },
];

/**
 * 谜题 4 的三颗候选行星（宿主恒星质量取 1 M☉）。
 *
 * 正确项判定规则（三条件全中，不用 flag）：
 *   ① 半径比 < 0.02（岩石行星量级，不是气态巨行星）
 *   ② 轨道半长轴落在宿主宜居带内
 *   ③ O₂ 与 CH₄ 同时存在（热力学不平衡，非生物过程撑不住）
 *
 * 派生量（M* = 1 M☉）：
 *   甲   Rp 7650 km  → 半径比 0.01100，深度 0.0121%，P 1.05 yr → a 1.033 AU（在宜居带），无 O₂
 *   乙   Rp 98380 km → 半径比 0.14141，深度 2.000%，P 0.45 yr → a 0.587 AU（太热），有 O₂ 无 CH₄
 *   丙   Rp 6371 km  → 半径比 0.00916，深度 0.0084%，P 1.26 yr → a 1.167 AU（在宜居带），O₂ + CH₄ 共存
 *
 * 三颗各错一处：甲错在化学，乙同时错在大小与位置，丙全对。
 */
export const PLANETS: readonly PlanetFixture[] = [
  {
    id: "planet-a",
    label: "ARC-219 b",
    planetRadiusM: 7_650_000,
    massKg: 1.01e25,
    periodYears: 1.05,
    hasO2: false,
    hasCh4: false,
  },
  {
    id: "planet-b",
    label: "ARC-219 c",
    planetRadiusM: 98_380_000,
    massKg: 1.9e27,
    periodYears: 0.45,
    hasO2: true,
    hasCh4: false,
  },
  {
    id: "planet-c",
    label: "ARC-219 d",
    planetRadiusM: 6_371_000,
    massKg: 5.9722e24,
    periodYears: 1.26,
    hasO2: true,
    hasCh4: true,
  },
];

/** 宿主恒星质量比，谜题 4 用（M/M☉） */
export const HOST_STAR_MASS_OVER_SUN = 1.0;

/** 岩石行星判据：半径比上限（FC-04；约 2 R⊕ 量级） */
export const ROCKY_RADIUS_RATIO_MAX = 0.02;
