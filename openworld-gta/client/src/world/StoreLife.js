// =====================================================================================
//  StoreLife - the people inside the businesses and everything that is seen to happen there.
//   * customers walk in off the street, look at the shelves, pay at the counter and leave with a bag
//   * every purchase or sale is acted out: goods and cash go over the counter from hand to hand
//   * hold-ups: aim a gun at the cashier. They may fill the counter with cash, press the alarm, cower, or come up
//     with a gun of their own; guards and managers may fight; the police come.
//  BusinessSystem builds the rooms and owns the money; this file owns the people and the show.
// =====================================================================================
import * as THREE from "three";
import { CharacterFactory } from "../entities/CharacterFactory";
import { AnimationController } from "../animation/AnimationController";
import { reachTo, ARM } from "../animation/Reach";
import { buildWeaponMesh } from "../entities/WeaponDefs";
import { worldFlash } from "../entities/MuzzleFX";
import { getTerrainHeight } from "./Terrain";
import { useBiz } from "../entities/store/useBiz";
import { hashOf } from "./Ventures";

const rr = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const clamp01 = (v) => Math.max(0, Math.min(1, v));
const COUNTER_Y = 1.08;

const UNIFORM = {
  shop: [0x16a34a, 0x1f2937], bank: [0x1e3a8a, 0x111827], gunshop: [0x78350f, 0x1f2937], hotel: [0x7c3aed, 0x111827],
  club: [0xdb2777, 0x0f172a], office: [0xe5e7eb, 0x1f2937], house: [0x7c6a5a, 0x3b3128], stall: [0xd9d2c4, 0x4a4a4a], front: [0xc9a030, 0x3b3128], buyer: [0x57534e, 0x1c1917], dealer: [0x991b1b, 0x111827], fence: [0x44403c, 0x1c1917], chop: [0x0369a1, 0x1f2937],
};
// chance of a guard, and of what the cashier does under a gun: [hands it over, pulls a gun, hits the alarm, breaks down]
const RISK = {
  bank: { guard: 1, guards: 2, plan: [0.45, 0.1, 0.4, 0.05], cash: [14000, 36000], bundles: 7 },
  gunshop: { guard: 0.6, plan: [0.25, 0.5, 0.15, 0.1], cash: [1500, 4000], bundles: 4 },
  club: { guard: 0.7, plan: [0.5, 0.2, 0.2, 0.1], cash: [2000, 5000], bundles: 5 },
  hotel: { guard: 0.5, plan: [0.5, 0.2, 0.2, 0.1], cash: [2000, 6000], bundles: 5 },
  shop: { guard: 0.35, plan: [0.55, 0.2, 0.15, 0.1], cash: [900, 2800], bundles: 4 },
  dealer: { guard: 0.5, plan: [0.3, 0.45, 0.1, 0.15], cash: [1500, 3500], bundles: 4 },
  office: { guard: 0.3, plan: [0.6, 0.12, 0.18, 0.1], cash: [800, 4000], bundles: 4 },
  house: { guard: 0, plan: [0.5, 0.2, 0.1, 0.2], cash: [200, 1800], bundles: 3 },
  stall: { guard: 0, plan: [0.6, 0.2, 0, 0.2], cash: [150, 900], bundles: 2 },
  front: { guard: 0, plan: [0.55, 0.2, 0.1, 0.15], cash: [300, 1500], bundles: 3 },
  other: { guard: 0.25, plan: [0.35, 0.4, 0.1, 0.15], cash: [1000, 3000], bundles: 3 },
};
const PLANS = ["comply", "fighter", "alarm", "panic"];
const WITH_MANAGER = new Set(["bank", "hotel", "dealer", "club"]);

// ---------- little things that change hands ----------
const GEO = { box: new THREE.BoxGeometry(1, 1, 1), handle: new THREE.TorusGeometry(0.07, 0.012, 6, 14, Math.PI) };
const MAT = {};
const mat = (color, glow = 0) => MAT[`${color}_${glow}`] || (MAT[`${color}_${glow}`] = new THREE.MeshStandardMaterial({ color, roughness: 0.75, emissive: glow ? color : 0x000000, emissiveIntensity: glow }));
function part(g, color, sx, sy, sz, x = 0, y = 0, z = 0, glow = 0) {
  const m = new THREE.Mesh(GEO.box, mat(color, glow));
  m.scale.set(sx, sy, sz); m.position.set(x, y, z); g.add(m);
  return m;
}
export function makeItem(kind) {
  const g = new THREE.Group();
  if (kind === "cash") { for (let i = 0; i < 3; i++) { part(g, i % 2 ? 0x6fae7a : 0x86c08f, 0.17, 0.018, 0.08, 0, i * 0.019, 0); } part(g, 0xf2e6c4, 0.035, 0.062, 0.084, 0, 0.019, 0); }
  else if (kind === "parcel") { part(g, 0xa9825a, 0.22, 0.13, 0.16); part(g, 0x6b4a2c, 0.225, 0.134, 0.03); }
  else if (kind === "bag") { part(g, 0x23272e, 0.34, 0.2, 0.17); const h = new THREE.Mesh(GEO.handle, mat(0x111316)); h.position.y = 0.1; g.add(h); }
  else if (kind === "shopbag") { part(g, 0xe8e2d0, 0.2, 0.22, 0.11, 0, -0.14, 0); const h = new THREE.Mesh(GEO.handle, mat(0x8a7c5c)); h.position.y = -0.03; g.add(h); }
  else if (kind === "papers") { part(g, 0xf4f1e6, 0.2, 0.012, 0.27); part(g, 0x3b4a6b, 0.14, 0.014, 0.02, 0, 0, -0.08); }
  else if (kind === "gun") { part(g, 0x1b1d21, 0.04, 0.05, 0.2); part(g, 0x2a2320, 0.035, 0.1, 0.05, 0, -0.06, 0.06); }
  else { part(g, 0xd9b84a, 0.05, 0.015, 0.09); part(g, 0x222222, 0.05, 0.03, 0.04, 0, 0, 0.06); } // keys
  return g;
}

