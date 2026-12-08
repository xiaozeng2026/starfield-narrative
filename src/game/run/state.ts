import { createInitialState } from "../state";
import {
  STORY_NODES,
  type RunPhase,
  type RunState,
  type StoryNodeId,
} from "./types";

/** 初始运行状态：资源直接来自现有 createInitialState()，不复制数值。 */
export function createInitialRunState(): RunState {
  return {
    nodeId: STORY_NODES[0],
    game: createInitialState(),
    puzzle2Done: false,
    puzzle3Done: false,
    puzzle4Done: false,
    chosenPlanetId: null,
    survey: "unselected",
    diveRecord: null,
    forecastUsed: 0,
    flights: {
      toWell: "pending",
      toPlanet: "pending",
    },
    end: { kind: "playing" },
  };
}

/** 节点在稳定节点表中的下标；非法 id 抛 RangeError。 */
export function storyNodeIndex(nodeId: StoryNodeId): number {
  const index = STORY_NODES.indexOf(nodeId);
  if (index < 0) {
    throw new RangeError(`unknown story node: ${nodeId}`);
  }
  return index;
}

/** nodeId 是否在 target 之后或就是 target。 */
export function isAtOrAfter(nodeId: StoryNodeId, target: StoryNodeId): boolean {
  return storyNodeIndex(nodeId) >= storyNodeIndex(target);
}

/** 下一个稳定节点；已经是最后一个节点时返回 null。 */
export function nextStoryNode(nodeId: StoryNodeId): StoryNodeId | null {
  const index = storyNodeIndex(nodeId);
  return STORY_NODES[index + 1] ?? null;
}

/**
 * 纯函数阶段推导。phase 不是 RunState 的可写字段。
 *
 * 飞行状态由 flights 的 pending / inFlight / done 区分：
 * - a1-06 / b2-06 且对应航段尚未完成时，阶段分别是 flightToWell / flightToPlanet；
 * - 到达节点（b2-01 / c3-01）由节点本身表达，阶段回到 story。
 *
 * c3-02 在谜题 4 完成后根据 survey 区分 surfacePending / surface / story。
 * 非法状态仍返回确定性结果，由 validateRunState 负责拒绝，不在推导中静默修补。
 */
export function derivePhase(state: RunState): RunPhase {
  if (state.end.kind === "failed") return "failed";
  if (state.end.kind === "chosen") return "chosen";

  switch (state.nodeId) {
    case "a1-05-why-here":
      return state.game.puzzle1Solved ? "story" : "puzzle1";

    case "a1-06-transition":
      return "flightToWell";

    case "b2-02-slingshot":
      return state.puzzle2Done ? "story" : "puzzle2";

    case "b2-04-dive-choice":
      return state.puzzle3Done ? "story" : "puzzle3";

    case "b2-06-transition":
      return "flightToPlanet";

    case "c3-02-reading":
      if (!state.puzzle4Done) return "puzzle4";
      if (state.survey === "pending") return "surfacePending";
      if (state.survey === "inProgress") return "surface";
      // survey === "done" 时准备推进到 c3-03；unselected 属于非法状态，
      // 这里返回 surfacePending，交给一致性检查拒绝，而不是在推导中修补。
      return state.survey === "done" ? "story" : "surfacePending";

    case "c3-04-choice":
      return "finalChoice";

    default:
      return "story";
  }
}
