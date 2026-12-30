// =====================================================================================
//  Mission schema — a mission is plain data, so it can be built in the editor (F8), saved, shared
//  as a file and shipped with the game. This file says what a mission may contain and which fields
//  every kind of step, order, action and rule has. The editor draws its forms from these tables and
//  the runner (MissionSystem) reads the same names, so a new kind needs one row here and one case there.
//
//  mission: { id, title, desc, on, start, reward, police, hour, weather, limit, after, subs, gear,
//             people[], cars[], items[], places[], vars[] (counters), blocks[] (named lists of actions),
//             steps[], rules[], clips[], combos[] }
//  A field: [key, label, type, default, extra]. Types: text num bool sel who whos place places car item
//  clip step lines shots order do (nested actions) sets (several such lists) conds var block things cars
// =====================================================================================
export const uid = (p) => p + Math.random().toString(36).slice(2, 7);

export const SIDES = {
  enemy: { label: "Dushman", color: "#f0564a", shirt: 0x7f1d1d, pants: 0x18181b },
  ally: { label: "Saathi", color: "#35c2dd", shirt: 0x0e7490, pants: 0x111827 },
  civil: { label: "Aam aadmi", color: "#d6cfbe", shirt: 0x8c7a5a, pants: 0x3b3128 },
  guard: { label: "Police / Guard", color: "#b08a5a", shirt: 0x4a3222, pants: 0x3a2618 },
};
/** Who fights whom: guards stand with the enemy of the player. */
export const hostile = (a, b) => (a === "enemy" || a === "guard") ? b === "ally" || b === "player" : a === "ally" && (b === "enemy" || b === "guard");

export const WEAPONS = [["fists", "Khaali haath"], ["pistol", "Pistol"], ["revolver", "Revolver"], ["smg", "SMG"], ["shotgun", "Shotgun"], ["rifle", "Rifle"], ["ak47", "AK-47"]];
export const PLAYER_GUNS = [...WEAPONS.slice(1), ["sniper", "Sniper"], ["rpg", "RPG"], ["grenade", "Grenade launcher"], ["katana", "Katana"]];
export const CAR_TYPES = [["sedan", "Sedan"], ["sports", "Sports car"], ["suv", "SUV"], ["taxi", "Taxi"], ["police", "Police car"], ["truck", "Truck"], ["bike", "Bike"], ["monster", "Monster truck"], ["heli", "Helicopter"]];
export const ITEM_KINDS = [["cash", "Cash"], ["bag", "Bag"], ["parcel", "Parcel"], ["papers", "Kaagaz"], ["keys", "Chaabi"], ["gun", "Gun"]];
export const WEATHERS = [["", "Jaisa hai"], ["sunny", "Dhoop"], ["cloudy", "Baadal"], ["mist", "Halka kohra"], ["rain", "Baarish"], ["storm", "Toofan"], ["fog", "Ghana kohra"]];

const PACE = [["walk", "Chalke"], ["run", "Daudke"]];

