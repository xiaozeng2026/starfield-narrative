import { ACT1_LINES } from "../../content/act1";
import { ACT2_LINES } from "../../content/act2";
import { ACT3_LINES } from "../../content/act3";
import type { EndingId } from "../../content/endings";
import { fillTemplate } from "../../content/fill";
import type { NarrativeLine } from "../../content/schema";
import {
  COGNITION_LOW_THRESHOLD,
  MONTHS_PER_YEAR,
  OBSERVATION_LOCAL_MONTHS,
} from "../config/balance";
import {
  computeLearningGain,
  createEmptyQuizRecord,
  parseQuizRecord,
  QUIZ_STORAGE_KEY,
  type QuizPhase,
  type QuizRecord,
} from "../game/quiz";
import { applyAction } from "../game/reducer";
import { resolveEnding } from "../game/resolve";
import { createInitialState } from "../game/state";
import type { Action, Ending, GameEvent, GameState } from "../game/types";
import { PLANETS } from "../game/puzzles/fixtures";
import { elapsedMonthsFar } from "../physics/timeDilation";
import { createSoundEngine } from "../audio/soundEngine";
import { mount as mountScene, type QualityTier, type SceneEnvironment, type SurfaceStationId } from "../scene3d/index";
import { QUALITY_PRESETS } from "../scene3d/quality";
import type { CodexModalHandle } from "./codex";
import {
  createEndingPanel,
  createFinalChoicePanel,
  type FinalChoiceValue,
} from "./ending";
import type { MissionReportInput, MissionReportModalHandle } from "./missionReport";
import { createPlayer, type NarrativeDepth, type PlayerChange } from "./player";
import { createPuzzle1, type PuzzleResult } from "./puzzle1";
import { createPuzzle2 } from "./puzzle2";
import { createPuzzle3 } from "./puzzle3";
import { createPuzzle4 } from "./puzzle4";
import type { QuizModalHandle } from "./quizModal";
import { renderResources } from "./resources";
import { sanitizePlanetName } from "./sanitize";
import {
  createSettingsModal,
  loadSettings,
  saveSettings,
  type AppSettings,
} from "./settings";
import {
  clearSavedRun,
  loadSavedRun,
  saveSavedRun,
  SCHEMA_VERSION,
  type SavedRun,
} from "./storage";
import { createOrbitProbePanel, createSurfaceSurvey, type OrbitProbePanelHandle, type SurfaceSurveyHandle } from "./surfaceSurvey";
import { createTitleScreen, type TitleScreenHandle } from "./titleScreen";
import { createTypewriter } from "./typewriter";

const DEPTHS: readonly NarrativeDepth[] = [1, 2, 3];
const LINES = [...ACT1_LINES, ...ACT2_LINES, ...ACT3_LINES];
/** player 按 id 分组后推进，存档行号必须落在组数范围内。 */
const LINE_GROUP_COUNT = new Set(LINES.map((line) => line.id)).size;

const PUZZLE1_ID = "a1-05-why-here";
const PUZZLE2_ID = "b2-02-slingshot";
const PUZZLE3_ID = "b2-04-dive-choice";
const PUZZLE4_ID = "c3-02-reading";
const CHOICE_ID = "c3-04-choice";

const ESCAPE_ENTRY_ID = "a1-06-transition";
const APPROACH_ENTRY_ID = "b2-01-arrival";
const ACT2_EXIT_ID = "b2-06-transition";

/** b2-03-observation 在下潜选择之前出现，只能给预检基准值 */
const PRE_DIVE_REFERENCE_R_OVER_RS = 1.5;
const PRE_DIVE_REFERENCE_MONTHS = elapsedMonthsFar(
  OBSERVATION_LOCAL_MONTHS,
  PRE_DIVE_REFERENCE_R_OVER_RS,
);

const AI_FORECAST_QUOTA = 2;
const CORRECTION_COUNT = 3;
const DEFAULT_PLANET_LABEL = "ARC-219 d";
const LOW_COGNITION_CLASS = "is-low-cognition";

function padTwoDigits(value: number): string {
  return String(value).padStart(2, "0");
}

