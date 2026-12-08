import { describe, expect, it } from "vitest";
import {
  DIVE_TIERS,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_RESUPPLY_CAP_KMS,
  OBSERVATION_LOCAL_MONTHS,
  PUZZLE4_EVIDENCE_TOTAL,
} from "../../config/balance";
import { elapsedMonthsFar } from "../../physics/timeDilation";
import { createInitialState } from "../state";
import type { FinalChoice, GameState } from "../types";
import {
  FORECAST_QUOTA,
  RunStateConsistencyError,
  applyRunAction,
  createInitialRunState,
  validateRunState,
  type FlightLeg,
  type RunAction,
  type RunActionResult,
  type RunRejectionReason,
  type RunState,
  type SurveyStatus,
} from "./index";

function game(overrides: Partial<GameState> = {}): GameState {
  return { ...createInitialState(), ...overrides };
}

function run(overrides: Partial<RunState> = {}): RunState {
  return { ...createInitialRunState(), ...overrides };
}

function diveRecord(tierIndex = 1): { tierIndex: number; monthsFar: number } {
  const tier = DIVE_TIERS[tierIndex];
  if (tier === undefined) throw new RangeError(`missing DIVE_TIERS[${tierIndex}]`);
  return {
    tierIndex,
    monthsFar: elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, tier.rOverRs),
  };
}

function atA105(puzzle1Solved = false, fuelKms = 5): RunState {
  return run({
    nodeId: "a1-05-why-here",
    game: game({ puzzle1Solved, fuelKms }),
  });
}

function atA106(
  status: "pending" | "inFlight" = "pending",
  fuelKms = 5,
): RunState {
  return run({
    nodeId: "a1-06-transition",
    game: game({ puzzle1Solved: true, fuelKms }),
    flights: { toWell: status, toPlanet: "pending" },
  });
}

function atB201(fuelKms = 5): RunState {
  return run({
    nodeId: "b2-01-arrival",
    game: game({ puzzle1Solved: true, fuelKms }),
    flights: { toWell: "done", toPlanet: "pending" },
  });
}

function atB202(puzzle2Done = false, fuelKms = 5): RunState {
  return run({
    nodeId: "b2-02-slingshot",
    game: game({ puzzle1Solved: true, fuelKms }),
    puzzle2Done,
    flights: { toWell: "done", toPlanet: "pending" },
  });
}

function atB204(puzzle3Done = false, fuelKms = 5): RunState {
  return run({
    nodeId: "b2-04-dive-choice",
    game: game({ puzzle1Solved: true, fuelKms }),
    puzzle2Done: true,
    puzzle3Done,
    diveRecord: puzzle3Done ? diveRecord(1) : null,
    flights: { toWell: "done", toPlanet: "pending" },
  });
}

function atB206(
  toPlanet: "pending" | "inFlight",
  fuelKms = 4,
  fuelCapKms = toPlanet === "pending"
    ? FUEL_CAP_BEFORE_RESUPPLY_KMS
    : FUEL_RESUPPLY_CAP_KMS,
): RunState {
  return run({
    nodeId: "b2-06-transition",
    game: game({
      puzzle1Solved: true,
      fuelKms,
      fuelCapKms,
    }),
    puzzle2Done: true,
    puzzle3Done: true,
    diveRecord: diveRecord(1),
    flights: { toWell: "done", toPlanet },
  });
}

