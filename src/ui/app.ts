import { ACT1_LINES } from "../../content/act1";
import { ACT2_LINES } from "../../content/act2";
import { ACT3_LINES } from "../../content/act3";
import type { EndingId } from "../../content/endings";
import { fillTemplate } from "../../content/fill";
import type { NarrativeLine } from "../../content/schema";
import {
  ASTEROID_HIT_FUEL_COST_KMS,
  COGNITION_LOW_THRESHOLD,
  DIVE_TIERS,
  FUEL_APPROACH_WELL_KMS,
  FUEL_ESCAPE_KMS,
  FUEL_FAIL_BELOW_KMS,
  FUEL_RESUPPLY_KMS,
  OBSERVATION_LOCAL_MONTHS,
  PUZZLE4_EVIDENCE_TOTAL,
} from "../config/balance";
import {
  createEmptyPlaytestTelemetry,
  formatPlaytestReceipt,
  markAutopilotUsed,
  markPlaytestEnded,
  markPlaytestStarted,
  markPuzzleEntered,
  markPuzzleSolved,
  markSurfaceEnded,
  markSurfaceEntered,
  parsePlaytestTelemetry,
  PLAYTEST_STORAGE_KEY,
  recordCodexOpened,
  recordFlightCollision,
  recordPuzzleAttempt,
  type PlaytestTelemetry,
} from "../game/playtestTelemetry";
import {
  computeLearningGain,
  createEmptyQuizRecord,
  parseQuizRecord,
  QUIZ_STORAGE_KEY,
  type QuizPhase,
  type QuizRecord,
} from "../game/quiz";
import {
  applyRunAction,
  createInitialRunState,
  derivePhase,
  FORECAST_QUOTA,
  SECOND_LEG_NET_FUEL_KMS,
  type FlightLeg,
  type RunAction,
  type RunActionResult,
  type RunState,
} from "../game/run";
import { canRollbackTo, recordActCheckpoint, type ActCheckpoint } from "../game/actCheckpoint";
import type { Ending, FinalChoice, GameState } from "../game/types";
import { PLANETS } from "../game/puzzles/fixtures";
import { elapsedMonthsFar } from "../physics/timeDilation";
import { createSoundEngine } from "../audio/soundEngine";
import { createVoicePlayer } from "../audio/voicePlayer";
import { mount as mountScene, type QualityTier, type SceneEnvironment, type SurfaceStationId } from "../scene3d/index";
import { QUALITY_PRESETS } from "../scene3d/quality";
import type { CodexModalHandle } from "./codex";
import { createEndingPanel, createFinalChoicePanel, describeRecoveryHint } from "./ending";
import type { MissionReportInput, MissionReportModalHandle } from "./missionReport";
import { createPlayer, type NarrativeDepth, type PlayerChange } from "./player";
import { createPuzzle1 } from "./puzzle1";
import { createPuzzle2 } from "./puzzle2";
import { createPuzzle3 } from "./puzzle3";
import { createPuzzle4 } from "./puzzle4";
import type { QuizModalHandle } from "./quizModal";
import { renderResources } from "./resources";
import {
  clearRunArchives,
  loadRunArchive,
  RUN_CONTENT_VERSION,
  RUN_SCHEMA_VERSION,
  saveRunArchive,
  type SavedRunV2,
} from "./runStorage";
import { sanitizePlanetName } from "./sanitize";
import {
  createSettingsModal,
  loadSettings,
  saveSettings,
  type AppSettings,
} from "./settings";
// 第三幕才用到的实地探勘整体走动态 import，类型仍然静态引入（编译期擦除，不进主包）
import type {
  OrbitProbePanelHandle,
  SurfaceSurveyHandle,
} from "./surfaceSurvey";
import { createTitleScreen, type TitleArchiveWarning, type TitleScreenHandle } from "./titleScreen";
import { createTypewriter } from "./typewriter";

const DEPTHS: readonly NarrativeDepth[] = [1, 2, 3];
/** 深度按钮中文化：故事 = 深度 1，简述 = 2，数据 = 3。移动端不再只剩孤立数字。 */
const DEPTH_LABELS: Readonly<Record<NarrativeDepth, string>> = {
  1: "故事",
  2: "简述",
  3: "数据",
};
const LINES = [...ACT1_LINES, ...ACT2_LINES, ...ACT3_LINES];

/** b2-03-observation 在下潜选择之前出现，只能给预检基准值 */
const PRE_DIVE_REFERENCE_R_OVER_RS = 1.5;
const PRE_DIVE_REFERENCE_MONTHS = elapsedMonthsFar(
  OBSERVATION_LOCAL_MONTHS,
  PRE_DIVE_REFERENCE_R_OVER_RS,
);

const DEFAULT_PLANET_LABEL = "ARC-219 d";
const LOW_COGNITION_CLASS = "is-low-cognition";

function padTwoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

function downloadJsonText(filename: string, content: string): void {
  const blob = new Blob([content], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** 四幕窗外环境：与设计文档 §3.3 的节点划分一致。 */
function environmentFor(id: string): SceneEnvironment {
  if (id.startsWith("a1-")) return "starfield";
  if (id === "b2-01-arrival") return "blackHole";
  if (id === "b2-02-slingshot") return "slingshotPlanet";
  if (id === "b2-03-observation" || id === "b2-04-dive-choice") return "blackHole";
  if (id === "b2-05-settlement" || id === "b2-05b-silence") return "blackHole";
  return "candidatePlanet";
}

function isTypingTarget(target: EventTarget | null): boolean {
  return (
    target instanceof HTMLInputElement ||
    target instanceof HTMLTextAreaElement ||
    target instanceof HTMLSelectElement
  );
}

/** 幕次标题：顶栏紧凑 4~5 字，替代原来只写「航段」的标签。 */
const ACT_TITLES: Readonly<Record<string, string>> = {
  a1: "一幕·醒船",
  b2: "二幕·引力井",
  c3: "三幕·抉择",
};

function actTitleFor(nodeId: string): string {
  return ACT_TITLES[nodeId.slice(0, 2)] ?? "航段";
}

function readInitialQuizRecord(): QuizRecord {
  try {
    if (typeof localStorage === "undefined") return createEmptyQuizRecord();
    return parseQuizRecord(localStorage.getItem(QUIZ_STORAGE_KEY));
  } catch {
    return createEmptyQuizRecord();
  }
}

function currentViewportLabel(): string {
  if (typeof window === "undefined") return "unknown";
  return `${Math.round(window.innerWidth)}x${Math.round(window.innerHeight)}`;
}

function readSessionPlaytest(): PlaytestTelemetry {
  try {
    if (typeof sessionStorage === "undefined") return createEmptyPlaytestTelemetry();
    return parsePlaytestTelemetry(sessionStorage.getItem(PLAYTEST_STORAGE_KEY));
  } catch {
    return createEmptyPlaytestTelemetry();
  }
}

function writeSessionPlaytest(record: PlaytestTelemetry): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.setItem(PLAYTEST_STORAGE_KEY, JSON.stringify(record));
  } catch {
    // 隐私模式或存储受限时静默忽略，只保留内存计数
  }
}

function clearSessionPlaytest(): void {
  try {
    if (typeof sessionStorage === "undefined") return;
    sessionStorage.removeItem(PLAYTEST_STORAGE_KEY);
  } catch {
    // 静默忽略
  }
}

async function copyPlainText(text: string): Promise<boolean> {
  const fallbackCopy = (): boolean => {
    try {
      const ta = document.createElement("textarea");
      ta.value = text;
      ta.setAttribute("readonly", "");
      ta.style.position = "fixed";
      ta.style.opacity = "0";
      document.body.append(ta);
      ta.select();
      const ok = document.execCommand("copy");
      ta.remove();
      return ok;
    } catch {
      return false;
    }
  };
  if (
    typeof navigator !== "undefined" &&
    navigator.clipboard !== undefined &&
    typeof navigator.clipboard.writeText === "function"
  ) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return fallbackCopy();
    }
  }
  return fallbackCopy();
}

