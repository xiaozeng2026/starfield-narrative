import { describe, expect, it } from "vitest";
import { M_SUN_KG } from "./constants";
import { schwarzschildRadiusM } from "./schwarzschild";
import { tidalAccelerationMps2 } from "./tidal";

const REL_TOL = 1e-2;
const BODY_LENGTH_M = 2; // 数值总表 §3.9：人身高 L = 2 m

// 数值总表 §3.9：r = 1.2·r_s，r_s 由 schwarzschildRadiusM 实算
function tidalAtOnePointTwoRs(massKg: number): number {
  const radiusM = 1.2 * schwarzschildRadiusM(massKg);
  return tidalAccelerationMps2(massKg, radiusM, BODY_LENGTH_M);
}

describe("tidalAccelerationMps2（数值总表 §3.9）", () => {
  it("M = 10 M☉ → 1.19e8 m/s²（相对容差 1e-2）", () => {
    const actual = tidalAtOnePointTwoRs(10 * M_SUN_KG);
    expect(Math.abs(actual - 1.19e8) / 1.19e8).toBeLessThanOrEqual(REL_TOL);
  });

  it("M = 1e8 M☉ → 1.19e-6 m/s²（相对容差 1e-2）", () => {
    const actual = tidalAtOnePointTwoRs(1e8 * M_SUN_KG);
    expect(Math.abs(actual - 1.19e-6) / 1.19e-6).toBeLessThanOrEqual(REL_TOL);
  });

  // 不是抄表：a ∝ M/r³ 而 r ∝ M，故 a ∝ 1/M²；质量差 1e7 倍，潮汐差 1e14 倍
  it("两者比值 = (1e8/10)² = 1e14（相对容差 1e-2）", () => {
    const ratio = tidalAtOnePointTwoRs(10 * M_SUN_KG) / tidalAtOnePointTwoRs(1e8 * M_SUN_KG);
    expect(Math.abs(ratio - 1e14) / 1e14).toBeLessThanOrEqual(REL_TOL);
  });
});

describe("tidalAccelerationMps2 参数校验（三参数均须 > 0）", () => {
  const massKg = 10 * M_SUN_KG;
  const radiusM = 1.2 * schwarzschildRadiusM(massKg);

  it("massKg = 0 或负数 → 抛 RangeError", () => {
    expect(() => tidalAccelerationMps2(0, radiusM, BODY_LENGTH_M)).toThrow(RangeError);
    expect(() => tidalAccelerationMps2(-massKg, radiusM, BODY_LENGTH_M)).toThrow(RangeError);
  });

  it("radiusM = 0 或负数 → 抛 RangeError", () => {
    expect(() => tidalAccelerationMps2(massKg, 0, BODY_LENGTH_M)).toThrow(RangeError);
    expect(() => tidalAccelerationMps2(massKg, -radiusM, BODY_LENGTH_M)).toThrow(RangeError);
  });

  it("bodyLengthM = 0 或负数 → 抛 RangeError", () => {
    expect(() => tidalAccelerationMps2(massKg, radiusM, 0)).toThrow(RangeError);
    expect(() => tidalAccelerationMps2(massKg, radiusM, -BODY_LENGTH_M)).toThrow(RangeError);
  });
});
