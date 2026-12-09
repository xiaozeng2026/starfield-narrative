import type { EndingId } from "../../content/endings";
import { QUIZ_QUESTIONS, type QuizAttempt, type QuizRecord } from "./quiz";
import type { FlightLeg } from "./run";

/**
 * 纯前端匿名试玩计时与卡点回执（零 DOM、零 Three.js、零联网、零个人信息）。
 *
 * 用于在比赛前的真人试玩阶段回收真实通关时长、各谜题耗时与错题次数、
 * 航前/航后 4 题逐题正确率变化及视口尺寸，辅助验证“12 分钟节奏”与学习增益。
 */

export const PLAYTEST_STORAGE_KEY = "sfs:playtest:v1";

export type PlaytestPuzzleKey = "p1" | "p2" | "p3" | "p4";

export interface PuzzleTimingEntry {
  readonly enteredAtMs: number | null;
  readonly solvedAtMs: number | null;
  readonly attempts: number;
  readonly detail: string | null;
}

export interface PlaytestTelemetry {
  readonly version: 1;
  readonly startedAtMs: number | null;
  readonly endedAtMs: number | null;
  readonly puzzles: Readonly<Record<PlaytestPuzzleKey, PuzzleTimingEntry>>;
  readonly surfaceEnteredAtMs: number | null;
  readonly surfaceEndedAtMs: number | null;
  readonly flightCollisions: {
    readonly toWell: number;
    readonly toPlanet: number;
  };
  readonly autopilotUsed: boolean;
  readonly codexOpenedCount: number;
  readonly viewport: string | null;
}

export interface PlaytestReceiptInput {
  readonly telemetry: PlaytestTelemetry;
  readonly endingId: EndingId;
  readonly quizRecord: QuizRecord;
  readonly nowMs?: number;
}

const PUZZLE_KEYS: readonly PlaytestPuzzleKey[] = ["p1", "p2", "p3", "p4"];
const MAX_DURATION_SECONDS = 86_400; // 单局封顶 24 小时，屏蔽系统时钟异常跳变

function emptyPuzzleEntry(): PuzzleTimingEntry {
  return { enteredAtMs: null, solvedAtMs: null, attempts: 0, detail: null };
}

export function createEmptyPlaytestTelemetry(
  startedAtMs: number | null = null,
  viewport: string | null = null,
): PlaytestTelemetry {
  return {
    version: 1,
    startedAtMs: sanitizeTimestamp(startedAtMs),
    endedAtMs: null,
    puzzles: {
      p1: emptyPuzzleEntry(),
      p2: emptyPuzzleEntry(),
      p3: emptyPuzzleEntry(),
      p4: emptyPuzzleEntry(),
    },
    surfaceEnteredAtMs: null,
    surfaceEndedAtMs: null,
    flightCollisions: { toWell: 0, toPlanet: 0 },
    autopilotUsed: false,
    codexOpenedCount: 0,
    viewport: sanitizeShortText(viewport, 24),
  };
}

function sanitizeTimestamp(value: unknown): number | null {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return null;
  return Math.floor(value);
}

function sanitizeNonNegInt(value: unknown, max = 9999): number {
  if (typeof value !== "number" || !Number.isFinite(value) || value < 0) return 0;
  return Math.min(max, Math.floor(value));
}

function sanitizeShortText(value: unknown, maxLen: number): string | null {
  if (typeof value !== "string") return null;
  const cleaned = value.replace(/[\r\n\t|]/g, " ").trim().slice(0, maxLen);
  return cleaned.length > 0 ? cleaned : null;
}

export function markPlaytestStarted(
  record: PlaytestTelemetry,
  nowMs: number,
  viewport?: string | null,
): PlaytestTelemetry {
  const safeNow = sanitizeTimestamp(nowMs);
  const safeViewport = viewport !== undefined ? sanitizeShortText(viewport, 24) : record.viewport;
  return {
    ...record,
    startedAtMs: record.startedAtMs ?? safeNow,
    viewport: safeViewport ?? record.viewport,
  };
}

export function markPuzzleEntered(
  record: PlaytestTelemetry,
  key: PlaytestPuzzleKey,
  nowMs: number,
): PlaytestTelemetry {
  const entry = record.puzzles[key];
  if (entry.enteredAtMs !== null) return record;
  return {
    ...record,
    puzzles: {
      ...record.puzzles,
      [key]: { ...entry, enteredAtMs: sanitizeTimestamp(nowMs) },
    },
  };
}

