import type { Difficulty, Mode, Player, SportId } from "./types";
export interface MatchRecord {
  id: string;
  at: number;
  sport: SportId;
  mode: Mode;
  difficulty: Difficulty;
  players: Player[];
  winner?: number;
  scores: { label: string; value: string }[];
  seconds: number;
}
let opening: Promise<IDBDatabase> | undefined;
function database() {
  if (!opening)
    opening = new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("MotionSportClub", 1);
      req.onupgradeneeded = () =>
        req.result.createObjectStore("matches", { keyPath: "id" });
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    }).catch((e) => {
      opening = undefined;
      throw e;
    });
  return opening;
}
export async function saveMatch(record: MatchRecord) {
  const db = await database();
  await new Promise<void>((ok, fail) => {
    const tx = db.transaction("matches", "readwrite");
    tx.objectStore("matches").put(record);
    tx.oncomplete = () => ok();
    tx.onabort = () => fail(tx.error);
  });
}
export async function readMatches(): Promise<MatchRecord[]> {
  const db = await database();
  return new Promise((ok, fail) => {
    const r = db.transaction("matches").objectStore("matches").getAll();
    r.onsuccess = () =>
      ok((r.result as MatchRecord[]).sort((a, b) => b.at - a.at));
    r.onerror = () => fail(r.error);
  });
}
export function readPref<T>(key: string, fallback: T): T {
  try {
    const v = localStorage.getItem("ms-" + key);
    return v === null ? fallback : JSON.parse(v);
  } catch {
    return fallback;
  }
}
export function setPref(key: string, value: unknown) {
  try {
    localStorage.setItem("ms-" + key, JSON.stringify(value));
  } catch {
    /* Private browsing may disable persistent settings. */
  }
}
