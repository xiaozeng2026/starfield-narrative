import { describe, expect, it } from "vitest";
import { ACT1_LINES } from "../../../content/act1";
import { ACT2_LINES } from "../../../content/act2";
import { ACT3_LINES } from "../../../content/act3";
import {
  DIVE_TIERS,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_RESUPPLY_CAP_KMS,
  OBSERVATION_LOCAL_MONTHS,
  PUZZLE4_EVIDENCE_TOTAL,
  TIME_INITIAL_YEARS,
} from "../../config/balance";
import { elapsedMonthsFar } from "../../physics/timeDilation";
import { createInitialState } from "../state";
import type { GameState } from "../types";
import {
  RunStateConsistencyError,
  STORY_NODES,
  assertRunStateConsistent,
  createInitialRunState,
  derivePhase,
  validateRunState,
  type DiveRecord,
  type FlightLegStatus,
  type RunPhase,
  type RunState,
  type RunStateIssueCode,
  type StoryNodeId,
  type SurveyStatus,
} from "./index";

function game(overrides: Partial<GameState> = {}): GameState {
  return { ...createInitialState(), ...overrides };
}

function run(overrides: Partial<RunState> = {}): RunState {
  return { ...createInitialRunState(), ...overrides };
}

function diveRecord(tierIndex: number): DiveRecord {
  const tier = DIVE_TIERS[tierIndex];
  if (tier === undefined) throw new RangeError(`missing DIVE_TIERS[${tierIndex}]`);
  return {
    tierIndex,
    monthsFar: elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, tier.rOverRs),
  };
}

function atA105(puzzle1Solved = false): RunState {
  return run({
    nodeId: "a1-05-why-here",
    game: game({ puzzle1Solved }),
  });
}

function atA106(toWell: FlightLegStatus): RunState {
  return run({
    nodeId: "a1-06-transition",
    game: game({ puzzle1Solved: true }),
    flights: { toWell, toPlanet: "pending" },
  });
}

function atB201(): RunState {
  return run({
    nodeId: "b2-01-arrival",
    game: game({ puzzle1Solved: true }),
    flights: { toWell: "done", toPlanet: "pending" },
  });
}

function atB202(puzzle2Done = false): RunState {
  return run({
    nodeId: "b2-02-slingshot",
    game: game({ puzzle1Solved: true }),
    puzzle2Done,
    flights: { toWell: "done", toPlanet: "pending" },
  });
}

function atB203(): RunState {
  return { ...atB202(true), nodeId: "b2-03-observation" };
}

function atB204(puzzle3Done = false): RunState {
  return run({
    nodeId: "b2-04-dive-choice",
    game: game({ puzzle1Solved: true }),
    puzzle2Done: true,
    puzzle3Done,
    diveRecord: puzzle3Done ? diveRecord(1) : null,
    flights: { toWell: "done", toPlanet: "pending" },
  });
}

function atB205(): RunState {
  return run({
    nodeId: "b2-05-settlement",
    game: game({ puzzle1Solved: true }),
    puzzle2Done: true,
    puzzle3Done: true,
    diveRecord: diveRecord(1),
    flights: { toWell: "done", toPlanet: "pending" },
  });
}

function atB206(toPlanet: FlightLegStatus): RunState {
  return {
    ...atB205(),
    nodeId: "b2-06-transition",
    game: {
      ...atB205().game,
      fuelCapKms:
        toPlanet === "pending" ? FUEL_CAP_BEFORE_RESUPPLY_KMS : FUEL_RESUPPLY_CAP_KMS,
    },
    flights: { toWell: "done", toPlanet },
  };
}

function atC301(): RunState {
  return {
    ...atB205(),
    nodeId: "c3-01-candidates",
    game: { ...atB205().game, fuelCapKms: FUEL_RESUPPLY_CAP_KMS },
    flights: { toWell: "done", toPlanet: "done" },
  };
}

function atC302(
  puzzle4Done = false,
  survey: SurveyStatus = "unselected",
): RunState {
  const base: RunState = {
    ...atB205(),
    nodeId: "c3-02-reading",
    game: { ...atB205().game, fuelCapKms: FUEL_RESUPPLY_CAP_KMS },
    flights: { toWell: "done", toPlanet: "done" },
  };
  if (!puzzle4Done) {
    return {
      ...base,
      puzzle4Done: false,
      chosenPlanetId: null,
      survey: "unselected",
    };
  }
  return {
    ...base,
    puzzle4Done: true,
    chosenPlanetId: "planet-c",
    survey,
  };
}

