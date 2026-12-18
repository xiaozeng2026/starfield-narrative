import { afterEach, describe, expect, it } from "vitest";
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

/**
 * 极简 Web Audio Mock。
 *
 * 只实现 soundEngine.ts 真正调用到的 API：建图走 soundEngine.ts:206-276
 * （createGain / createBiquadFilter / createOscillator / createBufferSource / createBuffer），
 * 发声走 soundEngine.ts:312-372。Mock 的目的只是让 setDucking 的增益目标值与
 * 过渡时间可以被断言成真实数值，不模拟重采样与真实音频输出。
 */
interface RampCall {
  readonly value: number;
  readonly time: number;
}

class FakeParam {
  value = 0;
  readonly linearRamps: RampCall[] = [];

  setValueAtTime(value: number): void {
    this.value = value;
  }

  linearRampToValueAtTime(value: number, time: number): void {
    this.value = value;
    this.linearRamps.push({ value, time });
  }

  exponentialRampToValueAtTime(value: number): void {
    this.value = value;
  }

  cancelScheduledValues(): void {}
}

class FakeNode {
  readonly connections: FakeNode[] = [];

  connect(target: FakeNode): void {
    this.connections.push(target);
  }

  disconnect(): void {}
}

class FakeGainNode extends FakeNode {
  readonly gain = new FakeParam();
}

class FakeFilterNode extends FakeNode {
  type = "lowpass";
  readonly frequency = new FakeParam();
  readonly Q = new FakeParam();
}

class FakeOscillatorNode extends FakeNode {
  type = "sine";
  readonly frequency = new FakeParam();
  readonly detune = new FakeParam();
  startCount = 0;
  stopCount = 0;

  start(): void {
    this.startCount += 1;
  }

  stop(): void {
    this.stopCount += 1;
  }
}

class FakeBufferSourceNode extends FakeNode {
  buffer: FakeAudioBuffer | null = null;
  loop = false;
  startCount = 0;
  stopCount = 0;

  start(): void {
    this.startCount += 1;
  }

  stop(): void {
    this.stopCount += 1;
  }
}

class FakeAudioBuffer {
  private readonly samples: Float32Array;

  constructor(length: number) {
    this.samples = new Float32Array(length);
  }

  getChannelData(): Float32Array {
    return this.samples;
  }
}

class MockAudioContext {
  static readonly instances: MockAudioContext[] = [];

  /** 固定 10s，便于断言斜坡时间等于 currentTime + 0.25 / + 0.35。 */
  readonly currentTime = 10;
  readonly sampleRate = 8000;
  readonly destination = new FakeNode();
  readonly gains: FakeGainNode[] = [];
  readonly oscillators: FakeOscillatorNode[] = [];
  readonly sources: FakeBufferSourceNode[] = [];
  state = "running";

  constructor() {
    MockAudioContext.instances.push(this);
  }

  createGain(): FakeGainNode {
    const node = new FakeGainNode();
    this.gains.push(node);
    return node;
  }

  createBiquadFilter(): FakeFilterNode {
    return new FakeFilterNode();
  }

  createOscillator(): FakeOscillatorNode {
    const node = new FakeOscillatorNode();
    this.oscillators.push(node);
    return node;
  }

  createBufferSource(): FakeBufferSourceNode {
    const node = new FakeBufferSourceNode();
    this.sources.push(node);
    return node;
  }

  createBuffer(_channels: number, length: number): FakeAudioBuffer {
    return new FakeAudioBuffer(length);
  }

  resume(): Promise<void> {
    return Promise.resolve();
  }

  close(): Promise<void> {
    return Promise.resolve();
  }
}

interface FakeWindow {
  readonly AudioContext: new () => MockAudioContext;
  readonly addEventListener: (type: string, listener: () => void) => void;
  readonly removeEventListener: (type: string, listener: () => void) => void;
}

/** 把 Mock 注入全局 window，让 resolveAudioContextConstructor()（soundEngine.ts:74-82）取到它。 */
function installMockWindow(): void {
  const fakeWindow: FakeWindow = {
    AudioContext: MockAudioContext,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  };
  Object.defineProperty(globalThis, "window", {
    value: fakeWindow,
    configurable: true,
    writable: true,
  });
}

function requireFound<T>(value: T | undefined, label: string): T {
  if (value === undefined) throw new Error(`Mock 环境缺少 ${label}`);
  return value;
}

/** master 是唯一接到 destination 的 gain（soundEngine.ts:206-208），紧随其后创建的就是 bedDuckGain（:211-213）。 */
function findBedDuckGain(context: MockAudioContext): FakeGainNode | undefined {
  const masterIndex = context.gains.findIndex((gain) =>
    gain.connections.includes(context.destination),
  );
  return masterIndex < 0 ? undefined : context.gains[masterIndex + 1];
}

