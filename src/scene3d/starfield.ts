import * as THREE from "three";

/**
 * 电影级真实黑体色温星海。
 *
 * 11,000 颗多尺度星点 + 52 颗带四向光学衍射星芒的导航一等星，
 * 按真实恒星黑体辐射色温（O/B 冰蓝、A/F 钻白、G 暖白、K 浅金）自然分布，
 * 单个 Points 对象 = 1 次 draw call、0 三角形，兼顾极致璀璨与稳定 60 fps。
 */

export const BACKGROUND_HEX = 0x03050a;

const STAR_TOTAL = 11000;
const REFERENCE_STAR_COUNT = 52;
const BAND_FRACTION = 0.52;
const BAND_SPREAD_RAD = 0.28;

const NEAR_SHELL_FRACTION = 0.30;
const NEAR_SHELL_MIN = 75;
const NEAR_SHELL_MAX = 125;
const FAR_SHELL_MIN = 160;
const FAR_SHELL_MAX = 260;

const DRIFT_AMPLITUDE = 2.2;
const STAR_SEED = 20261130;
const MAGNITUDE_EXPONENT = 3.0;

const VERTEX_SHADER = `
attribute float aSize;
attribute float aAlpha;
attribute vec3 aColor;
attribute float aPhase;
attribute float aSpark;

uniform float uTime;
uniform float uPixelRatio;
uniform float uTwinkle;

varying vec3 vColor;
varying float vAlpha;
varying float vSpark;

void main() {
  vColor = aColor;
  vSpark = aSpark;
  float twinkleDepth = mix(0.08, 0.20, aSpark);
  float flicker = 1.0 - uTwinkle * twinkleDepth * (0.5 + 0.5 * sin(uTime * 1.9 + aPhase));
  vAlpha = aAlpha * flicker;

  vec4 viewPosition = modelViewMatrix * vec4(position, 1.0);
  gl_Position = projectionMatrix * viewPosition;
  float sizeScale = mix(1.0, 3.1, aSpark);
  gl_PointSize = clamp(
    aSize * sizeScale * uPixelRatio,
    1.0 * uPixelRatio,
    24.0 * uPixelRatio
  );
}
`;

const FRAGMENT_SHADER = `
varying vec3 vColor;
varying float vAlpha;
varying float vSpark;

void main() {
  vec2 offset = gl_PointCoord - vec2(0.5);
  float dist = length(offset);
  if (dist > 0.5) discard;

  // 锐利高亮星核 + 柔润空气光晕
  float core = mix(
    smoothstep(0.48, 0.12, dist),
    exp(-dist * 14.0) + exp(-dist * 4.5) * 0.28,
    vSpark
  );

  // 一等星精细四向光学衍射星芒（类似哈勃 / IMAX 镜头衍射）
  float spike = 0.0;
  if (vSpark > 0.5) {
    float hArm = exp(-abs(offset.y) * 95.0) * (1.0 - smoothstep(0.04, 0.48, abs(offset.x)));
    float vArm = exp(-abs(offset.x) * 95.0) * (1.0 - smoothstep(0.04, 0.48, abs(offset.y)));
    spike = (hArm + vArm) * 0.72;
  }

  float intensity = max(core, spike);
  // 星核中心略微过曝偏纯白，增强真实动态范围
  vec3 finalColor = mix(vColor, vec3(1.0), smoothstep(0.18, 0.0, dist) * (0.35 + 0.45 * vSpark));
  float alpha = vAlpha * intensity;
  if (alpha < 0.008) discard;
  gl_FragColor = vec4(finalColor, min(1.0, alpha));
}
`;

interface Rgb {
  readonly r: number;
  readonly g: number;
  readonly b: number;
}

