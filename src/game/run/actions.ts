import { DIVE_TIERS, OBSERVATION_LOCAL_MONTHS } from "../../config/balance";
import { elapsedMonthsFar } from "../../physics/timeDilation";
import { applyAction } from "../reducer";
import { isThirdOptionUnlocked, resolveEnding } from "../resolve";
import type { Action, FinalChoice } from "../types";
import { FORECAST_QUOTA, SECOND_LEG_CORRECTION_STEPS } from "./constants";
import { derivePhase, nextStoryNode } from "./state";
import {
  RunStateConsistencyError,
  validateRunState,
  type RunStateIssue,
} from "./validate";
import {
  type FlightLeg,
  type FlightLegStatus,
  type FlightsState,
  type RunEvent,
  type RunState,
  type StoryNodeId,
} from "./types";

export type RunRejectionReason =
  | "ended"
  | "wrong-phase"
  | "puzzle-incomplete"
  | "puzzle-already-settled"
  | "flight-not-pending"
  | "flight-not-in-flight"
  | "flight-not-complete"
  | "surface-not-pending"
  | "surface-not-in-progress"
  | "surface-incomplete"
  | "final-node"
  | "final-choice-unavailable"
  | "third-option-locked"
  | "forecast-not-allowed"
  | "forecast-quota-exhausted";

export type RunAction =
  | { readonly type: "advanceStory" }
  | { readonly type: "chooseStar"; readonly starId: string }
  | { readonly type: "chooseSlingSide"; readonly side: "east" | "west" }
  | { readonly type: "chooseDiveTier"; readonly tierIndex: number }
  | {
      readonly type: "choosePlanet";
      readonly planetId: string;
      readonly evidenceIds: readonly string[];
    }
  | { readonly type: "beginFlight"; readonly leg: FlightLeg }
  | { readonly type: "completeFlight"; readonly leg: FlightLeg }
  | { readonly type: "flightThrust"; readonly leg: FlightLeg; readonly fuelKms: number }
  | { readonly type: "asteroidHit"; readonly leg: FlightLeg }
  | { readonly type: "enterSurface" }
  | { readonly type: "completeSurface" }
  | { readonly type: "chooseFinal"; readonly choice: FinalChoice }
  | { readonly type: "consumeForecast" };

export type RunActionResult =
  | { readonly ok: true; readonly state: RunState; readonly events: readonly RunEvent[] }
  | { readonly ok: false; readonly state: RunState; readonly reason: RunRejectionReason };

export class RunStateSettlementError extends Error {
  readonly issues: readonly RunStateIssue[];

  constructor(issues: readonly RunStateIssue[]) {
    super(
      `RunState 结算结果不一致：${issues.map((issue) => `${issue.code}: ${issue.message}`).join("；")}`,
    );
    this.name = "RunStateSettlementError";
    this.issues = issues;
  }
}

function assertInputConsistent(state: RunState): void {
  const result = validateRunState(state);
  if (!result.ok) {
    throw new RunStateConsistencyError(result.issues);
  }
}

function withDerivedEnd(state: RunState): RunState {
  const ending = resolveEnding(state.game);
  if (ending !== "choice") {
    return { ...state, end: { kind: "failed", cause: ending } };
  }
  const choice = state.game.finalChoiceOption;
  if (choice !== null) {
    return { ...state, end: { kind: "chosen", choice } };
  }
  return { ...state, end: { kind: "playing" } };
}

function accept(state: RunState, events: readonly RunEvent[]): RunActionResult {
  const finalized = withDerivedEnd(state);
  const result = validateRunState(finalized);
  if (!result.ok) {
    throw new RunStateSettlementError(result.issues);
  }
  return { ok: true, state: finalized, events };
}

function reject(state: RunState, reason: RunRejectionReason): RunActionResult {
  return { ok: false, state, reason };
}

function entryNode(leg: FlightLeg): StoryNodeId {
  return leg === "toWell" ? "a1-06-transition" : "b2-06-transition";
}

function arrivalNode(leg: FlightLeg): StoryNodeId {
  return leg === "toWell" ? "b2-01-arrival" : "c3-01-candidates";
}

function assertFlightLeg(leg: FlightLeg): void {
  if (leg !== "toWell" && leg !== "toPlanet") {
    throw new RangeError(`invalid flight leg: ${String(leg)}`);
  }
}

function setFlightStatus(
  flights: FlightsState,
  leg: FlightLeg,
  status: FlightLegStatus,
): FlightsState {
  return leg === "toWell"
    ? { ...flights, toWell: status }
    : { ...flights, toPlanet: status };
}

