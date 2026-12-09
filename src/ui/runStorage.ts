import { DIVE_TIERS, OBSERVATION_LOCAL_MONTHS } from "../config/balance";
import {
  STORY_NODES,
  validateRunState,
  type DiveRecord,
  type FlightLegStatus,
  type RunState,
  type StoryNodeId,
  type SurveyStatus,
} from "../game/run";
import { resolveEnding } from "../game/resolve";
import { elapsedMonthsFar } from "../physics/timeDilation";
import { sanitizePlanetName } from "./sanitize";
import {
  STORAGE_KEY as LEGACY_V1_STORAGE_KEY,
  validateSavedRun as validateLegacyV1,
  type SavedDepth,
  type SavedRun as LegacySavedRunV1,
  type StorageLike,
} from "./storage";

/**
 * R4(4B) + R5 规范存档编解码、跨字段一致性校验与旧版 sfs:v1 迁移。
 *
 * 设计红线：
 * 1. 新档键名 sfs:v2，显式记录 schemaVersion=2、contentVersion、完整 RunState（含 nodeId、
 *    flights.toWell/toPlanet、puzzleDone、survey、diveRecord、forecastUsed、end）与表现偏好；
 * 2. 读取顺序严格为：解析 JSON → 纯对象/原型污染检查 → 版本与结构校验 → 领域 validateRunState
 *    跨字段一致性校验 → 恢复；
 * 3. 旧版 sfs:v1 处于飞行入口节点（a1-06 / b2-06）时无法唯一判定固定起航费是否已扣，
 *    返回 legacyAmbiguous 并保留原档，绝不猜测、不自动补扣、不静默清档；
 * 4. 损坏或不支持版本同样不以猜测状态覆盖原档，保留原始文本供导出后由用户确认重开；
 * 5. saveRunArchive 明确返回成败结果，供界面提示「本次进度未保存」且不打断当前体验。
 */

export const RUN_STORAGE_KEY = "sfs:v2";
export const RUN_SCHEMA_VERSION = 2;
export const RUN_CONTENT_VERSION = "1.1.0";

export interface SavedRunV2 {
  readonly schemaVersion: typeof RUN_SCHEMA_VERSION;
  readonly contentVersion: string;
  readonly run: RunState;
  readonly depth: SavedDepth;
  readonly customPlanetName: string | null;
}

export type RunArchiveLoadResult =
  | { readonly kind: "ok"; readonly saved: SavedRunV2; readonly migratedFromV1: boolean }
  | { readonly kind: "empty" }
  | { readonly kind: "legacyAmbiguous"; readonly rawJson: string; readonly reason: string }
  | {
      readonly kind: "migrationWriteFailed";
      readonly rawJson: string;
      readonly reason: string;
    }
  | { readonly kind: "unsupportedVersion"; readonly rawJson: string; readonly version: unknown }
  | { readonly kind: "corrupted"; readonly rawJson: string | null; readonly reason: string };

export type RunArchiveSaveResult =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "unavailable" | "write-failed" };

const POLLUTION_KEYS: readonly string[] = ["__proto__", "constructor", "prototype"];
const DIVE_MONTHS_TOLERANCE = 0.08;

/**
 * sfs:v1 历史固定节点顺序表（下标 0..16）。
 * 迁移时只查此固定表，不临时依赖当前剧情数组下标。
 */
