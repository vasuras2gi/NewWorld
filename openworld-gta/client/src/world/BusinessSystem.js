import * as THREE from 'three';
import { useBiz } from '../entities/store/useBiz';
import { getTerrainHeight, MOUNTAIN_TOWNS, ACTIVE_MAP } from './Terrain';
import { BUSINESS_SPOTS as BAY_SPOTS } from './maps/BayMap';
import { WEAPON_DEFS } from '../entities/WeaponDefs';
import { VEHICLE_SPECS } from '../entities/VehicleFactory';
import { CharacterFactory } from '../entities/CharacterFactory';
import { AnimationController } from '../animation/AnimationController';
import { InteriorBuilder } from './InteriorBuilder';

const KEEPER_KINDS = new Set(['shop', 'bank', 'gunshop', 'hotel', 'club', 'buyer', 'dealer', 'fence', 'chop']);
const KEEPER_STYLE = {
  shop: [0x16a34a, 0x1f2937], bank: [0x1e3a8a, 0x111827], gunshop: [0x78350f, 0x1f2937], hotel: [0x7c3aed, 0x111827],
  club: [0xdb2777, 0x0f172a], buyer: [0x57534e, 0x1c1917], dealer: [0x991b1b, 0x111827], fence: [0x44403c, 0x1c1917], chop: [0x0369a1, 0x1f2937],
};

// kind -> look
const KIND = {
  house: { color: 0x38bdf8, label: 'HOUSE', buyable: true },
  shop: { color: 0xfacc15, label: 'SHOP', buyable: true },
  hotel: { color: 0xa855f7, label: 'HOTEL', buyable: true },
  club: { color: 0xf472b6, label: 'CLUB', buyable: true },
  warehouse: { color: 0x94a3b8, label: 'WAREHOUSE', buyable: true },
  bank: { color: 0xfbbf24, label: 'BANK', buyable: false },
  dealer: { color: 0xef4444, label: 'DEALER', buyable: false },
  buyer: { color: 0xfb923c, label: 'BUYER', buyable: false },
  fence: { color: 0x9ca3af, label: 'FENCE', buyable: false },
  gunshop: { color: 0xf87171, label: 'GUN SHOP', buyable: false },
  chop: { color: 0x22d3ee, label: 'AUTO DEALER', buyable: false },
};
const PRICE = { house: 60000, shop: 120000, hotel: 400000, club: 260000, warehouse: 150000 };
const USES = { house: ['IDLE', 'RENT', 'HOTEL'], shop: ['IDLE', 'SHOP'], hotel: ['IDLE', 'HOTEL'], club: ['IDLE', 'CLUB'], warehouse: ['IDLE', 'RENT'] };
const RATE = { IDLE: 0, RENT: 0.006, HOTEL: 0.012, SHOP: 0.010, CLUB: 0.012 }; // of price, per minute
const GUN_PRICE = { pistol: 300, shotgun: 900, smg: 1400, rifle: 2200, sniper: 4500, rpg: 9000, flamethrower: 6500, minigun: 15000, grenade: 800, plasma: 20000, railgun: 30000 };
const CAR_PRICE = { sedan: 12000, taxi: 9000, suv: 22000, sports: 45000, monster: 38000, bike: 30000, heli: 180000, plane: 250000 };

const CLASSIC_SPOTS = [
  ['bank', 'METRO CENTRAL BANK', -111.4, 30], ['shop', '24/7 CORNER STORE', 128.6, 30], ['gunshop', 'AMMU-NATION DOWNTOWN', 111.4, 150],
  ['house', 'TOWNHOUSE 12', -128.6, 150], ['hotel', 'GRAND METRO HOTEL', -231.4, 30], ['club', 'NIGHTCLUB LUNA', 231.4, 150],
  ['fence', 'BACKROOM FENCE', -111.4, -90], ['shop', 'CITY MINI MART', 128.6, -90], ['chop', 'METRO AUTO DEALER', 111.4, -90],
  ['house', 'PARK APARTMENT', -231.4, 150],
  ['club', 'NEON PALACE', -574, 100], ['dealer', 'NEON STREET DEALER', -746, -100], ['house', 'CYBER LOFT', -574, -100], ['shop', 'NEON KONBINI', -746, 100], ['bank', 'NEO-VICE CREDIT', -906, 100],
  ['warehouse', 'DOCK WAREHOUSE', 576, 100], ['buyer', 'DOCK SMUGGLER', 564, -100], ['chop', 'HARBOR AUTO TRADE', 976, 100], ['shop', 'DOCKSIDE SHOP', 576, -100],
  ['hotel', 'SUNSTRIP CASINO HOTEL', -54, 720], ['bank', 'SUNSTRIP BANK', 126, 720], ['club', 'LUCKY 7 CASINO', -54, 880], ['house', 'DESERT VILLA', 126, 880],
  ['buyer', 'HIGH ROLLER BUYER', 126, 1040], ['gunshop', 'DESERT ARMS', -54, 1040],
  ['dealer', 'FAVELA DEALER', 706, 528], ['house', 'FAVELA HOUSE', 722, 545], ['fence', 'SLUM FENCE', 690, 510],
  ['dealer', 'JUNGLE LAB', -445, 635], ['warehouse', 'JUNGLE STASH', -430, 652],
  ['hotel', 'FROST LODGE', -520, -500], ['house', 'SNOW CABIN', -505, -522],
  ['shop', 'SADAR BAZAAR SPORTS HOUSE', -1160, 1000], ['bank', 'RANGPUR CENTRAL BANK', -1148, 1150], ['hotel', 'HOTEL GHANTAGHAR INN', -1235, 1090],
  ['buyer', 'GALI NO.4 BUYER', -1240, 1170], ['gunshop', 'STATION ARMS', -1075, 1000],
];
const SPOTS = ACTIVE_MAP === "bay" ? BAY_SPOTS.slice() : CLASSIC_SPOTS;
MOUNTAIN_TOWNS.forEach((t) => {
  const short = t.name.split(' ')[0];
  SPOTS.push(['hotel', `${short} INN`, t.x + 6.5, t.z + 22], ['house', `${short} CHALET`, t.x - 6.5, t.z - 22], ['shop', `${short} GENERAL STORE`, t.x + 22, t.z - 6.5]);
});

