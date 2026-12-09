import { ENDINGS, type EndingId } from "../../content/endings";
import {
  COGNITION_FAIL_BELOW,
  FUEL_FAIL_BELOW_KMS,
  PUZZLE4_EVIDENCE_TOTAL,
  THIRD_OPTION_MIN_COGNITION,
  THIRD_OPTION_MIN_FUEL_KMS,
} from "../config/balance";
import { isThirdOptionUnlocked } from "../game/resolve";
import type { FinalChoice, GameState } from "../game/types";

const ENDING_LABELS: Readonly<Record<EndingId, string>> = {
  stalled: "滞留",
  blind: "失明",
  late: "迟到",
  settle: "归顺",
  solo: "独走",
  third: "第三种",
};

/** 死因摘要：明确点名触发了哪一条阈值，顺序与 resolveEnding 一致。 */
function describeThreshold(endingId: EndingId, state: GameState): string | null {
  if (endingId === "stalled") {
    return (
      `先死在船上：燃料 ${state.fuelKms.toFixed(1)} km/s，` +
      `低于 ${FUEL_FAIL_BELOW_KMS.toFixed(1)} km/s 的滞留线。`
    );
  }
  if (endingId === "blind") {
    return `再死在脑子里：认知 ${state.cognition.toFixed(0)}，低于 ${COGNITION_FAIL_BELOW} 的失明线。`;
  }
  if (endingId === "late") {
    return `最后死在路上：倒计时 ${state.timeYears.toFixed(2)} 年，已经归零。`;
  }
  return null;
}

export type EndingPanelOptions = {
  endingId: EndingId;
  state: GameState;
  onRestart: () => void;
  /** 如「ARC-219 d ·「新岸」」；为空时只显示编目。 */
  planetArchiveLabel?: string;
  /** 航前 / 航后认知对照摘要 */
  quizGainSummary?: string;
  postQuizDone?: boolean;
  onOpenPostQuiz?: () => void;
  onOpenPoster?: () => void;
  onOpenCodex?: () => void;
  /** 复制单行匿名试玩回执（用于真人节奏与前后测数据回收）。 */
  onCopyReceipt?: () => Promise<boolean>;
};

/** 结局页：结局正文 +（硬结局的）死因摘要 + 重新开始。 */
export function createEndingPanel(options: EndingPanelOptions): HTMLElement {
  const panel = document.createElement("section");
  panel.className = "ending-panel";
  panel.setAttribute("aria-label", "结局");

  const kicker = document.createElement("p");
  kicker.className = "ending-kicker";
  kicker.textContent = `结局 · ${ENDING_LABELS[options.endingId]}`;

  const text = document.createElement("p");
  text.className = "ending-text";
  text.textContent = ENDINGS[options.endingId];

  panel.append(kicker, text);

  if (options.planetArchiveLabel !== undefined && options.planetArchiveLabel.length > 0) {
    const archive = document.createElement("p");
    archive.className = "ending-hint";
    archive.textContent = `目标档案：${options.planetArchiveLabel}`;
    panel.insertBefore(archive, text);
  }

  const reason = describeThreshold(options.endingId, options.state);
  if (reason !== null) {
    const reasonEl = document.createElement("p");
    reasonEl.className = "ending-reason";
    reasonEl.textContent = reason;
    panel.append(reasonEl);
  }

  if (options.quizGainSummary !== undefined && options.quizGainSummary.length > 0) {
    const gainBox = document.createElement("p");
    gainBox.className = "ending-quiz-summary";
    gainBox.textContent = `科普认知记录：${options.quizGainSummary}`;
    panel.append(gainBox);
  }

  const actions = document.createElement("div");
  actions.className = "ending-actions";

  if (options.onOpenPostQuiz !== undefined) {
    const quizBtn = document.createElement("button");
    quizBtn.type = "button";
    quizBtn.className = "puzzle-side ending-action-accent";
    quizBtn.textContent = options.postQuizDone ? "查看科普认知对照" : "航后科普复测（4 题）";
    quizBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      options.onOpenPostQuiz?.();
    });
    actions.append(quizBtn);
  }

  if (options.onOpenPoster !== undefined) {
    const posterBtn = document.createElement("button");
    posterBtn.type = "button";
    posterBtn.className = "puzzle-side ending-action-accent";
    posterBtn.textContent = "生成结案海报（PNG）";
    posterBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      options.onOpenPoster?.();
    });
    actions.append(posterBtn);
  }

  if (options.onOpenCodex !== undefined) {
    const codexBtn = document.createElement("button");
    codexBtn.type = "button";
    codexBtn.className = "puzzle-side";
    codexBtn.textContent = "天体原理图鉴";
    codexBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      options.onOpenCodex?.();
    });
    actions.append(codexBtn);
  }

  if (options.onCopyReceipt !== undefined) {
    const receiptBtn = document.createElement("button");
    receiptBtn.type = "button";
    receiptBtn.className = "puzzle-side";
    receiptBtn.textContent = "复制试玩回执";
    receiptBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      void options.onCopyReceipt?.().then((copied) => {
        receiptBtn.textContent = copied ? "已复制回执 ✓" : "复制受限";
      });
    });
    actions.append(receiptBtn);
  }

  const restart = document.createElement("button");
  restart.type = "button";
  restart.className = "puzzle-side";
  restart.textContent = "重新开始";
  restart.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onRestart();
  });
  actions.append(restart);
  panel.append(actions);

  return panel;
}

