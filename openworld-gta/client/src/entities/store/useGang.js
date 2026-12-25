import { create } from 'zustand';

import { ACTIVE_MAP } from '../../world/Terrain';

const KEY = ACTIVE_MAP === 'bay' ? 'openworld_gang_bay_v1' : 'openworld_gang_v1';
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return null;
}
const saved = load();

// UI mirror of the GangSystem state (the system pushes snapshots ~2x/second)
export const useGang = create((set, get) => ({
  name: saved?.name ?? 'STREET KINGS',
  rep: saved?.rep ?? 0,
  captured: saved?.captured ?? [], // rival turf ids that now belong to the player
  ownTurfs: saved?.ownTurfs ?? [], // [{ id, x, z, name }]
  open: false,
  tab: 'crew',
  order: 'FOLLOW',
  convoy: true,
  ride: 'PASSENGER',
  passive: false,
  cmdHold: false,
  immunity: 'AVERAGE',
  members: [], // [{ id, name, weapon, hp, maxHp, dead, state }]
  turfs: [],   // [{ id, name, owner, dist, defenders, gang }]
  income: 0,
  setOpen: (open, tab) => set((s) => ({ open, tab: tab || s.tab })),
  setTab: (tab) => set({ tab }),
  setName: (name) => { set({ name: String(name).slice(0, 18).toUpperCase() }); get().persist(); },
  snapshot: (patch) => set(patch),
  persist: () => {
    const s = get();
    try { localStorage.setItem(KEY, JSON.stringify({ name: s.name, rep: s.rep, captured: s.captured, ownTurfs: s.ownTurfs })); } catch { /* ignore */ }
  },
}));