const LEGACY_V1_NODE_TABLE: readonly StoryNodeId[] = [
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
];

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function containsPollutionDeep(value: unknown, depth = 0): boolean {
  if (depth > 8 || value === null || typeof value !== "object") return false;
  if (Array.isArray(value)) {
    return value.some((item) => containsPollutionDeep(item, depth + 1));
  }
  if (!isPlainRecord(value)) return true;
  if (POLLUTION_KEYS.some((key) => hasOwn(value, key))) return true;
  for (const key of Object.keys(value)) {
    if (containsPollutionDeep(value[key], depth + 1)) return true;
  }
  return false;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

function resolveStorage(storage: StorageLike | null | undefined): StorageLike | null {
  return storage === undefined ? getDefaultStorage() : storage;
}

function isStoryNodeId(value: unknown): value is StoryNodeId {
  return typeof value === "string" && (STORY_NODES as readonly string[]).includes(value);
}

function isFlightLegStatus(value: unknown): value is FlightLegStatus {
  return value === "pending" || value === "inFlight" || value === "done";
}

function isSurveyStatus(value: unknown): value is SurveyStatus {
  return (
    value === "unselected" ||
    value === "pending" ||
    value === "inProgress" ||
    value === "done"
  );
}

function parseDiveRecord(value: unknown): DiveRecord | null | undefined {
  if (value === null) return null;
  if (!isPlainRecord(value)) return undefined;
  const tierIndex = value.tierIndex;
  const monthsFar = value.monthsFar;
  if (typeof tierIndex !== "number" || !Number.isInteger(tierIndex)) return undefined;
  if (typeof monthsFar !== "number" || !Number.isFinite(monthsFar)) return undefined;
  return { tierIndex, monthsFar };
}

function parseEndState(value: unknown): RunState["end"] | undefined {
  if (!isPlainRecord(value)) return undefined;
  if (value.kind === "playing") return { kind: "playing" };
  if (
    value.kind === "failed" &&
    (value.cause === "stalled" || value.cause === "blind" || value.cause === "late")
  ) {
    return { kind: "failed", cause: value.cause };
  }
  if (
    value.kind === "chosen" &&
    (value.choice === "settle" || value.choice === "solo" || value.choice === "third")
  ) {
    return { kind: "chosen", choice: value.choice };
  }
  return undefined;
}

function parseRunStateShape(value: unknown): RunState | null {
  if (!isPlainRecord(value)) return null;
  if (!isStoryNodeId(value.nodeId)) return null;

  const gameRaw = value.game;
  if (!isPlainRecord(gameRaw)) return null;
  if (
    typeof gameRaw.fuelKms !== "number" ||
    typeof gameRaw.fuelCapKms !== "number" ||
    typeof gameRaw.timeYears !== "number" ||
    typeof gameRaw.cognition !== "number" ||
    typeof gameRaw.puzzle4EvidenceCorrectCount !== "number" ||
    typeof gameRaw.puzzle1Solved !== "boolean"
  ) {
    return null;
  }
  const finalChoice = gameRaw.finalChoiceOption;
  if (
    finalChoice !== null &&
    finalChoice !== "settle" &&
    finalChoice !== "solo" &&
    finalChoice !== "third"
  ) {
    return null;
  }

  if (
    typeof value.puzzle2Done !== "boolean" ||
    typeof value.puzzle3Done !== "boolean" ||
    typeof value.puzzle4Done !== "boolean"
  ) {
    return null;
  }
  if (value.chosenPlanetId !== null && typeof value.chosenPlanetId !== "string") {
    return null;
  }
  if (!isSurveyStatus(value.survey)) return null;

  const diveRecord = parseDiveRecord(value.diveRecord);
  if (diveRecord === undefined) return null;

  if (typeof value.forecastUsed !== "number") return null;

  const flightsRaw = value.flights;
  if (
    !isPlainRecord(flightsRaw) ||
    !isFlightLegStatus(flightsRaw.toWell) ||
    !isFlightLegStatus(flightsRaw.toPlanet)
  ) {
    return null;
  }

  const end = parseEndState(value.end);
  if (end === undefined) return null;

  return {
    nodeId: value.nodeId,
    game: {
      fuelKms: gameRaw.fuelKms,
      fuelCapKms: gameRaw.fuelCapKms,
      timeYears: gameRaw.timeYears,
      cognition: gameRaw.cognition,
      puzzle4EvidenceCorrectCount: gameRaw.puzzle4EvidenceCorrectCount,
      puzzle1Solved: gameRaw.puzzle1Solved,
      finalChoiceOption: finalChoice,
    },
    puzzle2Done: value.puzzle2Done,
    puzzle3Done: value.puzzle3Done,
    puzzle4Done: value.puzzle4Done,
    chosenPlanetId: value.chosenPlanetId,
    survey: value.survey,
    diveRecord,
    forecastUsed: value.forecastUsed,
    flights: {
      toWell: flightsRaw.toWell,
      toPlanet: flightsRaw.toPlanet,
    },
    end,
  };
}

/** 校验 v2 存档结构 + 领域跨字段一致性。 */
export function validateSavedRunV2(
  value: unknown,
): { readonly ok: true; readonly saved: SavedRunV2 } | { readonly ok: false; readonly reason: string } {
  if (!isPlainRecord(value) || containsPollutionDeep(value)) {
    return { ok: false, reason: "存档对象非法或包含受限键名" };
  }
  if (value.schemaVersion !== RUN_SCHEMA_VERSION) {
    return { ok: false, reason: `不支持的存档版本：${String(value.schemaVersion)}` };
  }
  if (value.contentVersion !== RUN_CONTENT_VERSION) {
    return { ok: false, reason: `不匹配的剧情版本：${String(value.contentVersion)}` };
  }
  const depth = value.depth;
  if (depth !== 1 && depth !== 2 && depth !== 3) {
    return { ok: false, reason: "叙事深度字段非法" };
  }
  const rawName = value.customPlanetName;
  if (rawName !== null && typeof rawName !== "string") {
    return { ok: false, reason: "自定义行星名字段非法" };
  }
  const run = parseRunStateShape(value.run);
  if (run === null) {
    return { ok: false, reason: "运行状态字段缺失或类型非法" };
  }

  const consistency = validateRunState(run);
  if (!consistency.ok) {
    return {
      ok: false,
      reason: `运行状态跨字段不一致：${consistency.issues.map((item) => item.code).join(", ")}`,
    };
  }
  if (run.end.kind !== "playing") {
    return { ok: false, reason: "已结束的航程不作为可恢复存档" };
  }

  return {
    ok: true,
    saved: {
      schemaVersion: RUN_SCHEMA_VERSION,
      contentVersion: RUN_CONTENT_VERSION,
      run,
      depth,
      customPlanetName: sanitizePlanetName(rawName),
    },
  };
}

function matchDiveRecordFromLegacyMonths(months: number | null): DiveRecord | null {
  if (months === null) return null;
  const matches: DiveRecord[] = [];
  for (let tierIndex = 0; tierIndex < DIVE_TIERS.length; tierIndex += 1) {
    const tier = DIVE_TIERS[tierIndex];
    if (tier === undefined) continue;
    const expected = elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, tier.rOverRs);
    if (Math.abs(expected - months) <= DIVE_MONTHS_TOLERANCE) {
      matches.push({ tierIndex, monthsFar: expected });
    }
  }
  return matches.length === 1 ? matches[0]! : null;
}