export function recordPuzzleAttempt(
  record: PlaytestTelemetry,
  key: PlaytestPuzzleKey,
): PlaytestTelemetry {
  const entry = record.puzzles[key];
  return {
    ...record,
    puzzles: {
      ...record.puzzles,
      [key]: { ...entry, attempts: Math.min(99, entry.attempts + 1) },
    },
  };
}

export function markPuzzleSolved(
  record: PlaytestTelemetry,
  key: PlaytestPuzzleKey,
  nowMs: number,
  detail: string | null = null,
): PlaytestTelemetry {
  const entry = record.puzzles[key];
  if (entry.solvedAtMs !== null) return record;
  return {
    ...record,
    puzzles: {
      ...record.puzzles,
      [key]: {
        ...entry,
        solvedAtMs: sanitizeTimestamp(nowMs),
        detail: sanitizeShortText(detail, 20) ?? entry.detail,
      },
    },
  };
}

export function markSurfaceEntered(
  record: PlaytestTelemetry,
  nowMs: number,
): PlaytestTelemetry {
  if (record.surfaceEnteredAtMs !== null) return record;
  return { ...record, surfaceEnteredAtMs: sanitizeTimestamp(nowMs) };
}

export function markSurfaceEnded(
  record: PlaytestTelemetry,
  nowMs: number,
): PlaytestTelemetry {
  if (record.surfaceEndedAtMs !== null) return record;
  return { ...record, surfaceEndedAtMs: sanitizeTimestamp(nowMs) };
}

export function recordFlightCollision(
  record: PlaytestTelemetry,
  leg: FlightLeg,
): PlaytestTelemetry {
  return {
    ...record,
    flightCollisions: {
      ...record.flightCollisions,
      [leg]: Math.min(99, record.flightCollisions[leg] + 1),
    },
  };
}

export function markAutopilotUsed(record: PlaytestTelemetry): PlaytestTelemetry {
  return record.autopilotUsed ? record : { ...record, autopilotUsed: true };
}

export function recordCodexOpened(record: PlaytestTelemetry): PlaytestTelemetry {
  return { ...record, codexOpenedCount: Math.min(99, record.codexOpenedCount + 1) };
}

