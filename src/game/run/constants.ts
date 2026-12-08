/**
 * run 模块内部的流程常量。
 *
 * 这些不是新的平衡数值：
 * - FORECAST_QUOTA 与 src/ui/app.ts 的 AI_FORECAST_QUOTA 对齐；
 * - SECOND_LEG_CORRECTION_STEPS 对应 src/ui/app.ts 第二段起航的三次
 *   correction 循环，balance.ts 只定义单次 correction 费用。
 *
 * 4B 接入正式应用时再统一来源，避免在 run 模块里另造一套平衡配置。
 */
export const FORECAST_QUOTA = 2;
export const SECOND_LEG_CORRECTION_STEPS = 3;
