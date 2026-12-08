/**
 * 结局判定结果。
 * "choice" 仅表示未触发硬失败，不证明玩家已到达最终剧情节点；
 * 具体走向由玩家的最终选择决定。
 */
export type Ending = "stalled" | "blind" | "late" | "choice";

/** 最终抉择的三个选项；"third" 需满足解锁条件。 */
export type FinalChoice = "settle" | "solo" | "third";

/** 单局状态。资源变量名带单位。 */
export interface GameState {
  /** 燃料，单位 km/s */
  fuelKms: number;
  /** 当前燃料上限，单位 km/s（第二幕 5.0；第三幕补给后 7.0） */
  fuelCapKms: number;
  /** 时间（倒计时），单位 年 */
  timeYears: number;
  /** 认知，0–100 */
  cognition: number;
  /** 谜题 4 依据正确条数，0–3 */
  puzzle4EvidenceCorrectCount: number;
  /** 谜题 1 是否已解（光谱型判定为 G） */
  puzzle1Solved: boolean;
  /** 最终抉择（settle=发送归顺 / solo=取消独走 / third=第三种）；未选为 null */
  finalChoiceOption: FinalChoice | null;
}

/** 固定燃料支出的阶段 */
export type BurnPhase = "escape" | "approachWell" | "departWell" | "correction";

/** 状态变更动作。 */
export type Action =
  | { type: "burnFuel"; fuelKms: number }
  | { type: "advanceTime"; years: number }
  | { type: "changeCognition"; delta: number }
  | { type: "resupplyFuel" }
  | { type: "recordPuzzle4Evidence"; correctCount: number }
  | { type: "chooseFinal"; choice: FinalChoice }
  | { type: "chooseDiveTier"; tierIndex: number }
  | { type: "chooseStar"; starId: string }
  | { type: "chooseSlingSide"; side: "east" | "west" }
  | { type: "burn"; phase: BurnPhase }
  | { type: "resupply" }
  | { type: "choosePlanet"; planetId: string; evidenceIds: string[] }
  /** 驾驶舱推进：按本帧消耗扣燃料，单位 km/s */
  | { type: "flightThrust"; fuelKms: number }
  /** 擦碰陨石：固定姿态急修耗油 */
  | { type: "asteroidHit" };

/**
 * 结算事件，供界面直接取用，不含台词。
 * fuelSaved：档位或规则的标称燃料收益，未按燃料上限截断，不代表实际到账；
 * timeCost：倒计时实际扣了多少年；
 * cognitionChanged：认知变化；fleetElapsedYears：物理上流逝的 Δ年（“你不在时船队过去了 X 年”）；
 * cognitionPenalty：认知低于阈值后额外多耗的标称燃料；
 * fuelSettlement：一次燃料结算的实际口径，满足
 *   结算后燃料 − 结算前燃料 = creditedKms − penaltyKms = netKms。
 */
export type GameEvent =
  | { type: "fuelSaved"; fuelKms: number }
  | {
      type: "fuelSettlement";
      /** 档位或规则的标称收益，与 fuelSaved 的数值一致 */
      nominalKms: number;
      /** 按结算前燃料与上限截断后的实际到账量，≥ 0 */
      creditedKms: number;
      /** 实际从燃料中扣除的惩罚；被燃料下限截断时小于标称惩罚 */
      penaltyKms: number;
      /** 最终燃料净变化，等于 creditedKms − penaltyKms */
      netKms: number;
    }
  | { type: "timeCost"; years: number }
  | { type: "cognitionChanged"; delta: number }
  | { type: "fleetElapsedYears"; years: number }
  | { type: "cognitionPenalty"; fuelKms: number }
  | { type: "starConfirmed"; starId: string }
  | { type: "starMisclassified"; fuelKms: number }
  | { type: "fuelBurned"; phase: BurnPhase; fuelKms: number }
  | { type: "fuelShortfall"; phase: BurnPhase; missingKms: number }
  | { type: "fuelResupplied"; fuelKms: number }
  | { type: "planetChosen"; planetId: string; evidenceCorrectCount: number }
  | { type: "finalChoiceMade"; option: FinalChoice }
  /** 驾驶舱推进实际扣掉的燃料，单位 km/s */
  | { type: "flightFuelBurned"; fuelKms: number }
  /** 擦碰陨石实际扣掉的燃料，单位 km/s */
  | { type: "asteroidDamaged"; fuelKms: number };
