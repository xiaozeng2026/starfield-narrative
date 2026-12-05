import { HZ_INNER_SUN_AU, HZ_OUTER_SUN_AU } from "./constants";

/**
 * 宜居带缩放 a_HZ = a_HZ,☉·√(L/L☉)（数值总表 F-3、§3.4；FC-01）。
 * 保守边界（Kopparapu et al. 2013）：太阳参考值 0.99–1.70 AU。
 * 只考虑液态水能否存在，不保证宜居。
 * @param luminosityOverSun 光度比 L/L☉，无量纲，必须 > 0
 * @returns 宜居带内缘与外缘，单位 AU
 */
export function habitableZoneAu(luminosityOverSun: number): { innerAu: number; outerAu: number } {
  if (!(luminosityOverSun > 0)) {
    throw new RangeError("luminosityOverSun must be > 0");
  }
  const scale = Math.sqrt(luminosityOverSun);
  return {
    innerAu: HZ_INNER_SUN_AU * scale,
    outerAu: HZ_OUTER_SUN_AU * scale,
  };
}
