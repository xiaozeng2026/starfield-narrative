import type { NarrativeLine } from "./schema";

/**
 * 第三幕「抉择」台词，4 个 id，按 id 顺序排列。
 * 广播编号从第一幕的 C-07 递增到 C-08；期限到点用 0（数值总表 §四 时间下限）。
 * depth 3 的「3 份 / 3 条 / 三栏」是谜题 4 的档案与依据计数，不在物理总表内。
 */
export const ACT3_LINES: readonly NarrativeLine[] = [
  {
    id: "c3-01-candidates",
    speaker: "ai",
    depth: 1,
    text: "档案摊在桌上，纸角压着镇尺。三份，看着都像。名字不一样，图也不一样。最后一页都空着。纸边被镇尺压出印子。",
  },
  {
    id: "c3-01-candidates",
    speaker: "ai",
    depth: 2,
    text: "几份档案，谱型各不相同。最后一页都空着。",
  },
  {
    id: "c3-01-candidates",
    speaker: "ai",
    depth: 3,
    text: "档案 3 份。依据栏每份 3 行。",
  },

  {
    id: "c3-02-reading",
    speaker: "ai",
    depth: 1,
    text: "数据都在这儿。半径、轨道、大气，各一栏。你自己看。屏幕右下角有空着的格子，等你打勾。每栏下面留着一行空。勾完之前，我不动手。",
  },
  {
    id: "c3-02-reading",
    speaker: "ai",
    depth: 2,
    text: "半径、轨道、大气，几栏都有数。最后一栏有信号重合。",
  },
  {
    id: "c3-02-reading",
    speaker: "ai",
    depth: 3,
    text: "三栏读数齐全。依据最多勾 3 条。",
  },

  {
    id: "c3-03-broadcast",
    speaker: "broadcast",
    depth: 1,
    text: "通告又来了。期限到了。这次不用回话。广播念完就停，没有重复。屏幕上的字留着，不闪。本件抄送船队，留档。",
  },
  {
    id: "c3-03-broadcast",
    speaker: "broadcast",
    depth: 2,
    text: "通告编号 C-08。期限已到。此件为通知，不需回话。",
  },
  {
    id: "c3-03-broadcast",
    speaker: "broadcast",
    depth: 3,
    text: "编号 C-08。期限 0。接收记录已归档。",
  },

  {
    id: "c3-04-choice",
    speaker: "ai",
    depth: 1,
    text: "发射机在你右手边。按钮亮着。发，或者不发。舱里很静，只有电流声。舱顶的灯调暗了一格。手指放上去，机器会等。",
  },
  {
    id: "c3-04-choice",
    speaker: "ai",
    depth: 2,
    text: "发射机就绪。发送键与取消键都亮着。",
  },
  {
    id: "c3-04-choice",
    speaker: "ai",
    depth: 3,
    text: "两条指令：发送、取消。按键有效，直到你选一个。",
  },
];
