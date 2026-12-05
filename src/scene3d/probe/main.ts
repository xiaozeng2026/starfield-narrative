import * as THREE from "three";
import { EffectComposer } from "three/addons/postprocessing/EffectComposer.js";
import { RenderPass } from "three/addons/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/addons/postprocessing/UnrealBloomPass.js";
import { OutputPass } from "three/addons/postprocessing/OutputPass.js";

const MEASURE_SECONDS = 60;
const STAR_COUNT = 3000;

const appElement = document.getElementById("app");
const fpsElement = document.getElementById("fps");
const summaryElement = document.getElementById("summary");
const deviceElement = document.getElementById("device");
const fsButtonElement = document.getElementById("fs");

if (
  appElement === null ||
  fpsElement === null ||
  summaryElement === null ||
  deviceElement === null ||
  fsButtonElement === null
) {
  throw new Error("探针页面缺少必要的 DOM 节点");
}

const app: HTMLElement = appElement;
const fpsLabel: HTMLElement = fpsElement;
const summaryLabel: HTMLElement = summaryElement;
const deviceLabel: HTMLElement = deviceElement;
const fsButton: HTMLElement = fsButtonElement;

deviceLabel.textContent = navigator.userAgent;

const renderer = new THREE.WebGLRenderer({ antialias: true });
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
renderer.setSize(window.innerWidth, window.innerHeight);
// 关闭色调映射，保证 #0E1114 背景在 sRGB 往返后不被 ACES 拉偏
renderer.toneMapping = THREE.NoToneMapping;
app.appendChild(renderer.domElement);

const scene = new THREE.Scene();
scene.background = new THREE.Color(0x0e1114);

const camera = new THREE.PerspectiveCamera(
  50,
  window.innerWidth / window.innerHeight,
  0.1,
  500,
);

// 几何尺度：视界半径 r = 1.0（世界单位）
const HORIZON_R = 1.0;
const BLACK_RADIUS = 1.45 * HORIZON_R; // 0–1.45r 纯黑
const RING_INNER = 1.45 * HORIZON_R; // 环内缘
const RING_OUTER = 1.55 * HORIZON_R; // 环外缘：宽 0.1r，中心 1.5r（光子球）
const FADE_OUTER = 1.6 * HORIZON_R; // 1.6r 处收至透明

function fitCamera(): void {
  const aspect = window.innerWidth / window.innerHeight;
  const halfFovRad = (50 * Math.PI) / 360;
  // 竖屏时水平视野更窄，按最外缘 1.6r 留 15% 余量反推距离
  const requiredHalfWidth = FADE_OUTER * 1.15;
  const distance = Math.max(5, requiredHalfWidth / (Math.tan(halfFovRad) * aspect));
  camera.position.set(0, 0, distance);
  camera.lookAt(0, 0, 0);
}

fitCamera();

// 视界阴影：纯黑近黑，不给任何颜色；三角面 48×24×2 = 2304
const blackHoleMesh = new THREE.Mesh(
  new THREE.SphereGeometry(BLACK_RADIUS, 48, 24),
  new THREE.MeshBasicMaterial({ color: 0x000000 }),
);
scene.add(blackHoleMesh);

// 主亮环：中心 1.5r（光子球），宽 0.1r；冷白偏淡青，不占暖色
const ringMesh = new THREE.Mesh(
  new THREE.RingGeometry(RING_INNER, RING_OUTER, 128, 1),
  new THREE.MeshBasicMaterial({
    color: 0xd9eef5,
    transparent: true,
    opacity: 0.95,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  }),
);
scene.add(ringMesh);

// 环外衰减：1.55r → 1.6r 迅速收至透明
const ringFadeMesh = new THREE.Mesh(
  new THREE.RingGeometry(RING_OUTER, FADE_OUTER, 128, 1),
  new THREE.MeshBasicMaterial({
    color: 0xd9eef5,
    transparent: true,
    opacity: 0.18,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
    depthWrite: false,
  }),
);
scene.add(ringFadeMesh);

// 程序生成星点（Points，不产生三角面）
const starPositions = new Float32Array(STAR_COUNT * 3);
for (let index = 0; index < STAR_COUNT; index += 1) {
  const radius = 40 + Math.random() * 40;
  const theta = Math.random() * Math.PI * 2;
  const phi = Math.acos(2 * Math.random() - 1);
  starPositions[index * 3] = radius * Math.sin(phi) * Math.cos(theta);
  starPositions[index * 3 + 1] = radius * Math.sin(phi) * Math.sin(theta);
  starPositions[index * 3 + 2] = radius * Math.cos(phi);
}
const starGeometry = new THREE.BufferGeometry();
starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
const stars = new THREE.Points(
  starGeometry,
  new THREE.PointsMaterial({
    // 亮度压到原来的三成（0.7 → 0.21），且低于 bloom 阈值，不抢主体
    color: 0x7d8894,
    size: 0.3,
    sizeAttenuation: true,
    transparent: true,
    opacity: 0.21,
  }),
);
scene.add(stars);

// 单层 bloom：强度 0.18（原 0.5 的四成以内），阈值 0.6 只让亮环过曝
const composer = new EffectComposer(renderer);
composer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
composer.addPass(new RenderPass(scene, camera));
const bloomPass = new UnrealBloomPass(
  new THREE.Vector2(window.innerWidth, window.innerHeight),
  0.18,
  0.15,
  0.6,
);
composer.addPass(bloomPass);
composer.addPass(new OutputPass());

function resize(): void {
  const width = window.innerWidth;
  const height = window.innerHeight;
  camera.aspect = width / height;
  camera.updateProjectionMatrix();
  fitCamera();
  renderer.setSize(width, height);
  composer.setSize(width, height);
  bloomPass.setSize(width, height);
}

window.addEventListener("resize", resize);
window.addEventListener("orientationchange", resize);
document.addEventListener("fullscreenchange", resize);

fsButton.addEventListener("click", () => {
  if (document.fullscreenElement === null) {
    void document.documentElement.requestFullscreen();
  } else {
    void document.exitFullscreen();
  }
});

let lastFrameTime = performance.now();
let measuredSeconds = 0;
let measuredFrames = 0;
let windowSeconds = 0;
let windowFrames = 0;
let minFps = Number.POSITIVE_INFINITY;
let finished = false;

function animate(now: number): void {
  const deltaSeconds = (now - lastFrameTime) / 1000;
  lastFrameTime = now;

  if (!finished && deltaSeconds > 0) {
    measuredSeconds += deltaSeconds;
    measuredFrames += 1;
    windowSeconds += deltaSeconds;
    windowFrames += 1;

    if (windowSeconds >= 1) {
      const fps = windowFrames / windowSeconds;
      minFps = Math.min(minFps, fps);
      fpsLabel.textContent = `FPS ${fps.toFixed(1)}`;
      windowSeconds = 0;
      windowFrames = 0;
    }

    if (measuredSeconds >= MEASURE_SECONDS) {
      finished = true;
      const avgFps = measuredFrames / measuredSeconds;
      const minText = Number.isFinite(minFps) ? minFps.toFixed(1) : "--";
      summaryLabel.textContent = `AVG ${avgFps.toFixed(1)} | MIN ${minText} | ${MEASURE_SECONDS}s`;
      console.log(
        `[probe] avg=${avgFps.toFixed(2)} fps, min=${minText} fps, device=${navigator.userAgent}`,
      );
    } else {
      summaryLabel.textContent = `测量中 ${measuredSeconds.toFixed(1)} / ${MEASURE_SECONDS}s`;
    }
  }

  composer.render();
  requestAnimationFrame(animate);
}

requestAnimationFrame(animate);
