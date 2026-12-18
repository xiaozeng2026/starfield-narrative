import {
  DIVE_TIERS,
  MONTHS_PER_YEAR,
  OBSERVATION_LOCAL_MONTHS,
  type DiveTier,
} from "../config/balance";
import { settleDiveTier } from "../game/puzzles/dive";
import {
  MIN_FUEL_TO_DEPART_WELL_KMS,
  type RunActionResult,
  type RunEvent,
} from "../game/run";
import type { GameState } from "../game/types";
import { elapsedMonthsFar } from "../physics/timeDilation";

/**
 * 下潜结算后的燃料是否还够走完第二段（离井 + 3 次修正 + 基础巡航 + 滞留余量）。
 * 阈值来源见 game/run/constants.ts；此处只做比较，不再本地重算。
 */
export function isDepartWellFuelSafe(nextFuelKms: number): boolean {
  return nextFuelKms >= MIN_FUEL_TO_DEPART_WELL_KMS - 0.0005;
}

export type Puzzle3Options = {
  getState: () => GameState;
  onSubmitTier: (tierIndex: number) => RunActionResult;
  canUseAiForecast?: () => boolean;
  onAiForecastUsed?: () => boolean;
  /** 玩家看完复述后主动收起操作台。 */
  onContinue?: () => void;
  /** 点选档位时实时通知外部推进黑洞视角。 */
  onPreviewTier?: (rOverRs: number) => void;
};

type TierView = {
  readonly index: number;
  readonly tier: DiveTier;
  /** 远处流逝月数，由 elapsedMonthsFar 现算 */
  readonly monthsFar: number;
  /** 远处流逝年数 = 月数 / 12 */
  readonly yearsFar: number;
};

function formatRadius(rOverRs: number): string {
  return Number.isInteger(rOverRs) ? String(rOverRs) : rOverRs.toFixed(1);
}

function formatSigned(value: number, digits: number): string {
  const magnitude = Math.abs(value).toFixed(digits);
  return value < 0 ? `−${magnitude}` : `+${magnitude}`;
}

function findEvent<T extends RunEvent["type"]>(
  events: readonly RunEvent[],
  type: T,
): Extract<RunEvent, { type: T }> | undefined {
  return events.find((event): event is Extract<RunEvent, { type: T }> => event.type === type);
}

/**
 * 谜题 3：下潜深度。
 * 四档的时间代价全部由 elapsedMonthsFar 现算，UI 不写死任何年数。
 * 「导航 AI 推演」只读档位数据做静态展示，不改游戏状态、不产生分支。
 */
