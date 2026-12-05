import { SIGMA, T_SUN_K } from "./constants";

/**
 * 恒星光度 L = 4πR²σT⁴（数值总表 F-2；FC-01）。
 * 适用条件：球对称辐射体。
 * @param radiusM 恒星半径，单位 m，必须 > 0
 * @param temperatureK 表面有效温度，单位 K，必须 > 0
 * @returns 光度，单位 W
 */
export function luminosityW(radiusM: number, temperatureK: number): number {
  if (!(radiusM > 0)) {
    throw new RangeError("radiusM must be > 0");
  }
  if (!(temperatureK > 0)) {
    throw new RangeError("temperatureK must be > 0");
  }
  return 4 * Math.PI * radiusM * radiusM * SIGMA * temperatureK ** 4;
}

/**
 * 以太阳光度为单位的光度比 L/L☉ = (R/R☉)²(T/T☉)⁴（数值总表 §3.4；FC-01）。
 * @param radiusOverSun 半径比 R/R☉，无量纲，必须 > 0
 * @param temperatureK 表面有效温度，单位 K，必须 > 0
 * @returns 光度比 L/L☉，无量纲
 */
export function luminosityOverSun(radiusOverSun: number, temperatureK: number): number {
  if (!(radiusOverSun > 0)) {
    throw new RangeError("radiusOverSun must be > 0");
  }
  if (!(temperatureK > 0)) {
    throw new RangeError("temperatureK must be > 0");
  }
  return radiusOverSun * radiusOverSun * (temperatureK / T_SUN_K) ** 4;
}