export const BIZ_MARKERS = SPOTS.map(([kind, name, x, z], i) => ({
  id: ACTIVE_MAP === "bay" ? `b${i}` : `m${i}`, kind, name, x, z, y: getTerrainHeight(x, z),
  price: PRICE[kind] ? Math.round(PRICE[kind] * (0.85 + ((i * 37) % 30) / 100) / 500) * 500 : 0,
}));

function makeLabel(text, sub, color) {
  const c = document.createElement('canvas');
  c.width = 512; c.height = 128;
  const g = c.getContext('2d');
  g.fillStyle = 'rgba(8,10,16,0.78)';
  g.fillRect(0, 0, 512, 128);
  g.strokeStyle = color; g.lineWidth = 6; g.strokeRect(3, 3, 506, 122);
  g.fillStyle = '#fff'; g.font = 'bold 38px system-ui'; g.textAlign = 'center';
  g.fillText(text, 256, 56);
  g.fillStyle = color; g.font = 'bold 28px system-ui';
  g.fillText(sub, 256, 100);
  const tex = new THREE.CanvasTexture(c);
  return tex;
}

export class BusinessSystem {
  constructor(scene, hooks) {
    this.scene = scene;
    this.hooks = hooks; // { player, car, police, toast, input, getMode }
    this.group = new THREE.Group();
    scene.add(this.group);
    this.markers = BIZ_MARKERS;
    this.t = 0;
    this.scanT = 0;
    this.prompt = '';
    this.near = null;
    this.rob = null;
    this.cool = {}; // robbery cooldowns
    this.mats = {};
    const beamGeo = new THREE.CylinderGeometry(0.55, 0.55, 16, 10, 1, true);
    const ringGeo = new THREE.RingGeometry(1.4, 1.9, 28);
    ringGeo.rotateX(-Math.PI / 2);
    for (const m of this.markers) {
      const k = KIND[m.kind];
      const mat = new THREE.MeshBasicMaterial({ color: k.color, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      m.mat = mat;
      const beam = new THREE.Mesh(beamGeo, mat);
      beam.position.set(m.x, m.y + 8, m.z);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: k.color, transparent: true, opacity: 0.9, toneMapped: false, side: THREE.DoubleSide }));
      ring.position.set(m.x, m.y + 0.2, m.z);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeLabel(m.name, k.label, '#' + k.color.toString(16).padStart(6, '0')), transparent: true, depthWrite: false }));
      sprite.scale.set(7, 1.75, 1);
      sprite.position.set(m.x, m.y + 5.2, m.z);
      m.group = new THREE.Group();
      m.group.add(beam, ring, sprite);
      m.sprite = sprite;
      m.ring = ring;
      m.group.visible = false;
      this.group.add(m.group);
      m.labelKey = '';
    }
    this.refreshLabels();
    this.keepers = [];
    window.__BIZ__ = this;
    if (import.meta.env?.DEV) window.__BIZSTORE__ = useBiz;
  }

  // a real walk-up shop built around the marker: walls, roof, shelves, counter and the seller inside.
  // It picks the side of the marker that is free of roads / other buildings and faces the marker.
  // A real enterable shop building (with the InteriorBuilder 'store' interior: shelves, fridges, counter) is built
  // around the marker on the first free side; the marker moves just inside its door and the seller stands behind the counter.
  // returns false when no free side exists (the plain kiosk is used then); undefined while terrain/chunks are not ready.
  // hand-placed marker coordinates sometimes land on a street: slide the marker to the nearest spot that is clear of
  // roads (curved + chunk-grid) and solid colliders, then re-seat its beam / ring / label
  snapOffRoad(m, cmgr, cs) {
    if (m._roadChecked) return;
    m._roadChecked = true;
    const rn = cmgr.roadNetwork;
    if (!rn) return;
    const bad = (x, z, pad) => {
      const lx = x - (Math.floor(x / cs) + 0.5) * cs, lz = z - (Math.floor(z / cs) + 0.5) * cs;
      return Math.abs(lx) > 24 || Math.abs(lz) > 24 || rn.isNearCurvedRoad(x, z, pad) || cmgr.resolveCollision(x, z, 1.2, m.y + 0.5).hit;
    };
    if (!bad(m.x, m.z, 1.5)) return;
    let best = null;
    for (let r = 3; r <= 45 && !best; r += 3) {
      for (let k = 0; k < 16; k++) {
        const a = (k / 16) * Math.PI * 2, x = m.x + Math.cos(a) * r, z = m.z + Math.sin(a) * r;
        if (!bad(x, z, 6)) { best = [x, z]; break; }
      }
    }
    if (!best) return;
    m.x = best[0]; m.z = best[1]; m.y = getTerrainHeight(m.x, m.z);
    const [beam, ring, sprite] = m.group.children;
    beam.position.set(m.x, m.y + 8, m.z);
    ring.position.set(m.x, m.y + 0.2, m.z);
    sprite.position.set(m.x, m.y + 5.2, m.z);
  }

  makeStoreBuilding(m) {
    const cmgr = this.hooks.chunks;
    if (!cmgr) return false;
    const cs = cmgr.chunkSize || 72;
    if (!cmgr.chunkInteriors.has(`${Math.floor(m.x / cs)},${Math.floor(m.z / cs)}`)) return undefined; // chunk not loaded yet
    this.snapOffRoad(m, cmgr, cs);
    const H = 4.3;
    const dirs = [[0, -1, 'S'], [0, 1, 'N'], [1, 0, 'W'], [-1, 0, 'E']]; // [dx,dz] marker->building, door side facing the marker
    let pick = null;
    for (const [dx, dz, side] of dirs) {
      const E = side === 'E' || side === 'W';
      const bw = E ? 9 : 11, bd = E ? 11 : 9;
      const half = E ? bw / 2 : bd / 2;
      const cx = m.x + dx * (2.6 + half), cz = m.z + dz * (2.6 + half);
      let free = true;
      for (let u = -1; u <= 1 && free; u++) for (let v = -1; v <= 1 && free; v++) {
        const px = cx + u * bw / 2, pz = cz + v * bd / 2;
        if (cmgr.roadNetwork?.isNearCurvedRoad(px, pz, -0.5)) free = false;
        else if (cmgr.resolveCollision(px, pz, 0.8, m.y + 0.5).hit) free = false;
      }
      if (free) { pick = { dx, dz, side, bw, bd, cx, cz, half }; break; }
    }
    if (!pick) return false;
    const kc = KIND[m.kind].color;
    const built = InteriorBuilder.buildEnterableBuilding({
      type: 'store', worldX: 0, worldZ: 0, lx: pick.cx, lz: pick.cz, baseY: m.y, w: pick.bw, h: H, d: pick.bd,
      doorSide: pick.side, palette: { accent: kc, wall: { gunshop: 0xb8b0a0, bank: 0xe5e0d5, hotel: 0xf0e2c8, club: 0x40344f, dealer: 0xb0a89a, fence: 0xaaa090, buyer: 0xb5a58f, chop: 0xc4c8cc }[m.kind] || 0xeee6d6 },
    });
    this.scene.add(built.group);
    cmgr.extraColliders.push(...built.colliders);
    cmgr.chunkInteriors.set(`biz_${m.id}`, [built.meta]); // so the roof hides and the interior culls like any other
    m.store = built.meta;
    // sign above the door, facing the street
    const nx = -pick.dx, nz = -pick.dz;
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(6, 1.5), new THREE.MeshBasicMaterial({ map: makeLabel(m.name, KIND[m.kind].label, '#' + kc.toString(16).padStart(6, '0')), transparent: true, toneMapped: false }));
    sign.position.set(pick.cx + nx * (pick.half + 0.35), m.y + H - 0.2, pick.cz + nz * (pick.half + 0.35));
    sign.rotation.y = Math.atan2(nx, nz);
    this.scene.add(sign);
    // move the marker just inside the doorway
    m.x = pick.cx + nx * (pick.half - 1.9); m.z = pick.cz + nz * (pick.half - 1.9);
    const [beam, ring, sprite] = m.group.children;
    beam.position.set(m.x, m.y + 8, m.z);
    ring.position.set(m.x, m.y + 0.2, m.z);
    sprite.position.set(m.x, m.y + 3.3, m.z);
    // the seller
    const [shirt, pants] = KEEPER_STYLE[m.kind] || [0x16a34a, 0x1f2937];
    const i = parseInt(m.id.slice(1), 10) || 0;
    const rig = CharacterFactory.createHumanoid({
      role: 'npc', gender: i % 4 === 0 ? 'female' : 'male', age: 'adult', job: 'citizen',
      shirtColor: shirt, pantsColor: pants, skinColor: [0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524][i % 4],
      hairColor: [0x2b1b12, 0x111111, 0x6b4423, 0x8a8a8a][i % 4], hasGlasses: i % 3 === 0,
    });
    const kp = built.meta.keeper;
    const g = new THREE.Group();
    g.position.set(kp.x, m.y + 0.14, kp.z);
    g.rotation.y = Math.atan2(nx, nz); // local +z = toward the door
    g.add(rig.group);
    this.scene.add(g);
    cmgr.extraColliders.push({ minX: kp.counter.cx - kp.counter.hx, maxX: kp.counter.cx + kp.counter.hx, minZ: kp.counter.cz - kp.counter.hz, maxZ: kp.counter.cz + kp.counter.hz, maxY: m.y + 3 });
    const k = { m, g, rig, anim: new AnimationController(rig), hands: 0, yaw: Math.PI, baseYaw: g.rotation.y, interior: true };
    k.anim.setBase('idle', 1.0);
    m.keeper = k;
    this.keepers.push(k);
    return true;
  }

  makeKeeper(m) {
    const H = this.hooks;
    const cmgr = H.chunks;
    {
      const built = this.makeStoreBuilding(m);
      if (built === undefined) return;           // chunk not loaded yet -> retry later
      if (built) return;
    }
    const [shirt, pants] = KEEPER_STYLE[m.kind] || [0x16a34a, 0x1f2937];
    const i = parseInt(m.id.slice(1), 10) || 0;
    const rig = CharacterFactory.createHumanoid({
      role: 'npc', gender: i % 4 === 0 ? 'female' : 'male', age: 'adult', job: 'citizen',
      shirtColor: shirt, pantsColor: pants, skinColor: [0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524][i % 4],
      hairColor: [0x2b1b12, 0x111111, 0x6b4423, 0x8a8a8a][i % 4], hasGlasses: i % 3 === 0,
    });
    const W = 7, D = 5, T = 3.5;
    // choose a free side: dir = unit vector from marker toward the shop centre
    const dirs = [[0, -1], [0, 1], [1, 0], [-1, 0]];
    let pick = null;
    if (cmgr) {
      for (const [dx, dz] of dirs) {
        const cx = m.x + dx * (1.2 + D / 2), cz = m.z + dz * (1.2 + D / 2);
        const ax = dx !== 0 ? D : W, az = dz !== 0 ? D : W; // footprint extents in world axes
        let free = true;
        for (let u = -1; u <= 1 && free; u++) for (let v = -1; v <= 1 && free; v++) {
          const px = cx + u * (ax / 2), pz = cz + v * (az / 2);
          if (cmgr.roadNetwork?.isNearCurvedRoad(px, pz, 1.2)) free = false;
          else if (cmgr.resolveCollision(px, pz, 0.6, m.y + 0.5).hit) free = false;
        }
        if (free) { pick = { dx, dz, cx, cz }; break; }
      }
    }
    const g = new THREE.Group();
    const std = (c, r = 0.8) => new THREE.MeshStandardMaterial({ color: c, roughness: r });
    const box = (c, x, y, z, sx, sy, sz, mat) => {
      const b = new THREE.Mesh(new THREE.BoxGeometry(sx, sy, sz), mat || std(c));
      b.position.set(x, y, z);
      b.castShadow = true; b.receiveShadow = true;
      g.add(b);
      return b;
    };
    const kc = KIND[m.kind].color;
    const wallCol = { gunshop: 0x4b5563, bank: 0xd6d3d1, hotel: 0xe7d5b5, club: 0x1e1b3a, dealer: 0x3f3f46, fence: 0x57534e, buyer: 0x6b5b4b, chop: 0x9ca3af }[m.kind] || 0xf1e7d0;
    // front is +z in local space
    box(0x8b7355, 0, 0.06, 0, W + 0.2, 0.12, D + 0.2);                      // floor
    box(wallCol, 0, T / 2, -D / 2, W, T, 0.2);                              // back wall
    box(wallCol, -W / 2, T / 2, 0, 0.2, T, D);                              // side walls
    box(wallCol, W / 2, T / 2, 0, 0.2, T, D);
    box(0x374151, 0, T + 0.12, 0.1, W + 0.8, 0.24, D + 0.9);                // roof slab
    box(kc, 0, T - 0.3, D / 2 + 0.05, W, 0.7, 0.16, new THREE.MeshStandardMaterial({ color: kc, emissive: kc, emissiveIntensity: 0.55 })); // sign band
    for (const sx of [-1, 1]) box(0x44403c, sx * (W / 2 - 0.1), T / 2 - 0.3, D / 2, 0.3, T - 0.6, 0.3); // front pillars
    // counter + till
    box(0x5b3a1e, 0, 0.52, D / 2 - 0.9, W - 1.6, 1.04, 0.7);
    box(0xd6c7a1, 0, 1.07, D / 2 - 0.9, W - 1.4, 0.08, 0.85);
    box(0x20252b, W / 2 - 1.5, 1.28, D / 2 - 0.9, 0.5, 0.32, 0.4);
    // back-wall shelves with goods
    const goods = { gunshop: [0x1f2937, 0x78350f, 0x111827], bank: [0xfacc15, 0x16a34a, 0x2563eb], hotel: [0xb45309, 0xfbbf24, 0x7c3aed], club: [0xef4444, 0x22d3ee, 0xa855f7], shop: [0xef4444, 0xfacc15, 0x22c55e, 0x3b82f6, 0xf97316] }[m.kind] || [0xef4444, 0xfacc15, 0x22c55e, 0x3b82f6];
    for (let row = 0; row < 3; row++) {
      box(0x6b4423, 0, 0.8 + row * 0.72, -D / 2 + 0.38, W - 0.8, 0.07, 0.5);
      for (let k = 0; k < 9; k++) {
        const gh = 0.28 + ((k * 7 + row * 3) % 4) * 0.06;
        box(goods[(k + row) % goods.length], -W / 2 + 0.9 + k * ((W - 1.8) / 8), 0.8 + row * 0.72 + gh / 2 + 0.04, -D / 2 + 0.38, 0.4, gh, 0.32);
      }
    }
    if (m.kind === 'gunshop') for (let k = 0; k < 5; k++) box(0x111827, -2.4 + k * 1.2, 2.55, -D / 2 + 0.2, 0.12, 0.12, 1.0).rotation.x = 0.0; // rifle rack
    if (m.kind === 'bank') box(0x93c5fd, 0, 1.7, D / 2 - 1.4, W - 1.6, 1.3, 0.06, new THREE.MeshStandardMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.25 })); // teller glass
    if (m.kind === 'club') box(0xec4899, 0, 2.9, -D / 2 + 0.15, W - 0.6, 0.12, 0.08, new THREE.MeshStandardMaterial({ color: 0xec4899, emissive: 0xec4899, emissiveIntensity: 1.4 }));
    box(0xfff1c2, 0, T - 0.05, 0, 2.6, 0.08, 0.4, new THREE.MeshStandardMaterial({ color: 0xfff1c2, emissive: 0xfff1c2, emissiveIntensity: 1.6 })); // tube light
    rig.group.position.set(0, 0.12, D / 2 - 1.9);
    g.add(rig.group);

    if (pick) {
      g.position.set(pick.cx, m.y, pick.cz);
      // local +z (front) must point from the shop centre toward the marker: (-dx,-dz)
      g.rotation.y = Math.atan2(-pick.dx, -pick.dz);
      // world-space collision boxes (walls + counter), registered once
      const cols = [];
      const wb = (ox, oz, hx, hz) => { // local offset + half-extents (local axes) -> world AABB
        const c = Math.cos(g.rotation.y), s = Math.sin(g.rotation.y);
        const wx = pick.cx + ox * c + oz * s, wz = pick.cz - ox * s + oz * c;
        const sw = Math.abs(c) > 0.5;
        const ex = sw ? hx : hz, ez = sw ? hz : hx;
        cols.push({ minX: wx - ex, maxX: wx + ex, minZ: wz - ez, maxZ: wz + ez, maxY: m.y + T + 0.3 });
      };
      wb(0, -D / 2, W / 2, 0.15); wb(-W / 2, 0, 0.15, D / 2); wb(W / 2, 0, 0.15, D / 2); wb(0, D / 2 - 0.9, (W - 1.6) / 2, 0.4);
      cmgr?.extraColliders?.push(...cols);
      m.kioskOk = true;
    } else {
      // no free side found: plain stall right behind the marker
      g.position.set(m.x, m.y, m.z - 3.4);
      g.rotation.y = 0;
    }
    this.scene.add(g);
    const k = { m, g, rig, anim: new AnimationController(rig), hands: 0, yaw: 0, baseYaw: g.rotation.y };
    k.anim.setBase('idle', 1.0);
    m.keeper = k;
    this.keepers.push(k);
  }

  updateKeepers(dt, pos) {
    for (const m of this.markers) {
      if (!KEEPER_KINDS.has(m.kind)) continue;
      const d2 = (m.x - pos.x) ** 2 + (m.z - pos.z) ** 2;
      if (!m.keeper && d2 < 90 * 90) this.makeKeeper(m);
      const k = m.keeper;
      if (!k) continue;
      const near = d2 < (k.interior ? 60 * 60 : 140 * 140);
      k.g.visible = near;
      if (!near) continue;
      const robbing = this.rob && this.rob.m === m;
      // face the customer (model forward is -z; keeper stands behind the counter facing local +z)
      const wx = pos.x - k.g.position.x, wz = pos.z - k.g.position.z;
      const world = Math.atan2(-wx, -wz);
      let rel = Math.atan2(Math.sin(world - k.baseYaw - Math.PI), Math.cos(world - k.baseYaw - Math.PI));
      rel = Math.max(-1.0, Math.min(1.0, rel));
      const want = Math.PI + rel;
      k.yaw += Math.atan2(Math.sin(want - k.yaw), Math.cos(want - k.yaw)) * (1 - Math.exp(-4 * dt));
      k.rig.group.rotation.y = k.yaw;
      if (d2 < 45 * 45) {
        k.anim.update(dt);
        const up = robbing ? 1 : 0;
        k.hands += (up - k.hands) * (1 - Math.exp(-8 * dt));
        if (k.hands > 0.02) {
          k.rig.rightArm.rotation.set(-2.7 * k.hands, 0, -0.25 * k.hands);
          k.rig.leftArm.rotation.set(-2.7 * k.hands, 0, 0.25 * k.hands);
        }
      }
    }
  }

  state(id) { return useBiz.getState().props[id]; }
  marker(id) { return this.markers.find((m) => m.id === id); }

  effKind(m) {
    const s = this.state(m.id);
    if (s && s.owner === 'npc' && s.npcUse === 'shop') return 'shop';
    return m.kind;
  }

  displayName(m) {
    const s = this.state(m.id);
    if (s?.owner === 'player') return `${m.name} (YOURS)`;
    if (s?.owner === 'npc') return `${s.npcUse === 'hotel' ? 'HOTEL' : 'SHOP'} - NPC OWNED`;
    return m.name;
  }

  refreshLabels() {
    for (const m of this.markers) {
      const s = this.state(m.id);
      const col = s?.owner === 'player' ? '#4ade80' : s?.owner === 'npc' ? '#fb923c' : '#' + KIND[m.kind].color.toString(16).padStart(6, '0');
      const sub = KIND[m.kind].buyable
        ? (s?.owner === 'player' ? `${s.use} | $${Math.round(this.income(m))}/min` : s?.owner === 'npc' ? `BUY BACK $${Math.round(m.price * 1.3).toLocaleString()}` : `FOR SALE $${m.price.toLocaleString()}`)
        : KIND[m.kind].label;
      const key = `${this.displayName(m)}|${sub}|${col}`;
      if (key === m.labelKey) continue;
      m.labelKey = key;
      m.sprite.material.map?.dispose();
      m.sprite.material.map = makeLabel(this.displayName(m), sub, col);
      m.sprite.material.needsUpdate = true;
      const c = new THREE.Color(col);
      m.mat.color.copy(c);
      m.ring.material.color.copy(c);
    }
  }

  income(m) {
    if (!m) return 0; // a saved property that does not exist on this map
    const s = this.state(m.id);
    return s?.owner === 'player' ? m.price * (RATE[s.use] || 0) : 0;
  }

  // ---------- market prices (drift over time & differ by place) ----------
  drugBuy() { return Math.round(38 + 10 * Math.sin(this.t * 0.01)); }
  drugSell() { return Math.round(105 + 25 * Math.sin(this.t * 0.013 + 1)); }

  // ---------- actions ----------
  getActions(id) {
    const m = this.marker(id);
    if (!m) return [];
    const B = useBiz.getState();
    const s = B.props[id];
    const out = [];
    const H = this.hooks;
    const kind = this.effKind(m);
    const add = (label, run, disabled = false, note = '') => out.push({ label, run, disabled, note });
    if (KIND[m.kind].buyable) {
      if (!s) add(`BUY ${m.name}`, () => this.buy(m, m.price), B.cash < m.price, `$${m.price.toLocaleString()}`);
      else if (s.owner === 'npc') { const p = Math.round(m.price * 1.3); add('BUY BACK FROM NPC OWNER', () => this.buy(m, p), B.cash < p, `$${p.toLocaleString()}`); }
      else {
        USES[m.kind].forEach((u) => add(`SET USE: ${u}`, () => this.setUse(m, u), s.use === u, u === 'IDLE' ? '' : `~$${Math.round(m.price * RATE[u])}/min`));
        add('COLLECT EARNINGS', () => this.collect(m), !(s.earned > 1), `$${Math.floor(s.earned || 0)}`);
        const sp = Math.round(m.price * 0.85);
        add('SELL TO NPC BUYER', () => this.sellToNpc(m, sp), false, `$${sp.toLocaleString()}`);
      }
    }
    if (kind === 'shop') {
      const w = H.player.activeWeapon;
      const def = WEAPON_DEFS[w];
      if (def?.isGun) add(`BUY AMMO (${def.name})`, () => this.spend(Math.round(GUN_PRICE[w] * 0.15 + 20), () => H.player.addWeapon(w, def.ammoPerPickup)), B.cash < GUN_PRICE[w] * 0.15 + 20, `$${Math.round(GUN_PRICE[w] * 0.15 + 20)}`);
      add('BUY FIRST-AID KIT (+health)', () => this.spend(120, () => H.heal(60)), B.cash < 120, '$120');
      add('ROB THE STORE (hold gun, press Y)', () => this.toast('Hold a gun near the counter and press & hold Y'), false, 'cash + goods');
    }
    if (kind === 'bank') add('ROB THE BANK (hold gun, press Y)', () => this.toast('Hold a gun and press & hold Y to crack the vault'), false, '$$$$');
    if (kind === 'dealer') {
      const p = this.drugBuy();
      add('BUY 1 DRUG PACK', () => this.spend(p, () => B.addGoods('drugs', 1)), B.cash < p, `$${p}`);
      add('BUY 10 DRUG PACKS', () => this.spend(p * 10, () => B.addGoods('drugs', 10)), B.cash < p * 10, `$${p * 10}`);
    }
    if (kind === 'buyer') {
      const p = this.drugSell();
      add(`SELL ALL DRUGS (${B.goods.drugs})`, () => this.sellGoods('drugs', p, 8), B.goods.drugs <= 0, `$${p} each`);
    }
    if (kind === 'fence') {
      add(`SELL STOLEN GOODS (${B.goods.stolen})`, () => this.sellGoods('stolen', 320, 4), B.goods.stolen <= 0, '$320 each');
      add(`SELL DRUGS (${B.goods.drugs}) - low price`, () => this.sellGoods('drugs', 70, 6), B.goods.drugs <= 0, '$70 each');
    }
    if (kind === 'gunshop') {
      Object.keys(GUN_PRICE).forEach((w) => {
        const price = Math.round(GUN_PRICE[w] * 1.25);
        add(`BUY ${WEAPON_DEFS[w]?.name || w}`, () => this.spend(price, () => H.player.addWeapon(w, WEAPON_DEFS[w].ammoPerPickup)), B.cash < price, `$${price.toLocaleString()}`);
      });
      Object.keys(H.player.inventory).forEach((w) => {
        const n = H.player.inventory[w];
        if (!GUN_PRICE[w] || !(n > 0) || !Number.isFinite(n)) return;
        const price = Math.round(GUN_PRICE[w] * 0.4 + n * 1.5);
        add(`SELL YOUR ${WEAPON_DEFS[w].name} (${n} rds)`, () => this.sellWeapon(w, price), false, `$${price.toLocaleString()}`);
      });
    }
    if (kind === 'chop') {
      const cur = H.car.vehicleType;
      const val = Math.round((CAR_PRICE[cur] || 10000) * 0.55 * (H.car.hp / H.car.maxHp));
      add(`SELL YOUR ${VEHICLE_SPECS[cur].name} (hp ${Math.round(H.car.hp)}/${H.car.maxHp})`, () => this.sellCar(val), false, `$${val.toLocaleString()}`);
      Object.keys(CAR_PRICE).forEach((t) => add(`BUY ${VEHICLE_SPECS[t].name}`, () => this.buyCar(t, CAR_PRICE[t]), B.cash < CAR_PRICE[t], `$${CAR_PRICE[t].toLocaleString()}`));
    }
    return out;
  }

  act(id, idx) {
    const a = this.getActions(id)[idx];
    if (a && !a.disabled) { a.run(); this.refreshLabels(); useBiz.getState().persist(); }
  }

  toast(t) { this.hooks.toast(t); }
  spend(cost, then) {
    const B = useBiz.getState();
    if (B.cash < cost) return this.toast('NOT ENOUGH CASH');
    B.addCash(-cost);
    then();
  }
  buy(m, price) {
    const B = useBiz.getState();
    if (B.cash < price) return this.toast('NOT ENOUGH CASH');
    B.addCash(-price);
    B.setProp(m.id, { owner: 'player', use: 'IDLE', earned: 0, npcUse: null });
    this.toast(`PURCHASED ${m.name}`);
  }
  setUse(m, u) {
    useBiz.getState().setProp(m.id, { use: u });
    this.toast(u === 'IDLE' ? `${m.name}: closed` : `${m.name}: now running as ${u}`);
  }
  collect(m) {
    const B = useBiz.getState();
    const s = B.props[m.id];
    const n = Math.floor(s.earned || 0);
    B.addCash(n);
    B.setProp(m.id, { earned: (s.earned || 0) - n });
    this.toast(`COLLECTED $${n.toLocaleString()}`);
  }
  sellToNpc(m, price) {
    const B = useBiz.getState();
    const s = B.props[m.id];
    B.addCash(price + Math.floor(s.earned || 0));
    // the new owner opens a business of their own there
    B.setProp(m.id, { owner: 'npc', use: 'IDLE', earned: 0, npcUse: Math.random() < 0.5 ? 'hotel' : 'shop' });
    this.toast(`SOLD ${m.name} FOR $${price.toLocaleString()} - NEW OWNER OPENS A ${useBiz.getState().props[m.id].npcUse.toUpperCase()}`);
  }
  sellGoods(k, price, heat) {
    const B = useBiz.getState();
    const n = B.goods[k];
    if (!n) return;
    B.addCash(n * price);
    B.addGoods(k, -n);
    this.toast(`SOLD ${n} ${k.toUpperCase()} FOR $${(n * price).toLocaleString()}`);
    if (heat) this.hooks.police.reportCrime(this.hooks.getPos(), heat * n, 'minor');
  }
  sellWeapon(w, price) {
    const P = this.hooks.player;
    delete P.inventory[w];
    if (P.mag) delete P.mag[w];
    if (P.activeWeapon === w) P.equipWeapon('fists');
    useBiz.getState().addCash(price);
    this.toast(`SOLD ${WEAPON_DEFS[w].name} FOR $${price.toLocaleString()}`);
  }
  sellCar(val) {
    const H = this.hooks;
    useBiz.getState().addCash(val);
    H.car.swapVehicle('sedan', 0x64748b, 40);
    this.toast(`SOLD VEHICLE FOR $${val.toLocaleString()} - you got a beat-up sedan back`);
  }
  buyCar(t, price) {
    const B = useBiz.getState();
    if (B.cash < price) return this.toast('NOT ENOUGH CASH');
    B.addCash(-price);
    const cols = [0xe63946, 0x1d4ed8, 0x16a34a, 0xf59e0b, 0x111827, 0xf8fafc, 0x7c3aed];
    this.hooks.car.swapVehicle(t, cols[Math.floor(Math.random() * cols.length)]);
    this.toast(`BOUGHT ${VEHICLE_SPECS[t].name}`);
  }

  // ---------- per-frame ----------
  update(dt, pos) {
    this.t += dt;
    const B = useBiz.getState();
    // property income
    for (const id in B.props) {
      const s = B.props[id];
      if (s.owner !== 'player') continue;
      const m = this.marker(id);
      if (!m) continue; // saved on the other map: ignore it here
      const inc = this.income(m) / 60 * dt;
      if (inc > 0) {
        const cap = this.income(m) * 30;
        const next = Math.min(cap, (s.earned || 0) + inc);
        if (next !== s.earned) { s.earned = next; } // mutate in place (cheap); store re-renders on actions
      }
    }
    this.scanT -= dt;
    if (this.scanT <= 0) {
      this.scanT = 0.4;
      let best = null, bd = 49;
      for (const m of this.markers) {
        const d2 = (m.x - pos.x) ** 2 + (m.z - pos.z) ** 2;
        m.group.visible = d2 < 260 * 260;
        if (d2 < bd) { bd = d2; best = m; }
      }
      this.near = best;
      B.setNear(best ? best.id : null);
      this.refreshLabels();
      if (this.t % 20 < 0.5) useBiz.getState().persist();
    }
    // spin rings
    for (const m of this.markers) if (m.group.visible) m.ring.rotation.y += dt * 0.8;
    this.updateRobbery(dt, pos);
    this.updateKeepers(dt, pos);
    this.prompt = this.rob
      ? `ROBBING ${Math.round(this.rob.t / this.rob.dur * 100)}% - HOLD Y (keep your gun out & stay close)`
      : this.near
        ? `[J] ${this.displayName(this.near)}${KIND[this.near.kind].buyable && !this.state(this.near.id) ? ` - $${this.near.price.toLocaleString()}` : ''} | [P] Empire`
        : '';
  }

  updateRobbery(dt, pos) {
    const H = this.hooks;
    const m = this.near;
    const kind = m ? this.effKind(m) : null;
    const gun = H.player.getActiveWeaponDef().isGun;
    const robbable = m && (kind === 'shop' || kind === 'bank');
    const holding = H.input.isPressed('KeyY') && H.getMode() === 'foot' && gun;
    if (this.rob) {
      const ok = robbable && holding && this.rob.m === m;
      if (!ok) {
        this.toast('ROBBERY ABORTED');
        this.rob = null;
        useBiz.getState().setRobbery(null);
        return;
      }
      this.rob.t += dt;
      this.rob.alarm -= dt;
      if (this.rob.alarm <= 0) { this.rob.alarm = 2.2; H.police.reportCrime(pos, kind === 'bank' ? 60 : 35, 'kill'); }
      useBiz.getState().setRobbery({ name: m.name, pct: Math.round(this.rob.t / this.rob.dur * 100) });
      if (this.rob.t >= this.rob.dur) {
        const B = useBiz.getState();
        const cash = kind === 'bank' ? 14000 + Math.floor(Math.random() * 22000) : 900 + Math.floor(Math.random() * 1900);
        B.addCash(cash);
        if (kind === 'shop') B.addGoods('stolen', 1 + Math.floor(Math.random() * 3));
        else B.addGoods('stolen', 4 + Math.floor(Math.random() * 4));
        this.toast(`ROBBERY SUCCESS: $${cash.toLocaleString()}${kind === 'bank' ? ' + gold bars' : ' + goods'}`);
        H.police.reportCrime(pos, kind === 'bank' ? 160 : 90, 'kill');
        this.cool[m.id] = this.t + (kind === 'bank' ? 420 : 200);
        this.rob = null;
        B.setRobbery(null);
        B.persist();
      }
      return;
    }
    if (robbable && holding && (this.cool[m.id] || 0) < this.t) {
      this.rob = { m, t: 0, dur: kind === 'bank' ? 18 : 7, alarm: 0.3 };
      this.toast(kind === 'bank' ? 'BANK ROBBERY STARTED - HOLD Y' : 'ROBBERY STARTED - HOLD Y');
      H.police.reportCrime(pos, 45, 'kill');
    }
  }
}
