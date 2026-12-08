import {
  SLING_CORRECT_SIDE,
  SLING_FUEL_SAVED_KMS,
  SLING_MISS_TIME_COST_YEARS,
} from "../../config/balance";
import type { GameEvent, GameState } from "../types";

/** 掠过侧：东侧（公转前方）或西侧（公转后方） */
export type SlingSide = "east" | "west";

/**
 * 谜题 2 弹弓掠侧结算（SPEC §五 谜题 2）。
 * 对（西侧）→ 燃料 +1.5，受 state.fuelCapKms 限制；
 * 错（东侧）→ 时间 −0.3（下限 0），不省燃料。
 * 纯函数：不修改入参。
 */
export function settleSlingSide(
  state: GameState,
  side: SlingSide,
): { state: GameState; events: GameEvent[] } {
  if (side === SLING_CORRECT_SIDE) {
    const fuelBeforeKms = state.fuelKms;
    const fuelAfterKms = Math.min(
      fuelBeforeKms + SLING_FUEL_SAVED_KMS,
      state.fuelCapKms,
    );
    const creditedKms = fuelAfterKms - fuelBeforeKms;
    return {
      state: { ...state, fuelKms: fuelAfterKms },
      events: [
        // 保留标称语义；方向判断依赖它，满油时仍会发出该事件。
        { type: "fuelSaved", fuelKms: SLING_FUEL_SAVED_KMS },
        {
          type: "fuelSettlement",
          nominalKms: SLING_FUEL_SAVED_KMS,
          creditedKms,
          penaltyKms: 0,
          netKms: creditedKms,
        },
      ],
    };
  }

  return {
    state: {
      ...state,
      timeYears: Math.max(state.timeYears - SLING_MISS_TIME_COST_YEARS, 0),
    },
    events: [{ type: "timeCost", years: SLING_MISS_TIME_COST_YEARS }],
  };
}
