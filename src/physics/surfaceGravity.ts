// 数值总表 3.10 / FC-04 F-11、F-12
import { G } from "./constants";

function assertPositive(value: number, name: string): void {
  if (!Number.isFinite(value) || value <= 0) {
    throw new RangeError(`${name} 必须是有限正数，收到 ${value}`);
  }
}

/**
 * 表面重力加速度 g = G·M_p / R_p²（F-11）。
 * 适用条件：球对称，忽略自转离心项。
 */
export function surfaceGravityMs2(massKg: number, radiusM: number): number {
  assertPositive(massKg, "massKg");
  assertPositive(radiusM, "radiusM");
  return (G * massKg) / (radiusM * radiusM);
}

/**
 * 球体平均密度 ρ̄ = M_p / (4/3·π·R_p³)（F-12）。
 * 适用条件：球对称，忽略自转离心项。
 */
export function meanDensityKgM3(massKg: number, radiusM: number): number {
  assertPositive(massKg, "massKg");
  assertPositive(radiusM, "radiusM");
  const volumeM3 = (4 / 3) * Math.PI * radiusM * radiusM * radiusM;
  return massKg / volumeM3;
}

/**
 * 由实测表面重力与凌星半径反推平均密度（F-12 的第二形式）。
 * ρ̄ = 3g / (4π·G·R_p)
 */
export function densityFromGravityKgM3(gravityMs2: number, radiusM: number): number {
  assertPositive(gravityMs2, "gravityMs2");
  assertPositive(radiusM, "radiusM");
  return (3 * gravityMs2) / (4 * Math.PI * G * radiusM);
}
