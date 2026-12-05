import { describe, expect, it } from "vitest";
import { wienPeakM } from "./wien";

const REL_TOL = 1e-3;

// 期望值直接抄数值总表 3.3，不许改
const CASES = [
  { temperatureK: 5772, peakM: 5.02e-7 },
  { temperatureK: 4500, peakM: 6.44e-7 },
  { temperatureK: 3000, peakM: 9.659e-7 },
];

describe("wienPeakM（数值总表 §3.3）", () => {
  for (const { temperatureK, peakM } of CASES) {
    it(`T=${temperatureK} K → ${peakM} m（相对容差 1e-3）`, () => {
      const actualM = wienPeakM(temperatureK);
      expect(Math.abs(actualM - peakM) / peakM).toBeLessThanOrEqual(REL_TOL);
    });
  }
});

describe("wienPeakM 定义域 temperatureK > 0", () => {
  it("temperatureK = 0 → 抛 RangeError", () => {
    expect(() => wienPeakM(0)).toThrow(RangeError);
  });

  it("temperatureK < 0 → 抛 RangeError", () => {
    expect(() => wienPeakM(-100)).toThrow(RangeError);
  });
});
