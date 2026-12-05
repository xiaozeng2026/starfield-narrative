import { describe, expect, it } from "vitest";
import { PLANETS } from "../game/puzzles/fixtures";
import {
  densityFromGravityKgM3,
  meanDensityKgM3,
  surfaceGravityMs2,
} from "./surfaceGravity";

const M_EARTH_KG = 5.9722e24;
const R_EARTH_M = 6.371e6;

function planetById(id: string) {
  const planet = PLANETS.find((item) => item.id === id);
  if (planet === undefined) throw new Error(`缺少 fixture: ${id}`);
  return planet;
}

describe("surfaceGravityMs2（F-11）", () => {
  it("地球基准复算 g ≈ 9.820 m/s²", () => {
    expect(surfaceGravityMs2(M_EARTH_KG, R_EARTH_M)).toBeCloseTo(9.82, 2);
  });

  it("ARC-219 b 复算 g ≈ 11.52 m/s²", () => {
    const planet = planetById("planet-a");
    expect(surfaceGravityMs2(planet.massKg, planet.planetRadiusM)).toBeCloseTo(11.52, 1);
  });

  it("ARC-219 c 复算 g ≈ 13.10 m/s²", () => {
    const planet = planetById("planet-b");
    expect(surfaceGravityMs2(planet.massKg, planet.planetRadiusM)).toBeCloseTo(13.1, 1);
  });

  it("ARC-219 d 与地球基准一致", () => {
    const planet = planetById("planet-c");
    expect(surfaceGravityMs2(planet.massKg, planet.planetRadiusM)).toBeCloseTo(9.82, 2);
  });

  it("非正数或非有限输入抛 RangeError", () => {
    expect(() => surfaceGravityMs2(0, R_EARTH_M)).toThrow(RangeError);
    expect(() => surfaceGravityMs2(-1, R_EARTH_M)).toThrow(RangeError);
    expect(() => surfaceGravityMs2(M_EARTH_KG, 0)).toThrow(RangeError);
    expect(() => surfaceGravityMs2(Number.NaN, R_EARTH_M)).toThrow(RangeError);
    expect(() => surfaceGravityMs2(M_EARTH_KG, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });
});

describe("meanDensityKgM3（F-12）", () => {
  it("地球基准复算 ρ̄ ≈ 5513 kg/m³", () => {
    expect(meanDensityKgM3(M_EARTH_KG, R_EARTH_M)).toBeCloseTo(5513, -1);
  });

  it("ARC-219 b 复算 ρ̄ ≈ 5.39e3 kg/m³", () => {
    const planet = planetById("planet-a");
    expect(meanDensityKgM3(planet.massKg, planet.planetRadiusM)).toBeCloseTo(5388, -1);
  });

  it("ARC-219 c 复算 ρ̄ ≈ 4.76e2 kg/m³", () => {
    const planet = planetById("planet-b");
    expect(meanDensityKgM3(planet.massKg, planet.planetRadiusM)).toBeCloseTo(476, -1);
  });

  it("非正数输入抛 RangeError", () => {
    expect(() => meanDensityKgM3(0, R_EARTH_M)).toThrow(RangeError);
    expect(() => meanDensityKgM3(M_EARTH_KG, -1)).toThrow(RangeError);
  });
});

describe("densityFromGravityKgM3（F-12 反推）", () => {
  it("与 meanDensityKgM3 恒等（地球）", () => {
    const gravity = surfaceGravityMs2(M_EARTH_KG, R_EARTH_M);
    expect(densityFromGravityKgM3(gravity, R_EARTH_M)).toBeCloseTo(
      meanDensityKgM3(M_EARTH_KG, R_EARTH_M),
      6,
    );
  });

  it("三颗候选行星均满足恒等关系", () => {
    for (const planet of PLANETS) {
      const gravity = surfaceGravityMs2(planet.massKg, planet.planetRadiusM);
      const direct = meanDensityKgM3(planet.massKg, planet.planetRadiusM);
      const derived = densityFromGravityKgM3(gravity, planet.planetRadiusM);
      expect(derived / direct).toBeCloseTo(1, 9);
    }
  });

  it("非正数输入抛 RangeError", () => {
    expect(() => densityFromGravityKgM3(0, R_EARTH_M)).toThrow(RangeError);
    expect(() => densityFromGravityKgM3(9.82, 0)).toThrow(RangeError);
  });
});
