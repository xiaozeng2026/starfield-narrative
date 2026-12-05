import { G } from "./constants";

/**
 * 潮汐加速度 a ≈ 2GML/r³（数值总表 F-7、§3.9；FC-03）。
 * 适用条件：L ≪ r，头脚引力差近似。
 * 推论：r_s ∝ M，故在固定 r/r_s 处 a ∝ 1/M²——质量越大潮汐越弱。
 * @param massKg 天体质量，单位 kg，必须 > 0
 * @param radiusM 到天体中心的距离，单位 m，必须 > 0
 * @param bodyLengthM 物体（如人体）长度，单位 m，必须 > 0
 * @returns 潮汐加速度，单位 m/s²
 */
export function tidalAccelerationMps2(massKg: number, radiusM: number, bodyLengthM: number): number {
  if (!(massKg > 0)) {
    throw new RangeError("massKg must be > 0");
  }
  if (!(radiusM > 0)) {
    throw new RangeError("radiusM must be > 0");
  }
  if (!(bodyLengthM > 0)) {
    throw new RangeError("bodyLengthM must be > 0");
  }
  return (2 * G * massKg * bodyLengthM) / radiusM ** 3;
}
