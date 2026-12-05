import { describe, expect, it } from "vitest";
import { resolveNextTrapFocus } from "./focusTrap";

describe("focusTrap 模态焦点循环逻辑", () => {
  const a = { id: "a" } as unknown as HTMLElement;
  const b = { id: "b" } as unknown as HTMLElement;
  const c = { id: "c" } as unknown as HTMLElement;
  const list = [a, b, c];

  it("在末项按 Tab 循环回首项，在首项按 Shift+Tab 循环到末项", () => {
    expect(resolveNextTrapFocus(list, c, false)).toBe(a);
    expect(resolveNextTrapFocus(list, a, true)).toBe(c);
  });

  it("在中间项按 Tab / Shift+Tab 时交回浏览器默认顺序", () => {
    expect(resolveNextTrapFocus(list, b, false)).toBeNull();
    expect(resolveNextTrapFocus(list, b, true)).toBeNull();
  });

  it("焦点游离在容器外时自动拉回首项或末项，空列表返回 null", () => {
    const outside = { id: "out" } as unknown as HTMLElement;
    expect(resolveNextTrapFocus(list, outside, false)).toBe(a);
    expect(resolveNextTrapFocus(list, outside, true)).toBe(c);
    expect(resolveNextTrapFocus([], outside, false)).toBeNull();
  });
});