interface Direction3 {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

export interface StarRecord {
  readonly unitX: number;
  readonly unitY: number;
  readonly unitZ: number;
  readonly radius: number;
  readonly sizePx: number;
  readonly alpha: number;
  readonly color: Rgb;
  readonly phase: number;
  readonly spark: boolean;
}

function hexToRgb(hex: number): Rgb {
  return {
    r: ((hex >> 16) & 0xff) / 255,
    g: ((hex >> 8) & 0xff) / 255,
    b: (hex & 0xff) / 255,
  };
}

// 真实恒星黑体光谱色温分布（O/B 蓝白 → A/F 纯白 → G 浅乳白 → K 微金）
const COLOR_OB_BLUE = hexToRgb(0xa6d2ff);
const COLOR_A_ICE = hexToRgb(0xd9ecff);
const COLOR_F_WHITE = hexToRgb(0xf7fbff);
const COLOR_G_IVORY = hexToRgb(0xfff1d6);
const COLOR_K_GOLD = hexToRgb(0xffd29d);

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

function normalizeDirection(x: number, y: number, z: number): Direction3 {
  const length = Math.hypot(x, y, z);
  if (length === 0) return { x: 0, y: 0, z: 1 };
  return { x: x / length, y: y / length, z: z / length };
}

function crossDirection(a: Direction3, b: Direction3): Direction3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

const BAND_NORMAL = normalizeDirection(0.24, 0.88, -0.41);
const BAND_HINT_U = crossDirection(BAND_NORMAL, { x: 0, y: 1, z: 0 });
const BAND_U = normalizeDirection(BAND_HINT_U.x, BAND_HINT_U.y, BAND_HINT_U.z);
const BAND_HINT_V = crossDirection(BAND_NORMAL, BAND_U);
const BAND_V = normalizeDirection(BAND_HINT_V.x, BAND_HINT_V.y, BAND_HINT_V.z);

function sampleUniformDirection(random: () => number): Direction3 {
  const z = random() * 2 - 1;
  const longitude = random() * Math.PI * 2;
  const ringRadius = Math.sqrt(Math.max(0, 1 - z * z));
  return {
    x: ringRadius * Math.cos(longitude),
    y: ringRadius * Math.sin(longitude),
    z,
  };
}

function sampleBandDirection(random: () => number): Direction3 {
  const longitude = random() * Math.PI * 2;
  const latitudeSeed = random() * 2 - 1;
  const latitude = latitudeSeed * Math.abs(latitudeSeed) * BAND_SPREAD_RAD;
  const cosLatitude = Math.cos(latitude);
  const sinLatitude = Math.sin(latitude);
  const alongU = cosLatitude * Math.cos(longitude);
  const alongV = cosLatitude * Math.sin(longitude);
  return normalizeDirection(
    BAND_U.x * alongU + BAND_V.x * alongV + BAND_NORMAL.x * sinLatitude,
    BAND_U.y * alongU + BAND_V.y * alongV + BAND_NORMAL.y * sinLatitude,
    BAND_U.z * alongU + BAND_V.z * alongV + BAND_NORMAL.z * sinLatitude,
  );
}

function pickStarColor(tint: number): Rgb {
  if (tint < 0.22) return COLOR_OB_BLUE;
  if (tint < 0.48) return COLOR_A_ICE;
  if (tint < 0.76) return COLOR_F_WHITE;
  if (tint < 0.91) return COLOR_G_IVORY;
  return COLOR_K_GOLD;
}

export function createStarRecords(): readonly StarRecord[] {
  const random = createRandom(STAR_SEED);
  const records: StarRecord[] = [];

  for (let index = 0; index < STAR_TOTAL; index += 1) {
    const direction =
      random() < BAND_FRACTION ? sampleBandDirection(random) : sampleUniformDirection(random);
    const isNearShell = random() < NEAR_SHELL_FRACTION;
    const radius = isNearShell
      ? NEAR_SHELL_MIN + random() * (NEAR_SHELL_MAX - NEAR_SHELL_MIN)
      : FAR_SHELL_MIN + random() * (FAR_SHELL_MAX - FAR_SHELL_MIN);

    const brightness = Math.pow(random(), MAGNITUDE_EXPONENT);
    const sizePx = (isNearShell ? 1.35 : 1.0) + brightness * (isNearShell ? 3.1 : 2.3);
    const alpha = (isNearShell ? 0.42 : 0.30) + brightness * (isNearShell ? 0.58 : 0.56);

    records.push({
      unitX: direction.x,
      unitY: direction.y,
      unitZ: direction.z,
      radius,
      sizePx,
      alpha,
      color: pickStarColor(random()),
      phase: random() * Math.PI * 2,
      spark: false,
    });
  }

  for (let index = 0; index < REFERENCE_STAR_COUNT; index += 1) {
    const direction =
      index < 18
        ? // 确保前向视野内始终有一批清晰可见的璀璨一等星
          normalizeDirection(
            (random() - 0.5) * 1.45,
            (random() - 0.5) * 0.95,
            -(0.75 + random() * 0.6),
          )
        : sampleUniformDirection(random);
    records.push({
      unitX: direction.x,
      unitY: direction.y,
      unitZ: direction.z,
      radius: NEAR_SHELL_MIN + random() * (NEAR_SHELL_MAX - NEAR_SHELL_MIN),
      sizePx: 3.1 + random() * 1.5,
      alpha: 0.92 + random() * 0.08,
      color: pickStarColor(random()),
      phase: random() * Math.PI * 2,
      spark: true,
    });
  }

  return records;
}

export function prefersReducedMotion(): boolean {
  if (typeof window.matchMedia !== "function") return false;
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/** 限制 DPR 上限 1.5：高分屏锐度肉眼无损，像素着色负担立降 44%，彻底稳住 60 fps。 */
export function getCapPixelRatio(): number {
  const ratio = window.devicePixelRatio;
  const safeRatio = Number.isFinite(ratio) ? ratio : 1;
  return Math.min(Math.max(safeRatio, 1), 1.5);
}

function readElementSize(el: HTMLElement): { readonly width: number; readonly height: number } {
  return {
    width: Math.max(1, el.clientWidth),
    height: Math.max(1, el.clientHeight),
  };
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

function styleCanvas(canvas: HTMLCanvasElement): void {
  canvas.style.position = "absolute";
  canvas.style.top = "0";
  canvas.style.left = "0";
  canvas.style.width = "100%";
  canvas.style.height = "100%";
  canvas.style.display = "block";
  canvas.style.pointerEvents = "none";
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

function buildStarGeometry(stars: readonly StarRecord[]): THREE.BufferGeometry {
  const count = stars.length;
  const positions = new Float32Array(count * 3);
  const colors = new Float32Array(count * 3);
  const sizes = new Float32Array(count);
  const alphas = new Float32Array(count);
  const phases = new Float32Array(count);
  const sparks = new Float32Array(count);

  let index = 0;
  for (const star of stars) {
    positions[index * 3] = star.unitX * star.radius;
    positions[index * 3 + 1] = star.unitY * star.radius;
    positions[index * 3 + 2] = star.unitZ * star.radius;
    colors[index * 3] = star.color.r;
    colors[index * 3 + 1] = star.color.g;
    colors[index * 3 + 2] = star.color.b;
    sizes[index] = star.sizePx;
    alphas[index] = star.alpha;
    phases[index] = star.phase;
    sparks[index] = star.spark ? 1 : 0;
    index += 1;
  }

  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("aColor", new THREE.BufferAttribute(colors, 3));
  geometry.setAttribute("aSize", new THREE.BufferAttribute(sizes, 1));
  geometry.setAttribute("aAlpha", new THREE.BufferAttribute(alphas, 1));
  geometry.setAttribute("aPhase", new THREE.BufferAttribute(phases, 1));
  geometry.setAttribute("aSpark", new THREE.BufferAttribute(sparks, 1));
  return geometry;
}

export interface StarfieldLayer {
  readonly points: THREE.Points;
  readonly uniforms: {
    uTime: { value: number };
    uPixelRatio: { value: number };
    uTwinkle: { value: number };
  };
  dispose(): void;
}

export function createStarfieldLayer(): StarfieldLayer {
  const uniforms = {
    uTime: { value: 0 },
    uPixelRatio: { value: getCapPixelRatio() },
    uTwinkle: { value: prefersReducedMotion() ? 0 : 1 },
  };
  const geometry = buildStarGeometry(createStarRecords());
  const material = new THREE.ShaderMaterial({
    uniforms,
    vertexShader: VERTEX_SHADER,
    fragmentShader: FRAGMENT_SHADER,
    transparent: true,
    depthWrite: false,
    depthTest: true,
    blending: THREE.AdditiveBlending,
  });
  const points = new THREE.Points(geometry, material);
  return {
    points,
    uniforms,
    dispose: () => {
      geometry.dispose();
      material.dispose();
    },
  };
}

function mountWebGL(el: HTMLElement, probe: WebGL2Probe): (() => void) | null {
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

  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;

  const canvas = renderer.domElement;
  styleCanvas(canvas);
  el.appendChild(canvas);
  const restoreHostPositioning = applyHostPositioning(el);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(BACKGROUND_HEX);

  const camera = new THREE.PerspectiveCamera(58, 1, 0.1, 450);
  const starfield = createStarfieldLayer();
  scene.add(starfield.points);

  const reducedMotion = starfield.uniforms.uTwinkle.value === 0;
  let appliedPixelRatio = 0;

  const resize = (): void => {
    const { width, height } = readElementSize(el);
    const pixelRatio = getCapPixelRatio();
    if (pixelRatio !== appliedPixelRatio) {
      appliedPixelRatio = pixelRatio;
      renderer.setPixelRatio(pixelRatio);
      starfield.uniforms.uPixelRatio.value = pixelRatio;
    }
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.setSize(width, height);
    if (reducedMotion) renderer.render(scene, camera);
  };

  resize();

  let frameId = 0;
  const startMs = performance.now();

  const animate = (now: number): void => {
    const elapsedSeconds = (now - startMs) / 1000;
    starfield.uniforms.uTime.value = elapsedSeconds;
    camera.position.set(
      Math.sin(elapsedSeconds * 0.031) * DRIFT_AMPLITUDE,
      Math.sin(elapsedSeconds * 0.019 + 1.3) * DRIFT_AMPLITUDE * 0.6,
      Math.cos(elapsedSeconds * 0.024) * DRIFT_AMPLITUDE,
    );
    renderer.render(scene, camera);
    frameId = requestAnimationFrame(animate);
  };

  if (reducedMotion) {
    camera.position.set(0, 0, 0);
    renderer.render(scene, camera);
  } else {
    frameId = requestAnimationFrame(animate);
  }

  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(() => resize());
    observer.observe(el);
  } else {
    window.addEventListener("resize", resize);
  }

  return () => {
    cancelAnimationFrame(frameId);
    if (observer !== null) {
      observer.disconnect();
    } else {
      window.removeEventListener("resize", resize);
    }
    starfield.dispose();
    renderer.dispose();
    if (canvas.parentNode === el) el.removeChild(canvas);
    restoreHostPositioning();
  };
}

function rgbToCss(color: Rgb): string {
  const r = Math.round(color.r * 255);
  const g = Math.round(color.g * 255);
  const b = Math.round(color.b * 255);
  return `rgb(${r}, ${g}, ${b})`;
}

function mountCanvas2D(el: HTMLElement): () => void {
  const canvas = document.createElement("canvas");
  styleCanvas(canvas);
  el.appendChild(canvas);
  const restoreHostPositioning = applyHostPositioning(el);

  const context = canvas.getContext("2d");
  const stars = createStarRecords();

  const draw = (): void => {
    if (context === null) return;
    const { width, height } = readElementSize(el);
    const pixelRatio = getCapPixelRatio();
    canvas.width = Math.max(1, Math.round(width * pixelRatio));
    canvas.height = Math.max(1, Math.round(height * pixelRatio));
    context.setTransform(pixelRatio, 0, 0, pixelRatio, 0, 0);

    context.fillStyle = "#03050a";
    context.fillRect(0, 0, width, height);

    const centerX = width / 2;
    const centerY = height / 2;
    const focal = Math.min(width, height) * 0.85;

    for (const star of stars) {
      const depth = -star.unitZ;
      if (depth <= 0.15) continue;
      const screenX = centerX + (star.unitX / depth) * focal;
      const screenY = centerY - (star.unitY / depth) * focal;
      if (screenX < -4 || screenX > width + 4 || screenY < -4 || screenY > height + 4) {
        continue;
      }
      context.globalAlpha = star.alpha;
      context.fillStyle = rgbToCss(star.color);
      context.beginPath();
      context.arc(screenX, screenY, Math.max(0.5, star.sizePx * 0.5), 0, Math.PI * 2);
      context.fill();

      if (star.spark) {
        const arm = Math.max(4, star.sizePx * 2.4);
        context.strokeStyle = rgbToCss(star.color);
        context.lineWidth = 0.7;
        context.beginPath();
        context.moveTo(screenX - arm, screenY);
        context.lineTo(screenX + arm, screenY);
        context.moveTo(screenX, screenY - arm);
        context.lineTo(screenX, screenY + arm);
        context.stroke();
      }
    }
    context.globalAlpha = 1;
  };

  draw();

  let observer: ResizeObserver | null = null;
  if (typeof ResizeObserver !== "undefined") {
    observer = new ResizeObserver(() => draw());
    observer.observe(el);
  } else {
    window.addEventListener("resize", draw);
  }

  return () => {
    if (observer !== null) {
      observer.disconnect();
    } else {
      window.removeEventListener("resize", draw);
    }
    if (canvas.parentNode === el) el.removeChild(canvas);
    restoreHostPositioning();
  };
}

export function mount(el: HTMLElement): () => void {
  const probe = probeWebGL2();
  if (probe !== null) {
    const unmount = mountWebGL(el, probe);
    if (unmount !== null) return unmount;
    const loseContext = probe.context.getExtension("WEBGL_lose_context");
    if (loseContext !== null) loseContext.loseContext();
  }
  return mountCanvas2D(el);
}
