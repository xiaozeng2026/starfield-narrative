import { describe, expect, it } from "vitest";
import { FUEL_RESUPPLY_CAP_KMS, TIME_INITIAL_YEARS } from "../config/balance";
import {
  loadSavedRun,
  saveSavedRun,
  SCHEMA_VERSION,
  STORAGE_KEY,
  validateSavedRun,
  type SavedRun,
  type StorageLike,
} from "./storage";
import { sanitizePlanetName } from "./sanitize";

const LINE_COUNT = 20;

class MemoryStorage implements StorageLike {
  readonly map = new Map<string, string>();

  getItem(key: string): string | null {
    return this.map.get(key) ?? null;
  }

  setItem(key: string, value: string): void {
    this.map.set(key, value);
  }

  removeItem(key: string): void {
    this.map.delete(key);
  }
}

class ThrowingStorage implements StorageLike {
  getItem(): string | null {
    throw new DOMException("storage denied", "SecurityError");
  }

  setItem(): void {
    throw new DOMException("storage denied", "SecurityError");
  }

  removeItem(): void {
    throw new DOMException("storage denied", "SecurityError");
  }
}

function validRun(overrides: Partial<SavedRun> = {}): SavedRun {
  return {
    schemaVersion: SCHEMA_VERSION,
    fuelKms: 3.2,
    fuelCapKms: 5.0,
    timeYears: 1.4,
    cognition: 76,
    lineIndex: 7,
    depth: 2,
    customPlanetName: "望舒",
    puzzle1Done: true,
    puzzle2Done: false,
    puzzle3Done: false,
    puzzle4Done: false,
    puzzle4EvidenceCorrectCount: 2,
    surfaceDone: true,
    chosenPlanetId: null,
    aiForecastUsed: 1,
    diveMonths: 13.856,
    ...overrides,
  };
}

