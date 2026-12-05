import { C, G } from "./constants";

/**
 * 史瓦西半径 r_s = 2GM/c²（数值总表 F-5、§3.1；FC-03）。
 * 适用条件：不旋转、不带电的球对称天体。
 * @param massKg 天体质量，单位 kg
 * @returns 史瓦西半径，单位 m
 */
export function schwarzschildRadiusM(massKg: number): number {
  return (2 * G * massKg) / (C * C);
}
