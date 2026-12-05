import * as THREE from "three";

/**
 * 第一人称 EVA 地表探勘。
 *
 * 视觉：程序化起伏地表 + 低面数岩棱 + 冷灰雾化地平线 + 宿主星盘面与星野。
 * 三个勘测信标桩只做几何与冷白/淡青光，不使用任何实时动态光源。
 * 运动由 SurfaceWalker 纯状态机负责，3D 与 2D 降级共用。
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
const EYE_HEIGHT_M = 1.62;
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

export interface SurfaceScene {
  readonly group: THREE.Group;
  updateCamera(camera: THREE.PerspectiveCamera): void;
  /** 仅在行星地表推进：偶发流星划痕的计时与几何更新。 */
  updateMeteors(deltaSeconds: number): void;
  walker: SurfaceWalker;
  dispose(): void;
}

const TERRAIN_VERTEX_SHADER = `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vDistance;
  void main() {
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vNormal = normalize(mat3(modelMatrix) * normal);
    vec4 mv = viewMatrix * world;
    vDistance = length(mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const TERRAIN_FRAGMENT_SHADER = `
  varying vec3 vWorld;
  varying vec3 vNormal;
  varying float vDistance;
  void main() {
    vec3 n = normalize(vNormal);
    vec3 light = normalize(vec3(-0.42, 0.82, 0.38));
    float diffuse = clamp(dot(n, light), 0.0, 1.0);
    vec3 base = mix(vec3(0.044, 0.053, 0.065), vec3(0.118, 0.138, 0.162), diffuse);
    float ridge = sin(vWorld.x * 0.85) * sin(vWorld.z * 1.05) * 0.016;
    base += vec3(ridge, ridge * 1.1, ridge * 1.2);
    float fog = smoothstep(16.0, 44.0, vDistance);
    vec3 fogColor = vec3(0.052, 0.063, 0.075);
    gl_FragColor = vec4(mix(base, fogColor, fog), 1.0);
  }
`;

const ROCK_VERTEX_SHADER = `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying float vDistance;
  void main() {
    vLocalPos = position;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorldPos = world.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vec4 mv = viewMatrix * world;
    vDistance = length(mv.xyz);
    gl_Position = projectionMatrix * mv;
  }
`;

const ROCK_FRAGMENT_SHADER = `
  varying vec3 vWorldNormal;
  varying vec3 vWorldPos;
  varying vec3 vLocalPos;
  varying float vDistance;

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
        mix(hash31(i), hash31(i + vec3(1.0, 0.0, 0.0)), f.x),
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

  void main() {
    vec3 baseN = normalize(vWorldNormal);
    float h = 0.55 * (1.0 - abs(vnoise(vLocalPos * 4.5) * 2.0 - 1.0)) + 0.45 * vnoise(vLocalPos * 14.0);
    vec3 dPosX = dFdx(vWorldPos);
    vec3 dPosY = dFdy(vWorldPos);
    vec3 grad = cross(dPosY, baseN) * dFdx(h) + cross(baseN, dPosX) * dFdy(h);
    vec3 n = normalize(baseN - grad * 1.15);

    float diffuse = max(dot(n, normalize(vec3(-0.35, 0.88, 0.32))), 0.0);
    vec3 albedo = mix(vec3(0.065, 0.068, 0.074), vec3(0.185, 0.182, 0.176), smoothstep(0.2, 0.8, h));
    vec3 base = albedo * (0.18 + 1.15 * diffuse);
    float fog = smoothstep(15.0, 40.0, vDistance);
    gl_FragColor = vec4(mix(base, vec3(0.052, 0.063, 0.075), fog), 1.0);
  }