function mountApp(root: HTMLElement, showTitle = true): () => void {
  root.replaceChildren();
  const archiveLoad = loadRunArchive();
  const savedV2: SavedRunV2 | null = archiveLoad.kind === "ok" ? archiveLoad.saved : null;
  let titleOpen = showTitle;
  let title: TitleScreenHandle | null = null;

  const backgroundEl = document.createElement("div");
  backgroundEl.className = "scene-background";
  backgroundEl.setAttribute("aria-hidden", "true");
  root.append(backgroundEl);

  const app = document.createElement("div");
  app.className = "app";
  app.dataset.depth = "1";
  app.dataset.mode = "story";

  const shell = document.createElement("div");
  shell.className = "shell";

  const topbar = document.createElement("header");
  topbar.className = "topbar";

  const mission = document.createElement("div");
  mission.className = "mission";
  const missionLabel = document.createElement("span");
  missionLabel.className = "mission-label";
  missionLabel.textContent = "航段";
  const missionValue = document.createElement("span");
  missionValue.className = "mission-value";
  missionValue.textContent = "—";
  const missionStatus = document.createElement("span");
  missionStatus.className = "mission-status";
  missionStatus.hidden = true;
  const missionMeter = document.createElement("div");
  missionMeter.className = "mission-meter";
  missionMeter.setAttribute("aria-hidden", "true");
  const missionMeterFill = document.createElement("span");
  missionMeterFill.className = "mission-meter-fill";
  missionMeter.append(missionMeterFill);
  mission.append(missionLabel, missionValue, missionStatus, missionMeter);

  const hudRight = document.createElement("div");
  hudRight.className = "hud-right";

  const depthControl = document.createElement("div");
  depthControl.className = "depth-control";
  const depthLabel = document.createElement("span");
  depthLabel.className = "depth-label";
  depthLabel.id = "narrative-depth-label";
  depthLabel.textContent = "叙事深度";
  const depthSwitch = document.createElement("div");
  depthSwitch.className = "depth-switch";
  depthSwitch.setAttribute("role", "group");
  depthSwitch.setAttribute("aria-labelledby", depthLabel.id);
  depthControl.append(depthLabel, depthSwitch);

  const telemetry = document.createElement("aside");
  telemetry.className = "telemetry";
  telemetry.setAttribute("aria-label", "遥测");
  const telemetryHead = document.createElement("div");
  telemetryHead.className = "telemetry-head";
  const telemetryTitle = document.createElement("h2");
  telemetryTitle.className = "telemetry-title";
  telemetryTitle.textContent = "遥测";
  const telemetryNote = document.createElement("span");
  telemetryNote.className = "telemetry-note";
  telemetryNote.textContent = "实时读数";
  telemetryHead.append(telemetryTitle, telemetryNote);
  const resourcesEl = document.createElement("section");
  resourcesEl.className = "resources";
  resourcesEl.setAttribute("aria-label", "资源");
  telemetry.append(telemetryHead, resourcesEl);

  const restartButton = document.createElement("button");
  restartButton.type = "button";
  restartButton.className = "restart-button";
  restartButton.textContent = "重新开始";
  restartButton.hidden = savedV2 === null;

  const codexTopButton = document.createElement("button");
  codexTopButton.type = "button";
  codexTopButton.className = "settings-button";
  codexTopButton.textContent = "图鉴";
  codexTopButton.setAttribute("aria-label", "天体与物理原理图鉴");

  const settingsButton = document.createElement("button");
  settingsButton.type = "button";
  settingsButton.className = "settings-button";
  settingsButton.textContent = "设置";
  settingsButton.setAttribute("aria-label", "舰桥设置");

  hudRight.append(restartButton, codexTopButton, settingsButton, depthControl, telemetry);
  topbar.append(mission, hudRight);

  const workspace = document.createElement("div");
  workspace.className = "workspace";
  const primary = document.createElement("div");
  primary.className = "primary";

  const stage = document.createElement("main");
  stage.className = "stage";
  stage.setAttribute("aria-label", "叙事");
  const lineEl = document.createElement("p");
  lineEl.className = "line";
  lineEl.setAttribute("aria-live", "polite");
  const sourceBadge = document.createElement("span");
  sourceBadge.className = "stage-source";
  sourceBadge.hidden = true;
  const hintEl = document.createElement("p");
  hintEl.className = "hint";
  const voiceButton = document.createElement("button");
  voiceButton.type = "button";
  voiceButton.className = "stage-voice";
  voiceButton.textContent = "点击朗读";
  voiceButton.hidden = true;
  const stageFooter = document.createElement("div");
  stageFooter.className = "stage-footer";
  stageFooter.append(hintEl, voiceButton);
  stage.append(sourceBadge, lineEl, stageFooter);

  const puzzleEl = document.createElement("section");
  puzzleEl.className = "puzzle-area";
  puzzleEl.setAttribute("aria-label", "判读");

  primary.append(stage, puzzleEl);
  workspace.append(primary);

  const flightHint = document.createElement("p");
  flightHint.className = "flight-hint";
  flightHint.textContent =
    "沿信标自动前进（约 13 秒）· " +
    `撞石 −${ASTEROID_HIT_FUEL_COST_KMS.toFixed(2)} km/s，油 < ${FUEL_FAIL_BELOW_KMS.toFixed(1)} 滞留 · ` +
    "A/D 闪避 · W 加速（更耗油）· 可点「自动巡航」";
  flightHint.hidden = true;

  const flightAutopilotButton = document.createElement("button");
  flightAutopilotButton.type = "button";
  flightAutopilotButton.className = "flight-autopilot";
  flightAutopilotButton.setAttribute("aria-pressed", "false");
  flightAutopilotButton.textContent = "自动巡航";
  flightAutopilotButton.hidden = true;

  const flightControls = document.createElement("div");
  flightControls.className = "flight-controls";
  flightControls.hidden = true;

  const stick = document.createElement("div");
  stick.className = "flight-stick";
  stick.setAttribute("role", "group");
  stick.setAttribute("aria-label", "航行摇杆");
  const stickKnob = document.createElement("span");
  stickKnob.className = "flight-stick-knob";
  stick.append(stickKnob);

  const boostButton = document.createElement("button");
  boostButton.type = "button";
  boostButton.className = "flight-boost";
  boostButton.textContent = "加速";

  flightControls.append(stick, boostButton);
  shell.append(topbar, workspace, flightHint, flightAutopilotButton, flightControls);
  app.append(shell);
  root.append(app);

  let appSettings: AppSettings = loadSettings();
  const sound = createSoundEngine({
    enabled: appSettings.soundEnabled,
    volume: appSettings.volume,
  });

  const typewriter = createTypewriter(lineEl, {
    onTick: () => sound.playTick(),
  });
  typewriter.setInstant(appSettings.instantText);

  let runState: RunState = savedV2 !== null ? savedV2.run : createInitialRunState();
  const stateListeners = new Set<(value: GameState) => void>();
  function emitGameState(): void {
    for (const listener of stateListeners) listener(runState.game);
  }
  function subscribeState(listener: (value: GameState) => void): () => void {
    stateListeners.add(listener);
    listener(runState.game);
    return () => {
      stateListeners.delete(listener);
    };
  }
  const unsubscribeResources = subscribeState((value) => {
    renderResources(resourcesEl, value);
    document.documentElement.classList.toggle(
      LOW_COGNITION_CLASS,
      value.cognition < COGNITION_LOW_THRESHOLD,
    );
  });

  const player = createPlayer(LINES, savedV2 === null ? 1 : savedV2.depth);
  if (savedV2 !== null) {
    // 监听器尚未挂载，setNodeId 只定位到规范节点，不触发渲染副作用。
    player.setNodeId(savedV2.run.nodeId);
  }
  const depthButtons = DEPTHS.map((value) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = DEPTH_LABELS[value];
    button.dataset.depth = String(value);
    button.setAttribute("aria-pressed", String(value === player.getDepth()));
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      sound.playClick();
      player.setDepth(value);
      // 释放按钮焦点，避免玩家点完深度后再按 Space 时误触发本按钮而非翻页。
      button.blur();
    });
    depthSwitch.append(button);
    return button;
  });

  let activePuzzle: "puzzle1" | "puzzle2" | "puzzle3" | "puzzle4" | "choice" | null = null;
  let activeFlightLeg: FlightLeg | null = null;
  let flightAutopilot = false;
  let flying = false;
  let frozen = false;
  let renderedId: string | null = null;
  /**
   * 老者语音：同步单实例 <audio>，路径 ./audio/voice/<clipId>.mp3。
   * 只在故事档（depth 1）自动播；5 个被遮蔽的谜题节点改由简报区「听前情」点播。
   */
  const voice = createVoicePlayer({
    enabled: appSettings.soundEnabled,
    volume: appSettings.volume,
  });
  const PUZZLE_NODE_IDS: ReadonlySet<string> = new Set([
    "a1-05-why-here",
    "b2-02-slingshot",
    "b2-04-dive-choice",
    "c3-02-reading",
    "c3-04-choice",
  ]);
  const VOICE_SOURCE_LABELS: Readonly<Record<string, string>> = {
    ai: "航行记录",
    self: "舰长独白",
    broadcast: "续存局广播",
  };

  const syncVoiceButton = (): void => {
    voiceButton.hidden = renderedId === null || voice.getState() === "unavailable";
    if (voiceButton.hidden) return;
    if (player.getDepth() !== 1) {
      voiceButton.textContent = "切回故事听朗读";
    } else if (voice.getState() === "playing" || voice.getState() === "loading") {
      voiceButton.textContent = "停止朗读";
    } else if (voice.getState() === "blocked") {
      voiceButton.textContent = "点击朗读";
    } else {
      voiceButton.textContent = "重听";
    }
  };

  /** 切到后台（切 App / 锁屏）立即停播，避免回来时声音错位。 */
  const onVoiceVisibilityChange = (): void => {
    if (document.hidden) voice.stop();
  };
  document.addEventListener("visibilitychange", onVoiceVisibilityChange);

  voiceButton.addEventListener("click", (event) => {
    event.stopPropagation();
    sound.playClick();
    if (voice.getState() === "playing" || voice.getState() === "loading") {
      voice.stop();
    } else if (player.getDepth() !== 1) {
      player.setDepth(1);
      if (renderedId !== null) voice.play(renderedId);
    } else if (renderedId !== null) {
      voice.play(renderedId);
    }
    voiceButton.blur();
  });

  voice.onChange((state) => {
    sound.setDucking(state === "loading" || state === "playing");
    syncVoiceButton();
    const active = state === "loading" || state === "playing";
    for (const button of puzzleEl.querySelectorAll<HTMLButtonElement>(".puzzle-listen")) {
      const clipId = button.dataset.clip;
      button.textContent = active && clipId !== undefined && voice.getClipId() === clipId ? "停止" : "听前情";
    }
    const endingVoice = root.querySelector<HTMLButtonElement>(".ending-voice");
    if (endingVoice !== null) {
      // 与 .stage-voice 同口径：404 / 解码失败时隐藏按钮，不把死按钮留给玩家。
      endingVoice.hidden = state === "unavailable";
      const clipId = voice.getClipId();
      endingVoice.textContent =
        active && clipId !== null && clipId.startsWith("ending-")
          ? "停止朗读"
          : state === "blocked"
            ? "点击朗读"
            : "重听";
    }
  });
  let currentEnvironment: SceneEnvironment | null = null;
  let endingLayer: HTMLElement | null = null;
  let activeEndingId: EndingId | null = null;
  let playtest: PlaytestTelemetry = readSessionPlaytest();
  const updatePlaytest = (fn: (prev: PlaytestTelemetry) => PlaytestTelemetry): void => {
    const next = fn(playtest);
    if (next === playtest) return;
    playtest = next;
    writeSessionPlaytest(playtest);
  };
  let quizRecord: QuizRecord = readInitialQuizRecord();
  let lastCustomName: string | null = savedV2?.customPlanetName ?? null;
  let planetArchiveLabel: string | null = null;
  let surveyActive = false;
  let surfaceSurvey: SurfaceSurveyHandle | null = null;
  let orbitPanel: OrbitProbePanelHandle | null = null;
  let surfaceLayer: HTMLElement | null = null;
  /**
   * 幕级黑匣子：仅存在于本函数作用域，重开与刷新时自然消失。
   * 绝不写入 sfs:v2，也不改 RUN_CONTENT_VERSION。
   */
  let actCheckpoint: ActCheckpoint | null = null;

  type SurfaceSurveyModule = typeof import("./surfaceSurvey");
  let surfaceSurveyModule: SurfaceSurveyModule | null = null;
  let surfaceSurveyLoad: Promise<SurfaceSurveyModule> | null = null;
  let surfaceLoading = false;

  const loadSurfaceSurvey = (): Promise<SurfaceSurveyModule> => {
    if (surfaceSurveyModule !== null) return Promise.resolve(surfaceSurveyModule);
    if (surfaceSurveyLoad === null) {
      surfaceSurveyLoad = import("./surfaceSurvey").then((mod) => {
        surfaceSurveyModule = mod;
        return mod;
      });
    }
    return surfaceSurveyLoad;
  };

  /** 进入 c3-01 时静默预取第三幕探勘代码，玩家走到谜题 4 之后无需再等分包。 */
  const prefetchSurfaceSurvey = (): void => {
    void loadSurfaceSurvey().catch(() => {
      // 预取失败不影响剧情：真正进入探勘时会重试并给出一句提示
      surfaceSurveyLoad = null;
    });
  };

  if (savedV2 !== null && savedV2.run.chosenPlanetId !== null) {
    const baseLabel = planetLabelOf(savedV2.run.chosenPlanetId);
    planetArchiveLabel =
      savedV2.customPlanetName === null
        ? baseLabel
        : `${baseLabel} ·「${savedV2.customPlanetName}」`;
  }

  let saveWarningShown = false;
  let saveToastEl: HTMLElement | null = null;
  const dismissSaveToast = (): void => {
    if (saveToastEl !== null) {
      saveToastEl.remove();
      saveToastEl = null;
    }
  };
  const showSaveWarningToast = (): void => {
    if (saveWarningShown || disposed) return;
    saveWarningShown = true;
    const toast = document.createElement("div");
    toast.className = "quality-toast";
    toast.setAttribute("role", "status");
    const msg = document.createElement("span");
    msg.textContent = "本次进度未能写入本机存储（隐私模式或空间不足），你仍可继续体验。";
    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "quality-toast-btn";
    closeBtn.textContent = "知道了";
    closeBtn.addEventListener("click", dismissSaveToast);
    toast.append(msg, closeBtn);
    root.append(toast);
    saveToastEl = toast;
  };

  /**
   * 仅在稳定运行态落盘：飞行中、EVA 步行中、已结束或封面期间不写。
   * 写入失败必须反馈给玩家，但绝不阻断体验。
   */
  const persistProgress = (): void => {
    if (frozen || flying || surveyActive || titleOpen) return;
    if (runState.end.kind !== "playing") return;
    const snapshot: SavedRunV2 = {
      schemaVersion: RUN_SCHEMA_VERSION,
      contentVersion: RUN_CONTENT_VERSION,
      run: runState,
      depth: player.getDepth(),
      customPlanetName: sanitizePlanetName(lastCustomName),
    };
    const res = saveRunArchive(snapshot);
    if (!res.ok) {
      showSaveWarningToast();
    }
  };

  let cleanup: () => void = () => {};
  const restart = (): void => {
    clearRunArchives();
    clearSessionPlaytest();
    cleanup();
    mountApp(root, false);
  };
  restartButton.addEventListener("click", (event) => {
    event.stopPropagation();
    restart();
  });

  const setMode = (mode: "story" | "puzzle" | "flight" | "choice" | "surface"): void => {
    app.dataset.mode = mode;
    // 离开故事档（飞行 / 判读 / 抉择 / 地表）立即停播，避免看不见台词却关不掉声音。
    if (mode !== "story") voice.stop();
    const showFlight = mode === "flight";
    missionStatus.hidden = !showFlight;
    flightHint.hidden = !showFlight;
    flightAutopilotButton.hidden = !showFlight;
    flightControls.hidden = !showFlight;
  };

  const showEndingLayer = (panel: HTMLElement): void => {
    if (endingLayer === null) {
      endingLayer = document.createElement("div");
      endingLayer.className = "ending-layer";
      root.append(endingLayer);
    }
    endingLayer.replaceChildren(panel);
    app.dataset.mode = "ending";
    app.setAttribute("inert", "");
  };

  const preQuizButtonLabel = (): string =>
    quizRecord.pre === null
      ? "航前科普快测（4 题）"
      : `航前科普摸底（已测 ${quizRecord.pre.score}/${quizRecord.pre.total}）`;

  /**
   * 纯内存黑匣子回退：恢复到本幕入口快照继续游玩。
   * 不写存档、不动 sfs:v2，也不清空本次 playtest 会话。
   */
  const rollbackToCheckpoint = (): void => {
    if (disposed || !canRollbackTo(actCheckpoint)) return;
    const snapshot = actCheckpoint.run;
    sound.playClick();
    voice.stop();
    endingLayer?.remove();
    endingLayer = null;
    activeEndingId = null;
    app.removeAttribute("inert");
    setMode("story");
    frozen = false;
    flying = false;
    surveyActive = false;
    surfaceLoading = false;
    activePuzzle = null;
    activeFlightLeg = null;
    renderedId = null;
    runState = snapshot;
    emitGameState();
    currentEnvironment = null;
    applyEnvironmentFor(snapshot.nodeId);
    player.setNodeId(snapshot.nodeId);
    // setNodeId 在「当前句恰好相同」时不发通知，这里补一次重绘
    if (renderedId === null) player.refresh();
    persistProgress();
  };

  const renderEndingPanelFor = (endingId: EndingId): void => {
    activeEndingId = endingId;
    updatePlaytest((prev) => markPlaytestEnded(prev, Date.now()));
    const gain = computeLearningGain(quizRecord);
    const buildReceipt = (): string =>
      formatPlaytestReceipt({
        telemetry: playtest,
        endingId,
        quizRecord,
        nowMs: Date.now(),
      });
    showEndingLayer(
      createEndingPanel({
        endingId,
        state: runState.game,
        onRestart: restart,
        planetArchiveLabel: planetArchiveLabel ?? undefined,
        quizGainSummary: gain.headline,
        postQuizDone: quizRecord.post !== null,
        onOpenPostQuiz: () => {
          sound.playClick();
          void openQuizModal("post");
        },
        onOpenPoster: () => {
          sound.playClick();
          void openReportModal({
            endingId,
            state: runState.game,
            planetArchiveLabel,
            diveMonths: runState.diveRecord?.monthsFar ?? null,
            quizRecord,
            playtestReceipt: buildReceipt(),
          });
        },
        onOpenCodex: () => {
          sound.playClick();
          void openCodexModal();
        },
        onCopyReceipt: () => {
          sound.playClick();
          return copyPlainText(buildReceipt());
        },
        recoveryHint: describeRecoveryHint(endingId, runState.nodeId) ?? undefined,
        onBlackBoxRollback:
          runState.end.kind === "failed" && canRollbackTo(actCheckpoint)
            ? rollbackToCheckpoint
            : undefined,
        voiceLabel: "重听",
        onToggleVoice: () => {
          const clipId = `ending-${endingId}`;
          const playing =
            voice.getClipId() === clipId &&
            (voice.getState() === "playing" || voice.getState() === "loading");
          if (playing) voice.stop();
          else voice.play(clipId);
        },
      }),
    );
  };

  const showDeath = (ending: Exclude<Ending, "choice">): void => {
    frozen = true;
    clearRunArchives();
    sound.setThrust(false);
    scene.stopFlight();
    scene.stopSurfaceSurvey();
    if (surfaceSurvey !== null) {
      surfaceSurvey.destroy();
      surfaceSurvey = null;
    }
    if (orbitPanel !== null) {
      orbitPanel.destroy();
      orbitPanel = null;
    }
    if (title !== null) {
      title.destroy();
      title = null;
    }
    surveyActive = false;
    activePuzzle = null;
    activeFlightLeg = null;
    flying = false;
    setMode("story");
    renderEndingPanelFor(ending);
    // 结局朗读只在首次进入时自动起播；renderEndingPanelFor 重绘不会再触发。
    voice.play(`ending-${ending}`);
  };

  const showFinalEnding = (endingId: EndingId): void => {
    frozen = true;
    clearPuzzle();
    clearRunArchives();
    renderEndingPanelFor(endingId);
    voice.play(`ending-${endingId}`);
  };

  /**
   * 正式应用唯一领域提交入口：所有业务状态推进均经由 applyRunAction。
   */
  const dispatchRun = (
    action: RunAction,
    opts?: { readonly skipPersist?: boolean },
  ): RunActionResult => {
    const prevNodeId = runState.nodeId;
    const res = applyRunAction(runState, action);
    if (!res.ok) return res;

    runState = res.state;
    emitGameState();

    if (runState.end.kind === "failed") {
      showDeath(runState.end.cause);
      return res;
    }
    if (runState.end.kind === "chosen") {
      showFinalEnding(runState.end.choice);
      return res;
    }

    if (runState.nodeId !== prevNodeId) {
      player.setNodeId(runState.nodeId);
    }
    if (opts?.skipPersist !== true) {
      persistProgress();
    }
    return res;
  };

  const canUseAiForecast = (): boolean => runState.forecastUsed < FORECAST_QUOTA;
  const consumeAiForecast = (): boolean => {
    const res = dispatchRun({ type: "consumeForecast" });
    if (res.ok) sound.playScan();
    return res.ok;
  };

  const templateValues = (): Record<string, string | number> => {
    const months = runState.diveRecord?.monthsFar ?? PRE_DIVE_REFERENCE_MONTHS;
    return {
      rOverRs: `${PRE_DIVE_REFERENCE_R_OVER_RS}（预检基准，未定）`,
      fleetMonths: months.toFixed(1),
      // 叙事计数，非物理量
      unreadCount: Math.max(1, Math.round(months)),
    };
  };

  const renderText = (line: NarrativeLine): string => {
    if (line.params === undefined || line.params.length === 0) return line.text;
    return fillTemplate(line, templateValues());
  };

  const clearPuzzle = (): void => {
    activePuzzle = null;
    puzzleEl.replaceChildren();
    stage.classList.remove("is-blocked");
  };

  /** 被谜题面板遮住的节点台词：给一个极简「听前情」按需点播按钮，点第二下即停。 */
  const createListenButton = (nodeId: string): HTMLButtonElement => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "puzzle-listen";
    button.dataset.clip = nodeId;
    button.textContent = "听前情";
    button.addEventListener("click", (event) => {
      event.stopPropagation();
      const playing =
        voice.getClipId() === nodeId &&
        (voice.getState() === "playing" || voice.getState() === "loading");
      if (playing) voice.stop();
      else voice.play(nodeId);
      button.blur();
    });
    return button;
  };

  const finishPuzzle = (): void => {
    sound.playSolved();
    clearPuzzle();
    setMode("story");
    hintEl.textContent = "点击屏幕或按空格继续";
  };

  const continueStory = (): void => {
    finishPuzzle();
    dispatchRun({ type: "advanceStory" });
  };

  function showPuzzle1(): void {
    activePuzzle = "puzzle1";
    updatePlaytest((prev) => markPuzzleEntered(prev, "p1", Date.now()));
    setMode("puzzle");
    puzzleEl.scrollTop = 0;
    puzzleEl.replaceChildren(
      createPuzzle1({
        onSubmitStar: (starId) => {
          updatePlaytest((prev) => recordPuzzleAttempt(prev, "p1"));
          const res = dispatchRun({ type: "chooseStar", starId });
          if (res.ok && res.state.game.puzzle1Solved) {
            updatePlaytest((prev) => markPuzzleSolved(prev, "p1", Date.now()));
          }
          return res;
        },
        onContinue: continueStory,
      }),
    );
    puzzleEl.prepend(createListenButton("a1-05-why-here"));
  }

  function showPuzzle2(): void {
    activePuzzle = "puzzle2";
    updatePlaytest((prev) => markPuzzleEntered(prev, "p2", Date.now()));
    setMode("puzzle");
    puzzleEl.scrollTop = 0;
    puzzleEl.replaceChildren(
      createPuzzle2({
        onSubmitSide: (side) => {
          updatePlaytest((prev) => recordPuzzleAttempt(prev, "p2"));
          const res = dispatchRun({ type: "chooseSlingSide", side });
          if (res.ok && res.state.puzzle2Done) {
            updatePlaytest((prev) => markPuzzleSolved(prev, "p2", Date.now(), side));
          }
          return res;
        },
        onSettled: (side) => {
          if (frozen) return;
          scene.playSlingshotPass(side, () => {
            if (frozen) return;
            finishPuzzle();
          });
        },
      }),
    );
    puzzleEl.prepend(createListenButton("b2-02-slingshot"));
  }

  function showPuzzle3(): void {
    activePuzzle = "puzzle3";
    updatePlaytest((prev) => markPuzzleEntered(prev, "p3", Date.now()));
    setMode("puzzle");
    puzzleEl.scrollTop = 0;
    puzzleEl.replaceChildren(
      createPuzzle3({
        getState: () => runState.game,
        onSubmitTier: (tierIndex) => {
          updatePlaytest((prev) => recordPuzzleAttempt(prev, "p3"));
          const res = dispatchRun({ type: "chooseDiveTier", tierIndex });
          if (res.ok && res.state.puzzle3Done) {
            const tier = DIVE_TIERS[tierIndex];
            const detail = tier !== undefined ? `${tier.rOverRs}r_s` : null;
            updatePlaytest((prev) => markPuzzleSolved(prev, "p3", Date.now(), detail));
          }
          return res;
        },
        canUseAiForecast,
        onAiForecastUsed: consumeAiForecast,
        onPreviewTier: (rOverRs) => scene.setDiveFocus(rOverRs),
        onContinue: continueStory,
      }),
    );
    puzzleEl.prepend(createListenButton("b2-04-dive-choice"));
  }

  function showPuzzle4(): void {
    activePuzzle = "puzzle4";
    updatePlaytest((prev) => markPuzzleEntered(prev, "p4", Date.now()));
    setMode("puzzle");
    puzzleEl.scrollTop = 0;
    puzzleEl.replaceChildren(
      createPuzzle4({
        onSubmitPlanet: (planetId, evidenceIds) => {
          updatePlaytest((prev) => recordPuzzleAttempt(prev, "p4"));
          const res = dispatchRun({ type: "choosePlanet", planetId, evidenceIds });
          if (res.ok && res.state.puzzle4Done) {
            planetArchiveLabel = planetLabelOf(res.state.chosenPlanetId);
            const detail = `${res.state.game.puzzle4EvidenceCorrectCount}/${PUZZLE4_EVIDENCE_TOTAL}`;
            updatePlaytest((prev) => markPuzzleSolved(prev, "p4", Date.now(), detail));
          }
          return res;
        },
        onContinue: (customPlanetName) => {
          enterSurface(runState.chosenPlanetId ?? "planet-c", customPlanetName);
        },
      }),
    );
    puzzleEl.prepend(createListenButton("c3-02-reading"));
  }

  function ensureSurfaceLayer(): HTMLElement {
    if (surfaceLayer === null) {
      surfaceLayer = document.createElement("div");
      surfaceLayer.className = "surface-layer";
      root.append(surfaceLayer);
    }
    return surfaceLayer;
  }

  function planetLabelOf(planetId: string | null): string {
    if (planetId === null) return DEFAULT_PLANET_LABEL;
    return PLANETS.find((planet) => planet.id === planetId)?.label ?? DEFAULT_PLANET_LABEL;
  }

  function finishSurface(customPlanetName: string | null): void {
    if (frozen || !surveyActive) return;
    surveyActive = false;
    scene.setSurfaceInput(0, 0);
    scene.stopSurfaceSurvey();
    if (surfaceSurvey !== null) {
      surfaceSurvey.destroy();
      surfaceSurvey = null;
    }
    if (orbitPanel !== null) {
      orbitPanel.destroy();
      orbitPanel = null;
    }
    if (surfaceLayer !== null) surfaceLayer.replaceChildren();
    const baseLabel = planetLabelOf(runState.chosenPlanetId);
    const safeName = sanitizePlanetName(customPlanetName);
    lastCustomName = safeName;
    planetArchiveLabel =
      safeName === null ? baseLabel : `${baseLabel} ·「${safeName}」`;
    dispatchRun({ type: "completeSurface" });
    updatePlaytest((prev) => markSurfaceEnded(prev, Date.now()));
    sound.setAtmosphere(currentEnvironment ?? "candidatePlanet");
    sound.playSolved();
    setMode("story");
    continueStory();
  }

  /**
   * 谜题 4 之后、c3-03-broadcast 之前的 EVA 实地探勘。
   * 气态巨行星直接拦截为轨道探针；岩石行星进入第一人称地表。
   *
   * surfaceSurvey 是第三幕才需要的冷路径，走动态 import：先加载、再改状态，
   * 避免分包失败后把 runState 卡在 survey=inProgress。
   */
  function enterSurface(planetId: string, initialName: string | null): void {
    if (frozen || surveyActive || surfaceLoading) return;
    if (runState.survey !== "pending" && runState.survey !== "inProgress") return;
    surfaceLoading = true;
    void loadSurfaceSurvey()
      .then((mod) => {
        surfaceLoading = false;
        // 竞态防线：加载期间可能已重开、已判负、已回封面或已被别处进入探勘
        if (disposed || frozen || titleOpen || surveyActive) return;
        if (runState.survey !== "pending" && runState.survey !== "inProgress") return;
        mountSurface(mod, planetId, initialName);
      })
      .catch(() => {
        surfaceLoading = false;
        surfaceSurveyLoad = null;
        hintEl.textContent = "探勘终端未就绪（模块加载失败），请检查网络后重试。";
      });
  }

  function mountSurface(
    mod: SurfaceSurveyModule,
    planetId: string,
    initialName: string | null,
  ): void {
    if (runState.survey === "pending") {
      const entered = dispatchRun({ type: "enterSurface" }, { skipPersist: true });
      if (!entered.ok) return;
    } else if (runState.survey !== "inProgress") {
      return;
    }
    surveyActive = true;
    updatePlaytest((prev) => markSurfaceEntered(prev, Date.now()));
    clearPuzzle();
    setMode("surface");
    sound.setAtmosphere("surface");
    const layer = ensureSurfaceLayer();
    const safeInitialName = sanitizePlanetName(initialName);

    if (planetId === "planet-b") {
      scene.stopSurfaceSurvey();
      orbitPanel = mod.createOrbitProbePanel({
        planetId,
        onComplete: () => finishSurface(null),
      });
      layer.replaceChildren(orbitPanel.el);
      return;
    }

    const handle = mod.createSurfaceSurvey({
      planetId,
      initialName: safeInitialName,
      // 采样落账时同步 3D 站点状态：脉冲环收敛为常亮灯环、顶标提亮。
      onSampleRequested: (stationId) => scene.setStationSampled?.(stationId, true),
      onAutoNavigate: (stationId) => {
        if (stationId !== null) scene.walkSurfaceToStation(stationId);
      },
      onMoveInput: (forward, strafe) => scene.setSurfaceInput(forward, strafe),
      onComplete: (customPlanetName) => finishSurface(customPlanetName),
    });
    surfaceSurvey = handle;
    layer.replaceChildren(handle.el);
    scene.startSurfaceSurvey(planetId, {
      onNearStation: (stationId: SurfaceStationId | null) =>
        surfaceSurvey?.setNearStation(stationId),
      onDeployRequested: (stationId: SurfaceStationId) =>
        surfaceSurvey?.sampleStation(stationId),
    });
  }

  function syncPhaseUi(): void {
    const phase = derivePhase(runState);
    if (phase === "puzzle1") {
      showPuzzle1();
      return;
    }
    if (phase === "puzzle2") {
      showPuzzle2();
      return;
    }
    if (phase === "puzzle3") {
      showPuzzle3();
      return;
    }
    if (phase === "puzzle4") {
      showPuzzle4();
      return;
    }
    if (phase === "finalChoice") {
      showFinalChoice();
      return;
    }
    clearPuzzle();
  }

  const applyEnvironmentFor = (id: string): void => {
    const env = environmentFor(id);
    if (env === currentEnvironment) return;
    currentEnvironment = env;
    scene.setEnvironment(env);
    sound.setAtmosphere(env);
    if (env === "blackHole") scene.setDiveFocus(10);
  };

  const handleFlightFuel = (deltaKms: number): void => {
    if (frozen || activeFlightLeg === null) return;
    const res = dispatchRun(
      { type: "flightThrust", leg: activeFlightLeg, fuelKms: deltaKms },
      { skipPersist: true },
    );
    if (!res.ok || res.state.end.kind !== "playing") {
      sound.setThrust(false);
      scene.stopFlight();
    }
  };

  const handleAsteroid = (): void => {
    if (frozen || activeFlightLeg === null) return;
    sound.playImpact();
    const leg = activeFlightLeg;
    updatePlaytest((prev) => recordFlightCollision(prev, leg));
    const res = dispatchRun({ type: "asteroidHit", leg }, { skipPersist: true });
    if (!res.ok || res.state.end.kind !== "playing") {
      sound.setThrust(false);
      scene.stopFlight();
    }
  };

  let qualityToastEl: HTMLElement | null = null;
  let qualityToastTimer: number | null = null;
  const dismissQualityToast = (): void => {
    if (qualityToastTimer !== null) {
      window.clearTimeout(qualityToastTimer);
      qualityToastTimer = null;
    }
    if (qualityToastEl !== null) {
      qualityToastEl.remove();
      qualityToastEl = null;
    }
  };

  const showQualityToast = (previousTier: QualityTier, nextTier: QualityTier): void => {
    dismissQualityToast();
    const toast = document.createElement("div");
    toast.className = "quality-toast";
    toast.setAttribute("role", "status");
    const msg = document.createElement("span");
    msg.textContent = `检测到帧率偏低，已切至「${QUALITY_PRESETS[nextTier].label}」画质`;
    const restoreBtn = document.createElement("button");
    restoreBtn.type = "button";
    restoreBtn.className = "quality-toast-btn";
    restoreBtn.textContent = "还原";
    restoreBtn.addEventListener("click", () => {
      applySettings({ ...appSettings, quality: previousTier });
      dismissQualityToast();
    });
    toast.append(msg, restoreBtn);
    root.append(toast);
    qualityToastEl = toast;
    qualityToastTimer = window.setTimeout(dismissQualityToast, 6500);
  };

  const scene = mountScene(backgroundEl, {
    onThrustFuelBurn: handleFlightFuel,
    onAsteroidCollision: handleAsteroid,
    onFlightHudUpdate: (telemetryValue) => {
      // 航行期间推进器持续工作；加速只影响燃料与速度读数。
      sound.setThrust(true);
      const etaSec = Math.max(0, Math.ceil(telemetryValue.etaSeconds));
      const modeTag = telemetryValue.autopilotActive
        ? " · 自动巡航"
        : telemetryValue.boostActive
          ? " · 加速"
          : "";
      missionStatus.textContent =
        `距目标 ${Math.round(telemetryValue.remainingM)} m · 约 ${etaSec} 秒 · ` +
        `${Math.round(telemetryValue.speedMps)} m/s${modeTag}`;
    },
    onAutoQualityDowngrade: (nextTier) => {
      const previous = appSettings.quality;
      appSettings = { ...appSettings, quality: nextTier };
      saveSettings(appSettings);
      settingsModal.sync();
      showQualityToast(previous, nextTier);
    },
  });

  const applySettings = (next: AppSettings, manual = true): void => {
    appSettings = next;
    saveSettings(next);
    scene.setQuality(next.quality, manual);
    scene.setReducedMotion(next.reduceMotion);
    sound.setEnabled(next.soundEnabled);
    sound.setVolume(next.volume);
    voice.setEnabled(next.soundEnabled);
    voice.setVolume(next.volume);
    typewriter.setInstant(next.instantText);
  };

  const exportSaveToJson = (): void => {
    const loaded = loadRunArchive();
    const payload = {
      exportedAt: new Date().toISOString(),
      settings: appSettings,
      archive: loaded.kind === "ok" ? loaded.saved : runState,
    };
    downloadJsonText("starfield-narrative-save.json", JSON.stringify(payload, null, 2));
  };

  const settingsModal = createSettingsModal({
    getSettings: () => appSettings,
    onChange: (next) => {
      sound.playClick();
      applySettings(next);
    },
    onExportSave: () => {
      sound.playClick();
      exportSaveToJson();
    },
    onResetRun: () => {
      sound.playClick();
      clearRunArchives();
      restart();
    },
    onClose: () => {
      sound.playClick();
      settingsButton.blur();
    },
  });

  let disposed = false;
  let quizModal: QuizModalHandle | null = null;
  let quizModalPromise: Promise<QuizModalHandle> | null = null;
  let reportModal: MissionReportModalHandle | null = null;
  let reportModalPromise: Promise<MissionReportModalHandle> | null = null;
  let codexModal: CodexModalHandle | null = null;
  let codexModalPromise: Promise<CodexModalHandle> | null = null;

  const ensureQuizModal = (): Promise<QuizModalHandle> => {
    if (quizModal !== null) return Promise.resolve(quizModal);
    if (quizModalPromise === null) {
      quizModalPromise = import("./quizModal").then(({ createQuizModal }) => {
        const handle = createQuizModal({
          getRecord: () => quizRecord,
          onComplete: (nextRecord, phase) => {
            quizRecord = nextRecord;
            sound.playSolved();
            if (phase === "pre" && title !== null) {
              title.setPreQuizLabel(preQuizButtonLabel());
            }
            if (activeEndingId !== null) {
              renderEndingPanelFor(activeEndingId);
            }
          },
          onClickSound: () => sound.playClick(),
          onClose: () => sound.playClick(),
        });
        if (disposed) {
          handle.destroy();
          return handle;
        }
        quizModal = handle;
        root.append(handle.el);
        return handle;
      });
    }
    return quizModalPromise;
  };

  const ensureReportModal = (): Promise<MissionReportModalHandle> => {
    if (reportModal !== null) return Promise.resolve(reportModal);
    if (reportModalPromise === null) {
      reportModalPromise = import("./missionReport").then(({ createMissionReportModal }) => {
        const handle = createMissionReportModal({
          onClickSound: () => sound.playClick(),
          onClose: () => sound.playClick(),
        });
        if (disposed) {
          handle.destroy();
          return handle;
        }
        reportModal = handle;
        root.append(handle.el);
        return handle;
      });
    }
    return reportModalPromise;
  };

  const ensureCodexModal = (): Promise<CodexModalHandle> => {
    if (codexModal !== null) return Promise.resolve(codexModal);
    if (codexModalPromise === null) {
      codexModalPromise = import("./codex").then(({ createCodexModal }) => {
        const handle = createCodexModal({
          canPreviewScene: () => !flying && !surveyActive,
          onPreviewEnvironment: (env) => {
            scene.setEnvironment(env);
            sound.setAtmosphere(env);
          },
          onRestoreEnvironment: () => {
            const targetEnv = titleOpen ? "starfield" : (currentEnvironment ?? "starfield");
            scene.setEnvironment(targetEnv);
            sound.setAtmosphere(targetEnv);
          },
          onClickSound: () => sound.playClick(),
          onClose: () => {
            sound.playClick();
            codexTopButton.blur();
          },
        });
        if (disposed) {
          handle.destroy();
          return handle;
        }
        codexModal = handle;
        root.append(handle.el);
        return handle;
      });
    }
    return codexModalPromise;
  };

  const openQuizModal = (phase: QuizPhase): Promise<void> => {
    voice.stop();
    return ensureQuizModal().then((handle) => {
      if (!disposed) handle.open(phase);
    });
  };

  const openReportModal = (input: MissionReportInput): Promise<void> => {
    voice.stop();
    return ensureReportModal().then((handle) => {
      if (!disposed) handle.open(input);
    });
  };

  const openCodexModal = (): Promise<void> => {
    voice.stop();
    return ensureCodexModal().then((handle) => {
      if (!disposed) {
        updatePlaytest((prev) => recordCodexOpened(prev));
        handle.open();
      }
    });
  };

  const isAnyModalOpen = (): boolean =>
    settingsModal.isOpen() ||
    (quizModal?.isOpen() ?? false) ||
    (reportModal?.isOpen() ?? false) ||
    (codexModal?.isOpen() ?? false);

  root.append(settingsModal.el);
  // 首次应用持久化设置不算玩家手动切档，保留低帧率看门狗。
  applySettings(appSettings, false);

  codexTopButton.addEventListener("click", (event) => {
    event.stopPropagation();
    sound.playClick();
    codexTopButton.blur();
    void openCodexModal();
  });

  settingsButton.addEventListener("click", (event) => {
    event.stopPropagation();
    sound.playClick();
    settingsButton.blur();
    settingsModal.open();
  });

  const syncFlightAutopilotUi = (enabled: boolean): void => {
    flightAutopilot = enabled;
    scene.setFlightAutopilot(enabled);
    flightAutopilotButton.setAttribute("aria-pressed", String(enabled));
    flightAutopilotButton.textContent = enabled ? "巡航中 · 切手操" : "自动巡航";
  };

  const onAutopilotClick = (event: MouseEvent): void => {
    event.stopPropagation();
    if (!flying || frozen) return;
    sound.playClick();
    const next = !flightAutopilot;
    syncFlightAutopilotUi(next);
    if (next) updatePlaytest((prev) => markAutopilotUsed(prev));
    flightAutopilotButton.blur();
  };
  flightAutopilotButton.addEventListener("click", onAutopilotClick);

  const startFlightVisual = (leg: FlightLeg): void => {
    if (frozen || flying) return;
    activeFlightLeg = leg;
    flying = true;
    missionStatus.textContent = "航道校准中 · 约 13 秒";
    setMode("flight");
    scene.setEnvironment("starfield");
    sound.setAtmosphere("starfield");
    sound.setThrust(true);
    scene.startFlight(leg, () => {
      if (frozen) return;
      flying = false;
      activeFlightLeg = null;
      syncFlightAutopilotUi(false);
      sound.setThrust(false);
      setMode("story");
      const nextEnv = leg === "toWell" ? "blackHole" : "candidatePlanet";
      scene.setEnvironment(nextEnv);
      sound.setAtmosphere(nextEnv);
      dispatchRun({ type: "completeFlight", leg });
    });
    syncFlightAutopilotUi(false);
  };

  const launchFlight = (leg: FlightLeg): void => {
    if (frozen || flying) return;
    // 若存档已处于 inFlight（刷新恢复场景），绝不重复调用 beginFlight 扣费或补给
    if (runState.flights[leg] === "pending") {
      const res = dispatchRun({ type: "beginFlight", leg });
      if (!res.ok || res.state.end.kind !== "playing") return;
    } else if (runState.flights[leg] !== "inFlight") {
      return;
    }
    startFlightVisual(leg);
  };

  const handleFinalChoice = (choice: FinalChoice): void => {
    const res = dispatchRun({ type: "chooseFinal", choice });
    if (!res.ok) {
      hintEl.textContent = "当前状态无法执行该选择。";
    }
  };

  const showFinalChoice = (): void => {
    activePuzzle = "choice";
    setMode("choice");
    puzzleEl.scrollTop = 0;
    puzzleEl.replaceChildren(
      createFinalChoicePanel({
        state: runState.game,
        canUseAiForecast,
        onAiForecastUsed: consumeAiForecast,
        onChoose: handleFinalChoice,
        planetArchiveLabel: planetArchiveLabel ?? undefined,
      }),
    );
    puzzleEl.prepend(createListenButton("c3-04-choice"));
  };

  const pendingFlightLeg = (): FlightLeg | null => {
    const phase = derivePhase(runState);
    if (phase === "flightToWell") return "toWell";
    if (phase === "flightToPlanet") return "toPlanet";
    return null;
  };

  const resumeInProgressActivity = (): void => {
    if (frozen || titleOpen) return;
    const phase = derivePhase(runState);
    if (phase === "flightToWell" && runState.flights.toWell === "inFlight") {
      startFlightVisual("toWell");
      return;
    }
    if (phase === "flightToPlanet" && runState.flights.toPlanet === "inFlight") {
      startFlightVisual("toPlanet");
      return;
    }
    if (
      (phase === "surfacePending" || phase === "surface") &&
      runState.chosenPlanetId !== null
    ) {
      enterSurface(runState.chosenPlanetId, lastCustomName);
    }
  };

  const handlePlayerChange = (change: PlayerChange): void => {
    if (frozen) return;

    missionValue.textContent = `${padTwoDigits(change.index + 1)} / ${padTwoDigits(change.total)}`;
    missionMeterFill.style.width = `${(((change.index + 1) / change.total) * 100).toFixed(2)}%`;
    missionLabel.textContent = actTitleFor(change.line.id);
    app.dataset.depth = String(player.getDepth());

    const text = renderText(change.line);
    typewriter.play(text);

    for (const button of depthButtons) {
      button.setAttribute(
        "aria-pressed",
        String(Number(button.dataset.depth) === player.getDepth()),
      );
    }

    if (change.line.id !== renderedId) {
      renderedId = change.line.id;
      // 幕级黑匣子：只在第一幕谜题 1 入口与第二幕抵达黑洞时记录一次
      actCheckpoint = recordActCheckpoint(actCheckpoint, runState);
      if (change.line.id === "c3-01-candidates") prefetchSurfaceSurvey();
      applyEnvironmentFor(change.line.id);
      syncPhaseUi();
      if (frozen) return;
      sourceBadge.hidden = false;
      sourceBadge.textContent = VOICE_SOURCE_LABELS[change.line.speaker] ?? "航行记录";
      // 5 个被谜题面板遮住的节点不自动播，改由简报区「听前情」按需点播。
      if (player.getDepth() === 1 && !PUZZLE_NODE_IDS.has(change.line.id)) {
        voice.play(change.line.id);
      } else {
        voice.stop();
      }
    }

    const flightLeg = pendingFlightLeg();
    if (activePuzzle === "choice") {
      hintEl.textContent = "在下方做出最终抉择。";
    } else if (activePuzzle !== null) {
      hintEl.textContent = "先完成当前判读。";
    } else if (flightLeg !== null) {
      if (runState.flights[flightLeg] === "inFlight") {
        hintEl.textContent = "起航费用已结算，按空格或点击继续航行。";
      } else if (flightLeg === "toWell") {
        hintEl.textContent =
          `按空格或点击启航（固定耗油 ${(FUEL_ESCAPE_KMS + FUEL_APPROACH_WELL_KMS).toFixed(1)} km/s，` +
          `油 < ${FUEL_FAIL_BELOW_KMS.toFixed(1)} 滞留；进入航行后可点「自动巡航」躲避陨石）。`;
      } else {
        hintEl.textContent =
          `按空格或点击启航（先自动补给 +${FUEL_RESUPPLY_KMS.toFixed(1)} km/s，` +
          `离井与巡航净耗约 ${SECOND_LEG_NET_FUEL_KMS.toFixed(2)} km/s；` +
          "进入航行后可点「自动巡航」）。";
      }
    } else {
      hintEl.textContent = change.atEnd ? "本幕完" : "点击屏幕或按空格继续";
    }

    // 简述 / 数据档一律静默，切回故事档由按钮一键恢复。
    if (player.getDepth() !== 1) voice.stop();
    syncVoiceButton();
    persistProgress();
  };

  let playerChangeBound = false;
  const bindPlayerChange = (): void => {
    if (playerChangeBound) return;
    playerChangeBound = true;
    updatePlaytest((prev) => markPlaytestStarted(prev, Date.now(), currentViewportLabel()));
    player.onChange(handlePlayerChange);
  };

  let archiveWarning: TitleArchiveWarning | undefined;
  if (
    archiveLoad.kind === "legacyAmbiguous" ||
    archiveLoad.kind === "migrationWriteFailed" ||
    archiveLoad.kind === "unsupportedVersion" ||
    archiveLoad.kind === "corrupted"
  ) {
    const rawBackup = archiveLoad.rawJson ?? "";
    const message =
      archiveLoad.kind === "legacyAmbiguous"
        ? `检测到旧版起航节点存档（${archiveLoad.reason}）。已保留原档不做猜测，请先导出备份，再按初始资源重新开始整局。`
        : archiveLoad.kind === "migrationWriteFailed"
          ? `检测到旧版存档，但迁移写入 sfs:v2 失败（${archiveLoad.reason}）。已保留原档，可导出备份后重试。`
          : archiveLoad.kind === "unsupportedVersion"
            ? `检测到不支持的存档版本（v${String(archiveLoad.version)}）。已保留原档，可导出后按初始资源重新开始。`
            : `检测到无法通过一致性核验的存档（${archiveLoad.reason}）。已保留原档，可导出后按初始资源重新开始。`;
    archiveWarning = {
      message,
      onExportRaw: () => {
        sound.playClick();
        downloadJsonText(
          "starfield-raw-archive-backup.json",
          rawBackup.length > 0 ? rawBackup : "{}",
        );
      },
    };
  }

  if (showTitle) {
    title = createTitleScreen({
      hasSave: savedV2 !== null,
      archiveWarning,
      preQuizLabel: preQuizButtonLabel(),
      onOpenPreQuiz: () => {
        sound.playClick();
        void openQuizModal("pre");
      },
      onOpenCodex: () => {
        sound.playClick();
        void openCodexModal();
      },
      onStart: () => {
        // 手势回调内同步起播首句，借此完成 iOS / 微信的音频解锁（零 data: URI）。
        voice.play(runState.nodeId);
        if (savedV2 === null && archiveWarning === undefined) {
          // 无存档：直接揭开封面进入第一句，避免重建 WebGL 造成黑闪。
          titleOpen = false;
          title?.destroy();
          title = null;
          shell.style.visibility = "";
          shell.removeAttribute("inert");
          bindPlayerChange();
          return;
        }
        clearRunArchives();
        restart();
      },
      onContinue: () => {
        // 同上：继续航程也算一次真实手势，用当前节点首句完成解锁。
        voice.play(runState.nodeId);
        titleOpen = false;
        title?.destroy();
        title = null;
        shell.style.visibility = "";
        shell.removeAttribute("inert");
        bindPlayerChange();
        resumeInProgressActivity();
      },
    });
    // 封面期间压住正文界面，但保留 3D 星野作活背景；驾驶舱保持静置。
    shell.style.visibility = "hidden";
    shell.setAttribute("inert", "");
    root.append(title.el);
    scene.setEnvironment("starfield");
  } else {
    bindPlayerChange();
    resumeInProgressActivity();
  }

  const advance = (): void => {
    if (frozen || surveyActive || flying || titleOpen || isAnyModalOpen()) return;
    sound.playClick();
    if (typewriter.isRevealing()) {
      typewriter.complete();
      return;
    }
    if (activePuzzle !== null) return;
    const leg = pendingFlightLeg();
    if (leg !== null) {
      launchFlight(leg);
      return;
    }
    const phase = derivePhase(runState);
    if ((phase === "surfacePending" || phase === "surface") && runState.chosenPlanetId !== null) {
      enterSurface(runState.chosenPlanetId, lastCustomName);
      return;
    }
    dispatchRun({ type: "advanceStory" });
  };

  stage.addEventListener("click", advance);

  const onKeyDown = (event: KeyboardEvent): void => {
    if (event.code !== "Space") return;
    if (isTypingTarget(event.target)) {
      event.stopPropagation();
      return;
    }
    if (event.target instanceof HTMLButtonElement) return;
    if (frozen || surveyActive || flying || titleOpen || isAnyModalOpen() || activePuzzle !== null) return;
    event.preventDefault();
    advance();
  };
  window.addEventListener("keydown", onKeyDown);

  let stickX = 0;
  let stickY = 0;
  let boostHeld = false;
  const pushFlightInput = (): void => {
    scene.setFlightInput(stickX, stickY, boostHeld);
  };
  const updateStick = (event: PointerEvent): void => {
    const rect = stick.getBoundingClientRect();
    const radius = rect.width * 0.36;
    const deltaX = event.clientX - (rect.left + rect.width / 2);
    const deltaY = event.clientY - (rect.top + rect.height / 2);
    stickX = Math.max(-1, Math.min(1, deltaX / radius));
    stickY = Math.max(-1, Math.min(1, -deltaY / radius));
    stickKnob.style.transform = `translate(${stickX * radius * 0.6}px, ${-stickY * radius * 0.6}px)`;
    pushFlightInput();
  };
  const resetStick = (): void => {
    stickX = 0;
    stickY = 0;
    stickKnob.style.transform = "translate(0, 0)";
    pushFlightInput();
  };
  const onStickPointerDown = (event: PointerEvent): void => {
    event.stopPropagation();
    if (flightAutopilot) syncFlightAutopilotUi(false);
    stick.setPointerCapture(event.pointerId);
    updateStick(event);
  };
  const onStickPointerMove = (event: PointerEvent): void => {
    if (!stick.hasPointerCapture(event.pointerId)) return;
    event.stopPropagation();
    updateStick(event);
  };
  const onStickPointerUp = (event: PointerEvent): void => {
    if (!stick.hasPointerCapture(event.pointerId)) return;
    stick.releasePointerCapture(event.pointerId);
    resetStick();
  };
  stick.addEventListener("pointerdown", onStickPointerDown);
  stick.addEventListener("pointermove", onStickPointerMove);
  stick.addEventListener("pointerup", onStickPointerUp);
  stick.addEventListener("pointercancel", onStickPointerUp);

  const onBoostDown = (event: PointerEvent): void => {
    event.stopPropagation();
    if (flightAutopilot) syncFlightAutopilotUi(false);
    boostHeld = true;
    pushFlightInput();
  };
  const onBoostUp = (): void => {
    boostHeld = false;
    pushFlightInput();
  };
  boostButton.addEventListener("pointerdown", onBoostDown);
  boostButton.addEventListener("pointerup", onBoostUp);
  boostButton.addEventListener("pointercancel", onBoostUp);
  boostButton.addEventListener("pointerleave", onBoostUp);

  cleanup = () => {
    window.removeEventListener("keydown", onKeyDown);
    flightAutopilotButton.removeEventListener("click", onAutopilotClick);
    stick.removeEventListener("pointerdown", onStickPointerDown);
    stick.removeEventListener("pointermove", onStickPointerMove);
    stick.removeEventListener("pointerup", onStickPointerUp);
    stick.removeEventListener("pointercancel", onStickPointerUp);
    boostButton.removeEventListener("pointerdown", onBoostDown);
    boostButton.removeEventListener("pointerup", onBoostUp);
    boostButton.removeEventListener("pointercancel", onBoostUp);
    boostButton.removeEventListener("pointerleave", onBoostUp);
    disposed = true;
    typewriter.destroy();
    dismissQualityToast();
    dismissSaveToast();
    settingsModal.destroy();
    quizModal?.destroy();
    reportModal?.destroy();
    codexModal?.destroy();
    sound.destroy();
    voice.destroy();
    document.removeEventListener("visibilitychange", onVoiceVisibilityChange);
    unsubscribeResources();
    if (title !== null) {
      title.destroy();
      title = null;
    }
    if (surfaceSurvey !== null) {
      surfaceSurvey.destroy();
      surfaceSurvey = null;
    }
    if (orbitPanel !== null) {
      orbitPanel.destroy();
      orbitPanel = null;
    }
    if (surfaceLayer !== null) {
      surfaceLayer.remove();
      surfaceLayer = null;
    }
    scene.setSurfaceInput(0, 0);
    scene.stopSurfaceSurvey();
    scene.unmount();
    document.documentElement.classList.remove(LOW_COGNITION_CLASS);
    root.replaceChildren();
  };

  return cleanup;
}

