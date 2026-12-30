// =====================================================================================
//  Mission generator — writes a complete, playable mission from a kind, a difficulty and a spot on
//  the map. No server and no AI: it draws names, places and twists from lists and puts people where
//  there is room. The result is ordinary mission data, open to every change in the editor.
// =====================================================================================
import { newMission, newPerson, newCar, newItem, newPlace, newStep, newRule, newAction, newOrder, newShot, newVar, newBlock, newCond, newRoom, newGoal, newMedal, NAMES } from "./schema";

export const KINDS = [
  ["supari", "Supari", "Pehre me baithe ek target ko khatam karo"],
  ["bachao", "Bachao", "Kidnap hue insaan ko chhudao aur ghar pahuchao"],
  ["delivery", "Delivery", "Time ke andar maal pahuchao, raste me hamla"],
  ["peecha", "Gaadi ka peecha", "Bhaagti gaadi ko roko aur maal chheeno"],
  ["gangwar", "Gang war", "Saathiyon ke saath dushman gang se ladai"],
  ["chori", "Gaadi chori", "Gaadi churao, police se bacho, adde par lao"],
  ["vasooli", "Vasooli", "Paisa vasool karo: daraao ya maaf karo"],
  ["race", "Race", "Time khatam hone se pehle saare checkpoint"],
  ["hifazat", "Hifazat", "Ek aadmi ko lehar-lehar hamle se bachao"],
  ["bada", "Bada mission", "Cutscene, saathi, chori, ladai aur faraar"],
  ["faraar", "Maha chase", "Gaadiyan aur helicopter peeche, dhamake, tez faraar"],
  ["chupke", "Chupke se", "Kamre me baitha target, pehredaar, laash chhupana, medal"],
  ["dakaiti", "Bank dakaiti", "Guard, tijori ki drill, alarm aur police se faraar"],
  ["film", "Film jaisa", "Acting wale scene, ginti, agar/warna aur do anjaam"],
];

