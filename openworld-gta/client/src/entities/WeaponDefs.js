import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';

// pose   = which held / reload animation the player and the first-person view model use
// optics = sights the gun can carry (K cycles them): 'iron' | 'dot' (holographic red dot) | 'scope' (magnified)
// scopeFov = first-person field of view looking through the scope
export const WEAPON_DEFS = {
  fists: {
    id: 'fists', name: 'FREE HANDS', isGun: false, projectileType: 'melee',
    fireRate: 300, damage: 25, pellets: 1, spread: 0, range: 3.0, recoil: 0, camKick: 0, knockback: 10, zoomFov: 60,
    ammoPerPickup: Infinity,
  },
  katana: {
    id: 'katana', name: 'KATANA', isGun: false, isSword: true, projectileType: 'melee',
    fireRate: 300, damage: 48, pellets: 1, spread: 0, range: 4.2, recoil: 0, camKick: 0, knockback: 14, zoomFov: 60,
    ammoPerPickup: Infinity, trail: 0x9be7ff,
    combo: ['sword_slash_r', 'sword_slash_l', 'sword_thrust', 'sword_rising', 'sword_slash_l', 'sword_spin'],
    heavy: ['sword_overhead', 'sword_spin'],
  },
  broadsword: {
    id: 'broadsword', name: 'BLADE OF THE GODS', isGun: false, isSword: true, projectileType: 'melee',
    fireRate: 300, damage: 80, pellets: 1, spread: 0, range: 4.6, recoil: 0, camKick: 0, knockback: 22, zoomFov: 60,
    ammoPerPickup: Infinity, trail: 0xff9a3c,
    combo: ['sword_slash_r', 'sword_slash_l', 'sword_overhead', 'sword_rising', 'sword_slash_r', 'sword_spin'],
    heavy: ['sword_overhead', 'sword_spin', 'heavy_slam'],
  },
  pistol: {
    id: 'pistol', silencer: true, name: '9MM PISTOL', isGun: true, projectileType: 'hitscan', goreSource: 'pistol', pose: 'pistol',
    fireRate: 260, damage: 30, pellets: 1, spread: 0.012, range: 75, recoil: 0.24, camKick: 0.016, knockback: 9, zoomFov: 48,
    ammoPerPickup: 36, optics: ['iron'],
    muzzleFX: { color: 0xffe066, count: 6, speed: 9, smoke: 1, shellColor: 0xeab308, flashScale: 0.85 },
  },
  glock: {
    id: 'glock', name: 'GLOCK 17', isGun: true, projectileType: 'hitscan', goreSource: 'pistol', pose: 'pistol',
    fireRate: 150, damage: 27, pellets: 1, spread: 0.014, range: 80, recoil: 0.2, camKick: 0.014, knockback: 8, zoomFov: 48,
    ammoPerPickup: 51, optics: ['iron'], silencer: true,
    muzzleFX: { color: 0xffe066, count: 6, speed: 9, smoke: 1, shellColor: 0xeab308, flashScale: 0.8 },
  },
  mauser: {
    id: 'mauser', silencer: true, name: 'MAUSER C96', isGun: true, projectileType: 'hitscan', goreSource: 'pistol', pose: 'pistol',
    fireRate: 210, damage: 36, pellets: 1, spread: 0.009, range: 90, recoil: 0.3, camKick: 0.02, knockback: 10, zoomFov: 46,
    ammoPerPickup: 30, optics: ['iron'],
    muzzleFX: { color: 0xffd36b, count: 7, speed: 10, smoke: 2, shellColor: 0xd4a017, flashScale: 0.95 },
  },
  revolver: {
    id: 'revolver', name: '.357 MAGNUM', isGun: true, projectileType: 'hitscan', goreSource: 'rifle', pose: 'pistol',
    fireRate: 520, damage: 62, pellets: 1, spread: 0.006, range: 95, recoil: 0.5, camKick: 0.04, knockback: 16, zoomFov: 44,
    ammoPerPickup: 24, optics: ['iron'],
    muzzleFX: { color: 0xffc04d, count: 12, speed: 12, smoke: 3, shellColor: null, flashScale: 1.35 },
  },
  shotgun: {
    id: 'shotgun', name: 'PUMP SHOTGUN', isGun: true, projectileType: 'hitscan', goreSource: 'shotgun', pose: 'shotgun',
    fireRate: 760, damage: 22, pellets: 7, spread: 0.058, range: 40, recoil: 0.56, camKick: 0.052, knockback: 18, zoomFov: 50,
    ammoPerPickup: 18, optics: ['iron', 'dot'],
    muzzleFX: { color: 0xff7b22, count: 16, speed: 15, smoke: 5, shellColor: 0xdc2626, flashScale: 1.65 },
  },
  rifle: {
    id: 'rifle', silencer: true, name: 'M4 ASSAULT RIFLE', isGun: true, projectileType: 'hitscan', goreSource: 'rifle', pose: 'rifle',
    fireRate: 110, damage: 24, pellets: 1, spread: 0.018, range: 115, recoil: 0.16, camKick: 0.012, knockback: 11, zoomFov: 44,
    ammoPerPickup: 60, optics: ['iron', 'dot', 'scope'], scopeFov: 18,
    muzzleFX: { color: 0xffc43d, count: 9, speed: 13, smoke: 2, shellColor: 0xfacc15, flashScale: 1.15 },
  },
  ak47: {
    id: 'ak47', silencer: true, name: 'AK-47', isGun: true, projectileType: 'hitscan', goreSource: 'rifle', pose: 'rifle',
    fireRate: 118, damage: 29, pellets: 1, spread: 0.024, range: 110, recoil: 0.22, camKick: 0.016, knockback: 13, zoomFov: 44,
    ammoPerPickup: 60, optics: ['iron', 'dot', 'scope'], scopeFov: 18,
    muzzleFX: { color: 0xffb02e, count: 10, speed: 13, smoke: 3, shellColor: 0xc2891b, flashScale: 1.3 },
  },
  scar: {
    id: 'scar', silencer: true, name: 'SCAR-L', isGun: true, projectileType: 'hitscan', goreSource: 'rifle', pose: 'rifle',
    fireRate: 96, damage: 26, pellets: 1, spread: 0.014, range: 125, recoil: 0.17, camKick: 0.013, knockback: 12, zoomFov: 42,
    ammoPerPickup: 60, optics: ['iron', 'dot', 'scope'], scopeFov: 16,
    muzzleFX: { color: 0xffc43d, count: 9, speed: 13, smoke: 2, shellColor: 0xfacc15, flashScale: 1.15 },
  },
  smg: {
    id: 'smg', silencer: true, name: 'MICRO SMG', isGun: true, projectileType: 'hitscan', goreSource: 'pistol', pose: 'smg',
    fireRate: 72, damage: 16, pellets: 1, spread: 0.032, range: 62, recoil: 0.13, camKick: 0.009, knockback: 7, zoomFov: 50,
    ammoPerPickup: 90, optics: ['iron', 'dot'],
    muzzleFX: { color: 0xffd166, count: 7, speed: 11, smoke: 1, shellColor: 0xfde047, flashScale: 0.95 },
  },
  tommy: {
    id: 'tommy', name: 'TOMMY GUN', isGun: true, projectileType: 'hitscan', goreSource: 'rifle', pose: 'rifle',
    fireRate: 86, damage: 19, pellets: 1, spread: 0.03, range: 70, recoil: 0.15, camKick: 0.011, knockback: 9, zoomFov: 50,
    ammoPerPickup: 100, optics: ['iron'],
    muzzleFX: { color: 0xffb347, count: 8, speed: 11, smoke: 3, shellColor: 0xd4a017, flashScale: 1.1 },
  },
  sniper: {
    id: 'sniper', silencer: true, name: '.50 CAL SNIPER', isGun: true, projectileType: 'sniper',
    goreSource: 'shotgun', // High-caliber .50 BMG triggers full cranial/limb dismemberment!
    pose: 'sniper',
    fireRate: 1150, damage: 135, pellets: 1, spread: 0.0015, range: 220, recoil: 0.68, camKick: 0.068, knockback: 24, zoomFov: 22,
    ammoPerPickup: 14, optics: ['scope', 'iron'], scopeFov: 11,
    muzzleFX: { color: 0xe0f2fe, count: 18, speed: 20, smoke: 6, shellColor: 0xfbbf24, flashScale: 1.85 },
  },
  rpg: {
    id: 'rpg', name: 'RPG-7 LAUNCHER', isGun: true, projectileType: 'rocket', goreSource: 'explosion', pose: 'rpg',
    fireRate: 1550, damage: 220, pellets: 1, spread: 0.006, range: 180, recoil: 0.78, camKick: 0.085, knockback: 26, zoomFov: 44,
    ammoPerPickup: 6,
    muzzleFX: { color: 0xff6b00, count: 22, speed: 12, smoke: 10, shellColor: null, flashScale: 2.2 },
  },
  flamethrower: {
    id: 'flamethrower', name: 'FLAMETHROWER', isGun: true, projectileType: 'flame', goreSource: 'fire', pose: 'flamethrower',
    fireRate: 58, damage: 11, pellets: 2, spread: 0.065, range: 16, recoil: 0.05, camKick: 0.004, knockback: 3, zoomFov: 58,
    ammoPerPickup: 150,
    muzzleFX: { color: 0xff5500, count: 4, speed: 15, smoke: 1, shellColor: null, flashScale: 1.1 },
  },
  minigun: {
    id: 'minigun', name: 'ROTARY MINIGUN', isGun: true, projectileType: 'hitscan', goreSource: 'rifle', pose: 'rifle', tracerColor: 0xfb923c,
    fireRate: 38, damage: 13, pellets: 1, spread: 0.052, range: 85, recoil: 0.07, camKick: 0.006, knockback: 6, zoomFov: 54,
    ammoPerPickup: 240,
    muzzleFX: { color: 0xffa23d, count: 5, speed: 14, smoke: 2, shellColor: 0xfacc15, flashScale: 1.3 },
  },
  grenade: {
    id: 'grenade', name: 'GRENADE LAUNCHER', isGun: true, projectileType: 'rocket', rocketSpeed: 27, goreSource: 'explosion', pose: 'rifle',
    fireRate: 820, damage: 160, pellets: 1, spread: 0.01, range: 120, recoil: 0.6, camKick: 0.07, knockback: 22, zoomFov: 46,
    ammoPerPickup: 10,
    muzzleFX: { color: 0xffb347, count: 14, speed: 10, smoke: 7, shellColor: null, flashScale: 1.7 },
  },
  plasma: {
    id: 'plasma', name: 'PLASMA RIFLE', isGun: true, projectileType: 'hitscan', goreSource: 'fire', pose: 'rifle', tracerColor: 0x22d3ee,
    fireRate: 130, damage: 36, pellets: 1, spread: 0.01, range: 130, recoil: 0.1, camKick: 0.01, knockback: 13, zoomFov: 46,
    ammoPerPickup: 70, optics: ['iron', 'dot'],
    muzzleFX: { color: 0x22d3ee, count: 8, speed: 12, smoke: 0, shellColor: null, flashScale: 1.25 },
  },
  railgun: {
    id: 'railgun', name: 'RAILGUN', isGun: true, projectileType: 'sniper', goreSource: 'shotgun', pose: 'sniper', tracerColor: 0xf0abfc,
    fireRate: 1500, damage: 210, pellets: 1, spread: 0.001, range: 320, recoil: 0.7, camKick: 0.07, knockback: 30, zoomFov: 20,
    ammoPerPickup: 8, optics: ['scope'], scopeFov: 11,
    muzzleFX: { color: 0xe879f9, count: 20, speed: 22, smoke: 0, shellColor: null, flashScale: 2.0 },
  },
};

