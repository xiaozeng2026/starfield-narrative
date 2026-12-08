import {
  COGNITION_FAIL_BELOW,
  FUEL_FAIL_BELOW_KMS,
  PUZZLE4_EVIDENCE_TOTAL,
  THIRD_OPTION_MIN_COGNITION,
  THIRD_OPTION_MIN_FUEL_KMS,
} from "../config/balance";
import type { Ending, GameState } from "./types";

/**
 * 结局判定：严格按序号 1→2→3→4 顺序判，命中即返回，不许并行（SPEC §七 结局判定表）。
 * 1 燃料 < 0.2 → "stalled"（滞留，硬失败）
 * 2 认知 < 20 → "blind"（失明）
 * 3 时间 ≤ 0 → "late"（迟到）
 * 4 以上都不中 → "choice"（未触发硬失败；不代表已到达最终剧情节点）
 */
export function resolveEnding(state: GameState): Ending {
  if (state.fuelKms < FUEL_FAIL_BELOW_KMS) {
    return "stalled";
  }
  if (state.cognition < COGNITION_FAIL_BELOW) {
    return "blind";
  }
  if (state.timeYears <= 0) {
    return "late";
  }
  return "choice";
}

/**
 * 4b 解锁判定：认知 ≥ 60、燃料 ≥ 1.0、谜题 4 依据 3/3（SPEC §七 4b）。
 * 仅在 resolveEnding 返回 "choice" 时有意义；已落入硬结局时一律不解锁。
 */
export function isThirdOptionUnlocked(state: GameState): boolean {
  if (resolveEnding(state) !== "choice") {
    return false;
  }
  return (
    state.cognition >= THIRD_OPTION_MIN_COGNITION &&
    state.fuelKms >= THIRD_OPTION_MIN_FUEL_KMS &&
    state.puzzle4EvidenceCorrectCount === PUZZLE4_EVIDENCE_TOTAL
  );
}
