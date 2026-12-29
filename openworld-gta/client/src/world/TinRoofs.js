// =====================================================================================
//  TinRoofs: every corrugated sheet (roof sheds, awnings, shack roofs) is something one can stand on.
//  A hard landing dents the sheet where the feet hit it, a harder one tears it in two: the halves drop,
//  whoever stood there goes through, and the posts are left. What was bent or broken stays so when the
//  chunk streams out and back in.
//  type: 'shed' / 'awning' hang free and can break, 'roof' lies on a house and only buckles.
// =====================================================================================
import * as THREE from "three";
import { tinSheet, propMatrix } from "./Props";
import { furnitureMaterial } from "./Furniture";

const BEND = 10.2, BREAK = 14; // landing speed (m/s): a fall of about 2.3 m and 4.4 m; a plain jump lands at 9
const MAX_LOOSE = 16;
const _v = new THREE.Vector3(), _i = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(0, 0, 0, "YXZ");
const idOf = (t) => `${Math.round(t.x * 4)},${Math.round(t.y * 4)},${Math.round(t.z * 4)}`;

/** Height of a collider's walkable face at (x,z): the sheet slopes and may have dents. */
export function sheetTop(b, x, z) {
  const t = b.tin;
  let y = b.top + b.gx * (Math.min(b.maxX, Math.max(b.minX, x)) - t.x) + b.gz * (Math.min(b.maxZ, Math.max(b.minZ, z)) - t.z);
  if (t.dents && t.type !== "roof") for (const d of t.dents) y -= d.k * Math.exp(-((x - d.x) ** 2 + (z - d.z) ** 2) / 0.6);
  return y;
}

export class TinRoofs {
  constructor(scene, cm) {
    this.scene = scene; this.cm = cm;
    this.byKey = new Map(); this.memory = new Map(); this.loose = [];
    this.onSound = null; // (strength, pos)
    this.last = 0;
  }

  /** Sheets of a chunk under construction: solid from now on. */
  place(key, tins, colliders) {
    this.byKey.set(key, tins);
    for (const t of tins) {
      const s = Math.sin(t.ry), c = Math.cos(t.ry), hx = (Math.abs(c) * t.w + Math.abs(s) * t.d) / 2, hz = (Math.abs(s) * t.w + Math.abs(c) * t.d) / 2;
      const a = -Math.tan(t.rx), r = Math.tan(t.rz), top = t.y + 0.08;
      t.boxes = colliders;
      t.box = { minX: t.x - hx, maxX: t.x + hx, minZ: t.z - hz, maxZ: t.z + hz, top, maxY: top + 0.1, minY: t.y - 0.2, gx: a * s + r * c, gz: a * c - r * s, sheet: true, tin: t, roof: true, thin: true, low: true };
      colliders.push(t.box);
    }
  }

  /** The models stand: bend or take away what was bent or broken earlier. */
  ready(key) {
    for (const t of this.byKey.get(key) || []) {
      const m = this.memory.get(idOf(t));
      if (!t.it || m === "gone") this._unsolid(t);
      if (m === "gone") this._hide(t);
      else if (m && t.it) { t.dents = m; for (const d of m) this._dent(t, d); }
    }
  }

  remove(key) {
    for (const t of this.byKey.get(key) || []) this._free(t);
    this.byKey.delete(key);
  }

  _free(t) { if (t.mesh) { this.scene.remove(t.mesh); t.mesh.geometry.dispose(); t.mesh = null; } }
  _hide(t) { if (t.it) this.cm.props.drop(t.it); this._free(t); }
  _unsolid(t) { const i = t.boxes.indexOf(t.box); if (i >= 0) { t.boxes.splice(i, 1); this.cm._colVer++; } }

  /** A building came down or a shop was raised here: the sheets inside go with it. */
  clear(r, fall = false) {
    for (const l of this.byKey.values()) for (const t of l) {
      if (t.x < r.minX || t.x > r.maxX || t.z < r.minZ || t.z > r.maxZ || t.boxes.indexOf(t.box) < 0) continue;
      if (fall) this._break(t, t.x, t.z, 6); else { this._unsolid(t); this._hide(t); }
    }
  }