// number keys 1..= pick these slots; the extra guns live in families (press the same key again to cycle)
export const WEAPON_SLOTS = [
  'fists', 'pistol', 'shotgun', 'rifle', 'smg', 'sniper', 'rpg', 'flamethrower', 'minigun', 'grenade', 'plasma', 'railgun',
  'glock', 'mauser', 'revolver', 'ak47', 'scar', 'tommy',
];
export const WEAPON_FAMILIES = {
  pistol: ['pistol', 'glock', 'mauser', 'revolver'],
  rifle: ['rifle', 'ak47', 'scar'],
  smg: ['smg', 'tommy'],
};
export function weaponFamily(id) {
  for (const k in WEAPON_FAMILIES) if (WEAPON_FAMILIES[k].includes(id)) return WEAPON_FAMILIES[k];
  return null;
}

const std = (color, roughness, metalness) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
export const WEAPON_MATS = {
  darkSteel: std(0x1e242c, 0.35, 0.8),
  blued: std(0x242a33, 0.3, 0.85),
  gunMetal: std(0x3a4452, 0.4, 0.75),
  polymer: std(0x17191d, 0.7, 0.15),
  rubber: std(0x0e0f11, 0.9, 0.0),
  wood: std(0x6b3e26, 0.62, 0.05),
  woodLight: std(0x96603a, 0.58, 0.05),
  bakelite: std(0x5a2415, 0.45, 0.1),
  tan: std(0xb39a6e, 0.7, 0.15),
  olive: std(0x3f4f2a, 0.65, 0.25),
  warhead: std(0x4d7c0f, 0.5, 0.35),
  tankRed: std(0xb91c1c, 0.32, 0.55),
  brass: std(0xc98a1b, 0.3, 0.85),
  chrome: std(0xcbd5e1, 0.18, 0.95),
  scopeLens: new THREE.MeshBasicMaterial({ color: 0x2b6f9e }),
  lensGlint: new THREE.MeshBasicMaterial({ color: 0x9be1ff, toneMapped: false }),
  bore: new THREE.MeshBasicMaterial({ color: 0x050505 }),
  sightDot: new THREE.MeshBasicMaterial({ color: 0xf8fafc, toneMapped: false }),
  bead: new THREE.MeshBasicMaterial({ color: 0xfde68a, toneMapped: false }),
  redDot: new THREE.MeshBasicMaterial({ color: 0xff2424, toneMapped: false }),
  holoGlass: new THREE.MeshBasicMaterial({ color: 0x7dd3fc, transparent: true, opacity: 0.14, depthWrite: false }),
  pilotFlame: new THREE.MeshBasicMaterial({ color: 0x60a5fa, toneMapped: false }),
  plasmaGlow: new THREE.MeshBasicMaterial({ color: 0x22d3ee, toneMapped: false }),
  railGlow: new THREE.MeshBasicMaterial({ color: 0xe879f9, toneMapped: false }),
  blade: std(0xe8eef5, 0.12, 1.0),
  bladeGod: std(0xf1e3c4, 0.15, 1.0),
  edgeGlow: new THREE.MeshBasicMaterial({ color: 0xbff4ff, toneMapped: false }),
  edgeFire: new THREE.MeshBasicMaterial({ color: 0xffb347, toneMapped: false }),
  wrap: std(0x151a2a, 0.8, 0.1),
  gold: std(0xe0a82e, 0.3, 0.9),
};
const M = WEAPON_MATS;
M.blade.emissive = new THREE.Color(0x334455); M.blade.emissiveIntensity = 0.5;
M.bladeGod.emissive = new THREE.Color(0xff7a1a); M.bladeGod.emissiveIntensity = 0.7;

// ---------------------------------------------------------------- model kit
// Parts are collected per material and merged into ONE mesh per material, so a detailed gun (50-120 parts)
// still costs only a handful of draw calls. Convention: barrel points -Z, +Y up, the firing hand grips near the origin.
const _m4 = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3(1, 1, 1);
class Kit {
  constructor() { this.byMat = new Map(); }
  _add(mat, geo, x, y, z, rx = 0, ry = 0, rz = 0) {
    _m4.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s);
    geo.applyMatrix4(_m4);
    if (!this.byMat.has(mat)) this.byMat.set(mat, []);
    this.byMat.get(mat).push(geo);
    return this;
  }
  box(mat, w, h, d, x, y, z, rx = 0, ry = 0, rz = 0) { return this._add(mat, new THREE.BoxGeometry(w, h, d), x, y, z, rx, ry, rz); }
  // cylinder along Z (barrels, tubes). rBack = +Z end, rFront = -Z end
  tube(mat, rBack, rFront, len, x, y, z, seg = 12) { return this._add(mat, new THREE.CylinderGeometry(rBack, rFront, len, seg), x, y, z, Math.PI / 2, 0, 0); }
  // cylinder along Y (turrets, pins) / along X (drums, cylinders seen side on)
  cylY(mat, r, len, x, y, z, seg = 12) { return this._add(mat, new THREE.CylinderGeometry(r, r, len, seg), x, y, z); }
  cylX(mat, r, len, x, y, z, seg = 16) { return this._add(mat, new THREE.CylinderGeometry(r, r, len, seg), x, y, z, 0, 0, Math.PI / 2); }
  ring(mat, R, r, x, y, z, rx = 0, ry = 0) { return this._add(mat, new THREE.TorusGeometry(R, r, 6, 14), x, y, z, rx, ry, 0); }
  ball(mat, r, x, y, z) { return this._add(mat, new THREE.SphereGeometry(r, 8, 6), x, y, z); }
  // picatinny rail: base + cross slots
  rail(mat, y, z0, z1, w = 0.022) {
    const len = Math.abs(z1 - z0), zc = (z0 + z1) / 2;
    this.box(mat, w, 0.006, len, 0, y - 0.003, zc);
    for (let z = Math.min(z0, z1) + 0.006; z < Math.max(z0, z1); z += 0.01) this.box(mat, w + 0.004, 0.004, 0.005, 0, y + 0.002, z);
    return this;
  }
  build(parent) {
    for (const [mat, list] of this.byMat) {
      const g = mergeGeometries(list, false);
      list.forEach((x) => x.dispose());
      const mesh = new THREE.Mesh(g, mat);
      parent.add(mesh);
    }
    return parent;
  }
}

// trigger + guard, shared by every firearm
function triggerGroup(k, mat, y, z, len = 0.06) {
  k.box(mat, 0.008, 0.006, len, 0, y - 0.032, z);
  k.box(mat, 0.008, 0.032, 0.006, 0, y - 0.016, z - len / 2);
  k.box(M.darkSteel, 0.005, 0.022, 0.006, 0, y - 0.012, z + 0.004, 0.3);
}

