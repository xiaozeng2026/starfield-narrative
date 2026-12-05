import { describe, expect, it } from "vitest";
import { L_SUN_W, R_SUN_M, T_SUN_K } from "./constants";
import { luminosityOverSun, luminosityW } from "./luminosity";

const REL_TOL = 1e-3;

describe("luminosityOverSun（数值总表 §3.4）", () => {
  it("红矮星 R=0.7 R☉, T=4500 K → L/L☉ = 0.18103（相对容差 1e-3）", () => {
    const actual = luminosityOverSun(0.7, 4500);
    expect(Math.abs(actual - 0.18103) / 0.18103).toBeLessThanOrEqual(REL_TOL);
  });

  it("temperatureK = 0 → 抛 RangeError", () => {
    expect(() => luminosityOverSun(0.7, 0)).toThrow(RangeError);
  });

  it("radiusOverSun = 0 → 抛 RangeError", () => {
    expect(() => luminosityOverSun(0, 4500)).toThrow(RangeError);
  });

  it("radiusOverSun < 0 → 抛 RangeError", () => {
    expect(() => luminosityOverSun(-0.7, 4500)).toThrow(RangeError);
  });
});

describe("luminosityW", () => {
  it("temperatureK = 0 → 抛 RangeError", () => {
    expect(() => luminosityW(R_SUN_M, 0)).toThrow(RangeError);
  });

  it("radiusM = 0 → 抛 RangeError", () => {
    expect(() => luminosityW(0, T_SUN_K)).toThrow(RangeError);
  });

  it("radiusM < 0 → 抛 RangeError", () => {
    expect(() => luminosityW(-R_SUN_M, T_SUN_K)).toThrow(RangeError);
  });

  // 自洽检查：不是抄表，是验常数之间对不对得上（IAU 标称值与 σT⁴ 的微小偏差应在 1e-3 内）
  it("luminosityW(R_SUN_M, T_SUN_K) ≈ L_SUN_W（相对误差 < 1e-3）", () => {
    const actualW = luminosityW(R_SUN_M, T_SUN_K);
    expect(Math.abs(actualW - L_SUN_W) / L_SUN_W).toBeLessThan(1e-3);
  });
});