  at(x, z, y) {
    const l = this.cm._cellBoxes(x, z);
    for (let i = 0; i < l.length; i++) {
      const b = l[i];
      if (b.sheet && x > b.minX - 0.2 && x < b.maxX + 0.2 && z > b.minZ - 0.2 && z < b.maxZ + 0.2 && Math.abs(sheetTop(b, x, z) - y) < 0.3) return b.tin;
    }
    return null;
  }

  /** Something came down on a sheet at speed v. Returns 0 nothing, 1 bent, 2 broken (it goes on falling). */
  land(x, z, y, v) {
    if (v < 3) return 0;
    const t = this.at(x, z, y);
    if (!t) return 0;
    const pos = { x, y, z };
    if (v < BEND) { this.onSound?.(0.12 + v * 0.02, pos); return 0; }
    if (t.type !== "roof" && (v >= BREAK || t.dents)) { this._break(t, x, z, v); return 2; }
    this.bend(t, x, z, v);
    this.onSound?.(0.6, pos);
    return 1;
  }

  bend(t, x, z, v) {
    const d = { x, z, k: Math.min(0.36, 0.14 + (v - BEND) * 0.05), a: x * 3.1 + z * 1.7 };
    if (!t.dents) this.memory.set(idOf(t), (t.dents = []));
    if (t.dents.length > 5) return;
    t.dents.push(d);
    this._dent(t, d);
    this.cm.destruction?.spawnDust(x, t.y + 0.15, z, 2, 1.2, 0.8);
  }

  _mesh(t) {
    if (t.mesh) return t.mesh;
    const m = (t.mesh = new THREE.Mesh(tinSheet(t.tint), furnitureMaterial()));
    propMatrix("tinroof", t.x, t.y, t.z, t, m.matrix);
    m.matrixAutoUpdate = false; m.castShadow = m.receiveShadow = true;
    m.updateMatrixWorld(true);
    this.scene.add(m);
    if (t.it) this.cm.props.drop(t.it);
    return m;
  }

  _dent(t, d) {
    const m = this._mesh(t), g = m.geometry, P = g.attributes.position, sx = t.w / 4, sz = t.d / 4;
    _v.set(d.x, t.y, d.z).applyMatrix4(_i.copy(m.matrix).invert());
    const lx = _v.x, lz = _v.z, up = t.type === "roof";
    for (let i = 0; i < P.count; i++) {
      const dx = (P.getX(i) - lx) * sx, dz = (P.getZ(i) - lz) * sz, r = Math.hypot(dx, dz), a = Math.atan2(dz, dx);
      if (r > 3) continue;
      const crease = 0.65 + 0.35 * Math.sin(a * 3 + d.a), ring = Math.exp(-((r - 1) ** 2) / 0.16) * crease;
      // the feet push a bowl into it and the metal around buckles up; on a slab there is nowhere to go but up
      P.setY(i, P.getY(i) + d.k * (up ? 0.75 * ring : 0.4 * ring - Math.exp(-(r * r) / 0.6) * (0.85 + 0.15 * Math.sin(a * 5 + d.a))));
    }
    P.needsUpdate = true;
    g.computeVertexNormals(); g.computeBoundingSphere(); g.computeBoundingBox();
  }

