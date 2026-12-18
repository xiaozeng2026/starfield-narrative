import { PLANETS } from "../game/puzzles/fixtures";
import {
  densityFromGravityKgM3,
  meanDensityKgM3,
  surfaceGravityMs2,
} from "../physics/surfaceGravity";
import { sanitizePlanetName } from "./sanitize";

/**
 * EVA 地表探勘的科学仪器面板。
 *
 * 所有重力与密度数字都调用 src/physics/surfaceGravity.ts 现算，
 * 面板本身不写死任何物理结果。配色只使用冷灰 / 冷白 / 极淡冷青。
 */

export type SurveyStationId = "S-01" | "S-02" | "S-03";

/**
 * 点击类按钮执行完动作后主动释放焦点。
 * 场景层的 isInteractiveTarget 会把仍获得焦点的 button 当作交互目标，
 * 导致玩家点完「自动导航」后立刻按 E / WASD 没有任何反应。
 */
export function releasePointerFocus(target: { blur(): void } | null): void {
  target?.blur();
}

export interface SurfaceSurveyHandle {
  readonly el: HTMLElement;
  setNearStation(stationId: SurveyStationId | null): void;
  markSampled(stationId: SurveyStationId): void;
  /** 供场景 E 键回调直接触发采样。 */
  sampleStation(stationId: SurveyStationId): void;
  isSampled(stationId: SurveyStationId): boolean;
  destroy(): void;
}

export interface SurfaceSurveyOptions {
  readonly planetId: string;
  readonly initialName: string | null;
  readonly onSampleRequested?: (stationId: SurveyStationId) => void;
  readonly onAutoNavigate?: (stationId: SurveyStationId | null) => void;
  /** 移动端左下角摇杆：forward 正为向前，strafe 正为向右。 */
  readonly onMoveInput?: (forward: number, strafe: number) => void;
  readonly onComplete: (customPlanetName: string | null) => void;
}

const STATIONS: readonly { readonly id: SurveyStationId; readonly name: string }[] = [
  { id: "S-01", name: "落体重力仪" },
  { id: "S-02", name: "原位大气质谱仪" },
  { id: "S-03", name: "仰望归档与命名" },
];

function planetOf(planetId: string) {
  const planet = PLANETS.find((item) => item.id === planetId);
  if (planet === undefined) throw new RangeError(`未知行星: ${planetId}`);
  return planet;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string,
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className !== undefined) node.className = className;
  if (text !== undefined) node.textContent = text;
  return node;
}

function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const node = document.createElementNS("http://www.w3.org/2000/svg", tag);
  for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
  return node;
}

function formatNumber(value: number, digits = 2): string {
  return value.toFixed(digits);
}

