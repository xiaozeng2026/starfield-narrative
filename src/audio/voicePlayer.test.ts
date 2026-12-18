import { describe, expect, it } from "vitest";
import { createVoicePlayer, type AudioLike } from "./voicePlayer";

type Pending = { resolve: () => void; reject: (error: unknown) => void };

/** 可完全操控 play() 落点的音频替身：手动 resolve / reject / 触发 error 事件。 */
class MockAudio implements AudioLike {
  src = "";
  muted = false;
  volume = 1;
  currentTime = 0;
  playCalls = 0;
  pauseCalls = 0;
  private readonly listeners = new Map<string, Array<() => void>>();
  private readonly pending: Pending[] = [];

  play(): Promise<void> {
    this.playCalls += 1;
    return new Promise<void>((resolve, reject) => {
      this.pending.push({ resolve, reject });
    });
  }

  pause(): void {
    this.pauseCalls += 1;
  }

  addEventListener(type: string, listener: () => void): void {
    const bucket = this.listeners.get(type) ?? [];
    bucket.push(listener);
    this.listeners.set(type, bucket);
  }

  removeEventListener(type: string, listener: () => void): void {
    const bucket = this.listeners.get(type) ?? [];
    this.listeners.set(
      type,
      bucket.filter((item) => item !== listener),
    );
  }

  resolveLatest(): void {
    this.pending.at(-1)?.resolve();
  }

  resolveFirst(): void {
    this.pending[0]?.resolve();
  }

  rejectLatest(error: unknown): void {
    this.pending.at(-1)?.reject(error);
  }

  emit(type: string): void {
    for (const listener of this.listeners.get(type) ?? []) listener();
  }

  listenerCount(type: string): number {
    return (this.listeners.get(type) ?? []).length;
  }
}

/** 让 microtask 队列跑空，用于观察 play() 的 then / catch 副作用。 */
const flush = (): Promise<void> => new Promise((resolve) => setTimeout(resolve, 0));

describe("voicePlayer", () => {
  it("环境无 Audio 时降级为 unavailable，不抛错", () => {
    const player = createVoicePlayer({ createAudio: () => null });
    expect(() => player.play("a1-01-wake")).not.toThrow();
    expect(player.getState()).toBe("unavailable");
    player.destroy();
  });

  it("按 clipId 生成相对路径，播放成功后进入 playing", async () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    player.play("a1-01-wake");
    expect(audio.src).toBe("./audio/voice/a1-01-wake.mp3");
    expect(player.getState()).toBe("loading");
    audio.resolveLatest();
    await flush();
    expect(player.getState()).toBe("playing");
    expect(player.getClipId()).toBe("a1-01-wake");
  });

  it("同一句正在播放时不重复起播", () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    player.play("a1-01-wake");
    player.play("a1-01-wake");
    expect(audio.playCalls).toBe(1);
  });

  it("快速连切时旧 play 的 resolve 不覆盖新状态（playSeq 防叠音）", async () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    player.play("a1-01-wake");
    player.play("a1-02-why-you");
    audio.resolveFirst();
    await flush();
    // 第二个请求仍未 resolve，第一个的迟到回调必须被丢弃
    expect(player.getState()).toBe("loading");
    expect(player.getClipId()).toBe("a1-02-why-you");
  });

  it("AbortError 静默忽略，保持 loading 且不产生未捕获拒绝", async () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    player.play("a1-01-wake");
    audio.rejectLatest(Object.assign(new Error("aborted"), { name: "AbortError" }));
    await flush();
    expect(player.getState()).toBe("loading");
  });

  it("NotAllowedError 记为 blocked，按钮可改提示再次点击", async () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    player.play("a1-01-wake");
    audio.rejectLatest(Object.assign(new Error("blocked"), { name: "NotAllowedError" }));
    await flush();
    expect(player.getState()).toBe("blocked");
  });

  it("onerror（404 / 断网）只把当前句标为 unavailable，切下一句自动恢复", async () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    player.play("a1-01-wake");
    audio.emit("error");
    expect(player.getState()).toBe("unavailable");
    player.play("a1-02-why-you");
    expect(player.getState()).toBe("loading");
  });

  it("停止只做 pause + currentTime=0，绝不写 src 为空", () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    player.play("a1-01-wake");
    audio.currentTime = 12;
    player.stop();
    expect(audio.pauseCalls).toBe(1);
    expect(audio.currentTime).toBe(0);
    expect(audio.src).toBe("./audio/voice/a1-01-wake.mp3");
    expect(player.getState()).toBe("idle");
  });

  it("muted 跟随开关与音量，音量 <= 0.001 强制静音", () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio, enabled: true, volume: 0.8 });
    player.play("a1-01-wake");
    expect(audio.muted).toBe(false);
    player.setVolume(0);
    expect(audio.muted).toBe(true);
    player.setVolume(0.5);
    expect(audio.muted).toBe(false);
    player.setEnabled(false);
    expect(audio.muted).toBe(true);
    expect(player.getState()).toBe("idle");
  });

  it("destroy 幂等，并移除 error 监听", () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    player.play("a1-01-wake");
    expect(() => {
      player.destroy();
      player.destroy();
      player.play("a1-02-why-you");
    }).not.toThrow();
    expect(player.getState()).toBe("idle");
    expect(player.getClipId()).toBeNull();
  });

  it("播放结束（ended）后回到 idle、clipId 归零，并允许单次点击重播", async () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    const seen: Array<[string, string | null]> = [];
    player.onChange((state, clipId) => seen.push([state, clipId]));

    player.play("a1-01-wake");
    audio.resolveLatest();
    await flush();
    expect(player.getState()).toBe("playing");

    audio.emit("ended");
    expect(player.getState()).toBe("idle");
    expect(player.getClipId()).toBeNull();
    expect(seen.at(-1)).toEqual(["idle", null]);

    // 单次 play 即可重播（不需要点两次）
    player.play("a1-01-wake");
    expect(audio.playCalls).toBe(2);
    expect(player.getState()).toBe("loading");
    expect(player.getClipId()).toBe("a1-01-wake");
  });

  it("静音开关关闭时 play 直接返回：不发请求、不改 src、保持 idle", () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio, enabled: false });
    player.play("a1-01-wake");
    expect(audio.playCalls).toBe(0);
    expect(audio.src).toBe("");
    expect(player.getState()).toBe("idle");
    expect(player.getClipId()).toBeNull();

    player.setEnabled(true);
    player.play("a1-01-wake");
    expect(audio.playCalls).toBe(1);
    expect(audio.src).toBe("./audio/voice/a1-01-wake.mp3");
  });

  it("destroy 同时解绑 error 与 ended 监听", () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    player.play("a1-01-wake");
    expect(audio.listenerCount("error")).toBe(1);
    expect(audio.listenerCount("ended")).toBe(1);
    player.destroy();
    expect(audio.listenerCount("error")).toBe(0);
    expect(audio.listenerCount("ended")).toBe(0);
  });

  it("onChange 只在状态真正变化时通知", () => {
    const audio = new MockAudio();
    const player = createVoicePlayer({ createAudio: () => audio });
    const seen: string[] = [];
    const off = player.onChange((state) => seen.push(state));
    player.play("a1-01-wake");
    player.play("a1-01-wake");
    player.stop();
    off();
    player.play("a1-02-why-you");
    expect(seen).toEqual(["loading", "idle"]);
  });
});
