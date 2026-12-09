import {
  FLIGHT_BOOST_FUEL_PER_SEC_KMS,
  FLIGHT_BOOST_SPEED_MPS,
  FLIGHT_CRUISE_FUEL_PER_SEC_KMS,
  FLIGHT_CRUISE_SPEED_MPS,
  FLIGHT_DOCK_DISTANCE_M,
  FLIGHT_LEG_DISTANCE_M,
} from "../config/balance";

/**
 * 两段第一视角航行的纯逻辑层。
 *
 * 不读取 GameState，也不直接扣燃料：推进油耗与擦碰都通过回调交给外部，
 * 便于 UI / 状态机 / 2D 降级共用同一套运动与碰撞规则。
 */

export type FlightLeg = "toWell" | "toPlanet";

export interface FlightTelemetry {
  readonly remainingM: number;
  readonly etaSeconds: number;
  readonly speedMps: number;
  readonly boostActive: boolean;
  readonly autopilotActive: boolean;
  readonly warningCount: number;
}

export interface FlightObstacle {
  readonly id: number;
  readonly xM: number;
  readonly yM: number;
  /** 距航段起点的纵向距离，单位 m */
  readonly distanceM: number;
  readonly radiusM: number;
  hit: boolean;
}

export interface FlightSnapshot {
  readonly active: boolean;
  readonly leg: FlightLeg | null;
  readonly remainingM: number;
  readonly speedMps: number;
  readonly boostActive: boolean;
  readonly lateralM: number;
  readonly verticalM: number;
  readonly traveledM: number;
  readonly warningCount: number;
  readonly obstacles: readonly FlightObstacle[];
  /** 每次成功触发擦碰回调时递增 */
  readonly collisionSerial: number;
  readonly lastCollisionMs: number;
}

export interface FlightHooks {
  onFuelBurn: (deltaKms: number) => void;
  onCollision: () => void;
  onHud: (telemetry: FlightTelemetry) => void;
}

export interface FlightSystem {
  start(leg: FlightLeg, onComplete: () => void): void;
  stop(): void;
  isActive(): boolean;
  setInput(steerX: number, steerY: number, boost: boolean): void;
  setAutopilot(enabled: boolean): void;
  isAutopilot(): boolean;
  update(deltaSeconds: number, nowMs: number): FlightSnapshot;
  dispose(): void;
}

/** 航道软边界：不做出界撞墙，靠回拉把飞船限制在窗口内。 */
const LANE_HALF_WIDTH_M = 26;
const LANE_HALF_HEIGHT_M = 12;
const STEER_SPEED_X_MPS = 18;
const STEER_SPEED_Y_MPS = 11;
const STEER_DAMPING = 6;
const SHIP_RADIUS_M = 1.3;
const OBSTACLE_COUNT = 14;
const WARNING_DISTANCE_M = 260;
const COLLISION_COOLDOWN_MS = 1000;
const FUEL_EMIT_STEP_KMS = 0.01;
const HUD_INTERVAL_SECONDS = 0.1;

function createRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d2b79f5) >>> 0;
    let value = state;
    value = Math.imul(value ^ (value >>> 15), value | 1);
    value ^= value + Math.imul(value ^ (value >>> 7), value | 61);
    return ((value ^ (value >>> 14)) >>> 0) / 4294967296;
  };
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(Math.max(value, min), max);
}

/** 1.0 s 无敌冷却：同一窗口内不重复触发擦碰扣油。 */
export function isCollisionCooldownReady(
  lastCollisionMs: number,
  nowMs: number,
): boolean {
  return nowMs - lastCollisionMs >= COLLISION_COOLDOWN_MS;
}

/** 程序化碎石带：同一条航段每次生成同一组障碍，便于复现。 */
function buildObstacles(leg: FlightLeg): FlightObstacle[] {
  const random = createRandom(leg === "toWell" ? 0x1a2b3c4d : 0x5e6f7081);
  const obstacles: FlightObstacle[] = [];
  const span = FLIGHT_LEG_DISTANCE_M - 420;
  for (let index = 0; index < OBSTACLE_COUNT; index += 1) {
    const distanceM = 380 + (index / (OBSTACLE_COUNT - 1)) * span + random() * 26;
    const centered = index % 4 === 0;
    const xM = centered
      ? (random() * 2 - 1) * 6
      : (random() * 2 - 1) * (LANE_HALF_WIDTH_M - 6);
    const yM = (random() * 2 - 1) * (LANE_HALF_HEIGHT_M - 2);
    obstacles.push({
      id: index,
      xM,
      yM,
      distanceM,
      radiusM: 1.6 + random() * 1.8,
      hit: false,
    });
  }
  return obstacles;
}

