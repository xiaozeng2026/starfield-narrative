/**
 * 极简无障碍焦点陷阱（Focus Trap）。
 *
 * 模态框打开时把 Tab / Shift+Tab 锁定在容器内的可聚焦元素之间循环，
 * 关闭时把焦点归还给打开前的触发元素，避免键盘用户误跳出弹窗操作底层界面。
 */

const FOCUSABLE_SELECTOR = [
  "button:not([disabled])",
  "a[href]",
  "input:not([disabled])",
  "select:not([disabled])",
  "textarea:not([disabled])",
  "[tabindex]:not([tabindex='-1'])",
].join(", ");

export function getFocusableElements(container: HTMLElement): HTMLElement[] {
  const nodes = Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));
  return nodes.filter((el) => !el.hidden && el.getAttribute("aria-hidden") !== "true");
}

/** 计算 Tab 键下一次应当聚焦的元素；若当前焦点在端点则返回循环目标，否则返回 null 交给浏览器默认行为。 */
export function resolveNextTrapFocus(
  focusables: readonly HTMLElement[],
  activeElement: Element | null,
  shiftKey: boolean,
): HTMLElement | null {
  if (focusables.length === 0) return null;
  const first = focusables[0]!;
  const last = focusables[focusables.length - 1]!;
  if (activeElement === null || !focusables.includes(activeElement as HTMLElement)) {
    return shiftKey ? last : first;
  }
  if (shiftKey && activeElement === first) return last;
  if (!shiftKey && activeElement === last) return first;
  return null;
}

export interface FocusTrapHandle {
  activate(initialFocus?: HTMLElement): void;
  deactivate(): void;
  destroy(): void;
}

export function createFocusTrap(container: HTMLElement): FocusTrapHandle {
  let active = false;
  let previouslyFocused: HTMLElement | null = null;

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!active || event.key !== "Tab") return;
    const focusables = getFocusableElements(container);
    if (focusables.length === 0) {
      event.preventDefault();
      return;
    }
    const target = resolveNextTrapFocus(focusables, document.activeElement, event.shiftKey);
    if (target !== null) {
      event.preventDefault();
      target.focus();
    }
  };

  window.addEventListener("keydown", onKeyDown, true);

  return {
    activate: (initialFocus?: HTMLElement) => {
      if (!active && document.activeElement instanceof HTMLElement) {
        previouslyFocused = document.activeElement;
      }
      active = true;
      if (initialFocus !== undefined) {
        initialFocus.focus();
      } else {
        getFocusableElements(container)[0]?.focus();
      }
    },
    deactivate: () => {
      if (!active) return;
      active = false;
      const restore = previouslyFocused;
      previouslyFocused = null;
      if (restore !== null && restore.isConnected) {
        restore.focus();
      }
    },
    destroy: () => {
      active = false;
      previouslyFocused = null;
      window.removeEventListener("keydown", onKeyDown, true);
    },
  };
}
