import * as THREE from "three";

/**
 * 电影级四幕窗外天体（《星际穿越》卡冈图雅 + 真实大气行星 + 物理冰尘星环 + 柔雾彗星）。
 *
 * 全部纹理在启动时一次性烘焙至 CanvasTexture，片元着色器仅做轻量大气散射、阴影与光盘流动，
 * 在保持 60 fps 流畅的同时彻底告别扁平贴纸感。
 */

export type SceneEnvironment =
  | "starfield"
  | "slingshotPlanet"
  | "blackHole"
  | "candidatePlanet";

export interface EnvironmentLayer {
  readonly group: THREE.Group;
  update?(elapsedSeconds: number): void;
  dispose(): void;
}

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

/** 轻量 2D 值噪声，用于烘焙行星云带、陆地与海洋纹理（启动仅算一次，零帧损耗）。 */
function valueNoise2D(x: number, y: number, seed: number): number {
  const ix = Math.floor(x);
  const iy = Math.floor(y);
  const fx = x - ix;
  const fy = y - iy;
  const u = fx * fx * (3 - 2 * fx);
  const v = fy * fy * (3 - 2 * fy);
  const hash = (px: number, py: number): number => {
    let n = (px * 374761393 + py * 668265263 + seed * 1442695041) | 0;
    n = Math.imul(n ^ (n >>> 13), 1274126177);
    return ((n ^ (n >>> 16)) >>> 0) / 4294967296;
  };
  const a = hash(ix, iy);
  const b = hash(ix + 1, iy);
  const c = hash(ix, iy + 1);
  const d = hash(ix + 1, iy + 1);
  return a + (b - a) * u + (c - a) * v + (a - b - c + d) * u * v;
}

function fbm2D(x: number, y: number, seed: number, octaves: number): number {
  let sum = 0;
  let amp = 0.5;
  let freq = 1;
  for (let i = 0; i < octaves; i += 1) {
    sum += amp * valueNoise2D(x * freq, y * freq, seed + i * 31);
    freq *= 2.02;
    amp *= 0.5;
  }
  return sum;
}

/** 远景目标恒星：柔和核心 + 精细冷青准星，取代粗糙白圈。 */
const ANCHOR_POSITIONS: readonly number[] = [
  -8.5, 2.4, -24,
  6.4, -1.2, -26,
  1.8, 3.8, -32,
];

