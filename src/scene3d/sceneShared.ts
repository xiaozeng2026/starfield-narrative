import type { SceneEnvironment } from "./environments";
import type { FlightLeg, FlightSystem, FlightTelemetry } from "./flight";
import type { QualityTier } from "./quality";
import type { SurfaceStationId } from "./surface";

/**
 * WebGL 主路径与 Canvas 2D 降级路径共用的类型、常量与 DOM/输入辅助函数。
 * 不引入 Three.js，确保 2D 降级异步分包保持极小体积。
 */

export interface SceneCallbacks {
  onThrustFuelBurn?: (deltaFuelKms: number) => void;
  onAsteroidCollision?: () => void;
  onFlightHudUpdate?: (telemetry: FlightTelemetry) => void;
  onAutoQualityDowngrade?: (nextTier: QualityTier) => void;
}

/** EVA 地表探勘回调。站点 id 与 surface.ts 的 S-01/02/03 一致。 */
export interface SurfaceCallbacks {
  onNearStation?: (stationId: SurfaceStationId | null) => void;
  onDeployRequested?: (stationId: SurfaceStationId) => void;
}

/**
 * 对外控制器。为了兼容第一阶段 `const unmount = mount(el); unmount();` 的调用，
 * 控制器本身可当函数执行，等价于 `unmount()`。
 */
export interface SceneController {
  (): void;
  setEnvironment(env: SceneEnvironment): void;
  setDiveFocus(rOverRs: number | null): void;
  playSlingshotPass(side: "east" | "west", onDone?: () => void): void;
  startFlight(leg: FlightLeg, onComplete: () => void): void;
  stopFlight(): void;
  setFlightInput(steerX: number, steerY: number, boost: boolean): void;
  setFlightAutopilot(enabled: boolean): void;
  startSurfaceSurvey(planetId: string, callbacks: SurfaceCallbacks): void;
  stopSurfaceSurvey(): void;
  walkSurfaceToStation(stationId: SurfaceStationId): void;
  /** 采样完成后把本站点切到常亮状态灯环；2D 降级路径不实现，调用方可安全跳过。 */
  setStationSampled?(stationId: SurfaceStationId, sampled: boolean): void;
  /** 移动端摇杆：forward 正为向前，strafe 正为向右。 */
  setSurfaceInput(forward: number, strafe: number): void;
  setQuality(tier: QualityTier, manual?: boolean): void;
  setReducedMotion(reduced: boolean): void;
  unmount(): void;
}

export const SLING_DURATION_MS = 2400;
export const LOOK_YAW_LIMIT_RAD = (18 * Math.PI) / 180;
export const LOOK_PITCH_LIMIT_RAD = (10 * Math.PI) / 180;
export const LOOK_EASE = 0.12;

/** 档位 → 相机视距（世界单位）。适配卡冈图雅级吸积盘尺度，数值是构图选择，不是物理距离。 */
const FOCUS_BREAKPOINTS: readonly (readonly [number, number])[] = [
  [10, 44],
  [2.5, 27],
  [1.5, 20],
  [1.2, 14.5],
];

export function focusDistance(rOverRs: number | null): number {
  if (rOverRs === null) return 32;
  if (rOverRs >= 10) return 44;
  if (rOverRs <= 1.2) return 14.5;
  for (let index = 0; index < FOCUS_BREAKPOINTS.length - 1; index += 1) {
    const [outerR, outerD] = FOCUS_BREAKPOINTS[index] ?? [10, 44];
    const [innerR, innerD] = FOCUS_BREAKPOINTS[index + 1] ?? [1.2, 14.5];
    if (rOverRs <= outerR && rOverRs >= innerR) {
      const t = (outerR - rOverRs) / (outerR - innerR);
      return outerD + (innerD - outerD) * t;
    }
  }
  return 32;
}

export function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

export function styleCanvas(canvas: HTMLCanvasElement): void {
  canvas.style.position = "absolute";
  canvas.style.top = "0";
  canvas.style.left = "0";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  canvas.style.pointerEvents = "none";
}

export function applyHostPositioning(el: HTMLElement): () => void {
  const previousPosition = el.style.position;
  if (getComputedStyle(el).position === "static") {
    el.style.position = "relative";
  }
  return () => {
    el.style.position = previousPosition;
  };
}

