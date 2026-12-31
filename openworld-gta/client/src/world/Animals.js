// =====================================================================================
//  Animals - street dogs, cows and bulls that live around the player.
//  They wander, sniff, graze, sit and sleep; get out of the way of cars (or not); fight each
//  other; growl, chase and bite; bulls lower their horns and charge. A dog that is petted and
//  fed becomes a friend: it follows, waits when told to, and goes for whoever attacks Bhasma.
//  A small herd is kept near the player and re-used further along, always out of sight.
// =====================================================================================
import * as THREE from "three";
import { AnimalModel, RIG, applyPose, newPose, prepareAnimals, setCoat } from "./AnimalModels";
import { AnimalRagdoll, riseFrom } from "./AnimalRagdoll";
import { getDistrict, getTerrainHeight, isInWater } from "./Terrain";

const R = Math.random, rr = (a, b) => a + R() * (b - a), pick = (a) => a[(R() * a.length) | 0], { sin, cos, hypot, atan2, min, max, abs, exp, PI, sign } = Math;
const wrap = (a) => atan2(sin(a), cos(a)), clamp = (v, a, b) => (v < a ? a : v > b ? b : v), ease = (r, dt) => 1 - exp(-r * dt);
const DOGS = 7, COWS = 3, BULLS = 2, FAR = 88, FRIENDS = 3, SAVE = "gangster_dogs";
const NAMES = ["Moti", "Sheru", "Kalu", "Tommy", "Bruno", "Raja", "Chiku", "Tiger", "Badal", "Jaggu"];
// how many of each a part of the map keeps [dogs, cows, bulls]
const HERD = { meerut: [7, 3, 2], slums: [7, 2, 1], town: [5, 3, 1], alptown: [4, 2, 1], grove: [5, 2, 1], park: [5, 1, 0], downtown: [5, 1, 1], civic: [4, 0, 0], mall: [4, 1, 0], monument: [4, 1, 0], industrial: [5, 0, 1], cyberpunk: [4, 0, 0], jungle: [2, 2, 1], forest: [2, 2, 1], desert: [3, 1, 1], coast: [4, 1, 0], mountains: [1, 1, 0], airport: [0, 0, 0], ocean: [0, 0, 0] };
const COAT = {
  dog: [
    { a: 0xa98a66, b: 0xe8dfd0, patch: 0.3, size: 7, pale: 0.75 }, { a: 0xb99c78, b: 0x6b5140, patch: 0.22, size: 9, pale: 0.6 },
    { a: 0x26201d, b: 0x86684a, patch: 0.24, size: 6, pale: 0.35 }, { a: 0xe6ddd0, b: 0x8c6a4c, patch: 0.47, size: 6, pale: 0.4 },
    { a: 0xece6dc, b: 0x26211f, patch: 0.45, size: 6.5, pale: 0.3 }, { a: 0x7a5f49, b: 0x3a2c22, patch: 0.5, size: 15, pale: 0.45 }, { a: 0x8f7760, b: 0xd9cdb9, patch: 0.38, size: 5, pale: 0.6 },
  ],
  cow: [
    { a: 0xe2dbd0, b: 0xb7aca0, patch: 0.4, size: 1.6, pale: 0.3 }, { a: 0x86654d, b: 0xeae2d6, patch: 0.34, size: 2.4, pale: 0.35 },
    { a: 0xeae4da, b: 0x2a2422, patch: 0.45, size: 2.2, pale: 0.2 }, { a: 0xb09478, b: 0x85684f, patch: 0.4, size: 1.8, pale: 0.4 },
  ],
  bull: [{ a: 0xcfc8be, b: 0x6c655f, patch: 0.5, size: 1.3, pale: 0.1 }, { a: 0x2c2523, b: 0x15110f, patch: 0.5, size: 1.6, pale: 0 }, { a: 0x5f493c, b: 0x2c211b, patch: 0.48, size: 1.4, pale: 0.05 }],
};
const GAIT = {
  dog: [[1.7, 1.25, 0.45, 0.64, 0.05, [0, 0.5, 0.75, 0.25]], [4.6, 1.7, 0.28, 0.46, 0.08, [0, 0.5, 0.5, 0]], [99, 2.6, 0.11, 0.28, 0.12, [0, 0.1, 0.5, 0.6]]],
  big: [[1.9, 0.55, 0.3, 0.66, 0.08, [0, 0.5, 0.75, 0.25]], [3.8, 1, 0.16, 0.5, 0.13, [0, 0.5, 0.5, 0]], [99, 1.5, 0.1, 0.3, 0.22, [0, 0.12, 0.5, 0.62]]],
};

class Animal {
  constructor(sys, sp) {
    this.sys = sys; this.sp = sp; this.dog = sp === "dog"; this.q = RIG[sp]; this.kind = "animal";
    this.model = new AnimalModel(sp, COAT[sp][0]); this.group = this.model.group; this.group.rotation.order = "YXZ"; this.group.visible = false;
    sys.scene.add(this.group); this.pos = this.group.position; this.P = newPose(); this.T = newPose(); this.phase = R(); this.ph = [0, 0.5, 0.25, 0.75]; this.active = false; this.dead = false;
    this.S = 0; this.lift = 0; this.friend = false; this.uid = sys.uid++;
  }
  /** calm animals do not make the player put a guard up */
  get calm() { return !(this.state === "attack" && this.foe?.kind === "player") && this.state !== "charge" && this.state !== "warn"; }
  get mesh() { return this.group; }

  born(x, y, z, look) {
    Object.assign(this, { active: true, dead: false, state: "idle", act: "stand", t: rr(0, 4), actT: 0, v: 0, want: 0, yaw: rr(-PI, PI), vx: 0, vz: 0, kx: 0, kz: 0, foe: null, cool: rr(3, 9), bite: 0, bark: 0, trust: 0, near: 0, stuck: 0, gone: 0, stay: false, aboard: false, over: 0, met: false, hitT: 0, barkT: 0, happy: 0, flinch: 0, order: 0, rag: null, rise: null, name: "", downT: 0, slope: 0 });
    this.look = look || { coat: (R() * COAT[this.sp].length) | 0, seed: rr(0, 60), size: this.dog ? rr(0.88, 1.12) : rr(0.93, 1.06), ear: this.dog ? pick([0, 0, 0.9, 1.7]) : 0, dirt: rr(0.1, 0.6), tail: R() < 0.65 };
    const L = this.look, C = COAT[this.sp][L.coat % COAT[this.sp].length]; setCoat(this.model.mat, { ...C, seed: L.seed, dirt: L.dirt });
    this.size = L.size; this.group.scale.setScalar(L.size); this.radius = this.q.r * L.size; this.height = this.q.height * L.size;
    this.maxHp = this.hp = this.dog ? 60 : this.sp === "cow" ? 190 : 300;
    this.model.lean.rotation.z = 0; this.model.lean.position.set(0, 0, 0);
    this.temper = this.dog ? pick(["kind", "kind", "wary", "wary", "mean"]) : this.sp === "bull" ? pick(["mean", "wary"]) : "kind";
    this.pos.set(x, y, z); this.group.visible = true; this.home = { x, z };
  }

  say(k, gap = 0) { const n = performance.now(); if (n < (this.quiet || 0)) return; this.quiet = n + gap; this.sys.e.audio?.animal(k, this.pos, this.size); }

  /** bullets, fists, explosions and cars all come through here */
  onHit(dmg, dir, zone, melee) { if (this.dead) { const l = hypot(dir.x, dir.z) || 1, k = min(5, 1.6 + dmg * 0.045) * (this.dog ? 1 : 0.35); this.rag?.kick((dir.x / l) * k, k * 0.45, (dir.z / l) * k); return {}; } this.hurt(dmg * (zone === "head" ? 1.3 : 1), dir, { kind: "player" }); return {}; }

