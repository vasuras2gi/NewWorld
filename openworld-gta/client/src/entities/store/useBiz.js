import { create } from 'zustand';


// each world keeps its own properties / cash (property ids belong to a map); classic keeps the original key
const KEY = 'openworld_biz_bay_v1';
function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return JSON.parse(raw);
  } catch { /* ignore */ }
  return null;
}
const saved = load();

export const useBiz = create((set, get) => ({
  cash: saved?.cash ?? 2500,
  goods: saved?.goods ?? { drugs: 0, stolen: 0 },
  props: saved?.props ?? {}, // id -> { owner:'player'|'npc', use, npcUse, earned }
  sites: saved?.sites ?? {}, // shops and plots bought away from the markers
  open: false,
  tab: 'nearby',
  nearId: null,
  robbery: null, // { name, pct }
  setOpen: (open, tab) => set((s) => ({ open, tab: tab || s.tab })),
  setTab: (tab) => set({ tab }),
  setNear: (nearId) => { if (get().nearId !== nearId) set({ nearId }); },
  setRobbery: (robbery) => set({ robbery }),
  addCash: (n) => set((s) => ({ cash: Math.max(0, Math.round(s.cash + n)) })),
  addGoods: (k, n) => set((s) => ({ goods: { ...s.goods, [k]: Math.max(0, (s.goods[k] || 0) + n) } })),
  setProp: (id, patch) => set((s) => ({ props: { ...s.props, [id]: { ...(s.props[id] || {}), ...patch } } })),
  clearProp: (id) => set((s) => { const p = { ...s.props }; delete p[id]; return { props: p }; }),
  setSite: (id, d) => set((s) => ({ sites: { ...s.sites, [id]: d } })),
  delSite: (id) => set((s) => { const p = { ...s.sites }; delete p[id]; return { sites: p }; }),
  persist: () => {
    const s = get();
    try { localStorage.setItem(KEY, JSON.stringify({ cash: s.cash, goods: s.goods, props: s.props, sites: s.sites })); } catch { /* ignore */ }
  },
}));