export function readSize(el: HTMLElement): { readonly width: number; readonly height: number } {
  return {
    width: Math.max(1, el.clientWidth),
    height: Math.max(1, el.clientHeight),
  };
}

export function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest("button, input, textarea, select, a, .survey-ui, .telemetry") !== null
  );
}

export interface FlightInputBridge {
  setExternal(steerX: number, steerY: number, boost: boolean): void;
  sync(): void;
  clear(): void;
  attach(): () => void;
}

/** 键盘与外部摇杆共用的输入聚合：键盘按下时优先，否则用摇杆值。 */
export function createFlightInputBridge(flight: FlightSystem): FlightInputBridge {
  const pressed = new Set<string>();
  let externalX = 0;
  let externalY = 0;
  let externalBoost = false;

  const sync = (): void => {
    let steerX = externalX;
    let steerY = externalY;
    let boost = externalBoost;
    if (pressed.has("KeyA") || pressed.has("ArrowLeft")) steerX = -1;
    if (pressed.has("KeyD") || pressed.has("ArrowRight")) steerX = 1;
    if (pressed.has("KeyS") || pressed.has("ArrowDown")) steerY = -1;
    if (pressed.has("KeyW") || pressed.has("ArrowUp")) boost = true;
    flight.setInput(steerX, steerY, boost);
  };

  const attach = (): (() => void) => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (!flight.isActive()) return;
      const relevant =
        event.code === "KeyW" ||
        event.code === "KeyA" ||
        event.code === "KeyS" ||
        event.code === "KeyD" ||
        event.code.startsWith("Arrow");
      if (!relevant) return;
      pressed.add(event.code);
      if (event.code.startsWith("Arrow")) event.preventDefault();
      sync();
    };
    const onKeyUp = (event: KeyboardEvent): void => {
      if (!pressed.delete(event.code)) return;
      sync();
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
      pressed.clear();
    };
  };

  return {
    setExternal: (steerX, steerY, boost) => {
      externalX = clamp(steerX, -1, 1);
      externalY = clamp(steerY, -1, 1);
      externalBoost = boost;
      sync();
    },
    sync,
    clear: () => {
      pressed.clear();
      externalX = 0;
      externalY = 0;
      externalBoost = false;
      sync();
    },
    attach,
  };
}

export function makeController(
  unmount: () => void,
  handlers: {
    setEnvironment: (env: SceneEnvironment) => void;
    setDiveFocus: (rOverRs: number | null) => void;
    playSlingshotPass: (side: "east" | "west", onDone?: () => void) => void;
    startFlight: (leg: FlightLeg, onComplete: () => void) => void;
    stopFlight: () => void;
    setFlightInput: (steerX: number, steerY: number, boost: boolean) => void;
    setFlightAutopilot: (enabled: boolean) => void;
    startSurfaceSurvey: (planetId: string, callbacks: SurfaceCallbacks) => void;
    stopSurfaceSurvey: () => void;
    walkSurfaceToStation: (stationId: SurfaceStationId) => void;
    setStationSampled?: (stationId: SurfaceStationId, sampled: boolean) => void;
    setSurfaceInput: (forward: number, strafe: number) => void;
    setQuality: (tier: QualityTier, manual?: boolean) => void;
    setReducedMotion: (reduced: boolean) => void;
  },
): SceneController {
  const controller = (() => unmount()) as SceneController;
  controller.setEnvironment = handlers.setEnvironment;
  controller.setDiveFocus = handlers.setDiveFocus;
  controller.playSlingshotPass = handlers.playSlingshotPass;
  controller.startFlight = handlers.startFlight;
  controller.stopFlight = handlers.stopFlight;
  controller.setFlightInput = handlers.setFlightInput;
  controller.setFlightAutopilot = handlers.setFlightAutopilot;
  controller.startSurfaceSurvey = handlers.startSurfaceSurvey;
  controller.stopSurfaceSurvey = handlers.stopSurfaceSurvey;
  controller.walkSurfaceToStation = handlers.walkSurfaceToStation;
  if (handlers.setStationSampled !== undefined) {
    controller.setStationSampled = handlers.setStationSampled;
  }
  controller.setSurfaceInput = handlers.setSurfaceInput;
  controller.setQuality = handlers.setQuality;
  controller.setReducedMotion = handlers.setReducedMotion;
  controller.unmount = unmount;
  return controller;
}
