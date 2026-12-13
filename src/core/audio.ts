let context: AudioContext | undefined;
let enabled = true;
export function soundEnabled(value: boolean) {
  enabled = value;
}
export function unlockSound() {
  if (!enabled) return;
  try {
    context ??= new AudioContext();
    if (context.state === "suspended") void context.resume().catch(() => {});
  } catch {
    /* Audio is optional. */
  }
}
export function runningSoundContext() {
  return enabled && context?.state === "running" ? context : undefined;
}
export function playTone(kind: "hit" | "score" | "win" | "miss" | "select") {
  if (!enabled || !context || context.state !== "running") return;
  const notes =
    kind === "win"
      ? [392, 494, 587, 784]
      : kind === "score"
        ? [523, 659]
        : kind === "miss"
          ? [160]
          : kind === "hit"
            ? [220]
            : [440];
  const ctx = context;
  notes.forEach((f, i) => {
    const t = ctx.currentTime + i * 0.09;
    const osc = ctx.createOscillator(),
      gain = ctx.createGain();
    osc.type = kind === "hit" ? "triangle" : "sine";
    osc.frequency.setValueAtTime(f, t);
    osc.frequency.exponentialRampToValueAtTime(
      kind === "hit" ? 55 : f * 1.04,
      t + 0.12,
    );
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.095, t + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.17);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.18);
    osc.onended = () => {
      osc.disconnect();
      gain.disconnect();
    };
  });
}

export function playBaseballHit(speed: number, quality: number) {
  if (!enabled || !context || context.state !== "running") return;
  const ctx = context;
  const now = ctx.currentTime;
  const strength = Math.min(1, 0.22 + Math.max(0, speed) * 0.035 + Math.max(0, quality) * 0.22);
  const oscillator = ctx.createOscillator();
  const tone = ctx.createGain();
  oscillator.type = "triangle";
  oscillator.frequency.setValueAtTime(115 + strength * 85, now);
  oscillator.frequency.exponentialRampToValueAtTime(42, now + 0.13);
  tone.gain.setValueAtTime(0.0001, now);
  tone.gain.exponentialRampToValueAtTime(0.18 * strength, now + 0.006);
  tone.gain.exponentialRampToValueAtTime(0.0001, now + 0.16);
  oscillator.connect(tone);
  tone.connect(ctx.destination);
  oscillator.start(now);
  oscillator.stop(now + 0.17);
  oscillator.onended = () => {
    oscillator.disconnect();
    tone.disconnect();
  };

  const frames = Math.floor(ctx.sampleRate * 0.045);
  const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < frames; i++) data[i] = Math.random() * 2 - 1;
  const noise = ctx.createBufferSource();
  const filter = ctx.createBiquadFilter();
  const crack = ctx.createGain();
  noise.buffer = buffer;
  filter.type = "lowpass";
  filter.frequency.setValueAtTime(2100 + strength * 1900, now);
  crack.gain.setValueAtTime(0.0001, now);
  crack.gain.exponentialRampToValueAtTime(0.12 * strength, now + 0.004);
  crack.gain.exponentialRampToValueAtTime(0.0001, now + 0.05);
  noise.connect(filter);
  filter.connect(crack);
  crack.connect(ctx.destination);
  noise.start(now);
  noise.stop(now + 0.055);
  noise.onended = () => {
    noise.disconnect();
    filter.disconnect();
    crack.disconnect();
  };
}

export function playBaseballCue(kind: "pitch" | "strike" | "out" | "ball" | "score" | "homeRun") {
  if (!enabled || !context || context.state !== "running") return;
  const ctx = context;
  const now = ctx.currentTime;
  const notes: Record<typeof kind, number[]> = {
    pitch: [620, 420],
    strike: [330, 220],
    out: [260, 185],
    ball: [420],
    score: [520, 680],
    homeRun: [390, 520, 780],
  };
  notes[kind].forEach((frequency, index) => {
    const start = now + index * .075;
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    oscillator.type = kind === "pitch" ? "triangle" : "sine";
    oscillator.frequency.setValueAtTime(frequency, start);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * (kind === "out" || kind === "strike" ? .72 : 1.18), start + .11);
    gain.gain.setValueAtTime(.0001, start);
    gain.gain.exponentialRampToValueAtTime(kind === "homeRun" ? .08 : .045, start + .008);
    gain.gain.exponentialRampToValueAtTime(.0001, start + .15);
    oscillator.connect(gain);
    gain.connect(ctx.destination);
    oscillator.start(start);
    oscillator.stop(start + .16);
    oscillator.onended = () => { oscillator.disconnect(); gain.disconnect(); };
  });
}

export function speakBaseball(text: "STRIKE!" | "OUT!" | "DOUBLE PLAY!" | "HOME RUN!" | "GRAND SLAM!" | "YOU WIN." | "YOU LOSE.") {
  if (!enabled || typeof window === "undefined" || !("speechSynthesis" in window)) return;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "en-US";
  utterance.rate = 1.04;
  utterance.pitch = 1;
  const voice = window.speechSynthesis.getVoices().find(candidate => candidate.lang.toLowerCase().startsWith("en"));
  if (voice) utterance.voice = voice;
  window.speechSynthesis.cancel();
  window.speechSynthesis.speak(utterance);
}
