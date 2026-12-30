// =====================================================================================
//  MissionEditor — the 3D side of the Mission Maker. The world stands still, a free camera flies over
//  the whole map (the city loads around the camera), and everything of the mission can be placed,
//  chosen, dragged and turned with the mouse. The panels (ui/MissionMaker.jsx) and this file talk
//  through useEdit: the mission being built, what is chosen, and what the next click puts down.
// =====================================================================================
import * as THREE from "three";
import { create } from "zustand";
import { AnimationController } from "../animation/AnimationController";
import { CharacterFactory } from "../entities/CharacterFactory";
import { VehicleFactory } from "../entities/VehicleFactory";
import { dropSprite, makeItem, textSprite } from "../world/StoreLife";
import { Room } from "./Rooms";
import { ITEM_KINDS, SIDES, newCar, newItem, newPerson, newPlace, newRoom } from "./schema";
import { useMissions } from "./store";

const LISTS = ["people", "cars", "items", "places", "rooms"];
/** Is p on the floor plan of room r? */
const inRoom = (r, p) => { const c = Math.cos(r.h), s = Math.sin(r.h), x = p.x - r.x, z = p.z - r.z; return Math.abs(x * c - z * s) < r.w / 2 && Math.abs(x * s + z * c) < r.d / 2 && Math.abs(p.y - r.y) < 2; };
export const useEdit = create((set, get) => ({
  m: null, sel: null, // { list, id }
  tool: null, // { t: "person" | "car" | "item" | "place" | "start", ..., then(id) }
  tab: "cast", undo: [], redo: [], dirty: false, stamp: 0,
  open: (m) => set({ m, sel: null, tool: null, undo: [], redo: [], dirty: false }),
  /** Every change goes through here. Changes with the same tag that come quickly one after another undo as one. */
  change: (fn, tag = "") => {
    const s = get(), now = performance.now(), m = structuredClone(s.m);
    if (fn(m) === false) return;
    const same = tag && tag === s.tag && now - s.stamp < 1200;
    set({ m, undo: same ? s.undo : [...s.undo.slice(-79), s.m], redo: [], dirty: true, tag, stamp: now });
  },
  back: () => { const s = get(), u = s.undo[s.undo.length - 1]; if (u) set({ m: u, undo: s.undo.slice(0, -1), redo: [...s.redo, s.m], dirty: true, tag: "" }); },
  forth: () => { const s = get(), u = s.redo[s.redo.length - 1]; if (u) set({ m: u, redo: s.redo.slice(0, -1), undo: [...s.undo, s.m], dirty: true, tag: "" }); },
  select: (sel) => set({ sel, tool: null }),
  setTool: (tool) => set({ tool }),
}));
const pickOf = (m, sel) => sel && (sel.list === "start" ? m.start : m[sel.list]?.find((x) => x.id === sel.id));

const ringGeo = new THREE.RingGeometry(0.94, 1, 56).rotateX(-Math.PI / 2), discGeo = new THREE.CircleGeometry(1, 40).rotateX(-Math.PI / 2), poleGeo = new THREE.CylinderGeometry(0.025, 0.025, 1, 6).translate(0, 0.5, 0), arrowGeo = new THREE.ConeGeometry(0.16, 0.42, 4).rotateX(-Math.PI / 2);
const flatMat = (color, opacity) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
const _v = new THREE.Vector3(), _d = new THREE.Vector3();

