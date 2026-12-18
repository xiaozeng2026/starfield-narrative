#!/usr/bin/env node
/**
 * 把 Qwen3-TTS 原生 24 kHz 原始 WAV 做成电影级后期 MP3（48 kbps / 24 kHz / mono）。
 *
 * 滤镜链逐字取自本轮任务书第 6 条；与旧版相比：
 *   - 删掉链首 `aresample=24000` 的 8 kHz 补丁（Qwen3-TTS 原生就是 24 kHz，不需要升采样）；
 *   - 编码从 32 kbps 升到 48 kbps，保住气声与齿音细节；
 *   - 4 版老者各出 dry / cabin 两套对比后期，无线电走 380–2800 Hz 带通。
 *
 * 运行：
 *   node scripts/process-voice.mjs                      # 4 版老者 dry+cabin + radio-01
 *   node scripts/process-voice.mjs --ids all            # 全量 23 条（阶段 2 用，只出 dry）
 *   node scripts/process-voice.mjs --only dry
 *   node scripts/process-voice.mjs --wav-dir .cache/x --out-dir .cache/y
 */
import { execFile } from "node:child_process";
import { mkdir, readFile, stat } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { promisify } from "node:util";

const run = promisify(execFile);
const rootDir = fileURLToPath(new URL("../", import.meta.url));

const SAMPLE_RATE = 24000;
/**
 * 48 kbps 实测 84 字符 → 26.58 s → 159,933 B，外推全量 23 条约 3.0 MB；
 * 40 kbps 外推约 2.19 MB，仍破 2.0 MB 门禁；32 kbps 外推约 1.7 MB、单条最长约 124 kB，
 * 双门禁（总量 ≤ 2.0 MB、单条 ≤ 150 kB）都能守住，故正式批产用 32 kbps。
 */
const BITRATE = "32k";

/** 干声：贴耳近场，抬 180 Hz 胸腔厚度、削 3.2 kHz 的齿音金属感。 */
const DRY_CHAIN =
  "highpass=f=75,equalizer=f=180:width_type=o:width=1.2:g=2.5,equalizer=f=3200:width_type=o:width=1.2:g=-1.5,acompressor=threshold=-20dB:ratio=2.5:attack=15:release=180,loudnorm=I=-16:TP=-1.5:LRA=9";

/** 舰桥：在 loudnorm 之前插极短早期反射（35/75 ms，两次衰减），不做长尾，避免山洞回音。 */
const CABIN_CHAIN =
  "highpass=f=75,equalizer=f=180:width_type=o:width=1.2:g=2.5,equalizer=f=3200:width_type=o:width=1.2:g=-1.5,acompressor=threshold=-20dB:ratio=2.5:attack=15:release=180,aecho=0.88:0.9:35|75:0.14|0.06,loudnorm=I=-16:TP=-1.5:LRA=9";

const RADIO_CHAIN =
  "highpass=f=380,lowpass=f=2800,acompressor=threshold=-24dB:ratio=4:attack=5:release=120,loudnorm=I=-17:TP=-1.5:LRA=6";

const VAULT = 2 * 1024 * 1024;
const PER_CLIP_VAULT = 150 * 1024;

const args = new Map();
for (let i = 2; i < process.argv.length; i += 2) {
  args.set(process.argv[i].replace(/^--/, ""), process.argv[i + 1]);
}

const ELDER_TAKES = ["take-A-captain", "take-B-narrator", "take-C-survivor", "take-D-ranger"];
const RADIO_ID = "radio-01";
const wavDir = path.resolve(rootDir, args.get("wav-dir") ?? ".cache/tts-raw/qwen-audition");
const outDir = path.resolve(rootDir, args.get("out-dir") ?? ".cache/voice-preview/v2-cinematic");
const only = args.get("only");

const manifest = JSON.parse(await readFile(path.join(rootDir, ".cache/voice-manifest.json"), "utf8"));
const byId = new Map(manifest.clips.map((clip) => [clip.id, clip]));

/** 正式批产只用一种老者后期：--style cabin（导演选定）或 dry。无线电永远走带通。 */
const style = args.get("style") ?? "dry";
if (style !== "cabin" && style !== "dry") throw new Error(`--style 只能是 cabin 或 dry，收到 ${style}`);

/**
 * 任务计划：id -> { wav, 变体列表 }。
 * --ids / --ids all 走正式批产口径：文件名为规范 `${id}.mp3`，不加后缀；
 * 缺省（无 --ids）保留定妆对比口径：4 版老者同出 dry+cabin，文件名带后缀。
 */