function atC303(): RunState {
  return { ...atC302(true, "done"), nodeId: "c3-03-broadcast" };
}

function atC304(): RunState {
  return { ...atC302(true, "done"), nodeId: "c3-04-choice" };
}

function failedAtB205(): RunState {
  const base = atB205();
  return {
    ...base,
    game: { ...base.game, fuelKms: 0.1 },
    end: { kind: "failed", cause: "stalled" },
  };
}

function chosenAtC304(): RunState {
  const base = atC304();
  return {
    ...base,
    game: {
      ...base.game,
      fuelKms: 2.0,
      cognition: 80,
      puzzle4EvidenceCorrectCount: PUZZLE4_EVIDENCE_TOTAL,
      finalChoiceOption: "third",
    },
    end: { kind: "chosen", choice: "third" },
  };
}

function expectIssue(state: RunState, code: RunStateIssueCode): void {
  const result = validateRunState(state);
  if (result.ok) {
    throw new Error(`expected invalid state, but validation passed: ${JSON.stringify(state)}`);
  }
  expect(result.issues.map((issue) => issue.code)).toContain(code);
}

describe("RunState 初始状态", () => {
  it("资源直接复用 createInitialState()，初始状态一致", () => {
    const state = createInitialRunState();

    expect(state.nodeId).toBe("a1-01-wake");
    expect(state.game).toEqual(createInitialState());
    expect(state.flights).toEqual({ toWell: "pending", toPlanet: "pending" });
    expect(state.survey).toBe("unselected");
    expect(state.end).toEqual({ kind: "playing" });
    expect(validateRunState(state)).toEqual({ ok: true });
    expect(derivePhase(state)).toBe("story");
  });
});

describe("稳定节点顺序", () => {
  it("与三幕剧情的连续 id 分组顺序一致", () => {
    const contentIds = [...ACT1_LINES, ...ACT2_LINES, ...ACT3_LINES]
      .filter((line, index, lines) => index === 0 || lines[index - 1]?.id !== line.id)
      .map((line) => line.id);

    expect(contentIds).toEqual([...STORY_NODES]);
    expect(STORY_NODES).toHaveLength(17);
  });
});

describe("阶段推导", () => {
  const cases: readonly { name: string; state: RunState; phase: RunPhase }[] = [
    { name: "a1-05 未解", state: atA105(false), phase: "puzzle1" },
    { name: "a1-05 已解", state: atA105(true), phase: "story" },
    { name: "a1-06 待起航", state: atA106("pending"), phase: "flightToWell" },
    { name: "a1-06 飞行中", state: atA106("inFlight"), phase: "flightToWell" },
    { name: "b2-01 到达", state: atB201(), phase: "story" },
    { name: "b2-02 未解", state: atB202(false), phase: "puzzle2" },
    { name: "b2-02 已解", state: atB202(true), phase: "story" },
    { name: "b2-03 观测", state: atB203(), phase: "story" },
    { name: "b2-04 未解", state: atB204(false), phase: "puzzle3" },
    { name: "b2-04 已解", state: atB204(true), phase: "story" },
    { name: "b2-06 待起航", state: atB206("pending"), phase: "flightToPlanet" },
    { name: "b2-06 飞行中", state: atB206("inFlight"), phase: "flightToPlanet" },
    { name: "c3-01 到达", state: atC301(), phase: "story" },
    { name: "c3-02 谜题 4 未完成", state: atC302(false), phase: "puzzle4" },
    { name: "c3-02 待进入勘测", state: atC302(true, "pending"), phase: "surfacePending" },
    { name: "c3-02 勘测中", state: atC302(true, "inProgress"), phase: "surface" },
    { name: "c3-02 勘测完成", state: atC302(true, "done"), phase: "story" },
    { name: "c3-03 广播", state: atC303(), phase: "story" },
    { name: "c3-04 最终抉择", state: atC304(), phase: "finalChoice" },
    { name: "硬失败结束", state: failedAtB205(), phase: "failed" },
    { name: "玩家选择结束", state: chosenAtC304(), phase: "chosen" },
  ];

  it.each(cases)("$name → $phase", ({ state, phase }) => {
    expect(derivePhase(state)).toBe(phase);
  });
});

