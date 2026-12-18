/**
 * 零依赖程序化航天声景引擎。
 *
 * 不加载音频文件，全部由 Web Audio 振荡器、滤波与噪声实时合成。
 * 无 AudioContext（Node/Vitest、旧浏览器、受限 WebView）时所有方法安全降级为空操作。
 */

export type SoundAtmosphere =
  | "starfield"
  | "slingshotPlanet"
  | "blackHole"
  | "candidatePlanet"
  | "surface";

export interface SoundEngineOptions {
  readonly enabled: boolean;
  readonly volume: number;
}

export interface SoundEngine {
  unlock(): void;
  setEnabled(enabled: boolean): void;
  setVolume(volume: number): void;
  setAtmosphere(atmosphere: SoundAtmosphere): void;
  setThrust(active: boolean): void;
  /** 老者朗读占用声场时压低底噪与黑洞亚低音，并抑制打字机滴答。 */
  setDucking(active: boolean): void;
  playClick(): void;
  playTick(): void;
  playScan(): void;
  playSolved(): void;
  playReject(): void;
  playImpact(): void;
  destroy(): void;
}

/** 打字机 tick 的最小间隔，避免连续字符叠成噪音。 */
const TICK_INTERVAL_MS = 95;
/** 指数包络不能到达 0，用极小值代替静音。 */
const SILENT_GAIN = 0.0001;
const MASTER_FADE_SECONDS = 0.18;
const AMBIENCE_CUTOFF_HZ = 420;
const SURFACE_CUTOFF_HZ = 150;
const BLACK_HOLE_CUTOFF_HZ = 240;
const THRUST_GAIN = 0.16;
const BLACK_HOLE_GAIN = 0.055;
/**
 * 生命维持底噪（54 Hz + 81.2 Hz 双正弦）的前置衰减。
 * 两路正弦直接进低通时数字输出均值约 -10.5 dB、峰值触顶 0 dB，
 * 会压过 -17.6 dB 的老者朗读；0.18 保留舱内低频嗡鸣质感并让出人声频段。
 */
const HUM_GAIN = 0.18;
/** 朗读时的底噪压低目标与过渡时间（设计稿 5.3 节：0.25s 压到 0.45，0.35s 恢复 1.0）。 */
const DUCK_GAIN = 0.45;
const DUCK_ATTACK_SECONDS = 0.25;
const DUCK_RELEASE_SECONDS = 0.35;

type AudioContextConstructor = new () => AudioContext;

interface AudioGraph {
  readonly context: AudioContext;
  readonly master: GainNode;
  /** 底噪与黑洞亚低音共用；UI 音效直连 master，不随之压低。 */
  readonly bedDuckGain: GainNode;
  readonly ambienceFilter: BiquadFilterNode;
  /** 生命维持底噪专用前置衰减，避免双正弦叠加压过朗读。 */
  readonly humGain: GainNode;
  readonly blackHoleGain: GainNode;
  readonly thrustGain: GainNode;
  readonly oscillators: OscillatorNode[];
  readonly sources: AudioBufferSourceNode[];
  readonly nodes: AudioNode[];
}

/** NaN 归零，±Infinity 归到最近的合法端点，其余钳制到 [0, 1]。 */
export function clampVolume(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (!Number.isFinite(value)) return value > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, value));
}

function resolveAudioContextConstructor(): AudioContextConstructor | null {
  if (typeof window === "undefined") return null;
  const modern: unknown = window.AudioContext;
  if (typeof modern === "function") return modern as AudioContextConstructor;
  const legacy: unknown = (window as unknown as { webkitAudioContext?: unknown })
    .webkitAudioContext;
  if (typeof legacy === "function") return legacy as AudioContextConstructor;
  return null;
}

function vibrate(pattern: number | readonly number[]): void {
  try {
    if (typeof navigator === "undefined") return;
    if (typeof navigator.vibrate !== "function") return;
    navigator.vibrate(pattern as number | number[]);
  } catch {
    // 触觉反馈被系统或权限策略拒绝时静默忽略，不影响音频。
  }
}

function createBrownNoiseBuffer(context: AudioContext, seconds: number): AudioBuffer {
  const length = Math.max(1, Math.floor(context.sampleRate * seconds));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const channel = buffer.getChannelData(0);
  let last = 0;
  for (let index = 0; index < length; index += 1) {
    const white = Math.random() * 2 - 1;
    last = (last + 0.02 * white) / 1.02;
    channel[index] = last * 3.5;
  }
  return buffer;
}