// ---------- what a person does when nobody is fighting him ----------
export const ORDERS = {
  stand: { label: "Khada raho", f: [] },
  guard: { label: "Pehra do (aas-paas ghoomo)", f: [["r", "Kitni door tak (m)", "num", 5]] },
  patrol: { label: "Gasht lagao", f: [["pts", "Kahan-kahan", "places", []], ["pace", "Kaise", "sel", "walk", PACE]] },
  go: { label: "Jagah par jao", f: [["to", "Kahan", "place"], ["pace", "Kaise", "sel", "run", PACE]] },
  follow: { label: "Kisi ke saath chalo", f: [["who", "Kiske", "who", "player"], ["d", "Kitni doori (m)", "num", 2.4]] },
  attack: { label: "Hamla karo", f: [["who", "Kis par", "who", "player"]] },
  flee: { label: "Bhaago", f: [["to", "Kahan (khaali = player se door)", "place"]] },
  drive: { label: "Gaadi chalao", f: [["car", "Kaunsi gaadi", "car"], ["pts", "Raaste me kahan se (khaali = seedha)", "places", []], ["to", "Kahan tak", "place"], ["kmh", "Speed (km/h)", "num", 60], ["guns", "Baithe baithe goli chalaye", "bool", true]] },
  chase: { label: "Gaadi se peecha karo", f: [["car", "Kaunsi gaadi / helicopter", "car"], ["who", "Kiska", "who", "player"], ["how", "Kaise", "sel", "ram", [["ram", "Takkar maare"], ["tail", "Peeche laga rahe"], ["beside", "Bagal me chale"]]], ["kmh", "Speed (km/h)", "num", 95], ["guns", "Goli bhi chalaye", "bool", true]] },
  ride: { label: "Gaadi me baitho (sawari)", f: [["car", "Kaunsi gaadi", "car"], ["guns", "Baithe baithe goli chalaye", "bool", true]] },
  hands: { label: "Haath upar", f: [] },
  cower: { label: "Darr ke jhuko", f: [] },
  anim: { label: "Animation karo", f: [["clip", "Animation", "clip", ""], ["loop", "Baar baar", "bool", true]] },
};

const MODES = [["all", "Saari baatein sach hon"], ["any", "Koi ek bhi sach ho"]];
/** Cameras that follow somebody or a car. "free" stands where the editor's camera stood. */
export const VIEWS = [["free", "Khud ka view"], ["back", "Peeche se"], ["front", "Saamne se"], ["side", "Side se"], ["face", "Chehra (close-up)"], ["low", "Neeche zameen se"], ["orbit", "Chaaron taraf ghoome"], ["top", "Seedha upar se"], ["heli", "Helicopter se"], ["bumper", "Gaadi ke aage laga"], ["wheel", "Pahiye ke paas"], ["pass", "Khada, saamne se guzre"]];

