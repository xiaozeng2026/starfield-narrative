import { describe, expect, it } from "vitest";
import {
  ASTEROID_HIT_FUEL_COST_KMS,
  COGNITION_INITIAL,
  DIVE_TIERS,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_INITIAL_KMS,
  PUZZLE4_EVIDENCE_TOTAL,
  TIME_INITIAL_YEARS,
} from "../config/balance";
import { applyAction } from "./reducer";
import type { FinalChoice, GameState } from "./types";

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
    expect(() => applyAction(makeState(), { type: "advanceTime", years: 1 })).toThrow(
      /not implemented/,
    );
  });
});

function choiceReadyState(overrides: Partial<GameState> = {}): GameState {
  return makeState({
    fuelKms: 2.0,
    cognition: 80,
    puzzle4EvidenceCorrectCount: PUZZLE4_EVIDENCE_TOTAL,
    ...overrides,
  });
}

describe("applyAction chooseFinal（最终抉择）", () => {
  it("settle 准确写入状态并产生对应事件", () => {
    const before = choiceReadyState();
    const { state, events } = applyAction(before, { type: "chooseFinal", choice: "settle" });

    expect(state.finalChoiceOption).toBe("settle");
    expect(events).toContainEqual({ type: "finalChoiceMade", option: "settle" });
    expect(before.finalChoiceOption).toBeNull();
  });

  it("solo 准确写入状态并产生对应事件", () => {
    const { state, events } = applyAction(choiceReadyState(), {
      type: "chooseFinal",
      choice: "solo",
    });

    expect(state.finalChoiceOption).toBe("solo");
    expect(events).toContainEqual({ type: "finalChoiceMade", option: "solo" });
  });

  it("third 满足全部解锁条件时允许", () => {
    const { state, events } = applyAction(choiceReadyState(), {
      type: "chooseFinal",
      choice: "third",
    });

    expect(state.finalChoiceOption).toBe("third");
    expect(events).toContainEqual({ type: "finalChoiceMade", option: "third" });
  });

  it("third 燃料不足 → 以解锁条件拒绝", () => {
    expect(() =>
      applyAction(choiceReadyState({ fuelKms: 0.5 }), { type: "chooseFinal", choice: "third" }),
    ).toThrow(/third option is locked/);
  });

  it("third 认知不足 → 以解锁条件拒绝", () => {
    expect(() =>
      applyAction(choiceReadyState({ cognition: 30 }), { type: "chooseFinal", choice: "third" }),
    ).toThrow(/third option is locked/);
  });

  it("third 证据不足 → 以解锁条件拒绝", () => {
    expect(() =>
      applyAction(choiceReadyState({ puzzle4EvidenceCorrectCount: 2 }), {
        type: "chooseFinal",
        choice: "third",
      }),
    ).toThrow(/third option is locked/);
  });

  it("三种硬失败状态下均拒绝最终选择", () => {
    const hardFailures: GameState[] = [
      choiceReadyState({ fuelKms: 0.1 }),
      choiceReadyState({ cognition: 10 }),
      choiceReadyState({ timeYears: 0 }),
    ];
    for (const state of hardFailures) {
      expect(() => applyAction(state, { type: "chooseFinal", choice: "settle" })).toThrow(
        /hard failure/,
      );
      expect(() => applyAction(state, { type: "chooseFinal", choice: "third" })).toThrow(
        /hard failure/,
      );
    }
  });

  it("已作出最终选择后，重复提交不得改写选择", () => {
    const before = choiceReadyState({ finalChoiceOption: "settle" });
    const snapshot = { ...before };

    expect(() => applyAction(before, { type: "chooseFinal", choice: "solo" })).toThrow(
      /already made/,
    );
    expect(before).toEqual(snapshot);
    expect(before.finalChoiceOption).toBe("settle");
  });

  it("非法选择值 → 抛 RangeError，状态不变", () => {
    const before = choiceReadyState();
    const snapshot = { ...before };
    const invalid = "send" as unknown as FinalChoice;

    expect(() => applyAction(before, { type: "chooseFinal", choice: invalid })).toThrow(RangeError);
    expect(before).toEqual(snapshot);
  });

  it("成功与拒绝都不修改输入对象", () => {
    const successInput = choiceReadyState();
    const successSnapshot = { ...successInput };
    applyAction(successInput, { type: "chooseFinal", choice: "settle" });
    expect(successInput).toEqual(successSnapshot);

    const rejectInput = choiceReadyState({ fuelKms: 0.5 });
    const rejectSnapshot = { ...rejectInput };
    expect(() =>
      applyAction(rejectInput, { type: "chooseFinal", choice: "third" }),
    ).toThrow(Error);
    expect(rejectInput).toEqual(rejectSnapshot);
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
