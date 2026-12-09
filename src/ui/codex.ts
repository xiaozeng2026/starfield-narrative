import { OBSERVATION_LOCAL_MONTHS, SLING_FUEL_SAVED_KMS } from "../config/balance";
import { PLANETS, STARS } from "../game/puzzles/fixtures";
import { AU_M, M_SUN_KG, R_SUN_M } from "../physics/constants";
import { gravityAssistDeltaVKms } from "../physics/gravityAssist";
import { habitableZoneAu } from "../physics/habitableZone";
import { luminosityOverSun } from "../physics/luminosity";
import { schwarzschildRadiusM } from "../physics/schwarzschild";
import { spectralClassOf } from "../physics/spectralClass";
import { meanDensityKgM3, surfaceGravityMs2 } from "../physics/surfaceGravity";
import { tidalAccelerationMps2 } from "../physics/tidal";
import { elapsedMonthsFar } from "../physics/timeDilation";
import { transitDepth, transitProbability } from "../physics/transit";
import { wienPeakM } from "../physics/wien";
import type { SceneEnvironment } from "../scene3d/index";
import { createFocusTrap } from "./focusTrap";

/**
 * 天体与物理原理交互图鉴面板。
 *
 * 所有科学数值均直接由 src/physics/*.ts 实时现算，绝不硬编码结果，
 * 并严格按「严格成立 / 近似成立 / 艺术处理」三层口径分列，支持答辩现场一键联动 3D 实景预览。
 */

export type CodexEntryId = "star" | "slingshot" | "blackhole" | "candidate";

export interface CodexFactRow {
  readonly label: string;
  readonly value: string;
  readonly tier: "严格成立" | "近似成立" | "艺术处理";
}

export interface CodexEntry {
  readonly id: CodexEntryId;
  readonly title: string;
  readonly subtitle: string;
  readonly factCard: "FC-01" | "FC-02" | "FC-03" | "FC-04";
  readonly environment: SceneEnvironment;
  readonly formula: string;
  readonly summary: string;
  readonly rows: readonly CodexFactRow[];
  readonly caveat: string;
}