function fleetMonthsOf(events: readonly GameEvent[]): number | null {
  for (const event of events) {
    if (event.type === "fleetElapsedYears") {
      return event.years * MONTHS_PER_YEAR;
    }
  }
  return null;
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

function readInitialQuizRecord(): QuizRecord {
  try {
    if (typeof localStorage === "undefined") return createEmptyQuizRecord();
    return parseQuizRecord(localStorage.getItem(QUIZ_STORAGE_KEY));
  } catch {
    return createEmptyQuizRecord();
  }
}

function mountApp(root: HTMLElement, showTitle = true): () => void {
  root.replaceChildren();
  const savedRun = loadSavedRun(LINE_GROUP_COUNT);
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
  restartButton.hidden = savedRun === null;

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
  const hintEl = document.createElement("p");
  hintEl.className = "hint";
  stage.append(lineEl, hintEl);

  const puzzleEl = document.createElement("section");
  puzzleEl.className = "puzzle-area";
  puzzleEl.setAttribute("aria-label", "判读");

  primary.append(stage, puzzleEl);
  workspace.append(primary);

  const flightHint = document.createElement("p");
  flightHint.className = "flight-hint";
  flightHint.textContent = "A / D 闪避 · W 加速 · 拖动环顾";
  flightHint.hidden = true;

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
  shell.append(topbar, workspace, flightHint, flightControls);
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

  let state: GameState = createInitialState();
  if (savedRun !== null) {
    state = {
      ...state,
      fuelKms: savedRun.fuelKms,
      fuelCapKms: savedRun.fuelCapKms,
      timeYears: savedRun.timeYears,
      cognition: savedRun.cognition,
      puzzle1Solved: savedRun.puzzle1Done,
      puzzle4EvidenceCorrectCount: savedRun.puzzle4EvidenceCorrectCount,
    };
  }
  const stateListeners = new Set<(value: GameState) => void>();
  function setState(next: GameState): void {
    state = next;
    for (const listener of stateListeners) listener(state);
  }
  function subscribeState(listener: (value: GameState) => void): () => void {
    stateListeners.add(listener);
    listener(state);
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

  const player = createPlayer(LINES, savedRun === null ? 1 : savedRun.depth);
  if (savedRun !== null) {
    // 监听器尚未挂载，next() 只推进索引，不会触发任何渲染或谜题副作用。
    for (let step = 0; step < savedRun.lineIndex; step += 1) player.next();
  }
  const depthButtons = DEPTHS.map((value) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = String(value);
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
  let puzzle2Done = savedRun?.puzzle2Done ?? false;
  let puzzle3Done = savedRun?.puzzle3Done ?? false;
  let puzzle4Done = savedRun?.puzzle4Done ?? false;
  let diveMonths: number | null = savedRun?.diveMonths ?? null;
  let pendingFlight: "toWell" | "toPlanet" | null = null;
  let flying = false;
  let frozen = false;
  let renderedId: string | null = null;
  let currentEnvironment: SceneEnvironment | null = null;
  let aiForecastUsed = savedRun?.aiForecastUsed ?? 0;
  let endingLayer: HTMLElement | null = null;
  let activeEndingId: EndingId | null = null;
  let quizRecord: QuizRecord = readInitialQuizRecord();
  let lastCustomName: string | null = savedRun?.customPlanetName ?? null;
  let planetArchiveLabel = DEFAULT_PLANET_LABEL;
  let chosenPlanetId: string | null = savedRun?.chosenPlanetId ?? null;
  let surveyActive = false;
  let surfaceDone = savedRun?.surfaceDone ?? false;
  let surfaceSurvey: SurfaceSurveyHandle | null = null;
  let orbitPanel: OrbitProbePanelHandle | null = null;
  let surfaceLayer: HTMLElement | null = null;

  if (savedRun !== null) {
    const baseLabel = planetLabelOf(savedRun.chosenPlanetId);
    planetArchiveLabel =
      savedRun.customPlanetName === null
        ? baseLabel
        : `${baseLabel} ·「${savedRun.customPlanetName}」`;
  }

  /**
   * 只在稳定节点落盘：飞行中、EVA 步行中、已冻结结局都不写。
   * 写入失败由 storage 静默吞掉，不影响流程。
   */
  const persistProgress = (): void => {
    if (frozen || flying || surveyActive || titleOpen) return;
    const run: SavedRun = {
      schemaVersion: SCHEMA_VERSION,
      fuelKms: state.fuelKms,
      fuelCapKms: state.fuelCapKms,
      timeYears: state.timeYears,
      cognition: state.cognition,
      lineIndex: player.getIndex(),
      depth: player.getDepth(),
      customPlanetName: sanitizePlanetName(lastCustomName),
      puzzle1Done: state.puzzle1Solved,
      puzzle2Done,
      puzzle3Done,
      puzzle4Done,
      puzzle4EvidenceCorrectCount: state.puzzle4EvidenceCorrectCount,
      surfaceDone,
      chosenPlanetId,
      aiForecastUsed,
      diveMonths,
    };
    saveSavedRun(run);
  };

  let cleanup: () => void = () => {};
  const restart = (): void => {
    clearSavedRun();
    cleanup();
    mountApp(root, false);
  };
  restartButton.addEventListener("click", (event) => {
    event.stopPropagation();
    restart();
  });

  const setMode = (mode: "story" | "puzzle" | "flight" | "choice" | "surface"): void => {
    app.dataset.mode = mode;
    const showFlight = mode === "flight";
    missionStatus.hidden = !showFlight;
    flightHint.hidden = !showFlight;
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

  const renderEndingPanelFor = (endingId: EndingId): void => {
    activeEndingId = endingId;
    const gain = computeLearningGain(quizRecord);
    showEndingLayer(
      createEndingPanel({
        endingId,
        state,
        onRestart: restart,
        planetArchiveLabel,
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
            state,
            planetArchiveLabel,
            diveMonths,
            quizRecord,
          });
        },
        onOpenCodex: () => {
          sound.playClick();
          void openCodexModal();
        },
      }),
    );
  };

  const showDeath = (ending: Exclude<Ending, "choice">): void => {
    frozen = true;
    clearSavedRun();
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
    flying = false;
    setMode("story");
    renderEndingPanelFor(ending);
  };

  const showFinalEnding = (endingId: EndingId): void => {
    clearSavedRun();
    renderEndingPanelFor(endingId);
  };

  const commit = (result: { state: GameState; events: GameEvent[] }): boolean => {
    setState(result.state);
    const ending = resolveEnding(result.state);
    if (ending !== "choice") {
      showDeath(ending);
      return false;
    }
    persistProgress();
    return true;
  };

  const dispatch = (action: Action): boolean => commit(applyAction(state, action));

  const burn = (phase: "escape" | "approachWell" | "departWell" | "correction"): boolean =>
    dispatch({ type: "burn", phase });

  const canUseAiForecast = (): boolean => aiForecastUsed < AI_FORECAST_QUOTA;
  const consumeAiForecast = (): void => {
    sound.playScan();
    if (aiForecastUsed < AI_FORECAST_QUOTA) aiForecastUsed += 1;
  };

  const templateValues = (): Record<string, string | number> => {
    const months = diveMonths ?? PRE_DIVE_REFERENCE_MONTHS;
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

  const finishPuzzle = (): void => {
    sound.playSolved();
    clearPuzzle();
    setMode("story");
  };

  const continueStory = (): void => {
    finishPuzzle();
    player.next();
  };

  function showPuzzle1(): void {
    activePuzzle = "puzzle1";
    setMode("puzzle");
    puzzleEl.replaceChildren(
      createPuzzle1({
        getState: () => state,
        onResult: (result: PuzzleResult) => {
          if (!commit(result)) return;
        },
        onContinue: continueStory,
      }),
    );
  }

  function showPuzzle2(): void {
    activePuzzle = "puzzle2";
    setMode("puzzle");
    puzzleEl.replaceChildren(
      createPuzzle2({
        getState: () => state,
        onResult: (result: PuzzleResult) => {
          if (!commit(result)) return;
          puzzle2Done = true;
          persistProgress();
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
  }

  function showPuzzle3(): void {
    activePuzzle = "puzzle3";
    setMode("puzzle");
    puzzleEl.replaceChildren(
      createPuzzle3({
        getState: () => state,
        onResult: (result: PuzzleResult) => {
          const months = fleetMonthsOf(result.events);
          if (months !== null) diveMonths = months;
          puzzle3Done = true;
          if (!commit(result)) return;
        },
        canUseAiForecast,
        onAiForecastUsed: consumeAiForecast,
        onPreviewTier: (rOverRs) => scene.setDiveFocus(rOverRs),
        onContinue: continueStory,
      }),
    );
  }

  function showPuzzle4(): void {
    activePuzzle = "puzzle4";
    setMode("puzzle");
    puzzleEl.replaceChildren(
      createPuzzle4({
        getState: () => state,
        onResult: (result: PuzzleResult) => {
          puzzle4Done = true;
          const chosen = result.events.find(
            (event): event is Extract<GameEvent, { type: "planetChosen" }> =>
              event.type === "planetChosen",
          );
          if (chosen !== undefined) chosenPlanetId = chosen.planetId;
          if (!commit(result)) return;
        },
        onContinue: (customPlanetName) => {
          enterSurface(chosenPlanetId ?? "planet-c", customPlanetName);
        },
      }),
    );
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
    surfaceDone = true;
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
    const baseLabel = planetLabelOf(chosenPlanetId);
    const safeName = sanitizePlanetName(customPlanetName);
    lastCustomName = safeName;
    planetArchiveLabel =
      safeName === null ? baseLabel : `${baseLabel} ·「${safeName}」`;
    persistProgress();
    sound.setAtmosphere(currentEnvironment ?? "candidatePlanet");
    sound.playSolved();
    setMode("story");
    continueStory();
  }

  /**
   * 谜题 4 之后、c3-03-broadcast 之前的 EVA 实地探勘。
   * 气态巨行星直接拦截为轨道探针；岩石行星进入第一人称地表。
   */
  function enterSurface(planetId: string, initialName: string | null): void {
    if (frozen || surveyActive) return;
    surveyActive = true;
    clearPuzzle();
    setMode("surface");
    sound.setAtmosphere("surface");
    const layer = ensureSurfaceLayer();
    const safeInitialName = sanitizePlanetName(initialName);

    if (planetId === "planet-b") {
      scene.stopSurfaceSurvey();
      orbitPanel = createOrbitProbePanel({
        planetId,
        onComplete: () => finishSurface(null),
      });
      layer.replaceChildren(orbitPanel.el);
      return;
    }

    const handle = createSurfaceSurvey({
      planetId,
      initialName: safeInitialName,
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

  function syncPuzzle(id: string): void {
    if (id === PUZZLE1_ID && !state.puzzle1Solved) {
      showPuzzle1();
      return;
    }
    if (id === PUZZLE2_ID && !puzzle2Done) {
      showPuzzle2();
      return;
    }
    if (id === PUZZLE3_ID && !puzzle3Done) {
      showPuzzle3();
      return;
    }
    if (id === PUZZLE4_ID && !puzzle4Done) {
      showPuzzle4();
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
    if (frozen) return;
    if (!dispatch({ type: "flightThrust", fuelKms: deltaKms })) {
      sound.setThrust(false);
      scene.stopFlight();
    }
  };

  const handleAsteroid = (): void => {
    if (frozen) return;
    sound.playImpact();
    if (!dispatch({ type: "asteroidHit" })) {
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
      missionStatus.textContent =
        `距目标 ${Math.round(telemetryValue.remainingM)} m · ` +
        `${Math.round(telemetryValue.speedMps)} m/s` +
        (telemetryValue.boostActive ? " · 加速" : "");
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
    typewriter.setInstant(next.instantText);
  };

  const exportSaveToJson = (): void => {
    const payload = {
      exportedAt: new Date().toISOString(),
      settings: appSettings,
      run: loadSavedRun(LINE_GROUP_COUNT),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "starfield-narrative-save.json";
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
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
      clearSavedRun();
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

  const openQuizModal = (phase: QuizPhase): Promise<void> =>
    ensureQuizModal().then((handle) => {
      if (!disposed) handle.open(phase);
    });

  const openReportModal = (input: MissionReportInput): Promise<void> =>
    ensureReportModal().then((handle) => {
      if (!disposed) handle.open(input);
    });

  const openCodexModal = (): Promise<void> =>
    ensureCodexModal().then((handle) => {
      if (!disposed) handle.open();
    });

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

  const launchFlight = (leg: "toWell" | "toPlanet"): void => {
    if (frozen || flying) return;
    if (leg === "toWell") {
      if (!burn("escape")) return;
      if (!burn("approachWell")) return;
    } else {
      if (!dispatch({ type: "resupply" })) return;
      if (!burn("departWell")) return;
      for (let index = 0; index < CORRECTION_COUNT; index += 1) {
        if (!burn("correction")) return;
      }
      const ending = resolveEnding(state);
      if (ending !== "choice") {
        showDeath(ending);
        return;
      }
    }

    pendingFlight = null;
    flying = true;
    setMode("flight");
    scene.setEnvironment("starfield");
    sound.setAtmosphere("starfield");
    sound.setThrust(true);
    scene.startFlight(leg, () => {
      if (frozen) return;
      flying = false;
      sound.setThrust(false);
      setMode("story");
      const nextEnv = leg === "toWell" ? "blackHole" : "candidatePlanet";
      scene.setEnvironment(nextEnv);
      sound.setAtmosphere(nextEnv);
      player.next();
    });
  };

  const handleFinalChoice = (choice: FinalChoiceValue): void => {
    frozen = true;
    clearPuzzle();
    if (choice === "third") {
      const result = applyAction(state, { type: "finalChoice", option: "send" });
      setState(result.state);
      showFinalEnding("third");
      return;
    }
    const option = choice === "send" ? "send" : "keep";
    const result = applyAction(state, { type: "finalChoice", option });
    setState(result.state);
    showFinalEnding(choice === "send" ? "settle" : "solo");
  };

  const showFinalChoice = (): void => {
    activePuzzle = "choice";
    setMode("choice");
    puzzleEl.replaceChildren(
      createFinalChoicePanel({
        state,
        canUseAiForecast,
        onAiForecastUsed: consumeAiForecast,
        onChoose: handleFinalChoice,
        planetArchiveLabel,
      }),
    );
  };

  const handlePlayerChange = (change: PlayerChange): void => {
    if (frozen) return;

    missionValue.textContent = `${padTwoDigits(change.index + 1)} / ${padTwoDigits(change.total)}`;
    missionMeterFill.style.width = `${(((change.index + 1) / change.total) * 100).toFixed(2)}%`;
    app.dataset.depth = String(player.getDepth());

    const text = renderText(change.line);
    typewriter.play(text);

    for (const button of depthButtons) {
      button.setAttribute("aria-pressed", String(Number(button.textContent) === player.getDepth()));
    }

    if (change.line.id !== renderedId) {
      renderedId = change.line.id;
      applyEnvironmentFor(change.line.id);

      if (change.line.id === ESCAPE_ENTRY_ID) pendingFlight = "toWell";
      if (change.line.id === ACT2_EXIT_ID) pendingFlight = "toPlanet";

      syncPuzzle(change.line.id);
      if (frozen) return;

      if (change.line.id === CHOICE_ID) {
        const ending = resolveEnding(state);
        if (ending !== "choice") {
          showDeath(ending);
          return;
        }
        showFinalChoice();
        persistProgress();
        return;
      }
    }

    if (activePuzzle === "choice") {
      hintEl.textContent = "在下方做出最终抉择。";
    } else if (activePuzzle !== null) {
      hintEl.textContent = "先完成当前判读。";
    } else if (pendingFlight !== null) {
      hintEl.textContent = "按空格或点击，启航。";
    } else {
      hintEl.textContent = change.atEnd ? "本幕完" : "点击屏幕或按空格继续";
    }

    persistProgress();
  };

  let playerChangeBound = false;
  const bindPlayerChange = (): void => {
    if (playerChangeBound) return;
    playerChangeBound = true;
    player.onChange(handlePlayerChange);
  };

  if (showTitle) {
    title = createTitleScreen({
      hasSave: savedRun !== null,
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
        if (savedRun === null) {
          // 无存档：直接揭开封面进入第一句，避免重建 WebGL 造成黑闪。
          titleOpen = false;
          title?.destroy();
          title = null;
          shell.style.visibility = "";
          shell.removeAttribute("inert");
          bindPlayerChange();
          return;
        }
        clearSavedRun();
        restart();
      },
      onContinue: () => {
        titleOpen = false;
        title?.destroy();
        title = null;
        shell.style.visibility = "";
        shell.removeAttribute("inert");
        bindPlayerChange();
        if (
          renderedId === PUZZLE4_ID &&
          puzzle4Done &&
          !surfaceDone &&
          chosenPlanetId !== null
        ) {
          enterSurface(chosenPlanetId, lastCustomName);
        }
      },
    });
    // 封面期间压住正文界面，但保留 3D 星野作活背景；驾驶舱保持静置。
    shell.style.visibility = "hidden";
    shell.setAttribute("inert", "");
    root.append(title.el);
    scene.setEnvironment("starfield");
  } else {
    bindPlayerChange();
  }

  const advance = (): void => {
    if (frozen || surveyActive || flying || titleOpen || isAnyModalOpen()) return;
    sound.playClick();
    if (typewriter.isRevealing()) {
      typewriter.complete();
      return;
    }
    if (activePuzzle !== null) return;
    if (pendingFlight !== null) {
      launchFlight(pendingFlight);
      return;
    }
    player.next();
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
    settingsModal.destroy();
    quizModal?.destroy();
    reportModal?.destroy();
    codexModal?.destroy();
    sound.destroy();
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
    clearSavedRun();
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
