import type { RunState, StoryNodeId } from "./run/types";

/**
 * 纯内存幕级黑匣子。
 *
 * 只保存 RunState 的引用：RunState 由 applyRunAction 以不可变方式产出，
 * 因此快照天然不可被后续动作改写。它绝不写入 sfs:v2、也不改 RUN_CONTENT_VERSION，
 * 页面刷新或重开时随内存一起消失。
 */
export type ActCheckpoint = {
  readonly actLabel: string;
  readonly run: RunState;
};

/** 幕级回退点：第一幕谜题 1 入口与第二幕抵达黑洞，顺序即推进顺序。 */
export const ACT_CHECKPOINT_NODES: readonly {
  readonly nodeId: StoryNodeId;
  readonly actLabel: string;
}[] = [
  { nodeId: "a1-05-why-here", actLabel: "第一幕" },
  { nodeId: "b2-01-arrival", actLabel: "第二幕" },
];

function checkpointIndexFor(nodeId: StoryNodeId): number {
  return ACT_CHECKPOINT_NODES.findIndex((entry) => entry.nodeId === nodeId);
}

/**
 * 进入节点时更新黑匣子。
 *
 * - 命中回退点：第一次记录；若已有更靠后的幕，则不回退（避免重玩旧节点把进度拉回去）。
 * - 未命中：原样返回传入的 prev，调用方可用引用相等判断「无需重写」。
 */
export function recordActCheckpoint(
  prev: ActCheckpoint | null,
  run: RunState,
): ActCheckpoint | null {
  const index = checkpointIndexFor(run.nodeId);
  if (index < 0) return prev;
  if (prev !== null) {
    const prevIndex = ACT_CHECKPOINT_NODES.findIndex((entry) => entry.actLabel === prev.actLabel);
    if (prevIndex > index) return prev;
  }
  const entry = ACT_CHECKPOINT_NODES[index];
  if (entry === undefined) return prev;
  if (prev !== null && prev.actLabel === entry.actLabel && prev.run === run) return prev;
  return { actLabel: entry.actLabel, run };
}

/** 只有存在快照时才允许显示「黑匣子回退 · 重算本幕」。 */
export function canRollbackTo(checkpoint: ActCheckpoint | null): checkpoint is ActCheckpoint {
  return checkpoint !== null;
}
