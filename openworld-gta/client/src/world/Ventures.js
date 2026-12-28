// =====================================================================================
//  Ventures - every other place with money in it, beyond the fixed business markers:
//   * market stalls and open shopfronts get a seller (rob them, or buy them)
//   * offices, houses and clubs one can walk into have someone minding the cash
//   * a bare piece of ground can be bought, and a business of one's choice opened on it
//  Only what is near the player is alive; what the player owns is saved. StoreLife plays the people.
// =====================================================================================
import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { useBiz } from "../entities/store/useBiz";
import { getTerrainHeight, getDistrict } from "./Terrain";

// cost to open one, and what one customer leaves behind
export const TYPES = {
  chai: { label: "CHAI KI DUKAAN", cost: 8000, sale: 45, goods: [0xc79a2a, 0xe8e4da, 0x8a4a20] },
  sabzi: { label: "SABZI MANDI", cost: 6000, sale: 55, goods: [0x3f7d32, 0xc0392b, 0xe08a1e] },
  kirana: { label: "KIRANA STORE", cost: 20000, sale: 130, goods: [0xb39a6d, 0xa8281f, 0x23508c] },
  mithai: { label: "MITHAI BHANDAR", cost: 30000, sale: 200, goods: [0xf0a830, 0xf4e2b8, 0x7a4a22] },
  kapde: { label: "KAPDA EMPORIUM", cost: 40000, sale: 320, goods: [0xa8325f, 0x2f8078, 0xc9a030] },
  medical: { label: "MEDICAL STORE", cost: 45000, sale: 280, goods: [0xf4f7f8, 0x2e9e5b, 0x3b7dd8] },
  dhaba: { label: "DHABA", cost: 55000, sale: 350, goods: [0x8a8d91, 0xb45a2a, 0xd9b06a] },
  mobile: { label: "MOBILE SHOP", cost: 70000, sale: 520, goods: [0x14161a, 0x2b6cb0, 0xd7dbe0] },
  sunar: { label: "SONAR KI DUKAAN", cost: 150000, sale: 1400, goods: [0xd9b84a, 0xe8c766, 0xb8922e] },
};
const PER_MIN = 8; // customers a minute, when the player is not there to see them
const VENDOR_TYPE = { veg: "sabzi", fruit: "sabzi", food: "dhaba", chai: "chai", thela: "sabzi", juice: "chai" };
const FRONT_TYPES = ["kirana", "kapde", "mithai", "medical", "mobile", "sunar"];
// rooms with someone to hold up: where their table is (fraction of the half width / depth, door at +z) and its height
const ROOMS = {
  office: { at: [0.48, -0.3], cy: 0.86, kind: "office", name: "OFFICE" },
  house: { at: [-0.38, -0.03], cy: 0.56, kind: "house", name: "GHAR" },
  cyber_club: { at: [-0.45, -0.42], cy: 1.18, kind: "club", name: "CLUB BAR" },
  mall: { at: [-0.66, -0.42], cy: 1.05, kind: "shop", name: "BOUTIQUE" },
  slum_shack: { at: [0, -0.2], cy: 0.75, kind: "house", name: "JHOPDI" },
};
const SIDE_R = { S: 0, E: Math.PI / 2, N: Math.PI, W: -Math.PI / 2 };

export const hashOf = (s) => { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; };
const priceOf = (type) => TYPES[type].cost + 4000;

let MAT = null;
function lump(parts, color, sx, sy, sz, x, y, z, round = false) {
  const g = round ? new THREE.CylinderGeometry(0.5, 0.5, 1, 10) : new THREE.BoxGeometry(1, 1, 1);
  g.scale(sx, sy, sz); g.translate(x, y, z);
  const c = new THREE.Color(color), n = g.attributes.position.count, col = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) col.set([c.r, c.g, c.b], i * 3);
  g.setAttribute("color", new THREE.BufferAttribute(col, 3));
  parts.push(g);
}

function board(text, sub, w) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 128;
  const g = c.getContext("2d");
  g.fillStyle = "#7a1f1f"; g.fillRect(0, 0, 512, 128);
  g.strokeStyle = "#f4d27a"; g.lineWidth = 8; g.strokeRect(4, 4, 504, 120);
  g.textAlign = "center"; g.fillStyle = "#fff6dc"; g.font = "800 52px system-ui, sans-serif";
  g.fillText(text, 256, sub ? 66 : 82, 480);
  if (sub) { g.fillStyle = "#f4d27a"; g.font = "700 30px system-ui, sans-serif"; g.fillText(sub, 256, 108, 480); }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w / 4), new THREE.MeshBasicMaterial({ map: tex, side: THREE.DoubleSide, toneMapped: false }));
  m.userData.board = true;
  return m;
}

