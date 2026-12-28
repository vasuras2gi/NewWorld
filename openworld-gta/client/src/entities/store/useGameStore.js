import { create } from 'zustand';

export const useGameStore = create((set) => ({
  fps: 0,
  drawCalls: 0,
  speed: 0,
  wantedLevel: 0,
  crimeHeat: 0,
  mode: 'car',
  health: 100,
  isWasted: false,
  damageFlash: 0,
  weaponName: 'FREE HANDS',
  ammo: 0,
  combo: 0,
  styleName: '',
  moveName: '',
  promptText: '',
  weatherLabel: 'SUNNY',
  clockText: '10:05',
  cheatToast: '',
  setDebugStats: (fps, drawCalls, speed, wantedLevel, crimeHeat, mode, weaponName, ammo, combo, promptText, weatherLabel, clockText, styleName = '', moveName = '') =>
    set({ fps, drawCalls, speed, wantedLevel, crimeHeat, mode, weaponName, ammo, combo, promptText, weatherLabel, clockText, styleName, moveName }),
  setCombatState: (health, isWasted, damageFlash) =>
    set({ health, isWasted, damageFlash }),
  setCheatToast: (cheatToast) => set({ cheatToast }),
}));