function atC302(
  puzzle4Done = false,
  survey: SurveyStatus = "unselected",
): RunState {
  const base = run({
    nodeId: "c3-02-reading",
    game: game({
      puzzle1Solved: true,
      fuelCapKms: FUEL_RESUPPLY_CAP_KMS,
    }),
    puzzle2Done: true,
    puzzle3Done: true,
    diveRecord: diveRecord(1),
    flights: { toWell: "done", toPlanet: "done" },
  });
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

function atC304(overrides: Partial<GameState> = {}): RunState {
  return run({
    nodeId: "c3-04-choice",
    game: game({
      puzzle1Solved: true,
      fuelKms: 2,
      fuelCapKms: FUEL_RESUPPLY_CAP_KMS,
      cognition: 80,
      puzzle4EvidenceCorrectCount: PUZZLE4_EVIDENCE_TOTAL,
      ...overrides,
    }),
    puzzle2Done: true,
    puzzle3Done: true,
    puzzle4Done: true,
    chosenPlanetId: "planet-c",
    survey: "done",
    diveRecord: diveRecord(1),
    flights: { toWell: "done", toPlanet: "done" },
  });
}

/** 将资源已触发 stalled 的状态标记为 failed；调用方保证 fuelKms < 0.2。 */
function failed(state: RunState): RunState {
  return { ...state, end: { kind: "failed", cause: "stalled" } };
}

function accepted(state: RunState, action: RunAction): RunState {
  const result = applyRunAction(state, action);
  if (!result.ok) {
    throw new Error(`expected accepted action, got ${result.reason}`);
  }
  expect(validateRunState(result.state)).toEqual({ ok: true });
  return result.state;
}

function rejected(
  state: RunState,
  action: RunAction,
  reason: RunRejectionReason,
): void {
  const before = structuredClone(state);
  const result = applyRunAction(state, action);

  expect(result.ok).toBe(false);
  if (!result.ok) {
    expect(result.reason).toBe(reason);
    expect(result.state).toBe(state);
    expect("events" in result).toBe(false);
  }
  expect(state).toEqual(before);
}

function expectHardFailure(
  result: RunActionResult,
  cause: "stalled" | "blind" | "late",
): void {
  expect(result.ok).toBe(true);
  if (result.ok) {
    expect(result.state.end).toEqual({ kind: "failed", cause });
    expect(validateRunState(result.state)).toEqual({ ok: true });
  }
}

describe("applyRunAction 从初始状态走通真实节点顺序", () => {
  it("按节点表推进、结算两段飞行、勘测并完成第三种选择", () => {
    let state = createInitialRunState();
    expect(state.nodeId).toBe("a1-01-wake");

    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("a1-02-why-you");
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("a1-03-alarm");
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("a1-04-resources");
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("a1-05-why-here");

    state = accepted(state, { type: "chooseStar", starId: "star-b" });
    expect(state.game.puzzle1Solved).toBe(true);
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("a1-06-transition");

    state = accepted(state, { type: "beginFlight", leg: "toWell" });
    expect(state.flights.toWell).toBe("inFlight");
    state = accepted(state, { type: "completeFlight", leg: "toWell" });
    expect(state.nodeId).toBe("b2-01-arrival");
    expect(state.flights.toWell).toBe("done");

    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("b2-02-slingshot");
    state = accepted(state, { type: "chooseSlingSide", side: "west" });
    expect(state.puzzle2Done).toBe(true);
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("b2-03-observation");
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("b2-04-dive-choice");

    state = accepted(state, { type: "chooseDiveTier", tierIndex: 1 });
    expect(state.puzzle3Done).toBe(true);
    expect(state.diveRecord?.tierIndex).toBe(1);
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("b2-05-settlement");
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("b2-05b-silence");
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("b2-06-transition");

    state = accepted(state, { type: "beginFlight", leg: "toPlanet" });
    expect(state.flights.toPlanet).toBe("inFlight");
    expect(state.game.fuelCapKms).toBe(FUEL_RESUPPLY_CAP_KMS);
    state = accepted(state, { type: "completeFlight", leg: "toPlanet" });
    expect(state.nodeId).toBe("c3-01-candidates");
    expect(state.flights.toPlanet).toBe("done");

    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("c3-02-reading");
    state = accepted(state, {
      type: "choosePlanet",
      planetId: "planet-c",
      evidenceIds: ["radius", "hz", "biosig"],
    });
    expect(state.puzzle4Done).toBe(true);
    expect(state.chosenPlanetId).toBe("planet-c");
    expect(state.survey).toBe("pending");
    state = accepted(state, { type: "enterSurface" });
    expect(state.survey).toBe("inProgress");
    state = accepted(state, { type: "completeSurface" });
    expect(state.survey).toBe("done");
    expect(state.nodeId).toBe("c3-02-reading");
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("c3-03-broadcast");
    state = accepted(state, { type: "advanceStory" });
    expect(state.nodeId).toBe("c3-04-choice");

    state = accepted(state, { type: "chooseFinal", choice: "third" });

    expect(state.end).toEqual({ kind: "chosen", choice: "third" });
    expect(state.game.finalChoiceOption).toBe("third");
    expect(state.game.puzzle4EvidenceCorrectCount).toBe(PUZZLE4_EVIDENCE_TOTAL);
    // 本序列没有 flightThrust；1.7 是领域固定费用口径，不是浏览器航行耗油。
    expect(state.game.fuelKms).toBeCloseTo(1.7, 10);
    expect(state.game.cognition).toBe(90);
    expect(state.game.timeYears).toBeCloseTo(
      2 - diveRecord(1).monthsFar / 12,
      10,
    );
  });

  it("advanceStory 产生单步事件，不允许跳节点", () => {
    const result = applyRunAction(createInitialRunState(), {
      type: "advanceStory",
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.state.nodeId).toBe("a1-02-why-you");
      expect(result.events).toContainEqual({
        type: "storyAdvanced",
        from: "a1-01-wake",
        to: "a1-02-why-you",
      });
    }
  });
});

describe("谜题提交", () => {
  it("错误选星可重试，资源耗尽时进入硬失败", () => {
    let state = atA105(false, 5);
    state = accepted(state, { type: "chooseStar", starId: "star-a" });
    expect(state.game.puzzle1Solved).toBe(false);
    expect(state.game.fuelKms).toBeCloseTo(4.7, 10);
    state = accepted(state, { type: "chooseStar", starId: "star-a" });
    expect(state.game.puzzle1Solved).toBe(false);
    expect(state.game.fuelKms).toBeCloseTo(4.4, 10);
    state = accepted(state, { type: "chooseStar", starId: "star-b" });
    expect(state.game.puzzle1Solved).toBe(true);

    const lowFuel = atA105(false, 0.25);
    const result = applyRunAction(lowFuel, {
      type: "chooseStar",
      starId: "star-a",
    });
    expectHardFailure(result, "stalled");
    if (result.ok) {
      expect(result.state.game.fuelKms).toBe(0);
      expect(result.state.game.puzzle1Solved).toBe(false);
      rejected(result.state, { type: "advanceStory" }, "ended");
    }
  });

  it("重复提交和越阶段提交被拒绝且状态不变", () => {
    rejected(atA105(true), { type: "chooseStar", starId: "star-b" }, "puzzle-already-settled");
    rejected(atB202(true), { type: "chooseSlingSide", side: "west" }, "puzzle-already-settled");
    rejected(atB204(true), { type: "chooseDiveTier", tierIndex: 1 }, "puzzle-already-settled");
    rejected(
      atC302(true, "pending"),
      {
        type: "choosePlanet",
        planetId: "planet-c",
        evidenceIds: ["radius"],
      },
      "puzzle-already-settled",
    );
    rejected(atB202(false), { type: "chooseStar", starId: "star-b" }, "wrong-phase");
  });
});

describe("谜题与飞行未完成时拒绝推进", () => {
  it("谜题未完成时拒绝 advanceStory", () => {
    rejected(atA105(false), { type: "advanceStory" }, "puzzle-incomplete");
    rejected(atB202(false), { type: "advanceStory" }, "puzzle-incomplete");
    rejected(atB204(false), { type: "advanceStory" }, "puzzle-incomplete");
    rejected(atC302(false), { type: "advanceStory" }, "puzzle-incomplete");
  });

  it("飞行未完成时拒绝 advanceStory", () => {
    rejected(atA106("pending"), { type: "advanceStory" }, "flight-not-complete");
    rejected(atA106("inFlight"), { type: "advanceStory" }, "flight-not-complete");
    rejected(atB206("pending"), { type: "advanceStory" }, "flight-not-complete");
    rejected(atB206("inFlight"), { type: "advanceStory" }, "flight-not-complete");
  });

  it("最终选择节点不得继续推进", () => {
    rejected(atC304(), { type: "advanceStory" }, "final-node");
  });
});

describe("两段飞行只结算一次", () => {
  it("第一段起航成功后不能重复 beginFlight", () => {
    let state = atA106("pending", 5);
    state = accepted(state, { type: "beginFlight", leg: "toWell" });
    expect(state.game.fuelKms).toBeCloseTo(1.2, 10);
    expect(state.flights.toWell).toBe("inFlight");
    rejected(state, { type: "beginFlight", leg: "toWell" }, "flight-not-pending");

    state = accepted(state, { type: "completeFlight", leg: "toWell" });
    expect(state.nodeId).toBe("b2-01-arrival");
    rejected(state, { type: "beginFlight", leg: "toWell" }, "wrong-phase");
  });

  it("第二段起航成功后不能重复 beginFlight", () => {
    let state = atB206("pending", 4, FUEL_CAP_BEFORE_RESUPPLY_KMS);
    state = accepted(state, { type: "beginFlight", leg: "toPlanet" });
    expect(state.game.fuelCapKms).toBe(FUEL_RESUPPLY_CAP_KMS);
    expect(state.game.fuelKms).toBeCloseTo(1.4, 10);
    expect(state.flights.toPlanet).toBe("inFlight");
    rejected(state, { type: "beginFlight", leg: "toPlanet" }, "flight-not-pending");

    state = accepted(state, { type: "completeFlight", leg: "toPlanet" });
    expect(state.nodeId).toBe("c3-01-candidates");
    rejected(state, { type: "beginFlight", leg: "toPlanet" }, "wrong-phase");
  });

  it("completeFlight 只接受 inFlight 航段", () => {
    rejected(
      atA106("pending"),
      { type: "completeFlight", leg: "toWell" },
      "flight-not-in-flight",
    );
  });
});

describe("起航中途硬失败", () => {
  it("第一段 escape 触发硬失败后不再执行 approachWell", () => {
    const state = atA106("pending", 1.5);
    const result = applyRunAction(state, {
      type: "beginFlight",
      leg: "toWell",
    });
    expectHardFailure(result, "stalled");
    if (result.ok) {
      expect(result.state.game.fuelKms).toBe(0);
      expect(result.state.flights.toWell).toBe("pending");
      expect(result.state.nodeId).toBe("a1-06-transition");
      const burnedPhases = result.events
        .filter((event) => event.type === "fuelBurned")
        .map((event) => (event.type === "fuelBurned" ? event.phase : ""));
      expect(burnedPhases).toEqual(["escape"]);
    }
  });

  it("第二段 departWell 触发硬失败后不再执行 correction，并保留补给后上限", () => {
    const state = atB206("pending", 1, FUEL_CAP_BEFORE_RESUPPLY_KMS);
    const result = applyRunAction(state, {
      type: "beginFlight",
      leg: "toPlanet",
    });
    expectHardFailure(result, "stalled");
    if (result.ok) {
      expect(result.state.game.fuelKms).toBe(0);
      expect(result.state.game.fuelCapKms).toBe(FUEL_RESUPPLY_CAP_KMS);
      expect(result.state.flights.toPlanet).toBe("pending");
      expect(result.state.nodeId).toBe("b2-06-transition");
      const correctionEvents = result.events.filter(
        (event) => event.type === "fuelBurned" && event.phase === "correction",
      );
      expect(correctionEvents).toEqual([]);
    }
  });
});

describe("飞行中消耗与到达后拒绝", () => {
  it("第一段飞行中允许连续消耗，到达后拒绝", () => {
    let state = atA106("pending", 5);
    state = accepted(state, { type: "beginFlight", leg: "toWell" });
    const beforeThrust = state.game.fuelKms;

    state = accepted(state, {
      type: "flightThrust",
      leg: "toWell",
      fuelKms: 0.01,
    });
    expect(state.game.fuelKms).toBeCloseTo(beforeThrust - 0.01, 10);

    state = accepted(state, { type: "asteroidHit", leg: "toWell" });
    expect(state.game.fuelKms).toBeLessThan(beforeThrust - 0.01);

    state = accepted(state, { type: "completeFlight", leg: "toWell" });
    expect(state.nodeId).toBe("b2-01-arrival");
    rejected(
      state,
      { type: "flightThrust", leg: "toWell", fuelKms: 0.01 },
      "wrong-phase",
    );
    rejected(state, { type: "asteroidHit", leg: "toWell" }, "wrong-phase");
  });

  it("第二段飞行中允许连续消耗，到达后拒绝", () => {
    let state = atB206("pending", 4, FUEL_CAP_BEFORE_RESUPPLY_KMS);
    state = accepted(state, { type: "beginFlight", leg: "toPlanet" });
    state = accepted(state, {
      type: "flightThrust",
      leg: "toPlanet",
      fuelKms: 0.01,
    });
    state = accepted(state, { type: "asteroidHit", leg: "toPlanet" });
    state = accepted(state, { type: "completeFlight", leg: "toPlanet" });
    expect(state.nodeId).toBe("c3-01-candidates");
    rejected(
      state,
      { type: "flightThrust", leg: "toPlanet", fuelKms: 0.01 },
      "wrong-phase",
    );
  });

  it("未起航时拒绝 flightThrust", () => {
    rejected(
      atA106("pending"),
      { type: "flightThrust", leg: "toWell", fuelKms: 0.01 },
      "flight-not-in-flight",
    );
  });

  it("飞行中扣油触发硬失败时返回 failed 状态", () => {
    const state = atA106("inFlight", 0.205);
    const result = applyRunAction(state, {
      type: "flightThrust",
      leg: "toWell",
      fuelKms: 0.01,
    });
    expectHardFailure(result, "stalled");
    if (result.ok) {
      expect(result.state.game.fuelKms).toBeCloseTo(0.195, 10);
      expect(result.state.flights.toWell).toBe("inFlight");
      expect(result.state.nodeId).toBe("a1-06-transition");
    }
  });
});

describe("地表与轨道勘测", () => {
  it.each(["planet-c", "planet-b"] as const)(
    "行星 %s 必须经过 pending → inProgress → done",
    (planetId) => {
      let state = atC302(false);
      state = accepted(state, {
        type: "choosePlanet",
        planetId,
        evidenceIds: ["radius", "hz", "biosig"],
      });
      expect(state.chosenPlanetId).toBe(planetId);
      expect(state.survey).toBe("pending");
      rejected(state, { type: "advanceStory" }, "surface-incomplete");
      rejected(state, { type: "completeSurface" }, "surface-not-in-progress");

      state = accepted(state, { type: "enterSurface" });
      expect(state.survey).toBe("inProgress");
      rejected(state, { type: "advanceStory" }, "surface-incomplete");

      state = accepted(state, { type: "completeSurface" });
      expect(state.survey).toBe("done");
      expect(state.nodeId).toBe("c3-02-reading");
      rejected(state, { type: "enterSurface" }, "surface-not-pending");

      state = accepted(state, { type: "advanceStory" });
      expect(state.nodeId).toBe("c3-03-broadcast");
    },
  );
});

describe("最终选择与结束态", () => {
  it.each(["settle", "solo", "third"] as const)(
    "记录准确的最终选择 %s",
    (choice) => {
      const state = accepted(atC304(), { type: "chooseFinal", choice });
      expect(state.end).toEqual({ kind: "chosen", choice });
      expect(state.game.finalChoiceOption).toBe(choice);
    },
  );

  it("third 的燃料、认知、证据条件分别不满足时拒绝", () => {
    const variants: readonly { name: string; state: RunState }[] = [
      { name: "燃料", state: atC304({ fuelKms: 0.5 }) },
      { name: "认知", state: atC304({ cognition: 50 }) },
      {
        name: "证据",
        state: atC304({ puzzle4EvidenceCorrectCount: PUZZLE4_EVIDENCE_TOTAL - 1 }),
      },
    ];

    for (const variant of variants) {
      expect(validateRunState(variant.state)).toEqual({ ok: true });
      rejected(
        variant.state,
        { type: "chooseFinal", choice: "third" },
        "third-option-locked",
      );
    }
  });

  it("最终选择只能发生在 c3-04", () => {
    rejected(
      atB204(true),
      { type: "chooseFinal", choice: "settle" },
      "wrong-phase",
    );
  });

  it("硬失败结束态拒绝最终选择", () => {
    const failed: RunState = {
      ...atC304({ fuelKms: 0.1 }),
      end: { kind: "failed", cause: "stalled" },
    };
    expect(validateRunState(failed)).toEqual({ ok: true });
    rejected(failed, { type: "chooseFinal", choice: "settle" }, "ended");
  });

  it("结束后拒绝全部动作类型", () => {
    const state = accepted(atC304(), { type: "chooseFinal", choice: "settle" });
    const actions: readonly RunAction[] = [
      { type: "advanceStory" },
      { type: "chooseStar", starId: "star-b" },
      { type: "chooseSlingSide", side: "west" },
      { type: "chooseDiveTier", tierIndex: 1 },
      {
        type: "choosePlanet",
        planetId: "planet-c",
        evidenceIds: ["radius", "hz", "biosig"],
      },
      { type: "beginFlight", leg: "toWell" },
      { type: "completeFlight", leg: "toWell" },
      { type: "flightThrust", leg: "toWell", fuelKms: 0.01 },
      { type: "asteroidHit", leg: "toWell" },
      { type: "enterSurface" },
      { type: "completeSurface" },
      { type: "chooseFinal", choice: "settle" },
      { type: "consumeForecast" },
    ];

    // 统一结束态防护优先于节点/参数分支：即使动作在当前节点本会命中
    // wrong-phase 或重复提交，也必须先返回 ended。
    for (const action of actions) {
      rejected(state, action, "ended");
    }
  });
});

describe("结束态统一防护", () => {
  it("选星节点硬失败后拒绝选星", () => {
    const state = failed(atA105(false, 0.1));
    expect(validateRunState(state)).toEqual({ ok: true });
    rejected(state, { type: "chooseStar", starId: "star-b" }, "ended");
  });

  it("弹弓节点硬失败后拒绝正确和错误方向", () => {
    const state = failed(atB202(false, 0.1));
    expect(validateRunState(state)).toEqual({ ok: true });
    rejected(state, { type: "chooseSlingSide", side: "west" }, "ended");
    rejected(state, { type: "chooseSlingSide", side: "east" }, "ended");
  });

  it("下潜节点硬失败后拒绝下潜", () => {
    const state = failed(atB204(false, 0.1));
    expect(validateRunState(state)).toEqual({ ok: true });
    rejected(state, { type: "chooseDiveTier", tierIndex: 1 }, "ended");
  });

  it("行星节点硬失败后拒绝行星", () => {
    const base = atC302(false);
    const state = failed({ ...base, game: { ...base.game, fuelKms: 0.1 } });
    expect(validateRunState(state)).toEqual({ ok: true });
    rejected(
      state,
      {
        type: "choosePlanet",
        planetId: "planet-c",
        evidenceIds: ["radius", "hz", "biosig"],
      },
      "ended",
    );
  });

  it("起航失败后拒绝相关动作", () => {
    const result = applyRunAction(atA106("pending", 1.5), {
      type: "beginFlight",
      leg: "toWell",
    });
    expectHardFailure(result, "stalled");
    if (result.ok) {
      const actions: readonly RunAction[] = [
        { type: "beginFlight", leg: "toWell" },
        { type: "completeFlight", leg: "toWell" },
        { type: "flightThrust", leg: "toWell", fuelKms: 0.01 },
        { type: "asteroidHit", leg: "toWell" },
        { type: "advanceStory" },
      ];
      for (const action of actions) {
        rejected(result.state, action, "ended");
      }
    }
  });

  it("飞行途中失败后拒绝相关动作", () => {
    const result = applyRunAction(atA106("inFlight", 0.205), {
      type: "flightThrust",
      leg: "toWell",
      fuelKms: 0.01,
    });
    expectHardFailure(result, "stalled");
    if (result.ok) {
      const actions: readonly RunAction[] = [
        { type: "flightThrust", leg: "toWell", fuelKms: 0.01 },
        { type: "asteroidHit", leg: "toWell" },
        { type: "completeFlight", leg: "toWell" },
        { type: "advanceStory" },
      ];
      for (const action of actions) {
        rejected(result.state, action, "ended");
      }
    }
  });
});

describe("推演配额", () => {
  it("下潜选择阶段最多计数两次，且不改资源、节点或完成标记", () => {
    let state = atB204(false);
    const before = {
      game: state.game,
      nodeId: state.nodeId,
      puzzle2Done: state.puzzle2Done,
      puzzle3Done: state.puzzle3Done,
      flights: state.flights,
      survey: state.survey,
      diveRecord: state.diveRecord,
    };

    state = accepted(state, { type: "consumeForecast" });
    expect(state.forecastUsed).toBe(1);
    state = accepted(state, { type: "consumeForecast" });
    expect(state.forecastUsed).toBe(FORECAST_QUOTA);
    expect(state.game).toEqual(before.game);
    expect(state.nodeId).toBe(before.nodeId);
    expect(state.puzzle2Done).toBe(before.puzzle2Done);
    expect(state.puzzle3Done).toBe(before.puzzle3Done);
    expect(state.flights).toEqual(before.flights);
    expect(state.survey).toBe(before.survey);
    expect(state.diveRecord).toEqual(before.diveRecord);

    rejected(state, { type: "consumeForecast" }, "forecast-quota-exhausted");
  });

  it("最终选择阶段允许计数，越界后拒绝", () => {
    let state = atC304();
    expect(state.forecastUsed).toBe(0);
    state = accepted(state, { type: "consumeForecast" });
    state = accepted(state, { type: "consumeForecast" });
    expect(state.forecastUsed).toBe(FORECAST_QUOTA);
    rejected(state, { type: "consumeForecast" }, "forecast-quota-exhausted");
  });

  it("其他阶段拒绝推演", () => {
    rejected(atA105(), { type: "consumeForecast" }, "forecast-not-allowed");
    rejected(atB204(true), { type: "consumeForecast" }, "forecast-not-allowed");
    rejected(
      atC302(true, "pending"),
      { type: "consumeForecast" },
      "forecast-not-allowed",
    );
  });
});

describe("输入一致性、不可变性与非法参数", () => {
  it("输入不一致时抛 RunStateConsistencyError", () => {
    const invalid: RunState = {
      ...atA106("pending"),
      game: game({ puzzle1Solved: false }),
    };
    expect(() =>
      applyRunAction(invalid, { type: "advanceStory" }),
    ).toThrow(RunStateConsistencyError);
  });

  it("成功动作不修改输入", () => {
    const state = atA105();
    const before = structuredClone(state);
    accepted(state, { type: "chooseStar", starId: "star-b" });
    expect(state).toEqual(before);
  });

  it("异常动作不修改输入", () => {
    const state = atA105();
    const before = structuredClone(state);
    expect(() =>
      applyRunAction(state, { type: "chooseStar", starId: "star-z" }),
    ).toThrow(RangeError);
    expect(state).toEqual(before);
  });

  it("非法参数抛 RangeError，不转成业务拒绝", () => {
    expect(() =>
      applyRunAction(atA105(), { type: "chooseStar", starId: "star-z" }),
    ).toThrow(RangeError);

    expect(() =>
      applyRunAction(atC302(false), {
        type: "choosePlanet",
        planetId: "planet-z",
        evidenceIds: [],
      }),
    ).toThrow(RangeError);

    expect(() =>
      applyRunAction(atB204(false), { type: "chooseDiveTier", tierIndex: 99 }),
    ).toThrow(RangeError);

    const inFlight = accepted(atA106("pending", 5), {
      type: "beginFlight",
      leg: "toWell",
    });
    expect(() =>
      applyRunAction(inFlight, {
        type: "flightThrust",
        leg: "toWell",
        fuelKms: -0.1,
      }),
    ).toThrow(RangeError);

    expect(() =>
      applyRunAction(atC304(), {
        type: "chooseFinal",
        choice: "bogus" as FinalChoice,
      }),
    ).toThrow(RangeError);

    expect(() =>
      applyRunAction(atB202(false), {
        type: "chooseSlingSide",
        side: "north" as "east",
      }),
    ).toThrow(RangeError);

    expect(() =>
      applyRunAction(atA106("pending"), {
        type: "beginFlight",
        leg: "toMars" as FlightLeg,
      }),
    ).toThrow(RangeError);
  });
});