export type LegacyV1MigrationResult =
  | { readonly kind: "migrated"; readonly saved: SavedRunV2 }
  | { readonly kind: "ambiguous"; readonly reason: string }
  | { readonly kind: "invalid"; readonly reason: string };

/**
 * 将已通过基础结构检查的旧版 sfs:v1 迁移到 sfs:v2。
 *
 * - a1-06-transition / b2-06-transition 节点无法判断起航固定费用是否已扣，明确返回 ambiguous；
 * - 其余节点通过固定节点表还原 RunState，并必须通过 validateRunState 跨字段校验。
 */
export function migrateLegacyV1ToV2(v1: LegacySavedRunV1): LegacyV1MigrationResult {
  const nodeId = LEGACY_V1_NODE_TABLE[v1.lineIndex];
  if (nodeId === undefined) {
    return { kind: "invalid", reason: `旧档节点下标越界：${v1.lineIndex}` };
  }

  if (nodeId === "a1-06-transition" || nodeId === "b2-06-transition") {
    return {
      kind: "ambiguous",
      reason: `旧版存档停在起航节点 ${nodeId}，无法唯一确认起航燃料与补给是否已结算`,
    };
  }

  const toWell: FlightLegStatus = v1.lineIndex >= 6 ? "done" : "pending";
  const toPlanet: FlightLegStatus = v1.lineIndex >= 13 ? "done" : "pending";

  let diveRecord: DiveRecord | null = null;
  if (v1.puzzle3Done) {
    diveRecord = matchDiveRecordFromLegacyMonths(v1.diveMonths);
    if (diveRecord === null) {
      return {
        kind: "invalid",
        reason: "旧档已完成下潜，但无法由 diveMonths 唯一匹配下潜档位",
      };
    }
  } else if (v1.diveMonths !== null) {
    return {
      kind: "invalid",
      reason: "旧档未完成下潜，却带有 diveMonths 数据",
    };
  }

  let survey: SurveyStatus;
  if (!v1.puzzle4Done) {
    if (v1.surfaceDone || v1.chosenPlanetId !== null) {
      return { kind: "invalid", reason: "旧档未完成谜题 4，却包含选行星或地表完成标记" };
    }
    survey = "unselected";
  } else {
    if (v1.chosenPlanetId === null) {
      return { kind: "invalid", reason: "旧档已完成谜题 4，但缺少目标行星" };
    }
    survey = v1.surfaceDone ? "done" : "pending";
  }

  const game = {
    fuelKms: v1.fuelKms,
    fuelCapKms: v1.fuelCapKms,
    timeYears: v1.timeYears,
    cognition: v1.cognition,
    puzzle4EvidenceCorrectCount: v1.puzzle4EvidenceCorrectCount,
    puzzle1Solved: v1.puzzle1Done,
    finalChoiceOption: null,
  };
  const ending = resolveEnding(game);
  if (ending !== "choice") {
    return { kind: "invalid", reason: `旧档资源已触发硬失败（${ending}），不可恢复为进行中` };
  }

  const run: RunState = {
    nodeId,
    game,
    puzzle2Done: v1.puzzle2Done,
    puzzle3Done: v1.puzzle3Done,
    puzzle4Done: v1.puzzle4Done,
    chosenPlanetId: v1.chosenPlanetId,
    survey,
    diveRecord,
    forecastUsed: v1.aiForecastUsed,
    flights: { toWell, toPlanet },
    end: { kind: "playing" },
  };

  const validation = validateRunState(run);
  if (!validation.ok) {
    return {
      kind: "invalid",
      reason: `旧档迁移后未通过跨字段校验：${validation.issues.map((item) => item.code).join(", ")}`,
    };
  }

  return {
    kind: "migrated",
    saved: {
      schemaVersion: RUN_SCHEMA_VERSION,
      contentVersion: RUN_CONTENT_VERSION,
      run,
      depth: v1.depth,
      customPlanetName: sanitizePlanetName(v1.customPlanetName),
    },
  };
}

