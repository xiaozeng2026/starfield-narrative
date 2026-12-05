import { describe, expect, it } from "vitest";
import { buildCodexEntries } from "./codex";

describe("codex 天体与物理原理图鉴现算一致性", () => {
  it("输出 4 份事实卡条目且关键物理数值与 PHYSICS-CLAIMS 复算结果一致", () => {
    const entries = buildCodexEntries();
    expect(entries).toHaveLength(4);
    expect(entries.map((e) => e.factCard)).toEqual(["FC-01", "FC-02", "FC-03", "FC-04"]);

    const star = entries[0]!;
    expect(star.rows[0]?.value).toContain("499.6 nm");
    expect(star.rows[0]?.value).toContain("G 型");

    const slingshot = entries[1]!;
    expect(slingshot.rows[0]?.value).toContain("12.0 km/s");

    const blackhole = entries[2]!;
    expect(blackhole.rows[0]?.value).toContain("1.974 AU");
    expect(blackhole.rows[1]?.value).toContain("1.155 年");

    const candidate = entries[3]!;
    expect(candidate.rows[1]?.value).toContain("9.820 m/s²");
    expect(candidate.rows[1]?.value).toContain("5513 kg/m³");
  });

  it("每张卡片都明确标注艺术处理边界，避免混淆物理结论与设计值", () => {
    const entries = buildCodexEntries();
    for (const entry of entries) {
      expect(entry.rows.some((r) => r.tier === "严格成立")).toBe(true);
      expect(entry.rows.some((r) => r.tier === "艺术处理")).toBe(true);
      expect(entry.caveat.length).toBeGreaterThan(10);
    }
  });
});
