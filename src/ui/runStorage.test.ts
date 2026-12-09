import { describe, expect, it } from "vitest";
import { OBSERVATION_LOCAL_MONTHS } from "../config/balance";
import { applyRunAction, createInitialRunState, type RunState } from "../game/run";
import { elapsedMonthsFar } from "../physics/timeDilation";
import {
  clearRunArchives,
  loadRunArchive,
  migrateLegacyV1ToV2,
  RUN_CONTENT_VERSION,
  RUN_SCHEMA_VERSION,
  RUN_STORAGE_KEY,
  saveRunArchive,
  validateSavedRunV2,
  type SavedRunV2,
} from "./runStorage";
import { STORAGE_KEY as LEGACY_KEY, type SavedRun, type StorageLike } from "./storage";

function createMemoryStorage(initial?: Record<string, string>): StorageLike & {
  dump(): Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial ?? {}));
  return {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => {
      map.set(key, value);
    },
    removeItem: (key) => {
      map.delete(key);
    },
    dump: () => Object.fromEntries(map.entries()),
  };
}

function advanceTo(state: RunState, steps: number): RunState {
  let current = state;
  for (let i = 0; i < steps; i += 1) {
    const res = applyRunAction(current, { type: "advanceStory" });
    if (!res.ok) throw new Error(`advance failed at step ${i}: ${res.reason}`);
    current = res.state;
  }
  return current;
}

function makeLegacyV1(overrides: Partial<SavedRun> = {}): SavedRun {
  return {
    schemaVersion: 1,
    fuelKms: 4.2,
    fuelCapKms: 5.0,
    timeYears: 1.5,
    cognition: 90,
    lineIndex: 2,
    depth: 2,
    customPlanetName: null,
    puzzle1Done: false,
    puzzle2Done: false,
    puzzle3Done: false,
    puzzle4Done: false,
    puzzle4EvidenceCorrectCount: 0,
    surfaceDone: false,
    chosenPlanetId: null,
    aiForecastUsed: 0,
    diveMonths: null,
    ...overrides,
  };
}