  hurt(dmg, dir, by) {
    if (this.dead || !this.active || this.downT > 0) return;
    const S = this.sys; this.hp -= dmg; this.say(this.dog ? "yelp" : "moo", 260); this.flinch = 0.25;
    const l = hypot(dir?.x || 0, dir?.z || 0) || 1, k = min(5, dmg * 0.12) / (this.dog ? 1 : 5); this.kx += ((dir?.x || 0) / l) * k; this.kz += ((dir?.z || 0) / l) * k;
    if (this.hp <= 0) {
      if (this.friend) { this.downT = 18; this.hp = 1; this.foe = null; this.drop(this.kx, 1.2, this.kz); S.e.showToast(`${this.name.toUpperCase()} GHAYAL HAI - THODI DER ME UTHEGA`); return; }
      this.dead = true; this.state = "dead"; this.foe = null; this.gone = 45; this.drop(this.kx * (this.dog ? 0.8 : 1.5), this.dog ? 1 : 0.5, this.kz * (this.dog ? 0.8 : 1.5)); return;
    }
    if (this.friend) {
      if (by?.kind === "player" && (this.trust -= dmg * 0.02) < 0) { S.unfriend(this); this.go("flee", rr(5, 8)); this.fear = by; } else if (by && by.kind !== "player") this.foe = by;
      return;
    }
    const brave = this.dog ? (this.state === "attack" && by?.ref === this.foe?.ref && this.hp > this.maxHp * 0.35) || this.temper === "mean" || (this.temper === "wary" && this.hp > this.maxHp * 0.6) : this.sp === "bull";
    if (by && brave && this.hp > this.maxHp * 0.3) { this.foe = by; this.go(this.dog ? "attack" : "charge", 14); if (this.dog && by.kind === "player") S.rally(this, by); }
    else { this.fear = by || null; this.go("flee", rr(4, 8)); }
  }
  /** thrown off its feet */
  toss(x, z, up) { if (this.downT <= 0 && !this.dead) this.downT = 2.6; this.drop(x, up, z); }
  /** every joint goes loose */
  drop(x, y, z) { if (this.rag) this.rag.kick(x, y, z); else if (this.sys.list.filter((a) => a.rag && !a.rag.asleep).length < 6 || this.dead) { this.rag = new AnimalRagdoll(this, x, y, z); this.rise = null; } this.kx = this.kz = 0; this.v = 0; this.hitT = this.barkT = 0; }
  tumble(dt) {
    const r = this.rag; r.step(dt, this.sys.e.chunkManager); if (!r.asleep || !r.posed) { r.pose(); r.posed = r.asleep; } this.vx = this.vz = 0;
    if (r.t > 0.25 && !r.thud && r.P[0].p.y < r.P[0].g + 0.03) { r.thud = true; this.sys.e.audio?.impact(this.dog ? 0.5 : 1.1, this.pos); }
    if (!this.dead && this.downT <= 0) { this.rise = { from: r.keep(), t: 0 }; this.rag = null; this.home = null; for (const f of this._f || []) f.y = f.z = f.m = 0; } // it picks itself up from where it lies
  }
  go(state, t = 5) { this.state = state; this.t = t; this.k = 0; this.actT = 0; this.goal = null; }

  // --------------------------------------------------------------------------------- moving
  steer(tx, tz, speed, dt, turn = 5) {
    const dx = tx - this.pos.x, dz = tz - this.pos.z, d = hypot(dx, dz), da = wrap(atan2(-dx, -dz) - this.yaw);
    this.yaw += clamp(da * ease(turn * 1.6, dt), -turn * dt, turn * dt); this.turn = clamp(da, -1, 1);
    this.want = abs(da) > 1.4 && speed > 1.5 ? min(speed, 1.6) : speed; return d;
  }
  face(x, z, dt, turn = 5) { const da = wrap(atan2(-(x - this.pos.x), -(z - this.pos.z)) - this.yaw); this.yaw += clamp(da * ease(turn * 1.6, dt), -turn * dt, turn * dt); this.turn = clamp(da, -0.9, 0.9); return abs(da); }

  walk(dt) {
    const cm = this.sys.e.chunkManager, p = this.pos, acc = this.dog ? 5 : 2.2;
    this.v += (this.want - this.v) * ease(this.want > this.v ? acc : acc * 1.7, dt); if (abs(this.v) < 0.03 && !this.want) this.v = 0;
    this.kx *= exp(-5 * dt); this.kz *= exp(-5 * dt);
    this.vx = -sin(this.yaw) * this.v + this.kx; this.vz = -cos(this.yaw) * this.v + this.kz;
    const still = abs(this.vx) + abs(this.vz) < 0.02; let nx = p.x + this.vx * dt, nz = p.z + this.vz * dt;
    if (!still) {
      const c = cm.resolveCollision(nx, nz, this.radius * 0.9, p.y);
      if (c?.hit) { this.stuck += dt; nx = c.x; nz = c.z; } else this.stuck = max(0, this.stuck - dt * 0.5);
      const g = window.__SURFACE_HEIGHT__(nx, nz, p.y + 0.3);
      if ((abs(g - p.y) > 0.75 || isInWater(nx, nz))) { this.stuck += dt * 3; nx = p.x; nz = p.z; }
    }
    p.x = nx; p.z = nz;
    if (!still || (this.gt = (this.gt || 0) - dt) < 0) {
      this.gt = 0.5; const g = window.__SURFACE_HEIGHT__(nx, nz, p.y + 0.3);
      {
        p.y += (g - p.y) * ease(14, dt); const L = this.q.long * this.size, s = sin(this.yaw) * L, c = cos(this.yaw) * L;
        const a = window.__SURFACE_HEIGHT__(nx - s, nz - c, p.y + 0.3), b = window.__SURFACE_HEIGHT__(nx + s, nz + c, p.y + 0.3); this.tilt = abs(a - g) < 0.7 && abs(b - g) < 0.7 ? atan2(a - b, 2 * L) : 0;
      }
    }
  }

