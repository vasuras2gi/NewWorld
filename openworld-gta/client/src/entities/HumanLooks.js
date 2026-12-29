// =====================================================================================
//  HumanLooks: who wears what. Turns the options every createHumanoid() caller already passes (role, job, age, colours)
//  into body modules, cloth colours and a face for HumanBatch.
// =====================================================================================
import * as THREE from "three";

const _c = new THREE.Color(), _h = {};

// real skin albedo by lightness (linear): the old flat colours are far too saturated on a lit, textured face
const SKIN = [[0.045, [0.045, 0.024, 0.016]], [0.12, [0.105, 0.055, 0.036]], [0.28, [0.215, 0.116, 0.074]], [0.46, [0.310, 0.180, 0.118]], [0.62, [0.390, 0.237, 0.160]], [0.80, [0.470, 0.305, 0.215]]];
export function skinAlbedo(hex) {
  _c.set(hex);
  const l = _c.r * 0.2126 + _c.g * 0.7152 + _c.b * 0.0722;
  for (let i = 1; i < SKIN.length; i++) {
    if (l <= SKIN[i][0] || i === SKIN.length - 1) {
      const [a, A] = SKIN[i - 1], [b, B] = SKIN[i], t = Math.min(1, Math.max(0, (l - a) / (b - a)));
      return A.map((v, k) => v + (B[k] - v) * t);
    }
  }
}
// dyed cloth is duller than a screen colour
export function clothColor(hex, sat = 0.62, max = 0.62) {
  _c.set(hex).getHSL(_h);
  _c.setHSL(_h.h, _h.s * sat, Math.min(max, Math.max(0.045, _h.l * 0.86)));
  return [_c.r, _c.g, _c.b];
}

