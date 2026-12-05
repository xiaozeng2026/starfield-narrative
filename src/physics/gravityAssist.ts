/**
 * 引力弹弓 Δv = 2·v∞·sin(δ/2)（数值总表 F-4、§3.5；FC-02）。
 * 二体冲量近似；行星参考系速率不变，速度变化来自行星公转。
 * 上限 2v∞ 出现在 δ=180°。
 * @param vInfinityKms 双曲超速（行星引力范围外相对行星的速率），单位 km/s，必须 >= 0
 * @param deflectionDeg 行星参考系里的偏转角，单位度，必须在 [0, 180]
 * @returns 日心速度变化量，单位 km/s
 */
export function gravityAssistDeltaVKms(vInfinityKms: number, deflectionDeg: number): number {
  if (!(vInfinityKms >= 0)) {
    throw new RangeError("vInfinityKms must be >= 0");
  }
  if (!(deflectionDeg >= 0 && deflectionDeg <= 180)) {
    throw new RangeError("deflectionDeg must be in [0, 180]");
  }
  const deflectionRad = (deflectionDeg * Math.PI) / 180;
  return 2 * vInfinityKms * Math.sin(deflectionRad / 2);
}