// optics: built as named children so each gun instance can switch them on/off (K key)
function addOptics(group, info, opts) {
  const r = info.rail;
  if (!r) return;
  const big = !!opts.big;
  // holographic sight: mount, housing walls, hood, window, red reticle, battery cap
  const dot = new THREE.Group();
  dot.name = 'optic_dot';
  const kd = new Kit();
  kd.box(M.polymer, 0.034, 0.012, 0.07, 0, r.y + 0.006, r.z);
  kd.box(M.polymer, 0.006, 0.044, 0.06, -0.022, r.y + 0.034, r.z - 0.005);
  kd.box(M.polymer, 0.006, 0.044, 0.06, 0.022, r.y + 0.034, r.z - 0.005);
  kd.box(M.polymer, 0.05, 0.007, 0.064, 0, r.y + 0.058, r.z - 0.005);
  kd.box(M.polymer, 0.05, 0.012, 0.012, 0, r.y + 0.014, r.z - 0.03);
  kd.box(M.gunMetal, 0.014, 0.01, 0.02, 0.026, r.y + 0.016, r.z + 0.012);
  kd.cylX(M.gunMetal, 0.008, 0.014, 0.032, r.y + 0.018, r.z + 0.02, 10);
  kd.box(M.holoGlass, 0.038, 0.034, 0.002, 0, r.y + 0.036, r.z - 0.03);
  kd.build(dot);
  const red = new THREE.Mesh(new THREE.CircleGeometry(0.0011, 10), M.redDot);
  red.position.set(0, r.y + 0.036, r.z - 0.033);
  dot.add(red);
  group.add(dot);
  info.dot = { y: r.y + 0.036, rear: r.z + 0.03 };

  // magnified scope: rings, tube, objective + ocular bells, turrets, lenses
  const sc = new THREE.Group();
  sc.name = 'optic_scope';
  const ks = new Kit();
  const tr = big ? 0.017 : 0.014, len = big ? 0.26 : 0.19, cy = r.y + (big ? 0.042 : 0.034);
  const zf = r.z - len / 2, zb = r.z + len / 2;
  for (const dz of [-len * 0.28, len * 0.22]) {
    ks.box(M.darkSteel, 0.03, cy - r.y, 0.018, 0, r.y + (cy - r.y) / 2, r.z + dz);
    ks.ring(M.darkSteel, tr + 0.002, 0.0035, 0, cy, r.z + dz);
  }
  ks.tube(M.darkSteel, tr, tr, len, 0, cy, r.z);
  ks.tube(M.darkSteel, tr, tr * 1.65, len * 0.22, 0, cy, zf - len * 0.08);
  ks.tube(M.darkSteel, tr * 1.35, tr, len * 0.16, 0, cy, zb + len * 0.04);
  ks.cylY(M.gunMetal, 0.009, 0.022, 0, cy + tr + 0.008, r.z - 0.01, 10);
  ks.cylX(M.gunMetal, 0.009, 0.022, tr + 0.008, cy, r.z - 0.01, 10);
  ks.ring(M.rubber, tr * 1.35, 0.003, 0, cy, zb + len * 0.12);
  ks.build(sc);
  const lensF = new THREE.Mesh(new THREE.CircleGeometry(tr * 1.55, 16), M.scopeLens);
  lensF.position.set(0, cy, zf - len * 0.19);
  lensF.rotation.y = Math.PI;
  const glint = new THREE.Mesh(new THREE.CircleGeometry(tr * 0.35, 8), M.lensGlint);
  glint.position.set(tr * 0.5, cy + tr * 0.5, zf - len * 0.191);
  glint.rotation.y = Math.PI;
  const lensB = new THREE.Mesh(new THREE.CircleGeometry(tr * 1.2, 16), M.scopeLens);
  lensB.position.set(0, cy, zb + len * 0.12);
  sc.add(lensF, glint, lensB);
  group.add(sc);
  info.scope = { y: cy, rear: zb + len * 0.12 };
}

// iron sights that fold away (are hidden) when an optic is mounted
function ironRear(group, build) {
  const g = new THREE.Group();
  g.name = 'iron_rear';
  const k = new Kit();
  build(k);
  k.build(g);
  group.add(g);
}

function finish(k, group, info) {
  k.build(group);
  // muzzle bore: a black disc so the barrel reads as hollow
  const bore = new THREE.Mesh(new THREE.CircleGeometry(info.boreR || 0.006, 10), M.bore);
  bore.position.set(0, info.muzzle[0], info.muzzle[1] - 0.0005);
  bore.rotation.y = Math.PI;
  group.add(bore);
}

// separate moving part: built in its own Kit and added as a named group so reload / racking can move it
function movingPart(g, name, fn) {
  const k = new Kit();
  fn(k);
  const grp = new THREE.Group();
  grp.name = name;
  k.build(grp);
  g.add(grp);
  return grp;
}
// magazine: 'mag' sits in the gun, 'mag2' is an identical spare that the supporting hand brings (see ReloadAnim.js)
function addMag(g, info, spec, fn) {
  const mag = movingPart(g, 'mag', fn);
  const m2 = mag.clone();
  m2.name = 'mag2';
  m2.visible = false;
  g.add(m2);
  info.reload = spec;
}
// suppressor: hidden until the player screws it on (J)
function addSilencer(g, info, len, r) {
  const grp = new THREE.Group();
  grp.name = 'silencer';
  grp.visible = false;
  const k = new Kit();
  const y = info.muzzle[0], z0 = info.muzzle[1];
  k.tube(M.darkSteel, r, r, len, 0, y, z0 - len / 2 + 0.012, 16);
  k.tube(M.gunMetal, r * 1.07, r * 1.07, 0.012, 0, y, z0 + 0.0, 16);
  k.tube(M.gunMetal, r * 1.07, r * 1.07, 0.01, 0, y, z0 - len + 0.014, 16);
  for (let i = 1; i < 5; i++) k.tube(M.blued, r * 1.04, r * 1.04, 0.004, 0, y, z0 - (len * i) / 5, 16);
  k.build(grp);
  const cap = new THREE.Mesh(new THREE.CircleGeometry(r * 0.32, 10), M.bore);
  cap.position.set(0, y, z0 - len + 0.0085);
  cap.rotation.y = Math.PI;
  grp.add(cap);
  g.add(grp);
  info.canSilence = true;
  info.silencerLen = len - 0.012;
}

// 9mm "M1911-style" steel pistol and the polymer Glock share one frame; the slide, mag, grip and sights differ
function buildPistol(g, glock) {
  const k = new Kit();
  const A = glock ? 0.3 : 0.2;           // grip lean: the bottom sits further back
  const cA = Math.cos(A), sA = Math.sin(A);
  const gTop = [0.034, 0.012];            // grip top (y, z)
  const gLen = glock ? 0.1 : 0.094;
  const gcy = gTop[0] - cA * gLen / 2, gcz = gTop[1] + sA * gLen / 2;
  const frameMat = glock ? M.polymer : M.gunMetal;
  const slideMat = glock ? M.blued : M.darkSteel;
  // ---- slide group (racks back) ----
  movingPart(g, 'slide', (s) => {
    s.box(slideMat, 0.03, 0.032, 0.19, 0, 0.069, -0.06);
    if (glock) { s.box(slideMat, 0.022, 0.008, 0.19, 0, 0.088, -0.06); s.box(M.darkSteel, 0.031, 0.006, 0.19, 0, 0.056, -0.06); }
    else { s.box(M.blued, 0.032, 0.006, 0.19, 0, 0.054, -0.06); }
    for (let i = 0; i < 5; i++) {
      s.box(M.darkSteel, 0.0315, 0.024, 0.003, 0, 0.069, 0.012 + i * 0.0055);
      s.box(M.darkSteel, 0.0315, 0.02, 0.003, 0, 0.069, -0.115 - i * 0.0055);
    }
    s.box(M.blued, 0.004, 0.014, 0.034, 0.0152, 0.077, -0.035);          // ejection port
    s.box(M.darkSteel, 0.008, 0.012, 0.01, 0, 0.088 + (glock ? 0.004 : 0), 0.03);   // slide back plate
    const sy = glock ? 0.096 : 0.0905;
    s.box(M.darkSteel, 0.009, 0.012, 0.01, -0.0105, sy, 0.028);           // rear sight ears
    s.box(M.darkSteel, 0.009, 0.012, 0.01, 0.0105, sy, 0.028);
    s.box(M.darkSteel, 0.005, 0.011, 0.008, 0, sy - 0.001, -0.148);       // front post
    s.box(M.sightDot, 0.0025, 0.0025, 0.001, -0.0105, sy + 0.003, 0.0225);
    s.box(M.sightDot, 0.0025, 0.0025, 0.001, 0.0105, sy + 0.003, 0.0225);
    s.box(M.sightDot, 0.0025, 0.0025, 0.001, 0, sy + 0.002, -0.1523);
  });
  // ---- frame ----
  k.tube(M.gunMetal, 0.008, 0.008, 0.012, 0, 0.072, -0.158);               // barrel tip
  k.box(frameMat, 0.029, 0.022, 0.175, 0, 0.044, -0.05);
  k.box(frameMat, 0.025, 0.012, 0.05, 0, 0.028, -0.11);                    // dust cover / rail
  for (let i = 0; i < 3; i++) k.box(frameMat, 0.028, 0.004, 0.006, 0, 0.022, -0.095 - i * 0.012);
  triggerGroup(k, frameMat, 0.04, -0.03, 0.055);
  k.box(frameMat, 0.029, gLen, 0.046, 0, gcy, gcz, -A);                    // grip
  k.box(frameMat, 0.026, 0.01, 0.03, 0, 0.037, 0.04, glock ? 0.3 : -0.4);  // beavertail / tang
  if (glock) {
    for (let i = 0; i < 6; i++) { k.box(M.rubber, 0.0305, 0.006, 0.0035, 0, gcy + 0.036 - i * 0.012, gcz - 0.02 - i * 0.0006, -A); k.box(M.rubber, 0.0305, 0.006, 0.0035, 0, gcy + 0.036 - i * 0.012, gcz + 0.02 + i * 0.0006, -A); }
    k.box(M.darkSteel, 0.005, 0.009, 0.006, 0, 0.0, -0.03 - 0.027);          // trigger safety blade
    k.box(M.darkSteel, 0.03, 0.012, 0.006, 0, 0.03, -0.135);                 // accessory rail slots
    k.box(M.darkSteel, 0.03, 0.012, 0.006, 0, 0.03, -0.122);
    k.box(M.darkSteel, 0.006, 0.01, 0.016, 0.017, 0.058, 0.0);               // slide stop lever
  } else {
    k.box(M.wood, 0.004, gLen * 0.86, 0.04, 0.0165, gcy, gcz, -A);           // walnut grip panels
    k.box(M.wood, 0.004, gLen * 0.86, 0.04, -0.0165, gcy, gcz, -A);
    for (let i = 0; i < 6; i++) { k.box(M.woodLight, 0.0045, 0.003, 0.038, 0.0166, gcy + 0.03 - i * 0.012, gcz - 0.002 + i * 0.002, -A); k.box(M.woodLight, 0.0045, 0.003, 0.038, -0.0166, gcy + 0.03 - i * 0.012, gcz - 0.002 + i * 0.002, -A); }
    k.box(M.darkSteel, 0.008, 0.022, 0.012, 0, 0.078, 0.055, 0.5);            // hammer
    k.box(M.chrome, 0.006, 0.01, 0.018, 0.017, 0.058, 0.0);                   // slide stop lever
  }
  // ---- magazine ----
  const mLen = gLen + (glock ? 0.012 : 0.006);
  const mcy = gcy - 0.003 * cA, mcz = gcz + 0.003 * sA;
  const bcy = gcy - cA * (mLen / 2 + 0.002), bcz = gcz + sA * (mLen / 2 + 0.002);
  const info = {
    muzzle: [0.072, -0.165], boreR: 0.0055, iron: { y: glock ? 0.1 : 0.0925, rear: 0.028 },
    R: [0, gcy + 0.012, gcz - 0.002], L: [-0.017, gcy - 0.012, gcz + 0.012], hip: [0.17, -0.17, -0.42], eye: 0.36, twoHandPistol: true,
  };
  finish(k, g, info);
  addMag(g, info, {
    type: 'mag', dir: [0, -cA, sA], travel: 0.16, base: [0, bcy, bcz], pouch: [-0.34, -0.24, 0.32],
    rack: { part: 'slide', grip: [0, glock ? 0.094 : 0.088, 0.012], dir: [0, 0, 1], travel: 0.05 },
  }, (m) => {
    m.box(M.darkSteel, 0.022, mLen, 0.034, 0, mcy, mcz, -A);
    m.box(glock ? M.polymer : M.blued, glock ? 0.033 : 0.031, 0.01, 0.046, 0, bcy, bcz, -A);
  });
  addSilencer(g, info, 0.13, 0.0135);
  return info;
}

