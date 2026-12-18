import { describe, expect, it, vi } from "vitest";
import { resetScrollTop } from "./quizModal";
import { releasePointerFocus } from "./surfaceSurvey";

/**
 * O3 两处已复现交互问题的回归测试（纯 Node 环境，不依赖 DOM 实现）：
 * 1. EVA 点击「自动导航 / 部署仪器」后按钮焦点未释放，紧接着按 E / WASD 被
 *    scene3d 的 isInteractiveTarget 拦截，表现为「按了没反应」；
 * 2. 航前/航后测验提交后内容区停在底部，看不到顶部学习增益对比条。
 */
describe("surfaceSurvey 按钮焦点释放", () => {
  it("执行完按钮动作后调用一次 blur，把焦点还给场景", () => {
    const blur = vi.fn();
    releasePointerFocus({ blur });
    expect(blur).toHaveBeenCalledTimes(1);
  });

  it("无可释放目标时安全跳过，不抛错", () => {
    expect(() => releasePointerFocus(null)).not.toThrow();
  });
});

describe("quizModal 提交后回顶", () => {
  it("把内容区 scrollTop 归零，确保第一眼看到航前/航后增益对比", () => {
    const body = { scrollTop: 1280 };
    resetScrollTop(body);
    expect(body.scrollTop).toBe(0);
  });

  it("已在顶部时保持 0，不做多余位移", () => {
    const body = { scrollTop: 0 };
    resetScrollTop(body);
    expect(body.scrollTop).toBe(0);
  });
});
