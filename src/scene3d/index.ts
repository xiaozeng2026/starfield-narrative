import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { createCinemaOpticsPass, type CinemaOpticsController } from "./cinemaPass";
import { createCockpit } from "./cockpit";
import {
  createAmbientDriftLayer,
  createBlackHoleLayer,
  createCandidateLayer,
  createCometLayer,
  createPlanetLayer,
  createSpaceMeteorLayer,
  createTargetAnchors,
  type EnvironmentLayer,
  type SceneEnvironment,
} from "./environments";
import { createNebulaLayer, NEBULA_DEEP_CSS, NEBULA_LIFT_CSS, NEBULA_SILVER_CSS } from "./nebula";
import {
  createFlightSystem,
  type FlightLeg,
  type FlightObstacle,
  type FlightSnapshot,
  type FlightSystem,
  type FlightTelemetry,
} from "./flight";
import {
  BACKGROUND_HEX,
  createStarRecords,
  createStarfieldLayer,
  getCapPixelRatio,
  prefersReducedMotion,
  type StarRecord,
} from "./starfield";
import {
  capPixelRatioForTier,
  QUALITY_PRESETS,
  stepDownQuality,
  type QualityTier,
} from "./quality";
import {
  createSurfaceScene,
  createSurfaceWalker,
  SURFACE_STATIONS,
  type SurfaceStationId,
  type SurfaceScene,
} from "./surface";

export type { SceneEnvironment };
export type { FlightLeg, FlightTelemetry };
export type { SurfaceStationId };
export type { QualityTier };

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
  startSurfaceSurvey(planetId: string, callbacks: SurfaceCallbacks): void;
  stopSurfaceSurvey(): void;
  walkSurfaceToStation(stationId: SurfaceStationId): void;
  /** 移动端摇杆：forward 正为向前，strafe 正为向右。 */
  setSurfaceInput(forward: number, strafe: number): void;
  setQuality(tier: QualityTier, manual?: boolean): void;
  setReducedMotion(reduced: boolean): void;
  unmount(): void;
}

const SLING_DURATION_MS = 2400;
const LOOK_YAW_LIMIT_RAD = (18 * Math.PI) / 180;
const LOOK_PITCH_LIMIT_RAD = (10 * Math.PI) / 180;
const LOOK_EASE = 0.12;

/** 档位 → 相机视距（世界单位）。适配卡冈图雅级吸积盘尺度，数值是构图选择，不是物理距离。 */
const FOCUS_BREAKPOINTS: readonly (readonly [number, number])[] = [
  [10, 44],
  [2.5, 27],
  [1.5, 20],
  [1.2, 14.5],
];