// goods laid out on a counter top at height y, spread over `w`
function wares(parts, type, y, w, seed) {
  const cols = TYPES[type].goods, round = ["chai", "mithai", "dhaba", "medical"].includes(type), n = Math.floor(w / 0.3);
  for (let i = 0; i < n; i++) {
    const h = 0.08 + ((seed >> (i % 24)) & 3) * 0.05, x = -w / 2 + (i + 0.5) * (w / n);
    if (type === "sunar") { lump(parts, 0x5a1f2a, 0.22, 0.04, 0.2, x, y + 0.02, 0); lump(parts, cols[i % 3], 0.13, 0.06, 0.13, x, y + 0.07, 0, true); }
    else lump(parts, cols[i % 3], 0.2, h, 0.2, x, y + h / 2, (i % 2 ? 0.1 : -0.08), round);
  }
}

export class Ventures {
  constructor(scene, hooks, biz) {
    this.scene = scene;
    this.hooks = hooks;
    this.biz = biz;
    this.active = new Map(); // id -> site
    this.list = []; // those with a seller in them
    this.scanT = 0;
  }

  get(id) {
    const a = this.active.get(id);
    if (a) return a;
    const d = useBiz.getState().sites[id];
    return d ? this.make(d) : null;
  }

  ownedList() { return Object.keys(useBiz.getState().sites).map((id) => this.get(id)); }
  isOwned(id) { return useBiz.getState().props[id]?.owner === "player"; }

  // a site record from its saved (or freshly found) description
  make(d) {
    const h = hashOf(d.id);
    const venture = d.venture || (d.from === "vendor" ? VENDOR_TYPE[d.vk] || "chai" : d.from === "front" ? FRONT_TYPES[h % FRONT_TYPES.length] : null);
    const S = { ...d, site: true, venture, range: 30 };
    const base = { y: d.y, counter: [0, 0], interior: false };
    if (d.from === "vendor") {
      S.kind = "stall";
      S.frame = { ...base, cx: d.x, cz: d.z, r: d.r + Math.PI, hw: 1.6, hd: 2.4, keeper: d.vk === "thela" ? [-0.1, -1.7] : [0, -0.95], cy: d.vk === "veg" || d.vk === "fruit" ? 1.15 : 0.98 };
    } else if (d.from === "front") {
      S.kind = "front";
      S.frame = { ...base, cx: d.x + Math.sin(d.r) * 1.45, cz: d.z + Math.cos(d.r) * 1.45, r: d.r, hw: 1.3, hd: 2.2, keeper: [0, -0.55], cy: 0.93 };
    } else {
      S.kind = venture ? "stall" : "plot";
      if (venture) S.frame = { ...base, cx: d.x, cz: d.z, r: d.r, hw: 1.7, hd: 2.4, keeper: [0, -0.8], cy: 1.05 };
    }
    S.keeper = S.frame ? true : null;
    S.name = venture ? TYPES[venture].label : "ZAMEEN";
    S.price = d.price || (venture ? priceOf(venture) : 0);
    S.spot = S.frame ? this.at(S.frame, 0, 1.1) : [d.x, d.z];
    return S;
  }

  at(f, x, z) { const c = Math.cos(f.r), s = Math.sin(f.r); return [f.cx + x * c + z * s, f.cz - x * s + z * c]; }

  room(id, meta) {
    const R = ROOMS[meta.type], side = meta.doorSide, swap = side === "E" || side === "W";
    const ex = (meta.maxX - meta.minX) / 2, ez = (meta.maxZ - meta.minZ) / 2, hw = swap ? ez : ex, hd = swap ? ex : ez;
    const counter = [hw * R.at[0], hd * R.at[1]];
    const frame = { cx: meta.wx, cz: meta.wz, y: meta.baseY + 0.14, r: SIDE_R[side], hw, hd, counter, keeper: [counter[0], counter[1] - 0.75], cy: R.cy, interior: true };
    return { id, site: true, from: "room", kind: R.kind, name: R.name, x: meta.wx, y: meta.baseY, z: meta.wz, frame, keeper: true, noCustomers: true, range: 30, price: 0, spot: this.at(frame, counter[0], counter[1] + 1.1) };
  }