export function textSprite(text, { color = "#fff", bg = "rgba(10,12,18,0.82)", w = 2.1, size = 34 } = {}) {
  const c = document.createElement("canvas");
  c.width = 512; c.height = 96;
  const g = c.getContext("2d");
  g.font = `700 ${size}px system-ui, sans-serif`;
  const tw = Math.min(500, g.measureText(text).width + 36);
  if (bg) { g.fillStyle = bg; g.beginPath(); g.roundRect(256 - tw / 2, 14, tw, 68, 20); g.fill(); }
  g.fillStyle = color; g.textAlign = "center"; g.textBaseline = "middle";
  if (!bg) { g.strokeStyle = "rgba(0,0,0,0.85)"; g.lineWidth = 7; g.strokeText(text, 256, 48, 490); }
  g.fillText(text, 256, 48, 480);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthWrite: false, toneMapped: false }));
  s.scale.set(w, (w * 96) / 512, 1);
  s.userData.own = true;
  return s;
}
export const dropSprite = (s) => { if (!s) return; s.parent?.remove(s); s.material.map.dispose(); s.material.dispose(); };

// the left hand of a rig (only the right one comes with a socket)
function leftHand(rig) {
  if (!rig.lHandSocket && rig.lElbow) {
    rig.lHandSocket = new THREE.Group();
    rig.lHandSocket.position.set(0, -0.295, -0.025);
    rig.lElbow.add(rig.lHandSocket);
  }
  return rig.lHandSocket;
}

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();

export class StoreLife {
  constructor(scene, hooks, biz) {
    this.scene = scene;
    this.hooks = hooks;
    this.biz = biz;
    this.stores = new Map(); // marker id -> scene
    this.targets = [];
    this.floats = [];
    this.flying = [];
    this.timers = [];
    this.deal = null;
    this.prompt = "";
    this.t = 0;
    // one of each thing, out of sight, so that its shader is compiled with everything else
    this.warm = new THREE.Group();
    for (const k of ["cash", "parcel", "bag", "shopbag", "papers", "gun", "keys"]) this.warm.add(makeItem(k));
    part(this.warm, 0xff2222, 0.1, 0.1, 0.1, 0, 0, 0, 1.6);
    this.warm.position.y = -200;
    scene.add(this.warm);
    this.onKey = (e) => {
      if (e.code !== "KeyE" || e.repeat || document.activeElement?.tagName === "INPUT" || !this.lootStore) return;
      e.preventDefault(); e.stopImmediatePropagation(); // taking the money comes before picking up a gun
      this.loot(this.lootStore);
    };
    window.addEventListener("keydown", this.onKey, true);
  }

  destroy() { window.removeEventListener("keydown", this.onKey, true); }

  // ---------- where things are in a room (x across, z towards the door) ----------
  world(S, x, z, y = 0, out = new THREE.Vector3()) {
    const f = S.f, c = Math.cos(f.r), s = Math.sin(f.r);
    return out.set(f.cx + x * c + z * s, f.y + y, f.cz - x * s + z * c);
  }
  local(S, p) {
    const f = S.f, c = Math.cos(f.r), s = Math.sin(f.r), dx = p.x - f.cx, dz = p.z - f.cz;
    return { x: dx * c - dz * s, z: dx * s + dz * c };
  }
  inside(S, p, pad = 0) { const q = this.local(S, p); return Math.abs(q.x) < S.f.hw + pad && Math.abs(q.z) < S.f.hd + pad && Math.abs(p.y - S.f.y) < 3; }
  headingTo(from, to) { return Math.atan2(-(to.x - from.x), -(to.z - from.z)); } // models look down -z

  // ---------- people ----------
  actor(S, role, at, heading, look) {
    const i = Math.floor(Math.random() * 1000);
    const rig = CharacterFactory.createHumanoid({
      role: "npc", gender: look?.gender || (i % 3 === 0 ? "female" : "male"), age: "adult", job: "citizen",
      shirtColor: look?.shirt ?? pick([0x8c2f24, 0x2b5288, 0xc9a030, 0x4a5a44, 0x6b4a7a, 0xd9d2c4, 0x2f8078]),
      pantsColor: look?.pants ?? pick([0x1f2937, 0x3b3128, 0x23395b, 0x4a4a4a]),
      skinColor: look?.skin ?? pick([0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524]), hairColor: pick([0x2b1b12, 0x111111, 0x6b4423]), hasGlasses: i % 5 === 0,
    });
    const g = rig.group;
    g.position.copy(at);
    g.rotation.set(0, heading, 0);
    this.scene.add(g);
    const a = {
      role, rig, group: g, anim: new AnimationController(rig), pos: g.position, mesh: g, height: 1.8, radius: 0.5, kind: "human",
      active: true, dead: false, hp: role === "guard" ? 140 : 80, heading, path: [], speed: 1.35, mode: "stand", hands: 0, duck: 0,
      aim: false, plead: 0, gun: null, flash: null, flashT: 0, cd: rr(0.6, 1.4), reach: null, reachW: 0, bubble: null, bubbleT: 0, store: S,
      look: { shirt: 0x444444, pants: 0x222222, skin: 0xc6865c, hair: 0x222222, gender: "male", hasGlasses: false, isPolice: false },
    };
    a.anim.setBase("idle", 1);
    a.onHit = (dmg, dir, zone, melee) => this.hit(a, dmg, dir, zone, melee);
    S.cast.push(a);
    return a;
  }

  arm(a, id = "pistol") {
    if (a.gun) return;
    const built = buildWeaponMesh(id), gun = built.group;
    gun.rotation.x = -Math.PI / 2;
    a.flash = worldFlash();
    a.flash.position.set(0, 0.05, built.muzzleZ);
    a.flash.visible = false;
    gun.add(a.flash);
    a.rig.rHandSocket.add(gun);
    a.gun = gun;
  }

  say(a, text, time = 2.4) {
    dropSprite(a.bubble);
    a.bubble = textSprite(text);
    a.bubble.position.set(0, 2.25, 0);
    a.group.add(a.bubble);
    a.bubbleT = time;
  }

