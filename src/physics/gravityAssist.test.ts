import { describe, expect, it } from "vitest";
import { gravityAssistDeltaVKms } from "./gravityAssist";

const REL_TOL = 1e-3;

// 期望值直接抄数值总表 3.5，不许改
const CASES = [
  { vInfinityKms: 6, deflectionDeg: 180, deltaVKms: 12.0 },
  { vInfinityKms: 6, deflectionDeg: 120, deltaVKms: 10.392 },
  { vInfinityKms: 4, deflectionDeg: 180, deltaVKms: 8.0 },
];

describe("gravityAssistDeltaVKms（数值总表 §3.5）", () => {
  for (const { vInfinityKms, deflectionDeg, deltaVKms } of CASES) {
    it(`(v∞=${vInfinityKms}, δ=${deflectionDeg}°) → ${deltaVKms} km/s（相对容差 1e-3）`, () => {
      const actual = gravityAssistDeltaVKms(vInfinityKms, deflectionDeg);
      expect(Math.abs(actual - deltaVKms) / deltaVKms).toBeLessThanOrEqual(REL_TOL);
    });
  }

  it("(6, 0°) → 0 km/s（期望值为零，用绝对检验避免相对误差除零）", () => {
    expect(gravityAssistDeltaVKms(6, 0)).toBeCloseTo(0, 12);
  });
});

describe("gravityAssistDeltaVKms 参数校验", () => {
  it("vInfinityKms < 0 → 抛 RangeError", () => {
    expect(() => gravityAssistDeltaVKms(-1, 90)).toThrow(RangeError);
  });

  it("vInfinityKms = 0 合法（约束为 >= 0）→ 0", () => {
    expect(gravityAssistDeltaVKms(0, 180)).toBe(0);
  });

  it("deflectionDeg < 0 → 抛 RangeError", () => {
    expect(() => gravityAssistDeltaVKms(6, -1)).toThrow(RangeError);
  });

  it("deflectionDeg > 180 → 抛 RangeError", () => {
    expect(() => gravityAssistDeltaVKms(6, 181)).toThrow(RangeError);
  });
});
