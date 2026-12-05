import { describe, expect, it } from "vitest";
import {
  COGNITION_INITIAL,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_INITIAL_KMS,
  TIME_INITIAL_YEARS,
} from "../../config/balance";
import { settleSlingSide } from "./slingshot";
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

describe("settleSlingSide（SPEC §五 谜题 2）", () => {
  it("选 west（正确）→ 燃料仍是 5.0（被 cap 夹住，不是 6.5），有 fuelSaved 事件", () => {
    const { state, events } = settleSlingSide(makeState(), "west");
    expect(state.fuelKms).toBeCloseTo(5.0, 6);
    expect(events.some((event) => event.type === "fuelSaved")).toBe(true);
  });

  it("选 east（错误）→ 时间 1.7，燃料 5.0 不变，无 fuelSaved 事件", () => {
    const { state, events } = settleSlingSide(makeState(), "east");
    expect(state.timeYears).toBeCloseTo(1.7, 6);
    expect(state.fuelKms).toBeCloseTo(5.0, 6);
    expect(events.some((event) => event.type === "fuelSaved")).toBe(false);
  });

  it("正确侧在燃料低时实际省 1.5", () => {
    const { state } = settleSlingSide(makeState({ fuelKms: 2.0 }), "west");
    expect(state.fuelKms).toBeCloseTo(3.5, 6);
  });

  it("不可变：原 state 不变", () => {
    const original = makeState();
    const snapshot = { ...original };
    settleSlingSide(original, "east");
    expect(original).toEqual(snapshot);
  });
});
