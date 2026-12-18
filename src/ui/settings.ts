import {
  detectDefaultQuality,
  isQualityTier,
  QUALITY_PRESETS,
  QUALITY_TIERS,
  type QualityTier,
} from "../scene3d/quality";
import { createFocusTrap } from "./focusTrap";

/**
 * 舰桥设置中心：统一管理画质档位、声景音量、字幕速率、减弱动效与本地存档工具。
 * 所有配置采用独立 Schema（sfs:settings:v1）校验持久化，损坏或隐私模式下安全降级。
 */

export const SETTINGS_STORAGE_KEY = "sfs:settings:v1";
export const APP_VERSION = "1.1.0";

export interface AppSettings {
  readonly version: 1;
  readonly quality: QualityTier;
  readonly soundEnabled: boolean;
  readonly volume: number;
  readonly instantText: boolean;
  readonly reduceMotion: boolean;
}

export function createDefaultSettings(): AppSettings {
  return {
    version: 1,
    quality: detectDefaultQuality(),
    soundEnabled: true,
    volume: 0.7,
    instantText: false,
    reduceMotion: false,
  };
}

export function parseSettings(raw: string | null): AppSettings {
  const defaults = createDefaultSettings();
  if (raw === null || raw.trim() === "") return defaults;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== "object" || parsed === null) return defaults;
    const obj = parsed as Record<string, unknown>;
    if (obj.version !== 1) return defaults;
    const quality = isQualityTier(obj.quality) ? obj.quality : defaults.quality;
    const soundEnabled = typeof obj.soundEnabled === "boolean" ? obj.soundEnabled : defaults.soundEnabled;
    const rawVol = typeof obj.volume === "number" && Number.isFinite(obj.volume) ? obj.volume : defaults.volume;
    const volume = Math.min(Math.max(rawVol, 0), 1);
    const instantText = typeof obj.instantText === "boolean" ? obj.instantText : defaults.instantText;
    const reduceMotion = typeof obj.reduceMotion === "boolean" ? obj.reduceMotion : defaults.reduceMotion;
    return {
      version: 1,
      quality,
      soundEnabled,
      volume,
      instantText,
      reduceMotion,
    };
  } catch {
    return defaults;
  }
}

export function loadSettings(): AppSettings {
  try {
    if (typeof localStorage === "undefined") return createDefaultSettings();
    return parseSettings(localStorage.getItem(SETTINGS_STORAGE_KEY));
  } catch {
    return createDefaultSettings();
  }
}

export function saveSettings(settings: AppSettings): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(settings));
  } catch {
    // 隐私模式或配额受限时静默忽略，不影响运行。
  }
}

export interface SettingsModalOptions {
  readonly getSettings: () => AppSettings;
  readonly onChange: (next: AppSettings) => void;
  readonly onExportSave: () => void;
  readonly onResetRun: () => void;
  readonly onClose: () => void;
}

export interface SettingsModalHandle {
  readonly el: HTMLElement;
  sync(): void;
  open(): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

export function createSettingsModal(options: SettingsModalOptions): SettingsModalHandle {
  const backdrop = document.createElement("div");
  backdrop.className = "settings-backdrop";
  backdrop.hidden = true;

  const dialog = document.createElement("section");
  dialog.className = "settings-dialog";
  dialog.setAttribute("role", "dialog");
  dialog.setAttribute("aria-modal", "true");
  dialog.setAttribute("aria-label", "舰桥设置");

  const header = document.createElement("div");
  header.className = "settings-head";
  const titleWrap = document.createElement("div");
  titleWrap.className = "settings-title-wrap";
  const kicker = document.createElement("span");
  kicker.className = "settings-kicker";
  kicker.textContent = `BRIDGE CONFIG // v${APP_VERSION}`;
  const title = document.createElement("h2");
  title.className = "settings-title";
  title.textContent = "舰桥设置";
  titleWrap.append(kicker, title);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "settings-close";
  closeBtn.textContent = "关闭";
  header.append(titleWrap, closeBtn);

  const body = document.createElement("div");
  body.className = "settings-body";

  // 1. 渲染画质档位
  const qualityGroup = document.createElement("div");
  qualityGroup.className = "settings-row";
  const qualityLabel = document.createElement("div");
  qualityLabel.className = "settings-label-col";
  const qualityName = document.createElement("span");
  qualityName.className = "settings-label";
  qualityName.textContent = "渲染画质";
  const qualityDesc = document.createElement("span");
  qualityDesc.className = "settings-desc";
  qualityDesc.textContent = "自动适配 GPU 负载，低帧率可切均衡或省电";
  qualityLabel.append(qualityName, qualityDesc);

  const qualitySwitch = document.createElement("div");
  qualitySwitch.className = "settings-segmented";
  const qualityButtons = QUALITY_TIERS.map((tier) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.textContent = QUALITY_PRESETS[tier].label;
    btn.dataset.tier = tier;
    btn.addEventListener("click", () => {
      options.onChange({ ...options.getSettings(), quality: tier });
      sync();
    });
    qualitySwitch.append(btn);
    return btn;
  });
  qualityGroup.append(qualityLabel, qualitySwitch);

  // 2. 影院声景开关 + 音量滑块
  const soundGroup = document.createElement("div");
  soundGroup.className = "settings-row";
  const soundLabel = document.createElement("div");
  soundLabel.className = "settings-label-col";
  const soundName = document.createElement("span");
  soundName.className = "settings-label";
  soundName.textContent = "舰桥声景与老者朗读";
  const soundDesc = document.createElement("span");
  soundDesc.className = "settings-desc";
  soundDesc.textContent = "Web Audio 实时合成 + 老者航行日志朗读（同一开关与音量）";
  soundLabel.append(soundName, soundDesc);

