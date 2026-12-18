import {
  computeLearningGain,
  createEmptyQuizRecord,
  createQuizAttempt,
  parseQuizRecord,
  QUIZ_QUESTIONS,
  QUIZ_STORAGE_KEY,
  withQuizAttempt,
  type QuizPhase,
  type QuizRecord,
} from "../game/quiz";
import { createFocusTrap } from "./focusTrap";

/**
 * 航前 / 航后科普快测模态框。
 *
 * 复用冷灰航电模态视觉语言，不依赖任何第三方库；支持键盘 Escape 关闭，
 * 并在打开时隔离主界面 Space 推进，提交后展示逐题物理口径解析与航前/航后增益对照。
 */

/**
 * 把模态框内容区滚回顶部。
 * 航前/航后提交后内容区会被重排成对比视图，若停在底部玩家就看不到学习增益对比条。
 */
export function resetScrollTop(container: { scrollTop: number }): void {
  container.scrollTop = 0;
}

export function loadQuizRecord(): QuizRecord {
  try {
    if (typeof localStorage === "undefined") return createEmptyQuizRecord();
    return parseQuizRecord(localStorage.getItem(QUIZ_STORAGE_KEY));
  } catch {
    return createEmptyQuizRecord();
  }
}

export function saveQuizRecord(record: QuizRecord): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(QUIZ_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // 隐私模式或配额受限时静默忽略
  }
}

export interface QuizModalOptions {
  readonly getRecord: () => QuizRecord;
  readonly onComplete: (nextRecord: QuizRecord, phase: QuizPhase) => void;
  readonly onClickSound?: () => void;
  readonly onClose?: () => void;
}

