import {
  COGNITION_LOW_THRESHOLD,
  COGNITION_PENALTY_PER_MANEUVER_KMS,
  MONTHS_PER_YEAR,
  OBSERVATION_LOCAL_MONTHS,
  type DiveTier,
} from "../../config/balance";
import { elapsedMonthsFar } from "../../physics/timeDilation";
import type { GameEvent, GameState } from "../types";

/**
 * 下潜档位结算（SPEC §四 换算关系 / §五 谜题 3）。
 * 顺序固定：Δ年现算 → 加燃料（上限 7.0）→ 扣时间 → 改认知 → 用改后认知判惩罚 → 夹紧。
 * 纯函数：返回新对象，不修改入参 state。
 */
export function settleDiveTier(
  state: GameState,
  tier: DiveTier,
): { state: GameState; events: GameEvent[] } {
  // 1. 时间代价现算，不写死（数值总表 §四 备注：时间那一列是算出来的）
  const elapsedYears = elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, tier.rOverRs) / MONTHS_PER_YEAR;

  // 2. 加燃料，上限取当前状态（第二幕 5.0；补给抬至 7.0 后第三幕才生效）
  const fuelBeforeKms = state.fuelKms;
  const fuelAfterCreditKms = Math.min(
    fuelBeforeKms + tier.fuelSavedKms,
    state.fuelCapKms,
  );
  const creditedKms = fuelAfterCreditKms - fuelBeforeKms;
  let fuelKms = fuelAfterCreditKms;
  let penaltyKms = 0;

  // 3. 扣时间
  let timeYears = state.timeYears - elapsedYears;

  // 4. 改认知
  let cognition = state.cognition + tier.cognitionDelta;

  // 5. 用第 4 步之后的认知值判惩罚
  const events: GameEvent[] = [
    // fuelSaved 保留标称语义：现有测试与界面方向判断依赖它，不代表实际到账。
    { type: "fuelSaved", fuelKms: tier.fuelSavedKms },
    { type: "timeCost", years: Math.min(elapsedYears, state.timeYears) },
    { type: "cognitionChanged", delta: tier.cognitionDelta },
    { type: "fleetElapsedYears", years: elapsedYears },
  ];

  if (cognition < COGNITION_LOW_THRESHOLD) {
    const fuelAfterPenaltyKms = Math.max(
      fuelKms - COGNITION_PENALTY_PER_MANEUVER_KMS,
      0,
    );
    // 惩罚可能被燃料下限截断，记录实际扣除量而不是标称值。
    penaltyKms = fuelKms - fuelAfterPenaltyKms;
    fuelKms = fuelAfterPenaltyKms;
    // cognitionPenalty 保持标称语义，供既有消费者使用。
    events.push({ type: "cognitionPenalty", fuelKms: COGNITION_PENALTY_PER_MANEUVER_KMS });
  }

  // 6. 夹紧
  fuelKms = Math.max(fuelKms, 0);
  timeYears = Math.max(timeYears, 0);
  cognition = Math.min(Math.max(cognition, 0), 100);

  events.push({
    type: "fuelSettlement",
    nominalKms: tier.fuelSavedKms,
    creditedKms,
    penaltyKms,
    netKms: fuelKms - fuelBeforeKms,
  });

  return {
    state: { ...state, fuelKms, timeYears, cognition },
    events,
  };
}
