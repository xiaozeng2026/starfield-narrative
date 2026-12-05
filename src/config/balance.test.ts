import { describe, expect, it } from "vitest";
import { elapsedMonthsFar } from "../physics/timeDilation";
import {
  ASTEROID_HIT_FUEL_COST_KMS,
  COGNITION_FAIL_BELOW,
  COGNITION_INITIAL,
  COGNITION_LOW_THRESHOLD,
  COGNITION_PENALTY_PER_MANEUVER_KMS,
  COGNITION_RECOVER,
  DIVE_TIERS,
  FLIGHT_BOOST_FUEL_PER_SEC_KMS,
  FLIGHT_BOOST_SPEED_MPS,
  FLIGHT_CRUISE_FUEL_PER_SEC_KMS,
  FLIGHT_CRUISE_SPEED_MPS,
  FLIGHT_DOCK_DISTANCE_M,
  FLIGHT_LEG_DISTANCE_M,
  FUEL_APPROACH_WELL_KMS,
  FUEL_CAP_BEFORE_RESUPPLY_KMS,
  FUEL_CORRECTION_KMS,
  FUEL_DEPART_WELL_KMS,
  FUEL_ESCAPE_KMS,
  FUEL_FAIL_BELOW_KMS,
  FUEL_RESUPPLY_CAP_KMS,
  FUEL_INITIAL_KMS,
  FUEL_MAX_AFTER_RESUPPLY_KMS,
  FUEL_RESUPPLY_KMS,
  MONTHS_PER_YEAR,
  OBSERVATION_LOCAL_MONTHS,
  SLING_CORRECT_SIDE,
  SLING_FUEL_SAVED_KMS,
  SLING_MISS_TIME_COST_YEARS,
  STAR_MISCLASS_FUEL_COST_KMS,
  TIME_INITIAL_YEARS,
} from "./balance";

describe("balance 常量（数值总表 §四）", () => {
  it("燃料 / 时间 / 认知的初值与边界", () => {
    expect(FUEL_INITIAL_KMS).toBe(5.0);
    expect(FUEL_RESUPPLY_KMS).toBe(2.0);
    expect(FUEL_MAX_AFTER_RESUPPLY_KMS).toBe(7.0);
    expect(FUEL_CAP_BEFORE_RESUPPLY_KMS).toBe(5.0);
    expect(FUEL_FAIL_BELOW_KMS).toBe(0.2);
    expect(TIME_INITIAL_YEARS).toBe(2.0);
    expect(COGNITION_INITIAL).toBe(100);
    expect(COGNITION_FAIL_BELOW).toBe(20);
    expect(COGNITION_LOW_THRESHOLD).toBe(40);
    expect(COGNITION_PENALTY_PER_MANEUVER_KMS).toBe(0.2);
    expect(COGNITION_RECOVER).toBe(12);
    expect(OBSERVATION_LOCAL_MONTHS).toBe(8);
    expect(MONTHS_PER_YEAR).toBe(12);
  });

  it("谜题 1 / 2 的代价与收益常量", () => {
    expect(SLING_CORRECT_SIDE).toBe("west");
    expect(SLING_FUEL_SAVED_KMS).toBe(1.5);
    expect(SLING_MISS_TIME_COST_YEARS).toBe(0.3);
    expect(STAR_MISCLASS_FUEL_COST_KMS).toBe(0.3);
  });

  it("固定燃料支出与补给上限（数值总表 §四 燃料收支表）", () => {
    expect(FUEL_ESCAPE_KMS).toBe(2.0);
    expect(FUEL_APPROACH_WELL_KMS).toBe(1.8);
    expect(FUEL_DEPART_WELL_KMS).toBe(4.0);
    expect(FUEL_CORRECTION_KMS).toBe(0.2);
    expect(FUEL_RESUPPLY_CAP_KMS).toBe(7.0);
  });

  it("驾驶舱航行常量（数值总表 §四 驾驶舱航行 [v0]）", () => {
    expect(FLIGHT_CRUISE_SPEED_MPS).toBe(120);
    expect(FLIGHT_CRUISE_FUEL_PER_SEC_KMS).toBe(0.006);
    expect(FLIGHT_BOOST_SPEED_MPS).toBe(200);
    expect(FLIGHT_BOOST_FUEL_PER_SEC_KMS).toBe(0.015);
    expect(FLIGHT_LEG_DISTANCE_M).toBe(1800);
    expect(FLIGHT_DOCK_DISTANCE_M).toBe(200);
    expect(ASTEROID_HIT_FUEL_COST_KMS).toBe(0.15);
  });
});

describe("DIVE_TIERS（数值总表 §四 四档下潜）", () => {
  it("四档的设计值与总表一致", () => {
    expect(DIVE_TIERS.map((tier) => tier.rOverRs)).toEqual([1.2, 1.5, 2.5, 10]);
    expect(DIVE_TIERS.map((tier) => tier.fuelSavedKms)).toEqual([2.4, 1.6, 0.9, 0.2]);
    expect(DIVE_TIERS.map((tier) => tier.cognitionDelta)).toEqual([-18, -10, -5, -2]);
  });

  it("不写死时间代价：每档只有三个设计字段", () => {
    for (const tier of DIVE_TIERS) {
      expect(Object.keys(tier).sort()).toEqual(["cognitionDelta", "fuelSavedKms", "rOverRs"]);
    }
  });

  it("时间代价现算后与数值总表 3.2 四档一致（相对容差 1e-3）", () => {
    const CASES = [
      { rOverRs: 1.2, expectedYears: 1.633 },
      { rOverRs: 1.5, expectedYears: 1.155 },
      { rOverRs: 2.5, expectedYears: 0.861 },
      { rOverRs: 10, expectedYears: 0.703 },
    ];

    for (const { rOverRs, expectedYears } of CASES) {
      const actualYears =
        elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, rOverRs) / MONTHS_PER_YEAR;
      expect(Math.abs(actualYears - expectedYears) / expectedYears).toBeLessThanOrEqual(1e-3);
    }
  });
});
