import { describe, expect, it } from "vitest";
import { habitableZoneAu } from "./habitableZone";
import { luminosityOverSun } from "./luminosity";

const REL_TOL = 1e-3;

// 数值总表 §3.4：R=0.7 R☉, T=4500 K 的红矮星，整链计算
describe("habitableZoneAu（数值总表 §3.4 红矮星整链）", () => {
  const { innerAu, outerAu } = habitableZoneAu(luminosityOverSun(0.7, 4500));

  it("内缘 → 0.4212 AU（相对容差 1e-3）", () => {
    expect(Math.abs(innerAu - 0.4212) / 0.4212).toBeLessThanOrEqual(REL_TOL);
  });

  it("外缘 → 0.7233 AU（相对容差 1e-3）", () => {
    expect(Math.abs(outerAu - 0.7233) / 0.7233).toBeLessThanOrEqual(REL_TOL);
  });
});

describe("habitableZoneAu 定义域 luminosityOverSun > 0", () => {
  it("luminosityOverSun = 0 → 抛 RangeError", () => {
    expect(() => habitableZoneAu(0)).toThrow(RangeError);
  });

  it("luminosityOverSun < 0 → 抛 RangeError", () => {
    expect(() => habitableZoneAu(-0.18103)).toThrow(RangeError);
  });
});