  money(at, text, color = "#4ade80") {
    const s = textSprite(text, { color, bg: null, w: 1.0, size: 56 });
    s.position.copy(at);
    this.scene.add(s);
    this.floats.push({ s, t: 0 });
  }

  // "a moment later", in game time: a menu that stops the world stops this too
  later(sec, fn) { this.timers.push({ t: sec, fn }); }

  // an item sails from one place to another (points may move: give functions)
  fly(kind, from, to, dur = 0.45, done = null, mesh = null) {
    const m = mesh || makeItem(kind);
    const f = typeof from === "function" ? from : () => from, t = typeof to === "function" ? to : () => to;
    m.position.copy(f());
    this.scene.add(m);
    this.flying.push({ m, f, t, k: 0, dur, done });
    return m;
  }

  hit(a, dmg, dir, zone, melee) {
    if (a.dead) return;
    const S = a.store;
    a.hp -= zone === "head" ? dmg * 2.2 : dmg;
    this.hooks.blood?.(a.pos.x, a.pos.y + 1.2, a.pos.z, dir || { x: 0, y: 0, z: 0 }, zone === "head" ? 10 : 6);
    if (a.hp > 0) {
      try { a.anim.playImpact(zone === "head" ? "impact_head_snap" : "impact_gut_fold"); } catch { /* ignore */ }
      if (a.role === "guard" || a.role === "fighter") this.hostile(S, a, 0.1);
    } else this.kill(a, dir, zone, melee);
    this.startHoldup(S, true);
  }

  kill(a, dir, zone, melee) {
    a.dead = true; a.path = []; a.aim = false;
    dropSprite(a.bubble); a.bubble = null;
    if (a.flash) a.flash.visible = false;
    if (a.gun) { a.gun.visible = false; this.hooks.pickups?.spawn(_a.set(a.pos.x + 0.6, a.pos.y, a.pos.z + 0.4), "pistol"); }
    const d = Math.hypot(dir?.x || 0, dir?.z || 0) || 1, kb = melee ? 7 : 6;
    const rs = this.hooks.ragdolls;
    const rag = rs?.spawn(a.group.position, a.heading, { x: ((dir?.x || 0) / d) * kb, y: zone === "head" ? 2.6 : 3.2, z: ((dir?.z || 0) / d) * kb }, a.look, zone || "torso", a.rig, { sourceType: melee ? "melee" : "pistol", drive: { rig: a.rig, anim: a.anim, mesh: a.group, alive: () => a.dead } });
    if (!rag) a.anim.setBase("downed_writhe", 1);
    this.hooks.crime?.(a.pos, 40, "kill");
    if (a.role === "cashier") a.store.till = "open";
  }

  // ---------- a room comes to life / goes quiet ----------
  open(m) {
    const f = m.frame, k = m.keeper;
    const kind = this.biz.effKind(m), risk = RISK[kind] || RISK.other;
    const S = { m, f, kind, risk, cy: f.cy ?? COUNTER_Y, cast: [], mode: "calm", bundles: [], till: "shut", next: rr(1, 4), queue: [], aimT: 0, lowT: 0 };
    const look = UNIFORM[kind] || UNIFORM.shop, i = m.site ? hashOf(m.id) % 1000 : parseInt(m.id.slice(1), 10) || 0;
    S.cashier = this.actor(S, "cashier", this.world(S, f.keeper[0], f.keeper[1]), f.r + Math.PI, { shirt: look[0], pants: look[1], gender: i % 4 === 0 ? "female" : "male", skin: [0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524][i % 4] });
    if (f.interior) {
      for (let n = 0; n < (risk.guards || 1); n++) {
        if (Math.random() > risk.guard) continue;
        const x = n ? f.hw - 1.0 : -f.hw + 1.3, z = f.hd - 1.1;
        const g = this.actor(S, "guard", this.world(S, x, z), f.r + Math.PI + (n ? 0.5 : -0.5), { shirt: 0x1e293b, pants: 0x0f172a, gender: "male" });
        this.arm(g); g.gun.visible = false;
      }
      if (WITH_MANAGER.has(kind)) this.actor(S, "manager", this.world(S, f.hw - 1.0, -f.hd + 1.4), f.r + Math.PI + 0.6, { shirt: 0xe5e7eb, pants: 0x1f2937 });
    }
    if (f.interior && kind === "bank") this.furnishBank(S);
    // the board by the door
    S.sign = null; S.signText = "";
    this.stores.set(m.id, S);
    return S;
  }

  dropBag(S) {
    if (S.got) useBiz.getState().setRobbery(null);
    if (S.bag) { S.bag.parent?.remove(S.bag); S.bag = null; }
    S.got = 0;
  }

  close(S) {
    this.dropBag(S);
    for (const a of S.cast) this.remove(a);
    S.cast.length = 0;
    for (const b of S.bundles) this.scene.remove(b.m);
    S.bundles.length = 0;
    dropSprite(S.sign);
    if (S.deco) this.scene.remove(S.deco);
    if (S.alarm) this.scene.remove(S.alarm);
    this.stores.delete(S.m.id);
  }

