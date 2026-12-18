/**
 * run 模块内部的流程常量。
 *
 * 这些不是新的平衡数值：
 * - FORECAST_QUOTA 与 src/ui/app.ts 的 AI_FORECAST_QUOTA 对齐；
 * - SECOND_LEG_CORRECTION_STEPS 对应 src/ui/app.ts 第二段起航的三次
 *   correction 循环，balance.ts 只定义单次 correction 费用。
 * - 其余三项由 balance.ts 的原始数值现算，不引入新的自由参数。
 *
 * 4B 接入正式应用时再统一来源，避免在 run 模块里另造一套平衡配置。
 */
import {
  FLIGHT_CRUISE_FUEL_PER_SEC_KMS,
  FLIGHT_CRUISE_SPEED_MPS,
  FLIGHT_DOCK_DISTANCE_M,
  FLIGHT_LEG_DISTANCE_M,
  FUEL_CORRECTION_KMS,
  FUEL_DEPART_WELL_KMS,
  FUEL_FAIL_BELOW_KMS,
  FUEL_RESUPPLY_KMS,
} from "../../config/balance";

export const FORECAST_QUOTA = 2;
export const SECOND_LEG_CORRECTION_STEPS = 3;

/**
 * 第二段基础巡航耗油，单位 km/s。
 * 只算不碰摇杆的基准走法：从航段起点以巡航速度飞到磁吸停靠距离为止。
 * (1800 m − 200 m) ÷ 120 m/s × 0.006 km/s = 0.08 km/s（数值总表 §四 驾驶舱航行）。
 */
export const SECOND_LEG_CRUISE_FUEL_KMS =
  ((FLIGHT_LEG_DISTANCE_M - FLIGHT_DOCK_DISTANCE_M) / FLIGHT_CRUISE_SPEED_MPS) *
  FLIGHT_CRUISE_FUEL_PER_SEC_KMS;

/**
 * 第二段净耗油，单位 km/s：自动补给 → 离井 → 3 次航道修正 → 基础巡航。
 * 4.0 + 3 × 0.2 + 0.08 − 2.0 = 2.68 km/s，即启航说明里的「离井与巡航净耗」。
 */
export const SECOND_LEG_NET_FUEL_KMS =
  FUEL_DEPART_WELL_KMS +
  SECOND_LEG_CORRECTION_STEPS * FUEL_CORRECTION_KMS +
  SECOND_LEG_CRUISE_FUEL_KMS -
  FUEL_RESUPPLY_KMS;

/**
 * 谜题 3 的离井安全阈值，单位 km/s：下潜结算后必须剩下的燃料。
 * 净耗 2.68 + 滞留线 0.2 = 2.88，向上取到一位小数得 2.90。
 *
 * 旧实现只算 4.0 + 0.6 − 2.0 + 0.2 = 2.80，漏掉 0.08 的基础巡航，
 * 于是 2.82 km/s 不报警、却在自动巡航中被判滞留。
 */
export const MIN_FUEL_TO_DEPART_WELL_KMS =
  Math.ceil((SECOND_LEG_NET_FUEL_KMS + FUEL_FAIL_BELOW_KMS) * 10) / 10;
