import * as THREE from "three";
import {
  SURFACE_STATIONS,
  type SurfaceStation,
  type SurfaceWalker,
} from "./surface";

/**
 * 第一人称 EVA 地表 3D 场景（冷路径异步分包）。
 *
 * 视觉：大气散射穹顶 + 边缘昏暗光球层与体积日冕恒星 + 环形山/远景山脊与微凹凸风化岩地形 +
 * 三座结构化无人着陆勘测站（S-01 重力塔 / S-02 质谱采样仪 / S-03 高增益信标）+
 * 散落岩棱、大气微尘与高空流星。
 * 仅在首次进入 EVA 时由 src/scene3d/index.ts 动态 import 加载，不占首屏主包体积；
 * 运动状态由 surface.ts 的 SurfaceWalker 纯状态机提供，3D 与 2D 降级共用。
 */

const EYE_HEIGHT_M = 1.62;

const SUN_X = 13;
const SUN_Y = 9.5;
const SUN_Z = -54;

export interface SurfaceScene {
  readonly group: THREE.Group;
  updateCamera(camera: THREE.PerspectiveCamera): void;
  /** 仅在行星地表推进：流星划痕、着陆站信号环与大气微尘更新。 */
  updateMeteors(deltaSeconds: number): void;
  walker: SurfaceWalker;
  dispose(): void;
}

const SUN_DIR_GLSL = "normalize(vec3(13.0, 9.5, -54.0))";

const SKY_VERTEX_SHADER = `
  varying vec3 vDir;
  void main() {
    vDir = normalize(position);
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SKY_FRAGMENT_SHADER = `
  varying vec3 vDir;
  void main() {
    vec3 dir = normalize(vDir);
    float up = clamp(dir.y, -0.2, 1.0);
    float horizon = exp(-abs(up) * 7.2);
    float sunAlign = max(dot(dir, ${SUN_DIR_GLSL}), 0.0);
    vec3 zenith = vec3(0.016, 0.026, 0.044);
    vec3 horizonCol = vec3(0.072, 0.128, 0.184);
    vec3 mie = vec3(0.26, 0.42, 0.56) * pow(sunAlign, 8.0) * (0.45 + 0.55 * horizon);
    gl_FragColor = vec4(mix(zenith, horizonCol, horizon * 0.92) + mie, 1.0);
  }
`;

const SUN_VERTEX_SHADER = `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    vec4 wp = modelMatrix * vec4(position, 1.0);
    vNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - wp.xyz);
    gl_Position = projectionMatrix * viewMatrix * wp;
  }
`;

const SUN_FRAGMENT_SHADER = `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    float mu = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
    float limb = pow(mu, 0.52);
    vec3 col = mix(vec3(0.58, 0.78, 0.92), vec3(0.96, 0.98, 1.0), limb) * (0.90 + 0.35 * limb);
    gl_FragColor = vec4(col, 1.0);
  }
`;

const CORONA_FRAGMENT_SHADER = `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  void main() {
    float mu = clamp(dot(normalize(vNormal), normalize(vViewDir)), 0.0, 1.0);
    float a = pow(mu, 3.6) * 0.62 + pow(mu, 1.8) * 0.18;
    vec3 col = mix(vec3(0.38, 0.66, 0.86), vec3(0.90, 0.96, 1.0), pow(mu, 2.5));
    gl_FragColor = vec4(col, a);
  }
`;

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

  float hash21(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float vnoise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
      mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec3 baseN = normalize(vNormal);
    vec2 uv = vWorld.xz;
    float h = vnoise(uv * 1.4) * 0.55 + vnoise(uv * 5.2) * 0.30 + vnoise(uv * 14.0) * 0.15;
    vec3 dPosX = dFdx(vWorld);
    vec3 dPosY = dFdy(vWorld);
    vec3 grad = cross(dPosY, baseN) * dFdx(h) + cross(baseN, dPosX) * dFdy(h);
    vec3 n = normalize(baseN - grad * 0.85);

    vec3 sunDir = ${SUN_DIR_GLSL};
    float diff = max(dot(n, sunDir), 0.0);
    vec3 viewDir = normalize(cameraPosition - vWorld);
    float spec = pow(max(dot(n, normalize(sunDir + viewDir)), 0.0), 22.0) * 0.18 * smoothstep(0.45, 0.85, h);

    vec3 strata = mix(vec3(0.048, 0.060, 0.076), vec3(0.145, 0.178, 0.218), smoothstep(0.22, 0.82, h));
    vec3 skyFill = vec3(0.040, 0.068, 0.095) * (0.4 + 0.6 * max(n.y, 0.0));
    vec3 base = strata * (0.24 + 0.96 * diff) + skyFill + vec3(0.60, 0.78, 0.92) * spec;

    float fog = smoothstep(14.0, 48.0, vDistance);
    gl_FragColor = vec4(mix(base, vec3(0.066, 0.114, 0.162), fog), 1.0);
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

    float diffuse = max(dot(n, ${SUN_DIR_GLSL}), 0.0);
    vec3 albedo = mix(vec3(0.068, 0.078, 0.090), vec3(0.205, 0.215, 0.224), smoothstep(0.2, 0.8, h));
    vec3 base = albedo * (0.24 + 1.15 * diffuse) + vec3(0.03, 0.05, 0.07);
    float fog = smoothstep(14.0, 44.0, vDistance);
    gl_FragColor = vec4(mix(base, vec3(0.066, 0.114, 0.162), fog), 1.0);
  }
`;

