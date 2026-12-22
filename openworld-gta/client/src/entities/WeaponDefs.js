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
  katana: {
    id: 'katana',
    name: 'KATANA',
    isGun: false,
    isSword: true,
    projectileType: 'melee',
    fireRate: 300,
    damage: 48,
    pellets: 1,
    spread: 0,
    range: 4.2,
    recoil: 0,
    camKick: 0,
    knockback: 14,
    zoomFov: 60,
    ammoPerPickup: Infinity,
    trail: 0x9be7ff,
    combo: ['sword_slash_r', 'sword_slash_l', 'sword_thrust', 'sword_rising', 'sword_slash_l', 'sword_spin'],
    heavy: ['sword_overhead', 'sword_spin'],
  },
  broadsword: {
    id: 'broadsword',
    name: 'BLADE OF THE GODS',
    isGun: false,
    isSword: true,
    projectileType: 'melee',
    fireRate: 300,
    damage: 80,
    pellets: 1,
    spread: 0,
    range: 4.6,
    recoil: 0,
    camKick: 0,
    knockback: 22,
    zoomFov: 60,
    ammoPerPickup: Infinity,
    trail: 0xff9a3c,
    combo: ['sword_slash_r', 'sword_slash_l', 'sword_overhead', 'sword_rising', 'sword_slash_r', 'sword_spin'],
    heavy: ['sword_overhead', 'sword_spin', 'heavy_slam'],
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
  minigun: {
    id: 'minigun',
    name: 'ROTARY MINIGUN',
    isGun: true,
    projectileType: 'hitscan',
    goreSource: 'rifle',
    tracerColor: 0xfb923c,
    fireRate: 38,
    damage: 13,
    pellets: 1,
    spread: 0.052,
    range: 85,
    recoil: 0.07,
    camKick: 0.006,
    knockback: 6,
    zoomFov: 54,
    ammoPerPickup: 240,
    muzzleFX: { color: 0xffa23d, count: 5, speed: 14, smoke: 2, shellColor: 0xfacc15, flashScale: 1.3 },
  },
  grenade: {
    id: 'grenade',
    name: 'GRENADE LAUNCHER',
    isGun: true,
    projectileType: 'rocket',
    rocketSpeed: 27,
    goreSource: 'explosion',
    fireRate: 820,
    damage: 160,
    pellets: 1,
    spread: 0.01,
    range: 120,
    recoil: 0.6,
    camKick: 0.07,
    knockback: 22,
    zoomFov: 46,
    ammoPerPickup: 10,
    muzzleFX: { color: 0xffb347, count: 14, speed: 10, smoke: 7, shellColor: null, flashScale: 1.7 },
  },
  plasma: {
    id: 'plasma',
    name: 'PLASMA RIFLE',
    isGun: true,
    projectileType: 'hitscan',
    goreSource: 'fire',
    tracerColor: 0x22d3ee,
    fireRate: 130,
    damage: 36,
    pellets: 1,
    spread: 0.01,
    range: 130,
    recoil: 0.1,
    camKick: 0.01,
    knockback: 13,
    zoomFov: 46,
    ammoPerPickup: 70,
    muzzleFX: { color: 0x22d3ee, count: 8, speed: 12, smoke: 0, shellColor: null, flashScale: 1.25 },
  },
  railgun: {
    id: 'railgun',
    name: 'RAILGUN',
    isGun: true,
    projectileType: 'sniper',
    goreSource: 'shotgun',
    tracerColor: 0xf0abfc,
    fireRate: 1500,
    damage: 210,
    pellets: 1,
    spread: 0.001,
    range: 320,
    recoil: 0.7,
    camKick: 0.07,
    knockback: 30,
    zoomFov: 20,
    ammoPerPickup: 8,
    muzzleFX: { color: 0xe879f9, count: 20, speed: 22, smoke: 0, shellColor: null, flashScale: 2.0 },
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
  'minigun',
  'grenade',
  'plasma',
  'railgun',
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
  plasmaGlow: new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false }),
  railGlow:   new THREE.MeshBasicMaterial({ color: 0xe879f9, toneMapped: false }),
  chrome:     new THREE.MeshStandardMaterial({ color: 0xcbd5e1, roughness: 0.2, metalness: 0.95 }),
  blade:      new THREE.MeshStandardMaterial({ color: 0xe8eef5, roughness: 0.12, metalness: 1.0, emissive: 0x334455, emissiveIntensity: 0.5 }),
  bladeGod:   new THREE.MeshStandardMaterial({ color: 0xf1e3c4, roughness: 0.15, metalness: 1.0, emissive: 0xff7a1a, emissiveIntensity: 0.7 }),
  edgeGlow:   new THREE.MeshBasicMaterial({ color: 0xbff4ff, toneMapped: false }),
  edgeFire:   new THREE.MeshBasicMaterial({ color: 0xffb347, toneMapped: false }),
  wrap:       new THREE.MeshStandardMaterial({ color: 0x151a2a, roughness: 0.8, metalness: 0.1 }),
  gold:       new THREE.MeshStandardMaterial({ color: 0xe0a82e, roughness: 0.3, metalness: 0.9 }),
};