export function markPlaytestEnded(
  record: PlaytestTelemetry,
  nowMs: number,
): PlaytestTelemetry {
  if (record.endedAtMs !== null) return record;
  return { ...record, endedAtMs: sanitizeTimestamp(nowMs) };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasForbiddenKeys(raw: string): boolean {
  return raw.includes("__proto__") || raw.includes('"constructor"') || raw.includes('"prototype"');
}

function parsePuzzleEntry(raw: unknown): PuzzleTimingEntry {
  if (!isPlainRecord(raw)) return emptyPuzzleEntry();
  return {
    enteredAtMs: sanitizeTimestamp(raw.enteredAtMs),
    solvedAtMs: sanitizeTimestamp(raw.solvedAtMs),
    attempts: sanitizeNonNegInt(raw.attempts, 99),
    detail: sanitizeShortText(raw.detail, 20),
  };
}

/** 安全反序列化试玩计时记录：损坏或原型污染输入统一回退为空记录。 */
export function parsePlaytestTelemetry(raw: string | null): PlaytestTelemetry {
  if (raw === null || raw.trim().length === 0 || hasForbiddenKeys(raw)) {
    return createEmptyPlaytestTelemetry();
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return createEmptyPlaytestTelemetry();
  }
  if (!isPlainRecord(parsed) || parsed.version !== 1) {
    return createEmptyPlaytestTelemetry();
  }
  const rawPuzzles = isPlainRecord(parsed.puzzles) ? parsed.puzzles : {};
  const rawCollisions = isPlainRecord(parsed.flightCollisions) ? parsed.flightCollisions : {};

  return {
    version: 1,
    startedAtMs: sanitizeTimestamp(parsed.startedAtMs),
    endedAtMs: sanitizeTimestamp(parsed.endedAtMs),
    puzzles: {
      p1: parsePuzzleEntry(rawPuzzles.p1),
      p2: parsePuzzleEntry(rawPuzzles.p2),
      p3: parsePuzzleEntry(rawPuzzles.p3),
      p4: parsePuzzleEntry(rawPuzzles.p4),
    },
    surfaceEnteredAtMs: sanitizeTimestamp(parsed.surfaceEnteredAtMs),
    surfaceEndedAtMs: sanitizeTimestamp(parsed.surfaceEndedAtMs),
    flightCollisions: {
      toWell: sanitizeNonNegInt(rawCollisions.toWell, 99),
      toPlanet: sanitizeNonNegInt(rawCollisions.toPlanet, 99),
    },
    autopilotUsed: parsed.autopilotUsed === true,
    codexOpenedCount: sanitizeNonNegInt(parsed.codexOpenedCount, 99),
    viewport: sanitizeShortText(parsed.viewport, 24),
  };
}

export function elapsedSeconds(startMs: number | null, endMs: number | null): number | null {
  if (startMs === null || endMs === null) return null;
  if (endMs < startMs) return null;
  const sec = Math.round((endMs - startMs) / 1000);
  if (sec > MAX_DURATION_SECONDS) return null;
  return sec;
}

export function formatDurationLabel(seconds: number | null): string {
  if (seconds === null || !Number.isFinite(seconds) || seconds < 0) return "—";
  const total = Math.round(seconds);
  if (total < 60) return `${total}s`;
  const mins = Math.floor(total / 60);
  const rem = total % 60;
  return `${mins}m${String(rem).padStart(2, "0")}s`;
}

function formatQuizMarks(attempt: QuizAttempt): string {
  return QUIZ_QUESTIONS.map((q, index) =>
    attempt.answers[index] === q.correctIndex ? "✓" : "✗",
  ).join("");
}

function formatQuizSection(quizRecord: QuizRecord): string {
  const { pre, post } = quizRecord;
  if (pre !== null && post !== null) {
    const delta = post.score - pre.score;
    const sign = delta > 0 ? `+${delta}` : String(delta);
    return `测验 ${pre.score}/${pre.total}→${post.score}/${post.total}(${sign} 前[${formatQuizMarks(pre)}]后[${formatQuizMarks(post)}])`;
  }
  if (pre !== null) {
    return `测验 仅航前 ${pre.score}/${pre.total}[${formatQuizMarks(pre)}]`;
  }
  if (post !== null) {
    return `测验 仅航后 ${post.score}/${post.total}[${formatQuizMarks(post)}]`;
  }
  return "测验 未测";
}

function formatPuzzleToken(key: PlaytestPuzzleKey, entry: PuzzleTimingEntry): string {
  const label = key.toUpperCase();
  const sec = elapsedSeconds(entry.enteredAtMs, entry.solvedAtMs);
  if (sec === null && entry.attempts === 0) return `${label}:—`;
  const dur = formatDurationLabel(sec);
  const metaParts: string[] = [];
  if (entry.attempts > 0) metaParts.push(`${entry.attempts}次`);
  if (entry.detail !== null) metaParts.push(entry.detail);
  const meta = metaParts.length > 0 ? `(${metaParts.join(",")})` : "";
  return `${label}:${dur}${meta}`;
}

/** 生成单行可复制的匿名试玩回执，绝不伪造未发生的计时或测验数据。 */
export function formatPlaytestReceipt(input: PlaytestReceiptInput): string {
  const { telemetry, endingId, quizRecord } = input;
  const effectiveEnd = telemetry.endedAtMs ?? sanitizeTimestamp(input.nowMs ?? null);
  const totalSec = elapsedSeconds(telemetry.startedAtMs, effectiveEnd);
  const puzzleStr = PUZZLE_KEYS.map((key) => formatPuzzleToken(key, telemetry.puzzles[key])).join(
    " ",
  );
  const evaSec = elapsedSeconds(telemetry.surfaceEnteredAtMs, telemetry.surfaceEndedAtMs);
  const flightMode = telemetry.autopilotUsed ? "含自动巡航" : "全手操";
  const collisionStr = `${telemetry.flightCollisions.toWell}+${telemetry.flightCollisions.toPlanet}(${flightMode})`;
  const quizStr = formatQuizSection(quizRecord);
  const viewportStr = telemetry.viewport ?? "unknown";

  return (
    `[星空试玩回执 v1.2] ` +
    `时长 ${formatDurationLabel(totalSec)} | ` +
    `${puzzleStr} | ` +
    `EVA:${formatDurationLabel(evaSec)} | ` +
    `擦碰 ${collisionStr} | ` +
    `${quizStr} | ` +
    `图鉴 ${telemetry.codexOpenedCount}次 | ` +
    `结局:${endingId} | ` +
    viewportStr
  );
}