const RECOVERY_BAR_ID = "fatal-recovery-bar";

/** 极简冷灰恢复条：不展示堆栈，只给「清空存档并重试」。 */
function renderFatalRecovery(): void {
  if (document.getElementById(RECOVERY_BAR_ID) !== null) return;
  const bar = document.createElement("div");
  bar.id = RECOVERY_BAR_ID;
  bar.className = "fatal-recovery";
  bar.setAttribute("role", "alert");

  const text = document.createElement("span");
  text.className = "fatal-recovery-text";
  text.textContent = "运行遇到异常。进度仍保存在本机，可清空存档后重试。";

  const button = document.createElement("button");
  button.type = "button";
  button.className = "fatal-recovery-button";
  button.textContent = "清空存档并重试";
  button.addEventListener("click", () => {
    clearRunArchives();
    window.location.reload();
  });

  bar.append(text, button);
  document.body.append(bar);
}

function installFatalRecovery(): () => void {
  if (typeof window === "undefined") return () => {};
  const onError = (): void => renderFatalRecovery();
  const onRejection = (): void => renderFatalRecovery();
  window.addEventListener("error", onError);
  window.addEventListener("unhandledrejection", onRejection);
  return () => {
    window.removeEventListener("error", onError);
    window.removeEventListener("unhandledrejection", onRejection);
  };
}