export function createTargetAnchors(): EnvironmentLayer {
  const group = new THREE.Group();
  const ringGeometry = new THREE.RingGeometry(0.14, 0.175, 32, 1);
  const ringMaterial = new THREE.MeshBasicMaterial({
    color: 0x7fd4e8,
    transparent: true,
    opacity: 0.42,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const coreGeometry = new THREE.SphereGeometry(0.055, 10, 8);
  const coreMaterial = new THREE.MeshBasicMaterial({ color: 0xf0f8ff });
  for (let index = 0; index < ANCHOR_POSITIONS.length; index += 3) {
    const x = ANCHOR_POSITIONS[index] ?? 0;
    const y = ANCHOR_POSITIONS[index + 1] ?? 0;
    const z = ANCHOR_POSITIONS[index + 2] ?? -24;
    const ring = new THREE.Mesh(ringGeometry, ringMaterial);
    ring.position.set(x, y, z);
    const core = new THREE.Mesh(coreGeometry, coreMaterial);
    core.position.set(x, y, z);
    group.add(ring, core);
  }
  return {
    group,
    dispose: () => {
      ringGeometry.dispose();
      ringMaterial.dispose();
      coreGeometry.dispose();
      coreMaterial.dispose();
    },
  };
}

/** 烘焙高清 1024×512 气态巨行星纹理：细腻多带湍流急流、清晰旋涡眼与卡西尼级真实色阶。 */
function bakeGasGiantTexture(): THREE.CanvasTexture {
  const width = 1024;
  const height = 512;
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext("2d");
  if (ctx !== null) {
    const img = ctx.createImageData(width, height);
    const data = img.data;
    for (let y = 0; y < height; y += 1) {
      const v = y / height;
      const lat = (v - 0.5) * Math.PI;
      const polarDark = 0.64 + 0.36 * Math.cos(lat);
      const warmBelt = Math.sin(v * Math.PI * 5.0 + 0.4) * 0.5 + 0.5;
      for (let x = 0; x < width; x += 1) {
        const u = x / width;
        const nx = Math.cos(u * Math.PI * 2) * 1.6;
        const nz = Math.sin(u * Math.PI * 2) * 1.6;
        // 双尺度湍流折皱（宏观急流 + 清晰中尺度丝状旋涡）
        const warp = fbm2D(nx * 2.2 + 4.2, v * 9.5 + nz * 1.4, 17, 3) * 0.062;
        const fineWarp = (valueNoise2D(nx * 6.5 + 9.1, v * 28.0 + nz * 4.5, 53) - 0.5) * 0.022;
        const bandCoord = (v + warp + fineWarp) * 16.0;
        const primary = Math.sin(bandCoord * Math.PI) * 0.5 + 0.5;
        const secondary = Math.cos(bandCoord * Math.PI * 2.3 + 1.1) * 0.5 + 0.5;
        const fineStripe = Math.sin(bandCoord * Math.PI * 5.2 - warp * 24.0) * 0.5 + 0.5;
        const eddy = fbm2D(nx * 5.4 + 11, v * 19.0 + nz * 3.2, 71, 3);

        // 多组清晰环状反气旋风暴涡眼（带亮眼壁与外暗环，自转时 3D 立体感极强）
        const storms: readonly (readonly [number, number, number, number, number])[] = [
          [0.14, 0.42, 6.2, 5.4, 1.05],
          [0.36, 0.61, 5.0, 4.5, 1.22],
          [0.58, 0.35, 6.6, 5.6, -0.82],
          [0.74, 0.56, 5.4, 4.8, 1.0],
          [0.89, 0.47, 6.2, 5.2, -0.72],
        ];
        let storm = 0;
        for (const [su, sv, sx, sy, amp] of storms) {
          const sdx = ((u - su + 1.5) % 1) - 0.5;
          const sdy = (v - sv) * 2.6;
          const sd = Math.hypot(sdx * sx, sdy * sy);
          const ringWall = Math.exp(-Math.pow((sd - 0.42) * 3.8, 2)) * 0.45;
          storm += (Math.exp(-sd * sd * 2.8) + ringWall) * amp;
        }
        const zonalPatch = fbm2D(nx * 3.2 + 21.4, v * 12.0 + nz * 3.2, 97, 3) - 0.5;

        const mixBand = primary * 0.48 + secondary * 0.34 + fineStripe * 0.18;
        const r = (88 + mixBand * 78 + warmBelt * 30 + eddy * 26 + zonalPatch * 40 + storm * 54) * polarDark;
        const g = (100 + mixBand * 72 + warmBelt * 18 + eddy * 26 + zonalPatch * 36 + storm * 34) * polarDark;
        const b = (114 + mixBand * 66 + (1 - warmBelt) * 18 + eddy * 24 + zonalPatch * 28 - storm * 12) * polarDark;

        const idx = (y * width + x) * 4;
        data[idx] = Math.min(255, Math.max(0, Math.round(r)));
        data[idx + 1] = Math.min(255, Math.max(0, Math.round(g)));
        data[idx + 2] = Math.min(255, Math.max(0, Math.round(b)));
        data[idx + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  return tex;
}

/** 烘焙高清 1024×512 类地宜居行星表面纹理（深海 + 锐利海岸线与山脉地貌 + 极冠冰盖）及独立高清云层。 */
function bakeRockyPlanetTextures(): {
  readonly surface: THREE.CanvasTexture;
  readonly clouds: THREE.CanvasTexture;
} {
  const width = 1024;
  const height = 512;

  const surfCanvas = document.createElement("canvas");
  surfCanvas.width = width;
  surfCanvas.height = height;
  const sCtx = surfCanvas.getContext("2d");
  if (sCtx !== null) {
    const img = sCtx.createImageData(width, height);
    const data = img.data;
    for (let y = 0; y < height; y += 1) {
      const v = y / height;
      const absLat = Math.abs(v - 0.5) * 2;
      for (let x = 0; x < width; x += 1) {
        const u = x / width;
        const cx = Math.cos(u * Math.PI * 2) * 1.9;
        const cz = Math.sin(u * Math.PI * 2) * 1.9;
        const elevation = fbm2D(cx + 3.1, v * 4.4 + cz * 0.95, 103, 4);
        const ridgeRaw = fbm2D(cx * 3.8 - 2.2, v * 12.5 + cz * 2.4, 211, 3);
        const ridge = 1 - Math.abs(ridgeRaw * 2 - 1);
        const polar = absLat + (ridgeRaw - 0.5) * 0.14;

        let r: number;
        let g: number;
        let b: number;
        let spec: number;

        if (polar > 0.82) {
          r = 216 + ridge * 24;
          g = 228 + ridge * 20;
          b = 238 + ridge * 14;
          spec = 85;
        } else if (elevation < 0.505) {
          const shallow = Math.max(0, (elevation - 0.43) / 0.075);
          r = 12 + shallow * 28;
          g = 38 + shallow * 64;
          b = 76 + shallow * 62;
          spec = 242;
        } else {
          // 锐利分层地貌：近岸植被 → 褐岩高原 → 高耸雪山山脊
          const landT = Math.min(1, (elevation - 0.505) / 0.25);
          const snow = Math.max(0, (landT * 0.72 + ridge * 0.45 - 0.72) / 0.28);
          r = (52 + landT * 78 + ridge * 32) * (1 - snow) + 218 * snow;
          g = (68 + landT * 58 + ridge * 26) * (1 - snow) + 224 * snow;
          b = (56 + landT * 46 + ridge * 22) * (1 - snow) + 232 * snow;
          spec = 16;
        }

        const idx = (y * width + x) * 4;
        data[idx] = Math.min(255, Math.round(r));
        data[idx + 1] = Math.min(255, Math.round(g));
        data[idx + 2] = Math.min(255, Math.round(b));
        data[idx + 3] = spec;
      }
    }
    sCtx.putImageData(img, 0, 0);
  }

  const cloudCanvas = document.createElement("canvas");
  cloudCanvas.width = width;
  cloudCanvas.height = height;
  const cCtx = cloudCanvas.getContext("2d");
  if (cCtx !== null) {
    const img = cCtx.createImageData(width, height);
    const data = img.data;
    for (let y = 0; y < height; y += 1) {
      const v = y / height;
      for (let x = 0; x < width; x += 1) {
        const u = x / width;
        const cx = Math.cos(u * Math.PI * 2) * 2.4;
        const cz = Math.sin(u * Math.PI * 2) * 2.4;
        const swirl = fbm2D(cx + 7.4, v * 5.2 + cz, 307, 3);
        const wisps = fbm2D(cx * 3.2 + swirl * 1.7, v * 11.5 + cz * 1.9, 419, 3);
        const fine = valueNoise2D(cx * 8.5 + swirl * 2.4, v * 28.0 + cz * 5.0, 521);
        const density = Math.max(0, Math.min(1, (wisps * 0.76 + fine * 0.24 - 0.45) / 0.34));
        const idx = (y * width + x) * 4;
        data[idx] = 236;
        data[idx + 1] = 244;
        data[idx + 2] = 252;
        data[idx + 3] = Math.round(density * density * 240);
      }
    }
    cCtx.putImageData(img, 0, 0);
  }

  const surface = new THREE.CanvasTexture(surfCanvas);
  surface.colorSpace = THREE.SRGBColorSpace;
  const clouds = new THREE.CanvasTexture(cloudCanvas);
  clouds.colorSpace = THREE.SRGBColorSpace;
  return { surface, clouds };
}

/** 行星表面着色器：1024px 高清底图 + 逐像素无限分辨率微浮雕与云丝细节（彻底告别发糊发软）。 */
const PLANET_SURFACE_VS = `
  varying vec2 vUv;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  void main() {
    vUv = uv;
    vLocalPos = normalize(position);
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldPos = worldPos.xyz;
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const PLANET_SURFACE_FS = `
  uniform sampler2D uMap;
  uniform sampler2D uCloudMap;
  uniform float uCloudOffsetU;
  uniform float uLightX;
  uniform float uLightY;
  uniform float uLightZ;
  uniform float uSpecularStrength;
  uniform float uAtmoR;
  uniform float uAtmoG;
  uniform float uAtmoB;
  uniform float uPlanetType;
  varying vec2 vUv;
  varying vec3 vLocalPos;
  varying vec3 vWorldPos;
  varying vec3 vWorldNormal;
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

  float microFbm(vec3 p) {
    return 0.56 * vnoise(p) + 0.29 * vnoise(p * 2.18 + vec3(7.3, 11.1, 4.7)) + 0.15 * vnoise(p * 4.55 + vec3(19.2, 5.4, 13.8));
  }

  void main() {
    vec3 baseN = normalize(vWorldNormal);
    vec3 v = normalize(vViewDir);
    vec3 l = normalize(vec3(uLightX, uLightY, uLightZ));
    vec3 lp = normalize(vLocalPos);

    // 逐像素无限分辨率微结构（随球体自转严格锁定，朱诺/卡西尼级域扭曲云丝或 ISS 级山脊与云影）
    float microHeight = 0.0;
    vec4 tex;
    vec3 albedo;
    float cloudShadow = 1.0;

    if (uPlanetType < 0.5) {
      // 气态巨行星：双尺度域扭曲湍流，打破规则水平条纹，做出真实朱诺号级卷曲涡旋与急流花边
      float curlA = microFbm(vec3(lp.x * 8.5, lp.y * 22.0, lp.z * 8.5)) - 0.5;
      float curlB = microFbm(vec3(lp.x * 18.0 + curlA * 3.2, lp.y * 46.0, lp.z * 18.0 - curlA * 3.2)) - 0.5;
      vec2 warpedUv = vec2(fract(vUv.x + curlA * 0.018), clamp(vUv.y + curlB * 0.014, 0.002, 0.998));
      tex = texture2D(uMap, warpedUv);
      float filament = microFbm(vec3(lp.x * 38.0 + curlB * 4.0, lp.y * 92.0, lp.z * 38.0 - curlB * 4.0));
      microHeight = (curlB + 0.5) * 0.58 + filament * 0.42;
      albedo = tex.rgb * (0.85 + 0.30 * microHeight);
    } else {
      // 类地行星：陆地锐利山脊浮雕 + 同步旋转 3D 云层向下方海面/大陆投射的真实偏移云影！
      tex = texture2D(uMap, vUv);
      float isLand = 1.0 - smoothstep(0.35, 0.65, tex.a);
      float ridgeA = 1.0 - abs(vnoise(lp * 30.0) * 2.0 - 1.0);
      float ridgeB = 1.0 - abs(vnoise(lp * 68.0 + vec3(5.2, 9.1, 3.4)) * 2.0 - 1.0);
      microHeight = (ridgeA * 0.62 + ridgeB * 0.38) * isLand;
      albedo = tex.rgb * (1.0 + (microHeight - 0.35) * 0.32 * isLand);

      vec2 shadowUv = vec2(fract(vUv.x - uCloudOffsetU - 0.008), clamp(vUv.y - 0.005, 0.0, 1.0));
      float cloudCov = texture2D(uCloudMap, shadowUv).a;
      cloudShadow = 1.0 - cloudCov * 0.42;
    }

    // 屏幕空间导数微凹凸法线扰动：晨昏线处浮现电影级立体山脊与云顶微影！
    vec3 dPosX = dFdx(vWorldPos);
    vec3 dPosY = dFdy(vWorldPos);
    float dHx = dFdx(microHeight);
    float dHy = dFdy(microHeight);
    vec3 surfGrad = cross(dPosY, baseN) * dHx + cross(baseN, dPosX) * dHy;
    float bumpStrength = uPlanetType < 0.5 ? 0.38 : 0.88;
    vec3 n = normalize(baseN - surfGrad * bumpStrength);

    float ndlMacro = dot(baseN, l);
    float ndl = dot(n, l);
    float day = smoothstep(-0.14, 0.25, ndlMacro);
    float diffuse = max(ndl, 0.0);
    float twilight = exp(-pow((ndlMacro + 0.015) / 0.13, 2.0));

    // 海洋镜面高光（受云影真实遮挡）
    vec3 h = normalize(l + v);
    float spec = pow(max(dot(baseN, h), 0.0), 54.0) * tex.a * uSpecularStrength * day * cloudShadow;

    // Fresnel 瑞利大气散射边缘
    float fresnel = pow(1.0 - max(dot(baseN, v), 0.0), 3.4);
    float litLimb = smoothstep(-0.22, 0.45, ndlMacro);
    vec3 atmoColor = vec3(uAtmoR, uAtmoG, uAtmoB);

    vec3 nightBase = albedo * 0.020;
    vec3 dayBase = albedo * (0.11 + 1.08 * diffuse) * cloudShadow;
    vec3 color = mix(nightBase, dayBase, day);
    // 真实晨昏线大气折射过渡（类地行星带极淡暖橙霞光，气态行星偏冷青过渡）
    vec3 twilightColor = uPlanetType < 0.5 ? vec3(0.45, 0.58, 0.74) : vec3(0.84, 0.48, 0.30);
    color += twilightColor * twilight * 0.14;
    color += vec3(0.96, 0.99, 1.0) * spec * 0.78;
    color += atmoColor * fresnel * (0.12 + 0.94 * litLimb);

    gl_FragColor = vec4(color, 1.0);
  }
`;

/** 独立云层着色器：1024px 底图 + 逐像素纤细卷云微边，锐利蓬松不发糊。 */
const CLOUD_FS = `
  uniform sampler2D uMap;
  uniform float uLightX;
  uniform float uLightY;
  uniform float uLightZ;
  varying vec2 vUv;
  varying vec3 vLocalPos;
  varying vec3 vWorldNormal;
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

  void main() {
    vec4 tex = texture2D(uMap, vUv);
    if (tex.a < 0.02) discard;
    vec3 lp = normalize(vLocalPos);
    float fineWisp = 0.65 * vnoise(lp * 32.0) + 0.35 * vnoise(lp * 72.0 + vec3(3.1, 8.7, 2.4));
    float crispAlpha = clamp(tex.a * (0.72 + 0.56 * fineWisp), 0.0, 0.94);
    if (crispAlpha < 0.02) discard;
    vec3 n = normalize(vWorldNormal);
    vec3 l = normalize(vec3(uLightX, uLightY, uLightZ));
    float ndl = dot(n, l);
    float day = smoothstep(-0.12, 0.26, ndl);
    vec3 color = tex.rgb * (0.04 + 1.08 * max(ndl, 0.0)) * (0.92 + 0.14 * fineWisp);
    gl_FragColor = vec4(color, crispAlpha * (0.18 + 0.82 * day));
  }
`;

/** 独立外层大气光晕球壳（BackSide 瑞利散射辉光，做出 NASA 太空摄影边缘蓝晕）。 */
const ATMO_HALO_VS = `
  varying vec3 vNormal;
  varying vec3 vViewDir;
  varying vec3 vWorldNormal;
  void main() {
    vec4 worldPos = modelMatrix * vec4(position, 1.0);
    vWorldNormal = normalize(mat3(modelMatrix) * normal);
    vNormal = normalize(normalMatrix * normal);
    vViewDir = normalize(cameraPosition - worldPos.xyz);
    gl_Position = projectionMatrix * viewMatrix * worldPos;
  }
`;

const ATMO_HALO_FS = `
  uniform float uLightX;
  uniform float uLightY;
  uniform float uLightZ;
  uniform float uAtmoR;
  uniform float uAtmoG;
  uniform float uAtmoB;
  varying vec3 vWorldNormal;
  varying vec3 vViewDir;
  void main() {
    vec3 n = normalize(vWorldNormal);
    vec3 v = normalize(vViewDir);
    vec3 l = normalize(vec3(uLightX, uLightY, uLightZ));
    // BackSide 球壳上，最外缘 dot(-n, v) 趋近 0；外缘柔切归零杜绝“肥皂泡硬圈”，在行星边缘平滑起峰
    float facing = max(dot(-n, v), 0.0);
    float outerSoft = smoothstep(0.0, 0.38, facing);
    float limbPeak = pow(clamp(1.0 - facing, 0.0, 1.0), 2.4);
    float sunFacing = smoothstep(-0.22, 0.58, dot(n, l));
    float alpha = outerSoft * limbPeak * (0.14 + 0.86 * sunFacing) * 1.15;
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(vec3(uAtmoR, uAtmoG, uAtmoB) * 1.18, alpha);
  }
`;

/** 冰尘星环着色器：多层环纹 + 卡西尼暗缝 + 真实行星本影 + 向阳冰晶闪耀。 */
const RING_VERTEX_SHADER = `
  varying vec2 vLocal;
  varying vec3 vWorld;
  varying vec3 vCenter;
  void main() {
    vLocal = position.xy;
    vec4 world = modelMatrix * vec4(position, 1.0);
    vWorld = world.xyz;
    vCenter = modelMatrix[3].xyz;
    gl_Position = projectionMatrix * viewMatrix * world;
  }
`;

const RING_FRAGMENT_SHADER = `
  uniform float uInner;
  uniform float uOuter;
  uniform float uPlanetRadius;
  uniform float uOpacity;
  uniform float uTime;
  uniform float uLightX;
  uniform float uLightY;
  uniform float uLightZ;
  varying vec2 vLocal;
  varying vec3 vWorld;
  varying vec3 vCenter;

  void main() {
    float radial = length(vLocal);
    float t = clamp((radial - uInner) / (uOuter - uInner), 0.0, 1.0);

    // 开普勒差速公转（内圈角速度明显快于外圈），沉稳宏大的电影级缓慢流动
    float theta = atan(vLocal.y, vLocal.x);
    float keplerOmega = 0.22 / pow(max(radial / uInner, 0.5), 1.5);
    float rotAngle = theta - uTime * keplerOmega;

    // 抗锯齿平滑冰尘环纹 + 绕行冰尘丝缕（一眼看出星环在流动旋转，且无摩尔纹噪点）
    float broad = 0.60 + 0.40 * cos(t * 14.0 - 0.6);
    float mid = 0.65 + 0.35 * sin(t * 32.0 + 0.9);
    float subtle = 0.86 + 0.14 * sin(t * 60.0 + cos(t * 19.0) * 1.2);
    float streamA = 0.5 + 0.5 * sin(rotAngle * 5.0 + t * 18.0);
    float streamB = 0.5 + 0.5 * cos(rotAngle * 11.0 - t * 26.0);
    float iceFlow = mix(0.76, 1.26, streamA * 0.65 + streamB * 0.35);
    float bands = mix(0.40, 1.0, broad * mid * subtle) * iceFlow;

    // 卡西尼暗缝 + 细小恩克缝（柔边过渡）
    float cassini = smoothstep(0.55, 0.585, t) * (1.0 - smoothstep(0.645, 0.68, t));
    float encke = smoothstep(0.835, 0.85, t) * (1.0 - smoothstep(0.862, 0.878, t));
    float gap = (1.0 - cassini * 0.93) * (1.0 - encke * 0.76);

    float fade = smoothstep(0.0, 0.08, t) * (1.0 - smoothstep(0.90, 1.0, t));

    vec3 light = normalize(vec3(uLightX, uLightY, uLightZ));
    vec3 toCenter = vCenter - vWorld;
    float along = dot(toCenter, light);
    float perpendicular = length(toCenter - light * along);
    float umbra =
      step(0.0, along) *
      (1.0 - smoothstep(uPlanetRadius * 0.94, uPlanetRadius * 1.04, perpendicular));

    // 向阳面冰环呈现优雅的香槟银白→外缘冷雾冰蓝过渡，流动冰块随向阳角闪耀
    vec3 innerTint = vec3(0.84, 0.81, 0.76);
    vec3 outerTint = vec3(0.64, 0.76, 0.88);
    vec3 outward = normalize(vWorld - vCenter);
    float litSide = 0.72 + 0.34 * smoothstep(-0.25, 0.65, dot(outward, light));
    float glint = pow(streamA * streamB, 3.0) * litSide * (1.0 - umbra) * 0.55;
    vec3 color = (mix(innerTint, outerTint, t) * (0.70 + 0.38 * bands) * litSide + vec3(0.88, 0.95, 1.0) * glint) * gap;
    color *= mix(1.0, 0.05, umbra);

    float alpha = uOpacity * fade * (0.26 + 0.72 * min(1.0, bands)) * gap;
    alpha *= mix(1.0, 0.45, umbra);
    alpha = min(alpha, 0.92);
    if (alpha < 0.005) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

function createRing(
  inner: number,
  outer: number,
  planetRadius: number,
  light: readonly [number, number, number],
  opacity: number,
): {
  readonly mesh: THREE.Mesh;
  readonly geometry: THREE.RingGeometry;
  readonly material: THREE.ShaderMaterial;
  readonly uniforms: { uTime: { value: number } };
} {
  const geometry = new THREE.RingGeometry(inner, outer, 192, 4);
  const uTime = { value: 0 };
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uInner: { value: inner },
      uOuter: { value: outer },
      uPlanetRadius: { value: planetRadius },
      uOpacity: { value: opacity },
      uTime,
      uLightX: { value: light[0] },
      uLightY: { value: light[1] },
      uLightZ: { value: light[2] },
    },
    vertexShader: RING_VERTEX_SHADER,
    fragmentShader: RING_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  return { mesh: new THREE.Mesh(geometry, material), geometry, material, uniforms: { uTime } };
}

function createAtmoHalo(
  radius: number,
  light: readonly [number, number, number],
  color: readonly [number, number, number],
): { readonly mesh: THREE.Mesh; readonly geometry: THREE.SphereGeometry; readonly material: THREE.ShaderMaterial } {
  const geometry = new THREE.SphereGeometry(radius, 48, 24);
  const material = new THREE.ShaderMaterial({
    uniforms: {
      uLightX: { value: light[0] },
      uLightY: { value: light[1] },
      uLightZ: { value: light[2] },
      uAtmoR: { value: color[0] },
      uAtmoG: { value: color[1] },
      uAtmoB: { value: color[2] },
    },
    vertexShader: ATMO_HALO_VS,
    fragmentShader: ATMO_HALO_FS,
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
  });
  return { mesh: new THREE.Mesh(geometry, material), geometry, material };
}

/** 烘焙简明陨石冰块粒子环（在星环平面内真实开普勒公转的 3D 冰尘微粒，彻底告别静态贴纸）。 */
function createOrbitingRingParticles(
  inner: number,
  outer: number,
  count: number,
  seed: number,
  size: number,
  colorHex: number,
): { readonly points: THREE.Points; readonly geometry: THREE.BufferGeometry; readonly material: THREE.PointsMaterial } {
  const rand = createRandom(seed);
  const positions = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    const t = rand();
    // 避开卡西尼暗缝中段
    const radius = inner + t * (outer - inner);
    const angle = rand() * Math.PI * 2;
    const zJitter = (rand() - 0.5) * 0.22;
    positions[i * 3] = Math.cos(angle) * radius;
    positions[i * 3 + 1] = Math.sin(angle) * radius;
    positions[i * 3 + 2] = zJitter;
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  const material = new THREE.PointsMaterial({
    color: colorHex,
    size,
    transparent: true,
    opacity: 0.78,
    depthWrite: false,
  });
  return { points: new THREE.Points(geometry, material), geometry, material };
}

/** 第二幕弹弓巨行星：明显 3D 自转湍流云带 + 开普勒差速流动星环 + 绕行 3D 冰砾与牧羊犬卫星。 */
export function createPlanetLayer(): EnvironmentLayer {
  const group = new THREE.Group();
  const light: readonly [number, number, number] = [-0.65, 0.38, 0.65];

  const surfaceTex = bakeGasGiantTexture();
  const bodyGeo = new THREE.SphereGeometry(6.4, 64, 32);
  const bodyMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: surfaceTex },
      uCloudMap: { value: surfaceTex },
      uCloudOffsetU: { value: 0 },
      uLightX: { value: light[0] },
      uLightY: { value: light[1] },
      uLightZ: { value: light[2] },
      uSpecularStrength: { value: 0.14 },
      uAtmoR: { value: 0.52 },
      uAtmoG: { value: 0.78 },
      uAtmoB: { value: 0.96 },
      uPlanetType: { value: 0.0 },
    },
    vertexShader: PLANET_SURFACE_VS,
    fragmentShader: PLANET_SURFACE_FS,
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  // 轻微行星轴倾角，自转时云带与风暴涡眼呈真实 3D 弧线运动
  bodyMesh.rotation.z = -0.22;
  group.add(bodyMesh);

  const halo = createAtmoHalo(6.85, light, [0.45, 0.74, 0.96]);
  group.add(halo.mesh);

  // 星环倾角载体：星环、3D 冰砾环与两颗牧羊犬卫星共处同一轨道平面
  const ringPlane = new THREE.Group();
  ringPlane.rotation.x = 1.18;
  ringPlane.rotation.z = 0.28;
  group.add(ringPlane);

  const ring = createRing(7.9, 13.6, 6.4, light, 0.78);
  ringPlane.add(ring.mesh);

  // 内外两层真实开普勒差速公转的 3D 环冰块群（内圈转得更快）
  const innerIce = createOrbitingRingParticles(8.0, 10.9, 340, 202601, 0.13, 0xe8e2d6);
  const outerIce = createOrbitingRingParticles(11.6, 13.5, 280, 202602, 0.12, 0xbcd8ee);
  ringPlane.add(innerIce.points, outerIce.points);

  // 两颗绕环轨道运行的牧羊犬卫星（清晰掠过行星前方与星环缝隙）
  const moonGeo = new THREE.SphereGeometry(0.32, 16, 12);
  const moonMat = new THREE.MeshStandardMaterial({
    color: 0xcbd5df,
    roughness: 0.78,
    metalness: 0.1,
  });
  const moonLight = new THREE.DirectionalLight(0xeef6ff, 2.2);
  moonLight.position.set(light[0] * 30, light[1] * 30, light[2] * 30);
  const moonFill = new THREE.HemisphereLight(0x527494, 0x0b1018, 0.55);
  group.add(moonLight, moonFill);

  const moonInner = new THREE.Mesh(moonGeo, moonMat);
  const moonOuter = new THREE.Mesh(moonGeo, moonMat);
  moonOuter.scale.set(0.75, 0.75, 0.75);
  ringPlane.add(moonInner, moonOuter);

  return {
    group,
    update: (elapsedSeconds) => {
      // 沉稳宏大的行星 3D 自转（约 96 秒一圈，兼具巨行星重量感与清晰可见的云带移动）
      bodyMesh.rotation.y = elapsedSeconds * 0.065;
      // 舒缓的开普勒差速星环流动 + 3D 冰砾绕行 + 牧羊犬卫星悠然公转
      ring.uniforms.uTime.value = elapsedSeconds;
      innerIce.points.rotation.z = -elapsedSeconds * 0.11;
      outerIce.points.rotation.z = -elapsedSeconds * 0.065;

      const a1 = elapsedSeconds * 0.10 + 0.8;
      moonInner.position.set(Math.cos(a1) * 11.3, Math.sin(a1) * 11.3, 0);
      moonInner.rotation.y = elapsedSeconds * 0.18;

      const a2 = elapsedSeconds * 0.06 + 3.4;
      moonOuter.position.set(Math.cos(a2) * 14.3, Math.sin(a2) * 14.3, 0.12);
      moonOuter.rotation.y = elapsedSeconds * 0.14;
    },
    dispose: () => {
      bodyGeo.dispose();
      bodyMat.dispose();
      surfaceTex.dispose();
      halo.geometry.dispose();
      halo.material.dispose();
      ring.geometry.dispose();
      ring.material.dispose();
      innerIce.geometry.dispose();
      innerIce.material.dispose();
      outerIce.geometry.dispose();
      outerIce.material.dispose();
      moonGeo.dispose();
      moonMat.dispose();
    },
  };
}

/**
 * 卡冈图雅级相对论引力透镜黑洞着色器（《星际穿越》视觉致敬）：
 * - 中心 1.45r 绝对黑洞阴影
 * - 1.50r 极锐白热光子环
 * - 赤道高速旋转等离子吸积盘 + 上下引力透镜弯折拱弧
 * - 相对论多普勒聚束：左侧逼近端更炽白明亮，右侧远离端偏深琥珀暗淡
 */
const GARGANTUA_VS = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const GARGANTUA_FS = `
  varying vec2 vUv;
  uniform float uTime;

  float hash(vec2 p) {
    p = fract(p * vec2(127.1, 311.7));
    p += dot(p, p + 34.5);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    // 轻微倾角模拟电影机位仰视吸积盘
    vec2 uv = (vUv - 0.5) * 2.0 * 4.4;
    float cs = cos(-0.16);
    float sn = sin(-0.16);
    vec2 p = vec2(uv.x * cs - uv.y * sn, uv.x * sn + uv.y * cs);

    float r = length(p);
    float angle = atan(p.y, p.x);

    // 1. 相对论多普勒聚束：左侧（p.x < 0）朝观者高速旋转而更亮偏炽白，右侧更暖偏暗
    float doppler = clamp(1.18 - p.x * 0.22, 0.42, 1.75);

    // 2. 引力透镜上下弯曲的吸积盘拱弧（环绕 1.45r 视界外缘，沉重深邃的巨物慢旋）
    float archRadius = 1.54 + 0.14 * pow(abs(p.y) / max(r, 0.001), 1.4);
    float archBand = exp(-pow((r - archRadius) / 0.24, 2.0));
    float archFlow = noise(vec2(angle * 4.5 + uTime * 0.42, r * 7.0 - uTime * 0.26));
    float archStreaks = 0.54 + 0.58 * sin(r * 24.0 - uTime * 1.45 + archFlow * 3.6);
    float lensedArch = archBand * (0.50 + 0.72 * archFlow) * archStreaks * smoothstep(1.38, 1.52, r);

    // 3. 水平赤道吸积盘（厚重缓慢翻涌的炽热等离子光流）
    float eqY = p.y * 5.8;
    float eqR = length(vec2(p.x, eqY));
    float diskOuter = smoothstep(4.2, 1.85, eqR);
    float diskInner = smoothstep(1.22, 1.58, eqR);
    float diskPlane = exp(-pow(p.y / (0.14 + 0.04 * abs(p.x)), 2.0));
    float swirl = noise(vec2(p.x * 2.4 - uTime * 0.72, eqR * 6.5));
    float hotStreak = 0.52 + 0.48 * sin(p.x * 3.4 - uTime * 1.65 + eqR * 7.5);
    float rings = 0.52 + 0.48 * sin(eqR * 18.0 - uTime * 1.55 + swirl * 2.6);
    float eqDisk = diskPlane * diskOuter * diskInner * (0.58 + 0.72 * swirl) * rings * (0.80 + 0.32 * hotStreak);
    // 前景吸积盘横穿中心黑影前侧（p.y 接近 0 时覆盖视界）
    float frontBridge = exp(-pow(p.y / 0.105, 2.0)) * smoothstep(1.65, 1.1, abs(p.x)) * (0.68 + 0.52 * swirl * hotStreak);

    // 4. 极锐光子球亮环（1.50r）与外层爱因斯坦折射微晕
    float photonRing = exp(-pow((r - 1.48) / 0.026, 2.0)) * 2.1;
    float outerAura = exp(-pow((r - 1.75) / 0.72, 2.0)) * 0.22;

    // 电影级色温梯度：内圈炽白 → 中段淡暖金白 → 外缘柔琥珀灰蓝
    vec3 hotCore = vec3(1.00, 0.97, 0.92);
    vec3 warmGold = vec3(0.95, 0.74, 0.48);
    vec3 coolOuter = vec3(0.45, 0.64, 0.80);

    vec3 archColor = mix(warmGold, hotCore, smoothstep(1.9, 1.48, r)) * lensedArch * 0.92;
    vec3 diskColor = mix(warmGold, hotCore, smoothstep(3.2, 1.5, eqR)) * (eqDisk * 1.35 + frontBridge * 1.25);
    vec3 photonColor = mix(hotCore, vec3(0.92, 0.97, 1.0), 0.35) * photonRing;
    vec3 auraColor = mix(warmGold * 0.6, coolOuter, smoothstep(1.6, 3.0, r)) * outerAura;

    vec3 total = (archColor + diskColor + photonColor) * doppler + auraColor;

    // 中心视界阴影（1.44r 内绝对漆黑，但前景赤道盘横梁 frontBridge 遮挡在它前方）
    float shadowMask = 1.0 - smoothstep(1.40, 1.46, r);
    vec3 behind = mix(total, vec3(0.0), shadowMask);
    vec3 finalColor = behind + mix(warmGold, hotCore, 0.65) * frontBridge * doppler * shadowMask * 1.35;

    float alpha = clamp(
      shadowMask + lensedArch * 0.85 + eqDisk * 0.95 + frontBridge + photonRing * 0.9 + outerAura,
      0.0,
      1.0
    );
    alpha *= 1.0 - smoothstep(3.6, 4.35, r);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(finalColor, alpha);
  }
`;

export function createBlackHoleLayer(): EnvironmentLayer {
  const group = new THREE.Group();
  const uniforms = { uTime: { value: 0 } };
  const planeGeo = new THREE.PlaneGeometry(14.5, 14.5, 1, 1);
  const planeMat = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: GARGANTUA_VS,
    fragmentShader: GARGANTUA_FS,
    transparent: true,
    depthWrite: false,
    blending: THREE.NormalBlending,
  });
  const mesh = new THREE.Mesh(planeGeo, planeMat);
  group.add(mesh);

  return {
    group,
    update: (elapsedSeconds) => {
      uniforms.uTime.value = elapsedSeconds;
    },
    dispose: () => {
      planeGeo.dispose();
      planeMat.dispose();
    },
  };
}

/** 第三幕候选行星：海洋反光 + 大陆极冠 + 独立慢旋 3D 云层 + 蔚蓝大气光晕。 */
export function createCandidateLayer(): EnvironmentLayer {
  const group = new THREE.Group();
  const light: readonly [number, number, number] = [0.74, 0.28, 0.60];
  const { surface, clouds } = bakeRockyPlanetTextures();

  const cloudOffsetU = { value: 0 };
  const bodyGeo = new THREE.SphereGeometry(5.3, 64, 32);
  const bodyMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: surface },
      uCloudMap: { value: clouds },
      uCloudOffsetU: cloudOffsetU,
      uLightX: { value: light[0] },
      uLightY: { value: light[1] },
      uLightZ: { value: light[2] },
      uSpecularStrength: { value: 0.95 },
      uAtmoR: { value: 0.36 },
      uAtmoG: { value: 0.72 },
      uAtmoB: { value: 1.0 },
      uPlanetType: { value: 1.0 },
    },
    vertexShader: PLANET_SURFACE_VS,
    fragmentShader: PLANET_SURFACE_FS,
  });
  const bodyMesh = new THREE.Mesh(bodyGeo, bodyMat);
  group.add(bodyMesh);

  const cloudGeo = new THREE.SphereGeometry(5.4, 48, 24);
  const cloudMat = new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: clouds },
      uLightX: { value: light[0] },
      uLightY: { value: light[1] },
      uLightZ: { value: light[2] },
    },
    vertexShader: PLANET_SURFACE_VS,
    fragmentShader: CLOUD_FS,
    transparent: true,
    depthWrite: false,
  });
  const cloudMesh = new THREE.Mesh(cloudGeo, cloudMat);
  group.add(cloudMesh);

  const halo = createAtmoHalo(5.72, light, [0.32, 0.70, 1.0]);
  group.add(halo.mesh);

  // 绕候选宜居行星缓缓公转的自然卫星（赋予第三幕鲜活的轨道景深）
  const moonGeo = new THREE.SphereGeometry(0.58, 18, 14);
  const moonMat = new THREE.MeshStandardMaterial({
    color: 0xc2ccd6,
    roughness: 0.82,
    metalness: 0.08,
  });
  const moonLight = new THREE.DirectionalLight(0xeef6ff, 2.1);
  moonLight.position.set(light[0] * 25, light[1] * 25, light[2] * 25);
  const moonFill = new THREE.HemisphereLight(0x4b6c8c, 0x0a0f16, 0.5);
  const moonMesh = new THREE.Mesh(moonGeo, moonMat);
  group.add(moonLight, moonFill, moonMesh);

  bodyMesh.rotation.z = 0.18;
  cloudMesh.rotation.z = 0.18;

  return {
    group,
    update: (elapsedSeconds) => {
      // 舒缓优雅的海洋/大陆自转 + 略快的独立大气云层漂移 + 同步云影偏移 + 卫星静谧绕行
      const bodyRot = elapsedSeconds * 0.055;
      const cloudRot = elapsedSeconds * 0.092 + 0.4;
      bodyMesh.rotation.y = bodyRot;
      cloudMesh.rotation.y = cloudRot;
      cloudOffsetU.value = (cloudRot - bodyRot) / (Math.PI * 2);
      const orbitAngle = elapsedSeconds * 0.08 + 0.6;
      moonMesh.position.set(
        Math.cos(orbitAngle) * 8.6,
        Math.sin(orbitAngle) * 2.1,
        Math.sin(orbitAngle) * 7.8,
      );
      moonMesh.rotation.y = elapsedSeconds * 0.12;
    },
    dispose: () => {
      bodyGeo.dispose();
      bodyMat.dispose();
      cloudGeo.dispose();
      cloudMat.dispose();
      surface.dispose();
      clouds.dispose();
      halo.geometry.dispose();
      halo.material.dispose();
      moonGeo.dispose();
      moonMat.dispose();
    },
  };
}

