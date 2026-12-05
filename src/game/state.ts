import {
  COGNITION_INITIAL,
  FUEL_INITIAL_KMS,
  TIME_INITIAL_YEARS,
} from "../config/balance";
import type { GameState } from "./types";

/** 单局初始状态。初值来源：数值总表 §四（燃料 5.0 / 时间 2.0 / 认知 100）。 */
export function createInitialState(): GameState {
  return {
    fuelKms: FUEL_INITIAL_KMS,
    fuelCapKms: FUEL_INITIAL_KMS,
    timeYears: TIME_INITIAL_YEARS,
    cognition: COGNITION_INITIAL,
    puzzle4EvidenceCorrectCount: 0,
    puzzle1Solved: false,
    finalChoiceOption: null,
  };
}
