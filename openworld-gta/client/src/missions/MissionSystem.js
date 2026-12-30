// =====================================================================================
//  MissionSystem — plays a mission (see schema.js): steps one after another, their timed actions,
//  the rules, dialogue, cutscene cameras, failing, trying again from the last step, and the reward.
//  Nothing is drawn over the world: goals are on the maps and the route, text is at the screen's edge.
// =====================================================================================
import * as THREE from "three";
import { useBiz } from "../entities/store/useBiz";
import { makeItem } from "../world/StoreLife";
import { MissionActors } from "./MissionActors";
import { newOrder, uid } from "./schema";
import { playable, takeAssets, useMissions, useRun } from "./store";

const flat = (a, b) => Math.hypot(a.x - b.x, a.z - b.z), clock = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;
const NEXT = new Set(["Space", "Enter", "KeyE"]);
const IDLE = { active: null, title: "", text: "", count: "", time: null, line: null, choice: null, bars: false, hint: "", vars: "", fade: null, big: "" };

export class MissionSystem {
  constructor(engine) {
    this.e = engine;
    this.group = new THREE.Group(); engine.scene.add(this.group);
    this.actors = new MissionActors(this);
    this.run = null; this.cut = null; this.marks = []; this.prompt = ""; this.snap = null; this.sounds = new Map();
    this.cam = { p: new THREE.Vector3(), l: new THREE.Vector3(), fov: 45 };
    useMissions.getState().load();
    window.__MISSIONS__ = this;
    this.onKey = (ev) => {
      if (ev.repeat || /INPUT|TEXTAREA|SELECT/.test(document.activeElement?.tagName || "") || engine.studioOpen || engine.mapOpen || engine.editor?.active) return;
      const R = this.run, card = useRun.getState().card;
      if (R?.asking) { const i = Number(/^(?:Digit|Numpad)([1-4])$/.exec(ev.code)?.[1]) - 1; if (R.asking.opts[i]) { ev.stopImmediatePropagation(); this.answer(i); } return; }
      if (this.cut && NEXT.has(ev.code)) { ev.stopImmediatePropagation(); this.skip(); return; }
      if (card?.kind === "fail" && !engine.isWasted) { if (ev.code === "KeyR") { ev.stopImmediatePropagation(); this.retry(); return; } if (ev.code === "KeyX") { ev.stopImmediatePropagation(); this.quit(); return; } }
      if (ev.code === "KeyE") this.pressed = performance.now();
    };
    window.addEventListener("keydown", this.onKey, true);
  }
  destroy() { window.removeEventListener("keydown", this.onKey, true); this.stopVoice(); this.actors.clear(); if (window.__MISSIONS__ === this) delete window.__MISSIONS__; useRun.setState({ ...IDLE, card: null }); }

  ground(x, z, y) { const a = window.__SURFACE_HEIGHT__(x, z, y), b = this.e.chunkManager.getSupportY(x, z, y, 0.7, 0.15); return b > a ? b : a; }
  place(id) { return this.run?.m.places.find((p) => p.id === id); }
  pos() { return this.actors.playerPos(); }
  who(id) { return id === "player" ? { pos: this.pos(), player: true } : this.actors.get(id); }

  // ==================================================================== start and end
  /** opt.from: step to begin at (editor: "test from here"); opt.test: no reward, back to the editor afterwards */
  start(m, opt = {}) {
    const e = this.e;
    this.stop();
    takeAssets(m);
    m = structuredClone(m);
    const from = Math.max(0, Math.min(opt.from || 0, m.steps.length - 1));
    this.run = { m, i: -1, t: 0, st: 0, timers: [], held: new Set(), items: new Map(), fired: new Map(), dead: new Set(), test: !!opt.test, gone: new Set(), lines: [], count: 0, inside: 0, vars: new Map(m.vars.map((v) => [v.id, v.v])), past: new Set(), hops: 0 };
    this.keep = this.keep || { never: e.police.neverWanted };
    e.police.resetWanted(); e.police.neverWanted = !m.police || this.keep.never;
    if (m.hour >= 0) e.dayNight.setTime(m.hour / 24);
    if (m.weather) e.weather.setWeather(m.weather);
    if (m.gear) e.player.addWeapon(m.gear, 90);
    if (opt.test) this.putPlayer(this.spotBefore(m, from));
    for (const c of m.cars) if (!c.late) this.actors.addCar(c);
    for (const p of m.people) if (!p.late) this.actors.add(p);
    for (const it of m.items) if (!it.late) this.addItem(it);
    if (from) this.fastForward(from);
    useRun.setState({ ...IDLE, card: { kind: "start", title: m.title, text: m.desc, t: performance.now() }, active: m.id, title: m.title });
    this.cardT = 4;
    this.go(from);
  }
  /** Where the player would be standing when step i begins. */
  spotBefore(m, i) {
    const at = (list, id) => list.find((x) => x.id === id);
    for (let k = i - 1; k >= 0; k--) {
      const s = m.steps[k], p = at(m.places, s.at) || at(m.people, s.who) || at(m.items, s.items?.[0]) || at(m.cars, s.car) || (s.pts?.length && at(m.places, s.pts[s.pts.length - 1]));
      if (p) return { x: p.x + 1.6, y: p.y, z: p.z + 1.6 };
    }
    return m.start;
  }
  /** What the skipped steps would have changed. */
  fastForward(n) {
    const R = this.run, A = this.actors;
    for (let i = 0; i < n; i++) {
      const s = R.m.steps[i];
      for (const a of [...s.start, ...s.done]) if (["order", "spawn", "gone", "side", "put", "setvar", "world", "carfx"].includes(a.t) && a.op !== "boom" && a.op !== "flip") this.act(a);
      if (s.t === "collect") for (const id of s.items) this.take(id, true);
      if (s.t === "deliver") R.held.delete(s.item);
      R.past.add(s.id);
      if (s.t === "kill") for (const a of this.victims(s)) { R.dead.add(a.id); A.remove(a); }
    }
  }
  putPlayer(p, h = null) {
    const e = this.e, P = e.player;
    if (e.mode === "car") { e.mode = "foot"; e.car.speed = 0; e.car.setFirstPersonView(false); }
    e.carjackSeq = null;
    P.mesh.scale.setScalar(1); P.mesh.visible = true; P.mesh.position.set(p.x, this.ground(p.x, p.z, (p.y ?? 0) + 0.5), p.z); P.mesh.rotation.set(0, h ?? P.heading, 0);
    if (h !== null) { P.heading = h; e.camYaw = h; }
    P.vx = P.vy = P.vz = 0; P.inCover = false; P.isCrouching = false;
    if (e.isWasted) { e.isWasted = false; e.wastedTimer = 0; if (e.playerBody?.drive?.rig === P.rig) e.ragdolls.release(e.playerBody); e.playerBody = null; }
    e.playerHealth = Math.max(e.playerHealth, 100); e.syncCombatHUD();
  }
  tidy(stay) {
    const R = this.run;
    if (R) { R.lock = false; R.cam = null; }
    this.endCut(); this.stopVoice(); this.stopMusic(); this.e.input.script = null; this.e.input.blocked = false; this.bigT = 0;
    if (R) for (const o of R.items.values()) this.group.remove(o.mesh);
    this.actors.clear(stay);
    if (this.keep) { this.e.police.neverWanted = this.keep.never; this.keep = null; }
    if (this.mine) { this.e.nav.clear(); this.mine = false; }
    this.run = null; this.marks = []; this.prompt = "";
  }
  stop() { this.tidy(false); this.snap = null; useRun.setState({ ...IDLE, card: null }); }
  quit() { const back = this.wasTest; this.stop(); this.wasTest = false; if (back) window.__MISSION_EDITOR__?.reopen(); }