const plan = [];
const requestedIds = args.get("ids");
if (requestedIds === "all") {
  for (const clip of manifest.clips) {
    plan.push({ id: clip.id, wav: `${clip.id}.wav`, variants: [clip.channel === "radio" ? "radio" : style], channel: clip.channel, chars: clip.chars });
  }
} else if (requestedIds) {
  for (const id of requestedIds.split(",")) {
    const clip = byId.get(id);
    if (!clip) throw new Error(`manifest 里没有 ${id}`);
    plan.push({ id, wav: `${id}.wav`, variants: [clip.channel === "radio" ? "radio" : style], channel: clip.channel, chars: clip.chars });
  }
} else {
  for (const take of ELDER_TAKES) {
    plan.push({ id: take, wav: `${take}.wav`, variants: ["dry", "cabin"], channel: "elder", chars: byId.get("a1-01-wake").chars });
  }
  plan.push({ id: RADIO_ID, wav: `${RADIO_ID}.wav`, variants: ["radio"], channel: "radio", chars: byId.get("a1-03-alarm").chars });
}

await mkdir(outDir, { recursive: true });

console.log(`输入 ${wavDir}`);
console.log(`输出 ${outDir}`);
console.log("");

const rows = [];
for (const item of plan) {
  for (const variant of item.variants) {
    if (only && !only.split(",").includes(variant)) continue;
    const chain = variant === "cabin" ? CABIN_CHAIN : variant === "radio" ? RADIO_CHAIN : DRY_CHAIN;
    // 正式批产用规范文件名 ${id}.mp3；定妆对比模式才拼 -dry / -cabin 后缀。
    const outName = requestedIds ? `${item.id}.mp3` : `${item.id}-${variant}.mp3`;
    const wavPath = path.join(wavDir, item.wav);
    const mp3Path = path.join(outDir, outName);

    await run("ffmpeg", [
      "-hide_banner", "-loglevel", "error", "-y",
      "-i", wavPath,
      "-af", chain,
      "-c:a", "libmp3lame", "-b:a", BITRATE, "-ar", String(SAMPLE_RATE), "-ac", "1",
      mp3Path,
    ]);

    const { stdout } = await run("ffprobe", [
      "-v", "error",
      "-show_entries", "stream=sample_rate,channels,bit_rate:format=duration,bit_rate,size",
      "-of", "json",
      mp3Path,
    ]);
    const probe = JSON.parse(stdout);
    const stream = probe.streams?.[0] ?? {};
    const duration = Number(probe.format.duration);
    const bytes = (await stat(mp3Path)).size;
    rows.push({ id: item.id, variant, channel: item.channel, chars: item.chars, duration, sampleRate: Number(stream.sample_rate), channels: Number(stream.channels), bytes, mp3Path });
    console.log(
      `${outName.padEnd(28)} ${duration.toFixed(2)}s  ${Math.round(Number(probe.format.bit_rate) / 1000)} kbps  ${String(bytes).padStart(6)} B  ${Number(stream.sample_rate)} Hz ${Number(stream.channels)}ch`,
    );
  }
}

console.log("");
console.log("ffmpeg 参数（最终值）：");
console.log(`  dry  : -af "${DRY_CHAIN}"`);
console.log(`  cabin: -af "${CABIN_CHAIN}"`);
console.log(`  radio: -af "${RADIO_CHAIN}"`);
console.log(`  编码 : -c:a libmp3lame -b:a ${BITRATE} -ar ${SAMPLE_RATE} -ac 1`);

// 体积推算：用实测「字节/字符」线性外推到全量 23 条（同一个说话人、同一条链）。
const elderRows = rows.filter((r) => r.variant !== "radio");
for (const variant of ["dry", "cabin"]) {
  const sample = elderRows.filter((r) => r.variant === variant);
  if (sample.length === 0) continue;
  const chars = sample.reduce((n, r) => n + r.chars, 0);
  const seconds = sample.reduce((n, r) => n + r.duration, 0);
  const bytes = sample.reduce((n, r) => n + r.bytes, 0);
  const secPerChar = seconds / chars;
  const bytePerSecond = bytes / seconds;
  const totalChars = manifest.clips.reduce((n, c) => n + c.chars, 0);
  const longestChars = Math.max(...manifest.clips.map((c) => c.chars));
  const total = Math.round(totalChars * secPerChar * bytePerSecond);
  const longest = Math.round(longestChars * secPerChar * bytePerSecond);
  console.log("");
  console.log(`[${variant}] 实测 ${seconds.toFixed(2)}s / ${chars} 字符 = ${secPerChar.toFixed(3)} s/字符，${Math.round(bytePerSecond)} B/s`);
  console.log(
    `[${variant}] 全量 23 条（${totalChars} 字符）预估 ${(total / 1024).toFixed(2)} kB ${total <= VAULT ? "≤ 2.0 MB 通过" : "> 2.0 MB 超限"}`,
  );
  console.log(
    `[${variant}] 单条最长（${longestChars} 字符）预估 ${(longest / 1024).toFixed(1)} kB ${longest <= PER_CLIP_VAULT ? "≤ 150 kB 通过" : "> 150 kB 超限"}`,
  );
}

console.log("");
console.log(`本次共输出 ${rows.length} 个文件，合计 ${rows.reduce((n, r) => n + r.bytes, 0)} 字节`);
