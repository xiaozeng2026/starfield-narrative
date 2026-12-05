import { describe, expect, it } from "vitest";
import {
  COGNITION_INITIAL,
  DIVE_TIERS,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_INITIAL_KMS,
  TIME_INITIAL_YEARS,
} from "../../config/balance";
import { settleDiveTier } from "./dive";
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

function tierByIndex(index: number) {
  const tier = DIVE_TIERS[index];
  if (tier === undefined) {
    throw new Error(`missing DIVE_TIERS[${index}]`);
  }
  return tier;
}

describe("settleDiveTier 结算（第二幕上限 5.0）", () => {
  it("燃料 4.9、上限 5.0 + 1.2 档 → 燃料 5.0（夹住，不是 7.3）", () => {
    const { state } = settleDiveTier(makeState({ fuelKms: 4.9 }), tierByIndex(0));
    expect(state.fuelKms).toBeCloseTo(5.0, 6);
    expect(state.timeYears).toBeCloseTo(0.367, 3);
    expect(state.cognition).toBeCloseTo(82, 6);
  });

  it("燃料 1.2、上限 5.0 + 1.5 档 → 燃料 2.8、时间 0.8453、认知 90", () => {
    const { state } = settleDiveTier(makeState({ fuelKms: 1.2 }), tierByIndex(1));
    expect(state.fuelKms).toBeCloseTo(2.8, 6);
    expect(state.timeYears).toBeCloseTo(0.8453, 3);
    expect(state.cognition).toBeCloseTo(90, 6);
  });

  it("燃料 3.0、上限 5.0 + 10 档 → 燃料 3.2、时间 1.2973、认知 98", () => {
    const { state } = settleDiveTier(makeState({ fuelKms: 3.0 }), tierByIndex(3));
    expect(state.fuelKms).toBeCloseTo(3.2, 6);
    expect(state.timeYears).toBeCloseTo(1.2973, 3);
    expect(state.cognition).toBeCloseTo(98, 6);
  });

  it("认知 45、燃料 5.0、上限 5.0 + 1.5 档 → 认知 35，触发惩罚，燃料 4.8", () => {
    const { state, events } = settleDiveTier(
      makeState({ cognition: 45, fuelKms: 5.0 }),
      tierByIndex(1),
    );
    expect(state.cognition).toBeCloseTo(35, 6);
    expect(state.fuelKms).toBeCloseTo(4.8, 6);
    expect(events.some((event) => event.type === "cognitionPenalty")).toBe(true);
  });
});

describe("settleDiveTier 事件（供界面直接取用）", () => {
  it("给出省燃料、耗时间、认知变化、Δ年四项", () => {
    const { events } = settleDiveTier(makeState(), tierByIndex(1));

    const fuelSaved = events.find((event) => event.type === "fuelSaved");
    const timeCost = events.find((event) => event.type === "timeCost");
    const cognitionChanged = events.find((event) => event.type === "cognitionChanged");
    const fleetElapsed = events.find((event) => event.type === "fleetElapsedYears");

    expect(fuelSaved).toEqual({ type: "fuelSaved", fuelKms: 1.6 });
    expect(timeCost?.type === "timeCost" ? timeCost.years : 0).toBeCloseTo(1.1547, 3);
    expect(cognitionChanged).toEqual({ type: "cognitionChanged", delta: -10 });
    expect(fleetElapsed?.type === "fleetElapsedYears" ? fleetElapsed.years : 0).toBeCloseTo(
      1.1547,
      3,
    );
  });
});

describe("settleDiveTier 不可变", () => {
  it("调用后原 state 各字段不变", () => {
    const original = makeState({ cognition: 45 });
    const snapshot = { ...original };

    settleDiveTier(original, tierByIndex(0));

    expect(original).toEqual(snapshot);
  });
});
