import { HOST_STAR_MASS_OVER_SUN, PLANETS, ROCKY_RADIUS_RATIO_MAX, STARS } from "./fixtures";
import { R_SUN_M } from "../../physics/constants";
import { habitableZoneAu } from "../../physics/habitableZone";
import { luminosityOverSun } from "../../physics/luminosity";
import { spectralClassOf } from "../../physics/spectralClass";
import { orbitalPeriodYears } from "../../physics/transit";
import type { GameEvent, GameState } from "../types";

/** 依据编号：radius ↔ ①半径比；hz ↔ ②宜居带；biosig ↔ ③O₂+CH₄ */
const EVIDENCE_IDS = ["radius", "hz", "biosig"] as const;
export type EvidenceId = (typeof EVIDENCE_IDS)[number];

function isEvidenceId(value: string): value is EvidenceId {
  return (EVIDENCE_IDS as readonly string[]).includes(value);
}

/**
 * 谜题 4 选行星结算（SPEC §五 谜题 4）。
 * 三条判定全部现算，不查表：
 *   ① 半径比 < ROCKY_RADIUS_RATIO_MAX
 *   ② 轨道周期落在宿主宜居带对应的周期区间内
 *      （宿主从 STARS 里按光谱型 G 现找，不写死下标；
 *       P = a^1.5/√M 单调，故「a 在宜居带内」等价于「P 在宜居带周期区间内」）
 *   ③ O₂ 与 CH₄ 同时存在
 * evidence 逐项验真：勾了几条真的就记几分（重复项去重，未知项忽略）。
 * 纯函数：不修改入参。
 */
export function settlePlanetChoice(
  state: GameState,
  planetId: string,
  evidenceIds: string[],
): { state: GameState; events: GameEvent[] } {
  const planet = PLANETS.find((candidate) => candidate.id === planetId);
  if (planet === undefined) {
    throw new RangeError(`unknown planetId: ${planetId}`);
  }

  const hostStar = STARS.find((star) => spectralClassOf(star.temperatureK) === "G");
  if (hostStar === undefined) {
    throw new Error("fixtures 中缺少 G 型宿主恒星");
  }

  const radiusRatio = planet.planetRadiusM / R_SUN_M;
  const radiusOk = radiusRatio < ROCKY_RADIUS_RATIO_MAX;

  const zone = habitableZoneAu(
    luminosityOverSun(hostStar.radiusOverSun, hostStar.temperatureK),
  );
  const innerPeriodYears = orbitalPeriodYears(zone.innerAu, HOST_STAR_MASS_OVER_SUN);
  const outerPeriodYears = orbitalPeriodYears(zone.outerAu, HOST_STAR_MASS_OVER_SUN);
  const hzOk =
    planet.periodYears >= innerPeriodYears && planet.periodYears <= outerPeriodYears;

  const biosigOk = planet.hasO2 && planet.hasCh4;

  const evidenceTruth: Record<EvidenceId, boolean> = {
    radius: radiusOk,
    hz: hzOk,
    biosig: biosigOk,
  };

  const selected = new Set(evidenceIds.filter(isEvidenceId));
  let correctCount = 0;
  for (const id of selected) {
    if (evidenceTruth[id]) {
      correctCount += 1;
    }
  }

  return {
    state: { ...state, puzzle4EvidenceCorrectCount: correctCount },
    events: [{ type: "planetChosen", planetId, evidenceCorrectCount: correctCount }],
  };
}