/** 读取规范存档：优先 sfs:v2，其次安全迁移 sfs:v1；失败或歧义时不静默清空原档。 */
export function loadRunArchive(storage?: StorageLike | null): RunArchiveLoadResult {
  const target = resolveStorage(storage);
  if (target === null) return { kind: "empty" };

  let rawV2: string | null = null;
  try {
    rawV2 = target.getItem(RUN_STORAGE_KEY);
  } catch {
    return { kind: "empty" };
  }

  if (rawV2 !== null) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(rawV2);
    } catch {
      return { kind: "corrupted", rawJson: rawV2, reason: "存档 JSON 语法损坏" };
    }
    if (isPlainRecord(parsed) && hasOwn(parsed, "schemaVersion") && parsed.schemaVersion !== RUN_SCHEMA_VERSION) {
      return { kind: "unsupportedVersion", rawJson: rawV2, version: parsed.schemaVersion };
    }
    const validated = validateSavedRunV2(parsed);
    if (!validated.ok) {
      return { kind: "corrupted", rawJson: rawV2, reason: validated.reason };
    }
    return { kind: "ok", saved: validated.saved, migratedFromV1: false };
  }

  // 无 sfs:v2 时检查旧版 sfs:v1
  let rawV1: string | null = null;
  try {
    rawV1 = target.getItem(LEGACY_V1_STORAGE_KEY);
  } catch {
    return { kind: "empty" };
  }
  if (rawV1 === null) return { kind: "empty" };

  let parsedV1: unknown;
  try {
    parsedV1 = JSON.parse(rawV1);
  } catch {
    return { kind: "corrupted", rawJson: rawV1, reason: "旧版存档 JSON 语法损坏" };
  }

  const validLegacy = validateLegacyV1(parsedV1, LEGACY_V1_NODE_TABLE.length);
  if (validLegacy === null) {
    return { kind: "corrupted", rawJson: rawV1, reason: "旧版存档字段损坏或越界" };
  }

  const migrated = migrateLegacyV1ToV2(validLegacy);
  if (migrated.kind === "ambiguous") {
    return { kind: "legacyAmbiguous", rawJson: rawV1, reason: migrated.reason };
  }
  if (migrated.kind === "invalid") {
    return { kind: "corrupted", rawJson: rawV1, reason: migrated.reason };
  }

  // 迁移成功后再写 sfs:v2；写入成功才清理旧 sfs:v1，防止迁移半途丢档
  const saveRes = saveRunArchive(migrated.saved, target);
  if (!saveRes.ok) {
    return {
      kind: "migrationWriteFailed",
      rawJson: rawV1,
      reason:
        saveRes.reason === "unavailable"
          ? "存储不可用，迁移未写入 sfs:v2；已保留 sfs:v1"
          : "写入 sfs:v2 失败；已保留 sfs:v1",
    };
  }
  try {
    target.removeItem(LEGACY_V1_STORAGE_KEY);
  } catch {
    // 忽略清理失败
  }
  return { kind: "ok", saved: migrated.saved, migratedFromV1: true };
}

export function saveRunArchive(
  saved: SavedRunV2,
  storage?: StorageLike | null,
): RunArchiveSaveResult {
  const target = resolveStorage(storage);
  if (target === null) return { ok: false, reason: "unavailable" };
  try {
    target.setItem(RUN_STORAGE_KEY, JSON.stringify(saved));
    return { ok: true };
  } catch {
    return { ok: false, reason: "write-failed" };
  }
}

export function clearRunArchives(storage?: StorageLike | null): void {
  const target = resolveStorage(storage);
  if (target === null) return;
  try {
    target.removeItem(RUN_STORAGE_KEY);
  } catch {
    // 忽略隐私模式异常
  }
  try {
    target.removeItem(LEGACY_V1_STORAGE_KEY);
  } catch {
    // 忽略隐私模式异常
  }
}
