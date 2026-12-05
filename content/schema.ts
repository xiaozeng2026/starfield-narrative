/** 叙事行。三层深度共用一个 id：depth 1 只讲人和事，depth 2 允许一个量级词，depth 3 可给数字。 */
export type NarrativeLine = {
  id: string;
  speaker: "ai" | "broadcast" | "log" | "self";
  depth: 1 | 2 | 3;
  text: string;
  /** text 中出现的占位名，供 fillTemplate 调用方核对。 */
  params?: string[];
};