function flightSteps(leg: FlightLeg): Action[] {
  if (leg === "toWell") {
    return [
      { type: "burn", phase: "escape" },
      { type: "burn", phase: "approachWell" },
    ];
  }

  const steps: Action[] = [
    { type: "resupply" },
    { type: "burn", phase: "departWell" },
  ];
  for (let index = 0; index < SECOND_LEG_CORRECTION_STEPS; index += 1) {
    steps.push({ type: "burn", phase: "correction" });
  }
  return steps;
}

/**
 * 独立领域动作入口（纯函数）。
 *
 * - 输入先通过 validateRunState；不一致直接抛 RunStateConsistencyError。
 * - 顺序是“输入一致性 → 结束态 → 动作参数/阶段”。已结束状态先返回 ended，
 *   不进入参数校验；因此结束态验收必须使用合法参数，不能把 RangeError
 *   当成 ended 拒绝。未结束状态的非法参数仍抛 RangeError。
 * - 业务拒绝返回 ok=false、原状态和原因，不产生事件。
 * - 非法参数继续抛 RangeError。
 * - 成功结果再次通过 validateRunState；失败则抛 RunStateSettlementError。
 * - 成功、拒绝和异常都不修改输入。
 */
export function applyRunAction(state: RunState, action: RunAction): RunActionResult {
  assertInputConsistent(state);

  // 统一结束态防护：先于所有节点/参数分支。
  // 已结束状态只能返回 ended，不能进入结算分支，也不能被动作重新推导回 playing。
  if (state.end.kind !== "playing") {
    return reject(state, "ended");
  }

  switch (action.type) {
    case "advanceStory": {
      const phase = derivePhase(state);
      if (phase === "puzzle1" || phase === "puzzle2" || phase === "puzzle3" || phase === "puzzle4") {
        return reject(state, "puzzle-incomplete");
      }
      if (phase === "flightToWell" || phase === "flightToPlanet") {
        return reject(state, "flight-not-complete");
      }
      if (phase === "surfacePending" || phase === "surface") {
        return reject(state, "surface-incomplete");
      }
      if (phase === "finalChoice") {
        return reject(state, "final-node");
      }

      const next = nextStoryNode(state.nodeId);
      if (next === null) {
        return reject(state, "final-node");
      }
      return accept(
        { ...state, nodeId: next },
        [{ type: "storyAdvanced", from: state.nodeId, to: next }],
      );
    }

    case "chooseStar": {
      if (state.nodeId !== "a1-05-why-here") {
        return reject(state, "wrong-phase");
      }
      if (state.game.puzzle1Solved) {
        return reject(state, "puzzle-already-settled");
      }
      const result = applyAction(state.game, {
        type: "chooseStar",
        starId: action.starId,
      });
      return accept({ ...state, game: result.state }, result.events);
    }

    case "chooseSlingSide": {
      if (action.side !== "east" && action.side !== "west") {
        throw new RangeError(`invalid sling side: ${String(action.side)}`);
      }
      if (state.nodeId !== "b2-02-slingshot") {
        return reject(state, "wrong-phase");
      }
      if (state.puzzle2Done) {
        return reject(state, "puzzle-already-settled");
      }
      const result = applyAction(state.game, {
        type: "chooseSlingSide",
        side: action.side,
      });
      return accept(
        { ...state, game: result.state, puzzle2Done: true },
        result.events,
      );
    }

    case "chooseDiveTier": {
      if (state.nodeId !== "b2-04-dive-choice") {
        return reject(state, "wrong-phase");
      }
      if (state.puzzle3Done) {
        return reject(state, "puzzle-already-settled");
      }
      const tier = DIVE_TIERS[action.tierIndex];
      if (tier === undefined) {
        throw new RangeError(`tierIndex out of range: ${action.tierIndex}`);
      }
      const result = applyAction(state.game, {
        type: "chooseDiveTier",
        tierIndex: action.tierIndex,
      });
      const monthsFar = elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, tier.rOverRs);
      return accept(
        {
          ...state,
          game: result.state,
          puzzle3Done: true,
          diveRecord: { tierIndex: action.tierIndex, monthsFar },
        },
        result.events,
      );
    }

    case "choosePlanet": {
      if (state.nodeId !== "c3-02-reading") {
        return reject(state, "wrong-phase");
      }
      if (state.puzzle4Done) {
        return reject(state, "puzzle-already-settled");
      }
      const result = applyAction(state.game, {
        type: "choosePlanet",
        planetId: action.planetId,
        evidenceIds: [...action.evidenceIds],
      });
      return accept(
        {
          ...state,
          game: result.state,
          puzzle4Done: true,
          chosenPlanetId: action.planetId,
          survey: "pending",
        },
        result.events,
      );
    }

    case "beginFlight": {
      assertFlightLeg(action.leg);
      if (state.nodeId !== entryNode(action.leg)) {
        return reject(state, "wrong-phase");
      }
      if (state.flights[action.leg] !== "pending") {
        return reject(state, "flight-not-pending");
      }

      let working = state;
      const events: RunEvent[] = [];
      for (const step of flightSteps(action.leg)) {
        const result = applyAction(working.game, step);
        working = { ...working, game: result.state };
        events.push(...result.events);

        const ending = resolveEnding(working.game);
        if (ending !== "choice") {
          return accept(
            { ...working, end: { kind: "failed", cause: ending } },
            events,
          );
        }
      }

      const next: RunState = {
        ...working,
        flights: setFlightStatus(working.flights, action.leg, "inFlight"),
      };
      return accept(next, [...events, { type: "flightBegan", leg: action.leg }]);
    }

    case "completeFlight": {
      assertFlightLeg(action.leg);
      if (state.nodeId !== entryNode(action.leg)) {
        return reject(state, "wrong-phase");
      }
      if (state.flights[action.leg] !== "inFlight") {
        return reject(state, "flight-not-in-flight");
      }

      const nodeId = arrivalNode(action.leg);
      return accept(
        {
          ...state,
          nodeId,
          flights: setFlightStatus(state.flights, action.leg, "done"),
        },
        [{ type: "flightCompleted", leg: action.leg, nodeId }],
      );
    }

    case "flightThrust": {
      assertFlightLeg(action.leg);
      if (state.nodeId !== entryNode(action.leg)) {
        return reject(state, "wrong-phase");
      }
      if (state.flights[action.leg] !== "inFlight") {
        return reject(state, "flight-not-in-flight");
      }

      const result = applyAction(state.game, {
        type: "flightThrust",
        fuelKms: action.fuelKms,
      });
      return accept({ ...state, game: result.state }, result.events);
    }

    case "asteroidHit": {
      assertFlightLeg(action.leg);
      if (state.nodeId !== entryNode(action.leg)) {
        return reject(state, "wrong-phase");
      }
      if (state.flights[action.leg] !== "inFlight") {
        return reject(state, "flight-not-in-flight");
      }

      const result = applyAction(state.game, { type: "asteroidHit" });
      return accept({ ...state, game: result.state }, result.events);
    }

    case "enterSurface": {
      if (state.nodeId !== "c3-02-reading") {
        return reject(state, "wrong-phase");
      }
      if (!state.puzzle4Done) {
        return reject(state, "puzzle-incomplete");
      }
      if (state.survey !== "pending") {
        return reject(state, "surface-not-pending");
      }
      return accept({ ...state, survey: "inProgress" }, [
        { type: "surfaceEntered" },
      ]);
    }

    case "completeSurface": {
      if (state.nodeId !== "c3-02-reading") {
        return reject(state, "wrong-phase");
      }
      if (state.survey !== "inProgress") {
        return reject(state, "surface-not-in-progress");
      }
      return accept({ ...state, survey: "done" }, [
        { type: "surfaceCompleted" },
      ]);
    }

    case "chooseFinal": {
      if (
        action.choice !== "settle" &&
        action.choice !== "solo" &&
        action.choice !== "third"
      ) {
        throw new RangeError(`invalid final choice: ${String(action.choice)}`);
      }
      if (state.nodeId !== "c3-04-choice") {
        return reject(state, "wrong-phase");
      }
      if (resolveEnding(state.game) !== "choice") {
        return reject(state, "final-choice-unavailable");
      }
      if (action.choice === "third" && !isThirdOptionUnlocked(state.game)) {
        return reject(state, "third-option-locked");
      }

      const result = applyAction(state.game, {
        type: "chooseFinal",
        choice: action.choice,
      });
      return accept({ ...state, game: result.state }, result.events);
    }

    case "consumeForecast": {
      const phase = derivePhase(state);
      if (phase !== "puzzle3" && phase !== "finalChoice") {
        return reject(state, "forecast-not-allowed");
      }
      if (state.forecastUsed >= FORECAST_QUOTA) {
        return reject(state, "forecast-quota-exhausted");
      }

      const used = state.forecastUsed + 1;
      return accept({ ...state, forecastUsed: used }, [
        { type: "forecastConsumed", used },
      ]);
    }

    default: {
      const exhaustive: never = action;
      throw new Error(`Unsupported run action: ${String(exhaustive)}`);
    }
  }
}