function prefersReducedMotion(): boolean {
  return (
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function createSurfaceSurvey(options: SurfaceSurveyOptions): SurfaceSurveyHandle {
  const planet = planetOf(options.planetId);
  const gravity = surfaceGravityMs2(planet.massKg, planet.planetRadiusM);
  const density = densityFromGravityKgM3(gravity, planet.planetRadiusM);
  const meanDensity = meanDensityKgM3(planet.massKg, planet.planetRadiusM);

  const sampled = new Set<SurveyStationId>();
  let near: SurveyStationId | null = null;
  let rafId = 0;
  let destroyed = false;
  let currentCustomName = sanitizePlanetName(options.initialName);
  const reducedMotion = prefersReducedMotion();

  const root = el("div", "survey-ui");
  const heading = el("div", "survey-heading");
  heading.append(
    el("span", "survey-kicker", "EVA · 地表探勘"),
    el("strong", "survey-planet", planet.label),
    el("span", "survey-hint", "EVA-01 · 舱外实测"),
  );

  const stationList = el("ol", "survey-stations");
  const stationRows = new Map<SurveyStationId, HTMLLIElement>();
  for (const station of STATIONS) {
    const row = el("li", "survey-station");
    row.append(
      el("span", "survey-station-id", station.id),
      el("span", "survey-station-name", station.name),
      el("span", "survey-station-state", "未采样"),
    );
    stationList.append(row);
    stationRows.set(station.id, row);
  }

  const prompt = el("div", "survey-prompt");
  prompt.hidden = true;
  const promptText = el("span", "survey-prompt-text", "");
  const deployButton = el("button", "survey-deploy", "部署仪器");
  deployButton.type = "button";
  prompt.append(promptText, deployButton);

  const autoButton = el("button", "survey-auto", "自动导航至下一勘测点");
  autoButton.type = "button";

  const dataPanel = el("div", "survey-data");
  dataPanel.hidden = true;

  const returnButton = el("button", "survey-return", "返回舰桥");
  returnButton.type = "button";
  returnButton.disabled = true;

  const stick = el("div", "survey-stick");
  stick.setAttribute("role", "group");
  stick.setAttribute("aria-label", "地表移动摇杆");
  const stickKnob = el("span", "survey-stick-knob");
  stick.append(stickKnob);

  const pushStick = (event: PointerEvent): void => {
    const rect = stick.getBoundingClientRect();
    const radius = rect.width * 0.34;
    const deltaX = event.clientX - (rect.left + rect.width / 2);
    const deltaY = event.clientY - (rect.top + rect.height / 2);
    const strafe = Math.max(-1, Math.min(1, deltaX / radius));
    const forward = Math.max(-1, Math.min(1, -deltaY / radius));
    stickKnob.style.transform = `translate(${strafe * radius * 0.55}px, ${-forward * radius * 0.55}px)`;
    options.onMoveInput?.(forward, strafe);
  };
  const releaseStick = (): void => {
    stickKnob.style.transform = "translate(0, 0)";
    options.onMoveInput?.(0, 0);
  };
  stick.addEventListener("pointerdown", (event) => {
    event.stopPropagation();
    stick.setPointerCapture(event.pointerId);
    pushStick(event);
  });
  stick.addEventListener("pointermove", (event) => {
    if (!stick.hasPointerCapture(event.pointerId)) return;
    event.stopPropagation();
    pushStick(event);
  });
  stick.addEventListener("pointerup", (event) => {
    if (!stick.hasPointerCapture(event.pointerId)) return;
    stick.releasePointerCapture(event.pointerId);
    releaseStick();
  });
  stick.addEventListener("pointercancel", () => {
    releaseStick();
  });

  root.append(heading, stationList, prompt, dataPanel, stick, autoButton, returnButton);

  const setRowState = (stationId: SurveyStationId, state: string): void => {
    const row = stationRows.get(stationId);
    if (row === undefined) return;
    const stateEl = row.querySelector(".survey-station-state");
    if (stateEl !== null) stateEl.textContent = state;
    row.classList.toggle("is-sampled", state === "已采样");
    row.classList.toggle("is-near", state === "接近");
  };

  const stationNameOf = (stationId: SurveyStationId): string =>
    STATIONS.find((item) => item.id === stationId)?.name ?? stationId;

  const nextUnsampled = (): SurveyStationId | null => {
    for (const station of STATIONS) {
      if (!sampled.has(station.id)) return station.id;
    }
    return null;
  };

  const refreshPrompt = (): void => {
    if (near === null) {
      prompt.hidden = true;
      return;
    }
    prompt.hidden = false;
    promptText.textContent =
      `接近 ${near} · ${stationNameOf(near)}，按 E 或点击部署仪器`;
    deployButton.disabled = sampled.has(near);
    deployButton.textContent = sampled.has(near) ? "该站点已采样" : "部署仪器";
    if (!sampled.has(near) && typeof prompt.scrollIntoView === "function") {
      prompt.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  const updateReturnState = (): void => {
    const allDone = sampled.size >= 3;
    returnButton.disabled = !allDone;
    autoButton.disabled = allDone;
    autoButton.textContent = allDone ? "3/3 站点已采样完成" : "自动导航至下一勘测点";
    if (allDone && typeof returnButton.scrollIntoView === "function") {
      returnButton.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  };

  const drawFallCurve = (): void => {
    dataPanel.hidden = false;
    dataPanel.replaceChildren();
    const title = el("h3", "survey-data-title", "S-01 · 落体重力仪");
    const chart = svgEl("svg", {
      viewBox: "0 0 260 84",
      class: "survey-chart",
      "aria-label": "1.0 秒自由落体位移曲线",
    });
    chart.append(
      svgEl("path", {
        d: "M18 10 V70 H250",
        stroke: "#2b343d",
        fill: "none",
      }),
      svgEl("path", {
        d: "M18 62 H250",
        stroke: "#2b343d",
        fill: "none",
        "stroke-dasharray": "3 4",
      }),
    );
    const axisStyle = {
      fill: "#7d8894",
      "font-size": "8",
      "letter-spacing": "0.04em",
    };
    const yAxisLabel = svgEl("text", {
      ...axisStyle,
      x: "8",
      y: "42",
      "text-anchor": "middle",
      transform: "rotate(-90 8 42)",
    });
    yAxisLabel.textContent = "下落位移 s";
    const xAxisLabel = svgEl("text", {
      ...axisStyle,
      x: "250",
      y: "80",
      "text-anchor": "end",
    });
    xAxisLabel.textContent = "时间 t / s";
    chart.append(yAxisLabel, xAxisLabel);
    const curve = svgEl("path", {
      d: "M18 62",
      stroke: "#bfe4ec",
      "stroke-width": "1.4",
      fill: "none",
    });
    chart.append(curve);
    const scale = 52 / Math.max(0.1, 0.5 * gravity);
    const drawCurve = (t: number): void => {
      const points: string[] = [];
      for (let index = 0; index <= 20; index += 1) {
        const time = (t * index) / 20;
        const drop = 0.5 * gravity * time * time;
        const x = 18 + time * 220;
        const y = 62 - drop * scale;
        points.push(`${index === 0 ? "M" : "L"}${x.toFixed(2)} ${y.toFixed(2)}`);
      }
      curve.setAttribute("d", points.join(" "));
    };
    if (reducedMotion) {
      drawCurve(1);
    } else {
      const started = performance.now();
      const step = (now: number): void => {
        if (destroyed) return;
        const t = Math.min(1, (now - started) / 1000);
        drawCurve(t);
        if (t < 1) rafId = requestAnimationFrame(step);
      };
      rafId = requestAnimationFrame(step);
    }

    const readings = el("dl", "survey-readings");
    const addReading = (label: string, value: string): void => {
      readings.append(el("dt", "", label), el("dd", "", value));
    };
    addReading("实测 g", `${formatNumber(gravity)} m/s²`);
    addReading("反推平均密度", `${Math.round(density)} kg/m³`);
    addReading("质量法复核", `${Math.round(meanDensity)} kg/m³（未实测，仅作对照）`);

    dataPanel.append(
      title,
      chart,
      readings,
      el(
        "p",
        "survey-conclusion",
        "凌星只给出半径。落地测到 g，才能把致密岩石行星和低密度气团分开。",
      ),
    );
  };

  const drawSpectrum = (): void => {
    dataPanel.hidden = false;
    dataPanel.replaceChildren();
    const title = el("h3", "survey-data-title", "S-02 · 原位大气质谱仪");
    const bars = el("div", "survey-bars");
    const addBar = (name: string, detected: boolean, level: number): void => {
      const row = el("div", "survey-bar-row");
      row.append(el("span", "survey-bar-label", name));
      const track = el("span", "survey-bar-track");
      const fill = el("span", "survey-bar-fill");
      fill.style.width = `${detected ? level : 0}%`;
      track.append(fill);
      row.append(track, el("span", "survey-bar-value", detected ? "检出" : "未检出"));
      bars.append(row);
    };
    addBar("O₂", planet.hasO2, 82);
    addBar("CH₄", planet.hasCh4, 46);
    dataPanel.append(
      title,
      bars,
      el(
        "p",
        "survey-conclusion",
        "O₂ 与 CH₄ 会互相消耗；两者长期共存，说明有持续补给源。这是 Lovelock 的热力学不平衡判据，云层与火山只能解释其中一种。",
      ),
    );
  };

  const drawArchive = (): void => {
    dataPanel.hidden = false;
    dataPanel.replaceChildren();
    const title = el("h3", "survey-data-title", "S-03 · 仰望归档与命名");
    const verdict =
      planet.id === "planet-c"
        ? "符合宜居与生命实证：岩石表面、液态水条件与 O₂ + CH₄ 不平衡同时成立。"
        : "不符合生命实证：岩石表面成立，但大气未出现 O₂ 与 CH₄ 的长期共存。";
    const nameRow = el("div", "survey-name-row");
    const input = el("input", "survey-name-input");
    input.type = "text";
    input.maxLength = 16;
    input.placeholder = `留空沿用编目 ${planet.label}`;
    input.value = currentCustomName ?? "";
    input.setAttribute("aria-label", "暂定命名");
    // 命名写入闭包状态：即使之后重新渲染其它站点，也不会被 replaceChildren 冲掉。
    input.addEventListener("input", () => {
      currentCustomName = sanitizePlanetName(input.value);
    });
    input.addEventListener("keydown", (event) => {
      if (
        event.code === "Space" ||
        event.code === "KeyW" ||
        event.code === "KeyA" ||
        event.code === "KeyS" ||
        event.code === "KeyD" ||
        event.code === "KeyE"
      ) {
        event.stopPropagation();
      }
    });
    const archiveTitle =
      currentCustomName !== null ? `${planet.label} ·「${currentCustomName}」` : planet.label;
    nameRow.append(input);
    dataPanel.append(
      title,
      el("p", "survey-line", `目标档案：${archiveTitle}`),
      el("p", "survey-line", `实测表面重力：${formatNumber(gravity)} m/s²`),
      el("p", "survey-line", `实测平均密度：${Math.round(density)} kg/m³`),
      el("p", "survey-conclusion", verdict),
      el("p", "survey-line", "暂定命名（可与谜题 4 共用，不必重复输入）："),
      nameRow,
    );
  };

  const sample = (stationId: SurveyStationId): void => {
    if (sampled.has(stationId)) return;
    // 切换站点前统一停掉上一站点仍在跑的曲线动画，避免写入已移除的节点。
    cancelAnimationFrame(rafId);
    rafId = 0;
    sampled.add(stationId);
    setRowState(stationId, "已采样");
    if (stationId === "S-01") drawFallCurve();
    if (stationId === "S-02") drawSpectrum();
    if (stationId === "S-03") drawArchive();
    updateReturnState();
    refreshPrompt();
    options.onSampleRequested?.(stationId);
  };

  deployButton.addEventListener("click", (event) => {
    event.stopPropagation();
    if (near !== null) sample(near);
    // 释放按钮焦点：否则紧接着按 E / WASD 会被 isInteractiveTarget 判定为操作按钮而吞掉。
    releasePointerFocus(deployButton);
  });

  autoButton.addEventListener("click", (event) => {
    event.stopPropagation();
    const next = nextUnsampled();
    if (next !== null) options.onAutoNavigate?.(next);
    // 自动导航后玩家通常立刻按 E 部署，必须把焦点还给场景。
    releasePointerFocus(autoButton);
  });

  returnButton.addEventListener("click", (event) => {
    event.stopPropagation();
    if (sampled.size < 3) return;
    options.onComplete(sanitizePlanetName(currentCustomName));
  });

  return {
    el: root,
    setNearStation: (stationId) => {
      if (near !== null && near !== stationId) setRowState(near, sampled.has(near) ? "已采样" : "未采样");
      near = stationId;
      if (near !== null) setRowState(near, sampled.has(near) ? "已采样" : "接近");
      refreshPrompt();
    },
    markSampled: (stationId) => {
      if (sampled.has(stationId)) return;
      sampled.add(stationId);
      setRowState(stationId, "已采样");
      updateReturnState();
      refreshPrompt();
    },
    sampleStation: (stationId) => {
      sample(stationId);
    },
    isSampled: (stationId) => sampled.has(stationId),
    destroy: () => {
      destroyed = true;
      cancelAnimationFrame(rafId);
      root.remove();
    },
  };
}

export interface OrbitProbePanelHandle {
  readonly el: HTMLElement;
  destroy(): void;
}

/** 气态巨行星：拒绝着陆，改为轨道大气探针空投特写。 */
export function createOrbitProbePanel(options: {
  readonly planetId: string;
  readonly onComplete: () => void;
}): OrbitProbePanelHandle {
  const planet = planetOf(options.planetId);
  const gravity = surfaceGravityMs2(planet.massKg, planet.planetRadiusM);
  const density = densityFromGravityKgM3(gravity, planet.planetRadiusM);
  let rafId = 0;
  let destroyed = false;
  const reducedMotion = prefersReducedMotion();

  const root = el("div", "survey-ui survey-orbit");
  const heading = el("div", "survey-heading");
  heading.append(
    el("span", "survey-kicker", "EVA · 着陆拦截"),
    el("strong", "survey-planet", planet.label),
    el("span", "survey-hint", "轨道大气探针空投"),
  );

  const warning = el(
    "p",
    "survey-warning",
    `实测平均密度约 ${Math.round(density)} kg/m³，无固体表面与极端深层气压，禁止人员着陆。`,
  );

  const chart = svgEl("svg", {
    viewBox: "0 0 320 120",
    class: "survey-chart survey-chart-wide",
    "aria-label": "大气探针下降曲线与信号中断记录",
  });
  chart.append(
    svgEl("path", { d: "M20 12 V100 H300", stroke: "#2b343d", fill: "none" }),
    svgEl("path", { d: "M20 56 H300", stroke: "#2b343d", fill: "none", "stroke-dasharray": "3 5" }),
  );
  const descent = svgEl("path", {
    d: "M20 20",
    stroke: "#bfe4ec",
    "stroke-width": "1.5",
    fill: "none",
  });
  const lossMark = svgEl("path", {
    d: "M232 14 V96",
    stroke: "#d9eef5",
    "stroke-width": "1",
    "stroke-dasharray": "2 5",
    opacity: "0",
  });
  const lossLabel = svgEl("text", {
    x: "238",
    y: "24",
    fill: "#7d8894",
    "font-size": "9",
    opacity: "0",
  });
  lossLabel.textContent = "信号中断";
  chart.append(descent, lossMark, lossLabel);

  const drawDescent = (t: number): void => {
    const points: string[] = [];
    for (let index = 0; index <= 24; index += 1) {
      const p = (t * index) / 24;
      const x = 20 + p * 270;
      const y = 20 + Math.min(80, p * p * 78);
      points.push(`${index === 0 ? "M" : "L"}${x.toFixed(1)} ${y.toFixed(1)}`);
    }
    descent.setAttribute("d", points.join(" "));
    if (t > 0.62) {
      lossMark.setAttribute("opacity", "0.8");
      lossLabel.setAttribute("opacity", "0.9");
    }
  };
  if (reducedMotion) {
    drawDescent(1);
  } else {
    const started = performance.now();
    const step = (now: number): void => {
      if (destroyed || !root.isConnected) return;
      const t = Math.min(1, (now - started) / 2200);
      drawDescent(t);
      if (t < 1) rafId = requestAnimationFrame(step);
    };
    rafId = requestAnimationFrame(step);
  }

  const readings = el("dl", "survey-readings");
  readings.append(
    el("dt", "", "实测 g（推算）"),
    el("dd", "", `${formatNumber(gravity)} m/s²`),
    el("dt", "", "平均密度"),
    el("dd", "", `${Math.round(density)} kg/m³`),
  );

  const returnButton = el("button", "survey-return", "返回舰桥");
  returnButton.type = "button";
  returnButton.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onComplete();
  });

  root.append(
    heading,
    warning,
    chart,
    readings,
    el(
      "p",
      "survey-conclusion",
      "没有固体表面可站立，也没有可回收的着陆点。探针在深层气压撕毁前只传回了这 22 秒。",
    ),
    returnButton,
  );
  return {
    el: root,
    destroy: () => {
      destroyed = true;
      cancelAnimationFrame(rafId);
      root.remove();
    },
  };
}
