import { ENDINGS, type EndingId } from "../../content/endings";
import {
  COGNITION_FAIL_BELOW,
  FUEL_FAIL_BELOW_KMS,
  PUZZLE4_EVIDENCE_TOTAL,
  SLING_MISS_TIME_COST_YEARS,
  THIRD_OPTION_MIN_COGNITION,
  THIRD_OPTION_MIN_FUEL_KMS,
} from "../config/balance";
import { isThirdOptionUnlocked } from "../game/resolve";
import { MIN_FUEL_TO_DEPART_WELL_KMS } from "../game/run";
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
    return `失明：认知 ${state.cognition.toFixed(0)}，低于 ${COGNITION_FAIL_BELOW} 的失明线。`;
  }
  if (endingId === "late") {
    return `最后死在路上：倒计时 ${state.timeYears.toFixed(2)} 年，已经归零。`;
  }
  return null;
}

/**
 * 分幕次无剧透复盘：只讲机制与代价，不给答案。
 *
 * 硬约束：
 * - 第一幕的 stalled 绝不许提第二幕 / 弹弓 / 黑洞（玩家还没到那里）；
 * - 任何一幕都不许出现「选西侧」「选 ARC-219」这类直接答案；
 * - 数值一律从 balance.ts 派生，不在文案里写死。
 */
export function describeRecoveryHint(endingId: EndingId, nodeId: string): string | null {
  const firstAct = nodeId.startsWith("a1-");
  if (endingId === "stalled") {
    return firstAct
      ? `复盘提示：第一关误判或首段擦碰陨石耗油过多，都会让燃料跌破 ${FUEL_FAIL_BELOW_KMS.toFixed(1)} km/s；` +
          "飞行开始后可立刻点「自动巡航」零碰撞通过。"
      : `复盘提示：检查引力弹弓的借力方向与黑洞下潜档位；下潜后要留出至少 ${MIN_FUEL_TO_DEPART_WELL_KMS.toFixed(2)} km/s，飞行中可开「自动巡航」。`;
  }
  if (endingId === "late") {
    return firstAct
      ? "复盘提示：第一幕的任务是尽快确认位置并启航，倒计时只在进入引力井后才开始被消耗。"
      : `复盘提示：引力弹弓选错会扣 ${SLING_MISS_TIME_COST_YEARS.toFixed(2)} 年，下潜越深船队老去越快；` +
          "可适当浅潜保住倒计时窗口。";
  }
  if (endingId === "blind") {
    return firstAct
      ? `复盘提示：认知低于 ${COGNITION_FAIL_BELOW} 会触发失明；第一幕的误判同样消耗资源，先求稳再求快。`
      : `复盘提示：认知低于 ${COGNITION_FAIL_BELOW} 将触发失明，下潜越深认知损耗越大，请留意认知余量。`;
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
  /** 分幕次无剧透复盘文案；为空时不显示。 */
  recoveryHint?: string;
  /** 纯内存黑匣子回退；为空时不显示回退按钮。 */
  onBlackBoxRollback?: () => void;
  /** 结局朗读按钮文案（停止朗读 / 重听 / 点击朗读）；为空时不渲染按钮。 */
  voiceLabel?: string;
  /** 点击结局朗读按钮；由 app.ts 决定播放 / 停止。 */
  onToggleVoice?: () => void;
};

/** 结局页：结局正文 +（硬结局的）死因摘要 + 重新开始。 */
export function createEndingPanel(options: EndingPanelOptions): HTMLElement {
  const panel = document.createElement("section");
  panel.className = "ending-panel";
  panel.setAttribute("aria-label", "结局");

  const kicker = document.createElement("p");
  kicker.className = "ending-kicker";
  kicker.textContent = `结局 · ${ENDING_LABELS[options.endingId]}`;

  // 朗读按钮与 kicker 同行右侧，零增加弹窗垂直高度。
  const kickerRow = document.createElement("div");
  kickerRow.className = "ending-kicker-row";
  kickerRow.append(kicker);
  if (options.onToggleVoice !== undefined) {
    const voiceBtn = document.createElement("button");
    voiceBtn.type = "button";
    voiceBtn.className = "ending-voice";
    voiceBtn.textContent = options.voiceLabel ?? "朗读结局";
    voiceBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      options.onToggleVoice?.();
      voiceBtn.blur();
    });
    kickerRow.append(voiceBtn);
  }

  const text = document.createElement("p");
  text.className = "ending-text";
  text.textContent = ENDINGS[options.endingId];

  panel.append(kickerRow, text);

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

  // 复盘文案由调用方按「结局 + 当前幕」算好传入（见 describeRecoveryHint），面板只负责排版
  const recoveryHint = options.recoveryHint;
  if (recoveryHint !== undefined && recoveryHint.length > 0) {
    const hintEl = document.createElement("p");
    hintEl.className = "ending-recovery";
    hintEl.textContent = recoveryHint;
    panel.append(hintEl);
  }

  const actions = document.createElement("div");
  actions.className = "ending-actions";

  if (options.onBlackBoxRollback !== undefined) {
    const rollbackBtn = document.createElement("button");
    rollbackBtn.type = "button";
    rollbackBtn.className = "puzzle-side ending-action-accent";
    rollbackBtn.textContent = "黑匣子回退 · 重算本幕";
    rollbackBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      options.onBlackBoxRollback?.();
    });
    actions.append(rollbackBtn);
  }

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
