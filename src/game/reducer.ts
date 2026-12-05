import {
  ASTEROID_HIT_FUEL_COST_KMS,
  DIVE_TIERS,
  FUEL_APPROACH_WELL_KMS,
  FUEL_CORRECTION_KMS,
  FUEL_DEPART_WELL_KMS,
  FUEL_ESCAPE_KMS,
  FUEL_RESUPPLY_CAP_KMS,
  FUEL_RESUPPLY_KMS,
} from "../config/balance";
import { settleDiveTier } from "./puzzles/dive";
import { settlePlanetChoice } from "./puzzles/planetChoice";
import { settleSlingSide } from "./puzzles/slingshot";
import { settleStarChoice } from "./puzzles/spectrum";
import type { Action, BurnPhase, GameEvent, GameState } from "./types";

const BURN_AMOUNTS_KMS: Record<BurnPhase, number> = {
  escape: FUEL_ESCAPE_KMS,
  approachWell: FUEL_APPROACH_WELL_KMS,
  departWell: FUEL_DEPART_WELL_KMS,
  correction: FUEL_CORRECTION_KMS,
};

/**
 * 状态机外壳（纯函数，返回新对象，绝不修改入参）。
 * 已实现谜题 1–4、补给、固定燃料支出与最终抉择；其余动作留空，命中即抛错。
 */
export function applyAction(
  state: GameState,
  action: Action,
): { state: GameState; events: GameEvent[] } {
  switch (action.type) {
    case "chooseStar":
      return settleStarChoice(state, action.starId);

    case "chooseSlingSide":
      return settleSlingSide(state, action.side);

    case "chooseDiveTier": {
      const tier = DIVE_TIERS[action.tierIndex];
      if (tier === undefined) {
        throw new RangeError(`tierIndex out of range: ${action.tierIndex}`);
      }
      return settleDiveTier(state, tier);
    }

    case "burn": {
      const requestedKms = BURN_AMOUNTS_KMS[action.phase];
      const appliedKms = Math.min(requestedKms, state.fuelKms);
      const events: GameEvent[] = [
        { type: "fuelBurned", phase: action.phase, fuelKms: appliedKms },
      ];
      if (requestedKms > appliedKms) {
        events.push({
          type: "fuelShortfall",
          phase: action.phase,
          missingKms: requestedKms - appliedKms,
        });
      }
      return {
        state: { ...state, fuelKms: Math.max(state.fuelKms - requestedKms, 0) },
        events,
      };
    }

    case "resupply": {
      // 先抬上限，再加燃料，否则会被第二幕的 5.0 夹住
      const fuelCapKms = FUEL_RESUPPLY_CAP_KMS;
      const fuelKms = Math.min(state.fuelKms + FUEL_RESUPPLY_KMS, fuelCapKms);
      return {
        state: { ...state, fuelCapKms, fuelKms },
        events: [{ type: "fuelResupplied", fuelKms: fuelKms - state.fuelKms }],
      };
    }

    case "flightThrust": {
      if (!Number.isFinite(action.fuelKms) || action.fuelKms < 0) {
        throw new RangeError(
          `flightThrust fuelKms must be a finite non-negative number: ${action.fuelKms}`,
        );
      }
      const appliedKms = Math.min(action.fuelKms, state.fuelKms);
      return {
        state: { ...state, fuelKms: Math.max(state.fuelKms - action.fuelKms, 0) },
        events: [{ type: "flightFuelBurned", fuelKms: appliedKms }],
      };
    }

    case "asteroidHit": {
      const appliedKms = Math.min(ASTEROID_HIT_FUEL_COST_KMS, state.fuelKms);
      return {
        state: {
          ...state,
          fuelKms: Math.max(state.fuelKms - ASTEROID_HIT_FUEL_COST_KMS, 0),
        },
        events: [{ type: "asteroidDamaged", fuelKms: appliedKms }],
      };
    }

    case "choosePlanet":
      return settlePlanetChoice(state, action.planetId, action.evidenceIds);

    case "finalChoice":
      return {
        state: { ...state, finalChoiceOption: action.option },
        events: [{ type: "finalChoiceMade", option: action.option }],
      };

    default:
      throw new Error(`Action not implemented: ${action.type}`);
  }
}
