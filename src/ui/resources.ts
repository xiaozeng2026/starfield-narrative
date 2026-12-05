import { COGNITION_INITIAL, TIME_INITIAL_YEARS } from "../config/balance";
import type { GameState } from "../game/types";

type ResourceKey = "fuel" | "time" | "cog";

type ResourceView = {
  readonly root: HTMLElement;
  readonly track: HTMLElement;
  readonly fill: HTMLElement;
  readonly value: HTMLElement;
  readonly unit: HTMLElement;
};

type ResourceDefinition = {
  readonly key: ResourceKey;
  readonly label: string;
  readonly fillClass: string;
};

const RESOURCE_DEFINITIONS: readonly ResourceDefinition[] = [
  { key: "fuel", label: "燃料", fillClass: "fill-fuel" },
  { key: "time", label: "时间", fillClass: "fill-time" },
  { key: "cog", label: "认知", fillClass: "fill-cog" },
];

/** 节点缓存：重复渲染只改宽度与读数，宽度过渡才有东西可动。 */
const viewsByContainer = new WeakMap<HTMLElement, ReadonlyMap<ResourceKey, ResourceView>>();

function clampRatio(value: number, max: number): number {
  if (!(max > 0)) return 0;
  return Math.max(0, Math.min(1, value / max));
}

/** 时间按年固定两位小数：2.00、1.70。 */
function formatTime(years: number): string {
  return years.toFixed(2);
}

function buildViews(container: HTMLElement): ReadonlyMap<ResourceKey, ResourceView> {
  const views = new Map<ResourceKey, ResourceView>();
  const rows: HTMLElement[] = [];

  for (const definition of RESOURCE_DEFINITIONS) {
    const root = document.createElement("div");
    root.className = `resource resource-${definition.key}`;

    const label = document.createElement("span");
    label.className = "resource-label";
    label.textContent = definition.label;

    const track = document.createElement("div");
    track.className = "track";
    track.setAttribute("role", "meter");
    track.setAttribute("aria-label", definition.label);
    track.setAttribute("aria-valuemin", "0");

    const fill = document.createElement("div");
    fill.className = `fill ${definition.fillClass}`;
    fill.style.width = "0%";
    track.append(fill);

    const readout = document.createElement("span");
    readout.className = "resource-readout";
    const value = document.createElement("span");
    value.className = "resource-value";
    const unit = document.createElement("span");
    unit.className = "resource-unit";
    readout.append(value, unit);

    root.append(label, track, readout);
    rows.push(root);
    views.set(definition.key, { root, track, fill, value, unit });
  }

  container.replaceChildren(...rows);
  return views;
}

function getViews(container: HTMLElement): ReadonlyMap<ResourceKey, ResourceView> {
  const cached = viewsByContainer.get(container);
  if (cached !== undefined) return cached;
  const created = buildViews(container);
  viewsByContainer.set(container, created);
  return created;
}

function updateView(
  view: ResourceView,
  ratio: number,
  valueText: string,
  unitText: string,
  maxValue: number,
): void {
  view.fill.style.width = `${(ratio * 100).toFixed(1)}%`;
  view.value.textContent = valueText;
  view.unit.textContent = unitText;
  view.track.setAttribute("aria-valuenow", valueText);
  view.track.setAttribute("aria-valuemax", String(maxValue));
  view.track.setAttribute(
    "aria-valuetext",
    unitText === "" ? valueText : `${valueText} ${unitText}`,
  );
}

export function renderResources(container: HTMLElement, state: GameState): void {
  const views = getViews(container);
  const fuel = views.get("fuel");
  const time = views.get("time");
  const cognition = views.get("cog");
  if (fuel === undefined || time === undefined || cognition === undefined) return;

  updateView(
    fuel,
    clampRatio(state.fuelKms, state.fuelCapKms),
    state.fuelKms.toFixed(1),
    "km/s",
    state.fuelCapKms,
  );
  updateView(
    time,
    clampRatio(state.timeYears, TIME_INITIAL_YEARS),
    formatTime(state.timeYears),
    "年",
    TIME_INITIAL_YEARS,
  );
  updateView(
    cognition,
    clampRatio(state.cognition, COGNITION_INITIAL),
    String(Math.round(state.cognition)),
    "",
    COGNITION_INITIAL,
  );
}