function focusDistance(rOverRs: number | null): number {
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

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

function styleCanvas(canvas: HTMLCanvasElement): void {
  canvas.style.position = "absolute";
  canvas.style.top = "0";
  canvas.style.left = "0";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  canvas.style.pointerEvents = "none";
}

function applyHostPositioning(el: HTMLElement): () => void {
  const previousPosition = el.style.position;
  if (getComputedStyle(el).position === "static") {
    el.style.position = "relative";
  }
  return () => {
    el.style.position = previousPosition;
  };
}

function readSize(el: HTMLElement): { readonly width: number; readonly height: number } {
  return {
    width: Math.max(1, el.clientWidth),
    height: Math.max(1, el.clientHeight),
  };
}

interface WebGL2Probe {
  readonly canvas: HTMLCanvasElement;
  readonly context: WebGL2RenderingContext;
}

function probeWebGL2(): WebGL2Probe | null {
  const canvas = document.createElement("canvas");
  try {
    const context = canvas.getContext("webgl2", { alpha: false, antialias: true });
    if (context === null || context.isContextLost()) return null;
    return { canvas, context };
  } catch {
    return null;
  }
}

function isInteractiveTarget(target: EventTarget | null): boolean {
  return (
    target instanceof Element &&
    target.closest("button, input, textarea, select, a, .survey-ui, .telemetry") !== null
  );
}

interface FlightInputBridge {
  setExternal(steerX: number, steerY: number, boost: boolean): void;
  sync(): void;
  clear(): void;
  attach(): () => void;
}

/** 键盘与外部摇杆共用的输入聚合：键盘按下时优先，否则用摇杆值。 */
function createFlightInputBridge(flight: FlightSystem): FlightInputBridge {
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

function makeController(
  unmount: () => void,
  handlers: {
    setEnvironment: (env: SceneEnvironment) => void;
    setDiveFocus: (rOverRs: number | null) => void;
    playSlingshotPass: (side: "east" | "west", onDone?: () => void) => void;
    startFlight: (leg: FlightLeg, onComplete: () => void) => void;
    stopFlight: () => void;
    setFlightInput: (steerX: number, steerY: number, boost: boolean) => void;
    startSurfaceSurvey: (planetId: string, callbacks: SurfaceCallbacks) => void;
    stopSurfaceSurvey: () => void;
    walkSurfaceToStation: (stationId: SurfaceStationId) => void;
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
  controller.startSurfaceSurvey = handlers.startSurfaceSurvey;
  controller.stopSurfaceSurvey = handlers.stopSurfaceSurvey;
  controller.walkSurfaceToStation = handlers.walkSurfaceToStation;
  controller.setSurfaceInput = handlers.setSurfaceInput;
  controller.setQuality = handlers.setQuality;
  controller.setReducedMotion = handlers.setReducedMotion;
  controller.unmount = unmount;
  return controller;
}

function mountWebGL(
  el: HTMLElement,
  probe: WebGL2Probe,
  callbacks: SceneCallbacks,
  onContextLost?: () => void,
): SceneController | null {
  let renderer: THREE.WebGLRenderer;
  try {
    renderer = new THREE.WebGLRenderer({
      canvas: probe.canvas,
      context: probe.context,
      antialias: true,
      alpha: false,
    });
  } catch {
    return null;
  }

  // 电影级 ACES 色调映射 + 真实太空自阴影（机鼻管路/探杆/喷口在防热瓦上投下硬朗阴影）
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.15;
  renderer.shadowMap.enabled = true;
  // 当前 three 已移除 PCFSoftShadowMap 常量；PCFShadowMap 是仍受支持的软阴影实现，避免运行期告警。
  renderer.shadowMap.type = THREE.PCFShadowMap;
  const canvas = renderer.domElement;
  styleCanvas(canvas);
  el.appendChild(canvas);
  // 手机锁屏 / GPU 回收会丢失 WebGL 上下文；阻止默认行为后交给上层热切换到 2D。
  const handleContextLost = (event: Event): void => {
    event.preventDefault();
    onContextLost?.();
  };
  canvas.addEventListener("webglcontextlost", handleContextLost);
  const glassOverlay = createCanopyOverlay(false);
  el.appendChild(glassOverlay);
  const restoreHostPositioning = applyHostPositioning(el);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BACKGROUND_HEX);

  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 400);
  const rig = new THREE.Group();
  rig.add(camera);
  scene.add(rig);

  const cockpit = createCockpit();
  rig.add(cockpit.group);

  const starfield = createStarfieldLayer();
  scene.add(starfield.points);

  const nebula = createNebulaLayer();
  scene.add(nebula.group);

  const comet = createCometLayer();
  scene.add(comet.group);

  const spaceMeteors = createSpaceMeteorLayer();
  scene.add(spaceMeteors.group);

  const ambientDrift = createAmbientDriftLayer();
  scene.add(ambientDrift.points);

  const anchors: EnvironmentLayer = createTargetAnchors();
  const planet: EnvironmentLayer = createPlanetLayer();
  const blackHole: EnvironmentLayer = createBlackHoleLayer();
  const candidate: EnvironmentLayer = createCandidateLayer();

  anchors.group.visible = true;
  planet.group.visible = false;
  blackHole.group.visible = false;
  candidate.group.visible = false;
  planet.group.position.set(0, 0.6, -36);
  blackHole.group.position.set(0, 0, -45);
  candidate.group.position.set(13, -2, -32);

  scene.add(anchors.group, planet.group, blackHole.group, candidate.group);

  const flight = createFlightSystem({
    onFuelBurn: (deltaKms) => callbacks.onThrustFuelBurn?.(deltaKms),
    onCollision: () => callbacks.onAsteroidCollision?.(),
    onHud: (telemetry) => callbacks.onFlightHudUpdate?.(telemetry),
  });
  const flightInput = createFlightInputBridge(flight);
  const detachFlightKeys = flightInput.attach();

  const flightGroup = new THREE.Group();
  scene.add(flightGroup);

  const surfaceScene: SurfaceScene = createSurfaceScene();
  surfaceScene.group.visible = false;
  scene.add(surfaceScene.group);
  const surfaceWalker = surfaceScene.walker;
  const visor = createVisorOverlay();
  el.appendChild(visor.el);

  let surfaceActive = false;
  let surfaceCallbacks: SurfaceCallbacks = {};
  let surfaceNearId: SurfaceStationId | null = null;
  let surfaceExternalForward = 0;
  let surfaceExternalStrafe = 0;
  const surfacePressed = new Set<string>();
  let savedCameraFov = camera.fov;
  let savedCameraPos = { x: 0, y: 0, z: 0 };
  let savedCameraRot = { x: 0, y: 0, z: 0 };

  const surfaceInput = (): { forward: number; strafe: number } => {
    let forward = surfaceExternalForward;
    let strafe = surfaceExternalStrafe;
    if (surfacePressed.has("KeyW") || surfacePressed.has("ArrowUp")) forward = 1;
    if (surfacePressed.has("KeyS") || surfacePressed.has("ArrowDown")) forward = -1;
    if (surfacePressed.has("KeyD") || surfacePressed.has("ArrowRight")) strafe = 1;
    if (surfacePressed.has("KeyA") || surfacePressed.has("ArrowLeft")) strafe = -1;
    return { forward, strafe };
  };

  const startSurfaceSurvey = (_planetId: string, nextCallbacks: SurfaceCallbacks): void => {
    if (surfaceActive) stopSurfaceSurvey();
    surfaceActive = true;
    surfaceCallbacks = nextCallbacks;
    surfaceNearId = null;
    surfacePressed.clear();
    surfaceExternalForward = 0;
    surfaceExternalStrafe = 0;
    surfaceScene.walker.reset();

    savedCameraFov = camera.fov;
    savedCameraPos = { x: camera.position.x, y: camera.position.y, z: camera.position.z };
    savedCameraRot = { x: camera.rotation.x, y: camera.rotation.y, z: camera.rotation.z };
    scene.add(camera);
    camera.fov = 68;
    camera.updateProjectionMatrix();

    cockpit.group.visible = false;
    starfield.points.visible = false;
    nebula.group.visible = false;
    comet.group.visible = false;
    spaceMeteors.group.visible = false;
    ambientDrift.points.visible = false;
    flightGroup.visible = false;
    anchors.group.visible = false;
    planet.group.visible = false;
    blackHole.group.visible = false;
    candidate.group.visible = false;
    glassOverlay.style.display = "none";
    visor.el.style.display = "block";
    surfaceScene.group.visible = true;
    surfaceScene.updateCamera(camera);
    visor.update(false, surfaceScene.walker.yawRad(), surfaceScene.walker.pitchRad());
  };

  const stopSurfaceSurvey = (): void => {
    if (!surfaceActive) return;
    surfaceActive = false;
    surfaceCallbacks = {};
    surfaceNearId = null;
    surfacePressed.clear();
    surfaceExternalForward = 0;
    surfaceExternalStrafe = 0;
    surfaceScene.group.visible = false;
    visor.el.style.display = "none";
    glassOverlay.style.display = "";
    nebula.group.visible = true;
    const activeQuality = QUALITY_PRESETS[qualityTier];
    spaceMeteors.group.visible = activeQuality.spaceMeteorsEnabled;
    ambientDrift.points.visible = activeQuality.ambientDustVisible;
    rig.add(camera);
    camera.position.set(savedCameraPos.x, savedCameraPos.y, savedCameraPos.z);
    camera.rotation.set(savedCameraRot.x, savedCameraRot.y, savedCameraRot.z);
    camera.fov = savedCameraFov;
    camera.updateProjectionMatrix();
    cockpit.group.visible = true;
    starfield.points.visible = true;
    flightGroup.visible = true;
    applyEnvironment(environment);
  };

  const updateSurface = (deltaSeconds: number): void => {
    const input = surfaceInput();
    surfaceScene.walker.setInput(input.forward, input.strafe);
    surfaceScene.walker.update(deltaSeconds);
    surfaceScene.updateMeteors(deltaSeconds);
    surfaceScene.updateCamera(camera);
    visor.update(
      surfaceScene.walker.moving(),
      surfaceScene.walker.yawRad(),
      surfaceScene.walker.pitchRad(),
    );
    const near = surfaceScene.walker.nearestStation();
    const nearId = near === null ? null : near.id;
    if (nearId !== surfaceNearId) {
      surfaceNearId = nearId;
      surfaceCallbacks.onNearStation?.(nearId);
    }
  };

  const onSurfaceKeyDown = (event: KeyboardEvent): void => {
    if (!surfaceActive || isInteractiveTarget(event.target)) return;
    const code = event.code;
    if (
      code === "KeyW" ||
      code === "KeyA" ||
      code === "KeyS" ||
      code === "KeyD" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight"
    ) {
      surfacePressed.add(code);
      event.preventDefault();
      return;
    }
    if (code === "KeyE") {
      const near = surfaceScene.walker.nearestStation();
      if (near !== null) {
        event.preventDefault();
        surfaceCallbacks.onDeployRequested?.(near.id);
      }
    }
  };
  const onSurfaceKeyUp = (event: KeyboardEvent): void => {
    surfacePressed.delete(event.code);
  };
  window.addEventListener("keydown", onSurfaceKeyDown);
  window.addEventListener("keyup", onSurfaceKeyUp);

  const ROCK_VERTEX_SHADER = `
    varying vec3 vWorldNormal;
    varying vec3 vWorldPos;
    varying vec3 vLocalPos;
    varying vec3 vViewDir;
    void main() {
      vLocalPos = position;
      vec4 worldPos = modelMatrix * vec4(position, 1.0);
      vWorldPos = worldPos.xyz;
      vWorldNormal = normalize(mat3(modelMatrix) * normal);
      vViewDir = normalize(cameraPosition - worldPos.xyz);
      gl_Position = projectionMatrix * viewMatrix * worldPos;
    }
  `;
  /**
   * 写实小行星风化层着色器（参考 Bennu/Ryugu 实拍与《苍穹浩瀚》）：
   * - 彻底移除“塑料感青蓝菲涅尔高光边”；
   * - 逐像素 3D 岩裂与微陨石坑凹凸扰动（dFdx/dFdy 法线微浮雕）；
   * - 极哑光太空岩石 Lommel-Seeliger 漫反射 + 真空锐利深黑暗面阴影。
   */
  const ROCK_FRAGMENT_SHADER = `
    varying vec3 vWorldNormal;
    varying vec3 vWorldPos;
    varying vec3 vLocalPos;
    varying vec3 vViewDir;

    float hash31(vec3 p) {
      p = fract(p * vec3(0.1031, 0.1030, 0.0973));
      p += dot(p, p.yxz + 33.33);
      return fract((p.x + p.y) * p.z);
    }

    float vnoise(vec3 p) {
      vec3 i = floor(p);
      vec3 f = fract(p);
      f = f * f * (3.0 - 2.0 * f);
      return mix(
        mix(
          mix(hash31(i + vec3(0.0, 0.0, 0.0)), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
          mix(hash31(i + vec3(0.0, 1.0, 0.0)), hash31(i + vec3(1.0, 1.0, 0.0)), f.x),
          f.y
        ),
        mix(
          mix(hash31(i + vec3(0.0, 0.0, 1.0)), hash31(i + vec3(1.0, 0.0, 1.0)), f.x),
          mix(hash31(i + vec3(0.0, 1.0, 1.0)), hash31(i + vec3(1.0, 1.0, 1.0)), f.x),
          f.y
        ),
        f.z
      );
    }

    float rockHeight(vec3 p) {
      // 尖锐岩石断层脊 + 细碎风化砂砾坑洼
      float ridge = 1.0 - abs(vnoise(p * 4.2) * 2.0 - 1.0);
      float grit = vnoise(p * 11.5 + vec3(4.1, 8.3, 2.7));
      float pores = vnoise(p * 26.0 + vec3(13.4, 5.2, 19.8));
      // 模拟微撞击坑凹陷
      float pit = smoothstep(0.18, 0.34, pores);
      return ridge * 0.48 + grit * 0.32 + pit * 0.20;
    }

    void main() {
      vec3 baseN = normalize(vWorldNormal);
      vec3 v = normalize(vViewDir);
      vec3 l = normalize(vec3(-0.55, 0.48, 0.68));

      float h = rockHeight(vLocalPos);
      // 屏幕空间导数微凹凸法线，做出锐利粗糙的岩石碎面与坑壁阴影
      vec3 dPosX = dFdx(vWorldPos);
      vec3 dPosY = dFdy(vWorldPos);
      float dHx = dFdx(h);
      float dHy = dFdy(h);
      vec3 grad = cross(dPosY, baseN) * dHx + cross(baseN, dPosX) * dHy;
      vec3 n = normalize(baseN - grad * 1.45);

      float ndl = max(dot(n, l), 0.0);
      float ndv = max(dot(n, v), 0.0);
      // 真空哑光岩石光照（类月壤 Lommel-Seeliger 粗糙散射，零塑料高光）
      float matteDiffuse = ndl / (ndl + ndv * 0.45 + 0.22);
      float macroShadow = smoothstep(-0.12, 0.18, dot(baseN, l));
      float lit = matteDiffuse * (0.15 + 0.85 * macroShadow);

      // 碳质玄武岩 + 尘灰硅酸盐矿物色阶（深灰黑缝隙 → 暖岩灰 → 尘白高点）
      float strata = vnoise(vLocalPos * 2.8 + vec3(2.1, -1.4, 5.3));
      vec3 darkBasalt = vec3(0.085, 0.082, 0.080);
      vec3 dustyRock = vec3(0.275, 0.258, 0.242);
      vec3 silicateHighlight = vec3(0.420, 0.395, 0.365);
      vec3 albedo = mix(darkBasalt, dustyRock, smoothstep(0.22, 0.72, h));
      albedo = mix(albedo, silicateHighlight, smoothstep(0.62, 0.92, strata) * 0.45);

      // 岩缝环境光遮蔽（凹处更暗）
      float ao = smoothstep(0.16, 0.72, h);
      vec3 ambient = albedo * 0.065 * ao;
      vec3 sunlit = albedo * lit * 1.65 * (0.45 + 0.55 * ao);

      // 仅保留极微弱的星光背缘轮廓，防止纯黑剪影完全融进背景（绝非塑料发光边）
      float faintBacklight = pow(1.0 - ndv, 4.2) * 0.045;
      vec3 color = ambient + sunlit + vec3(0.32, 0.36, 0.42) * faintBacklight;
      gl_FragColor = vec4(color, 1.0);
    }
  `;

  function createRockGeometry(seed: number): THREE.IcosahedronGeometry {
    // 1280 面高细节多面体 + 非对称砾石比例 + 3D 实体撞击坑雕琢，彻底告别低面数塑料球
    const geometry = new THREE.IcosahedronGeometry(1, 3);
    const attribute = geometry.getAttribute("position");
    if (attribute !== undefined) {
      const array = attribute.array;
      const sx = 0.84 + Math.abs(Math.sin(seed * 1.7)) * 0.42;
      const sy = 0.68 + Math.abs(Math.cos(seed * 2.3)) * 0.34;
      const sz = 0.82 + Math.abs(Math.sin(seed * 3.1 + 1.1)) * 0.38;

      // 预设 5 个 3D 撞击坑中心方向与半径
      const craters: { dx: number; dy: number; dz: number; rad: number; depth: number }[] = [];
      for (let c = 0; c < 5; c += 1) {
        const a = seed * 3.7 + c * 2.399;
        const b = Math.sin(seed * 1.9 + c * 1.7) * 0.82;
        const rc = Math.sqrt(Math.max(0.01, 1 - b * b));
        craters.push({
          dx: rc * Math.cos(a),
          dy: b,
          dz: rc * Math.sin(a),
          rad: 0.24 + ((c * 17) % 10) * 0.028,
          depth: 0.11 + ((c * 13) % 7) * 0.015,
        });
      }

      for (let index = 0; index < array.length; index += 3) {
        const vx = array[index] ?? 0;
        const vy = array[index + 1] ?? 0;
        const vz = array[index + 2] ?? 0;
        const len = Math.hypot(vx, vy, vz) || 1;
        const nx = vx / len;
        const ny = vy / len;
        const nz = vz / len;

        // 粗犷棱角断层起伏（模拟真实小行星破碎岩块）
        const f1 = Math.sin(nx * 3.1 + seed) * Math.cos(ny * 2.7 - seed * 0.6) * Math.sin(nz * 2.9 + seed * 0.4);
        const f2 = 1 - Math.abs(Math.sin(nx * 6.4 + ny * 5.2 + seed * 1.3));
        const f3 = Math.sin(nx * 11.2 - nz * 9.8 + seed * 2.1) * Math.cos(ny * 10.5 + seed);
        let radius = 0.88 + f1 * 0.16 + f2 * 0.10 + f3 * 0.035;

        // 雕刻真实凹陷撞击坑 + 环形隆起坑缘
        for (const crater of craters) {
          const dist = Math.hypot(nx - crater.dx, ny - crater.dy, nz - crater.dz);
          if (dist < crater.rad * 1.45) {
            const q = dist / crater.rad;
            if (q < 1) {
              radius -= crater.depth * (1 - q * q);
            } else {
              const rim = 1 - (q - 1) / 0.45;
              radius += crater.depth * 0.24 * rim * rim;
            }
          }
        }

        array[index] = nx * radius * sx;
        array[index + 1] = ny * radius * sy;
        array[index + 2] = nz * radius * sz;
      }
      attribute.needsUpdate = true;
      geometry.computeVertexNormals();
    }
    return geometry;
  }

  const rockGeometries = [0, 1, 2, 3].map((seed) => createRockGeometry(seed * 7.3 + 1.7));
  const rockMaterial = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: ROCK_VERTEX_SHADER,
    fragmentShader: ROCK_FRAGMENT_SHADER,
  });

  const DUST_COUNT = 220;
  const dustPositions = new Float32Array(DUST_COUNT * 6);
  const dustSeeds: { readonly x: number; readonly y: number; readonly z: number }[] = [];
  for (let index = 0; index < DUST_COUNT; index += 1) {
    const fx = Math.sin(index * 12.9898) * 43758.5453;
    const fy = Math.sin(index * 39.3467) * 24634.6345;
    const fz = Math.sin(index * 73.1569) * 56445.2345;
    dustSeeds.push({
      x: ((fx - Math.floor(fx)) * 2 - 1) * 12,
      y: ((fy - Math.floor(fy)) * 2 - 1) * 8,
      z: (fz - Math.floor(fz)) * 60 + 4,
    });
  }
  const dustGeometry = new THREE.BufferGeometry();
  const dustAttribute = new THREE.BufferAttribute(dustPositions, 3);
  dustGeometry.setAttribute("position", dustAttribute);
  const dustMaterial = new THREE.LineBasicMaterial({
    color: 0xbfe4ec,
    transparent: true,
    opacity: 0.16,
  });
  const dust = new THREE.LineSegments(dustGeometry, dustMaterial);
  dust.visible = false;
  flightGroup.add(dust);

  const radar = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  radar.setAttribute("aria-hidden", "true");
  radar.style.position = "absolute";
  radar.style.inset = "0";
  radar.style.width = "100%";
  radar.style.height = "100%";
  radar.style.pointerEvents = "none";
  radar.style.display = "none";
  el.appendChild(radar);

  const waypointArrow = document.createElementNS("http://www.w3.org/2000/svg", "path");
  waypointArrow.setAttribute("d", "M -7 8 L 0 0 L 7 8");
  waypointArrow.setAttribute("fill", "none");
  waypointArrow.setAttribute("stroke", "#8fa0ae");
  waypointArrow.setAttribute("stroke-width", "1");
  const waypointText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  waypointText.setAttribute("fill", "#7d8894");
  waypointText.setAttribute("font-size", "11");
  waypointText.setAttribute("text-anchor", "middle");
  waypointText.setAttribute("letter-spacing", "0.08em");
  radar.append(waypointArrow, waypointText);

  interface ObstacleVisual {
    readonly mesh: THREE.Mesh;
    readonly spin: number;
    readonly group: SVGGElement;
    readonly box: SVGPathElement;
    readonly label: SVGTextElement;
  }
  const obstacleVisuals = new Map<number, ObstacleVisual>();

  const hideObstacleVisuals = (): void => {
    for (const visual of obstacleVisuals.values()) {
      visual.mesh.visible = false;
      visual.group.style.display = "none";
    }
    dust.visible = false;
    radar.style.display = "none";
  };

  const clearObstacleVisuals = (): void => {
    for (const visual of obstacleVisuals.values()) {
      flightGroup.remove(visual.mesh);
      radar.removeChild(visual.group);
    }
    obstacleVisuals.clear();
  };

  const buildObstacleVisuals = (obstacles: readonly FlightObstacle[]): void => {
    clearObstacleVisuals();
    for (const obstacle of obstacles) {
      const geometry = rockGeometries[obstacle.id % rockGeometries.length] ?? rockGeometries[0];
      const mesh = new THREE.Mesh(geometry, rockMaterial);
      mesh.scale.set(obstacle.radiusM, obstacle.radiusM, obstacle.radiusM);
      mesh.visible = false;
      flightGroup.add(mesh);

      const group = document.createElementNS("http://www.w3.org/2000/svg", "g");
      group.style.display = "none";
      const box = document.createElementNS("http://www.w3.org/2000/svg", "path");
      box.setAttribute("fill", "none");
      box.setAttribute("stroke", "#8fa0ae");
      box.setAttribute("stroke-width", "1");
      box.setAttribute("opacity", "0.35");
      const label = document.createElementNS("http://www.w3.org/2000/svg", "text");
      label.setAttribute("fill", "#7d8894");
      label.setAttribute("font-size", "10");
      group.append(box, label);
      radar.append(group);

      obstacleVisuals.set(obstacle.id, {
        mesh,
        spin: 0.12 + (obstacle.id % 5) * 0.035,
        group,
        box,
        label,
      });
    }
  };

  const projectToScreen = (
    x: number,
    y: number,
    z: number,
    width: number,
    height: number,
  ): { readonly x: number; readonly y: number; readonly scale: number } => {
    const depth = -z;
    const fov = (58 * Math.PI) / 180;
    const focal = 1 / Math.tan(fov / 2);
    const aspect = width / height;
    const nx = (x / depth) * (focal / aspect);
    const ny = (y / depth) * focal;
    return {
      x: (nx * 0.5 + 0.5) * width,
      y: (1 - (ny * 0.5 + 0.5)) * height,
      scale: (focal / depth) * (height / 2),
    };
  };

  const updateFlightVisuals = (
    snapshot: FlightSnapshot,
    deltaSeconds: number,
  ): void => {
    if (!snapshot.active) {
      hideObstacleVisuals();
      return;
    }
    const { width, height } = readSize(el);
    radar.style.display = "block";
    radar.setAttribute("viewBox", `0 0 ${width} ${height}`);
    // 放置在顶栏下方正中安全区，避免撞到右上角 1/2/3 切换器或与左上角遥测重复
    const waypointY = Math.max(82, Math.round(height * 0.13));
    waypointArrow.setAttribute("transform", `translate(${width / 2}, ${waypointY})`);
    waypointText.setAttribute("x", String(width / 2));
    waypointText.setAttribute("y", String(waypointY + 24));
    waypointText.textContent = `${Math.round(snapshot.remainingM)} m`;

    for (const obstacle of snapshot.obstacles) {
      const visual = obstacleVisuals.get(obstacle.id);
      if (visual === undefined) continue;
      const deltaZ = obstacle.distanceM - snapshot.traveledM;
      const visible = deltaZ > 2 && deltaZ < 420;
      const x = obstacle.xM - snapshot.lateralM;
      const y = obstacle.yM - snapshot.verticalM;
      visual.mesh.visible = visible;
      visual.mesh.position.set(x, y, -deltaZ);
      visual.mesh.rotation.y += visual.spin * deltaSeconds;
      visual.mesh.rotation.x += visual.spin * 0.6 * deltaSeconds;

      if (!visible) {
        visual.group.style.display = "none";
        continue;
      }
      const projection = projectToScreen(x, y, -deltaZ, width, height);
      if (
        projection.x < 26 ||
        projection.x > width - 26 ||
        projection.y < 26 ||
        projection.y > height - 26
      ) {
        visual.group.style.display = "none";
        continue;
      }
      const size = Math.min(64, Math.max(16, obstacle.radiusM * projection.scale * 2.6));
      const left = projection.x - size / 2;
      const top = projection.y - size / 2;
      const breakSize = size * 0.26;
      visual.box.setAttribute(
        "d",
        `M ${left + breakSize} ${top} H ${left + size} V ${top + size - breakSize}` +
          ` M ${left + size} ${top + size} H ${left + breakSize}` +
          ` M ${left} ${top + size - breakSize} V ${top + breakSize}` +
          ` M ${left} ${top} H ${left + breakSize}`,
      );
      const danger = deltaZ < 130;
      visual.box.setAttribute("stroke", danger ? "#d9eef5" : "#8fa0ae");
      visual.box.setAttribute("stroke-width", danger ? "1.8" : "1");
      visual.box.setAttribute("opacity", danger ? "0.95" : String(Math.max(0.2, 1 - deltaZ / 460)));
      visual.label.setAttribute("x", String(left + size + 6));
      visual.label.setAttribute("y", String(top + 9));
      visual.label.setAttribute("fill", danger ? "#d9eef5" : "#7d8894");
      visual.label.textContent = `${Math.round(deltaZ)} m`;
      visual.group.style.display = "block";
    }

    dust.visible = true;
    const streak = reducedMotion ? 0.35 : Math.max(0.8, snapshot.speedMps * 0.04);
    for (let index = 0; index < DUST_COUNT; index += 1) {
      const seed = dustSeeds[index];
      if (seed === undefined) continue;
      const wrapped = ((seed.z + snapshot.traveledM * 0.6) % 60 + 60) % 60;
      const z = -4 - wrapped;
      const offset = index * 6;
      dustPositions[offset] = seed.x;
      dustPositions[offset + 1] = seed.y;
      dustPositions[offset + 2] = z;
      dustPositions[offset + 3] = seed.x;
      dustPositions[offset + 4] = seed.y;
      dustPositions[offset + 5] = z + streak;
    }
    dustAttribute.needsUpdate = true;
  };

  let lastCollisionSerial = 0;
  let collisionAtMs = -Infinity;
  const updateCollisionFeedback = (snapshot: FlightSnapshot, now: number): void => {
    if (snapshot.collisionSerial !== lastCollisionSerial) {
      lastCollisionSerial = snapshot.collisionSerial;
      collisionAtMs = now;
    }
    const decay = Math.max(0, 1 - (now - collisionAtMs) / 280);
    if (reducedMotion) {
      cockpit.setShake(0);
      cockpit.setAlert(decay);
    } else {
      cockpit.setShake(decay);
      cockpit.setAlert(0);
    }
  };

  let composer: EffectComposer | null = null;
  let bloomPass: UnrealBloomPass | null = null;
  let cinemaOptics: CinemaOpticsController | null = null;
  try {
    composer = new EffectComposer(renderer);
    composer.setPixelRatio(getCapPixelRatio());
    composer.addPass(new RenderPass(scene, camera));
    bloomPass = new UnrealBloomPass(
      new THREE.Vector2(1, 1),
      0.24,
      0.38,
      0.62,
    );
    composer.addPass(bloomPass);
    composer.addPass(new OutputPass());
    cinemaOptics = createCinemaOpticsPass();
    composer.addPass(cinemaOptics.pass);
  } catch {
    composer = null;
    bloomPass = null;
    cinemaOptics = null;
  }

  let environment: SceneEnvironment = "starfield";
  let qualityTier: QualityTier = "high";
  let bloomEnabled = composer !== null;
  let lowFpsWindows = 0;
  let watchdogLowWindows = 0;
  let autoDowngradedOnce = false;
  let fpsWindowSeconds = 0;
  let fpsWindowFrames = 0;

  let diveTarget = 45;
  let diveCurrent = 45;

  let yawCurrent = 0;
  let pitchCurrent = 0;
  let yawTarget = 0;
  let pitchTarget = 0;
  let dragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;

  let userReducedMotion = false;
  const isReducedMotion = (): boolean => prefersReducedMotion() || userReducedMotion;
  const reducedMotion = prefersReducedMotion();

  let slingActive = false;
  let slingSide: "east" | "west" = "east";
  let slingStartMs = 0;
  let slingDone: (() => void) | null = null;

  const applyEnvironment = (env: SceneEnvironment): void => {
    environment = env;
    anchors.group.visible = env === "starfield";
    comet.group.visible = env === "starfield";
    planet.group.visible = env === "slingshotPlanet";
    blackHole.group.visible = env === "blackHole";
    candidate.group.visible = env === "candidatePlanet";
    if (env !== "slingshotPlanet" && slingActive) {
      slingActive = false;
      const done = slingDone;
      slingDone = null;
      done?.();
    }
  };

  const finishSlingIfNeeded = (now: number): void => {
    if (!slingActive) return;
    const t = clamp((now - slingStartMs) / SLING_DURATION_MS, 0, 1);
    const eased = t * t * (3 - 2 * t);
    const direction = slingSide === "east" ? 1 : -1;
    planet.group.position.set(
      direction * (2 + 26 * eased),
      0.6 - 1.8 * eased,
      -36 + 25 * eased,
    );
    planet.group.rotation.z = direction * 0.25 * eased;
    if (t >= 1) {
      slingActive = false;
      const done = slingDone;
      slingDone = null;
      done?.();
    }
  };

  let appliedPixelRatio = 0;
  const resize = (): void => {
    const { width, height } = readSize(el);
    const pixelRatio = capPixelRatioForTier(qualityTier);
    if (pixelRatio !== appliedPixelRatio) {
      appliedPixelRatio = pixelRatio;
      renderer.setPixelRatio(pixelRatio);
      starfield.uniforms.uPixelRatio.value = pixelRatio;
      composer?.setPixelRatio(pixelRatio);
    }
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    // 窄屏时收拢驾驶舱横向尺度，保证 A 柱仍在视野内
    cockpit.group.scale.set(clamp(camera.aspect / 1.6, 0.35, 1), 1, 1);
    renderer.setSize(width, height);
    composer?.setSize(width, height);
    bloomPass?.setSize(width, height);
  };
  const applyQualityTier = (nextTier: QualityTier): void => {
    qualityTier = nextTier;
    const preset = QUALITY_PRESETS[nextTier];
    bloomEnabled = composer !== null && preset.bloomAllowed;
    renderer.shadowMap.enabled = nextTier !== "low";
    if (!surfaceActive) {
      ambientDrift.points.visible = preset.ambientDustVisible;
      spaceMeteors.group.visible = preset.spaceMeteorsEnabled;
    }
    lowFpsWindows = 0;
    watchdogLowWindows = 0;
    resize();
  };
  resize();

  let frameId = 0;
  let lastFrameMs = performance.now();
  const startMs = performance.now();

  const animate = (now: number): void => {
    const deltaSeconds = Math.max(0, (now - lastFrameMs) / 1000);
    lastFrameMs = now;

    if (surfaceActive) {
      updateSurface(deltaSeconds);
      renderer.render(scene, camera);
      frameId = requestAnimationFrame(animate);
      return;
    }

    const motionReduced = isReducedMotion();
    starfield.uniforms.uTime.value = (now - startMs) / 1000;
    starfield.uniforms.uTwinkle.value = motionReduced ? 0 : 1;
    const elapsedSeconds = (now - startMs) / 1000;
    const activePreset = QUALITY_PRESETS[qualityTier];
    nebula.update(elapsedSeconds);
    comet.update(elapsedSeconds);
    if (!motionReduced) {
      if (activePreset.spaceMeteorsEnabled) spaceMeteors.update(deltaSeconds);
      if (activePreset.ambientDustVisible) ambientDrift.update(deltaSeconds);
    }
    cockpit.update?.(elapsedSeconds);
    planet.update?.(elapsedSeconds);
    blackHole.update?.(elapsedSeconds);
    candidate.update?.(elapsedSeconds);

    if (!motionReduced) {
      yawCurrent += (yawTarget - yawCurrent) * LOOK_EASE;
      pitchCurrent += (pitchTarget - pitchCurrent) * LOOK_EASE;
      // 极轻柔的深空失重微幅呼吸漂移，彻底消除静态贴图感
      const idleYaw = Math.sin(elapsedSeconds * 0.28) * 0.006;
      const idlePitch = Math.cos(elapsedSeconds * 0.21) * 0.004;
      rig.rotation.y = yawCurrent + idleYaw;
      rig.rotation.x = pitchCurrent + idlePitch;
    } else {
      rig.rotation.y = 0;
      rig.rotation.x = 0;
    }

    diveCurrent += (diveTarget - diveCurrent) * 0.06;
    // 抬高黑洞中心，使完整卡冈图雅光子环与上下引力透镜光弧稳稳浮在下方操作台之上
    blackHole.group.position.set(0, 3.4, -diveCurrent);

    finishSlingIfNeeded(now);

    flightInput.sync();
    const flightSnapshot = flight.update(deltaSeconds, now);
    // 航行时飞船随横向闪避轻微侧倾，加速时视角平滑拉宽增强速度感
    if (!motionReduced) {
      cockpit.setBank?.(flightSnapshot.active ? -flightSnapshot.lateralM * 0.0042 : 0);
      const targetFov = flightSnapshot.active && flightSnapshot.boostActive ? 63 : 58;
      if (Math.abs(camera.fov - targetFov) > 0.05) {
        camera.fov += (targetFov - camera.fov) * 0.1;
        camera.updateProjectionMatrix();
      }
    } else {
      cockpit.setBank?.(0);
    }
    updateFlightVisuals(flightSnapshot, deltaSeconds);
    updateCollisionFeedback(flightSnapshot, now);

    // 实时天体 → 飞船外甲光影联动 + 电影摄影机光学后处理参数更新
    const diveProximity = clamp((44 - diveCurrent) / (44 - 14.5), 0, 1);
    const collisionDecay = Math.max(0, 1 - (now - collisionAtMs) / 280);
    cockpit.setCelestialLighting?.({
      env: environment,
      proximity: diveProximity,
      slingOffsetX: clamp(planet.group.position.x / 24, -1, 1),
      boostActive: flightSnapshot.active && flightSnapshot.boostActive,
    });

    // 帧率看门狗：连续 3 秒 < 38 fps 时自动下调一档画质；黑洞场景连续 2 秒 < 45 fps 关 Bloom
    if (!document.hidden && deltaSeconds <= 0.25) {
      fpsWindowSeconds += deltaSeconds;
      fpsWindowFrames += 1;
      if (fpsWindowSeconds >= 1) {
        const fps = fpsWindowFrames / fpsWindowSeconds;
        if (environment === "blackHole" && bloomEnabled) {
          lowFpsWindows = fps < 45 ? lowFpsWindows + 1 : 0;
          if (lowFpsWindows >= 2) bloomEnabled = false;
        }
        if (!autoDowngradedOnce && qualityTier !== "low") {
          watchdogLowWindows = fps < 38 ? watchdogLowWindows + 1 : 0;
          if (watchdogLowWindows >= 3) {
            const nextTier = stepDownQuality(qualityTier);
            if (nextTier !== null) {
              autoDowngradedOnce = true;
              applyQualityTier(nextTier);
              callbacks.onAutoQualityDowngrade?.(nextTier);
            }
          }
        }
        fpsWindowSeconds = 0;
        fpsWindowFrames = 0;
      }
    }

    if (composer !== null && qualityTier !== "low") {
      if (bloomPass !== null) {
        // 黑洞与一等亮星开启轻量泛光，低帧时自动关闭 Bloom 但仍保留轻量胶片光学 Pass
        bloomPass.enabled = bloomEnabled && (environment === "blackHole" || qualityTier === "high");
        bloomPass.strength = environment === "blackHole" ? 0.28 : 0.14;
      }
      if (cinemaOptics !== null) {
        const tint: readonly [number, number, number] =
          environment === "blackHole"
            ? [1.0, 0.72, 0.40]
            : environment === "slingshotPlanet"
              ? [0.56, 0.80, 1.0]
              : environment === "candidatePlanet"
                ? [0.46, 0.78, 1.0]
                : [0.62, 0.82, 1.0];
        const gravAberration = environment === "blackHole" ? diveProximity * 0.28 : 0;
        cinemaOptics.update({
          elapsedSeconds,
          aberration: motionReduced ? 0 : Math.max(collisionDecay * 0.85, gravAberration),
          flareStrength: environment === "blackHole" ? 0.38 : 0.22,
          glassTintR: tint[0],
          glassTintG: tint[1],
          glassTintB: tint[2],
          grainEnabled: !motionReduced,
        });
      }
      composer.render();
    } else {
      renderer.render(scene, camera);
    }
    frameId = requestAnimationFrame(animate);
  };
  frameId = requestAnimationFrame(animate);

  // 切后台 / 失焦时清空所有瞬时输入，并把帧基线推到当下，避免恢复瞬间大 dt。
  const resetTransientInput = (): void => {
    flightInput.clear();
    surfacePressed.clear();
    surfaceExternalForward = 0;
    surfaceExternalStrafe = 0;
    dragging = false;
    lastFrameMs = performance.now();
  };
  const onWindowBlur = (): void => resetTransientInput();
  const onVisibilityChange = (): void => {
    if (document.hidden) resetTransientInput();
  };
  window.addEventListener("blur", onWindowBlur);
  document.addEventListener("visibilitychange", onVisibilityChange);

  const onPointerDown = (event: PointerEvent): void => {
    if (isInteractiveTarget(event.target)) return;
    if (!surfaceActive && reducedMotion) return;
    dragging = true;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (!dragging) return;
    const deltaX = event.clientX - lastPointerX;
    const deltaY = event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    if (surfaceActive) {
      surfaceWalker.look(deltaX, deltaY);
      return;
    }
    yawTarget = clamp(yawTarget + deltaX * 0.0025, -LOOK_YAW_LIMIT_RAD, LOOK_YAW_LIMIT_RAD);
    pitchTarget = clamp(
      pitchTarget - deltaY * 0.0022,
      -LOOK_PITCH_LIMIT_RAD,
      LOOK_PITCH_LIMIT_RAD,
    );
  };
  const onPointerUp = (): void => {
    dragging = false;
    if (surfaceActive) return;
    yawTarget = 0;
    pitchTarget = 0;
  };

  window.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);

  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(() => resize());
    observer.observe(el);
  } else {
    window.addEventListener("resize", resize);
  }

  let unmounted = false;
  const unmount = (): void => {
    if (unmounted) return;
    unmounted = true;
    cancelAnimationFrame(frameId);
    window.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    if (observer !== null) {
      observer.disconnect();
    } else {
      window.removeEventListener("resize", resize);
    }
    detachFlightKeys();
    window.removeEventListener("keydown", onSurfaceKeyDown);
    window.removeEventListener("keyup", onSurfaceKeyUp);
    window.removeEventListener("blur", onWindowBlur);
    document.removeEventListener("visibilitychange", onVisibilityChange);
    canvas.removeEventListener("webglcontextlost", handleContextLost);
    flight.dispose();
    surfaceScene.dispose();
    clearObstacleVisuals();
    for (const geometry of rockGeometries) geometry.dispose();
    rockMaterial.dispose();
    dustGeometry.dispose();
    dustMaterial.dispose();
    if (radar.parentNode === el) el.removeChild(radar);
    cockpit.dispose();
    starfield.dispose();
    nebula.dispose();
    comet.dispose();
    spaceMeteors.dispose();
    ambientDrift.dispose();
    anchors.dispose();
    planet.dispose();
    blackHole.dispose();
    candidate.dispose();
    bloomPass?.dispose();
    cinemaOptics?.dispose();
    composer?.dispose();
    renderer.dispose();
    if (canvas.parentNode === el) el.removeChild(canvas);
    if (glassOverlay.parentNode === el) el.removeChild(glassOverlay);
    if (visor.el.parentNode === el) el.removeChild(visor.el);
    restoreHostPositioning();
  };

  return makeController(unmount, {
    setEnvironment: applyEnvironment,
    setDiveFocus: (rOverRs) => {
      diveTarget = focusDistance(rOverRs);
    },
    playSlingshotPass: (side, onDone) => {
      applyEnvironment("slingshotPlanet");
      slingSide = side;
      slingStartMs = performance.now();
      slingActive = true;
      slingDone = onDone ?? null;
      planet.group.position.set(0, 0.6, -36);
      planet.group.rotation.z = 0;
    },
    startFlight: (leg, onComplete) => {
      flightInput.sync();
      applyEnvironment("starfield");
      flight.start(leg, () => {
        hideObstacleVisuals();
        onComplete();
      });
      const initial = flight.update(0, performance.now());
      buildObstacleVisuals(initial.obstacles);
    },
    stopFlight: () => {
      flight.stop();
      hideObstacleVisuals();
      cockpit.setShake(0);
      cockpit.setAlert(0);
    },
    setFlightInput: (steerX, steerY, boost) => {
      flightInput.setExternal(steerX, steerY, boost);
    },
    startSurfaceSurvey,
    stopSurfaceSurvey,
    walkSurfaceToStation: (stationId) => {
      const station = SURFACE_STATIONS.find((item) => item.id === stationId);
      if (station === undefined) return;
      surfaceWalker.teleportTo(station.xM, station.zM);
      surfaceScene.updateCamera(camera);
    },
    setSurfaceInput: (forward, strafe) => {
      surfaceExternalForward = forward;
      surfaceExternalStrafe = strafe;
    },
    setQuality: (tier, manual = false) => {
      // 只有玩家在设置里主动切档才永久关闭自动降档；初始应用设置不算。
      if (manual) autoDowngradedOnce = true;
      applyQualityTier(tier);
    },
    setReducedMotion: (reduced) => {
      userReducedMotion = reduced;
      if (reduced) {
        yawTarget = 0;
        pitchTarget = 0;
      }
    },
  });
}