// ---------- things that can be made to happen ----------
export const ACTIONS = {
  order: { label: "Order do", f: [["who", "Kisko", "whos", []], ["order", "Order", "order", { t: "attack", who: "player" }]] },
  spawn: { label: "Kisi ko / kuch lao", f: [["who", "Kya", "things", []]] },
  gone: { label: "Kisi ko / kuch hatao", f: [["who", "Kya", "things", []]] },
  wave: { label: "Dushmano ki lehar bhejo", f: [["who", "Kiske jaise", "who", ""], ["n", "Kitne", "num", 5], ["at", "Kahan se", "place"], ["gap", "Ek ek karke, kitne second baad", "num", 0.4]] },
  put: { label: "Kisi ko / kuch jagah par rakho", f: [["who", "Kya", "things", []], ["at", "Kahan", "place"]] },
  say: { label: "Dialogue bulwao", f: [["who", "Kaun", "who", ""], ["text", "Kya bole", "text", ""], ["audio", "Awaaz", "audio", ""]] },
  anim: { label: "Animation chalao (ek baar)", f: [["who", "Kaun", "who", "player"], ["clip", "Animation", "clip", ""]] },
  side: { label: "Paala badlo", f: [["who", "Kaun", "whos", []], ["side", "Ab kiski taraf", "sel", "enemy", Object.entries(SIDES).map(([k, v]) => [k, v.label])]] },
  toast: { label: "Screen par likho", f: [["text", "Kya likhna hai", "text", ""]] },
  wanted: { label: "Police ke star", f: [["n", "Kitne star (0 = hatao)", "num", 2]] },
  cash: { label: "Paisa do / kaato", f: [["n", "Kitna ($, minus = kaato)", "num", 500]] },
  gun: { label: "Hathiyar do", f: [["id", "Kaunsa", "sel", "pistol", PLAYER_GUNS], ["n", "Goliyan", "num", 60]] },
  heal: { label: "Health bharo", f: [] },
  boom: { label: "Dhamaka", f: [["at", "Kahan", "place"]] },
  barrage: { label: "Dhamakon ki ladi", f: [["at", "Kahan", "place"], ["n", "Kitne", "num", 6], ["r", "Kitna phaila (m)", "num", 14], ["gap", "Beech me second", "num", 0.7]] },
  carfx: { label: "Gaadi ke saath", f: [["car", "Kaunsi", "car"], ["op", "Kya ho", "sel", "boom", [["boom", "Phat jaye"], ["flip", "Hawa me uchhal jaye"], ["break", "Kharab ho jaye (dhuaan)"], ["fix", "Theek ho jaye"], ["lock", "Lock ho jaye"], ["open", "Khul jaye"]]]] },
  shake: { label: "Zameen hile", f: [["k", "Kitna zor (1-10)", "num", 5], ["s", "Kitne second", "num", 1.5]] },
  slow: { label: "Slow motion", f: [["s", "Kitne second", "num", 1.5], ["x", "Kitna dheere (10-90 %)", "num", 30]] },
  cam: { label: "Action camera (khelte hue)", f: [["mode", "Camera", "sel", "side", VIEWS.slice(1)], ["who", "Kis par", "body", "player"], ["s", "Kitne second", "num", 4]] },
  fade: { label: "Screen kaali / safed", f: [["to", "Kya ho", "sel", "black", [["black", "Kaali ho jaye"], ["white", "Safed ho jaye"], ["", "Wapas dikhe"]]], ["s", "Kitne second me", "num", 0.8], ["text", "Us par likha aaye", "text", ""]] },
  title: { label: "Bada title", f: [["text", "Kya", "text", ""], ["s", "Kitne second", "num", 3]] },
  music: { label: "Music chalao", f: [["audio", "Gaana / music", "audio", ""], ["vol", "Awaaz (0-100)", "num", 60], ["loop", "Khatam ho to phir se", "bool", true]] },
  quiet: { label: "Music band", f: [] },
  sound: { label: "Awaaz (sound effect)", f: [["audio", "Kaunsi", "audio", ""], ["vol", "Awaaz (0-100)", "num", 90]] },
  walk: { label: "Bhasma ko chalao", f: [["to", "Kahan", "place"], ["pace", "Kaise", "sel", "walk", PACE]] },
  freeze: { label: "Player ka control", f: [["on", "Rok do (band = wapas do)", "bool", true]] },
  world: { label: "Sadak ki bheed", f: [["cars", "Traffic (0-100 %)", "num", 0], ["people", "Log (0-100 %)", "num", 100]] },
  setvar: { label: "Ginti badlo", f: [["var", "Kaunsi", "var", ""], ["op", "Kya karo", "sel", "add", [["add", "Jodo (minus = ghatao)"], ["set", "Itna kar do"], ["rand", "1 se itne tak kuch bhi"]]], ["n", "Kitna", "num", 1]] },
  if: { label: "Agar aisa ho to ... warna ...", f: [["mode", "Kab", "sel", "all", MODES], ["conds", "Agar", "conds", []], ["yes", "To ye ho", "do", []], ["no", "Warna ye ho (khaali = kuch nahi)", "do", []]] },
  repeat: { label: "Baar baar karo", f: [["n", "Kitni baar", "num", 3], ["gap", "Beech me second", "num", 2], ["do", "Kya", "do", []]] },
  random: { label: "Kismat se ek chuno", f: [["sets", "In me se koi ek hoga", "sets", [{ do: [] }, { do: [] }]]] },
  block: { label: "Block chalao", f: [["id", "Kaunsa block", "block", ""]] },
  weather: { label: "Mausam badlo", f: [["id", "Mausam", "sel", "rain", WEATHERS.slice(1)]] },
  hour: { label: "Time badlo", f: [["h", "Kitne baje (0-24)", "num", 21]] },
  tp: { label: "Player ko pahuchao", f: [["at", "Kahan", "place"]] },
  kill: { label: "Kisi ko maar do", f: [["who", "Kaun", "whos", []]] },
  step: { label: "Kisi step par jao", f: [["to", "Kaunsa step", "step"]] },
  win: { label: "Mission jeet gaye", f: [] },
  fail: { label: "Mission haar gaye", f: [["text", "Kyun", "text", ""]] },
};