// ---------------------------------------------------------------- the guns
const BUILDERS = {
  pistol(g) { return buildPistol(g, false); },
  glock(g) { return buildPistol(g, true); },

  mauser(g) {
    const k = new Kit();
    // C96 "broomhandle", built chunky: milled receiver with side recesses, magazine housing ahead of the trigger,
    // long barrel with a big base block, ring hammer, tangent rear sight, ribbed walnut grip
    k.box(M.blued, 0.04, 0.062, 0.16, 0, 0.06, -0.015);
    k.box(M.darkSteel, 0.042, 0.034, 0.1, 0, 0.058, -0.02);
    for (let i = 0; i < 4; i++) k.box(M.gunMetal, 0.0425, 0.005, 0.09, 0, 0.044 + i * 0.012, -0.02);
    k.box(M.blued, 0.036, 0.076, 0.058, 0, 0.012, -0.078); // magazine housing
    for (let i = 0; i < 5; i++) k.box(M.darkSteel, 0.0375, 0.004, 0.056, 0, -0.016 + i * 0.014, -0.078);
    k.box(M.blued, 0.03, 0.03, 0.05, 0, 0.075, -0.11);
    k.tube(M.blued, 0.0125, 0.0125, 0.04, 0, 0.074, -0.12);
    k.tube(M.blued, 0.01, 0.01, 0.17, 0, 0.074, -0.22);
    k.tube(M.darkSteel, 0.0115, 0.0115, 0.02, 0, 0.074, -0.3);
    k.box(M.blued, 0.007, 0.016, 0.014, 0, 0.09, -0.295); // front blade
    k.ring(M.blued, 0.0125, 0.0042, 0, 0.09, 0.068, 0, Math.PI / 2); // ring hammer
    k.box(M.darkSteel, 0.026, 0.016, 0.04, 0, 0.09, 0.04); // bolt / rear
    triggerGroup(k, M.blued, 0.04, -0.015, 0.05);
    // the "broomhandle": thick ribbed walnut grip
    k.box(M.wood, 0.04, 0.13, 0.045, 0, -0.022, 0.066, -0.12);
    for (let i = 0; i < 8; i++) k.box(M.woodLight, 0.041, 0.0035, 0.046, 0, 0.026 - i * 0.0145, 0.0605 + i * 0.0017, -0.12);
    k.box(M.blued, 0.034, 0.014, 0.05, 0, -0.092, 0.08, -0.12);
    k.cylX(M.blued, 0.0095, 0.04, 0, -0.088, 0.082); // lanyard ring pin
    ironRear(g, (r) => { r.box(M.blued, 0.024, 0.01, 0.045, 0, 0.1, 0.0); r.box(M.blued, 0.009, 0.014, 0.007, -0.008, 0.108, 0.02); r.box(M.blued, 0.009, 0.014, 0.007, 0.008, 0.108, 0.02); });
    const info = { muzzle: [0.074, -0.31], boreR: 0.007, iron: { y: 0.1, rear: 0.02 }, R: [0, -0.03, 0.065], L: [-0.016, -0.06, 0.05], hip: [0.17, -0.17, -0.42], eye: 0.36, twoHandPistol: true, canSilence: true };
    finish(k, g, info);
    addMag(g, info, { type: 'mag', dir: [0, -1, 0], travel: 0.13, base: [0, -0.03, -0.078], pouch: [-0.34, -0.24, 0.32] }, (m) => {
      m.box(M.darkSteel, 0.03, 0.072, 0.046, 0, 0.012, -0.078);
      m.box(M.blued, 0.04, 0.01, 0.056, 0, -0.03, -0.078);
    });
    addSilencer(g, info, 0.15, 0.015);
    return info;
  },

  revolver(g) {
    const k = new Kit();
    // frame, heavy barrel with full underlug and vented rib, hammer, rubber combat grip
    k.box(M.chrome, 0.026, 0.052, 0.075, 0, 0.056, 0.012);
    k.box(M.chrome, 0.03, 0.012, 0.05, 0, 0.036, -0.012); // frame bottom under the cylinder
    k.tube(M.chrome, 0.011, 0.011, 0.15, 0, 0.074, -0.11);
    k.box(M.chrome, 0.018, 0.02, 0.15, 0, 0.06, -0.11);
    k.box(M.gunMetal, 0.012, 0.006, 0.15, 0, 0.087, -0.11);
    for (let i = 0; i < 6; i++) k.box(M.chrome, 0.013, 0.004, 0.006, 0, 0.092, -0.05 - i * 0.022);
    k.box(M.darkSteel, 0.005, 0.014, 0.016, 0, 0.092, -0.178); // ramp front sight
    k.box(M.chrome, 0.008, 0.02, 0.016, 0, 0.08, 0.055, -0.6); // hammer spur
    triggerGroup(k, M.chrome, 0.035, 0.0, 0.045);
    k.box(M.rubber, 0.034, 0.1, 0.042, 0, 0.004, 0.037, -0.3);
    for (let i = 0; i < 3; i++) k.box(M.rubber, 0.036, 0.008, 0.012, 0, 0.026 - i * 0.026, 0.02 + i * 0.012, -0.3);
    k.box(M.chrome, 0.026, 0.03, 0.03, 0, 0.04, 0.042); // frame tang down into the grip
    k.box(M.darkSteel, 0.012, 0.01, 0.02, 0, 0.094, 0.04); // rear sight
    const info = { muzzle: [0.074, -0.187], boreR: 0.006, iron: { y: 0.099, rear: 0.04 }, R: [0, -0.015, 0.04], L: [-0.014, -0.045, 0.04], hip: [0.17, -0.17, -0.42], eye: 0.36, twoHandPistol: true };
    finish(k, g, info);
    // swing-out cylinder: pivots on the crane at its lower left (rotates about the barrel axis)
    const PV = [-0.02, 0.04, -0.012];
    const cyl = new THREE.Group(); cyl.name = 'cyl'; cyl.position.set(PV[0], PV[1], PV[2]);
    const kc = new Kit();
    const rx = (x) => x - PV[0], ry = (y) => y - PV[1], rz = (z) => z - PV[2];
    kc.tube(M.chrome, 0.0215, 0.0215, 0.046, rx(0), ry(0.058), rz(-0.012), 18);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.52; kc.box(M.gunMetal, 0.007, 0.007, 0.047, rx(Math.cos(a) * 0.0215), ry(0.058 + Math.sin(a) * 0.0215), rz(-0.012)); }
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; kc.tube(M.bore, 0.0052, 0.0052, 0.002, rx(Math.cos(a) * 0.0125), ry(0.058 + Math.sin(a) * 0.0125), rz(-0.0355), 8); }
    kc.build(cyl);
    const rounds = new THREE.Group(); rounds.name = 'rounds';
    const kr = new Kit();
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; kr.tube(M.brass, 0.0048, 0.0048, 0.012, rx(Math.cos(a) * 0.0125), ry(0.058 + Math.sin(a) * 0.0125), rz(0.0125), 8); }
    kr.build(rounds); cyl.add(rounds);
    g.add(cyl);
    // speedloader (the spare): disc + six cartridges, home position = the cylinder
    const sl = new THREE.Group(); sl.name = 'mag2'; sl.visible = false;
    const ks = new Kit();
    ks.tube(M.darkSteel, 0.02, 0.02, 0.01, 0, 0.058, 0.0);
    ks.tube(M.rubber, 0.007, 0.007, 0.035, 0, 0.058, 0.02);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; ks.tube(M.brass, 0.0048, 0.0048, 0.04, Math.cos(a) * 0.0125, 0.058 + Math.sin(a) * 0.0125, -0.02, 8); }
    ks.build(sl); g.add(sl);
    info.reload = { type: 'revolver', cyl: [-0.03, 0.05, -0.012], pouch: [-0.34, -0.24, 0.32], entry: [-0.03, 0.058, 0.16], swing: 1.25 };
    return info;
  },

  smg(g) {
    const k = new Kit();
    // stamped receiver with ribbed top cover, barrel nut, short barrel, grip-mag, folding wire stock
    k.box(M.darkSteel, 0.042, 0.056, 0.2, 0, 0.056, -0.05);
    for (let i = 0; i < 6; i++) k.box(M.blued, 0.044, 0.004, 0.006, 0, 0.085, -0.13 + i * 0.03);
    k.tube(M.gunMetal, 0.015, 0.015, 0.02, 0, 0.06, -0.16);
    k.tube(M.darkSteel, 0.009, 0.009, 0.05, 0, 0.06, -0.19);
    k.box(M.polymer, 0.036, 0.11, 0.046, 0, -0.028, 0.0, 0.1);
    k.box(M.rubber, 0.038, 0.07, 0.03, 0, -0.02, 0.006, 0.1);
    triggerGroup(k, M.darkSteel, 0.03, -0.04, 0.05);
    k.box(M.darkSteel, 0.004, 0.008, 0.2, -0.018, 0.045, 0.14);
    k.box(M.darkSteel, 0.004, 0.008, 0.2, 0.018, 0.045, 0.14);
    k.box(M.rubber, 0.044, 0.05, 0.012, 0, 0.04, 0.245);
    // hooded front post + aperture rear
    k.box(M.darkSteel, 0.004, 0.016, 0.006, 0, 0.096, -0.135);
    k.box(M.darkSteel, 0.003, 0.022, 0.016, -0.01, 0.096, -0.135);
    k.box(M.darkSteel, 0.003, 0.022, 0.016, 0.01, 0.096, -0.135);
    ironRear(g, (r) => {
      r.box(M.darkSteel, 0.026, 0.005, 0.008, 0, 0.11, 0.035);
      r.box(M.darkSteel, 0.026, 0.008, 0.008, 0, 0.0885, 0.035);
      r.box(M.darkSteel, 0.006, 0.026, 0.008, -0.01, 0.1, 0.035);
      r.box(M.darkSteel, 0.006, 0.026, 0.008, 0.01, 0.1, 0.035);
    });
    const info = { muzzle: [0.06, -0.215], boreR: 0.006, iron: { y: 0.101, rear: 0.035 }, rail: { y: 0.088, z: -0.05 }, R: [0, -0.025, 0.004], L: [0, -0.045, -0.13], hip: [0.15, -0.16, -0.32], eye: 0.2 };
    finish(k, g, info);
    movingPart(g, 'bolt', (b) => b.box(M.gunMetal, 0.008, 0.016, 0.03, -0.024, 0.07, -0.02));
    addMag(g, info, { type: 'mag', dir: [0, -0.995, -0.1], travel: 0.14, base: [0, -0.1, 0.007], pouch: [-0.34, -0.24, 0.32], rack: { part: 'bolt', grip: [-0.024, 0.078, -0.02], dir: [0, 0, 1], travel: 0.045 } }, (m) => {
      m.box(M.darkSteel, 0.028, 0.11, 0.034, 0, -0.04, 0.004, 0.1);
      m.box(M.darkSteel, 0.034, 0.012, 0.04, 0, -0.096, 0.007, 0.1);
    });
    addSilencer(g, info, 0.17, 0.016);
    return info;
  },

  tommy(g) {
    const k = new Kit();
    // receiver with cocking knob on top, finned barrel, Cutts compensator, vertical foregrip, 50-round drum, walnut stock
    k.box(M.blued, 0.04, 0.052, 0.2, 0, 0.066, -0.03);
    k.tube(M.blued, 0.0115, 0.0115, 0.26, 0, 0.068, -0.26);
    for (let i = 0; i < 9; i++) k.tube(M.darkSteel, 0.017, 0.017, 0.006, 0, 0.068, -0.15 - i * 0.016);
    k.box(M.blued, 0.03, 0.03, 0.05, 0, 0.07, -0.415);
    for (let i = 0; i < 3; i++) k.box(M.bore, 0.031, 0.004, 0.006, 0, 0.082, -0.4 - i * 0.012);
    k.box(M.wood, 0.026, 0.09, 0.034, 0, 0.008, -0.2, -0.12);
    for (let i = 0; i < 3; i++) k.box(M.woodLight, 0.027, 0.006, 0.035, 0, 0.02 - i * 0.025, -0.2 + i * 0.003, -0.12);
    k.cylX(M.blued, 0.07, 0.04, 0, -0.035, -0.075, 24); // drum
    k.cylX(M.darkSteel, 0.05, 0.042, 0, -0.035, -0.075, 20);
    k.cylX(M.gunMetal, 0.012, 0.046, 0, -0.035, -0.075, 10);
    triggerGroup(k, M.blued, 0.04, 0.02, 0.05);
    k.box(M.wood, 0.03, 0.095, 0.04, 0, -0.012, 0.065, 0.2);
    k.box(M.wood, 0.034, 0.072, 0.27, 0, 0.034, 0.225, 0.08);
    k.box(M.wood, 0.034, 0.05, 0.1, 0, 0.06, 0.12);
    k.box(M.darkSteel, 0.036, 0.085, 0.01, 0, 0.026, 0.36, 0.08);
    k.box(M.blued, 0.004, 0.014, 0.006, 0, 0.1, -0.395); // front blade
    ironRear(g, (r) => { r.box(M.blued, 0.024, 0.006, 0.03, 0, 0.096, 0.055); r.box(M.blued, 0.0028, 0.022, 0.0035, -0.009, 0.107, 0.06); r.box(M.blued, 0.0028, 0.022, 0.0035, 0.009, 0.107, 0.06); r.box(M.blued, 0.024, 0.0028, 0.0035, 0, 0.116, 0.06); });
    const info = { muzzle: [0.07, -0.44], boreR: 0.0075, iron: { y: 0.107, rear: 0.06 }, R: [0, -0.03, 0.06], L: [0, -0.02, -0.2], hip: [0.16, -0.18, -0.26], eye: 0.17 };
    finish(k, g, info);
    return info;
  },

  rifle(g) {
    const k = new Kit();
    // M4: upper + lower receiver, flat-top rail, quad-rail handguard, gas block front sight, flash hider,
    // curved STANAG mag, pistol grip, buffer tube + collapsible stock, charging handle, forward assist
    k.box(M.darkSteel, 0.038, 0.044, 0.2, 0, 0.074, -0.03);
    k.box(M.darkSteel, 0.034, 0.04, 0.17, 0, 0.034, -0.015);
    k.rail(M.blued, 0.1, -0.13, 0.07);
    k.box(M.gunMetal, 0.008, 0.018, 0.03, 0.022, 0.07, -0.01); // ejection port cover
    k.tube(M.gunMetal, 0.008, 0.008, 0.02, 0.024, 0.078, 0.03); // forward assist
    k.box(M.polymer, 0.046, 0.046, 0.2, 0, 0.07, -0.23);
    k.rail(M.polymer, 0.1, -0.33, -0.13);
    for (let i = 0; i < 6; i++) k.box(M.darkSteel, 0.048, 0.03, 0.006, 0, 0.07, -0.15 - i * 0.032);
    k.tube(M.darkSteel, 0.0075, 0.0075, 0.17, 0, 0.07, -0.42);
    k.box(M.darkSteel, 0.026, 0.03, 0.03, 0, 0.078, -0.345);
    k.box(M.darkSteel, 0.004, 0.03, 0.01, 0, 0.106, -0.345);
    k.box(M.darkSteel, 0.016, 0.006, 0.01, 0, 0.096, -0.345);
    k.tube(M.darkSteel, 0.011, 0.011, 0.045, 0, 0.07, -0.525);
    for (let i = 0; i < 3; i++) k.box(M.bore, 0.0225, 0.003, 0.03, 0, 0.07, -0.525, 0, 0, (i * Math.PI) / 3);
    triggerGroup(k, M.darkSteel, 0.02, 0.01, 0.055);
    k.box(M.polymer, 0.028, 0.085, 0.04, 0, -0.022, 0.065, 0.32);
    k.tube(M.darkSteel, 0.014, 0.014, 0.16, 0, 0.068, 0.155);
    k.box(M.polymer, 0.036, 0.06, 0.11, 0, 0.055, 0.24);
    k.box(M.polymer, 0.034, 0.03, 0.08, 0, 0.088, 0.22);
    k.box(M.rubber, 0.04, 0.085, 0.014, 0, 0.045, 0.3);
    k.box(M.darkSteel, 0.004, 0.02, 0.06, -0.019, 0.03, 0.12); // sling plate
    ironRear(g, (r) => { r.box(M.darkSteel, 0.02, 0.008, 0.024, 0, 0.103, 0.05); r.box(M.darkSteel, 0.0028, 0.02, 0.0035, -0.008, 0.117, 0.055); r.box(M.darkSteel, 0.0028, 0.02, 0.0035, 0.008, 0.117, 0.055); r.box(M.darkSteel, 0.02, 0.0028, 0.0035, 0, 0.13, 0.055); });
    const info = { muzzle: [0.07, -0.55], boreR: 0.0065, iron: { y: 0.121, rear: 0.055 }, rail: { y: 0.1, z: -0.04 }, R: [0, -0.03, 0.06], L: [0, 0.03, -0.26], hip: [0.15, -0.17, -0.26], eye: 0.16 };
    finish(k, g, info);
    addOptics(g, info, {});
    movingPart(g, 'bolt', (b) => b.box(M.darkSteel, 0.03, 0.01, 0.02, 0, 0.09, 0.075));
    addMag(g, info, { type: 'mag', dir: [0, -0.98, -0.18], travel: 0.17, base: [0, -0.125, -0.05], pouch: [-0.34, -0.24, 0.34], rack: { part: 'bolt', grip: [0, 0.095, 0.075], dir: [0, 0, 1], travel: 0.055 } }, (m) => {
      m.box(M.polymer, 0.026, 0.085, 0.05, 0, -0.025, -0.07, 0.1);
      m.box(M.polymer, 0.026, 0.07, 0.048, 0, -0.088, -0.061, 0.3);
      m.box(M.darkSteel, 0.03, 0.008, 0.054, 0, -0.123, -0.05, 0.3);
    });
    addSilencer(g, info, 0.2, 0.017);
    return info;
  },

  ak47(g) {
    const k = new Kit();
    // stamped receiver with rivets + dust cover, wooden handguard and gas tube cover, gas block, front sight tower,
    // slant muzzle brake, bakelite banana mag, wooden grip + stock, tangent rear sight, cleaning rod
    k.box(M.blued, 0.04, 0.05, 0.24, 0, 0.055, -0.02);
    k.box(M.darkSteel, 0.036, 0.014, 0.2, 0, 0.086, -0.0);
    for (let i = 0; i < 4; i++) k.ball(M.gunMetal, 0.0035, 0.0205, 0.04, -0.1 + i * 0.06);
    k.box(M.darkSteel, 0.008, 0.012, 0.05, 0.024, 0.068, -0.02); // safety lever
    k.box(M.wood, 0.046, 0.04, 0.17, 0, 0.052, -0.225);
    for (let i = 0; i < 3; i++) k.box(M.woodLight, 0.047, 0.004, 0.16, 0, 0.044 + i * 0.008, -0.225);
    k.tube(M.wood, 0.016, 0.016, 0.15, 0, 0.088, -0.23);
    k.tube(M.blued, 0.009, 0.009, 0.08, 0, 0.088, -0.35);
    k.box(M.blued, 0.03, 0.032, 0.03, 0, 0.078, -0.32);
    k.tube(M.blued, 0.008, 0.008, 0.2, 0, 0.065, -0.42);
    k.box(M.blued, 0.026, 0.05, 0.02, 0, 0.08, -0.47);
    k.box(M.blued, 0.004, 0.014, 0.006, 0, 0.104, -0.47);
    k.box(M.blued, 0.004, 0.026, 0.01, -0.011, 0.1, -0.47);
    k.box(M.blued, 0.004, 0.026, 0.01, 0.011, 0.1, -0.47);
    k.tube(M.blued, 0.004, 0.004, 0.25, 0, 0.042, -0.4, 6); // cleaning rod
    k.tube(M.darkSteel, 0.011, 0.011, 0.04, 0, 0.065, -0.535);
    triggerGroup(k, M.blued, 0.03, 0.01, 0.055);
    k.box(M.bakelite, 0.028, 0.085, 0.036, 0, -0.022, 0.07, 0.32);
    k.box(M.wood, 0.034, 0.06, 0.26, 0, 0.032, 0.235, 0.14);
    k.box(M.wood, 0.034, 0.08, 0.05, 0, 0.022, 0.36, 0.14);
    k.box(M.darkSteel, 0.036, 0.084, 0.008, 0, 0.018, 0.386, 0.14);
    ironRear(g, (r) => { r.box(M.blued, 0.022, 0.01, 0.06, 0, 0.096, -0.11); r.box(M.blued, 0.008, 0.01, 0.008, -0.007, 0.106, -0.085); r.box(M.blued, 0.008, 0.01, 0.008, 0.007, 0.106, -0.085); });
    const info = { muzzle: [0.065, -0.555], boreR: 0.007, iron: { y: 0.111, rear: -0.085 }, rail: { y: 0.093, z: -0.0 }, R: [0, -0.03, 0.07], L: [0, 0.03, -0.24], hip: [0.15, -0.17, -0.26], eye: 0.24 };
    finish(k, g, info);
    addOptics(g, info, {});
    movingPart(g, 'bolt', (b) => b.box(M.darkSteel, 0.012, 0.012, 0.03, 0.026, 0.074, 0.0));
    addMag(g, info, { type: 'mag', dir: [0, -0.96, -0.28], travel: 0.18, base: [0, -0.125, -0.125], pouch: [-0.34, -0.24, 0.34], rack: { part: 'bolt', grip: [0.026, 0.078, 0.0], dir: [0, 0, 1], travel: 0.06 } }, (m) => {
      m.box(M.bakelite, 0.028, 0.06, 0.06, 0, -0.01, -0.07, 0.12);
      m.box(M.bakelite, 0.028, 0.06, 0.058, 0, -0.064, -0.088, 0.36);
      m.box(M.bakelite, 0.028, 0.055, 0.056, 0, -0.11, -0.12, 0.6);
      for (let i = 0; i < 3; i++) m.box(M.bakelite, 0.03, 0.004, 0.04, 0, -0.02 - i * 0.045, -0.07 - i * 0.022, 0.12 + i * 0.24);
    });
    addSilencer(g, info, 0.2, 0.017);
    return info;
  },

  scar(g) {
    const k = new Kit();
    // tan monolithic upper with full-length rail, side rails, reciprocating charging handle, black lower,
    // long barrel + flash hider, polymer mag, folding stock with cheek riser
    k.box(M.tan, 0.044, 0.054, 0.36, 0, 0.074, -0.12);
    k.rail(M.blued, 0.108, -0.3, 0.06);
    k.box(M.tan, 0.008, 0.016, 0.12, 0.026, 0.07, -0.24);
    k.box(M.tan, 0.008, 0.016, 0.12, -0.026, 0.07, -0.24);
    for (let i = 0; i < 6; i++) { k.box(M.blued, 0.01, 0.004, 0.006, 0.028, 0.078, -0.19 - i * 0.02); k.box(M.blued, 0.01, 0.004, 0.006, -0.028, 0.078, -0.19 - i * 0.02); }
    k.box(M.tan, 0.038, 0.04, 0.15, 0, 0.034, -0.01);
    k.tube(M.darkSteel, 0.0085, 0.0085, 0.13, 0, 0.074, -0.36);
    k.tube(M.darkSteel, 0.012, 0.012, 0.05, 0, 0.074, -0.45);
    for (let i = 0; i < 4; i++) k.box(M.bore, 0.025, 0.003, 0.034, 0, 0.074, -0.45, 0, 0, (i * Math.PI) / 4);
    triggerGroup(k, M.polymer, 0.02, 0.01, 0.055);
    k.box(M.polymer, 0.028, 0.085, 0.042, 0, -0.022, 0.065, 0.3);
    k.box(M.tan, 0.036, 0.06, 0.2, 0, 0.064, 0.17);
    k.box(M.tan, 0.03, 0.02, 0.12, 0, 0.102, 0.18);
    k.box(M.polymer, 0.04, 0.03, 0.12, 0, 0.032, 0.16);
    k.box(M.rubber, 0.042, 0.095, 0.016, 0, 0.055, 0.275);
    k.box(M.polymer, 0.026, 0.01, 0.03, 0, 0.115, -0.265); // folded front sight base
    k.box(M.polymer, 0.004, 0.02, 0.008, 0, 0.123, -0.265);
    ironRear(g, (r) => { r.box(M.polymer, 0.022, 0.012, 0.024, 0, 0.114, 0.04); r.box(M.polymer, 0.0028, 0.02, 0.0035, -0.008, 0.128, 0.045); r.box(M.polymer, 0.0028, 0.02, 0.0035, 0.008, 0.128, 0.045); r.box(M.polymer, 0.022, 0.0028, 0.0035, 0, 0.141, 0.045); });
    const info = { muzzle: [0.074, -0.475], boreR: 0.0065, iron: { y: 0.133, rear: 0.045 }, rail: { y: 0.108, z: -0.06 }, R: [0, -0.03, 0.06], L: [0, 0.03, -0.25], hip: [0.15, -0.17, -0.26], eye: 0.16 };
    finish(k, g, info);
    addOptics(g, info, {});
    movingPart(g, 'bolt', (b) => b.box(M.polymer, 0.012, 0.014, 0.022, -0.028, 0.084, -0.08));
    addMag(g, info, { type: 'mag', dir: [0, -0.98, -0.19], travel: 0.17, base: [0, -0.11, -0.057], pouch: [-0.34, -0.24, 0.34], rack: { part: 'bolt', grip: [-0.028, 0.088, -0.08], dir: [0, 0, 1], travel: 0.055 } }, (m) => {
      m.box(M.polymer, 0.027, 0.09, 0.054, 0, -0.03, -0.065, 0.12);
      m.box(M.polymer, 0.027, 0.05, 0.05, 0, -0.088, -0.057, 0.25);
      for (let i = 0; i < 4; i++) m.box(M.polymer, 0.029, 0.004, 0.05, 0, -0.01 - i * 0.022, -0.065 + i * 0.003, 0.12);
    });
    addSilencer(g, info, 0.2, 0.017);
    return info;
  },

  shotgun(g) {
    const k = new Kit();
    // receiver, vent rib barrel, mag tube + end cap, ribbed wooden pump, wooden stock with pistol-grip wrist, bead
    k.box(M.blued, 0.04, 0.06, 0.2, 0, 0.055, -0.02);
    k.box(M.darkSteel, 0.006, 0.026, 0.05, 0.021, 0.06, -0.03); // ejection port
    k.tube(M.blued, 0.012, 0.012, 0.48, 0, 0.074, -0.36);
    k.box(M.blued, 0.008, 0.004, 0.46, 0, 0.088, -0.35);
    for (let i = 0; i < 10; i++) k.box(M.blued, 0.004, 0.006, 0.004, 0, 0.085, -0.14 - i * 0.045);
    k.tube(M.darkSteel, 0.011, 0.011, 0.4, 0, 0.045, -0.32);
    k.tube(M.blued, 0.013, 0.013, 0.02, 0, 0.045, -0.53);
    triggerGroup(k, M.blued, 0.03, 0.03, 0.055);
    k.box(M.wood, 0.03, 0.07, 0.07, 0, 0.0, 0.1, 0.4);
    k.box(M.wood, 0.036, 0.06, 0.24, 0, 0.012, 0.22, -0.1);
    k.box(M.wood, 0.036, 0.1, 0.06, 0, 0.005, 0.33, -0.1);
    k.box(M.rubber, 0.038, 0.105, 0.014, 0, 0.003, 0.365, -0.1);
    k.box(M.bead, 0.006, 0.006, 0.006, 0, 0.094, -0.588);
    ironRear(g, (r) => { r.box(M.blued, 0.009, 0.01, 0.03, -0.01, 0.09, 0.0); r.box(M.blued, 0.009, 0.01, 0.03, 0.01, 0.09, 0.0); });
    const info = { muzzle: [0.074, -0.6], boreR: 0.01, iron: { y: 0.094, rear: 0.0 }, rail: { y: 0.086, z: -0.03 }, R: [0, -0.02, 0.09], L: [0, -0.01, -0.27], hip: [0.15, -0.16, -0.26], eye: 0.16 };
    finish(k, g, info);
    addOptics(g, info, {});
    movingPart(g, 'pump', (b) => {
      b.tube(M.wood, 0.021, 0.021, 0.16, 0, 0.047, -0.27, 14);
      for (let i = 0; i < 8; i++) b.tube(M.woodLight, 0.022, 0.022, 0.004, 0, 0.047, -0.205 - i * 0.018, 14);
    });
    const shell = movingPart(g, 'mag2', (b) => { b.tube(M.tankRed, 0.0108, 0.0108, 0.05, 0, 0.022, -0.012, 10); b.tube(M.brass, 0.0112, 0.0112, 0.02, 0, 0.022, 0.023, 10); });
    shell.visible = false;
    info.reload = { type: 'shell', port: [0, 0.022, 0.0], pouch: [-0.34, -0.25, 0.3], pumpTravel: 0.07 };
    return info;
  },

  sniper(g) {
    const k = new Kit();
    // round receiver, bolt handle, fluted heavy barrel, big muzzle brake, olive chassis with thumbhole stock,
    // cheek riser, folded bipod, box mag, long scope rail, folding irons
    k.tube(M.darkSteel, 0.021, 0.021, 0.22, 0, 0.065, -0.02, 14);
    k.tube(M.darkSteel, 0.016, 0.014, 0.6, 0, 0.065, -0.43, 12);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2; k.box(M.gunMetal, 0.004, 0.004, 0.42, Math.cos(a) * 0.015, 0.065 + Math.sin(a) * 0.015, -0.42); }
    k.box(M.darkSteel, 0.046, 0.034, 0.075, 0, 0.065, -0.77);
    for (let i = 0; i < 3; i++) { k.box(M.bore, 0.047, 0.022, 0.008, 0, 0.065, -0.75 - i * 0.018); }
    k.rail(M.blued, 0.092, -0.16, 0.09);
    k.box(M.olive, 0.05, 0.05, 0.3, 0, 0.035, -0.22);
    for (let i = 0; i < 4; i++) k.box(M.darkSteel, 0.052, 0.012, 0.03, 0, 0.04, -0.12 - i * 0.07);
    k.tube(M.darkSteel, 0.005, 0.005, 0.24, -0.012, 0.005, -0.25, 6);
    k.tube(M.darkSteel, 0.005, 0.005, 0.24, 0.012, 0.005, -0.25, 6);
    k.box(M.darkSteel, 0.042, 0.065, 0.085, 0, -0.005, -0.045);
    triggerGroup(k, M.olive, 0.02, 0.04, 0.06);
    k.box(M.olive, 0.034, 0.09, 0.045, 0, -0.025, 0.08, 0.2);
    k.box(M.olive, 0.044, 0.035, 0.2, 0, 0.06, 0.2);
    k.box(M.olive, 0.044, 0.035, 0.2, 0, -0.025, 0.22);
    k.box(M.olive, 0.044, 0.12, 0.05, 0, 0.018, 0.32);
    k.box(M.olive, 0.034, 0.025, 0.14, 0, 0.088, 0.2);
    k.box(M.rubber, 0.048, 0.13, 0.02, 0, 0.018, 0.355);
    k.box(M.darkSteel, 0.008, 0.04, 0.008, 0, -0.07, 0.3); // monopod
    k.box(M.darkSteel, 0.004, 0.018, 0.008, 0, 0.096, -0.62); // folding front sight
    ironRear(g, (r) => { r.box(M.darkSteel, 0.02, 0.012, 0.02, 0, 0.098, 0.07); r.box(M.darkSteel, 0.0028, 0.02, 0.0035, -0.008, 0.11, 0.075); r.box(M.darkSteel, 0.0028, 0.02, 0.0035, 0.008, 0.11, 0.075); });
    const info = { muzzle: [0.065, -0.81], boreR: 0.009, iron: { y: 0.106, rear: 0.075 }, rail: { y: 0.092, z: -0.03 }, R: [0, -0.03, 0.08], L: [0, -0.01, -0.3], hip: [0.15, -0.17, -0.24], eye: 0.16 };
    finish(k, g, info);
    addOptics(g, info, { big: true });
    movingPart(g, 'bolt', (b) => { b.box(M.darkSteel, 0.012, 0.012, 0.04, 0.03, 0.06, 0.05, 0, 0, -0.5); b.ball(M.darkSteel, 0.011, 0.045, 0.048, 0.05); });
    addMag(g, info, { type: 'mag', dir: [0, -1, 0], travel: 0.15, base: [0, -0.075, -0.045], pouch: [-0.34, -0.24, 0.34], rack: { part: 'bolt', byRight: true, grip: [-0.01, -0.01, -0.3], dir: [0, 0, 0], travel: 0.07 } }, (m) => {
      m.box(M.darkSteel, 0.03, 0.07, 0.06, 0, -0.04, -0.045);
      m.box(M.gunMetal, 0.036, 0.01, 0.066, 0, -0.077, -0.045);
    });
    addSilencer(g, info, 0.26, 0.021);
    return info;
  },

  rpg(g) {
    const k = new Kit();
    k.tube(M.olive, 0.024, 0.024, 0.96, 0, 0.09, -0.1);
    k.tube(M.wood, 0.036, 0.036, 0.3, 0, 0.09, -0.05, 14); // wooden heat guard
    for (let i = 0; i < 3; i++) k.tube(M.darkSteel, 0.038, 0.038, 0.01, 0, 0.09, 0.09 - i * 0.12, 14);
    k.tube(M.darkSteel, 0.05, 0.026, 0.16, 0, 0.09, 0.44, 14);
    k.box(M.wood, 0.03, 0.11, 0.04, 0, 0.02, -0.16, 0.18);
    k.box(M.wood, 0.03, 0.11, 0.04, 0, 0.02, 0.06, 0.18);
    triggerGroup(k, M.darkSteel, 0.06, 0.05, 0.05);
    k.box(M.darkSteel, 0.012, 0.03, 0.06, -0.035, 0.12, -0.02); // optic mount on the left
    k.box(M.darkSteel, 0.004, 0.022, 0.006, 0, 0.127, -0.33);
    const info = { muzzle: [0.09, -0.6], boreR: 0.02, iron: { y: 0.137, rear: 0.0 }, R: [0, 0.01, 0.06], L: [0, -0.04, -0.16], hip: [0.17, -0.17, -0.2], eye: 0.3, noSights: true };
    finish(k, g, info);
    movingPart(g, 'mag', (b) => {
      b.tube(M.darkSteel, 0.026, 0.026, 0.06, 0, 0.09, -0.6);
      b.tube(M.warhead, 0.026, 0.06, 0.12, 0, 0.09, -0.69, 14);
      b.tube(M.warhead, 0.06, 0.012, 0.16, 0, 0.09, -0.83, 14);
      b.tube(M.darkSteel, 0.006, 0.006, 0.04, 0, 0.09, -0.92, 6);
    });
    info.reload = { type: 'rocket', dir: [0, 0, -1], travel: 0.4 };
    return info;
  },

  flamethrower(g) {
    const k = new Kit();
    k.box(M.gunMetal, 0.06, 0.08, 0.36, 0, 0.05, -0.08);
    k.tube(M.tankRed, 0.05, 0.05, 0.3, 0, -0.05, -0.14, 16);
    k.tube(M.chrome, 0.052, 0.052, 0.012, 0, -0.05, -0.29, 16);
    k.cylY(M.brass, 0.012, 0.03, 0, -0.0, -0.02);
    k.tube(M.darkSteel, 0.024, 0.028, 0.44, 0, 0.07, -0.44);
    for (let i = 0; i < 5; i++) k.tube(M.gunMetal, 0.03, 0.03, 0.01, 0, 0.07, -0.3 - i * 0.05);
    k.tube(M.brass, 0.036, 0.032, 0.09, 0, 0.07, -0.66);
    k.box(M.polymer, 0.03, 0.1, 0.04, 0, -0.02, 0.03, 0.2);
    k.box(M.polymer, 0.03, 0.09, 0.035, 0, 0.0, -0.3, -0.1);
    triggerGroup(k, M.gunMetal, 0.02, 0.0, 0.05);
    k.build(g);
    const pf = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.06, 8), M.pilotFlame);
    pf.position.set(0, 0.03, -0.69);
    g.add(pf);
    return { muzzle: [0.07, -0.74], iron: { y: 0.14, rear: 0.0 }, R: [0, -0.04, 0.03], L: [0, -0.04, -0.3], hip: [0.16, -0.18, -0.24], eye: 0.3, noSights: true };
  },

  minigun(g) {
    const k = new Kit();
    k.box(M.darkSteel, 0.12, 0.12, 0.3, 0, 0.04, 0.02);
    k.box(M.gunMetal, 0.13, 0.03, 0.2, 0, 0.11, 0.0);
    k.box(M.gunMetal, 0.02, 0.06, 0.14, 0, 0.15, 0.0); // carry handle
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      k.tube(M.gunMetal, 0.013, 0.013, 0.62, Math.cos(a) * 0.04, 0.05 + Math.sin(a) * 0.04, -0.42, 8);
    }
    for (const z of [-0.2, -0.45, -0.7]) k.tube(M.darkSteel, 0.062, 0.062, 0.03, 0, 0.05, z, 16);
    k.tube(M.brass, 0.06, 0.06, 0.05, 0, 0.05, -0.15, 16);
    k.box(M.tankRed, 0.08, 0.12, 0.14, 0.09, -0.03, 0.04);
    for (let i = 0; i < 6; i++) k.box(M.brass, 0.01, 0.01, 0.02, 0.05 - i * 0.008, 0.0 + i * 0.008, 0.0); // ammo belt
    k.box(M.polymer, 0.03, 0.1, 0.04, 0, -0.05, 0.13, 0.2);
    k.box(M.polymer, 0.03, 0.1, 0.04, 0, -0.05, -0.12, 0.1);
    const info = { muzzle: [0.05, -0.74], boreR: 0.04, iron: { y: 0.16, rear: 0.0 }, R: [0, -0.05, 0.13], L: [0, -0.05, -0.12], hip: [0.16, -0.2, -0.3], eye: 0.42, noSights: true };
    finish(k, g, info);
    return info;
  },

  grenade(g) {
    const k = new Kit();
    k.box(M.olive, 0.06, 0.09, 0.34, 0, 0.045, -0.02);
    k.cylX(M.darkSteel, 0.06, 0.24, 0, 0.065, -0.3, 6);
    k.tube(M.darkSteel, 0.06, 0.06, 0.24, 0, 0.065, -0.3, 6);
    for (let i = 0; i < 6; i++) { const a = (i / 6) * Math.PI * 2 + 0.5; k.tube(M.brass, 0.018, 0.018, 0.245, Math.cos(a) * 0.035, 0.065 + Math.sin(a) * 0.035, -0.3, 8); }
    k.tube(M.gunMetal, 0.03, 0.03, 0.34, 0, 0.065, -0.56, 12);
    k.box(M.wood, 0.034, 0.13, 0.045, 0, -0.04, -0.0, 0.18);
    k.box(M.wood, 0.034, 0.12, 0.04, 0, -0.03, -0.18, 0.05);
    k.box(M.wood, 0.04, 0.07, 0.22, 0, 0.0, 0.22, -0.12);
    triggerGroup(k, M.olive, 0.0, 0.03, 0.05);
    k.box(M.darkSteel, 0.03, 0.04, 0.02, 0, 0.115, -0.05); // ladder sight
    const info = { muzzle: [0.065, -0.73], boreR: 0.025, iron: { y: 0.14, rear: 0.0 }, R: [0, -0.07, 0.0], L: [0, -0.03, -0.18], hip: [0.15, -0.17, -0.26], eye: 0.3, noSights: true };
    finish(k, g, info);
    return info;
  },

  plasma(g) {
    const k = new Kit();
    k.box(M.chrome, 0.066, 0.096, 0.34, 0, 0.045, -0.08);
    k.box(M.darkSteel, 0.07, 0.02, 0.3, 0, 0.1, -0.08);
    k.tube(M.gunMetal, 0.026, 0.02, 0.4, 0, 0.06, -0.42);
    for (let i = 0; i < 4; i++) k.tube(M.plasmaGlow, 0.032, 0.032, 0.012, 0, 0.06, -0.28 - i * 0.05);
    k.box(M.polymer, 0.028, 0.09, 0.04, 0, -0.02, 0.06, 0.3);
    k.box(M.chrome, 0.05, 0.09, 0.2, 0, 0.02, 0.17);
    k.box(M.plasmaGlow, 0.052, 0.01, 0.16, 0, 0.065, 0.17);
    triggerGroup(k, M.chrome, 0.0, 0.02, 0.05);
    k.box(M.darkSteel, 0.004, 0.02, 0.006, 0, 0.114, -0.24);
    ironRear(g, (r) => { r.box(M.darkSteel, 0.0028, 0.02, 0.0035, -0.008, 0.12, 0.04); r.box(M.darkSteel, 0.0028, 0.02, 0.0035, 0.008, 0.12, 0.04); });
    const info = { muzzle: [0.06, -0.62], boreR: 0.012, iron: { y: 0.124, rear: 0.04 }, rail: { y: 0.11, z: -0.06 }, R: [0, -0.025, 0.06], L: [0, 0.0, -0.3], hip: [0.15, -0.16, -0.28], eye: 0.2 };
    finish(k, g, info);
    addOptics(g, info, {});
    addMag(g, info, { type: 'mag', dir: [0, -0.99, 0.12], travel: 0.18, base: [0, -0.13, -0.088], pouch: [-0.34, -0.24, 0.34] }, (m) => {
      m.box(M.plasmaGlow, 0.03, 0.14, 0.05, 0, -0.06, -0.1, 0.12);
      m.box(M.darkSteel, 0.036, 0.012, 0.056, 0, -0.132, -0.088, 0.12);
    });
    return info;
  },

  railgun(g) {
    const k = new Kit();
    k.box(M.darkSteel, 0.07, 0.11, 0.42, 0, 0.05, -0.06);
    k.box(M.railGlow, 0.018, 0.03, 0.7, 0.045, 0.09, -0.5);
    k.box(M.railGlow, 0.018, 0.03, 0.7, -0.045, 0.09, -0.5);
    k.box(M.chrome, 0.1, 0.02, 0.5, 0, 0.065, -0.5);
    for (let i = 0; i < 6; i++) k.box(M.darkSteel, 0.12, 0.05, 0.012, 0, 0.08, -0.3 - i * 0.08);
    k.box(M.gunMetal, 0.052, 0.1, 0.26, 0, 0.015, 0.22);
    k.box(M.polymer, 0.03, 0.09, 0.04, 0, -0.03, 0.06, 0.3);
    triggerGroup(k, M.darkSteel, 0.0, 0.02, 0.05);
    // integrated glowing scope
    k.tube(M.darkSteel, 0.026, 0.024, 0.24, 0, 0.15, -0.08);
    k.tube(M.darkSteel, 0.024, 0.034, 0.05, 0, 0.15, -0.22);
    k.box(M.darkSteel, 0.02, 0.05, 0.03, 0, 0.12, -0.05);
    k.tube(M.railGlow, 0.026, 0.026, 0.015, 0, 0.15, -0.0);
    const info = { muzzle: [0.09, -0.88], boreR: 0.02, iron: { y: 0.15, rear: 0.05 }, builtinScope: { y: 0.15, rear: 0.05 }, R: [0, -0.04, 0.06], L: [0, -0.02, -0.32], hip: [0.15, -0.17, -0.24], eye: 0.09 };
    finish(k, g, info);
    info.scope = info.builtinScope;
    movingPart(g, 'bolt', (b) => { b.box(M.darkSteel, 0.012, 0.012, 0.03, 0, 0.096, -0.06); b.ball(M.darkSteel, 0.007, 0, 0.104, -0.06); });
    addMag(g, info, { type: 'mag', dir: [0, -1, 0], travel: 0.2, base: [0, -0.115, -0.06], pouch: [-0.34, -0.24, 0.32], rack: { part: 'bolt', grip: [0, 0.104, -0.06], dir: [0, 0, 1], travel: 0.05 } }, (m) => {
      m.cylX(M.gunMetal, 0.062, 0.05, 0, -0.06, -0.06, 20);
      for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; m.box(M.darkSteel, 0.052, 0.008, 0.008, 0, -0.06 + Math.sin(a) * 0.062, -0.06 + Math.cos(a) * 0.062, -a); }
      m.box(M.darkSteel, 0.03, 0.05, 0.06, 0, -0.02, -0.06);
      m.cylX(M.brass, 0.02, 0.054, 0, -0.06, -0.06, 12);
    });
    return info;
  },
};