  win(why = "") {
    const R = this.run;
    if (!R) return;
    const m = R.m, pay = R.test ? 0 : m.reward || 0;
    if (!R.test) { useMissions.getState().markDone(m.id); if (pay) { useBiz.getState().addCash(pay); useBiz.getState().persist(); } }
    this.wasTest = R.test;
    this.tidy(true); this.snap = null;
    this.e.audio?.ui?.();
    useRun.setState({ ...IDLE, card: { kind: "win", title: m.title, text: why, pay: R.test ? null : pay, t: performance.now() } });
    this.cardT = m.next || R.test ? 6 : 3.5;
    if (!R.test) this.chain = m.id; // the next part of the story may follow by itself
  }
  fail(why) {
    const R = this.run;
    if (!R) return;
    this.failed = { m: R.m, test: R.test }; this.wasTest = R.test;
    this.tidy(false);
    this.e.triggerSlowMo(0.3, 0.9);
    useRun.setState({ ...IDLE, card: { kind: "fail", title: this.failed.m.title, text: why, t: performance.now() } });
    this.cardT = 1e9;
  }

  // ---------- the state at the beginning of a step, for another try ----------
  save() {
    const R = this.run, A = this.actors, e = this.e, P = this.pos(), at = (p, h) => ({ x: p.x, y: p.y, z: p.z, h });
    this.snap = {
      i: R.i, t: R.t, held: [...R.held], dead: [...R.dead, ...A.list.filter((a) => A.out(a)).map((a) => a.id)], gone: [...R.gone], fired: [...R.fired], vars: [...R.vars], past: [...R.past], world: R.world, enemyDead: [...(R.enemyDead || [])], items: [...R.items.keys()], hp: e.playerHealth, player: at(P, e.mode === "car" ? e.car.heading : e.player.heading), inCar: e.mode === "car" ? e.car.missionId : null,
      people: A.list.filter((a) => !A.out(a)).map((a) => ({ id: a.id, side: a.side, order: structuredClone(a.order), at: at(a.pos, a.h), arrived: a.arrived })),
      cars: A.cars.filter((c) => !A.isDead(c)).map((c) => ({ id: c.id, at: at(A.carMesh(c).position, A.carMesh(c).rotation.y) })),
    };
  }
  retry() {
    const S = this.snap, F = this.failed;
    if (!F) return;
    if (!S) { this.start(F.m, { test: F.test }); return; }
    this.stop();
    const m = F.m, e = this.e, A = this.actors;
    this.snap = S;
    this.run = { m, i: -1, t: S.t, st: 0, timers: [], held: new Set(S.held), items: new Map(), fired: new Map(S.fired), dead: new Set(S.dead), gone: new Set(S.gone), test: F.test, lines: [], count: 0, inside: 0, vars: new Map(S.vars), past: new Set(S.past), hops: 0, world: S.world, enemyDead: new Set(S.enemyDead) };
    this.keep = { never: e.police.neverWanted };
    e.police.resetWanted(); e.police.neverWanted = !m.police || this.keep.never;
    const side = S.inCar ? S.cars.find((c) => c.id === S.inCar)?.at : null;
    this.putPlayer(side ? { x: side.x - Math.cos(side.h) * 2.4, y: side.y, z: side.z + Math.sin(side.h) * 2.4 } : S.player, S.player.h);
    for (const c of S.cars) A.addCar(m.cars.find((x) => x.id === c.id), c.at);
    for (const p of S.people) { const d = m.people.find((x) => x.id === p.id), a = A.add(d, p.at); a.side = p.side; a.order = structuredClone(p.order); a.arrived = p.arrived; a.hot = p.order.t === "attack"; a.home = { ...p.at }; }
    for (const id of S.items) this.addItem(m.items.find((x) => x.id === id));
    useRun.setState({ ...IDLE, active: m.id, title: m.title, card: null });
    this.go(S.i, true);
  }

  // ==================================================================== steps
  go(i, again = false) {
    const R = this.run, s = R.m.steps[i];
    if (!s) { this.win(); return; }
    if (++R.hops > 40) { this.fail("Mission ka logic ek hi jagah ghoom raha hai. Steps ke \"iske baad\" dekho."); return; }
    this.endCut();
    R.i = i; R.s = s; R.st = 0; R.count = 0; R.inside = 0; R.asking = null; R.phase = 0; R.done = false;
    R.left = s.limit > 0 ? s.limit : null;
    R.timers = R.timers.filter((t) => t.keep);
    if (!again || !this.snap) this.save();
    if (s.t === "kill") for (const id of s.who) this.bring(id);
    if (s.t === "escort") { const a = this.actors.get(s.who); if (a && a.order.t !== "follow") this.actors.give(a, { ...newOrder("follow"), who: "player" }); }
    if (s.t === "scene" && (s.shots.length || s.lines.length)) this.beginCut(s.shots, s.lines);
    if (s.t === "wreck") for (const id of s.cars) this.bring(id);
    if (s.t === "choice") { R.asking = s; useRun.setState({ choice: { ask: s.ask, opts: s.opts.map((o) => o.text) } }); this.e.input.blocked = true; }
    this.do(s.start);
    if (this.run !== R || R.s !== s) return; // one of them already went on
    useRun.setState({ text: this.tx(s.text || ""), count: "", time: null, hint: "" });
    this.navT = 0;
  }
  finish(next = null) {
    const R = this.run;
    if (!R || R.done) return;
    R.done = true;
    const s = R.s;
    R.past.add(s.id);
    this.do(s.done, true);
    if (!this.run || this.run.s !== s) return; // an action already went somewhere else
    const to = next || s.next;
    let i = R.i + 1;
    if (to) { const k = R.m.steps.findIndex((x) => x.id === to); if (k >= 0) i = k; }
    this.go(i);
  }
  answer(i) {
    const R = this.run, o = R?.asking?.opts[i];
    if (!o) return;
    R.asking = null; useRun.setState({ choice: null });
    this.e.input.blocked = !!R.lock;
    this.finish(o.to || null);
  }
  victims(s) { return s.who.length ? s.who.map((id) => this.actors.get(id)).filter(Boolean) : this.actors.list.filter((a) => a.side === "enemy" || a.side === "guard"); }