describe("合法状态与合法过渡", () => {
  it("接受初始状态", () => {
    expect(validateRunState(createInitialRunState())).toEqual({ ok: true });
  });

  it("接受已选行星、尚未完成勘测的过渡状态", () => {
    expect(validateRunState(atC302(true, "pending"))).toEqual({ ok: true });
    expect(validateRunState(atC302(true, "inProgress"))).toEqual({ ok: true });
  });

  it("接受谜题完成后仍停在谜题节点", () => {
    expect(validateRunState(atA105(true))).toEqual({ ok: true });
    expect(validateRunState(atB202(true))).toEqual({ ok: true });
    expect(validateRunState(atB204(true))).toEqual({ ok: true });
  });

  it("接受两段飞行完成后的到达节点", () => {
    expect(validateRunState(atB201())).toEqual({ ok: true });
    expect(validateRunState(atC301())).toEqual({ ok: true });
  });

  it("接受勘测完成、尚未推进的 c3-02", () => {
    expect(validateRunState(atC302(true, "done"))).toEqual({ ok: true });
  });

  it("接受硬失败且没有最终选择", () => {
    expect(validateRunState(failedAtB205())).toEqual({ ok: true });
  });

  it("接受下潜未完成且没有记录", () => {
    expect(validateRunState(atB204(false))).toEqual({ ok: true });
  });

  it("接受下潜完成且记录正确", () => {
    expect(validateRunState(atB204(true))).toEqual({ ok: true });
  });

  it("接受第二段起航前的补给前上限", () => {
    expect(validateRunState(atB201())).toEqual({ ok: true });
  });

  it("接受第二段起航后及到达后的补给后上限", () => {
    expect(validateRunState(atB206("inFlight"))).toEqual({ ok: true });
    expect(validateRunState(atC301())).toEqual({ ok: true });
  });

  it("接受补给后扣费触发燃料硬失败的合法结束状态", () => {
    const base = atB206("pending");
    const state: RunState = {
      ...base,
      game: {
        ...base.game,
        fuelCapKms: FUEL_RESUPPLY_CAP_KMS,
        fuelKms: 0.1,
      },
      end: { kind: "failed", cause: "stalled" },
    };

    expect(validateRunState(state)).toEqual({ ok: true });
  });

  it("接受谜题 4 完成但依据得分为零", () => {
    const state = atC302(true, "pending");
    expect(state.game.puzzle4EvidenceCorrectCount).toBe(0);
    expect(validateRunState(state)).toEqual({ ok: true });
  });

  it("接受 third 满足解锁条件的选择结束", () => {
    expect(validateRunState(chosenAtC304())).toEqual({ ok: true });
  });
});

