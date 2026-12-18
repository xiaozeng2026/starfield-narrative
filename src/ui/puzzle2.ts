import { SLING_FUEL_SAVED_KMS, SLING_MISS_TIME_COST_YEARS } from "../config/balance";
import type { SlingSide } from "../game/puzzles/slingshot";
import type { RunActionResult, RunEvent } from "../game/run";

export type Puzzle2Options = {
  onSubmitSide: (side: SlingSide) => RunActionResult;
  /** 提交后对外暴露选定侧，供播放窗外巨行星掠过演示。 */
  onSettled?: (side: SlingSide) => void;
};

/**
 * 仪器图：行星向右公转（东侧 = 公转前方，西侧 = 公转后方，见 slingshot.ts 定义）。
 * 两侧轨迹完全镜像、同线宽同亮度，选择前不给任何暗示。
 */
const DIAGRAM_SVG =
  '<svg class="sling-diagram" viewBox="0 0 320 180" role="img" ' +
  'aria-label="引力弹弓轨道示意：行星向右公转，飞船自下方接近，可在西侧或东侧掠过">' +
  '<rect class="sling-frame" x="8" y="8" width="304" height="164" />' +
  '<g class="sling-grid" aria-hidden="true">' +
  '<path d="M20 20H300M20 60H300M20 100H300M20 140H300M20 160H300" />' +
  '<path d="M20 20V160M60 20V160M100 20V160M140 20V160M180 20V160M220 20V160M260 20V160M300 20V160" />' +
  "</g>" +
  '<path class="flyby flyby-west" d="M160 158 C160 132 116 124 110 88 C116 52 160 44 160 20" />' +
  '<path class="flyby flyby-east" d="M160 158 C160 132 204 124 210 88 C204 52 160 44 160 20" />' +
  '<line class="sling-axis" x1="34" y1="88" x2="278" y2="88" />' +
  '<path class="sling-arrow" d="M286 88 L276 83 L276 93 Z" />' +
  '<path class="sling-arrow" d="M160 146 L155 154 L165 154 Z" />' +
  '<circle class="sling-planet-halo" cx="160" cy="88" r="20" />' +
  '<circle class="sling-planet" cx="160" cy="88" r="13" />' +
  '<text class="sling-label" x="70" y="108" text-anchor="middle">西侧 · 公转后方</text>' +
  '<text class="sling-label" x="250" y="108" text-anchor="middle">东侧 · 公转前方</text>' +
  '<text class="sling-label" x="246" y="74" text-anchor="middle">公转方向</text>' +
  '<text class="sling-label" x="160" y="174" text-anchor="middle">飞船来向</text>' +
  "</svg>";

/** 谜题 2：行星轨道示意与东 / 西两个掠侧按钮。选择前不提示哪侧正确。 */
export function createPuzzle2(options: Puzzle2Options): HTMLElement {
  const panel = document.createElement("div");
  panel.className = "puzzle";

  const feedback = document.createElement("p");
  feedback.className = "puzzle-feedback";
  feedback.setAttribute("aria-live", "polite");

  // 任务简报：讲清「借公转方向加速」与「只有一次机会」，不点名哪一侧正确
  const brief = document.createElement("p");
  brief.className = "puzzle-brief";
  brief.textContent =
    "任务 · 引力弹弓：行星正向右公转，你只有一次机会——" +
    `选出能借行星公转方向把你加速、省下 ${SLING_FUEL_SAVED_KMS.toFixed(1)} km/s 的一侧` +
    `（选错要绕回去重来，损失时间 ${SLING_MISS_TIME_COST_YEARS.toFixed(2)} 年）。`;

  const figure = document.createElement("div");
  figure.className = "sling-wrap";
  figure.innerHTML = DIAGRAM_SVG;

  const actions = document.createElement("div");
  actions.className = "puzzle-actions";

  let settled = false;

  const setHover = (side: SlingSide | null): void => {
    if (settled) return;
    if (side === null) {
      panel.removeAttribute("data-hover");
      return;
    }
    panel.dataset.hover = side;
  };

  const makeSideButton = (side: SlingSide, text: string): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "puzzle-side";
    button.dataset.side = side;
    button.textContent = text;
    button.addEventListener("mouseenter", () => {
      setHover(side);
    });
    button.addEventListener("mouseleave", () => {
      setHover(null);
    });
    button.addEventListener("focus", () => {
      setHover(side);
    });
    button.addEventListener("blur", () => {
      setHover(null);
    });
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      if (settled) return;

      const result = options.onSubmitSide(side);
      if (!result.ok) return;
      settled = true;
      panel.removeAttribute("data-hover");
      panel.dataset.selected = side;
      for (const item of actions.querySelectorAll("button")) item.disabled = true;

      // 提交瞬间折叠为单行复述条：隐藏大图与按钮，把舞台让给窗外掠过演示
      panel.classList.add("is-collapsed");
      figure.hidden = true;
      figure.style.display = "none";
      actions.hidden = true;
      actions.style.display = "none";

      // 方向判断仍以 fuelSaved 是否存在为准；满油时 credited 为 0，但方向仍是正确的。
      const saved = result.events.some((item) => item.type === "fuelSaved");
      if (saved) {
        const settlement = result.events.find(
          (item): item is Extract<RunEvent, { type: "fuelSettlement" }> =>
            item.type === "fuelSettlement",
        );
        const credited = settlement?.creditedKms ?? settlement?.nominalKms ?? 0;
        const nominal = settlement?.nominalKms ?? credited;
        const creditNote =
          credited < nominal - 0.0005
            ? ` 本次燃料实际到账 +${credited.toFixed(2)} km/s（标称 +${nominal.toFixed(1)}，受燃料上限截断）。`
            : "";
        feedback.textContent =
          "动量交换成立：行星参考系里你没有变快，是行星的公转方向把你带走了。" + creditNote;
      } else {
        feedback.textContent = "方向反了：从公转前方掠过只会被拖慢，观测窗口替你付了账。";
      }
      options.onSettled?.(side);
    });
    return button;
  };

  actions.append(
    makeSideButton("west", "西侧（公转后方）"),
    makeSideButton("east", "东侧（公转前方）"),
  );
  panel.append(brief, feedback, figure, actions);
  return panel;
}
