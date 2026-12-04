import * as THREE from 'three';

export const WEAPON_DEFS = {
  fists: {
    id: 'fists',
    name: 'FREE HANDS',
    isGun: false,
    projectileType: 'melee',
    fireRate: 300,
    damage: 25,
    pellets: 1,
    spread: 0,
    range: 3.0,
    recoil: 0,
    camKick: 0,
    knockback: 10,
    zoomFov: 60,
    ammoPerPickup: Infinity,
  },
  pistol: {
    id: 'pistol',
    name: '9MM PISTOL',
    isGun: true,
    projectileType: 'hitscan',
    goreSource: 'pistol',
    fireRate: 260,
    damage: 30,
    pellets: 1,
    spread: 0.012,
    range: 75,
    recoil: 0.24,
    camKick: 0.016,
    knockback: 9,
    zoomFov: 48,
    ammoPerPickup: 36,
    muzzleFX: { color: 0xffe066, count: 6, speed: 9, smoke: 1, shellColor: 0xeab308, flashScale: 0.85 },
  },
  shotgun: {
    id: 'shotgun',
    name: 'PUMP SHOTGUN',
    isGun: true,
    projectileType: 'hitscan',
    goreSource: 'shotgun',
    fireRate: 760,
    damage: 22,
    pellets: 7,
    spread: 0.058,
    range: 40,
    recoil: 0.56,
    camKick: 0.052,
    knockback: 18,
    zoomFov: 50,
    ammoPerPickup: 18,
    muzzleFX: { color: 0xff7b22, count: 16, speed: 15, smoke: 5, shellColor: 0xdc2626, flashScale: 1.65 },
  },
  rifle: {
    id: 'rifle',
    name: 'ASSAULT RIFLE',
    isGun: true,
    projectileType: 'hitscan',
    goreSource: 'rifle',
    fireRate: 110,
    damage: 24,
    pellets: 1,
    spread: 0.018,
    range: 115,
    recoil: 0.16,
    camKick: 0.012,
    knockback: 11,
    zoomFov: 44,
    ammoPerPickup: 60,
    muzzleFX: { color: 0xffc43d, count: 9, speed: 13, smoke: 2, shellColor: 0xfacc15, flashScale: 1.15 },
  },
  smg: {
    id: 'smg',
    name: 'MICRO SMG',
    isGun: true,
    projectileType: 'hitscan',
    goreSource: 'pistol',
    fireRate: 72,
    damage: 16,
    pellets: 1,
    spread: 0.032,
    range: 62,
    recoil: 0.13,
    camKick: 0.009,
    knockback: 7,
    zoomFov: 50,
    ammoPerPickup: 90,
    muzzleFX: { color: 0xffd166, count: 7, speed: 11, smoke: 1, shellColor: 0xfde047, flashScale: 0.95 },
  },
  sniper: {
    id: 'sniper',
    name: '.50 CAL SNIPER',
    isGun: true,
    projectileType: 'sniper',
    goreSource: 'shotgun', // High-caliber .50 BMG triggers full cranial/limb dismemberment!
    fireRate: 1150,
    damage: 135,
    pellets: 1,
    spread: 0.0015,
    range: 220,
    recoil: 0.68,
    camKick: 0.068,
    knockback: 24,
    zoomFov: 22,
    ammoPerPickup: 14,
    muzzleFX: { color: 0xe0f2fe, count: 18, speed: 20, smoke: 6, shellColor: 0xfbbf24, flashScale: 1.85 },
  },
  rpg: {
    id: 'rpg',
    name: 'RPG-7 LAUNCHER',
    isGun: true,
    projectileType: 'rocket',
    goreSource: 'explosion',
    fireRate: 1550,
    damage: 220,
    pellets: 1,
    spread: 0.006,
    range: 180,
    recoil: 0.78,
    camKick: 0.085,
    knockback: 26,
    zoomFov: 44,
    ammoPerPickup: 6,
    muzzleFX: { color: 0xff6b00, count: 22, speed: 12, smoke: 10, shellColor: null, flashScale: 2.2 },
  },
  flamethrower: {
    id: 'flamethrower',
    name: 'FLAMETHROWER',
    isGun: true,
    projectileType: 'flame',
    goreSource: 'fire',
    fireRate: 58,
    damage: 11,
    pellets: 2,
    spread: 0.065,
    range: 16,
    recoil: 0.05,
    camKick: 0.004,
    knockback: 3,
    zoomFov: 58,
    ammoPerPickup: 150,
    muzzleFX: { color: 0xff5500, count: 4, speed: 15, smoke: 1, shellColor: null, flashScale: 1.1 },
  },
};

export const WEAPON_SLOTS = [
  'fists',
  'pistol',
  'shotgun',
  'rifle',
  'smg',
  'sniper',
  'rpg',
  'flamethrower',
];

const MATS = {
  darkSteel: new THREE.MeshStandardMaterial({ color: 0x1e242c, roughness: 0.35, metalness: 0.8 }),
  gunMetal:  new THREE.MeshStandardMaterial({ color: 0x334155, roughness: 0.42, metalness: 0.72 }),
  wood:      new THREE.MeshStandardMaterial({ color: 0x6b3e26, roughness: 0.75, metalness: 0.08 }),
  olive:     new THREE.MeshStandardMaterial({ color: 0x365314, roughness: 0.65, metalness: 0.25 }),
  warhead:   new THREE.MeshStandardMaterial({ color: 0x4d7c0f, roughness: 0.5, metalness: 0.35 }),
  tankRed:   new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.32, metalness: 0.55 }),
  brass:     new THREE.MeshStandardMaterial({ color: 0xd97706, roughness: 0.35, metalness: 0.78 }),
  scopeLens: new THREE.MeshBasicMaterial({ color: 0x38bdf8 }),
  pilotFlame: new THREE.MeshBasicMaterial({ color: 0x60a5fa, toneMapped: false }),
};

