import { afterEach, describe, expect, it, vi } from "vitest";
import {
  createDefaultSettings,
  loadSettings,
  parseSettings,
  saveSettings,
} from "./settings";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("settings schema validation", () => {
  it("空值或损坏 JSON 安全回落到默认配置", () => {
    const def = createDefaultSettings();
    expect(parseSettings(null)).toEqual(def);
    expect(parseSettings("")).toEqual(def);
    expect(parseSettings("{broken")).toEqual(def);
    expect(parseSettings('{"version": 999, "quality": "low"}')).toEqual(def);
  });

  it("合法配置正确解析且音量自动钳制到 [0, 1]", () => {
    const parsed = parseSettings(
      JSON.stringify({
        version: 1,
        quality: "low",
        soundEnabled: false,
        volume: 1.8,
        instantText: true,
        reduceMotion: true,
      }),
    );
    expect(parsed).toEqual({
      version: 1,
      quality: "low",
      soundEnabled: false,
      volume: 1,
      instantText: true,
      reduceMotion: true,
    });
  });

  it("非法档位或非数字音量被单字段回落，不影响其余合法字段", () => {
    const def = createDefaultSettings();
    const parsed = parseSettings(
      JSON.stringify({
        version: 1,
        quality: "ultra-8k",
        soundEnabled: true,
        volume: "loud",
        instantText: true,
        reduceMotion: false,
      }),
    );
    expect(parsed.quality).toBe(def.quality);
    expect(parsed.volume).toBe(def.volume);
    expect(parsed.instantText).toBe(true);
    expect(parsed.reduceMotion).toBe(false);
  });

  it("隐私模式下 localStorage 抛 SecurityError 时读写均安全降级", () => {
    vi.stubGlobal("localStorage", {
      getItem: (): string | null => {
        throw new DOMException("storage denied", "SecurityError");
      },
      setItem: (): void => {
        throw new DOMException("storage denied", "SecurityError");
      },
    });

    const defaults = createDefaultSettings();
    expect(loadSettings()).toEqual(defaults);
    expect(() => saveSettings(defaults)).not.toThrow();
  });
});