function createCanopyOverlay(includeFrame: boolean): SVGSVGElement {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", "0 0 1000 620");
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  svg.style.position = "absolute";
  svg.style.inset = "0";
  svg.style.width = "100%";
  svg.style.height = "100%";
  svg.style.pointerEvents = "none";

  const frame = includeFrame
    ? '<g>' +
      '<path d="M0 0 H128 L166 180 L190 620 H0 Z" fill="#101419" opacity="0.96" stroke="#2b343d" stroke-width="1.2"/>' +
      '<path d="M1000 0 H872 L834 180 L810 620 H1000 Z" fill="#101419" opacity="0.96" stroke="#2b343d" stroke-width="1.2"/>' +
      '<path d="M0 0 H1000 V20 L856 30 L144 30 L0 20 Z" fill="#161b20" opacity="0.96" stroke="#2b343d" stroke-width="1"/>' +
      '<path d="M150 34 H850" stroke="#27303a" stroke-width="4" opacity="0.7"/>' +
      '<path d="M300 44 H700 M320 53 H680 M340 62 H660" stroke="#27303a" stroke-width="2" opacity="0.55"/>' +
      '<path d="M0 620 V556 L250 532 L750 532 L1000 556 V620 Z" fill="#161b20" opacity="0.98" stroke="#2b343d" stroke-width="1.2"/>' +
      '<path d="M360 620 L392 548 L608 548 L640 620 Z" fill="#101419" stroke="#2b343d" stroke-width="1"/>' +
      '<path d="M214 300 L316 330 M214 368 L326 392" stroke="#27303a" stroke-width="2" opacity="0.6"/>' +
      '<path d="M786 300 L684 330 M786 368 L674 392" stroke="#27303a" stroke-width="2" opacity="0.6"/>' +
      "</g>"
    : "";

  const glass =
    '<g fill="none" stroke="#bfe4ec">' +
    '<path d="M0 26 Q80 38 150 22 T300 18" opacity="0.10" stroke-width="2"/>' +
    '<path d="M1000 30 Q920 44 850 26 T700 22" opacity="0.09" stroke-width="2"/>' +
    '<path d="M0 594 Q70 580 150 596 T280 600" opacity="0.08" stroke-width="2"/>' +
    '<path d="M1000 588 Q930 576 850 592 T720 598" opacity="0.08" stroke-width="2"/>' +
    "</g>" +
    '<g stroke="#cfe8ee" opacity="0.07" stroke-width="1">' +
    '<path d="M118 58 L286 74"/><path d="M136 82 L248 92"/><path d="M742 66 L904 52"/>' +
    "</g>" +
    '<g stroke="#8fa0ae" opacity="0.34" stroke-width="1" fill="none">' +
    '<path d="M414 236 H462 M414 266 H454 M414 296 H446 M414 326 H446 M414 356 H454 M414 386 H462"/>' +
    '<text x="470" y="300" fill="#8fa0ae" stroke="none" font-size="9" letter-spacing="1">0</text>' +
    '<text x="470" y="240" fill="#8fa0ae" stroke="none" font-size="8" letter-spacing="1">+10</text>' +
    '<text x="470" y="390" fill="#8fa0ae" stroke="none" font-size="8" letter-spacing="1">-10</text>' +
    "</g>" +
    '<g stroke="#bfe4ec" opacity="0.38" stroke-width="1" fill="none">' +
    '<path d="M500 296 V324 M486 310 H514 M500 304 V316"/>' +
    "</g>" +
    '<text x="26" y="604" fill="#7d8894" opacity="0.5" font-size="9" letter-spacing="2">CANOPY-01 // RCS</text>' +
    '<g stroke="#8fa0ae" opacity="0.22" stroke-width="1" fill="none">' +
    '<path d="M26 26 H74 M26 26 V58 M974 26 H926 M974 26 V58"/>' +
    "</g>";

  svg.innerHTML = frame + glass;
  return svg;
}

