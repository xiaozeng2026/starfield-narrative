#!/usr/bin/env node
/**
 * 从 content/ 真源提取 23 条 depth-1 文本，生成语音清单 .cache/voice-manifest.json。
 *
 * 取数原则：不做任何源码正则解析，直接 import content/*.ts（Node 原生 TS 类型剥离），
 * 只有 id / speaker / text 从真源读取；声线分组由本文件的规范表（设计稿 5.1 节）声明。
 *
 * 运行：node scripts/extract-voice-manifest.mjs
 */
import { mkdir, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const rootDir = fileURLToPath(new URL("../", import.meta.url));
const outDir = path.join(rootDir, ".cache");
const outFile = path.join(outDir, "voice-manifest.json");

/** 设计稿 5.1 节权威清单：23 条，顺序即表中序号。channel: elder=老者主叙事, radio=无线电通告。 */
const CLIP_SPEC = [
  { id: "a1-01-wake", source: "act1", channel: "elder" },
  { id: "a1-02-why-you", source: "act1", channel: "elder" },
  { id: "a1-03-alarm", source: "act1", channel: "radio" },
  { id: "a1-04-resources", source: "act1", channel: "elder" },
  { id: "a1-05-why-here", source: "act1", channel: "elder" },
  { id: "a1-06-transition", source: "act1", channel: "elder" },
  { id: "b2-01-arrival", source: "act2", channel: "elder" },
  { id: "b2-02-slingshot", source: "act2", channel: "elder" },
  { id: "b2-03-observation", source: "act2", channel: "elder" },
  { id: "b2-04-dive-choice", source: "act2", channel: "elder" },
  { id: "b2-05-settlement", source: "act2", channel: "elder" },
  { id: "b2-05b-silence", source: "act2", channel: "elder" },
  { id: "b2-06-transition", source: "act2", channel: "elder" },
  { id: "c3-01-candidates", source: "act3", channel: "elder" },
  { id: "c3-02-reading", source: "act3", channel: "elder" },
  { id: "c3-03-broadcast", source: "act3", channel: "elder" },
  { id: "c3-04-choice", source: "act3", channel: "elder" },
  { id: "ending-stalled", source: "endings", channel: "elder" },
  { id: "ending-blind", source: "endings", channel: "elder" },
  { id: "ending-late", source: "endings", channel: "elder" },
  { id: "ending-settle", source: "endings", channel: "elder" },
  { id: "ending-solo", source: "endings", channel: "elder" },
  { id: "ending-third", source: "endings", channel: "elder" },
];

const PLACEHOLDER_RE = /\{[^{}]*\}/g;

/**
 * 朗读用文本映射表：仅处理「屏幕文本必须保留、但朗读需换个写法」的极少数位置。
 *
 * 旧版 vits-zh-aishell3 的 lexicon 不含拉丁字母与阿拉伯数字，才把编号 C-08-R 硬改成拼音式
 * 中文读法、并禁止任何拉丁字符出现在 spokenText。Qwen3-TTS-12Hz-1.7B-VoiceDesign 原生中英混读，
 * 因此这里只保留必要的一条数字读数映射，编号 C-08-R 保留原文交给模型自行朗读。
 * 屏幕上的原文（text）一字不动，只有送进 TTS 的字符串可能被映射。
 */
const SPOKEN_OVERRIDES = {
  "ending-blind": [{ from: "生命信号 1", to: "生命信号一", reason: "阿拉伯数字按中文读数（1→一）" }],
};

function toSpokenText(clipId, text) {
  let spoken = text;
  for (const rule of SPOKEN_OVERRIDES[clipId] ?? []) spoken = spoken.split(rule.from).join(rule.to);
  return spoken;
}

/** 统计字符与汉字数：字符=Array.from(text).length（按码点），汉字=/\p{Script=Han}/u 命中数。 */
function measure(text) {
  const chars = Array.from(text).length;
  const han = Array.from(text).filter((ch) => /\p{Script=Han}/u.test(ch)).length;
  return { chars, han };
}

function fail(message) {
  console.error(`[FAIL] ${message}`);
  process.exit(1);
}

const [{ ACT1_LINES }, { ACT2_LINES }, { ACT3_LINES }, { ENDINGS }] = await Promise.all([
  import("../content/act1.ts"),
  import("../content/act2.ts"),
  import("../content/act3.ts"),
  import("../content/endings.ts"),
]);

const episodes = { act1: ACT1_LINES, act2: ACT2_LINES, act3: ACT3_LINES };

/** 主线：只取 depth === 1 的行，按 id 建索引。 */
const mainlineById = new Map();
for (const [episode, lines] of Object.entries(episodes)) {
  for (const line of lines) {
    if (line.depth !== 1) continue;
    if (mainlineById.has(line.id)) fail(`depth-1 出现重复 id: ${line.id}`);
    mainlineById.set(line.id, { speaker: line.speaker, text: line.text, episode });
  }
}

const clips = CLIP_SPEC.map((spec, index) => {
  const text =
    spec.source === "endings" ? ENDINGS[spec.id.replace(/^ending-/, "")] : mainlineById.get(spec.id)?.text;
  const speaker = spec.source === "endings" ? "ending" : mainlineById.get(spec.id)?.speaker;
  if (typeof text !== "string" || text.length === 0) fail(`取不到文本: ${spec.id}`);
  if (typeof speaker !== "string") fail(`取不到原 speaker: ${spec.id}`);
  return { no: index + 1, ...spec, speaker, ...measure(text), text, spokenText: toSpokenText(spec.id, text) };
});

const mainlineClips = clips.filter((c) => c.source !== "endings");
const endingClips = clips.filter((c) => c.source === "endings");
const placeholders = clips.flatMap((c) => (c.text.match(PLACEHOLDER_RE) ?? []).map((p) => `${c.id}:${p}`));
const elderClips = clips.filter((c) => c.channel === "elder");
const radioClips = clips.filter((c) => c.channel === "radio");

console.log("序号  id                  来源    原speaker 声线    字符  汉字");
for (const c of clips) {
  console.log(
    `${String(c.no).padStart(4)}  ${c.id.padEnd(19)} ${c.source.padEnd(7)} ${c.speaker.padEnd(9)} ${c.channel.padEnd(7)} ${String(c.chars).padStart(4)}  ${String(c.han).padStart(4)}`,
  );
}

const sumChars = clips.reduce((n, c) => n + c.chars, 0);
const sumHan = clips.reduce((n, c) => n + c.han, 0);

console.log("");
console.log(`总计: ${clips.length} 条 / ${sumChars} 字符 / ${sumHan} 汉字`);
console.log(`主线: ${mainlineClips.length} 条 (${mainlineClips.reduce((n, c) => n + c.chars, 0)} 字符)`);
console.log(`结局: ${endingClips.length} 条 (${endingClips.reduce((n, c) => n + c.chars, 0)} 字符)`);
console.log(`声线: 老者 ${elderClips.length} 条 / 无线电 ${radioClips.length} 条 (${radioClips.map((c) => c.id).join(",")})`);
console.log(`占位符: ${placeholders.length}`);
const rewritten = clips.filter((c) => c.spokenText !== c.text);
console.log(
  `朗读用改写: ${rewritten.length} 条${rewritten.length ? ` (${rewritten.map((c) => c.id).join(", ")})` : ""}`,
);

// 断言 1：总数 23 = 17 主线 + 6 结局
if (clips.length !== 23) fail(`总条数应为 23，实际 ${clips.length}`);
if (mainlineClips.length !== 17) fail(`主线应为 17 条，实际 ${mainlineClips.length}`);
if (endingClips.length !== 6) fail(`结局应为 6 条，实际 ${endingClips.length}`);

// 断言 2：占位符 0
if (placeholders.length !== 0) fail(`存在占位符: ${placeholders.join(", ")}`);

// 断言 3：声线 22 老者 + 1 无线电，且无线电唯一为 a1-03-alarm
if (elderClips.length !== 22) fail(`老者声线应为 22 条，实际 ${elderClips.length}`);
if (radioClips.length !== 1 || radioClips[0].id !== "a1-03-alarm") {
  fail(`无线电声线应唯一为 a1-03-alarm，实际 ${radioClips.map((c) => c.id).join(",") || "无"}`);
}
if (clips.find((c) => c.id === "c3-03-broadcast")?.channel !== "elder") fail("c3-03-broadcast 必须归入老者主叙事");

// 交叉核对设计稿 5.1 节合计行（非强制断言，差异只报告）
if (sumChars !== 1479 || sumHan !== 1266) {
  console.log(`[注意] 设计稿 5.1 节写 1,479 字符 / 1,266 汉字，本次实测 ${sumChars} / ${sumHan}`);
}

await mkdir(outDir, { recursive: true });
await writeFile(
  outFile,
  `${JSON.stringify(
    { generatedAt: new Date().toISOString(), total: clips.length, clips },
    null,
    2,
  )}\n`,
  "utf8",
);
console.log(`[PASS] 23 条真源提取校验通过，清单已写入 ${outFile}`);
