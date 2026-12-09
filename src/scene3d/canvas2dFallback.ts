import type { SceneEnvironment } from "./environments";
import { createFlightSystem, type FlightSnapshot } from "./flight";
import { NEBULA_DEEP_CSS, NEBULA_LIFT_CSS, NEBULA_SILVER_CSS } from "./nebula";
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
  createStarRecords,
  getCapPixelRatio,
  prefersReducedMotion,
  type StarRecord,
} from "./starfield";
import {
  createSurfaceWalker,
  SURFACE_STATIONS,
  type SurfaceStationId,
} from "./surface";

/**
 * WebGL2 不可用或上下文丢失时的 Canvas 2D + SVG 驾驶舱降级渲染器。
 * 拆为独立异步分包，仅在需要降级时由 src/scene3d/index.ts 动态按需加载，不占用首屏主包体积。
 */

export function mountCanvas2D(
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
    setFlightAutopilot: (enabled) => {
      flight.setAutopilot(enabled);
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

