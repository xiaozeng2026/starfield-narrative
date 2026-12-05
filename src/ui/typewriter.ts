/**
 * 轻量逐字显现控制器。
 *
 * 默认 35 ms/字；每个字用 180 ms 透明度缓入，避免整块硬弹出。
 * `prefers-reduced-motion: reduce` 时直接展示全文。
 * 外部调用 `complete()`（点击或空格）会立刻停止定时器并补齐全文。
 */
export interface Typewriter {
  play(text: string): void;
  complete(): void;
  isRevealing(): boolean;
  setInstant(instant: boolean): void;
  destroy(): void;
}

const CHAR_INTERVAL_MS = 35;
const FADE_MS = 180;

export function createTypewriter(
  el: HTMLElement,
  options: { readonly onTick?: () => void } = {},
): Typewriter {
  let timer: number | null = null;
  let spans: HTMLSpanElement[] = [];
  let nextIndex = 0;
  let revealing = false;
  let instantMode = false;

  const clearTimer = (): void => {
    if (timer !== null) {
      window.clearTimeout(timer);
      timer = null;
    }
  };

  const prefersReducedMotion = (): boolean =>
    window.matchMedia !== undefined &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const complete = (): void => {
    clearTimer();
    for (const span of spans) {
      span.style.opacity = "1";
    }
    revealing = false;
  };

  const play = (text: string): void => {
    clearTimer();
    el.textContent = "";
    el.setAttribute("aria-label", text);
    spans = [];
    nextIndex = 0;

    if (instantMode || prefersReducedMotion()) {
      el.textContent = text;
      revealing = false;
      return;
    }

    const fragment = document.createDocumentFragment();
    for (const char of Array.from(text)) {
      const span = document.createElement("span");
      span.textContent = char;
      span.style.opacity = "0";
      span.style.transition = `opacity ${FADE_MS}ms ease`;
      span.setAttribute("aria-hidden", "true");
      fragment.append(span);
      spans.push(span);
    }
    el.append(fragment);
    revealing = true;

    const step = (): void => {
      if (!revealing) return;
      const span = spans[nextIndex];
      if (span === undefined) {
        revealing = false;
        return;
      }
      span.style.opacity = "1";
      if (nextIndex % 3 === 0) options.onTick?.();
      nextIndex += 1;
      timer = window.setTimeout(step, CHAR_INTERVAL_MS);
    };
    step();
  };

  const destroy = (): void => {
    clearTimer();
    spans = [];
    nextIndex = 0;
    revealing = false;
    el.textContent = "";
  };

  return {
    play,
    complete,
    isRevealing: () => revealing,
    setInstant: (instant) => {
      instantMode = instant;
      if (instant && revealing) complete();
    },
    destroy,
  };
}