  tick(dt) {
    const R = this.run, s = R.s, e = this.e, A = this.actors, P = this.pos(), place = this.place(s.at), marks = [];
    const mark = (p, kind = "goal") => p && marks.push({ x: p.x, z: p.z, kind });
    let goal = null, count = "", hint = "", time = null;
    const E = (text) => { hint = `E  ${text}`; if (this.pressed && performance.now() - this.pressed < 250 && !this.cut) { this.pressed = 0; return true; } return false; };
    const within = (p, r = p?.r || 4) => p && flat(P, p) < Math.max(1.5, r) && Math.abs(P.y - p.y) < 6;
    switch (s.t) {
      case "goto": {
        const c = s.car && A.car(s.car);
        if (c && !c.mine) { goal = A.carMesh(c).position; hint = `Pehle ${c.d.name} me baitho`; mark(goal, "car"); break; }
        if (c && c.mine && e.mode !== "car") { goal = e.car.mesh.position; hint = `${c.d.name} me wapas baitho`; mark(goal, "car"); break; }
        goal = place; mark(place); if (!place || within(place)) return this.finish();
        break;
      }
      case "kill": {
        const v = this.victims(s), all = s.who.length || v.length + [...R.dead].filter((id) => R.enemyDead?.has(id)).length, dead = s.who.length ? s.who.filter((id) => R.dead.has(id) || (A.get(id) && A.out(A.get(id))) || R.gone.has(id)).length : null, live = v.filter((a) => !A.out(a));
        const need = s.n > 0 ? Math.min(s.n, all) : all, got = dead ?? all - live.length;
        if (need > 1) count = `${Math.min(got, need)} / ${need}`;
        live.forEach((a) => mark(a.pos, "enemy"));
        goal = live.sort((a, b) => flat(a.pos, P) - flat(b.pos, P))[0]?.pos;
        if (got >= need && !R.timers.some((t) => t.a?.t === "spawn")) { R.phase += dt; if (R.phase > 0.9) return this.finish(); }
        break;
      }
      case "talk": {
        if (this.cut) break;
        if (R.phase === 1) return this.finish();
        const a = A.get(s.who);
        if (!a) return this.finish();
        if (A.out(a)) return this.fail(`${a.d.name} ab baat nahi kar sakta`);
        goal = a.pos; mark(a.pos);
        if (e.mode === "foot" && flat(P, a.pos) < 2.8 && Math.abs(P.y - a.pos.y) < 2 && a.n.state === "cast" && E(`${a.d.name} se baat karo`)) { R.phase = 1; if (s.lines.length) this.beginCut([], s.lines, a); }
        break;
      }
      case "collect": {
        const left = s.items.filter((id) => !R.held.has(id));
        if (s.items.length > 1) count = `${s.items.length - left.length} / ${s.items.length}`;
        if (!left.length) return this.finish();
        for (const id of left) { if (!R.items.has(id)) { const d = R.m.items.find((x) => x.id === id); if (d) this.addItem(d); else { R.held.add(id); continue; } } mark(R.items.get(id).d); }
        goal = left.map((id) => R.items.get(id)?.d).filter(Boolean).sort((a, b) => flat(a, P) - flat(b, P))[0];
        break;
      }
      case "deliver": {
        const d = R.m.items.find((x) => x.id === s.item);
        if (d && !R.held.has(s.item)) { if (!R.items.has(s.item)) this.addItem(d); goal = d; mark(d); hint = hint || `Pehle ${d.name} uthao`; break; }
        const a = s.who && A.get(s.who), p = a ? a.pos : place;
        if (!p) return this.finish();
        if (a && A.out(a)) return this.fail(`${a.d.name} mar gaya`);
        goal = p; mark(p);
        if (a ? flat(P, p) < 3 && e.mode === "foot" : within(place)) if (E(`${d?.name || "Saamaan"} do`)) { R.held.delete(s.item); this.reach(p); if (!a && d) this.drop(d, p); return this.finish(); }
        break;
      }
      case "escort": {
        const a = A.get(s.who);
        if (!a) return this.finish();
        if (A.out(a)) return this.fail(`${a.d.name} nahi bacha`);
        const d = flat(P, a.pos);
        mark(a.pos, "ally"); goal = place; mark(place);
        if (d > 45 && e.mode === "foot") { hint = `${a.d.name} peeche reh gaya`; goal = a.pos; }
        if (within(place) && place && flat(a.pos, place) < Math.max(5, place.r) + 2) return this.finish();
        break;
      }
      case "survive": {
        if (place) { mark(place); if (!within(place)) { R.inside += dt; goal = place; hint = `Wapas aao: ${Math.max(0, Math.ceil(10 - R.inside))}`; if (R.inside > 10) return this.fail("Tumne jagah chhod di"); } else R.inside = 0; }
        time = Math.max(0, s.s - R.st);
        A.list.forEach((a) => (a.side === "enemy" || a.side === "guard") && a.hot && !A.out(a) && mark(a.pos, "enemy"));
        if (R.st >= s.s) return this.finish();
        break;
      }
      case "car": {
        const c = A.car(s.car);
        if (!c) return this.finish();
        if (A.isDead(c)) return this.fail(`${c.d.name} toot gayi`);
        if (c.mine && e.mode === "car") return this.finish();
        goal = A.carMesh(c).position; mark(goal, "car");
        if (flat(P, goal) < 5) hint = c.d.lock ? "Gaadi lock hai" : `F  ${c.d.name} me baitho`;
        break;
      }
      case "stop": {
        const c = A.car(s.car);
        if (!c || c.dead || (c.broken && c.vel < 1.5) || c.mine) return this.finish();
        if (c.done && c.crew.length && c.vel < 0.5) return this.fail(`${c.d.name} haath se nikal gayi`);
        goal = c.v.mesh.position; mark(goal, "enemy");
        count = `${Math.max(0, Math.round(((c.hp - c.d.hp * 0.3) / (c.d.hp * 0.7)) * 100))}%`;
        if (flat(P, goal) > 260) { R.inside += dt; hint = "Gaadi door nikal rahi hai!"; if (R.inside > 14) return this.fail(`${c.d.name} haath se nikal gayi`); } else R.inside = Math.max(0, R.inside - dt);
        break;
      }
      case "tail": {
        const a = A.get(s.who);
        if (!a || A.out(a)) return this.fail("Jiska peecha karna tha wo gir gaya");
        const d = flat(P, a.pos); mark(a.pos); goal = a.pos;
        time = Math.max(0, s.s - R.count);
        if (d < s.min) { R.inside += dt; hint = "Bahut paas ho!"; } else if (d > s.max) { R.inside += dt * 0.35; hint = "Bahut door ho!"; } else { R.count += dt; R.inside = Math.max(0, R.inside - dt * 0.5); }
        if (R.inside > 2.6) return this.fail(d < s.min ? `${a.d.name} ne tumhe dekh liya` : `${a.d.name} nazar se nikal gaya`);
        if (R.count >= s.s) return this.finish();
        break;
      }
      case "race": {
        const p = this.place(s.pts[R.count]);
        if (!p) return this.finish();
        count = `${R.count} / ${s.pts.length}`;
        goal = p; mark(p); mark(this.place(s.pts[R.count + 1]), "next");
        if (within(p, Math.max(7, p.r))) { R.count++; this.navT = 0; e.audio?.ui?.(); }
        break;
      }
      case "cops": if (!e.police.wantedLevel && R.st > 1.5) return this.finish(); count = "★".repeat(e.police.wantedLevel); break;
      case "scene": if (!this.cut) return this.finish(); break;
      case "until": { const ok = s.conds.filter((c) => this.is(c)).length; if (s.conds.length > 1 && s.mode === "all") count = `${ok} / ${s.conds.length}`; if (this.test(s.mode, s.conds)) return this.finish(); break; }
      case "branch": return this.finish((this.test(s.mode, s.conds) ? s.yes : s.no) || null);
      case "wreck": {
        const live = s.cars.map((id) => A.car(id)).filter((c) => c && !A.isDead(c));
        if (s.cars.length > 1) count = `${s.cars.length - live.length} / ${s.cars.length}`;
        live.forEach((c) => mark(A.carMesh(c).position, "enemy"));
        goal = live.map((c) => A.carMesh(c).position).sort((a, b) => flat(a, P) - flat(b, P))[0];
        if (!live.length) return this.finish();
        break;
      }
      case "escape": {
        const near = A.list.filter((a) => (a.side === "enemy" || a.side === "guard") && !A.out(a) && flat(a.pos, P) < s.d);
        near.forEach((a) => mark(a.pos, "enemy"));
        if (near.length || e.police.wantedLevel) R.inside = 0; else R.inside += dt;
        count = near.length ? `${Math.round(Math.min(...near.map((a) => flat(a.pos, P))))} / ${s.d} m` : "";
        if (!near.length && s.s > 0) time = Math.max(0, s.s - R.inside);
        if (R.inside >= s.s) return this.finish();
        break;
      }
      case "wait": if (R.st >= s.s) return this.finish(); break;
      case "end": if (s.win) this.win(s.why); else this.fail(s.why || "Mission haath se gaya"); return;
      default: break;
    }
    // things lying about can be picked up whenever he is near
    for (const [id, o] of R.items) {
      const d = flat(P, o.d);
      if (d < 2.1 && Math.abs(P.y - o.mesh.position.y) < 2 && e.mode === "foot" && !this.cut && E(`${o.d.name} uthao`)) { this.reach(o.d); this.take(id); break; }
    }
    if (R.left !== null) { R.left -= this.cut || R.asking ? 0 : dt; time = R.left; if (R.left <= 0) return this.fail("Time khatam ho gaya"); }
    for (const a of A.list) if (!A.out(a)) { if (a.side === "ally" && s.t !== "escort") mark(a.pos, "ally"); else if ((a.side === "enemy" || a.side === "guard") && a.hot && s.t !== "kill" && s.t !== "survive") mark(a.pos, "enemy"); }
    this.marks = marks;
    this.route(goal, dt);
    const U = useRun.getState(), t = time === null ? null : clock(Math.max(0, time) + 0.99), text = this.cut || R.asking ? "" : this.tx(s.text || ""), vars = R.m.vars.filter((v) => v.show).map((v) => `${v.name}: ${R.vars.get(v.id)}`).join("   ");
    this.prompt = hint;
    if (U.count !== count || U.time !== t || U.text !== text || U.vars !== vars || U.hot !== (time !== null && time < 10)) useRun.setState({ count, time: t, text, vars, hot: time !== null && time < 10 });
  }
  /** The road to the goal on the map and radar; close by, the mark alone is enough. */
  route(goal, dt) {
    const nav = this.e.nav;
    this.navT = (this.navT || 0) - dt;
    if (!goal) { if (this.mine) { nav.clear(); this.mine = false; } return; }
    if (this.navT > 0) return;
    this.navT = 1.5;
    const P = this.pos();
    if (flat(P, goal) < 22) { if (this.mine) { nav.clear(); this.mine = false; } return; }
    if (!nav.waypoint || !this.mine || flat(nav.waypoint, goal) > 9) { nav.setWaypoint(goal.x, goal.z, { x: P.x, z: P.z }); this.mine = true; }
  }