const CRATERS: readonly (readonly [number, number, number, number])[] = [
  [-11, 7, 4.2, 0.65],
  [12, 11, 4.6, 0.72],
  [-13, 21, 5.4, 0.85],
  [11, 24, 4.8, 0.75],
];

/** 局部平面坐标下的起伏、环形山与外围地平线山脊；与 perturbTerrain 保持一致。 */
function terrainHeightAtLocal(localX: number, localY: number): number {
  let height =
    Math.sin(localX * 0.21) * 0.52 +
    Math.cos(localY * 0.18) * 0.44 +
    Math.sin((localX + localY) * 0.39) * 0.16 +
    Math.cos(localX * 0.68 - localY * 0.54) * 0.07;

  for (const [cx, cy, radius, depth] of CRATERS) {
    const r = Math.hypot(localX - cx, localY - cy) / radius;
    if (r < 1.55) {
      const bowl = Math.exp(-r * r * 2.2) * depth;
      const rim = Math.exp(-Math.pow((r - 0.96) * 3.4, 2)) * depth * 0.38;
      height += rim - bowl;
    }
  }

  const distFromCenter = Math.hypot(localX, localY - 8);
  if (distFromCenter > 26) {
    const angle = Math.atan2(localY - 8, localX);
    const ridgeWave =
      0.62 +
      0.24 * Math.sin(angle * 5.0 + 0.8) +
      0.14 * Math.cos(angle * 11.0 - 0.4);
    height += (distFromCenter - 26) * 0.24 * ridgeWave;
  }
  return height;
}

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

/** 世界坐标取地形高度：平面绕 X 轴 -90° 后，局部 y 对应世界 -z。 */
function terrainHeightAt(x: number, z: number): number {
  return terrainHeightAtLocal(x, -z);
}

interface BeaconHandle {
  readonly group: THREE.Group;
  readonly pulseRing: THREE.Mesh;
  readonly pulseMat: THREE.MeshBasicMaterial;
  dispose(): void;
}

