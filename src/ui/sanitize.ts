/**
 * 行星自定义命名的输入净化。
 *
 * 只保留可见字符：剔除 ASCII 控制字符与常见零宽字符，收拢连续空白，
 * 按 Unicode 码点安全截断到 16 个字符。空结果统一返回 null。
 */

const STRIPPED_CHARACTERS = /[\u0000-\u001F\u007F\u200B-\u200D\uFEFF]/g;
const WHITESPACE = /\s+/g;
const MAX_NAME_CODE_POINTS = 16;

export function sanitizePlanetName(raw: string | null | undefined): string | null {
  if (raw === null || raw === undefined) return null;
  const cleaned = raw
    // 先把所有空白（含 \t / \n 等控制类空白）收拢成普通空格。
    .replace(WHITESPACE, " ")
    // 再剔除其余控制字符与零宽字符；删除后可能留下相邻空格，末尾再收拢一次。
    .replace(STRIPPED_CHARACTERS, "")
    .replace(WHITESPACE, " ")
    .trim();
  if (cleaned.length === 0) return null;
  const codePoints = Array.from(cleaned);
  if (codePoints.length > MAX_NAME_CODE_POINTS) {
    return codePoints.slice(0, MAX_NAME_CODE_POINTS).join("");
  }
  return cleaned;
}