  // ==================================================================== world changes
  addItem(d) {
    const R = this.run;
    if (R.items.has(d.id)) return;
    const mesh = makeItem(d.kind);
    mesh.scale.setScalar(d.kind === "bag" || d.kind === "parcel" ? 1.35 : 1.7);
    mesh.position.set(d.x, this.ground(d.x, d.z, d.y + 0.4) + ({ bag: 0.14, parcel: 0.09, shopbag: 0.34, gun: 0.05 }[d.kind] ?? 0.02), d.z);
    if (d.kind === "gun") mesh.rotation.z = Math.PI / 2;
    mesh.traverse((o) => { o.castShadow = true; });
    this.group.add(mesh); R.items.set(d.id, { d, mesh });
  }
  take(id, quiet = false) {
    const R = this.run, o = R.items.get(id);
    if (o) { this.group.remove(o.mesh); R.items.delete(id); }
    R.held.add(id);
    if (!quiet) { this.e.audio?.ui?.(); R.took = id; }
  }
  drop(d, p) { this.addItem({ ...d, x: p.x, y: p.y, z: p.z }); const o = this.run.items.get(d.id); if (o) { this.run.items.delete(d.id); this.run.items.set(`${d.id}_left`, { d: { ...d, x: 1e6 }, mesh: o.mesh }); } }
  /** The player bends down (or reaches out) for something. */
  reach(p) {
    const P = this.e.player;
    P.heading = Math.atan2(-(p.x - P.mesh.position.x), -(p.z - P.mesh.position.z)); P.mesh.rotation.y = P.heading;
    P.anim.playAction("mission_pick");
  }
  bring(id) {
    const R = this.run, m = R.m;
    if (R.dead.has(id)) return;
    R.gone.delete(id);
    const p = m.people.find((x) => x.id === id); if (p) { if (p.order.car && !this.actors.car(p.order.car)) this.bring(p.order.car); if (!this.actors.get(id)) this.actors.add(p); return; }
    const c = m.cars.find((x) => x.id === id); if (c) { if (!this.actors.car(id)) this.actors.addCar(c); return; }
    const it = m.items.find((x) => x.id === id); if (it && !R.held.has(id)) this.addItem(it);
  }
  onDead(a) {
    const R = this.run;
    if (!R) return;
    R.dead.add(a.id); (R.enemyDead ||= new Set()); if (a.side === "enemy" || a.side === "guard") R.enemyDead.add(a.id);
    if (a.d.must) this.failSoon = `${a.d.name} mar gaya`;
  }
  onSeen() { /* rules look at a.saw themselves */ }