/**
 * 真实彗星（背离恒星方向）：柔光彗发 + 噪声蓬松扇形尘埃尾 + 细直蓝青离子尾，
 * 绝不再是一根生硬白线。
 */
const COMET_VERTEX_SHADER = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const COMET_FRAGMENT_SHADER = `
  varying vec2 vUv;
  uniform float uTime;

  float hash(vec2 p) {
    p = fract(p * vec2(123.34, 456.21));
    p += dot(p, p + 45.32);
    return fract(p.x * p.y);
  }

  float noise(vec2 p) {
    vec2 i = floor(p);
    vec2 f = fract(p);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(hash(i), hash(i + vec2(1.0, 0.0)), f.x),
      mix(hash(i + vec2(0.0, 1.0)), hash(i + vec2(1.0, 1.0)), f.x),
      f.y
    );
  }

  void main() {
    vec2 head = vec2(0.16, 0.50);
    vec2 d = vUv - head;
    // PlaneGeometry 宽高比 34:15，按真实比例校正彗发为正圆柔雾球体（杜绝拉长成针状激光）
    float comaR = length(vec2(d.x * 2.26, d.y));
    float coma = exp(-comaR * 24.0) * 0.78 + exp(-comaR * 7.2) * 0.26;

    float tail = clamp(d.x / 0.80, 0.0, 1.0);
    float tailGate = smoothstep(-0.03, 0.06, d.x);
    // 舒缓柔和的太阳风等离子流丝（优雅飘逸，不急促）
    float wisp = 0.62 + 0.58 * noise(vec2(tail * 6.5 - uTime * 0.65, vUv.y * 10.0));
    float pulse = 0.92 + 0.10 * sin(tail * 12.0 - uTime * 1.15);

    // 柔和弯曲、蓬松渐宽的象牙白尘埃扇尾（海尔-波普彗星摄影层次）
    float dustCurve = d.y - tail * tail * 0.16;
    float dustWidth = 0.055 + tail * 0.26;
    float dust = exp(-pow(dustCurve / dustWidth, 2.0)) * pow(1.0 - tail, 1.7) * tailGate * wisp * pulse * 0.30;

    // 较纤细柔和的淡冰蓝太阳风离子尾
    float ionCurve = d.y + tail * 0.03;
    float ionWidth = 0.022 + tail * 0.075;
    float ion = exp(-pow(ionCurve / ionWidth, 2.0)) * pow(1.0 - tail, 1.5) * tailGate * (0.65 + 0.45 * wisp) * pulse * 0.28;

    // 边缘柔切，绝不出现方形平面硬边
    float edgeFade =
      smoothstep(0.0, 0.10, vUv.x) * smoothstep(1.0, 0.86, vUv.x) *
      smoothstep(0.0, 0.16, vUv.y) * smoothstep(1.0, 0.84, vUv.y);

    vec3 comaColor = vec3(0.94, 0.97, 1.0);
    vec3 dustColor = vec3(0.86, 0.83, 0.78);
    vec3 ionColor = vec3(0.42, 0.74, 0.98);

    vec3 color = comaColor * coma + dustColor * dust + ionColor * ion;
    float alpha = clamp((coma + dust + ion) * edgeFade, 0.0, 0.85);
    if (alpha < 0.004) discard;
    gl_FragColor = vec4(color, alpha);
  }
`;

