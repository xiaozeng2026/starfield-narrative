import { describe, expect, it } from "vitest";
import { ASTEROID_HIT_FUEL_COST_KMS } from "../config/balance";
import { applyAction } from "./reducer";
import { isThirdOptionUnlocked, resolveEnding } from "./resolve";
import { createInitialState } from "./state";
import type { Action, GameState } from "./types";

describe("全流程（从初值到结局判定）", () => {
  it("按序执行 11 步，燃料钉点与终值正确，第三种解锁", () => {
    let state: GameState = createInitialState();
    const act = (action: Action): void => {
      state = applyAction(state, action).state;
    };

    // 1
    act({ type: "burn", phase: "escape" });
    expect(state.fuelKms).toBeCloseTo(3.0, 6);

    // 2
    act({ type: "chooseStar", starId: "star-b" });
    expect(state.fuelKms).toBeCloseTo(3.0, 6);
    expect(state.puzzle1Solved).toBe(true);

    // 3
    act({ type: "burn", phase: "approachWell" });
    expect(state.fuelKms).toBeCloseTo(1.2, 6);

    // 4
    act({ type: "chooseSlingSide", side: "west" });
    expect(state.fuelKms).toBeCloseTo(2.7, 6);

    // 5
    act({ type: "chooseDiveTier", tierIndex: 1 });
    expect(state.fuelKms).toBeCloseTo(4.3, 6);
    expect(state.timeYears).toBeCloseTo(0.8453, 3);
    expect(state.cognition).toBeCloseTo(90, 6);

    // 6
    act({ type: "resupply" });
    expect(state.fuelKms).toBeCloseTo(6.3, 6);
    expect(state.fuelCapKms).toBe(7.0);

    // 7
    act({ type: "burn", phase: "departWell" });
    expect(state.fuelKms).toBeCloseTo(2.3, 6);

    // 8
    act({ type: "burn", phase: "correction" });
    expect(state.fuelKms).toBeCloseTo(2.1, 6);
    act({ type: "burn", phase: "correction" });
    expect(state.fuelKms).toBeCloseTo(1.9, 6);
    act({ type: "burn", phase: "correction" });
    expect(state.fuelKms).toBeCloseTo(1.7, 6);

    // 9
    act({ type: "choosePlanet", planetId: "planet-c", evidenceIds: ["radius", "hz", "biosig"] });
    expect(state.fuelKms).toBeCloseTo(1.7, 6);
    expect(state.puzzle4EvidenceCorrectCount).toBe(3);

    // 10
    expect(resolveEnding(state)).toBe("choice");
    expect(isThirdOptionUnlocked(state)).toBe(true);

    // 11
    act({ type: "finalChoice", option: "keep" });
    expect(state.finalChoiceOption).toBe("keep");

    // 终值（无飞行基准）
    expect(state.fuelKms).toBeCloseTo(1.7, 6);
    expect(state.timeYears).toBeCloseTo(0.8453, 3);
    expect(state.cognition).toBeCloseTo(90, 6);
  });

  it("两段基础巡航（0.08 × 2）后 1.5 档终值 1.54，擦碰再扣 0.15", () => {
    let state: GameState = createInitialState();
    const act = (action: Action): void => {
      state = applyAction(state, action).state;
    };

    act({ type: "burn", phase: "escape" });
    act({ type: "chooseStar", starId: "star-b" });
    act({ type: "flightThrust", fuelKms: 0.08 });
    expect(state.fuelKms).toBeCloseTo(2.92, 6);

    act({ type: "burn", phase: "approachWell" });
    expect(state.fuelKms).toBeCloseTo(1.12, 6);

    act({ type: "chooseSlingSide", side: "west" });
    expect(state.fuelKms).toBeCloseTo(2.62, 6);

    act({ type: "chooseDiveTier", tierIndex: 1 });
    expect(state.fuelKms).toBeCloseTo(4.22, 6);

    act({ type: "resupply" });
    expect(state.fuelKms).toBeCloseTo(6.22, 6);

    act({ type: "burn", phase: "departWell" });
    act({ type: "burn", phase: "correction" });
    act({ type: "burn", phase: "correction" });
    act({ type: "burn", phase: "correction" });
    expect(state.fuelKms).toBeCloseTo(1.62, 6);

    act({ type: "flightThrust", fuelKms: 0.08 });
    expect(state.fuelKms).toBeCloseTo(1.54, 6);
    expect(resolveEnding(state)).toBe("choice");

    act({ type: "choosePlanet", planetId: "planet-c", evidenceIds: ["radius", "hz", "biosig"] });
    expect(state.puzzle4EvidenceCorrectCount).toBe(3);
    expect(isThirdOptionUnlocked(state)).toBe(true);

    act({ type: "asteroidHit" });
    expect(state.fuelKms).toBeCloseTo(1.54 - ASTEROID_HIT_FUEL_COST_KMS, 6);
    expect(resolveEnding(state)).toBe("choice");
    expect(isThirdOptionUnlocked(state)).toBe(true);
  });

  it("10 档在第二段途中跌破 0.2，触发 stalled", () => {
    let state: GameState = createInitialState();
    const act = (action: Action): void => {
      state = applyAction(state, action).state;
    };

    act({ type: "burn", phase: "escape" });
    act({ type: "chooseStar", starId: "star-b" });
    act({ type: "flightThrust", fuelKms: 0.08 });
    act({ type: "burn", phase: "approachWell" });
    act({ type: "chooseSlingSide", side: "west" });
    act({ type: "chooseDiveTier", tierIndex: 3 });
    expect(state.fuelKms).toBeCloseTo(2.82, 6);

    act({ type: "resupply" });
    act({ type: "burn", phase: "departWell" });
    act({ type: "burn", phase: "correction" });
    act({ type: "burn", phase: "correction" });
    act({ type: "burn", phase: "correction" });
    expect(state.fuelKms).toBeCloseTo(0.22, 6);
    expect(resolveEnding(state)).toBe("choice");

    act({ type: "flightThrust", fuelKms: 0.08 });
    expect(state.fuelKms).toBeCloseTo(0.14, 6);
    expect(resolveEnding(state)).toBe("stalled");
  });
});
