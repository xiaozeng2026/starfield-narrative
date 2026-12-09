import { describe, expect, it } from "vitest";
import { FLIGHT_CRUISE_SPEED_MPS } from "../config/balance";
import { createFlightSystem, type FlightSystem } from "./flight";

/** 在 onFuelBurn 内直接停飞：不得重入，也不得继续派发 HUD / 完成回调。 */
describe("createFlightSystem 并发安全", () => {
  it("onFuelBurn 内触发 stop() 不会重入，也不再派发 onHud / onComplete", () => {
    let fuelCalls = 0;
    let hudCalls = 0;
    let hudBeforeStop = 0;
    let completeCalls = 0;
    let system: FlightSystem;

    system = createFlightSystem({
      onFuelBurn: () => {
        fuelCalls += 1;
        hudBeforeStop = hudCalls;
        system.stop();
      },
      onCollision: () => {},
      onHud: () => {
        hudCalls += 1;
      },
    });
    system.start("toWell", () => {
      completeCalls += 1;
    });

    let guard = 0;
    while (fuelCalls === 0 && guard < 400) {
      system.update(0.05, guard * 50);
      guard += 1;
    }

    expect(fuelCalls).toBe(1);
    // stop() 自身恰好派发一次 HUD，update 检测到停飞后立即返回，不再追加。
    expect(hudCalls).toBe(hudBeforeStop + 1);
    expect(completeCalls).toBe(0);

    const hudBefore = hudCalls;
    system.update(0.05, 1_000_000);
    expect(hudCalls).toBe(hudBefore);
    expect(fuelCalls).toBe(1);
    expect(completeCalls).toBe(0);
  });

  it("onCollision 内触发 stop() 不会重入，也不再派发多余 onHud / onComplete", () => {
    let collisionCalls = 0;
    let hudCalls = 0;
    let completeCalls = 0;
    let system: FlightSystem;

    system = createFlightSystem({
      onFuelBurn: () => {},
      onCollision: () => {
        collisionCalls += 1;
        system.stop();
      },
      onHud: () => {
        hudCalls += 1;
      },
    });
    system.start("toWell", () => {
      completeCalls += 1;
    });

    const initial = system.update(0, 0);
    const first = initial.obstacles[0];
    expect(first).toBeDefined();
    if (first !== undefined) {
      // 把第一块碎石搬到航段起点正前方，确保 update 时必然触发碰撞。
      Object.assign(first, { distanceM: 6, xM: 0, yM: 0, hit: false });
    }

    system.update(0.05, 100);

    expect(collisionCalls).toBe(1);
    expect(hudCalls).toBe(1);
    expect(completeCalls).toBe(0);

    const hudBefore = hudCalls;
    system.update(0.05, 200);
    expect(collisionCalls).toBe(1);
    expect(hudCalls).toBe(hudBefore);
    expect(completeCalls).toBe(0);
  });

  it("deltaSeconds = 10 被截断为 0.05 s，不会瞬间跑完航段", () => {
    const system = createFlightSystem({
      onFuelBurn: () => {},
      onCollision: () => {},
      onHud: () => {},
    });
    system.start("toWell", () => {});

    const before = system.update(0, 0);
    const after = system.update(10, 1000);

    expect(after.active).toBe(true);
    expect(after.traveledM - before.traveledM).toBeCloseTo(
      FLIGHT_CRUISE_SPEED_MPS * 0.05,
      5,
    );
  });

  it("自动巡航可零碰撞完成两段程序化碎石带并照常消耗巡航燃料且 ETA 归零", () => {
    for (const leg of ["toWell", "toPlanet"] as const) {
      let collisions = 0;
      let fuelBurned = 0;
      let completed = 0;
      let lastEta = Infinity;

      const system = createFlightSystem({
        onFuelBurn: (delta) => {
          fuelBurned += delta;
        },
        onCollision: () => {
          collisions += 1;
        },
        onHud: (telemetry) => {
          lastEta = telemetry.etaSeconds;
        },
      });

      system.start(leg, () => {
        completed += 1;
      });
      system.setAutopilot(true);
      expect(system.isAutopilot()).toBe(true);

      let now = 0;
      for (let step = 0; step < 600 && system.isActive(); step += 1) {
        now += 50;
        system.update(0.05, now);
      }

      expect(completed).toBe(1);
      expect(collisions).toBe(0);
      expect(fuelBurned).toBeGreaterThan(0.07);
      expect(fuelBurned).toBeLessThan(0.12);
      expect(lastEta).toBe(0);
    }
  });
});