interface VisorOverlay {
  readonly el: SVGSVGElement;
  update(moving: boolean, yawRad: number, pitchRad: number): void;
}

/**
 * 第一人称 EVA 头盔面罩前景：微倒角内框、顶部方位罗盘、边角呼吸冷凝、
 * 左下角倾角与步态提示。全部贴边，绝不遮挡中心视场。
 */
function createVisorOverlay(): VisorOverlay {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("viewBox", "0 0 1000 620");
  svg.setAttribute("preserveAspectRatio", "xMidYMid slice");
  svg.setAttribute("class", "visor-overlay");
  svg.style.position = "absolute";
  svg.style.inset = "0";
  svg.style.width = "100%";
  svg.style.height = "100%";
  svg.style.pointerEvents = "none";
  svg.style.display = "none";

  // 头盔内框：四角深色倒角，只压边不影响中央视场
  svg.innerHTML =
    '<g aria-hidden="true">' +
    '<path d="M0 0 H148 Q86 26 58 122 Q38 302 54 620 H0 Z" fill="#0a0d10" opacity="0.94"/>' +
    '<path d="M1000 0 H852 Q914 26 942 122 Q962 302 946 620 H1000 Z" fill="#0a0d10" opacity="0.94"/>' +
    '<path d="M0 0 H1000 V16 Q840 30 500 30 Q160 30 0 16 Z" fill="#0d1115" opacity="0.9"/>' +
    '<path d="M0 620 H1000 V604 Q840 590 500 590 Q160 590 0 604 Z" fill="#0d1115" opacity="0.9"/>' +
    "</g>" +
    '<g fill="none" stroke="#8fa0ae" opacity="0.42" stroke-width="1.4">' +
    '<path d="M52 128 Q74 44 150 26 H190"/>' +
    '<path d="M948 128 Q926 44 850 26 H810"/>' +
    '<path d="M52 500 Q64 576 150 596 H188"/>' +
    '<path d="M948 500 Q936 576 850 596 H812"/>' +
    "</g>" +
    '<g fill="none" stroke="#bfe4ec" opacity="0.16" stroke-width="1">' +
    '<path d="M62 140 Q82 60 154 42 H188"/>' +
    '<path d="M938 140 Q918 60 846 42 H812"/>' +
    "</g>";

  // 顶部方位罗盘：每 6° 一根刻度，左右各 90°
  const compass = document.createElementNS("http://www.w3.org/2000/svg", "g");
  compass.setAttribute("stroke", "#8fa0ae");
  compass.setAttribute("stroke-width", "1");
  compass.setAttribute("opacity", "0.6");
  for (let index = 0; index <= 30; index += 1) {
    const x = 500 + (index - 15) * 10;
    const tall = index % 5 === 0;
    const line = document.createElementNS("http://www.w3.org/2000/svg", "line");
    line.setAttribute("x1", String(x));
    line.setAttribute("x2", String(x));
    line.setAttribute("y1", tall ? "50" : "56");
    line.setAttribute("y2", "64");
    compass.append(line);
  }
  const compassBase = document.createElementNS("http://www.w3.org/2000/svg", "path");
  compassBase.setAttribute("d", "M348 64 H652");
  compassBase.setAttribute("fill", "none");
  compassBase.setAttribute("stroke", "#8fa0ae");
  compassBase.setAttribute("stroke-width", "1");
  compassBase.setAttribute("opacity", "0.42");
  compass.append(compassBase);

  const headingText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  headingText.setAttribute("x", "500");
  headingText.setAttribute("y", "44");
  headingText.setAttribute("fill", "#bfe4ec");
  headingText.setAttribute("font-size", "10");
  headingText.setAttribute("text-anchor", "middle");
  headingText.setAttribute("letter-spacing", "0.18em");

  // 中央极轻准星：只给朝向参照，不遮中心
  const reticle = document.createElementNS("http://www.w3.org/2000/svg", "g");
  reticle.setAttribute("stroke", "#bfe4ec");
  reticle.setAttribute("stroke-width", "1");
  reticle.setAttribute("fill", "none");
  reticle.setAttribute("opacity", "0.22");
  reticle.innerHTML =
    '<path d="M500 284 V296 M500 324 V336 M484 310 H496 M504 310 H516"/>';

  // 边角冷凝：极低透明度弧线，呼吸节奏由 CSS 控制
  const breath = document.createElementNS("http://www.w3.org/2000/svg", "g");
  breath.setAttribute("class", "visor-breath");
  breath.setAttribute("fill", "none");
  breath.setAttribute("stroke", "#cfe8ee");
  breath.setAttribute("stroke-width", "1.2");
  breath.innerHTML =
    '<path d="M70 520 Q120 546 196 552" opacity="0.18"/>' +
    '<path d="M930 526 Q884 550 808 556" opacity="0.14"/>' +
    '<path d="M76 552 Q128 572 186 576" opacity="0.1"/>';

  const tiltText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  tiltText.setAttribute("x", "64");
  tiltText.setAttribute("y", "586");
  tiltText.setAttribute("fill", "#8fa0ae");
  tiltText.setAttribute("font-size", "9");
  tiltText.setAttribute("letter-spacing", "0.12em");

  const statusText = document.createElementNS("http://www.w3.org/2000/svg", "text");
  statusText.setAttribute("x", "936");
  statusText.setAttribute("y", "586");
  statusText.setAttribute("fill", "#7d8894");
  statusText.setAttribute("font-size", "9");
  statusText.setAttribute("text-anchor", "end");
  statusText.setAttribute("letter-spacing", "0.12em");
  statusText.textContent = "EVA-01 · 面罩密封 正常";

  svg.append(compass, headingText, reticle, breath, tiltText, statusText);

  return {
    el: svg,
    update: (moving, yawRad, pitchRad) => {
      const heading = ((yawRad * 180) / Math.PI + 360) % 360;
      headingText.textContent = `方位 ${String(Math.round(heading)).padStart(3, "0")}°`;
      const tilt = Math.round((pitchRad * 180) / Math.PI);
      tiltText.textContent =
        `倾角 ${tilt > 0 ? "+" : ""}${tilt}° · 步态 ${moving ? "行进" : "驻立"}`;
    },
  };
}

