import {
  COGNITION_INITIAL,
  DIVE_TIERS,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_RESUPPLY_CAP_KMS,
  OBSERVATION_LOCAL_MONTHS,
  PUZZLE4_EVIDENCE_TOTAL,
  TIME_INITIAL_YEARS,
} from "../../config/balance";
import { elapsedMonthsFar } from "../../physics/timeDilation";
import { PLANETS } from "../puzzles/fixtures";
import { isThirdOptionUnlocked, resolveEnding } from "../resolve";
import { FORECAST_QUOTA } from "./constants";
import { STORY_NODES, type FlightLegStatus, type RunState, type StoryNodeId } from "./types";

/** 认知上限当前与初值相同；不另写一个 100。 */
const COGNITION_MAX = COGNITION_INITIAL;

/** 下潜远处月数与物理函数现算结果的比较容差。 */
const DIVE_MONTHS_TOLERANCE = 1e-9;

const NODE_INDEX = new Map<StoryNodeId, number>(
  STORY_NODES.map((nodeId, index) => [nodeId, index] as const),
);

function nodeIndexOf(nodeId: StoryNodeId): number {
  return NODE_INDEX.get(nodeId) ?? -1;
}

const IDX_A1_05 = nodeIndexOf("a1-05-why-here");
const IDX_A1_06 = nodeIndexOf("a1-06-transition");
const IDX_B2_02 = nodeIndexOf("b2-02-slingshot");
const IDX_B2_04 = nodeIndexOf("b2-04-dive-choice");
const IDX_B2_06 = nodeIndexOf("b2-06-transition");
const IDX_C3_02 = nodeIndexOf("c3-02-reading");
const IDX_C3_04 = nodeIndexOf("c3-04-choice");

const PLANET_IDS = new Set(PLANETS.map((planet) => planet.id));

export type RunStateIssueCode =
  | "node-invalid"
  | "resource-invalid"
  | "planet-invalid"
  | "survey-invalid"
  | "puzzle-progress-invalid"
  | "flight-invalid"
  | "dive-invalid"
  | "forecast-invalid"
  | "end-invalid"
  | "final-choice-invalid";

export interface RunStateIssue {
  readonly code: RunStateIssueCode;
  readonly message: string;
}

export type RunStateValidation =
  | { readonly ok: true }
  | { readonly ok: false; readonly issues: readonly RunStateIssue[] };

export class RunStateConsistencyError extends Error {
  readonly issues: readonly RunStateIssue[];