  // vault door, cash machines, rope queue and a bench (same room coordinates as the people)
  furnishBank(S) {
    const f = S.f, g = (S.deco = new THREE.Group()), hw = f.hw - 0.42, hd = f.hd - 0.42, c = f.counter;
    g.position.set(f.cx, f.y, f.cz);
    g.rotation.y = f.r;
    const vx = -f.hw * 0.35, steel = 0x9aa3ad, brass = 0xd1a954;
    part(g, 0x4b5563, 2.3, 2.5, 0.1, vx, 1.3, -hd + 0.05);
    const disc = new THREE.Mesh(new THREE.CylinderGeometry(1.0, 1.0, 0.18, 28), mat(steel));
    disc.rotation.x = Math.PI / 2; disc.position.set(vx, 1.3, -hd + 0.17); g.add(disc);
    const wheel = new THREE.Mesh(new THREE.TorusGeometry(0.36, 0.045, 8, 24), mat(brass));
    wheel.position.set(vx, 1.3, -hd + 0.33); g.add(wheel);
    for (let i = 0; i < 3; i++) part(g, brass, 0.72, 0.05, 0.05, vx, 1.3, -hd + 0.31).rotation.z = (i * Math.PI) / 3;
    for (let i = 0; i < 8; i++) { const a = (i / 8) * Math.PI * 2; part(g, 0x374151, 0.08, 0.08, 0.06, vx + Math.cos(a) * 0.82, 1.3 + Math.sin(a) * 0.82, -hd + 0.28); }
    for (const z of [0.1, 1.3]) { // cash machines
      part(g, 0x1e3a8a, 0.42, 1.7, 0.75, -hw + 0.21, 0.85, z);
      part(g, 0x7dd3fc, 0.03, 0.34, 0.44, -hw + 0.435, 1.28, z, 0.7);
      part(g, 0x111827, 0.14, 0.05, 0.42, -hw + 0.47, 0.98, z);
    }
    for (const side of [-1.7, 1.55]) { // the queue
      for (let i = 0; i < 3; i++) {
        const z = c[1] + 0.8 + i * 0.85;
        part(g, brass, 0.06, 1.0, 0.06, c[0] + side, 0.5, z);
        part(g, brass, 0.26, 0.04, 0.26, c[0] + side, 0.02, z);
        if (i < 2) part(g, 0x9f1239, 0.04, 0.05, 0.85, c[0] + side, 0.92, z + 0.425);
      }
    }
    part(g, 0x4a3526, 2.9, 1.0, 0.95, c[0], 0.5, c[1]); // the teller's counter
    part(g, 0xd6d3cd, 3.0, 0.07, 1.05, c[0], 1.04, c[1]);
    part(g, 0x111827, 0.5, 0.34, 0.05, c[0] + 1.0, 1.32, c[1] - 0.15);
    part(g, 0x111827, 0.1, 0.1, 0.1, c[0] + 1.0, 1.12, c[1] - 0.15);
    part(g, 0x6b4a2c, 2.2, 0.1, 0.55, vx, 0.45, -0.3);
    part(g, 0x6b4a2c, 2.2, 0.55, 0.08, vx, 0.8, -0.56);
    for (const x of [-0.95, 0.95]) part(g, 0x374151, 0.08, 0.42, 0.5, vx + x, 0.21, -0.3);
    this.scene.add(g);
  }

  remove(a) {
    if (a.ragdoll) a.ragdoll = null;
    dropSprite(a.bubble);
    this.scene.remove(a.group);
    a.active = false; a.dead = true;
  }

  owned(S) { const s = this.biz.state(S.m.id); return s?.owner === "player" ? s : null; }
  isOpen(S) { const s = this.owned(S); return !s || s.use !== "IDLE"; }
  serving(id) { const S = this.stores.get(id); return !!S && S.mode === "calm" && this.isOpen(S); }

  updateSign(S) {
    if (S.m.site) return; // those carry their own boards
    if (S.sign) S.sign.visible = S.sign.position.distanceTo(this.hooks.player.mesh.position) > 7; // read from the street, not from inside
    const s = this.owned(S);
    const text = S.mode !== "calm" ? "CLOSED - POLICE" : s ? (s.use === "IDLE" ? "CLOSED" : "OPEN - AAPKI DUKAAN") : "OPEN";
    if (text === S.signText || !S.f.interior) return;
    S.signText = text;
    dropSprite(S.sign);
    S.sign = textSprite(text, { color: text.startsWith("OPEN") ? "#4ade80" : "#f87171", w: 2.2 });
    this.world(S, -1.9, S.f.hd + 0.35, 2.55, S.sign.position);
    this.scene.add(S.sign);
  }

  // ---------- ordinary business ----------
  spawnCustomer(S) {
    const f = S.f, side = Math.random() < 0.5 ? -1 : 1;
    const start = this.world(S, side * rr(3, 6), f.hd + rr(3.5, 7));
    start.y = getTerrainHeight(start.x, start.z);
    const a = this.actor(S, "customer", start, 0);
    const c = f.counter;
    const way = (x, z, extra) => ({ p: this.world(S, x, z), ...extra });
    a.path = f.interior
      ? [way(0, f.hd + 0.8), way(0, f.hd - 1.0), way(-f.hw * 0.3 + rr(-1, 1), f.hd * 0.42, { browse: rr(1.6, 3.5), look: this.world(S, -f.hw * 0.3, -f.hd) }), way(c[0] + rr(-0.5, 0.3), c[1] + 1.15, { pay: true }), way(0, f.hd - 1.0), way(0, f.hd + 1.0), way(side * rr(4, 8), f.hd + rr(4, 8), { gone: true })]
      : [way(c[0] + rr(-0.6, 0.6), c[1] + 1.1, { pay: true }), way(side * rr(4, 8), f.hd + rr(4, 8), { gone: true })];
    a.mode = "walk";
  }

  pay(S, a) {
    const c = S.f.counter, counter = () => this.world(S, c[0] + rr(-0.15, 0.15), c[1] + 0.12, S.cy, new THREE.Vector3());
    const spot = counter();
    a.payT = 0;
    a.heading = this.headingTo(a.pos, S.cashier.pos);
    a.reach = spot; S.cashier.reach = null;
    this.fly("cash", () => a.rig.rHandSocket.getWorldPosition(_a), spot, 0.9, (note) => {
      S.cashier.reach = spot;
      if (!a.dead) a.reach = null;
      if (!S.cashier.dead) this.say(S.cashier, pick(["Dhanyavaad!", "Phir aana!", "Ye lo ji.", "Thank you!"]), 1.6);
      this.later(0.7, () => {
        this.scene.remove(note);
        S.cashier.reach = null;
        if (a.dead || !a.active || S.mode !== "calm") return;
        leftHand(a.rig)?.add(makeItem("shopbag"));
        const s = this.owned(S);
        if (s) { // a sale in the player's own business
          const sale = Math.max(5, Math.round((this.biz.income(S.m) * 0.13) * rr(0.7, 1.4)));
          s.earned = (s.earned || 0) + sale;
          this.money(this.world(S, c[0], c[1], 1.9), `+$${sale.toLocaleString()}`);
        }
        a.payT = 99;
      });
    });
  }