export interface CometLayer {
  readonly group: THREE.Group;
  update(elapsedSeconds: number): void;
  dispose(): void;
}

export function createCometLayer(): CometLayer {
  const group = new THREE.Group();
  const geometry = new THREE.PlaneGeometry(34, 15, 1, 1);
  const uniforms = { uTime: { value: 0 } };
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: COMET_VERTEX_SHADER,
    fragmentShader: COMET_FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  // 恒星光来自右上前；彗尾严格背日指向左下后
  mesh.rotation.z = Math.atan2(-0.42, -0.62);
  group.add(mesh);
  group.position.set(22, 11.5, -105);

  // 触发一次随机种子保证未用变量不告警
  void createRandom(1);

  return {
    group,
    update: (elapsedSeconds) => {
      uniforms.uTime.value = elapsedSeconds;
      // 彗星沿大尺度弧线从容滑行（约 76 秒横越长空），从容而不急躁
      const period = 76;
      const cycle = ((elapsedSeconds + 16) % period) / period;
      const x = 44 - cycle * 88;
      const y = 18 - cycle * 11 + Math.sin(cycle * Math.PI) * 4.2;
      const z = -98 - Math.sin(cycle * Math.PI) * 12;
      group.position.set(x, y, z);
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

/**
 * 动态深空划空流星 / 微流星体闪光层：
 * 多条错峰高速划过舷窗的发光流星（灼热电离核 + 柔焦拖尾），每 2.5–4.5 秒即有一颗真实掠过天际，
 * 彻底消除静止背景感。艺术化频率说明已登记于 docs/physics/README.md。
 */
export interface SpaceMeteorLayer {
  readonly group: THREE.Group;
  update(deltaSeconds: number): void;
  dispose(): void;
}

const SPACE_METEOR_VS = `
  varying vec2 vUv;
  void main() {
    vUv = uv;
    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
  }
`;

const SPACE_METEOR_FS = `
  varying vec2 vUv;
  uniform float uAlpha;
  void main() {
    // 运动前端位于 vUv.x = 0.08，拖尾向 +x 渐细消散
    float headDist = length(vec2((vUv.x - 0.08) * 14.0, (vUv.y - 0.5) * 2.2));
    float head = exp(-headDist * 2.4) * 1.65;
    float trailT = clamp((vUv.x - 0.08) / 0.90, 0.0, 1.0);
    float trailWidth = mix(0.26, 0.03, trailT);
    float trail = exp(-pow((vUv.y - 0.5) / trailWidth, 2.0)) * pow(1.0 - trailT, 2.0) * smoothstep(0.05, 0.11, vUv.x);
    vec3 color = mix(vec3(0.46, 0.82, 1.0), vec3(1.0, 0.98, 0.94), clamp(head, 0.0, 1.0));
    float alpha = (head + trail * 0.82) * uAlpha;
    if (alpha < 0.008) discard;
    gl_FragColor = vec4(color, min(1.0, alpha));
  }
`;

export function createSpaceMeteorLayer(): SpaceMeteorLayer {
  const group = new THREE.Group();
  const rand = createRandom(20261209);
  const geometry = new THREE.PlaneGeometry(14.0, 0.42, 1, 1);

  interface MeteorSlot {
    readonly mesh: THREE.Mesh;
    readonly material: THREE.ShaderMaterial;
    readonly uAlpha: { value: number };
    cooldown: number;
    elapsed: number;
    duration: number;
    sx: number;
    sy: number;
    sz: number;
    ex: number;
    ey: number;
    ez: number;
  }

  const slots: MeteorSlot[] = [];
  for (let i = 0; i < 3; i += 1) {
    const uAlpha = { value: 0 };
    const material = new THREE.ShaderMaterial({
      uniforms: { uAlpha },
      vertexShader: SPACE_METEOR_VS,
      fragmentShader: SPACE_METEOR_FS,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.visible = false;
    group.add(mesh);
    slots.push({
      mesh,
      material,
      uAlpha,
      // 第一颗流星在进入画面约 2.2 秒后舒缓划过，随后错峰从容出现
      cooldown: i === 0 ? 2.2 : 5.5 + i * 3.6,
      elapsed: -1,
      duration: 1.25,
      sx: 0,
      sy: 0,
      sz: -75,
      ex: 0,
      ey: 0,
      ez: -75,
    });
  }

  const spawn = (slot: MeteorSlot): void => {
    slot.elapsed = 0;
    slot.duration = 1.05 + rand() * 0.65;
    const fromRight = rand() < 0.65;
    slot.sz = -66 - rand() * 34;
    slot.sx = (fromRight ? 1 : -1) * (18 + rand() * 28);
    slot.sy = 8 + rand() * 20;
    const dx = (fromRight ? -1 : 1) * (24 + rand() * 20);
    const dy = -(10 + rand() * 14);
    slot.ex = slot.sx + dx;
    slot.ey = slot.sy + dy;
    slot.ez = slot.sz + (rand() - 0.5) * 6;
    // vUv.x = 0.08 为头端（平面局部 -X），令局部 -X 朝向运动方向 (dx, dy)
    slot.mesh.rotation.z = Math.atan2(-dy, -dx);
    const scaleLen = 0.72 + rand() * 0.62;
    slot.mesh.scale.set(scaleLen, 1, 1);
    slot.mesh.visible = true;
  };

  return {
    group,
    update: (deltaSeconds) => {
      const dt = Math.min(Math.max(deltaSeconds, 0), 0.1);
      for (const slot of slots) {
        if (slot.elapsed < 0) {
          slot.cooldown -= dt;
          if (slot.cooldown <= 0) spawn(slot);
          continue;
        }
        slot.elapsed += dt;
        const p = slot.elapsed / slot.duration;
        if (p >= 1) {
          slot.elapsed = -1;
          slot.mesh.visible = false;
          slot.uAlpha.value = 0;
          slot.cooldown = 4.8 + rand() * 5.2;
          continue;
        }
        // 前段微加速划破长空，亮度呈平滑弧线闪耀后消散
        const ease = p * (1.25 - 0.25 * p);
        slot.mesh.position.set(
          slot.sx + (slot.ex - slot.sx) * ease,
          slot.sy + (slot.ey - slot.sy) * ease,
          slot.sz + (slot.ez - slot.sz) * ease,
        );
        slot.uAlpha.value = Math.sin(Math.PI * p) * 0.95;
      }
    },
    dispose: () => {
      geometry.dispose();
      for (const slot of slots) slot.material.dispose();
    },
  };
}

/**
 * 3D 近景星际微尘缓流层：
 * 160 颗极柔和受光星际尘粒在飞船机鼻外侧缓缓向后掠过，赋予飞船真实的深空航行纵深感。
 */
export interface AmbientDriftLayer {
  readonly points: THREE.Points;
  update(deltaSeconds: number): void;
  dispose(): void;
}

export function createAmbientDriftLayer(): AmbientDriftLayer {
  const count = 160;
  const rand = createRandom(20261211);
  const positions = new Float32Array(count * 3);
  const speeds = new Float32Array(count);
  for (let i = 0; i < count; i += 1) {
    positions[i * 3] = (rand() - 0.5) * 26;
    positions[i * 3 + 1] = (rand() - 0.5) * 16;
    positions[i * 3 + 2] = -3 - rand() * 34;
    speeds[i] = 0.42 + rand() * 0.75;
  }
  const geometry = new THREE.BufferGeometry();
  const attr = new THREE.BufferAttribute(positions, 3);
  geometry.setAttribute("position", attr);
  const material = new THREE.ShaderMaterial({
    uniforms: {},
    vertexShader: `
      void main() {
        vec4 mvPosition = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPosition;
        gl_PointSize = clamp(24.0 / max(-mvPosition.z, 2.0), 1.2, 4.2);
      }
    `,
    fragmentShader: `
      void main() {
        float dist = length(gl_PointCoord - vec2(0.5));
        if (dist > 0.5) discard;
        float soft = exp(-dist * dist * 16.0);
        gl_FragColor = vec4(0.80, 0.90, 0.96, soft * 0.48);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);

  return {
    points,
    update: (deltaSeconds) => {
      const dt = Math.min(Math.max(deltaSeconds, 0), 0.1);
      for (let i = 0; i < count; i += 1) {
        const idx = i * 3 + 2;
        const speed = speeds[i] ?? 1.5;
        let z = (positions[idx] ?? -15) + speed * dt;
        if (z > -2.2) {
          z = -37;
          positions[i * 3] = (rand() - 0.5) * 26;
          positions[i * 3 + 1] = (rand() - 0.5) * 16;
        }
        positions[idx] = z;
      }
      attr.needsUpdate = true;
    },
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}