  const soundControls = document.createElement("div");
  soundControls.className = "settings-audio-controls";
  const soundToggle = document.createElement("button");
  soundToggle.type = "button";
  soundToggle.className = "settings-toggle";
  soundToggle.addEventListener("click", () => {
    const cur = options.getSettings();
    options.onChange({ ...cur, soundEnabled: !cur.soundEnabled });
    sync();
  });

  const volumeSlider = document.createElement("input");
  volumeSlider.type = "range";
  volumeSlider.className = "settings-slider";
  volumeSlider.min = "0";
  volumeSlider.max = "100";
  volumeSlider.step = "5";
  volumeSlider.setAttribute("aria-label", "主音量");
  volumeSlider.addEventListener("input", () => {
    const vol = Number(volumeSlider.value) / 100;
    // 只改音量，不隐式篡改开关语义：拖到 0 不等于玩家关掉了声景开关。
    options.onChange({ ...options.getSettings(), volume: vol });
    sync();
  });

  const volumeReadout = document.createElement("span");
  volumeReadout.className = "settings-readout";
  soundControls.append(soundToggle, volumeSlider, volumeReadout);
  soundGroup.append(soundLabel, soundControls);

  // 3. 字幕速度
  const textGroup = document.createElement("div");
  textGroup.className = "settings-row";
  const textLabel = document.createElement("div");
  textLabel.className = "settings-label-col";
  const textName = document.createElement("span");
  textName.className = "settings-label";
  textName.textContent = "字幕显现方式";
  const textDesc = document.createElement("span");
  textDesc.className = "settings-desc";
  textDesc.textContent = "快速复查或答辩演示时可切换为瞬时全文显现";
  textLabel.append(textName, textDesc);

  const textToggle = document.createElement("button");
  textToggle.type = "button";
  textToggle.className = "settings-toggle";
  textToggle.addEventListener("click", () => {
    const cur = options.getSettings();
    options.onChange({ ...cur, instantText: !cur.instantText });
    sync();
  });
  textGroup.append(textLabel, textToggle);

  // 4. 减弱动态效果
  const motionGroup = document.createElement("div");
  motionGroup.className = "settings-row";
  const motionLabel = document.createElement("div");
  motionLabel.className = "settings-label-col";
  const motionName = document.createElement("span");
  motionName.className = "settings-label";
  motionName.textContent = "减弱动态效果";
  const motionDesc = document.createElement("span");
  motionDesc.className = "settings-desc";
  motionDesc.textContent = "关闭船体微晃、流星与飞行侧倾（防 3D 眩晕）";
  motionLabel.append(motionName, motionDesc);

  const motionToggle = document.createElement("button");
  motionToggle.type = "button";
  motionToggle.className = "settings-toggle";
  motionToggle.addEventListener("click", () => {
    const cur = options.getSettings();
    options.onChange({ ...cur, reduceMotion: !cur.reduceMotion });
    sync();
  });
  motionGroup.append(motionLabel, motionToggle);

  // 5. 本地数据与存档管理
  const dataGroup = document.createElement("div");
  dataGroup.className = "settings-footer";
  const exportBtn = document.createElement("button");
  exportBtn.type = "button";
  exportBtn.className = "settings-action";
  exportBtn.textContent = "导出本机存档";
  exportBtn.addEventListener("click", () => {
    options.onExportSave();
  });

  const resetBtn = document.createElement("button");
  resetBtn.type = "button";
  resetBtn.className = "settings-action settings-action-danger";
  resetBtn.textContent = "清空进度重开";
  resetBtn.addEventListener("click", () => {
    close();
    options.onResetRun();
  });

  dataGroup.append(exportBtn, resetBtn);
  body.append(qualityGroup, soundGroup, textGroup, motionGroup);
  dialog.append(header, body, dataGroup);
  backdrop.append(dialog);

  const focusTrap = createFocusTrap(dialog);
  let opened = false;

  const sync = (): void => {
    const s = options.getSettings();
    for (const btn of qualityButtons) {
      btn.setAttribute("aria-pressed", String(btn.dataset.tier === s.quality));
    }
    soundToggle.setAttribute("aria-pressed", String(s.soundEnabled));
    soundToggle.textContent = s.soundEnabled ? "已开启" : "已静音";
    volumeSlider.value = String(Math.round(s.volume * 100));
    volumeReadout.textContent = `${Math.round(s.volume * 100)}%`;

    textToggle.setAttribute("aria-pressed", String(s.instantText));
    textToggle.textContent = s.instantText ? "瞬时全文" : "逐字打字机";

    motionToggle.setAttribute("aria-pressed", String(s.reduceMotion));
    motionToggle.textContent = s.reduceMotion ? "已减弱" : "标准动态";
  };

  const open = (): void => {
    opened = true;
    sync();
    backdrop.hidden = false;
    focusTrap.activate(closeBtn);
  };

  const close = (): void => {
    if (!opened) return;
    opened = false;
    backdrop.hidden = true;
    focusTrap.deactivate();
    options.onClose();
  };

  const onBackdropClick = (event: MouseEvent): void => {
    if (event.target === backdrop) close();
  };
  const onKeyDown = (event: KeyboardEvent): void => {
    if (!opened) return;
    if (event.code === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };

  closeBtn.addEventListener("click", close);
  backdrop.addEventListener("click", onBackdropClick);
  window.addEventListener("keydown", onKeyDown);

  sync();

  return {
    el: backdrop,
    sync,
    open,
    close,
    isOpen: () => opened,
    destroy: () => {
      focusTrap.destroy();
      closeBtn.removeEventListener("click", close);
      backdrop.removeEventListener("click", onBackdropClick);
      window.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
    },
  };
}