  // ---------- hold-up ----------
  startHoldup(S, shooting = false) {
    if (S.mode !== "calm") return;
    S.mode = "holdup";
    const cool = (this.biz.cool[S.m.id] || 0) > this.biz.t;
    let r = Math.random(), i = 0;
    while (i < 3 && r > S.risk.plan[i]) r -= S.risk.plan[i++];
    S.plan = shooting && Math.random() < 0.5 ? "panic" : PLANS[i];
    S.empty = cool;
    S.planT = rr(1.0, 2.0);
    S.policeT = rr(4, 7);
    const cash = S.risk.cash;
    S.total = cool ? 0 : Math.round(rr(cash[0], cash[1]) * (S.plan === "alarm" ? 0.6 : 1));
    S.left = cool ? 0 : S.risk.bundles;
    S.each = Math.max(1, Math.round(S.total / S.risk.bundles));
    const c = S.cashier;
    if (!c.dead) { c.hands = 1; this.say(c, cool ? "Till khaali hai!" : pick(["Goli mat chalana!", "Theek hai! Theek hai!", "Arre bhai, shaant!"])); }
    for (const a of S.cast) {
      if (a.dead || a === c) continue;
      if (a.role === "customer") {
        a.path = [];
        if (Math.random() < 0.55 || !S.f.interior) { // runs for it
          a.mode = "flee"; a.speed = 3.6; a.reach = null;
          a.path = [{ p: this.world(S, 0, S.f.hd - 0.8) }, { p: this.world(S, 0, S.f.hd + 1.2) }, { p: this.world(S, rr(-9, 9), S.f.hd + rr(8, 14)), gone: true }];
          this.say(a, pick(["Bhaago!", "Bachao!", "Police ko bulao!"]), 1.8);
        } else { a.mode = "cower"; a.hands = 1; a.duck = 1; }
      } else if (a.role === "guard") this.hostile(S, a, rr(0.9, 2.0));
      else if (a.role === "manager") {
        if (Math.random() < 0.3) this.hostile(S, a, rr(2.5, 4.5));
        else { a.mode = "cower"; a.hands = 1; a.duck = 1; this.say(a, "Mujhe kuch mat karna!"); }
      }
    }
    if (S.f.interior) this.biz.stick.scare((p) => this.inside(S, p, -0.2));
    this.hooks.toast?.("HOLD UP!");
  }

  hostile(S, a, delay) {
    if (a.dead || a.mode === "fight") return;
    a.mode = "draw"; a.drawT = delay; a.path = [];
  }

  alarm(S) {
    if (S.alarm) return;
    S.alarm = new THREE.Group();
    part(S.alarm, 0xff1f1f, 0.22, 0.16, 0.22, 0, 0, 0, 2.2);
    this.world(S, S.f.counter[0], S.f.interior ? -S.f.hd + 0.6 : S.f.counter[1] - 1.4, 2.9, S.alarm.position);
    this.scene.add(S.alarm);
    this.hooks.crime?.(this.hooks.getPos(), 95, "kill");
    this.hooks.toast?.("ALARM! POLICE AA RAHI HAI");
  }

  // the cashier puts one bundle on the counter
  serveBundle(S) {
    const c = S.cashier, n = S.bundles.length, ct = S.f.counter;
    const till = this.world(S, ct[0] - 0.55, ct[1] - 0.35, S.cy - 0.35);
    const spot = this.world(S, ct[0] - 0.55 + (n % 4) * 0.27, ct[1] + 0.05 + Math.floor(n / 4) * 0.16, S.cy);
    S.left--;
    c.hands = 0; c.duck = 0.5; c.reach = till;
    this.later(0.42, () => {
      if (c.dead || S.mode !== "holdup") return;
      c.duck = 0; c.reach = spot;
      const b = { m: null, value: S.each };
      this.fly("cash", () => c.rig.rHandSocket.getWorldPosition(_a), spot, 0.35, (m) => { b.m = m; S.bundles.push(b); });
    });
  }

  loot(S) {
    const P = this.hooks.player;
    if (!S.bundles.length) {
      if (S.left <= 0) return;
      // nobody is handing it over: take it straight out of the till
      const ct = S.f.counter;
      for (let i = 0; i < S.left; i++) {
        const m = makeItem("cash");
        this.world(S, ct[0] - 0.55 + (i % 4) * 0.27, ct[1] + 0.05 + Math.floor(i / 4) * 0.16, S.cy, m.position);
        this.scene.add(m);
        S.bundles.push({ m, value: S.each });
      }
      S.left = 0;
      return;
    }
    if (!S.bag) { // the loot bag, slung at the player's hip
      S.bag = makeItem("bag");
      S.bag.position.set(-0.36, 0.95, 0.04);
      S.bag.rotation.y = Math.PI / 2;
      P.mesh.add(S.bag);
    }
    const list = S.bundles.splice(0);
    S.got = S.got || 0;
    list.forEach((b, i) => this.later(i * 0.16, () => {
      this.fly("cash", b.m.position.clone(), () => S.bag.getWorldPosition(_b), 0.35, (m) => {
        this.scene.remove(m);
        useBiz.getState().addCash(b.value);
        S.got += b.value;
        this.money(this.world(S, S.f.counter[0] - 0.5 + i * 0.25, S.f.counter[1], 1.45 + (i % 2) * 0.2), `+$${b.value.toLocaleString()}`);
        useBiz.getState().setRobbery({ name: S.m.name, text: `Loot: $${S.got.toLocaleString()}` });
      }, b.m);
    }));
    this.grabT = 0.5 + list.length * 0.16;
    this.grabAt = list[0].m.position.clone();
    this.later(list.length * 0.16 + 0.5, () => {
      if (S.left > 0 || S.done) return;
      S.done = true;
      const B = useBiz.getState();
      B.addGoods("stolen", S.kind === "bank" ? 5 : 1 + Math.floor(Math.random() * 3));
      B.persist();
      this.biz.cool[S.m.id] = this.biz.t + (S.kind === "bank" ? 420 : 200);
      this.hooks.crime?.(this.hooks.getPos(), S.kind === "bank" ? 160 : 80, "kill");
      this.hooks.toast?.(`ROBBERY KAAMYAAB: $${S.got.toLocaleString()} - AB NIKLO!`);
    });
  }

