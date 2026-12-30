// =====================================================================================
//  Rooms — places a mission builds for itself: a bank vault, an office, a godown, a jail... Four walls, a floor
//  with steps down to the ground, a roof that lifts away while the camera looks in, a door that is open, locked or a
//  round vault door, furniture, and boxes the world collides with. Used by the runner and shown in the editor.
//  Own frame: x across, z deep, the door in the middle of the -z side. A room only stands at quarter turns,
//  because the world's collision boxes have no other.
// =====================================================================================
import * as THREE from "three";
import { FurnList } from "../world/Furniture";
import { PropKit } from "../world/Props";

const T = 0.2, FLOOR = 0.1, PI = Math.PI, SG = [-1, 1];
export const opening = (d) => (d.door === "vault" ? [1.7, 2.2] : d.door === "open" ? [Math.min(3, d.w * 0.3), Math.min(3, d.ht - 0.5)] : [1.2, 2.15]);

/** What stands in it: furniture [kind, x, z, ry, solid width, depth, height] and extra pieces for the kit. */
function fill(d, F, k, solid) {
  const w = d.w / 2 - T, z = d.d / 2 - T, put = (kind, x, q, ry, sx = 0, sz = 0, h = 1, o = {}) => { F.add(kind, x, FLOOR + (o.y || 0), q, { ry, tint: o.tint, s: o.s }); if (sx) solid(x, q, Math.abs(Math.sin(ry)) > 0.5 ? sz : sx, Math.abs(Math.sin(ry)) > 0.5 ? sx : sz, h); };
  const box = (m, c, x, y, q, a, b, e, o) => k.box(m, c, x, FLOOR + y + 1, q, a, b, e, o), row = (from, to, gap, f) => { const n = Math.max(1, Math.floor((to - from) / gap)), g = (to - from) / n; for (let i = 0; i < n; i++) f(from + g * (i + 0.5), i); };
  switch (d.kind) {
    case "vault": {
      row(-w, w, 0.52, (x, i) => { // safe deposit boxes
        for (let r = 0; r < 6; r++) { const y = 0.22 + r * 0.36; box("steel", (i + r) % 3 ? 0x8f9aa3 : 0x7b858e, x, y, z - 0.09, 0.49, 0.33, 0.16, { c: 0.01 }); k.cyl("steel", 0xc9a24a, x + 0.14, FLOOR + y + 1, z - 0.18, 0.022, 0.022, 0.03, { rx: PI / 2, seg: 10 }); box("steel", 0x3d444b, x - 0.1, y, z - 0.172, 0.14, 0.05, 0.006); }
      });
      for (const s of SG) { // cash on steel shelves along the sides
        const x = s * (w - 0.3), L = d.d - 2.6;
        for (const y of [0.35, 0.85, 1.35]) {
          box("steel", 0x59626b, x, y, 0.1, 0.5, 0.03, L, { c: 0.006 });
          row(-L / 2, L / 2, 0.34, (q, i) => { if ((i * 7 + y * 20) % 5 < 1) return; const gold = y < 0.5; for (let n = 0; n < (gold ? 2 : 3); n++) if (gold) box("steel", 0xd8a531, x, y + 0.05 + n * 0.062, q + 0.1, 0.24, 0.058, 0.1, { c: 0.012 }); else { box("card", i % 2 ? 0x6f8f62 : 0x7c9a6a, x, y + 0.055 + n * 0.075, q + 0.1, 0.36, 0.07, 0.2, { c: 0.005 }); box("card", 0xe6dfc6, x, y + 0.055 + n * 0.075, q + 0.1, 0.366, 0.072, 0.045, { c: 0.002 }); } });
        }
        for (const q of SG) for (const e of SG) box("steel", 0x4a525a, x + e * 0.24, 0.72, 0.1 + (q * L) / 2, 0.035, 1.44, 0.035);
        solid(x, 0.1, 0.52, L, 1.5);
      }
      box("steel", 0x6a737c, 0, 0.82, 0.3, 1.5, 0.05, 0.8); for (const a of SG) for (const b of SG) box("steel", 0x4a525a, a * 0.68, 0.4, 0.3 + b * 0.33, 0.05, 0.8, 0.05);
      for (let i = 0; i < 8; i++) box("card", i % 2 ? 0x6f8f62 : 0x86a473, -0.5 + (i % 4) * 0.2, 0.885 + (i > 3 ? 0.075 : 0), 0.32 + (i % 3) * 0.02, 0.17, 0.07, 0.36, { ry: (i % 3) * 0.07, c: 0.005 });
      solid(0, 0.3, 1.5, 0.8, 0.9); break;
    }
    case "office":
      put("rug", 0, 0.3, 0); put("desk", 0, z - 1.5, PI, 1.6, 0.8, 0.8); put("ochair", 0, z - 0.75, PI); put("chair", -0.5, z - 2.6, 0); put("chair", 0.5, z - 2.6, 0);
      put("bookshelf", -w + 0.3, z - 1.2, PI / 2, 1, 0.4, 2); put("filing", w - 0.35, z - 0.5, -PI / 2, 0.5, 0.6, 1.3); put("sofa", -w + 0.55, -0.6, PI / 2, 1.9, 0.9, 0.8); put("plant", w - 0.5, -z + 0.5, 0, 0.4, 0.4, 1.2); break;
    case "godown":
      row(-z + 1.6, z - 0.4, 2.6, (q) => { put("rack", -w + 0.6, q, PI / 2, 2, 0.8, 2.2); });
      for (let i = 0; i < 9; i++) { const x = w - 0.8 - (i % 3) * 1.15, q = z - 0.8 - Math.floor(i / 3) * 1.2, h = 1 + ((i * 5) % 3) * 0.12; if (i === 5) continue; for (let n = 0; n < (i < 3 ? 2 : 1); n++) { box("wood", [0x8a6238, 0x7a5530, 0x94703f][(i + n) % 3], x, h * 0.5 + n * h, q, 0.98, h - 0.03, 0.98); for (const e of SG) { box("wood", 0x5e4124, x, h * (0.5 + e * 0.42) + n * h, q, 1.02, 0.09, 1.02); } } solid(x, q, 1, 1, h * (i < 3 ? 2 : 1)); }
      put("firedrum", w - 0.7, -z + 1.1, 0, 0.6, 0.6, 0.9); break;
    case "jail": {
      const q = 0.2; for (let x = -w; x <= w; x += 0.13) if (x < 0.2 || x > 1.3) k.cyl("steel", 0x3b4046, x, FLOOR + d.ht / 2 - 0.1 + 1, q, 0.016, 0.016, d.ht - 0.2, { seg: 7 });
      for (const y of [0.1, 1.1, d.ht - 0.35]) { box("steel", 0x33383e, (-w + 0.2) / 2, y, q, w + 0.2, 0.06, 0.05); box("steel", 0x33383e, (1.3 + w) / 2, y, q, w - 1.3, 0.06, 0.05); }
      solid((-w + 0.2) / 2, q, w + 0.2, 0.1, d.ht); solid((1.3 + w) / 2, q, w - 1.3, 0.1, d.ht);
      put("bunk", -w + 0.6, z - 1.2, PI / 2, 2, 0.9, 1.7); put("stool", w - 0.8, z - 0.8, 0, 0.35, 0.35, 0.5); put("desk", w - 1.2, -z + 1.3, -PI / 2, 1.5, 0.8, 0.8); put("ochair", w - 0.5, -z + 1.3, -PI / 2); break;
    }
    case "ghar":
      put("rug", -w / 2, -0.2, 0); put("sofa", -w + 0.6, -0.2, PI / 2, 1.9, 0.9, 0.8); put("ctable", -w / 2, -0.2, PI / 2, 1, 0.6, 0.45); put("tv", 0.1, -0.2, -PI / 2); put("bed", w - 1.1, z - 1.1, PI, 1.7, 2.1, 0.6); put("wardrobe", 0.2, z - 0.35, PI, 1.2, 0.6, 2);
      put("fridge", w - 0.45, -z + 0.5, -PI / 2, 0.7, 0.7, 1.7); put("stovetop", w - 0.4, -z + 1.5, -PI / 2, 0.8, 0.6, 0.9); put("plant", -w + 0.45, z - 0.45, 0, 0.4, 0.4, 1.2); break;
    case "club":
      put("bar", w - 1.2, 0.6, -PI / 2, 2.6, 0.7, 1.1); put("backbar", w - 0.25, 0.6, -PI / 2); for (const q of [-0.3, 0.5, 1.3]) put("stool", w - 2.1, q, 0); put("dj", 0, z - 0.8, PI, 1.8, 0.8, 1.1); for (const s of SG) put("speaker", s * 1.6, z - 0.6, PI, 0.6, 0.5, 1.4);
      put("sofa", -w + 0.6, 0.6, PI / 2, 1.9, 0.9, 0.8); put("ctable", -w + 1.7, 0.6, PI / 2, 1, 0.6, 0.45); for (let i = 0; i < 25; i++) box("glow", [0x7a2148, 0x243f7a, 0x5a2a7a, 0x1f5f5a][(i * 7) % 4], -1.6 + (i % 5) * 0.8, 0.006, -1.4 + Math.floor(i / 5) * 0.8, 0.76, 0.012, 0.76, { c: 0.002 }); break;
    case "dukaan":
      put("counter", w - 1.4, z - 1.6, PI, 1.8, 0.6, 1); row(-z + 1.8, z - 0.6, 1.7, (q) => { put("gondola", -0.9, q, PI / 2, 1.3, 0.6, 1.4); }); put("cooler", -w + 0.45, 0.4, PI / 2, 1.2, 0.7, 2); put("wallshelf", w - 1.4, z - 0.2, PI); break;
    default: break;
  }
}

