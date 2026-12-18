import { readFileSync, readdirSync, existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

/**
 * 大厂级构建产物质量与体积预算门禁：
 * 1. 验证 dist/index.html 仅引用相对路径（./assets/、./manifest.webmanifest），支持子路径与离线包；
 * 2. 验证 PWA 核心资产（manifest.webmanifest、sw.js、图标）已完整打入 dist/；
 * 3. 验证 three-core 独立分包存在，且业务主入口 gzip 体积 ≤ 80 kB，防止意外引入重依赖。
 */

const DIST_DIR = join(process.cwd(), "dist");
const ASSETS_DIR = join(DIST_DIR, "assets");
const MAX_APP_GZIP_KB = 80;
// O1 把第三幕 3D 地表场景拆成冷路径分包后，异步池多出 surfaceScene（约 4.6 kB gzip），
// 分包数由 6 增至 7；上限由 25 提到 28，主包上限不变，仍能阻止用动态 import 绕过首屏预算。
const MAX_ASYNC_APP_GZIP_KB = 28;
const MAX_CSS_GZIP_KB = 15;

function fail(message) {
  console.error(`[budget-gate] FAIL: ${message}`);
  process.exit(1);
}

if (!existsSync(DIST_DIR) || !existsSync(ASSETS_DIR)) {
  fail("dist/ 或 dist/assets/ 不存在，请先运行 npm run build");
}

// 1. 核查 index.html 相对路径与 PWA 挂载点
const indexHtml = readFileSync(join(DIST_DIR, "index.html"), "utf8");
if (!indexHtml.includes("./assets/")) {
  fail("dist/index.html 未检测到相对资源路径 ./assets/（请检查 vite.config.ts base: './'）");
}
if (/(?:["'(])\/assets\//.test(indexHtml)) {
  fail("dist/index.html 存在根路径 /assets/ 引用，在子路径或离线包下会 404");
}
if (!indexHtml.includes("./manifest.webmanifest")) {
  fail("dist/index.html 缺少 PWA manifest 引用");
}

// 2. 核查 PWA 离线核心资产
for (const rel of [
  "manifest.webmanifest",
  "sw.js",
  "_headers",
  "icons/icon.svg",
  "icons/icon-192.png",
  "icons/icon-512.png",
]) {
  if (!existsSync(join(DIST_DIR, rel))) {
    fail(`缺少构建产物 dist/${rel}`);
  }
}

// 3. 核查分包与 gzip 体积预算
const files = readdirSync(ASSETS_DIR);
const threeCore = files.find((f) => /^three-core-.*\.js$/.test(f));
const appEntry = files.find((f) => /^index-.*\.js$/.test(f));
const appCss = files.find((f) => /^index-.*\.css$/.test(f));

if (!threeCore) fail("未检测到独立的 three-core vendor 分包");
if (!appEntry) fail("未检测到业务主入口 JS");
if (!appCss) fail("未检测到主样式 CSS");

const gzipKb = (file) => {
  const buf = readFileSync(join(ASSETS_DIR, file));
  return gzipSync(buf).length / 1024;
};

const appKb = gzipKb(appEntry);
const cssKb = gzipKb(appCss);
const threeKb = gzipKb(threeCore);

// 统计所有非 vendor 的业务异步分包，防止通过动态 import 绕过体积门禁
const asyncAppChunks = files.filter(
  (f) => f.endsWith(".js") && f !== appEntry && !/^three-/.test(f),
);
const asyncAppKb = asyncAppChunks.reduce((sum, file) => sum + gzipKb(file), 0);

const overBudget = [];
if (appKb > MAX_APP_GZIP_KB) {
  overBudget.push(
    `业务主包 gzip 体积 ${appKb.toFixed(2)} kB 超过预算上限 ${MAX_APP_GZIP_KB} kB`,
  );
}
if (asyncAppKb > MAX_ASYNC_APP_GZIP_KB) {
  overBudget.push(
    `业务异步分包总计 gzip 体积 ${asyncAppKb.toFixed(2)} kB 超过预算上限 ${MAX_ASYNC_APP_GZIP_KB} kB`,
  );
}
if (cssKb > MAX_CSS_GZIP_KB) {
  overBudget.push(
    `主样式 gzip 体积 ${cssKb.toFixed(2)} kB 超过预算上限 ${MAX_CSS_GZIP_KB} kB`,
  );
}

for (const message of overBudget) {
  console.error(`[budget-gate] FAIL: ${message}`);
}

console.log(
  `[budget-gate] app=${appKb.toFixed(2)} kB gzip (limit ${MAX_APP_GZIP_KB} kB) | ` +
    `async=${asyncAppKb.toFixed(2)} kB gzip (${asyncAppChunks.length} chunks, limit ${MAX_ASYNC_APP_GZIP_KB} kB) | ` +
    `css=${cssKb.toFixed(2)} kB gzip (limit ${MAX_CSS_GZIP_KB} kB) | ` +
    `three-core=${threeKb.toFixed(2)} kB gzip`,
);

// 4. 语音资产守卫：23 条规范清单、单条 ≤ 150 KB、总计 ≤ 2.0 MB、禁绝对路径
//    id 清单来源：docs/superpowers/specs/2026-12-17-elder-voice-and-onboarding-design.md 5.1 节
const VOICE_DIR = join(DIST_DIR, "audio", "voice");
const VOICE_IDS = [
  "a1-01-wake",
  "a1-02-why-you",
  "a1-03-alarm",
  "a1-04-resources",
  "a1-05-why-here",
  "a1-06-transition",
  "b2-01-arrival",
  "b2-02-slingshot",
  "b2-03-observation",
  "b2-04-dive-choice",
  "b2-05-settlement",
  "b2-05b-silence",
  "b2-06-transition",
  "c3-01-candidates",
  "c3-02-reading",
  "c3-03-broadcast",
  "c3-04-choice",
  "ending-stalled",
  "ending-blind",
  "ending-late",
  "ending-settle",
  "ending-solo",
  "ending-third",
];
const MAX_CLIP_KB = 150;
const MAX_VOICE_TOTAL_MB = 2;

if (existsSync(VOICE_DIR)) {
  const missing = VOICE_IDS.filter((id) => !existsSync(join(VOICE_DIR, `${id}.mp3`)));
  if (missing.length > 0) {
    fail(`dist/audio/voice/ 缺少 ${missing.length} 条语音：${missing.join(", ")}`);
  }
  let totalBytes = 0;
  let largest = { id: "", bytes: 0 };
  for (const id of VOICE_IDS) {
    const bytes = statSync(join(VOICE_DIR, `${id}.mp3`)).size;
    totalBytes += bytes;
    if (bytes > largest.bytes) largest = { id, bytes };
    if (bytes > MAX_CLIP_KB * 1024) {
      fail(`语音 ${id}.mp3 为 ${(bytes / 1024).toFixed(1)} kB，超过单条 ${MAX_CLIP_KB} kB 上限`);
    }
  }
  if (totalBytes > MAX_VOICE_TOTAL_MB * 1024 * 1024) {
    fail(
      `语音总计 ${(totalBytes / 1024 / 1024).toFixed(2)} MB，超过 ${MAX_VOICE_TOTAL_MB} MB 上限`,
    );
  }
  console.log(
    `[budget-gate] voice=23 条 / ${(totalBytes / 1024 / 1024).toFixed(2)} MB | ` +
      `最大单条 ${largest.id}.mp3=${(largest.bytes / 1024).toFixed(1)} kB`,
  );
}

const absoluteAudioRef = /(?:["'(])\/audio\//;
if (absoluteAudioRef.test(indexHtml)) {
  fail("dist/index.html 存在 /audio/ 根路径引用，子路径部署会 404");
}
for (const file of files.filter((f) => f.endsWith(".js"))) {
  if (absoluteAudioRef.test(readFileSync(join(ASSETS_DIR, file), "utf8"))) {
    fail(`dist/assets/${file} 存在 /audio/ 根路径引用，应使用相对路径 ./audio/voice/`);
  }
}

if (overBudget.length > 0) {
  process.exit(1);
}

console.log("[budget-gate] PASS: 路径、PWA 资产、vendor 分包与 gzip 预算全部通过");
