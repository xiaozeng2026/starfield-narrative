import { ENDINGS, type EndingId } from "../../content/endings";
import { PUZZLE4_EVIDENCE_TOTAL, TIME_INITIAL_YEARS } from "../config/balance";
import { computeLearningGain, type LearningGainSummary, type QuizRecord } from "../game/quiz";
import type { GameState } from "../game/types";
import { createFocusTrap } from "./focusTrap";

/**
 * 结案任务报告与 1080×1920 离屏 Canvas 分享海报生成器。
 *
 * 零外部依赖（不引入 html2canvas），完全使用原生 Canvas 2D 绘制冷灰航电风结案海报，
 * 所有数值严格取自真实 GameState、下潜记录与 QuizRecord，绝不伪造未测数据。
 */

export const POSTER_WIDTH = 1080;
export const POSTER_HEIGHT = 1920;

const ENDING_TITLES: Readonly<Record<EndingId, string>> = {
  stalled: "滞留 · STALLED",
  blind: "失明 · BLIND",
  late: "迟到 · LATE",
  settle: "归顺 · SETTLE",
  solo: "独走 · SOLO",
  third: "第三种 · THIRD PATH",
};

const ENDING_CATEGORIES: Readonly<Record<EndingId, string>> = {
  stalled: "资源硬结局 · 燃料耗尽",
  blind: "资源硬结局 · 认知失焦",
  late: "资源硬结局 · 窗口关闭",
  settle: "最终抉择结局 · 发送坐标",
  solo: "最终抉择结局 · 沉默独行",
  third: "隐藏解锁结局 · 保留第三可能",
};

export interface MissionReportInput {
  readonly endingId: EndingId;
  readonly state: GameState;
  readonly planetArchiveLabel: string | null;
  readonly diveMonths: number | null;
  readonly quizRecord: QuizRecord;
  readonly generatedDate?: string;
  /** 可选：单行匿名试玩回执文本，供试玩者一键复制回传。 */
  readonly playtestReceipt?: string;
}

export interface MissionMetricItem {
  readonly label: string;
  readonly value: string;
  readonly note: string;
}

export interface MissionReportSummary {
  readonly endingTitle: string;
  readonly endingCategory: string;
  readonly endingQuote: string;
  readonly archiveLabel: string;
  readonly metrics: readonly [
    MissionMetricItem,
    MissionMetricItem,
    MissionMetricItem,
    MissionMetricItem,
  ];
  readonly diveSummary: string;
  readonly learningGain: LearningGainSummary;
  readonly dateLabel: string;
  readonly scienceFootnote: string;
}

export function buildMissionReportSummary(input: MissionReportInput): MissionReportSummary {
  const { endingId, state, planetArchiveLabel, diveMonths, quizRecord } = input;
  const archiveLabel =
    planetArchiveLabel !== null && planetArchiveLabel.trim().length > 0
      ? planetArchiveLabel.trim()
      : "未完成目标行星命名归档";

  const diveSummary =
    diveMonths !== null && Number.isFinite(diveMonths)
      ? `史瓦西观测期间远处船队已流逝 ${diveMonths.toFixed(1)} 个月（本地 8.0 个月）`
      : "本次航程未执行黑洞视界下潜观测";

  const dateLabel =
    input.generatedDate ?? new Date().toISOString().slice(0, 10);

  return {
    endingTitle: ENDING_TITLES[endingId],
    endingCategory: ENDING_CATEGORIES[endingId],
    endingQuote: ENDINGS[endingId],
    archiveLabel,
    metrics: [
      {
        label: "剩余燃料 Δv",
        value: `${state.fuelKms.toFixed(2)} km/s`,
        note: `上限 ${state.fuelCapKms.toFixed(1)} km/s`,
      },
      {
        label: "窗口倒计时",
        value: `${state.timeYears.toFixed(2)} 年`,
        note: `初始窗口 ${TIME_INITIAL_YEARS.toFixed(2)} 年`,
      },
      {
        label: "舰长认知",
        value: `${Math.round(state.cognition)} / 100`,
        note: "游戏叙事机制（艺术处理）",
      },
      {
        label: "凌星判读依据",
        value: `${state.puzzle4EvidenceCorrectCount} / ${PUZZLE4_EVIDENCE_TOTAL}`,
        note: "半径比 · 宜居带 · 大气不平衡",
      },
    ],
    diveSummary,
    learningGain: computeLearningGain(quizRecord),
    dateLabel,
    scienceFootnote:
      "科学口径：物理公式严格源自 FC-01 ~ FC-04 与 PHYSICS-CLAIMS.md；ARC-104/219/308 及 ARC-219 b/c/d 为任务虚构编目。",
  };
}

