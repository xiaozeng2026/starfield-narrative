import { describe, expect, it } from "vitest";
import { clampVolume, createSoundEngine } from "./soundEngine";

describe("soundEngine 无 AudioContext 环境", () => {
  it("全部公开方法安全降级，不抛错", () => {
    const engine = createSoundEngine({ enabled: true, volume: 0.6 });
    expect(() => {
      engine.unlock();
      engine.setEnabled(false);
      engine.setEnabled(true);
      engine.setVolume(0.4);
      engine.setAtmosphere("starfield");
      engine.setAtmosphere("slingshotPlanet");
      engine.setAtmosphere("blackHole");
      engine.setAtmosphere("candidatePlanet");
      engine.setAtmosphere("surface");
      engine.setThrust(true);
      engine.setThrust(false);
      engine.setDucking(true);
      engine.setDucking(false);
      engine.playClick();
      engine.playTick();
      engine.playTick();
      engine.playScan();
      engine.playSolved();
      engine.playReject();
      engine.playImpact();
      engine.destroy();
    }).not.toThrow();
  });

  it("音量输入钳制到 [0, 1]，NaN / Infinity 不穿透", () => {
    expect(clampVolume(-1)).toBe(0);
    expect(clampVolume(-0.001)).toBe(0);
    expect(clampVolume(1.5)).toBe(1);
    expect(clampVolume(Number.POSITIVE_INFINITY)).toBe(1);
    expect(clampVolume(Number.NEGATIVE_INFINITY)).toBe(0);
    expect(clampVolume(Number.NaN)).toBe(0);
    expect(clampVolume(0.35)).toBe(0.35);
  });

  it("构造参数含 NaN 音量、连续开关与重复 destroy 均幂等", () => {
    const engine = createSoundEngine({ enabled: true, volume: Number.NaN });
    expect(() => {
      engine.setVolume(Number.POSITIVE_INFINITY);
      engine.setVolume(-3);
      engine.setEnabled(false);
      engine.setEnabled(true);
      engine.destroy();
      engine.destroy();
      engine.unlock();
      engine.playClick();
      engine.playTick();
      engine.setAtmosphere("blackHole");
      engine.setThrust(true);
      engine.setVolume(0.8);
      engine.setEnabled(false);
    }).not.toThrow();
  });
});