  // ---------- what stands there ----------
  build(S) {
    this.clear(S);
    if (S.from === "room") return;
    const owned = this.isOwned(S.id);
    if (S.from === "vendor" && !owned) return; // the stall is already there
    const parts = [], g = new THREE.Group(), f = S.frame, seed = hashOf(S.id);
    let size = null; // footprint [half across, half deep] of the solid part
    if (S.from === "front") {
      lump(parts, 0x6b4a2c, 1.7, 0.82, 0.48, 0, 0.41, 0);
      lump(parts, 0x8a6a45, 1.8, 0.05, 0.56, 0, 0.85, 0);
      wares(parts, S.venture, 0.875, 1.5, seed);
      size = [0.9, 0.28];
    } else if (S.from === "plot" && S.venture) {
      const tarp = [0xa8281f, 0x23668c, 0x2f6b3f, 0xb8691d, 0x9c3a66][seed % 5];
      lump(parts, 0x6b4a2c, 2.6, 0.95, 0.7, 0, 0.475, 0);
      lump(parts, 0xd6c9ab, 2.7, 0.06, 0.8, 0, 0.98, 0);
      wares(parts, S.venture, 1.01, 2.3, seed);
      for (const x of [-1.4, 1.4]) for (const z of [-1.35, 0.5]) lump(parts, 0x6f7378, 0.09, 2.5, 0.09, x, 1.25, z, true);
      for (let i = 0; i < 6; i++) lump(parts, i % 2 ? 0xf2ead8 : tarp, 0.5, 0.08, 2.15, -1.25 + i * 0.5, 2.52, -0.42);
      lump(parts, 0x5a3d27, 2.8, 1.9, 0.08, 0, 0.95, -1.4);
      for (const y of [0.75, 1.25, 1.75]) {
        lump(parts, 0x8a6a45, 2.7, 0.05, 0.28, 0, y, -1.23);
        for (let i = 0; i < 10; i++) lump(parts, TYPES[S.venture].goods[(i + Math.round(y * 4)) % 3], 0.17, 0.2, 0.17, -1.2 + i * 0.265, y + 0.12, -1.23, i % 3 === 0);
      }
      size = [1.45, 0.45];
    } else if (S.from === "plot") {
      for (let i = 0; i <= 4; i++) for (const [x, z] of [[-2 + i, -2], [-2 + i, 2], [-2, -2 + i], [2, -2 + i]]) lump(parts, 0x8a6a45, 0.1, 0.8, 0.1, x, 0.4, z);
      for (const y of [0.35, 0.65]) { lump(parts, 0x9a7a52, 4, 0.06, 0.05, 0, y, -2); for (const x of [-2, 2]) lump(parts, 0x9a7a52, 0.05, 0.06, 4, x, y, 0); }
      const b = board("AAPKI ZAMEEN", "yahan business kholiye", 2.2);
      b.position.set(0, 1.5, 1.6); g.add(b);
      for (const x of [-1, 1]) lump(parts, 0x5a3d27, 0.08, 1.5, 0.08, x, 0.75, 1.58);
    }
    if (parts.length) {
      const geo = mergeGeometries(parts);
      parts.forEach((p) => p.dispose());
      const mesh = new THREE.Mesh(geo, MAT || (MAT = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.82 })));
      mesh.castShadow = mesh.receiveShadow = true;
      g.add(mesh);
    }
    if (owned && S.venture) {
      const b = board(S.name, "AAPKI DUKAAN", S.from === "plot" ? 2.7 : 1.9);
      b.position.set(0, S.from === "plot" ? 2.92 : 2.55, S.from === "plot" ? 0.55 : 0);
      g.add(b);
    }
    g.position.set(f ? f.cx : S.x, S.y, f ? f.cz : S.z);
    g.rotation.y = f ? f.r : S.r;
    this.scene.add(g);
    S.mesh = g;
    const cmgr = this.hooks.chunks;
    if (size && cmgr) {
      const r = g.rotation.y, side = Math.abs(Math.sin(r)) > 0.5, ex = side ? size[1] : size[0], ez = side ? size[0] : size[1];
      S.collider = { minX: g.position.x - ex, maxX: g.position.x + ex, minZ: g.position.z - ez, maxZ: g.position.z + ez, maxY: S.y + 1.2 };
      cmgr.extraColliders.push(S.collider);
    }
    if (S.from === "plot") cmgr?.addClearing({ minX: S.x - 2.4, maxX: S.x + 2.4, minZ: S.z - 2.4, maxZ: S.z + 2.4 });
  }

  clear(S) {
    if (S.mesh) {
      this.scene.remove(S.mesh);
      S.mesh.traverse((o) => { if (!o.isMesh) return; o.geometry.dispose(); if (o.userData.board) { o.material.map.dispose(); o.material.dispose(); } });
      S.mesh = null;
    }
    const list = this.hooks.chunks?.extraColliders;
    if (S.collider && list) { const i = list.indexOf(S.collider); if (i >= 0) list.splice(i, 1); }
    S.collider = null;
  }

  put(S) { this.active.set(S.id, S); this.build(S); this.relist(); }
  drop(id) { const S = this.active.get(id); if (!S) return; this.clear(S); this.active.delete(id); this.relist(); }
  relist() { this.list = [...this.active.values()].filter((s) => s.frame); }

  // ---------- which places are near ----------
  scan(pos) {
    const cmgr = this.hooks.chunks;
    if (!cmgr) return;
    const want = new Map(), saved = useBiz.getState().sites;
    const near = (x, z, r, id) => { const d = Math.hypot(x - pos.x, z - pos.z); return d < r || (this.active.has(id) && d < r + 14) ? d : -1; };
    for (const id in saved) {
      const d = saved[id];
      if (near(d.x, d.z, 55, id) >= 0 && cmgr.chunkColliders.size) want.set(id, () => this.make(d));
    }
    const stalls = [], rooms = [];
    for (const list of cmgr.chunkVendors.values()) for (const v of list) {
      const from = v.kind === "front" ? "front" : "vendor", id = `${from === "front" ? "f" : "v"}:${Math.round(v.x)}:${Math.round(v.z)}`;
      if (saved[id]) continue;
      const d = near(v.x, v.z, 30, id);
      if (d >= 0) stalls.push([d, id, () => this.make({ id, from, vk: v.kind, x: v.x, y: v.y, z: v.z, r: v.r })]);
    }
    for (const [key, list] of cmgr.chunkInteriors) {
      if (key.startsWith("biz_")) continue;
      for (const m of list) {
        if (!ROOMS[m.type] || !m.doorSide) continue;
        const id = `r:${Math.round(m.wx)}:${Math.round(m.wz)}`, d = near(m.wx, m.wz, 18, id);
        if (d >= 0) rooms.push([d, id, () => this.room(id, m)]);
      }
    }
    const fronts = stalls.filter((x) => x[1][0] === "f"), carts = stalls.filter((x) => x[1][0] === "v"); // the street carts are not to be crowded out
    for (const [list, max] of [[carts, 3], [fronts, 2], [rooms, 2]]) list.sort((a, b) => a[0] - (this.active.has(a[1]) ? 8 : 0) - (b[0] - (this.active.has(b[1]) ? 8 : 0))).slice(0, max).forEach(([, id, mk]) => want.set(id, mk));
    for (const [id, S] of this.active) if (!want.has(id) && this.biz.life.stores.get(id)?.mode === "holdup" && near(S.x, S.z, 45, id) >= 0) want.set(id, () => S);
    let changed = false;
    for (const [id, S] of this.active) if (!want.has(id)) { this.clear(S); this.active.delete(id); changed = true; }
    for (const [id, mk] of want) if (!this.active.has(id)) { const S = mk(); this.active.set(id, S); this.build(S); changed = true; }
    if (changed) this.relist();
  }

  update(dt, pos) {
    if ((this.scanT -= dt) > 0) return;
    this.scanT = 0.5;
    this.scan(pos);
  }

  // ---------- owning ----------
  income(S) {
    const s = useBiz.getState().props[S.id];
    return s?.owner === "player" && s.use !== "IDLE" && S.venture ? TYPES[S.venture].sale * PER_MIN : 0;
  }

  save(S, patch = {}) {
    const d = { id: S.id, from: S.from, vk: S.vk, x: S.x, y: S.y, z: S.z, r: S.r, price: S.price, venture: S.venture, ...patch };
    useBiz.getState().setSite(S.id, d);
    const next = this.make(d), old = this.active.get(S.id);
    if (!old) { this.put(next); return next; }
    this.clear(old);
    Object.assign(old, next); // the same object, so the seller standing there stays
    this.build(old);
    this.relist();
    return old;
  }

  // the ground just ahead (or beside) that is flat, clear and off the road
  landQuote() {
    const H = this.hooks, cmgr = H.chunks;
    if (!cmgr || H.getMode() !== "foot") return { ok: false, why: "Zameen khareedne ke liye paidal khade ho" };
    const P = H.player.mesh, cs = cmgr.chunkSize || 72;
    for (const turn of [0, Math.PI / 2, -Math.PI / 2, Math.PI]) for (const dist of [3.6, 5.5]) {
      const a = P.rotation.y + turn, x = P.position.x - Math.sin(a) * dist, z = P.position.z - Math.cos(a) * dist, y = getTerrainHeight(x, z);
      if (Math.abs(y - P.position.y) > 1) continue;
      if ([[-2, -2], [2, -2], [-2, 2], [2, 2]].some(([u, v]) => Math.abs(getTerrainHeight(x + u, z + v) - y) > 0.45)) continue;
      if (cmgr.roadNetwork?.isNearCurvedRoad(x, z, 2) || this.biz.roomFree(cmgr, cs, x, z, 4.2, 4.2, y) !== true) continue;
      if ([...this.biz.markers, ...this.list, ...this.ownedList()].some((m) => Math.hypot((m.frame?.cx ?? m.x) - x, (m.frame?.cz ?? m.z) - z) < 5)) continue;
      const district = getDistrict(Math.floor(x / cs), Math.floor(z / cs));
      const price = district === "downtown" ? 60000 : district === "meerut" ? 15000 : 25000;
      const r = Math.round(Math.atan2(P.position.x - x, P.position.z - z) / (Math.PI / 2)) * (Math.PI / 2);
      return { ok: true, price, x, y, z, r };
    }
    return { ok: false, why: "Yahan jagah nahi hai - khuli, samtal zameen par jao" };
  }

  buyLand() {
    const q = this.landQuote(), B = useBiz.getState();
    if (!q.ok) return this.biz.toast(q.why);
    if (B.cash < q.price) return this.biz.toast("NOT ENOUGH CASH");
    B.addCash(-q.price);
    const id = `L:${Math.round(q.x)}:${Math.round(q.z)}`;
    B.setProp(id, { owner: "player", use: "IDLE", earned: 0, npcUse: null });
    this.save({ id, from: "plot", x: q.x, y: q.y, z: q.z, r: q.r, price: q.price, venture: null });
    B.persist();
    this.biz.toast("ZAMEEN AAPKI HUI - ab business kholiye");
    return id;
  }

  actions(S) {
    const B = useBiz.getState(), s = B.props[S.id], out = [];
    const add = (label, run, disabled = false, note = "", deal = null) => out.push({ label, run, disabled, note, deal });
    const rob = () => this.biz.toast("Bandook nikalo aur right mouse se nishana lagao");
    if (S.from === "room") { add("ROBBERY", rob, false, "bandook se nishana lagao"); return out; }
    if (s?.owner !== "player") {
      add(`BUY ${S.name}`, () => {
        B.addCash(-S.price);
        B.setProp(S.id, { owner: "player", use: "OPEN", earned: 0, npcUse: null });
        this.save(S);
        this.biz.toast(`${S.name} AB AAPKI HAI`);
      }, B.cash < S.price, `$${S.price.toLocaleString()}`, ["cash", "papers"]);
      add("ROBBERY", rob, false, "bandook se nishana lagao");
      return out;
    }
    if (S.venture) {
      add("COLLECT EARNINGS", () => this.biz.collect(S), !(s.earned > 1), `$${Math.floor(s.earned || 0)}`, [null, "cash"]);
      add(s.use === "IDLE" ? "DUKAAN KHOLO" : "DUKAAN BAND KARO", () => B.setProp(S.id, { use: s.use === "IDLE" ? "OPEN" : "IDLE" }), false, "");
    }
    for (const [type, T] of Object.entries(TYPES)) {
      if (type === S.venture) continue;
      add(`${S.venture ? "BADLO" : "KHOLO"}: ${T.label}`, () => {
        B.addCash(-T.cost);
        B.setProp(S.id, { use: "OPEN" });
        this.save(S, { venture: type });
        this.biz.toast(`${T.label} SHURU`);
      }, B.cash < T.cost, `$${T.cost.toLocaleString()} | ~$${T.sale * PER_MIN}/min`, S.venture ? ["cash", "parcel"] : null);
    }
    const sell = Math.round((S.price + (S.from === "plot" && S.venture ? TYPES[S.venture].cost : 0)) * 0.85);
    add("BECH DO", () => {
      B.addCash(sell + Math.floor(s.earned || 0));
      B.clearProp(S.id);
      B.delSite(S.id);
      this.drop(S.id);
      this.biz.toast(`BECH DIYA: $${sell.toLocaleString()}`);
    }, false, `$${sell.toLocaleString()}`, ["papers", "cash"]);
    return out;
  }
}
