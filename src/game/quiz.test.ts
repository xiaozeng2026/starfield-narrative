import { describe, expect, it } from "vitest";
import {
  computeLearningGain,
  createEmptyQuizRecord,
  createQuizAttempt,
  evaluateQuiz,
  parseQuizRecord,
  QUIZ_QUESTIONS,
  withQuizAttempt,
} from "./quiz";

describe("quiz 航前航后科普测验纯逻辑", () => {
  it("题库覆盖 FC-01 ~ FC-04 四份事实卡且每题有合法唯一答案", () => {
    expect(QUIZ_QUESTIONS).toHaveLength(4);
    expect(QUIZ_QUESTIONS.map((q) => q.factCard)).toEqual([
      "FC-01",
      "FC-02",
      "FC-03",
      "FC-04",
    ]);
    for (const q of QUIZ_QUESTIONS) {
      expect(q.options).toHaveLength(4);
      expect(q.correctIndex).toBeGreaterThanOrEqual(0);
      expect(q.correctIndex).toBeLessThanOrEqual(3);
      expect(q.claimRef.length).toBeGreaterThan(0);
    }
  });

  it("evaluateQuiz 正确计算全对、部分正确与全错", () => {
    const allRight = QUIZ_QUESTIONS.map((q) => q.correctIndex);
    const full = evaluateQuiz(allRight);
    expect(full.score).toBe(4);
    expect(full.total).toBe(4);
    expect(full.accuracy).toBe(1);
    expect(full.missedIds).toEqual([]);

    const partial = evaluateQuiz([allRight[0]!, 3, 0, allRight[3]!]);
    expect(partial.score).toBe(2);
    expect(partial.accuracy).toBe(0.5);
    expect(partial.correctIds).toEqual(["q1-wien", "q4-transit"]);
    expect(partial.missedIds).toEqual(["q2-slingshot", "q3-blackhole"]);
  });

  it("computeLearningGain 在双测、单测与未测下均如实汇报，不伪造增益", () => {
    const empty = computeLearningGain(createEmptyQuizRecord());
    expect(empty.preScore).toBeNull();
    expect(empty.postScore).toBeNull();
    expect(empty.deltaScore).toBeNull();

    const pre = createQuizAttempt([0, 0, 0, 0], "2026-12-05T00:00:00Z"); // 仅 Q1 对 -> 1/4
    const onlyPre = computeLearningGain(withQuizAttempt(createEmptyQuizRecord(), "pre", pre));
    expect(onlyPre.preScore).toBe(1);
    expect(onlyPre.postScore).toBeNull();
    expect(onlyPre.deltaScore).toBeNull();

    const post = createQuizAttempt([0, 1, 2, 1], "2026-12-05T00:12:00Z"); // 全对 -> 4/4
    const both = computeLearningGain(
      withQuizAttempt(withQuizAttempt(createEmptyQuizRecord(), "pre", pre), "post", post),
    );
    expect(both.preScore).toBe(1);
    expect(both.postScore).toBe(4);
    expect(both.deltaScore).toBe(3);
    expect(both.improvedIds).toEqual(["q2-slingshot", "q3-blackhole", "q4-transit"]);
    expect(both.headline).toContain("1/4");
    expect(both.headline).toContain("4/4");
    expect(both.headline).toContain("+3");
  });

  it("parseQuizRecord 拒绝损坏 JSON、越界选项、篡改分数与原型污染", () => {
    expect(parseQuizRecord(null)).toEqual(createEmptyQuizRecord());
    expect(parseQuizRecord("{bad json")).toEqual(createEmptyQuizRecord());
    expect(
      parseQuizRecord('{"version":1,"__proto__":{"polluted":true},"pre":null,"post":null}'),
    ).toEqual(createEmptyQuizRecord());

    // 篡改 score 字段时必须按 answers 重新复算
    const tampered = JSON.stringify({
      version: 1,
      pre: { answers: [3, 3, 3, 3], score: 4, total: 4, completedAt: "2026-12-05" },
      post: { answers: [0, 1, 2, 1], score: 0, total: 4, completedAt: "2026-12-05" },
    });
    const parsed = parseQuizRecord(tampered);
    expect(parsed.pre?.score).toBe(0);
    expect(parsed.post?.score).toBe(4);

    // 越界答案索引应丢弃该条记录
    const invalidChoice = JSON.stringify({
      version: 1,
      pre: { answers: [0, 99, 2, 1], score: 3, total: 4, completedAt: "2026-12-05" },
      post: null,
    });
    expect(parseQuizRecord(invalidChoice).pre).toBeNull();
  });
});
