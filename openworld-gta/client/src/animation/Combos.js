// =====================================================================================
//  Combos — strings of moves the player puts together in the Anim Studio.
//  A combo has one key: every press throws its next move. It is also registered as a fighting style,
//  so the hero can fight with it (Y key list / "fighting style") and so can people in missions.
// =====================================================================================
import { animLibrary } from "./AnimationClips";
import { FIGHT_STYLES } from "./FightStyles";

const KEY = "openworld_combos_v1";
let all = [];
const step = { id: null, i: 0, at: 0 };
const ok = (c) => c && typeof c.id === "string" && c.id.startsWith("combo_") && Array.isArray(c.moves) && c.moves.every((m) => typeof m === "string") && c.moves.length > 0;
const write = () => { try { localStorage.setItem(KEY, JSON.stringify(all.filter((c) => !c.guest))); return true; } catch { return false; } };

function register(c) {
  const F = FIGHT_STYLES.freestyle, str = [c.moves], one = [c.moves[0]], last = [c.moves[c.moves.length - 1]];
  FIGHT_STYLES[c.id] = { ...F, name: c.name, light: str, heavy: str, open: { L: { fwd: one, side: one, back: last }, H: { fwd: last, side: last, back: last } }, finishers: last, npc: str, demo: c.moves.slice(0, 5) };
}

export const combos = {
  list: () => all.map(({ guest: _g, ...c }) => c),
  get: (id) => all.find((c) => c.id === id),
  add(c, keep = true) {
    if (!ok(c)) return false;
    c = { id: c.id, name: String(c.name || "Combo").slice(0, 40), moves: c.moves.slice(0, 12), key: c.key || "", guest: !keep };
    all = all.some((x) => x.id === c.id) ? all.map((x) => (x.id === c.id ? c : x)) : [...all, c];
    register(c);
    return write();
  },
  remove(id) { all = all.filter((c) => c.id !== id); delete FIGHT_STYLES[id]; write(); },
  byKey: () => all.filter((c) => c.key),
  /** The move this press should throw. A pause of 1.6 s starts the string again. */
  peek(c) { const now = performance.now() / 1000; return c.moves[step.id === c.id && now - step.at < 1.6 && step.i < c.moves.length ? step.i : 0]; },
  thrown(c, id) { step.i = c.moves[step.i] === id && step.id === c.id ? step.i + 1 : 1; step.id = c.id; step.at = performance.now() / 1000 + (animLibrary.getClip(id).duration || 0.5); },
};
try { for (const c of JSON.parse(localStorage.getItem(KEY) || "[]")) if (ok(c)) { all.push(c); register(c); } } catch { /* storage blocked */ }
