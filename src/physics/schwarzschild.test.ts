import { describe, expect, it } from "vitest";
import { AU_M, M_SUN_KG } from "./constants";
import { schwarzschildRadiusM } from "./schwarzschild";

const REL_TOL = 1e-3;

describe("schwarzschildRadiusM（数值总表 §3.1）", () => {
  const radiusM = schwarzschildRadiusM(1e8 * M_SUN_KG);

  it("M = 1e8 M☉ → 2.953e11 m（相对容差 1e-3）", () => {
    expect(Math.abs(radiusM - 2.953e11) / 2.953e11).toBeLessThanOrEqual(REL_TOL);
  });

  it("M = 1e8 M☉ → 1.974 AU（相对容差 1e-3）", () => {
    const radiusAu = radiusM / AU_M;
    expect(Math.abs(radiusAu - 1.974) / 1.974).toBeLessThanOrEqual(REL_TOL);
  });
});