let serial = 0;
function rng(seed) {
  let s = seed >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// police uniform: dark brown (patrol officers and the ones in cruisers)
export const COP_UNIFORM = { shirt: 0x4a2c1a, pants: 0x3b2314 };

const WHITE = 0xe9e6df, KHAKI = 0x8b7a58, DENIM = null;
const M_HAIR = ["hair_short04", "hair_short01", "hair_short02", "hair_mhair02", "hair_short03", "hair_short04", "hair_afro"];
const F_HAIR = ["hair_long01", "hair_pony", "hair_braid", "hair_bun", "hair_fhair01", "hair_long01", "hair_bob01"];
const BLUES = [[0.050, 0.092, 0.150], [0.026, 0.040, 0.068], [0.105, 0.165, 0.225], [0.020, 0.021, 0.024], [0.070, 0.074, 0.080]];

/** -> { sex, mods, tints, cloth, skin, fat } ; info = the asset manifest (natural cloth colours live there) */
export function pickLook(o, info) {
  const { role = "npc", job = "citizen", age = "adult", shirtColor = 0x3b82f6, pantsColor = 0x1e293b, skinColor = 0xe0ac82, hairColor = 0x1c1614, hasGlasses = false } = o;
  const police = role === "police", player = role === "player", gang = job === "gang_red" || job === "gang_green";
  const f = o.gender === "female" && !police && !player;
  const R = rng((o.seed ?? Math.imul(++serial, 2654435761)) ^ shirtColor ^ (pantsColor << 3));
  const pick = (a) => a[Math.floor(R() * a.length)];
  const natural = (asset, region) => info.tints[asset]?.[region] || [0.5, 0.5, 0.5];
  const elder = age === "elder";
  const mods = [], tints = {}, cloth = {};
  const shirt = clothColor(shirtColor, gang ? 0.85 : 0.6), pants = clothColor(pantsColor, 0.5, 0.42);
  const wear = (region, name, color) => { mods.push(name); if (color) tints[region] = color; };
  const shoe = (name, asset, color) => wear("shoes", name, color || natural(asset, "shoes"));
  let hair = null, beard = 0, hat = false;

  if (!f) {
    const jeans = () => wear("bottom", "bot_jeans_m0", pick(BLUES));
    const slacks = (c) => wear("bottom", R() < 0.5 ? "bot_wool_m0" : "bot_suitpants_m0", c || pants);
    const style = police ? "police" : player ? (o.style || "player") : job === "worker" ? "worker" : job === "office" ? "office" : job === "doctor" ? "doctor" : job === "jogger" ? "jogger" : job === "rider" ? "rider" : gang ? "gang"
      : elder ? pick(["kurta", "kurta", "sweater", "plain", "check"]) : pick(["tee", "tee", "check", "check", "plain", "plain", "polo", "polo", "logo", "kurta", "puffer", "denim", "sweater"]);
    switch (style) {
      case "police": case "sheriff":
        wear("top", "top_pinstripe_m0", clothColor(shirtColor, 0.8)); cloth.top = "shirt_plain";
        wear("bottom", "bot_cargo_m0", clothColor(pantsColor, 0.6)); shoe("shoe_boot", "toigo_ankle_boots_male", [0.016, 0.016, 0.018]);
        mods.push("x_armor", "x_belt", "x_policecap"); tints.acc = clothColor(shirtColor, 0.7); tints.acc2 = [0.018, 0.019, 0.022]; hat = true;
        break;
      case "suit": case "office":
        if (R() < 0.5) wear("top", "top_suit_m0", clothColor(shirtColor, 0.35, 0.2)); else wear("top", "top_suit3_m0", clothColor(shirtColor, 0.35, 0.2));
        wear("bottom", "bot_suitpants_m0", clothColor(pantsColor, 0.35, 0.2)); shoe("shoe_dress", "shoes03", [0.030, 0.020, 0.015]);
        break;
      case "worker":
        mods.push("full_worker_m0", "x_hardhat"); tints.top = clothColor(WHITE); tints.bottom = clothColor(pantsColor, 0.7);
        if (R() < 0.7) { mods.push("x_hivis"); tints.acc = pick([[0.62, 0.70, 0.05], [0.85, 0.22, 0.02]]); } else tints.acc = [0.75, 0.50, 0.03];
        shoe("shoe_boot", "toigo_ankle_boots_male"); hat = true;
        break;
      case "doctor":
        wear("top", "top_labcoat_m0", [0.74, 0.75, 0.76]); wear("bottom", "bot_suitpants_m0", pants); shoe("shoe_oxford", "shoes04");
        break;
      case "jogger":
        wear("top", "top_tee_m0", shirt); wear("bottom", "bot_wool_m0", clothColor(pantsColor, 0.4, 0.3)); shoe("shoe_runner", "shoes06");
        break;
      case "rider":
        wear("top", "top_puffer_m0", pick([[0.022, 0.023, 0.026], [0.10, 0.03, 0.025], shirt])); jeans(); shoe("shoe_boot", "toigo_ankle_boots_male"); mods.push("x_helmet"); tints.acc = pick([[0.03, 0.03, 0.035], [0.45, 0.03, 0.02], [0.60, 0.60, 0.62], shirt]); hat = true;
        break;
      case "gang":
        wear("top", R() < 0.5 ? "top_tee_m0" : "top_teelogo_m0", shirt); if (R() < 0.6) jeans(); else wear("bottom", "bot_cargo_m0", pants); shoe("shoe_hiker", "shoes02");
        if (R() < 0.55) { mods.push("x_cap"); tints.acc = shirt; hat = true; } beard = 0.6;
        break;
      case "player": case "adventurer":
        wear("top", "top_puffer_m0", clothColor(o.jacket ?? 0x4a5236, 0.8)); wear("bottom", "bot_jeans_m0", BLUES[1]); shoe("shoe_boot", "toigo_ankle_boots_male", [0.085, 0.052, 0.030]);
        break;
      case "kurta":
        wear("top", "top_kurta_m0", pick([shirt, clothColor(WHITE), [0.55, 0.47, 0.34], [0.30, 0.36, 0.42]])); cloth.top = "shirt_plain"; wear("bottom", "bot_suitpants_m0", R() < 0.7 ? clothColor(WHITE) : pants); shoe("shoe_brogue", "shoes01");
        if (elder ? R() < 0.45 : R() < 0.18) { mods.push("x_turban"); tints.acc = pick([[0.62, 0.20, 0.03], [0.50, 0.05, 0.04], clothColor(WHITE), [0.05, 0.10, 0.28]]); hat = true; beard = 0.9; }
        break;
      case "check": wear("top", "top_pinstripe_m0", shirt); cloth.top = "shirt_check"; R() < 0.7 ? jeans() : slacks(); shoe("shoe_sneaker", "shoes05"); break;
      case "plain": wear("top", "top_pinstripe_m0", R() < 0.4 ? pick([clothColor(WHITE), [0.42, 0.52, 0.66], [0.62, 0.50, 0.48]]) : shirt); if (R() < 0.75) cloth.top = "shirt_plain"; slacks(R() < 0.4 ? clothColor(KHAKI) : pants); shoe(R() < 0.5 ? "shoe_oxford" : "shoe_brogue", R() < 0.5 ? "shoes04" : "shoes01"); break;
      case "polo": wear("top", "top_polo_m0", shirt); R() < 0.5 ? wear("bottom", "bot_cargo_m0", clothColor(KHAKI)) : jeans(); shoe("shoe_sneaker", "shoes05"); break;
      case "puffer": wear("top", "top_puffer_m0", shirt); jeans(); shoe("shoe_hiker", "shoes02"); break;
      case "denim": mods.push("full_denim_m0"); tints.top = pick(BLUES); shoe("shoe_boot", "toigo_ankle_boots_male"); break;
      case "sweater": wear("top", "top_sweater_m0", shirt); slacks(); shoe("shoe_brogue", "shoes01"); break;
      case "logo": wear("top", "top_teelogo_m0", shirt); jeans(); shoe("shoe_runner", "shoes06"); break;
      default: wear("top", "top_tee_m0", shirt); jeans(); shoe("shoe_sneaker", "shoes05");
    }
    if (!hat) hair = elder ? pick(["hair_short04", "hair_short01", "hair_short03", null]) : player ? "hair_hero" : pick(M_HAIR);
    else if (R() < 0.6) hair = null;
    if (!police && !player && !hat && !beard && R() < (elder ? 0.4 : 0.22)) beard = R();
    if (beard > 0.35 && R() < 0.75) mods.push("hair_beard"); 
  } else {
    const jeans = () => wear("bottom", "bot_fjeans_f0", pick(BLUES));
    const style = job === "office" ? "office" : job === "doctor" ? "office" : job === "jogger" ? "jogger" : gang ? "tee"
      : elder ? pick(["sari", "sari", "salwar", "blouse"]) : pick(["tee", "tee", "blouse", "print", "salwar", "salwar", "sari", "tank", "skirt", "dress", "shift", "flapper"]);
    switch (style) {
      case "office": if (R() < 0.6) { wear("top", "top_fsuit_f0", clothColor(shirtColor, 0.35, 0.25)); wear("bottom", "bot_fsuitpants_f0", clothColor(pantsColor, 0.35, 0.2)); } else { wear("top", "top_fblouse_f0", clothColor(WHITE)); cloth.top = "blouse_plain"; wear("bottom", "bot_fskirt_f0", pants); } shoe("shoe_fflat", "toigo_ballet_flats", [0.03, 0.025, 0.025]); break;
      case "jogger": wear("top", "top_fsport_f0", shirt); wear("bottom", "bot_flegg_f0", clothColor(pantsColor, 0.4, 0.2)); shoe("shoe_frunner", "shoes06"); break;
      case "sari": mods.push("full_sari_f0"); tints.top = clothColor(pantsColor, 0.9); tints.bottom = pick([shirt, [0.42, 0.03, 0.06], [0.05, 0.22, 0.20], [0.55, 0.20, 0.02], [0.20, 0.05, 0.28], [0.02, 0.08, 0.26]]); shoe("shoe_fflat", "toigo_ballet_flats", [0.20, 0.12, 0.06]); break;
      case "salwar": mods.push("full_tunic_f0", R() < 0.6 ? "bot_flegg_f0" : "bot_fsuitpants_f0"); tints.top = shirt; tints.bottom = R() < 0.5 ? clothColor(WHITE) : pants; if (R() < 0.75) { mods.push("x_dupatta"); tints.acc = tints.bottom; } shoe("shoe_fflat", "toigo_ballet_flats", [0.20, 0.12, 0.06]); break;
      case "print": case "blouse": wear("top", "top_fblouse_f0", shirt); cloth.top = style === "print" ? "blouse_print" : "blouse_plain"; R() < 0.5 ? jeans() : wear("bottom", "bot_fsuitpants_f0", pants); shoe("shoe_fflat", "toigo_ballet_flats", [0.05, 0.035, 0.03]); break;
      case "tank": wear("top", R() < 0.5 ? "top_ftank_f0" : "top_fcami_f0", shirt); R() < 0.4 ? wear("bottom", "bot_fshorts_f0", pick(BLUES)) : jeans(); shoe("shoe_fsneaker", "shoes05"); break;
      case "skirt": wear("top", "top_ftank_f0", shirt); wear("bottom", "bot_longskirt_f0", natural("toigo_long_full_skirt", "bottom")); shoe("shoe_fflat", "toigo_ballet_flats", [0.05, 0.035, 0.03]); break;
      case "dress": mods.push("full_dress_f0"); tints.top = natural("toigo_camisole_dress_with_full_skirt", "top"); shoe("shoe_fflat", "toigo_ballet_flats"); break;
      case "shift": mods.push("full_shift_f0"); tints.top = shirt; shoe("shoe_fmj", "toigo_mj_cloth_shoes"); break;
      case "flapper": mods.push("full_flapper_f0"); tints.top = natural("aethelraed_flapper_dress", "top"); shoe("shoe_fflat", "toigo_ballet_flats"); break;
      default: wear("top", "top_fteelogo_f0", shirt); jeans(); shoe("shoe_fsneaker", "shoes05");
    }
    hair = elder ? pick(["hair_bun", "hair_bun", "hair_braid"]) : job === "jogger" ? "hair_pony" : pick(F_HAIR);
  }

  // face
  const albedo = skinAlbedo(skinColor), dark = albedo[0] < 0.13, light = albedo[0] > 0.42;
  let head, skin;
  if (f) { head = elder ? "hf6" : dark ? "hf3" : light && R() < 0.4 ? "hf4" : pick(["hf0", "hf1", "hf2", "hf5", "hf7"]); skin = elder ? "sf5" : dark ? "sf3" : head === "hf4" ? "sf1" : head === "hf5" ? "sf4" : light ? pick(["sf0", "sf2"]) : pick(["sf0", "sf1", "sf4"]); }
  else if (player) { head = "hm10"; skin = "sm8"; }
  else { head = elder ? "hm6" : dark ? "hm4" : light && R() < 0.35 ? "hm7" : pick(["hm0", "hm1", "hm2", "hm3", "hm5", "hm8", "hm9"]); skin = elder ? "sm6" : dark ? (beard > 0.3 ? "sm5" : "sm4") : beard > 0.35 ? "sm3" : head === "hm7" ? "sm1" : police ? pick(["sm7", "sm0", "sm7", "sm2"]) : pick(["sm0", "sm1", "sm2", "sm7", "sm7", "sm3"]); }
  mods.unshift(head);
  if (hair) mods.push(hair);
  if (hasGlasses && !player && !(mods.includes("x_helmet"))) { mods.push(R() < 0.6 ? "x_glasses" : R() < 0.5 && !elder ? "x_shades" : "x_round"); if (!tints.acc) tints.acc = [0.02, 0.02, 0.022]; }
  _c.set(hairColor);
  const hl = elder ? 0.30 + R() * 0.25 : 0;
  tints.skin = player ? [0.335, 0.196, 0.128] : albedo; // the hero of the posters: warm brown
  // hair is dark in this city; keep a hint of the requested colour
  tints.hair = elder ? [hl, hl * 0.97, hl * 0.92] : [Math.min(0.16, _c.r * 0.55 + 0.006), Math.min(0.10, _c.g * 0.50 + 0.005), Math.min(0.07, _c.b * 0.45 + 0.004)];
  if (player) tints.hair = [0.024, 0.020, 0.018];
  // build: slim .. heavy
  const fat = player ? 1.0 : police ? 1.02 + R() * 0.05 : head === "hm8" || head === "hf7" ? 1.14 + R() * 0.08 : 0.95 + R() * R() * 0.17;
  return { sex: f ? "f" : "m", mods, tints, cloth, skin, fat };
}
