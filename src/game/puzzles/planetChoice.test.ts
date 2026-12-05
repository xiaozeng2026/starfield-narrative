import { describe, expect, it } from "vitest";
import {
  COGNITION_INITIAL,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_INITIAL_KMS,
  TIME_INITIAL_YEARS,
} from "../../config/balance";
import { settlePlanetChoice } from "./planetChoice";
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

const ALL_EVIDENCE = ["radius", "hz", "biosig"];

describe("settlePlanetChoice（SPEC §五 谜题 4）", () => {
  it("planet-c 三条件全中 + 三条依据 → 记 3 分", () => {
    const { state, events } = settlePlanetChoice(makeState(), "planet-c", ALL_EVIDENCE);
    expect(state.puzzle4EvidenceCorrectCount).toBe(3);
    expect(events).toEqual([
      { type: "planetChosen", planetId: "planet-c", evidenceCorrectCount: 3 },
    ]);
  });

  it("planet-a 错在化学（无 O₂/CH₄）+ 三条依据 → 只记 2 分", () => {
    const { state } = settlePlanetChoice(makeState(), "planet-a", ALL_EVIDENCE);
    expect(state.puzzle4EvidenceCorrectCount).toBe(2);
  });

  it("planet-b 三条全错 → 记 0 分", () => {
    const { state } = settlePlanetChoice(makeState(), "planet-b", ALL_EVIDENCE);
    expect(state.puzzle4EvidenceCorrectCount).toBe(0);
  });

  it("planet-c 只勾两条 → 记 2 分", () => {
    const { state } = settlePlanetChoice(makeState(), "planet-c", ["radius", "hz"]);
    expect(state.puzzle4EvidenceCorrectCount).toBe(2);
  });

  it("重复依据去重：radius ×2 → 记 1 分", () => {
    const { state } = settlePlanetChoice(makeState(), "planet-c", ["radius", "radius"]);
    expect(state.puzzle4EvidenceCorrectCount).toBe(1);
  });

  it("未知 planetId → 抛 RangeError", () => {
    expect(() => settlePlanetChoice(makeState(), "planet-x", ALL_EVIDENCE)).toThrow(RangeError);
  });

  it("不改资源：燃料 / 时间 / 认知不变", () => {
    const before = makeState({ fuelKms: 2.3, timeYears: 0.8453, cognition: 90 });
    const { state } = settlePlanetChoice(before, "planet-c", ALL_EVIDENCE);
    expect(state.fuelKms).toBe(2.3);
    expect(state.timeYears).toBe(0.8453);
    expect(state.cognition).toBe(90);
  });

  it("不可变：原 state 不变", () => {
    const original = makeState();
    const snapshot = { ...original };
    settlePlanetChoice(original, "planet-c", ALL_EVIDENCE);
    expect(original).toEqual(snapshot);
  });
});
