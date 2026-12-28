// =====================================================================================
//  StickUp - point a gun at anyone in the street, an office or a house and they react:
//  hands up, palms joined begging (some on their knees), running for it, or coming at the player.
//  Someone who has given up can be relieved of their money with [E].
// =====================================================================================
import * as THREE from "three";
import { reachTo, ARM } from "../animation/Reach";
import { textSprite, dropSprite } from "./StoreLife";
import { useBiz } from "../entities/store/useBiz";

const rr = (a, b) => a + Math.random() * (b - a);
const pick = (a) => a[Math.floor(Math.random() * a.length)];
const BUSY = new Set(["respawning", "dying", "finisher_locked", "knockdown", "downed", "getup", "stagger", "evade_roll"]);
const LINES = {
  hands: ["Goli mat chalana!", "Haath upar hain bhai!", "Theek hai, theek hai!", "Jo chahiye le lo!"],
  plead: ["Haath jodta hoon, chhod do!", "Ghar pe bachche hain!", "Maaf kar do bhai!", "Bhagwan ke liye mat maro!"],
  flee: ["Bachao!!", "Bhaago!", "Police! Police!"],
  fight: ["Tu mujhe dikhayega?!", "Aa ja phir!", "Galat aadmi chun liya!"],
};

const _a = new THREE.Vector3(), _b = new THREE.Vector3(), _d = new THREE.Vector3();

export class StickUp {
  constructor(hooks, biz) {
    this.hooks = hooks;
    this.biz = biz;
    this.held = new Map(); // person -> what they are doing about it
    this.done = new WeakMap(); // person -> when they last reacted (game time)
    this.robbed = new WeakMap();
    this.prompt = "";
    this.aimed = null;
    this.aimT = 0;
    this.t = 0;
    this.reported = -99;
    this.onKey = (e) => {
      if (e.code !== "KeyE" || e.repeat || document.activeElement?.tagName === "INPUT" || !this.lootable) return;
      e.preventDefault(); e.stopImmediatePropagation();
      this.loot(this.lootable);
    };
    window.addEventListener("keydown", this.onKey, true);
  }

  destroy() { window.removeEventListener("keydown", this.onKey, true); }

  // everyone who can be threatened (police and gangs at war are dealt with elsewhere)
  *people() {
    const H = this.hooks;
    for (const n of H.npcs?.npcs || []) if (n.mesh && n.mesh.visible && !BUSY.has(n.state) && n.state !== "aggro" && n.age !== "child") yield [n, true];
    for (const h of H.life?.humans || []) if (h.active && !h.dead && !h.hostile && h.mesh.visible) yield [h, false];
  }

  clearShot(from, to) {
    const cmgr = this.hooks.chunks, dx = to.x - from.x, dz = to.z - from.z, d = Math.hypot(dx, dz);
    for (let s = 0.7; s < d - 0.7; s += 0.6) if (cmgr?.resolveCollision(from.x + (dx / d) * s, from.z + (dz / d) * s, 0.05, from.y + 1.35).hit) return false;
    return true;
  }

  target() {
    const H = this.hooks, cam = H.getCamera?.(), P = H.player.mesh.position;
    if (!cam) return null;
    cam.getWorldDirection(_d);
    let best = null, bd = 1.05;
    for (const [p, npc] of this.people()) {
      const q = p.mesh.position;
      if (Math.abs(q.x - P.x) > 13 || Math.abs(q.z - P.z) > 13 || Math.abs(q.y - P.y) > 3) continue;
      _a.set(q.x, q.y + 1.2, q.z).sub(cam.position);
      const along = _a.dot(_d);
      if (along <= 0) continue;
      const off = _a.addScaledVector(_d, -along).length();
      if (off < bd) { bd = off; best = [p, npc]; }
    }
    return best && this.clearShot(P, best[0].mesh.position) ? best : null;
  }

  say(R, text, time = 2.4) {
    dropSprite(R.bubble);
    R.bubble = textSprite(text);
    R.bubble.position.set(0, 2.25, 0);
    R.p.mesh.add(R.bubble);
    R.bubbleT = time;
  }

