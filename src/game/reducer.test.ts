import { describe, expect, it } from "vitest";
import {
  ASTEROID_HIT_FUEL_COST_KMS,
  COGNITION_INITIAL,
  DIVE_TIERS,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_INITIAL_KMS,
  TIME_INITIAL_YEARS,
} from "../config/balance";
import { applyAction } from "./reducer";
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

describe("applyAction chooseDiveTier（谜题 3）", () => {
  it("燃料 1.2、上限 5.0、tierIndex = 1（1.5 档）→ 燃料 2.8、时间 0.8453、认知 90", () => {
    const { state, events } = applyAction(makeState({ fuelKms: 1.2 }), {
      type: "chooseDiveTier",
      tierIndex: 1,
    });
    expect(state.fuelKms).toBeCloseTo(2.8, 6);
    expect(state.timeYears).toBeCloseTo(0.8453, 3);
    expect(state.cognition).toBeCloseTo(90, 6);
    expect(events.some((event) => event.type === "fuelSaved")).toBe(true);
  });

  it("tierIndex 越界 → 抛 RangeError", () => {
    expect(() => applyAction(makeState(), { type: "chooseDiveTier", tierIndex: DIVE_TIERS.length })).toThrow(
      RangeError,
    );
  });

  it("未实现的动作 → 抛错，不静默忽略", () => {
    expect(() => applyAction(makeState(), { type: "chooseFinal", choice: "settle" })).toThrow(
      /not implemented/,
    );
  });
});

describe("applyAction 路由到谜题 1 / 2", () => {
  it("chooseStar star-b → puzzle1Solved 为 true", () => {
    const { state, events } = applyAction(makeState(), { type: "chooseStar", starId: "star-b" });
    expect(state.puzzle1Solved).toBe(true);
    expect(events.some((event) => event.type === "starConfirmed")).toBe(true);
  });

  it("chooseStar star-a → 燃料 4.7", () => {
    const { state } = applyAction(makeState(), { type: "chooseStar", starId: "star-a" });
    expect(state.fuelKms).toBeCloseTo(4.7, 6);
  });

  it("chooseSlingSide east → 时间 1.7", () => {
    const { state } = applyAction(makeState(), { type: "chooseSlingSide", side: "east" });
    expect(state.timeYears).toBeCloseTo(1.7, 6);
  });

  it("chooseSlingSide west → 燃料仍 5.0（上限夹住）", () => {
    const { state } = applyAction(makeState(), { type: "chooseSlingSide", side: "west" });
    expect(state.fuelKms).toBeCloseTo(5.0, 6);
  });
});

describe("applyAction 驾驶舱航行（flightThrust / asteroidHit）", () => {
  it("flightThrust 0.08 → 燃料 4.92，事件记录实际扣油，入参不被修改", () => {
    const before = makeState();
    const result = applyAction(before, { type: "flightThrust", fuelKms: 0.08 });
    expect(result.state.fuelKms).toBeCloseTo(4.92, 6);
    expect(before.fuelKms).toBeCloseTo(5.0, 6);
    const event = result.events.find((item) => item.type === "flightFuelBurned");
    expect(event).toEqual({ type: "flightFuelBurned", fuelKms: 0.08 });
  });

  it("flightThrust 超过余量 → 夹紧到 0，事件只记实际扣掉的量", () => {
    const result = applyAction(makeState({ fuelKms: 0.05 }), {
      type: "flightThrust",
      fuelKms: 0.2,
    });
    expect(result.state.fuelKms).toBe(0);
    expect(result.events).toContainEqual({ type: "flightFuelBurned", fuelKms: 0.05 });
  });

  it("flightThrust 非法值（负数 / NaN / Infinity）→ 抛 RangeError", () => {
    for (const fuelKms of [-0.01, Number.NaN, Number.POSITIVE_INFINITY]) {
      expect(() => applyAction(makeState(), { type: "flightThrust", fuelKms })).toThrow(
        RangeError,
      );
    }
  });

  it("asteroidHit → 扣 0.15 km/s，事件记录实际扣油", () => {
    const result = applyAction(makeState({ fuelKms: 1.0 }), { type: "asteroidHit" });
    expect(result.state.fuelKms).toBeCloseTo(1.0 - ASTEROID_HIT_FUEL_COST_KMS, 6);
    expect(result.events).toContainEqual({
      type: "asteroidDamaged",
      fuelKms: ASTEROID_HIT_FUEL_COST_KMS,
    });
  });

  it("asteroidHit 余量不足 → 夹紧到 0，事件只记实际扣掉的量", () => {
    const result = applyAction(makeState({ fuelKms: 0.1 }), { type: "asteroidHit" });
    expect(result.state.fuelKms).toBe(0);
    expect(result.events).toContainEqual({ type: "asteroidDamaged", fuelKms: 0.1 });
  });
});
