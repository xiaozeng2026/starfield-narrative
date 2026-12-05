import {
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_RESUPPLY_CAP_KMS,
  PUZZLE4_EVIDENCE_TOTAL,
  TIME_INITIAL_YEARS,
} from "../config/balance";
import { PLANETS } from "../game/puzzles/fixtures";
import { sanitizePlanetName } from "./sanitize";

/**
 * 单槽存档：键名与 schema 版本严格固定。
 *
 * 读档绝不直接 `JSON.parse(...) as SavedRun`：先确认解析结果是纯对象、
 * 不含原型污染键，再逐字段做白名单类型与数值区间校验。任何异常都静默清槽并返回 null。
 */

export const STORAGE_KEY = "sfs:v1";
export const SCHEMA_VERSION = 1;

/** 导航 AI 推演全程配额，存档里只允许 0–2。 */
const AI_FORECAST_QUOTA = 2;

export type SavedDepth = 1 | 2 | 3;

export interface SavedRun {
  readonly schemaVersion: number;
  readonly fuelKms: number;
  readonly fuelCapKms: number;
  readonly timeYears: number;
  readonly cognition: number;
  readonly lineIndex: number;
  readonly depth: SavedDepth;
  readonly customPlanetName: string | null;
  readonly puzzle1Done: boolean;
  readonly puzzle2Done: boolean;
  readonly puzzle3Done: boolean;
  readonly puzzle4Done: boolean;
  readonly puzzle4EvidenceCorrectCount: number;
  readonly surfaceDone: boolean;
  readonly chosenPlanetId: string | null;
  readonly aiForecastUsed: number;
  /** 下潜结算后远处流逝的月数；未下潜为 null。 */
  readonly diveMonths: number | null;
}

/** 与浏览器 localStorage 同形的最小子集，测试可注入内存实现。 */
export interface StorageLike {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const POLLUTION_KEYS: readonly string[] = ["__proto__", "constructor", "prototype"];
/** 本地观测 8 个月 × 最大膨胀系数 2.449 ≈ 19.6 个月，留到 24 作上界。 */
const MAX_DIVE_MONTHS = 24;

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null) return false;
  if (Array.isArray(value)) return false;
  const prototype: unknown = Object.getPrototypeOf(value);
  return prototype === Object.prototype || prototype === null;
}

function hasPollutionKey(record: Record<string, unknown>): boolean {
  return POLLUTION_KEYS.some((key) => hasOwn(record, key));
}

function isFiniteNumberInRange(
  value: unknown,
  min: number,
  max: number,
): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= min && value <= max;
}

function isIntegerInRange(value: unknown, min: number, max: number): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= min && value <= max;
}

function getDefaultStorage(): StorageLike | null {
  try {
    if (typeof window === "undefined") return null;
    return window.localStorage;
  } catch {
    // Safari 隐私模式等场景访问 localStorage 本身就可能抛 SecurityError。
    return null;
  }
}

function resolveStorage(storage: StorageLike | null | undefined): StorageLike | null {
  return storage === undefined ? getDefaultStorage() : storage;
}