/** Free spots on the ground, near a point or beside a road further away. */
export class Ground {
  constructor(cm, nav, R = Math.random) { this.cm = cm; this.nav = nav; this.R = R; this.used = []; }
  y(x, z, ref = 60) { return window.__SURFACE_HEIGHT__(x, z, ref); }
  ok(x, z, r = 0.6) {
    const y = this.y(x, z);
    if (y < 0.05 && this.y(x, z, 0) < -0.4) return null; // sea or river bed
    if (this.cm.resolveCollision(x, z, r, y + 0.3).hit || this.used.some((u) => Math.hypot(u.x - x, u.z - z) < r + (u.r || 0.9))) return null;
    return { x: Math.round(x * 10) / 10, y: Math.round(y * 100) / 100, z: Math.round(z * 10) / 10 };
  }
  near(c, a, b, r = 0.6) {
    for (let k = 0; k < 70; k++) {
      const t = this.R() * 6.283, d = a + (b + k * 0.12 - a) * this.R(), p = this.ok(c.x + Math.cos(t) * d, c.z + Math.sin(t) * d, r);
      if (p && Math.abs(p.y - c.y) < 4) { this.used.push(p); return { ...p, h: Math.atan2(p.x - c.x, p.z - c.z) + Math.PI }; }
    }
    return { x: c.x + a, y: this.y(c.x + a, c.z, c.y + 2), z: c.z, h: 0 };
  }
  /** Free, nearly level ground for a whole room, its door towards free ground as well. */
  room(c, a, b, kind, o = {}) {
    const q = newRoom(kind, { x: 0, y: 0, z: 0 }, o), st = this.nav.st; let best = null, bs = 1e9;
    for (let k = 0; k < 420; k++) {
      const t = this.R() * 6.283, d = a + (b + k * 0.15 - a) * this.R(), x = Math.round(c.x + Math.cos(t) * d), z = Math.round(c.z + Math.sin(t) * d), h = (Math.floor(this.R() * 4) * Math.PI) / 2, y = this.y(x, z), turned = Math.round(Math.sin(h)) !== 0, W = (turned ? q.d : q.w) / 2 + 1.2, D = (turned ? q.w : q.d) / 2 + 1.2, fx = -Math.round(Math.sin(h)), fz = -Math.round(Math.cos(h));
      if (y < 0.05 && this.y(x, z, 0) < -0.4) continue;
      let hit = 0, lo = y, hi = y;
      const probe = (px, pz) => { const g = this.y(px, pz); lo = Math.min(lo, g); hi = Math.max(hi, g); if (this.cm.resolveCollision(px, pz, 0.5, g + 0.3).hit) hit++; };
      for (let i = -W; i <= W + 0.01 && hit < 3; i += W / 3) for (let j = -D; j <= D + 0.01 && hit < 3; j += D / 3) probe(x + i, z + j);
      for (let i = 1; i <= 3; i++) probe(x + fx * (q.d / 2 + i * 1.5), z + fz * (q.d / 2 + i * 1.5));
      const road = st.some((s) => (s.e || 0) < 1.5 && Math.abs(s.x - x) < 14 && Math.abs(s.z - z) < 14 && Math.hypot(Math.max(0, Math.abs(s.x - x) - W), Math.max(0, Math.abs(s.z - z) - D)) < s.hw + 0.5), used = this.used.some((u) => Math.abs(u.x - x) < W + 1 && Math.abs(u.z - z) < D + 1);
      const s = hit * 10 + (hi - lo) * 6 + (road ? 40 : 0) + (used ? 60 : 0);
      if (s < bs) { bs = s; best = { x, z, y: Math.round(hi * 100) / 100, h }; if (s < 3) break; }
    }
    Object.assign(q, best); this.used.push({ x: q.x, z: q.z, r: Math.max(q.w, q.d) / 2 + 0.5 });
    const cs = Math.round(Math.cos(q.h)), sn = Math.round(Math.sin(q.h)), W = (x, z, h = 0) => ({ x: q.x + x * cs + z * sn, y: q.y, z: q.z - x * sn + z * cs, h: q.h + h });
    return { q, in: W, front: W(0, -q.d / 2 - 2.2) };
  }
  /** On a road about d metres away: { x, y, z, h (along it), side: a spot on its edge } */
  road(c, d, wide = true) {
    const st = this.nav.st, want = [];
    for (let i = 0; i < st.length; i++) { const s = st[i]; if ((s.e || 0) > 1.5 || (wide && s.hw < 3)) continue; const q = Math.abs(Math.hypot(s.x - c.x, s.z - c.z) - d); if (q < d * 0.3 + 14) want.push([q + this.R() * d * 0.25, i]); }
    want.sort((a, b) => a[0] - b[0]);
    for (const [, i] of want.slice(0, 40)) {
      const s = st[i], n = [st[i + 1], st[i - 1]].find((o) => o && o.rid === s.rid);
      if (!n) continue;
      const l = Math.hypot(n.x - s.x, n.z - s.z) || 1, dx = (n.x - s.x) / l, dz = (n.z - s.z) / l, y = this.y(s.x, s.z);
      if (y < -0.3) continue;
      const lane = Math.max(1.4, s.hw * 0.45), k = this.R() < 0.5 ? 1 : -1, e = s.hw + 2.2, out = (w) => { const x = s.x - dz * w * k, z = s.z + dx * w * k; return { x: Math.round(x * 10) / 10, y: Math.round(this.y(x, z) * 100) / 100, z: Math.round(z * 10) / 10 }; };
      const h = Math.atan2(-dx, -dz) + (k > 0 ? 0 : Math.PI), at = out(lane);
      if (!this.ok(at.x, at.z, 1.7)) continue; // someone or something is standing there
      this.used.push({ ...at, r: 2.6 });
      return { ...at, h, side: { ...out(e), h: h + Math.PI / 2 } };
    }
    return { ...this.near(c, 8, 20), side: this.near(c, 8, 20) };
  }
}

const say = (who, text) => ({ who, text });
const act = (t, o, at0 = 0) => ({ ...newAction(t), ...o, at0 });
const step = (t, text, o = {}) => ({ ...newStep(t), ...o, ...(text === null ? {} : { text }) });
const rule = (t, o, list) => ({ ...newRule(t), ...o, do: list });
const cond = (t, o) => ({ ...newCond(t), ...o });
/** A camera at head height that looks from one spot to another. */
const shot = (from, to, dur, o = {}) => ({ p: [from.x, from.y + (o.up ?? 2), from.z], l: [to.x, to.y + 1.2, to.z], fov: 45, dur, glide: !!o.glide });
const beside = (p, d, a) => ({ x: p.x + Math.cos(a) * d, y: p.y, z: p.z + Math.sin(a) * d });
/** On the face of somebody who stands looking the way of p.h. */
const face = (p, turn) => { const a = Math.atan2(-Math.cos(p.h || 0), -Math.sin(p.h || 0)); const s = shot(beside(p, 2.3, a + turn), p, 3.4, { up: 1.65, glide: true }); s.l[1] = p.y + 1.45; return s; };