function createBeacon(
  station: SurfaceStation,
  shared: {
    readonly metalMat: THREE.MeshStandardMaterial;
    readonly kaptonMat: THREE.MeshStandardMaterial;
    readonly cyanMat: THREE.MeshBasicMaterial;
    readonly legGeo: THREE.CylinderGeometry;
    readonly footGeo: THREE.CylinderGeometry;
  },
): BeaconHandle {
  const group = new THREE.Group();
  group.position.set(station.xM, terrainHeightAt(station.xM, station.zM), station.zM);
  const geometries: { dispose(): void }[] = [];
  const materials: { dispose(): void }[] = [];

  for (let i = 0; i < 3; i += 1) {
    const angle = (i / 3) * Math.PI * 2 + 0.35;
    const leg = new THREE.Mesh(shared.legGeo, shared.metalMat);
    leg.position.set(Math.cos(angle) * 0.24, 0.20, Math.sin(angle) * 0.24);
    leg.rotation.order = "YXZ";
    leg.rotation.y = -angle;
    leg.rotation.z = 0.56;
    group.add(leg);

    const foot = new THREE.Mesh(shared.footGeo, shared.metalMat);
    foot.position.set(Math.cos(angle) * 0.38, 0.02, Math.sin(angle) * 0.38);
    group.add(foot);
  }

  const bodyGeo = new THREE.CylinderGeometry(0.18, 0.22, 0.28, 6);
  const body = new THREE.Mesh(bodyGeo, shared.metalMat);
  body.position.y = 0.38;
  group.add(body);
  geometries.push(bodyGeo);

  const foilGeo = new THREE.CylinderGeometry(0.19, 0.195, 0.11, 6);
  const foil = new THREE.Mesh(foilGeo, shared.kaptonMat);
  foil.position.y = 0.36;
  group.add(foil);
  geometries.push(foilGeo);

  if (station.id === "S-01") {
    const frameGeo = new THREE.BoxGeometry(0.03, 0.62, 0.03);
    for (const side of [-0.1, 0.1]) {
      const post = new THREE.Mesh(frameGeo, shared.metalMat);
      post.position.set(side, 0.80, 0);
      group.add(post);
    }
    const capGeo = new THREE.BoxGeometry(0.26, 0.04, 0.10);
    const cap = new THREE.Mesh(capGeo, shared.metalMat);
    cap.position.y = 1.12;
    group.add(cap);
    const beamGeo = new THREE.CylinderGeometry(0.015, 0.015, 0.58, 8);
    const beam = new THREE.Mesh(beamGeo, shared.cyanMat);
    beam.position.y = 0.80;
    group.add(beam);
    geometries.push(frameGeo, capGeo, beamGeo);
  } else if (station.id === "S-02") {
    const mastGeo = new THREE.CylinderGeometry(0.032, 0.04, 0.58, 8);
    const mast = new THREE.Mesh(mastGeo, shared.metalMat);
    mast.position.y = 0.78;
    group.add(mast);
    const tankGeo = new THREE.CylinderGeometry(0.055, 0.055, 0.24, 10);
    for (const side of [-0.11, 0.11]) {
      const tank = new THREE.Mesh(tankGeo, shared.kaptonMat);
      tank.position.set(side, 0.66, 0);
      group.add(tank);
    }
    const intakeGeo = new THREE.TorusGeometry(0.09, 0.018, 6, 16);
    const intake = new THREE.Mesh(intakeGeo, shared.cyanMat);
    intake.rotation.x = Math.PI / 2;
    intake.position.y = 1.04;
    group.add(intake);
    geometries.push(mastGeo, tankGeo, intakeGeo);
  } else {
    const mastGeo = new THREE.CylinderGeometry(0.03, 0.045, 1.56, 8);
    const mast = new THREE.Mesh(mastGeo, shared.metalMat);
    mast.position.y = 1.24;
    group.add(mast);
    // 用 openEnded 截锥充当高增益抛物面天线反射盘（斜仰望向星空与信号馈源）
    const dishGeo = new THREE.CylinderGeometry(0.28, 0.04, 0.11, 20, 1, true);
    const dishMat = new THREE.MeshStandardMaterial({
      color: 0x8ea4b8,
      metalness: 0.35,
      roughness: 0.38,
      side: THREE.DoubleSide,
    });
    const dish = new THREE.Mesh(dishGeo, dishMat);
    dish.position.set(0, 1.72, 0.06);
    dish.rotation.x = -0.62;
    dish.rotation.y = 0.36;
    group.add(dish);
    const feedGeo = new THREE.CylinderGeometry(0.012, 0.018, 0.22, 8);
    const feed = new THREE.Mesh(feedGeo, shared.cyanMat);
    feed.position.set(0.04, 1.78, 0.12);
    feed.rotation.x = 0.92;
    feed.rotation.y = 0.36;
    group.add(feed);
    const tipGeo = new THREE.SphereGeometry(0.06, 10, 8);
    const tip = new THREE.Mesh(tipGeo, shared.cyanMat);
    tip.position.y = 2.04;
    group.add(tip);
    geometries.push(mastGeo, dishGeo, feedGeo, tipGeo);
    materials.push(dishMat);
  }

  const ringInner = station.id === "S-01" ? 0.62 : 0.46;
  const ringOuter = station.id === "S-01" ? 0.78 : 0.60;
  const ringGeo = new THREE.RingGeometry(ringInner, ringOuter, 36, 1);
  const ringMat = new THREE.MeshBasicMaterial({
    color: 0x7fd4e8,
    transparent: true,
    opacity: 0.45,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const ring = new THREE.Mesh(ringGeo, ringMat);
  ring.rotation.x = -Math.PI / 2;
  ring.position.y = 0.04;
  group.add(ring);

  const pulseGeo = new THREE.RingGeometry(ringInner * 0.9, ringOuter * 1.05, 36, 1);
  const pulseMat = new THREE.MeshBasicMaterial({
    color: 0xbfe4ec,
    transparent: true,
    opacity: 0.35,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const pulseRing = new THREE.Mesh(pulseGeo, pulseMat);
  pulseRing.rotation.x = -Math.PI / 2;
  pulseRing.position.y = 0.05;
  group.add(pulseRing);

  geometries.push(ringGeo, pulseGeo);
  materials.push(ringMat, pulseMat);

  return {
    group,
    pulseRing,
    pulseMat,
    dispose: () => {
      for (const geometry of geometries) geometry.dispose();
      for (const material of materials) material.dispose();
    },
  };
}

function isClearOfLandmarks(x: number, z: number): boolean {
  if (Math.hypot(x, z - 4) < 2.8) return false;
  for (const station of SURFACE_STATIONS) {
    if (Math.hypot(x - station.xM, z - station.zM) < 2.3) return false;
  }
  return true;
}

export function createSurfaceScene(walker: SurfaceWalker): SurfaceScene {
  const group = new THREE.Group();

  const skyGeo = new THREE.SphereGeometry(96, 32, 16);
  const skyMat = new THREE.ShaderMaterial({
    vertexShader: SKY_VERTEX_SHADER,
    fragmentShader: SKY_FRAGMENT_SHADER,
    side: THREE.BackSide,
    depthWrite: false,
  });
  group.add(new THREE.Mesh(skyGeo, skyMat));

  const terrainGeometry = new THREE.PlaneGeometry(88, 88, 84, 84);
  perturbTerrain(terrainGeometry);
  const terrainMaterial = new THREE.ShaderMaterial({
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
    vertexShader: ROCK_VERTEX_SHADER,
    fragmentShader: ROCK_FRAGMENT_SHADER,
  });
  for (let index = 0; index < 22; index += 1) {
    const angle = (index / 22) * Math.PI * 2 + 0.35;
    const distance = 4.5 + (index % 6) * 3.4;
    const scale = 0.24 + ((index * 13) % 10) * 0.075;
    const rx = Math.cos(angle) * distance;
    const rz = Math.sin(angle) * distance - 8;
    if (!isClearOfLandmarks(rx, rz)) continue;
    const rock = new THREE.Mesh(rockGeometry, rockMaterial);
    rock.position.set(rx, terrainHeightAt(rx, rz) + scale * 0.28, rz);
    rock.scale.set(scale, scale * 0.72, scale * 1.18);
    rock.rotation.set(index * 0.7, index * 1.3, index * 0.4);
    group.add(rock);
  }

  const stationSun = new THREE.DirectionalLight(0xd9ecf7, 2.0);
  stationSun.position.set(SUN_X, SUN_Y, SUN_Z);
  const stationFill = new THREE.HemisphereLight(0x7ca2c2, 0x263442, 1.45);
  const stationFrontFill = new THREE.DirectionalLight(0x88b4d8, 0.85);
  stationFrontFill.position.set(-8, 6, 18);
  group.add(stationSun, stationFill, stationFrontFill);

  const metalMat = new THREE.MeshStandardMaterial({
    color: 0x6c7d8e,
    metalness: 0.32,
    roughness: 0.40,
  });
  const kaptonMat = new THREE.MeshStandardMaterial({
    color: 0xd49b42,
    metalness: 0.48,
    roughness: 0.34,
  });
  const cyanMat = new THREE.MeshBasicMaterial({ color: 0x9ef0ff });
  const legGeo = new THREE.CylinderGeometry(0.02, 0.024, 0.46, 6);
  const footGeo = new THREE.CylinderGeometry(0.06, 0.075, 0.03, 8);

  const beacons: BeaconHandle[] = [];
  for (const station of SURFACE_STATIONS) {
    const beacon = createBeacon(station, { metalMat, kaptonMat, cyanMat, legGeo, footGeo });
    group.add(beacon.group);
    beacons.push(beacon);
  }

  const sunGeometry = new THREE.SphereGeometry(2.6, 28, 16);
  const sunMaterial = new THREE.ShaderMaterial({
    vertexShader: SUN_VERTEX_SHADER,
    fragmentShader: SUN_FRAGMENT_SHADER,
  });
  const sun = new THREE.Mesh(sunGeometry, sunMaterial);
  sun.position.set(SUN_X, SUN_Y, SUN_Z);
  group.add(sun);

  const coronaGeo = new THREE.SphereGeometry(6.4, 24, 14);
  const coronaMat = new THREE.ShaderMaterial({
    vertexShader: SUN_VERTEX_SHADER,
    fragmentShader: CORONA_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const corona = new THREE.Mesh(coronaGeo, coronaMat);
  corona.position.set(SUN_X, SUN_Y, SUN_Z);
  group.add(corona);

  const starPositions = new Float32Array(320 * 3);
  for (let index = 0; index < 320; index += 1) {
    const a = Math.sin(index * 12.9898) * 43758.5453;
    const b = Math.sin(index * 78.233) * 24634.6345;
    starPositions[index * 3] = ((a - Math.floor(a)) * 2 - 1) * 68;
    starPositions[index * 3 + 1] = 8 + (b - Math.floor(b)) * 30;
    starPositions[index * 3 + 2] = -36 - ((a - Math.floor(a)) * 22 + (b - Math.floor(b)) * 16);
  }
  const starGeometry = new THREE.BufferGeometry();
  starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
  const starMaterial = new THREE.PointsMaterial({
    color: 0xcbe8f4,
    size: 0.11,
    transparent: true,
    opacity: 0.72,
    depthWrite: false,
  });
  group.add(new THREE.Points(starGeometry, starMaterial));

  const dustGroup = new THREE.Group();
  const dustCount = 90;
  const dustPositions = new Float32Array(dustCount * 3);
  for (let i = 0; i < dustCount; i += 1) {
    const ha = Math.sin(i * 41.3 + 1.7) * 9137.3;
    const hb = Math.cos(i * 73.9 + 2.3) * 5421.9;
    const hc = Math.sin(i * 19.1 + 4.9) * 3197.1;
    dustPositions[i * 3] = ((ha - Math.floor(ha)) * 2 - 1) * 18;
    dustPositions[i * 3 + 1] = 0.25 + (hb - Math.floor(hb)) * 4.5;
    dustPositions[i * 3 + 2] = 1 - (hc - Math.floor(hc)) * 28;
  }
  const dustGeo = new THREE.BufferGeometry();
  dustGeo.setAttribute("position", new THREE.BufferAttribute(dustPositions, 3));
  const dustMat = new THREE.PointsMaterial({
    color: 0x9ed8e8,
    size: 0.028,
    transparent: true,
    opacity: 0.24,
    depthWrite: false,
  });
  dustGroup.add(new THREE.Points(dustGeo, dustMat));
  group.add(dustGroup);

  /** 地表大气流星：高速亮白烧蚀核 + 渐变电离尾迹，只存在于有大气层的行星高空。 */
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

  let elapsed = 0;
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
    meteor.rotation.z = Math.atan2(meteorStartY - meteorEndY, meteorStartX - meteorEndX);
    meteor.visible = true;
  };

  const updateMeteors = (deltaSeconds: number): void => {
    const dt = Math.min(Math.max(deltaSeconds, 0), 0.1);
    elapsed += dt;
    const reduced = prefersReducedMotionValue();

    for (let i = 0; i < beacons.length; i += 1) {
      const b = beacons[i];
      if (b === undefined) continue;
      if (reduced) {
        b.pulseRing.scale.set(1, 1, 1);
        b.pulseMat.opacity = 0.25;
      } else {
        const phase = (elapsed * 0.55 + i * 0.33) % 1;
        const s = 1 + phase * 1.15;
        b.pulseRing.scale.set(s, s, 1);
        b.pulseMat.opacity = (1 - phase) * 0.45;
      }
    }

    if (!reduced) {
      dustGroup.position.x = Math.sin(elapsed * 0.22) * 0.65;
      dustGroup.position.y = Math.cos(elapsed * 0.35) * 0.14;
    }

    if (reduced) {
      meteor.visible = false;
      return;
    }
    if (meteorElapsedSeconds < 0) {
      meteorCooldownSeconds -= dt;
      if (meteorCooldownSeconds <= 0) spawnMeteor();
      return;
    }
    meteorElapsedSeconds += dt;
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
      skyGeo.dispose();
      skyMat.dispose();
      terrainGeometry.dispose();
      terrainMaterial.dispose();
      rockGeometry.dispose();
      rockMaterial.dispose();
      for (const beacon of beacons) beacon.dispose();
      metalMat.dispose();
      kaptonMat.dispose();
      cyanMat.dispose();
      legGeo.dispose();
      footGeo.dispose();
      sunGeometry.dispose();
      sunMaterial.dispose();
      coronaGeo.dispose();
      coronaMat.dispose();
      starGeometry.dispose();
      starMaterial.dispose();
      dustGeo.dispose();
      dustMat.dispose();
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
