/**
 * 航前 / 航后科普认知对照题库与纯函数评估逻辑（零 DOM、零 Three.js）。
 *
 * 题目、解析与科学分级严格对应 docs/physics/PHYSICS-CLAIMS.md（S-01 / S-04 / S-06 / S-07 / S-08 / A-07 / A-08）
 * 及事实卡 FC-01 ~ FC-04，绝不把艺术处理值包装成物理结论。
 */

export type QuizPhase = "pre" | "post";
export type QuizClaimTier = "严格成立" | "严格成立 + 近似成立";

export interface QuizQuestion {
  readonly id: string;
  readonly factCard: "FC-01" | "FC-02" | "FC-03" | "FC-04";
  readonly claimRef: string;
  readonly claimTier: QuizClaimTier;
  readonly topic: string;
  readonly prompt: string;
  readonly options: readonly [string, string, string, string];
  readonly correctIndex: 0 | 1 | 2 | 3;
  readonly explanation: string;
}

export interface QuizAttempt {
  readonly answers: readonly number[];
  readonly score: number;
  readonly total: number;
  readonly completedAt: string;
}

export interface QuizRecord {
  readonly version: 1;
  readonly pre: QuizAttempt | null;
  readonly post: QuizAttempt | null;
}

export interface QuizEvaluation {
  readonly score: number;
  readonly total: number;
  readonly accuracy: number;
  readonly correctIds: readonly string[];
  readonly missedIds: readonly string[];
}

export interface LearningGainSummary {
  readonly preScore: number | null;
  readonly postScore: number | null;
  readonly total: number;
  readonly deltaScore: number | null;
  readonly improvedIds: readonly string[];
  readonly headline: string;
}

export const QUIZ_STORAGE_KEY = "sfs:quiz:v1";

export const QUIZ_QUESTIONS: readonly QuizQuestion[] = [
  {
    id: "q1-wien",
    factCard: "FC-01",
    claimRef: "S-01",
    claimTier: "严格成立",
    topic: "维恩位移与恒星光谱",
    prompt: "依据维恩位移定律，当恒星表面有效温度升高时，其热辐射连续谱的峰值波长 λ_max 会如何变化？",
    options: [
      "向更短的波段（蓝紫方向）移动",
      "向更长的波段（红红外方向）移动",
      "固定在约 502 nm 不变，仅总亮度升高",
      "与表面温度无关，仅取决于恒星质量",
    ],
    correctIndex: 0,
    explanation:
      "严格成立（S-01）：λ_max = b / T。温度越高峰值波长越短，例如太阳 5772 K 对应 502 nm，3000 K 红矮星对应 966 nm。",
  },
  {
    id: "q2-slingshot",
    factCard: "FC-02",
    claimRef: "S-04",
    claimTier: "严格成立",
    topic: "引力弹弓与动量交换",
    prompt: "飞船借公转行星做引力弹弓加速时，在「行星参考系」下的速率变化与日心系额外动能来源分别是？",
    options: [
      "行星系速率翻倍，动能来自行星引力势能凭空释放",
      "行星系速率不变（仅偏转方向），日心系增速来自与公转行星的动量交换",
      "行星系速率减半，但飞船借辐射压获得加速",
      "必须逆着行星公转方向正面迎击，才能获得最大日心增速",
    ],
    correctIndex: 1,
    explanation:
      "严格成立（S-04）：二体冲量近似下，行星参考系中飞船速率不变、仅发生偏转 δ；切回日心系后由行星公转叠加出 Δv = 2 v_∞ sin(δ/2)。",
  },
  {
    id: "q3-blackhole",
    factCard: "FC-03",
    claimRef: "S-06 / S-07",
    claimTier: "严格成立",
    topic: "史瓦西时间膨胀与潮汐力",
    prompt: "在相同的无量纲距离 r = 1.2 r_s 悬停观测，为何必须选超大质量黑洞（10⁸ M☉）而非恒星质量黑洞（10 M☉）？",
    options: [
      "质量越大的黑洞，在同等 r/r_s 处的时间膨胀倍数越大",
      "恒星质量黑洞不存在史瓦西半径与光子球",
      "时间膨胀只取决于 r/r_s，但视界附近潮汐加速度反比于 M²，恒星质量黑洞会瞬间撕碎飞船",
      "超大质量黑洞视界附近完全没有引力红移与时间膨胀",
    ],
    correctIndex: 2,
    explanation:
      "严格成立（S-06 / S-07）：静止观者时间膨胀仅由 r/r_s 决定；但潮汐加速度 a ≈ 2GML/r³ ∝ 1/M²，10 M☉ 在 1.2 r_s 处潮汐高达 1.19×10⁸ m/s²，而 10⁸ M☉ 仅 1.19×10⁻⁶ m/s²。",
  },
  {
    id: "q4-transit",
    factCard: "FC-04",
    claimRef: "S-08 / A-07 / A-08",
    claimTier: "严格成立 + 近似成立",
    topic: "凌星法与大气热力学不平衡",
    prompt: "凌星光变出现 1% 亮度下降，且透射光谱同时检出 O₂ 与 CH₄，这两项证据可直接得出什么？",
    options: [
      "直接算出行星质量为木星的 1%，且可 100% 确认存在生命",
      "直接推出半径比 R_p / R_* = 0.1；O₂ 与 CH₄ 共存为热力学不平衡候选信号，但不能直接给出行星质量",
      "1% 深度代表行星半径是恒星的 1%，且只要检出 O₂ 就必然宜居",
      "凌星深度只与大气成分有关，与行星半径大小无关",
    ],
    correctIndex: 1,
    explanation:
      "严格成立（S-08）：δ = (R_p/R_*)²，1% 对应半径比 0.1，不直接给质量（A-07）；O₂ 与 CH₄ 共存属于热力学不平衡生命候选判据（近似成立，A-08），单看一种气体不足以下结论。",
  },
];