export interface QuizModalHandle {
  readonly el: HTMLElement;
  open(phase: QuizPhase): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

const OPTION_LETTERS: readonly string[] = ["A", "B", "C", "D"];

export function createQuizModal(options: QuizModalOptions): QuizModalHandle {
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.hidden = true;
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", "科普认知快测");

  const dialog = document.createElement("div");
  dialog.className = "modal-card quiz-card";

  const header = document.createElement("div");
  header.className = "modal-header";

  const titleWrap = document.createElement("div");
  const titleEl = document.createElement("h2");
  titleEl.className = "modal-title";
  const subtitleEl = document.createElement("p");
  subtitleEl.className = "modal-subtitle";
  titleWrap.append(titleEl, subtitleEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "modal-close";
  closeBtn.textContent = "关闭";
  closeBtn.setAttribute("aria-label", "关闭科普测验");

  header.append(titleWrap, closeBtn);

  const body = document.createElement("div");
  body.className = "quiz-body";

  const footer = document.createElement("div");
  footer.className = "quiz-footer";

  const statusText = document.createElement("span");
  statusText.className = "quiz-status";

  const submitBtn = document.createElement("button");
  submitBtn.type = "button";
  submitBtn.className = "title-primary quiz-submit";
  submitBtn.textContent = "提交判读";

  footer.append(statusText, submitBtn);
  dialog.append(header, body, footer);
  backdrop.append(dialog);

  const focusTrap = createFocusTrap(dialog);
  let openState = false;
  let currentPhase: QuizPhase = "pre";
  let selected: number[] = QUIZ_QUESTIONS.map(() => -1);
  let submitted = false;

  const updateStatus = (): void => {
    if (submitted) {
      const gain = computeLearningGain(options.getRecord());
      statusText.textContent = gain.headline;
      submitBtn.hidden = true;
      return;
    }
    const answered = selected.filter((v) => v >= 0).length;
    statusText.textContent = `已选 ${answered} / ${QUIZ_QUESTIONS.length} 题`;
    submitBtn.hidden = false;
    submitBtn.disabled = answered < QUIZ_QUESTIONS.length;
  };

  const renderQuestions = (): void => {
    body.replaceChildren();
    const record = options.getRecord();
    const existingAttempt = currentPhase === "pre" ? record.pre : record.post;

    if (submitted) {
      const gain = computeLearningGain(record);
      const summary = document.createElement("div");
      summary.className = "quiz-summary";

      const headline = document.createElement("p");
      headline.className = "quiz-summary-headline";
      headline.textContent = gain.headline;
      summary.append(headline);

      if (gain.preScore !== null && gain.postScore !== null) {
        const bars = document.createElement("div");
        bars.className = "quiz-gain-bars";

        const makeBar = (label: string, score: number, accent: boolean): HTMLElement => {
          const row = document.createElement("div");
          row.className = "quiz-gain-row";
          const name = document.createElement("span");
          name.className = "quiz-gain-label";
          name.textContent = `${label} ${score}/${gain.total}`;
          const track = document.createElement("div");
          track.className = "quiz-gain-track";
          const fill = document.createElement("span");
          fill.className = accent ? "quiz-gain-fill is-post" : "quiz-gain-fill";
          fill.style.width = `${Math.round((score / gain.total) * 100)}%`;
          track.append(fill);
          row.append(name, track);
          return row;
        };

        bars.append(
          makeBar("航前摸底", gain.preScore, false),
          makeBar("航后复测", gain.postScore, true),
        );
        summary.append(bars);
      }

      const retestBtn = document.createElement("button");
      retestBtn.type = "button";
      retestBtn.className = "title-secondary quiz-retest";
      retestBtn.textContent = "重新作答本轮";
      retestBtn.addEventListener("click", (event) => {
        event.stopPropagation();
        options.onClickSound?.();
        selected = QUIZ_QUESTIONS.map(() => -1);
        submitted = false;
        renderQuestions();
      });
      summary.append(retestBtn);
      body.append(summary);
    }

    QUIZ_QUESTIONS.forEach((question, qIndex) => {
      const item = document.createElement("article");
      item.className = "quiz-item";

      const meta = document.createElement("div");
      meta.className = "quiz-item-meta";
      const badge = document.createElement("span");
      badge.className = "quiz-badge";
      badge.textContent = `${question.factCard} · ${question.claimRef} · ${question.claimTier}`;
      const topic = document.createElement("span");
      topic.className = "quiz-topic";
      topic.textContent = `Q${qIndex + 1} · ${question.topic}`;
      meta.append(topic, badge);

      const prompt = document.createElement("p");
      prompt.className = "quiz-prompt";
      prompt.textContent = question.prompt;

      const list = document.createElement("div");
      list.className = "quiz-options";
      list.setAttribute("role", "radiogroup");
      list.setAttribute("aria-label", question.topic);

      const chosenIndex = submitted
        ? (existingAttempt?.answers[qIndex] ?? selected[qIndex] ?? -1)
        : (selected[qIndex] ?? -1);

      question.options.forEach((optText, optIndex) => {
        const btn = document.createElement("button");
        btn.type = "button";
        btn.className = "quiz-option";
        const isSelected = chosenIndex === optIndex;
        if (isSelected) btn.classList.add("is-selected");
        if (submitted) {
          btn.disabled = true;
          if (optIndex === question.correctIndex) {
            btn.classList.add("is-correct");
          } else if (isSelected && optIndex !== question.correctIndex) {
            btn.classList.add("is-wrong");
          }
        }
        const prefix = OPTION_LETTERS[optIndex] ?? String(optIndex + 1);
        btn.textContent = `${prefix}. ${optText}`;
        btn.setAttribute("aria-pressed", String(isSelected));
        btn.addEventListener("click", (event) => {
          event.stopPropagation();
          if (submitted) return;
          options.onClickSound?.();
          selected[qIndex] = optIndex;
          renderQuestions();
        });
        list.append(btn);
      });

      item.append(meta, prompt, list);

      if (submitted) {
        const explain = document.createElement("p");
        explain.className = "quiz-explanation";
        explain.textContent = question.explanation;
        item.append(explain);
      }

      body.append(item);
    });

    updateStatus();
  };

  const open = (phase: QuizPhase): void => {
    currentPhase = phase;
    openState = true;
    const record = options.getRecord();
    const existing = phase === "pre" ? record.pre : record.post;
    if (existing !== null) {
      selected = [...existing.answers];
      submitted = true;
    } else {
      selected = QUIZ_QUESTIONS.map(() => -1);
      submitted = false;
    }

    titleEl.textContent = phase === "pre" ? "航前科普摸底（4 题）" : "航后科普复测（4 题）";
    subtitleEl.textContent =
      phase === "pre"
        ? "不计入燃料与结局，用于通关后对照认知提升（对应 FC-01 ~ FC-04）。"
        : "答完即对照航前成绩，并同步写入结案任务海报。";

    renderQuestions();
    resetScrollTop(body);
    backdrop.hidden = false;
    focusTrap.activate(closeBtn);
  };

  const close = (): void => {
    if (!openState) return;
    openState = false;
    backdrop.hidden = true;
    focusTrap.deactivate();
    options.onClose?.();
  };

  submitBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    if (submitted) return;
    if (selected.some((v) => v < 0)) return;
    options.onClickSound?.();
    const attempt = createQuizAttempt(selected);
    const nextRecord = withQuizAttempt(options.getRecord(), currentPhase, attempt);
    saveQuizRecord(nextRecord);
    submitted = true;
    options.onComplete(nextRecord, currentPhase);
    renderQuestions();
    // 提交后内容区会被重建成「航前 vs 航后」对比视图，必须回到顶部才能第一眼看到增益对比。
    resetScrollTop(body);
  });

  closeBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    close();
  });

  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) {
      event.stopPropagation();
      close();
    }
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!openState) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };
  window.addEventListener("keydown", onKeyDown);

  return {
    el: backdrop,
    open,
    close,
    isOpen: () => openState,
    destroy: () => {
      focusTrap.destroy();
      window.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
    },
  };
}