/** 由纯物理函数实时现算 4 张天体图鉴数据，供 UI 渲染与单测校验。 */
export function buildCodexEntries(): readonly CodexEntry[] {
  // 1. ARC-219 宿主恒星（FC-01），按稳定 id 查找避免数组重排静默错位
  const arc219 = STARS.find((star) => star.id === "star-b");
  if (arc219 === undefined) {
    throw new Error("codex 缺少必需的宿主恒星 fixture: star-b");
  }
  const wienNm = wienPeakM(arc219.temperatureK) * 1e9;
  const lumRatio = luminosityOverSun(arc219.radiusOverSun, arc219.temperatureK);
  const hz = habitableZoneAu(lumRatio);
  const specClass = spectralClassOf(arc219.temperatureK);

  // 2. 引力弹弓（FC-02）
  const sampleDeltaV = gravityAssistDeltaVKms(6, 180);

  // 3. 超大质量黑洞（FC-03）
  const smbhMassKg = 1e8 * M_SUN_KG;
  const rsM = schwarzschildRadiusM(smbhMassKg);
  const rsAu = rsM / AU_M;
  const farMonthsAt15 = elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, 1.5);
  const tidalSmbh = tidalAccelerationMps2(smbhMassKg, 1.2 * rsM, 2);
  const stellarBhMassKg = 10 * M_SUN_KG;
  const stellarRsM = schwarzschildRadiusM(stellarBhMassKg);
  const tidalStellar = tidalAccelerationMps2(stellarBhMassKg, 1.2 * stellarRsM, 2);

  // 4. 候选行星 ARC-219 d（FC-04），按稳定 id 查找
  const targetPlanet = PLANETS.find((planet) => planet.id === "planet-c");
  if (targetPlanet === undefined) {
    throw new Error("codex 缺少必需的候选行星 fixture: planet-c");
  }
  const depthPct = transitDepth(targetPlanet.planetRadiusM, R_SUN_M) * 100;
  const semiMajorAu = targetPlanet.periodYears ** (2 / 3);
  const probPct = transitProbability(R_SUN_M, semiMajorAu) * 100;
  const gravityMs2 = surfaceGravityMs2(targetPlanet.massKg, targetPlanet.planetRadiusM);
  const densityKgM3 = meanDensityKgM3(targetPlanet.massKg, targetPlanet.planetRadiusM);

  return [
    {
      id: "star",
      title: `${arc219.label} · 类太阳主序星`,
      subtitle: "第一幕 · 光谱定星与保守宜居带",
      factCard: "FC-01",
      environment: "starfield",
      formula: "λ_max = b / T；L/L☉ = (R/R☉)²(T/T☉)⁴；a_HZ = a_HZ,☉·√(L/L☉)",
      summary:
        "通过连续谱峰值波长反推恒星有效温度并判定光谱型，再由光度缩放估算液态水可能存在的保守宜居带。",
      rows: [
        {
          label: "峰值波长 λ_max（5800 K）",
          value: `${wienNm.toFixed(1)} nm（${specClass} 型）`,
          tier: "严格成立",
        },
        {
          label: "相对光度 L / L☉",
          value: `${lumRatio.toFixed(4)} L☉`,
          tier: "严格成立",
        },
        {
          label: "保守宜居带（Kopparapu 2013）",
          value: `${hz.innerAu.toFixed(3)} – ${hz.outerAu.toFixed(3)} AU`,
          tier: "近似成立",
        },
        {
          label: "巡天编目 ARC-104 / 219 / 308",
          value: "任务虚构编号，不对应真实星表",
          tier: "艺术处理",
        },
      ],
      caveat: "宜居带仅判断液态水可能存在的必要条件，不代表大气、磁场或生命必然存在（A-06）。",
    },
    {
      id: "slingshot",
      title: "冰环气态巨星 · 引力弹弓",
      subtitle: "第二幕 · 动量交换与借力变轨",
      factCard: "FC-02",
      environment: "slingshotPlanet",
      formula: "Δv = 2 · v_∞ · sin(δ / 2)",
      summary:
        "飞船在行星参考系中掠过前后速率守恒、仅偏转方向；切回日心参考系后，利用行星公转速度叠加出净增速。",
      rows: [
        {
          label: "理论核对（v_∞=6 km/s, δ=180°）",
          value: `Δv = ${sampleDeltaV.toFixed(1)} km/s（上限 2 v_∞）`,
          tier: "严格成立",
        },
        {
          label: "力学模型条件",
          value: "二体冲量近似；需在大气与环带外掠过",
          tier: "近似成立",
        },
        {
          label: "游戏内弹弓燃料收益",
          value: `压缩为 ${SLING_FUEL_SAVED_KMS.toFixed(1)} km/s（为航程燃料平衡调低）`,
          tier: "艺术处理",
        },
      ],
      caveat: "实际星际任务一次木星借力可达数至十余 km/s；本作保留加速方向逻辑，但压缩了燃料数值（R-01）。",
    },
    {
      id: "blackhole",
      title: "10⁸ M☉ 超大质量黑洞",
      subtitle: "第二幕 · 史瓦西时间膨胀与潮汐边界",
      factCard: "FC-03",
      environment: "blackHole",
      formula: "r_s = 2GM/c²；Δt_远 = Δt_近 / √(1 − r_s/r)；a ≈ 2GML/r³",
      summary:
        "越逼近视界，远处船队流逝的时间越长；同时，只有在超大质量黑洞附近，视界外的潮汐力才温和到足以悬停观测。",
      rows: [
        {
          label: "史瓦西半径 r_s（10⁸ M☉）",
          value: `${rsAu.toFixed(3)} AU（${rsM.toExponential(3)} m）`,
          tier: "严格成立",
        },
        {
          label: "r = 1.5 r_s 悬停 8 个月",
          value: `远处流逝 ${farMonthsAt15.toFixed(2)} 个月（${(farMonthsAt15 / 12).toFixed(3)} 年）`,
          tier: "严格成立",
        },
        {
          label: "r = 1.2 r_s 处 2 m 潮汐对比",
          value: `10⁸ M☉: ${tidalSmbh.toExponential(2)} m/s² vs 10 M☉: ${tidalStellar.toExponential(2)} m/s²`,
          tier: "严格成立",
        },
        {
          label: "视觉光子环与黑洞认知值",
          value: "径向近似着色；认知值 0–100 为纯叙事机制",
          tier: "艺术处理",
        },
      ],
      caveat: "静止悬停公式未叠加绕行速度的狭义相对论项，也忽略活跃吸积盘辐射（A-03 / A-04）。",
    },
    {
      id: "candidate",
      title: `${targetPlanet.label} · 候选类地行星`,
      subtitle: "第三幕 · 凌星法、透射光谱与地表实测",
      factCard: "FC-04",
      environment: "candidatePlanet",
      formula: "δ = (R_p/R_*)²；P² = a³/(M/M☉)；g = GM_p/R_p²；ρ̄ = 3g/(4πGR_p)",
      summary:
        "结合凌星深度推出半径比、由周期反推半长轴、以 O₂+CH₄ 热力学不平衡筛查大气，并在地表实测重力反推平均密度。",
      rows: [
        {
          label: "凌星深度 δ 与几何概率",
          value: `δ = ${depthPct.toFixed(4)}%（a ≈ ${semiMajorAu.toFixed(3)} AU，p ≈ ${probPct.toFixed(3)}%）`,
          tier: "严格成立",
        },
        {
          label: "表面重力 g 与平均密度 ρ̄",
          value: `g = ${gravityMs2.toFixed(3)} m/s²；ρ̄ = ${densityKgM3.toFixed(0)} kg/m³`,
          tier: "严格成立",
        },
        {
          label: "大气生命候选判据",
          value: "O₂ + CH₄ 共存构成热力学不平衡，需排除非生物干扰",
          tier: "近似成立",
        },
        {
          label: "候选行星构造质量 massKg",
          value: "任务构造输入，真实质量需径向速度等独立观测",
          tier: "艺术处理",
        },
      ],
      caveat: "单靠凌星光变无法给出行星质量；EVA 实地采样为叙事交互表达（A-07 / A-09 / R-06）。",
    },
  ];
}

