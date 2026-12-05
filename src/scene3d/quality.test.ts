import { describe, expect, it } from "vitest";
import {
  capPixelRatioForTier,
  isQualityTier,
  QUALITY_PRESETS,
  resolveDefaultQuality,
  stepDownQuality,
} from "./quality";

describe("quality presets & adaptive tier detection", () => {
  it("高配桌面设备默认命中电影档（high）", () => {
    expect(
      resolveDefaultQuality({
        deviceMemoryGb: 16,
        hardwareConcurrency: 12,
        viewportWidth: 1440,
        coarsePointer: false,
      }),
    ).toBe("high");
  });

  it("移动端或中端设备默认命中均衡档（medium）", () => {
    expect(
      resolveDefaultQuality({
        deviceMemoryGb: 8,
        hardwareConcurrency: 8,
        viewportWidth: 390,
        coarsePointer: true,
      }),
    ).toBe("medium");
    expect(
      resolveDefaultQuality({
        deviceMemoryGb: 4,
        hardwareConcurrency: 8,
        viewportWidth: 1280,
        coarsePointer: false,
      }),
    ).toBe("medium");
  });

  it("低内存或双核老旧设备自动降级为省电档（low）", () => {
    expect(resolveDefaultQuality({ deviceMemoryGb: 2, hardwareConcurrency: 4 })).toBe("low");
    expect(resolveDefaultQuality({ deviceMemoryGb: 8, hardwareConcurrency: 2 })).toBe("low");
  });

  it("像素比上限严格遵循各档位预设且安全处理非法值", () => {
    expect(capPixelRatioForTier("high", 2)).toBe(QUALITY_PRESETS.high.maxDpr);
    expect(capPixelRatioForTier("medium", 2)).toBe(QUALITY_PRESETS.medium.maxDpr);
    expect(capPixelRatioForTier("low", 2)).toBe(QUALITY_PRESETS.low.maxDpr);
    expect(capPixelRatioForTier("high", Number.NaN)).toBe(1);
    expect(capPixelRatioForTier("medium", Number.NaN)).toBe(1);
    expect(capPixelRatioForTier("low", Number.NaN)).toBe(1);
    expect(capPixelRatioForTier("high", 0.5)).toBe(1);
    expect(capPixelRatioForTier("low", 3)).toBe(1);
  });

  it("帧率看门狗逐级降档与类型守卫正确", () => {
    expect(stepDownQuality("high")).toBe("medium");
    expect(stepDownQuality("medium")).toBe("low");
    expect(stepDownQuality("low")).toBeNull();
    expect(isQualityTier("high")).toBe(true);
    expect(isQualityTier("ultra")).toBe(false);
  });
});