// Weapon models are built once per type and then cloned: clones share geometry + materials, so arming an NPC,
// dropping a pickup or a gang/family revenge wave never builds and uploads ~30 new geometries mid-fight.
const _weaponTemplates = new Map();
export function buildWeaponMesh(weaponId) {
  let t = _weaponTemplates.get(weaponId);
  if (!t) {
    t = buildWeaponMeshRaw(weaponId);
    _weaponTemplates.set(weaponId, t);
  }
  return { group: t.group.clone(), muzzleZ: t.muzzleZ };
}

function buildWeaponMeshRaw(weaponId) {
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

  if (weaponId === 'katana') {
    addCyl(0.017, 0.017, 0.26, MATS.wrap, 0, 0, 0.0); // tsuka (wrapped grip)
    addCyl(0.03, 0.03, 0.012, MATS.gold, 0, 0, -0.14); // tsuba guard
    addCyl(0.02, 0.02, 0.02, MATS.gold, 0, 0, 0.14); // kashira
    addBox(0.008, 0.034, 0.88, MATS.blade, 0, 0, -0.58); // blade
    addBox(0.003, 0.036, 0.84, MATS.edgeGlow, 0, 0, -0.58).scale.set(1, 0.35, 1); // glowing edge line
    const tip = addBox(0.008, 0.034, 0.07, MATS.blade, 0, 0, -1.04);
    tip.rotation.y = 0.0;
    muzzleZ = -1.04;
  } else if (weaponId === 'broadsword') {
    addCyl(0.02, 0.02, 0.3, MATS.wrap, 0, 0, 0.02);
    addCyl(0.034, 0.034, 0.05, MATS.gold, 0, 0, 0.2); // pommel
    addBox(0.34, 0.03, 0.045, MATS.gold, 0, 0, -0.14); // cross-guard
    addBox(0.012, 0.075, 1.0, MATS.bladeGod, 0, 0, -0.69); // wide blade
    addBox(0.004, 0.02, 0.96, MATS.edgeFire, 0, 0, -0.69); // molten fuller
    addBox(0.012, 0.075, 0.1, MATS.bladeGod, 0, 0, -1.24);
    muzzleZ = -1.25;
  } else if (weaponId === 'pistol') {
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
  } else if (weaponId === 'minigun') {
    addBox(0.12, 0.12, 0.3, MATS.darkSteel, 0, 0.04, 0.02);
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      addCyl(0.014, 0.014, 0.62, MATS.gunMetal, Math.cos(a) * 0.04, 0.05 + Math.sin(a) * 0.04, -0.42);
    }
    addCyl(0.06, 0.06, 0.05, MATS.brass, 0, 0.05, -0.2);
    addBox(0.07, 0.1, 0.12, MATS.tankRed, 0, -0.07, 0.04); // Ammo drum
    muzzleZ = -0.74;
  } else if (weaponId === 'grenade') {
    addBox(0.07, 0.1, 0.34, MATS.olive, 0, 0.04, -0.02);
    addCyl(0.055, 0.055, 0.3, MATS.darkSteel, 0, 0.07, -0.3); // Revolver drum
    addCyl(0.03, 0.03, 0.34, MATS.gunMetal, 0, 0.07, -0.56);
    addBox(0.04, 0.14, 0.05, MATS.wood, 0, -0.04, 0.0, 0.18);
    addBox(0.05, 0.08, 0.2, MATS.wood, 0, 0.0, 0.2, -0.12);
    muzzleZ = -0.74;
  } else if (weaponId === 'plasma') {
    addBox(0.07, 0.1, 0.34, MATS.chrome, 0, 0.045, -0.08);
    addCyl(0.026, 0.02, 0.4, MATS.gunMetal, 0, 0.06, -0.42);
    addCyl(0.034, 0.034, 0.03, MATS.plasmaGlow, 0, 0.06, -0.28);
    addCyl(0.034, 0.034, 0.03, MATS.plasmaGlow, 0, 0.06, -0.42);
    addBox(0.03, 0.14, 0.05, MATS.plasmaGlow, 0, -0.06, -0.1, 0.12); // Energy cell
    addBox(0.05, 0.09, 0.2, MATS.chrome, 0, 0.02, 0.17);
    muzzleZ = -0.66;
  } else if (weaponId === 'railgun') {
    addBox(0.07, 0.11, 0.42, MATS.darkSteel, 0, 0.05, -0.06);
    addBox(0.018, 0.03, 0.7, MATS.railGlow, 0.045, 0.09, -0.5); // Twin glowing rails
    addBox(0.018, 0.03, 0.7, MATS.railGlow, -0.045, 0.09, -0.5);
    addBox(0.1, 0.02, 0.5, MATS.chrome, 0, 0.065, -0.5);
    addCyl(0.026, 0.024, 0.24, MATS.darkSteel, 0, 0.15, -0.08);
    addCyl(0.026, 0.026, 0.015, MATS.railGlow, 0, 0.15, -0.21);
    addBox(0.052, 0.1, 0.26, MATS.gunMetal, 0, 0.015, 0.22);
    muzzleZ = -0.88;
  }

  return { group, muzzleZ };
}