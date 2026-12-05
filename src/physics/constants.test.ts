import { describe, expect, it } from "vitest";
import {
  AU_M,
  C,
  G,
  GM_SUN,
  HZ_INNER_SUN_AU,
  HZ_OUTER_SUN_AU,
  JULIAN_YEAR_S,
  L_SUN_W,
  M_SUN_KG,
  R_SUN_M,
  R_EARTH_M,
  R_JUP_M,
  SIGMA,
  T_SUN_K,
  WIEN_B,
} from "./constants";

describe("constants（数值总表 §一）", () => {
  it("各常量取值与数值总表 §一 一致", () => {
    expect(G).toBe(6.6743e-11);
    expect(C).toBe(299792458);
    expect(GM_SUN).toBe(1.32712440018e20);
    expect(M_SUN_KG).toBe(1.98847e30);
    expect(AU_M).toBe(1.495978707e11);
    expect(JULIAN_YEAR_S).toBe(31557600);
  });

  it("FC-01 新增常量与数值总表 §一 / §3.4 一致", () => {
    expect(SIGMA).toBe(5.670374419e-8);
    expect(WIEN_B).toBe(2.897771955e-3);
    expect(R_SUN_M).toBe(6.957e8);
    expect(L_SUN_W).toBe(3.828e26);
    expect(T_SUN_K).toBe(5772);
    expect(HZ_INNER_SUN_AU).toBe(0.99);
    expect(HZ_OUTER_SUN_AU).toBe(1.7);
  });

  it("FC-04 新增常量与数值总表 §一 / §3.6 一致", () => {
    expect(R_JUP_M).toBe(6.9911e7);
    expect(R_EARTH_M).toBe(6.371e6);
  });
});