  // ---------- a purchase or sale, acted out. spec = [what the player hands over, what comes back] ----------
  startDeal(m, spec, apply) {
    const S = this.stores.get(m.id), P = this.hooks.player;
    if (!S || S.mode !== "calm" || S.cashier.dead || this.deal || this.hooks.getMode() !== "foot" || P.mesh.position.distanceTo(S.cashier.pos) > 9) return false;
    const c = S.f.counter;
    const stand = this.world(S, c[0], c[1] + 1.05);
    const was = P.activeWeapon;
    if (was !== "fists") P.equipWeapon("fists");
    for (const a of S.cast) if (a.role === "customer" && a.pos.distanceTo(stand) < 1.2 && a.path.length) a.wait = 4;
    this.deal = { S, spec, apply, t: 0, step: 0, from: P.mesh.position.clone(), stand, was, items: [] };
    this.say(S.cashier, spec[0] === "cash" ? "Ji, abhi deta hoon." : "Dikhao maal.", 1.6);
    return true;
  }

  updateDeal(dt) {
    const D = this.deal;
    if (!D) return;
    const S = D.S, P = this.hooks.player, c = S.cashier, ct = S.f.counter;
    D.t += dt;
    const t = D.t, give = D.spec[0], get = D.spec[1];
    const mine = this.world(S, ct[0] + 0.05, ct[1] + 0.25, S.cy, this._m || (this._m = new THREE.Vector3()));
    const theirs = this.world(S, ct[0] - 0.1, ct[1] - 0.12, S.cy, this._n || (this._n = new THREE.Vector3()));
    if (c.dead || S.mode !== "calm") { this.endDeal(false); return; }
    // the player is walked up to the counter and held there
    const k = clamp01(t / 0.6);
    P.mesh.position.x = D.from.x + (D.stand.x - D.from.x) * k;
    P.mesh.position.z = D.from.z + (D.stand.z - D.from.z) * k;
    P.mesh.rotation.y = this.headingTo(P.mesh.position, c.pos);
    const hand = () => P.rig.rHandSocket.getWorldPosition(_a);
    const theirHand = () => c.rig.rHandSocket.getWorldPosition(_b);
    let want = null;
    if (give) {
      if (D.step === 0 && t > 0.55) { D.step = 1; D.held = makeItem(give); this.scene.add(D.held); }
      if (D.step === 1) { D.held.position.copy(hand()); want = mine; if (t > 1.15) { D.step = 2; this.fly(give, D.held.position.clone(), mine.clone(), 0.2, null, D.held); } }
      if (D.step === 2) { want = t < 1.45 ? mine : null; if (t > 1.45) { c.reach = mine.clone(); D.step = 3; } }
      if (D.step === 3 && t > 1.95) { D.step = 4; this.fly(give, D.held.position.clone(), () => theirHand(), 0.3, (m) => this.scene.remove(m), D.held); c.reach = null; }
    } else if (D.step === 0) D.step = 4;
    if (get) {
      if (D.step === 4 && t > (give ? 2.45 : 0.9)) { D.step = 5; D.backT = t; c.reach = theirs.clone(); this.fly(get, () => theirHand(), mine.clone(), 0.5, (m) => { D.back = m; }); }
      if (D.step === 5 && D.back && t > D.backT + 0.8) { D.step = 6; c.reach = null; D.takeT = t; }
      if (D.step === 6) {
        want = mine;
        if (t > D.takeT + 0.45) { D.step = 7; this.fly(get, D.back.position.clone(), () => hand(), 0.35, (m) => this.scene.remove(m), D.back); }
      }
    } else if (D.step === 4) D.step = 7;
    if (want) reachTo(P.rig.rightArm, P.rig.rElbow, want, ARM[0], ARM[1], 1, 0.9);
    if (D.step === 7) { D.endT = D.endT || t; if (t > D.endT + 0.45) this.endDeal(true); }
    if (t > 8) this.endDeal(true);
  }

  endDeal(ok) {
    const D = this.deal;
    this.deal = null;
    D.S.cashier.reach = null;
    for (const m of [D.held, D.back]) if (m) this.scene.remove(m);
    if (D.was !== "fists" && this.hooks.player.inventory[D.was] > 0) this.hooks.player.equipWeapon(D.was);
    if (ok) D.apply();
  }