function mountCanvas2D(
  el: HTMLElement,
  callbacks: SceneCallbacks,
): SceneController {
  const canvas = document.createElement("canvas");
  styleCanvas(canvas);
  el.appendChild(canvas);
  const restoreHostPositioning = applyHostPositioning(el);

  const svg = createCanopyOverlay(true);
  el.appendChild(svg);

  const visor = createVisorOverlay();
  el.appendChild(visor.el);
  const surfaceWalker = createSurfaceWalker();
  let surfaceActive = false;
  let surfaceCallbacks: SurfaceCallbacks = {};
  let surfaceNearId: SurfaceStationId | null = null;
  let surfaceExternalForward = 0;
  let surfaceExternalStrafe = 0;
  const surfacePressed = new Set<string>();

  // 2D 地表偶发流星：只在地表场景计时，深空环境不会触发。
  let meteor2DCooldown = 8 + Math.random() * 6;
  let meteor2DElapsed = -1;
  let meteor2DDuration = 0.7;
  let meteor2DStartX = 0;
  let meteor2DStartY = 0;
  let meteor2DEndX = 0;
  let meteor2DEndY = 0;

  const context = canvas.getContext("2d");
  const stars: readonly StarRecord[] = createStarRecords();
  const backdrop = document.createElement("canvas");

  let environment: SceneEnvironment = "starfield";
  let diveTarget = 45;
  let diveCurrent = 45;
  let slingActive = false;
  let slingSide: "east" | "west" = "east";
  let slingStartMs = 0;
  let slingDone: (() => void) | null = null;

  let yawTarget = 0;
  let yawCurrent = 0;
  let pitchTarget = 0;
  let pitchCurrent = 0;
  let dragging = false;
  let lastPointerX = 0;
  let lastPointerY = 0;
  const reducedMotion = prefersReducedMotion();

  const flight = createFlightSystem({
    onFuelBurn: (deltaKms) => callbacks.onThrustFuelBurn?.(deltaKms),
    onCollision: () => callbacks.onAsteroidCollision?.(),
    onHud: (telemetry) => callbacks.onFlightHudUpdate?.(telemetry),
  });
  const flightInput = createFlightInputBridge(flight);
  const detachFlightKeys = flightInput.attach();
  let flightSnapshot = flight.update(0, 0);
  let lastCollisionSerial = 0;
  let collisionAtMs = -Infinity;

  const drawFlight = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
    snapshot: FlightSnapshot,
  ): void => {
    if (!snapshot.active) return;
    const focal = Math.min(width, height) * 0.9;
    const shipX = width / 2;
    const shipY = height * 0.55;

    // 速度星尘：从消失点向外拉伸的极细线
    const streakBoost = reducedMotion ? 0.3 : Math.min(1.2, snapshot.speedMps / 160);
    ctx.lineWidth = 1;
    for (let index = 0; index < 18; index += 1) {
      const seed = (index * 137.51) % 360;
      const angle = (seed * Math.PI) / 180;
      const inner = Math.min(width, height) * (0.22 + ((index * 17) % 13) * 0.012);
      const length = (10 + ((index * 29) % 16)) * streakBoost;
      const alpha = 0.02 + ((index * 7) % 10) * 0.004;
      ctx.strokeStyle = `rgba(191, 228, 236, ${alpha.toFixed(3)})`;
      ctx.beginPath();
      ctx.moveTo(shipX + Math.cos(angle) * inner, shipY + Math.sin(angle) * inner);
      ctx.lineTo(
        shipX + Math.cos(angle) * (inner + length),
        shipY + Math.sin(angle) * (inner + length),
      );
      ctx.stroke();
    }

    for (const obstacle of snapshot.obstacles) {
      const deltaZ = obstacle.distanceM - snapshot.traveledM;
      if (deltaZ <= 1 || deltaZ > 420) continue;
      const scale = focal / deltaZ;
      const x = shipX + (obstacle.xM - snapshot.lateralM) * scale;
      const y = shipY - (obstacle.yM - snapshot.verticalM) * scale;
      const radius = Math.max(2, obstacle.radiusM * scale * 0.8);
      if (x < -80 || x > width + 80 || y < -80 || y > height + 80) continue;

      const spin = now * 0.0004 * ((obstacle.id % 5) + 1);
      const points: { readonly x: number; readonly y: number }[] = [];
      for (let vertex = 0; vertex < 7; vertex += 1) {
        const angle = (vertex / 7) * Math.PI * 2 + spin;
        const jitter = 0.72 + (((obstacle.id * 37 + vertex * 17) % 100) / 100) * 0.36;
        points.push({
          x: x + Math.cos(angle) * radius * jitter,
          y: y + Math.sin(angle) * radius * jitter,
        });
      }
      ctx.beginPath();
      for (const [index, point] of points.entries()) {
        if (index === 0) ctx.moveTo(point.x, point.y);
        else ctx.lineTo(point.x, point.y);
      }
      ctx.closePath();
      ctx.fillStyle = "#161b20";
      ctx.fill();
      for (let facet = 0; facet < points.length; facet += 1) {
        const current = points[facet];
        const next = points[(facet + 1) % points.length];
        if (current === undefined || next === undefined) continue;
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(current.x, current.y);
        ctx.lineTo(next.x, next.y);
        ctx.closePath();
        ctx.fillStyle = facet % 2 === 0 ? "rgba(39, 48, 58, 0.75)" : "rgba(16, 20, 25, 0.8)";
        ctx.fill();
      }
      ctx.strokeStyle = "rgba(191, 228, 236, 0.18)";
      ctx.lineWidth = 1;
      ctx.stroke();

      const danger = deltaZ < 130;
      const half = Math.min(64, Math.max(10, radius * 1.7));
      const corner = half * 0.55;
      ctx.strokeStyle = danger ? "#d9eef5" : "rgba(143, 160, 174, 0.38)";
      ctx.lineWidth = danger ? 1.8 : 1;
      ctx.beginPath();
      ctx.moveTo(x - half, y - half + corner);
      ctx.lineTo(x - half, y - half);
      ctx.lineTo(x - half + corner, y - half);
      ctx.moveTo(x + half - corner, y - half);
      ctx.lineTo(x + half, y - half);
      ctx.lineTo(x + half, y - half + corner);
      ctx.moveTo(x + half, y + half - corner);
      ctx.lineTo(x + half, y + half);
      ctx.lineTo(x + half - corner, y + half);
      ctx.moveTo(x - half + corner, y + half);
      ctx.lineTo(x - half, y + half);
      ctx.lineTo(x - half, y + half - corner);
      ctx.stroke();

      ctx.fillStyle = danger ? "#d9eef5" : "#7d8894";
      ctx.font = '10px ui-monospace, Consolas, monospace';
      ctx.textAlign = "left";
      ctx.fillText(`${Math.round(deltaZ)} m`, x + half + 5, y - half + 9);
    }

    // 航点指引与精简距离读数（置于顶栏下方安全区）
    const wpY = Math.max(82, height * 0.14);
    ctx.strokeStyle = "rgba(143, 160, 174, 0.55)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(width / 2 - 7, wpY + 8);
    ctx.lineTo(width / 2, wpY);
    ctx.lineTo(width / 2 + 7, wpY + 8);
    ctx.stroke();

    ctx.fillStyle = "#9fb3c4";
    ctx.font = '11px ui-monospace, Consolas, monospace';
    ctx.textAlign = "center";
    ctx.fillText(`${Math.round(snapshot.remainingM)} m`, width / 2, wpY + 24);

    const decay = Math.max(0, 1 - (now - collisionAtMs) / 280);
    if (reducedMotion) {
      if (decay > 0) {
        ctx.strokeStyle = "rgba(191, 228, 236, 0.55)";
        ctx.lineWidth = 2;
        ctx.strokeRect(4, 4, width - 8, height - 8);
      }
    } else if (decay > 0) {
      ctx.translate(Math.sin(now * 0.08) * 5 * decay, Math.cos(now * 0.11) * 4 * decay);
    }
  };

  const buildBackdrop = (): void => {
    const { width, height } = readSize(el);
    const pixelRatio = getCapPixelRatio();
    backdrop.width = Math.max(1, Math.round(width * 1.2 * pixelRatio));
    backdrop.height = Math.max(1, Math.round(height * 1.2 * pixelRatio));
    const ctx = backdrop.getContext("2d");
    if (ctx === null) return;
    ctx.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    ctx.clearRect(0, 0, width * 1.2, height * 1.2);
    const centerX = (width * 1.2) / 2;
    const centerY = (height * 1.2) / 2;
    const focal = Math.min(width, height) * 0.85;

    // 2D 降级的星云：沿主星带方向铺几团冷灰蓝径向雾，不出现紫粉暖色。
    const backdropWidth = width * 1.2;
    const backdropHeight = height * 1.2;
    const nebulaBlobs: readonly (readonly [number, number, number])[] = [
      [0.16, 0.66, 0.46],
      [0.40, 0.56, 0.52],
      [0.63, 0.46, 0.48],
      [0.84, 0.36, 0.38],
    ];
    for (const [u, v, radiusFraction] of nebulaBlobs) {
      const x = backdropWidth * u;
      const y = backdropHeight * (v + (u - 0.5) * -0.18);
      const radius = Math.min(backdropWidth, backdropHeight) * radiusFraction;
      const gradient = ctx.createRadialGradient(x, y, radius * 0.06, x, y, radius);
      gradient.addColorStop(0, NEBULA_SILVER_CSS);
      gradient.addColorStop(0.32, NEBULA_LIFT_CSS);
      gradient.addColorStop(0.62, NEBULA_DEEP_CSS);
      gradient.addColorStop(1, "rgba(19, 28, 37, 0)");
      ctx.globalAlpha = 0.32;
      ctx.fillStyle = gradient;
      ctx.beginPath();
      ctx.arc(x, y, radius, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;

    for (const star of stars) {
      const depth = -star.unitZ;
      if (depth <= 0.15) continue;
      const x = centerX + (star.unitX / depth) * focal;
      const y = centerY - (star.unitY / depth) * focal;
      if (x < -4 || x > width * 1.2 + 4 || y < -4 || y > height * 1.2 + 4) continue;
      ctx.globalAlpha = star.alpha;
      ctx.fillStyle = `rgb(${Math.round(star.color.r * 255)}, ${Math.round(
        star.color.g * 255,
      )}, ${Math.round(star.color.b * 255)})`;
      ctx.beginPath();
      ctx.arc(x, y, Math.max(0.5, star.sizePx * 0.5), 0, Math.PI * 2);
      ctx.fill();

      // 导航一等星的四向衍射：两条锐利细线，不做模糊圆斑。
      if (star.spark) {
        const arm = Math.max(3, star.sizePx * 2.2);
        ctx.strokeStyle = `rgba(${Math.round(star.color.r * 255)}, ${Math.round(
          star.color.g * 255,
        )}, ${Math.round(star.color.b * 255)}, 0.9)`;
        ctx.lineWidth = 0.6;
        ctx.beginPath();
        ctx.moveTo(x - arm, y);
        ctx.lineTo(x + arm, y);
        ctx.moveTo(x, y - arm);
        ctx.lineTo(x, y + arm);
        ctx.stroke();
      }
    }
    ctx.globalAlpha = 1;
  };

  let lastWidth = 0;
  let lastHeight = 0;

  const drawBlackHole = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void => {
    const focal = Math.min(width, height) * 0.9;
    const distance = Math.max(6.5, diveCurrent);
    const ringRadius = (1.6 / distance) * focal;
    const centerX = width / 2 - yawCurrent * width * 0.25;
    const centerY = height / 2 + pitchCurrent * height * 0.18;

    const glow = ctx.createRadialGradient(
      centerX,
      centerY,
      Math.max(1, ringRadius * 0.9),
      centerX,
      centerY,
      ringRadius * 1.45,
    );
    glow.addColorStop(0, "rgba(191, 228, 236, 0.20)");
    glow.addColorStop(0.45, "rgba(120, 160, 172, 0.08)");
    glow.addColorStop(1, "rgba(120, 160, 172, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(centerX, centerY, ringRadius * 1.45, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = "#000000";
    ctx.beginPath();
    ctx.arc(centerX, centerY, ringRadius * (1.45 / 1.6), 0, Math.PI * 2);
    ctx.fill();

    // 锐利光子环 + 外侧微弱折射环
    ctx.strokeStyle = "#eaf6ff";
    ctx.lineWidth = Math.max(1.2, ringRadius * (0.030 / 1.6));
    ctx.beginPath();
    ctx.arc(centerX, centerY, ringRadius * (1.5 / 1.6), 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(191, 228, 236, 0.18)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.arc(centerX, centerY, ringRadius * (1.74 / 1.6), 0, Math.PI * 2);
    ctx.stroke();

    ctx.strokeStyle = "rgba(191, 228, 236, 0.06)";
    ctx.beginPath();
    ctx.arc(centerX, centerY, ringRadius * 1.24, 0, Math.PI * 2);
    ctx.stroke();
  };

  /** 2D 星环：简化成几道倾斜弧线，并用一段深色弧提示行星本影。 */
  const drawRingArcs2D = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    planetRadius: number,
    tilt: number,
    strength: number,
  ): void => {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(tilt);
    ctx.strokeStyle = `rgba(191, 228, 236, ${(0.34 * strength).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, planetRadius * 0.045);
    ctx.beginPath();
    ctx.ellipse(0, 0, planetRadius * 2.0, planetRadius * 0.62, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 向阳面冰粒高光：左上段一道更亮的细弧。
    ctx.strokeStyle = `rgba(234, 246, 255, ${(0.62 * strength).toFixed(3)})`;
    ctx.lineWidth = Math.max(1, planetRadius * 0.028);
    ctx.beginPath();
    ctx.ellipse(0, 0, planetRadius * 1.94, planetRadius * 0.60, 0, 3.50, 5.85);
    ctx.stroke();

    // 明显暗缝。
    ctx.strokeStyle = "rgba(9, 13, 17, 0.92)";
    ctx.lineWidth = Math.max(1, planetRadius * 0.07);
    ctx.beginPath();
    ctx.ellipse(0, 0, planetRadius * 1.74, planetRadius * 0.54, 0, 0, Math.PI * 2);
    ctx.stroke();

    // 行星本影：环面右下段压暗。
    ctx.strokeStyle = "rgba(7, 10, 14, 0.78)";
    ctx.lineWidth = Math.max(1, planetRadius * 0.16);
    ctx.beginPath();
    ctx.ellipse(0, 0, planetRadius * 1.98, planetRadius * 0.615, 0, 0.12, 1.28);
    ctx.stroke();
    ctx.restore();
  };

  const drawPlanet = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
  ): void => {
    let x = width * 0.32;
    let y = height * 0.45;
    let radius = Math.min(width, height) * 0.09;
    if (slingActive) {
      const t = clamp((now - slingStartMs) / SLING_DURATION_MS, 0, 1);
      const eased = t * t * (3 - 2 * t);
      const direction = slingSide === "east" ? 1 : -1;
      x = width / 2 + direction * width * (0.05 + 0.5 * eased);
      y = height * 0.5 - height * 0.06 * eased;
      radius = Math.min(width, height) * (0.06 + 0.16 * eased);
      if (t >= 1) {
        slingActive = false;
        const done = slingDone;
        slingDone = null;
        done?.();
      }
    }
    x += yawCurrent * width * 0.12;
    y += pitchCurrent * height * 0.1;

    ctx.save();
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.clip();
    const dayGradient = ctx.createRadialGradient(
      x + radius * 0.52,
      y - radius * 0.46,
      radius * 0.12,
      x,
      y,
      radius * 1.08,
    );
    dayGradient.addColorStop(0, "#202830");
    dayGradient.addColorStop(0.55, "#161b20");
    dayGradient.addColorStop(1, "#0b0f13");
    ctx.fillStyle = dayGradient;
    ctx.fillRect(x - radius, y - radius, radius * 2, radius * 2);
    ctx.restore();

    const limb = ctx.createRadialGradient(x, y, radius * 0.9, x, y, radius * 1.02);
    limb.addColorStop(0, "rgba(191, 228, 236, 0)");
    limb.addColorStop(0.82, "rgba(191, 228, 236, 0.16)");
    limb.addColorStop(1, "rgba(191, 228, 236, 0)");
    ctx.fillStyle = limb;
    ctx.beginPath();
    ctx.arc(x, y, radius * 1.02, 0, Math.PI * 2);
    ctx.fill();

    ctx.strokeStyle = "rgba(43, 52, 61, 0.85)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.ellipse(x, y, radius * 1.22, radius * 0.34, 0.3, 0, Math.PI * 2);
    ctx.stroke();

    drawRingArcs2D(ctx, x, y, radius, -0.34, 1.0);
  };

  const drawCandidate = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void => {
    const x = width * 0.72 + yawCurrent * width * 0.1;
    const y = height * 0.55 + pitchCurrent * height * 0.1;
    const radius = Math.min(width, height) * 0.16;
    const gradient = ctx.createRadialGradient(
      x + radius * 0.5,
      y - radius * 0.4,
      radius * 0.1,
      x,
      y,
      radius * 1.05,
    );
    gradient.addColorStop(0, "#1a2229");
    gradient.addColorStop(0.6, "#121820");
    gradient.addColorStop(1, "#080c10");
    ctx.fillStyle = gradient;
    ctx.beginPath();
    ctx.arc(x, y, radius, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(191, 228, 236, 0.22)";
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.arc(x, y, radius * 0.995, 0, Math.PI * 2);
    ctx.stroke();

    // 候选行星若为气态巨行星，保留一圈很淡的环剪影。
    drawRingArcs2D(ctx, x, y, radius, -0.26, 0.55);
  };

  const drawAnchors = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void => {
    const points = [
      { x: -0.16, y: -0.08 },
      { x: 0.12, y: 0.05 },
      { x: 0.03, y: -0.14 },
    ];
    ctx.fillStyle = "rgba(191, 228, 236, 0.55)";
    for (const point of points) {
      ctx.beginPath();
      ctx.arc(
        width / 2 + point.x * width,
        height / 2 + point.y * height,
        1.6,
        0,
        Math.PI * 2,
      );
      ctx.fill();
    }
  };

  /**
   * 2D 背日彗星。
   * 方向来自远景恒星指向：光来自右上，彗尾一律指向左下（屏幕坐标 y 向下），
   * 与辐射压 / 太阳风推离恒星的方向一致，不按速度反方向绘制。
   */
  const drawComet2D = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
  ): void => {
    const drift = Math.sin(now * 0.00012) * width * 0.012;
    const headX = width * 0.74 + drift;
    const headY = height * 0.3 + Math.cos(now * 0.00009) * height * 0.008;
    const length = Math.min(width, height) * 0.16;
    const directionX = -0.83;
    const directionY = 0.56;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";

    const coma = ctx.createRadialGradient(headX, headY, 0, headX, headY, Math.max(5, length * 0.13));
    coma.addColorStop(0, "rgba(255, 255, 255, 0.96)");
    coma.addColorStop(0.18, "rgba(234, 246, 255, 0.72)");
    coma.addColorStop(0.5, "rgba(191, 228, 236, 0.18)");
    coma.addColorStop(1, "rgba(191, 228, 236, 0)");
    ctx.fillStyle = coma;
    ctx.beginPath();
    ctx.arc(headX, headY, Math.max(5, length * 0.13), 0, Math.PI * 2);
    ctx.fill();

    // 两条略微分叉的尘埃尾。
    const dustTails: readonly (readonly [number, number, number])[] = [
      [0.06, 0.5, 1.0],
      [-0.04, 0.36, 0.86],
    ];
    for (const [spread, alpha, scale] of dustTails) {
      ctx.strokeStyle = `rgba(217, 238, 245, ${alpha.toFixed(2)})`;
      ctx.lineWidth = 1.1;
      ctx.beginPath();
      ctx.moveTo(headX, headY);
      ctx.lineTo(
        headX + directionX * length * scale - spread * length * 0.5,
        headY + directionY * length * scale - spread * length * 0.28,
      );
      ctx.stroke();
    }

    // 淡青离子尾：更直、更细。
    ctx.strokeStyle = "rgba(191, 228, 236, 0.42)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(headX, headY);
    ctx.lineTo(headX + directionX * length * 1.18, headY + directionY * length * 1.18);
    ctx.stroke();

    ctx.restore();
  };

  const surfaceInput = (): { forward: number; strafe: number } => {
    let forward = surfaceExternalForward;
    let strafe = surfaceExternalStrafe;
    if (surfacePressed.has("KeyW") || surfacePressed.has("ArrowUp")) forward = 1;
    if (surfacePressed.has("KeyS") || surfacePressed.has("ArrowDown")) forward = -1;
    if (surfacePressed.has("KeyD") || surfacePressed.has("ArrowRight")) strafe = 1;
    if (surfacePressed.has("KeyA") || surfacePressed.has("ArrowLeft")) strafe = -1;
    return { forward, strafe };
  };

  const updateSurface2D = (deltaSeconds: number): void => {
    const input = surfaceInput();
    surfaceWalker.setInput(input.forward, input.strafe);
    surfaceWalker.update(deltaSeconds);
    visor.update(
      surfaceWalker.moving(),
      surfaceWalker.yawRad(),
      surfaceWalker.pitchRad(),
    );
    const near = surfaceWalker.nearestStation();
    const nearId = near === null ? null : near.id;
    if (nearId !== surfaceNearId) {
      surfaceNearId = nearId;
      surfaceCallbacks.onNearStation?.(nearId);
    }
  };

  /** 2D 地表流星计时：8–14 秒随机一颗，持续 0.5–0.9 秒；reduced-motion 下关闭。 */
  const updateSurfaceMeteors2D = (deltaSeconds: number): void => {
    if (reducedMotion) {
      meteor2DElapsed = -1;
      return;
    }
    if (meteor2DElapsed < 0) {
      meteor2DCooldown -= deltaSeconds;
      if (meteor2DCooldown <= 0) {
        meteor2DElapsed = 0;
        meteor2DDuration = 0.5 + Math.random() * 0.4;
        meteor2DStartX = 0.1 + Math.random() * 0.8;
        meteor2DStartY = 0.18 + Math.random() * 0.24;
        meteor2DEndX = meteor2DStartX - (0.08 + Math.random() * 0.1);
        meteor2DEndY = meteor2DStartY - (0.06 + Math.random() * 0.06);
      }
      return;
    }
    meteor2DElapsed += deltaSeconds;
    if (meteor2DElapsed >= meteor2DDuration) {
      meteor2DElapsed = -1;
      meteor2DCooldown = 8 + Math.random() * 6;
    }
  };

  const drawSurfaceMeteor2D = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
  ): void => {
    if (meteor2DElapsed < 0) return;
    const progress = Math.min(1, meteor2DElapsed / meteor2DDuration);
    const tailProgress = Math.max(0, progress - 0.35);
    const headX = (meteor2DStartX + (meteor2DEndX - meteor2DStartX) * progress) * width;
    const headY = (meteor2DStartY + (meteor2DEndY - meteor2DStartY) * progress) * height;
    const tailX =
      (meteor2DStartX + (meteor2DEndX - meteor2DStartX) * tailProgress) * width;
    const tailY =
      (meteor2DStartY + (meteor2DEndY - meteor2DStartY) * tailProgress) * height;
    const alpha = Math.sin(Math.PI * progress) * 0.8;

    ctx.save();
    ctx.globalCompositeOperation = "lighter";
    ctx.strokeStyle = `rgba(217, 238, 245, ${alpha.toFixed(3)})`;
    ctx.lineWidth = 1.1;
    ctx.beginPath();
    ctx.moveTo(tailX, tailY);
    ctx.lineTo(headX, headY);
    ctx.stroke();
    const glow = ctx.createRadialGradient(headX, headY, 0, headX, headY, 3.5);
    glow.addColorStop(0, `rgba(217, 238, 245, ${(alpha * 0.8).toFixed(3)})`);
    glow.addColorStop(1, "rgba(217, 238, 245, 0)");
    ctx.fillStyle = glow;
    ctx.beginPath();
    ctx.arc(headX, headY, 3.5, 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  };

  const startSurfaceSurvey2D = (_planetId: string, nextCallbacks: SurfaceCallbacks): void => {
    if (surfaceActive) stopSurfaceSurvey2D();
    surfaceActive = true;
    surfaceCallbacks = nextCallbacks;
    surfaceNearId = null;
    surfacePressed.clear();
    surfaceExternalForward = 0;
    surfaceExternalStrafe = 0;
    surfaceWalker.reset();
    svg.style.display = "none";
    visor.el.style.display = "block";
    visor.update(false, 0, 0);
  };

  const stopSurfaceSurvey2D = (): void => {
    if (!surfaceActive) return;
    surfaceActive = false;
    surfaceCallbacks = {};
    surfaceNearId = null;
    surfacePressed.clear();
    surfaceExternalForward = 0;
    surfaceExternalStrafe = 0;
    visor.el.style.display = "none";
    svg.style.display = "";
  };

  const onSurfaceKeyDown2D = (event: KeyboardEvent): void => {
    if (!surfaceActive || isInteractiveTarget(event.target)) return;
    const code = event.code;
    if (
      code === "KeyW" ||
      code === "KeyA" ||
      code === "KeyS" ||
      code === "KeyD" ||
      code === "ArrowUp" ||
      code === "ArrowDown" ||
      code === "ArrowLeft" ||
      code === "ArrowRight"
    ) {
      surfacePressed.add(code);
      event.preventDefault();
      return;
    }
    if (code === "KeyE") {
      const near = surfaceWalker.nearestStation();
      if (near !== null) {
        event.preventDefault();
        surfaceCallbacks.onDeployRequested?.(near.id);
      }
    }
  };
  const onSurfaceKeyUp2D = (event: KeyboardEvent): void => {
    surfacePressed.delete(event.code);
  };
  window.addEventListener("keydown", onSurfaceKeyDown2D);
  window.addEventListener("keyup", onSurfaceKeyUp2D);

  const surfaceProject = (
    worldX: number,
    worldZ: number,
    width: number,
    height: number,
    focal: number,
    horizonY: number,
  ): { x: number; y: number; scale: number; depth: number } | null => {
    const dx = worldX - surfaceWalker.positionX();
    const dz = worldZ - surfaceWalker.positionZ();
    const yaw = surfaceWalker.yawRad();
    const sin = Math.sin(yaw);
    const cos = Math.cos(yaw);
    const camX = cos * dx - sin * dz;
    const camZ = sin * dx + cos * dz;
    const depth = -camZ;
    if (depth <= 0.4) return null;
    return {
      x: width / 2 + (camX / depth) * focal,
      y: horizonY + (1.62 / depth) * focal,
      scale: focal / depth,
      depth,
    };
  };

  const drawSurface = (
    ctx: CanvasRenderingContext2D,
    width: number,
    height: number,
    now: number,
  ): void => {
    const focal = Math.min(width, height) * 0.92;
    const horizonY = height * 0.52 + surfaceWalker.pitchRad() * height * 1.1;

    const sky = ctx.createLinearGradient(0, 0, 0, Math.max(1, horizonY));
    sky.addColorStop(0, "#0b0f13");
    sky.addColorStop(0.7, "#121820");
    sky.addColorStop(1, "#1a2229");
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, width, Math.max(0, horizonY));

    const ground = ctx.createLinearGradient(0, Math.max(0, horizonY), 0, height);
    ground.addColorStop(0, "#1b232b");
    ground.addColorStop(0.35, "#141a20");
    ground.addColorStop(1, "#0b0f13");
    ctx.fillStyle = ground;
    ctx.fillRect(0, Math.max(0, horizonY), width, height - Math.max(0, horizonY));

    // 星野：随视角平移的冷白点
    const yaw = surfaceWalker.yawRad();
    for (let index = 0; index < 90; index += 1) {
      const seedX = Math.sin(index * 12.9898) * 43758.5453;
      const seedY = Math.sin(index * 78.233) * 24634.6345;
      const fx = seedX - Math.floor(seedX);
      const fy = seedY - Math.floor(seedY);
      const sx = ((fx - 0.5 - yaw * 0.06) * 1.4 + 1.4) % 1;
      const sy = fy * 0.7;
      const px = sx * width;
      const py = sy * Math.max(0, horizonY - 20);
      const alpha = 0.18 + ((index * 7) % 10) * 0.04;
      ctx.fillStyle = `rgba(191, 228, 236, ${alpha.toFixed(3)})`;
      ctx.fillRect(px, py, 1.2, 1.2);
    }

    // 宿主星 ARC-219：冷灰盘面
    const star = surfaceProject(13, -56, width, height, focal, horizonY);
    if (star !== null) {
      const radius = Math.max(8, 3.4 * star.scale);
      const halo = ctx.createRadialGradient(star.x, star.y, radius * 0.4, star.x, star.y, radius * 2.2);
      halo.addColorStop(0, "rgba(191, 228, 236, 0.22)");
      halo.addColorStop(1, "rgba(191, 228, 236, 0)");
      ctx.fillStyle = halo;
      ctx.beginPath();
      ctx.arc(star.x, star.y, radius * 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = "#9fb4bd";
      ctx.beginPath();
      ctx.arc(star.x, star.y - radius * 1.6, radius, 0, Math.PI * 2);
      ctx.fill();
    }

    // 地平线
    ctx.strokeStyle = "rgba(143, 160, 174, 0.4)";
    ctx.lineWidth = 1;
    ctx.beginPath();
    ctx.moveTo(0, horizonY);
    ctx.lineTo(width, horizonY);
    ctx.stroke();

    // 透视网格
    ctx.strokeStyle = "rgba(143, 160, 174, 0.14)";
    for (const depth of [2, 4, 7, 12, 20, 32]) {
      const y = horizonY + (1.62 / depth) * focal;
      if (y >= height) continue;
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(width, y);
      ctx.stroke();
    }
    const baseZ = surfaceWalker.positionZ();
    for (let offset = -20; offset <= 20; offset += 4) {
      const nearPoint = surfaceProject(
        surfaceWalker.positionX() + offset,
        baseZ - 1.6,
        width,
        height,
        focal,
        horizonY,
      );
      const farPoint = surfaceProject(
        surfaceWalker.positionX() + offset,
        baseZ - 48,
        width,
        height,
        focal,
        horizonY,
      );
      if (nearPoint === null || farPoint === null) continue;
      ctx.beginPath();
      ctx.moveTo(nearPoint.x, nearPoint.y);
      ctx.lineTo(farPoint.x, farPoint.y);
      ctx.stroke();
    }

    // 三个勘测信标桩
    for (const station of SURFACE_STATIONS) {
      const point = surfaceProject(station.xM, station.zM, width, height, focal, horizonY);
      if (point === null) continue;
      if (point.x < -60 || point.x > width + 60) continue;
      const poleHeight = station.id === "S-03" ? 2.1 : station.id === "S-02" ? 0.85 : 0.55;
      const pole = Math.max(4, poleHeight * point.scale);
      ctx.strokeStyle = "rgba(217, 238, 245, 0.85)";
      ctx.lineWidth = Math.max(1, point.scale * 0.05);
      ctx.beginPath();
      ctx.moveTo(point.x, point.y);
      ctx.lineTo(point.x, point.y - pole);
      ctx.stroke();

      ctx.strokeStyle = "rgba(191, 228, 236, 0.45)";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.ellipse(
        point.x,
        point.y,
        Math.max(4, 0.7 * point.scale),
        Math.max(1.5, 0.24 * point.scale),
        0,
        0,
        Math.PI * 2,
      );
      ctx.stroke();

      ctx.fillStyle = "rgba(217, 238, 245, 0.92)";
      ctx.beginPath();
      ctx.arc(point.x, point.y - pole, Math.max(1.6, point.scale * 0.07), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "rgba(143, 160, 174, 0.9)";
      ctx.font = '10px ui-monospace, Consolas, monospace';
      ctx.textAlign = "left";
      ctx.fillText(station.id, point.x + 5, point.y - pole - 4);
    }

    // 地平线冷灰雾化
    const fog = ctx.createLinearGradient(0, horizonY - 26, 0, horizonY + 56);
    fog.addColorStop(0, "rgba(82, 96, 108, 0)");
    fog.addColorStop(0.5, "rgba(82, 96, 108, 0.22)");
    fog.addColorStop(1, "rgba(82, 96, 108, 0)");
    ctx.fillStyle = fog;
    ctx.fillRect(0, horizonY - 26, width, 82);

    // 轻微脚步视差：只移动极少量地景，不晃晕
    if (!reducedMotion && surfaceWalker.moving()) {
      const bob = surfaceWalker.bobM();
      ctx.fillStyle = "rgba(0, 0, 0, 0.08)";
      ctx.fillRect(0, height - 1, width, Math.abs(bob) * 6);
    }

    drawSurfaceMeteor2D(ctx, width, height);
    void now;
  };

  const render = (now: number): void => {
    if (context === null) return;
    const { width, height } = readSize(el);
    const pixelRatio = getCapPixelRatio();
    if (width !== lastWidth || height !== lastHeight) {
      lastWidth = width;
      lastHeight = height;
      canvas.width = Math.max(1, Math.round(width * pixelRatio));
      canvas.height = Math.max(1, Math.round(height * pixelRatio));
      buildBackdrop();
    }
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);
    context.fillStyle = "#0a0d11";
    context.fillRect(0, 0, width, height);

    if (surfaceActive) {
      drawSurface(context, width, height, now);
      return;
    }

    const offsetX = -yawCurrent * width * 0.25;
    const offsetY = pitchCurrent * height * 0.18;
    context.drawImage(
      backdrop,
      -width * 0.1 + offsetX,
      -height * 0.1 + offsetY,
      width * 1.2,
      height * 1.2,
    );

    if (environment === "starfield") {
      drawAnchors(context, width, height);
      drawComet2D(context, width, height, now);
    } else if (environment === "slingshotPlanet") {
      drawPlanet(context, width, height, now);
    } else if (environment === "blackHole") {
      drawBlackHole(context, width, height);
    } else {
      drawCandidate(context, width, height);
    }

    drawFlight(context, width, height, now, flightSnapshot);

    svg.style.transform = `translate(${yawCurrent * 10}px, ${pitchCurrent * 8}px)`;
  };

  let frameId = 0;
  let lastFrameMs = performance.now();
  const animate = (now: number): void => {
    const deltaSeconds = Math.max(0, (now - lastFrameMs) / 1000);
    lastFrameMs = now;
    if (surfaceActive) {
      updateSurface2D(deltaSeconds);
      updateSurfaceMeteors2D(deltaSeconds);
      render(now);
      frameId = requestAnimationFrame(animate);
      return;
    }
    if (!reducedMotion) {
      yawCurrent += (yawTarget - yawCurrent) * LOOK_EASE;
      pitchCurrent += (pitchTarget - pitchCurrent) * LOOK_EASE;
    }
    diveCurrent += (diveTarget - diveCurrent) * 0.06;
    flightInput.sync();
    flightSnapshot = flight.update(deltaSeconds, now);
    if (flightSnapshot.collisionSerial !== lastCollisionSerial) {
      lastCollisionSerial = flightSnapshot.collisionSerial;
      collisionAtMs = now;
    }
    render(now);
    frameId = requestAnimationFrame(animate);
  };
  frameId = requestAnimationFrame(animate);

  // 与 WebGL 路径一致：失焦 / 切后台立即清空输入并重置帧基线。
  const resetTransientInput2D = (): void => {
    flightInput.clear();
    surfacePressed.clear();
    surfaceExternalForward = 0;
    surfaceExternalStrafe = 0;
    dragging = false;
    lastFrameMs = performance.now();
  };
  const onWindowBlur2D = (): void => resetTransientInput2D();
  const onVisibilityChange2D = (): void => {
    if (document.hidden) resetTransientInput2D();
  };
  window.addEventListener("blur", onWindowBlur2D);
  document.addEventListener("visibilitychange", onVisibilityChange2D);

  const onPointerDown = (event: PointerEvent): void => {
    if (isInteractiveTarget(event.target)) return;
    if (!surfaceActive && reducedMotion) return;
    dragging = true;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
  };
  const onPointerMove = (event: PointerEvent): void => {
    if (!dragging) return;
    const deltaX = event.clientX - lastPointerX;
    const deltaY = event.clientY - lastPointerY;
    lastPointerX = event.clientX;
    lastPointerY = event.clientY;
    if (surfaceActive) {
      surfaceWalker.look(deltaX, deltaY);
      return;
    }
    yawTarget = clamp(yawTarget + deltaX * 0.0025, -LOOK_YAW_LIMIT_RAD, LOOK_YAW_LIMIT_RAD);
    pitchTarget = clamp(
      pitchTarget - deltaY * 0.0022,
      -LOOK_PITCH_LIMIT_RAD,
      LOOK_PITCH_LIMIT_RAD,
    );
  };
  const onPointerUp = (): void => {
    dragging = false;
    if (surfaceActive) return;
    yawTarget = 0;
    pitchTarget = 0;
  };

  window.addEventListener("pointerdown", onPointerDown);
  window.addEventListener("pointermove", onPointerMove);
  window.addEventListener("pointerup", onPointerUp);
  window.addEventListener("pointercancel", onPointerUp);

  let observer: ResizeObserver | null = null;
  const resetSize = (): void => {
    lastWidth = 0;
    lastHeight = 0;
  };
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(resetSize);
    observer.observe(el);
  } else {
    window.addEventListener("resize", resetSize);
  }

  let unmounted = false;
  const unmount = (): void => {
    if (unmounted) return;
    unmounted = true;
    cancelAnimationFrame(frameId);
    window.removeEventListener("pointerdown", onPointerDown);
    window.removeEventListener("pointermove", onPointerMove);
    window.removeEventListener("pointerup", onPointerUp);
    window.removeEventListener("pointercancel", onPointerUp);
    if (observer !== null) {
      observer.disconnect();
    } else {
      window.removeEventListener("resize", resetSize);
    }
    if (canvas.parentNode === el) el.removeChild(canvas);
    if (svg.parentNode === el) el.removeChild(svg);
    if (visor.el.parentNode === el) el.removeChild(visor.el);
    window.removeEventListener("keydown", onSurfaceKeyDown2D);
    window.removeEventListener("keyup", onSurfaceKeyUp2D);
    window.removeEventListener("blur", onWindowBlur2D);
    document.removeEventListener("visibilitychange", onVisibilityChange2D);
    detachFlightKeys();
    flight.dispose();
    restoreHostPositioning();
  };

  const applyEnvironment = (env: SceneEnvironment): void => {
    environment = env;
    if (env !== "slingshotPlanet" && slingActive) {
      slingActive = false;
      const done = slingDone;
      slingDone = null;
      done?.();
    }
  };

  return makeController(unmount, {
    setEnvironment: applyEnvironment,
    setDiveFocus: (rOverRs) => {
      diveTarget = focusDistance(rOverRs);
    },
    playSlingshotPass: (side, onDone) => {
      applyEnvironment("slingshotPlanet");
      slingSide = side;
      slingStartMs = performance.now();
      slingActive = true;
      slingDone = onDone ?? null;
    },
    startFlight: (leg, onComplete) => {
      flightInput.sync();
      applyEnvironment("starfield");
      flight.start(leg, onComplete);
      flightSnapshot = flight.update(0, performance.now());
    },
    stopFlight: () => {
      flight.stop();
      flightSnapshot = flight.update(0, performance.now());
    },
    setFlightInput: (steerX, steerY, boost) => {
      flightInput.setExternal(steerX, steerY, boost);
    },
    startSurfaceSurvey: startSurfaceSurvey2D,
    stopSurfaceSurvey: stopSurfaceSurvey2D,
    walkSurfaceToStation: (stationId) => {
      const station = SURFACE_STATIONS.find((item) => item.id === stationId);
      if (station === undefined) return;
      surfaceWalker.teleportTo(station.xM, station.zM);
    },
    setSurfaceInput: (forward, strafe) => {
      surfaceExternalForward = forward;
      surfaceExternalStrafe = strafe;
    },
    setQuality: () => {},
    setReducedMotion: () => {},
  });
}

/**
 * 挂载第一视角驾驶舱场景。返回的控制器本身可直接当清理函数调用。
 *
 * WebGL2 可用时走 three；不可用或上下文创建失败时自动降级为
 * Canvas 2D 天体 + SVG 驾驶舱前景，四种环境与动画保持一致。
 */
export function mount(el: HTMLElement, callbacks: SceneCallbacks = {}): SceneController {
  let active: SceneController | null = null;
  let latestEnvironment: SceneEnvironment = "starfield";
  let latestDiveFocus: number | null = null;
  let latestQuality: QualityTier = "high";
  let latestReducedMotion = false;
  let disposed = false;
  // 上下文丢失时需要续跑的中途状态；正常完成或主动停止即清空。
  let activeFlight: { leg: FlightLeg; onComplete: () => void } | null = null;
  let activeSurface: { planetId: string; callbacks: SurfaceCallbacks } | null = null;

  /** WebGL 上下文丢失后：清理失效实例，并在同一容器热切换到 Canvas 2D。 */
  const fallbackToCanvas2D = (): void => {
    if (disposed) return;
    const previous = active;
    active = null;
    if (previous !== null) {
      try {
        previous.unmount();
      } catch {
        // 上下文已失效时 GL 资源释放可能抛错，忽略后继续降级。
      }
    }
    const fallback = mountCanvas2D(el, callbacks);
    active = fallback;
    fallback.setEnvironment(latestEnvironment);
    if (latestDiveFocus !== null) fallback.setDiveFocus(latestDiveFocus);
    // 锁屏 / GPU 回收发生在飞行或 EVA 中时，2D 实例无缝接手中途状态。
    if (activeFlight !== null) {
      const flight = activeFlight;
      fallback.startFlight(flight.leg, flight.onComplete);
    }
    if (activeSurface !== null) {
      const surface = activeSurface;
      fallback.startSurfaceSurvey(surface.planetId, surface.callbacks);
    }
  };

  const controller = makeController(
    () => {
      if (disposed) return;
      disposed = true;
      activeFlight = null;
      activeSurface = null;
      const current = active;
      active = null;
      current?.unmount();
    },
    {
      setEnvironment: (env) => {
        latestEnvironment = env;
        active?.setEnvironment(env);
      },
      setDiveFocus: (rOverRs) => {
        latestDiveFocus = rOverRs;
        active?.setDiveFocus(rOverRs);
      },
      playSlingshotPass: (side, onDone) => {
        active?.playSlingshotPass(side, onDone);
      },
      startFlight: (leg, onComplete) => {
        const finish = (): void => {
          activeFlight = null;
          onComplete();
        };
        activeFlight = { leg, onComplete: finish };
        active?.startFlight(leg, finish);
      },
      stopFlight: () => {
        activeFlight = null;
        active?.stopFlight();
      },
      setFlightInput: (steerX, steerY, boost) => {
        active?.setFlightInput(steerX, steerY, boost);
      },
      startSurfaceSurvey: (planetId, nextCallbacks) => {
        activeSurface = { planetId, callbacks: nextCallbacks };
        active?.startSurfaceSurvey(planetId, nextCallbacks);
      },
      stopSurfaceSurvey: () => {
        activeSurface = null;
        active?.stopSurfaceSurvey();
      },
      walkSurfaceToStation: (stationId) => {
        active?.walkSurfaceToStation(stationId);
      },
      setSurfaceInput: (forward, strafe) => {
        active?.setSurfaceInput(forward, strafe);
      },
      setQuality: (tier, manual) => {
        latestQuality = tier;
        active?.setQuality(tier, manual);
      },
      setReducedMotion: (reduced) => {
        latestReducedMotion = reduced;
        active?.setReducedMotion(reduced);
      },
    },
  );

  const probe = probeWebGL2();
  if (probe !== null) {
    const webgl = mountWebGL(el, probe, callbacks, fallbackToCanvas2D);
    if (webgl !== null) {
      active = webgl;
      active.setQuality(latestQuality);
      active.setReducedMotion(latestReducedMotion);
      return controller;
    }
    const loseContext = probe.context.getExtension("WEBGL_lose_context");
    if (loseContext !== null) loseContext.loseContext();
  }
  active = mountCanvas2D(el, callbacks);
  return controller;
}