  constructor(issues: readonly RunStateIssue[]) {
    super(
      `RunState 不一致：${issues.map((issue) => `${issue.code}: ${issue.message}`).join("；")}`,
    );
    this.name = "RunStateConsistencyError";
    this.issues = issues;
  }
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isFiniteInRange(value: unknown, min: number, max: number): value is number {
  return isFiniteNumber(value) && value >= min && value <= max;
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function isFlightLegStatus(value: unknown): value is FlightLegStatus {
  return value === "pending" || value === "inFlight" || value === "done";
}

/**
 * 检查 RunState 的业务一致性。
 * 只读取输入，不修改、不补造标记、不清档、不反推资源。
 */
export function validateRunState(state: RunState): RunStateValidation {
  const issues: RunStateIssue[] = [];

  const nodeIndex = nodeIndexOf(state.nodeId);
  if (nodeIndex < 0) {
    issues.push({
      code: "node-invalid",
      message: `未知剧情节点：${String(state.nodeId)}`,
    });
  }

  const game = state.game;

  // 资源边界：单位与上下限全部来自 balance.ts，不在这里复制新数值。
  if (!isFiniteInRange(game.fuelKms, 0, FUEL_RESUPPLY_CAP_KMS)) {
    issues.push({
      code: "resource-invalid",
      message: `燃料必须是 0–${FUEL_RESUPPLY_CAP_KMS} 的有限数：${String(game.fuelKms)}`,
    });
  }
  if (
    game.fuelCapKms !== FUEL_CAP_BEFORE_RESUPPLY_KMS &&
    game.fuelCapKms !== FUEL_RESUPPLY_CAP_KMS
  ) {
    issues.push({
      code: "resource-invalid",
      message: `燃料上限只能是 ${FUEL_CAP_BEFORE_RESUPPLY_KMS} 或 ${FUEL_RESUPPLY_CAP_KMS}：${String(game.fuelCapKms)}`,
    });
  }
  if (isFiniteNumber(game.fuelKms) && isFiniteNumber(game.fuelCapKms) && game.fuelKms > game.fuelCapKms) {
    issues.push({
      code: "resource-invalid",
      message: `燃料 ${game.fuelKms} 不能高于上限 ${game.fuelCapKms}`,
    });
  }
  if (!isFiniteInRange(game.timeYears, 0, TIME_INITIAL_YEARS)) {
    issues.push({
      code: "resource-invalid",
      message: `时间必须是 0–${TIME_INITIAL_YEARS} 的有限数：${String(game.timeYears)}`,
    });
  }
  if (!isFiniteInRange(game.cognition, 0, COGNITION_MAX)) {
    issues.push({
      code: "resource-invalid",
      message: `认知必须是 0–${COGNITION_MAX} 的有限数：${String(game.cognition)}`,
    });
  }
  if (!isIntegerInRange(game.puzzle4EvidenceCorrectCount, 0, PUZZLE4_EVIDENCE_TOTAL)) {
    issues.push({
      code: "resource-invalid",
      message: `谜题 4 依据正确数必须是 0–${PUZZLE4_EVIDENCE_TOTAL} 的整数：${String(game.puzzle4EvidenceCorrectCount)}`,
    });
  }

  const choice = game.finalChoiceOption;
  const choiceIsValid =
    choice === null || choice === "settle" || choice === "solo" || choice === "third";
  if (!choiceIsValid) {
    issues.push({
      code: "final-choice-invalid",
      message: `非法最终选择：${String(choice)}`,
    });
  }

  // 目标行星合法性。
  if (state.chosenPlanetId !== null && !PLANET_IDS.has(state.chosenPlanetId)) {
    issues.push({
      code: "planet-invalid",
      message: `未知目标行星：${state.chosenPlanetId}`,
    });
  }

  // 谜题完成与节点进度。
  if (nodeIndex >= 0) {
    if (nodeIndex < IDX_A1_05 && game.puzzle1Solved) {
      issues.push({
        code: "puzzle-progress-invalid",
        message: "到达 a1-05 之前不应已完成谜题 1",
      });
    }
    if (nodeIndex > IDX_A1_05 && !game.puzzle1Solved) {
      issues.push({
        code: "puzzle-progress-invalid",
        message: "越过 a1-05 后必须已完成谜题 1",
      });
    }
    if (nodeIndex < IDX_B2_02 && state.puzzle2Done) {
      issues.push({
        code: "puzzle-progress-invalid",
        message: "到达 b2-02 之前不应已完成谜题 2",
      });
    }
    if (nodeIndex > IDX_B2_02 && !state.puzzle2Done) {
      issues.push({
        code: "puzzle-progress-invalid",
        message: "越过 b2-02 后必须已完成谜题 2",
      });
    }
    if (nodeIndex < IDX_B2_04 && state.puzzle3Done) {
      issues.push({
        code: "puzzle-progress-invalid",
        message: "到达 b2-04 之前不应已完成谜题 3",
      });
    }
    if (nodeIndex > IDX_B2_04 && !state.puzzle3Done) {
      issues.push({
        code: "puzzle-progress-invalid",
        message: "越过 b2-04 后必须已完成谜题 3",
      });
    }
    if (nodeIndex < IDX_C3_02 && state.puzzle4Done) {
      issues.push({
        code: "puzzle-progress-invalid",
        message: "到达 c3-02 之前不应已完成谜题 4",
      });
    }
    if (nodeIndex > IDX_C3_02 && !state.puzzle4Done) {
      issues.push({
        code: "puzzle-progress-invalid",
        message: "越过 c3-02 后必须已完成谜题 4",
      });
    }
    if (!state.puzzle4Done && game.puzzle4EvidenceCorrectCount !== 0) {
      issues.push({
        code: "puzzle-progress-invalid",
        message: "谜题 4 尚未提交时，依据正确计数必须为 0",
      });
    }
  }

  // 两段飞行分别检查，不能用一个当前航段覆盖另一段历史。
  const toWell = state.flights.toWell;
  const toPlanet = state.flights.toPlanet;
  const toWellValid = isFlightLegStatus(toWell);
  const toPlanetValid = isFlightLegStatus(toPlanet);
  if (!toWellValid) {
    issues.push({ code: "flight-invalid", message: `非法 toWell 状态：${String(toWell)}` });
  }
  if (!toPlanetValid) {
    issues.push({ code: "flight-invalid", message: `非法 toPlanet 状态：${String(toPlanet)}` });
  }
  if (toWellValid && nodeIndex >= 0) {
    if (nodeIndex < IDX_A1_06 && toWell !== "pending") {
      issues.push({
        code: "flight-invalid",
        message: "到达 a1-06 之前 toWell 只能是 pending",
      });
    }
    if (nodeIndex === IDX_A1_06 && toWell === "done") {
      issues.push({
        code: "flight-invalid",
        message: "仍停在 a1-06 时 toWell 不能已完成",
      });
    }
    if (nodeIndex > IDX_A1_06 && toWell !== "done") {
      issues.push({
        code: "flight-invalid",
        message: "越过 a1-06 后 toWell 必须已完成",
      });
    }
  }
  if (toPlanetValid && nodeIndex >= 0) {
    if (nodeIndex < IDX_B2_06 && toPlanet !== "pending") {
      issues.push({
        code: "flight-invalid",
        message: "到达 b2-06 之前 toPlanet 只能是 pending",
      });
    }
    if (nodeIndex === IDX_B2_06 && toPlanet === "done") {
      issues.push({
        code: "flight-invalid",
        message: "仍停在 b2-06 时 toPlanet 不能已完成",
      });
    }
    if (nodeIndex > IDX_B2_06 && toPlanet !== "done") {
      issues.push({
        code: "flight-invalid",
        message: "越过 b2-06 后 toPlanet 必须已完成",
      });
    }
  }
  if (toWellValid && toPlanetValid && toPlanet !== "pending" && toWell !== "done") {
    issues.push({
      code: "flight-invalid",
      message: "toPlanet 已开始或已完成时，toWell 必须已完成",
    });
  }

  // 燃料上限必须与第二段补给阶段一致，复用 balance.ts 的两个上限常量。
  if (nodeIndex >= 0) {
    const cap = game.fuelCapKms;
    if (nodeIndex < IDX_B2_06) {
      if (cap !== FUEL_CAP_BEFORE_RESUPPLY_KMS) {
        issues.push({
          code: "resource-invalid",
          message: `第二段起航前必须使用补给前上限 ${FUEL_CAP_BEFORE_RESUPPLY_KMS}：${String(cap)}`,
        });
      }
    } else if (nodeIndex === IDX_B2_06) {
      if (toPlanet === "pending") {
        const isPostResupplyFuelFailure =
          state.end.kind === "failed" && state.end.cause === "stalled";
        if (state.end.kind === "playing") {
          if (cap !== FUEL_CAP_BEFORE_RESUPPLY_KMS) {
            issues.push({
              code: "resource-invalid",
              message: `第二段起航入口尚未起航且仍在 playing 时，不能使用补给后上限：${String(cap)}`,
            });
          }
        } else if (!isPostResupplyFuelFailure && cap !== FUEL_CAP_BEFORE_RESUPPLY_KMS) {
          issues.push({
            code: "resource-invalid",
            message: `第二段起航入口只有“补给后扣费触发燃料硬失败”才可使用补给后上限：${String(cap)}`,
          });
        }
      } else if (toPlanet === "inFlight" || toPlanet === "done") {
        if (cap !== FUEL_RESUPPLY_CAP_KMS) {
          issues.push({
            code: "resource-invalid",
            message: `第二段已起航或已完成时必须使用补给后上限 ${FUEL_RESUPPLY_CAP_KMS}：${String(cap)}`,
          });
        }
      }
    } else if (cap !== FUEL_RESUPPLY_CAP_KMS) {
      issues.push({
        code: "resource-invalid",
        message: `越过第二段起航入口后必须使用补给后上限 ${FUEL_RESUPPLY_CAP_KMS}：${String(cap)}`,
      });
    }
  }

  // puzzle3Done 是下潜完成的唯一标记；diveRecord 只在完成时存在。
  if (!state.puzzle3Done && state.diveRecord !== null) {
    issues.push({
      code: "dive-invalid",
      message: "谜题 3 未完成时 diveRecord 必须为 null",
    });
  }
  if (state.puzzle3Done && state.diveRecord === null) {
    issues.push({
      code: "dive-invalid",
      message: "谜题 3 已完成时必须存在 diveRecord",
    });
  }
  if (state.diveRecord !== null) {
    const record = state.diveRecord;
    const tierIndexValid = isIntegerInRange(record.tierIndex, 0, DIVE_TIERS.length - 1);
    if (!tierIndexValid) {
      issues.push({
        code: "dive-invalid",
        message: `下潜档位越界：${String(record.tierIndex)}`,
      });
    } else if (!isFiniteNumber(record.monthsFar) || record.monthsFar < 0) {
      issues.push({
        code: "dive-invalid",
        message: `下潜远处月数必须是非负有限数：${String(record.monthsFar)}`,
      });
    } else {
      const tier = DIVE_TIERS[record.tierIndex];
      if (tier !== undefined) {
        const expectedMonthsFar = elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, tier.rOverRs);
        if (Math.abs(record.monthsFar - expectedMonthsFar) > DIVE_MONTHS_TOLERANCE) {
          issues.push({
            code: "dive-invalid",
            message: `下潜远处月数与档位不一致：记录 ${record.monthsFar}，应由档位算得 ${expectedMonthsFar}`,
          });
        }
      }
    }
  }

  if (!isIntegerInRange(state.forecastUsed, 0, FORECAST_QUOTA)) {
    issues.push({
      code: "forecast-invalid",
      message: `推演配额必须是 0–${FORECAST_QUOTA} 的整数：${String(state.forecastUsed)}`,
    });
  }

  // 行星选择与勘测状态。
  const surveyValid =
    state.survey === "unselected" ||
    state.survey === "pending" ||
    state.survey === "inProgress" ||
    state.survey === "done";
  if (!surveyValid) {
    issues.push({ code: "survey-invalid", message: `非法勘测状态：${String(state.survey)}` });
  }
  if (state.chosenPlanetId === null) {
    if (state.survey !== "unselected") {
      issues.push({
        code: "survey-invalid",
        message: "未选择行星时勘测状态只能是 unselected",
      });
    }
  } else if (state.survey === "unselected") {
    issues.push({
      code: "survey-invalid",
      message: "已选择行星后勘测状态不能是 unselected",
    });
  }
  if (state.survey !== "unselected" && !state.puzzle4Done) {
    issues.push({
      code: "survey-invalid",
      message: "未完成谜题 4 时不能进入勘测状态",
    });
  }
  if (state.puzzle4Done) {
    if (state.chosenPlanetId === null) {
      issues.push({
        code: "survey-invalid",
        message: "完成谜题 4 后必须存在目标行星",
      });
    }
    if (state.survey === "unselected") {
      issues.push({
        code: "survey-invalid",
        message: "完成谜题 4 后必须处于 pending / inProgress / done 之一",
      });
    }
  }
  if (nodeIndex >= 0) {
    if (nodeIndex < IDX_C3_02) {
      if (state.puzzle4Done || state.chosenPlanetId !== null || state.survey !== "unselected") {
        issues.push({
          code: "survey-invalid",
          message: "到达 c3-02 之前不应有行星选择或勘测状态",
        });
      }
    }
    if (nodeIndex === IDX_C3_02) {
      if (!state.puzzle4Done) {
        if (state.chosenPlanetId !== null || state.survey !== "unselected") {
          issues.push({
            code: "survey-invalid",
            message: "谜题 4 未完成时不能有行星选择或勘测状态",
          });
        }
      } else if (state.chosenPlanetId === null || state.survey === "unselected") {
        issues.push({
          code: "survey-invalid",
          message: "谜题 4 完成后必须已有目标行星，并处于 pending / inProgress / done",
        });
      }
    }
    if (nodeIndex > IDX_C3_02) {
      if (!state.puzzle4Done || state.chosenPlanetId === null || state.survey !== "done") {
        issues.push({
          code: "survey-invalid",
          message: "越过 c3-02 前必须完成地表勘测或轨道探针",
        });
      }
    }
  }

  // 结束原因必须与资源判定的硬失败和最终选择一致。
  const expectedEnding = resolveEnding(game);
  const endKind = state.end.kind;
  if (endKind === "playing") {
    if (expectedEnding !== "choice") {
      issues.push({
        code: "end-invalid",
        message: `资源已触发硬失败 ${expectedEnding}，但 end 仍是 playing`,
      });
    }
    if (choice !== null) {
      issues.push({
        code: "end-invalid",
        message: "已有最终选择，但 end 仍是 playing",
      });
    }
  } else if (endKind === "failed") {
    if (expectedEnding === "choice") {
      issues.push({
        code: "end-invalid",
        message: "资源未触发硬失败，但 end 标记为 failed",
      });
    } else if (state.end.cause !== expectedEnding) {
      issues.push({
        code: "end-invalid",
        message: `硬失败原因不一致：end 为 ${state.end.cause}，资源判定为 ${expectedEnding}`,
      });
    }
    if (choice !== null) {
      issues.push({
        code: "end-invalid",
        message: "硬失败结束不应存在最终选择",
      });
    }
  } else if (endKind === "chosen") {
    if (expectedEnding !== "choice") {
      issues.push({
        code: "end-invalid",
        message: `资源已触发硬失败 ${expectedEnding}，不能标记为玩家选择结束`,
      });
    }
    if (choice === null) {
      issues.push({
        code: "end-invalid",
        message: "玩家选择结束必须存在 finalChoiceOption",
      });
    } else if (state.end.choice !== choice) {
      issues.push({
        code: "end-invalid",
        message: `结束选择与 finalChoiceOption 不一致：${state.end.choice} ≠ ${choice}`,
      });
    }
    if (nodeIndex !== IDX_C3_04) {
      issues.push({
        code: "end-invalid",
        message: "玩家选择结束只能发生在 c3-04",
      });
    }
    if (choice === "third" && !isThirdOptionUnlocked(game)) {
      issues.push({
        code: "final-choice-invalid",
        message: "finalChoiceOption 为 third，但未满足第三选项解锁条件",
      });
    }
  } else {
    issues.push({
      code: "end-invalid",
      message: `非法结束类型：${String(endKind)}`,
    });
  }

  return issues.length === 0 ? { ok: true } : { ok: false, issues };
}

export function isRunStateConsistent(state: RunState): boolean {
  return validateRunState(state).ok;
}

/** 明确拒绝不一致状态；不做任何修补。 */
export function assertRunStateConsistent(state: RunState): void {
  const result = validateRunState(state);
  if (!result.ok) {
    throw new RunStateConsistencyError(result.issues);
  }
}