// ---------- what the player has to do ----------
export const STEPS = {
  goto: { label: "Jagah par pahucho", icon: "➜", text: "Wahan pahucho", f: [["at", "Kahan", "place"], ["car", "Sirf is gaadi me (khaali = kaise bhi)", "car"]] },
  kill: { label: "Dushmano ko maaro", icon: "✖", text: "Dushmano ko khatam karo", f: [["who", "Kinko (khaali = saare dushman)", "whos", []], ["n", "Kitne kaafi hain (0 = sab)", "num", 0]] },
  talk: { label: "Kisi se baat karo", icon: "❝", text: "Baat karo", f: [["who", "Kisse", "who", ""], ["lines", "Dialogue", "lines", []]] },
  collect: { label: "Saamaan uthao", icon: "◆", text: "Saamaan uthao", f: [["items", "Kya kya", "items", []]] },
  deliver: { label: "Saamaan pahuchao", icon: "⇥", text: "Saamaan pahuchao", f: [["item", "Kya", "item"], ["at", "Kis jagah (khaali = kisi aadmi ko)", "place"], ["who", "Ya kis aadmi ko", "who", ""]] },
  escort: { label: "Kisi ko bachaake le jao", icon: "⛨", text: "Usse sahi salamat pahuchao", f: [["who", "Kaun", "who", ""], ["at", "Kahan", "place"]] },
  survive: { label: "Itni der tikko / hifazat karo", icon: "◷", text: "Tikke raho", f: [["s", "Kitne second", "num", 45], ["at", "Yahin rehna hai (khaali = kahin bhi)", "place"]] },
  car: { label: "Gaadi me baitho", icon: "◉", text: "Gaadi me baitho", f: [["car", "Kaunsi", "car"]] },
  stop: { label: "Gaadi ko roko / tod do", icon: "⊗", text: "Gaadi ko roko", f: [["car", "Kaunsi", "car"]] },
  tail: { label: "Chupke peecha karo", icon: "👁", text: "Peecha karo, nazar me mat aana", f: [["who", "Kiska", "who", ""], ["s", "Kitne second", "num", 40], ["min", "Itna paas nahi (m)", "num", 6], ["max", "Itna door nahi (m)", "num", 45]] },
  race: { label: "Checkpoint race", icon: "⚑", text: "Saare checkpoint paar karo", f: [["pts", "Checkpoint", "places", []]] },
  cops: { label: "Police se peecha chhudao", icon: "★", text: "Police se peecha chhudao", f: [] },
  scene: { label: "Cutscene", icon: "▶", text: "", f: [["shots", "Camera shots", "shots", []], ["lines", "Dialogue", "lines", []]] },
  choice: { label: "Player se poochho", icon: "?", text: "", f: [["ask", "Sawaal", "text", "Kya karein?"], ["opts", "Jawab", "opts", [{ text: "Haan", to: "" }, { text: "Nahi", to: "" }]]] },
  wait: { label: "Ruko", icon: "…", text: "", f: [["s", "Kitne second", "num", 3]] },
  escape: { label: "Peecha chhudao", icon: "»", text: "Peecha karne walon se bacho", f: [["d", "Itna door nikal jao (m)", "num", 120], ["s", "Itne second tak", "num", 6]] },
  wreck: { label: "Gaadiyan tabah karo", icon: "✸", text: "Unki gaadiyan tabah karo", f: [["cars", "Kaunsi", "cars", []]] },
  until: { label: "Apna goal (shart khud banao)", icon: "◇", text: "", f: [["mode", "Pura kab", "sel", "all", MODES], ["conds", "Jab ye ho jaye", "conds", []]] },
  branch: { label: "Raasta badlo (agar / warna)", icon: "Y", text: "", f: [["mode", "Kab", "sel", "all", MODES], ["conds", "Agar", "conds", []], ["yes", "To is step par", "step"], ["no", "Warna is step par (khaali = agla)", "step"]] },
  end: { label: "Mission khatam", icon: "■", text: "", f: [["win", "Jeet gaye", "bool", true], ["why", "Aakhri baat", "text", ""]] },
};

