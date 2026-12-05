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
  let fuelKms = Math.min(state.fuelKms + tier.fuelSavedKms, state.fuelCapKms);

  // 3. 扣时间
  let timeYears = state.timeYears - elapsedYears;

  // 4. 改认知
  let cognition = state.cognition + tier.cognitionDelta;

  // 5. 用第 4 步之后的认知值判惩罚
  const events: GameEvent[] = [
    { type: "fuelSaved", fuelKms: tier.fuelSavedKms },
    { type: "timeCost", years: Math.min(elapsedYears, state.timeYears) },
    { type: "cognitionChanged", delta: tier.cognitionDelta },
    { type: "fleetElapsedYears", years: elapsedYears },
  ];

  if (cognition < COGNITION_LOW_THRESHOLD) {
    fuelKms -= COGNITION_PENALTY_PER_MANEUVER_KMS;
    events.push({ type: "cognitionPenalty", fuelKms: COGNITION_PENALTY_PER_MANEUVER_KMS });
  }

  // 6. 夹紧
  fuelKms = Math.max(fuelKms, 0);
  timeYears = Math.max(timeYears, 0);
  cognition = Math.min(Math.max(cognition, 0), 100);

  return {
    state: { ...state, fuelKms, timeYears, cognition },
    events,
  };
}
