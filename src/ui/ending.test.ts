import { describe, expect, it } from "vitest";
import { describeRecoveryHint } from "./ending";

const FINAL_ENDINGS = ["settle", "solo", "third"] as const;
const HARD_ENDINGS = ["stalled", "blind", "late"] as const;
const NODES = [
  "a1-01-wake",
  "a1-05-why-here",
  "a1-06-transition",
  "b2-01-arrival",
  "b2-02-slingshot",
  "b2-04-dive-choice",
  "b2-06-transition",
  "c3-04-choice",
];

describe("分幕次无剧透复盘", () => {
  it("第一幕的滞留复盘只讲第一幕机制，绝不提弹弓与黑洞", () => {
    const hint = describeRecoveryHint("stalled", "a1-06-transition");
    expect(hint).toContain("自动巡航");
    expect(hint).toContain("0.2 km/s");
    expect(hint).not.toMatch(/弹弓|黑洞|引力井|下潜/);
  });

  it("第二幕的滞留复盘给出 2.90 km/s 的离井燃料下限", () => {
    const hint = describeRecoveryHint("stalled", "b2-06-transition");
    expect(hint).toContain("2.90 km/s");
    expect(hint).toContain("弹弓");
  });

  it("迟到复盘按幕次切换：第一幕讲启航，第二幕起讲 0.30 年代价", () => {
    expect(describeRecoveryHint("late", "a1-06-transition")).not.toMatch(/弹弓|下潜/);
    const later = describeRecoveryHint("late", "b2-06-transition");
    expect(later).toContain("0.30 年");
    expect(later).toContain("下潜");
  });

  it("失明复盘点明认知阈值，第一幕不提下潜", () => {
    expect(describeRecoveryHint("blind", "b2-04-dive-choice")).toContain("认知低于 20");
    const firstAct = describeRecoveryHint("blind", "a1-05-why-here");
    expect(firstAct).toContain("认知低于 20");
    expect(firstAct).not.toMatch(/下潜/);
  });

  it("三个软结局没有复盘提示", () => {
    for (const ending of FINAL_ENDINGS) {
      for (const node of NODES) {
        expect(describeRecoveryHint(ending, node)).toBeNull();
      }
    }
  });

  it("任何幕次、任何硬结局都不出现直接答案", () => {
    for (const ending of HARD_ENDINGS) {
      for (const node of NODES) {
        const hint = describeRecoveryHint(ending, node);
        expect(hint).not.toBeNull();
        expect(hint ?? "").not.toMatch(/西侧|东侧|ARC-219|planet-c|第三种/);
      }
    }
  });
});
