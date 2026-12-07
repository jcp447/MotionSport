import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Gauge, Pause, Play, RotateCcw, Trophy } from "lucide-react";
import { getSport, names, tr } from "../core/catalog";
import { loadGame } from "../core/loadGame";
import { playTone } from "../core/audio";
import type { Action, GameConfig, GameFrame, Lang } from "../core/types";
import type { HostRoom } from "../net/host";
import { Modal } from "./Modal";
import { tennisResultWon } from "../games/tennisScore";
import { TennisScoreboard } from "./TennisScoreboard";
import { TennisDiagnostics } from "./TennisDiagnostics";

interface Props {
  config: GameConfig;
  lang: Lang;
  room: HostRoom;
  low: boolean;
  exit: () => void;
  pair: () => void;
  finish: (frame: GameFrame, seconds: number) => void;
  next?: () => void;
}
export function Match({
  config,
  lang,
  room,
  low,
  exit,
  pair,
  finish,
  next,
}: Props) {
  const t = (es: string, en: string) => (lang === "es" ? es : en);
  const sport = getSport(config.sport);
  const [frame, setFrame] = useState<GameFrame>(),
    [error, setError] = useState(false),
    [paused, setPaused] = useState(false),
    [fps, setFps] = useState(0),
    [details, setDetails] = useState(false);
  const [power, setPower] = useState(0.67),
    [aim, setAim] = useState(0),
    [spin, setSpin] = useState(0),
    [repeat, setRepeat] = useState(0),
    [replay, setReplay] = useState(false);
  const canvas = useRef<HTMLCanvasElement>(null),
    tennisCall = useRef<HTMLDivElement>(null),
    tennisFade = useRef<HTMLDivElement>(null),
    handler = useRef<(i: number, a: Action) => void>(() => {}),
    pause = useRef(false),
    replaying = useRef(false),
    diagnostics = useRef(false),
    finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  }, [finish]);
  useEffect(() => {
    pause.current = paused;
  }, [paused]);
  useEffect(() => { diagnostics.current = details }, [details]);
  useEffect(() => {
    if (!frame?.finished)
      room.setGame(config.sport, paused ? "paused" : "playing", config.players.map(p => p.id));
  }, [paused, config, room, frame?.finished]);
  useEffect(() => {
    replaying.current = replay;
  }, [replay]);
  useEffect(() => {
    let cancelled = false,
      cleanup = () => {};
    room.setGame(config.sport, "playing", config.players.map(p => p.id));
    void (async () => {
      const engine = await loadGame(config);
      if (cancelled) {
        engine.dispose?.();
        return;
      }
      cleanup = () => engine.dispose?.();
      const { Renderer } = await import("../render/Renderer");
      if (cancelled) return;
      const renderer = new Renderer(
        canvas.current!,
        config.sport,
        low ? "low" : "auto",
        "p" + Math.max(0, config.players.findIndex(player => player.id === "local")),
      );
      let previous = performance.now(),
        elapsed = 0,
        shown = -1,
        eventId = -1,
        done = false,
        raf = 0,
        frames = 0,
        fpsElapsed = 0,
        logAt = 0,
        replayIndex = 0,
        replayTime = 0;
      let shownInPlay: boolean | undefined;

      const history: GameFrame[] = [];
      const act = (i: number, a: Action) => {
        if (i >= 0 && !pause.current && !done &&
            (sport.actions.includes(a.kind) || (config.sport === "tennis" && a.kind === "toss")))
          engine.act(i, a);
      };
      handler.current = act;
      const off = room.onAction((id, a) =>
        act(
          config.players.findIndex((p) => p.id === id),
          a,
        ),
      );
      const offPose = room.onPose((id, pose) => {
        const index = config.players.findIndex(p => p.id === id);
        if (index >= 0 && (!pose || (!done && !pause.current))) {
          engine.track?.(index, pose, performance.now());
        }
      });
      const read = () => engine.frame();
      setFrame(read());
      function tick(now: number) {
        const wallDt = (now - previous) / 1000;
        const dt = Math.min(0.05, wallDt);
        previous = now;
        if (!pause.current && !done) {
          // A slow draw should not put the ball on a different clock from the
          // racket. Tennis catches up in fixed substeps after a missed frame.
          const gameDt = config.sport === "tennis" ? Math.min(wallDt, 0.125) : dt;
          engine.step(gameDt, now);
          elapsed += gameDt;
        }
        const state = read();
        if (!done && elapsed >= logAt) {
          history.push(structuredClone(state));
          if (history.length > 90) history.shift();
          logAt = elapsed + 1 / 30;
        }
        if (replaying.current && history.length) {
          replayTime += dt;
          if (replayTime > 1 / 30) {
            replayTime = 0;
            replayIndex = (replayIndex + 1) % history.length;
          }
        } else {
          replayIndex = 0;
          replayTime = 0;
        }
        const displayed = replaying.current && history.length ? history[replayIndex] : state;
        renderer.render(displayed, dt, diagnostics.current);
        const view = state.tennis?.presentation;
        const call = view?.bounceCall;
        if (tennisFade.current)
          tennisFade.current.style.opacity = String(replaying.current ? 0 : (view?.resetFade ?? 0)*.62);
        const marker = tennisCall.current;
        if (marker) {
          const pin = call && !replaying.current ? renderer.tennisPoint(call.at) : undefined;
          marker.hidden = !pin;
          if (pin) {
            marker.dataset.call = call!.kind;
            marker.dataset.edge = pin.x < 17 ? "left" : pin.x > 83 ? "right" : "";
            marker.style.left = pin.x + "%";
            marker.style.top = pin.y + "%";
          }
        }
        if (now - shown > 95 || shownInPlay !== view?.inPlay) {
          shownInPlay = view?.inPlay;
          setFrame(state);
          shown = now;
        }
        if (state.event && state.event.id !== eventId) {
          eventId = state.event.id;
          playTone(state.event.kind);
        }
        if (state.finished && !done) {
          done = true;
          setFrame(state);
          finishRef.current(state, elapsed);
          room.setGame(null, "result");
        }
        frames++;
        fpsElapsed += wallDt;
        if (fpsElapsed >= 1) {
          setFps(Math.round(frames / fpsElapsed));
          frames = 0;
          fpsElapsed = 0;
        }
        raf = requestAnimationFrame(tick);
      }
      raf = requestAnimationFrame(tick);
      cleanup = () => {
        off();
        offPose();
        cancelAnimationFrame(raf);
        handler.current = () => {};
        renderer.dispose();
        engine.dispose?.();
      };
    })().catch(() => {
      if (!cancelled) setError(true);
    });
    return () => {
      cancelled = true;
      cleanup();
      room.setGame(null, "lobby");
    };
  }, [config, room, low, repeat, sport]);
  const local = config.players.findIndex((p) => p.id === "local");
  function restart() {
    setReplay(false);
    setPaused(false);
    setError(false);
    setFrame(undefined);
    setRepeat((r) => r + 1);
  }
  return (
    <main className="game-shell">
      <div className="game-header">
        <button
          className="btn quiet"
          onClick={() => (frame?.finished ? exit() : setPaused(true))}
        >
          <ArrowLeft size={17} />
          {t("Consola", "Console")}
        </button>
        <h1>{tr(lang, sport.name)}</h1>
        <div className="game-tools">
          <button
            className="icon-btn"
            aria-label={t("Diagnóstico", "Diagnostics")}
            onClick={() => setDetails(!details)}
          >
            <Gauge size={20} />
          </button>
          <button
            className="icon-btn"
            disabled={!!frame?.finished}
            onClick={() => setPaused(true)}
            aria-label={t("Pausar", "Pause")}
          >
            <Pause size={19} />
          </button>
        </div>
      </div>
      <div className="arena-wrap">
        <canvas
          ref={canvas}
          aria-label={t("Escenario deportivo", "Sports arena")}
        />
        {config.sport === "tennis" && <div ref={tennisFade} className="tennis-reset-fade" aria-hidden="true"/>}
        {frame?.tennis?.presentation && <TennisScoreboard score={frame.tennis.presentation}
          hidden={frame.tennis.presentation.inPlay || replay} lang={lang}
          training={config.mode === "training" ? frame.scores[2]?.value : undefined}/>}
        {config.sport === "tennis" && <div ref={tennisCall} className="tennis-bounce-call" data-testid="tennis-bounce-call" hidden aria-hidden="true">
          <span data-label="out">OUT</span>
          <span data-label="doubleBounce">2nd Bounce</span>
        </div>}
        {frame && !frame.tennis?.presentation && (
          <div className="game-scores">
            {frame.scores.map((s, i) => (
              <div key={i}>
                <span>{s.label}</span>
                <b>{s.value}</b>
              </div>
            ))}
          </div>
        )}
        {details && (
          <div className="game-diagnostics">
            {fps} FPS ·{" "}
            {low ? t("Reducido", "Reduced") : t("Automático", "Auto")}
          </div>
        )}
        {!frame && (
          <span className="game-loading" role="status">
            {error
              ? t("No se pudo cargar el deporte.", "The sport could not load.")
              : t("Preparando la pista…", "Setting up the arena…")}
          </span>
        )}
        {config.sport === "tennis" && frame?.finished && !replay && <div className="tennis-result-card" role="status">
          <strong>{tennisResultWon(frame,Math.max(0,local)) ? t("VICTORIA","VICTORY") : t("DERROTA","DEFEAT")}</strong>
          <span>{frame.scores.slice(0,2).map(s=>s.value.split(" · ")[0]).join(" – ")}</span>
        </div>}
        {replay && (
          <span className="replay-label">{t("Repetición", "Replay")}</span>
        )}
      </div>
      {frame?.tennis && !frame.finished && config.players.some(p => p.id !== "local") && (
        <ul className="racket-status" aria-label={t("Seguimiento de raquetas", "Racket tracking")}>
          {config.players.map((p, index) => p.id !== "local" && (
            <li key={p.id} data-testid="racket-tracking-status">
              {p.name} · {frame.tennis!.controllers.some(c => c.player === index)
                ? t("Raqueta en directo", "Live racket")
                : t("Sin movimiento recibido · activa los sensores en el móvil o comprueba que ambos dispositivos estén actualizados", "No motion received · enable sensors on the phone or check that both devices are up to date")}
            </li>
          ))}
        </ul>
      )}
      {details && !replay && frame?.tennis && <TennisDiagnostics data={frame.tennis} peers={room.getSnapshot()} players={config.players} lang={lang}/>}
      {frame && (
        <div className="game-status" aria-live="polite">
          <strong>{frame.status[lang]}</strong>
          <span>{frame.hint[lang]}</span>
        </div>
      )}
      {local >= 0 && frame && !frame.finished && (
        <div className="touch-panel">
          <div className="touch-ranges">
            {(
              [
                [t("Potencia", "Power"), power, setPower, 0],
                [t("Dirección", "Aim"), aim, setAim, -1],
                [t("Efecto", "Spin"), spin, setSpin, -1],
              ] as const
            ).map(([label, value, set, min]) => (
              <label key={label}>
                {label}
                <input
                  type="range"
                  min={min}
                  max="1"
                  step=".01"
                  value={value}
                  onChange={(e) => set(+e.target.value)}
                />
              </label>
            ))}
          </div>
          <div className="touch-actions">
            {sport.actions.map((kind, i) => (
              <button
                className={"btn " + (i === 0 ? "dark" : "outline")}
                key={kind}
                onClick={() =>
                  handler.current(local, { kind, power, aim, spin })
                }
              >
                {tr(lang, names[kind])}
              </button>
            ))}
          </div>
        </div>
      )}
      {frame?.finished && (
        <section className="match-end">
          <div>
            <Trophy size={21} />
            <strong>
              {frame.winner === undefined
                ? t("Empate", "Draw")
                : frame.winner === -1
                  ? (frame.tennis?.presentation?.winner === undefined ? t("Victoria de la IA", "CPU wins")
                    : t("Victoria de ", "Winner: ") + frame.scores[frame.tennis.presentation.winner].label)
                  : t("Victoria de ", "Winner: ") +
                    config.players[frame.winner]?.name}
            </strong>
          </div>
          <div className="touch-actions">
            <button className="btn outline" onClick={() => setReplay(!replay)}>
              {replay
                ? t("Cerrar repetición", "Close replay")
                : t("Ver últimos segundos", "Replay final seconds")}
            </button>
            {next ? (
              <button className="btn dark" onClick={next}>
                {t("Siguiente en la copa", "Next cup event")}
              </button>
            ) : (
              <button className="btn dark" onClick={restart}>
                <RotateCcw size={16} />
                {t("Volver a jugar", "Play again")}
              </button>
            )}
          </div>
        </section>
      )}
      {paused && (
        <Modal
          title={t("Partida en pausa", "Match paused")}
          lang={lang}
          close={() => setPaused(false)}
        >
          <div className="stack">
            <button className="btn dark full" onClick={() => setPaused(false)}>
              <Play size={16} />
              {t("Reanudar", "Resume")}
            </button>
            <button className="btn outline full" onClick={pair}>
              {t("Gestionar mandos", "Manage controllers")}
            </button>
            <button className="btn outline full" onClick={exit}>
              {t("Salir de la partida", "Leave match")}
            </button>
          </div>
        </Modal>
      )}
      {error && (
        <button className="btn outline" onClick={restart}>
          <RotateCcw size={17} />
          {t("Reintentar", "Retry")}
        </button>
      )}
    </main>
  );
}
