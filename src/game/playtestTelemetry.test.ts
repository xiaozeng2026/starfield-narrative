import { describe, expect, it } from "vitest";
import {
  createEmptyPlaytestTelemetry,
  formatDurationLabel,
  formatPlaytestReceipt,
  markAutopilotUsed,
  markPlaytestEnded,
  markPlaytestStarted,
  markPuzzleEntered,
  markPuzzleSolved,
  markSurfaceEnded,
  markSurfaceEntered,
  parsePlaytestTelemetry,
  recordCodexOpened,
  recordFlightCollision,
  recordPuzzleAttempt,
} from "./playtestTelemetry";
import { createEmptyQuizRecord, createQuizAttempt, withQuizAttempt } from "./quiz";

describe("playtestTelemetry 匿名试玩计时与回执纯逻辑", () => {
  it("完整通关与前后测记录能生成准确的单行可复算回执", () => {
    const t0 = 1_700_000_000_000;
    let rec = createEmptyPlaytestTelemetry();
    rec = markPlaytestStarted(rec, t0, "390x844");
    rec = markPuzzleEntered(rec, "p1", t0 + 60_000);
    rec = recordPuzzleAttempt(rec, "p1");
    rec = markPuzzleSolved(rec, "p1", t0 + 114_000);
    rec = recordFlightCollision(rec, "toWell");
    rec = markPuzzleEntered(rec, "p2", t0 + 180_000);
    rec = recordPuzzleAttempt(rec, "p2");
    rec = recordPuzzleAttempt(rec, "p2");
    rec = markPuzzleSolved(rec, "p2", t0 + 218_000);
    rec = markPuzzleEntered(rec, "p3", t0 + 300_000);
    rec = recordPuzzleAttempt(rec, "p3");
    rec = markPuzzleSolved(rec, "p3", t0 + 392_000, "1.5r_s");
    rec = markAutopilotUsed(rec);
    rec = markPuzzleEntered(rec, "p4", t0 + 480_000);
    rec = recordPuzzleAttempt(rec, "p4");
    rec = markPuzzleSolved(rec, "p4", t0 + 595_000, "3/3");
    rec = markSurfaceEntered(rec, t0 + 600_000);
    rec = markSurfaceEnded(rec, t0 + 646_000);
    rec = recordCodexOpened(rec);
    rec = recordCodexOpened(rec);
    rec = markPlaytestEnded(rec, t0 + 702_000); // 11m42s

    const pre = createQuizAttempt([0, 0, 0, 0], "2026-12-09T10:00:00Z"); // 1/4: ✓✗✗✗
    const post = createQuizAttempt([0, 1, 2, 1], "2026-12-09T10:12:00Z"); // 4/4: ✓✓✓✓
    const quizRecord = withQuizAttempt(
      withQuizAttempt(createEmptyQuizRecord(), "pre", pre),
      "post",
      post,
    );

    const receipt = formatPlaytestReceipt({
      telemetry: rec,
      endingId: "third",
      quizRecord,
    });

    expect(receipt).toContain("[星空试玩回执 v1.2]");
    expect(receipt).toContain("时长 11m42s");
    expect(receipt).toContain("P1:54s(1次)");
    expect(receipt).toContain("P2:38s(2次)");
    expect(receipt).toContain("P3:1m32s(1次,1.5r_s)");
    expect(receipt).toContain("P4:1m55s(1次,3/3)");
    expect(receipt).toContain("EVA:46s");
    expect(receipt).toContain("擦碰 1+0(含自动巡航)");
    expect(receipt).toContain("测验 1/4→4/4(+3 前[✓✗✗✗]后[✓✓✓✓])");
    expect(receipt).toContain("图鉴 2次");
    expect(receipt).toContain("结局:third");
    expect(receipt).toContain("390x844");
  });

  it("未测验与未完成节点如实输出占位符，绝不伪造数据", () => {
    const rec = createEmptyPlaytestTelemetry(null, "1280x800");
    const receipt = formatPlaytestReceipt({
      telemetry: rec,
      endingId: "stalled",
      quizRecord: createEmptyQuizRecord(),
    });
    expect(receipt).toContain("时长 —");
    expect(receipt).toContain("P1:— P2:— P3:— P4:—");
    expect(receipt).toContain("EVA:—");
    expect(receipt).toContain("测验 未测");
    expect(receipt).toContain("结局:stalled");
  });

  it("parsePlaytestTelemetry 支持合法往返并拦截损坏与原型污染输入", () => {
    const t0 = 1_700_000_000_000;
    const original = recordCodexOpened(markPlaytestStarted(createEmptyPlaytestTelemetry(), t0, "390x844"));
    const restored = parsePlaytestTelemetry(JSON.stringify(original));
    expect(restored).toEqual(original);

    const polluted = parsePlaytestTelemetry('{"version":1,"__proto__":{"polluted":true}}');
    expect(polluted).toEqual(createEmptyPlaytestTelemetry());
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();

    expect(parsePlaytestTelemetry("{bad json")).toEqual(createEmptyPlaytestTelemetry());
    expect(parsePlaytestTelemetry('{"version":2}')).toEqual(createEmptyPlaytestTelemetry());
  });

  it("formatDurationLabel 正确格式化秒与分秒", () => {
    expect(formatDurationLabel(null)).toBe("—");
    expect(formatDurationLabel(-5)).toBe("—");
    expect(formatDurationLabel(9)).toBe("9s");
    expect(formatDurationLabel(65)).toBe("1m05s");
    expect(formatDurationLabel(720)).toBe("12m00s");
  });
});