export function generate(kind, { at, level = 2, cm, nav, R = Math.random }) {
  const G = new Ground(cm, nav, R), pick = (a) => a[Math.floor(R() * a.length)], m = newMission(at), hard = level - 1;
  if (kind === "any") kind = pick(KINDS)[0];
  const boss = pick(NAMES), guns = [["fists", "fists", "pistol"], ["fists", "pistol", "smg"], ["pistol", "smg", "shotgun", "rifle"]][hard];
  const styles = ["boxing", "karate", "muaythai", "kungfu", "kravmaga", "taekwondo"];
  const add = (p) => { m.people.push(p); return p; }, place = (name, p, r = 4) => { const q = newPlace(p, { name, r }); m.places.push(q); return q; };
  const foe = (p, o = {}) => add(newPerson("enemy", p, { weapon: pick(guns), style: pick(styles), aim: 0.35 + hard * 0.2, hp: 90 + hard * 20, ...o }, R));
  const gang = (c, n, o = {}, a = 2.5, b = 9) => Array.from({ length: n }, () => foe(G.near(c, a, b), o));
  const S = (...list) => m.steps.push(...list), end = (why) => S(step("end", "", { win: true, why }));
  G.used.push({ x: at.x, z: at.z });
  m.reward = [1200, 2800, 5500][hard]; m.gear = hard ? "pistol" : "";
  const giver = () => add(newPerson("civil", G.near(at, 1.8, 3.5), { name: "Chacha", gender: "male", shirt: 0xd9d2c4, pants: 0x4a4a4a }, R));

  if (kind === "supari" || kind === "bada") {
    const big = kind === "bada", far = G.road(at, big ? 170 : 130).side, c = giver();
    m.title = big ? `${boss} ka hisaab` : `Supari: ${boss}`; m.desc = `${boss} apne addon par pehre me baitha hai. Usse khatam karo.`;
    const tgt = foe(G.near(far, 0, 2), { name: boss, weapon: hard ? "revolver" : "fists", hp: 170 + hard * 60, shirt: 0xe5e1d5, glasses: true, order: newOrder("stand") });
    const men = gang(far, 2 + level + (big ? 1 : 0)), den = place(`${boss} ka adda`, far, 26);
    let pal = null;
    if (big) {
      pal = add(newPerson("ally", G.near(at, 2, 4), { weapon: "smg", hp: 220, must: false, order: newOrder("stand") }, R));
      const ride = newCar("suv", G.road(at, 14), { name: "Humari gaadi", color: 0x111827, hp: 400 }); m.cars.push(ride);
      const bag = newItem("bag", G.near(far, 1.5, 4), { name: "Paise ka bag" }), home = place("Hamara adda", G.road(at, 150), 9); m.items.push(bag);
      S(step("scene", "", { shots: [face(c, 0.4), face(pal, -0.4)], lines: [say(c.id, `${boss} ne hamara maal daba rakha hai.`), say(pal.id, "Aaj uska khel khatam karte hain, Bhasma bhai.")] }),
        step("car", "Gaadi me baitho", { car: ride.id, start: [act("order", { who: [pal.id], order: { ...newOrder("follow"), who: "player" } })] }),
        step("goto", `${boss} ke adde par jao`, { at: den.id }),
        step("kill", `${boss} aur uske aadmiyon ko khatam karo`, { start: [act("say", { who: tgt.id, text: "Maaro in dono ko!" }), act("order", { who: [tgt.id, ...men.map((g) => g.id)], order: { ...newOrder("attack"), who: "player" } })] }),
        step("collect", "Paise ka bag uthao", { items: [bag.id], done: [act("wanted", { n: 1 + level }), act("toast", { text: "POLICE KO KHABAR LAG GAYI" })] }),
        step("cops", null), step("goto", "Bag adde par le jao", { at: home.id, start: [act("wanted", { n: 0 })] }));
      m.police = true; m.reward *= 2;
    } else {
      S(step("talk", "Chacha se baat karo", { who: c.id, lines: [say(c.id, `${boss} ne mohalle ka jeena haraam kar diya hai.`), say("player", "Kahan milega?"), say(c.id, "Apne adde par. Akela nahi hai wo.")] }),
        step("goto", `${boss} ke adde par jao`, { at: den.id }), step("kill", `${boss} ko khatam karo`, { who: [tgt.id] }));
    }
    m.rules.push(rule("hurt", { who: tgt.id, p: 45 }, [act("say", { who: tgt.id, text: "Koi hai? Bachao mujhe!" }), act("spawn", { who: gang(far, level, { late: true, order: { ...newOrder("attack"), who: "player" } }, 12, 18).map((g) => g.id) })]));
    end(`${boss} khatam. Kaam ho gaya.`);
  } else if (kind === "bachao") {
    const far = G.road(at, 120).side, c = giver(), den = place("Kidnapper ka adda", far, 24), home = place("Ghar", at, 6);
    const girl = add(newPerson("civil", G.near(far, 0, 1.6), { gender: "female", must: true, hp: 160, order: newOrder("cower") }, R)), men = gang(far, 2 + level);
    m.title = `${girl.name} ko bachao`; m.desc = `${girl.name} ko utha liya gaya hai. Dhoondho aur wapas lao.`;
    S(step("talk", "Chacha se baat karo", { who: c.id, lines: [say(c.id, `Beta, meri beti ${girl.name} ko utha le gaye!`), say("player", "Aap ghar jao. Main lekar aaunga.")] }),
      step("goto", "Kidnapper ke adde par jao", { at: den.id }), step("kill", "Saare kidnapper khatam karo", { who: men.map((g) => g.id) }),
      step("talk", `${girl.name} ke paas jao`, { who: girl.id, lines: [say("player", "Daro mat, main aa gaya."), say(girl.id, "Jaldi yahan se chalo!")], done: [act("order", { who: [girl.id], order: { ...newOrder("follow"), who: "player" } })] }),
      step("escort", `${girl.name} ko ghar pahuchao`, { who: girl.id, at: home.id, start: hard ? [act("spawn", { who: gang(far, level, { late: true, order: { ...newOrder("attack"), who: "player" } }, 16, 24).map((g) => g.id) }, 4)] : [] }));
    end(`${girl.name} ghar pahuch gayi.`);
  } else if (kind === "delivery") {
    const a = G.road(at, 60).side, far = G.road(at, 230 + 40 * hard).side, box = newItem("parcel", G.near(a, 0, 1.5), { name: "Maal" }), buyer = add(newPerson("civil", G.near(far, 0, 1.5), { name: "Seth", gender: "male" }, R)), ride = newCar("sedan", G.road(at, 16), { name: "Delivery gaadi", color: 0x23395b, hp: 300 });
    m.items.push(box); m.cars.push(ride); place("Maal ki jagah", a, 5); m.title = "Garam maal"; m.desc = "Maal uthao aur time par Seth tak pahuchao.";
    const thugs = gang(a, 1 + level, { late: true, order: { ...newOrder("attack"), who: "player" } }, 11, 18);
    S(step("collect", "Maal uthao", { items: [box.id], done: [act("toast", { text: "KOI MAAL KE PEECHE HAI!" }), act("spawn", { who: thugs.map((g) => g.id) }, 0.6)] }),
      step("deliver", "Maal Seth ko do", { item: box.id, who: buyer.id, at: "", limit: 190 - hard * 35, done: [act("say", { who: buyer.id, text: "Shabaash. Ye lo tumhara hissa." })] }));
    end("Maal time par pahuch gaya.");
  } else if (kind === "peecha") {
    const r = G.road(at, 45), goal = place("Bhaagne ki jagah", G.road(at, 620), 14), car = newCar(hard ? "sports" : "sedan", r, { name: `${boss} ki gaadi`, color: 0xc9a030, hp: 90 + hard * 50, lock: true }), ride = newCar("sports", G.road(at, 14), { name: "Tumhari gaadi", color: 0x9b1c1c, hp: 500 });
    m.cars.push(car, ride);
    const d = foe({ x: r.x + 2.4, y: r.y, z: r.z, h: r.h }, { name: boss, weapon: hard ? "pistol" : "fists", order: { ...newOrder("ride"), car: car.id } });
    m.title = `${boss} bhaag raha hai`; m.desc = "Gaadi ka peecha karo, takkar maaro ya goli chalao, aur usse roko.";
    S(step("car", "Gaadi me baitho", { car: ride.id }),
      step("stop", `${boss} ki gaadi roko`, { car: car.id, start: [act("order", { who: [d.id], order: { ...newOrder("drive"), car: car.id, to: goal.id, kmh: 62 + hard * 16 } }), act("say", { who: d.id, text: "Pakad ke dikha!" })] }),
      step("kill", `${boss} ko khatam karo`, { who: [d.id] }));
    end(`${boss} bach nahi paya.`);
  } else if (kind === "gangwar") {
    const far = G.road(at, 85).side, den = place("Ladai ka maidan", far, 30);
    const us = Array.from({ length: 2 + level }, () => add(newPerson("ally", G.near(at, 2, 6), { weapon: pick(guns), style: pick(styles), hp: 160, order: { ...newOrder("follow"), who: "player", d: 3 } }, R)));
    const w1 = gang(far, 3 + level), w2 = gang(far, 2 + level, { late: true, order: { ...newOrder("attack"), who: "player" } }, 14, 22);
    m.title = "Ilaake ki jung"; m.desc = "Apne ladkon ko lekar dushman gang ko ukhaad do.";
    S(step("talk", `${us[0].name} se baat karo`, { who: us[0].id, lines: [say(us[0].id, "Ladke tayyar hain, Bhasma bhai."), say("player", "Chalo. Aaj ilaaka hamara hoga.")] }),
      step("goto", "Dushman ke ilaake me jao", { at: den.id }), step("kill", "Pehli toli ko khatam karo", { who: w1.map((g) => g.id), done: [act("toast", { text: "DOOSRI TOLI AA RAHI HAI" }), act("spawn", { who: w2.map((g) => g.id) })] }),
      step("kill", "Doosri toli ko khatam karo", { who: w2.map((g) => g.id) }));
    end("Ilaaka ab hamara hai.");
  } else if (kind === "chori") {
    const r = G.road(at, 110), home = place("Garage", G.road(at, 210), 8), car = newCar("sports", r, { name: "Lal sports car", color: 0xb91c1c, hp: 400 }), men = gang(r, 1 + level, {}, 3, 6);
    m.cars.push(car); m.police = true; m.title = "Lal gaadi"; m.desc = "Pehre me khadi gaadi churao aur garage tak lao.";
    S(step("car", "Gaadi churao", { car: car.id, done: [act("wanted", { n: level }), act("order", { who: men.map((g) => g.id), order: { ...newOrder("attack"), who: "player" } })] }),
      step("cops", null), step("goto", "Gaadi garage me lao", { at: home.id, car: car.id }));
    end("Gaadi garage me pahuch gayi.");
    m.rules.push(rule("wreck", { car: car.id }, [act("fail", { text: "Gaadi hi toot gayi" })]));
  } else if (kind === "vasooli") {
    const far = G.road(at, 95).side, c = giver(), man = add(newPerson("civil", G.near(far, 0, 1.5), { name: boss, gender: "male", style: pick(styles) }, R)), men = gang(far, level, { late: true, order: { ...newOrder("attack"), who: "player" } }, 6, 11);
    m.title = "Vasooli"; m.desc = `${boss} ne udhaar nahi chukaya.`;
    const ask = step("choice", "", { ask: `${boss} haath jod raha hai. Kya karein?` });
    const hit = step("kill", `${boss} aur uske aadmiyon ko sabak sikhao`, { who: [man.id, ...men.map((g) => g.id)], start: [act("side", { who: [man.id], side: "enemy" }), act("order", { who: [man.id], order: { ...newOrder("attack"), who: "player" } }), act("spawn", { who: men.map((g) => g.id) }), act("say", { who: man.id, text: "Ladko, maaro isko!" })] });
    const won = step("end", "", { win: true, why: "Paisa vasool." }), soft = step("talk", `${boss} se baat karo`, { who: man.id, lines: [say("player", "Ek hafta aur. Phir mat bolna."), say(man.id, "Bhagwan aapka bhala kare!")], done: [act("cash", { n: -300 })] }), kind2 = step("end", "", { win: true, why: "Tumne usse maaf kar diya. Mohalla yaad rakhega." });
    ask.opts = [{ text: "Sabak sikhao", to: hit.id }, { text: "Ek mauka do", to: soft.id }];
    S(step("talk", "Chacha se baat karo", { who: c.id, lines: [say(c.id, `${boss} teen mahine se paisa nahi de raha.`), say("player", "Aaj de dega.")] }),
      step("talk", `${boss} se paisa maango`, { who: man.id, lines: [say("player", "Paisa nikaal."), say(man.id, "Bhai, abhi nahi hai! Bachche chhote hain mere.")], done: [act("order", { who: [man.id], order: newOrder("hands") })] }), ask, hit, won, soft, kind2);
  } else if (kind === "race") {
    const ride = newCar("sports", G.road(at, 14), { name: "Race wali gaadi", color: 0x1d4ed8, hp: 600 }), pts = [];
    m.cars.push(ride); m.title = "Raat ki race"; m.desc = "Saare checkpoint time ke andar paar karo."; m.hour = 21;
    let c = at, total = 0;
    for (let i = 0; i < 5 + level; i++) { const p = G.road(c, 140); total += Math.hypot(p.x - c.x, p.z - c.z); pts.push(place(`Checkpoint ${i + 1}`, p, 10).id); c = p; }
    S(step("car", "Gaadi me baitho", { car: ride.id }), step("race", "Saare checkpoint paar karo", { pts, limit: Math.round((total * 1.45) / [13, 16, 19][hard]) + 12 }));
    end("Sabse tez tum hi ho.");
  } else if (kind === "faraar") {
    const c = giver(), ride = newCar("sports", G.road(at, 14), { name: "Bhasma ki gaadi", color: 0x111827, hp: 900 }), safe = place("Chhupne ki jagah", G.road(at, 520), 14), turn = place("Hamle ki jagah", G.road(at, 150), 30), cars = [], men = [];
    m.cars.push(ride);
    const crew = (p, type, o, how) => { const car = newCar(type, p, { late: true, hp: 170 + hard * 60, ...o }); m.cars.push(car); cars.push(car); const seats = type === "heli" || type === "suv" ? 2 : 1 + (hard > 0 ? 1 : 0); for (let i = 0; i < seats; i++) men.push(foe({ x: p.x + (i ? -2 : 2), y: p.y, z: p.z, h: p.h }, { late: true, weapon: hard ? "smg" : "pistol", order: { ...newOrder(i ? "ride" : "chase"), car: car.id, ...(i ? {} : { who: "player", how, kmh: 80 + hard * 14 }) } })); return car; };
    for (let i = 0; i < 2 + hard; i++) crew(G.road(at, 60 + i * 25), i % 2 ? "sedan" : "suv", { name: `Dushman gaadi ${i + 1}`, color: i % 2 ? 0x27272a : 0x450a0a }, ["ram", "beside", "tail"][i % 3]);
    const h0 = men.length, heli = crew(G.road(at, 120), "heli", { name: "Dushman helicopter", color: 0x1f2937 }, "tail"), sky = men.slice(h0), ground = men.slice(0, h0), var1 = { ...newVar(1), name: "Gaadiyan udayi", show: true };
    m.vars.push(var1); m.title = "Zinda nikal"; m.desc = "Poora gang peeche hai. Gaadi bhagao, unhe udao, aur gayab ho jao."; m.hour = 18.6; m.reward *= 2;
    S(step("scene", "", { shots: [face(c, 0.4), newShot("orbit", { dur: 4, dist: 1.3, fov2: 38 }), newShot("low", { who: ride.id, dur: 2.6 })], lines: [say(c.id, "Bhasma! Unko pata chal gaya. Wo sab aa rahe hain!"), say("player", "To aane do.")], start: [act("world", { cars: 25, people: 40 })] }),
      step("car", "Gaadi me baitho", { car: ride.id }),
      step("goto", "Bhaago! {Gaadiyan udayi} gaadiyan udayi", { at: turn.id, start: [act("spawn", { who: ground.map((p) => p.id) }), act("title", { text: "ZINDA NIKAL", s: 3 }, 0.6), act("cam", { mode: "bumper", who: cars[0].id, s: 2.2 }, 4)], done: [act("barrage", { at: turn.id, n: 5 + hard * 2, r: 20, gap: 0.55 }), act("shake", { k: 6, s: 2 }), act("slow", { s: 1.2, x: 35 })] }),
      step("goto", "Chhupne ki jagah pahucho", { at: safe.id, start: [act("spawn", { who: sky.map((p) => p.id) }, 1.5), act("toast", { text: "HELICOPTER AA GAYA!" }, 2), act("cam", { mode: "back", who: heli.id, s: 3 }, 5)] }),
      step("escape", "Sabse peecha chhudao (ya sabko khatam karo)", { d: 90, s: 5 }));
    for (const car of cars) m.rules.push(rule("wreck", { car: car.id }, [act("setvar", { var: var1.id, op: "add", n: 1 }), act("slow", { s: 0.8, x: 35 })]));
    end("Dhool bhi nahi pakad paye."); m.steps[m.steps.length - 1].start = [act("world", { cars: 100, people: 100 })];
  } else if (kind === "chupke") {
    const o = G.room(at, 45, 85, "office", { name: `${boss} ka office` }), c = giver(), d = o.q.d / 2, side = (k) => G.near(o.in(k, -d - 5), 0, 3);
    m.rooms.push(o.q); m.title = "Saaya"; m.desc = `${boss} apne office me hai. Bina shor kiye andar jao.`; m.hour = 21.5; m.alarm = true; m.gear = "";
    const tgt = foe(o.in(0, d - 2.2, Math.PI), { name: boss, hp: 130 + hard * 40, shirt: 0xe5e1d5, glasses: true, weapon: hard ? "revolver" : "fists", order: newOrder("stand"), see: 9 }), file = newItem("parcel", o.in(1.6, 0.4), { name: "Hisaab ki file" });
    const a = side(-3), men = [foe(a, { side: "guard", see: 11, order: newOrder("stand"), h: o.q.h }), ...gang(o.front, level, { see: 11 }, 6, 12)], bin = place("Laash chhupane ki jagah", G.near(o.in(o.q.w / 2 + 5, 0), 0, 5), 2.5), home = place("Hamara adda", G.road(at, 130), 8);
    m.items.push(file);
    const goal = (t, text, q) => ({ ...newGoal(t), text, ...q });
    S(step("talk", "Chacha se baat karo", { who: c.id, lines: [{ ...say(c.id, `${boss} andar baitha hai. Bahar pehra hai.`), face: "dar" }, { ...say("player", "Wo mujhe dekh bhi nahi payenge."), face: "shaq" }, say(c.id, "Jhuk ke peeche se jaana. Aur laash wahin mat chhodna.")] }),
      { ...newStep("goals"), text: `${boss} ke office me ghuso`, list: [goal("kill", `${boss} ko khatam karo`, { who: [tgt.id] }), goal("collect", "Hisaab ki file uthao", { items: [file.id] }), goal("until", "Do aadmi chupke se girao", { conds: [cond("quiet", { n: 2 })], opt: true, pay: 400 }), goal("hide", "Ek laash chhupao", { who: [men[0].id], at: bin.id, opt: true, pay: 400 })] },
      step("goto", "Nikal jao", { at: home.id }));
    m.medals.push({ ...newMedal("Kisi ne dekha nahi"), cash: 1500 }, { ...newMedal("Alarm nahi baja", [cond("alarm", { not: true })]), cash: 500 }, { ...newMedal("Bina zyada chot khaye", [cond("dmg", { n: 30, not: true })]), cash: 500 });
    m.rules.push(rule("alarm", {}, [act("say", { who: tgt.id, text: "Andar koi ghus aaya hai! Pakdo!" }), act("face", { who: tgt.id, face: "dar", s: 5 })]));
    end("Na koi awaaz, na koi gawah.");
  } else if (kind === "dakaiti") {
    const o = G.room(at, 45, 90, "vault", { name: "Bank ki tijori" }), pal = add(newPerson("ally", G.near(at, 2, 3.5), { name: "Munna", gender: "male", weapon: "smg", hp: 260, order: newOrder("stand") }, R)), d = o.q.d / 2, ride = newCar("suv", G.road(at, 14), { name: "Bhaagne ki gaadi", color: 0x111827, hp: 600 }), home = place("Hamara adda", G.road(at, 260), 9), gate = place("Bank", o.front, 16);
    m.rooms.push(o.q); m.cars.push(ride); m.title = "Badi dakaiti"; m.desc = "Tijori kholo, noton ka bag uthao aur police se pehle nikal jao."; m.alarm = true; m.police = true; m.reward *= 3; m.gear = "pistol";
    const men = gang(o.front, 1 + level, { side: "guard", weapon: hard ? "smg" : "pistol", shirt: 0x5b4a2f, pants: 0x2f2a22 }, 2, 8), more = gang(o.front, 1 + level, { late: true, weapon: "pistol", order: { ...newOrder("attack"), who: "player" } }, 14, 22), bags = [-1.7, 1.7].map((x, i) => newItem("bag", o.in(x, d - 1.6), { name: i ? "Sone ka bag" : "Noton ka bag" }));
    m.items.push(...bags);
    const drill = { ...newGoal("open"), text: "Tijori drill karo", room: o.q.id, how: "drill", s: 14 + level * 5 };
    S(step("scene", "", { shots: [newShot("orbit", { dur: 3.6, dist: 1.4 }), newShot("face", { who: pal.id, dur: 3.4, fov2: 40 })], lines: [{ ...say(pal.id, "Bhai, guard gine hue hain. Drill me time lagega."), face: "shaq" }, { ...say("player", "To shuru karte hain."), face: "gussa" }], done: [act("order", { who: [pal.id], order: { ...newOrder("follow"), who: "player" } })] }),
      step("goto", "Bank par jao", { at: gate.id }),
      { ...newStep("goals"), text: "Bank looto", list: [drill, { ...newGoal("kill"), text: "Saare guard hatao", who: men.map((p) => p.id), opt: true, pay: 600 }], start: [act("say", { who: "player", text: "Sab apne haath upar!" }), act("face", { who: "player", face: "cheekh", s: 2 })] },
      step("collect", "Dono bag uthao", { items: bags.map((b) => b.id), start: [act("alarm", {}), act("slow", { s: 1, x: 35 }), act("spawn", { who: more.map((p) => p.id) }, 6)], done: [act("wanted", { n: 1 + level })] }),
      step("car", "Gaadi me baitho", { car: ride.id }), step("cops", null), step("goto", "Paisa adde par lao", { at: home.id, car: ride.id }));
    m.medals.push({ ...newMedal("Munna zinda raha", [cond("dead", { who: pal.id, not: true })]), cash: 1000 }, { ...newMedal("Bina zyada chot khaye", [cond("dmg", { n: 60, not: true })]), cash: 1000 });
    m.rules.push(rule("wreck", { car: ride.id }, [act("fail", { text: "Bhaagne ki gaadi hi toot gayi" })]));
    end("Sheher ka sabse bada haath."); 
  } else if (kind === "film") {
    const far = G.road(at, 90).side, pal = add(newPerson("ally", G.near(at, 2, 3.5), { name: "Munna", gender: "male", weapon: "pistol", hp: 220 }, R)), den = place(`${boss} ka godown`, far, 22), men = gang(far, 2 + level), door = place("Darwaza", G.near(far, 6, 10), 3);
    const tgt = foe(G.near(far, 0, 2), { name: boss, hp: 240, shirt: 0xe5e1d5, glasses: true, weapon: hard ? "revolver" : "fists", order: newOrder("stand") }), n = { ...newVar(1), name: "Gire", show: true }, help = { ...newBlock(1), name: "Aur aadmi bulao" };
    help.do = [act("say", { who: tgt.id, text: "Sab ke sab aa jao!" }), act("wave", { who: men[0].id, n: 2 + level, at: door.id, gap: 0.6 }, 0.8)];
    m.vars.push(n); m.blocks.push(help); m.title = "Aakhri hisaab"; m.desc = `${boss} aur Bhasma, aamne saamne.`; m.hour = 19.5; m.reward *= 2;
    const last = step("choice", "", { ask: `${boss} ghutno par hai. Kya karein?` }), dead = step("kill", `${boss} ko khatam karo`, { who: [tgt.id] }), one = step("end", "", { win: true, why: `${boss} ka khel khatam. Raakh hi raakh.` }), mercy = step("scene", "", { shots: [newShot("face", { who: tgt.id, dur: 3 }), newShot("back", { dur: 4, dist: 1.6, fov2: 35 })], lines: [say("player", "Zinda reh. Sabko bata kaun aaya tha."), say(tgt.id, "Bhasma...")] }), two = step("end", "", { win: true, why: `${boss} zinda hai, par uska naam mit gaya.` });
    last.opts = [{ text: "Khatam karo", to: dead.id }, { text: "Zinda chhodo", to: mercy.id }]; one.next = "";
    S(step("scene", "", { shots: [newShot("orbit", { dur: 4, dist: 1.5 }), newShot("face", { who: pal.id, dur: 3.2, fov2: 40 }), newShot("low", { dur: 3, shake: 1 })], lines: [say(pal.id, `${boss} godown me hai. Aur akela nahi hai.`), say("player", "Main bhi akela nahi hoon.")], start: [act("fade", { to: "black", s: 0.05, text: "" }), act("fade", { to: "", s: 1.5 }, 0.4), act("anim", { who: pal.id, clip: "mission_point" }, 1.2), act("title", { text: "AAKHRI HISAAB", s: 2.6 }, 7)], done: [act("order", { who: [pal.id], order: { ...newOrder("follow"), who: "player" } })] }),
      step("goto", `${boss} ke godown jao`, { at: den.id }),
      step("scene", "", { shots: [newShot("front", { who: tgt.id, dur: 2.6, slow: 0.6 }), newShot("side", { dur: 2.2, roll: 6 })], lines: [say(tgt.id, "Aa gaya tu? Maaro isko!")], done: [act("order", { who: men.map((p) => p.id), order: { ...newOrder("attack"), who: "player" } }), act("boom", { at: door.id }, 0.5), act("shake", { k: 5, s: 1.2 }, 0.5)] }),
      step("until", `${boss} ke aadmi girao ({Gire} gire)`, { mode: "all", conds: [cond("var", { var: n.id, op: ">=", n: men.length })], done: [act("slow", { s: 1.5, x: 25 }), act("order", { who: [tgt.id], order: newOrder("hands") })] }),
      last, dead, one, mercy, two);
    for (const p of men) m.rules.push(rule("dead", { who: p.id }, [act("setvar", { var: n.id, op: "add", n: 1 })]));
    m.rules.push(rule("var", { var: n.id, op: ">=", n: 2 }, [act("if", { mode: "all", conds: [cond("chance", { p: 50 + hard * 25 })], yes: [act("block", { id: help.id })], no: [act("say", { who: tgt.id, text: "Koi hai? Koi hai?!" })] })]));
  } else { // hifazat
    const c = giver(), waves = Array.from({ length: 1 + level }, () => gang(at, 2 + hard, { late: true, order: { ...newOrder("attack"), who: "player" } }, 15, 24));
    c.name = "Neta ji"; c.must = true; c.hp = 260; c.order = newOrder("cower"); m.title = "Neta ji ki hifazat"; m.desc = "Hamla hone wala hai. Neta ji ko kuch nahi hona chahiye.";
    waves.forEach((w) => { w[0].order = { ...newOrder("attack"), who: c.id }; });
    const spot = place("Neta ji", at, 28), secs = 20 + waves.length * 18;
    S(step("talk", "Neta ji se baat karo", { who: c.id, lines: [say(c.id, "Mujhe dhamki mili hai. Wo aaj hi aayenge."), say("player", "Aap neeche jhuk ke rahiye.")] }),
      step("survive", "Neta ji ki hifazat karo", { s: secs, at: spot.id, start: waves.map((w, i) => act("spawn", { who: w.map((g) => g.id) }, 2 + i * 18)) }));
    end("Neta ji bach gaye.");
  }
  return m;
}