export function createPuzzle3(options: Puzzle3Options): HTMLElement {
  const panel = document.createElement("div");
  panel.className = "puzzle";

  const tierViews: readonly TierView[] = DIVE_TIERS.map((tier, index) => {
    const monthsFar = elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, tier.rOverRs);
    return { index, tier, monthsFar, yearsFar: monthsFar / MONTHS_PER_YEAR };
  });

  // 物理前提与边界：史瓦西解、悬停静止观者、固定本地观测时长
  const premise = document.createElement("div");
  premise.className = "dive-premise";

  // 大白话任务：先讲清「这一关在拿什么换什么」，再给物理前提
  const taskBrief = document.createElement("p");
  taskBrief.className = "puzzle-brief";
  taskBrief.textContent =
    `任务 · 黑洞下潜：r/r_s 越小离黑洞越近，省下的燃料越多，但远处船队老得越快；` +
    `下潜后至少要给逃离引力井与巡航留出 ${MIN_FUEL_TO_DEPART_WELL_KMS.toFixed(2)} km/s，` +
    `所以这一关是拿时间换燃料。`;

  const premiseLine = document.createElement("p");
  premiseLine.className = "dive-premise-line";
  const premiseLabel = document.createElement("span");
  premiseLabel.className = "dive-premise-label";
  premiseLabel.textContent = "物理前提";
  premiseLine.append(
    premiseLabel,
    document.createTextNode(
      `10⁸ M☉ 超大质量史瓦西黑洞；飞船悬停静止，不做轨道运动；本地观测固定 ${OBSERVATION_LOCAL_MONTHS} 个月。`,
    ),
  );

  const premiseMass = document.createElement("p");
  premiseMass.className = "dive-premise-line";
  premiseMass.textContent =
    "时间膨胀比例 Δt远 / Δt近 = 1 / √(1 − r_s/r) 只取决于 r/r_s，与黑洞质量 M 无关。" +
    "之所以选超大质量黑洞，是让潮汐加速度（∝ 1/M²）足够小，飞船才能悬停存活。";

  const premiseBalance = document.createElement("p");
  premiseBalance.className = "dive-premise-line dive-premise-note";
  premiseBalance.textContent = "「省燃料」属于游戏平衡数值；时间那一列才是由公式算出的。";

  premise.append(taskBrief, premiseLine, premiseMass, premiseBalance);

  const status = document.createElement("p");
  status.className = "dive-status";
  status.setAttribute("aria-live", "polite");

  const grid = document.createElement("div");
  grid.className = "dive-tier-grid";
  grid.setAttribute("role", "group");
  grid.setAttribute("aria-label", "下潜档位");

  // 交换确认条：把“三组数字变化”转译为“我在用船队流逝的岁月换燃料”的明确签字时刻
  const exchange = document.createElement("div");
  exchange.className = "dive-exchange";
  exchange.hidden = true;
  exchange.setAttribute("aria-live", "polite");

  const exchangeHeadline = document.createElement("p");
  exchangeHeadline.className = "dive-exchange-headline";

  const exchangeDetail = document.createElement("p");
  exchangeDetail.className = "dive-exchange-detail";

  const exchangeWarning = document.createElement("p");
  exchangeWarning.className = "dive-exchange-warning";
  exchangeWarning.hidden = true;

  exchange.append(exchangeHeadline, exchangeDetail, exchangeWarning);

  const forecast = document.createElement("div");
  forecast.className = "dive-forecast";
  forecast.hidden = true;

  const forecastTitle = document.createElement("p");
  forecastTitle.className = "dive-forecast-title";
  forecastTitle.textContent = "导航 AI 推演 · 静态预览";

  const forecastScope = document.createElement("p");
  forecastScope.className = "dive-forecast-scope";

  const forecastFuel = document.createElement("div");
  forecastFuel.className = "dive-forecast-row";
  const forecastTime = document.createElement("div");
  forecastTime.className = "dive-forecast-row";
  const forecastCognition = document.createElement("div");
  forecastCognition.className = "dive-forecast-row";

  const forecastConclusion = document.createElement("p");
  forecastConclusion.className = "dive-forecast-conclusion";

  forecast.append(
    forecastTitle,
    forecastScope,
    forecastFuel,
    forecastTime,
    forecastCognition,
    forecastConclusion,
  );

  const restate = document.createElement("div");
  restate.className = "puzzle-restate";
  restate.hidden = true;
  restate.setAttribute("aria-live", "polite");

  const restateTitle = document.createElement("p");
  restateTitle.className = "puzzle-restate-title";
  restateTitle.textContent = "下潜结算 · 钟差核对";

  const restateReadings = document.createElement("p");
  restateReadings.className = "puzzle-restate-readings";

  const restateConclusion = document.createElement("p");
  restateConclusion.className = "puzzle-restate-conclusion";

  restate.append(restateTitle, restateReadings, restateConclusion);

  const continueButton = document.createElement("button");
  continueButton.type = "button";
  continueButton.className = "puzzle-side";
  continueButton.textContent = "收起操作台 · 继续";
  continueButton.hidden = true;
  continueButton.addEventListener("click", (event) => {
    event.stopPropagation();
    // 收起操作台后马上要用 Space 推进剧情，先把焦点还给场景。
    continueButton.blur();
    options.onContinue?.();
  });
  restate.append(continueButton);

  const actions = document.createElement("div");
  actions.className = "dive-actions";

  const forecastButton = document.createElement("button");
  forecastButton.type = "button";
  forecastButton.className = "puzzle-side";
  forecastButton.textContent = "导航 AI 推演";

  const confirmButton = document.createElement("button");
  confirmButton.type = "button";
  confirmButton.className = "dive-confirm";
  confirmButton.textContent = "先选一档交换方案";
  confirmButton.disabled = true;

  actions.append(forecastButton, confirmButton, status);

  const tierButtons: HTMLButtonElement[] = [];

  let selectedIndex: number | null = null;
  let confirmed = false;
  let forecastUsed = false;

  const refreshForecastButton = (): void => {
    if (forecastUsed) {
      forecastButton.disabled = true;
      forecastButton.textContent = "推演已查看";
      return;
    }
    const quotaAvailable =
      options.canUseAiForecast === undefined || options.canUseAiForecast();
    if (!quotaAvailable) {
      forecastButton.disabled = true;
      forecastButton.textContent = "推演配额已用完";
      return;
    }
    forecastButton.disabled = confirmed || selectedIndex === null;
    forecastButton.textContent = "导航 AI 推演";
  };

  const updateExchangePreview = (view: TierView): void => {
    const state = options.getState();
    const preview = settleDiveTier(state, view.tier);
    const settlement = preview.events.find(
      (event): event is Extract<typeof event, { type: "fuelSettlement" }> =>
        event.type === "fuelSettlement",
    );
    const netFuel = settlement?.netKms ?? view.tier.fuelSavedKms;
    const creditedFuel = settlement?.creditedKms ?? view.tier.fuelSavedKms;
    const penaltyFuel = settlement?.penaltyKms ?? 0;
    const truncated = creditedFuel < view.tier.fuelSavedKms - 0.0005;
    const nextTime = preview.state.timeYears;
    const nextFuel = preview.state.fuelKms;
    const extraMonths = Math.max(0, view.monthsFar - OBSERVATION_LOCAL_MONTHS);

    const fuelClause =
      penaltyFuel > 0.0005
        ? `${formatSigned(netFuel, 2)} km/s 净燃料（含低认知惩罚 −${penaltyFuel.toFixed(2)}）`
        : truncated
          ? `${formatSigned(creditedFuel, 2)} km/s 实际到账（受上限 ${state.fuelCapKms.toFixed(1)} 截断）`
          : `${formatSigned(creditedFuel, 2)} km/s 燃料`;

    exchangeHeadline.textContent =
      `你在做这笔交换：用船队流逝的 ${view.yearsFar.toFixed(2)} 年，换取 ${fuelClause}。`;
    exchangeDetail.textContent =
      `你在井底悬停 ${OBSERVATION_LOCAL_MONTHS} 个月，远处船队已过 ${view.monthsFar.toFixed(1)} 个月` +
      `（多老去 ${extraMonths.toFixed(1)} 个月）；燃料 ${state.fuelKms.toFixed(2)} → ${nextFuel.toFixed(2)} km/s，` +
      `倒计时 ${state.timeYears.toFixed(2)} → ${nextTime.toFixed(2)} 年。`;

    exchange.classList.remove("is-warn", "is-danger");
    if (nextTime <= 0.0005) {
      exchange.classList.add("is-danger");
      exchangeWarning.textContent = "警告：此档会直接耗尽船队等待窗口，触发「迟到」结局。";
      exchangeWarning.hidden = false;
    } else if (!isDepartWellFuelSafe(nextFuel)) {
      exchange.classList.add("is-danger");
      exchangeWarning.textContent =
        `警告：换完后燃料仅 ${nextFuel.toFixed(2)} km/s，下一航段逃离引力井需至少 ` +
        `${MIN_FUEL_TO_DEPART_WELL_KMS.toFixed(2)} km/s（否则滞留）；请选更深档位拿时间换油。`;
      exchangeWarning.hidden = false;
    } else if (nextTime < 0.5) {
      exchange.classList.add("is-warn");
      exchangeWarning.textContent = "提示：签字后倒计时不足半年，后续容错空间极小。";
      exchangeWarning.hidden = false;
    } else if (truncated) {
      exchange.classList.add("is-warn");
      exchangeWarning.textContent =
        `提示：当前油箱上限 ${state.fuelCapKms.toFixed(1)} km/s，溢出省油不会入账，可考虑浅潜少卖时间。`;
      exchangeWarning.hidden = false;
    } else {
      exchangeWarning.hidden = true;
    }

    exchange.hidden = false;
    confirmButton.textContent = `用船队 ${view.yearsFar.toFixed(2)} 年，换 ${formatSigned(netFuel, 2)} km/s`;
  };

  const applySelection = (index: number): void => {
    if (confirmed) return;
    selectedIndex = index;
    for (const button of tierButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.tierIndex === String(index)));
    }
    const view = tierViews[index];
    if (view !== undefined) {
      updateExchangePreview(view);
    }
    confirmButton.disabled = false;
    status.textContent = "";
    refreshForecastButton();
    options.onPreviewTier?.(view?.tier.rOverRs ?? 1.5);
    if (typeof confirmButton.scrollIntoView === "function") {
      confirmButton.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  const renderForecast = (view: TierView): void => {
    const state = options.getState();
    const remainingYears = Math.max(0, state.timeYears - view.yearsFar);

    forecastScope.textContent = `若你选 r/r_s = ${formatRadius(view.tier.rOverRs)}：`;
    forecastFuel.replaceChildren(
      createForecastTerm("燃料（标称）"),
      createForecastValue(`${formatSigned(view.tier.fuelSavedKms, 1)} km/s`),
    );
    forecastTime.replaceChildren(
      createForecastTerm("时间"),
      createForecastValue(
        `−${view.yearsFar.toFixed(2)} 年（远处 ${view.monthsFar.toFixed(1)} 月）`,
      ),
    );
    forecastCognition.replaceChildren(
      createForecastTerm("认知"),
      createForecastValue(formatSigned(view.tier.cognitionDelta, 0)),
    );
    forecastConclusion.textContent =
      `结论：按当前倒计时 ${state.timeYears.toFixed(2)} 年，这一档之后只剩 ${remainingYears.toFixed(2)} 年。`;
    forecast.hidden = false;
    forecast.scrollIntoView({ behavior: "smooth", block: "nearest" });
  };

  forecastButton.addEventListener("click", (event) => {
    event.stopPropagation();
    if (confirmed || forecastUsed || selectedIndex === null) return;
    if (options.canUseAiForecast !== undefined && !options.canUseAiForecast()) {
      refreshForecastButton();
      return;
    }
    const view = tierViews[selectedIndex];
    if (view === undefined) return;

    if (options.onAiForecastUsed !== undefined && !options.onAiForecastUsed()) {
      refreshForecastButton();
      return;
    }
    forecastUsed = true;
    renderForecast(view);
    refreshForecastButton();
  });

  confirmButton.addEventListener("click", (event) => {
    event.stopPropagation();
    if (confirmed || selectedIndex === null) return;
    const view = tierViews[selectedIndex];
    if (view === undefined) return;

    const preState = options.getState();
    const result = options.onSubmitTier(selectedIndex);
    if (!result.ok) return;
    confirmed = true;

    for (const button of tierButtons) button.disabled = true;
    confirmButton.disabled = true;
    refreshForecastButton();

    const fleet = findEvent(result.events, "fleetElapsedYears");
    const cost = findEvent(result.events, "timeCost");
    const cognition = findEvent(result.events, "cognitionChanged");
    const settlement = findEvent(result.events, "fuelSettlement");
    const fleetYears = fleet?.years ?? view.yearsFar;
    const timeCost = cost?.years ?? view.yearsFar;
    const cognitionDelta = cognition?.delta ?? view.tier.cognitionDelta;

    const nominalFuel = settlement?.nominalKms ?? view.tier.fuelSavedKms;
    const creditedFuel = settlement?.creditedKms ?? nominalFuel;
    const penaltyFuel = settlement?.penaltyKms ?? 0;
    const netFuel = settlement?.netKms ?? creditedFuel - penaltyFuel;
    const truncated = creditedFuel < nominalFuel - 0.0005;
    const fuelSummary =
      penaltyFuel > 0.0005
        ? `燃料到账 ${formatSigned(creditedFuel, 2)} km/s（标称 ${formatSigned(nominalFuel, 1)}），` +
          `认知惩罚 −${penaltyFuel.toFixed(2)} km/s，净变化 ${formatSigned(netFuel, 2)} km/s`
        : truncated
          ? `燃料到账 ${formatSigned(creditedFuel, 2)} km/s（标称 ${formatSigned(nominalFuel, 1)}，` +
            `受燃料上限 ${preState.fuelCapKms.toFixed(1)} km/s 截断）`
          : `燃料到账 ${formatSigned(creditedFuel, 2)} km/s（标称 ${formatSigned(nominalFuel, 1)}）`;

    restateReadings.textContent =
      `r/r_s = ${formatRadius(view.tier.rOverRs)}：本地观测 ${OBSERVATION_LOCAL_MONTHS} 个月，` +
      `远处流逝 ${view.monthsFar.toFixed(1)} 个月（${fleetYears.toFixed(2)} 年）。`;
    restateConclusion.textContent =
      `你不在时，船队过去了 ${fleetYears.toFixed(2)} 年。` +
      `${fuelSummary}，倒计时 −${timeCost.toFixed(2)} 年，` +
      `认知 ${formatSigned(cognitionDelta, 0)}。` +
      "膨胀比例只由 r/r_s 决定，与黑洞质量无关。";
    restate.hidden = false;
    continueButton.hidden = false;
    confirmButton.textContent = "已签字下潜";
    status.textContent = "档位已锁定。";
    if (typeof continueButton.scrollIntoView === "function") {
      continueButton.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });

  for (const view of tierViews) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "dive-tier";
    button.dataset.tierIndex = String(view.index);
    button.setAttribute("aria-pressed", "false");

    const head = document.createElement("span");
    head.className = "dive-tier-head";

    const radius = document.createElement("span");
    radius.className = "dive-tier-radius";
    radius.textContent = `r/r_s = ${formatRadius(view.tier.rOverRs)}`;

    const code = document.createElement("span");
    code.className = "dive-tier-index";
    code.setAttribute("aria-hidden", "true");
    code.textContent = `D-${String(view.index + 1).padStart(2, "0")}`;

    head.append(radius, code);

    const timing = document.createElement("span");
    timing.className = "dive-tier-meta";
    timing.textContent = `远处 ${view.monthsFar.toFixed(1)} 月 / ${view.yearsFar.toFixed(2)} 年`;

    const costs = document.createElement("span");
    costs.className = "dive-tier-costs";
    costs.textContent =
      `燃料（标称） ${formatSigned(view.tier.fuelSavedKms, 1)} · 认知 ${formatSigned(view.tier.cognitionDelta, 0)}`;

    button.append(head, timing, costs);
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      applySelection(view.index);
    });

    tierButtons.push(button);
    grid.append(button);
  }

  refreshForecastButton();

  panel.append(premise, grid, exchange, actions, forecast, restate);
  return panel;
}

function createForecastTerm(label: string): HTMLElement {
  const term = document.createElement("span");
  term.className = "dive-forecast-key";
  term.textContent = label;
  return term;
}

function createForecastValue(text: string): HTMLElement {
  const value = document.createElement("span");
  value.className = "dive-forecast-value";
  value.textContent = text;
  return value;
}
