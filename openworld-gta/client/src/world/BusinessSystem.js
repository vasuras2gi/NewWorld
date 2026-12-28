import * as THREE from 'three';
import { useBiz } from '../entities/store/useBiz';
import { getTerrainHeight, getDistrict, MOUNTAIN_TOWNS } from './Terrain';
import { BUSINESS_SPOTS as BAY_SPOTS } from './maps/BayMap';
import { WEAPON_DEFS } from '../entities/WeaponDefs';
import { VEHICLE_SPECS } from '../entities/VehicleFactory';
import { StoreLife } from './StoreLife';
import { Ventures } from './Ventures';
import { StickUp } from './StickUp';
import { LootBag } from './LootBag';
import { InteriorBuilder } from './InteriorBuilder';

const KEEPER_KINDS = new Set(['shop', 'bank', 'gunshop', 'hotel', 'club', 'buyer', 'dealer', 'fence', 'chop']);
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

const SPOTS = BAY_SPOTS.slice();
MOUNTAIN_TOWNS.forEach((t) => {
  const short = t.name.split(' ')[0];
  SPOTS.push(['hotel', `${short} INN`, t.x + 6.5, t.z + 22], ['house', `${short} CHALET`, t.x - 6.5, t.z - 22], ['shop', `${short} GENERAL STORE`, t.x + 22, t.z - 6.5]);
});