describe("runStorage (R4-4B + R5) 规范存档、跨字段校验与 v1 迁移", () => {
  it("正常保存并无损往返包含飞行 inFlight 状态在内的 RunState", () => {
    let run = advanceTo(createInitialRunState(), 4); // a1-05
    const starRes = applyRunAction(run, { type: "chooseStar", starId: "star-b" });
    expect(starRes.ok).toBe(true);
    if (!starRes.ok) return;
    run = advanceTo(starRes.state, 1); // a1-06
    const flightRes = applyRunAction(run, { type: "beginFlight", leg: "toWell" });
    expect(flightRes.ok).toBe(true);
    if (!flightRes.ok) return;

    const storage = createMemoryStorage();
    const saved: SavedRunV2 = {
      schemaVersion: RUN_SCHEMA_VERSION,
      contentVersion: RUN_CONTENT_VERSION,
      run: flightRes.state,
      depth: 2,
      customPlanetName: null,
    };

    expect(saveRunArchive(saved, storage)).toEqual({ ok: true });
    const loaded = loadRunArchive(storage);
    expect(loaded.kind).toBe("ok");
    if (loaded.kind !== "ok") return;
    expect(loaded.migratedFromV1).toBe(false);
    expect(loaded.saved.run.nodeId).toBe("a1-06-transition");
    expect(loaded.saved.run.flights.toWell).toBe("inFlight");
    expect(loaded.saved.run.game.fuelKms).toBeCloseTo(flightRes.state.game.fuelKms, 6);
  });

  it("拒绝跨字段不可能组合（未选行星却 surface=done、原型污染、版本不匹配）", () => {
    const initial = createInitialRunState();
    const impossible: SavedRunV2 = {
      schemaVersion: RUN_SCHEMA_VERSION,
      contentVersion: RUN_CONTENT_VERSION,
      run: {
        ...initial,
        nodeId: "c3-02-reading",
        flights: { toWell: "done", toPlanet: "done" },
        game: { ...initial.game, fuelCapKms: 7.0, puzzle1Solved: true },
        puzzle2Done: true,
        puzzle3Done: true,
        diveRecord: { tierIndex: 1, monthsFar: elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, 1.5) },
        puzzle4Done: false,
        chosenPlanetId: null,
        survey: "done",
      },
      depth: 1,
      customPlanetName: null,
    };
    expect(validateSavedRunV2(impossible).ok).toBe(false);

    const polluted = JSON.parse(
      `{"schemaVersion":2,"contentVersion":"1.1.0","depth":1,"customPlanetName":null,"__proto__":{"x":1},"run":{}}`,
    ) as unknown;
    expect(validateSavedRunV2(polluted).ok).toBe(false);

    const storage = createMemoryStorage({
      [RUN_STORAGE_KEY]: JSON.stringify({ schemaVersion: 99, contentVersion: "9.0.0" }),
    });
    const res = loadRunArchive(storage);
    expect(res.kind).toBe("unsupportedVersion");
    // 不静默清空原档
    expect(storage.getItem(RUN_STORAGE_KEY)).not.toBeNull();
  });

  it("旧版 sfs:v1 落在 a1-06 / b2-06 时标记为 legacyAmbiguous 并保留原档不猜测", () => {
    const rawA106 = JSON.stringify(
      makeLegacyV1({ lineIndex: 5, puzzle1Done: true }),
    );
    const storage1 = createMemoryStorage({ [LEGACY_KEY]: rawA106 });
    const res1 = loadRunArchive(storage1);
    expect(res1.kind).toBe("legacyAmbiguous");
    expect(storage1.getItem(LEGACY_KEY)).toBe(rawA106);
    expect(storage1.getItem(RUN_STORAGE_KEY)).toBeNull();

    const months15 = elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, 1.5);
    const rawB206 = JSON.stringify(
      makeLegacyV1({
        lineIndex: 12,
        puzzle1Done: true,
        puzzle2Done: true,
        puzzle3Done: true,
        diveMonths: months15,
      }),
    );
    const storage2 = createMemoryStorage({ [LEGACY_KEY]: rawB206 });
    const res2 = loadRunArchive(storage2);
    expect(res2.kind).toBe("legacyAmbiguous");
    expect(storage2.getItem(LEGACY_KEY)).toBe(rawB206);
  });

  it("旧版 sfs:v1 非歧义合法档可确定性迁移到 sfs:v2（含已选行星待勘测 surface=pending）", () => {
    const months15 = elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, 1.5);
    const v1 = makeLegacyV1({
      lineIndex: 14, // c3-02-reading
      fuelKms: 4.1,
      fuelCapKms: 7.0,
      puzzle1Done: true,
      puzzle2Done: true,
      puzzle3Done: true,
      diveMonths: months15,
      puzzle4Done: true,
      puzzle4EvidenceCorrectCount: 3,
      chosenPlanetId: "planet-c",
      surfaceDone: false,
      customPlanetName: "新岸",
      aiForecastUsed: 1,
    });
    const storage = createMemoryStorage({ [LEGACY_KEY]: JSON.stringify(v1) });
    const res = loadRunArchive(storage);
    expect(res.kind).toBe("ok");
    if (res.kind !== "ok") return;
    expect(res.migratedFromV1).toBe(true);
    expect(res.saved.run.nodeId).toBe("c3-02-reading");
    expect(res.saved.run.survey).toBe("pending");
    expect(res.saved.run.diveRecord?.tierIndex).toBe(1);
    expect(res.saved.run.flights).toEqual({ toWell: "done", toPlanet: "done" });
    expect(res.saved.customPlanetName).toBe("新岸");
    // 写入 sfs:v2 后自动移除旧 sfs:v1
    expect(storage.getItem(RUN_STORAGE_KEY)).not.toBeNull();
    expect(storage.getItem(LEGACY_KEY)).toBeNull();
  });

  it("旧版 sfs:v1 包含不可能组合（未选行星却 surfaceDone=true）时被拒绝且不覆盖原档", () => {
    const badV1 = makeLegacyV1({
      lineIndex: 14,
      fuelCapKms: 7.0,
      puzzle1Done: true,
      puzzle2Done: true,
      puzzle3Done: true,
      diveMonths: elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, 1.5),
      puzzle4Done: false,
      chosenPlanetId: null,
      surfaceDone: true,
    });
    expect(migrateLegacyV1ToV2(badV1).kind).toBe("invalid");

    const raw = JSON.stringify(badV1);
    const storage = createMemoryStorage({ [LEGACY_KEY]: raw });
    const loaded = loadRunArchive(storage);
    expect(loaded.kind).toBe("corrupted");
    expect(storage.getItem(LEGACY_KEY)).toBe(raw);
  });

  it("旧档迁移写入 sfs:v2 失败时保留 sfs:v1 并返回 migrationWriteFailed", () => {
    const v1 = makeLegacyV1({ lineIndex: 2 });
    const raw = JSON.stringify(v1);
    const failingStorage: StorageLike = {
      getItem: (key) => (key === LEGACY_KEY ? raw : null),
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {
        throw new Error("must not remove legacy archive after failed migration");
      },
    };

    const loaded = loadRunArchive(failingStorage);
    expect(loaded.kind).toBe("migrationWriteFailed");
    if (loaded.kind === "migrationWriteFailed") {
      expect(loaded.rawJson).toBe(raw);
    }
    expect(failingStorage.getItem(LEGACY_KEY)).toBe(raw);
    expect(failingStorage.getItem(RUN_STORAGE_KEY)).toBeNull();
  });

  it("saveRunArchive 在存储拒绝/配额不足时返回 write-failed，不抛异常", () => {
    const failingStorage: StorageLike = {
      getItem: () => null,
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
      removeItem: () => {},
    };
    const saved: SavedRunV2 = {
      schemaVersion: RUN_SCHEMA_VERSION,
      contentVersion: RUN_CONTENT_VERSION,
      run: createInitialRunState(),
      depth: 1,
      customPlanetName: null,
    };
    expect(saveRunArchive(saved, failingStorage)).toEqual({ ok: false, reason: "write-failed" });
    expect(saveRunArchive(saved, null)).toEqual({ ok: false, reason: "unavailable" });
    expect(() => clearRunArchives(failingStorage)).not.toThrow();
  });
});
