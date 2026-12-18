import { describe, expect, it } from "vitest";
import {
  ACT_CHECKPOINT_NODES,
  canRollbackTo,
  recordActCheckpoint,
  type ActCheckpoint,
} from "./actCheckpoint";
import { createInitialRunState, type RunState, type StoryNodeId } from "./run";

function stateAt(nodeId: StoryNodeId): RunState {
  return { ...createInitialRunState(), nodeId };
}

describe("纯内存幕级黑匣子", () => {
  it("回退点只有第一幕谜题 1 入口与第二幕抵达黑洞", () => {
    expect(ACT_CHECKPOINT_NODES.map((entry) => entry.nodeId)).toEqual([
      "a1-05-why-here",
      "b2-01-arrival",
    ]);
    expect(ACT_CHECKPOINT_NODES.map((entry) => entry.actLabel)).toEqual(["第一幕", "第二幕"]);
  });

  it("首次进入 a1-05 记录第一幕，且快照与传入的 RunState 是同一引用", () => {
    const run = stateAt("a1-05-why-here");
    const checkpoint = recordActCheckpoint(null, run);
    expect(checkpoint).not.toBeNull();
    expect(checkpoint?.actLabel).toBe("第一幕");
    expect(checkpoint?.run).toBe(run);
  });

  it("抵达 b2-01 时更新为第二幕", () => {
    const first = recordActCheckpoint(null, stateAt("a1-05-why-here"));
    const second = recordActCheckpoint(first, stateAt("b2-01-arrival"));
    expect(second?.actLabel).toBe("第二幕");
  });

  it("已在第二幕时重玩 a1-05 不会把黑匣子拉回第一幕", () => {
    const second = recordActCheckpoint(null, stateAt("b2-01-arrival"));
    const again = recordActCheckpoint(second, stateAt("a1-05-why-here"));
    expect(again).toBe(second);
    expect(again?.actLabel).toBe("第二幕");
  });

  it("进入非回退节点时原样返回，调用方可用引用相等跳过写操作", () => {
    const checkpoint = recordActCheckpoint(null, stateAt("a1-05-why-here"));
    const unchanged = recordActCheckpoint(checkpoint, stateAt("b2-03-observation"));
    expect(unchanged).toBe(checkpoint);
    expect(recordActCheckpoint(null, stateAt("c3-04-choice"))).toBeNull();
  });

  it("快照不改写原状态：只持有引用，RunState 前后完全一致", () => {
    const run = stateAt("b2-01-arrival");
    const before = JSON.stringify(run);
    const checkpoint = recordActCheckpoint(null, run);
    expect(JSON.stringify(run)).toBe(before);
    expect(checkpoint?.run.game.fuelKms).toBe(run.game.fuelKms);
  });

  it("快照不是存档对象：只有 actLabel 与 run，绝不带 schemaVersion / contentVersion", () => {
    const checkpoint = recordActCheckpoint(null, stateAt("b2-01-arrival")) as ActCheckpoint;
    expect(Object.keys(checkpoint).sort()).toEqual(["actLabel", "run"]);
    expect(checkpoint).not.toHaveProperty("schemaVersion");
    expect(checkpoint).not.toHaveProperty("contentVersion");
  });

  it("canRollbackTo 只对非空快照放行", () => {
    expect(canRollbackTo(null)).toBe(false);
    expect(canRollbackTo(recordActCheckpoint(null, stateAt("b2-01-arrival")))).toBe(true);
  });
});
