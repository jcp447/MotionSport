import {
  lazy,
  Suspense,
  useEffect,
  useState,
  useSyncExternalStore,
} from "react";
import {
  Activity,
  ArrowRight,
  ArrowUpRight,
  BookOpen,
  ChevronRight,
  CircleCheck,
  Gamepad2,
  Globe,
  HelpCircle,
  Menu,
  Play,
  ScanLine,
  Settings2,
  Smartphone,
  Trophy,
  UsersRound,
  Wifi,
  Zap,
} from "lucide-react";
import {
  art,
  getSport,
  names,
  sports,
  tr,
  type Category,
  type Sport,
} from "./core/catalog";
import type { GameConfig, GameFrame, Lang, Player } from "./core/types";
import {
  readMatches,
  readPref,
  saveMatch,
  setPref,
  type MatchRecord,
} from "./core/storage";
import { playTone, soundEnabled, unlockSound } from "./core/audio";
import { defaultTennisMix } from "./audio/tennisMix";
import { TennisAudioControls } from "./ui/TennisAudioControls";
import { HostRoom } from "./net/host";
import { Modal } from "./ui/Modal";
import { Setup } from "./ui/Setup";
import { Help } from "./ui/Help";
import { Match } from "./ui/Match";
const Controller = lazy(() => import("./controller/Controller"));
const Pairing = lazy(() =>
  import("./net/Pairing").then((m) => ({ default: m.HostPairing })),
);
const colors = ["#79a57f", "#c95f55", "#7179be", "#d28c36", "#36878a"];
const defaultProfile: Player = { id: "local", name: "", color: colors[0] };
const isController = () => /^#(?:join=|controller)/.test(location.hash);
const categories: Category[] = ["all", "racket", "precision", "team", "combat"];
type Panel = "pair" | "help" | "history" | "settings" | "cup" | null;

