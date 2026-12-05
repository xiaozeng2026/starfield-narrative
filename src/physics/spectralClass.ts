/**
 * 光谱型判定（FC-01「光谱型对照表」）。
 * 温度范围为人为约定；边界取各型下限含、上限不含：O 为 > 30000 K，低于 2400 K 亦归 M。
 * @param temperatureK 表面有效温度，单位 K，必须 > 0
 * @returns 光谱型 O / B / A / F / G / K / M
 */
export function spectralClassOf(
  temperatureK: number,
): "O" | "B" | "A" | "F" | "G" | "K" | "M" {
  if (!(temperatureK > 0)) {
    throw new RangeError("temperatureK must be > 0");
  }
  if (temperatureK > 30000) {
    return "O";
  }
  if (temperatureK >= 10000) {
    return "B";
  }
  if (temperatureK >= 7500) {
    return "A";
  }
  if (temperatureK >= 6000) {
    return "F";
  }
  if (temperatureK >= 5200) {
    return "G";
  }
  if (temperatureK >= 3700) {
    return "K";
  }
  return "M";
}