  // ---------- per frame ----------
  update(dt, pos) {
    this.t += dt;
    this.prompt = "";
    this.lootStore = null;
    const H = this.hooks, P = H.player, foot = H.getMode() === "foot";
    const sites = this.biz.allSites();
    for (const S of this.stores.values()) { // closed, sold, rebuilt or left far behind
      const d = Math.hypot(S.f.cx - pos.x, S.f.cz - pos.z), R = S.m.range || 45;
      if (!sites.includes(S.m) || d > R + 30 || (S.mode !== "calm" && d > R + 1)) this.close(S); // a robbed room is put right behind your back
    }
    for (const m of sites) {
      if (!m.keeper || !m.frame || this.stores.has(m.id)) continue;
      if (Math.hypot(m.frame.cx - pos.x, m.frame.cz - pos.z) < (m.range || 45)) { this.open(m); break; } // one a frame: people take a moment to build
    }
    // is the player pointing a gun?
    const gun = foot && P.getActiveWeaponDef().isGun, aiming = gun && H.input.isMouseDown(2);
    const cam = H.getCamera?.();
    if (cam) cam.getWorldDirection(_d);
    const aimedAt = (a) => {
      if (!aiming || !cam || a.dead || a.pos.distanceTo(P.mesh.position) > 11) return false;
      _a.set(a.pos.x, a.pos.y + 1.25, a.pos.z).sub(cam.position);
      const along = _a.dot(_d);
      return along > 0 && _a.addScaledVector(_d, -along).length() < 1.05;
    };

    this.targets.length = 0;
    for (const S of this.stores.values()) {
      this.updateSign(S);
      const near = this.inside(S, P.mesh.position, 3.5);
      // hold-up starts when a gun stays on someone for a moment
      if (S.mode === "calm" && near && S.cast.some(aimedAt)) {
        S.aimT += dt;
        if (S.aimT > 0.3) {
          if (!this.owned(S)) this.startHoldup(S);
          else if (!S.cashier.bubble) this.say(S.cashier, "Maalik, ye aapki hi dukaan hai!");
        }
      } else S.aimT = 0;
      if (S.mode === "holdup") this.updateHoldup(S, dt, aimedAt(S.cashier));
      else if (S.mode === "calm") {
        if (this.isOpen(S) && !S.m.noCustomers) {
          S.next -= dt;
          const busy = S.cast.filter((a) => a.role === "customer").length, mine = !!this.owned(S);
          if (S.next <= 0 && busy < (mine ? 3 : 2) - (S.m.site ? 1 : 0)) { S.next = mine ? rr(3.5, 7) : rr(9, 17); this.spawnCustomer(S); }
          else if (S.next <= 0) S.next = 2;
        }
        if (near && !this.deal) {
          if (gun && !this.owned(S) && !this.prompt) this.prompt = "Right mouse se nishana lagao - HOLD UP";
        }
      }
      for (let i = S.cast.length - 1; i >= 0; i--) {
        const a = S.cast[i];
        this.updateActor(S, a, dt, pos);
        if (a.gone) { this.remove(a); S.cast.splice(i, 1); } else if (!a.dead) this.targets.push(a);
      }
      if (S.alarm) S.alarm.visible = Math.floor(this.t * 5) % 2 === 0;
      if (S.mode === "holdup" && near && foot && (S.bundles.length || (S.left > 0 && (S.cashier.dead || S.plan !== "comply" || S.cashier.gun)))) {
        const c = this.world(S, S.f.counter[0], S.f.counter[1], 0, _b);
        const armed = S.cast.some((a) => !a.dead && a.mode === "fight" && a.role === "cashier");
        if (!armed && c.distanceTo(P.mesh.position) < 3.2) { this.lootStore = S; this.prompt = S.bundles.length ? "[E] Cash uthao" : "[E] Till kholo"; }
      }
      // the loot bag and its count go once the player is out of there
      if (S.got && !near) this.dropBag(S);
    }

    for (let i = this.timers.length - 1; i >= 0; i--) {
      const w = this.timers[i];
      if ((w.t -= dt) <= 0) { this.timers.splice(i, 1); w.fn(); }
    }
    this.updateDeal(dt);
    if (this.grabT > 0 && this.grabAt) { this.grabT -= dt; reachTo(P.rig.rightArm, P.rig.rElbow, this.grabAt, ARM[0], ARM[1], 1, 0.85); }

    for (let i = this.flying.length - 1; i >= 0; i--) {
      const f = this.flying[i];
      f.k = Math.min(1, f.k + dt / f.dur);
      f.m.position.lerpVectors(f.f(), _d.copy(f.t()), f.k);
      f.m.position.y += Math.sin(f.k * Math.PI) * 0.12;
      if (f.k >= 1) { this.flying.splice(i, 1); f.done?.(f.m); }
    }
    for (let i = this.floats.length - 1; i >= 0; i--) {
      const f = this.floats[i];
      f.t += dt;
      f.s.position.y += dt * 0.55;
      f.s.material.opacity = clamp01(2 - f.t * 1.4);
      if (f.t > 1.5) { dropSprite(f.s); this.floats.splice(i, 1); }
    }
  }

  updateHoldup(S, dt, covered) {
    const c = S.cashier, H = this.hooks;
    if (S.policeT > 0) { S.policeT -= dt; if (S.policeT <= 0) H.crime?.(H.getPos(), 40, "kill"); }
    // long gone: the room is put back together when the player next comes by
    if (!this.inside(S, H.getPos(), 14)) return;
    if (c.dead) { if (S.left > 0 || S.bundles.length) return; return; }
    S.planT -= dt;
    S.lowT = covered ? 0 : S.lowT + dt;
    if (c.mode === "fight" || c.mode === "draw") return;
    if (S.plan === "comply") {
      if (S.planT > 0) return;
      // without a gun on them they think again
      if (S.lowT > 3.5 && !S.second && S.left > 0) {
        S.second = true;
        if (Math.random() < 0.4) { this.cashierFights(S); return; }
        this.alarm(S);
      }
      if (S.left > 0 && !S.empty) { S.planT = 1.1; this.serveBundle(S); }
      else { c.reach = null; c.hands = 1; if (!S.told) { S.told = true; this.say(c, S.empty ? "Kuch nahi bacha!" : "Bas itna hi hai, jao!"); } }
    } else if (S.plan === "fighter") {
      if (S.planT > 0) { if (S.planT < 0.7) c.duck = 1; return; }
      this.cashierFights(S);
    } else if (S.plan === "alarm") {
      if (S.planT > 0) return;
      c.hands = 0; c.duck = 0.6;
      c.reach = this.world(S, S.f.counter[0] + 0.5, S.f.counter[1] - 0.4, 0.8, c.alarmAt || (c.alarmAt = new THREE.Vector3()));
      this.alarm(S);
      S.plan = "comply"; S.planT = 1.2; S.second = true;
    } else if (!S.told) { // broke down
      S.told = true; c.hands = 0; c.plead = 1; c.duck = 1; this.say(c, "Till khud le lo! Mujhe chhod do!", 3);
    }
  }

  cashierFights(S) {
    const c = S.cashier;
    if (c.dead) return;
    S.plan = "fighter";
    c.plead = 0; c.hands = 0; c.duck = 0; c.reach = null; c.role = "cashier";
    this.arm(c);
    c.mode = "fight"; c.cd = 0.7;
    this.say(c, pick(["Aa ja phir!", "Meri dukaan lootega?!", "Ruk, abhi batata hoon!"]));
  }