  do(list, keep = false) { for (const a of list || []) if (a.at0 > 0) this.run?.timers.push({ t: a.at0, a, keep }); else this.act(a, keep); }
  act(a, keep = false) {
    const R = this.run, e = this.e, A = this.actors;
    if (!R) return;
    switch (a.t) {
      case "order": for (const id of a.who) { this.bring(id); const p = A.get(id); if (p && !A.out(p)) A.give(p, a.order); } break;
      case "spawn": for (const id of a.who) this.bring(id); break;
      case "gone": for (const id of a.who) { const p = A.get(id), c = A.car(id), o = R.items.get(id); if (p) A.remove(p); else if (c && !c.mine) { for (const q of [...c.crew]) A.unseat(q); A.hideCar(c); A.cars.splice(A.cars.indexOf(c), 1); } else if (o) { this.group.remove(o.mesh); R.items.delete(id); } R.gone.add(id); } break;
      case "wave": {
        const d = R.m.people.find((x) => x.id === a.who), at = this.place(a.at);
        if (!d || !at) break;
        for (let i = 0; i < Math.min(14, a.n); i++) R.timers.push({ t: i * Math.max(0, a.gap), a: { t: "_one", d, at }, keep: true });
        break;
      }
      case "_one": {
        if (A.list.filter((p) => !A.out(p)).length > 26) break; // more would only make the game crawl
        const k = Math.random() * 6.283, r = 1 + Math.random() * Math.max(2, a.at.r), p = e.chunkManager.freeNear(a.at.x + Math.cos(k) * r, a.at.z + Math.sin(k) * r, 0.5, a.at.y + 0.3) || a.at;
        const c = { ...structuredClone(a.d), id: uid("p"), late: true, must: false, x: p.x, y: this.ground(p.x, p.z, a.at.y + 1), z: p.z };
        if (c.side === "enemy" || c.side === "guard") c.order = { ...newOrder("attack"), who: "player" };
        R.m.people.push(c); A.add(c);
        break;
      }
      case "put": { const p = this.place(a.at); if (!p) break; a.who.forEach((id, i) => { const x = p.x + (i % 3) * 1.6, z = p.z + Math.floor(i / 3) * 1.6, y = this.ground(x, z, p.y + 0.5), q = A.get(id), c = A.car(id), it = R.m.items.find((o) => o.id === id); if (q) { if (q.seat) A.unseat(q); q.pos.set(x, y, z); q.home = { x, y, z }; q.path = null; } else if (c) { A.carMesh(c).position.set(p.x + i * 3, y + 0.05, p.z); c.route = null; if (c.mine) e.car.speed = 0; } else if (it) { it.x = x; it.y = y; it.z = z; const o = R.items.get(id); if (o) { this.group.remove(o.mesh); R.items.delete(id); this.addItem(it); } } }); break; }
      case "say": this.say(a, 0); break;
      case "anim": if (a.who === "player") { if (e.mode === "foot") e.player.anim.playAction(a.clip); } else { const p = A.get(a.who); if (p && !A.out(p) && !p.seat) p.n.anim.playAction(a.clip); } break;
      case "side": for (const id of a.who) { const p = A.get(id); if (p) A.setSide(p, a.side); } break;
      case "toast": e.showToast(this.tx(a.text)); break;
      case "wanted": e.police.neverWanted = a.n <= 0 ? !R.m.police || this.keep.never : false; e.police.resetWanted(); for (let i = 0; i < Math.min(5, a.n); i++) e.police.addWantedStar(this.pos()); break;
      case "cash": if (!R.test) { useBiz.getState().addCash(a.n); useBiz.getState().persist(); } e.showToast(`${a.n < 0 ? "-" : "+"}$${Math.abs(a.n)}`); break;
      case "gun": e.player.addWeapon(a.id, a.n); break;
      case "heal": e.playerHealth = 100; e.syncCombatHUD(); break;
      case "boom": { const p = this.place(a.at); if (p) this.boom(p.x, p.y, p.z); break; }
      case "barrage": { const p = this.place(a.at); if (p) for (let i = 0; i < Math.min(30, a.n); i++) { const k = Math.random() * 6.283, r = Math.sqrt(Math.random()) * a.r; R.timers.push({ t: i * Math.max(0.1, a.gap), a: { t: "_boom", x: p.x + Math.cos(k) * r, y: p.y, z: p.z + Math.sin(k) * r }, keep: true }); } break; }
      case "_boom": this.boom(a.x, a.y, a.z, true); break;
      case "carfx": {
        const c = A.car(a.car);
        if (!c || A.isDead(c)) break;
        if (a.op === "boom") { if (c.mine) e.car.damage(1e5, (p) => e.triggerExplosion(p, false)); else A.damageCar(c, 1e5); }
        else if (a.op === "flip") { if (c.mine) e.car.applyCrashImpulse({ x: (Math.random() - 0.5) * 6, z: (Math.random() - 0.5) * 6 }, 6.5, 8); else A.launch(c, 7.5); }
        else if (a.op === "break") { if (c.mine) e.car.damage(Math.max(0, e.car.hp - e.car.maxHp * 0.2), () => {}); else A.damageCar(c, Math.max(0, c.hp - c.d.hp * 0.25)); }
        else if (a.op === "fix") { if (c.mine) e.car.repair(); else { c.hp = c.d.hp; c.broken = false; A.damageCar(c, 0); } }
        else c.v.locked = c.d.lock = a.op === "lock";
        break;
      }
      case "shake": R.shake = { k: Math.max(0, a.k) / 10, t: a.s }; break;
      case "slow": R.slow = { x: Math.max(0.05, Math.min(1, (a.x ?? 30) / 100)), t: a.s }; break;
      case "cam": R.cam = { s: { mode: a.mode, who: a.who, dist: 1, fov: 50, shake: 0, roll: 0 }, t: 0, dur: a.s, fresh: true }; break;
      case "fade": useRun.setState({ fade: a.to ? { to: a.to, s: a.s, text: this.tx(a.text) } : { to: "", s: a.s, was: useRun.getState().fade?.to || "black", text: "" } }); break;
      case "title": useRun.setState({ big: this.tx(a.text) }); this.bigT = a.s; break;
      case "music": { const d = R.m.sounds?.[a.audio]; this.stopMusic(); if (d) this.playSound(d.data, { music: true, loop: a.loop, vol: a.vol / 100 }); break; }
      case "quiet": this.stopMusic(); break;
      case "sound": { const d = R.m.sounds?.[a.audio]; if (d) this.playSound(d.data, { free: true, vol: a.vol / 100 }); break; }
      case "walk": { const p = this.place(a.to); if (p && e.mode === "foot") R.walk = { to: p, run: a.pace === "run", t: 25 }; break; }
      case "freeze": R.lock = a.on; e.input.blocked = !!(a.on || this.cut || R.asking); break;
      case "world": R.world = { cars: Math.max(0, Math.min(1, a.cars / 100)), people: Math.max(0, Math.min(1, a.people / 100)) }; break;
      case "setvar": if (R.vars.has(a.var)) R.vars.set(a.var, a.op === "set" ? a.n : a.op === "rand" ? 1 + Math.floor(Math.random() * Math.max(1, a.n)) : R.vars.get(a.var) + a.n); break;
      case "if": this.do(this.test(a.mode, a.conds) ? a.yes : a.no, keep); break;
      case "random": { const s = a.sets[Math.floor(Math.random() * a.sets.length)]; if (s) this.do(s.do, keep); break; }
      case "repeat": for (let i = 0; i < Math.min(200, a.n); i++) R.timers.push({ t: i * Math.max(0.05, a.gap), a: { t: "_do", list: a.do }, keep }); break;
      case "_do": this.do(a.list, keep); break;
      case "block": { const b = R.m.blocks.find((x) => x.id === a.id); if (!b || (R.deep = (R.deep || 0) + 1) > 12) { R.deep = 0; break; } this.do(b.do, keep); if (this.run === R) R.deep = Math.max(0, R.deep - 1); break; }
      case "weather": e.weather.setWeather(a.id); break;
      case "hour": e.dayNight.setTime(a.h / 24); break;
      case "tp": { const p = this.place(a.at); if (p) this.putPlayer(p); break; }
      case "kill": for (const id of a.who) { const p = A.get(id); if (p && !A.out(p)) e.npcs.damageNPC(p.n, 999, { x: 0, y: 0, z: 0.4 }, 5, e.pickups, "torso"); } break;
      case "step": { const i = R.m.steps.findIndex((s) => s.id === a.to); if (i >= 0) this.go(i); break; }
      case "win": this.win(); break;
      case "fail": this.fail(a.text || "Mission haath se gaya"); break;
      default: break;
    }
  }

