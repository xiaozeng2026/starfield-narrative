/**
 * 史瓦西时间膨胀系数 1/√(1−1/k)，k = r/r_s（数值总表 F-6、§3.2；FC-03）。
 * 静止观者、悬停观测；只取决于 r/r_s，与质量无关。
 * 定义域 rOverRs > 1（视界之外），否则抛 RangeError。
 * @param rOverRs 无量纲距离比 r/r_s
 * @returns 无量纲膨胀系数（远处流逝 / 本地固有时）
 */
export function timeDilationFactor(rOverRs: number): number {
  if (!Number.isFinite(rOverRs)) {
    throw new RangeError("rOverRs must be a finite number");
  }
  if (!(rOverRs > 1)) {
    throw new RangeError("rOverRs must be > 1 (outside the event horizon)");
  }
  const factor = 1 / Math.sqrt(1 - 1 / rOverRs);
  if (!Number.isFinite(factor)) {
    throw new RangeError("time dilation factor must be finite");
  }
  return factor;
}

/**
 * 本地停留 localMonths 个月，远处观察者钟上流逝的月数（数值总表 §3.2）。
 * 单位陷阱（数值总表 §3.2）：返回的是月，换年需再除 12。
 * @param localMonths 本地固有时，单位月
 * @param rOverRs 无量纲距离比 r/r_s，必须 > 1
 * @returns 远处流逝时间，单位月
 */
export function elapsedMonthsFar(localMonths: number, rOverRs: number): number {
  if (!Number.isFinite(localMonths) || localMonths < 0) {
    throw new RangeError("localMonths must be a finite non-negative number");
  }
  // 零时长也必须走距离校验，不能因为乘法结果为 0 而绕过 rOverRs 定义域。
  const monthsFar = localMonths * timeDilationFactor(rOverRs);
  if (!Number.isFinite(monthsFar)) {
    throw new RangeError("elapsed months must be finite");
  }
  return monthsFar;
}