// ---------- rules: when this, then that ----------
export const WHENS = {
  near: { label: "Player jagah par pahuche", f: [["at", "Kahan", "place"]] },
  close: { label: "Do log paas aa jayein", f: [["a", "Kaun", "who", "player"], ["b", "Kiske paas", "who", ""], ["d", "Kitna paas (m)", "num", 8]] },
  dead: { label: "Koi mar jaye", f: [["who", "Kaun", "who", ""]] },
  wiped: { label: "Saare mar jayein", f: [["who", "Kinke", "whos", []]] },
  hurt: { label: "Kisi ki health kam ho jaye", f: [["who", "Kaun", "who", ""], ["p", "Kitne % se kam", "num", 50]] },
  seen: { label: "Dushman player ko dekh le", f: [["who", "Kaun (khaali = koi bhi)", "whos", []]] },
  item: { label: "Saamaan uth jaye", f: [["item", "Kya", "item"]] },
  incar: { label: "Player gaadi me baithe", f: [["car", "Kaunsi (khaali = koi bhi)", "car"]] },
  wreck: { label: "Gaadi toot jaye", f: [["car", "Kaunsi", "car"]] },
  time: { label: "Itne second ho jayein", f: [["s", "Second", "num", 20]] },
  wanted: { label: "Police ke star lag jayein", f: [["n", "Kam se kam", "num", 1]] },
  var: { label: "Ginti itni ho", f: [["var", "Kaunsi", "var", ""], ["op", "Kaisi", "sel", ">=", [[">=", "Kam se kam"], ["<=", "Zyada se zyada"], ["=", "Barabar"]]], ["n", "Kitni", "num", 1]] },
  kills: { label: "Itne dushman mar jayein", f: [["n", "Kitne", "num", 5]] },
  apart: { label: "Do log / gaadi door ho jayein", f: [["a", "Kaun", "body", "player"], ["b", "Kis se", "body", ""], ["d", "Kitna door (m)", "num", 60]] },
  touch: { label: "Do log / gaadi paas aayein", f: [["a", "Kaun", "body", "player"], ["b", "Kiske", "body", ""], ["d", "Kitna paas (m)", "num", 8]] },
  reach: { label: "Koi / gaadi jagah par pahuche", f: [["a", "Kaun", "body", ""], ["at", "Kahan", "place"]] },
  speed: { label: "Player itni speed par ho", f: [["v", "Kam se kam km/h", "num", 100]] },
  air: { label: "Player hawa me ho (jump, chhalang)", f: [["h", "Zameen se kitna upar (m)", "num", 3]] },
  carhp: { label: "Gaadi ki health kam ho jaye", f: [["car", "Kaunsi", "car"], ["p", "Kitne % se kam", "num", 50]] },
  foot: { label: "Player paidal ho", f: [] },
  past: { label: "Koi step pura ho chuka ho", f: [["step", "Kaunsa", "step"]] },
  chance: { label: "Kismat (sirf Agar me)", f: [["p", "Kitne % baar", "num", 50]] },
};

const fill = (o, f) => { for (const [k, , , d] of f) if (o[k] === undefined && d !== undefined) o[k] = structuredClone(d); return o; };
export const newOrder = (t) => fill({ t }, ORDERS[t].f);
export const newAction = (t) => fill({ t, at0: 0 }, ACTIONS[t].f);
export const newStep = (t) => fill({ id: uid("s"), t, text: STEPS[t].text, limit: 0, next: "", start: [], done: [] }, STEPS[t].f);
export const newRule = (t) => fill({ id: uid("r"), t, step: "", once: true, not: false, mode: "all", more: [], every: 0, do: [] }, WHENS[t].f);
export const newCond = (t) => fill({ t, not: false }, WHENS[t].f);
export const newVar = (n) => ({ id: uid("v"), name: `Ginti ${n}`, v: 0, show: false });
export const newBlock = (n) => ({ id: uid("b"), name: `Block ${n}`, do: [] });
export const newShot = (mode, o = {}) => ({ mode, who: "player", dist: 1, shake: 0, roll: 0, slow: 1, fov: 50, dur: 3, glide: false, p: [0, 0, 0], l: [0, 0, 1], ...o });