// screw the suppressor on / off one gun instance
export function setWeaponSilencer(group, on) {
  if (!group) return;
  const s = group.getObjectByName('silencer');
  if (s) s.visible = !!on;
}

// show the chosen optic on one gun instance; the rear iron folds away under an optic
export function setWeaponOptic(group, optic) {
  if (!group) return;
  for (const c of group.children) {
    if (c.name === 'optic_dot') c.visible = optic === 'dot';
    else if (c.name === 'optic_scope') c.visible = optic === 'scope';
    else if (c.name === 'iron_rear') c.visible = (optic === 'iron' || !optic) && !!group.userData.keepIron; // the rectangular rear-sight frames only stay on the tommy gun
  }
}

// Weapon models are built once per type and then cloned: clones share geometry + materials, so arming an NPC,
// dropping a pickup or a gang/family revenge wave never builds and uploads new geometries mid-fight.
const _weaponTemplates = new Map();
export function buildWeaponMesh(weaponId) {
  let t = _weaponTemplates.get(weaponId);
  if (!t) {
    t = buildWeaponMeshRaw(weaponId);
    _weaponTemplates.set(weaponId, t);
  }
  return { group: t.group.clone(), muzzleZ: t.muzzleZ, muzzleY: t.muzzleY, info: t.info };
}
export function weaponInfo(weaponId) {
  if (!_weaponTemplates.has(weaponId)) buildWeaponMesh(weaponId);
  return _weaponTemplates.get(weaponId)?.info || null;
}