const POLLUTION_KEYS: readonly string[] = ["__proto__", "constructor", "prototype"];

function hasOwn(record: Record<string, unknown>, key: string): boolean {
  return Object.prototype.hasOwnProperty.call(record, key);
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return false;
  const proto: unknown = Object.getPrototypeOf(value);
  return proto === Object.prototype || proto === null;
}

function hasPollutionKey(record: Record<string, unknown>): boolean {
  return POLLUTION_KEYS.some((key) => hasOwn(record, key));
}

/** 评估一组作答（按 QUIZ_QUESTIONS 顺序，每项为 0–3）。 */
export function evaluateQuiz(answers: readonly number[]): QuizEvaluation {
  const total = QUIZ_QUESTIONS.length;
  const correctIds: string[] = [];
  const missedIds: string[] = [];

  for (let i = 0; i < total; i += 1) {
    const question = QUIZ_QUESTIONS[i];
    if (question === undefined) continue;
    const choice = answers[i];
    if (choice === question.correctIndex) {
      correctIds.push(question.id);
    } else {
      missedIds.push(question.id);
    }
  }

  const score = correctIds.length;
  return {
    score,
    total,
    accuracy: total > 0 ? score / total : 0,
    correctIds,
    missedIds,
  };
}

/** 生成一条合法的测验记录。 */
export function createQuizAttempt(
  answers: readonly number[],
  completedAt = new Date().toISOString(),
): QuizAttempt {
  const normalized = QUIZ_QUESTIONS.map((_, index) => {
    const value = answers[index];
    if (typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 3) {
      return value;
    }
    return -1;
  });
  const evalResult = evaluateQuiz(normalized);
  return {
    answers: normalized,
    score: evalResult.score,
    total: evalResult.total,
    completedAt,
  };
}

/** 计算航前 / 航后认知增益对照摘要，绝不伪造未测项。 */
export function computeLearningGain(record: QuizRecord): LearningGainSummary {
  const total = QUIZ_QUESTIONS.length;
  const preScore = record.pre?.score ?? null;
  const postScore = record.post?.score ?? null;

  if (preScore !== null && postScore !== null && record.pre !== null && record.post !== null) {
    const deltaScore = postScore - preScore;
    const improvedIds: string[] = [];
    for (let i = 0; i < total; i += 1) {
      const q = QUIZ_QUESTIONS[i];
      if (q === undefined) continue;
      if (record.pre.answers[i] !== q.correctIndex && record.post.answers[i] === q.correctIndex) {
        improvedIds.push(q.id);
      }
    }
    const sign = deltaScore > 0 ? `+${deltaScore}` : `${deltaScore}`;
    const headline =
      deltaScore > 0
        ? `航前 ${preScore}/${total} → 航后 ${postScore}/${total}（提升 ${sign} 题）`
        : deltaScore === 0 && postScore === total
          ? `航前 ${preScore}/${total} → 航后 ${postScore}/${total}（全对保持）`
          : `航前 ${preScore}/${total} → 航后 ${postScore}/${total}（变化 ${sign} 题）`;
    return { preScore, postScore, total, deltaScore, improvedIds, headline };
  }

  if (postScore !== null) {
    return {
      preScore: null,
      postScore,
      total,
      deltaScore: null,
      improvedIds: [],
      headline: `航后复测 ${postScore}/${total}（未进行航前摸底）`,
    };
  }

  if (preScore !== null) {
    return {
      preScore,
      postScore: null,
      total,
      deltaScore: null,
      improvedIds: [],
      headline: `航前摸底 ${preScore}/${total}（通关后可进行航后复测）`,
    };
  }

  return {
    preScore: null,
    postScore: null,
    total,
    deltaScore: null,
    improvedIds: [],
    headline: "尚未完成航前或航后科普测验",
  };
}

export function createEmptyQuizRecord(): QuizRecord {
  return { version: 1, pre: null, post: null };
}

function validateAttempt(value: unknown): QuizAttempt | null {
  if (value === null) return null;
  if (!isPlainRecord(value) || hasPollutionKey(value)) return null;
  if (!Array.isArray(value.answers) || value.answers.length !== QUIZ_QUESTIONS.length) {
    return null;
  }
  const answers: number[] = [];
  for (const item of value.answers) {
    if (typeof item !== "number" || !Number.isInteger(item) || item < 0 || item > 3) {
      return null;
    }
    answers.push(item);
  }
  const completedAt =
    typeof value.completedAt === "string" && value.completedAt.length <= 64
      ? value.completedAt
      : "";
  const evalResult = evaluateQuiz(answers);
  return {
    answers,
    score: evalResult.score,
    total: evalResult.total,
    completedAt,
  };
}

/** 严格解析测验本地记录，防止篡改、原型污染与异常 JSON。 */
export function parseQuizRecord(raw: string | null): QuizRecord {
  if (raw === null || raw.trim() === "") return createEmptyQuizRecord();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isPlainRecord(parsed) || hasPollutionKey(parsed)) {
      return createEmptyQuizRecord();
    }
    if (parsed.version !== 1) return createEmptyQuizRecord();
    return {
      version: 1,
      pre: hasOwn(parsed, "pre") ? validateAttempt(parsed.pre) : null,
      post: hasOwn(parsed, "post") ? validateAttempt(parsed.post) : null,
    };
  } catch {
    return createEmptyQuizRecord();
  }
}

export function withQuizAttempt(
  record: QuizRecord,
  phase: QuizPhase,
  attempt: QuizAttempt,
): QuizRecord {
  return phase === "pre"
    ? { ...record, pre: attempt }
    : { ...record, post: attempt };
}
