import { PUZZLE4_EVIDENCE_TOTAL } from "../config/balance";
import type { EvidenceId } from "../game/puzzles/planetChoice";
import { PLANETS, STARS, type PlanetFixture } from "../game/puzzles/fixtures";
import type { RunActionResult, RunEvent } from "../game/run";
import { R_SUN_M } from "../physics/constants";
import { transitDepth } from "../physics/transit";
import { sanitizePlanetName } from "./sanitize";

export type Puzzle4Options = {
  onSubmitPlanet: (planetId: string, evidenceIds: readonly string[]) => RunActionResult;
  /** 提交并登记暂定名后继续；留空时传 null。 */
  onContinue?: (customPlanetName: string | null) => void;
};

type PlanetView = {
  readonly planet: PlanetFixture;
  /** 凌星深度 δ，无量纲 */
  readonly depth: number;
  /** 以百分数展示的深度 */
  readonly depthPercent: number;
};

type EvidenceOption = {
  readonly id: EvidenceId;
  readonly label: string;
};

const EVIDENCE_OPTIONS: readonly EvidenceOption[] = [
  { id: "radius", label: "半径比量级：深度按面积比计，只反映半径" },
  { id: "hz", label: "周期对应宜居带：轨道位置要由周期换算" },
  { id: "biosig", label: "O₂ 与 CH₄ 同时存在：判据是热力学不平衡" },
];

/** 宿主流星取太阳尺寸恒星：1 R☉ 基准（与谜题 4 结算口径一致）。 */
const SUN_LIKE_STAR = STARS.find((star) => star.radiusOverSun === 1);
const HOST_RADIUS_M = (SUN_LIKE_STAR?.radiusOverSun ?? 1) * R_SUN_M;

function formatDepthPercent(percent: number): string {
  return percent >= 1 ? percent.toFixed(3) : percent.toFixed(4);
}

function findEvent<T extends RunEvent["type"]>(
  events: readonly RunEvent[],
  type: T,
): Extract<RunEvent, { type: T }> | undefined {
  return events.find((event): event is Extract<RunEvent, { type: T }> => event.type === type);
}

/** 光变曲线：每图各自放大，纵轴量程与放大倍率写在图下，绝不隐去比例。 */
function lightCurveSvg(view: PlanetView, zoom: number): string {
  const label = `${view.planet.label}亮度曲线：凌星深度 ${formatDepthPercent(view.depthPercent)}%` +
    `，纵轴相对最深档放大 ${zoom} 倍`;
  return (
    `<svg class="planet-chart" viewBox="0 0 240 92" role="img" aria-label="${label}">` +
    '<g class="lc-grid" aria-hidden="true">' +
    '<path d="M16 24H224M16 47H224M16 70H224" />' +
    "</g>" +
    '<path class="lc-curve" d="M16 24H80L96 70H144L160 24H224" />' +
    `<text class="chart-label" x="222" y="16" text-anchor="end">纵轴 ×${zoom}</text>` +
    '<text class="chart-label" x="16" y="88">时间（示意）</text>' +
    "</svg>"
  );
}

/** 透射光谱：只画 O₂ / CH₄ 通道的相对凹陷有无，不设任何波长刻度。 */
function spectrumSvg(planet: PlanetFixture): string {
  const o2 = planet.hasO2
    ? '<path class="spec-dip" d="M62 28C72 28 74 44 80 44C86 44 88 28 98 28" />'
    : "";
  const ch4 = planet.hasCh4
    ? '<path class="spec-dip" d="M142 28C152 28 154 44 160 44C166 44 168 28 178 28" />'
    : "";
  const label =
    `${planet.label}大气透射光谱：O₂ ${planet.hasO2 ? "检出" : "未检出"}，` +
    `CH₄ ${planet.hasCh4 ? "检出" : "未检出"}；只标通道，不设波长刻度`;
  return (
    `<svg class="planet-chart" viewBox="0 0 240 84" role="img" aria-label="${label}">` +
    '<path class="spec-baseline" d="M16 28H224" />' +
    o2 +
    ch4 +
    '<text class="chart-label" x="80" y="76" text-anchor="middle">O₂</text>' +
    '<text class="chart-label" x="160" y="76" text-anchor="middle">CH₄</text>' +
    "</svg>"
  );
}