function buildWeaponMeshRaw(weaponId) {
  const group = new THREE.Group();
  const def = WEAPON_DEFS[weaponId];
  if (BUILDERS[weaponId]) {
    const info = BUILDERS[weaponId](group);
    group.userData.keepIron = weaponId === 'tommy';
    setWeaponOptic(group, def?.optics?.[0] || 'iron');
    group.userData.muzzleZ = info.muzzle[1];
    group.userData.muzzleY = info.muzzle[0];
    return { group, muzzleZ: info.muzzle[1], muzzleY: info.muzzle[0], info };
  }

  let muzzleZ = -0.4;
  const add = (geo, mat, x, y, z, rx = 0) => { const m = new THREE.Mesh(geo, mat); m.position.set(x, y, z); m.rotation.x = rx; group.add(m); return m; };
  const addBox = (w, h, d, mat, x, y, z, rx = 0) => add(new THREE.BoxGeometry(w, h, d), mat, x, y, z, rx);
  const addCyl = (rt, rb, len, mat, x, y, z, rx = Math.PI / 2) => add(new THREE.CylinderGeometry(rt, rb, len, 8), mat, x, y, z, rx);
  if (weaponId === 'katana') {
    addCyl(0.017, 0.017, 0.26, M.wrap, 0, 0, 0.0);
    addCyl(0.03, 0.03, 0.012, M.gold, 0, 0, -0.14);
    addCyl(0.02, 0.02, 0.02, M.gold, 0, 0, 0.14);
    addBox(0.008, 0.034, 0.88, M.blade, 0, 0, -0.58);
    addBox(0.003, 0.036, 0.84, M.edgeGlow, 0, 0, -0.58).scale.set(1, 0.35, 1);
    addBox(0.008, 0.034, 0.07, M.blade, 0, 0, -1.04);
    muzzleZ = -1.04;
  } else if (weaponId === 'broadsword') {
    addCyl(0.02, 0.02, 0.3, M.wrap, 0, 0, 0.02);
    addCyl(0.034, 0.034, 0.05, M.gold, 0, 0, 0.2);
    addBox(0.34, 0.03, 0.045, M.gold, 0, 0, -0.14);
    addBox(0.012, 0.075, 1.0, M.bladeGod, 0, 0, -0.69);
    addBox(0.004, 0.02, 0.96, M.edgeFire, 0, 0, -0.69);
    addBox(0.012, 0.075, 0.1, M.bladeGod, 0, 0, -1.24);
    muzzleZ = -1.25;
  }
  group.userData.muzzleZ = muzzleZ;
  group.userData.muzzleY = 0.0;
  return { group, muzzleZ, muzzleY: 0, info: null };
}
