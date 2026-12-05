import { describe, expect, it } from "vitest";
import { sanitizePlanetName } from "./sanitize";

describe("sanitizePlanetName", () => {
  it("空输入返回 null", () => {
    expect(sanitizePlanetName(null)).toBeNull();
    expect(sanitizePlanetName(undefined)).toBeNull();
    expect(sanitizePlanetName("")).toBeNull();
    expect(sanitizePlanetName("   \t\n ")).toBeNull();
  });

  it("剔除 ASCII 控制字符与零宽字符", () => {
    expect(sanitizePlanetName("A\u0000B\u001FC\u007F")).toBe("ABC");
    expect(sanitizePlanetName("星\u200B尘\u200C\u200D\uFEFF")).toBe("星尘");
  });

  it("收拢连续空白并去掉首尾空白", () => {
    expect(sanitizePlanetName("  星   尘\t号  ")).toBe("星 尘 号");
    expect(sanitizePlanetName("ARC  219   d")).toBe("ARC 219 d");
  });

  it("按 Unicode 码点截断到 16 个字符，不切断代理对", () => {
    const emoji = "🚀".repeat(20);
    const result = sanitizePlanetName(emoji);
    expect(result).not.toBeNull();
    expect(Array.from(result ?? "")).toHaveLength(16);
    expect(result).toBe("🚀".repeat(16));
  });

  it("保留正常中文命名", () => {
    expect(sanitizePlanetName("望舒")).toBe("望舒");
    expect(sanitizePlanetName(" 望 舒 ")).toBe("望 舒");
  });
});
