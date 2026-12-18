import { describe, expect, it } from "vitest";
import {
  MIN_FUEL_TO_DEPART_WELL_KMS,
  SECOND_LEG_CRUISE_FUEL_KMS,
  SECOND_LEG_NET_FUEL_KMS,
} from "../game/run";
import { isDepartWellFuelSafe } from "./puzzle3";

describe("谜题 3 离井安全阈值", () => {
  it("第二段净耗 2.68 km/s 由 balance 现算得出，不含新的自由参数", () => {
    expect(SECOND_LEG_CRUISE_FUEL_KMS).toBeCloseTo(0.08, 6);
    expect(SECOND_LEG_NET_FUEL_KMS).toBeCloseTo(2.68, 6);
  });

  it("安全阈值是 2.90 km/s，而不是漏算巡航的 2.80 km/s", () => {
    expect(MIN_FUEL_TO_DEPART_WELL_KMS).toBeCloseTo(2.9, 6);
    expect(MIN_FUEL_TO_DEPART_WELL_KMS).toBeGreaterThan(2.8);
  });

  it("回归：2.82 km/s 必须判为不安全（旧实现漏报，导致自动巡航中滞留）", () => {
    expect(isDepartWellFuelSafe(2.82)).toBe(false);
  });

  it("恰好 2.90 km/s 判为安全，略低一点判为不安全", () => {
    expect(isDepartWellFuelSafe(MIN_FUEL_TO_DEPART_WELL_KMS)).toBe(true);
    expect(isDepartWellFuelSafe(2.89)).toBe(false);
  });
});
