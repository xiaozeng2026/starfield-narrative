import { WIEN_B } from "./constants";

/**
 * 维恩位移定律 λ_max = b/T（数值总表 F-1、§3.3；FC-01）。
 * 适用条件：近似黑体的恒星连续谱峰值，不是肉眼颜色。
 * @param temperatureK 恒星表面有效温度，单位 K，必须 > 0
 * @returns 连续谱峰值波长，单位 m
 */
export function wienPeakM(temperatureK: number): number {
  if (!(temperatureK > 0)) {
    throw new RangeError("temperatureK must be > 0");
  }
  return WIEN_B / temperatureK;
}