export function createSoundEngine(options: SoundEngineOptions): SoundEngine {
  let enabled = options.enabled;
  let volume = clampVolume(options.volume);
  let destroyed = false;
  let hidden = false;
  let atmosphere: SoundAtmosphere = "starfield";
  let thrustActive = false;
  let ducking = false;
  let graph: AudioGraph | null = null;
  let lastTickMs = Number.NEGATIVE_INFINITY;

  const timers = new Set<ReturnType<typeof setTimeout>>();
  let gestureHandler: (() => void) | null = null;
  let visibilityHandler: (() => void) | null = null;

  const targetMasterGain = (): number => (enabled && !hidden ? volume : 0);

  const schedule = (callback: () => void, delayMs: number): void => {
    const timer = setTimeout(() => {
      timers.delete(timer);
      callback();
    }, delayMs);
    timers.add(timer);
  };

  const rampMaster = (seconds: number): void => {
    if (graph === null) return;
    const now = graph.context.currentTime;
    const gain = graph.master.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(targetMasterGain(), now + seconds);
  };

  const removeGestureListeners = (): void => {
    if (gestureHandler === null || typeof window === "undefined") return;
    window.removeEventListener("pointerdown", gestureHandler);
    window.removeEventListener("keydown", gestureHandler);
    gestureHandler = null;
  };

  const applyAtmosphere = (seconds: number): void => {
    if (graph === null) return;
    const now = graph.context.currentTime;
    const cutoff =
      atmosphere === "surface"
        ? SURFACE_CUTOFF_HZ
        : atmosphere === "blackHole"
          ? BLACK_HOLE_CUTOFF_HZ
          : AMBIENCE_CUTOFF_HZ;
    const filterFrequency = graph.ambienceFilter.frequency;
    filterFrequency.cancelScheduledValues(now);
    filterFrequency.setValueAtTime(filterFrequency.value, now);
    filterFrequency.linearRampToValueAtTime(cutoff, now + seconds);

    const blackHoleTarget = atmosphere === "blackHole" ? BLACK_HOLE_GAIN : 0;
    const blackHoleGain = graph.blackHoleGain.gain;
    blackHoleGain.cancelScheduledValues(now);
    blackHoleGain.setValueAtTime(blackHoleGain.value, now);
    blackHoleGain.linearRampToValueAtTime(blackHoleTarget, now + seconds);
  };

  const applyDucking = (seconds: number): void => {
    if (graph === null) return;
    const now = graph.context.currentTime;
    const gain = graph.bedDuckGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(ducking ? DUCK_GAIN : 1, now + seconds);
  };

  const applyThrust = (seconds: number): void => {
    if (graph === null) return;
    const now = graph.context.currentTime;
    const gain = graph.thrustGain.gain;
    gain.cancelScheduledValues(now);
    gain.setValueAtTime(gain.value, now);
    gain.linearRampToValueAtTime(
      thrustActive ? THRUST_GAIN : SILENT_GAIN,
      now + seconds,
    );
  };

  const buildGraph = (): void => {
    const AudioContextCtor = resolveAudioContextConstructor();
    if (AudioContextCtor === null) return;

    let context: AudioContext;
    try {
      context = new AudioContextCtor();
    } catch {
      return;
    }

    try {
      const nodes: AudioNode[] = [];
      const oscillators: OscillatorNode[] = [];
      const sources: AudioBufferSourceNode[] = [];

      const master = context.createGain();
      master.gain.value = targetMasterGain();
      master.connect(context.destination);
      nodes.push(master);

      const bedDuckGain = context.createGain();
      bedDuckGain.gain.value = ducking ? DUCK_GAIN : 1;
      bedDuckGain.connect(master);
      nodes.push(bedDuckGain);

      const ambienceFilter = context.createBiquadFilter();
      ambienceFilter.type = "lowpass";
      ambienceFilter.frequency.value =
        atmosphere === "surface" ? SURFACE_CUTOFF_HZ : AMBIENCE_CUTOFF_HZ;
      ambienceFilter.Q.value = 0.6;
      ambienceFilter.connect(bedDuckGain);
      nodes.push(ambienceFilter);

      // 生命维持底噪：54 Hz 与 81.2 Hz 双微失谐正弦，先经 humGain 衰减再进低通滤成舱内嗡鸣。
      const humGain = context.createGain();
      humGain.gain.value = HUM_GAIN;
      humGain.connect(ambienceFilter);
      nodes.push(humGain);

      const humA = context.createOscillator();
      humA.type = "sine";
      humA.frequency.value = 54;
      humA.detune.value = -3;
      humA.connect(humGain);
      humA.start();
      oscillators.push(humA);
      nodes.push(humA);

      const humB = context.createOscillator();
      humB.type = "sine";
      humB.frequency.value = 81.2;
      humB.detune.value = 3;
      humB.connect(humGain);
      humB.start();
      oscillators.push(humB);
      nodes.push(humB);

      // 引力亚低音：38 Hz 常驻，只在黑洞环境淡入。
      const blackHoleGain = context.createGain();
      blackHoleGain.gain.value = atmosphere === "blackHole" ? BLACK_HOLE_GAIN : 0;
      blackHoleGain.connect(bedDuckGain);
      nodes.push(blackHoleGain);

      const gravityOsc = context.createOscillator();
      gravityOsc.type = "sine";
      gravityOsc.frequency.value = 38;
      gravityOsc.connect(blackHoleGain);
      gravityOsc.start();
      oscillators.push(gravityOsc);
      nodes.push(gravityOsc);

      // 推进器：循环褐噪经带通滤波，模拟低频喷流而不是电子嗡声。
      const thrustGain = context.createGain();
      thrustGain.gain.value = thrustActive ? THRUST_GAIN : SILENT_GAIN;
      thrustGain.connect(master);
      nodes.push(thrustGain);

      const thrustFilter = context.createBiquadFilter();
      thrustFilter.type = "bandpass";
      thrustFilter.frequency.value = 140;
      thrustFilter.Q.value = 0.7;
      thrustFilter.connect(thrustGain);
      nodes.push(thrustFilter);

      const thrustSource = context.createBufferSource();
      thrustSource.buffer = createBrownNoiseBuffer(context, 2);
      thrustSource.loop = true;
      thrustSource.connect(thrustFilter);
      thrustSource.start();
      sources.push(thrustSource);
      nodes.push(thrustSource);

      graph = {
        context,
        master,
        bedDuckGain,
        ambienceFilter,
        humGain,
        blackHoleGain,
        thrustGain,
        oscillators,
        sources,
        nodes,
      };
    } catch {
      try {
        void context.close().catch(() => undefined);
      } catch {
        // 关闭失败也不阻塞降级。
      }
      graph = null;
    }
  };

  const unlock = (): void => {
    if (destroyed) return;
    removeGestureListeners();
    if (graph === null) buildGraph();
    if (graph === null) return;
    try {
      void graph.context.resume().catch(() => undefined);
    } catch {
      // 某些 WebView 的 resume() 会同步抛错，忽略。
    }
  };

  /** 一次性乐音：极短包络、低增益，避免游戏机式哔声。 */
  const playTone = (
    fromHz: number,
    toHz: number,
    durationSeconds: number,
    peakGain: number,
    type: OscillatorType,
    delaySeconds = 0,
    output: AudioNode | null = null,
  ): void => {
    if (graph === null) return;
    const context = graph.context;
    const startAt = context.currentTime + delaySeconds;
    const oscillator = context.createOscillator();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(fromHz, startAt);
    if (toHz !== fromHz) {
      oscillator.frequency.linearRampToValueAtTime(toHz, startAt + durationSeconds);
    }
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(SILENT_GAIN, startAt);
    envelope.gain.exponentialRampToValueAtTime(
      Math.max(peakGain, SILENT_GAIN),
      startAt + 0.012,
    );
    envelope.gain.exponentialRampToValueAtTime(
      SILENT_GAIN,
      startAt + durationSeconds,
    );
    oscillator.connect(envelope);
    envelope.connect(output ?? graph.master);
    oscillator.start(startAt);
    oscillator.stop(startAt + durationSeconds + 0.03);
  };

  const playNoiseBurst = (
    durationSeconds: number,
    peakGain: number,
    cutoffHz: number,
  ): void => {
    if (graph === null) return;
    const context = graph.context;
    const now = context.currentTime;
    const source = context.createBufferSource();
    source.buffer = createBrownNoiseBuffer(context, durationSeconds);
    const filter = context.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = cutoffHz;
    filter.Q.value = 0.8;
    const envelope = context.createGain();
    envelope.gain.setValueAtTime(SILENT_GAIN, now);
    envelope.gain.exponentialRampToValueAtTime(
      Math.max(peakGain, SILENT_GAIN),
      now + 0.008,
    );
    envelope.gain.exponentialRampToValueAtTime(SILENT_GAIN, now + durationSeconds);
    source.connect(filter);
    filter.connect(envelope);
    envelope.connect(graph.master);
    source.start(now);
    source.stop(now + durationSeconds + 0.02);
  };

  const audible = (): boolean => !destroyed && enabled && graph !== null;

  if (typeof window !== "undefined") {
    gestureHandler = (): void => unlock();
    window.addEventListener("pointerdown", gestureHandler, { passive: true });
    window.addEventListener("keydown", gestureHandler);
  }

  if (typeof document !== "undefined") {
    hidden = document.visibilityState === "hidden" || document.hidden === true;
    visibilityHandler = (): void => {
      hidden = document.visibilityState === "hidden" || document.hidden === true;
      rampMaster(0.25);
      if (!hidden && graph !== null && graph.context.state === "suspended") {
        try {
          void graph.context.resume().catch(() => undefined);
        } catch {
          // 忽略恢复失败。
        }
      }
    };
    document.addEventListener("visibilitychange", visibilityHandler);
  }

  return {
    unlock,

    setEnabled(nextEnabled: boolean): void {
      if (destroyed) return;
      enabled = nextEnabled;
      rampMaster(MASTER_FADE_SECONDS);
    },

    setVolume(nextVolume: number): void {
      if (destroyed) return;
      volume = clampVolume(nextVolume);
      rampMaster(MASTER_FADE_SECONDS);
    },

    setAtmosphere(nextAtmosphere: SoundAtmosphere): void {
      if (destroyed) return;
      atmosphere = nextAtmosphere;
      applyAtmosphere(0.8);
    },

    setThrust(active: boolean): void {
      if (destroyed) return;
      thrustActive = active;
      applyThrust(0.25);
    },

    setDucking(active: boolean): void {
      if (destroyed) return;
      if (ducking === active) return;
      ducking = active;
      applyDucking(active ? DUCK_ATTACK_SECONDS : DUCK_RELEASE_SECONDS);
    },

    playClick(): void {
      if (!audible()) return;
      playTone(760, 540, 0.06, 0.03, "sine");
    },

    playTick(): void {
      if (!audible()) return;
      // 朗读期间直接吞掉打字机滴答，避免首句前 200ms 的「哒哒」压过气声。
      if (ducking) return;
      const nowMs = Date.now();
      if (nowMs - lastTickMs < TICK_INTERVAL_MS) return;
      lastTickMs = nowMs;
      playTone(1180, 1120, 0.028, 0.012, "triangle");
    },

    playScan(): void {
      if (!audible()) return;
      playTone(300, 660, 0.36, 0.025, "sine");
      playTone(600, 990, 0.36, 0.012, "sine", 0.04);
    },

    playSolved(): void {
      if (!audible()) return;
      // 克制的五度 / 八度：C5–G5–C6，逐级轻推，不做胜利号角。
      playTone(523.25, 523.25, 0.85, 0.045, "sine");
      playTone(783.99, 783.99, 0.85, 0.032, "sine", 0.06);
      playTone(1046.5, 1046.5, 0.95, 0.022, "sine", 0.12);
    },

    playReject(): void {
      if (!audible()) return;
      playTone(196, 146, 0.22, 0.04, "triangle");
      vibrate(30);
    },

    playImpact(): void {
      if (!audible()) return;
      playTone(62, 42, 0.5, 0.13, "sine");
      playNoiseBurst(0.2, 0.16, 160);
      vibrate([40, 30, 60]);
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      removeGestureListeners();
      if (visibilityHandler !== null && typeof document !== "undefined") {
        document.removeEventListener("visibilitychange", visibilityHandler);
        visibilityHandler = null;
      }
      for (const timer of timers) clearTimeout(timer);
      timers.clear();

      const current = graph;
      graph = null;
      if (current === null) return;
      for (const source of current.sources) {
        try {
          source.stop();
        } catch {
          // 已停止的源再次 stop 会抛错，忽略。
        }
      }
      for (const oscillator of current.oscillators) {
        try {
          oscillator.stop();
        } catch {
          // 同上。
        }
      }
      for (const node of current.nodes) {
        try {
          node.disconnect();
        } catch {
          // 已断开的节点忽略。
        }
      }
      try {
        void current.context.close().catch(() => undefined);
      } catch {
        // 某些实现 close() 同步抛错。
      }
    },
  };
}