`;

function perturbTerrain(geometry: THREE.PlaneGeometry): void {
  const attribute = geometry.getAttribute("position");
  if (attribute === undefined) return;
  const array = attribute.array;
  for (let index = 0; index < array.length; index += 3) {
    const x = array[index] ?? 0;
    const y = array[index + 1] ?? 0;
    array[index + 2] = terrainHeightAtLocal(x, y);
  }
  attribute.needsUpdate = true;
  geometry.computeVertexNormals();
}

/** 局部平面坐标下的起伏；与 perturbTerrain 保持一致。 */
function terrainHeightAtLocal(localX: number, localY: number): number {
  return (
    Math.sin(localX * 0.22) * 0.55 +
    Math.cos(localY * 0.19) * 0.42 +
    Math.sin((localX + localY) * 0.41) * 0.18
  );
}

/** 世界坐标取地形高度：平面绕 X 轴 -90° 后，局部 y 对应世界 -z。 */
function terrainHeightAt(x: number, z: number): number {
  return terrainHeightAtLocal(x, -z);
}

function createBeacon(station: SurfaceStation): { group: THREE.Group; dispose: () => void } {
  const group = new THREE.Group();
  group.position.set(station.xM, terrainHeightAt(station.xM, station.zM), station.zM);
  const geometries: { dispose(): void }[] = [];
  const materials: { dispose(): void }[] = [];

  const poleHeight = station.id === "S-03" ? 2.1 : station.id === "S-02" ? 0.85 : 0.55;
  const poleGeometry = new THREE.BoxGeometry(0.06, poleHeight, 0.06);
  const poleMaterial = new THREE.MeshBasicMaterial({ color: 0x27303a });
  const pole = new THREE.Mesh(poleGeometry, poleMaterial);
  pole.position.y = poleHeight / 2;
  group.add(pole);
  geometries.push(poleGeometry);
  materials.push(poleMaterial);

  const ringGeometry = new THREE.RingGeometry(
    station.id === "S-01" ? 0.55 : 0.35,
    station.id === "S-01" ? 0.72 : 0.5,
    32,
    1,
  );
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0xbfe4ec,
    transparent: true,
    opacity: 0.5,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeometry, ringMaterial);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.03;
  group.add(ring);
  geometries.push(ringGeometry);
  materials.push(ringMaterial);

  const headGeometry = new THREE.SphereGeometry(0.075, 10, 6);
  const headMaterial = new THREE.MeshBasicMaterial({ color: 0xd9eef5 });
  const head = new THREE.Mesh(headGeometry, headMaterial);
  head.position.y = poleHeight;
  group.add(head);
  geometries.push(headGeometry);
  materials.push(headMaterial);

  return {
    group,
    dispose: () => {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}

export function createSurfaceScene(): SurfaceScene {
  const group = new THREE.Group();
  const walker = createSurfaceWalker();

  const terrainGeometry = new THREE.PlaneGeometry(64, 64, 52, 52);
  perturbTerrain(terrainGeometry);
  const terrainMaterial = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: TERRAIN_VERTEX_SHADER,
    fragmentShader: TERRAIN_FRAGMENT_SHADER,
  });
  const terrain = new THREE.Mesh(terrainGeometry, terrainMaterial);
  terrain.rotation.x = -Math.PI / 2;
  group.add(terrain);

  const rockGeometry = new THREE.IcosahedronGeometry(1, 2);
  const rockAttr = rockGeometry.getAttribute("position");
  if (rockAttr !== undefined) {
    const arr = rockAttr.array;
    for (let i = 0; i < arr.length; i += 3) {
      const vx = arr[i] ?? 0;
      const vy = arr[i + 1] ?? 0;
      const vz = arr[i + 2] ?? 0;
      const crag = 0.84 + Math.sin(vx * 4.2 + vy * 3.1) * 0.14 + Math.cos(vz * 5.7 - vx * 2.9) * 0.09;
      arr[i] = vx * crag;
      arr[i + 1] = vy * crag * 0.76;
      arr[i + 2] = vz * crag;
    }
    rockAttr.needsUpdate = true;
    rockGeometry.computeVertexNormals();
  }
  const rockMaterial = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: ROCK_VERTEX_SHADER,
    fragmentShader: ROCK_FRAGMENT_SHADER,
  });
  for (let index = 0; index < 11; index += 1) {
    const angle = (index / 11) * Math.PI * 2 + 0.4;
    const distance = 9 + (index % 4) * 3.2;
    const scale = 0.35 + ((index * 13) % 10) * 0.06;
    const rx = Math.cos(angle) * distance;
    const rz = Math.sin(angle) * distance;
    const rock = new THREE.Mesh(rockGeometry, rockMaterial);
    rock.position.set(rx, terrainHeightAt(rx, rz) + scale * 0.32, rz);
    rock.scale.set(scale, scale * 0.78, scale * 1.18);
    rock.rotation.set(index * 0.7, index * 1.3, index * 0.4);
    group.add(rock);
  }

  const stationDisposers: (() => void)[] = [];
  for (const station of SURFACE_STATIONS) {
    const beacon = createBeacon(station);
    group.add(beacon.group);
    stationDisposers.push(beacon.dispose);
  }

  // 宿主星盘面：冷白圆盘，不做暖色
  const sunGeometry = new THREE.SphereGeometry(3.4, 28, 14);
  const sunMaterial = new THREE.MeshBasicMaterial({ color: 0x9fb4bd });
  const sun = new THREE.Mesh(sunGeometry, sunMaterial);
  sun.position.set(13, 9, -52);
  group.add(sun);

  const starPositions = new Float32Array(300 * 3);
  for (let index = 0; index < 300; index += 1) {
    const a = Math.sin(index * 12.9898) * 43758.5453;
    const b = Math.sin(index * 78.233) * 24634.6345;
    starPositions[index * 3] = ((a - Math.floor(a)) * 2 - 1) * 60;
    starPositions[index * 3 + 1] = 6 + (b - Math.floor(b)) * 26;
    starPositions[index * 3 + 2] = -38 - ((a - Math.floor(a)) * 20 + (b - Math.floor(b)) * 14);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  const starMaterial = new THREE.PointsMaterial({
    color: 0xbfe4ec,
    size: 0.16,
    transparent: true,
    opacity: 0.7,
    depthWrite: false,
  });
  group.add(new THREE.Points(starGeometry, starMaterial));

  /**
   * 地表大气流星：高速亮白烧蚀核 + 渐变电离尾迹，只存在于有大气层的行星高空。
   */
  const meteorUniforms = { uAlpha: { value: 0 } };
  const meteorGeometry = new THREE.PlaneGeometry(7.2, 0.36, 1, 1);
  const meteorMaterial = new THREE.ShaderMaterial({
    uniforms: meteorUniforms,
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float uAlpha;
      void main() {
        // 头端在 vUv.x = 0.08（明亮电离核），尾端沿 +x 渐细消散
        float headDist = length((vUv - vec2(0.08, 0.5)) * vec2(1.0, 2.2));
        float head = exp(-headDist * 22.0) * 1.8;
        float trailT = clamp((vUv.x - 0.08) / 0.90, 0.0, 1.0);
        float trailWidth = mix(0.28, 0.04, trailT);
        float trail = exp(-pow((vUv.y - 0.5) / trailWidth, 2.0)) * pow(1.0 - trailT, 2.1) * step(0.06, vUv.x);
        vec3 color = mix(vec3(0.45, 0.80, 1.0), vec3(1.0, 0.99, 0.96), clamp(head, 0.0, 1.0));
        float a = (head + trail * 0.85) * uAlpha;
        if (a < 0.01) discard;
        gl_FragColor = vec4(color, min(1.0, a));
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const meteor = new THREE.Mesh(meteorGeometry, meteorMaterial);
  meteor.visible = false;
  group.add(meteor);

  let meteorCooldownSeconds = 1.2;
  let meteorElapsedSeconds = -1;
  let meteorDurationSeconds = 0.85;
  let meteorStartX = 0;
  let meteorStartY = 0;
  let meteorStartZ = 0;
  let meteorEndX = 0;
  let meteorEndY = 0;
  let meteorEndZ = 0;

  const spawnMeteor = (): void => {
    meteorElapsedSeconds = 0;
    meteorDurationSeconds = 0.65 + Math.random() * 0.45;
    meteorStartX = (Math.random() * 2 - 1) * 22;
    meteorStartY = 18 + Math.random() * 10;
    meteorStartZ = -28 - Math.random() * 18;
    meteorEndX = meteorStartX - (10 + Math.random() * 9);
    meteorEndY = meteorStartY - (6 + Math.random() * 5);
    meteorEndZ = meteorStartZ + 1 + Math.random() * 2;
    // vUv.x = 0.08 为前端（局部 -X），指向运动方向 (end - start)
    meteor.rotation.z = Math.atan2(meteorStartY - meteorEndY, meteorStartX - meteorEndX);
    meteor.visible = true;
  };

  const updateMeteors = (deltaSeconds: number): void => {
    if (prefersReducedMotionValue()) {
      meteor.visible = false;
      return;
    }
    if (meteorElapsedSeconds < 0) {
      meteorCooldownSeconds -= deltaSeconds;
      if (meteorCooldownSeconds <= 0) spawnMeteor();
      return;
    }
    meteorElapsedSeconds += deltaSeconds;
    const progress = meteorElapsedSeconds / meteorDurationSeconds;
    if (progress >= 1) {
      meteorElapsedSeconds = -1;
      meteor.visible = false;
      meteorUniforms.uAlpha.value = 0;
      meteorCooldownSeconds = 3.0 + Math.random() * 2.8;
      return;
    }
    meteor.position.set(
      meteorStartX + (meteorEndX - meteorStartX) * progress,
      meteorStartY + (meteorEndY - meteorStartY) * progress,
      meteorStartZ + (meteorEndZ - meteorStartZ) * progress,
    );
    meteorUniforms.uAlpha.value = Math.sin(Math.PI * progress);
  };

  return {
    group,
    walker,
    updateMeteors,
    updateCamera: (camera) => {
      const bob = prefersReducedMotionValue() ? 0 : walker.bobM();
      const ground = terrainHeightAt(walker.positionX(), walker.positionZ());
      camera.position.set(walker.positionX(), ground + EYE_HEIGHT_M + bob, walker.positionZ());
      camera.rotation.order = "YXZ";
      camera.rotation.set(walker.pitchRad(), walker.yawRad(), 0);
    },
    dispose: () => {
      terrainGeometry.dispose();
      terrainMaterial.dispose();
      rockGeometry.dispose();
      rockMaterial.dispose();
      for (const dispose of stationDisposers) dispose();
      sunGeometry.dispose();
      sunMaterial.dispose();
      starGeometry.dispose();
      starMaterial.dispose();
      meteorGeometry.dispose();
      meteorMaterial.dispose();
    },
  };
}

let reducedMotionCache: boolean | null = null;
function prefersReducedMotionValue(): boolean {
  if (reducedMotionCache !== null) return reducedMotionCache;
  reducedMotionCache =
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches;
  return reducedMotionCache;
}
