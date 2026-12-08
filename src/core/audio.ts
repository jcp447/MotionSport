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
