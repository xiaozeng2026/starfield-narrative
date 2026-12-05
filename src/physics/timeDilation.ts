/**
 * 史瓦西时间膨胀系数 1/√(1−1/k)，k = r/r_s（数值总表 F-6、§3.2；FC-03）。
 * 静止观者、悬停观测；只取决于 r/r_s，与质量无关。
 * 定义域 rOverRs > 1（视界之外），否则抛 RangeError。
 * @param rOverRs 无量纲距离比 r/r_s
 * @returns 无量纲膨胀系数（远处流逝 / 本地固有时）
 */
export function timeDilationFactor(rOverRs: number): number {
  if (!(rOverRs > 1)) {
    throw new RangeError("rOverRs must be > 1 (outside the event horizon)");
  }
  return 1 / Math.sqrt(1 - 1 / rOverRs);
}

/**
 * 本地停留 localMonths 个月，远处观察者钟上流逝的月数（数值总表 §3.2）。
 * 单位陷阱（数值总表 §3.2）：返回的是月，换年需再除 12。
 * @param localMonths 本地固有时，单位月
 * @param rOverRs 无量纲距离比 r/r_s，必须 > 1
 * @returns 远处流逝时间，单位月
 */
export function elapsedMonthsFar(localMonths: number, rOverRs: number): number {
  return localMonths * timeDilationFactor(rOverRs);
}
