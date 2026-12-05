import { describe, expect, it } from "vitest";
import { spectralClassOf } from "./spectralClass";

describe("spectralClassOf（FC-01 光谱型对照表）", () => {
  const CASES = [
    { temperatureK: 3200, expected: "M" },
    { temperatureK: 5800, expected: "G" },
    { temperatureK: 12000, expected: "B" },
    { temperatureK: 2400, expected: "M" },
    { temperatureK: 2399, expected: "M" },
    { temperatureK: 3700, expected: "K" },
    { temperatureK: 5199, expected: "K" },
    { temperatureK: 5200, expected: "G" },
    { temperatureK: 6000, expected: "F" },
    { temperatureK: 7500, expected: "A" },
    { temperatureK: 9999, expected: "A" },
    { temperatureK: 10000, expected: "B" },
    { temperatureK: 30000, expected: "B" },
    { temperatureK: 30001, expected: "O" },
  ] as const;

  for (const { temperatureK, expected } of CASES) {
    it(`${temperatureK} K → ${expected}`, () => {
      expect(spectralClassOf(temperatureK)).toBe(expected);
    });
  }

  it("temperatureK = 0 或负数 → 抛 RangeError", () => {
    expect(() => spectralClassOf(0)).toThrow(RangeError);
    expect(() => spectralClassOf(-100)).toThrow(RangeError);
  });
});
