import { describe, expect, it } from "vitest";
import { OBSERVATION_LOCAL_MONTHS } from "../src/config/balance";
import { elapsedMonthsFar } from "../src/physics/timeDilation";
import { ACT2_LINES } from "./act2";
import { fillTemplate } from "./fill";
import type { NarrativeLine } from "./schema";

function lineOf(id: string, depth: 1 | 2 | 3): NarrativeLine {
  const line = ACT2_LINES.find((candidate) => candidate.id === id && candidate.depth === depth);
  if (line === undefined) throw new RangeError(`missing narrative line ${id} depth ${depth}`);
  return line;
}

describe("fillTemplate", () => {
  it("替换全部占位，不残留花括号", () => {
    const text = fillTemplate(lineOf("b2-05-settlement", 3), {
      unreadCount: 12,
      fleetMonths: 19.5959,
    });
    expect(text).toBe("未读 12 条。时间戳跨度 19.5959 个月。");
    expect(text).not.toContain("{");
  });

  it("缺值抛 RangeError", () => {
    expect(() => fillTemplate(lineOf("b2-05-settlement", 3), { unreadCount: 12 })).toThrow(
      RangeError,
    );
  });

  it("三档各自现算月数，输出互不相同且含各自月数", () => {
    const outputs = [1.2, 1.5, 10].map((rOverRs) => {
      const fleetMonths = elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, rOverRs);
      const text = fillTemplate(lineOf("b2-03-observation", 3), { rOverRs, fleetMonths });
      expect(text).toContain(String(rOverRs));
      expect(text).toContain(String(fleetMonths));
      expect(text).not.toContain("{");
      return text;
    });

    expect(new Set(outputs).size).toBe(3);
  });
});