export const NAMES = ["Raju", "Kaalia", "Shera", "Bablu", "Munna", "Jaggu", "Tony", "Vikky", "Sultan", "Pappu", "Lakhan", "Gogi", "Billa", "Chhota", "Bhola", "Sikandar", "Mangal", "Raka"];
export const WOMEN = ["Meera", "Kavya", "Rani", "Simran", "Pooja", "Naina", "Zoya", "Tara"];
const SKINS = [0xf1c29b, 0xe0ac82, 0xc6865c, 0x8d5524], HAIRS = [0x1c1614, 0x2b1b12, 0x111111, 0x4a3222];
const any = (a, R = Math.random) => a[Math.floor(R() * a.length)];

export function newPerson(side, p, o = {}, R = Math.random) {
  const s = SIDES[side], girl = o.gender === "female" || (!o.gender && side === "civil" && R() < 0.4);
  return {
    id: uid("p"), name: any(girl ? WOMEN : NAMES, R), side, gender: girl ? "female" : "male", shirt: s.shirt, pants: s.pants, skin: any(SKINS, R), hair: any(HAIRS, R), glasses: false,
    weapon: side === "guard" ? "pistol" : "fists", style: "", hp: 100, aim: 0.5, see: 14, must: false, late: false,
    x: p.x, y: p.y, z: p.z, h: p.h || 0, order: newOrder(side === "enemy" || side === "guard" ? "guard" : "stand"), ...o,
  };
}
export const newCar = (type, p, o = {}) => ({ id: uid("c"), name: (CAR_TYPES.find((c) => c[0] === type) || ["", "Gaadi"])[1], type, color: 0x9b1c1c, hp: 160, lock: false, late: false, x: p.x, y: p.y, z: p.z, h: p.h || 0, ...o });
export const newItem = (kind, p, o = {}) => ({ id: uid("i"), name: (ITEM_KINDS.find((c) => c[0] === kind) || ["", "Cheez"])[1], kind, late: false, x: p.x, y: p.y, z: p.z, ...o });
export const newPlace = (p, o = {}) => ({ id: uid("l"), name: "Jagah", r: 4, x: p.x, y: p.y, z: p.z, ...o });

export const newMission = (at = { x: 0, y: 0, z: 0 }) => ({
  v: 1, id: uid("m"), title: "Naya mission", desc: "", on: false, start: { x: at.x, y: at.y, z: at.z }, reward: 1000, police: false, hour: -1, weather: "", auto: "", limit: 0, after: "", subs: true, gear: "",
  people: [], cars: [], items: [], places: [], vars: [], blocks: [], steps: [], rules: [],
});

/** The lists of actions inside one action. */
export const inner = (a) => (a.t === "if" ? [a.yes, a.no] : a.t === "repeat" ? [a.do] : a.t === "random" ? a.sets.map((s) => s.do) : []);
function* deep(list, where, go) { yield [list, where, go]; for (const a of list) for (const l of inner(a)) yield* deep(l, where, go); }
/** Everything that can hold actions, with a name for messages. */
export function* actionLists(m) { for (const [l, w, g] of topLists(m)) yield* deep(l, w, g); }
function* topLists(m) {
  for (let i = 0; i < m.steps.length; i++) { const s = m.steps[i]; yield [s.start, `Step ${i + 1} (shuru)`, { tab: "story", id: s.id }]; yield [s.done, `Step ${i + 1} (pura)`, { tab: "story", id: s.id }]; }
  for (let i = 0; i < m.rules.length; i++) yield [m.rules[i].do, `Rule ${i + 1}`, { tab: "rules", id: m.rules[i].id }];
  for (const b of m.blocks) yield [b.do, `Block "${b.name}"`, { tab: "rules", id: b.id }];
}

