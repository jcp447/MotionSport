import { AvatarPortrait } from './AvatarPortrait'
import { useState } from "react";
import {
  ArrowRight,
  Dumbbell,
  Gamepad2,
  Medal,
  Play,
  UsersRound,
  Zap,
} from "lucide-react";
import type { Difficulty, GameConfig, Lang, Mode, Player } from "../core/types";
import { art, names, tr, type Sport } from "../core/catalog";
import type { PeerInfo } from "../net/host";
import { Modal } from "./Modal";
export function Setup({
  sport,
  camera,
  lang,
  peers,
  profile,
  close,
  start,
}: {
  sport: Sport;
  camera?: boolean;
  lang: Lang;
  peers: PeerInfo[];
  profile: Player;
  close: () => void;
  start: (c: GameConfig) => void;
}) {
  const [mode, sm] = useState<Mode>("quick"),
    [difficulty, sd] = useState<Difficulty>("normal"),
    [doubles, ss] = useState(false),
    [bowlingCpu, setBowlingCpu] = useState(0),
    [tennisGames, setTennisGames] = useState(6),
    [regularBaseball, setRegularBaseball] = useState(false),
    [baseballInnings, setBaseballInnings] = useState<1|3|5|9>(3),
    [volleyballPoints, setVolleyballPoints] = useState<5|10|15|21>(15),
    [volleyballTogether, setVolleyballTogether] = useState(false),
    [secondBoxer, setSecondBoxer] = useState(false),
    [local, sl] = useState(peers.every((p) => !p.connected));
  const t = (es: string, en: string) => (lang === "es" ? es : en);
  const remotes = peers.filter((p) => p.connected);
  const cameraDuel = sport.id==="boxing" && mode!=="tournament" && local && !remotes.length && camera
  const players:Player[] = [
    ...(local ? [profile] : []),
    ...(cameraDuel && secondBoxer ? [{id:"camera-2",name:t("Jugador 2","Player 2"),color:"#3169ce"}] : []),
    ...remotes.map(({ id, name, color, avatar, character }) => ({ id, name, color, avatar, character })),
  ];
  const fit = players.length > 0 && players.length <= sport.max;
  const isDoubles = sport.id === "tennis" || sport.id === "badminton";
  return (
    <Modal
      title={t("Configurar partida", "Match setup")}
      lang={lang}
      close={close}
    >
      <div className="setup-sport">
        <img src={art(sport.id)} alt="" />
        <div>
          <span className="eyebrow">{tr(lang, names[sport.category])}</span>
          <h3>{tr(lang, sport.name)}</h3>
          <span>
            <UsersRound size={14} />
            1–{sport.max} {t("jugadores", "players")}
          </span>
        </div>
      </div>
      <fieldset>
        <legend>{t("Modo de juego", "Game mode")}</legend>
        <div className="picks modes">
          {(["quick", "training", "tournament"] as const).map((m, i) => {
            const Icon = [Zap, Dumbbell, Medal][i];
            return (
              <button key={m} aria-pressed={mode === m} onClick={() => sm(m)}>
                <Icon size={18} />
                {tr(lang, names[m])}
              </button>
            );
          })}
        </div>
      </fieldset>
      {mode === "tournament" && (
        <p className="field-note">
          {t(
            "Tres pruebas consecutivas. Cada victoria suma un punto a la clasificación de la copa.",
            "Three consecutive events. Each win earns a point in the cup standings.",
          )}
        </p>
      )}
      <fieldset>
        <legend>{t("Dificultad de la IA", "AI difficulty")}</legend>
        <div className="picks">
          {(["easy", "normal", "hard"] as const).map((d) => (
            <button
              key={d}
              aria-pressed={difficulty === d}
              onClick={() => sd(d)}
            >
              {tr(lang, names[d])}
            </button>
          ))}
        </div>
      </fieldset>
      {isDoubles && (
        <label className="toggle-row">
          <span>
            <UsersRound size={16} />{" "}
            {t("Dobles con compañeros de IA", "Doubles with AI teammates")}
          </span>
          <input
            type="checkbox"
            checked={doubles || players.length > 2}
            disabled={players.length > 2}
            onChange={(e) => ss(e.target.checked)}
          />
        </label>
      )}
      <label className="toggle-row">
        <span>
          <Gamepad2 size={17} />
          {t(
            "Jugar con la pantalla de la consola",
            "Play on the console screen",
          )}
        </span>
        <input
          type="checkbox"
          checked={local}
          onChange={(e) => sl(e.target.checked)}
        />
      </label>
      {sport.id==="sword" && <p>{t("Gana dos rondas por puntos o expulsión. Calibra en plano con la punta hacia la consola. Luego gira la pantalla a la izquierda si eres diestro o a la derecha si eres zurdo. Mantén pulsado y cruza la hoja con el corte para bloquear. Deja espacio libre y sujeta bien el móvil.", "Win two rounds by points or ring-out. Calibrate flat with the top toward the console. Turn the screen left for right-handers or right for left-handers. Hold and angle across the cut to parry. Allow space and keep a firm grip.")}</p>}
      {sport.id==="boxing" && <p>{t("Sin móvil, activa la cámara y juega desde la consola. Levanta una mano al ver tu nombre. Deja espacio para golpear al aire.","For hands-free play, enable the camera and play on the console. Raise one hand at your name. Leave room to shadowbox.")}</p>}
      {cameraDuel && <label className="check"><span>{t("Dos jugadores solo con cámara","Two players with camera only")}</span>
        <input type="checkbox" checked={secondBoxer} onChange={e=>setSecondBoxer(e.target.checked)}/>
      </label>}
      {sport.id === "bowling" && mode!=="training" && players.length<4 &&
        <label className="check"><span>{t("Rivales de IA", "AI opponents")}</span>
          <select value={Math.min(bowlingCpu,4-players.length)} onChange={event=>setBowlingCpu(Number(event.target.value))}>
            {Array.from({length:Math.min(3,4-players.length)+1},(_,n)=><option key={n} value={n}>{n}</option>)}
          </select>
        </label>}
      {sport.id === "tennis" && mode !== "training" &&
        <label className="check"><span>{t("Juegos para ganar", "Games to win")}</span>
          <select value={tennisGames} onChange={(event) => setTennisGames(Number(event.target.value))}>
            {[1,2,3,4,5,6].map(games => <option key={games} value={games}>{games}</option>)}
          </select>
        </label>}
      {sport.id === "baseball" && mode !== "training" &&
        <><label className="check"><span>{t("Modalidad", "Format")}</span>
          <select aria-label={t("Modalidad", "Format")} value={regularBaseball ? "regular" : "arcade"} onChange={e=>setRegularBaseball(e.target.value==="regular")}>
            <option value="arcade">Arcade</option>
            <option value="regular">{t("Temporada regular · 9 entradas", "Regular season · 9 innings")}</option>
          </select>
        </label>
        {!regularBaseball && <label className="check"><span>{t("Entradas", "Innings")}</span>
          <select aria-label={t("Entradas", "Innings")} value={baseballInnings} onChange={(e)=>setBaseballInnings(Number(e.target.value) as typeof baseballInnings)}>
            {[1,3,5,9].map(innings=><option key={innings} value={innings}>{innings}</option>)}
          </select>
        </label>}</>}
      {sport.id === "volleyball" && <>
        <label className="check"><span>{t("Puntos para ganar", "Points to win")}</span>
          <select value={volleyballPoints} onChange={(e)=>setVolleyballPoints(Number(e.target.value) as typeof volleyballPoints)}>
            {[5,10,15,21].map(points=><option key={points} value={points}>{points}</option>)}
          </select>
        </label>
        {players.length===2 && <label className="check"><span>{t("Distribución de humanos", "Human team setup")}</span>
          <select value={volleyballTogether ? "together" : "opposed"} onChange={e=>setVolleyballTogether(e.target.value==="together")}>
            <option value="opposed">{t("Enfrentados", "Opposing teams")}</option>
            <option value="together">{t("En el mismo equipo", "Same team")}</option>
          </select>
        </label>}
      </>}
      <div className="lineup">
        {players.map((p) => (
          <span key={p.id}>
            <AvatarPortrait character={p.character} name={p.name}/>
            {p.name}{(sport.id === "tennis" || sport.id === "volleyball" || sport.id === "bowling") && p.avatar && " · " + (p.avatar === "woman" ? t("Mujer", "Woman") : t("Hombre", "Man"))}
          </span>
        ))}
      </div>
      {!fit && (
        <p role="status">
          {players.length === 0
            ? t(
                "Activa el control en pantalla o vincula un mando desde la sala.",
                "Enable the on-screen controls or pair a controller from the room.",
              )
            : t(
                "Este deporte admite menos jugadores. Ajusta la sala o el control en pantalla.",
                "This sport supports fewer players. Adjust the room or the console player.",
              )}
        </p>
      )}
      <button
        className="btn dark full"
        disabled={!fit}
        onClick={() =>
          start({
            sport: sport.id,
            mode,
            difficulty,
            doubles: isDoubles && (doubles || players.length > 2),
            bowlingCpu: sport.id==="bowling" && mode!=="training" ? Math.min(bowlingCpu,4-players.length) : undefined,
            tennisGames: sport.id === "tennis" ? tennisGames : undefined,
            baseballRules: sport.id === "baseball" && regularBaseball ? "regular" : undefined,
            baseballInnings: sport.id === "baseball" ? baseballInnings : undefined,
            volleyballPoints: sport.id === "volleyball" ? volleyballPoints : undefined,
            volleyballTogether: sport.id === "volleyball" && players.length===2 && volleyballTogether,
            players,
          })
        }
      >
        <Play size={16} fill="currentColor" />
        {t("Comenzar partida", "Start match")}
        <ArrowRight size={17} />
      </button>
    </Modal>
  );
}
