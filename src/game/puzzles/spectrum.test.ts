import { describe, expect, it } from "vitest";
import {
  COGNITION_INITIAL,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_INITIAL_KMS,
  TIME_INITIAL_YEARS,
} from "../../config/balance";
import { settleStarChoice } from "./spectrum";
import type { GameState } from "../types";

function makeState(overrides: Partial<GameState> = {}): GameState {
  return {
    fuelKms: FUEL_INITIAL_KMS,
    fuelCapKms: FUEL_CAP_BEFORE_RESUPPLY_KMS,
    timeYears: TIME_INITIAL_YEARS,
    cognition: COGNITION_INITIAL,
    puzzle4EvidenceCorrectCount: 0,
    puzzle1Solved: false,
    finalChoiceOption: null,
    ...overrides,
  };
}

describe("settleStarChoice（SPEC §五 谜题 1）", () => {
  it("选 star-b（5800 K，G 型）→ puzzle1Solved 为 true，燃料 5.0 不变", () => {
    const { state } = settleStarChoice(makeState(), "star-b");
    expect(state.puzzle1Solved).toBe(true);
    expect(state.fuelKms).toBeCloseTo(5.0, 6);
  });

  it("选 star-a（3200 K，M 型）→ 燃料 4.7，puzzle1Solved 仍为 false", () => {
    const { state } = settleStarChoice(makeState(), "star-a");
    expect(state.fuelKms).toBeCloseTo(4.7, 6);
    expect(state.puzzle1Solved).toBe(false);
  });

  it("连选 star-a 两次 → 燃料 4.4", () => {
    const first = settleStarChoice(makeState(), "star-a").state;
    const second = settleStarChoice(first, "star-a").state;
    expect(second.fuelKms).toBeCloseTo(4.4, 6);
    expect(second.puzzle1Solved).toBe(false);
  });

  it("未知 starId → 抛 RangeError", () => {
    expect(() => settleStarChoice(makeState(), "star-x")).toThrow(RangeError);
  });

  it("不可变：原 state 不变", () => {
    const original = makeState();
    const snapshot = { ...original };
    settleStarChoice(original, "star-b");
    expect(original).toEqual(snapshot);
  });
});
