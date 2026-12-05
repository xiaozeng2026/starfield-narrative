import { defineConfig } from "vite";

/**
 * 生产构建配置。
 *
 * base: "./" 让 dist/index.html 里所有资源都是相对路径，
 * 这样 GitHub Pages 子目录、竞赛压缩包解压到任意层级都不会 404。
 */
export default defineConfig({
  base: "./",
  build: {
    // three 的 core 是单个 prebuilt 模块，拆不动；它已独立成 538 kB 的缓存块，
    // 业务入口约 114 kB。把阈值抬到 600 kB，只放行这一个预期中的 vendor 块。
    chunkSizeWarningLimit: 600,
    rolldownOptions: {
      output: {
        // three 体积远大于业务代码，单独拆出来便于浏览器长期缓存；
        // 业务入口因此保持在远低于 500 kB 的水平。
        codeSplitting: {
          groups: [
            {
              name: "three-core",
              test: /[\\/]node_modules[\\/]three[\\/]build[\\/]/,
            },
            {
              name: "three-addons",
              test: /[\\/]node_modules[\\/]three[\\/]examples[\\/]/,
            },
          ],
        },
      },
    },
  },
});