/**
 * 对外唯一入口：初始化抛错与运行期未捕获异常都落到冷灰恢复条，
 * 保证答辩现场不会出现无提示白屏。
 */
export function mount(root: HTMLElement): () => void {
  const detachRecovery = installFatalRecovery();
  let cleanupApp: () => void;
  try {
    cleanupApp = mountApp(root);
  } catch {
    renderFatalRecovery();
    return detachRecovery;
  }
  return () => {
    cleanupApp();
    detachRecovery();
  };
}

const root = document.querySelector<HTMLElement>("#app");
if (root !== null) mount(root);

const SW_UPDATE_TOAST_ID = "sw-update-toast";

/** 检测到新版 Service Worker 接管时，提示用户自主刷新（绝不强刷打断航程）。 */
function showSwUpdateToast(): void {
  if (document.getElementById(SW_UPDATE_TOAST_ID) !== null) return;
  const toast = document.createElement("div");
  toast.id = SW_UPDATE_TOAST_ID;
  toast.className = "quality-toast";
  toast.setAttribute("role", "status");

  const text = document.createElement("span");
  text.textContent = "已同步新版本，刷新页面即可启用（当前进度已保留）";

  const reloadBtn = document.createElement("button");
  reloadBtn.type = "button";
  reloadBtn.className = "quality-toast-btn";
  reloadBtn.textContent = "立即刷新";
  reloadBtn.addEventListener("click", () => {
    window.location.reload();
  });

  const dismissBtn = document.createElement("button");
  dismissBtn.type = "button";
  dismissBtn.className = "quality-toast-btn";
  dismissBtn.textContent = "稍后";
  dismissBtn.addEventListener("click", () => {
    toast.remove();
  });

  toast.append(text, reloadBtn, dismissBtn);
  document.body.append(toast);
}

