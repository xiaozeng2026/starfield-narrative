import { STAR_MISCLASS_FUEL_COST_KMS } from "../config/balance";
import { STARS, type StarFixture } from "../game/puzzles/fixtures";
import type { RunActionResult } from "../game/run";

export type Puzzle1Options = {
  onSubmitStar: (starId: string) => RunActionResult;
  /** 玩家看完复述后主动收起操作台；不传则保持旧行为。 */
  onContinue?: () => void;
};

/** 视半径示意图：半径最大的星占框内 72%，其余严格按 radiusOverSun 等比缩放。 */
const GAUGE_MAX_DIAMETER_PERCENT = 72;

const MAX_RADIUS_OVER_SUN = Math.max(...STARS.map((star) => star.radiusOverSun));

/** 只画单色线框光圈，不用颜色、不用亮度暗示光谱型。 */
function createRadiusGauge(star: StarFixture): HTMLElement {
  const gauge = document.createElement("span");
  gauge.className = "star-gauge";
  gauge.setAttribute("aria-hidden", "true");

  const body = document.createElement("span");
  body.className = "star-gauge-body";
  const diameterPercent =
    (star.radiusOverSun / MAX_RADIUS_OVER_SUN) * GAUGE_MAX_DIAMETER_PERCENT;
  body.style.width = `${diameterPercent.toFixed(2)}%`;
  body.style.height = `${diameterPercent.toFixed(2)}%`;
  gauge.append(body);
  return gauge;
}

/** 选错时的物理解释：不出现光谱型、峰值波长、宜居带范围。 */
function describeMismatch(star: StarFixture): string {
  return (
    `读数 ${star.radiusOverSun.toFixed(2)} R☉ / ${star.temperatureK} K，对不上目标的温和档。` +
    `恒星输出同时随半径与温度变化，只挑最大或最亮都会偏。` +
    `燃料 −${STAR_MISCLASS_FUEL_COST_KMS.toFixed(1)} km/s，换一张卡重算。`
  );
}

/** 谜题 1：三份恒星观测档案。只显示可观测量，不显示光谱型与宜居带。 */
export function createPuzzle1(options: Puzzle1Options): HTMLElement {
  const panel = document.createElement("div");
  panel.className = "puzzle";

  const feedback = document.createElement("p");
  feedback.className = "puzzle-feedback";
  feedback.setAttribute("aria-live", "polite");

  // 一句话任务简报：只讲要比较什么、误判代价与可重选，不给正确项
  const brief = document.createElement("p");
  brief.className = "puzzle-brief";
  brief.textContent =
    "任务 · 宿主星筛选：对比三颗恒星的半径（R☉ 为太阳半径）与表面温度（K），" +
    `选出辐射温和、最接近太阳的那颗（误判扣燃料 ${STAR_MISCLASS_FUEL_COST_KMS.toFixed(1)} km/s，可重选）。`;

  const cards = document.createElement("div");
  cards.className = "puzzle-cards";

  const restate = document.createElement("div");
  restate.className = "puzzle-restate";
  restate.hidden = true;
  restate.setAttribute("aria-live", "polite");

  const restateTitle = document.createElement("p");
  restateTitle.className = "puzzle-restate-title";
  restateTitle.textContent = "观测记录 · 已锁定";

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

  let locked = false;
  const cardButtons: HTMLButtonElement[] = [];

  STARS.forEach((star, index) => {
    const card = document.createElement("button");
    card.type = "button";
    card.className = "puzzle-card";

    const head = document.createElement("span");
    head.className = "puzzle-card-head";

    const label = document.createElement("span");
    label.className = "puzzle-card-label";
    label.textContent = star.label;

    const instrumentId = document.createElement("span");
    instrumentId.className = "puzzle-card-index";
    instrumentId.setAttribute("aria-hidden", "true");
    instrumentId.textContent = `TAR-${String(index + 1).padStart(2, "0")}`;

    head.append(label, instrumentId);

    const gaugeWrap = document.createElement("span");
    gaugeWrap.className = "puzzle-card-gauge";
    gaugeWrap.append(createRadiusGauge(star));

    const radius = document.createElement("span");
    radius.className = "puzzle-card-meta";
    radius.textContent = `半径 ${star.radiusOverSun.toFixed(2)} R☉`;

    const temperature = document.createElement("span");
    temperature.className = "puzzle-card-meta";
    temperature.textContent = `温度 ${star.temperatureK} K`;

    card.append(head, gaugeWrap, radius, temperature);
    card.addEventListener("click", (event) => {
      event.stopPropagation();
      if (locked) return;

      const result = options.onSubmitStar(star.id);
      if (!result.ok) return;
      const confirmed = result.events.some((item) => item.type === "starConfirmed");
      if (confirmed) {
        locked = true;
        for (const button of cardButtons) button.disabled = true;
        card.classList.add("is-solved");
        feedback.textContent = "信号吻合，恒星已锁定。";
        restateReadings.textContent =
          `${star.label}：半径 ${star.radiusOverSun.toFixed(2)} R☉，表面温度 ${star.temperatureK} K。`;
        restateConclusion.textContent =
          "这一档不冷不热，可见光输出适中；行星只要轨道不太近也不太远，就可能长期保有液态水。";
        restate.hidden = false;
        continueButton.hidden = false;
        if (typeof continueButton.scrollIntoView === "function") {
          continueButton.scrollIntoView({ behavior: "smooth", block: "nearest" });
        }
      } else {
        // 先解释、再惩罚、再重试：这里的燃料扣减由领域层执行
        card.disabled = true;
        card.classList.add("is-dimmed");
        feedback.textContent = describeMismatch(star);
      }
    });

    cardButtons.push(card);
    cards.append(card);
  });

  panel.append(brief, feedback, cards, restate);
  return panel;
}
