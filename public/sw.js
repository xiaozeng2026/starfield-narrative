/**
 * 《星空科普剧情版》PWA 离线缓存 Service Worker（v1.2.0）
 *
 * 策略：
 * - ./sw.js 自身：永不拦截缓存，确保浏览器第一时间探测版本更新；
 * - HTML 导航与 manifest.webmanifest：网络优先，断网自动回落本地缓存，保证有网时第一时间拿新版、无网时秒开；
 * - 带哈希的静态构建资源（./assets/*、./icons/*）：缓存优先，命中即零延迟；
 * - 音频（./audio/voice/*.mp3）与 Range 请求：完全旁路，绝不进离线缓存；
 * - 激活阶段自动清理旧版本缓存，杜绝磁盘膨胀与版本错配。
 */

const CACHE_NAME = "starfield-narrative-v1.2.0";
const SHELL_URLS = [
  "./",
  "./index.html",
  "./manifest.webmanifest",
  "./icons/icon.svg",
  "./icons/icon-192.png",
  "./icons/icon-512.png",
];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(CACHE_NAME)
      .then((cache) => cache.addAll(SHELL_URLS))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key.startsWith("starfield-narrative-") && key !== CACHE_NAME)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

function networkFirst(request, fallbackUrl) {
  return fetch(request)
    .then((response) => {
      if (response.ok && response.type === "basic") {
        const copy = response.clone();
        void caches.open(CACHE_NAME).then((cache) => {
          void cache.put(request, copy);
          if (fallbackUrl) {
            void cache.put(fallbackUrl, response.clone());
          }
        });
      }
      return response;
    })
    .catch(() =>
      caches.match(request).then((hit) => hit || (fallbackUrl ? caches.match(fallbackUrl) : undefined)),
    );
}

self.addEventListener("fetch", (event) => {
  const { request } = event;
  if (request.method !== "GET") return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // 音频与范围请求一律旁路：语音是有网增强层，断网时交由 <audio> 自身静默降级。
  if (
    request.headers.has("range") ||
    request.destination === "audio" ||
    url.pathname.includes("/audio/")
  ) {
    return;
  }

  // 永不缓存 sw.js 自身，防止升级被旧缓存锁死
  if (url.pathname.endsWith("/sw.js") || url.pathname === "/sw.js") return;

  // 页面导航：网络优先，同步刷新 ./index.html 壳缓存，断网回落
  if (request.mode === "navigate") {
    event.respondWith(networkFirst(request, "./index.html"));
    return;
  }

  // 非哈希清单文件：网络优先，确保版本与图标元信息及时更新
  if (url.pathname.endsWith("/manifest.webmanifest")) {
    event.respondWith(networkFirst(request, "./manifest.webmanifest"));
    return;
  }

  // 静态构建资源（含内容哈希的 ./assets/* 及 ./icons/*）：缓存优先
  event.respondWith(
    caches.match(request).then((cached) => {
      if (cached) return cached;
      return fetch(request)
        .then((response) => {
          // 只缓存真正的同源静态资源：SPA 的 200 HTML 回退绝不能污染资源缓存。
          const contentType = response.headers.get("content-type") ?? "";
          if (response.status === 200 && response.type === "basic" && !contentType.includes("text/html")) {
            const copy = response.clone();
            void caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        })
        .catch(() => Response.error());
    }),
  );
});