function wrapTextLines(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number,
): string[] {
  // 将连续 ASCII 编号/标识符视为整体 token，避免在海报中把 ARC-219 等编号拦腰截断
  const tokens = text.match(/[A-Za-z0-9._/-]+|[\s\S]/g) ?? [];
  const lines: string[] = [];
  let current = "";

  for (const token of tokens) {
    if (token === "\n") {
      lines.push(current);
      current = "";
      if (lines.length >= maxLines) return lines;
      continue;
    }
    const candidate = current + token;
    if (ctx.measureText(candidate).width > maxWidth && current.length > 0) {
      lines.push(current.trimEnd());
      current = token.trimStart();
      if (lines.length >= maxLines) {
        const lastIdx = lines.length - 1;
        const last = lines[lastIdx] ?? "";
        lines[lastIdx] = last.length > 1 ? `${last.slice(0, -1)}…` : last;
        return lines;
      }
    } else {
      current = candidate;
    }
  }
  if (current.length > 0 && lines.length < maxLines) {
    lines.push(current.trimEnd());
  }
  return lines;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

/** 在离屏 Canvas 上绘制 1080×1920 高清结案任务海报。 */
export function renderMissionPosterCanvas(summary: MissionReportSummary): HTMLCanvasElement {
  const canvas = document.createElement("canvas");
  canvas.width = POSTER_WIDTH;
  canvas.height = POSTER_HEIGHT;
  const ctx = canvas.getContext("2d");
  if (ctx === null) return canvas;

  const fontSans =
    '"Inter", "Noto Sans SC", "PingFang SC", "Microsoft YaHei", system-ui, sans-serif';
  const fontMono = '"JetBrains Mono", "Cascadia Mono", ui-monospace, monospace';

  // 1. 深空冷灰渐变底色
  const bg = ctx.createRadialGradient(540, 440, 60, 540, 960, 1250);
  bg.addColorStop(0, "#151d2b");
  bg.addColorStop(0.42, "#0b1018");
  bg.addColorStop(1, "#06080d");
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, POSTER_WIDTH, POSTER_HEIGHT);

  // 2. 确定性细密星点背景（无 Math.random 闪烁）
  for (let i = 0; i < 150; i += 1) {
    const sx = ((i * 397 + 73) % 1040) + 20;
    const sy = ((i * 613 + 131) % 1840) + 40;
    const radius = i % 11 === 0 ? 2.1 : i % 4 === 0 ? 1.3 : 0.85;
    const alpha = i % 11 === 0 ? 0.65 : 0.25 + (i % 5) * 0.07;
    ctx.fillStyle = `rgba(218, 229, 245, ${alpha.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(sx, sy, radius, 0, Math.PI * 2);
    ctx.fill();
  }

  // 3. 外框航电描边与角标
  ctx.strokeStyle = "rgba(180, 198, 222, 0.2)";
  ctx.lineWidth = 2;
  drawRoundedRect(ctx, 48, 48, POSTER_WIDTH - 96, POSTER_HEIGHT - 96, 20);
  ctx.stroke();

  // 顶部抬头
  ctx.fillStyle = "#8ea1ba";
  ctx.font = `500 24px ${fontMono}`;
  ctx.fillText("STARFIELD NARRATIVE · MISSION DOSSIER", 92, 114);
  ctx.textAlign = "right";
  ctx.fillText(`ARCHIVE ${summary.dateLabel}`, POSTER_WIDTH - 92, 114);
  ctx.textAlign = "left";

  ctx.strokeStyle = "rgba(180, 198, 222, 0.16)";
  ctx.beginPath();
  ctx.moveTo(92, 140);
  ctx.lineTo(POSTER_WIDTH - 92, 140);
  ctx.stroke();

  // 4. 中央光子环与轨道徽章（视觉焦点）
  const cx = 540;
  const cy = 370;
  const halo = ctx.createRadialGradient(cx, cy, 70, cx, cy, 210);
  halo.addColorStop(0, "rgba(212, 226, 248, 0.20)");
  halo.addColorStop(0.45, "rgba(140, 174, 218, 0.08)");
  halo.addColorStop(1, "rgba(6, 8, 13, 0)");
  ctx.fillStyle = halo;
  ctx.beginPath();
  ctx.arc(cx, cy, 210, 0, Math.PI * 2);
  ctx.fill();

  // 轨道椭圆与光子环
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(-0.22);
  ctx.strokeStyle = "rgba(196, 214, 238, 0.34)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  ctx.ellipse(0, 0, 220, 62, 0, 0, Math.PI * 2);
  ctx.stroke();
  ctx.restore();

  ctx.fillStyle = "#04060a";
  ctx.beginPath();
  ctx.arc(cx, cy, 86, 0, Math.PI * 2);
  ctx.fill();

  ctx.strokeStyle = "rgba(232, 240, 252, 0.9)";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.arc(cx, cy, 88, 0, Math.PI * 2);
  ctx.stroke();

  ctx.strokeStyle = "rgba(155, 185, 224, 0.45)";
  ctx.lineWidth = 1.5;
  ctx.beginPath();
  ctx.arc(cx, cy, 114, 0, Math.PI * 2);
  ctx.stroke();

  // 5. 结局标题与分类
  ctx.textAlign = "center";
  ctx.fillStyle = "#95abc7";
  ctx.font = `500 26px ${fontSans}`;
  ctx.fillText(summary.endingCategory, cx, 560);

  ctx.fillStyle = "#f0f4fa";
  ctx.font = `700 62px ${fontSans}`;
  ctx.fillText(summary.endingTitle, cx, 636);

  ctx.fillStyle = "#b8c7dc";
  ctx.font = `500 28px ${fontMono}`;
  ctx.fillText(`目标档案 · ${summary.archiveLabel}`, cx, 694);

  // 6. 结局正文卡片
  ctx.textAlign = "left";
  ctx.fillStyle = "rgba(17, 24, 36, 0.85)";
  ctx.strokeStyle = "rgba(180, 198, 222, 0.22)";
  ctx.lineWidth = 1.5;
  drawRoundedRect(ctx, 92, 744, POSTER_WIDTH - 184, 230, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#dce6f4";
  ctx.font = `400 30px ${fontSans}`;
  const quoteLines = wrapTextLines(ctx, summary.endingQuote, POSTER_WIDTH - 264, 4);
  quoteLines.forEach((line, idx) => {
    ctx.fillText(line, 132, 812 + idx * 46);
  });

  // 7. 遥测四宫格
  const gridTop = 1014;
  const cardGap = 24;
  const cardW = (POSTER_WIDTH - 184 - cardGap) / 2;
  const cardH = 166;

  summary.metrics.forEach((metric, index) => {
    const col = index % 2;
    const row = Math.floor(index / 2);
    const x = 92 + col * (cardW + cardGap);
    const y = gridTop + row * (cardH + cardGap);

    ctx.fillStyle = "rgba(14, 20, 30, 0.88)";
    ctx.strokeStyle = "rgba(180, 198, 222, 0.18)";
    drawRoundedRect(ctx, x, y, cardW, cardH, 14);
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = "#8ea1ba";
    ctx.font = `500 22px ${fontSans}`;
    ctx.fillText(metric.label, x + 28, y + 48);

    ctx.fillStyle = "#f2f6fc";
    ctx.font = `600 42px ${fontMono}`;
    ctx.fillText(metric.value, x + 28, y + 104);

    ctx.fillStyle = "#798da7";
    ctx.font = `400 20px ${fontSans}`;
    ctx.fillText(metric.note, x + 28, y + 142);
  });

  // 8. 黑洞时间膨胀记录条
  const diveY = 1390;
  ctx.fillStyle = "rgba(14, 20, 30, 0.82)";
  ctx.strokeStyle = "rgba(180, 198, 222, 0.18)";
  drawRoundedRect(ctx, 92, diveY, POSTER_WIDTH - 184, 84, 12);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#b9cae0";
  ctx.font = `400 24px ${fontSans}`;
  ctx.fillText(summary.diveSummary, 124, diveY + 51);

  // 9. 航前 / 航后科普认知增益模块
  const quizY = 1502;
  ctx.fillStyle = "rgba(18, 26, 39, 0.9)";
  ctx.strokeStyle = "rgba(176, 206, 240, 0.28)";
  drawRoundedRect(ctx, 92, quizY, POSTER_WIDTH - 184, 196, 16);
  ctx.fill();
  ctx.stroke();

  ctx.fillStyle = "#91a9c9";
  ctx.font = `500 22px ${fontMono}`;
  ctx.fillText("COGNITIVE GAIN · 科普认知对照（FC-01 ~ FC-04）", 124, quizY + 46);

  ctx.fillStyle = "#eef4fc";
  ctx.font = `600 30px ${fontSans}`;
  ctx.fillText(summary.learningGain.headline, 124, quizY + 94);

  const barX = 124;
  const barW = POSTER_WIDTH - 248;
  const drawScoreBar = (y: number, label: string, score: number | null, fill: string): void => {
    ctx.fillStyle = "#8ea1ba";
    ctx.font = `400 20px ${fontMono}`;
    const valueStr = score === null ? "未测" : `${score}/${summary.learningGain.total}`;
    ctx.fillText(`${label}  ${valueStr}`, barX, y);
    ctx.fillStyle = "rgba(180, 198, 222, 0.14)";
    drawRoundedRect(ctx, barX + 190, y - 16, barW - 190, 16, 8);
    ctx.fill();
    if (score !== null && summary.learningGain.total > 0) {
      const ratio = Math.max(0.04, score / summary.learningGain.total);
      ctx.fillStyle = fill;
      drawRoundedRect(ctx, barX + 190, y - 16, (barW - 190) * ratio, 16, 8);
      ctx.fill();
    }
  };
  drawScoreBar(quizY + 136, "航前摸底", summary.learningGain.preScore, "#7d93b2");
  drawScoreBar(quizY + 172, "航后复测", summary.learningGain.postScore, "#c7ddf7");

  // 10. 底部学术注脚
  ctx.fillStyle = "#7a8da6";
  ctx.font = `400 21px ${fontSans}`;
  const footLines = wrapTextLines(ctx, summary.scienceFootnote, POSTER_WIDTH - 184, 2);
  footLines.forEach((line, idx) => {
    ctx.fillText(line, 92, 1766 + idx * 34);
  });

  ctx.fillStyle = "#5f728b";
  ctx.font = `500 20px ${fontMono}`;
  ctx.fillText("星空科普剧情版 · STARFIELD NARRATIVE v1.1.0", 92, 1844);

  return canvas;
}

export interface PosterShareNavigator {
  readonly share?: (data: { files?: File[]; title?: string }) => Promise<void>;
  readonly canShare?: (data: { files?: File[] }) => boolean;
}

export type PosterExportOutcome = "shared" | "cancelled" | "downloaded" | "fallback";

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob | null> {
  if (typeof canvas.toBlob !== "function") return Promise.resolve(null);
  return new Promise((resolve) => {
    try {
      canvas.toBlob((blob) => resolve(blob), "image/png");
    } catch {
      resolve(null);
    }
  });
}

function isAbortError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "name" in error &&
    (error as { name?: unknown }).name === "AbortError"
  );
}

/**
 * 移动端优先的 PNG 海报导出调度：
 * 1) 支持 Web Share Level 2 文件分享（iOS Safari / Android Chrome / PWA）→ 调起系统存相册/分享面板；
 * 2) 回落到 Blob ObjectURL（或 DataURL）触发浏览器下载；
 * 3) 全部受限时返回 fallback，引导用户长按预览图保存。
 */
export async function exportPosterPng(params: {
  readonly blob: Blob | null;
  readonly dataUrl: string;
  readonly filename: string;
  readonly nav?: PosterShareNavigator;
  readonly triggerDownload?: (href: string, filename: string) => void;
  readonly createObjectUrl?: (blob: Blob) => string;
  readonly revokeObjectUrl?: (url: string) => void;
}): Promise<PosterExportOutcome> {
  const nav = params.nav ?? (typeof navigator !== "undefined" ? (navigator as PosterShareNavigator) : undefined);

  if (
    params.blob !== null &&
    typeof File !== "undefined" &&
    nav?.share !== undefined &&
    nav.canShare !== undefined
  ) {
    try {
      const file = new File([params.blob], params.filename, { type: "image/png" });
      if (nav.canShare({ files: [file] })) {
        await nav.share({ files: [file], title: "星空科普剧情版 · 结案任务档案" });
        return "shared";
      }
    } catch (error) {
      if (isAbortError(error)) return "cancelled";
      // 系统分享失败时继续回落至浏览器下载
    }
  }

  const downloadFn =
    params.triggerDownload ??
    ((href: string, filename: string): void => {
      const link = document.createElement("a");
      link.href = href;
      link.download = filename;
      link.rel = "noopener";
      document.body.append(link);
      link.click();
      link.remove();
    });

  const createUrl =
    params.createObjectUrl ??
    (typeof URL !== "undefined" && typeof URL.createObjectURL === "function"
      ? (b: Blob) => URL.createObjectURL(b)
      : undefined);
  const revokeUrl =
    params.revokeObjectUrl ??
    (typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function"
      ? (u: string) => URL.revokeObjectURL(u)
      : undefined);

  if (params.blob !== null && createUrl !== undefined) {
    try {
      const objectUrl = createUrl(params.blob);
      downloadFn(objectUrl, params.filename);
      if (revokeUrl !== undefined) {
        globalThis.setTimeout(() => revokeUrl(objectUrl), 60_000);
      }
      return "downloaded";
    } catch {
      // 回落到 DataURL
    }
  }

  if (params.dataUrl.length > 0) {
    try {
      downloadFn(params.dataUrl, params.filename);
      return "downloaded";
    } catch {
      return "fallback";
    }
  }

  return "fallback";
}

export interface MissionReportModalOptions {
  readonly onClickSound?: () => void;
  readonly onClose?: () => void;
}

export interface MissionReportModalHandle {
  readonly el: HTMLElement;
  open(input: MissionReportInput): void;
  close(): void;
  isOpen(): boolean;
  destroy(): void;
}

export function createMissionReportModal(
  options: MissionReportModalOptions = {},
): MissionReportModalHandle {
  const backdrop = document.createElement("div");
  backdrop.className = "modal-backdrop";
  backdrop.hidden = true;
  backdrop.setAttribute("role", "dialog");
  backdrop.setAttribute("aria-modal", "true");
  backdrop.setAttribute("aria-label", "任务结案海报");

  const card = document.createElement("div");
  card.className = "modal-card report-card";

  const header = document.createElement("div");
  header.className = "modal-header";

  const titleWrap = document.createElement("div");
  const titleEl = document.createElement("h2");
  titleEl.className = "modal-title";
  titleEl.textContent = "结案任务档案海报";
  const subEl = document.createElement("p");
  subEl.className = "modal-subtitle";
  subEl.textContent = "1080×1920 高清本地离屏渲染，移动端支持系统分享存相册或长按预览图保存。";
  titleWrap.append(titleEl, subEl);

  const closeBtn = document.createElement("button");
  closeBtn.type = "button";
  closeBtn.className = "modal-close";
  closeBtn.textContent = "关闭";
  header.append(titleWrap, closeBtn);

  const previewWrap = document.createElement("div");
  previewWrap.className = "report-preview-wrap";

  const previewImg = document.createElement("img");
  previewImg.className = "report-preview-img";
  previewImg.alt = "星空科普剧情版任务结案海报预览";
  previewWrap.append(previewImg);

  const actions = document.createElement("div");
  actions.className = "report-actions";

  const downloadBtn = document.createElement("button");
  downloadBtn.type = "button";
  downloadBtn.className = "title-primary";
  downloadBtn.textContent = "保存 / 下载高清 PNG";

  const copyReceiptBtn = document.createElement("button");
  copyReceiptBtn.type = "button";
  copyReceiptBtn.className = "puzzle-side";
  copyReceiptBtn.textContent = "复制试玩回执";
  copyReceiptBtn.hidden = true;

  const statusEl = document.createElement("span");
  statusEl.className = "report-status";

  actions.append(downloadBtn, copyReceiptBtn, statusEl);
  card.append(header, previewWrap, actions);
  backdrop.append(card);

  const focusTrap = createFocusTrap(card);
  let openState = false;
  let openSeq = 0;
  let lastDataUrl = "";
  let lastBlob: Blob | null = null;
  let lastFilename = "starfield-mission-report.png";
  let lastReceipt = "";
  let previewObjectUrl: string | null = null;

  const revokePreviewUrl = (): void => {
    if (previewObjectUrl !== null && typeof URL !== "undefined" && typeof URL.revokeObjectURL === "function") {
      URL.revokeObjectURL(previewObjectUrl);
      previewObjectUrl = null;
    }
  };

  const open = (input: MissionReportInput): void => {
    openState = true;
    openSeq += 1;
    const seq = openSeq;
    lastBlob = null;
    lastReceipt = input.playtestReceipt?.trim() ?? "";
    copyReceiptBtn.hidden = lastReceipt.length === 0;
    copyReceiptBtn.textContent = "复制试玩回执";
    revokePreviewUrl();

    try {
      const summary = buildMissionReportSummary(input);
      const canvas = renderMissionPosterCanvas(summary);
      lastDataUrl = canvas.toDataURL("image/png");
      previewImg.src = lastDataUrl;
      lastFilename = `starfield-dossier-${input.endingId}-${summary.dateLabel}.png`;
      statusEl.textContent = "海报已生成，点击按钮保存，或直接长按海报存入相册。";
      downloadBtn.disabled = false;

      // 后台生成轻内存 PNG Blob，供移动端 Web Share 存相册与 Blob 下载使用
      void canvasToPngBlob(canvas).then((blob) => {
        if (seq !== openSeq || blob === null) return;
        lastBlob = blob;
        if (typeof URL !== "undefined" && typeof URL.createObjectURL === "function") {
          const url = URL.createObjectURL(blob);
          revokePreviewUrl();
          previewObjectUrl = url;
          previewImg.src = url;
        }
      });
    } catch {
      lastDataUrl = "";
      lastBlob = null;
      previewImg.removeAttribute("src");
      statusEl.textContent = "当前环境限制图片导出，请直接截屏留存。";
      downloadBtn.disabled = true;
    }
    backdrop.hidden = false;
    focusTrap.activate(closeBtn);
  };

  const close = (): void => {
    if (!openState) return;
    openState = false;
    backdrop.hidden = true;
    focusTrap.deactivate();
    options.onClose?.();
  };

  downloadBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    if (lastDataUrl.length === 0 && lastBlob === null) return;
    options.onClickSound?.();
    downloadBtn.disabled = true;
    void exportPosterPng({
      blob: lastBlob,
      dataUrl: lastDataUrl,
      filename: lastFilename,
    }).then((outcome) => {
      downloadBtn.disabled = false;
      if (outcome === "shared") {
        statusEl.textContent = "已调起系统分享 / 存储面板。";
      } else if (outcome === "cancelled") {
        statusEl.textContent = "已取消分享，也可以直接长按上方海报保存到相册。";
      } else if (outcome === "downloaded") {
        statusEl.textContent = `已触发保存：${lastFilename}（若移动端未弹出，请长按海报图片保存）`;
      } else {
        statusEl.textContent = "当前浏览器不支持直接下载，请长按上方海报图片保存到相册。";
      }
    });
  });

  copyReceiptBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    if (lastReceipt.length === 0) return;
    options.onClickSound?.();
    const fallbackCopy = (): boolean => {
      try {
        const ta = document.createElement("textarea");
        ta.value = lastReceipt;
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
    const writePromise =
      typeof navigator !== "undefined" &&
      navigator.clipboard !== undefined &&
      typeof navigator.clipboard.writeText === "function"
        ? navigator.clipboard.writeText(lastReceipt).then(
            () => true,
            () => fallbackCopy(),
          )
        : Promise.resolve(fallbackCopy());
    void writePromise.then((copied) => {
      copyReceiptBtn.textContent = copied ? "已复制回执 ✓" : "复制受限";
      statusEl.textContent = copied
        ? "已复制单行匿名试玩回执（含时长与前后测分差），可直接粘贴发送。"
        : "当前浏览器限制剪贴板写入。";
    });
  });

  closeBtn.addEventListener("click", (event) => {
    event.stopPropagation();
    close();
  });

  backdrop.addEventListener("click", (event) => {
    if (event.target === backdrop) {
      event.stopPropagation();
      close();
    }
  });

  const onKeyDown = (event: KeyboardEvent): void => {
    if (!openState) return;
    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      close();
    }
  };
  window.addEventListener("keydown", onKeyDown);

  return {
    el: backdrop,
    open,
    close,
    isOpen: () => openState,
    destroy: () => {
      openSeq += 1;
      focusTrap.destroy();
      revokePreviewUrl();
      window.removeEventListener("keydown", onKeyDown);
      backdrop.remove();
    },
  };
}
