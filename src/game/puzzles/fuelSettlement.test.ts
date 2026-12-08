import { describe, expect, it } from "vitest";
import {
  COGNITION_INITIAL,
  DIVE_TIERS,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_INITIAL_KMS,
  TIME_INITIAL_YEARS,
} from "../../config/balance";
import { applyAction } from "../reducer";
import type { GameEvent, GameState } from "../types";
import { settleDiveTier } from "./dive";
import { settleSlingSide } from "./slingshot";

/**
 * R1 回归检查：结算事件必须能解释「结算后燃料 − 结算前燃料」。
 *
 * fuelSaved 继续表示档位 / 规则标称收益；fuelSettlement 记录上限截断后的
 * 实际到账、实际惩罚与净变化。以下用例在修复前应因缺少 fuelSettlement 而失败。
 */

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

function settlementOf(events: readonly GameEvent[]) {
  const event = events.find(
    (item): item is Extract<GameEvent, { type: "fuelSettlement" }> =>
      item.type === "fuelSettlement",
  );
  if (event === undefined) {
    throw new Error("missing fuelSettlement event");
  }
  return event;
}

function fuelSavedOf(events: readonly GameEvent[]) {
  const event = events.find(
    (item): item is Extract<GameEvent, { type: "fuelSaved" }> => item.type === "fuelSaved",
  );
  return event;
}

describe("下潜燃料结算的实际口径", () => {
  it("未触及上限：标称、实际到账、净变化一致", () => {
    const before = 1.2;
    const { state, events } = settleDiveTier(makeState({ fuelKms: before }), tierByIndex(1));
    const settlement = settlementOf(events);

    expect(settlement.nominalKms).toBeCloseTo(1.6, 9);
    expect(settlement.creditedKms).toBeCloseTo(1.6, 9);
    expect(settlement.penaltyKms).toBeCloseTo(0, 9);
    expect(settlement.netKms).toBeCloseTo(1.6, 9);
    expect(state.fuelKms - before).toBeCloseTo(settlement.netKms, 9);
    expect(fuelSavedOf(events)?.fuelKms).toBeCloseTo(1.6, 9);
  });

  it("部分到账：标称 2.4，实际只到账 0.1", () => {
    const before = 4.9;
    const { state, events } = settleDiveTier(makeState({ fuelKms: before }), tierByIndex(0));
    const settlement = settlementOf(events);

    expect(settlement.nominalKms).toBeCloseTo(2.4, 9);
    expect(settlement.creditedKms).toBeCloseTo(0.1, 9);
    expect(settlement.penaltyKms).toBeCloseTo(0, 9);
    expect(settlement.netKms).toBeCloseTo(0.1, 9);
    expect(state.fuelKms).toBeCloseTo(5.0, 9);
    expect(state.fuelKms - before).toBeCloseTo(settlement.netKms, 9);
  });

  it("满油零到账：credited 与 net 均为 0", () => {
    const before = 5.0;
    const { state, events } = settleDiveTier(makeState({ fuelKms: before }), tierByIndex(0));
    const settlement = settlementOf(events);

    expect(settlement.nominalKms).toBeCloseTo(2.4, 9);
    expect(settlement.creditedKms).toBeCloseTo(0, 9);
    expect(settlement.penaltyKms).toBeCloseTo(0, 9);
    expect(settlement.netKms).toBeCloseTo(0, 9);
    expect(state.fuelKms).toBeCloseTo(5.0, 9);
    expect(fuelSavedOf(events)?.fuelKms).toBeCloseTo(2.4, 9);
  });

  it("到账后触发认知惩罚：分别记录到账、扣减与净变化", () => {
    const before = 4.0;
    const { state, events } = settleDiveTier(
      makeState({ fuelKms: before, cognition: 50 }),
      tierByIndex(0),
    );
    const settlement = settlementOf(events);

    expect(settlement.creditedKms).toBeCloseTo(1.0, 9);
    expect(settlement.penaltyKms).toBeCloseTo(0.2, 9);
    expect(settlement.netKms).toBeCloseTo(0.8, 9);
    expect(state.fuelKms).toBeCloseTo(4.8, 9);
    expect(state.fuelKms - before).toBeCloseTo(
      settlement.creditedKms - settlement.penaltyKms,
      9,
    );
  });

  it("惩罚被燃料下限截断：实际扣减不是标称 0.2", () => {
    // 函数级合成输入：fuelCapKms = 0.1 仅用于验证“惩罚被燃料下限截断”分支，
    // 不属于当前合法存档（上限只能是 5.0 / 7.0）或可达剧情状态；保留断言以覆盖该边界。
    const before = 0;
    const { state, events } = settleDiveTier(
      makeState({ fuelKms: before, fuelCapKms: 0.1, cognition: 50 }),
      tierByIndex(0),
    );
    const settlement = settlementOf(events);

    expect(settlement.creditedKms).toBeCloseTo(0.1, 9);
    expect(settlement.penaltyKms).toBeCloseTo(0.1, 9);
    expect(settlement.netKms).toBeCloseTo(0, 9);
    expect(state.fuelKms).toBeCloseTo(0, 9);
    expect(state.fuelKms - before).toBeCloseTo(
      settlement.creditedKms - settlement.penaltyKms,
      9,
    );
  });
});

