import { useMatchGate, StartSignal } from './MatchGate'
import { swordPulse } from '../core/swordFeedback'
import { useBodyCamera } from './BodyCamera'
import { BaseballPresentation } from '../render/baseballPresentation'
import { AvatarPortrait } from './AvatarPortrait'
import { isPoseSport, volleyballSlot } from '../core/volleyball'
import { bowlingActions } from '../core/bowling'
import { BowlingAim } from './BowlingAim'
import { BowlingScoreboard, BowlingDiagnostics } from './BowlingPresentation'
import { VolleyballDiagnostics } from './VolleyballDiagnostics'
import { VolleyballScoreboard } from './VolleyballScoreboard'
import { useLayoutEffect, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { ArrowLeft, Gauge, Maximize, Minimize, Pause, Play, RotateCcw, Trophy } from "lucide-react";
import { getSport, names, tr } from "../core/catalog";
import { loadGame } from "../core/loadGame";
import { RingScore } from './RingScore'
import type { TennisEvent } from '../core/tennisEvents'
import { playRingSound } from '../audio/ringAudio'
import { arcadeSound } from "../audio/arcadeSound";
import { playBaseballCue, playBaseballHit, playTone } from "../core/audio";
import type { Action, BaseballFrame, GameConfig, GameFrame, Lang } from "../core/types";
import type { HostRoom } from "../net/host";
import { Modal } from "./Modal";
import { tennisResultWon } from "../games/tennisScore";
import { TennisScoreboard } from "./TennisScoreboard";
import { TennisDiagnostics } from "./TennisDiagnostics";
import { usesSplitTennis, usesSplitVolleyball } from "../render/courtViewports";
import type { TennisMix } from "../audio/tennisMix";
import { TennisAudioControls } from "./TennisAudioControls";

interface Props {
  cameraFailed:(message?:string)=>void;
  cameraEnabled:boolean;
  setCamera:(enabled:boolean)=>void;
  config: GameConfig;
  lang: Lang;
  room: HostRoom;
  low: boolean;
  tennisMix: TennisMix;
  setTennisMix: (mix: TennisMix) => void;
  exit: () => void;
  pair: () => void;
  finish: (frame: GameFrame, seconds: number) => void;
  next?: () => void;
}
export function Match({
  cameraEnabled,setCamera,cameraFailed,
  config,
  lang,
  room,
  low,
  tennisMix,
  setTennisMix,
  exit,
  pair,
  finish,
  next,
}: Props) {
  const t = (es: string, en: string) => (lang === "es" ? es : en);
  const sport = getSport(config.sport);
  const bowling = config.sport === "bowling";
  const beach = config.sport === "volleyball";
  const advanced = isPoseSport(config.sport);
  const local = config.players.findIndex((p) => p.id === "local");
  const focus = Math.max(0,local);
  const combat=config.sport==="sword"||config.sport==="boxing";
  const focusSlot = combat ? 0 : beach ? volleyballSlot(focus,config.volleyballTogether) : focus;
  const otherSlot = beach ? (focusSlot%2===0 ? 1 : 0) : 1;
  const splitCourt = useSyncExternalStore(room.subscribe, () => {
    const peers=room.getSnapshot();
    return (combat && config.players.length===2)||usesSplitTennis(config,peers)||usesSplitVolleyball(config,peers);
  });
  const panels = beach ? [focusSlot,otherSlot].map(slot => ({
    side:slot%2,
    name:config.players.filter((_,index)=>volleyballSlot(index,config.volleyballTogether)%2===slot%2).map(p=>p.name).join(' / '),
    color:config.players.find((_,index)=>volleyballSlot(index,config.volleyballTogether)%2===slot%2)?.color,
  })) : config.players.map((player,index)=>({side:index,name:player.name,color:player.color}));
  const [frame, setFrame] = useState<GameFrame>(),
    [error, setError] = useState(false),
    [manualPause, setPaused] = useState(false),
    [fps, setFps] = useState(0),
    [details, setDetails] = useState(false);
  const handsFree = config.sport === "boxing" && config.players.every(p => p.id === "local" || p.id === "camera-2");
  const camera = useBodyCamera(config,lang,!!frame?.finished,manualPause,details,cameraEnabled,setCamera,()=>setPaused(false),cameraFailed,handsFree)
  const gate=useMatchGate(room,config.players,camera.pending,!!frame,manualPause,!!frame?.finished)
  const {paused}=gate
  const disconnected=gate.missing?.offline&&!frame?.finished
  const [power, setPower] = useState(0.67),
    [aim, setAim] = useState(0),
    [spin, setSpin] = useState(0),
    [loft, setLoft] = useState(0),
    [repeat, setRepeat] = useState(0),
    [replay, setReplay] = useState(false);
  const [immersive,setImmersive] = useState(false)
  const [showTouch,setShowTouch] = useState(false)
  useEffect(()=>{
    const sync = () => setImmersive(!!document.fullscreenElement)
    const escape = (event:KeyboardEvent) => {
      if(event.key==="Escape" && !document.fullscreenElement) setImmersive(false)
    }
    document.addEventListener("fullscreenchange",sync)
    document.addEventListener("keydown",escape)
    return ()=>{
      document.removeEventListener("fullscreenchange",sync)
      document.removeEventListener("keydown",escape)
      if(document.fullscreenElement===document.documentElement) void document.exitFullscreen().catch(()=>{})
    }
  },[])
  function toggleScreen(){
    setShowTouch(false)
    setImmersive(!immersive)
    if(document.fullscreenElement) void document.exitFullscreen().catch(()=>{})
    else if(!immersive && document.fullscreenEnabled)
      void document.documentElement.requestFullscreen().catch(()=>{ /* CSS fallback */ })
  }
  const canvas = useRef<HTMLCanvasElement>(null),
    arena = useRef<HTMLDivElement>(null),
    tennisCalls = useRef<(HTMLDivElement | null)[]>([]),
    tennisFade = useRef<HTMLDivElement>(null),
    bowlingFade = useRef<HTMLDivElement>(null),
    handler = useRef<(i: number, a: Action) => void>(() => {}),
    pause = useRef(paused),
    cameraOn = useRef(cameraEnabled),
    replaying = useRef(false),
    split = useRef(splitCourt),
    diagnostics = useRef(false),
    mix = useRef(tennisMix),
    finishRef = useRef(finish);
  useEffect(() => {
    finishRef.current = finish;
  }, [finish]);
  useLayoutEffect(() => {
    pause.current = paused;
    cameraOn.current = cameraEnabled;
  }, [paused,cameraEnabled]);
  useEffect(() => { diagnostics.current = details }, [details]);
  useEffect(() => { mix.current = tennisMix }, [tennisMix]);
  useEffect(() => { split.current = splitCourt }, [splitCourt]);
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
    room.setGame(config.sport, pause.current?"paused":"playing", config.players.map(p => p.id));
    void (async () => {
      const engine = await loadGame({...config,body:camera.body});
      if (cancelled) {
        engine.dispose?.();
        return;
      }
      cleanup = () => engine.dispose?.();
      const [{Renderer}, tennisSound, bowlingSound, baseballVoice, baseballSound] = await Promise.all([
        import("../render/Renderer"),
        advanced || config.sport === "boxing" || config.sport === "sword" ? import("../audio/tennisAudio") : undefined,
        bowling ? import("../audio/bowlingAudio") : undefined,
        config.sport === "baseball" ? import("../audio/baseballAnnouncer") : undefined,
        config.sport === "baseball" ? import("../audio/baseballEffects") : undefined,
      ]);
      if (cancelled) return;
      const renderer = new Renderer(
        canvas.current!,
        config.sport,
        low ? "low" : "auto",
        "p" + focusSlot,
        undefined,
        "p" + otherSlot,
      );
      const audio = tennisSound && new tennisSound.TennisAudio(beach ? "volleyball" : "tennis");
      const bowlingAudio = bowlingSound && new bowlingSound.BowlingAudio();
      const baseballAnnouncer = baseballVoice && new baseballVoice.BaseballAnnouncer();
      const baseballEffects = baseballSound && new baseballSound.BaseballEffects();
      // Camera timestamps remain on the capture clock. Freeze the simulation
      // clock (including absolute deadlines for AI and swing preparation).
      let frozenMs=0,wasPaused=true
      const simulationTime=(now:number)=>config.sport==='boxing'?now:now-frozenMs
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
      let lastBaseballContact: BaseballFrame['contact'];
      let lastBaseballResult: string | undefined;
      let lastBaseballPhase: BaseballFrame['phase'] | undefined;
      let shownInPlay: boolean | undefined;

      const history: GameFrame[] = [];
      const ringVoice: TennisEvent[] = [];
      const act = (i: number, a: Action) => {
        if (i >= 0 && !pause.current && !done &&
            (sport.actions.includes(a.kind) || (config.sport === "sword" && ["guardon","guardoff"].includes(a.kind)) || (bowling && bowlingActions.some(kind=>kind===a.kind)) || (config.sport === "tennis" && a.kind === "toss")))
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
        if(index>=0)camera.body.phone(index,pose,performance.now())
        if (index >= 0 && (!pose || (!done && !pause.current))) {
          engine.track?.(index, pose, simulationTime(performance.now()));
        }
      });
      const presentation = config.sport==='baseball' ? new BaseballPresentation() : undefined
      const read = () => {
        const raw=engine.frame(diagnostics.current)
        camera.entities.current=raw.entities
        return presentation?.show(raw) ?? raw
      }
      setFrame(read());
      lastBaseballContact = read().baseball?.contact;
      let lastDraw=-Infinity
      let endAt=0, previousPlay:GameFrame|undefined
      const startAt=performance.now()
      function tick(now: number) {
        const wallDt = Math.max(0,now - previous) / 1000;
        if(pause.current||wasPaused)frozenMs+=wallDt*1000
        const resumed=wasPaused&&!pause.current
        wasPaused=pause.current
        const dt = Math.min(0.05, wallDt);
        previous = now;
        camera.body.step(now)
        if(pause.current||resumed)camera.body.discardGestures()
        if (!pause.current && !resumed && !done) {
          // A slow draw should not put the ball on a different clock from the
          // racket. Tennis catches up in fixed substeps after a missed frame.
          const gameDt = advanced || bowling || config.sport === "baseball" || config.sport === "boxing" || config.sport === "sword" ? Math.min(wallDt, 0.125) : dt;
          engine.step(presentation?.step(gameDt) ?? gameDt, simulationTime(now));
          for (const contact of engine.drainVolleyballContacts?.() ?? []) {
            const player = config.players[contact.player];
            if (player) room.sendVolleyballContact(player.id, contact.pulse);
          }
          for (const contact of engine.drainBaseballContacts?.() ?? []) {
            const player = config.players[contact.player];
            if (player) room.sendBaseballContact(player.id, contact.pulse);
          }
          for (const effect of engine.drainRingSounds?.() ?? []) {
            const player = effect.player === undefined ? undefined : config.players[effect.player];
            if (player) {
              const pulse = config.sport==='sword'?swordPulse(effect.strength):effect.cue === 'guard' ? 10 : effect.strength > .77 ? 24 : effect.strength > .45 ? 19 : 14;
              room.sendSportContact(player.id, pulse);
            }
            if (effect.cue === 'count' && effect.call)
              ringVoice.push({kind:'call', clips:['number-' + effect.call]})
            if (effect.cue === 'win' && effect.call)
              ringVoice.push({kind:'result', clip:effect.call === 'YOU WIN' ? 'win' : 'lose'})
            playRingSound(effect,mix.current,config.sport === 'boxing')
          }
          elapsed += gameDt;
        }
        const state = read();
        if (state.baseball?.scoreboard && !state.finished) {
          const batterIndex = state.baseball.scoreboard.half === "top" ? 0 : 1;
          const pitcherIndex = 1 - batterIndex;
          const batting = state.baseball.phase === "ready" || state.baseball.phase === "pitch";
          const pitching = state.baseball.phase === "ready";
          room.setBaseballRoles(
            batting ? config.players[batterIndex]?.id : undefined,
            pitching ? config.players[pitcherIndex]?.id : undefined,
          );
        } else room.setBaseballRoles();
        const baseballContact = state.baseball?.contact;
        const effectsVolume = mix.current.effects;
        if (baseballContact && baseballContact !== lastBaseballContact)
          playBaseballHit(baseballContact.speed, baseballContact.quality, effectsVolume);
        lastBaseballContact = baseballContact;
        if (state.baseball?.phase === "pitch" && lastBaseballPhase !== "pitch")
          playBaseballCue("pitch", effectsVolume);
        if (!state.finished && state.baseball?.result && state.baseball.result !== lastBaseballResult) {
          if (!state.baseball.call || state.baseball.result === 'out') baseballAnnouncer?.announce(state.baseball.result);
          if (state.baseball.result === "homeRun" || state.baseball.result === "grandSlam") {
            playBaseballCue("homeRun", effectsVolume);
          } else if (state.baseball.result === "strike" || state.baseball.result === "out" || state.baseball.result === "doublePlay") {
            playBaseballCue(state.baseball.result === "strike" ? "strike" : "out", effectsVolume);
          } else if (state.baseball.result === "ball") playBaseballCue("ball", effectsVolume);
          else if (["single", "double", "triple", "sacrifice"].includes(state.baseball.result))
            playBaseballCue("score", effectsVolume);
        }
        lastBaseballResult = state.baseball?.result;
        lastBaseballPhase = state.baseball?.phase;
        if (baseballEffects) {
          const sounds=engine.drainBaseballSounds?.() ?? []
          if (presentation?.takeStepSound()) sounds.push({kind:'step',strength:.38})
          baseballEffects.update(sounds,mix.current,pause.current || replaying.current)
        }
        if (state.bowling) {
          const preparing=state.bowling.held;
          if (preparing && pause.current) engine.act(state.activePlayer,{kind:'bowl-cancel',power:0,aim:0,spin:0});
          const canDeliver=(preparing || state.bowling.phase==='aim')&&!pause.current;
          room.setBowlingTurn(canDeliver?config.players[state.activePlayer]?.id:undefined);
          bowlingAudio?.update(engine.drainBowlingSounds?.()??[],{speed:state.bowling.rollSpeed,contact:state.bowling.rollingContact,
            slip:state.bowling.rollingSlip,ball:state.entities.find(e=>e.kind==='ball'),listener:renderer.bowlingListener()},
            mix.current,pause.current||replaying.current);
        }
        if (audio) audio.update(pause.current ? [] : state.fight ? ringVoice : (engine.drainCourtEvents?.() ?? engine.drainTennisEvents?.() ?? []),mix.current,pause.current || replaying.current);
        ringVoice.length = 0;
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
        let displayed = replaying.current && history.length ? history[replayIndex] : state;
        let cover = displayed.baseball?.resetFade ?? 0
        if (state.baseball && !replaying.current) {
          cover=Math.max(cover,1-(now-startAt)/350)
          if (!state.finished) previousPlay=state
          else {
            endAt ||= now
            const elapsed=now-endAt
            cover=Math.max(0,Math.min(1,(elapsed-750)/300,(1510-elapsed)/350))
            if(elapsed<1060 && previousPlay) {
              const owner=state.baseball.possession
              displayed={...previousPlay,entities:previousPlay.entities.map(e=>
                e.id==='ball'?state.entities[0]:e.id===owner?{...e,baseballGlove:state.entities[0],action:'field-catch'}:e)}
            }
          }
        }
        // The paused arena is behind the calibration panel. Keep sampling
        // motion at full rate without repainting two static views each tick.
        if(!pause.current||!cameraOn.current||replaying.current||now-lastDraw>=160){
          renderer.render(displayed, dt, diagnostics.current, split.current);
          lastDraw=now;
        }
        const court = arena.current;
        if (court && court.dataset.courtLayout !== renderer.courtLayout)
          court.dataset.courtLayout = renderer.courtLayout;
        const view = state.tennis?.presentation;
        const call = view?.bounceCall ?? state.volleyball?.out;
        const inPlay = view?.inPlay ?? state.volleyball?.inPlay ?? state.bowling?.inPlay;
        if (bowlingFade.current) bowlingFade.current.style.opacity=String(displayed.bowling?.resetFade??0);
        if (tennisFade.current)
          tennisFade.current.style.opacity = String(displayed.baseball ? cover : replaying.current ? 0 : (view?.resetFade ?? state.volleyball?.fade ?? 0)*.62);
        tennisCalls.current.forEach((marker, index) => {
          if (!marker) return;
          const pin = call && !replaying.current ? renderer.tennisPoint(call.at,index) : undefined;
          marker.hidden = !pin;
          if (pin) {
            marker.dataset.call = call!.kind;
            marker.dataset.edge = pin.x < 17 ? "left" : pin.x > 83 ? "right" : "";
            marker.style.left = pin.x + "%";
            marker.style.top = pin.y + "%";
          } else delete marker.dataset.call;
        });
        if (now - shown > 95 || shownInPlay !== inPlay) {
          shownInPlay = inPlay;
          setFrame(state);
          shown = now;
        }
        if (!pause.current && !state.fight && state.event && state.event.id !== eventId) {
          eventId = state.event.id;
          const {player,cue,call}=state.event
          if(cue){
            if(player!==undefined&&config.players[player])room.sendSportContact(config.players[player].id,19)
            arcadeSound(cue,mix.current.announcer ? call : undefined)
          }
          if (bowlingAudio) {
            if (state.event.kind==="win" && state.winner!==undefined)
              bowlingAudio.announce(state.winner===focus?"win":"lose");
            else if (state.bowling?.call) bowlingAudio.announce(state.bowling.call);
          } else if (!cue && !audio && config.sport !== "baseball") playTone(state.event.kind);
        }
        if (state.finished && !done) {
          done = true;
          setFrame(state);
          baseballAnnouncer?.announce(state.winner === focus ? "win" : "lose");
          finishRef.current(state, elapsed);
          room.setGame(null, "result");
        }
        baseballAnnouncer?.update(mix.current.announcer, pause.current || replaying.current);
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
        audio?.dispose();
        bowlingAudio?.dispose();
        baseballAnnouncer?.dispose();
        baseballEffects?.dispose();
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
  }, [config, room, low, repeat, sport, advanced, beach, bowling, focusSlot, otherSlot]);
  function restart() {
    setReplay(false);
    setPaused(false);
    setError(false);
    setFrame(undefined);
    setRepeat((r) => r + 1);
  }
  const bounceMarker = (pane: number) => (
    <div ref={element => { tennisCalls.current[pane] = element; }} className="tennis-bounce-call"
      data-testid={pane === 0 ? "tennis-bounce-call" : "tennis-bounce-call-2"} hidden aria-hidden="true">
      <span data-label="out">OUT</span>
      <span data-label="doubleBounce">2nd Bounce</span>
    </div>
  );
  const tennisResult = (player: number) => frame?.finished && !replay && (
    <div className="tennis-result-card" role="status">
      <strong>{(beach ? frame.volleyball?.winner===player%2 : tennisResultWon(frame,player)) ? t("VICTORIA","VICTORY") : t("DERROTA","DEFEAT")}</strong>
      <span>{frame.scores.slice(0,2).map(s=>s.value.split(" · ")[0]).join(" – ")}</span>
    </div>
  );
  const canUseAction = (kind: string) => {
    if (bowling) return frame?.activePlayer === local && frame.bowling?.phase === "aim";
    if (config.sport !== "baseball" || !frame?.baseball?.scoreboard) return true;
    const batterIndex = frame.baseball.scoreboard.half === "top" ? 0 : 1;
    const isBatter = local === batterIndex;
    const isPitchAction = kind === "pitch";
    if (frame.baseball.phase === "ready") return !isBatter && isPitchAction;
    if (frame.baseball.phase === "pitch") return isBatter && !isPitchAction;
    return false;
  };
  return (
    <main className="game-shell" data-immersive={immersive} data-touch={showTouch}>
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
          {immersive && local>=0 && !frame?.finished && <button className="btn quiet" aria-pressed={showTouch} onClick={()=>setShowTouch(!showTouch)}>{t("Controles","Controls")}</button>}
          <button className="icon-btn" onClick={toggleScreen} aria-label={immersive?t("Salir de pantalla completa","Exit fullscreen"):t("Pantalla completa","Fullscreen")}>
            {immersive?<Minimize size={18}/>:<Maximize size={18}/>}
          </button>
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
      <div ref={arena} className="arena-wrap" data-split={splitCourt} data-combat-split={combat&&splitCourt} data-testid="match-arena">
        <canvas
          ref={canvas}
          aria-label={t("Escenario deportivo", "Sports arena")}
        />
        {camera.overlay}
        {!manualPause&&!frame?.finished&&<StartSignal gate={gate} lang={lang} prompt={camera.notice}/>}
        {bowling && <div ref={bowlingFade} className="bowling-reset-fade" aria-hidden="true" data-testid="bowling-reset-fade"/>}
        {(advanced || config.sport === "baseball") && <div ref={tennisFade} className={config.sport==="baseball"?"baseball-curtain":"tennis-reset-fade"} aria-hidden="true"/>}
        {frame?.tennis?.presentation && <TennisScoreboard score={frame.tennis.presentation}
          hidden={frame.tennis.presentation.inPlay || replay} lang={lang}
          training={config.mode === "training" ? frame.scores[2]?.value : undefined}/>}
        {frame?.bowling && !replay && <BowlingScoreboard data={frame.bowling} active={frame.activePlayer} lang={lang}/>}
        {frame?.volleyball && <VolleyballScoreboard frame={frame} lang={lang} hidden={frame.volleyball.inPlay||replay}/>}
        {frame?.baseball?.scoreboard && !replay && (
          <div className="baseball-scoreboard" data-compact={frame.baseball.phase === "pitch" || frame.baseball.phase === "flight"}
            aria-label={t("Marcador de béisbol", "Baseball scoreboard")}>
            <div className="baseball-scoreline">
              {frame.scores.map((score, index) => (
                <span key={index}><AvatarPortrait character={score.character} name={score.label}/>
                  <b>{score.label}</b><strong>{score.value}</strong></span>
              ))}
            </div>
            <div className="baseball-count">
              {t("Entrada", "Inning")} {frame.baseball.scoreboard.inning}
              {frame.baseball.scoreboard.half === "top" ? " ↑" : " ↓"}
              <span title={t("Turno al bate · carreras impulsadas","Batting order · runs batted in")}>#{frame.baseball.battingOrder} · {frame.baseball.rbi} RBI</span>
              <span>B {frame.baseball.scoreboard.balls}</span>
              <span>S {frame.baseball.scoreboard.strikes}</span>
              <span>O {frame.baseball.scoreboard.outs}</span>
            </div>
            <div className="baseball-bases" aria-label={t("Corredores en bases", "Runners on base")}>
              {[2, 1, 0].map((index) => (
                <span key={index} data-occupied={frame.baseball!.scoreboard!.bases[index] ? "true" : "false"}
                  aria-label={t(`Base ${index + 1} ${frame.baseball!.scoreboard!.bases[index] ? "ocupada" : "vacía"}`,
                    `Base ${index + 1} ${frame.baseball!.scoreboard!.bases[index] ? "occupied" : "empty"}`)}>
                  {index + 1}
                </span>
              ))}
            </div>
          </div>
        )}
        {!!frame?.baseball?.runsShown && <span className="baseball-speed">+{frame.baseball.runsShown} {frame.baseball.runsShown===1?t("CARRERA","RUN"):t("CARRERAS","RUNS")}</span>}
        {frame?.baseball?.pitchSpeed && !frame.baseball.diamond && frame.baseball.phase === "dead" && (
          <span className="baseball-speed">{frame.baseball.pitchSpeed} km/h</span>
        )}
        {frame?.baseball?.result && !frame.baseball.diamond && (frame.baseball.phase === "dead" || frame.baseball.phase === "home-run") && (
          <div className={`baseball-callout ${frame.baseball.result === "grandSlam" ? "grand-slam" : ""}`}
            data-result={frame.baseball.result} role="status" aria-live="polite">
            {frame.baseball.call ? t(frame.baseball.call.es,frame.baseball.call.en) : ({
              strike: t("STRIKE", "STRIKE"), foul: t("FOUL", "FOUL"), ball: t("BALL", "BALL"),
              walk: t("WALK", "WALK"), out: t("OUT", "OUT"), doublePlay: t("DOUBLE PLAY!", "DOUBLE PLAY!"),
              sacrifice: t("SACRIFICE!", "SACRIFICE!"), single: t("SINGLE", "SINGLE"),
              double: t("DOUBLE", "DOUBLE"), triple: t("TRIPLE", "TRIPLE"),
              homeRun: t("HOME RUN!", "HOME RUN!"), grandSlam: t("GRAND SLAM!", "GRAND SLAM!"),
            })[frame.baseball.result]}
            {frame.baseball.safeBase && (
              <small className="baseball-safe">
                SAFE · {frame.baseball.safeBase === 4 ? t("Plato", "Home") : "Base " + frame.baseball.safeBase}
              </small>
            )}
          </div>
        )}
        {splitCourt && !combat && <div className="tennis-split-hud">
          {panels.map((player,index) => (
            <section key={index} className="tennis-pane" aria-label={t("Vista de ", "View for ")+player.name}>
              <span className="tennis-pane-name"><i style={{background:player.color}}/>{player.name}</span>
              {bounceMarker(index)}
              {tennisResult(player.side)}
            </section>
          ))}
        </div>}
        {advanced && !splitCourt && bounceMarker(0)}
        {frame?.fight && !replay && <RingScore frame={frame} lang={lang}/>}
        {frame && !frame.fight && !frame.tennis?.presentation && !frame.volleyball && !frame.bowling && !frame.baseball && (
          <div className="game-scores">
            {frame.scores.map((s, i) => (
              <div key={i}>
                <span><AvatarPortrait character={s.character} name={s.label}/> {s.label}</span>
                <b>{s.value}</b>
                {frame.golf && <span>{frame.golf.card[i].map(n=>n||'–').join(' · ')}</span>}
              </div>
            ))}
          </div>
        )}
        {frame?.table && <div className="table-call" data-point={frame.table.point}>
          <strong>{frame.table.serving ? frame.status[lang] : frame.hint[lang]}</strong>
        </div>}
        {frame?.golf&&<div className="links-meter">
          <strong>{frame.golf.club[lang]} · {frame.view==='flight'?t('Vuelo','Flight'):frame.golf.armed?t('Preparado','Armed'):t('Práctica','Practice')}</strong>
          <progress value={frame.golf.power} max={1}/>
          <small>{Math.round(frame.golf.power*100)}% · {frame.golf.wind>0?'→':'←'} {Math.abs(frame.golf.wind)} m/s²</small>
        </div>}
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
        {advanced && !splitCourt && tennisResult(focusSlot)}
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
      {camera.diagnostics}
      {details && !replay && frame?.bowling && <BowlingDiagnostics data={frame.bowling} lang={lang}/>}
      {details && !replay && frame?.volleyball && <VolleyballDiagnostics data={frame.volleyball} entities={frame.entities} lang={lang}/>}
      {details && !replay && frame?.tennis && <TennisDiagnostics data={frame.tennis} peers={room.getSnapshot()} players={config.players} lang={lang}/>}
      {details && !replay && frame?.baseball?.diagnostics && (
        <div className="game-diagnostics" aria-label={t("Diagnóstico de béisbol", "Baseball diagnostics")}>
          <strong>{t("Bateo", "Batting")}</strong>
          {frame.baseball.diagnostics.pitch && (() => {
            const pitch = frame.baseball.diagnostics.pitch;
            const stage = pitch.stage === "windup" ? t("Preparación", "Windup") : pitch.stage === "released" ? t("Liberado", "Released") : t("En espera", "Ready");
            return <span data-testid="baseball-pitch-diagnostics" data-stage={pitch.stage}>
              {stage} {pitch.reason} · {t("Dirección", "Aim")} {pitch.aim.toFixed(2)} · {t("Altura", "Loft")} {pitch.loft.toFixed(2)} · {t("Potencia", "Power")} {pitch.power.toFixed(2)} · {t("Giro", "Spin")} {pitch.spin.toFixed(2)}
            </span>;
          })()}
          <span>
            {frame.baseball.diagnostics.sensor
              ? `ω ${Math.hypot(frame.baseball.diagnostics.sensor.angularVelocity.x, frame.baseball.diagnostics.sensor.angularVelocity.y, frame.baseball.diagnostics.sensor.angularVelocity.z).toFixed(1)} rad/s · a ${Math.hypot(frame.baseball.diagnostics.sensor.acceleration.x, frame.baseball.diagnostics.sensor.acceleration.y, frame.baseball.diagnostics.sensor.acceleration.z).toFixed(1)} m/s²`
              : t("Sin lectura reciente del mando", "No recent controller sample")}
          </span>
          {frame.baseball.diagnostics.bat && (
            <span>
              {t("Bate", "Bat")} {frame.baseball.diagnostics.bat.speed.toFixed(1)} m/s · {t("sweet spot", "sweet spot")} {frame.baseball.diagnostics.bat.sweetSpot.x.toFixed(2)}, {frame.baseball.diagnostics.bat.sweetSpot.y.toFixed(2)}, {frame.baseball.diagnostics.bat.sweetSpot.z.toFixed(2)}
            </span>
          )}
          {frame.baseball.contact && (
            <span>
              {t("Contacto", "Contact")} {frame.baseball.contact.speed.toFixed(1)} m/s · {t("calidad", "quality")} {Math.round(frame.baseball.contact.quality * 100)}% · {t("dirección", "bearing")} {frame.baseball.contact.bearing.toFixed(2)}
            </span>
          )}
          <span>{t("Último fallo", "Last miss")}: {frame.baseball.diagnostics.lastMiss ?? t("ninguno", "none")}</span>
        </div>
      )}
      {bowling && frame && !frame.finished && (
        <p className="bowl-turn">
          <strong>{t("Turno de ", "Up next: ")}{frame.bowling?.player}</strong>
          {frame.bowling?.cpu && <span> · {t("Rival de IA", "AI opponent")}</span>}
        </p>
      )}
      {frame && (
        <div className="game-status" aria-live="polite">
          <strong>{frame.status[lang]}</strong>
          <span>{frame.hint[lang]}</span>
        </div>
      )}
      {local >= 0 && frame && !frame.finished && (
        <div className="touch-panel">
          {bowling && <BowlingAim lang={lang} disabled={paused||frame.activePlayer!==local||frame.bowling?.phase!=="aim"}
            onAdjust={action=>handler.current(local,action)}/>}
          <div className="touch-ranges">
            {(
              [
                [t("Potencia", "Power"), power, setPower, 0],
                [t("Dirección", "Aim"), aim, setAim, -1],
                [t("Efecto", "Spin"), spin, setSpin, -1],
              ] as const
            ).filter((_,i)=>frame.fight?i!==2:!i || frame.baseball?.phase!=="ready").map(([label, value, set, min]) => (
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
          {config.sport === "baseball" && frame.baseball?.phase!=="ready" && (
            <label className="baseball-loft">
              {t("Elevación del bateo", "Bat lift")}
              <input type="range" min="-1" max="1" step=".01" value={loft} onChange={(e) => setLoft(+e.target.value)} />
            </label>
          )}
          <div className="touch-actions">
            {sport.actions.map((kind, i) => (
              <button
                className={"btn " + (i === 0 ? "dark" : "outline")}
                key={kind}
                disabled={paused||!canUseAction(kind)}
                onClick={() =>
                  handler.current(local, { kind, power, aim, spin, loft: config.sport === "baseball" ? loft : undefined })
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
              {frame.volleyball?.winner !== undefined
                ? t("Victoria de ", "Winner: ") + frame.scores[frame.volleyball.winner].label
                : frame.winner === undefined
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
      {(manualPause||disconnected) && (
        <Modal
          title={t("Partida en pausa", "Match paused")}
          lang={lang}
          close={() => setPaused(false)}
        >
          <div className="stack">
            {disconnected && <p role="status">{gate.missing?.name} · {t("Se ha perdido la señal. Si no vuelve, reconecta el mando desde Gestionar mandos.", "Signal lost. If it does not return, reconnect via Manage controllers.")}</p>}
            {gate.waiting&&<strong>{t("La partida espera a todos los jugadores.","Waiting for all players.")}</strong>}
            {camera.settings}
            {(advanced || bowling || config.sport === "baseball") && <TennisAudioControls lang={lang} mix={tennisMix} change={setTennisMix} bowling={bowling}/>}
            <button className="btn dark full" disabled={!!disconnected} onClick={() => setPaused(false)}>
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
