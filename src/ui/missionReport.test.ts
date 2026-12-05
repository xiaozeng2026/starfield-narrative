import { describe, expect, it, vi } from "vitest";
import { createEmptyQuizRecord, createQuizAttempt, withQuizAttempt } from "../game/quiz";
import { createInitialState } from "../game/state";
import {
  buildMissionReportSummary,
  exportPosterPng,
  POSTER_HEIGHT,
  POSTER_WIDTH,
} from "./missionReport";

describe("missionReport 结案报告摘要纯逻辑", () => {
  it("海报画幅固定为 1080×1920 且正确格式化遥测、下潜与测验增益", () => {
    expect(POSTER_WIDTH).toBe(1080);
    expect(POSTER_HEIGHT).toBe(1920);

    const state = {
      ...createInitialState(),
      fuelKms: 4.35,
      fuelCapKms: 7.0,
      timeYears: 8.64,
      cognition: 84,
      puzzle4EvidenceCorrectCount: 3,
    };
    const pre = createQuizAttempt([0, 0, 0, 0], "2026-12-05T01:00:00Z");
    const post = createQuizAttempt([0, 1, 2, 1], "2026-12-05T01:15:00Z");
    const quizRecord = withQuizAttempt(
      withQuizAttempt(createEmptyQuizRecord(), "pre", pre),
      "post",
      post,
    );

    const summary = buildMissionReportSummary({
      endingId: "third",
      state,
      planetArchiveLabel: "ARC-219 d ·「新岸」",
      diveMonths: 13.86,
      quizRecord,
      generatedDate: "2026-12-05",
    });

    expect(summary.endingTitle).toContain("第三种");
    expect(summary.archiveLabel).toBe("ARC-219 d ·「新岸」");
    expect(summary.metrics[0].value).toBe("4.35 km/s");
    expect(summary.metrics[1].value).toBe("8.64 年");
    expect(summary.metrics[2].value).toBe("84 / 100");
    expect(summary.metrics[3].value).toBe("3 / 3");
    expect(summary.diveSummary).toContain("13.9 个月");
    expect(summary.learningGain.deltaScore).toBe(3);
    expect(summary.scienceFootnote).toContain("虚构编目");
  });

  it("未下潜与未测验时不伪造数据", () => {
    const summary = buildMissionReportSummary({
      endingId: "stalled",
      state: createInitialState(),
      planetArchiveLabel: null,
      diveMonths: null,
      quizRecord: createEmptyQuizRecord(),
      generatedDate: "2026-12-05",
    });

    expect(summary.archiveLabel).toContain("未完成");
    expect(summary.diveSummary).toContain("未执行");
    expect(summary.learningGain.preScore).toBeNull();
    expect(summary.learningGain.postScore).toBeNull();
  });

  it("exportPosterPng 在支持文件分享的移动端优先调用 Web Share，取消时返回 cancelled", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const shareOk = vi.fn().mockResolvedValue(undefined);
    const outcomeOk = await exportPosterPng({
      blob,
      dataUrl: "data:image/png;base64,AA==",
      filename: "poster.png",
      nav: { canShare: () => true, share: shareOk },
    });
    expect(outcomeOk).toBe("shared");
    expect(shareOk).toHaveBeenCalledTimes(1);

    const abortErr = Object.assign(new Error("cancelled"), { name: "AbortError" });
    const outcomeCancel = await exportPosterPng({
      blob,
      dataUrl: "data:image/png;base64,AA==",
      filename: "poster.png",
      nav: { canShare: () => true, share: vi.fn().mockRejectedValue(abortErr) },
    });
    expect(outcomeCancel).toBe("cancelled");
  });

  it("exportPosterPng 在不支持分享时优先使用 Blob ObjectURL 触发下载", async () => {
    const blob = new Blob(["png"], { type: "image/png" });
    const triggerDownload = vi.fn();
    const outcome = await exportPosterPng({
      blob,
      dataUrl: "data:image/png;base64,AA==",
      filename: "poster.png",
      nav: { canShare: () => false },
      createObjectUrl: () => "blob:mock-poster",
      revokeObjectUrl: vi.fn(),
      triggerDownload,
    });
    expect(outcome).toBe("downloaded");
    expect(triggerDownload).toHaveBeenCalledWith("blob:mock-poster", "poster.png");
  });
});
