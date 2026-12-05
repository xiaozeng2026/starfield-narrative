import { STAR_MISCLASS_FUEL_COST_KMS } from "../../config/balance";
import { spectralClassOf } from "../../physics/spectralClass";
import type { GameEvent, GameState } from "../types";
import { STARS } from "./fixtures";

/**
 * 谜题 1 选星结算（SPEC §五 谜题 1）。
 * 正确判据由物理现算：光谱型为 G（5200–6000 K）。素材里没有 isCorrect 字段。
 * 对 → puzzle1Solved = true；错 → 燃料 −0.3（下限 0），允许重选。
 * 纯函数：不修改入参。
 */
export function settleStarChoice(
  state: GameState,
  starId: string,
): { state: GameState; events: GameEvent[] } {
  const star = STARS.find((candidate) => candidate.id === starId);
  if (star === undefined) {
    throw new RangeError(`unknown starId: ${starId}`);
  }

  if (spectralClassOf(star.temperatureK) === "G") {
    return {
      state: { ...state, puzzle1Solved: true },
      events: [{ type: "starConfirmed", starId }],
    };
  }

  return {
    state: {
      ...state,
      fuelKms: Math.max(state.fuelKms - STAR_MISCLASS_FUEL_COST_KMS, 0),
    },
    events: [{ type: "starMisclassified", fuelKms: STAR_MISCLASS_FUEL_COST_KMS }],
  };
}
