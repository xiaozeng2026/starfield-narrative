/**
 * 第一人称 EVA 地表探勘的站点数据与步行状态机。
 *
 * 本文件不依赖 three.js（保持零 Three.js 引用），由 3D 地表场景（surfaceScene.ts）
 * 与 Canvas 2D 降级路径（canvas2dFallback.ts）共用同一份站点与运动逻辑。
 */

export type SurfaceStationId = "S-01" | "S-02" | "S-03";

export interface SurfaceStation {
  readonly id: SurfaceStationId;
  readonly label: string;
  readonly xM: number;
  readonly zM: number;
}

export const SURFACE_STATIONS: readonly SurfaceStation[] = [
  { id: "S-01", label: "重力平坦岩面", xM: -6, zM: -10 },
  { id: "S-02", label: "低洼大气采样口", xM: 5, zM: -14 },
  { id: "S-03", label: "坡顶高增益信标", xM: 0, zM: -20 },
];

export const SURFACE_NEAR_RADIUS_M = 3.5;
const WALK_SPEED_MPS = 2.4;
const BOUND_M = 26;
const LOOK_SENSITIVITY = 0.0024;
const PITCH_LIMIT_RAD = (62 * Math.PI) / 180;

export interface SurfaceWalker {
  setInput(forward: number, strafe: number): void;
  look(deltaX: number, deltaY: number): void;
  update(deltaSeconds: number): void;
  /** 最近且未采样的站点；超出 3.5 m 返回 null。 */
  nearestStation(): SurfaceStation | null;
  /** 回到初始落点，清空视角与步态。 */
  reset(): void;
  /** 自动导航：直接走到站点前方 1.8 m 处。 */
  teleportTo(xM: number, zM: number): void;
  positionX(): number;
  positionZ(): number;
  yawRad(): number;
  pitchRad(): number;
  bobM(): number;
  moving(): boolean;
}

export function createSurfaceWalker(): SurfaceWalker {
  let x = 0;
  let z = 4;
  let yaw = 0;
  let pitch = 0;
  let forward = 0;
  let strafe = 0;
  let bobPhase = 0;
  let movingNow = false;
  let bob = 0;

  return {
    setInput: (nextForward, nextStrafe) => {
      forward = Math.min(Math.max(nextForward, -1), 1);
      strafe = Math.min(Math.max(nextStrafe, -1), 1);
    },
    look: (deltaX, deltaY) => {
      yaw = Math.min(Math.max(yaw + deltaX * LOOK_SENSITIVITY, -Math.PI), Math.PI);
      pitch = Math.min(
        Math.max(pitch - deltaY * LOOK_SENSITIVITY, -PITCH_LIMIT_RAD),
        PITCH_LIMIT_RAD,
      );
    },
    update: (deltaSeconds) => {
      const dt = Math.min(Math.max(deltaSeconds, 0), 0.05);
      const magnitude = Math.hypot(forward, strafe);
      movingNow = magnitude > 0.05;
      if (movingNow) {
        const normalized = Math.min(1, magnitude);
        const step = (WALK_SPEED_MPS * normalized * dt) / magnitude;
        const sin = Math.sin(yaw);
        const cos = Math.cos(yaw);
        // 前方为 -Z，向右为 +X
        x += (strafe * cos - forward * sin) * step;
        z += (-strafe * sin - forward * cos) * step;
        x = Math.min(Math.max(x, -BOUND_M), BOUND_M);
        z = Math.min(Math.max(z, -BOUND_M), BOUND_M);
        bobPhase += dt * 8.4;
        bob = Math.sin(bobPhase) * 0.035;
      } else {
        bob *= 0.9;
      }
    },
    nearestStation: () => {
      let best: SurfaceStation | null = null;
      let bestDistance = SURFACE_NEAR_RADIUS_M;
      for (const station of SURFACE_STATIONS) {
        const distance = Math.hypot(station.xM - x, station.zM - z);
        if (distance < bestDistance) {
          best = station;
          bestDistance = distance;
        }
      }
      return best;
    },
    reset: () => {
      x = 0;
      z = 4;
      yaw = 0;
      pitch = 0;
      forward = 0;
      strafe = 0;
      bobPhase = 0;
      bob = 0;
      movingNow = false;
    },
    teleportTo: (xM, zM) => {
      x = Math.min(Math.max(xM, -BOUND_M), BOUND_M);
      z = Math.min(Math.max(zM + 1.8, -BOUND_M), BOUND_M);
      const dx = xM - x;
      const dz = zM - z;
      if (Math.hypot(dx, dz) > 0.01) {
        yaw = Math.atan2(-dx, -dz);
      }
      pitch = 0;
      bob = 0;
      movingNow = false;
    },
    positionX: () => x,
    positionZ: () => z,
    yawRad: () => yaw,
    pitchRad: () => pitch,
    bobM: () => bob,
    moving: () => movingNow,
  };
}
