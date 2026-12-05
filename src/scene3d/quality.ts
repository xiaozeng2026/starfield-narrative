/**
 * 三档 GPU 自适应画质配置与设备性能探测。
 *
 * 桌面独显/核显默认进入「电影（high）」档；轻薄本/中端移动设备默认「均衡（medium）」；
 * 低内存/低核数老旧设备自动落入「省电（low）」，并允许玩家在舰桥设置中心随时手动切换。
 */

export type QualityTier = "high" | "medium" | "low";

export interface QualityPreset {
  readonly tier: QualityTier;
  readonly label: string;
  readonly maxDpr: number;
  readonly bloomAllowed: boolean;
  readonly ambientDustVisible: boolean;
  readonly spaceMeteorsEnabled: boolean;
}

export const QUALITY_TIERS: readonly QualityTier[] = ["high", "medium", "low"];

export const QUALITY_PRESETS: Readonly<Record<QualityTier, QualityPreset>> = {
  high: {
    tier: "high",
    label: "电影",
    maxDpr: 1.5,
    bloomAllowed: true,
    ambientDustVisible: true,
    spaceMeteorsEnabled: true,
  },
  medium: {
    tier: "medium",
    label: "均衡",
    maxDpr: 1.25,
    bloomAllowed: true,
    ambientDustVisible: true,
    spaceMeteorsEnabled: true,
  },
  low: {
    tier: "low",
    label: "省电",
    maxDpr: 1.0,
    bloomAllowed: false,
    ambientDustVisible: false,
    spaceMeteorsEnabled: false,
  },
};

export interface DeviceHardwareHints {
  readonly deviceMemoryGb?: number;
  readonly hardwareConcurrency?: number;
  readonly viewportWidth?: number;
  readonly coarsePointer?: boolean;
}

export function isQualityTier(value: unknown): value is QualityTier {
  return value === "high" || value === "medium" || value === "low";
}

/** 纯函数设备性能分档，便于单元测试与无环境依赖调用。 */
export function resolveDefaultQuality(hints: DeviceHardwareHints): QualityTier {
  const mem = hints.deviceMemoryGb;
  const cores = hints.hardwareConcurrency;
  if ((typeof mem === "number" && mem > 0 && mem <= 2) || (typeof cores === "number" && cores > 0 && cores <= 2)) {
    return "low";
  }
  const isSmallOrTouch =
    hints.coarsePointer === true ||
    (typeof hints.viewportWidth === "number" && hints.viewportWidth > 0 && hints.viewportWidth <= 768);
  if (
    isSmallOrTouch ||
    (typeof mem === "number" && mem > 0 && mem <= 4) ||
    (typeof cores === "number" && cores > 0 && cores <= 4)
  ) {
    return "medium";
  }
  return "high";
}

export function detectDefaultQuality(): QualityTier {
  if (typeof window === "undefined" || typeof navigator === "undefined") {
    return "high";
  }
  const nav = navigator as Navigator & { deviceMemory?: number };
  const coarsePointer =
    typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  return resolveDefaultQuality({
    deviceMemoryGb: nav.deviceMemory,
    hardwareConcurrency: nav.hardwareConcurrency,
    viewportWidth: window.innerWidth,
    coarsePointer,
  });
}

export function stepDownQuality(tier: QualityTier): QualityTier | null {
  if (tier === "high") return "medium";
  if (tier === "medium") return "low";
  return null;
}

export function capPixelRatioForTier(tier: QualityTier, rawRatio?: number): number {
  const base =
    typeof rawRatio === "number"
      ? rawRatio
      : typeof window !== "undefined"
        ? window.devicePixelRatio
        : 1;
  const safe = Number.isFinite(base) ? base : 1;
  return Math.min(Math.max(safe, 1), QUALITY_PRESETS[tier].maxDpr);
}
