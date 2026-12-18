/**
 * 开场科普封面页。
 *
 * 全屏覆盖在活背景（3D 星野 / 星云 / 彗星）之上，玩家不点「唤醒舰桥」就不会进入第一句台词。
 * 文案口径与 docs/physics/PHYSICS-CLAIMS.md 的三级分类一致，不额外发明科学结论。
 */

export interface TitleArchiveWarning {
  readonly message: string;
  readonly onExportRaw: () => void;
}

export interface TitleScreenOptions {
  readonly hasSave: boolean;
  readonly onStart: () => void;
  readonly onContinue: () => void;
  readonly preQuizLabel?: string;
  readonly onOpenPreQuiz?: () => void;
  readonly onOpenCodex?: () => void;
  /** 检测到旧版歧义档或损坏档时展示提示与原档导出入口，不静默清空原档。 */
  readonly archiveWarning?: TitleArchiveWarning;
}

export interface TitleScreenHandle {
  readonly el: HTMLElement;
  setPreQuizLabel(label: string): void;
  destroy(): void;
}

const SCIENCE_SECTIONS: readonly {
  readonly title: string;
  readonly items: readonly string[];
}[] = [
  {
    title: "严格成立",
    items: [
      "维恩位移、光度与宜居带缩放（FC-01）",
      "引力弹弓的动量交换与偏转公式（FC-02）",
      "史瓦西时间膨胀，只取决于 r/r_s（FC-03）",
      "凌星深度、开普勒第三定律、凌星概率（FC-04）",
      "表面重力与球体平均密度（F-11 / F-12）",
    ],
  },
  {
    title: "近似成立",
    items: [
      "圆轨道近似；偏心率大时需要修正",
      "恒星按黑体处理；强磁场与尘埃会带来偏移",
      "时间膨胀按静止观者计算；绕行要叠加狭义相对论项",
      "忽略潮汐加热与吸积盘辐射",
    ],
  },
  {
    title: "艺术处理",
    items: [
      "弹弓收益压缩到 1.5 km/s，否则燃料经济失效",
      "观测固定为本地 8 个月，让四档 r/r_s 可比",
      "认知值 0–100 是游戏机制，不是物理量",
      "候选行星质量、星云与星环视尺度均做可见度放大",
    ],
  },
  {
    title: "声音与素材来源",
    items: [
      "老者朗读由开源 Qwen3-TTS（Apache-2.0）本机离线合成，未使用云端商业语音或影视原声",
      "23 条语音支持同名 .mp3 无代码替换；全部画面与声景均为代码与 GLSL 实时生成",
    ],
  },
];

