import type { NarrativeLine } from "../../content/schema";

export type NarrativeDepth = 1 | 2 | 3;

export type PlayerChange = {
  line: NarrativeLine;
  index: number;
  total: number;
  atEnd: boolean;
};

type LineGroup = {
  id: string;
  lines: Partial<Record<NarrativeDepth, NarrativeLine>>;
};

export type Player = {
  next: () => void;
  setNodeId: (nodeId: string) => void;
  setDepth: (depth: NarrativeDepth) => void;
  getDepth: () => NarrativeDepth;
  getIndex: () => number;
  onChange: (listener: (change: PlayerChange) => void) => void;
  /** 重发当前句：供状态回滚后重绘，不改变 index 与 depth。 */
  refresh: () => void;
};

function groupById(lines: readonly NarrativeLine[]): LineGroup[] {
  const groups: LineGroup[] = [];
  for (const line of lines) {
    const last = groups[groups.length - 1];
    if (last !== undefined && last.id === line.id) {
      last.lines[line.depth] = line;
      continue;
    }
    const group: LineGroup = { id: line.id, lines: {} };
    group.lines[line.depth] = line;
    groups.push(group);
  }
  return groups;
}

/** 取当前深度；缺该深度时向浅层回退，全部缺失则抛错。 */
function pickLine(group: LineGroup, depth: NarrativeDepth): NarrativeLine {
  for (let candidate = depth; candidate >= 1; candidate -= 1) {
    const line = group.lines[candidate as NarrativeDepth];
    if (line !== undefined) return line;
  }
  for (let candidate = 3; candidate >= 1; candidate -= 1) {
    const line = group.lines[candidate as NarrativeDepth];
    if (line !== undefined) return line;
  }
  throw new RangeError(`narrative id ${group.id} has no line`);
}

/** 按 id 顺序播放；到末尾停住，不回绕。 */
export function createPlayer(
  lines: readonly NarrativeLine[],
  initialDepth: NarrativeDepth = 1,
): Player {
  const groups = groupById(lines);
  if (groups.length === 0) throw new RangeError("player needs at least one line");

  let index = 0;
  let depth = initialDepth;
  const listeners = new Set<(change: PlayerChange) => void>();

  function emit(): void {
    const group = groups[index];
    if (group === undefined) throw new RangeError(`missing narrative group at ${index}`);
    const change: PlayerChange = {
      line: pickLine(group, depth),
      index,
      total: groups.length,
      atEnd: index === groups.length - 1,
    };
    for (const listener of listeners) listener(change);
  }

  return {
    next(): void {
      if (index >= groups.length - 1) return;
      index += 1;
      emit();
    },
    setNodeId(nodeId: string): void {
      const targetIndex = groups.findIndex((group) => group.id === nodeId);
      if (targetIndex < 0) {
        throw new RangeError(`unknown narrative nodeId: ${nodeId}`);
      }
      if (targetIndex === index) return;
      index = targetIndex;
      emit();
    },
    setDepth(nextDepth: NarrativeDepth): void {
      if (nextDepth === depth) return;
      depth = nextDepth;
      emit();
    },
    getDepth(): NarrativeDepth {
      return depth;
    },
    getIndex(): number {
      return index;
    },
    onChange(listener: (change: PlayerChange) => void): void {
      listeners.add(listener);
      emit();
    },
    refresh(): void {
      emit();
    },
  };
}
