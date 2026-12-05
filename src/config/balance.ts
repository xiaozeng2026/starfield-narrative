/**
 * 游戏平衡数值（全部 [v0]，可调）。
 * 来源：数值总表 §四「游戏平衡数值」；总表未列的项，注释标 SPEC 出处。
 */

// 数值总表 §3.2（先得月，再除 12）
/** 一年 12 个月，单位换算用，不参与物理计算 */
export const MONTHS_PER_YEAR = 12;

// 数值总表 §四
/** 燃料初值，单位 km/s */
export const FUEL_INITIAL_KMS = 5.0;

// 数值总表 §四
/** 第二幕后补给量，单位 km/s */
export const FUEL_RESUPPLY_KMS = 2.0;

// 数值总表 §四
/** 补给后燃料上限，单位 km/s（第三幕才生效） */
export const FUEL_MAX_AFTER_RESUPPLY_KMS = 7.0;

// 数值总表 §四
/** 第二幕（补给前）的燃料上限，单位 km/s；下潜发生在第二幕，故结算用它 */
export const FUEL_CAP_BEFORE_RESUPPLY_KMS = 5.0;

// 数值总表 §四
/** 燃料低于此值判「滞留」（硬失败），单位 km/s */
export const FUEL_FAIL_BELOW_KMS = 0.2;

// 数值总表 §四
/** 时间初值（倒计时），单位 年 */
export const TIME_INITIAL_YEARS = 2.0;

// 数值总表 §四
/** 认知初值，0–100 */
export const COGNITION_INITIAL = 100;

// SPEC §七 结局判定序 2（数值总表 §四 未列此项）
/** 认知低于此值判「失明」 */
export const COGNITION_FAIL_BELOW = 20;

// 数值总表 §四
/** 认知低于此值叠加仪表 ±10% 误差带 */
export const COGNITION_LOW_THRESHOLD = 40;

// 数值总表 §四
/** 认知惩罚：每次机动多耗燃料，单位 km/s */
export const COGNITION_PENALTY_PER_MANEUVER_KMS = 0.2;

// 数值总表 §四
/** 听通讯或旧日志恢复的认知值，每幕限一次 */
export const COGNITION_RECOVER = 12;

// 数值总表 §四 / §3.2
/** 下潜观测的本地固有时，单位 月（时间代价由 elapsedMonthsFar 现算） */
export const OBSERVATION_LOCAL_MONTHS = 8;

/** 下潜档位。只存设计值；时间代价由 elapsedMonthsFar 现算，不写死（数值总表 §四 备注：时间那一列是算出来的） */
export interface DiveTier {
  /** 距离比 r/r_s，无量纲 */
  readonly rOverRs: number;
  /** 省下的燃料，单位 km/s（艺术处理，见 FC-02） */
  readonly fuelSavedKms: number;
  /** 认知变化量 */
  readonly cognitionDelta: number;
}

// 数值总表 §四（四档下潜；时间代价不存于此，必须现算）
/** 下潜四档设计值，按 r/r_s 升序 */
export const DIVE_TIERS: readonly DiveTier[] = [
  { rOverRs: 1.2, fuelSavedKms: 2.4, cognitionDelta: -18 },
  { rOverRs: 1.5, fuelSavedKms: 1.6, cognitionDelta: -10 },
  { rOverRs: 2.5, fuelSavedKms: 0.9, cognitionDelta: -5 },
  { rOverRs: 10, fuelSavedKms: 0.2, cognitionDelta: -2 },
];

// SPEC §七 4b（数值总表 §四 未列此项）
/** 解锁「第三种」所需最低认知 */
export const THIRD_OPTION_MIN_COGNITION = 60;

// SPEC §七 4b（数值总表 §四 未列此项）
/** 解锁「第三种」所需最低燃料，单位 km/s */
export const THIRD_OPTION_MIN_FUEL_KMS = 1.0;

// SPEC §五 谜题 4 / §七 4b
/** 谜题 4 依据满分（3/3 才算全对） */
export const PUZZLE4_EVIDENCE_TOTAL = 3;

// FC-02：行星自西向东公转；从西侧（公转后方）掠过，飞船被行星引力拖带加速；
// 从东侧（前方）掠过只会被拖慢。故正确侧为西侧。
/** 谜题 2 正确侧：西侧（公转后方） */
export const SLING_CORRECT_SIDE = "west" as const;

// FC-02「本作中的处理」：真实收益是几到十几 km/s，为让燃料经济成立压缩到 1.5（艺术处理）
/** 谜题 2 答对省下的燃料，单位 km/s */
export const SLING_FUEL_SAVED_KMS = 1.5;

// SPEC §五 谜题 2 验收：答错绕回去重来，时间 −0.3 年（与倒计时一致）
/** 谜题 2 答错的时间代价，单位 年 */
export const SLING_MISS_TIME_COST_YEARS = 0.3;

// SPEC §五 谜题 1 验收：答错扣燃料，给一次提示后重选
/** 谜题 1 答错选星的燃料代价，单位 km/s */
export const STAR_MISCLASS_FUEL_COST_KMS = 0.3;

// 数值总表 §四 燃料收支表
/** 逃离封锁，单位 km/s */
export const FUEL_ESCAPE_KMS = 2.0;

// 数值总表 §四 燃料收支表
/** 前往引力井，单位 km/s */
export const FUEL_APPROACH_WELL_KMS = 1.8;

// 数值总表 §四 燃料收支表
/** 离开引力井去目标行星，单位 km/s。v0.6 从 4.6 降到 4.0，释放 0.6 给驾驶舱航行与避障；这个值吸收弹弓省的 1.5，使四档下潜产生真实分层 */
export const FUEL_DEPART_WELL_KMS = 4.0;

// 数值总表 §四 驾驶舱航行 [v0]
/** 基础巡航速度，单位 m/s */
export const FLIGHT_CRUISE_SPEED_MPS = 120;

// 数值总表 §四 驾驶舱航行 [v0]
/** 基础巡航每秒耗油，单位 km/s */
export const FLIGHT_CRUISE_FUEL_PER_SEC_KMS = 0.006;

// 数值总表 §四 驾驶舱航行 [v0]
/** 按住加速时的速度，单位 m/s */
export const FLIGHT_BOOST_SPEED_MPS = 200;

// 数值总表 §四 驾驶舱航行 [v0]
/** 按住加速时每秒耗油，单位 km/s */
export const FLIGHT_BOOST_FUEL_PER_SEC_KMS = 0.015;

// 数值总表 §四 驾驶舱航行 [v0]
/** 单段航行总距离，单位 m */
export const FLIGHT_LEG_DISTANCE_M = 1800;

// 数值总表 §四 驾驶舱航行 [v0]
/** 距目标小于此距离自动磁吸停靠，单位 m */
export const FLIGHT_DOCK_DISTANCE_M = 200;

// 数值总表 §四 驾驶舱航行 [v0]
/** 擦碰陨石一次的姿态急修耗油，单位 km/s */
export const ASTEROID_HIT_FUEL_COST_KMS = 0.15;

// 数值总表 §四 燃料收支表（预计 3 次）
/** 单次机动修正，单位 km/s */
export const FUEL_CORRECTION_KMS = 0.2;

// 数值总表 §四 燃料收支表（可用 +7.0）
/** 补给后的燃料上限，单位 km/s（第三幕补给时启用） */
export const FUEL_RESUPPLY_CAP_KMS = 7.0;