export function buildWeaponMesh(weaponId) {
  const group = new THREE.Group();
  let muzzleZ = -0.4;

  const addBox = (w, h, d, mat, x, y, z, rx = 0) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    group.add(m);
    return m;
  };

  const addCyl = (rt, rb, len, mat, x, y, z, rx = Math.PI / 2) => {
    const m = new THREE.Mesh(new THREE.CylinderGeometry(rt, rb, len, 8), mat);
    m.position.set(x, y, z);
    m.rotation.x = rx;
    group.add(m);
    return m;
  };

  if (weaponId === 'pistol') {
    addBox(0.05, 0.07, 0.24, MATS.darkSteel, 0, 0.05, -0.07);
    addBox(0.042, 0.12, 0.06, MATS.gunMetal, 0, -0.02, 0.01, 0.22);
    muzzleZ = -0.22;
  } else if (weaponId === 'shotgun') {
    addBox(0.055, 0.075, 0.26, MATS.darkSteel, 0, 0.04, -0.05);
    addCyl(0.022, 0.022, 0.52, MATS.gunMetal, 0, 0.07, -0.34);
    addCyl(0.02, 0.02, 0.42, MATS.darkSteel, 0, 0.035, -0.29);
    addBox(0.055, 0.055, 0.16, MATS.wood, 0, 0.025, -0.28); // Pump grip
    addBox(0.05, 0.09, 0.22, MATS.wood, 0, 0.01, 0.16, -0.15); // Stock
    muzzleZ = -0.62;
  } else if (weaponId === 'rifle') {
    addBox(0.06, 0.09, 0.34, MATS.darkSteel, 0, 0.045, -0.08);
    addCyl(0.018, 0.018, 0.44, MATS.gunMetal, 0, 0.06, -0.40);
    addBox(0.042, 0.17, 0.065, MATS.darkSteel, 0, -0.07, -0.12, 0.22); // Curved mag
    addBox(0.05, 0.09, 0.22, MATS.darkSteel, 0, 0.02, 0.18); // Stock
    addBox(0.04, 0.045, 0.12, MATS.gunMetal, 0, 0.11, -0.06); // Optic rail
    muzzleZ = -0.65;
  } else if (weaponId === 'smg') {
    addBox(0.065, 0.095, 0.24, MATS.darkSteel, 0, 0.05, -0.08);
    addCyl(0.016, 0.016, 0.18, MATS.gunMetal, 0, 0.055, -0.26);
    addBox(0.036, 0.20, 0.05, MATS.gunMetal, 0, -0.07, -0.02, 0.12); // Extended mag in grip
    addBox(0.055, 0.04, 0.10, MATS.gunMetal, 0, 0.05, 0.09); // Folding stock
    muzzleZ = -0.37;
  } else if (weaponId === 'sniper') {
    addBox(0.062, 0.095, 0.38, MATS.olive, 0, 0.045, -0.06);
    addCyl(0.022, 0.025, 0.68, MATS.darkSteel, 0, 0.065, -0.52); // Long heavy barrel
    addBox(0.055, 0.05, 0.09, MATS.gunMetal, 0, 0.065, -0.86); // Muzzle brake
    addCyl(0.028, 0.024, 0.28, MATS.darkSteel, 0, 0.135, -0.10); // Tactical scope
    addCyl(0.026, 0.026, 0.015, MATS.scopeLens, 0, 0.135, -0.24);
    addBox(0.045, 0.11, 0.09, MATS.darkSteel, 0, -0.045, -0.12);
    addBox(0.052, 0.10, 0.28, MATS.olive, 0, 0.015, 0.22);
    muzzleZ = -0.92;
  } else if (weaponId === 'rpg') {
    addCyl(0.046, 0.046, 0.96, MATS.olive, 0, 0.09, -0.10); // Launch tube
    addCyl(0.056, 0.046, 0.14, MATS.darkSteel, 0, 0.09, 0.42); // Rear exhaust cone
    addCyl(0.064, 0.024, 0.24, MATS.warhead, 0, 0.09, -0.68); // RPG Warhead tip
    addBox(0.04, 0.14, 0.05, MATS.wood, 0, -0.01, -0.14, 0.18); // Foregrip
    addBox(0.04, 0.14, 0.05, MATS.wood, 0, -0.01, 0.04, 0.18); // Rear grip
    muzzleZ = -0.82;
  } else if (weaponId === 'flamethrower') {
    addBox(0.09, 0.11, 0.38, MATS.gunMetal, 0, 0.04, -0.08);
    addCyl(0.052, 0.052, 0.30, MATS.tankRed, 0, -0.05, -0.14); // Pressurized fuel canister
    addCyl(0.024, 0.028, 0.44, MATS.darkSteel, 0, 0.06, -0.44); // Nozzle pipe
    addCyl(0.036, 0.032, 0.09, MATS.brass, 0, 0.06, -0.66); // Igniter shroud
    addCyl(0.012, 0.012, 0.06, MATS.pilotFlame, 0, 0.02, -0.68, 0); // Blue pilot flame!
    muzzleZ = -0.74;
  }

  return { group, muzzleZ };
}