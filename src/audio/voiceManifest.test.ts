import { describe, expect, it } from "vitest";
import { ACT1_LINES } from "../../content/act1";
import { ACT2_LINES } from "../../content/act2";
import { ACT3_LINES } from "../../content/act3";
import { ENDINGS } from "../../content/endings";

/**
 * 语音清单契约：与设计稿 5.1 节的 23 条一一对应。
 * 只校验真源本身（条数 / 占位符 / 声线分组），不校验音频文件是否存在（构建门禁负责）。
 */
const DEPTH_ONE_IDS = [...ACT1_LINES, ...ACT2_LINES, ...ACT3_LINES]
  .filter((line) => line.depth === 1)
  .map((line) => line.id);

const ENDING_IDS = Object.keys(ENDINGS).map((key) => `ending-${key}`);

/** 唯一使用无线电带通声线的段落。 */
const RADIO_CLIP_IDS = ["a1-03-alarm"];

describe("老者语音 23 条清单", () => {
  it("17 条主线 depth-1 + 6 条结局 = 23 条，id 无重复", () => {
    expect(DEPTH_ONE_IDS).toHaveLength(17);
    expect(ENDING_IDS).toHaveLength(6);
    const all = [...DEPTH_ONE_IDS, ...ENDING_IDS];
    expect(all).toHaveLength(23);
    expect(new Set(all).size).toBe(23);
  });

  it("原文不含任何 {占位符}", () => {
    const texts = [
      ...[...ACT1_LINES, ...ACT2_LINES, ...ACT3_LINES]
        .filter((line) => line.depth === 1)
        .map((line) => line.text),
      ...Object.values(ENDINGS),
    ];
    expect(texts).toHaveLength(23);
    const withPlaceholder = texts.filter((text) => /\{[^{}]*\}/.test(text));
    expect(withPlaceholder).toHaveLength(0);
  });

  it("22 条老者主叙事 + 1 条无线电（仅 a1-03-alarm）", () => {
    const all = [...DEPTH_ONE_IDS, ...ENDING_IDS];
    const radio = all.filter((id) => RADIO_CLIP_IDS.includes(id));
    expect(radio).toEqual(["a1-03-alarm"]);
    expect(all.length - radio.length).toBe(22);
  });

  it("c3-03-broadcast 归入老者主叙事而不是无线电", () => {
    expect(DEPTH_ONE_IDS).toContain("c3-03-broadcast");
    expect(RADIO_CLIP_IDS).not.toContain("c3-03-broadcast");
  });
});