  // --------------------------------------------------------------------------------- body
  /** what it does without thinking: watches him, flicks its ears, pants, chews, swats flies */
  habits(T, still, act, now, dist) {
    const p = this.sys.player, dog = this.dog;
    if (still && p && dist < (dog ? 9 : 6) && /^(stand|sit|lie)$/.test(act)) {
      const da = wrap(atan2(-(p.x - this.pos.x), -(p.z - this.pos.z)) - this.yaw);
      if (abs(da) < 2.1) { T.turn = clamp(da, -0.85, 0.85); T.head += dog ? 0.12 : 0.05; T.ear += dog ? 0.25 : 0; }
    } else if (still && /^(stand|sit|lie)$/.test(act)) T.turn = sin(now * 0.43) * sin(now * 0.17) * 0.8; // looking about
    const flick = max(0, sin(now * 1.9) * sin(now * 0.77)) ** 14; T.ear -= flick * 0.6; T.earOut += flick * (dog ? 0.25 : 0.55);
    if (dog) { if ((act === "stand" || act === "sit") && sin(now * 0.23) > 0.35) { T.jaw = max(T.jaw, 0.2 + sin(now * 19) * 0.06); T.y += sin(now * 19) * 0.0025; } }
    else if (still && act !== "sniff" && act !== "paw") { if (sin(now * 0.21) > -0.2) T.jaw = max(T.jaw, 0.05 + max(0, sin(now * 5.5)) * 0.09); const sw = max(0, sin(now * 0.6)) ** 6; T.wag += sin(now * 7) * 0.75 * sw; T.curl += 0.12 * sw; }
  }
  draw(dt, dist) {
    const T = this.T, P = this.P, dog = this.dog, k = dog ? 1 : 2.35, v = this.v / this.size, a = this.actT, now = this.sys.time + this.uid * 7.3;
    Object.assign(T, { y: 0, pitch: 0, roll: 0, chest: 0, neck: 0, head: 0, turn: clamp(this.turn || 0, -0.8, 0.8), jaw: 0, ear: 0, tail: dog ? (this.look.tail ? -0.95 : 0.55) : 1.32, curl: dog ? (this.look.tail ? -0.8 : -0.12) : 0.07, wag: sin(now * (dog ? 2 : 1.3)) * (dog ? 0.12 : 0.22), sway: 0, tilt: 0, toe: 0 });
    T.earOut = dog ? this.look.ear : 0.25 + 0.2 * max(0, sin(now * 0.9)) ** 6; for (const f of T.f) f.y = f.z = f.m = 0;
    let rate = 9; const act = this.act, still = abs(v) < 0.08;
    T.neck = dog ? sin(now * 0.7) * 0.05 : -0.18 + sin(now * 0.5) * 0.05; T.y = sin(now * (dog ? 3.4 : 1.6)) * 0.003 * k; // breathing
    if (this.happy > 0) { T.wag = sin(now * 17) * 0.75; T.sway = sin(now * 17) * 0.05; T.ear = 0.3; T.tail = -0.7; }

    // legs: the foot stands still on the ground while the body passes over it, then swings forward
    const G = (dog ? GAIT.dog : GAIT.big).find((g) => abs(v) < g[0]), f = G[1] + G[2] * abs(v), duty = G[3];
    if (!still) this.phase += f * dt * sign(v);
    this.S += ((still ? 0 : min((abs(v) * duty) / f, dog ? 0.56 : 1.3)) - this.S) * ease(12, dt); this.lift += ((still ? 0 : G[4]) - this.lift) * ease(10, dt);
    for (let i = 0; i < 4; i++) this.ph[i] += (G[5][i] - this.ph[i]) * ease(7, dt);
    const run = G[0] === 99 && !still, w = this.phase * PI * 2;
    if (run) { T.pitch = sin(w - 0.6) * 0.12; T.chest = -0.05 + sin(w + 0.9) * 0.2; T.y += sin(w + 0.4) * 0.035 * k; T.neck -= dog ? 0.45 : 0.3; T.head = dog ? 0.12 : 0; T.tail = dog ? 0.05 : 0.5; T.curl = 0; T.ear = -0.5; rate = 16; }
    else if (!still) { T.y += sin(w * 2) * 0.008 * k; T.neck += sin(w * 2 + 1) * 0.05 - 0.08; T.sway += sin(w) * 0.035; T.roll = sin(w) * 0.025; }

    if (still) switch (act) {
      case "sit": T.y = -0.27; T.pitch = 0.78; T.chest = -0.08; T.tail = 1.15; T.curl = 0.12; T.f[0].z = T.f[1].z = -0.1; T.f[2].z = T.f[3].z = 0.09; T.neck = 0.08; rate = 5; break;
      case "lie": rate = 4; if (dog) { T.y = -0.325; T.pitch = 0.3; T.neck = 0.05; T.tail = 1.3; T.curl = 0.1; T.f[0].z = T.f[1].z = -0.13; T.f[0].m = T.f[1].m = -1.2; T.f[2].z = T.f[3].z = -0.09; T.f[2].m = T.f[3].m = -1.35; } else { T.y = -0.76; T.f[0].z = T.f[1].z = -0.42; T.f[0].m = T.f[1].m = -1.2; T.f[2].z = T.f[3].z = 0.16; T.f[2].m = T.f[3].m = 1.5; T.head = sin(now * 5) * 0.02; T.jaw = 0.06 + sin(now * 5) * 0.06; T.neck = -0.05; T.tail = 0.9; } if (this.sleepy) { T.neck = dog ? -1.15 : -0.75; T.head = dog ? -0.1 : 0.3; if (dog) T.pitch = 0.22; T.y += sin(now * 1.5) * 0.004 * k; T.jaw = 0; T.ear = -0.3; } break;
      case "sniff": T.pitch = dog ? -0.14 : -0.03; T.y = dog ? -0.02 : 0; T.neck = dog ? -1.3 : -1.42; T.head = dog ? -0.62 + sin(now * 6) * 0.05 : -0.5 + sin(now * 3) * 0.04; T.jaw = dog ? 0 : 0.08 + sin(now * 6) * 0.08; T.turn = sin(now * 0.8) * 0.5; if (dog) T.f[2].z = -0.07; rate = 4; break;
      case "scratch": T.y = -0.27; T.pitch = 0.72; T.roll = 0.16; T.tail = 1.1; T.f[0].z = -0.1; T.f[1].z = -0.42 + sin(now * 32) * 0.035; T.f[1].y = 0.27; T.f[2].z = T.f[3].z = 0.09; T.turn = 0.6; T.tilt = 0.5; rate = 12; break;
      case "growl": T.neck = dog ? -0.5 : -0.9; T.head = dog ? 0.1 : -0.5; T.jaw = 0.13; T.ear = -0.7; T.tail = dog ? -0.35 : 1; T.curl = 0; T.y = -0.02 * k; T.f[3].z = -0.05 * k; break;
      case "paw": T.neck = -0.95; T.head = -0.75; T.ear = -0.6; { const u = (now * 1.7) % 1; T.f[3].z = u < 0.45 ? -0.35 + u * 1.5 : 0.32 - (u - 0.45) * 1.2; T.f[3].y = u < 0.45 ? 0 : sin((u - 0.45) * 5.7) * 0.22; T.f[3].m = u < 0.45 ? 0 : 0.9; } T.tail = 0.7; T.wag = sin(now * 9) * 0.5; rate = 20; break;
      case "bow": T.pitch = -0.42; T.y = 0.02; T.chest = -0.1; T.f[2].z = T.f[3].z = -0.17; T.neck = 0.25; T.head = 0.2; T.jaw = 0.35; T.wag = sin(now * 18) * 0.8; T.tail = -1; break;
      case "pet": T.y = -0.27; T.pitch = 0.78; T.chest = -0.08; T.tail = 1.2; T.curl = -0.1; T.wag = sin(now * 17) * 0.7; T.f[0].z = T.f[1].z = -0.1; T.f[2].z = T.f[3].z = 0.09; T.neck = 0.3; T.head = 0.35; T.tilt = sin(now * 1.7) * 0.3; T.jaw = 0.28; T.ear = -0.55; break;
      case "eat": T.pitch = -0.14; T.neck = -1.35; T.head = -0.6; T.jaw = 0.2 + sin(now * 14) * 0.18; T.wag = sin(now * 15) * 0.6; break;
    }
    if (!this.dead && this.act !== "lie" || !this.sleepy) this.habits(T, still, act, now, dist);
    if (this.barkT > 0) { this.barkT -= dt; const u = max(0, sin((0.42 - this.barkT) * 15)); T.jaw = 0.65 * u; T.head += 0.28 * u; T.neck += 0.12 * u; T.pitch += 0.04 * u; rate = 24; }
    if (this.hitT > 0) { // a bite, or horns going in and up
      this.hitT -= dt; const u = 1 - max(0, this.hitT) / 0.55, s = sin(PI * min(1, u * 1.15)); rate = 26;
      if (dog) { T.neck = -0.55 * s; T.head = 0.35 * s; T.jaw = u < 0.5 ? 0.85 * min(1, u * 5) : 0.1; T.pitch += 0.16 * s; T.ear = -0.8; T.f[2].z -= 0.1 * s; T.f[2].y = 0.12 * s; if (u > 0.5) T.turn = sin(now * 34) * 0.7; } else { T.neck = u < 0.42 ? -1.0 : 0.35; T.head = u < 0.42 ? -0.75 : 0.25; T.pitch += u < 0.42 ? -0.05 : 0.07; }
    } else if (!dog && (this.state === "charge" || this.state === "lock") && act !== "paw") { T.neck = -0.95; T.head = -0.72; T.ear = -0.7; }
    if (this.flinch > 0) { this.flinch -= dt; T.y -= 0.05 * k; T.tail = 0.9; T.ear = -0.8; T.turn = 0.7; rate = 22; }

    const e = ease(rate, dt); for (const n in T) if (n !== "f") P[n] = (P[n] || 0) + (T[n] - (P[n] || 0)) * e;
    const S = this.S, F = this._f ||= [0, 0, 0, 0].map(() => ({ y: 0, z: 0, m: 0 }));
    for (let i = 0; i < 4; i++) {
      const g = F[i], t = T.f[i]; g.y += (t.y - g.y) * e; g.z += (t.z - g.z) * e; g.m += (t.m - g.m) * e;
      let u = (this.phase + this.ph[i]) % 1; if (u < 0) u += 1; const o = P.f[i];
      if (u < duty) { o.z = -S / 2 + (S * u) / duty; o.y = 0; o.m = 0; } else { const x = (u - duty) / (1 - duty), s = x * x * (3 - 2 * x); o.z = S / 2 - S * s; o.y = this.lift * sin(PI * x); o.m = (sin(PI * min(1, x * 1.2)) * 1.05 * this.lift) / G[4]; }
      o.y += g.y; o.z += g.z; o.m += g.m;
    }
    if (this.rise || dist < 45 || (this.sys.frame + this.uid) % 3 === 0) applyPose(this.model.B, this.sp, P);
    if (this.rise) { const r = this.rise, len = dog ? 0.65 : 1.15; r.t += dt; if (r.t >= len) this.rise = null; else riseFrom(this.model.B, r.from, r.t / len); }
    this.group.rotation.set(this.rise ? 0 : this.tilt || 0, this.yaw, 0); this.model.far(dist > 18);
  }
}

