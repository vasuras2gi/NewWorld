import { create } from 'zustand';

// UI mirror of the multiplayer connection (NetworkManager pushes into it; OnlinePanel reads it).
export const useOnline = create((set) => ({
  enabled: false, // false when no server URL is configured (production build without VITE_SERVER_URL)
  status: 'offline', // offline | connecting | online
  error: '',
  open: false,
  you: null, // { id, username, cash, sid }
  world: null, // { id, players, cap }
  gang: null, // gang state or null
  invites: [],
  chat: [], // [{ from, tag, text, scope, t }]
  districts: [], // [{ id, name, region, value, x, z, size }] (same map for every world)
  owners: {}, // districtId -> [gangId, tag, name]
  cap: 0, // max districts one gang may hold
  here: null, // district the local player stands in { id, name, owner, ... }
  raid: null, // { d, p, n, t } while the local gang is raiding a district
  combat: null, // { hp, kills, deaths, cash } as decided by the server
  feed: [], // kill feed [{ k, kt, v, vt, w, t }]
  capture: null, // latest capture progress { d, p, c, x, b, t }
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
  patch: (p) => set(p),
  addFeed: (k) => set((s) => ({ feed: [...s.feed.slice(-5), k] })),
  addChat: (m) => set((s) => ({ chat: [...s.chat.slice(-39), m] })),
  reset: () => set({ status: 'offline', you: null, world: null, gang: null, invites: [], chat: [], districts: [], owners: {}, here: null, capture: null, combat: null, feed: [] }),
}));