export interface CodexModalOptions {
  readonly canPreviewScene: () => boolean;
  readonly onPreviewEnvironment: (env: SceneEnvironment) => void;
  readonly onRestoreEnvironment: () => void;
  readonly onClickSound?: () => void;
  readonly onClose?: () => void;
}

export interface CodexModalHandle {
  readonly el: HTMLElement;
  open(initialId?: CodexEntryId): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

export function createCodexModal(options: CodexModalOptions): CodexModalHandle {
  const entries = buildCodexEntries();
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.hidden = true;
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", "天体与物理原理图鉴");

  const card = document.createElement("div");
  card.className = "modal-card codex-card";

  const header = document.createElement("div");
  header.className = "modal-header";

  const titleWrap = document.createElement("div");
  const titleEl = document.createElement("h2");
  titleEl.className = "modal-title";
  titleEl.textContent = "天体与物理原理图鉴";
  const subEl = document.createElement("p");
  subEl.className = "modal-subtitle";
  subEl.textContent = "全部数值由底层物理函数实时现算，严格区分严格成立 / 近似成立 / 艺术处理三类科学边界。";
  titleWrap.append(titleEl, subEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "modal-close";
  closeBtn.textContent = "关闭";
  header.append(titleWrap, closeBtn);

  const tabs = document.createElement("div");
  tabs.className = "codex-tabs";
  tabs.setAttribute("role", "tablist");

  const detail = document.createElement("div");
  detail.className = "codex-detail";

  card.append(header, tabs, detail);
  backdrop.append(card);

  const focusTrap = createFocusTrap(card);
  let openState = false;
  let activeId: CodexEntryId = "star";
  let previewed = false;

  const renderDetail = (): void => {
    const entry = entries.find((item) => item.id === activeId) ?? entries[0]!;
    tabs.replaceChildren();
    for (const item of entries) {
      const tab = document.createElement("button");
      tab.type = "button";
      tab.className = item.id === entry.id ? "codex-tab is-active" : "codex-tab";
      tab.setAttribute("role", "tab");
      tab.setAttribute("aria-selected", String(item.id === entry.id));
      tab.textContent = `${item.factCard} · ${item.title.split(" · ")[0]}`;
      tab.addEventListener("click", (event) => {
        event.stopPropagation();
        options.onClickSound?.();
        activeId = item.id;
        renderDetail();
      });
      tabs.append(tab);
    }

    detail.replaceChildren();

    const headRow = document.createElement("div");
    headRow.className = "codex-entry-head";
    const entryTitle = document.createElement("h3");
    entryTitle.className = "codex-entry-title";
    entryTitle.textContent = entry.title;
    const entrySub = document.createElement("p");
    entrySub.className = "codex-entry-sub";
    entrySub.textContent = `${entry.factCard} · ${entry.subtitle}`;

    const previewBtn = document.createElement("button");
    previewBtn.type = "button";
    previewBtn.className = "title-secondary codex-preview-btn";
    const canPreview = options.canPreviewScene();
    previewBtn.disabled = !canPreview;
    previewBtn.textContent = canPreview
      ? "切到舰桥 3D 实景预览"
      : "飞行 / EVA 期间暂停实景切换";
    previewBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      if (!options.canPreviewScene()) return;
      options.onClickSound?.();
      previewed = true;
      options.onPreviewEnvironment(entry.environment);
      previewBtn.textContent = "已切至背后 3D 实景（关闭图鉴恢复）";
    });

    const headText = document.createElement("div");
    headText.append(entryTitle, entrySub);
    headRow.append(headText, previewBtn);

    const formulaBox = document.createElement("p");
    formulaBox.className = "codex-formula";
    formulaBox.textContent = entry.formula;

    const summaryP = document.createElement("p");
    summaryP.className = "codex-summary";
    summaryP.textContent = entry.summary;

    const table = document.createElement("div");
    table.className = "codex-rows";
    for (const row of entry.rows) {
      const rowEl = document.createElement("div");
      rowEl.className = "codex-row";
      const left = document.createElement("div");
      left.className = "codex-row-left";
      const label = document.createElement("span");
      label.className = "codex-row-label";
      label.textContent = row.label;
      const tier = document.createElement("span");
      const tierClass =
        row.tier === "严格成立"
          ? "is-strict"
          : row.tier === "近似成立"
            ? "is-approx"
            : "is-art";
      tier.className = `codex-tier ${tierClass}`;
      tier.textContent = row.tier;
      left.append(label, tier);

      const val = document.createElement("span");
      val.className = "codex-row-value";
      val.textContent = row.value;

      rowEl.append(left, val);
      table.append(rowEl);
    }

    const caveat = document.createElement("p");
    caveat.className = "codex-caveat";
    caveat.textContent = `边界说明：${entry.caveat}`;

    detail.append(headRow, formulaBox, summaryP, table, caveat);
  };

  const open = (initialId?: CodexEntryId): void => {
    if (initialId !== undefined) activeId = initialId;
    openState = true;
    previewed = false;
    renderDetail();
    backdrop.hidden = false;
    focusTrap.activate(closeBtn);
  };

  const close = (): void => {
    if (!openState) return;
    openState = false;
    backdrop.hidden = true;
    focusTrap.deactivate();
    if (previewed) {
      previewed = false;
      options.onRestoreEnvironment();
    }
    options.onClose?.();
  };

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
