import { describe, expect, it } from "vitest";
import { elapsedMonthsFar, timeDilationFactor } from "./timeDilation";

const REL_TOL = 1e-3;
const LOCAL_MONTHS = 8; // 数值总表 §3.2：本地观测 8 个月

// 期望值直接抄数值总表 3.2，一个都不许动
const CASES = [
  { rOverRs: 1.2, monthsFar: 19.5959, yearsFar: 1.633 },
  { rOverRs: 1.5, monthsFar: 13.8564, yearsFar: 1.155 },
  { rOverRs: 2.5, monthsFar: 10.3279, yearsFar: 0.861 },
  { rOverRs: 10, monthsFar: 8.4327, yearsFar: 0.703 },
];

describe("elapsedMonthsFar（数值总表 §3.2 四档）", () => {
  for (const { rOverRs, monthsFar, yearsFar } of CASES) {
    it(`k=${rOverRs} → ${monthsFar} 月 → ${yearsFar} 年（相对容差 1e-3）`, () => {
      const months = elapsedMonthsFar(LOCAL_MONTHS, rOverRs);
      expect(Math.abs(months - monthsFar) / monthsFar).toBeLessThanOrEqual(REL_TOL);
      const years = months / 12;
      expect(Math.abs(years - yearsFar) / yearsFar).toBeLessThanOrEqual(REL_TOL);
    });
  }
});

describe("timeDilationFactor 定义域 rOverRs > 1", () => {
  it("rOverRs = 1.0 → 抛 RangeError", () => {
    expect(() => timeDilationFactor(1.0)).toThrow(RangeError);
  });

  it("rOverRs < 1 → 抛 RangeError", () => {
    expect(() => timeDilationFactor(0.5)).toThrow(RangeError);
  });
});

describe("timeDilationFactor 非有限输入", () => {
  it("NaN → 抛 RangeError", () => {
    expect(() => timeDilationFactor(Number.NaN)).toThrow(RangeError);
  });

  it("正无穷 → 抛 RangeError", () => {
    expect(() => timeDilationFactor(Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("负无穷 → 抛 RangeError", () => {
    expect(() => timeDilationFactor(Number.NEGATIVE_INFINITY)).toThrow(RangeError);
  });

  it("极大但有限的距离比仍返回有限值", () => {
    const factor = timeDilationFactor(Number.MAX_VALUE);
    expect(Number.isFinite(factor)).toBe(true);
    expect(factor).toBeCloseTo(1, 6);
  });
});

describe("elapsedMonthsFar 输入边界", () => {
  it("零时长合法，返回零", () => {
    expect(elapsedMonthsFar(0, 1.2)).toBe(0);
  });

  it("负时长 → 抛 RangeError", () => {
    expect(() => elapsedMonthsFar(-1, 1.5)).toThrow(RangeError);
  });

  it("NaN 时长 → 抛 RangeError", () => {
    expect(() => elapsedMonthsFar(Number.NaN, 1.5)).toThrow(RangeError);
  });

  it("正无穷时长 → 抛 RangeError", () => {
    expect(() => elapsedMonthsFar(Number.POSITIVE_INFINITY, 1.5)).toThrow(RangeError);
  });

  it("负无穷时长 → 抛 RangeError", () => {
    expect(() => elapsedMonthsFar(Number.NEGATIVE_INFINITY, 1.5)).toThrow(RangeError);
  });

  it("零时长配非法距离：不能绕过距离校验", () => {
    expect(() => elapsedMonthsFar(0, 1.0)).toThrow(RangeError);
    expect(() => elapsedMonthsFar(0, Number.NaN)).toThrow(RangeError);
    expect(() => elapsedMonthsFar(0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("有限时长与有限距离导致结果溢出 → 抛 RangeError", () => {
    expect(() => elapsedMonthsFar(Number.MAX_VALUE, 1.2)).toThrow(RangeError);
  });
});
