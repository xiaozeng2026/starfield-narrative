import { AU_M } from "./constants";

/**
 * 凌星深度 δ = (Rp/R*)²（数值总表 F-8、§3.6；FC-04）。
 * 中心凌星；挡的是面积不是体积，故按半径平方。
 * 只给半径比，不给质量。
 * @param radiusPlanetM 行星半径，单位 m，必须 > 0
 * @param radiusStarM 恒星半径，单位 m，必须 > 0
 * @returns 亮度下降比例 δ，无量纲
 */
export function transitDepth(radiusPlanetM: number, radiusStarM: number): number {
  if (!(radiusPlanetM > 0)) {
    throw new RangeError("radiusPlanetM must be > 0");
  }
  if (!(radiusStarM > 0)) {
    throw new RangeError("radiusStarM must be > 0");
  }
  return (radiusPlanetM / radiusStarM) ** 2;
}

/**
 * 轨道周期 P = a^1.5 / √(M/M☉)（数值总表 F-9、§3.7；FC-04）。
 * 开普勒第三定律，圆轨道近似，太阳单位制。
 * @param semiMajorAu 轨道半长轴，单位 AU，必须 > 0
 * @param stellarMassOverSun 恒星质量比 M/M☉，无量纲，必须 > 0
 * @returns 轨道周期，单位年
 */
export function orbitalPeriodYears(semiMajorAu: number, stellarMassOverSun: number): number {
  if (!(semiMajorAu > 0)) {
    throw new RangeError("semiMajorAu must be > 0");
  }
  if (!(stellarMassOverSun > 0)) {
    throw new RangeError("stellarMassOverSun must be > 0");
  }
  return semiMajorAu ** 1.5 / Math.sqrt(stellarMassOverSun);
}

/**
 * 凌星概率 p ≈ R* / a（数值总表 F-10、§3.8；FC-04）。
 * 轨道方向随机的条件下成立。
 * @param radiusStarM 恒星半径，单位 m，必须 > 0
 * @param semiMajorAu 轨道半长轴，单位 AU，必须 > 0（内部乘 AU_M 换算为米后再除）
 * @returns 凌星概率，无量纲
 */
export function transitProbability(radiusStarM: number, semiMajorAu: number): number {
  if (!(radiusStarM > 0)) {
    throw new RangeError("radiusStarM must be > 0");
  }
  if (!(semiMajorAu > 0)) {
    throw new RangeError("semiMajorAu must be > 0");
  }
  const semiMajorM = semiMajorAu * AU_M;
  return radiusStarM / semiMajorM;
}
