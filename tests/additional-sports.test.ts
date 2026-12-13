import { describe, expect, it } from "vitest";
import type { GameConfig, SportId } from "../src/core/types";
import { advanceOnHit, forcedWalk } from "../src/games/baseball";
import { golfSurface } from "../src/games/golf";
import { tableServer } from "../src/games/pingpong";
import { badmintonGameWon } from "../src/games/badminton";
import { volleyballSetWon } from "../src/games/volleyball";
import { loadGame } from "../src/core/loadGame";
import { FrameReader, frames } from "../src/net/signal";
import { readPacket } from "../src/net/wire";

describe("sport rules", () => {
  it("handles baseball advancement and forced walks", () => {
    const loaded = [true, true, true];
    expect(advanceOnHit(loaded, 4)).toBe(4);
    expect(loaded).toEqual([false, false, false]);
    expect(forcedWalk(loaded)).toBe(0);
    expect(loaded).toEqual([true, false, false]);
    const firstOccupied = [true, false, false];
    expect(forcedWalk(firstOccupied)).toBe(0);
    expect(firstOccupied).toEqual([true, true, false]);
    const loadedAgain = [true, true, true];
    expect(forcedWalk(loadedAgain)).toBe(1);
    expect(loadedAgain).toEqual([true, true, true]);
    const runnersOnCorners = [true, false, true];
    expect(advanceOnHit(runnersOnCorners, 2)).toBe(1);
    expect(runnersOnCorners).toEqual([false, true, true]);
  });
  it("changes table-tennis serve after each point at deuce", () => {
    expect([
      tableServer(0, 0),
      tableServer(2, 0),
      tableServer(10, 10),
      tableServer(11, 10),
    ]).toEqual([0, 1, 0, 1]);
  });
  it("handles win-by-two and badminton’s cap", () => {
    expect(badmintonGameWon(21, 20)).toBe(false);
    expect(badmintonGameWon(30, 29)).toBe(true);
    expect(volleyballSetWon(25, 24)).toBe(false);
    expect(volleyballSetWon(26, 24)).toBe(true);
  });
  it("prioritizes the green under the ball at the cup", () =>
    expect(golfSurface(0, 0, { x: 0, z: 0 })).toBe("green"));
  it.each<SportId>([
    "golf",
    "boxing",
    "baseball",
    "pingpong",
    "badminton",
    "volleyball",
  ])(
    "%s processes human actions and produces finite scene coordinates",
    async (sport) => {
      const config: GameConfig = {
        sport,
        mode: "training",
        difficulty: "normal",
        doubles: false,
        players: [{ id: "one", name: "One", color: "#107753" }],
      };
      const engine = await loadGame(config);
      for (let i = 0; i < 600; i++) {
        if (i % 20 === 0)
          engine.act(0, {
            kind: sport === "boxing" ? "jab" : "swing",
            power: 0.65,
            aim: 0.1,
            spin: 0,
          });
        engine.step(1 / 60);
      }
      const state = engine.frame();
      expect(state.event?.id).toBeGreaterThan(0);
      expect(state.scores.length).toBeGreaterThan(0);
      for (const entity of state.entities)
        expect([entity.x, entity.y, entity.z].every(Number.isFinite)).toBe(
          true,
        );
    },
  );
});

describe("local protocol", () => {
  it("reassembles out-of-order QR parts and rejects a mixed transfer", () => {
    const signal = "MS1." + "a".repeat(1500);
    const parts = frames(signal, "offer", "https://example.test/MotionSport/");
    const reader = new FrameReader();
    expect(reader.add(parts[2])).toBeNull();
    expect(() =>
      reader.add(frames("MS1." + "b".repeat(1500), "answer", "")[1]),
    ).toThrow();
    expect(reader.add(parts[0])).toBeNull();
    expect(reader.add(parts[1])).toBe(signal);
  });
  it("rejects invalid action fields, large messages and unknown sports", () => {
    expect(
      readPacket(
        JSON.stringify({
          t: "action",
          seq: 1,
          action: { kind: "roll", power: 4, aim: 0, spin: 0 },
        }),
      ),
    ).toBeNull();
    expect(readPacket(" ".repeat(2000))).toBeNull();
    expect(
      readPacket(
        JSON.stringify({ t: "game", sport: "unknown", status: "playing" }),
      ),
    ).toBeNull();
  });
});
