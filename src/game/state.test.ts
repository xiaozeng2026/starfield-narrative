import { describe, expect, it } from "vitest";
import { createInitialState } from "./state";

describe("createInitialState（数值总表 §四 初值）", () => {
  it("燃料 5.0、时间 2.0、认知 100", () => {
    const state = createInitialState();
    expect(state.fuelKms).toBe(5.0);
    expect(state.fuelCapKms).toBe(5.0);
    expect(state.timeYears).toBe(2.0);
    expect(state.cognition).toBe(100);
  });

  it("谜题 4 依据初始为 0/3", () => {
    expect(createInitialState().puzzle4EvidenceCorrectCount).toBe(0);
  });
});