// 生产构建环境下注册 PWA Service Worker，支持断网秒开、无缓存探测更新与主屏安装
if (
  typeof window !== "undefined" &&
  typeof document !== "undefined" &&
  typeof navigator !== "undefined" &&
  "serviceWorker" in navigator &&
  window.location.protocol !== "file:"
) {
  const registerServiceWorker = (): void => {
    const isProdBuild = Array.from(document.scripts).some((script) =>
      script.src.includes("/assets/"),
    );
    if (!isProdBuild) return;
    try {
      // 仅在原本已由旧版 SW 接管时监听升级，避免首次安装误弹刷新提示
      const hadController = navigator.serviceWorker.controller !== null;
      if (hadController) {
        let notified = false;
        navigator.serviceWorker.addEventListener("controllerchange", () => {
          if (notified) return;
          notified = true;
          showSwUpdateToast();
        });
      }
      void navigator.serviceWorker
        .register("./sw.js", { updateViaCache: "none" })
        .then((registration) => {
          void registration.update().catch(() => {
            // 离线状态下 update 失败属于正常情况，静默忽略
          });
        })
        .catch(() => {
          // 受限容器不支持 SW 时静默降级
        });
    } catch {
      // 同步抛错（部分 WebView / 隐私策略）同样静默降级
    }
  };
  if (document.readyState === "complete") {
    registerServiceWorker();
  } else {
    window.addEventListener("load", registerServiceWorker, { once: true });
  }
}