  _break(t, x, z, v) {
    this.memory.set(idOf(t), "gone");
    this._unsolid(t);
    this._dent(t, { x, z, k: 0.45, a: x * 5 + z });
    const src = t.mesh, g = src.geometry, P = g.attributes.position, I = g.index ? g.index.array : null, n = I ? I.length : P.count;
    _v.set(x, t.y, z).applyMatrix4(_i.copy(src.matrix).invert());
    const cut = Math.max(-1.3, Math.min(1.3, _v.x)), half = [[], []];
    for (let i = 0; i < n; i += 3) {
      const a = I ? I[i] : i, b = I ? I[i + 1] : i + 1, c = I ? I[i + 2] : i + 2;
      const mx = (P.getX(a) + P.getX(b) + P.getX(c)) / 3, mz = (P.getZ(a) + P.getZ(b) + P.getZ(c)) / 3;
      half[mx < cut + 0.16 * Math.sin(mz * 7.3) + 0.09 * Math.sin(mz * 17 + 1) ? 0 : 1].push(a, b, c);
    }
    src.matrix.decompose(_v, _q, new THREE.Vector3());
    half.forEach((idx, s) => {
      if (!idx.length) return;
      const h = new THREE.BufferGeometry();
      for (const k in g.attributes) h.setAttribute(k, g.attributes[k].clone());
      h.setIndex(idx);
      const px = (s ? 2 + cut : cut - 2) / 2, H = h.attributes.position, py = 1.05;
      for (let i = 0; i < H.count; i++) H.setXYZ(i, (H.getX(i) - px) * (t.w / 4), H.getY(i) - py, H.getZ(i) * (t.d / 4));
      h.computeBoundingSphere(); // vertices of the other half only make it a little larger
      const m = new THREE.Mesh(h, furnitureMaterial());
      m.castShadow = m.receiveShadow = true;
      m.position.set(px, py, 0).applyMatrix4(src.matrix); m.quaternion.copy(_q);
      this.scene.add(m);
      this.loose.push({ m, vy: -Math.min(5, v * 0.22), vx: 0, vz: 0, a: 0, w: (s ? 1 : -1) * (1.2 + Math.random()), q: _q.clone(), ry: t.ry, lie: 0, tilt: (Math.random() - 0.5) * 0.16, roll: (s ? 1 : -1) * (0.05 + Math.random() * 0.08) });
    });
    while (this.loose.length > MAX_LOOSE) { const o = this.loose.shift(); this.scene.remove(o.m); o.m.geometry.dispose(); }
    this._hide(t);
    const ds = this.cm.destruction, c = new THREE.Color(t.tint ?? 0x8a8f94);
    ds?.spawnDebris(x, t.y, z, 9, [c.r, c.g, c.b], 4, 0, 0, 0.16);
    ds?.spawnDust(x, t.y - 0.1, z, 5, 1.8, 1.2);
    this.onSound?.(1, { x, y: t.y, z });
  }

  /** An explosion or a ground slam near sheets. */
  blast(x, y, z, r) {
    const hit = [];
    for (const l of this.byKey.values()) for (const t of l) if (Math.abs(t.x - x) < r + 4 && t.boxes.indexOf(t.box) >= 0) {
      const b = t.box, dx = Math.max(b.minX - x, 0, x - b.maxX), dz = Math.max(b.minZ - z, 0, z - b.maxZ);
      if (Math.hypot(dx, dz, t.y - y) < r) hit.push(t);
    }
    for (const t of hit.slice(0, 6)) {
      const b = t.box, px = Math.max(b.minX, Math.min(b.maxX, x)), pz = Math.max(b.minZ, Math.min(b.maxZ, z));
      if (t.type === "roof") this.bend(t, px, pz, 14); else this._break(t, px, pz, 12);
    }
  }

  /** Head against the underside: the sheet between two heights, if any. */
  over(x, z, y0, y1) {
    const l = this.cm._cellBoxes(x, z);
    for (let i = 0; i < l.length; i++) {
      const b = l[i];
      if (!b.sheet || b.tin.type === "roof" || x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
      const y = sheetTop(b, x, z) - 0.06;
      if (y > y0 && y <= y1) return b.tin;
    }
    return null;
  }

  update(dt) {
    for (const o of this.loose) {
      if (o.lie >= 1) continue;
      const p = o.m.position;
      if (!o.down) {
        o.vy -= 20 * dt; p.y += o.vy * dt;
        o.a = Math.max(-0.75, Math.min(0.75, o.a + o.w * dt));
        const f = window.__BODY_FLOOR__(p.x, p.z, p.y) + 0.12;
        if (p.y <= f + Math.abs(Math.sin(o.a)) * 0.5) { o.down = true; o.f = f; this.onSound?.(0.45, p); }
        o.m.quaternion.copy(o.q).multiply(_q.setFromEuler(_e.set(0, 0, o.a)));
      } else { // it slaps flat
        o.lie = Math.min(1, o.lie + dt * 4);
        const k = 1 - Math.exp(-14 * dt);
        p.y += (o.f - p.y) * (o.lie >= 1 ? 1 : k);
        o.m.quaternion.slerp(_q.setFromEuler(_e.set(o.tilt, o.ry, o.roll)), k);
      }
    }
  }
}