export class Room {
  /** ground(x, z, y): height of the world; bare: the editor's picture of it (no colliders, no roof) */
  constructor(d, { cm = null, ground, bare = false }) {
    this.d = d; this.id = d.id; this.open = d.door === "open"; this.locked = !!d.lock && !this.open; this.k = this.open ? 1 : 0; this.cm = cm; this.boxes = []; this.group = new THREE.Group();
    const c = Math.round(Math.cos(d.h)), s = Math.round(Math.sin(d.h)), W = (x, z) => [d.x + x * c + z * s, d.z - x * s + z * c];
    this.at = W;
    const w = d.w / 2, z = d.d / 2, spots = [[0, 0], [-w, -z], [w, -z], [-w, z], [w, z], [0, -z - 0.6]].map(([a, b]) => { const p = W(a, b); return ground(p[0], p[1], d.y + 0.6); });
    const y0 = bare ? d.y : Math.max(d.y, ...spots.slice(0, 5).filter((v) => v < d.y + 0.9)), low = Math.min(...spots, y0), up = y0 + FLOOR;
    this.y = up; this.group.position.set(d.x, y0, d.z); this.group.rotation.y = d.h;
    const add = (x, q, sx, sz, y1, y2, o = {}) => { const [a, b] = W(x, q), hx = (c ? sx : sz) / 2, hz = (c ? sz : sx) / 2, box = { minX: a - hx, maxX: a + hx, minZ: b - hz, maxZ: b + hz, maxY: y2, ...(y1 === null ? {} : { minY: y1 }), ...o }; this.boxes.push(box); return box; };
    const kit = new PropKit(0), roof = new PropKit(0), inside = new PropKit(0), F = new FurnList(), B = (K, m, col, x, y, q, a, b, e, o) => K.box(m, col, x, y + 1, q, a, b, e, { c: 0.008, ...o }), [ow, oh] = opening(d), H = d.ht;
    const base = up - low + 0.6;
    // floor on a foundation, and steps from the door down to the ground
    B(kit, "wall", d.floor, 0, FLOOR - 0.02, 0, d.w - 0.02, 0.04, d.d - 0.02); B(kit, "stone", 0x6f6a62, 0, FLOOR - 0.04 - base / 2, 0, d.w + 0.12, base, d.d + 0.12);
    if (d.kind === "ghar" || d.kind === "office") for (let i = 0, n = Math.floor(d.d / 0.24); i < n; i++) B(kit, "wood", i % 2 ? d.floor : (d.floor & 0xfefefe) - 0x080604, 0, FLOOR + 0.004, -z + (i + 0.5) * (d.d / n), d.w - 0.06, 0.01, d.d / n - 0.006, { c: 0.002 });
    add(0, 0, d.w, d.d, null, up, { top: up, step: true });
    const drop = up - spots[5], steps = Math.min(24, Math.max(0, Math.ceil(drop / 0.11) - 1));
    for (let i = 1; i <= steps; i++) { const t = up - i * 0.11, q = -z - 0.32 * i + 0.1; B(kit, "stone", 0x7d776d, 0, FLOOR - i * 0.11 - base / 2, q, ow + 0.9, base, 0.33); add(0, q, ow + 0.9, 0.33, null, t, { top: t, step: true }); }
    // walls
    const wall = (x, q, sx, sz, y = 0, h = H) => { B(kit, "wall", d.wall, x, FLOOR + y + h / 2, q, sx, h, sz); add(x, q, sx, sz, y ? up + y : null, up + y + h); };
    const side = (d.w - ow) / 2;
    for (const e of SG) { wall(e * (w - T / 2), 0, T, d.d); wall(e * (ow + side) / 2, -z + T / 2, side, T); B(kit, "stone", 0x3b3d40, e * (w - T - 0.012), FLOOR + 0.07, 0, 0.02, 0.14, d.d - 2 * T); }
    wall(0, z - T / 2, d.w, T); wall(0, -z + T / 2, ow, T, oh, H - oh);
    for (const e of SG) B(kit, "wood", d.door === "vault" ? 0x4a5058 : 0x3d3026, e * (ow / 2 + 0.02), FLOOR + oh / 2, -z + T / 2, 0.09, oh, T + 0.05); B(kit, "wood", d.door === "vault" ? 0x4a5058 : 0x3d3026, 0, FLOOR + oh + 0.03, -z + T / 2, ow + 0.14, 0.1, T + 0.05);
    B(roof, "stone", 0x4c4f53, 0, FLOOR + H + 0.09, 0, d.w + 0.3, 0.18, d.d + 0.3); for (const e of SG) { B(roof, "wall", 0x5b5e62, e * (w + 0.06), FLOOR + H + 0.3, 0, 0.16, 0.3, d.d + 0.3); B(roof, "stone", 0x5b5e62, 0, FLOOR + H + 0.3, e * (z + 0.06), d.w + 0.3, 0.3, 0.16); }
    add(0, 0, d.w + 0.3, d.d + 0.3, up + H, up + H + 0.18, { top: up + H + 0.18 });
    if (!d.dark) for (let i = 0, n = Math.max(1, Math.round(d.d / 3.5)); i < n; i++) for (const e of d.w > 8 ? [-0.25, 0.25] : [0]) B(roof, "glow", 0xfff1cf, e * d.w, FLOOR + H - 0.03, -z + ((i + 0.5) * d.d) / n, 1.1, 0.05, 0.22);
    fill(d, F, inside, (x, q, sx, sz, h) => add(x, q, sx, sz, null, up + h));
    this.shell = FurnList.mesh(kit.build()); this.roof = FurnList.mesh(roof.build()); this.stuff = new THREE.Group();
    if (inside.P.length) this.stuff.add(FurnList.mesh(inside.build())); if (F.L.length) this.stuff.add(FurnList.mesh(F.build()));
    this.stuff.children.forEach((q) => { q.castShadow = true; });
    this.shell.castShadow = this.roof.castShadow = true; this.group.add(this.shell, this.roof, this.stuff);
    this.makeDoor(ow, oh, z);
    if (!this.open) this.gate = add(0, -z + T / 2, ow, T, null, up + oh);
    if (bare) { this.roof.visible = false; this.boxes.length = 0; }
    const [mx, mz] = [(c ? w : z) - 0.1, (c ? z : w) - 0.1];
    this.meta = { wx: d.x, wz: d.z, baseY: y0, h: H, minX: d.x - mx, maxX: d.x + mx, minZ: d.z - mz, maxZ: d.z + mz, type: d.kind === "club" ? "cyber_club" : "office", dim: d.dark ? 0.12 : 1, label: d.name.toUpperCase(), roofMesh: this.roof, interiorMesh: this.stuff };
    if (cm && !bare) { cm.addClearing({ minX: d.x - mx - 0.7, maxX: d.x + mx + 0.7, minZ: d.z - mz - 0.7, maxZ: d.z + mz + 0.7 }); cm.extraColliders.push(...this.boxes); cm.chunkInteriors.set(`mission_${d.id}`, [this.meta]); }
  }
  makeDoor(ow, oh, z) {
    if (this.d.door === "open") return;
    const k = new PropKit(0), p = (this.leaf = new THREE.Group()), y = FLOOR + 1;
    if (this.d.door === "vault") {
      const cy = y + oh / 2, r = 1.18, ring = (m, c, zz, a, h, rr = a) => k.cyl(m, c, ow / 2, cy, zz, a, rr, h, { rx: PI / 2, seg: 44 });
      ring("steel", 0x8b949c, 0, r, 0.22); ring("steel", 0xa9b1b8, -0.15, r * 0.9, 0.1, r * 0.94); ring("steel", 0x707a83, 0.16, r * 0.82, 0.14); ring("steel", 0xb9c0c6, -0.215, r * 0.3, 0.05);
      for (let i = 0; i < 16; i++) { const a = (i / 16) * 2 * PI; k.cyl("steel", 0xc4cad0, ow / 2 + Math.cos(a) * r * 0.8, cy + Math.sin(a) * r * 0.8, -0.215, 0.035, 0.035, 0.04, { rx: PI / 2, seg: 10 }); }
      for (const e of SG) k.box("steel", 0x596168, -0.05, cy + e * 0.55, -0.05, 0.34, 0.26, 0.24);
      const q = new PropKit(0); for (let i = 0; i < 5; i++) { const a = (i / 5) * 2 * PI; q.rod("steel", 0xd3d8dc, [[0, 1, -0.02], [Math.cos(a) * 0.2, 1 + Math.sin(a) * 0.2, -0.03], [Math.cos(a) * 0.38, 1 + Math.sin(a) * 0.38, -0.02]], 0.018); q.ball("steel", 0xd9b45a, Math.cos(a) * 0.4, 1 + Math.sin(a) * 0.4, -0.02, 0.035, 0.035, 0.035); }
      q.cyl("steel", 0xd9b45a, 0, 1, -0.03, 0.075, 0.075, 0.08, { rx: PI / 2, seg: 18 });
      this.wheel = new THREE.Group(); this.wheel.position.set(ow / 2, cy - 1, -0.27); this.wheel.add(FurnList.mesh(q.build())); p.add(this.wheel);
    } else {
      const col = { jail: 0x4d545b, godown: 0x5d5248 }[this.d.kind] || 0x6b4a2f, m = this.d.kind === "jail" ? "steel" : "wood";
      k.box(m, col, ow / 2, y + oh / 2, 0, ow - 0.02, oh - 0.02, 0.05); for (const a of [0.29, 0.73]) for (const e of SG) k.box(m, col, ow / 2, y + oh * a, e * 0.03, ow * 0.7, oh * 0.34, 0.015);
      for (const e of SG) { k.cyl("steel", 0xc0a35a, ow - 0.12, y + 1.02, e * 0.055, 0.028, 0.028, 0.06, { rx: PI / 2, seg: 12 }); k.box("steel", 0xc0a35a, ow - 0.17, y + 1.02, e * 0.085, 0.13, 0.02, 0.02); }
    }
    p.add(FurnList.mesh(k.build())); p.children.forEach((q) => q.traverse((o) => { o.castShadow = true; }));
    p.position.set(-ow / 2, 0, -z + T / 2 - (this.d.door === "vault" ? 0.14 : 0)); this.group.add(p);
  }
  /** Where to stand to work on the door, in the world. */
  front(dist = 1.1) { const [x, z] = this.at(0, -this.d.d / 2 - dist); return { x, y: this.y, z }; }
  has(p) { const m = this.meta; return p.x > m.minX && p.x < m.maxX && p.z > m.minZ && p.z < m.maxZ && p.y > this.y - 0.6 && p.y < this.y + this.d.ht; }
  swing(open, lock = null) { if (this.d.door === "open") return; this.open = open; if (open) this.locked = false; else if (lock !== null) this.locked = lock; }
  update(dt) {
    if (!this.leaf) return;
    const v = this.d.door === "vault", to = this.open ? 1 : 0;
    if (Math.abs(this.k - to) > 0.0005) this.k += Math.sign(to - this.k) * Math.min(Math.abs(to - this.k), dt / (v ? 3.2 : 0.55));
    const u = this.k, a = v ? Math.max(0, (u - 0.32) / 0.68) : u, s = a * a * (3 - 2 * a);
    this.leaf.rotation.y = s * (v ? 1.9 : 1.75); // outwards, against the wall beside it
    if (this.wheel) this.wheel.rotation.z = Math.min(1, u / 0.3) * 5.5;
    if (this.gate) this.gate.maxY = u > (v ? 0.6 : 0.4) ? -1e3 : this.y + 2.2;
  }
  remove() {
    if (this.cm) { const L = this.cm.extraColliders; for (const b of this.boxes) { const i = L.indexOf(b); if (i >= 0) L.splice(i, 1); } this.cm.chunkInteriors.delete(`mission_${this.id}`); }
    this.group.removeFromParent(); this.group.traverse((o) => o.geometry?.dispose());
  }
}
