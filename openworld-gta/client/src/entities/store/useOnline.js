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
  setOpen: (open) => set({ open }),
  toggle: () => set((s) => ({ open: !s.open })),
  patch: (p) => set(p),
  addChat: (m) => set((s) => ({ chat: [...s.chat.slice(-39), m] })),
  reset: () => set({ status: 'offline', you: null, world: null, gang: null, invites: [], chat: [] }),
}));