export class MissionEditor {
  constructor(engine) {
    this.e = engine; this.active = false; this.group = new THREE.Group(); this.group.visible = false; engine.scene.add(this.group);
    this.things = new Map(); this.keys = new Set(); this.yaw = 0; this.pitch = -0.6; this.pos = new THREE.Vector3(); this.vel = new THREE.Vector3(); this.mouse = { x: 0, y: 0, over: false }; this.pool = [];
    this.cursor = new THREE.Group(); this.cursor.add(new THREE.Mesh(ringGeo, flatMat(0xf2a516, 0.95)), new THREE.Mesh(poleGeo, flatMat(0xf2a516, 0.8))); this.cursor.children[1].scale.y = 2.2; this.group.add(this.cursor);
    this.sel = new THREE.Mesh(ringGeo, flatMat(0xffffff, 0.95)); this.group.add(this.sel);
    this.line = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xf2a516, toneMapped: false })); this.line.frustumCulled = false; this.group.add(this.line);
    const el = engine.renderer.domElement;
    const at = (ev) => { const r = el.getBoundingClientRect(); this.mouse.x = ((ev.clientX - r.left) / r.width) * 2 - 1; this.mouse.y = -((ev.clientY - r.top) / r.height) * 2 + 1; this.mouse.over = ev.target === el; };
    this.on = {
      pointerdown: (ev) => {
        if (!this.active || ev.target !== el) return;
        document.activeElement?.blur?.(); at(ev);
        if (ev.button === 2 || ev.button === 1) { this.look = true; return; }
        if (ev.button) return;
        const U = useEdit.getState();
        if (U.tool) { this.putDown(ev.shiftKey); return; }
        const hit = this.pick();
        U.select(hit);
        if (hit) { this.drag = { ...hit, x: ev.clientX, y: ev.clientY, on: false }; useEdit.setState({ tab: hit.list === "people" ? "cast" : hit.list === "start" ? "settings" : "things" }); } else this.look = true;
      },
      pointermove: (ev) => {
        if (!this.active) return;
        at(ev);
        if (this.look) { this.yaw -= ev.movementX * 0.0032; this.pitch = THREE.MathUtils.clamp(this.pitch - ev.movementY * 0.0032, -1.5, 1.2); }
        if (this.drag && (this.drag.on || Math.hypot(ev.clientX - this.drag.x, ev.clientY - this.drag.y) > 5)) this.drag.on = true;
      },
      pointerup: () => { this.look = false; if (this.drag?.on) useEdit.setState({ tag: "" }); this.drag = null; this.last = null; },
      wheel: (ev) => { if (this.active && ev.target === el) { this.dir(_d); this.vel.addScaledVector(_d, -Math.sign(ev.deltaY) * (8 + Math.max(0, this.pos.y - this.under()) * 0.9)); } },
      keydown: (ev) => {
        if (!this.active || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) return;
        const U = useEdit.getState(), c = ev.code;
        if ((ev.ctrlKey || ev.metaKey) && c === "KeyZ") { ev.preventDefault(); if (ev.shiftKey) U.forth(); else U.back(); return; }
        if ((ev.ctrlKey || ev.metaKey) && c === "KeyY") { ev.preventDefault(); U.forth(); return; }
        if ((ev.ctrlKey || ev.metaKey) && c === "KeyD") { ev.preventDefault(); this.copy(); return; }
        if (ev.ctrlKey || ev.metaKey) return;
        if (c === "Escape") { if (U.tool) U.setTool(null); else U.select(null); } else if (c === "Delete" || c === "Backspace") this.erase(); else if (c === "KeyF" && U.sel) this.flyTo(pickOf(U.m, U.sel));
        if ((c === "KeyQ" || c === "KeyE") && U.sel?.list === "rooms" && !ev.repeat) U.change((m) => { const o = pickOf(m, U.sel); if (!o) return false; o.h = (((Math.round(o.h / (Math.PI / 2)) + (c === "KeyQ" ? 1 : -1) + 4) % 4) * Math.PI) / 2; return true; });
        this.keys.add(c);
        if (/^(Key[A-Z]|Space|Arrow|Tab|Slash|Digit)/.test(c)) { ev.preventDefault(); ev.stopImmediatePropagation(); }
      },
      keyup: (ev) => this.keys.delete(ev.code),
      blur: () => { this.keys.clear(); this.look = false; this.drag = null; },
    };
    for (const k in this.on) window.addEventListener(k, this.on[k], k === "keydown" ? true : k === "wheel" ? { passive: true } : false);
    window.__MISSION_EDITOR__ = this;
  }
  destroy() { for (const k in this.on) window.removeEventListener(k, this.on[k], k === "keydown"); if (window.__MISSION_EDITOR__ === this) delete window.__MISSION_EDITOR__; }

  // ---------- on and off ----------
  setActive(v) {
    if (v === this.active) return;
    this.film = null;
    const e = this.e;
    this.active = v; this.group.visible = v; this.keys.clear(); this.drag = null; this.look = false;
    document.body.classList.toggle("making", v);
    if (v) {
      document.exitPointerLock?.();
      if (e.missions.run) e.missions.stop();
      if (e.fpView?.active || e.fpView?.scoped) e.fpView.update(e.camera, { active: false });
      const P = this.home();
      if (!this.flown) this.flyTo(P);
      this.flown = true; this.sync(true);
    } else {
      const P = this.home(), h = e.camYaw;
      e.camera.position.set(P.x + Math.sin(h) * 4.2, P.y + 2.4, P.z + Math.cos(h) * 4.2);
      for (const t of this.things.values()) this.removeThing(t);
      this.things.clear();
    }
  }
  home() { const e = this.e; return e.mode === "car" ? e.car.mesh.position : e.player.mesh.position; }
  reopen() { if (useEdit.getState().m) { this.flown = false; useMissions.setState({ open: true }); } }
  flyTo(p, dist = 13) {
    if (!p) return;
    const y = p.y ?? this.ground(p.x, p.z, 60);
    this.pitch = -0.62;
    this.pos.set(p.x + Math.sin(this.yaw) * dist, y + dist * 0.72, p.z + Math.cos(this.yaw) * dist); this.vel.set(0, 0, 0);
  }
  /** Looks through a camera of the mission. */
  view(s) {
    this.pos.fromArray(s.p); _d.fromArray(s.l).sub(this.pos).normalize();
    this.yaw = Math.atan2(-_d.x, -_d.z); this.pitch = Math.asin(THREE.MathUtils.clamp(_d.y, -1, 1)); this.vel.set(0, 0, 0); this.fov = s.fov; this.fovT = 1.6;
  }
  /** Shows a moment of a scene through its cameras. film: { shots, acts, t } or null for the flying camera */
  setFilm(film) {
    if (this.film && !film) { const cam = this.e.camera; cam.getWorldDirection(_d); this.pos.copy(cam.position); this.yaw = Math.atan2(-_d.x, -_d.z); this.pitch = Math.asin(THREE.MathUtils.clamp(_d.y, -1, 1)); this.vel.set(0, 0, 0); this.filmAt = -1; }
    this.film = film;
  }
  body(id) {
    const m = useEdit.getState().m, e = this.e, o = m.people.find((x) => x.id === id) || m.cars.find((x) => x.id === id);
    if (o) return { x: o.x, y: o.y, z: o.z, h: o.h || 0, car: !!o.type };
    if (id !== "player") return null;
    const P = this.home(); return { x: P.x, y: P.y, z: P.z, h: e.mode === "car" ? e.car.heading : e.player.heading, car: e.mode === "car" };
  }
  filmCam(dt) {
    const F = this.film, M = this.e.missions, K = M.cam, cam = this.e.camera; let i = 0, at = 0;
    while (i < F.shots.length - 1 && F.t >= at + F.shots[i].dur) at += F.shots[i++].dur;
    const s = F.shots[i], t = Math.max(0, F.t - at);
    if (!s) return false;
    const u = Math.min(1, t / Math.max(0.2, s.dur)), k = u * u * (3 - 2 * u), n = F.shots[i + 1];
    if ((s.mode || "free") !== "free") M.view(s, u, t, dt, true, (id) => this.body(id)); else {
      K.p.fromArray(s.p); K.l.fromArray(s.l); K.fov = s.fov || 50;
      if (s.glide && n && (n.mode || "free") === "free") { K.p.lerp(_v.fromArray(n.p), k); K.l.lerp(_v.fromArray(n.l), k); K.fov += ((n.fov || 50) - K.fov) * k; } else if (s.glide) K.p.lerp(K.l, 0.12 * k);
      if (s.fov2) K.fov = (s.fov || 50) + (s.fov2 - (s.fov || 50)) * k;
    }
    cam.position.copy(K.p); cam.up.set(0, 1, 0); cam.lookAt(K.l); if (s.roll) cam.rotateZ((s.roll * Math.PI) / 180);
    if (Math.abs(cam.fov - K.fov) > 0.01) { cam.fov = K.fov; cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
    return true;
  }
  /** The present view as a camera shot. */
  shot() { this.dir(_d); const r = (a) => a.map((x) => Math.round(x * 100) / 100); return { p: r(this.pos.toArray()), l: r([this.pos.x + _d.x * 8, this.pos.y + _d.y * 8, this.pos.z + _d.z * 8]), fov: 50, dur: 3, glide: false, mode: "free", who: "player", dist: 1, shake: 0, roll: 0, slow: 1 }; }
  dir(out) { const c = Math.cos(this.pitch); return out.set(-Math.sin(this.yaw) * c, Math.sin(this.pitch), -Math.cos(this.yaw) * c); }
  ground(x, z, y) {
    const g = this.e.missions.ground(x, z, y);
    for (const t of this.things.values()) if (t.room && !(this.drag?.on && this.drag.id === t.id) && y > t.room.y - 0.9 && t.room.has({ x, y: t.room.y, z })) return Math.max(g, t.room.y);
    return g;
  }
  under() { return this.ground(this.pos.x, this.pos.z, this.pos.y); }

  // ---------- mouse ----------
  /** The spot of the ground, roof or floor under the mouse. */
  aim() {
    const cam = this.e.camera, cm = this.e.chunkManager, o = _v.copy(cam.position), d = _d.set(this.mouse.x, this.mouse.y, 0.5).unproject(cam).sub(o).normalize().clone();
    let t = 0.4, px = o.x, py = o.y, pz = o.z;
    for (let i = 0; i < 900 && t < 420; i++) {
      const x = o.x + d.x * t, y = o.y + d.y * t, z = o.z + d.z * t, g = this.ground(x, z, y - 0.2), wall = cm.resolveCollision(x, z, 0.03, y).hit && Math.abs(d.y) < 0.985;
      if (y <= g + 0.02 || wall) {
        if (wall && y > g + 0.4) return { x: px, y: this.ground(px, pz, py), z: pz }; // the face of a house: at its foot
        return { x, y: this.ground(x, z, Math.max(y, g) + 0.3), z };
      }
      px = x; py = y; pz = z;
      t += Math.max(0.12, Math.min(1.6, (y - g) * 0.35)) + t * 0.0015;
    }
    return null;
  }
  pick() {
    const cam = this.e.camera, h = this.e.renderer.domElement.clientHeight || 800, w = this.e.renderer.domElement.clientWidth || 1200;
    let best = null, bd = 1;
    for (const t of this.things.values()) {
      const tall = t.list === "people" ? 0.95 : t.list === "rooms" ? 1.4 : t.list === "cars" ? 0.7 : 0.25, p = _v.copy(t.g.position); p.y += tall;
      const dist = p.distanceTo(cam.position); p.project(cam);
      if (p.z > 1) continue;
      const px = Math.hypot(((p.x - this.mouse.x) * w) / 2, ((p.y - this.mouse.y) * h) / 2), size = Math.max(17, ((t.list === "cars" ? 1.9 : t.list === "rooms" ? 2.6 : t.list === "people" ? 0.85 : 0.6) * h) / dist), s = px / size;
      if (s < bd) { bd = s; best = { list: t.list, id: t.id }; }
    }
    return best;
  }
  putDown(more) {
    const U = useEdit.getState(), T = U.tool, p = this.aim();
    if (!p) return;
    const at = { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100, z: Math.round(p.z * 100) / 100, h: Math.round(Math.atan2(-(this.pos.x - p.x), -(this.pos.z - p.z)) * 100) / 100 };
    if (T.t === "start") { U.change((m) => { m.start = { x: at.x, y: at.y, z: at.z }; }); U.select({ list: "start", id: "start" }); return; }
    const m = U.m, list = { person: "people", car: "cars", item: "items", place: "places", room: "rooms" }[T.t];
    const o = T.t === "person" ? newPerson(T.side, at) : T.t === "car" ? newCar(T.type, { ...at, h: this.yaw }) : T.t === "item" ? newItem(T.kind, at) : T.t === "room" ? newRoom(T.kind, at) : newPlace(at, { name: `Jagah ${m.places.length + 1}` });
    const n = list === "people" ? Math.max(1, Math.min(12, T.n || 1)) : 1, more2 = [];
    for (let i = 1; i < n; i++) { // a whole group stands around the first one
      const k = i * 2.4, r = 1.1 + Math.sqrt(i) * 0.75, f = this.e.chunkManager.freeNear(at.x + Math.cos(k) * r, at.z + Math.sin(k) * r, 0.5, at.y + 0.3) || at;
      more2.push(newPerson(T.side, { x: Math.round(f.x * 100) / 100, y: Math.round(this.ground(f.x, f.z, at.y + 0.8) * 100) / 100, z: Math.round(f.z * 100) / 100, h: at.h }));
    }
    U.change((x) => { x[list].push(o, ...more2); });
    T.then?.(o.id);
    if (more || T.many) return;
    if (T.then) U.setTool(null); else { U.select({ list, id: o.id }); useEdit.setState({ tab: list === "people" ? "cast" : "things" }); }
  }
  erase() { const U = useEdit.getState(), s = U.sel; if (s && s.list !== "start") { U.change((m) => { m[s.list] = m[s.list].filter((x) => x.id !== s.id); }); U.select(null); } }
  copy() {
    const U = useEdit.getState(), s = U.sel, o = pickOf(U.m, s);
    if (!o || s.list === "start") return;
    const c = { ...structuredClone(o), id: s.list[0] + Math.random().toString(36).slice(2, 7), x: o.x + Math.cos(this.yaw) * (o.w ? o.w + 3 : 1.4), z: o.z - Math.sin(this.yaw) * (o.w ? o.w + 3 : 1.4) };
    if (s.list === "people") c.name = `${o.name.replace(/ \d+$/, "")} ${U.m.people.length + 1}`;
    c.y = Math.round(this.ground(c.x, c.z, o.y + 0.6) * 100) / 100;
    U.change((m) => { m[s.list].push(c); }); U.select({ list: s.list, id: c.id });
  }

  // ---------- what stands in the world ----------
  key(list, o) { return list === "people" ? [o.gender, o.shirt, o.pants, o.skin, o.hair, o.glasses, o.side].join() : list === "cars" ? `${o.type},${o.color}` : list === "items" ? o.kind : list === "rooms" ? JSON.stringify({ ...o, name: "" }) : list; }
  makeThing(list, o) {
    const g = new THREE.Group(), t = { list, id: o.id || "start", key: this.key(list, o), g, name: "" };
    const color = list === "people" ? SIDES[o.side].color : list === "cars" ? "#9fb3c8" : list === "items" ? "#7bd88f" : list === "start" ? "#ffd23f" : "#f2a516";
    t.color = color;
    if (list === "people") {
      t.rig = CharacterFactory.createHumanoid({ role: "npc", gender: o.gender, job: "citizen", shirtColor: o.shirt, pantsColor: o.pants, skinColor: o.skin, hairColor: o.hair, hasGlasses: o.glasses });
      t.anim = new AnimationController(t.rig); t.anim.setBase("idle", 1); g.add(t.rig.group);
      const a = new THREE.Mesh(arrowGeo, flatMat(color, 0.95)); a.position.set(0, 0.06, -0.72); g.add(a);
    } else if (list === "cars") {
      const i = this.pool.findIndex((x) => x.key === t.key);
      t.mesh = i >= 0 ? this.pool.splice(i, 1)[0].mesh : VehicleFactory.createVehicle(o.type, o.color, { sharedLights: true });
      if (t.mesh.userData.driver) t.mesh.userData.driver.visible = false;
      t.mesh.visible = true; t.mesh.position.set(0, 0, 0); t.mesh.rotation.set(0, 0, 0); g.add(t.mesh);
    } else if (list === "items") { const it = makeItem(o.kind); it.scale.setScalar(1.6); it.position.y = 0.14; g.add(it); }
    if (list === "rooms") { t.room = new Room(o, { cm: this.e.chunkManager, ground: (x, z, y) => this.e.missions.ground(x, z, y), bare: true }); this.group.add(t.room.group); }
    t.ring = new THREE.Mesh(ringGeo, flatMat(color, 0.9)); t.ring.position.y = 0.05; g.add(t.ring);
    if (list === "places" || list === "start") { const f = new THREE.Mesh(discGeo, flatMat(color, 0.16)); f.position.y = 0.04; t.ring.add(f); const p = new THREE.Mesh(poleGeo, flatMat(color, 0.85)); p.scale.y = 2.6; g.add(p); }
    this.group.add(g);
    return t;
  }
  removeThing(t) { t.room?.remove(); this.group.remove(t.g); dropSprite(t.label); if (t.mesh) { t.g.remove(t.mesh); this.pool.push({ key: t.key, mesh: t.mesh }); } }
  sync() {
    const { m, sel } = useEdit.getState();
    if (!m) return;
    const seen = new Set();
    const one = (list, o) => {
      const id = o.id || "start", k = `${list}:${id}`; seen.add(k);
      let t = this.things.get(k);
      if (t?.room && this.drag?.on && this.drag.id === id) t.room.group.position.set(o.x, o.y, o.z); else if (t && t.key !== this.key(list, o)) { this.removeThing(t); t = null; }
      if (!t) this.things.set(k, (t = this.makeThing(list, o)));
      const name = list === "start" ? "SHURUAAT" : list === "items" ? o.name || ITEM_KINDS.find((x) => x[0] === o.kind)[1] : o.name;
      const label = o.late ? `${name} (baad me)` : name;
      if (t.name !== label) { dropSprite(t.label); t.name = label; t.label = textSprite(label, { color: t.color, w: 2.4, size: 38 }); t.label.material.depthTest = false; t.label.renderOrder = 20; t.g.add(t.label); }
      t.g.position.set(o.x, o.y, o.z); t.g.rotation.y = o.h || 0; t.up = list === "people" ? 2.15 : list === "rooms" ? o.ht + 0.6 : list === "cars" ? 2.1 : list === "items" ? 0.8 : 2.8;
      t.ring.scale.setScalar(list === "places" ? o.r : list === "rooms" ? Math.hypot(o.w, o.d) * 0.54 : list === "start" ? 2 : list === "people" ? 0.55 : list === "cars" ? 2.5 : 0.4);
    };
    one("start", m.start);
    for (const l of LISTS) for (const o of m[l]) one(l, o);
    for (const [k, t] of this.things) if (!seen.has(k)) { this.removeThing(t); this.things.delete(k); }
    // the way of whoever is chosen
    const o = pickOf(m, sel), pts = [];
    if (o && sel.list === "people") {
      const go = o.order, spot = (id) => m.places.find((p) => p.id === id) || m.people.find((p) => p.id === id) || m.cars.find((p) => p.id === id);
      for (const q of go.t === "patrol" ? [o, ...(go.pts || []).map(spot)] : go.t === "drive" ? [o, spot(go.car), spot(go.to)] : [o, spot(go.to) || spot(go.who) || spot(go.car)]) if (q) pts.push(new THREE.Vector3(q.x, q.y + 0.35, q.z));
    }
    this.line.visible = pts.length > 1;
    if (pts.length > 1) { this.line.geometry.dispose(); this.line.geometry = new THREE.BufferGeometry().setFromPoints(pts); }
    this.last = m; this.lastSel = sel;
  }

  // ---------- every frame ----------
  update(dt) {
    const e = this.e, K = this.keys, U = useEdit.getState(), cam = e.camera;
    // fly
    const fast = K.has("ShiftLeft") || K.has("ShiftRight") ? 3.4 : 1, high = Math.max(3, this.pos.y - this.under()), sp = (7 + high * 1.1) * fast, fx = -Math.sin(this.yaw), fz = -Math.cos(this.yaw);
    const f = (K.has("KeyW") || K.has("ArrowUp") ? 1 : 0) - (K.has("KeyS") || K.has("ArrowDown") ? 1 : 0), r = (K.has("KeyD") || K.has("ArrowRight") ? 1 : 0) - (K.has("KeyA") || K.has("ArrowLeft") ? 1 : 0), u = (K.has("Space") ? 1 : 0) - (K.has("KeyC") ? 1 : 0);
    _v.set(fx * f - fz * r, u * 0.8, fz * f + fx * r).multiplyScalar(sp);
    if (f || r || u) this.vel.lerp(_v, 1 - Math.exp(-9 * dt)); else this.vel.multiplyScalar(Math.exp(-7 * dt));
    this.pos.addScaledVector(this.vel, dt);
    this.pos.x = THREE.MathUtils.clamp(this.pos.x, -1400, 1400); this.pos.z = THREE.MathUtils.clamp(this.pos.z, -1400, 1400);
    this.pos.y = THREE.MathUtils.clamp(this.pos.y, window.__SURFACE_HEIGHT__(this.pos.x, this.pos.z, this.pos.y) + 0.35, 420);
    if (this.film && (f || r || u || this.look)) this.onFilmEnd?.();
    if (this.film && this.filmCam(dt)) this.pos.copy(cam.position); else {
    if (this.fovT > 0) this.fovT -= dt;
    const fov = this.fovT > 0 ? this.fov : 55;
    cam.position.copy(this.pos); cam.up.set(0, 1, 0); this.dir(_d); cam.lookAt(this.pos.x + _d.x, this.pos.y + _d.y, this.pos.z + _d.z);
    if (Math.abs(cam.fov - fov) > 0.05) { cam.fov += (fov - cam.fov) * (1 - Math.exp(-10 * dt)); cam.updateProjectionMatrix(); }
    cam.updateMatrixWorld(true);
    }
    // turn what is chosen
    const turn = (K.has("KeyQ") ? 1 : 0) - (K.has("KeyE") ? 1 : 0);
    if (turn && U.sel && (U.sel.list === "people" || U.sel.list === "cars")) U.change((m) => { const o = pickOf(m, U.sel); if (!o) return false; o.h = Math.atan2(Math.sin((o.h || 0) + turn * dt * 2.4), Math.cos((o.h || 0) + turn * dt * 2.4)); return true; }, `turn${U.sel.id}`);
    if (this.drag?.on) {
      const p = this.aim(), D = this.drag;
      if (p) U.change((m) => { const o = pickOf(m, D); if (!o) return false; const X = Math.round(p.x * 100) / 100 - o.x, Y = Math.round(p.y * 100) / 100 - o.y, Z = Math.round(p.z * 100) / 100 - o.z; if (D.list === "rooms") for (const q of [...m.people, ...m.items, ...m.places]) if (inRoom(o, q)) { q.x += X; q.y += Y; q.z += Z; } // what is in it goes along
        o.x = Math.round(p.x * 100) / 100; o.y = Math.round(p.y * 100) / 100; o.z = Math.round(p.z * 100) / 100; return true; }, `drag${D.id}`);
    }
    const N = useEdit.getState();
    if (N.m !== this.last || N.sel !== this.lastSel) this.sync();
    const tool = N.tool && this.mouse.over && !this.look ? this.aim() : null;
    this.cursor.visible = !!tool;
    if (tool) { this.cursor.position.set(tool.x, tool.y + 0.06, tool.z); this.cursor.children[0].scale.setScalar(N.tool.t === "car" ? 2.4 : N.tool.t === "place" ? 4 : N.tool.t === "room" ? 5 : 0.6); }
    const s = N.sel && this.things.get(`${N.sel.list}:${N.sel.id}`);
    this.sel.visible = !!s;
    if (s) { this.sel.position.copy(s.g.position); this.sel.position.y += 0.09; this.sel.scale.setScalar(s.ring.scale.x * (1.12 + Math.sin(performance.now() * 0.006) * 0.04)); }
    for (const t of this.things.values()) {
      const d = t.g.position.distanceTo(cam.position), near = d < 260;
      t.g.visible = d < 900;
      if (t.rig) { t.rig.group.visible = near; if (d < 70) { const a = this.film?.acts.find((x) => x.who === t.id && this.film.t >= x.at && this.film.t < x.at + x.clip.duration); if (a) t.anim.applyScrub(a.clip, (this.film.t - a.at) / a.clip.duration); else t.anim.update(dt); } }
      if (t.mesh) t.mesh.visible = near;
      if (t.label) { t.label.position.y = t.up + d * 0.012; const k = Math.max(1, d * 0.055); t.label.scale.set(2.4 * k, 0.45 * k, 1); }
    }
    // the world around the camera
    e.chunkManager.calm = false; e.chunkManager.update(this.pos.x, this.pos.z); e.chunkManager.updateInteriors(this.pos, true);
    if (N.m.hour >= 0 && Math.abs(e.dayNight.time - N.m.hour / 24) > 0.001) e.dayNight.setTime(N.m.hour / 24);
    const w = (e._weatherState = e.weather.update(dt, this.pos, e.dayNight.nightFactor)), day = e.dayNight.time;
    e.postFX?.grade.update(dt, day, w, this.pos, !!e.chunkManager.activeInterior);
    e.dayNight.update(dt, this.pos.x, this.pos.z, false, w); e.dayNight.time = day; // the clock waits as well
    e.water.update(dt);
  }
}