/**
 * 谜题 4：凌星选行星。
 * 卡片只给可观测量（周期、现算深度、通道有无），不给半径比 / 轨道半径 / 宜居带判定。
 */
export function createPuzzle4(options: Puzzle4Options): HTMLElement {
  const panel = document.createElement("div");
  panel.className = "puzzle";

  const planetViews: readonly PlanetView[] = PLANETS.map((planet) => {
    const depth = transitDepth(planet.planetRadiusM, HOST_RADIUS_M);
    return { planet, depth, depthPercent: depth * 100 };
  });
  const maxDepth = Math.max(...planetViews.map((view) => view.depth));

  const legend = document.createElement("p");
  legend.className = "planet-legend";
  legend.textContent =
    "光变曲线每图纵轴按图下标注的量程放大；透射光谱只比较 O₂ / CH₄ 通道有无，不设波长刻度。";

  // 任务简报：先讲操作顺序，再把两个零基础易误读的读数讲明白
  const brief = document.createElement("p");
  brief.className = "puzzle-brief";
  brief.textContent =
    "任务 · 筛选宜居岩石行星：先点选一颗目标行星，再勾选 " +
    `${PUZZLE4_EVIDENCE_TOTAL} 条支持依据。` +
    "两个易误读的读数：凌星深度越小代表行星半径越小（深度是半径比的平方）；" +
    "光谱「有凹陷」代表吸收线，也就是检出了该气体，而不是缺了它。";

  const stepOne = document.createElement("p");
  stepOne.className = "planet-step";
  stepOne.textContent = "第一步 · 点选候选行星";

  const grid = document.createElement("div");
  grid.className = "planet-grid";
  grid.setAttribute("role", "group");
  grid.setAttribute("aria-label", "候选行星");

  const evidenceSection = document.createElement("section");
  evidenceSection.className = "planet-evidence";
  evidenceSection.setAttribute("aria-label", "判断依据");

  const stepTwo = document.createElement("p");
  stepTwo.className = "planet-step";
  stepTwo.textContent = `第二步 · 勾选依据（最多 ${PUZZLE4_EVIDENCE_TOTAL} 条）`;

  const evidenceList = document.createElement("div");
  evidenceList.className = "evidence-list";

  const stepThree = document.createElement("p");
  stepThree.className = "planet-step";
  stepThree.textContent = "第三步 · 确认提交";

  const submit = document.createElement("button");
  submit.type = "button";
  submit.className = "dive-confirm";
  submit.textContent = "确认提交";
  submit.disabled = true;

  const actions = document.createElement("div");
  actions.className = "dive-actions";
  actions.append(submit);

  const restate = document.createElement("div");
  restate.className = "puzzle-restate";
  restate.hidden = true;
  restate.setAttribute("aria-live", "polite");

  const restateTitle = document.createElement("p");
  restateTitle.className = "puzzle-restate-title";
  restateTitle.textContent = "行星档案 · 核验结果";

  const restateReadings = document.createElement("p");
  restateReadings.className = "puzzle-restate-readings";

  restate.append(restateTitle, restateReadings);

  const namingRow = document.createElement("div");
  namingRow.className = "dive-actions";
  namingRow.hidden = true;

  const nameInput = document.createElement("input");
  nameInput.type = "text";
  nameInput.maxLength = 16;
  nameInput.setAttribute("aria-label", "暂定命名");
  nameInput.style.flex = "1 1 180px";
  nameInput.style.minWidth = "0";
  nameInput.style.padding = "6px 8px";
  nameInput.style.border = "1px solid var(--line)";
  nameInput.style.borderRadius = "6px";
  nameInput.style.background = "var(--bg)";
  nameInput.style.color = "var(--ink)";
  nameInput.style.font = "inherit";
  // 输入框聚焦时空格只用于打字，不能冒泡去推进剧情
  nameInput.addEventListener("keydown", (event) => {
    if (event.code === "Space" || event.key === " ") {
      event.stopPropagation();
    }
  });

  const nameButton = document.createElement("button");
  nameButton.type = "button";
  nameButton.className = "puzzle-side";
  nameButton.textContent = "登记并继续";
  let submittedView: PlanetView | null = null;
  nameButton.addEventListener("click", (event) => {
    event.stopPropagation();
    if (submittedView === null) return;
    const customName = sanitizePlanetName(nameInput.value);
    nameInput.disabled = true;
    nameButton.disabled = true;
    // 登记后马上要用 Space 推进剧情，先把焦点还给场景。
    nameButton.blur();
    options.onContinue?.(customName);
  });

  namingRow.append(nameInput, nameButton);

  evidenceSection.append(stepTwo, evidenceList);

  const planetButtons: HTMLButtonElement[] = [];
  const evidenceInputs: HTMLInputElement[] = [];

  let selectedPlanetId: string | null = null;
  let locked = false;

  const syncEvidenceState = (): void => {
    const checkedCount = evidenceInputs.filter((input) => input.checked).length;
    for (const input of evidenceInputs) {
      if (locked) {
        input.disabled = true;
      } else if (selectedPlanetId === null) {
        input.disabled = true;
      } else {
        input.disabled = !input.checked && checkedCount >= PUZZLE4_EVIDENCE_TOTAL;
      }
    }
  };

  const selectPlanet = (planetId: string): void => {
    if (locked) return;
    selectedPlanetId = planetId;
    for (const button of planetButtons) {
      button.setAttribute("aria-pressed", String(button.dataset.planetId === planetId));
    }
    submit.disabled = false;
    syncEvidenceState();
  };

  submit.addEventListener("click", (event) => {
    event.stopPropagation();
    if (locked || selectedPlanetId === null) return;
    const view = planetViews.find((item) => item.planet.id === selectedPlanetId);
    if (view === undefined) return;

    const evidenceIds = evidenceInputs
      .filter((input) => input.checked)
      .map((input) => input.value);

    const result = options.onSubmitPlanet(selectedPlanetId, evidenceIds);
    if (!result.ok) return;

    locked = true;
    for (const button of planetButtons) button.disabled = true;
    syncEvidenceState();
    submit.disabled = true;

    const chosen = findEvent(result.events, "planetChosen");
    const correctCount = chosen?.evidenceCorrectCount ?? 0;
    const selectedCount = evidenceIds.length;

    restateReadings.textContent =
      `${view.planet.label}：观测周期 ${view.planet.periodYears.toFixed(2)} 年，` +
      `凌星深度 ${formatDepthPercent(view.depthPercent)}%；` +
      `你提交了 ${selectedCount} 条依据，其中 ${correctCount} 条成立。`;

    const areaRatio = document.createElement("p");
    areaRatio.className = "puzzle-restate-conclusion";
    areaRatio.textContent =
      "挡光按面积比算：深度等于半径比的平方，所以深度只给半径比，不给质量。";

    const kepler = document.createElement("p");
    kepler.className = "puzzle-restate-conclusion";
    kepler.textContent =
      "周期通过开普勒第三定律对应到轨道位置：同样的宿主质量下，周期越长，轨道越远。";

    const biosignature = document.createElement("p");
    biosignature.className = "puzzle-restate-conclusion";
    biosignature.textContent =
      "单有氧气还不够。O₂ 与 CH₄ 会互相消耗，没有持续补给就无法长期共存；" +
      "两者的热力学不平衡才是生命信号。";

    const verdict = document.createElement("p");
    verdict.className = "puzzle-restate-conclusion";
    verdict.textContent =
      correctCount === PUZZLE4_EVIDENCE_TOTAL
        ? "三项判据全部成立：这颗候选同时通过了大小、位置与化学检验。"
        : "三项判据必须同时成立；这次提交未全部命中，大小、位置与化学检验中至少有一项不成立或遗漏。";

    restate.append(areaRatio, kepler, biosignature, verdict);
    restate.hidden = false;
    submittedView = view;
    nameInput.placeholder = `留空沿用编目 ${view.planet.label}`;
    namingRow.hidden = false;
    if (typeof namingRow.scrollIntoView === "function") {
      namingRow.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  });

  for (const [planetIndex, view] of planetViews.entries()) {
    const zoom = Math.round(maxDepth / view.depth);
    const card = document.createElement("button");
    card.type = "button";
    card.className = "planet-card";
    card.dataset.planetId = view.planet.id;
    card.setAttribute("aria-pressed", "false");

    const head = document.createElement("span");
    head.className = "planet-card-head";

    const label = document.createElement("span");
    label.className = "planet-card-label";
    label.textContent = view.planet.label;

    const index = document.createElement("span");
    index.className = "planet-card-index";
    index.setAttribute("aria-hidden", "true");
    index.textContent = `PL-${String(planetIndex + 1).padStart(2, "0")}`;

    head.append(label, index);

    const curves = document.createElement("span");
    curves.className = "planet-charts";
    curves.innerHTML = lightCurveSvg(view, zoom) + spectrumSvg(view.planet);

    const lightCaption = document.createElement("span");
    lightCaption.className = "planet-chart-caption";
    lightCaption.textContent =
      `纵轴 0–${formatDepthPercent(view.depthPercent)}% · 放大 ×${zoom}`;

    const spectrumCaption = document.createElement("span");
    spectrumCaption.className = "planet-chart-caption";
    spectrumCaption.textContent =
      `O₂ ${view.planet.hasO2 ? "有凹陷" : "无凹陷"} · CH₄ ${view.planet.hasCh4 ? "有凹陷" : "无凹陷"}`;

    const period = document.createElement("span");
    period.className = "planet-readout";
    const periodLabel = document.createElement("span");
    periodLabel.className = "planet-readout-label";
    periodLabel.textContent = "观测周期";
    const periodValue = document.createElement("span");
    periodValue.className = "planet-readout-value";
    periodValue.textContent = `${view.planet.periodYears.toFixed(2)} 年`;
    period.append(periodLabel, periodValue);

    const depth = document.createElement("span");
    depth.className = "planet-readout";
    const depthLabel = document.createElement("span");
    depthLabel.className = "planet-readout-label";
    depthLabel.textContent = "凌星深度";
    const depthValue = document.createElement("span");
    depthValue.className = "planet-readout-value";
    depthValue.textContent = `${formatDepthPercent(view.depthPercent)}%`;
    depth.append(depthLabel, depthValue);

    card.append(head, curves, lightCaption, spectrumCaption, period, depth);
    card.addEventListener("click", (event) => {
      event.stopPropagation();
      selectPlanet(view.planet.id);
    });

    planetButtons.push(card);
    grid.append(card);
  }

  for (const option of EVIDENCE_OPTIONS) {
    const item = document.createElement("label");
    item.className = "evidence-item";

    const input = document.createElement("input");
    input.type = "checkbox";
    input.value = option.id;
    input.disabled = true;
    input.addEventListener("change", () => {
      syncEvidenceState();
    });

    const text = document.createElement("span");
    text.textContent = option.label;

    item.append(input, text);
    evidenceInputs.push(input);
    evidenceList.append(item);
  }

  syncEvidenceState();

  panel.append(brief, legend, stepOne, grid, evidenceSection, stepThree, actions, restate, namingRow);
  return panel;
}