describe("soundEngine 在 MockAudioContext 下的 ducking 调度", () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "window");
    MockAudioContext.instances.length = 0;
  });

  it("setDucking 把底噪增益斜坡到 0.45 / 1，过渡时间 0.25s / 0.35s", () => {
    installMockWindow();
    const engine = createSoundEngine({ enabled: true, volume: 0.6 });
    engine.unlock();

    const context = requireFound(
      MockAudioContext.instances.at(-1),
      "MockAudioContext 实例",
    );
    const bedDuck = requireFound(findBedDuckGain(context), "bedDuckGain");
    // 建图时只写 gain.value = 1，不排斜坡。
    expect(bedDuck.gain.value).toBe(1);
    expect(bedDuck.gain.linearRamps).toHaveLength(0);

    engine.setDucking(true);
    const ducked = requireFound(
      bedDuck.gain.linearRamps.at(-1),
      "压低底噪的 linearRampToValueAtTime",
    );
    expect(ducked.value).toBeCloseTo(0.45, 9);
    expect(ducked.time).toBeCloseTo(context.currentTime + 0.25, 9);

    engine.setDucking(false);
    const restored = requireFound(
      bedDuck.gain.linearRamps.at(-1),
      "恢复底噪的 linearRampToValueAtTime",
    );
    expect(restored.value).toBe(1);
    expect(restored.time).toBeCloseTo(context.currentTime + 0.35, 9);

    engine.destroy();
  });

  it("ducking 期间 playTick 被吞掉，不新建 oscillator", () => {
    installMockWindow();
    const engine = createSoundEngine({ enabled: true, volume: 0.6 });
    engine.unlock();

    const context = requireFound(
      MockAudioContext.instances.at(-1),
      "MockAudioContext 实例",
    );
    // 建图时创建 3 个常驻振荡器：54 Hz、81.2 Hz、38 Hz（soundEngine.ts:225-255）。
    const resident = context.oscillators.length;
    expect(resident).toBe(3);

    engine.playTick();
    expect(context.oscillators.length).toBe(resident + 1);

    engine.setDucking(true);
    const afterDuck = context.oscillators.length;
    engine.playTick();
    engine.playTick();
    expect(context.oscillators.length).toBe(afterDuck);

    engine.destroy();
  });

  it("重复 setDucking(true) 不重复调度", () => {
    installMockWindow();
    const engine = createSoundEngine({ enabled: true, volume: 0.6 });
    engine.unlock();

    const context = requireFound(
      MockAudioContext.instances.at(-1),
      "MockAudioContext 实例",
    );
    const bedDuck = requireFound(findBedDuckGain(context), "bedDuckGain");

    engine.setDucking(true);
    const scheduled = bedDuck.gain.linearRamps.length;
    engine.setDucking(true);
    expect(bedDuck.gain.linearRamps.length).toBe(scheduled);

    engine.destroy();
  });
});

describe("生命维持底噪前置衰减（O4）", () => {
  afterEach(() => {
    Reflect.deleteProperty(globalThis, "window");
    MockAudioContext.instances.length = 0;
  });

  it("54 Hz 与 81.2 Hz 两路正弦先汇聚到 humGain(0.18) 再进低通滤波器", () => {
    installMockWindow();
    const engine = createSoundEngine({ enabled: true, volume: 0.6 });
    engine.unlock();

    const context = requireFound(
      MockAudioContext.instances.at(-1),
      "MockAudioContext 实例",
    );
    const humA = requireFound(
      context.oscillators.find((osc) => osc.frequency.value === 54),
      "54 Hz 底噪振荡器",
    );
    const humB = requireFound(
      context.oscillators.find((osc) => osc.frequency.value === 81.2),
      "81.2 Hz 底噪振荡器",
    );

    const humTarget = requireFound(humA.connections[0], "54 Hz 的输出目标");
    expect(humB.connections[0]).toBe(humTarget);
    // 两路正弦共用同一个前置增益，增益值即 HUM_GAIN，远离 0 dB 满幅。
    expect((humTarget as FakeGainNode).gain.value).toBeCloseTo(0.18, 9);

    const downstream = requireFound(humTarget.connections[0], "humGain 的下游节点");
    expect(downstream instanceof FakeFilterNode).toBe(true);

    // 未把 humGain 直连 destination：底噪仍要经过 bedDuckGain / master 两级。
    expect(humTarget.connections.includes(context.destination)).toBe(false);

    engine.destroy();
  });

  it("destroy() 后再次 unlock 不抛错，旧底噪不复活", () => {
    installMockWindow();
    const engine = createSoundEngine({ enabled: true, volume: 0.6 });
    engine.unlock();
    engine.destroy();

    const context = requireFound(
      MockAudioContext.instances.at(-1),
      "MockAudioContext 实例",
    );
    const created = context.oscillators.filter(
      (osc) => osc.frequency.value === 54 || osc.frequency.value === 81.2,
    ).length;
    expect(() => engine.unlock()).not.toThrow();
    // destroy 之后引擎不再重建音频图：底噪振荡器数量不变。
    expect(
      context.oscillators.filter(
        (osc) => osc.frequency.value === 54 || osc.frequency.value === 81.2,
      ).length,
    ).toBe(created);
  });
});