describe("storage 单槽存档", () => {
  it("正常存取往返，键名固定为 sfs:v1", () => {
    const storage = new MemoryStorage();
    const run = validRun();

    expect(saveSavedRun(run, storage)).toBe(true);
    expect(storage.map.has(STORAGE_KEY)).toBe(true);
    expect(loadSavedRun(LINE_COUNT, storage)).toEqual(run);
  });

  it("schema 版本不匹配时清空并返回 null", () => {
    const storage = new MemoryStorage();
    storage.setItem(
      STORAGE_KEY,
      JSON.stringify({ ...validRun(), schemaVersion: SCHEMA_VERSION + 1 }),
    );

    expect(loadSavedRun(LINE_COUNT, storage)).toBeNull();
    expect(storage.map.has(STORAGE_KEY)).toBe(false);
  });

  it("NaN / Infinity / 越界数值一律拒收", () => {
    expect(validateSavedRun({ ...validRun(), fuelKms: Number.NaN }, LINE_COUNT)).toBeNull();
    expect(
      validateSavedRun({ ...validRun(), timeYears: Number.POSITIVE_INFINITY }, LINE_COUNT),
    ).toBeNull();
    expect(
      validateSavedRun(
        { ...validRun(), fuelKms: FUEL_RESUPPLY_CAP_KMS + 0.001 },
        LINE_COUNT,
      ),
    ).toBeNull();
    expect(
      validateSavedRun(
        { ...validRun(), timeYears: TIME_INITIAL_YEARS + 0.001 },
        LINE_COUNT,
      ),
    ).toBeNull();
    expect(validateSavedRun({ ...validRun(), cognition: -1 }, LINE_COUNT)).toBeNull();
    expect(validateSavedRun({ ...validRun(), cognition: 101 }, LINE_COUNT)).toBeNull();
    expect(validateSavedRun({ ...validRun(), lineIndex: LINE_COUNT }, LINE_COUNT)).toBeNull();
    expect(validateSavedRun({ ...validRun(), lineIndex: 1.5 }, LINE_COUNT)).toBeNull();
    expect(validateSavedRun({ ...validRun(), depth: 4 }, LINE_COUNT)).toBeNull();
    expect(validateSavedRun({ ...validRun(), aiForecastUsed: 3 }, LINE_COUNT)).toBeNull();
    expect(validateSavedRun({ ...validRun(), diveMonths: 25 }, LINE_COUNT)).toBeNull();
    expect(validateSavedRun({ ...validRun(), diveMonths: Number.NaN }, LINE_COUNT)).toBeNull();
  });

  it("JSON 损坏、缺字段、原型污染键都返回 null 并清槽", () => {
    const storage = new MemoryStorage();

    storage.setItem(STORAGE_KEY, "{ broken json");
    expect(loadSavedRun(LINE_COUNT, storage)).toBeNull();
    expect(storage.map.has(STORAGE_KEY)).toBe(false);

    const missing: Record<string, unknown> = { ...validRun() };
    delete missing.puzzle2Done;
    expect(validateSavedRun(missing, LINE_COUNT)).toBeNull();

    storage.setItem(
      STORAGE_KEY,
      '{"__proto__":{"polluted":true},"schemaVersion":1}',
    );
    expect(loadSavedRun(LINE_COUNT, storage)).toBeNull();
    expect(storage.map.has(STORAGE_KEY)).toBe(false);
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
  });

  it("验证 fuelKms > fuelCapKms、非法 fuelCapKms 与伪造行星 id 一律拒收", () => {
    expect(
      validateSavedRun({ ...validRun(), fuelKms: 6, fuelCapKms: 5 }, LINE_COUNT),
    ).toBeNull();
    expect(
      validateSavedRun({ ...validRun(), fuelKms: 3.2, fuelCapKms: 6 }, LINE_COUNT),
    ).toBeNull();
    expect(
      validateSavedRun({ ...validRun(), fuelKms: 8, fuelCapKms: 7 }, LINE_COUNT),
    ).toBeNull();
    expect(
      validateSavedRun({ ...validRun(), chosenPlanetId: "planet-z" }, LINE_COUNT),
    ).toBeNull();
    expect(
      validateSavedRun({ ...validRun(), chosenPlanetId: "planet-b" }, LINE_COUNT)?.chosenPlanetId,
    ).toBe("planet-b");
  });

  it("puzzle4EvidenceCorrectCount 与 surfaceDone 只接受合法值", () => {
    const roundTrip = validateSavedRun(
      {
        ...validRun(),
        chosenPlanetId: "planet-c",
        puzzle4Done: true,
        puzzle4EvidenceCorrectCount: 3,
        surfaceDone: false,
      },
      LINE_COUNT,
    );
    expect(roundTrip?.puzzle4EvidenceCorrectCount).toBe(3);
    expect(roundTrip?.surfaceDone).toBe(false);

    expect(
      validateSavedRun({ ...validRun(), puzzle4EvidenceCorrectCount: -1 }, LINE_COUNT),
    ).toBeNull();
    expect(
      validateSavedRun({ ...validRun(), puzzle4EvidenceCorrectCount: 4 }, LINE_COUNT),
    ).toBeNull();
    expect(
      validateSavedRun(
        { ...validRun(), puzzle4EvidenceCorrectCount: 1.5 },
        LINE_COUNT,
      ),
    ).toBeNull();
    expect(
      validateSavedRun({ ...validRun(), surfaceDone: "yes" }, LINE_COUNT),
    ).toBeNull();
  });

  it("customPlanetName 读档时重新净化，不接受非字符串", () => {
    const dirty = "  星\u200B尘   号  ";
    const saved = validateSavedRun(
      { ...validRun(), customPlanetName: dirty },
      LINE_COUNT,
    );
    expect(saved?.customPlanetName).toBe(sanitizePlanetName(dirty));

    expect(
      validateSavedRun({ ...validRun(), customPlanetName: 42 }, LINE_COUNT),
    ).toBeNull();
  });

  it("无痕模式下 getItem / setItem 抛 SecurityError 也不崩溃", () => {
    const storage = new ThrowingStorage();

    expect(loadSavedRun(LINE_COUNT, storage)).toBeNull();
    expect(saveSavedRun(validRun(), storage)).toBe(false);
  });

  it("存储不可用（null）时读写静默降级", () => {
    expect(loadSavedRun(LINE_COUNT, null)).toBeNull();
    expect(saveSavedRun(validRun(), null)).toBe(false);
  });
});