  mood(p, npc, calm) {
    const tough = p.isArmed || p.isFighter || p.gang;
    if (tough && !calm) return Math.random() < 0.65 ? "fight" : Math.random() < 0.7 ? "hands" : "flee";
    const female = npc ? p.gender === "female" : p.look?.gender === "female";
    const w = p.age === "elder" ? [0.3, 0.7, 0, 0] : female ? [0.3, 0.4, 0.3, 0] : [0.37, 0.28, 0.2, 0.15];
    if (calm) w[3] = 0;
    let r = Math.random() * (w[0] + w[1] + w[2] + w[3]);
    return ["hands", "plead", "flee", "fight"].find((_, i) => (r -= w[i]) <= 0) || "hands";
  }

  react(p, npc, calm = false, mood = null) {
    if (this.held.has(p) || (this.done.get(p) ?? -99) > this.t - 6) return;
    this.done.set(p, this.t);
    const H = this.hooks, how = mood || this.mood(p, npc, calm);
    if (npc) H.npcs.releaseActivity?.(p);
    const R = { p, npc, how, t: 0, lost: 0, w: 0, y0: p.mesh.position.y, kneel: how === "plead" && Math.random() < 0.55, bubble: null, bubbleT: 0 };
    this.held.set(p, R);
    this.say(R, pick(LINES[how]));
    if (this.t - this.reported > 8) { this.reported = this.t; H.crime?.(H.getPos(), 22, "minor"); } // one report for one hold-up, however many see it
    if (how === "fight") this.fight(R);
    else if (how === "flee") this.flee(R);
    else if (npc) p.state = "held";
    else { p.held = true; p.anim.setBase("idle", 1); }
  }

  fight(R) {
    const p = R.p;
    R.over = 2.5; // only the words linger
    if (R.npc) {
      if (!p.gunMesh && p.gender !== "female" && Math.random() < 0.45) this.hooks.npcs.ensureGun(p, "pistol");
      if (p.gunMesh) { p.isArmed = true; p.gunMesh.visible = true; }
      p.isFighter = true;
      p.state = "aggro"; p.attackCooldown = 0.6; p.shootCooldown = 0.9;
    } else {
      p.held = false;
      p.fighter = true; p.hostile = true; p.hostileTimer = 30;
      if (p.gun && p.armed) p.gun.visible = true;
    }
  }

  flee(R) {
    const p = R.p;
    R.how = "flee";
    if (R.npc) { p.state = "flee"; R.over = 2.5; }
    else { p.held = true; R.over = 6; p.anim.setBase("run", 1.1); }
  }

  release(R) {
    dropSprite(R.bubble);
    if (!R.npc) R.p.held = false;
    else if (R.p.state === "held") R.p.state = "walk";
    if (R.kneel) R.p.mesh.position.y = R.y0;
    this.held.delete(R.p);
  }

  // a hold-up in a room frightens everyone else in it
  scare(inRoom) {
    for (const [p, npc] of this.people()) if (inRoom(p.mesh.position)) this.react(p, npc, true);
  }

  loot(R) {
    const H = this.hooks, P = H.player, p = R.p, life = this.biz.life;
    this.lootable = null;
    this.robbed.set(p, true);
    const cash = Math.round(rr(40, 320));
    const from = new THREE.Vector3(p.mesh.position.x, p.mesh.position.y + (R.kneel ? 0.75 : 1.15), p.mesh.position.z);
    life.fly("cash", from, () => P.rig.rHandSocket.getWorldPosition(_b), 0.45, (m) => {
      m.parent?.remove(m);
      const B = useBiz.getState();
      B.addCash(cash);
      if (Math.random() < 0.3) { B.addGoods("stolen", 1); H.toast?.("MOBILE / GHADI bhi mil gayi"); }
      B.persist();
      life.money(_a.set(P.mesh.position.x, P.mesh.position.y + 2.1, P.mesh.position.z), `+$${cash}`);
    });
    this.say(R, pick(["Bas yahi tha!", "Sab le lo!", "Ab jaane do!"]), 1.6);
    H.crime?.(H.getPos(), 35, "minor");
    life.later(1.1, () => { if (this.held.get(p) === R) { if (R.kneel) { p.mesh.position.y = R.y0; R.kneel = false; } this.flee(R); } });
  }