describe("弹弓燃料结算的实际口径", () => {
  it("正确但满油零到账：仍保留 fuelSaved 供界面判方向", () => {
    const before = 5.0;
    const { state, events } = settleSlingSide(makeState({ fuelKms: before }), "west");
    const settlement = settlementOf(events);

    expect(fuelSavedOf(events)).toBeDefined();
    expect(settlement.nominalKms).toBeCloseTo(1.5, 9);
    expect(settlement.creditedKms).toBeCloseTo(0, 9);
    expect(settlement.penaltyKms).toBeCloseTo(0, 9);
    expect(settlement.netKms).toBeCloseTo(0, 9);
    expect(state.fuelKms).toBeCloseTo(5.0, 9);
  });

  it("正确且未满油：实际到账 1.5", () => {
    const before = 2.0;
    const { state, events } = settleSlingSide(makeState({ fuelKms: before }), "west");
    const settlement = settlementOf(events);

    expect(settlement.creditedKms).toBeCloseTo(1.5, 9);
    expect(settlement.netKms).toBeCloseTo(1.5, 9);
    expect(state.fuelKms - before).toBeCloseTo(settlement.netKms, 9);
  });

  it("方向错误：不产生正向到账，燃料不变", () => {
    const before = 2.0;
    const { state, events } = settleSlingSide(makeState({ fuelKms: before }), "east");

    const settlement = events.find(
      (item): item is Extract<GameEvent, { type: "fuelSettlement" }> =>
        item.type === "fuelSettlement",
    );
    expect(settlement).toBeUndefined();
    expect(fuelSavedOf(events)).toBeUndefined();
    expect(state.fuelKms).toBeCloseTo(before, 9);
  });
});

describe("R1 复现实例（同输入对照）", () => {
  it("结算前 2.62、上限 5、1.2 r_s 档：fuelSaved=2.4，实际到账=2.38", () => {
    // 流程：5.0 − 2.0（逃逸）− 0.08（推进）− 1.8（接近）+ 1.5（正确弹弓）= 2.62
    let state = makeState();
    state = applyAction(state, { type: "burn", phase: "escape" }).state;
    state = applyAction(state, { type: "chooseStar", starId: "star-b" }).state;
    state = applyAction(state, { type: "flightThrust", fuelKms: 0.08 }).state;
    state = applyAction(state, { type: "burn", phase: "approachWell" }).state;
    state = applyAction(state, { type: "chooseSlingSide", side: "west" }).state;
    expect(state.fuelKms).toBeCloseTo(2.62, 9);

    const result = applyAction(state, { type: "chooseDiveTier", tierIndex: 0 });
    const settlement = settlementOf(result.events);

    // 旧界面取 fuelSaved 显示 2.4；新界面取 creditedKms 显示 2.38。
    expect(fuelSavedOf(result.events)?.fuelKms).toBeCloseTo(2.4, 9);
    expect(settlement.nominalKms).toBeCloseTo(2.4, 9);
    expect(settlement.creditedKms).toBeCloseTo(2.38, 9);
    expect(settlement.penaltyKms).toBeCloseTo(0, 9);
    expect(settlement.netKms).toBeCloseTo(2.38, 9);
    expect(result.state.fuelKms).toBeCloseTo(5.0, 9);
    expect(result.state.fuelKms - state.fuelKms).toBeCloseTo(2.38, 9);
  });
});

describe("结算事件与不可变性", () => {
  it("下潜与弹弓的 fuelSettlement 都能解释最终燃料变化", () => {
    const diveBefore = 4.0;
    const dive = settleDiveTier(
      makeState({ fuelKms: diveBefore, cognition: 50 }),
      tierByIndex(0),
    );
    const diveSettlement = settlementOf(dive.events);
    expect(dive.state.fuelKms - diveBefore).toBeCloseTo(diveSettlement.netKms, 9);

    const slingBefore = 3.7;
    const sling = settleSlingSide(makeState({ fuelKms: slingBefore }), "west");
    const slingSettlement = settlementOf(sling.events);
    expect(sling.state.fuelKms - slingBefore).toBeCloseTo(slingSettlement.netKms, 9);
  });

  it("结算不修改输入 state", () => {
    const diveState = makeState({ fuelKms: 4.0, cognition: 50 });
    const diveSnapshot = { ...diveState };
    settleDiveTier(diveState, tierByIndex(0));
    expect(diveState).toEqual(diveSnapshot);

    const slingState = makeState({ fuelKms: 4.9 });
    const slingSnapshot = { ...slingState };
    settleSlingSide(slingState, "west");
    expect(slingState).toEqual(slingSnapshot);
  });
});
