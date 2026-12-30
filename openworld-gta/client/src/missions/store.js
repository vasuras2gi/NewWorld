// =====================================================================================
//  Mission store — the player's own missions (IndexedDB, so recorded voices fit), the missions that
//  ship with the game (public/gamepack.json), and what the HUD has to show while one is running.
// =====================================================================================
import { create } from "zustand";
import { animLibrary } from "../animation/AnimationClips";
import { combos } from "../animation/Combos";
import { clean, clipsUsed, stylesUsed, uid } from "./schema";

const DB = "gangster_missions", DONE = "gangster_missions_done";
let dbp = null;
const open = () => dbp || (dbp = new Promise((ok, no) => {
  const r = indexedDB.open(DB, 1);
  r.onupgradeneeded = () => r.result.createObjectStore("missions", { keyPath: "id" });
  r.onsuccess = () => ok(r.result);
  r.onerror = () => { dbp = null; no(r.error); };
}));
const tx = async (mode, fn) => {
  const db = await open();
  return new Promise((ok, no) => { const t = db.transaction("missions", mode), q = fn(t.objectStore("missions")); t.oncomplete = () => ok(q?.result); t.onerror = t.onabort = () => no(t.error); });
};
const readDone = () => { try { return JSON.parse(localStorage.getItem(DONE) || "{}"); } catch { return {}; } };

/** The mission with everything home-made that it needs, ready to travel. */
export function withAssets(m) {
  const own = (id) => id.startsWith("custom_"), out = structuredClone(m), ids = clipsUsed(m);
  out.combos = [...stylesUsed(m)].map((id) => combos.get(id)).filter(Boolean).map((c) => structuredClone(c));
  for (const c of out.combos) for (const id of c.moves) ids.add(id);
  out.clips = [...ids].filter((id) => own(id) && animLibrary.clips[id]).map((id) => structuredClone(animLibrary.clips[id]));
  return out;
}
/** Clips and combos that came with a file. What the player already has under the same name stays. */
export function takeAssets({ clips = [], combos: cs = [] }, keep = false) {
  for (const c of Array.isArray(clips) ? clips : []) {
    if (!c?.id?.startsWith?.("custom_") || !Array.isArray(c.keys) || c.keys.length < 2 || c.keys.some((k) => !k?.pose) || animLibrary.clips[c.id]) continue;
    if (keep) animLibrary.saveClip(c); else animLibrary.clips[c.id] = structuredClone(c);
  }
  for (const c of Array.isArray(cs) ? cs : []) if (!combos.get(c?.id)) combos.add(c, keep);
}

export const useMissions = create((set, get) => ({
  loaded: false,
  missions: [], // made on this computer
  pack: [], // part of the game
  done: readDone(),
  error: "",
  open: false, // the Mission Maker
  editId: null,

  load: async () => {
    if (get().loaded) return;
    let list = [], error = "";
    try { list = await tx("readonly", (s) => s.getAll()); } catch { error = "Browser ne storage band rakha hai: missions save nahi honge. File me export karke rakho."; }
    try {
      const r = await fetch("/gamepack.json"), type = r.headers.get("content-type") || "";
      if (r.ok && type.includes("json")) { const p = await r.json(); takeAssets(p); set({ pack: (p.missions || []).map(clean).filter(Boolean) }); }
    } catch { /* the game has no missions of its own yet */ }
    list = list.map(clean).filter(Boolean);
    list.forEach((m) => takeAssets(m));
    set({ missions: list.sort((a, b) => (b.at || 0) - (a.at || 0)), loaded: true, error });
  },
  save: async (m) => {
    m = { ...m, at: Date.now() };
    set((s) => ({ missions: s.missions.some((x) => x.id === m.id) ? s.missions.map((x) => (x.id === m.id ? m : x)) : [m, ...s.missions] }));
    try { await tx("readwrite", (s) => s.put(structuredClone(m))); set({ error: "" }); return true; } catch { set({ error: "Save nahi hua: browser ka storage bhar gaya ya band hai. File me export kar lo." }); return false; }
  },
  remove: async (id) => {
    set((s) => ({ missions: s.missions.filter((x) => x.id !== id) }));
    try { await tx("readwrite", (s) => s.delete(id)); } catch { /* it was never written */ }
  },
  /** Takes the text of an exported file. Returns the missions it held. */
  importText: async (text) => {
    const j = JSON.parse(text), list = (Array.isArray(j) ? j : j.missions || [j]).filter((m) => Array.isArray(m?.steps)).map(clean).filter(Boolean);
    takeAssets(j, true); list.forEach((m) => takeAssets(m, true));
    for (const m of list) { if (get().missions.some((x) => x.id === m.id)) { m.id = uid("m"); m.title += " (copy)"; } await get().save(m); }
    return list;
  },
  markDone: (id) => { const done = { ...get().done, [id]: (get().done[id] || 0) + 1 }; set({ done }); try { localStorage.setItem(DONE, JSON.stringify(done)); } catch { /* storage blocked */ } },
}));

/** Every mission that can be started in the game: shipped ones, and the player's own that are switched on. */
export function playable() {
  const s = useMissions.getState(), own = s.missions.filter((m) => m.on), ids = new Set(s.missions.map((m) => m.id));
  return [...own, ...s.pack.filter((m) => !ids.has(m.id))].filter((m) => !m.after || s.done[m.after]);
}

export function download(name, obj) {
  const a = document.createElement("a"), url = URL.createObjectURL(new Blob([JSON.stringify(obj)], { type: "application/json" }));
  a.href = url; a.download = `${name.replace(/[^a-z0-9]+/gi, "_").slice(0, 40) || "mission"}.json`; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 2000);
}

/** What goes into the game itself. */
export const gamePack = () => ({
  v: 1,
  missions: [...useMissions.getState().missions.filter((m) => m.on).map(withAssets), ...useMissions.getState().pack.filter((m) => !useMissions.getState().missions.some((x) => x.id === m.id))],
  clips: Object.values(animLibrary.clips).filter((c) => c.id.startsWith("custom_") && c.keys?.length), combos: combos.list(),
});

// ---------- what is on the screen during a mission ----------
export const useRun = create(() => ({ active: null, title: "", text: "", count: "", time: null, line: null, choice: null, bars: false, card: null, hint: "", vars: "", fade: null, big: "", goals: null, eye: 0, alarm: false }));