  updateActor(S, a, dt, pos) {
    if (a.dead) return;
    const far = Math.abs(a.pos.x - pos.x) + Math.abs(a.pos.z - pos.z) > 70;
    const P = this.hooks.player.mesh.position;
    if (a.bubble) { a.bubbleT -= dt; if (a.bubbleT <= 0) { dropSprite(a.bubble); a.bubble = null; } }
    let moving = false;
    if (a.wait > 0) a.wait -= dt;
    else if (a.path.length) {
      const w = a.path[0];
      const dx = w.p.x - a.pos.x, dz = w.p.z - a.pos.z, d = Math.hypot(dx, dz);
      if (d > 0.12) {
        const step = Math.min(d, a.speed * dt);
        a.pos.x += (dx / d) * step; a.pos.z += (dz / d) * step;
        a.heading = Math.atan2(-dx, -dz);
        moving = true;
        a.pos.y = this.inside(S, _a.set(a.pos.x, S.f.y, a.pos.z), 0.3) ? S.f.y : getTerrainHeight(a.pos.x, a.pos.z);
      } else if (w.gone) a.gone = true;
      else if (w.browse !== undefined) {
        a.heading = this.headingTo(a.pos, w.look);
        w.browse -= dt;
        a.reach = w.browse < 1.2 && w.browse > 0.4 ? this.world(S, this.local(S, a.pos).x, this.local(S, a.pos).z - 0.5, 1.1, a.at || (a.at = new THREE.Vector3())) : null;
        if (w.browse <= 0) a.path.shift();
      } else if (w.pay) {
        if (a.payT === undefined) this.pay(S, a);
        else { a.payT += dt; if (a.payT > 4) { a.reach = null; a.path.shift(); } }
      } else a.path.shift();
    }
    // a gun drawn and used
    if (a.mode === "draw") {
      a.drawT -= dt;
      if (a.drawT <= 0) { this.arm(a); a.gun.visible = true; a.mode = "fight"; this.say(a, a.role === "guard" ? "Bandook neeche!" : "Bas bahut hua!", 2); }
    }
    a.aim = a.mode === "fight";
    if (a.aim) {
      a.hands = 0; a.duck = 0;
      a.heading = this.headingTo(a.pos, P);
      a.cd -= dt;
      // only a clear line: both in the room, or the player in front of the door
      const q = this.local(S, P), clear = this.inside(S, P) || (q.z > 0 && Math.abs(q.x) < 2.6 && q.z < S.f.hd + 14);
      const d = a.pos.distanceTo(P);
      if (a.cd <= 0 && clear && d < 16) {
        a.cd = rr(0.9, 1.6);
        a.flashT = 0.07; if (a.flash) a.flash.visible = true;
        this.hooks.burst?.(a.pos.x - Math.sin(a.heading) * 0.7, a.pos.y + 1.35, a.pos.z - Math.cos(a.heading) * 0.7, 3);
        this.hooks.shot?.(a.pos);
        if (Math.random() < 0.5 * (1 - Math.min(0.6, d / 22))) this.hooks.damagePlayer?.(Math.round(rr(5, 10)));
      }
    }
    if (a.flashT > 0) { a.flashT -= dt; if (a.flashT <= 0 && a.flash) a.flash.visible = false; }
    if (far) return;
    let turn = a.heading - a.group.rotation.y;
    turn = Math.atan2(Math.sin(turn), Math.cos(turn));
    a.group.rotation.y += turn * (1 - Math.exp(-10 * dt));
    a.anim.setBase(moving ? (a.speed > 2 ? "run" : "walk") : "idle", 1);
    a.anim.update(dt);
    this.pose(a, dt);
  }

  // the arms, over whatever the animation is doing
  pose(a, dt) {
    const r = a.rig, g = a.group;
    a.duckW = (a.duckW || 0) + (a.duck - (a.duckW || 0)) * (1 - Math.exp(-8 * dt));
    a.handsW = (a.handsW || 0) + (a.hands - (a.handsW || 0)) * (1 - Math.exp(-9 * dt));
    g.position.y += (a.sink || 0); // undo last frame before applying this one
    a.sink = a.duckW * 0.45;
    g.position.y -= a.sink;
    g.updateWorldMatrix(true, false);
    const at = (x, y, z) => g.localToWorld(_b.set(x, y, z));
    if (a.aim) {
      reachTo(r.rightArm, r.rElbow, at(0.12, 1.42, -0.55), ARM[0], ARM[1], 1, 1);
      reachTo(r.leftArm, r.lElbow, at(0.02, 1.38, -0.5), ARM[0], ARM[1], 1, 0.9);
    } else if (a.handsW > 0.02) {
      reachTo(r.rightArm, r.rElbow, at(0.36, 1.93, -0.08), ARM[0], ARM[1], 1, a.handsW);
      reachTo(r.leftArm, r.lElbow, at(-0.36, 1.93, -0.08), ARM[0], ARM[1], 1, a.handsW);
    }
    a.pleadW = (a.pleadW || 0) + ((a.plead && !a.aim ? 1 : 0) - (a.pleadW || 0)) * (1 - Math.exp(-9 * dt));
    if (a.pleadW > 0.02) { // palms together
      reachTo(r.rightArm, r.rElbow, at(0.025, 1.3, -0.36), ARM[0], ARM[1], 1, a.pleadW);
      reachTo(r.leftArm, r.lElbow, at(-0.025, 1.3, -0.36), ARM[0], ARM[1], 1, a.pleadW);
    }
    a.reachW += ((a.reach ? 1 : 0) - a.reachW) * (1 - Math.exp(-10 * dt));
    if (a.reach) (a.lastReach || (a.lastReach = new THREE.Vector3())).copy(a.reach);
    if (a.reachW > 0.03 && a.lastReach) reachTo(r.rightArm, r.rElbow, a.lastReach, ARM[0], ARM[1], 1, a.reachW);
  }
}
