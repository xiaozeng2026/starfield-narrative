/**
 * 同步单实例语音播放器：复用一枚 <audio>，按 clipId 播放 `./audio/voice/<id>.mp3`。
 *
 * 设计要点（设计稿 5.3 节）：
 * - 路径用相对路径字符串，依赖 document.baseURI，不用 import.meta.url；
 * - 点击手势内同步调用 play()，借此完成 iOS / 微信的手势解锁；
 * - 停止只做 pause() + currentTime = 0，绝不写 src = ""；
 * - 所有 play() 拒绝都被吞掉，AbortError 静默、NotAllowedError 记为 blocked、
 *   其余（含 404 / onerror）只把当前这一句标为 unavailable，绝不冒泡成未捕获拒绝。
 */

export type VoicePlayerState = "idle" | "loading" | "playing" | "blocked" | "unavailable";

export interface VoicePlayerOptions {
  /** 注入音频工厂，便于 Node Vitest；缺省用全局 Audio。返回 null 表示环境不支持。 */
  readonly createAudio?: () => AudioLike | null;
  readonly enabled?: boolean;
  readonly volume?: number;
}

/** 只声明本模块真正用到的最小音频能力，避免在 Node 里依赖 DOM 类型。 */
export interface AudioLike {
  src: string;
  muted: boolean;
  volume: number;
  currentTime: number;
  play(): Promise<void> | void;
  pause(): void;
  addEventListener(type: string, listener: () => void): void;
  removeEventListener?(type: string, listener: () => void): void;
}

export interface VoicePlayer {
  play(clipId: string): void;
  stop(): void;
  setEnabled(enabled: boolean): void;
  setVolume(volume: number): void;
  getState(): VoicePlayerState;
  getClipId(): string | null;
  /** 订阅状态变化；返回退订函数。回调立即不会触发，只有真正变化时才通知。 */
  onChange(listener: (state: VoicePlayerState, clipId: string | null) => void): () => void;
  destroy(): void;
}

const CLIP_PATH_PREFIX = "./audio/voice/";

/** NaN 归零，±Infinity 归到端点，其余钳制到 [0, 1]（与 soundEngine.clampVolume 同语义）。 */
function clampVolume(value: number): number {
  if (Number.isNaN(value)) return 0;
  if (!Number.isFinite(value)) return value > 0 ? 1 : 0;
  return Math.min(1, Math.max(0, value));
}

function createDefaultAudio(): AudioLike | null {
  if (typeof Audio === "undefined") return null;
  try {
    const element = new Audio();
    element.preload = "auto";
    return element;
  } catch {
    return null;
  }
}

export function createVoicePlayer(options: VoicePlayerOptions = {}): VoicePlayer {
  const factory = options.createAudio ?? createDefaultAudio;
  let enabled = options.enabled ?? true;
  let volume = clampVolume(options.volume ?? 1);
  let audio: AudioLike | null = null;
  let audioReady = false;
  let currentClipId: string | null = null;
  let state: VoicePlayerState = "idle";
  let playSeq = 0;
  let destroyed = false;
  const listeners = new Set<(state: VoicePlayerState, clipId: string | null) => void>();

  const emit = (next: VoicePlayerState): void => {
    if (state === next) return;
    state = next;
    for (const listener of listeners) listener(state, currentClipId);
  };

  const handleErrorEvent = (): void => {
    if (currentClipId === null) return;
    emit("unavailable");
  };

  /** 一句正常播完：立刻回到 idle，让按钮切回「重听」并释放 soundEngine 的 ducking。 */
  const handleEndedEvent = (): void => {
    if (destroyed || currentClipId === null) return;
    playSeq += 1;
    currentClipId = null;
    emit("idle");
  };

  const ensureAudio = (): AudioLike | null => {
    if (audio !== null) return audio;
    try {
      audio = factory();
    } catch {
      audio = null;
    }
    if (audio !== null && !audioReady) {
      audioReady = true;
      audio.addEventListener("error", handleErrorEvent);
      audio.addEventListener("ended", handleEndedEvent);
    }
    return audio;
  };

  const applyMuted = (element: AudioLike): void => {
    element.muted = !enabled || volume <= 0.001;
    element.volume = clampVolume(volume);
  };

  const stopPlayback = (): void => {
    if (destroyed) return;
    playSeq += 1;
    currentClipId = null;
    if (audio !== null) {
      try {
        audio.pause();
        audio.currentTime = 0;
      } catch {
        // 媒体尚未加载或已被卸载时 pause 可能抛错，忽略。
      }
    }
    emit("idle");
  };

  return {
    play(clipId: string): void {
      if (destroyed) return;
      // 静音开关关闭时直接返回：不发请求、不改状态，避免「关了开关还在偷偷播」。
      if (!enabled) return;
      const element = ensureAudio();
      if (element === null) {
        currentClipId = clipId;
        emit("unavailable");
        return;
      }
      // 同一句正在加载 / 播放时不重来；不同句一律打断并递增序号，旧回调自动作废。
      if (currentClipId === clipId && (state === "loading" || state === "playing")) return;

      const seq = playSeq + 1;
      playSeq = seq;
      currentClipId = clipId;
      applyMuted(element);
      try {
        element.src = `${CLIP_PATH_PREFIX}${clipId}.mp3`;
        element.currentTime = 0;
      } catch {
        emit("unavailable");
        return;
      }
      emit("loading");

      let result: Promise<void> | void;
      try {
        result = element.play();
      } catch {
        emit("unavailable");
        return;
      }
      if (typeof result === "undefined") {
        emit("playing");
        return;
      }
      void result
        .then(() => {
          if (seq !== playSeq || destroyed) return;
          emit("playing");
        })
        .catch((error: unknown) => {
          if (seq !== playSeq || destroyed) return;
          const name = (error as { name?: string } | null)?.name ?? "";
          if (name === "AbortError") return;
          emit(name === "NotAllowedError" ? "blocked" : "unavailable");
        });
    },

    stop: stopPlayback,

    setEnabled(nextEnabled: boolean): void {
      if (destroyed) return;
      enabled = nextEnabled;
      if (audio !== null) applyMuted(audio);
      if (!enabled) stopPlayback();
    },

    setVolume(nextVolume: number): void {
      if (destroyed) return;
      volume = clampVolume(nextVolume);
      if (audio !== null) applyMuted(audio);
    },

    getState(): VoicePlayerState {
      return state;
    },

    getClipId(): string | null {
      return currentClipId;
    },

    onChange(listener: (state: VoicePlayerState, clipId: string | null) => void): () => void {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    destroy(): void {
      if (destroyed) return;
      destroyed = true;
      playSeq += 1;
      listeners.clear();
      if (audio !== null) {
        try {
          audio.pause();
          audio.currentTime = 0;
          audio.removeEventListener?.("error", handleErrorEvent);
          audio.removeEventListener?.("ended", handleEndedEvent);
        } catch {
          // 同上，忽略卸载期异常。
        }
        audio = null;
      }
      currentClipId = null;
      state = "idle";
    },
  };
}
