import type { NarrativeLine } from "./schema";

/**
 * 第一幕「醒船」台词，6 个 id，按 id 顺序排列。
 * depth 3 的数字来源：
 *   2.0、5.0、100、1.2 / 1.5 / 2.5 / 10 —— 数值总表 §四
 *   502 nm、5772 K —— 数值总表 §3.3、§一
 * 例外：depth 1 / 3 的「三千人（3000）」是叙事必需的计数，按本轮要求保留。
 */
export const ACT1_LINES: readonly NarrativeLine[] = [
  {
    id: "a1-01-wake",
    speaker: "ai",
    depth: 1,
    text: "船上有三千人，全在休眠。只有你醒着。船还在漂，外面很黑，只有一颗星亮着。你睡了很久。休眠舱的灯还亮着。他们不会知道这段路发生了什么。舷窗上结着一层薄霜，你伸手也擦不掉。",
  },
  {
    id: "a1-01-wake",
    speaker: "ai",
    depth: 2,
    text: "生理读数偏低，但还没到危险线。船体完好，推进系统在线。",
  },
  {
    id: "a1-01-wake",
    speaker: "ai",
    depth: 3,
    text: "编号 A-01。船队 2.0 年后到。休眠 3000 人。燃料 5.0 千米每秒。",
  },

  {
    id: "a1-02-why-you",
    speaker: "ai",
    depth: 1,
    text: "船队快到了，得有人先下去探路。探路的人要能回来。他们选了你。你是被叫醒的那个。名单在出航前就定好了。",
  },
  {
    id: "a1-02-why-you",
    speaker: "ai",
    depth: 2,
    text: "船队两年后到。得有人先下去探路。你是被叫醒的那个。",
  },
  {
    id: "a1-02-why-you",
    speaker: "ai",
    depth: 3,
    text: "船队 2.0 年后到。先下去的人，只有你。",
  },

  {
    id: "a1-03-alarm",
    speaker: "broadcast",
    depth: 1,
    text: "这里是续存局。通告已发出。请在期限内按格式回话。逾期不答，按废弃船只处理。回话内容会被记录。记录会一直留着。回话之前，别关发射机。",
  },
  {
    id: "a1-03-alarm",
    speaker: "broadcast",
    depth: 2,
    text: "通告编号 C-07。回话格式：船号、坐标、应答。期限两年。",
  },
  {
    id: "a1-03-alarm",
    speaker: "broadcast",
    depth: 3,
    text: "编号 C-07。期限 2.0 年。逾期未应答，判定「迟到」。",
  },

  {
    id: "a1-04-resources",
    speaker: "ai",
    depth: 1,
    text: "推进余量那格指针，已经压到下半区，再点一次火就要见底。船队不会等你，到了就走，连尾灯都不会留。撑久了，仪表上的字会开始重影，读数也会慢半拍，你得自己认。",
  },
  {
    id: "a1-04-resources",
    speaker: "ai",
    depth: 2,
    text: "推进剂按速度预算记账，不按升。这是倒计时，不是计时。表盘上的数字每天少一点。认知会随机动下降，阈值以下读数不再可靠。",
  },
  {
    id: "a1-04-resources",
    speaker: "ai",
    depth: 3,
    text: "燃料 5.0 千米每秒。倒计时 2.0 年。认知 100。",
  },

  {
    id: "a1-05-why-here",
    speaker: "self",
    depth: 1,
    text: "这是哪儿。……星图对不上，先别推杆，等仪表的数字停稳。",
  },
  {
    id: "a1-05-why-here",
    speaker: "self",
    depth: 2,
    text: "三条光谱曲线，峰值位置各不相同。挑出最像太阳的那条。",
  },
  {
    id: "a1-05-why-here",
    speaker: "self",
    depth: 3,
    text: "太阳峰值 502 纳米，对应 5772 开尔文。",
  },

  {
    id: "a1-06-transition",
    speaker: "ai",
    depth: 1,
    text: "先确认位置，再穿过引力井，井口很窄。",
  },
  {
    id: "a1-06-transition",
    speaker: "ai",
    depth: 2,
    text: "等你确认位置，前方就是引力井。越靠近，钟走得越慢。",
  },
  {
    id: "a1-06-transition",
    speaker: "ai",
    depth: 3,
    text: "等你确认位置，再选四档：1.2 / 1.5 / 2.5 / 10 倍史瓦西半径。",
  },
];
