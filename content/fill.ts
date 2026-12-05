import type { NarrativeLine } from "./schema";

/** 把 text 里的 {name} 替换为调用方传入的值；缺值直接抛错，不留下未替换的占位。 */
export function fillTemplate(
  line: NarrativeLine,
  values: Record<string, string | number>,
): string {
  return line.text.replace(/\{([A-Za-z0-9_]+)\}/g, (_match: string, name: string): string => {
    const value = values[name];
    if (value === undefined) {
      throw new RangeError(`missing value for {${name}} in ${line.id}`);
    }
    return String(value);
  });
}
