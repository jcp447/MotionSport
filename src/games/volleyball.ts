import type { Action, GameConfig, GameEngine, GameFrame } from "../core/types";
import {
  avatar,
  clamp,
  Events,
  opposite,
  sideName,
  sideSign,
  sideWinner,
  skill,
  teams,
  words,
  type Side,
} from "./sportTools";

export function volleyballSetWon(score: number, against: number, target = 25) {
  return score >= target && score - against >= 2;
}

export function createGame(config: GameConfig): GameEngine {
  const slots = teams(config, true),
    level = skill(config.difficulty),
    events = new Events(),
    score = [0, 0];
  const players = slots.map((p, i) => ({
    x: i < 2 ? -1.65 : 1.65,
    z: sideSign(p.side) * (i < 2 ? 5 : 3),
    pose: "",
    poseTime: 0,
  }));
  let side: Side = 0,
    server = 0,
    receiver = 0,
    last = 0,
    touches = 0,
    phase: "serve" | "flight" | "point" = "serve";
  let time = 0,
    seconds = 0,
    finished = false,
    winner: number | undefined;
  let vx = 0,
    vy = 0,
    vz = 0,
    targetX = 0,
    targetZ = 0;
  let pending: { player: number; action: Action; when: number } | undefined;
  let notice = words("Saque", "Serve");
  const ball = { x: 0, y: 1.5, z: 7.8 };
  function ready() {
    phase = "serve";
    time = 0;
    touches = 0;
    pending = undefined;
    const p = players[server];
    p.z = sideSign(side) * 8.6;
    Object.assign(ball, { x: p.x, y: 1.6, z: p.z });
  }
  function point(team: Side, why: { es: string; en: string }) {
    score[team]++;
    notice = words(
      why.es + " · " + sideName(slots, team),
      why.en + " · " + sideName(slots, team),
    );
    if (
      volleyballSetWon(
        score[team],
        score[opposite(team)],
        config.mode === "training" ? 7 : 25,
      )
    ) {
      finished = true;
      winner = sideWinner(slots, team);
      events.emit("win");
      return;
    }
    if (side !== team) {
      side = team;
      server = team;
    } else if (score[team] % 3 === 0)
      server = server < 2 ? server + 2 : server - 2;
    phase = "point";
    time = 0;
    events.emit("score");
  }
  function launch(i: number, a: Action) {
    const from = slots[i].side,
      s = sideSign(from),
      p = clamp(a.power);
    const type =
      phase === "serve"
        ? "serve"
        : a.kind === "swing"
          ? touches === 0
            ? "receive"
            : touches === 1
              ? "set"
              : "spike"
          : a.kind;
    if (type === "receive" || type === "set") {
      if (touches >= 2) {
        point(opposite(from), words("Cuatro toques", "Four hits"));
        return;
      }
      touches++;
      receiver = i < 2 ? i + 2 : i - 2;
      targetX = players[receiver].x + a.aim * 0.35;
      targetZ = s * (type === "set" ? 1.6 : 3.2);
    } else {
      touches = 0;
      targetX = a.aim * (3.68 + p * 0.96) + a.spin * 0.37;
      targetZ = -s * (type === "block" ? 2.2 : 3.65 + p * 5.5);
      const opponents = [opposite(from), opposite(from) + 2];
      receiver = opponents.reduce((best, n) =>
        Math.abs(targetX - players[n].x) < Math.abs(targetX - players[best].x)
          ? n
          : best,
      );
    }
    const duration =
      type === "spike"
        ? 0.95 - p * 0.22
        : type === "block"
          ? 1.12
          : type === "serve"
            ? 1.9 - p * 0.25
            : type === "set"
              ? 1.58
              : 1.47;
    const height = type === "set" ? 2.3 : type === "receive" ? 1.7 : 0.16;
    vx = (targetX - ball.x) / duration;
    vz = (targetZ - ball.z) / duration;
    vy = (height - ball.y + 4.905 * duration * duration) / duration;
    phase = "flight";
    time = 0;
    last = i;
    pending = undefined;
    players[i].pose = type;
    players[i].poseTime = 0.36;
    events.emit("hit");
  }
  function reachable(i: number) {
    const p = players[i],
      s = sideSign(slots[i].side);
    const block =
      ball.y > 2 &&
      ball.y < 3.65 &&
      Math.abs(ball.z) < 1.9 &&
      Math.abs(p.z) < 3.15;
    const receive =
      ball.z * s > 0.25 &&
      ball.y > 0.35 &&
      ball.y < 3.4 &&
      Math.abs(ball.z - p.z) < (config.mode === "training" ? 2.65 : 1.9);
    return Math.abs(ball.x - p.x) < 1.8 && (block || receive);
  }
  function step(dt: number) {
    if (finished) return;
    time += dt;
    seconds += dt;
    for (const p of players) p.poseTime = Math.max(0, p.poseTime - dt);
    if (phase === "point") {
      if (time > 1.18) ready();
      return;
    }
    if (phase === "serve") {
      if (slots[server].human < 0 && time > 1)
        launch(server, {
          kind: "serve",
          power: 0.6,
          aim: Math.sin(seconds) * 0.6,
          spin: 0,
        });
      return;
    }
    const prior = ball.z;
    ball.x += vx * dt;
    ball.z += vz * dt;
    ball.y += vy * dt - 4.905 * dt * dt;
    vy -= 9.81 * dt;
    players.forEach((p, i) => {
      const s = sideSign(slots[i].side),
        need = i === receiver;
      const x = need ? clamp(targetX, -4.9, 4.9) : i < 2 ? -1.7 : 1.7;
      const z = need
        ? s * clamp(Math.abs(targetZ), 1.2, 8.35)
        : s * (i < 2 ? 5 : 2.2);
      const speed = (slots[i].human >= 0 ? 6.8 : 4.7 + level * 1.8) * dt;
      p.x += clamp(x - p.x, -speed, speed);
      p.z += clamp(z - p.z, -speed, speed);
    });
    if (prior * ball.z < 0 && ball.y < 2.43) {
      point(
        opposite(slots[last].side),
        words("Balón en la red", "Ball hits the net"),
      );
      return;
    }
    if (ball.y <= 0.16) {
      ball.y = 0.16;
      const inside = Math.abs(ball.x) <= 4.5 && Math.abs(ball.z) <= 9;
      const floor: Side = ball.z >= 0 ? 0 : 1;
      point(
        inside ? opposite(floor) : opposite(slots[last].side),
        inside
          ? words("Balón al suelo", "Ball down")
          : words("Balón fuera", "Ball out"),
      );
      return;
    }
    if (time < 0.24) return;
    if (
      pending &&
      seconds - pending.when <= 0.35 &&
      reachable(pending.player)
    ) {
      launch(pending.player, pending.action);
      return;
    }
    if (!reachable(receiver) || vy > -0.4 || slots[receiver].human >= 0) return;
    if (Math.sin(seconds * 17) < -0.85 && level < 0.55) return;
    const kind = touches === 0 ? "receive" : touches === 1 ? "set" : "spike";
    launch(receiver, {
      kind,
      power: 0.45 + level * 0.38,
      aim: Math.sin(seconds * 2) * 0.72,
      spin: 0,
    });
  }
  function frame(): GameFrame {
    const active = phase === "serve" ? server : receiver;
    return {
      entities: [
        { id: "ball", kind: "ball", ...ball },
        ...slots.map((s, i) =>
          avatar(
            "p" + i,
            s,
            players[i].x,
            players[i].z,
            players[i].poseTime > 0 ? players[i].pose : "",
          ),
        ),
      ],
      scores: ([0, 1] as Side[]).map((s) => ({
        label: sideName(slots, s),
        value: String(score[s]),
      })),
      status: words(
        (phase === "serve" ? "Saque · " : "Turno · ") + slots[active].name,
        (phase === "serve" ? "Serve · " : "Play · ") + slots[active].name,
      ),
      hint:
        phase === "point" || finished
          ? notice
          : phase === "serve"
            ? words("Envía el saque por encima de la red", "Serve over the net")
            : words(
                "Recibe, coloca y remata. Máximo tres toques",
                "Receive, set and spike. Three touches maximum",
              ),
      activePlayer: slots[active].human,
      finished,
      winner,
      event: events.current,
    };
  }
  ready();
  return {
    step,
    frame,
    act(player, a) {
      if (player < 0 || finished) return;
      if (phase === "serve" && slots[server].human === player) {
        launch(server, a);
        return;
      }
      if (phase !== "flight") return;
      const i = slots.findIndex((s) => s.human === player);
      if (
        i === receiver ||
        (i >= 0 && a.kind === "block" && slots[i].side !== slots[last].side)
      ) {
        if (time > 0.24 && reachable(i)) launch(i, a);
        else pending = { player: i, action: a, when: seconds };
      }
    },
  };
}