  pose(R, dt) {
    const p = R.p, g = p.mesh, r = p.rig, P = this.hooks.player.mesh.position;
    R.w += (1 - R.w) * (1 - Math.exp(-8 * dt));
    const want = Math.atan2(-(P.x - g.position.x), -(P.z - g.position.z));
    g.rotation.y += Math.atan2(Math.sin(want - g.rotation.y), Math.cos(want - g.rotation.y)) * Math.min(1, dt * 8);
    if (!R.npc) p.heading = g.rotation.y;
    if (R.kneel) {
      g.position.y = R.y0 - 0.4 * R.w;
      for (const leg of [r.leftLeg, r.rightLeg]) if (leg) leg.rotation.x = 0.12 * R.w;
      for (const knee of [r.lKnee, r.rKnee]) if (knee) knee.rotation.x = -1.62 * R.w;
    }
    g.updateWorldMatrix(true, false);
    const at = (x, y, z) => g.localToWorld(_b.set(x, y, z));
    const up = R.how === "hands", shake = Math.sin(R.t * 9) * 0.015;
    reachTo(r.rightArm, r.rElbow, up ? at(0.36, 1.93, -0.08) : at(0.025, 1.3 + shake, -0.36), ARM[0], ARM[1], 1, R.w);
    reachTo(r.leftArm, r.lElbow, up ? at(-0.36, 1.93, -0.08) : at(-0.025, 1.3 + shake, -0.36), ARM[0], ARM[1], 1, R.w);
  }

  update(dt) {
    this.t += dt;
    this.prompt = "";
    this.lootable = null;
    const H = this.hooks, P = H.player, foot = H.getMode() === "foot";
    const aiming = foot && P.getActiveWeaponDef().isGun && H.input.isMouseDown(2);
    const hit = aiming ? this.target() : null;
    if (hit && hit[0] === this.aimed) this.aimT += dt; else { this.aimed = hit ? hit[0] : null; this.aimT = 0; }
    if (hit && this.aimT > 0.25) this.react(hit[0], hit[1]);

    let nd = 2.8;
    for (const R of this.held.values()) {
      const p = R.p, q = p.mesh.position, d = Math.hypot(q.x - P.mesh.position.x, q.z - P.mesh.position.z);
      R.t += dt;
      if (R.bubble && (R.bubbleT -= dt) <= 0) { dropSprite(R.bubble); R.bubble = null; }
      // shot, knocked over, gone: it is out of our hands
      if (R.npc ? BUSY.has(p.state) : p.dead || !p.active) { this.release(R); continue; }
      if (R.over !== undefined) {
        if (!R.npc && R.how === "flee" && d > 0.1) {
          const cmgr = H.chunks, x = q.x + ((q.x - P.mesh.position.x) / d) * 4.6 * dt, z = q.z + ((q.z - P.mesh.position.z) / d) * 4.6 * dt;
          const c = cmgr?.resolveCollision(x, z, 0.4, q.y);
          q.x = c?.hit ? c.x : x; q.z = c?.hit ? c.z : z;
          p.mesh.rotation.y = p.heading = Math.atan2(-(q.x - P.mesh.position.x), -(q.z - P.mesh.position.z));
        }
        if ((R.over -= dt) <= 0) this.release(R);
        continue;
      }
      R.lost = hit && hit[0] === p ? 0 : R.lost + dt;
      // left alone for a while, or the player walks off: they run
      if ((R.lost > 5 && d > 3.5) || R.lost > 12 || d > 10) { if (R.kneel) { q.y = R.y0; R.kneel = false; } this.flee(R); continue; }
      if (R.npc && p.state !== "held") { this.release(R); continue; }
      this.pose(R, dt);
      if (foot && d < nd && !this.robbed.get(p)) { nd = d; this.lootable = R; }
    }
    if (this.lootable) this.prompt = "[E] Paise chheeno";
  }
}