const MISSING = { place: "jagah chuno", car: "gaadi chuno", item: "saamaan chuno", who: "aadmi chuno", clip: "animation chuno", step: "step chuno", places: "kam se kam ek jagah chuno", items: "saamaan chuno", whos: "log chuno", things: "log ya cheez chuno", cars: "gaadi chuno", body: "kaun, wo chuno", var: "ginti chuno (Logic tab me banao)", block: "block chuno (Logic tab me banao)", conds: "kam se kam ek shart daalo" };
// blank is allowed where the label says so
const optional = (label) => /khaali|Ya kis/.test(label);

/** Puts right what an old or hand-edited file may lack, so that nothing further on has to check for it. */
export function clean(raw) {
  if (!raw || typeof raw !== "object") return null;
  const m = { ...newMission(), ...raw }, arr = (a) => (Array.isArray(a) ? a.filter((x) => x && typeof x === "object") : []);
  const num = (v, d = 0) => (Number.isFinite(+v) ? +v : d);
  m.id = String(m.id).slice(0, 40); m.title = String(m.title || "Mission").slice(0, 80);
  for (const k of ["people", "cars", "items", "places"]) m[k] = arr(m[k]).map((o) => ({ ...o, id: String(o.id || uid("x")), x: num(o.x), y: num(o.y), z: num(o.z) }));
  m.people = m.people.map((p) => { const q = { ...newPerson(SIDES[p.side] ? p.side : "civil", p), ...p }; if (!SIDES[q.side]) q.side = "civil"; if (!ORDERS[q.order?.t]) q.order = newOrder("stand"); return q; });
  m.cars = m.cars.map((c) => ({ ...newCar(c.type || "sedan", c), ...c })); m.items = m.items.map((c) => ({ ...newItem(c.kind || "bag", c), ...c })); m.places = m.places.map((c) => ({ ...newPlace(c), ...c }));
  const conds = (a) => arr(a).filter((x) => WHENS[x.t]).map((x) => ({ ...newCond(x.t), ...x }));
  const acts = (a, n = 0) => (n > 8 ? [] : arr(a).filter((x) => ACTIONS[x.t]).map((x) => {
    const q = { ...newAction(x.t), ...x };
    if (q.t === "order") q.order = ORDERS[q.order?.t] ? { ...newOrder(q.order.t), ...q.order } : newOrder("stand");
    if (q.t === "if") { q.conds = conds(q.conds); q.yes = acts(q.yes, n + 1); q.no = acts(q.no, n + 1); }
    if (q.t === "repeat") q.do = acts(q.do, n + 1);
    if (q.t === "random") q.sets = arr(q.sets).map((s) => ({ do: acts(s.do, n + 1) }));
    return q;
  }));
  m.vars = arr(m.vars).map((v) => ({ ...newVar(1), ...v, v: num(v.v) })); m.blocks = arr(m.blocks).map((b) => ({ ...newBlock(1), ...b, do: acts(b.do) }));
  m.people.forEach((p) => { p.order = { ...newOrder(p.order.t), ...p.order }; });
  m.steps = arr(m.steps).filter((s) => STEPS[s.t]).map((s) => ({ ...newStep(s.t), ...s, start: acts(s.start), done: acts(s.done), ...(s.conds ? { conds: conds(s.conds) } : {}), ...(s.shots ? { shots: arr(s.shots).map((q) => ({ ...newShot("free"), ...q, mode: VIEWS.some((v) => v[0] === q.mode) ? q.mode : "free" })) } : {}) }));
  m.rules = arr(m.rules).filter((r) => WHENS[r.t]).map((r) => ({ ...newRule(r.t), ...r, more: conds(r.more), do: acts(r.do) }));
  m.start = { x: num(m.start?.x), y: num(m.start?.y), z: num(m.start?.z) };
  return m;
}

