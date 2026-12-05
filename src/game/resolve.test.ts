import { describe, expect, it } from "vitest";
import {
  COGNITION_INITIAL,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_INITIAL_KMS,
  TIME_INITIAL_YEARS,
} from "../config/balance";
import { isThirdOptionUnlocked, resolveEnding } from "./resolve";
import type { GameState } from "./types";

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

describe("resolveEnding 单条判定（SPEC §七 结局判定表）", () => {
  it("燃料 0.1 → 「滞留」", () => {
    expect(resolveEnding(makeState({ fuelKms: 0.1 }))).toBe("stalled");
  });

  it("认知 10 → 「失明」", () => {
    expect(resolveEnding(makeState({ cognition: 10 }))).toBe("blind");
  });

  it("时间 0 → 「迟到」", () => {
    expect(resolveEnding(makeState({ timeYears: 0 }))).toBe("late");
  });

  it("三者都安全 → 「抉择」，不是任何一个结局", () => {
    expect(resolveEnding(makeState())).toBe("choice");
  });
});

describe("resolveEnding 按序号判定（不许并行）", () => {
  it("燃料 0.1 且认知 10 且时间 0 → 必须是「滞留」", () => {
    const state = makeState({ fuelKms: 0.1, cognition: 10, timeYears: 0 });
    expect(resolveEnding(state)).toBe("stalled");
  });

  it("认知 10 且时间 0（燃料安全）→ 必须是「失明」，不是「迟到」", () => {
    const state = makeState({ cognition: 10, timeYears: 0 });
    expect(resolveEnding(state)).toBe("blind");
  });
});

describe("isThirdOptionUnlocked（SPEC §七 4b）", () => {
  it("认知 60、燃料 1.0、依据 3/3 → 「第三种」可选", () => {
    const state = makeState({
      cognition: 60,
      fuelKms: 1.0,
      puzzle4EvidenceCorrectCount: 3,
    });
    expect(resolveEnding(state)).toBe("choice");
    expect(isThirdOptionUnlocked(state)).toBe(true);
  });

  it("依据 2/3 → 未解锁", () => {
    const state = makeState({
      cognition: 60,
      fuelKms: 1.0,
      puzzle4EvidenceCorrectCount: 2,
    });
    expect(isThirdOptionUnlocked(state)).toBe(false);
  });

  it("认知 59、燃料 1.0、依据 3/3 → 未解锁", () => {
    const state = makeState({
      cognition: 59,
      fuelKms: 1.0,
      puzzle4EvidenceCorrectCount: 3,
    });
    expect(isThirdOptionUnlocked(state)).toBe(false);
  });

  it("时间 0、认知 60、燃料 1.0、依据 3/3 → 「迟到」，且未解锁", () => {
    const state = makeState({
      timeYears: 0,
      cognition: 60,
      fuelKms: 1.0,
      puzzle4EvidenceCorrectCount: 3,
    });
    expect(resolveEnding(state)).toBe("late");
    expect(isThirdOptionUnlocked(state)).toBe(false);
  });
});