export class Animals {
  constructor(engine) {
    this.e = engine; this.scene = engine.scene; this.list = []; this.uid = 0; this.time = 0; this.frame = 0; this.next = 0; this.feud = 9; this.targets = []; this.ready = false; this.near = null; this.enabled = true;
    prepareAnimals().then(async () => {
      if (this.gone) return; const a = this.make("dog"); a.born(0, -400, 0); // the shader is compiled before the first one is seen
      try { await engine.renderer.compileAsync(a.group, engine.camera, engine.scene); } catch { /* it compiles when drawn */ }
      a.active = false; a.group.visible = false; this.ready = !this.gone;
    });
    this.key = (ev) => { if (ev.code === "Comma" && !ev.repeat && !/INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "")) this.whistle(); };
    window.addEventListener("keydown", this.key);
    if (import.meta.env?.DEV) window.__ANIMALS__ = this;
  }
  get friends() { return this.list.filter((a) => a.friend); }

  // --------------------------------------------------------------------------------- who is about
  make(sp) { let a = this.list.find((q) => q.sp === sp && !q.active && !q.friend); if (!a) { a = new Animal(this, sp); this.list.push(a); } return a; }
  surface(x, z) { return window.__SURFACE_HEIGHT__(x, z, getTerrainHeight(x, z) + 0.8); }
  onRoad(x, z, y, pad = 0) { const n = this.e.nav; if (!n) return false; if (!n.adj) n._build(); const j = n.nearest(x, z, 22, y); if (j < 0) return false; const s = n.st[j]; return hypot(s.x - x, s.z - z) < (s.hw || 4) + pad; }
  /** a free piece of ground, or null */
  spot(x, z, r, road = false) {
    if (isInWater(x, z)) return null; const y = this.surface(x, z); if (abs(y - getTerrainHeight(x, z)) > 1.6) return null;
    if (this.e.chunkManager.resolveCollision(x, z, r, y).hit || (!road && this.onRoad(x, z, y))) return null; return { x, y, z };
  }
  seen(x, y, z) { const c = this.e.camera, d = this._d ||= new THREE.Vector3(); c.getWorldDirection(d); const dx = x - c.position.x, dz = z - c.position.z, l = hypot(dx, dz); return l < 14 || (l < 75 && (dx * d.x + dz * d.z) / l > 0.45); }

  populate(p) {
    const cs = this.e.chunkManager.chunkSize, h = HERD[getDistrict(Math.floor(p.x / cs), Math.floor(p.z / cs))] || [4, 1, 1], less = (this.e.governor?.level || 0) >= 3 ? 0.6 : 1;
    const n = { dog: 0, cow: 0, bull: 0 }; for (const a of this.list) if (a.active && !a.friend) n[a.sp]++;
    const sp = n.dog < min(DOGS, h[0]) * less ? "dog" : n.cow < min(COWS, h[1]) * less ? "cow" : n.bull < min(BULLS, h[2]) ? "bull" : null; if (!sp) return;
    for (let i = 0; i < 5; i++) {
      const w = rr(0, PI * 2), r = rr(20, 62), x = p.x + cos(w) * r, z = p.z + sin(w) * r, s = this.spot(x, z, RIG[sp].r + 0.15); if (!s || this.seen(s.x, s.y, s.z)) continue;
      this.make(sp).born(s.x, s.y, s.z);
      if (sp === "dog" && R() < 0.5) { const q = this.spot(x + rr(-3, 3), z + rr(-3, 3), 0.45); if (q && n.dog + 1 < h[0]) this.make("dog").born(q.x, q.y, q.z); } // dogs like company
      return;
    }
  }
  /** put one somewhere on purpose (cheat codes, tests) */
  spawn(sp, x, z, extra = {}) { const a = this.make(sp); a.born(x, this.surface(x, z), z); return Object.assign(a, extra); }

  // --------------------------------------------------------------------------------- others
  /** drivers brake for them */
  road(out) { for (const a of this.list) if (a.active && a.group.visible && !a.dead) out.push(a.pos); }
  shootable(out) { for (const a of this.list) if (a.active && !a.friend && a.downT <= 0 && a.group.visible) { a.height = a.q.height * a.size * (a.dead ? 0.4 : 1); out.push(a); } }
  scare(pos, r) { const p = pos || this.player; if (!p) return; for (const a of this.list) if (a.active && !a.dead && !a.friend && !/attack|charge|pet|lock|warn/.test(a.state) && !(a.trust > 0 && hypot(a.pos.x - p.x, a.pos.z - p.z) > 9) && hypot(a.pos.x - p.x, a.pos.z - p.z) < r) { a.fear = { kind: "spot", x: p.x, z: p.z }; a.go("flee", rr(3, 7)); if (a.dog) a.say("yelp", 1500); } }
  blast(pos, r) { for (const a of this.list) { if (!a.active) continue; const dx = a.pos.x - pos.x, dz = a.pos.z - pos.z, d = hypot(dx, dz) || 1; if (d < r) { const f = 1 - d / r; a.hurt(260 * f + 20, { x: dx, z: dz }, null); a.toss((dx / d) * 9 * f, (dz / d) * 9 * f, (a.dog ? 6 : 3) * f + 1); } } }
  rally(a, foe) { for (const b of this.list) if (b !== a && b.active && !b.dead && b.dog && !b.friend && b.temper !== "kind" && b.state !== "attack" && hypot(b.pos.x - a.pos.x, b.pos.z - a.pos.z) < 14) { b.foe = foe; b.go("attack", 12); } }

  at(f) {
    if (!f) return null; const e = this.e, r = f.ref;
    if (f.kind === "player") return e.isWasted || e.mode !== "foot" ? null : e.player.mesh.position;
    if (f.kind === "animal") return r.active && !r.dead && r.downT <= 0 && r.state !== "flee" ? r.pos : null;
    if (f.kind === "npc") return r.hp > 0 && r.mesh.visible && !/downed|respawning|dying|finisher_locked|knockdown/.test(r.state) ? r.mesh.position : null;
    if (f.kind === "cop") return r.active && r.hp > 0 && r.officer.visible && !/dead|dying|in_car|knockdown|downed|finisher_locked/.test(r.officerState) ? r.officer.position : null;
    if (f.kind === "extra") return !r.dead && r.active !== false ? r.pos : null;
    return null;
  }
  strike(a, f, dmg, power) {
    const e = this.e, p = this.at(f); if (!p) return; const dx = p.x - a.pos.x, dz = p.z - a.pos.z, l = hypot(dx, dz) || 1, dir = this._s = new THREE.Vector3(dx / l, 0.1, dz / l), by = a.foeSelf;
    if (f.kind === "player") {
      if (a.dog) { e.damagePlayer(dmg); e.camShake = max(e.camShake, 0.14); if (!e.player.blocking) e.weapons.spawnBlood(p.x, p.y + 0.55, p.z, dir, 4); }
      else if (!e.player.isRolling()) { if (e.player.blocking) dmg *= 0.6; e.startPlayerRagdoll(dir.x * power, dir.z * power, 4.6, dmg); e.camShake = max(e.camShake, 0.45); }
    } else if (f.kind === "npc") e.npcs.damageNPC(f.ref, dmg, dir, power, e.pickups, "torso", null, 0.24, true, { sourceType: "melee" });
    else if (f.kind === "cop") e.police.damageOfficer(f.ref, dmg, dir, power, e.pickups, "torso", null, 0.24, { sourceType: "melee" });
    else if (f.kind === "extra") f.ref.onHit(dmg, dir, "torso", true, { kb: power, heavy: !a.dog });
    else { f.ref.hurt(dmg, dir, by); if (!a.dog && f.ref.dog) f.ref.toss(dir.x * 6, dir.z * 6, 5.5); }
    if (f.kind !== "player" && (f.kind !== "animal" || R() < 0.3)) e.weapons.spawnBlood(p.x, p.y + (f.kind === "animal" ? f.ref.height * 0.55 : 0.8), p.z, dir, f.kind === "animal" ? 1 : 3);
    e.audio?.flesh(p);
  }

  // --------------------------------------------------------------------------------- friendship
  tryMeet(dt) {
    const e = this.e, p = this.player, typing = /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || ""), down = e.input.isPressed("KeyE") && !typing; this.near = null;
    const free = e.mode === "foot" && !e.carjackSeq && !e.finisherSeq && !e.isWasted && !e.currentInterior && !e.player.inCover && !e.player.flyMode && !e.missions?.cut && e.player.isGrounded !== false;
    if (free && !/\[E\]/.test(e.currentPrompt || "")) {
      let best = null, bd = 2.1; for (const a of this.list) if (a.active && a.dog && !a.dead && a.downT <= 0 && a.group.visible && a.state !== "flee" && !(a.state === "attack" && a.foe?.kind !== "player")) { const d = hypot(a.pos.x - p.x, a.pos.z - p.z) + (a.friend && !a.stay ? 0.6 : 0); if (d < (a.state === "warn" || a.state === "attack" ? bd + 1.6 : bd) && abs(a.pos.y - p.y) < 1.3) { best = a; bd = min(bd, d); } }
      const drop = e.input.isPressed("Backslash") && !typing;
      if (drop && !this.wasDrop && best?.friend) { this.release(best); best = null; }
      this.wasDrop = drop;
      if (best && best.state !== "pet") {
        this.near = best; const feed = !best.friend && best.temper !== "kind";
        e.currentPrompt = best.friend ? `[E] Pet ${best.name} · [,] ${best.stay ? "Come" : "Stay"} · [\\] Chhod do` : feed ? `[E] Give a biscuit · $5${best.temper === "mean" ? " (angry dog)" : ""}` : "[E] Pet the dog";
        if (down && !this.was) { if (feed) e.biz.spend(5, () => this.befriend(best, true)); else this.befriend(best, false); }
      }
    }
    this.was = down;
  }
  befriend(a, food) {
    const e = this.e, p = this.player; a.foe = null; a.go("pet", food ? 2.6 : 3); a.food = food; a.happy = 6; a.say(food ? "sniff" : "pant");
    e.player.heading = atan2(-(a.pos.x - p.x), -(a.pos.z - p.z)); e.player.mesh.rotation.y = e.player.heading; e.player.anim.playAction("pet_animal");
    if (a.friend) { a.hp = min(a.maxHp, a.hp + 60); a.trust = 3; return; }
    a.trust += 1; const need = a.temper === "mean" ? 3 : 2; a.cool = 40;
    if (a.trust < need) { e.showToast(food ? "KUTTA THODA SHAANT HUA..." : "KUTTE KO ACHHA LAGA! EK BAAR AUR"); return; }
    if (this.friends.length >= FRIENDS) { e.showToast(`${FRIENDS} KUTTE PEHLE SE SAATH HAIN`); a.temper = "kind"; return; }
    const used = this.friends.map((f) => f.name); a.name = pick(NAMES.filter((n) => !used.includes(n))); this.adopt(a);
    e.showToast(`${a.name.toUpperCase()} AB TUMHARA DOST HAI!  [,] = RUKO / AAO / HAMLA`); this.save();
  }
  adopt(a) { a.friend = true; a.trust = 3; a.maxHp = 160; a.hp = 160; a.stay = false; a.temper = "kind"; }
  unfriend(a) { a.friend = false; a.temper = "wary"; a.trust = 0; a.maxHp = 60; a.hp = min(a.hp, 60); this.e.showToast(`${a.name.toUpperCase()} TUMSE NAARAZ HO KAR BHAAG GAYA`); a.name = ""; this.save(); }
  /** he lets it go: no hard feelings, it is a street dog again and can be won back */
  release(a) {
    const name = a.name, p = this.player, w = atan2(-(a.pos.x - p.x), -(a.pos.z - p.z)), s = this.spot(a.pos.x - sin(w) * 9, a.pos.z - cos(w) * 9, a.radius);
    Object.assign(a, { friend: false, temper: "kind", trust: 0, name: "", maxHp: 60, stay: false, sleepy: false, foe: null, cool: 45, happy: 0 }); a.hp = min(a.hp, 60); a.home = { x: a.pos.x, z: a.pos.z };
    a.go("walk", 9); a.act = "stand"; a.pace = 1.3; a.goal = s; a.say("yelp", 600);
    this.e.showToast(`${name.toUpperCase()} KO TUMNE CHHOD DIYA`); this.save();
  }
  save() { try { localStorage.setItem(SAVE, JSON.stringify(this.friends.map((a) => ({ name: a.name, look: a.look })))); } catch { /* storage full or blocked */ } }
  load() { try { for (const s of (JSON.parse(localStorage.getItem(SAVE) || "[]") || []).slice(0, FRIENDS)) if (s?.look && typeof s.name === "string") { const p = this.beside(); const a = this.make("dog"); a.born(p.x, p.y, p.z, { coat: s.look.coat | 0, seed: +s.look.seed || 0, size: clamp(+s.look.size || 1, 0.8, 1.2), ear: +s.look.ear || 0, dirt: +s.look.dirt || 0.2, tail: !!s.look.tail }); a.name = s.name.slice(0, 12); this.adopt(a); } } catch { /* nothing saved */ } }
  beside() { const p = this.player, y = this.e.camYaw; for (const [r, w] of [[3, 0], [3, 0.8], [3, -0.8], [2, 1.5], [2, -1.5]]) { const x = p.x + sin(y + w) * r, z = p.z + cos(y + w) * r; if (!this.e.chunkManager.resolveCollision(x, z, 0.35, p.y).hit) return { x, y: window.__SURFACE_HEIGHT__(x, z, p.y + 0.4), z }; } return { x: p.x, y: p.y, z: p.z }; }

  /** [,] = go for whoever is in front of him; nobody there: stay / come */
  whistle() {
    const F = this.friends.filter((a) => a.active && a.downT <= 0), e = this.e; if (!F.length || !this.player || e.isWasted) return; e.audio?.animal("whistle");
    const p = this.player, fx = -sin(e.camYaw), fz = -cos(e.camYaw); let best = null, bs = 0.9;
    const see = (kind, ref, q) => { const dx = q.x - p.x, dz = q.z - p.z, d = hypot(dx, dz); if (d < 1 || d > 24 || abs(q.y - p.y) > 3) return; const s = (dx * fx + dz * fz) / d - d * 0.002; if (s > bs) { bs = s; best = { kind, ref }; } };
    for (const n of e.npcs.npcs) if (!n.friend && !n.inCar && this.at({ kind: "npc", ref: n })) see("npc", n, n.mesh.position);
    for (const u of e.police.units) if (this.at({ kind: "cop", ref: u })) see("cop", u, u.officer.position);
    for (const a of this.list) if (!a.friend && a.active && this.at({ kind: "animal", ref: a })) see("animal", a, a.pos);
    if (best) { for (const a of F) { a.foe = best; a.stay = false; a.order = 14; a.say("bark"); } e.showToast("PAKDO USE!"); return; }
    const stay = !F.every((a) => a.stay); for (const a of F) { a.stay = stay; a.foe = null; } e.showToast(stay ? "RUKO!" : "AAO!");
  }
  /** whoever is after the player */
  threat(a) {
    const e = this.e, p = this.player; let best = null, bd = 17; const see = (kind, ref, q) => { const d = hypot(q.x - p.x, q.z - p.z); if (d < bd && abs(q.y - p.y) < 2.5) { bd = d; best = { kind, ref }; } };
    for (const b of this.list) if (b.active && !b.friend && b.foe?.kind === "player" && (b.state === "attack" || (b.state === "charge" && a.hp > 60)) && !b.dead) see("animal", b, b.pos);
    for (const n of e.npcs.npcs) if (n.state === "aggro" && !n.friend && !n.inCar && this.at({ kind: "npc", ref: n })) see("npc", n, n.mesh.position);
    if (e.police.wantedLevel > 0) for (const u of e.police.units) if (u.officerState === "combat" && this.at({ kind: "cop", ref: u })) see("cop", u, u.officer.position);
    return best;
  }

  // --------------------------------------------------------------------------------- each frame
  update(dt, playerPos) {
    if (!this.ready || !(dt > 0)) return; dt = min(dt, 0.05); this.time += dt; this.frame++; this.player = playerPos; const e = this.e;
    if (!this.loaded) { this.loaded = true; this.load(); }
    const hide = !!e.missions?.cut || e.studioOpen || e.editor?.active; this.speed = this.last ? hypot(playerPos.x - this.last.x, playerPos.z - this.last.z) / dt : 0; (this.last ||= new THREE.Vector3()).copy(playerPos); if (this.speed > 95) this.speed = 0;
    if ((this.next -= dt) <= 0 && this.enabled && !hide) { this.next = 0.45; this.populate(playerPos); }
    this.feuds(dt); this.cars(dt);
    for (const a of this.list) {
      if (!a.active) continue; const d = hypot(a.pos.x - playerPos.x, a.pos.z - playerPos.z);
      if (a.friend) { if (this.ride(a, d)) continue; }
      else if (d > FAR || (a.dead && (a.gone -= dt) < 0 && !this.seen(a.pos.x, a.pos.y, a.pos.z)) || (a.stuck > 6 && !this.seen(a.pos.x, a.pos.y, a.pos.z))) { a.active = false; a.group.visible = false; continue; }
      a.group.visible = !hide; if (hide) continue;
      a.want = 0; a.turn = 0; a.happy = max(0, (a.happy || 0) - dt); a.cool -= dt; a.bite -= dt; a.foeSelf ||= { kind: "animal", ref: a };
      if (a.downT > 0) { if ((a.downT -= dt) <= 0) { if (a.friend) { a.hp = a.maxHp * 0.6; a.happy = 2; } else { a.fear = null; a.go("flee", 5); } } } else if (!a.dead) { a.friend ? this.buddy(a, d, dt) : this.think(a, d, dt); this.apart(a, dt); }
      if (a.rag) { a.tumble(dt); a.model.far(d > 18); continue; }
      if (a.rise) a.want = 0; a.walk(dt); this.shove(a); a.draw(dt, d);
    }
    this.tryMeet(dt);
  }

  /** a friend rides along when the car is too fast for it. true = it is on board */
  ride(a, d) {
    const e = this.e, fast = e.mode === "car" && this.speed > 9;
    if (!a.aboard && !a.stay && (fast || e.mode === "car") && d > 20) { a.aboard = true; a.group.visible = false; }
    if (!a.aboard && d > 60 && !a.stay && e.mode === "foot") { const p = this.beside(); a.pos.set(p.x, p.y, p.z); a.foe = null; }
    if (a.aboard) { if (e.mode === "foot" && !e.carjackSeq) { a.aboard = false; const p = this.beside(); a.pos.set(p.x, p.y, p.z); a.yaw = e.player.heading; a.v = 0; a.happy = 3; a.foe = null; } else return true; }
    return false;
  }

  buddy(a, d, dt) {
    const p = this.player; a.hp = min(a.maxHp, a.hp + 2 * dt); a.order = max(0, (a.order || 0) - dt); a.act = "stand";
    if (a.state === "pet") { this.cuddle(a, dt); if ((a.t -= dt) <= 0) { a.go("idle"); a.happy = 4; } return; }
    if ((a.look2 = (a.look2 || 0) - dt) <= 0) { a.look2 = 0.4; if (!this.at(a.foe) || (!a.order && d > 24)) a.foe = null; if (!a.foe && !a.stay && this.e.mode === "foot") { a.foe = this.threat(a); if (a.foe) a.say("bark", 900); } }
    if (a.foe) { this.brawl(a, dt); return; }
    a.state = "idle";
    if (a.stay) { a.act = "sit"; a.face(p.x, p.z, dt, 2); a.home = null; return; }
    // a place of its own at his heel
    const i = this.friends.indexOf(a), h = this.e.mode === "foot" ? this.e.player.heading : this.e.car.heading, s = i % 2 ? -1 : 1, back = this.e.mode === "foot" ? 1 + i * 0.5 : 3.6, side = this.e.mode === "foot" ? 1.3 : 2.4;
    const tx = p.x + sin(h) * back + cos(h) * side * s, tz = p.z + cos(h) * back - sin(h) * side * s, g = hypot(tx - a.pos.x, tz - a.pos.z);
    const moving = this.speed > 0.6, fx = -sin(h), fz = -cos(h), along = (tx - a.pos.x) * fx + (tz - a.pos.z) * fz, lead = g < 3 && moving ? 2 : 0;
    a.go2 = moving ? g > 0.3 : g > (a.go2 ? 0.7 : 2.2);
    if (a.go2 && (g > 1.2 || moving)) { a.rest = 0; a.steer(tx + fx * lead, tz + fz * lead, clamp(g < 3 && moving ? this.speed + along * 1.2 : max(this.speed * 1.25, g * 1.5), 0.9, 12.5), dt, 7); if (a.stuck > 1.2 && d > 9) { const q = this.beside(); a.pos.set(q.x, q.y, q.z); a.stuck = 0; } }
    else { a.rest = (a.rest || 0) + dt; if (a.rest < 1.2) a.face(p.x, p.z, dt, 3); a.act = a.happy > 0 && a.rest < 2.5 ? "bow" : a.rest > 14 ? "lie" : a.rest > 2 ? "sit" : "stand"; a.sleepy = a.rest > 30; if (R() < dt * 0.05) a.happy = 2; }
  }

  think(a, d, dt) {
    const e = this.e, p = this.player, quiet = !!e.missions?.run || e.isWasted, onFoot = e.mode === "foot", level = abs(p.y - a.pos.y) < 2; a.t -= dt;
    if (a.stuck > 1.1) { a.stuck = 0; a.goal = null; a.yaw += rr(1.5, 3); if (a.state === "walk") a.go("idle", rr(1, 4)); }
    switch (a.state) {
      case "idle":
        if (a.act === "stand" && a.dog && R() < dt * 0.02) this.woof(a);
        if (!a.dog && R() < dt * 0.02) a.say("moo", 9000);
        if (a.t <= 0) {
          if (R() < 0.45) { a.go("walk", rr(6, 16)); a.act = "stand"; } else { a.t = rr(4, 12); const night = (e.dayNight?.nightFactor || 0) > 0.5; a.act = a.dog ? pick(["sit", "sniff", "stand", "lie", "scratch"]) : pick(["sniff", "sniff", "stand", "lie"]); if (a.act === "lie") { a.t = rr(14, 40); a.sleepy = night || R() < 0.4; } if (a.act === "scratch") a.t = rr(2, 4); }
        }
        if (onFoot && d < 5 && a.dog && a.temper === "kind" && a.act !== "lie") { a.face(p.x, p.z, dt, 2.5); a.happy = max(a.happy, 0.4); if (a.act === "sniff") a.act = "stand"; }
        break;
      case "walk": {
        if (!a.goal || a.t <= 0) {
          if (a.goal && R() < 0.6) { a.go("idle", rr(2, 6)); a.act = a.dog ? "sniff" : "sniff"; break; }
          for (let i = 0; i < 4 && !a.goal; i++) { const w = a.yaw + rr(-1.6, 1.6), r = rr(5, 16), s = this.spot(a.pos.x - sin(w) * r, a.pos.z - cos(w) * r, a.radius, !a.dog && R() < 0.35); if (s && abs(s.y - a.pos.y) < 2.5) a.goal = s; }
          if (!a.goal) { a.yaw += rr(1, 3); a.go("idle", rr(1, 3)); break; } a.pace = a.dog ? pick([1.1, 1.4, 2.8]) : rr(0.8, 1.15); a.t = rr(8, 18);
        }
        if (a.steer(a.goal.x, a.goal.z, a.pace, dt, a.dog ? 3.5 : 1.5) < 0.9) { a.goal = null; a.go("idle", rr(2, 7)); a.act = a.dog ? pick(["sniff", "stand", "sit"]) : "sniff"; } break;
      }
      case "flee": {
        const f = a.fear?.kind === "spot" ? a.fear : this.fearAt(a.fear) || p, w = atan2(-(a.pos.x - f.x), -(a.pos.z - f.z)) + sin(this.time * 1.3 + a.uid) * 0.5;
        a.steer(a.pos.x - sin(w) * 6, a.pos.z - cos(w) * 6, a.dog ? 8.5 : 5.5, dt, a.dog ? 6 : 2.4); if (a.t <= 0) { a.go("idle", rr(3, 8)); a.act = "stand"; a.cool = max(a.cool, 10); } return;
      }
      case "pet": this.cuddle(a, dt); if (a.t <= 0) { a.go("idle", 6); a.act = "sit"; } return;
      case "warn": // teeth first: walk away now and nothing happens
        a.act = a.dog ? "growl" : "paw"; a.face(p.x, p.z, dt, 5);
        if (a.dog) { a.say("growl", 1300); if (R() < dt * 1.1) this.woof(a); } else a.say("snort", 900);
        if (!onFoot || quiet || d > (a.dog ? 11 : 19)) { a.go("idle", 3); a.act = "stand"; a.cool = 6; } else if (a.t <= 0) { a.foe = { kind: "player" }; a.go(a.dog ? "attack" : "charge", a.dog ? 13 : 16); if (a.dog) this.rally(a, a.foe); } return;
      case "attack": this.brawl(a, dt); return;
      case "charge": this.charge(a, dt); return;
      case "lock": this.lock(a, dt); return;
      case "chase": { // the old game: run after a motorbike, barking
        const c = e.car, h = c.heading, tx = p.x + sin(h) * 2.2 + cos(h) * 1.6, tz = p.z + cos(h) * 2.2 - sin(h) * 1.6; a.steer(tx, tz, 11, dt, 6); if (R() < dt * 2.6) this.woof(a); if (a.t <= 0 || onFoot || d > 24) { a.go("idle", 4); a.act = "stand"; a.cool = 25; } return;
      }
    }
    if (quiet || a.cool > 0 || !level) return;
    if (onFoot && a.trust < 1) {
      const run = this.speed > 5, near = a.dog ? (a.temper === "mean" ? 7.5 : a.temper === "wary" && run ? 3.2 : 0) : a.temper === "mean" && a.sp === "bull" ? (run ? 7.5 : 5) : 0;
      a.near = d < near ? a.near + dt : 0; const many = this.list.filter((b) => b.active && b.foe?.kind === "player" && b.state === "attack").length;
      if (a.near > (a.dog ? 0.25 : 0.9) && many < 3) { a.near = 0; a.go("warn", a.dog ? rr(1.6, 2.4) : 1.9); }
    } else if (a.dog && !onFoot && d < 13 && this.speed > 4 && this.speed < 24 && !e.car.isAirVehicle()) { a.cool = 20; if (R() < (e.car.isBike() ? 0.75 : 0.3)) a.go("chase", rr(4, 7)); }
  }
  fearAt(f) { return !f ? null : f.kind === "player" ? this.player : f.kind === "animal" ? f.ref.pos : f.kind === "npc" ? f.ref.mesh.position : null; }
  /** up to his hand, then sit and enjoy it */
  cuddle(a, dt) { const p = this.player, d = hypot(p.x - a.pos.x, p.z - a.pos.z); a.act = a.food ? "eat" : "pet"; a.face(p.x, p.z, dt, 6); a.want = a.t > 0.6 && d > 0.98 ? 1.5 : d < 0.78 ? -0.9 : 0; }
  woof(a) { a.barkT = 0.42; a.say("bark", 350); }

  /** dogs: in, snap, out, round again */
  brawl(a, dt) {
    const q = this.at(a.foe); if (!q || (!a.friend && (a.t <= 0 || hypot(q.x - a.pos.x, q.z - a.pos.z) > 26))) { a.foe = null; if (!a.friend) { a.go("idle", 4); a.act = "stand"; a.cool = 14; this.woof(a); } return; }
    const dx = q.x - a.pos.x, dz = q.z - a.pos.z, d = hypot(dx, dz), big = a.foe.kind === "animal" && !a.foe.ref.dog, reach = big ? 1.75 : 1.2; a.act = "growl";
    if (abs(q.y - a.pos.y) > 1.5) { a.face(q.x, q.z, dt); if (d > 2.5) a.steer(q.x, q.z, 4, dt); if (R() < dt * 2) this.woof(a); return; } // up on something: bark at it
    if (a.hitT > 0) { a.face(q.x, q.z, dt, 9); if (d > 0.75) a.want = 4.5; if (!a.landed && a.hitT < 0.3) { a.landed = true; if (d < reach + 0.35) this.strike(a, a.foe, a.foe.kind === "player" ? 7 : a.foe.kind === "animal" ? (big ? 5 : rr(9, 15)) : 17, 5); } return; }
    if (d > reach + 0.9) { a.steer(q.x, q.z, d > 5 ? 9.5 : 6, dt, 8); if (R() < dt * 0.9) this.woof(a); return; }
    if (a.bite <= 0) { if (d > reach) { a.steer(q.x, q.z, 5, dt, 9); return; } a.hitT = 0.55; a.landed = false; a.bite = rr(1.0, 1.9); a.say("snarl", 300); a.side = R() < 0.5 ? -1 : 1; return; }
    const w = atan2(a.pos.x - q.x, a.pos.z - q.z) + 0.7 * (a.side || 1), r = reach + 0.55; a.steer(q.x + sin(w) * r, q.z + cos(w) * r, 2.6, dt, 8); if (R() < dt) a.say("growl", 1200);
  }

  /** bulls (and a cow that has had enough): line up, run, horns; missing means running on past */
  charge(a, dt) {
    const q = this.at(a.foe), d = q ? hypot(q.x - a.pos.x, q.z - a.pos.z) : 0; if (!q || a.t <= 0 || d > 34) { a.foe = null; a.go("idle", 5); a.act = "stand"; a.cool = 16; return; }
    a.act = "stand"; a.k = max(0, (a.k || 0) - dt);
    if (a.hitT > 0) { a.want = a.v * 0.4; if (!a.landed && a.hitT < 0.34) { a.landed = true; if (d < a.radius + 1.7) this.strike(a, a.foe, a.sp === "bull" ? 26 : 14, a.sp === "bull" ? 8.5 : 5); } if (a.hitT <= dt) { a.k = 1.2; if (a.foe.kind === "player" && R() < 0.5) a.t = 0; } return; }
    if (a.k > 0 && !a.over) { a.act = "paw"; a.say("snort", 1200); a.face(q.x, q.z, dt, 2.2); return; }
    const off = a.face(q.x, q.z, 0), fast = a.v > 5;
    if (a.over) { a.want = 6; if ((a.over -= dt) <= 0) { a.over = 0; a.k = 1; } return; }
    if (d < a.radius + 1.25 && off < 0.9) { a.hitT = 0.55; a.landed = false; a.say("snort"); return; }
    if (fast && off > 1.1 && d < 5) { a.over = 0.8; return; } // side-stepped
    a.steer(q.x, q.z, off > 0.8 ? 1.5 : a.sp === "bull" ? 10 : 6, dt, fast ? 1.5 : 2.6);
  }

  /** two bulls, forehead to forehead */
  lock(a, dt) {
    const b = a.foe?.ref; if (!b || b.dead || b.state !== "lock" || !b.active) { a.foe = null; a.go("idle", 4); a.act = "stand"; return; }
    const dx = b.pos.x - a.pos.x, dz = b.pos.z - a.pos.z, d = hypot(dx, dz), gap = 1.2 * (a.size + b.size); a.act = "stand"; const off = a.face(b.pos.x, b.pos.z, dt, 1.8);
    if (d > gap + 0.25) { a.want = d > gap + 3 ? 4.5 : 1.6; if (off > 0.7) a.want = 0.6; return; }
    if (!a.met) { a.met = true; if (a.uid < b.uid) { this.e.audio?.impact(1.2, a.pos); a.tug = rr(6, 11); a.win = R() < 0.5; } }
    if (a.uid > b.uid) return; // the lower number does the pushing for both
    a.tug -= dt; const push = (sin(this.time * 1.7) * 0.5 + sin(this.time * 4.3) * 0.25 + (a.tug < 2 ? (a.win ? 0.9 : -0.9) : 0)) * 0.9, ux = dx / (d || 1), uz = dz / (d || 1), fix = (d - gap) * 2;
    a.want = push + fix; b.want = -push + fix; a.v = a.want; b.v = b.want; if (R() < dt * 1.4) a.say("snort", 700);
    if (R() < dt * 0.8) { this.e.audio?.impact(0.7, a.pos); this.e.vehicleFX?.emitTyreSmoke?.(a.pos.x + ux, a.pos.y, a.pos.z + uz, false); }
    if (a.tug <= 0) { const W = a.win ? a : b, L = a.win ? b : a; for (const c of [a, b]) { c.met = false; c.foe = null; c.cool = 40; } L.fear = { kind: "animal", ref: W }; L.go("flee", 6); L.say("moo"); W.go("idle", 6); W.act = "paw"; W.t = 2.5; W.say("moo"); }
  }

  /** now and then two of them have a quarrel */
  feuds(dt) {
    if ((this.feud -= dt) > 0) return; this.feud = rr(9, 20); const p = this.player, L = this.list.filter((a) => a.active && !a.dead && !a.friend && a.downT <= 0 && (a.state === "idle" || a.state === "walk") && hypot(a.pos.x - p.x, a.pos.z - p.z) < 48);
    for (const a of L.sort(() => R() - 0.5)) for (const b of L) {
      if (a === b || hypot(a.pos.x - b.pos.x, a.pos.z - b.pos.z) > (a.dog ? 14 : 20) || abs(a.pos.y - b.pos.y) > 1) continue; if (this.quarrel(a, b)) return;
    }
  }
  quarrel(a, b) {
    if (a.sp === "bull" && b.sp === "bull") { a.foe = { kind: "animal", ref: b }; b.foe = { kind: "animal", ref: a }; a.met = b.met = false; a.go("lock", 30); b.go("lock", 30); a.say("moo"); return true; }
    if (!a.dog) return false; a.foe = { kind: "animal", ref: b }; a.go("attack", b.dog ? 16 : 9); this.woof(a);
    if (b.dog) { b.foe = { kind: "animal", ref: a }; b.go("attack", 16); } return true;
  }

  // keep bodies out of each other, and the player out of a cow
  apart(a, dt) { for (const b of this.list) { if (b === a || !b.active || b.dead || !b.group.visible) continue; if (a.state === "lock" && b.state === "lock") continue; const dx = a.pos.x - b.pos.x, dz = a.pos.z - b.pos.z, d = hypot(dx, dz), m = a.radius + b.radius + (a.dog && b.dog ? 0.05 : 0.35); if (d < m && d > 0.01) { const k = ((m - d) / d) * min(1, dt * 7) * (a.dog && !b.dog ? 1 : 0.5); a.pos.x += dx * k; a.pos.z += dz * k; } } }
  shove(a) {
    const e = this.e, p = this.player; if (a.dog || a.dead || e.mode !== "foot" || e.carjackSeq || e.finisherSeq || abs(p.y - a.pos.y) > 1.4) return;
    const sx = -sin(a.yaw), sz = -cos(a.yaw), dx = p.x - a.pos.x, dz = p.z - a.pos.z, L = a.q.long * a.size * 0.95, t = clamp(dx * sx + dz * sz, -L, L), ox = dx - sx * t, oz = dz - sz * t, d = hypot(ox, oz), m = 0.36 * a.size + 0.34; if (d >= m || d < 1e-3) return;
    const c = e.chunkManager.resolveCollision(p.x + (ox / d) * (m - d), p.z + (oz / d) * (m - d), 0.35, p.y); p.x = c.x; p.z = c.z;
  }

  /** cars: dogs jump aside, whoever is hit is hit */
  cars() {
    const e = this.e, M = e.strikes?.moving; if (!M?.length) return;
    for (const C of M) {
      if (C.v < 3) continue; const m = C.mesh.position; if (!C.hw) [C.hw, C.hl] = e.strikes.carHalf(C.mesh, C.kind === "player" && e.car.isBike());
      for (const a of this.list) {
        if (!a.active || !a.group.visible) continue; const dx = a.pos.x - m.x, dz = a.pos.z - m.z, ux = C.vx / C.v, uz = C.vz / C.v, on = dx * ux + dz * uz, off = dx * uz - dz * ux; if (on < -6 || on > 24 || abs(a.pos.y - m.y) > 2) continue;
        if (!a.dead && a.state !== "chase" && on > 0 && on < C.v * (a.dog ? 0.9 : 1.3) + 3 && abs(off) < C.hw + a.radius + 0.5 && a.downT <= 0) { const s = sign(off) || 1; a.kx += uz * s * (a.dog ? 0.75 : 0.09); a.kz -= ux * s * (a.dog ? 0.75 : 0.09); if (a.state === "idle" && a.act !== "stand") { a.act = "stand"; a.t = 2; } } // hop out of the way
        let hit = null; const L = a.dog ? [0] : [0, -0.8, 0.8]; for (const k of L) if ((hit = e.strikes.meets(C, a, { x: a.pos.x - sin(a.yaw) * k, y: a.pos.y, z: a.pos.z - cos(a.yaw) * k }, a.vx, a.vz))) break; if (!hit) continue;
        if (a.dead || a.rag) { a.drop(hit.dir.x * hit.speed * (a.dog ? 0.6 : 0.2), min(4, hit.speed * (a.dog ? 0.2 : 0.06)), hit.dir.z * hit.speed * (a.dog ? 0.6 : 0.2)); e.strikes.after(C, hit, a.pos); continue; } // run over again
        a.hurt((hit.speed - 1.5) * (a.dog ? 7 : 9), hit.dir, null); if (hit.speed > 5 || a.dog) a.toss(hit.dir.x * hit.speed * (a.dog ? 0.7 : 0.25), hit.dir.z * hit.speed * (a.dog ? 0.7 : 0.25), min(6, hit.speed * (a.dog ? 0.28 : 0.09)));
        e.strikes.after(C, hit, a.pos); e.weapons.spawnBlood(a.pos.x, a.pos.y + a.height * 0.5, a.pos.z, hit.dir, 6);
        if (!a.dog && C.kind === "player") { if (e.car.isBike()) e.crashPlayerBike(e.car.vx, e.car.vz, hit.speed); else { e.car.speed *= 0.5; e.car.damage(hit.speed * 0.9, (q) => e.triggerExplosion(q, false)); e.camShake = max(e.camShake, 0.4); } }
        else if (!a.dog && C.kind === "traffic") C.ref.currentSpeed = 0;
      }
    }
  }

  destroy() { this.gone = true; window.removeEventListener("keydown", this.key); for (const a of this.list) a.model.dispose(); this.list.length = 0; if (window.__ANIMALS__ === this) delete window.__ANIMALS__; }
}