/** What still has to be filled in: [{ msg, go }]. An empty list means it can be played. */
export function problems(m) {
  const out = [], ids = { place: new Set(m.places.map((p) => p.id)), car: new Set(m.cars.map((p) => p.id)), item: new Set(m.items.map((p) => p.id)), who: new Set(["player", ...m.people.map((p) => p.id)]), step: new Set(m.steps.map((s) => s.id)), var: new Set(m.vars.map((v) => v.id)), block: new Set(m.blocks.map((v) => v.id)) };
  ids.body = new Set([...ids.who, ...ids.car]); ids.thing = new Set([...ids.who, ...ids.car, ...ids.item]);
  const say = (msg, go) => out.push({ msg, go });
  const form = (o, f, where, go) => {
    for (const [k, label, type] of f) {
      const v = o[k];
      if (type === "order") { form(v, ORDERS[v.t].f, `${where}, ${ORDERS[v.t].label}`, go); continue; }
      if (!MISSING[type]) continue;
      if (type === "conds") { if (!v.length) say(`${where}: ${MISSING.conds}`, go); for (const c of v) form(c, WHENS[c.t].f, `${where}, "${WHENS[c.t].label}"`, go); continue; }
      const base = { places: "place", items: "item", whos: "who", things: "thing", cars: "car" }[type];
      if (base) {
        if (!v?.length) { if (!optional(label) && !(o.t === "wiped")) say(`${where}: ${MISSING[type]}`, go); } else if (v.some((x) => !ids[base].has(x))) say(`${where}: "${label}" me koi cheez delete ho chuki hai`, go);
      } else if (!v) { if (!optional(label)) say(`${where}: ${MISSING[type]}`, go); } else if (ids[type] && !ids[type].has(v)) say(`${where}: "${label}" wali cheez delete ho chuki hai`, go);
    }
  };
  if (!m.steps.length) say("Kahani khaali hai: kam se kam ek step daalo", { tab: "story" });
  m.people.forEach((p) => form(p.order, ORDERS[p.order.t].f, `${p.name} ka order`, { tab: "cast", id: p.id }));
  m.steps.forEach((s, i) => {
    const go = { tab: "story", id: s.id }, w = `Step ${i + 1}`;
    form(s, STEPS[s.t].f, w, go);
    if (s.t === "deliver" && !s.at && !s.who) say(`${w}: kahan ya kisko dena hai, wo chuno`, go);
    if (s.t === "scene" && !s.shots.length && !s.lines.length) say(`${w}: cutscene me ek camera shot ya dialogue daalo`, go);
    if (s.t === "talk" && s.who === "player") say(`${w}: player khud se baat nahi kar sakta, koi aur chuno`, go);
    if (s.next && !ids.step.has(s.next)) say(`${w}: "iske baad" wala step delete ho chuka hai`, go);
    if (s.t === "choice" && s.opts.some((o) => o.to && !ids.step.has(o.to))) say(`${w}: ek jawab ka step delete ho chuka hai`, go);
    if (s.t === "kill" && !s.who.length && !m.people.some((p) => p.side === "enemy" || p.side === "guard")) say(`${w}: mission me koi dushman hi nahi hai`, go);
  });
  m.rules.forEach((r, i) => { const go = { tab: "rules", id: r.id }; form(r, WHENS[r.t].f, `Rule ${i + 1}`, go); for (const c of r.more) form(c, WHENS[c.t].f, `Rule ${i + 1}`, go); if (!r.do.length) say(`Rule ${i + 1}: "to kya ho" khaali hai`, go); });
  for (const [list, where, go] of actionLists(m)) for (const a of list) form(a, ACTIONS[a.t].f, `${where}, ${ACTIONS[a.t].label}`, go);
  return out;
}

/** Clip ids a mission uses, so that home-made animations travel with it. */
export function clipsUsed(m) {
  const s = new Set(), ord = (o) => { if (o?.t === "anim" && o.clip) s.add(o.clip); };
  m.people.forEach((p) => ord(p.order));
  for (const [list] of actionLists(m)) for (const a of list) { if (a.t === "anim" && a.clip) s.add(a.clip); if (a.t === "order") ord(a.order); }
  return s;
}
export const stylesUsed = (m) => new Set(m.people.map((p) => p.style).filter(Boolean));