export function createTitleScreen(options: TitleScreenOptions): TitleScreenHandle {
  const el = document.createElement("section");
  el.className = "title-screen";
  el.setAttribute("aria-label", "开场封面");

  const frame = document.createElement("div");
  frame.className = "title-frame";

  const kicker = document.createElement("p");
  kicker.className = "title-kicker";
  kicker.textContent = "交互式天文科普 · 约 12 分钟 · 4 个物理推理节点";

  const title = document.createElement("h1");
  title.className = "title-main";
  title.textContent = "星空科普剧情版";

  const lede = document.createElement("p");
  lede.className = "title-lede";
  lede.textContent =
    "一艘船，一条从光谱定星到凌星选行星的推理链。维恩位移、引力弹弓、史瓦西时间膨胀、" +
    "大气热力学不平衡、表面重力实测——公式都在后台，玩家只读仪表、对数据、做判断。";

  const note = document.createElement("p");
  note.className = "title-note";
  note.textContent = "不需要背公式。看读数，找矛盾，然后决定下一步。";

  const actions = document.createElement("div");
  actions.className = "title-actions";

  const startButton = document.createElement("button");
  startButton.type = "button";
  startButton.className = "title-primary";
  startButton.textContent = options.archiveWarning !== undefined ? "按初始资源重新开始" : "唤醒舰桥";
  startButton.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onStart();
  });

  const continueButton = document.createElement("button");
  continueButton.type = "button";
  continueButton.className = "title-secondary";
  continueButton.textContent = "继续上次航程";
  continueButton.hidden = !options.hasSave;
  continueButton.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onContinue();
  });

  actions.append(startButton, continueButton);

  let warningBox: HTMLElement | null = null;
  if (options.archiveWarning !== undefined) {
    const warn = options.archiveWarning;
    warningBox = document.createElement("div");
    warningBox.className = "ending-quiz-summary";
    warningBox.setAttribute("role", "status");

    const warnText = document.createElement("p");
    warnText.style.margin = "0 0 8px";
    warnText.textContent = warn.message;

    const exportRawBtn = document.createElement("button");
    exportRawBtn.type = "button";
    exportRawBtn.className = "title-secondary";
    exportRawBtn.textContent = "导出原始存档（JSON）";
    exportRawBtn.addEventListener("click", (event) => {
      event.stopPropagation();
      warn.onExportRaw();
    });

    warningBox.append(warnText, exportRawBtn);
  }

  const toolsRow = document.createElement("div");
  toolsRow.className = "title-tools";

  const preQuizButton = document.createElement("button");
  preQuizButton.type = "button";
  preQuizButton.className = "title-science-toggle";
  preQuizButton.textContent = options.preQuizLabel ?? "航前科普快测（4 题）";
  preQuizButton.hidden = options.onOpenPreQuiz === undefined;
  preQuizButton.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onOpenPreQuiz?.();
  });

  const codexButton = document.createElement("button");
  codexButton.type = "button";
  codexButton.className = "title-science-toggle";
  codexButton.textContent = "天体与原理图鉴";
  codexButton.hidden = options.onOpenCodex === undefined;
  codexButton.addEventListener("click", (event) => {
    event.stopPropagation();
    options.onOpenCodex?.();
  });

  const scienceToggle = document.createElement("button");
  scienceToggle.type = "button";
  scienceToggle.className = "title-science-toggle";
  scienceToggle.textContent = "科学口径与数据出处";
  scienceToggle.setAttribute("aria-expanded", "false");

  toolsRow.append(preQuizButton, codexButton, scienceToggle);

  const sciencePanel = document.createElement("div");
  sciencePanel.className = "title-science";
  sciencePanel.hidden = true;

  for (const section of SCIENCE_SECTIONS) {
    const row = document.createElement("div");
    row.className = "title-science-row";
    const heading = document.createElement("p");
    heading.className = "title-science-heading";
    heading.textContent = section.title;
    const list = document.createElement("ul");
    list.className = "title-science-list";
    for (const item of section.items) {
      const entry = document.createElement("li");
      entry.textContent = item;
      list.append(entry);
    }
    row.append(heading, list);
    sciencePanel.append(row);
  }

  const scienceFootnote = document.createElement("p");
  scienceFootnote.className = "title-science-footnote";
  scienceFootnote.textContent =
    "完整分级与文献出处见 docs/physics/PHYSICS-CLAIMS.md；这里只列答辩时要主动说清的三类边界。";

  const closeScience = document.createElement("button");
  closeScience.type = "button";
  closeScience.className = "title-secondary title-science-close";
  closeScience.textContent = "关闭";
  closeScience.addEventListener("click", (event) => {
    event.stopPropagation();
    setScienceOpen(false);
  });

  sciencePanel.append(scienceFootnote, closeScience);

  const setScienceOpen = (open: boolean): void => {
    sciencePanel.hidden = !open;
    scienceToggle.setAttribute("aria-expanded", String(open));
    if (open) closeScience.focus();
  };

  scienceToggle.addEventListener("click", (event) => {
    event.stopPropagation();
    setScienceOpen(sciencePanel.hidden === true);
  });

  if (warningBox !== null) {
    frame.append(kicker, title, lede, note, warningBox, actions, toolsRow, sciencePanel);
  } else {
    frame.append(kicker, title, lede, note, actions, toolsRow, sciencePanel);
  }
  el.append(frame);

  return {
    el,
    setPreQuizLabel: (label: string) => {
      preQuizButton.textContent = label;
    },
    destroy: () => {
      el.remove();
    },
  };
}
