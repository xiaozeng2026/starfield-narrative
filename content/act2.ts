import type { NarrativeLine } from "./schema";

/**
 * 第二幕「引力井」台词，7 个 id（含 b2-05b），按 id 顺序排列。
 * depth 3 的物理量来源：
 *   1e8 太阳质量、1.974 AU、180 度、6 千米每秒 —— 数值总表 §3.1、§3.5
 *   本地 8 个月、四档 1.2 / 1.5 / 2.5 / 10、省燃料 2.4 / 1.6 / 0.9 / 0.2 —— 数值总表 §3.2、§四
 * {fleetMonths} 不许在此写死：调用方用 elapsedMonthsFar(OBSERVATION_LOCAL_MONTHS, k) 现算。
 * 例外：候选行星 3 颗是叙事计数，不在物理总表内。
 */
export const ACT2_LINES: readonly NarrativeLine[] = [
  {
    id: "b2-01-arrival",
    speaker: "ai",
    depth: 1,
    text: "前面是一个黑色的圆，比整片星图还大，边缘有一圈很细的亮线，亮线在慢慢转。",
  },
  {
    id: "b2-01-arrival",
    speaker: "ai",
    depth: 2,
    text: "视界边缘有一圈光子环，很细。",
  },
  {
    id: "b2-01-arrival",
    speaker: "ai",
    depth: 3,
    text: "质量 1 亿倍太阳质量，视界半径 1.974 AU。",
  },

  {
    id: "b2-02-slingshot",
    speaker: "ai",
    depth: 1,
    text: "直着冲会被行星拽偏，得从它边上绕。行星在动，航线要提前算好。仪表上那条弧线就是绕行路线，跟着走。行星的阴影扫过仪表台。仪表台上落着灰。",
  },
  {
    id: "b2-02-slingshot",
    speaker: "ai",
    depth: 2,
    text: "行星的公转把航线推弯了。绕行能借到一点速度。",
  },
  {
    id: "b2-02-slingshot",
    speaker: "ai",
    depth: 3,
    text: "掠过速度 6 千米每秒，偏转角 180 度。",
  },

  {
    id: "b2-03-observation",
    speaker: "ai",
    depth: 1,
    text: "任务要求在这里停一阵。仪器要贴着井边收信号，收满一轮才准走。信号里会夹着噪声，别把噪声当成话。观测舱的灯会调暗，别去碰。舱里只剩表盘的一点绿光。",
  },
  {
    id: "b2-03-observation",
    speaker: "ai",
    depth: 2,
    text: "本地要停上好几个月。信号要收满一轮。",
  },
  {
    id: "b2-03-observation",
    speaker: "ai",
    depth: 3,
    text: "本地 8 个月。当前档位 {rOverRs}，远处钟面 {fleetMonths} 个月。",
    params: ["rOverRs", "fleetMonths"],
  },

  {
    id: "b2-04-dive-choice",
    speaker: "ai",
    depth: 1,
    text: "高度分成几档，每一档的代价都写在仪表上。油、钟、脑子，三栏一起变。你看完再定。扶手上有几道刻度，手摸得到。手指碰到刻度会震一下。刻度上有干掉的油。",
  },
  {
    id: "b2-04-dive-choice",
    speaker: "ai",
    depth: 2,
    text: "高度分几档可选。每档的燃料与时间代价不同。",
  },
  {
    id: "b2-04-dive-choice",
    speaker: "ai",
    depth: 3,
    text: "档位 1.2 / 1.5 / 2.5 / 10。省燃料 2.4 / 1.6 / 0.9 / 0.2 千米每秒。",
  },

  {
    id: "b2-05-settlement",
    speaker: "ai",
    depth: 1,
    text: "通讯缓存多了一串未读标记。日志序号跳到你看不懂的位置。通讯灯一直闪，没人去按。",
  },
  {
    id: "b2-05-settlement",
    speaker: "ai",
    depth: 2,
    text: "未读标记积了满满一屏。最早的时间戳在你入睡之后。",
  },
  {
    id: "b2-05-settlement",
    speaker: "ai",
    depth: 3,
    text: "未读 {unreadCount} 条。时间戳跨度 {fleetMonths} 个月。",
    params: ["unreadCount", "fleetMonths"],
  },

  {
    id: "b2-05b-silence",
    speaker: "self",
    depth: 1,
    text: "我没回那条广播。",
  },

  {
    id: "b2-06-transition",
    speaker: "ai",
    depth: 1,
    text: "把这边的数据存进档案，下一步是挑一颗行星。候选的档案都在架上，按距离排开。里面有光谱，也有轨道。",
  },
  {
    id: "b2-06-transition",
    speaker: "ai",
    depth: 2,
    text: "数据归档。下一站去看候选行星的数据。",
  },
  {
    id: "b2-06-transition",
    speaker: "ai",
    depth: 3,
    text: "数据归档完成。候选行星 3 颗。",
  },
];