export function createFlightSystem(hooks: FlightHooks): FlightSystem {
  let active = false;
  let leg: FlightLeg | null = null;
  let completion: (() => void) | null = null;
  let obstacles: FlightObstacle[] = [];
  let traveledM = 0;
  let speedMps = FLIGHT_CRUISE_SPEED_MPS;
  let lateralM = 0;
  let verticalM = 0;
  let lateralVelocity = 0;
  let verticalVelocity = 0;
  let boost = false;
  let fuelAccumulator = 0;
  let hudAccumulator = 0;
  let warningCount = 0;
  let lastCollisionMs = -Infinity;
  let collisionSerial = 0;
  let steerX = 0;
  let steerY = 0;
  let autopilot = false;

  const computeEtaSeconds = (): number => {
    const distToDock = Math.max(0, FLIGHT_LEG_DISTANCE_M - FLIGHT_DOCK_DISTANCE_M - traveledM);
    return distToDock / Math.max(1, speedMps);
  };

  /** 自动巡航避障：沿信标匀速巡航，提前横向/纵向绕开前方障碍。 */
  const computeAutopilotSteer = (): { readonly x: number; readonly y: number } => {
    const safeLimitX = LANE_HALF_WIDTH_M - 4.5;
    const safeLimitY = LANE_HALF_HEIGHT_M - 2.5;
    let threat: FlightObstacle | null = null;
    let nearestDeltaZ = Infinity;

    for (const obstacle of obstacles) {
      if (obstacle.hit) continue;
      const deltaZ = obstacle.distanceM - traveledM;
      if (deltaZ < -4 || deltaZ > 300) continue;
      const clearance = obstacle.radiusM + SHIP_RADIUS_M + 4.0;
      if (Math.hypot(obstacle.xM - lateralM, obstacle.yM - verticalM) >= clearance) continue;
      if (deltaZ < nearestDeltaZ) {
        nearestDeltaZ = deltaZ;
        threat = obstacle;
      }
    }

    if (threat === null) {
      return {
        x: clamp(-lateralM / 12, -0.45, 0.45),
        y: clamp(-verticalM / 8, -0.45, 0.45),
      };
    }

    const dx = lateralM - threat.xM;
    const dy = verticalM - threat.yM;
    const roomRight = safeLimitX - threat.xM;
    const roomLeft = threat.xM + safeLimitX;
    let dirX = dx >= 0 ? 1 : -1;
    if (Math.abs(dx) < 1.5) {
      dirX = roomRight >= roomLeft ? 1 : -1;
    } else if (dirX > 0 && roomRight < threat.radiusM + SHIP_RADIUS_M + 3) {
      dirX = -1;
    } else if (dirX < 0 && roomLeft < threat.radiusM + SHIP_RADIUS_M + 3) {
      dirX = 1;
    }

    const roomUp = safeLimitY - threat.yM;
    const roomDown = threat.yM + safeLimitY;
    let dirY = dy >= 0 ? 1 : -1;
    if (Math.abs(dy) < 1.0) {
      dirY = roomUp >= roomDown ? 1 : -1;
    } else if (dirY > 0 && roomUp < threat.radiusM + SHIP_RADIUS_M + 2) {
      dirY = -1;
    } else if (dirY < 0 && roomDown < threat.radiusM + SHIP_RADIUS_M + 2) {
      dirY = 1;
    }

    return { x: dirX, y: dirY * 0.85 };
  };

  const snapshot = (): FlightSnapshot => ({
    active,
    leg,
    remainingM: Math.max(0, FLIGHT_LEG_DISTANCE_M - traveledM),
    speedMps,
    boostActive: boost,
    lateralM,
    verticalM,
    traveledM,
    warningCount,
    obstacles,
    collisionSerial,
    lastCollisionMs,
  });

  const emitFuel = (): void => {
    while (fuelAccumulator >= FUEL_EMIT_STEP_KMS) {
      fuelAccumulator -= FUEL_EMIT_STEP_KMS;
      hooks.onFuelBurn(FUEL_EMIT_STEP_KMS);
    }
  };

  const flushFuel = (): void => {
    if (fuelAccumulator > 1e-6) {
      hooks.onFuelBurn(fuelAccumulator);
      fuelAccumulator = 0;
    }
  };

  const finish = (): void => {
    if (!active) return;
    active = false;
    const remainingM = Math.max(0, FLIGHT_LEG_DISTANCE_M - traveledM);
    flushFuel();
    hooks.onHud({
      remainingM,
      etaSeconds: 0,
      speedMps,
      boostActive: false,
      autopilotActive: autopilot,
      warningCount: 0,
    });
    const done = completion;
    completion = null;
    done?.();
  };

  const stop = (): void => {
    if (!active) return;
    active = false;
    completion = null;
    obstacles = [];
    // 主动停飞不冲刷尾数，避免在 onFuelBurn 回调中再次触发停飞 / 递归回调。
    fuelAccumulator = 0;
    hooks.onHud({
      remainingM: Math.max(0, FLIGHT_LEG_DISTANCE_M - traveledM),
      etaSeconds: computeEtaSeconds(),
      speedMps,
      boostActive: false,
      autopilotActive: autopilot,
      warningCount: 0,
    });
  };

  const start = (nextLeg: FlightLeg, onComplete: () => void): void => {
    leg = nextLeg;
    active = true;
    completion = onComplete;
    obstacles = buildObstacles(nextLeg);
    traveledM = 0;
    speedMps = FLIGHT_CRUISE_SPEED_MPS;
    lateralM = 0;
    verticalM = 0;
    lateralVelocity = 0;
    verticalVelocity = 0;
    boost = false;
    autopilot = false;
    fuelAccumulator = 0;
    hudAccumulator = 0;
    warningCount = 0;
    lastCollisionMs = -Infinity;
  };

  const update = (deltaSeconds: number, nowMs: number): FlightSnapshot => {
    if (!active) return snapshot();
    const dt = clamp(deltaSeconds, 0, 0.05);

    const effectiveBoost = autopilot ? false : boost;
    const autoSteer = autopilot ? computeAutopilotSteer() : null;
    const effectiveSteerX = autoSteer !== null ? autoSteer.x : steerX;
    const effectiveSteerY = autoSteer !== null ? autoSteer.y : steerY;

    const targetSpeed = effectiveBoost ? FLIGHT_BOOST_SPEED_MPS : FLIGHT_CRUISE_SPEED_MPS;
    speedMps += clamp(targetSpeed - speedMps, -160 * dt, 160 * dt);
    traveledM += speedMps * dt;

    lateralVelocity +=
      (effectiveSteerX * STEER_SPEED_X_MPS - lateralVelocity) * Math.min(1, dt * STEER_DAMPING);
    verticalVelocity +=
      (effectiveSteerY * STEER_SPEED_Y_MPS - verticalVelocity) * Math.min(1, dt * STEER_DAMPING);
    lateralM += lateralVelocity * dt;
    verticalM += verticalVelocity * dt;

    if (Math.abs(lateralM) > LANE_HALF_WIDTH_M - 3) {
      lateralM = clamp(lateralM, -LANE_HALF_WIDTH_M + 3, LANE_HALF_WIDTH_M - 3);
      lateralVelocity *= 0.2;
    }
    if (Math.abs(verticalM) > LANE_HALF_HEIGHT_M - 1.5) {
      verticalM = clamp(verticalM, -LANE_HALF_HEIGHT_M + 1.5, LANE_HALF_HEIGHT_M - 1.5);
      verticalVelocity *= 0.2;
    }

    fuelAccumulator +=
      (effectiveBoost ? FLIGHT_BOOST_FUEL_PER_SEC_KMS : FLIGHT_CRUISE_FUEL_PER_SEC_KMS) * dt;
    emitFuel();
    // onFuelBurn 可能在外部触发 stop()；停飞后不得继续遍历或派发。
    if (!active) return snapshot();

    let warnings = 0;
    for (const obstacle of obstacles) {
      const deltaZ = obstacle.distanceM - traveledM;
      if (deltaZ > 0 && deltaZ < WARNING_DISTANCE_M) warnings += 1;
      if (obstacle.hit) continue;
      if (Math.abs(deltaZ) > obstacle.radiusM + SHIP_RADIUS_M + 2) continue;
      const deltaX = obstacle.xM - lateralM;
      const deltaY = obstacle.yM - verticalM;
      if (Math.hypot(deltaX, deltaY) > obstacle.radiusM + SHIP_RADIUS_M) continue;
      obstacle.hit = true;
      if (isCollisionCooldownReady(lastCollisionMs, nowMs)) {
        lastCollisionMs = nowMs;
        collisionSerial += 1;
        hooks.onCollision();
        // onCollision 可能在外部触发 stop()；立即收手。
        if (!active) return snapshot();
      }
    }
    warningCount = warnings;

    hudAccumulator += dt;
    if (hudAccumulator >= HUD_INTERVAL_SECONDS) {
      hudAccumulator = 0;
      hooks.onHud({
        remainingM: Math.max(0, FLIGHT_LEG_DISTANCE_M - traveledM),
        etaSeconds: computeEtaSeconds(),
        speedMps,
        boostActive: effectiveBoost,
        autopilotActive: autopilot,
        warningCount,
      });
    }

    if (FLIGHT_LEG_DISTANCE_M - traveledM < FLIGHT_DOCK_DISTANCE_M) {
      finish();
    }
    return snapshot();
  };

  return {
    start,
    stop,
    isActive: () => active,
    setInput: (steerXValue, steerYValue, boostValue) => {
      steerX = clamp(steerXValue, -1, 1);
      steerY = clamp(steerYValue, -1, 1);
      boost = boostValue;
    },
    setAutopilot: (enabled) => {
      autopilot = enabled;
    },
    isAutopilot: () => autopilot,
    update,
    dispose: stop,
  };
}