/** 纯校验：输入任意解析结果，输出可信存档或 null。 */
export function validateSavedRun(value: unknown, lineCount: number): SavedRun | null {
  if (lineCount <= 0 || !Number.isInteger(lineCount)) return null;
  if (!isPlainRecord(value) || hasPollutionKey(value)) return null;
  if (!hasOwn(value, "schemaVersion") || value.schemaVersion !== SCHEMA_VERSION) return null;

  const requiredKeys: readonly string[] = [
    "fuelKms",
    "fuelCapKms",
    "timeYears",
    "cognition",
    "lineIndex",
    "depth",
    "customPlanetName",
    "puzzle1Done",
    "puzzle2Done",
    "puzzle3Done",
    "puzzle4Done",
    "puzzle4EvidenceCorrectCount",
    "surfaceDone",
    "chosenPlanetId",
    "aiForecastUsed",
    "diveMonths",
  ];
  if (requiredKeys.some((key) => !hasOwn(value, key))) return null;

  const fuelKms = value.fuelKms;
  if (!isFiniteNumberInRange(fuelKms, 0, FUEL_RESUPPLY_CAP_KMS)) return null;

  const fuelCapKms = value.fuelCapKms;
  if (!isFiniteNumberInRange(fuelCapKms, 0, FUEL_RESUPPLY_CAP_KMS)) return null;
  if (
    fuelCapKms !== FUEL_CAP_BEFORE_RESUPPLY_KMS &&
    fuelCapKms !== FUEL_RESUPPLY_CAP_KMS
  ) {
    return null;
  }
  if (fuelKms > fuelCapKms) return null;

  const timeYears = value.timeYears;
  if (!isFiniteNumberInRange(timeYears, 0, TIME_INITIAL_YEARS)) return null;

  const cognition = value.cognition;
  if (!isFiniteNumberInRange(cognition, 0, 100)) return null;

  const lineIndex = value.lineIndex;
  if (!isIntegerInRange(lineIndex, 0, lineCount - 1)) return null;

  const depth = value.depth;
  if (depth !== 1 && depth !== 2 && depth !== 3) return null;

  const rawName = value.customPlanetName;
  if (rawName !== null && typeof rawName !== "string") return null;
  const customPlanetName = sanitizePlanetName(rawName);

  const puzzle1Done = value.puzzle1Done;
  const puzzle2Done = value.puzzle2Done;
  const puzzle3Done = value.puzzle3Done;
  const puzzle4Done = value.puzzle4Done;
  if (
    typeof puzzle1Done !== "boolean" ||
    typeof puzzle2Done !== "boolean" ||
    typeof puzzle3Done !== "boolean" ||
    typeof puzzle4Done !== "boolean"
  ) {
    return null;
  }

  const puzzle4EvidenceCorrectCount = value.puzzle4EvidenceCorrectCount;
  if (!isIntegerInRange(puzzle4EvidenceCorrectCount, 0, PUZZLE4_EVIDENCE_TOTAL)) {
    return null;
  }

  const surfaceDone = value.surfaceDone;
  if (typeof surfaceDone !== "boolean") return null;

  const rawPlanetId = value.chosenPlanetId;
  if (rawPlanetId !== null && typeof rawPlanetId !== "string") return null;
  if (
    rawPlanetId !== null &&
    !PLANETS.some((planet) => planet.id === rawPlanetId)
  ) {
    return null;
  }

  const aiForecastUsed = value.aiForecastUsed;
  if (!isIntegerInRange(aiForecastUsed, 0, AI_FORECAST_QUOTA)) return null;

  const rawDiveMonths = value.diveMonths;
  let diveMonths: number | null = null;
  if (rawDiveMonths !== null) {
    if (!isFiniteNumberInRange(rawDiveMonths, 0, MAX_DIVE_MONTHS)) return null;
    diveMonths = rawDiveMonths;
  }

  return {
    schemaVersion: SCHEMA_VERSION,
    fuelKms,
    fuelCapKms,
    timeYears,
    cognition,
    lineIndex,
    depth,
    customPlanetName,
    puzzle1Done,
    puzzle2Done,
    puzzle3Done,
    puzzle4Done,
    puzzle4EvidenceCorrectCount,
    surfaceDone,
    chosenPlanetId: rawPlanetId,
    aiForecastUsed,
    diveMonths,
  };
}

/** 读取并校验；失败时静默清空 sfs:v1。 */
export function loadSavedRun(
  lineCount: number,
  storage?: StorageLike | null,
): SavedRun | null {
  const target = resolveStorage(storage);
  if (target === null) return null;

  let raw: string | null;
  try {
    raw = target.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
  if (raw === null) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    parsed = null;
  }

  const saved = parsed === null ? null : validateSavedRun(parsed, lineCount);
  if (saved === null) {
    clearSavedRun(target);
  }
  return saved;
}

/** 写入失败（配额满 / 隐私模式）返回 false，不抛错。 */
export function saveSavedRun(
  run: SavedRun,
  storage?: StorageLike | null,
): boolean {
  const target = resolveStorage(storage);
  if (target === null) return false;
  try {
    target.setItem(STORAGE_KEY, JSON.stringify(run));
    return true;
  } catch {
    return false;
  }
}

/** 清空失败也静默吞掉，避免恢复流程被存储异常打断。 */
export function clearSavedRun(storage?: StorageLike | null): void {
  const target = resolveStorage(storage);
  if (target === null) return;
  try {
    target.removeItem(STORAGE_KEY);
  } catch {
    // 隐私模式下 removeItem 可能抛错，忽略。
  }
}
