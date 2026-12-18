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
import { createNebulaLayer } from "./nebula";
import {
  createFlightSystem,
  type FlightLeg,
  type FlightObstacle,
  type FlightSnapshot,
  type FlightTelemetry,
} from "./flight";
import { createCanopyOverlay, createVisorOverlay } from "./overlays";
import {
  applyHostPositioning,
  clamp,
  createFlightInputBridge,
  focusDistance,
  isInteractiveTarget,
  LOOK_EASE,
  LOOK_PITCH_LIMIT_RAD,
  LOOK_YAW_LIMIT_RAD,
  makeController,
  readSize,
  SLING_DURATION_MS,
  styleCanvas,
  type SceneCallbacks,
  type SceneController,
  type SurfaceCallbacks,
} from "./sceneShared";
import {
  BACKGROUND_HEX,
  createStarfieldLayer,
  getCapPixelRatio,
  prefersReducedMotion,
} from "./starfield";
import {
  capPixelRatioForTier,
  QUALITY_PRESETS,
  stepDownQuality,
  type QualityTier,
} from "./quality";
import {
  createSurfaceWalker,
  SURFACE_STATIONS,
  type SurfaceStationId,
} from "./surface";
import type { SurfaceScene } from "./surfaceScene";

export type { SceneEnvironment };
export type { FlightLeg, FlightTelemetry };
export type { SurfaceStationId };
export type { QualityTier };
export type { SceneCallbacks, SurfaceCallbacks, SceneController };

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
  /** 自动巡航中抑制驾驶舱侧倾；FlightSnapshot 不暴露该状态，这里单独跟一份。 */
  let autopilotActive = false;

  const flightGroup = new THREE.Group();
  scene.add(flightGroup);

  const surfaceWalker = createSurfaceWalker();
  // 3D 地表场景是冷路径：仅在首次进入 EVA 时动态 import("./surfaceScene") 加载，
  // 加载完成前 surfaceScene 为 null，输入与状态机照常推进。
  let surfaceScene: SurfaceScene | null = null;
  let surfaceSceneLoading = false;
  let webglDisposed = false;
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

  /** 首次进入 EVA 时按需加载 3D 地表分包；重复调用只触发一次，失败则退回 2D 降级。 */
  const ensureSurfaceScene = (): void => {
    if (surfaceScene !== null || surfaceSceneLoading) return;
    surfaceSceneLoading = true;
    void import("./surfaceScene")
      .then((module) => {
        if (webglDisposed) return;
        const next = module.createSurfaceScene(surfaceWalker);
        next.group.visible = false;
        scene.add(next.group);
        surfaceScene = next;
        // 加载期间玩家可能已经进入 EVA：补挂可见性与相机姿态，避免空场景。
        if (surfaceActive) {
          next.group.visible = true;
          next.updateCamera(camera);
          visor.update(false, surfaceWalker.yawRad(), surfaceWalker.pitchRad());
        }
      })
      .catch(() => {
        // 分包不可用（离线且未预缓存）时退回 Canvas 2D 降级路径，谜题照常可玩。
        onContextLost?.();
      });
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

  const startSurfaceSurvey = (_planetId: string, nextCallbacks: SurfaceCallbacks): void => {
    if (surfaceActive) stopSurfaceSurvey();
    surfaceActive = true;
    surfaceCallbacks = nextCallbacks;
    surfaceNearId = null;
    surfacePressed.clear();
    surfaceExternalForward = 0;
    surfaceExternalStrafe = 0;
    surfaceWalker.reset();
    ensureSurfaceScene();
    // 每次进入 EVA 都把三座站的状态灯环复位为「待采样」。
    if (surfaceScene !== null) {
      for (const station of SURFACE_STATIONS) surfaceScene.setStationSampled(station.id, false);
    }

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
    if (surfaceScene !== null) {
      surfaceScene.group.visible = true;
      surfaceScene.updateCamera(camera);
    }
    visor.update(false, surfaceWalker.yawRad(), surfaceWalker.pitchRad());
  };

  const stopSurfaceSurvey = (): void => {
    if (!surfaceActive) return;
    surfaceActive = false;
    surfaceCallbacks = {};
    surfaceNearId = null;
    surfacePressed.clear();
    surfaceExternalForward = 0;
    surfaceExternalStrafe = 0;
    if (surfaceScene !== null) surfaceScene.group.visible = false;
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
    surfaceWalker.setInput(input.forward, input.strafe);
    surfaceWalker.update(deltaSeconds);
    // 分包尚未就绪时只推进状态机与面罩，地表组挂载后由 ensureSurfaceScene 补帧。
    if (surfaceScene !== null) {
      surfaceScene.updateMeteors(deltaSeconds);
      surfaceScene.updateCamera(camera);
    }
    visor.update(surfaceWalker.moving(), surfaceWalker.yawRad(), surfaceWalker.pitchRad());
    const near = surfaceWalker.nearestStation();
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
      const near = surfaceWalker.nearestStation();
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
      // 自动巡航时几乎不带侧倾（保持平稳取景），切回手操后恢复到利落但不晃眼的闪避姿态。
      const bankFactor = autopilotActive ? 0.0013 : 0.0042;
      cockpit.setBank?.(flightSnapshot.active ? -flightSnapshot.lateralM * bankFactor : 0);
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
        // 越贴近视界，引力透镜边缘色散越明显并叠加极低幅高频微颤；reduced-motion 下完全关闭。
        const horizonTremble =
          !motionReduced && environment === "blackHole" && diveProximity > 0.82
            ? Math.sin(elapsedSeconds * 26) * 0.012 * ((diveProximity - 0.82) / 0.18)
            : 0;
        // 加速推力的速度感：舷窗边缘轻微青色色散，与 FOV 拉伸、RCS 冷光同步。
        const boostAberration =
          flightSnapshot.active && flightSnapshot.boostActive && !motionReduced ? 0.05 : 0;
        cinemaOptics.update({
          elapsedSeconds,
          aberration: motionReduced
            ? 0
            : Math.max(collisionDecay * 0.85, gravAberration + horizonTremble) + boostAberration,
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
    webglDisposed = true;
    if (surfaceScene !== null) surfaceScene.dispose();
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
      autopilotActive = false;
      flight.start(leg, () => {
        hideObstacleVisuals();
        onComplete();
      });
      const initial = flight.update(0, performance.now());
      buildObstacleVisuals(initial.obstacles);
    },
    stopFlight: () => {
      flight.stop();
      autopilotActive = false;
      hideObstacleVisuals();
      cockpit.setShake(0);
      cockpit.setAlert(0);
    },
    setFlightInput: (steerX, steerY, boost) => {
      flightInput.setExternal(steerX, steerY, boost);
    },
    setFlightAutopilot: (enabled) => {
      autopilotActive = enabled;
      flight.setAutopilot(enabled);
    },
    startSurfaceSurvey,
    stopSurfaceSurvey,
    walkSurfaceToStation: (stationId) => {
      const station = SURFACE_STATIONS.find((item) => item.id === stationId);
      if (station === undefined) return;
      surfaceWalker.teleportTo(station.xM, station.zM);
      if (surfaceScene !== null) surfaceScene.updateCamera(camera);
    },
    setStationSampled: (stationId, sampled) => {
      if (surfaceScene !== null) surfaceScene.setStationSampled(stationId, sampled);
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

/**
 * 挂载第一视角驾驶舱场景。返回的控制器本身可直接当清理函数调用。
 *
 * WebGL2 可用时走 three；不可用或上下文丢失时动态按需加载 Canvas 2D + SVG 降级分包，
 * 不把 1,000+ 行冷路径 2D 降级代码打进首屏主包，并无缝回放中途状态。
 */
export function mount(el: HTMLElement, callbacks: SceneCallbacks = {}): SceneController {
  let active: SceneController | null = null;
  let latestEnvironment: SceneEnvironment = "starfield";
  let latestDiveFocus: number | null = null;
  let latestQuality: QualityTier = "high";
  let latestReducedMotion = false;
  let disposed = false;
  let fallbackRequested = false;
  // 上下文丢失或异步降级加载期间需要续跑的中途状态；正常完成或主动停止即清空。
  let activeFlight: { leg: FlightLeg; onComplete: () => void } | null = null;
  let latestFlightAutopilot = false;
  let activeSurface: { planetId: string; callbacks: SurfaceCallbacks } | null = null;
  let pendingSlingshot: { side: "east" | "west"; onDone?: () => void } | null = null;

  /** WebGL 不可用或上下文丢失后：清理失效实例，按需加载 Canvas 2D 降级分包并续跑状态。 */
  const fallbackToCanvas2D = (): void => {
    if (disposed || fallbackRequested) return;
    fallbackRequested = true;
    const previous = active;
    active = null;
    if (previous !== null) {
      try {
        previous.unmount();
      } catch {
        // 上下文已失效时 GL 资源释放可能抛错，忽略后继续降级。
      }
    }
    void import("./canvas2dFallback")
      .then(({ mountCanvas2D }) => {
        if (disposed) return;
        const fallback = mountCanvas2D(el, callbacks);
        active = fallback;
        fallback.setQuality(latestQuality);
        fallback.setReducedMotion(latestReducedMotion);
        fallback.setEnvironment(latestEnvironment);
        if (latestDiveFocus !== null) fallback.setDiveFocus(latestDiveFocus);
        if (pendingSlingshot !== null) {
          const sling = pendingSlingshot;
          pendingSlingshot = null;
          fallback.playSlingshotPass(sling.side, sling.onDone);
        }
        // 锁屏 / GPU 回收发生在飞行或 EVA 中时，2D 实例无缝接手中途状态。
        if (activeFlight !== null) {
          const flight = activeFlight;
          fallback.startFlight(flight.leg, flight.onComplete);
          if (latestFlightAutopilot) fallback.setFlightAutopilot(true);
        }
        if (activeSurface !== null) {
          const surface = activeSurface;
          fallback.startSurfaceSurvey(surface.planetId, surface.callbacks);
        }
      })
      .catch(() => {
        // 极端断网且未预缓存降级分包时，安全收尾待播动画回调，避免流程卡死。
        const sling = pendingSlingshot;
        pendingSlingshot = null;
        sling?.onDone?.();
      });
  };

  const controller = makeController(
    () => {
      if (disposed) return;
      disposed = true;
      activeFlight = null;
      activeSurface = null;
      pendingSlingshot = null;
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
        if (active !== null) {
          active.playSlingshotPass(side, onDone);
          return;
        }
        pendingSlingshot = { side, onDone };
      },
      startFlight: (leg, onComplete) => {
        latestFlightAutopilot = false;
        const finish = (): void => {
          activeFlight = null;
          latestFlightAutopilot = false;
          onComplete();
        };
        activeFlight = { leg, onComplete: finish };
        active?.startFlight(leg, finish);
      },
      stopFlight: () => {
        activeFlight = null;
        latestFlightAutopilot = false;
        active?.stopFlight();
      },
      setFlightInput: (steerX, steerY, boost) => {
        active?.setFlightInput(steerX, steerY, boost);
      },
      setFlightAutopilot: (enabled) => {
        latestFlightAutopilot = enabled;
        active?.setFlightAutopilot(enabled);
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
      setStationSampled: (stationId, sampled) => {
        active?.setStationSampled?.(stationId, sampled);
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
  fallbackToCanvas2D();
  return controller;
}