export type FinalChoiceOptions = {
  state: GameState;
  onChoose: (choice: FinalChoice) => void;
  canUseAiForecast?: () => boolean;
  onAiForecastUsed?: () => boolean;
  /** 如「ARC-219 d ·「新岸」」；为空时只显示编目。 */
  planetArchiveLabel?: string;
};

/** 最终抉择页：发送 / 取消，以及满足条件时的「第三种」；含第 2 次导航 AI 推演。 */
export function createFinalChoicePanel(options: FinalChoiceOptions): HTMLElement {
  const panel = document.createElement("section");
  panel.className = "ending-panel ending-choice";
  panel.setAttribute("aria-label", "最终抉择");

  const kicker = document.createElement("p");
  kicker.className = "ending-kicker";
  kicker.textContent = "最终抉择 · 发射机";

  const prompt = document.createElement("p");
  prompt.className = "ending-text ending-prompt";
  prompt.textContent = "发射机待命。讯号发出后无法撤回。";

  const actions = document.createElement("div");
  actions.className = "ending-actions";

  const send = document.createElement("button");
  send.type = "button";
  send.className = "puzzle-side";
  send.textContent = "发送（归顺）";
  send.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onChoose("settle");
  });

  const keep = document.createElement("button");
  keep.type = "button";
  keep.className = "puzzle-side";
  keep.textContent = "取消（独走）";
  keep.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onChoose("solo");
  });

  actions.append(send, keep);

  if (isThirdOptionUnlocked(options.state)) {
    const third = document.createElement("button");
    third.type = "button";
    third.className = "puzzle-side";
    third.textContent = "第三种";
    third.addEventListener("click", (event) => {
      event.stopPropagation();
      options.onChoose("third");
    });
    actions.append(third);
  }

  const forecastPanel = document.createElement("div");
  forecastPanel.className = "ending-forecast";
  forecastPanel.hidden = true;

  const forecastTitle = document.createElement("p");
  forecastTitle.className = "ending-forecast-title";
  forecastTitle.textContent = "导航 AI 推演 · 静态预览";

  const sendRow = document.createElement("p");
  sendRow.className = "ending-forecast-row";
  sendRow.textContent = "发送 → 归顺";

  const keepRow = document.createElement("p");
  keepRow.className = "ending-forecast-row";
  keepRow.textContent = "取消 → 独走";

  forecastPanel.append(forecastTitle, sendRow, keepRow);

  const forecastButton = document.createElement("button");
  forecastButton.type = "button";
  forecastButton.className = "puzzle-side";
  forecastButton.textContent = "导航 AI 推演（第 2 次）";

  let forecastUsed = false;

  const refreshForecastButton = (): void => {
    if (forecastUsed) {
      forecastButton.disabled = true;
      forecastButton.textContent = "推演已查看";
      return;
    }
    const available = options.canUseAiForecast === undefined || options.canUseAiForecast();
    forecastButton.disabled = !available;
    forecastButton.textContent = available ? "导航 AI 推演（第 2 次）" : "推演配额已用完";
  };

  forecastButton.addEventListener("click", (event) => {
    event.stopPropagation();
    if (forecastUsed) return;
    if (options.canUseAiForecast !== undefined && !options.canUseAiForecast()) {
      refreshForecastButton();
      return;
    }
    if (options.onAiForecastUsed !== undefined && !options.onAiForecastUsed()) {
      refreshForecastButton();
      return;
    }
    forecastUsed = true;
    forecastPanel.hidden = false;
    refreshForecastButton();
  });

  refreshForecastButton();

  panel.append(kicker, prompt, actions, forecastButton, forecastPanel);

  if (options.planetArchiveLabel !== undefined && options.planetArchiveLabel.length > 0) {
    const archive = document.createElement("p");
    archive.className = "ending-hint";
    archive.textContent = `目标档案：${options.planetArchiveLabel}`;
    panel.insertBefore(archive, prompt);
  }

  const unlockHint = document.createElement("p");
  unlockHint.className = "ending-hint";
  if (isThirdOptionUnlocked(options.state)) {
    unlockHint.textContent =
      `第三种已解锁：认知 ≥ ${THIRD_OPTION_MIN_COGNITION}、燃料 ≥ ${THIRD_OPTION_MIN_FUEL_KMS.toFixed(1)} km/s、依据 ${PUZZLE4_EVIDENCE_TOTAL}/${PUZZLE4_EVIDENCE_TOTAL}。`;
  } else {
    const cogOk = options.state.cognition >= THIRD_OPTION_MIN_COGNITION;
    const fuelOk = options.state.fuelKms >= THIRD_OPTION_MIN_FUEL_KMS;
    const evOk = options.state.puzzle4EvidenceCorrectCount === PUZZLE4_EVIDENCE_TOTAL;
    unlockHint.textContent =
      `第三种未解锁：` +
      `认知 ${Math.round(options.state.cognition)}/${THIRD_OPTION_MIN_COGNITION} ${cogOk ? "✓" : "✗"} · ` +
      `燃料 ${options.state.fuelKms.toFixed(1)}/${THIRD_OPTION_MIN_FUEL_KMS.toFixed(1)} ${fuelOk ? "✓" : "✗"} · ` +
      `依据 ${options.state.puzzle4EvidenceCorrectCount}/${PUZZLE4_EVIDENCE_TOTAL} ${evOk ? "✓" : "✗"}`;
  }
  panel.append(unlockHint);

  return panel;
}
