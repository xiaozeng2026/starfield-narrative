import { describe, expect, it } from "vitest";
import { R_EARTH_M, R_JUP_M, R_SUN_M } from "./constants";
import { orbitalPeriodYears, transitDepth, transitProbability } from "./transit";

const REL_TOL = 1e-3;

describe("transitDepth（数值总表 §3.6）", () => {
  it("木星 / 太阳 → 0.01010（相对容差 1e-3）", () => {
    const actual = transitDepth(R_JUP_M, R_SUN_M);
    expect(Math.abs(actual - 0.0101) / 0.0101).toBeLessThanOrEqual(REL_TOL);
  });

  it("地球 / 太阳 → 8.389e-5（相对容差 1e-3）", () => {
    const actual = transitDepth(R_EARTH_M, R_SUN_M);
    expect(Math.abs(actual - 8.389e-5) / 8.389e-5).toBeLessThanOrEqual(REL_TOL);
  });
});

describe("orbitalPeriodYears（数值总表 §3.7）", () => {
  // 期望值直接抄数值总表 3.7，不许改
  const CASES = [
    { semiMajorAu: 1, stellarMassOverSun: 1, periodYears: 1.0 },
    { semiMajorAu: 4, stellarMassOverSun: 1, periodYears: 8.0 },
    { semiMajorAu: 0.63, stellarMassOverSun: 1, periodYears: 0.5 },
  ];

  for (const { semiMajorAu, stellarMassOverSun, periodYears } of CASES) {
    it(`a=${semiMajorAu} AU, M=${stellarMassOverSun} M☉ → ${periodYears} 年（相对容差 1e-3）`, () => {
      const actual = orbitalPeriodYears(semiMajorAu, stellarMassOverSun);
      expect(Math.abs(actual - periodYears) / periodYears).toBeLessThanOrEqual(REL_TOL);
    });
  }

  // 不是抄表：P ∝ 1/√M，恒星重四倍，同一轨道上周期减半
  it("orbitalPeriodYears(1, 4) / orbitalPeriodYears(1, 1) = 0.5", () => {
    const ratio = orbitalPeriodYears(1, 4) / orbitalPeriodYears(1, 1);
    expect(Math.abs(ratio - 0.5) / 0.5).toBeLessThanOrEqual(REL_TOL);
  });
});

describe("transitProbability（数值总表 §3.8）", () => {
  it("R* = R☉, a = 1 AU → 4.6504e-3（相对容差 1e-3）", () => {
    const actual = transitProbability(R_SUN_M, 1);
    expect(Math.abs(actual - 4.6504e-3) / 4.6504e-3).toBeLessThanOrEqual(REL_TOL);
  });
});

describe("参数校验（所有参数均须 > 0）", () => {
  it("transitDepth：radiusPlanetM / radiusStarM 为 0 或负数 → 抛 RangeError", () => {
    expect(() => transitDepth(0, R_SUN_M)).toThrow(RangeError);
    expect(() => transitDepth(-R_JUP_M, R_SUN_M)).toThrow(RangeError);
    expect(() => transitDepth(R_JUP_M, 0)).toThrow(RangeError);
    expect(() => transitDepth(R_JUP_M, -R_SUN_M)).toThrow(RangeError);
  });

  it("orbitalPeriodYears：semiMajorAu / stellarMassOverSun 为 0 或负数 → 抛 RangeError", () => {
    expect(() => orbitalPeriodYears(0, 1)).toThrow(RangeError);
    expect(() => orbitalPeriodYears(-1, 1)).toThrow(RangeError);
    expect(() => orbitalPeriodYears(1, 0)).toThrow(RangeError);
    expect(() => orbitalPeriodYears(1, -4)).toThrow(RangeError);
  });

  it("transitProbability：radiusStarM / semiMajorAu 为 0 或负数 → 抛 RangeError", () => {
    expect(() => transitProbability(0, 1)).toThrow(RangeError);
    expect(() => transitProbability(-R_SUN_M, 1)).toThrow(RangeError);
    expect(() => transitProbability(R_SUN_M, 0)).toThrow(RangeError);
    expect(() => transitProbability(R_SUN_M, -1)).toThrow(RangeError);
  });
});
