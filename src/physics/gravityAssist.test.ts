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

describe("gravityAssistDeltaVKms 非有限输入", () => {
  it("vInfinityKms = NaN / ±∞ → 抛 RangeError", () => {
    expect(() => gravityAssistDeltaVKms(Number.NaN, 90)).toThrow(RangeError);
    expect(() => gravityAssistDeltaVKms(Number.POSITIVE_INFINITY, 90)).toThrow(RangeError);
    expect(() => gravityAssistDeltaVKms(Number.NEGATIVE_INFINITY, 90)).toThrow(RangeError);
  });

  it("deflectionDeg = NaN / ±∞ → 抛 RangeError", () => {
    expect(() => gravityAssistDeltaVKms(6, Number.NaN)).toThrow(RangeError);
    expect(() => gravityAssistDeltaVKms(6, Number.POSITIVE_INFINITY)).toThrow(RangeError);
    expect(() => gravityAssistDeltaVKms(6, Number.NEGATIVE_INFINITY)).toThrow(RangeError);
  });

  it("零速度 + 零偏转角合法 → 0", () => {
    expect(gravityAssistDeltaVKms(0, 0)).toBe(0);
  });

  it("零速度不能绕过偏转角校验", () => {
    expect(() => gravityAssistDeltaVKms(0, -1)).toThrow(RangeError);
    expect(() => gravityAssistDeltaVKms(0, 181)).toThrow(RangeError);
    expect(() => gravityAssistDeltaVKms(0, Number.NaN)).toThrow(RangeError);
  });

  it("有限输入导致输出溢出 → 抛 RangeError", () => {
    expect(() => gravityAssistDeltaVKms(Number.MAX_VALUE, 180)).toThrow(RangeError);
  });
});

describe("gravityAssistDeltaVKms 中间乘法溢出回归", () => {
  // Number.MAX_VALUE 仅为合成的浮点边界输入，不是任何实际航行速度。
  it("MAX_VALUE + 0° → 0，而不是 NaN", () => {
    expect(gravityAssistDeltaVKms(Number.MAX_VALUE, 0)).toBe(0);
  });

  it("MAX_VALUE + 1° → 有限非负值", () => {
    const deltaV = gravityAssistDeltaVKms(Number.MAX_VALUE, 1);
    expect(Number.isFinite(deltaV)).toBe(true);
    expect(deltaV).toBeGreaterThan(0);
  });

  it("MAX_VALUE + 30° → 有限非负值", () => {
    const deltaV = gravityAssistDeltaVKms(Number.MAX_VALUE, 30);
    expect(Number.isFinite(deltaV)).toBe(true);
    expect(deltaV).toBeGreaterThan(0);
  });

  it("MAX_VALUE + 180° → 最终结果不可表示，仍抛 RangeError", () => {
    expect(() => gravityAssistDeltaVKms(Number.MAX_VALUE, 180)).toThrow(RangeError);
  });

  it("极大有限速度配非法角度 → 先校验角度并拒绝", () => {
    expect(() => gravityAssistDeltaVKms(Number.MAX_VALUE, -1)).toThrow(RangeError);
    expect(() => gravityAssistDeltaVKms(Number.MAX_VALUE, 181)).toThrow(RangeError);
    expect(() => gravityAssistDeltaVKms(Number.MAX_VALUE, Number.NaN)).toThrow(RangeError);
    expect(() => gravityAssistDeltaVKms(Number.MAX_VALUE, Number.POSITIVE_INFINITY)).toThrow(
      RangeError,
    );
  });
});