export const BIZ_MARKERS = SPOTS.map(([kind, name, x, z], i) => ({
  id: `b${i}`, kind, name, x, z, y: getTerrainHeight(x, z),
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
    this.cool = {}; // robbery cooldowns
    this.life = new StoreLife(scene, hooks, this); // the people inside and everything they do
    this.ventures = new Ventures(scene, hooks, this); // stalls, offices, houses and bought land
    this.bag = new LootBag(hooks); // the side bag the takings go into
    this.stick = new StickUp(hooks, this); // anyone, anywhere, at gunpoint (after StoreLife: the till comes first)
    this.mats = {};
    const beamGeo = new THREE.CylinderGeometry(0.10, 0.10, 16, 8, 1, true);
    const ringGeo = new THREE.RingGeometry(1.4, 1.9, 28);
    ringGeo.rotateX(-Math.PI / 2);
    for (const m of this.markers) {
      const k = KIND[m.kind];
      const mat = new THREE.MeshBasicMaterial({ color: k.color, transparent: true, opacity: 0.22, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
      m.mat = mat;
      const beam = new THREE.Mesh(beamGeo, mat);
      beam.position.set(m.x, m.y + 8, m.z);
      const ring = new THREE.Mesh(ringGeo, new THREE.MeshBasicMaterial({ color: k.color, transparent: true, opacity: 0.4, toneMapped: false, side: THREE.DoubleSide }));
      ring.position.set(m.x, m.y + 0.2, m.z);
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: makeLabel(m.name, k.label, '#' + k.color.toString(16).padStart(6, '0')), transparent: true, depthWrite: false }));
      sprite.scale.set(4.2, 1.05, 1);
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

  // is there room for a building here? undefined while the ground under it has not loaded
  roomFree(cmgr, cs, cx, cz, bw, bd, y) {
    const r = { minX: cx - bw / 2 - 0.4, maxX: cx + bw / 2 + 0.4, minZ: cz - bd / 2 - 0.4, maxZ: cz + bd / 2 + 0.4 };
    for (let u = -1; u <= 1; u++) for (let v = -1; v <= 1; v++) {
      const px = cx + u * bw / 2, pz = cz + v * bd / 2;
      const lx = px - (Math.floor(px / cs) + 0.5) * cs, lz = pz - (Math.floor(pz / cs) + 0.5) * cs;
      // towns have streets along the block edges that the road network does not know about
      if ((Math.abs(lx) > 26 || Math.abs(lz) > 26) && ['town', 'alptown'].includes(getDistrict(Math.floor(px / cs), Math.floor(pz / cs)))) return false;
      if (cmgr.roadNetwork?.isNearCurvedRoad(px, pz, -0.5)) return false;
      if (!cmgr.chunkColliders.has(`${Math.floor(px / cs)},${Math.floor(pz / cs)}`)) return undefined;
    }
    const hits = (b) => b.maxX > r.minX && b.minX < r.maxX && b.maxZ > r.minZ && b.minZ < r.maxZ && (b.maxY === undefined || b.maxY > y + 0.5) && (b.maxX - b.minX >= 2.6 || b.maxZ - b.minZ >= 2.6);
    for (const boxes of cmgr.chunkColliders.values()) if (boxes.some(hits)) return false;
    return !cmgr.extraColliders.some(hits);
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
    // a full-size room if there is one, otherwise a smaller one in a tight spot
    search: for (const [long, short] of [[11, 9], [9, 8]]) for (const gap of [2.6, 6.5, 11]) for (const slide of [0, -6, 6, -12, 12]) for (const [dx, dz, side] of dirs) {
      const E = side === 'E' || side === 'W';
      const bw = E ? short : long, bd = E ? long : short;
      const half = E ? bw / 2 : bd / 2;
      const cx = m.x + dx * (gap + half) + (dz ? slide : 0), cz = m.z + dz * (gap + half) + (dx ? slide : 0);
      const loaded = this.roomFree(cmgr, cs, cx, cz, bw, bd, m.y);
      if (loaded === undefined) return undefined; // a neighbouring chunk is still on its way
      if (loaded) { pick = { dx, dz, side, bw, bd, cx, cz, half }; break search; }
    }
    if (!pick) return false;
    const kc = KIND[m.kind].color;
    const built = InteriorBuilder.buildEnterableBuilding({
      type: 'store', worldX: 0, worldZ: 0, lx: pick.cx, lz: pick.cz, baseY: m.y, w: pick.bw, h: H, d: pick.bd,
      doorSide: pick.side, variant: m.kind === 'bank' ? 'bank' : null, palette: { accent: kc, wall: { gunshop: 0xb8b0a0, bank: 0xe5e0d5, hotel: 0xf0e2c8, club: 0x40344f, dealer: 0xb0a89a, fence: 0xaaa090, buyer: 0xb5a58f, chop: 0xc4c8cc }[m.kind] || 0xeee6d6 },
    });
    this.scene.add(built.group);
    // whatever grew or stood where the room now is goes (palms, benches, bins)
    cmgr.addClearing({ minX: pick.cx - pick.bw / 2 - 0.7, maxX: pick.cx + pick.bw / 2 + 0.7, minZ: pick.cz - pick.bd / 2 - 0.7, maxZ: pick.cz + pick.bd / 2 + 0.7 });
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
    sprite.position.set(m.x, m.y + H + 2.2, m.z); // above the roof
    // the room's shape, for the people in it (x across, z towards the door)
    const kp = built.meta.keeper;
    const hw = pick.bw / 2, hd = pick.bd / 2, counter = [Math.min(hw - 1.5, 3.2), hd * 0.35];
    m.frame = { cx: pick.cx, cz: pick.cz, y: m.y + 0.14, r: { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 }[pick.side], hw, hd, counter, keeper: [counter[0], counter[1] - 1.0], interior: true };
    cmgr.extraColliders.push({ minX: kp.counter.cx - kp.counter.hx, maxX: kp.counter.cx + kp.counter.hx, minZ: kp.counter.cz - kp.counter.hz, maxZ: kp.counter.cz + kp.counter.hz, maxY: m.y + 1.2 });
    const g = new THREE.Group();
    g.position.set(kp.x, m.y + 0.14, kp.z);
    this.scene.add(g);
    m.keeper = { m, g, interior: true };
    this.keepers.push(m.keeper);
    if (m.kind === 'bank') { // the cash machines on the left wall are solid
      const f = m.frame, x = -hw + 0.63, z = 0.7, c = Math.cos(f.r), s = Math.sin(f.r);
      const wx = f.cx + x * c + z * s, wz = f.cz - x * s + z * c, side = Math.abs(s) > 0.5;
      cmgr.extraColliders.push({ minX: wx - (side ? 1 : 0.22), maxX: wx + (side ? 1 : 0.22), minZ: wz - (side ? 0.22 : 1), maxZ: wz + (side ? 0.22 : 1), maxY: m.y + 1.9 });
    }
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
    const kc = KIND[m.kind].color;
    const wallCol = { gunshop: 0x8a8578, bank: 0xd6d0c4, hotel: 0xe0cfae, club: 0x3a3040, dealer: 0x7a736a, fence: 0x8a7f72, buyer: 0x9a8670, chop: 0x9a9890 }[m.kind] || 0xe0d4bc;
    // front is +z in local space
    const shop = InteriorBuilder.buildKiosk({ w: W, d: D, h: T, wall: wallCol, accent: kc, kind: m.kind });
    g.add(shop.group);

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
    cmgr?.addClearing({ minX: g.position.x - 4, maxX: g.position.x + 4, minZ: g.position.z - 4, maxZ: g.position.z + 4 });
    m.frame = { cx: g.position.x, cz: g.position.z, y: m.y + 0.12, r: g.rotation.y, hw: W / 2, hd: D / 2, counter: [0, D / 2 - 0.9], keeper: [0, D / 2 - 1.9], interior: false };
    m.keeper = { m, g, stock: shop.stock };
    this.keepers.push(m.keeper);
  }

  updateKeepers(dt, pos) {
    for (const m of this.markers) {
      if (!KEEPER_KINDS.has(m.kind)) continue;
      const d2 = (m.x - pos.x) ** 2 + (m.z - pos.z) ** 2;
      if (!m.keeper && d2 < 90 * 90) this.makeKeeper(m);
      const k = m.keeper;
      if (!k) continue;
      if (k.stock) k.stock.visible = d2 < 65 * 65;
      k.g.visible = d2 < (k.interior ? 60 * 60 : 140 * 140);
    }
  }

  state(id) { return useBiz.getState().props[id]; }
  marker(id) { return this.markers.find((m) => m.id === id) || this.ventures.get(id); }
  allSites() { return this.ventures.list.length ? this.markers.concat(this.ventures.list) : this.markers; }
  destroy() { this.life.destroy(); this.stick.destroy(); this.bag.destroy(); }

  effKind(m) {
    if (m.site) return m.kind;
    const s = this.state(m.id);
    if (s && s.owner === 'npc' && s.npcUse === 'shop') return 'shop';
    return m.kind;
  }

  displayName(m) {
    const s = this.state(m.id);
    if (m.site) return s?.owner === 'player' ? `${m.name} (YOURS)` : m.name;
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
    if (m.site) return this.ventures.income(m);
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
    if (m.site) return this.ventures.actions(m);
    const B = useBiz.getState();
    const s = B.props[id];
    const out = [];
    const H = this.hooks;
    const kind = this.effKind(m);
    const add = (label, run, disabled = false, note = '', deal = null) => out.push({ label, run, disabled, note, deal });
    if (KIND[m.kind].buyable) {
      if (!s) add(`BUY ${m.name}`, () => this.buy(m, m.price), B.cash < m.price, `$${m.price.toLocaleString()}`, ['cash', 'papers']);
      else if (s.owner === 'npc') { const p = Math.round(m.price * 1.3); add('BUY BACK FROM NPC OWNER', () => this.buy(m, p), B.cash < p, `$${p.toLocaleString()}`, ['cash', 'papers']); }
      else {
        USES[m.kind].forEach((u) => add(`SET USE: ${u}`, () => this.setUse(m, u), s.use === u, u === 'IDLE' ? '' : `~$${Math.round(m.price * RATE[u])}/min`));
        add('COLLECT EARNINGS', () => this.collect(m), !(s.earned > 1), `$${Math.floor(s.earned || 0)}`, [null, 'cash']);
        const sp = Math.round(m.price * 0.85);
        add('SELL TO NPC BUYER', () => this.sellToNpc(m, sp), false, `$${sp.toLocaleString()}`, ['papers', 'cash']);
      }
    }
    if (kind === 'shop') {
      const w = H.player.activeWeapon;
      const def = WEAPON_DEFS[w];
      if (def?.isGun) add(`BUY AMMO (${def.name})`, () => this.spend(Math.round(GUN_PRICE[w] * 0.15 + 20), () => H.player.addWeapon(w, def.ammoPerPickup)), B.cash < GUN_PRICE[w] * 0.15 + 20, `$${Math.round(GUN_PRICE[w] * 0.15 + 20)}`, ['cash', 'parcel']);
      add('BUY FIRST-AID KIT (+health)', () => this.spend(120, () => H.heal(60)), B.cash < 120, '$120', ['cash', 'parcel']);
      add('ROB THE STORE', () => this.toast('Bandook nikalo aur right mouse se cashier par nishana lagao'), false, 'aim at cashier');
    }
    if (kind === 'bank') add('ROB THE BANK', () => this.toast('Bandook nikalo aur right mouse se cashier par nishana lagao'), false, 'aim at cashier');
    if (kind === 'dealer') {
      const p = this.drugBuy();
      add('BUY 1 DRUG PACK', () => this.spend(p, () => B.addGoods('drugs', 1)), B.cash < p, `$${p}`, ['cash', 'parcel']);
      add('BUY 10 DRUG PACKS', () => this.spend(p * 10, () => B.addGoods('drugs', 10)), B.cash < p * 10, `$${p * 10}`, ['cash', 'parcel']);
    }
    if (kind === 'buyer') {
      const p = this.drugSell();
      add(`SELL ALL DRUGS (${B.goods.drugs})`, () => this.sellGoods('drugs', p, 8), B.goods.drugs <= 0, `$${p} each`, ['parcel', 'cash']);
    }
    if (kind === 'fence') {
      add(`SELL STOLEN GOODS (${B.goods.stolen})`, () => this.sellGoods('stolen', 320, 4), B.goods.stolen <= 0, '$320 each', ['parcel', 'cash']);
      add(`SELL DRUGS (${B.goods.drugs}) - low price`, () => this.sellGoods('drugs', 70, 6), B.goods.drugs <= 0, '$70 each', ['parcel', 'cash']);
    }
    if (kind === 'gunshop') {
      Object.keys(GUN_PRICE).forEach((w) => {
        const price = Math.round(GUN_PRICE[w] * 1.25);
        add(`BUY ${WEAPON_DEFS[w]?.name || w}`, () => this.spend(price, () => H.player.addWeapon(w, WEAPON_DEFS[w].ammoPerPickup)), B.cash < price, `$${price.toLocaleString()}`, ['cash', 'gun']);
      });
      Object.keys(H.player.inventory).forEach((w) => {
        const n = H.player.inventory[w];
        if (!GUN_PRICE[w] || !(n > 0) || !Number.isFinite(n)) return;
        const price = Math.round(GUN_PRICE[w] * 0.4 + n * 1.5);
        add(`SELL YOUR ${WEAPON_DEFS[w].name} (${n} rds)`, () => this.sellWeapon(w, price), false, `$${price.toLocaleString()}`, ['gun', 'cash']);
      });
    }
    if (kind === 'chop') {
      const cur = H.car.vehicleType;
      const val = Math.round((CAR_PRICE[cur] || 10000) * 0.55 * (H.car.hp / H.car.maxHp));
      add(`SELL YOUR ${VEHICLE_SPECS[cur].name} (hp ${Math.round(H.car.hp)}/${H.car.maxHp})`, () => this.sellCar(val), false, `$${val.toLocaleString()}`, ['keys', 'cash']);
      Object.keys(CAR_PRICE).forEach((t) => add(`BUY ${VEHICLE_SPECS[t].name}`, () => this.buyCar(t, CAR_PRICE[t]), B.cash < CAR_PRICE[t], `$${CAR_PRICE[t].toLocaleString()}`, ['cash', 'keys']));
    }
    return out;
  }

  act(id, idx) {
    const a = this.getActions(id)[idx];
    if (!a || a.disabled) return;
    const m = this.marker(id), apply = () => { a.run(); this.refreshLabels(); useBiz.getState().persist(); };
    // at the counter it is acted out first (the panel closes, since the game stands still behind it)
    if (a.deal && this.life.startDeal(m, a.deal, apply)) { useBiz.getState().setOpen(false); window.__MAP__?.setOpen(false); return; }
    apply();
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
      if (s.owner !== 'player' || this.life.serving(id)) continue; // while it is in view, customers are the income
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
        m.group.visible = d2 < 260 * 260 && !(m.frame && Math.abs(pos.x - m.frame.cx) < 7 && Math.abs(pos.z - m.frame.cz) < 7); // not in your face once you are there
        if (d2 < bd) { bd = d2; best = m; }
      }
      for (const v of this.ventures.list) {
        const d2 = (v.spot[0] - pos.x) ** 2 + (v.spot[1] - pos.z) ** 2;
        if (d2 < Math.min(bd, 9)) { bd = d2; best = v; }
      }
      for (const v of this.ventures.active.values()) if (v.kind === 'plot' && (v.x - pos.x) ** 2 + (v.z - pos.z) ** 2 < Math.min(bd, 20)) { bd = (v.x - pos.x) ** 2 + (v.z - pos.z) ** 2; best = v; }
      this.near = best;
      B.setNear(best ? best.id : null);
      this.refreshLabels();
      if (this.t % 20 < 0.5) useBiz.getState().persist();
    }
    // spin rings
    for (const m of this.markers) if (m.group.visible) m.ring.rotation.y += dt * 0.8;
    this.updateKeepers(dt, pos);
    this.ventures.update(dt, pos);
    this.life.update(dt, pos);
    this.stick.update(dt);
    this.bag.update(dt);
    const n = this.near, forSale = n && !this.state(n.id) && (n.site ? n.price > 0 : KIND[n.kind].buyable);
    this.prompt = this.life.prompt || this.stick.prompt
      || (n ? `[J] ${this.displayName(n)}${forSale ? ` - $${n.price.toLocaleString()}` : ''} | [P] Empire` : '');
  }
}