describe("一致性检查拒绝矛盾组合", () => {
  it("拒绝未知剧情节点", () => {
    expectIssue(
      { ...atA105(), nodeId: "unknown-node" as StoryNodeId },
      "node-invalid",
    );
  });

  it("拒绝未知目标行星", () => {
    expectIssue(
      { ...atC302(true, "pending"), chosenPlanetId: "planet-z" },
      "planet-invalid",
    );
  });

  it("拒绝未选行星却完成勘测", () => {
    expectIssue(
      { ...atC302(true, "done"), chosenPlanetId: null },
      "survey-invalid",
    );
  });

  it("拒绝谜题完成情况与节点进度矛盾", () => {
    expectIssue(
      { ...atA106("pending"), game: game({ puzzle1Solved: false }) },
      "puzzle-progress-invalid",
    );
    expectIssue({ ...atB203(), puzzle2Done: false }, "puzzle-progress-invalid");
  });

  it("拒绝飞行标记与节点矛盾", () => {
    expectIssue(
      { ...atB201(), flights: { toWell: "pending", toPlanet: "pending" } },
      "flight-invalid",
    );
    expectIssue(
      { ...atA106("pending"), flights: { toWell: "done", toPlanet: "pending" } },
      "flight-invalid",
    );
    expectIssue(
      { ...atB205(), flights: { toWell: "done", toPlanet: "inFlight" } },
      "flight-invalid",
    );
  });

  it("拒绝下潜完成标记与记录矛盾", () => {
    expectIssue({ ...atB204(true), diveRecord: null }, "dive-invalid");
    expectIssue(
      { ...atB204(false), diveRecord: diveRecord(1) },
      "dive-invalid",
    );
    expectIssue(
      {
        ...atB204(true),
        diveRecord: { tierIndex: 1, monthsFar: 0 },
      },
      "dive-invalid",
    );
  });

  it("拒绝推演配额越界", () => {
    expectIssue({ ...atB204(true), forecastUsed: 3 }, "forecast-invalid");
  });

  it("拒绝第二段起航前使用补给后上限", () => {
    const base = atB201();
    expectIssue(
      {
        ...base,
        game: { ...base.game, fuelCapKms: FUEL_RESUPPLY_CAP_KMS },
      },
      "resource-invalid",
    );
  });

  it("拒绝第二段起航入口仍在 playing 却使用补给后上限", () => {
    const base = atB206("pending");
    expectIssue(
      {
        ...base,
        game: { ...base.game, fuelCapKms: FUEL_RESUPPLY_CAP_KMS },
      },
      "resource-invalid",
    );
  });

  it("拒绝第二段已起航却仍使用补给前上限", () => {
    const base = atB206("inFlight");
    expectIssue(
      {
        ...base,
        game: { ...base.game, fuelCapKms: FUEL_CAP_BEFORE_RESUPPLY_KMS },
      },
      "resource-invalid",
    );
  });

  it("拒绝第二段到达后仍使用补给前上限", () => {
    const base = atC301();
    expectIssue(
      {
        ...base,
        game: { ...base.game, fuelCapKms: FUEL_CAP_BEFORE_RESUPPLY_KMS },
      },
      "resource-invalid",
    );
  });

  it("拒绝谜题 4 未提交但依据正确计数非零", () => {
    const base = atC302(false);
    expectIssue(
      {
        ...base,
        game: { ...base.game, puzzle4EvidenceCorrectCount: 1 },
      },
      "puzzle-progress-invalid",
    );
  });

  it("拒绝资源非有限或越界", () => {
    expectIssue({ ...atA105(), game: game({ fuelKms: Number.NaN }) }, "resource-invalid");
    expectIssue(
      { ...atA105(), game: game({ timeYears: TIME_INITIAL_YEARS + 0.1 }) },
      "resource-invalid",
    );
    expectIssue({ ...atA105(), game: game({ cognition: 101 }) }, "resource-invalid");
    expectIssue({ ...atA105(), game: game({ fuelKms: 8 }) }, "resource-invalid");
  });

  it("拒绝硬失败仍标记为 playing", () => {
    const base = atB205();
    expectIssue(
      { ...base, game: { ...base.game, fuelKms: 0.1 } },
      "end-invalid",
    );
  });

  it("拒绝硬失败结束仍带最终选择", () => {
    const base = failedAtB205();
    expectIssue(
      { ...base, game: { ...base.game, finalChoiceOption: "settle" } },
      "end-invalid",
    );
  });

  it("拒绝玩家选择结束缺少最终选择", () => {
    expectIssue(
      { ...atC304(), end: { kind: "chosen", choice: "settle" } },
      "end-invalid",
    );
  });

  it("拒绝玩家选择与最终选择不一致", () => {
    const base = atC304();
    expectIssue(
      {
        ...base,
        game: { ...base.game, finalChoiceOption: "settle" },
        end: { kind: "chosen", choice: "solo" },
      },
      "end-invalid",
    );
  });

  it("拒绝未解锁的 third 选择结束", () => {
    const base = chosenAtC304();
    expectIssue(
      { ...base, game: { ...base.game, fuelKms: 0.5 } },
      "final-choice-invalid",
    );
  });

  it("拒绝不在 c3-04 的玩家选择结束", () => {
    const base = atB205();
    expectIssue(
      {
        ...base,
        game: { ...base.game, finalChoiceOption: "settle" },
        end: { kind: "chosen", choice: "settle" },
      },
      "end-invalid",
    );
  });
});

describe("推导与检查不修改输入", () => {
  it("derivePhase / validateRunState / assertRunStateConsistent 都只读", () => {
    const state = atC302(true, "pending");
    const snapshot = structuredClone(state);

    expect(derivePhase(state)).toBe("surfacePending");
    expect(validateRunState(state)).toEqual({ ok: true });
    assertRunStateConsistent(state);

    expect(state).toEqual(snapshot);
  });

  it("不一致状态由 assertRunStateConsistent 明确拒绝", () => {
    const invalid: RunState = {
      ...atA106("pending"),
      game: game({ puzzle1Solved: false }),
    };

    expect(() => assertRunStateConsistent(invalid)).toThrow(RunStateConsistencyError);
  });
});