export default function App() {
  const [lang, setLang] = useState<Lang>(() => readPref("lang", "es"));
  const [mode, setMode] = useState(isController),
    [panel, setPanel] = useState<Panel>(null),
    [menu, setMenu] = useState(false),
    [category, setCategory] = useState<Category>("all");
  const [profile, setProfile] = useState(() =>
    readPref("profile", defaultProfile),
  );
  const [low, setLow] = useState(() => readPref("low", false)),
    [audio, setAudio] = useState(() => readPref("audio", true)),
    [offline, setOffline] = useState(false);
  const [tennisMix, setTennisMix] = useState(() => readPref("tennisMix",defaultTennisMix));
  const [room] = useState(() => new HostRoom()),
    peers = useSyncExternalStore(room.subscribe, room.getSnapshot);
  const [sport, select] = useState<Sport | null>(null),
    [config, setConfig] = useState<GameConfig | null>(null);
  const [cup, setCup] = useState<{
    events: Sport[];
    index: number;
    wins: Record<string, number>;
  } | null>(null);
  const [records, setRecords] = useState<MatchRecord[]>([]),
    [storageError, setStorageError] = useState(false);
  const t = (es: string, en: string) => (lang === "es" ? es : en);
  const connected = peers.filter((p) => p.connected).length;
  const player = {
    ...profile,
    name: profile.name.trim() || t("Jugador local", "Local player"),
  };
  function goController() {
    setMode(true);
    setPanel(null);
    history.replaceState(null, "", "#controller");
  }
  function home() {
    setMode(false);
    setConfig(null);
    setCup(null);
    setPanel(null);
    if (isController())
      history.replaceState(null, "", location.pathname + location.search);
  }
  useEffect(() => {
    const change = () => setMode(isController());
    window.addEventListener("hashchange", change);
    return () => {
      window.removeEventListener("hashchange", change);
      room.close();
    };
  }, [room]);
  useEffect(() => {
    document.documentElement.lang = lang;
    setPref("lang", lang);
  }, [lang]);
  useEffect(() => {
    setPref("profile", profile);
  }, [profile]);
  useEffect(() => {
    setPref("low", low);
  }, [low]);
  useEffect(() => {
    setPref("audio", audio);
    soundEnabled(audio);
  }, [audio]);
  useEffect(() => { setPref("tennisMix",tennisMix); }, [tennisMix]);
  useEffect(() => {
    if ("serviceWorker" in navigator)
      void navigator.serviceWorker.ready.then(() => setOffline(true));
    void readMatches()
      .then(setRecords)
      .catch(() => setStorageError(true));
  }, []);
  const [pendingUpdate, setPendingUpdate] = useState<ServiceWorker | null>(null);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    let active = true;
    const container = navigator.serviceWorker;
    async function check() {
      if (!active || document.hidden) return;
      let registration = await container.getRegistration();
      const recovery = container.controller?.scriptURL.match(/\/recovery-sw-([a-f0-9]+)\.js$/);
      if (recovery) {
        // A recovery worker has an immutable URL. Check the regular update channel for newer builds.
        const canonical = new URL('sw.js', document.baseURI);
        const next = await fetch(canonical, { cache: 'reload' })
          .then(response => response.ok ? response.text() : '')
          .then(script => script.match(/const revision = '([a-f0-9]+)'/)?.[1])
          .catch(() => undefined);
        if (next && next !== recovery[1]) registration = await container.register(canonical).catch(() => registration);
      }
      await registration?.update().catch(() => {});
      if (active) setPendingUpdate(container.controller ? registration?.waiting ?? null : null);
    }
    void check();
    const timer = window.setInterval(() => void check(), 30_000);
    document.addEventListener("visibilitychange", check);
    return () => {
      active = false;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", check);
    };
  }, []);
  function applyUpdate() {
    navigator.serviceWorker.addEventListener("controllerchange", () => location.reload(), { once: true });
    pendingUpdate?.postMessage({ type: "activate-update" });
  }
  function openSport(s: Sport) {
    unlockSound();
    playTone("select");
    select(s);
  }
  function start(c: GameConfig) {
    unlockSound();
    playTone("select");
    setPanel(null);
    select(null);
    setConfig(c);
    if (c.mode === "tournament")
      setCup({
        events: [
          getSport(c.sport),
          ...sports
            .filter((s) => s.id !== c.sport && s.max >= c.players.length)
            .slice(0, 2),
        ],
        index: 0,
        wins: {},
      });
  }
  function finish(frame: GameFrame, seconds: number) {
    if (!config) return;
    const result = {
      id: crypto.randomUUID(),
      at: Date.now(),
      sport: config.sport,
      mode: config.mode,
      difficulty: config.difficulty,
      players: config.players,
      winner: frame.winner,
      scores: frame.scores,
      seconds,
    };
    setRecords((old) => [result, ...old]);
    void saveMatch(result).catch(() => setStorageError(true));
    if (frame.winner !== undefined) {
      const id = config.players[frame.winner]?.id ?? "ai";
      setCup(
        (old) =>
          old && {
            ...old,
            wins: { ...old.wins, [id]: (old.wins[id] ?? 0) + 1 },
          },
      );
    }
  }
  function nextEvent() {
    if (!config || !cup) return;
    const next = cup.events[cup.index + 1];
    if (!next) {
      setPanel("cup");
      return;
    }
    setCup({ ...cup, index: cup.index + 1 });
    setConfig({
      ...config,
      sport: next.id,
      doubles:
        (next.id === "tennis" || next.id === "badminton") &&
        config.players.length > 2,
    });
  }
  const unlocked =
    records.filter(
      (r) => r.winner !== undefined && r.players[r.winner]?.id === "local",
    ).length >= 3;
  const palette = unlocked ? [...colors, "#ae4a8f", "#79a824"] : colors;
  const nav = (
    <>
      <button
        className="nav-active"
        onClick={() => {
          home();
          setMenu(false);
          document.getElementById("sports")?.scrollIntoView();
        }}
      >
        {t("Deportes", "Sports")}
      </button>
      <button
        onClick={() => {
          setPanel("history");
          setMenu(false);
        }}
      >
        {t("Estadísticas", "Stats")}
      </button>
      <button
        onClick={() => {
          setPanel("help");
          setMenu(false);
        }}
      >
        {t("Cómo jugar", "How to play")}
      </button>
    </>
  );
  return (
    <div className="app">
      {pendingUpdate && !config && !mode && (
        <div className="racket-status" role="status">
          <button className="btn quiet" onClick={applyUpdate}>{t("Actualizar MotionSport", "Update MotionSport")}</button>
        </div>
      )}
      {!mode && (
        <header className="site-header">
          <div className="nav-shell">
            <button className="brand" onClick={home} aria-label="MotionSport">
              <span>
                <Zap size={23} fill="currentColor" />
              </span>
              <strong>
                Motion<span>Sport</span>
              </strong>
            </button>
            {!config && (
              <nav
                aria-label={t("Principal", "Main navigation")}
                className={menu ? "open" : ""}
              >
                {nav}
              </nav>
            )}
            <div className="nav-actions">
              <button
                className="lang-btn"
                onClick={() => setLang(lang === "es" ? "en" : "es")}
                aria-label={t(
                  "Cambiar idioma a inglés",
                  "Switch language to Spanish",
                )}
              >
                <Globe size={17} />
                {lang.toUpperCase()}
              </button>
              {!config && (
                <button
                  className="btn pair-btn"
                  aria-label={t("Vincular mando", "Pair controller")}
                  onClick={() => setPanel("pair")}
                >
                  <ScanLine size={17} />
                  <span className="pair-label">{t("Vincular mando", "Pair controller")}</span>
                  {!!connected && (
                    <span className="connection-count">{connected}</span>
                  )}
                </button>
              )}
              <button
                className="icon-btn mobile-menu"
                aria-label={t("Menú", "Menu")}
                onClick={() => setMenu(!menu)}
              >
                <Menu size={21} />
              </button>
            </div>
          </div>
        </header>
      )}
      {mode ? (
        <Suspense
          fallback={
            <p className="loading">
              {t("Abriendo mando…", "Opening controller…")}
            </p>
          }
        >
          <Controller lang={lang} onExit={home} />
        </Suspense>
      ) : config ? (
        <Match
          key={config.sport}
          {...{ config, lang, room, low, finish }}
          tennisMix={tennisMix}
          setTennisMix={setTennisMix}
          exit={home}
          pair={() => setPanel("pair")}
          next={cup ? nextEvent : undefined}
        />
      ) : (
        <>
          <main className="home-shell">
            <section
              className="hero"
              aria-labelledby="cover-title"
              style={{
                backgroundImage:
                  "linear-gradient(90deg,rgba(13,44,32,.95) 0%,rgba(16,54,40,.87) 25%,rgba(18,64,47,.39) 51%,transparent 73%),url(" +
                  art("hero") +
                  ")",
              }}
            >
              <div className="hero-content">
                <div className="hero-kicker">
                  <span />
                  {t("CLUB DEPORTIVO LOCAL", "LOCAL SPORTS CLUB")}
                </div>
                <h1 id="cover-title">
                  {t("EL JUEGO", "GET INTO")}
                  <br />
                  {t("EN ", "THE ")}
                  <em>{t("MOVIMIENTO", "GAME")}</em>
                </h1>
                <p>
                  {t(
                    "Tu tablet es la consola. Tu móvil, el mando. Ocho deportes para jugar en casa.",
                    "Your tablet is the console. Your phone is the controller. Eight sports to play at home.",
                  )}
                </p>
                <div className="hero-actions">
                  <button
                    className="btn lime"
                    onClick={() => openSport(sports[0])}
                  >
                    <Play size={16} fill="currentColor" />
                    {t("Partida rápida", "Quick play")}
                  </button>
                  <button className="btn glass" onClick={goController}>
                    <Smartphone size={17} />
                    {t("Usar como mando", "Use as controller")}
                  </button>
                </div>
              </div>
            </section>
            <section id="sports" className="sports-section">
              <div className="section-head">
                <div>
                  <h2>{t("Elige tu deporte", "Choose your sport")}</h2>
                  <p>
                    {t(
                      "Entra en la pista en solitario o reúne a tu equipo.",
                      "Hit the court solo or bring your team together.",
                    )}
                  </p>
                </div>
                <div
                  className="category-list"
                  role="group"
                  aria-label={t("Filtrar deportes", "Filter sports")}
                >
                  {categories.map((c) => (
                    <button
                      key={c}
                      aria-pressed={category === c}
                      onClick={() => setCategory(c)}
                    >
                      {tr(lang, names[c])}
                    </button>
                  ))}
                </div>
              </div>
              <div className="sport-grid">
                {sports
                  .filter((s) => category === "all" || category === s.category)
                  .map((s) => (
                    <button
                      key={s.id}
                      className="sport-card"
                      aria-label={tr(lang, s.name)}
                      onClick={() => openSport(s)}
                    >
                      <div className="card-art" style={{ background: s.color }}>
                        <img
                          src={art(s.id)}
                          alt=""
                          loading={sports.indexOf(s) < 4 ? "eager" : "lazy"}
                        />
                        <span className="sport-tag">
                          {tr(lang, names[s.category])}
                        </span>
                        <span className="card-arrow">
                          <ArrowUpRight size={20} />
                        </span>
                      </div>
                      <div className="card-copy">
                        <h3>{tr(lang, s.name)}</h3>
                        <span>
                          <UsersRound size={15} />
                          1–{s.max} {t("jugadores", "players")}
                        </span>
                      </div>
                    </button>
                  ))}
              </div>
            </section>
            <section className="link-strip">
              <span className="link-icon">
                <Gamepad2 size={26} />
              </span>
              <div>
                <h2>
                  {t("Vincula tu primer mando", "Pair your first controller")}
                </h2>
                <p>
                  {t(
                    "Usa un teléfono en la misma red Wi-Fi que la consola.",
                    "Use a phone on the same Wi-Fi network as your console.",
                  )}
                </p>
              </div>
              <button className="btn dark" onClick={() => setPanel("pair")}>
                <ScanLine size={16} />
                {t("Abrir sala", "Open room")}
                <ArrowRight size={16} />
              </button>
            </section>
          </main>
          <footer className="footer">
            <div>
              <strong>MotionSport</strong>
              <span>
                <Wifi size={14} />
                {offline
                  ? t("Lista sin conexión", "Offline ready")
                  : t("Juego local", "Local play")}
              </span>
            </div>
            <div>
              <button onClick={() => setPanel("settings")}>
                <Settings2 size={17} />
                {t("Ajustes", "Settings")}
              </button>
              <button onClick={() => setPanel("help")}>
                <HelpCircle size={17} />
                {t("Ayuda e instalación", "Help and installation")}
              </button>
            </div>
          </footer>
        </>
      )}
      {mode && (
        <button
          className="controller-language"
          onClick={() => setLang(lang === "es" ? "en" : "es")}
        >
          <Globe size={16} /> {lang === "es" ? "English" : "Español"}
        </button>
      )}
      {sport && (
        <Setup
          sport={sport}
          lang={lang}
          peers={peers}
          profile={player}
          close={() => select(null)}
          start={start}
        />
      )}
      {panel === "pair" && (
        <Suspense
          fallback={
            <p className="loading">{t("Abriendo sala…", "Opening room…")}</p>
          }
        >
          <Pairing room={room} lang={lang} onClose={() => setPanel(null)} />
        </Suspense>
      )}
      {panel === "help" && (
        <Modal
          title={t("Cómo jugar", "How to play")}
          lang={lang}
          close={() => setPanel(null)}
        >
          <Help lang={lang} />
        </Modal>
      )}
      {panel === "settings" && (
        <Modal
          title={t("Ajustes", "Settings")}
          lang={lang}
          close={() => setPanel(null)}
        >
          <div className="stack">
            <label className="field">
              {t("Nombre en la consola", "Console player name")}
              <input
                maxLength={24}
                placeholder={player.name}
                value={profile.name}
                onChange={(e) =>
                  setProfile({ ...profile, name: e.target.value })
                }
              />
            </label>
            <fieldset>
              <legend>{t("Color del jugador", "Player color")}</legend>
              <div className="swatches">
                {palette.map((c) => (
                  <button
                    key={c}
                    aria-label={c}
                    aria-pressed={profile.color === c}
                    style={{ background: c }}
                    onClick={() => setProfile({ ...profile, color: c })}
                  >
                    {profile.color === c && <CircleCheck size={19} />}
                  </button>
                ))}
              </div>
              <p className="field-note">
                {unlocked
                  ? t(
                      "Paleta de campeón desbloqueada",
                      "Champion palette unlocked",
                    )
                  : t(
                      "Gana tres partidas con el jugador local para desbloquear dos colores.",
                      "Win three matches with the local player to unlock two colors.",
                    )}
              </p>
            </fieldset>
            <label className="toggle-row">
              {t("Sonido", "Sound")}
              <input
                type="checkbox"
                checked={audio}
                onChange={(e) => setAudio(e.target.checked)}
              />
            </label>
            <label className="toggle-row">
              {t("Calidad gráfica reducida", "Reduced graphics quality")}
              <input
                type="checkbox"
                checked={low}
                onChange={(e) => setLow(e.target.checked)}
              />
            </label>
            <TennisAudioControls lang={lang} mix={tennisMix} change={setTennisMix}/>
          </div>
        </Modal>
      )}
      {panel === "history" && (
        <Modal
          title={t("Estadísticas del club", "Club stats")}
          lang={lang}
          close={() => setPanel(null)}
        >
          <div className="stat-summary">
            <span>
              <Activity size={18} />
              {records.length} {t("partidas", "matches")}
            </span>
            <span>
              <Trophy size={18} />
              {
                records.filter(
                  (r) => r.winner !== undefined && r.players[r.winner],
                ).length
              }{" "}
              {t("victorias humanas", "human wins")}
            </span>
          </div>
          {storageError && (
            <p role="status">
              {t(
                "El almacenamiento local no está disponible.",
                "Local storage is unavailable.",
              )}
            </p>
          )}
          {records.length === 0 ? (
            <p className="empty">
              <BookOpen size={22} />
              {t(
                "Tus partidas completadas aparecerán aquí.",
                "Completed matches will appear here.",
              )}
            </p>
          ) : (
            <div className="record-list">
              {records.slice(0, 40).map((r) => (
                <details key={r.id}>
                  <summary>
                    <span>{tr(lang, getSport(r.sport).name)}</span>
                    <time dateTime={new Date(r.at).toISOString()}>
                      {new Date(r.at).toLocaleDateString(lang)}
                    </time>
                    <ChevronRight size={16} />
                  </summary>
                  <p>
                    {r.players.map((p) => p.name).join(" · ")} ·{" "}
                    {Math.round(r.seconds)} s
                  </p>
                  <p>
                    {r.scores.map((s) => s.label + " " + s.value).join(" / ")}
                  </p>
                </details>
              ))}
            </div>
          )}
        </Modal>
      )}
      {panel === "cup" && cup && config && (
        <Modal
          title={t("Clasificación de la copa", "Cup standings")}
          lang={lang}
          close={() => setPanel(null)}
        >
          <ol className="standings">
            {[
              ...config.players,
              { id: "ai", name: "IA / CPU", color: "#808080" },
            ]
              .sort((a, b) => (cup.wins[b.id] || 0) - (cup.wins[a.id] || 0))
              .map((p) => (
                <li key={p.id}>
                  {p.name}
                  <b>{cup.wins[p.id] || 0}</b>
                </li>
              ))}
          </ol>
          <button className="btn dark full" onClick={home}>
            {t("Volver a la consola", "Back to console")}
          </button>
        </Modal>
      )}
    </div>
  );
}
