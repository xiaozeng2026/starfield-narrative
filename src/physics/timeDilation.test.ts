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
