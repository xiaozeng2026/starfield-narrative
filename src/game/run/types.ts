import type { Ending, FinalChoice, GameEvent, GameState } from "../types";

/**
 * 稳定剧情节点，顺序与 content/act1、act2、act3 的连续 id 分组一致。
 * 这里只保存节点 id，不把叙事文本、DOM 或渲染逻辑带进领域模型。
 */
export const STORY_NODES = [
  "a1-01-wake",
  "a1-02-why-you",
  "a1-03-alarm",
  "a1-04-resources",
  "a1-05-why-here",
  "a1-06-transition",
  "b2-01-arrival",
  "b2-02-slingshot",
  "b2-03-observation",
  "b2-04-dive-choice",
  "b2-05-settlement",
  "b2-05b-silence",
  "b2-06-transition",
  "c3-01-candidates",
  "c3-02-reading",
  "c3-03-broadcast",
  "c3-04-choice",
] as const;

export type StoryNodeId = (typeof STORY_NODES)[number];

/**
 * 阶段由 nodeId、完成标记、飞行/勘测状态和结束状态纯函数推导。
 * 它不是 RunState 的可写字段，避免与 nodeId 各推各的。
 */
export type RunPhase =
  | "story"
  | "puzzle1"
  | "flightToWell"
  | "puzzle2"
  | "observation"
  | "puzzle3"
  | "flightToPlanet"
  | "puzzle4"
  | "surfacePending"
  | "surface"
  | "finalChoice"
  | "failed"
  | "chosen";

export type FlightLeg = "toWell" | "toPlanet";

/**
 * 单段飞行状态：
 * - pending：尚未扣费，等待 beginFlight；
 * - inFlight：已扣费、尚未到达；
 * - done：已到达对应节点。
 *
 * 两段飞行分别保存，上一段完成后不会被下一段覆盖。
 */
export type FlightLegStatus = "pending" | "inFlight" | "done";

export interface FlightsState {
  /** 第一段：a1-06 起航前 pending，扣费后 inFlight，到达 b2-01 后 done。 */
  readonly toWell: FlightLegStatus;
  /** 第二段：b2-06 起航前 pending，扣费后 inFlight，到达 c3-01 后 done。 */
  readonly toPlanet: FlightLegStatus;
}

/** 运行层事件：复用旧 GameEvent，并补充流程事件。 */
export type RunEvent =
  | GameEvent
  | { readonly type: "storyAdvanced"; readonly from: StoryNodeId; readonly to: StoryNodeId }
  | { readonly type: "flightBegan"; readonly leg: FlightLeg }
  | {
      readonly type: "flightCompleted";
      readonly leg: FlightLeg;
      readonly nodeId: StoryNodeId;
    }
  | { readonly type: "surfaceEntered" }
  | { readonly type: "surfaceCompleted" }
  | { readonly type: "forecastConsumed"; readonly used: number };

/**
 * 勘测状态：
 * - unselected：尚未选择行星；
 * - pending：已选行星、待进入勘测；
 * - inProgress：勘测进行中；
 * - done：勘测或轨道探针完成。
 */
export type SurveyStatus = "unselected" | "pending" | "inProgress" | "done";

/** 下潜记录；由档位与物理函数现算，不在这里写死远处月数。 */
export interface DiveRecord {
  readonly tierIndex: number;
  readonly monthsFar: number;
}

/**
 * 结束原因：
 * - playing：未硬失败、未作最终选择；
 * - failed：燃料/认知/时间硬失败，允许没有 finalChoiceOption；
 * - chosen：玩家已作最终选择，必须与 game.finalChoiceOption 一致。
 */
export type EndState =
  | { readonly kind: "playing" }
  | { readonly kind: "failed"; readonly cause: Exclude<Ending, "choice"> }
  | { readonly kind: "chosen"; readonly choice: FinalChoice };

/**
 * 独立运行状态。
 *
 * 权威字段：
 * - game：资源、puzzle1Solved、puzzle4EvidenceCorrectCount、finalChoiceOption；
 * - nodeId、puzzle2Done、puzzle3Done、puzzle4Done；
 * - flights、chosenPlanetId、survey、diveRecord、forecastUsed、end。
 *
 * 派生字段：
 * - phase（derivePhase）、resupply、frozen、pendingFlight 等由上述字段推导。
 *
 * 关系约束：
 * - nodeId 记录剧情位置，flights 记录该航段是否已扣费/已到达；二者由
 *   validateRunState 绑定检查，不能用其中一个替代另一个。
 * - puzzle2Done / puzzle3Done / puzzle4Done 是各自完成事实的唯一来源，
 *   GameState 中没有对应副本；puzzle1Solved 与 finalChoiceOption 只来自 GameState。
 * - puzzle3Done 同时是下潜完成标记：未完成时 diveRecord 必须为 null，
 *   已完成时必须存在合法档位与对应计算记录。
 */
export interface RunState {
  readonly nodeId: StoryNodeId;
  /** 复用现有 GameState；puzzle1Solved 与 finalChoiceOption 不再另设副本。 */
  readonly game: GameState;
  readonly puzzle2Done: boolean;
  readonly puzzle3Done: boolean;
  readonly puzzle4Done: boolean;
  readonly chosenPlanetId: string | null;
  readonly survey: SurveyStatus;
  /** 下潜记录；puzzle3Done 为 false 时必须为 null，为 true 时必须存在。 */
  readonly diveRecord: DiveRecord | null;
  readonly forecastUsed: number;
  readonly flights: FlightsState;
  /**
   * end 是“结束原因快照”，用于拒绝与资源/最终选择矛盾的外部输入。
   * 它不是第二套硬失败判定：validateRunState 会用 resolveEnding 和
   * finalChoiceOption 核对它，不另写资源阈值。
   */
  readonly end: EndState;
}