  // ==================================================================== rules
  holds(r) {
    const R = this.run, A = this.actors, e = this.e;
    switch (r.t) {
      case "near": { const p = this.place(r.at); return p && flat(this.pos(), p) < Math.max(1.5, p.r) && Math.abs(this.pos().y - p.y) < 6; }
      case "close": { const a = this.who(r.a), b = this.who(r.b); return a && b && flat(a.pos, b.pos) < r.d; }
      case "dead": return R.dead.has(r.who);
      case "wiped": return r.who.length > 0 && r.who.every((id) => R.dead.has(id));
      case "hurt": { if (r.who === "player") return e.playerHealth < r.p; const a = A.get(r.who); return a && !a.dead && (a.n.hp / a.d.hp) * 100 < r.p; }
      case "seen": return A.list.some((a) => a.saw && (!r.who.length || r.who.includes(a.id)));
      case "item": return R.held.has(r.item);
      case "incar": return e.mode === "car" && (!r.car || e.car.missionId === r.car);
      case "wreck": return A.isDead(A.car(r.car));
      case "time": return (r.step ? R.st : R.t) >= r.s;
      case "wanted": return e.police.wantedLevel >= r.n;
      case "var": { const v = R.vars.get(r.var); return r.op === ">=" ? v >= r.n : r.op === "<=" ? v <= r.n : v === r.n; }
      case "kills": return (R.enemyDead?.size || 0) >= r.n;
      case "apart": case "touch": { const a = this.body(r.a), b = this.body(r.b); return !!a && !!b && (r.t === "apart" ? flat(a, b) > r.d : flat(a, b) < r.d); }
      case "reach": { const a = this.body(r.a), p = this.place(r.at); return !!a && !!p && flat(a, p) < Math.max(1.5, p.r); }
      case "speed": return (e.mode === "car" ? Math.abs(e.car.speed) : Math.hypot(e.player.vx || 0, e.player.vz || 0)) * 3.6 >= r.v;
      case "air": { const p = this.pos(); return p.y - this.ground(p.x, p.z, p.y) >= r.h; }
      case "carhp": { const c = A.car(r.car); return !!c && (c.mine ? e.car.hp / e.car.maxHp : c.hp / c.d.hp) * 100 < r.p; }
      case "foot": return e.mode === "foot";
      case "past": return R.past.has(r.step);
      case "chance": return Math.random() * 100 < r.p;
      default: return false;
    }
  }
  is(c) { return !!this.holds(c) !== !!c.not; }
  test(mode, conds) { return conds.length > 0 && (mode === "any" ? conds.some((c) => this.is(c)) : conds.every((c) => this.is(c))); }
  /** "{Ginti 1}" in a text becomes its present number. */
  tx(t) { return t && t.includes("{") ? t.replace(/\{([^}]+)\}/g, (s, n) => { const v = this.run?.m.vars.find((x) => x.name.toLowerCase() === n.trim().toLowerCase()); return v ? this.run.vars.get(v.id) : s; }) : t; }
  boom(x, y, z, many = false) {
    const e = this.e, t = e.slowMoTimer, k = e.slowMoTargetScale;
    e.triggerExplosion(new THREE.Vector3(x, this.ground(x, z, y + 0.5), z), false);
    if (many) { e.slowMoTimer = t; e.slowMoTargetScale = k; } // a row of them would hold the time back for good
  }
  rules() {
    const R = this.run;
    for (const r of R.m.rules) {
      const f = R.fired.get(r.id);
      if ((f && r.once) || (r.step && r.step !== R.s.id)) continue;
      const on = r.more.length ? this.test(r.mode, [r, ...r.more]) : this.is(r);
      if (on && f === 2 && r.every > 0 && !r.once && R.t >= (R.again?.get(r.id) || 0)) { (R.again ||= new Map()).set(r.id, R.t + r.every); this.do(r.do, true); if (this.run !== R) return; }
      if (on && f !== 2) { (R.again ||= new Map()).set(r.id, R.t + r.every); R.fired.set(r.id, 2); this.do(r.do, true); if (this.run !== R) return; } else if (!on && f === 2) R.fired.set(r.id, 1);
    }
  }

  // ==================================================================== talking and cutscenes
  beginCut(shots, lines, near = null) {
    this.cut = { shots, lines: [...lines], i: 0, t: 0, near, li: -1, lt: 0, dur: 0, fresh: true };
    this.e.input.blocked = true;
    useRun.setState({ bars: true, text: "" });
    if (near) this.facing(near);
    this.nextLine();
  }
  facing(a) {
    const P = this.e.player, p = P.mesh.position;
    P.heading = Math.atan2(-(a.pos.x - p.x), -(a.pos.z - p.z)); P.mesh.rotation.y = P.heading;
    P.vx = P.vz = 0;
    a.h = Math.atan2(-(p.x - a.pos.x), -(p.z - a.pos.z));
  }
  nextLine() {
    const C = this.cut;
    if (!C) return;
    C.li++; C.lt = 0; C.angle = null;
    const l = C.lines[C.li];
    if (!l) { C.dur = 0; useRun.setState({ line: null }); this.stopVoice(); if (!C.shots.length) this.endCut(); return; }
    C.dur = 1.3 + (l.text || "").length * 0.062;
    this.say(l, 1, (sec) => { if (this.cut === C && C.lines[C.li] === l) C.dur = sec + 0.35; });
  }
  skip() {
    const C = this.cut;
    if (!C || performance.now() - (C.skipAt || 0) < 250) return;
    C.skipAt = performance.now();
    if (C.shots.length && C.li >= C.lines.length) { C.i++; C.t = 0; C.fresh = true; if (C.i >= C.shots.length) this.endCut(); } else this.nextLine();
  }
  endCut() {
    if (!this.cut) return;
    this.cut = null; this.e.input.blocked = !!(this.run?.asking || this.run?.lock);
    this.stopVoice(); useRun.setState({ bars: false, line: null });
    this.behind();
  }
  behind() {
    const P = this.pos(), h = this.e.mode === "car" ? this.e.car.heading : this.e.camYaw; // behind the player again, not on a long flight there
    this.e.camera.position.set(P.x + Math.sin(h) * 4.2, P.y + 2.3, P.z + Math.cos(h) * 4.2);
  }
  /** One line: text at the bottom, voice from a recording, else the voice bank if it knows the sentence. */
  say(l, inScene, onLength) {
    const R = this.run, a = this.who(l.who), name = l.who === "player" ? "Bhasma" : a?.d?.name || "";
    if (a && !a.player && this.actors.out(a)) return;
    useRun.setState({ line: R.m.subs && l.text ? { name, text: this.tx(l.text), side: a?.player ? "ally" : a?.side || "" } : null });
    if (!inScene) this.lineT = 1.8 + (l.text || "").length * 0.062;
    if (a && inScene && !a.player && !a.seat && a.n.state === "cast") a.n.anim.playAction("mission_talk");
    if (a?.player && inScene && this.e.mode === "foot") this.e.player.anim.playAction("mission_talk");
    this.stopVoice();
    const snd = l.audio && R.m.sounds?.[l.audio];
    if (snd) this.playSound(snd.data, { onLength: (sec) => { if (!inScene) this.lineT = sec + 0.3; onLength?.(sec); } });
    else if (l.text && a && !a.player) this.e.voice?.speak(a.n, l.text);
  }
  /** music: goes on until it is stopped; free: a sound effect that nothing cuts off; else a voice */
  async playSound(data, { onLength = null, vol = 1.15, loop = false, music = false, free = false } = {}) {
    const au = this.e.audio, ctx = au?.ctx, run = this.run, n = music ? "musicN" : "voiceN", token = free ? 0 : (this[n] = (this[n] || 0) + 1);
    if (!ctx || !/^data:(audio|video)\//.test(data || "")) return;
    try {
      let buf = this.sounds.get(data);
      if (!buf) { buf = await ctx.decodeAudioData(await (await fetch(data)).arrayBuffer()); this.sounds.set(data, buf); }
      if (free || music ? this.run !== run || (music && token !== this.musicN) : token !== this.voiceN) return;
      const src = ctx.createBufferSource(), g = ctx.createGain();
      g.gain.value = Math.max(0, Math.min(1.5, vol)); src.loop = loop; src.buffer = buf; src.connect(g); g.connect(au.master); src.start();
      if (music) this.music = { src, g }; else if (!free) this.voice = src;
      onLength?.(buf.duration);
    } catch { this.e.showToast("Ek awaaz ki file chal nahi rahi"); }
  }
  stopMusic() {
    this.musicN = (this.musicN || 0) + 1;
    const m = this.music, ctx = this.e.audio?.ctx; this.music = null;
    if (m) try { m.g.gain.setTargetAtTime(0, ctx.currentTime, 0.35); m.src.stop(ctx.currentTime + 1.6); } catch { /* already over */ }
  }
  stopVoice() { this.voiceN = (this.voiceN || 0) + 1; try { this.voice?.stop(); } catch { /* already over */ } this.voice = null; }

  /** Puts the camera where the scene wants it. Called after everything else has moved. */
  camera(dt) {
    const C = this.cut, cam = this.e.camera, K = this.cam, L = this.run?.cam;
    if (!C && !L) return false;
    const s = C ? C.shots[C.i] : L.s;
    let shake = this.e.camShake * 0.25, roll = 0;
    if (s) { shake += (s.shake || 0) * 0.012; roll = s.roll || 0; }
    if (s && s.mode && s.mode !== "free") {
      this.view(s, C ? C.t / Math.max(0.2, s.dur) : L.t / Math.max(0.2, L.dur), C ? C.t : L.t, dt, (C || L).fresh, (id) => this.body(id));
      (C || L).fresh = false;
    } else if (s) {
      const n = s.glide && (C.shots[C.i + 1]?.mode || "free") === "free" && C.shots[C.i + 1], u = Math.min(1, C.t / Math.max(0.2, s.dur)), k = u * u * (3 - 2 * u), to = n || null;
      K.p.fromArray(s.p); K.l.fromArray(s.l); K.fov = s.fov || 45;
      if (to) { K.p.lerp(_t.fromArray(to.p), k); K.l.lerp(_t.fromArray(to.l), k); K.fov += ((to.fov || 45) - K.fov) * k; } else if (s.glide) K.p.lerp(K.l, 0.12 * k);
    } else {
      // over the shoulder of the listener, on whoever speaks
      const l = C.lines[C.li], P = this.e.player.mesh.position, me = l?.who === "player", a = this.who(l?.who) || C.near, w = me || !a ? P : a.pos, o = me ? (C.near?.pos || null) : P;
      if (!C.angle) {
        const dx = o ? o.x - w.x : 1, dz = o ? o.z - w.z : 0, d = Math.hypot(dx, dz) || 1, side = C.li % 2 ? 1 : -1, fx = dx / d, fz = dz / d;
        C.angle = [w.x + fx * 1.75 - fz * 0.95 * side, w.y + 1.66, w.z + fz * 1.75 + fx * 0.95 * side];
        C.look = [w.x, w.y + 1.52, w.z];
        K.p.fromArray(C.angle); this.e.clipCamera(w.x, w.y + 1.5, w.z, K.p); C.angle = K.p.toArray();
      }
      K.p.fromArray(C.angle); K.l.fromArray(C.look); K.fov = 40;
      K.p.x += Math.sin(this.run.t * 0.6) * 0.012; K.p.y += Math.sin(this.run.t * 0.9) * 0.008;
    }
    cam.position.copy(K.p); cam.up.set(0, 1, 0); cam.lookAt(K.l);
    if (shake > 0.0005) { const t = performance.now() * 0.001; cam.position.x += Math.sin(t * 13.1) * shake * 0.6; cam.position.y += Math.sin(t * 17.3) * shake * 0.6; cam.rotateX(Math.sin(t * 11.7) * shake * 0.35); cam.rotateY(Math.sin(t * 9.1) * shake * 0.35); }
    if (roll) cam.rotateZ((roll * Math.PI) / 180);
    if (Math.abs(cam.fov - K.fov) > 0.01) { cam.fov = K.fov; cam.updateProjectionMatrix(); }
    return true;
  }
  /** Where somebody (or a car) is and which way it faces. */
  body(id) {
    const e = this.e, A = this.actors;
    if (id === "player") return e.mode === "car" ? this.shape(e.car.mesh, e.car.heading, true) : this.shape(e.player.mesh, e.player.mesh.rotation.y, false);
    const c = A.car(id); if (c) return this.shape(A.carMesh(c), c.mine ? e.car.heading : c.v.heading, true);
    const a = A.get(id); if (!a) return null;
    return a.seat ? this.shape(a.seat.player ? e.car.mesh : A.carMesh(a.seat.c), a.h, true) : this.shape(a.n.mesh, a.n.mesh.rotation.y, false);
  }
  shape(mesh, h, car) { const p = mesh.position; return { x: p.x, y: p.y, z: p.z, h, car }; }
  /** A camera that goes with somebody. u: 0..1 of the shot, t: seconds into it. Fills this.cam. */
  view(s, u, t, dt, fresh, find) {
    const K = this.cam, b = find(s.who) || find("player"), fx = -Math.sin(b.h), fz = -Math.cos(b.h), rx = -fz, rz = fx, far = Math.max(0.3, s.dist || 1), k = (b.car ? 2.1 : 1) * far, eye = b.car ? 0.9 : 1.45;
    const put = (f, r, y) => _t.set(b.x + fx * f + rx * r, b.y + y, b.z + fz * f + rz * r);
    let hard = false, ly = eye, lf = 0;
    switch (s.mode) {
      case "back": put(-3.2 * k, 0.5 * k, eye + 0.75 * k); lf = b.car ? 3 : 1; break;
      case "front": put(3.2 * k, 0.6 * k, eye + 0.1 * k); break;
      case "face": put((b.car ? 3.4 : 1.25) * far, 0.32 * far, b.car ? 1.3 : 1.62); ly = b.car ? 1.05 : 1.55; break;
      case "low": put(2.6 * k, 1.4 * k, 0.28); break;
      case "orbit": { const a = t * 0.55; _t.set(b.x + Math.cos(a) * 3.6 * k, b.y + eye + 0.5 * k, b.z + Math.sin(a) * 3.6 * k); break; }
      case "top": put(-0.6, 0, 11 * k); ly = 0; break;
      case "heli": _t.set(b.x + Math.cos(t * 0.12) * 20 * far, b.y + 19 * far, b.z + Math.sin(t * 0.12) * 20 * far); break;
      case "bumper": put(b.car ? 2.5 : 0.35, 0, b.car ? 0.62 : 1.62); ly = b.car ? 0.7 : 1.6; lf = 14; hard = true; break;
      case "wheel": put(-2.4, 1.45, 0.5); ly = 0.55; lf = 6; hard = true; break;
      case "pass": if (fresh) this.stand = put(b.car ? 26 * far : 5 * far, 2.6 * far, b.car ? 0.8 : 1.3).clone(); _t.copy(this.stand || _t); break;
      default: put(0.4 * k, 3.1 * k, eye + 0.15 * k); lf = b.car ? 1 : 0; // side
    }
    if (!hard) _t.y = Math.max(_t.y, this.ground(_t.x, _t.z, _t.y) + 0.22);
    if (!hard && s.mode !== "heli" && s.mode !== "top" && s.mode !== "pass") this.e.clipCamera(b.x, b.y + eye, b.z, _t);
    const f = fresh || hard ? 1 : 1 - Math.exp(-(b.car ? 9 : 6) * dt);
    if (s.mode === "pass") K.p.copy(_t); else K.p.lerp(_t, f);
    _t.set(b.x + fx * lf, b.y + ly, b.z + fz * lf); K.l.lerp(_t, fresh || hard ? 1 : 1 - Math.exp(-14 * dt));
    K.fov = (s.fov || 50) + (s.fov2 ? (s.fov2 - (s.fov || 50)) * u * u * (3 - 2 * u) : 0);
  }
  /** Where the world has to be loaded: at the camera of a far-away shot. */
  focus() { const s = this.cut?.shots[this.cut.i]; if (s && s.mode && s.mode !== "free") return s.who === "player" ? null : this.body(s.who); return s ? { x: s.p[0], y: s.p[1], z: s.p[2] } : null; }

  // ==================================================================== every frame
  update(dt) {
    const e = this.e, U = useRun.getState();
    if (U.card && U.card.kind !== "fail" && (this.cardT -= dt) <= 0) { const back = U.card.kind === "win" && this.wasTest; useRun.setState({ card: null }); if (back) { this.wasTest = false; window.__MISSION_EDITOR__?.reopen(); } }
    if (this.lineT > 0 && !this.cut && (this.lineT -= dt) <= 0) useRun.setState({ line: null });
    this.prompt = "";
    const real = dt / Math.max(0.05, e.timeScale || 1);
    if (this.bigT > 0 && (this.bigT -= real) <= 0) useRun.setState({ big: "" });
    const R = this.run;
    if (!R) { this.offers(); return; }
    if (e.isWasted) { this.fail("Bhasma gir gaya"); return; }
    R.t += dt; R.st += dt; R.hops = 0;
    if (R.shake) { e.camShake = Math.max(e.camShake, R.shake.k); if ((R.shake.t -= real) <= 0) R.shake = null; }
    if (R.slow) { e.triggerSlowMo(R.slow.x, 0.08); if ((R.slow.t -= real) <= 0) R.slow = null; }
    if (R.cam) { R.cam.t += real; if (R.cam.t >= R.cam.dur) { R.cam = null; if (!this.cut) this.behind(); } }
    if (R.walk) {
      const w = R.walk, p = this.pos();
      if (e.mode !== "foot" || (w.t -= dt) <= 0 || flat(p, w.to) < 0.8) { R.walk = null; e.input.script = null; } else { e.camYaw = Math.atan2(-(w.to.x - p.x), -(w.to.z - p.z)); e.input.script = new Set(w.run ? ["KeyW", "ShiftLeft"] : ["KeyW"]); }
    }
    const C = this.cut;
    if (C) {
      const sh = C.shots[C.i];
      if (sh?.slow < 1) e.triggerSlowMo(Math.max(0.05, sh.slow), 0.08);
      C.t += real; C.lt += real;
      if (C.li < C.lines.length && C.lt >= C.dur) this.nextLine();
      if (this.cut && C.shots.length && C.t >= (C.shots[C.i]?.dur ?? 0)) { if (C.i < C.shots.length - 1) { C.fresh = !(C.shots[C.i].mode === "free" && C.shots[C.i].glide); C.i++; C.t = 0; } else if (C.li >= C.lines.length) this.endCut(); }
    }
    this.actors.update(dt);
    if (this.failSoon) { const why = this.failSoon; this.failSoon = null; this.fail(why); return; }
    for (let i = R.timers.length - 1; i >= 0; i--) { const t = R.timers[i]; if ((t.t -= dt) <= 0) { R.timers.splice(i, 1); this.act(t.a, t.keep); if (this.run !== R) return; i = Math.min(i, R.timers.length); } }
    this.rules();
    if (this.run !== R) return;
    this.tick(dt);
  }
  /** Missions waiting at their starting places. */
  offers() {
    const P = this.pos(), list = playable(), e = this.e, M = [];
    const next = this.chain && !useRun.getState().card && !e.isWasted && list.find((m) => m.auto === "next" && m.after === this.chain && !useMissions.getState().done[m.id]);
    if (!useRun.getState().card) this.chain = null;
    if (next) { this.start(next); return; }
    for (const m of list) {
      if (m.auto === "near" && !useMissions.getState().done[m.id] && !e.isWasted && !e.editor?.active && !useRun.getState().card && this.skipAuto !== m.id && flat(P, m.start) < 9 && Math.abs(P.y - m.start.y) < 4) { this.skipAuto = m.id; this.start(m); return; }
      if (this.skipAuto === m.id && flat(P, m.start) > 30) this.skipAuto = null;
      M.push({ x: m.start.x, z: m.start.z, kind: "start", title: m.title });
      if (e.mode === "foot" && !e.isWasted && flat(P, m.start) < 3.2 && Math.abs(P.y - m.start.y) < 3 && !useRun.getState().card) {
        this.prompt = `E  Mission shuru karo: ${m.title}`;
        if (this.pressed && performance.now() - this.pressed < 250) { this.pressed = 0; this.start(m); return; }
      }
    }
    this.marks = M;
  }
}
const _t = new THREE.Vector3();
