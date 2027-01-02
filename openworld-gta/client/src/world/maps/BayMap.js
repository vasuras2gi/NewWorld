// =====================================================================================
//  BAYVIEW — the second world (3000m x 3000m, origin = Bayview Central)
//
//                               N (-z)
//     ┌───────────────────────────────────────────────────────────────┐
//     │  SILVERPEAK RANGE  · Pinecrest · Highmoor · Cloudrest · Stonebrook │
//     │  FROSTVALE (snow) │  CREST HILLS + lake  │  hills east · Sakura    │
//     │ ~~~~~ NORTH CANAL (z≈-460) from the river to the east coast ~~~~~ │
//     │ WESTWOOD │ NEON     ║S  BAYVIEW CENTRAL      │ PORT OF BAYVIEW     │
//     │ FOREST   │ QUARTER  ║I  (ring highway)       │ (docks, cranes)     │
//     │ Nordic   │          ║L                       │                     │
//     │          │ SOUTHSHORE ╚═╗ bay promenade       │                     │
//     │ AIRPORT  │ SUBURBS      ║  ~~~ CORAL BAY ~~~ │ FAVELA HEIGHTS      │
//     │ (Phase 2)│ ═════════════╩══ BAY BRIDGE ══════│ Santorini cliffs    │
//     └──────────────────────────────── ocean ────────────────────────────┘
//                               S (+z)
//  Everything here is data + pure functions: Terrain.js / RoadNetwork.js pick it up when the
//  player chose this map on the start screen (localStorage "ow_map" = "bay").
// =====================================================================================

const ss = (a, b, x) => {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

export const BAY_NAME = "SAGARPUR";

// ------------------------------------------------------------------ coastline
export const BAY = { cx: 250, cz: 960, rx: 620, rz: 440 }; // Coral Bay (ellipse, opens to the southern ocean)
// carried over from the first world, replanned for Bayview (all boxes are chunk-aligned, 72 m chunks)
export const MEERUT_BOX = { x: -845, z: 645, hx: 140, hz: 150 };           // RANGPUR - SADAR BAZAAR (old market quarter in Southshore)
export const DESERT_BOX = { x0: -720, x1: -432, z0: 792, z1: 1296 };       // SUNSTRIP casino city between the airport and the bay
export const JUNGLE_BOX = { x0: 216, x1: 504, z0: -864, z1: -540 };        // EMERALD JUNGLE & stilt-hut villages in the Crest Hills
export const TEMPLE_CHUNK = { cx: 4, cz: -11 };                            // jungle temple pyramid
// elevated metro: one line from the east pier to the airport (the builder snaps stations onto the path)
export const METRO = {
  name: "SAGAR METRO",
  color: 0x2563eb,
  cornerR: 60,
  path: [[1290, -200], [-1000, -200], [-1000, 812], [-1160, 812]],
  stations: [
    { name: "PURVI GHAT", x: 1230, z: -200 },
    { name: "SAGARPUR BANDARGAH", x: 860, z: -200 },
    { name: "BANDARGAH GATE", x: 480, z: -200 },
    { name: "SAGARPUR CENTRAL", x: 0, z: -200 },
    { name: "NADI GHAT", x: -440, z: -200 },
    { name: "NAYA SHEHAR", x: -850, z: -200 },
    { name: "NAYA SHEHAR SOUTH", x: -1000, z: 130 },
    { name: "NADI KINARE", x: -1000, z: 400 },
    { name: "SADAR BAZAAR", x: -1000, z: 640 },
    { name: "SAGARPUR AIRPORT", x: -1110, z: 812 },
  ],
};
export function metroStationAt(x, z) {
  for (const s of METRO.stations) if (Math.hypot(x - s.x, z - s.z) < 70) return s.name + " METRO";
  return null;
}
export const AIRPORT = { x0: -1290, x1: -780, z0: 820, z1: 1220, y: 1.0 }; // reclaimed land (built in phase 2)

// signed distance to the shore in metres (positive = land)
export function landSdf(x, z) {
  const edge = Math.max(Math.abs(x), Math.abs(z));
  const wob = 38 * Math.sin(x * 0.004 + 1.3) + 26 * Math.sin(z * 0.0053 + 0.4) + 14 * Math.sin((x + z) * 0.011);
  let sdf = 1385 + wob - edge;
  // the bay: an ellipse cut into the south coast
  const ex = (x - BAY.cx) / BAY.rx, ez = (z - BAY.cz) / BAY.rz;
  const e = Math.sqrt(ex * ex + ez * ez);
  const bw = 16 * Math.sin(x * 0.013 + 0.7) + 10 * Math.sin(z * 0.021);
  sdf = Math.min(sdf, (e - 1) * Math.min(BAY.rx, BAY.rz) + bw);
  // reclaimed airport platform always stays land
  const ab = Math.max(AIRPORT.x0 - x, x - AIRPORT.x1, AIRPORT.z0 - z, z - AIRPORT.z1);
  sdf = Math.max(sdf, 40 - Math.max(0, ab));
  return sdf;
}

export function isBeachAt(x, z) {
  const s = landSdf(x, z);
  return s < 45 && !(x > AIRPORT.x0 - 30 && x < AIRPORT.x1 + 30 && z > AIRPORT.z0 - 30 && z < AIRPORT.z1 + 30);
}

// ------------------------------------------------------------------ rivers / canal / lake
export const RIVER_WATER_Y = -1.0;
// Silver River: springs in the Silverpeak range, runs south past Bayview Central's west side and bends
// east into the bay.  x = f(z)
const silverCenter = (z) => -520 + 60 * Math.sin(z * 0.004) + 25 * Math.sin(z * 0.011) + 220 * ss(300, 820, z);
const silverSlope = (z) => {
  const e = 1.5;
  return (silverCenter(z + e) - silverCenter(z - e)) / (2 * e);
};
// North Canal: leaves the river and runs east to the sea.  z = g(x)
const canalCenter = (x) => -462 + 25 * Math.sin(x * 0.006) + 10 * Math.sin(x * 0.017);
const canalSlope = (x) => 25 * 0.006 * Math.cos(x * 0.006) + 10 * 0.017 * Math.cos(x * 0.017);

export const RIVERS = [
  { id: "silver", axis: "z", center: silverCenter, slope: silverSlope, half: (z) => 18 + 4 * Math.sin(z * 0.008), t0: -1250, t1: 860, springFade: 90 },
  { id: "canal", axis: "x", center: canalCenter, slope: canalSlope, half: () => 12, t0: -560, t1: 1395, springFade: 0 },
];
// RANGPUR: the old Indian city around Sadar Bazaar. ew: [z, half width with pavement, x from, x to], ns: [x, half, z from, z to]
export const RANGPUR = {
  id: "rangpur", name: "RANGPUR", seed: 0x52414e47, towers: 9, enter: 4, shrines: 5,
  x0: -1150, x1: -434, z0: 434, z1: 790,
  ew: [...[520, 640, 760].map((z) => [z, 7.5, -1060, -480]), ...[470, 580].map((z) => [z, 3.7, -1060, -480]), [700, 3.7, -1060, -628], [700, 3.7, -572, -480], ...[560, 725].map((z) => [z, 3.7, -985, -715])],
  ns: [...[-700, -850, -1000].map((x) => [x, 7.5, 430, 820]), ...[-930, -770].map((x) => [x, 3.7, 500, 790]), [-530, 3.7, 470, 760], [-665, 3.7, 470, 760]],
};
const inBox = (c, x, z) => x > c.x0 && x < c.x1 && z > c.z0 && z < c.z1;
export const inRangpur = (x, z) => inBox(RANGPUR, x, z);
// Mixed cities: a chowk with a monument and tall blocks in the middle, bazaar rows along the roads, a basti in two
// corners and a quarter of town houses in the other two. The ground under them is levelled (see Terrain).
export const MIX_CITIES = [
  {
    id: "shergarh", name: "SHERGARH", seed: 0x53484552, monument: "charminar", towers: 9, enter: 3, shrines: 4,
    x0: -216, x1: 144, z0: -864, z1: -576, level: 5,
    ew: [[-720, 7.5, -216, 144], ...[-842, -780, -655, -602].map((z) => [z, 3.7, -200, 128])],
    ns: [[0, 7.5, -880, -576], [-144, 7.5, -842, -566], ...[-200, -72, 64, 128].map((x) => [x, 3.7, -842, -602])],
  },
  {
    id: "mirzaganj", name: "MIRZAGANJ", seed: 0x4d49525a, monument: "hawamahal", towers: 8, enter: 3, shrines: 4,
    x0: 864, x1: 1224, z0: -864, z1: -576, level: 6,
    ew: [[-720, 7.5, 800, 1180], ...[-842, -780, -655, -602].map((z) => [z, 3.7, 885, 1180])],
    ns: [[960, 7.5, -842, -576], [1116, 7.5, -842, -602], ...[885, 1038, 1180].map((x) => [x, 3.7, -842, -602])],
  },
];
for (const c of MIX_CITIES) { c.x = (c.x0 + c.x1) / 2; c.z = (c.z0 + c.z1) / 2; c.hx = (c.x1 - c.x0) / 2; c.hz = (c.z1 - c.z0) / 2; }
export const CITIES = [RANGPUR, ...MIX_CITIES];
export const cityAt = (x, z) => CITIES.find((c) => inBox(c, x, z)) || null;
/** Which part of a mixed city this is: "chowk", "bazaar", "basti" or "town" (Rangpur is all bazaar). */
export function cityZone(c, x, z) {
  if (!c.monument) return "bazaar";
  const u = (x - c.x) / c.hx, v = (z - c.z) / c.hz;
  if (Math.hypot(u, v) < 0.42) return "chowk";
  return Math.abs(u) > 0.34 && Math.abs(v) > 0.2 ? (u * v > 0 ? "basti" : "town") : "bazaar";
}
export const LAKES = [{ x: 650, z: -700, r: 105, level: -0.1 }];

// ------------------------------------------------------------------ settlements
export const MOUNTAIN_TOWNS = [
  { id: "pinecrest", name: "DEVDAR GAON", x: -760, z: -1130, r: 95 },
  { id: "highmoor", name: "UNCHAGAON", x: -150, z: -1240, r: 95 },
  { id: "cloudrest", name: "BADALPUR", x: 420, z: -1180, r: 85 },
  { id: "stonebrook", name: "PATTHARKOT", x: 980, z: -1090, r: 95 },
];
// themed towns: 3x3 chunks each, centred on a chunk centre (36 + 72k)
export const TOWNS = [
  { id: "santorini", name: "NEELGARH", theme: "santorini", x: 1188, z: 1188, hx: 108, hz: 108, ground: [0.74, 0.70, 0.60] },
  { id: "nordic", name: "LAKDI GAON", theme: "nordic", x: -1188, z: -108, hx: 108, hz: 108, ground: [0.40, 0.55, 0.30] },
  { id: "westgulch", name: "CHAMBAL GAON", theme: "westgulch", x: -396, z: -756, hx: 108, hz: 108, ground: [0.85, 0.70, 0.46] },
  { id: "souk", name: "SONAGARH MANDI", theme: "souk", x: -612, z: -756, hx: 108, hz: 108, ground: [0.86, 0.72, 0.50] },
];

export const DISTRICT_NAMES = {
  town: "TOWN",
  alptown: "MOUNTAIN TOWN",
  downtown: "SAGARPUR CENTRAL",
  monument: "AZAD CHOWK",
  mall: "SAGARPUR GALLERIA",
  civic: "NAGAR NIGAM",
  park: "GANDHI PARK",
  cyberpunk: "NAYA SHEHAR",
  industrial: "SAGARPUR BANDARGAH",
  grove: "NADI KINARE",
  slums: "PAHADI BASTI",
  hills: "SHIVALIK HILLS",
  mountains: "HIMGIRI RANGE",
  frost: "BARFGAON",
  forest: "PASHCHIM VAN",
  airport: "SAGARPUR INTERNATIONAL AIRPORT",
  coast: "SAGAR KINARA",
  ocean: "SAGAR KHADI",
  meerut: "RANGPUR CITY",
  desert: "SONAPUR CASINO CITY",
  jungle: "HARA JUNGLE & KHANDAHAR",
};

export function areaName(x, z) {
  const ms = metroStationAt(x, z);
  if (ms) return ms;
  if (Math.abs(z - 480) < 60 && x > -150 && x < 650) return "MARINE DRIVE";
  if (Math.abs(z - 952) < 40 && x > -440 && x < 940) return "SAGAR SETU";
  const mx = x - MEERUT_BOX.x, mz = z - MEERUT_BOX.z;
  if (Math.abs(mx) < MEERUT_BOX.hx && Math.abs(mz) < MEERUT_BOX.hz) {
    if (Math.hypot(mx - 35, mz + 40) < 40) return "GHANTAGHAR CHOWK";
    if (Math.hypot(mx - 120, mz - 35) < 30) return "SURYA SAROVAR";
    if (mx > 80) return "STATION ROAD";
    if (mx < -85) return "PURANI GALI";
    if (mz < -80) return "SADAR BAZAAR";
    return "MANDI BAZAAR";
  }
  const mix = MIX_CITIES.find((c) => inBox(c, x, z));
  if (mix) return `${mix.name} - ${{ chowk: mix.monument === "charminar" ? "CHARMINAR CHOWK" : "HAWA MAHAL CHOWK", bazaar: "BADA BAZAAR", basti: "NAYI BASTI", town: "MODEL TOWN" }[cityZone(mix, x, z)]}`;
  if (inRangpur(x, z)) return z < 500 ? "RANGPUR - CIVIL LINES" : x > -690 ? "RANGPUR - NADI PAAR" : x < -985 ? "RANGPUR - STATION MOHALLA" : "RANGPUR - PURANA SHEHAR";
  return null;
}

// ------------------------------------------------------------------ terrain (before towns / plateaus / corridors / rivers)
export function baseTerrain(x, z) {
  let h = 0;
  // Silverpeak range (north band, higher and craggier in the west)
  const nBlend = ss(-880, -1020, z);
  if (nBlend > 0.001) {
    const ridge1 = Math.abs(Math.sin(x * 0.008 + z * 0.005)) * 42;
    const ridge2 = Math.abs(Math.cos(x * 0.013 - z * 0.012)) * 26;
    const detail = Math.sin(x * 0.028) * Math.cos(z * 0.028) * 6.0;
    const west = 1 + 0.35 * ss(-300, -1100, x);
    h = Math.max(h, (14 + ridge1 + ridge2 + detail) * west * nBlend);
  }
  // Crest Hills / Frostvale rolling ridges north of the canal
  if (z < -480) {
    const b = ss(-480, -580, z);
    const ridge = 6.5 + Math.sin(x * 0.014) * 3.8 + Math.cos(z * 0.016) * 2.8 + Math.sin((x + z) * 0.009) * 2.2;
    h = Math.max(h, Math.max(0, ridge * b));
  }
  // Westwood forest swell
  if (x < -1120) h = Math.max(h, (3 + Math.sin(x * 0.02) * 2 + Math.cos(z * 0.017) * 2) * ss(-1120, -1220, x));
  // Favela Heights: one big terraced hill on the south-east peninsula
  if (z > 440 && x > 940) {
    const b = ss(440, 560, z) * ss(940, 1110, x);
    const dd = Math.hypot(x - 1215, z - 900);
    const hill = 30 * Math.exp(-(dd * dd) / (2 * 240 * 240));
    const tq = hill / 2.4, tf = Math.floor(tq);
    const terr = (tf + ss(0.1, 1.0, tq - tf)) * 2.4 * 0.45 + hill * 0.55;
    h = Math.max(h, terr * b);
  }
  // Emerald jungle: undulating mounds + a levelled temple plateau
  {
    const jd = Math.max(JUNGLE_BOX.x0 - x, x - JUNGLE_BOX.x1, JUNGLE_BOX.z0 - z, z - JUNGLE_BOX.z1);
    if (jd < 50) {
      const b = 1 - ss(0, 50, jd);
      const mounds = 5.5 + Math.sin(x * 0.016) * 3.6 + Math.cos(z * 0.019) * 3.2 + Math.sin((x - z) * 0.011) * 2.2;
      h = h + (Math.max(h, mounds) - h) * b;
      const td = Math.hypot(x - (TEMPLE_CHUNK.cx + 0.5) * 72, z - (TEMPLE_CHUNK.cz + 0.5) * 72);
      if (td < 70) h = h + (9 - h) * (1 - ss(32, 70, td));
    }
  }
  // Sunstrip dunes: soft sand swells (the boulevards are levelled by their road corridors)
  {
    const dd = Math.max(DESERT_BOX.x0 - x, x - DESERT_BOX.x1, DESERT_BOX.z0 - z, z - DESERT_BOX.z1);
    if (dd < 40) {
      const b = 1 - ss(0, 40, dd);
      const dune = 1.2 * Math.sin(x * 0.021 + z * 0.012) + 0.9 * Math.sin(z * 0.031 - x * 0.011) + 0.5 * Math.sin(x * 0.07) * Math.cos(z * 0.06);
      h = h + (Math.max(0.5, 1.6 + dune) - h) * b;
    }
  }
  // lake bowl in Crest Hills
  for (const L of LAKES) {
    const d = Math.hypot(x - L.x, z - L.z);
    if (d < L.r + 80) {
      h = h + (1.2 - h) * ss(L.r + 80, L.r + 30, d);
      h -= 3.2 * (1 - ss(L.r * 0.4, L.r, d));
    }
  }
  // Frostvale: a levelled shelf so the town streets are flat and the roads meet it without a cliff
  {
    const fd = Math.hypot(x + 860, z + 700);
    if (fd < 270) h = h + (12 - h) * (1 - ss(150, 270, fd));
  }
  // airport platform: dead flat
  {
    const ab = Math.max(AIRPORT.x0 - x, x - AIRPORT.x1, AIRPORT.z0 - z, z - AIRPORT.z1);
    if (ab < 40) h = h + (AIRPORT.y - h) * (1 - ss(0, 40, ab));
  }
  // coast: beaches slope gently into the sea (gives the water shader real shallows)
  const sdf = landSdf(x, z);
  if (sdf < 90) {
    const beach = Math.min(h, 0.4);
    h = h + (beach - h) * (1 - ss(20, 90, sdf));
    if (sdf < 0) h = h + (-7 - h) * ss(0, -160, sdf);
  }
  return h;
}

// ------------------------------------------------------------------ districts (towns / mountain towns are checked by Terrain first)
export function district(cx, cz, wx, wz, cs) {
  // ocean only when the whole chunk is water; any chunk touching land is coast (it builds ground)
  const h = cs * 0.5;
  const s0 = landSdf(wx, wz);
  const sMax = Math.max(s0, landSdf(wx - h, wz - h), landSdf(wx + h, wz - h), landSdf(wx - h, wz + h), landSdf(wx + h, wz + h));
  if (sMax < -12) return "ocean";
  if (wx > AIRPORT.x0 - 20 && wx < AIRPORT.x1 + 20 && wz > AIRPORT.z0 - 20 && wz < AIRPORT.z1 + 20) return "airport";
  if (s0 < 55) return "coast";

  if (wx > DESERT_BOX.x0 && wx < DESERT_BOX.x1 && wz > DESERT_BOX.z0 && wz < DESERT_BOX.z1) return "desert";
  if (wx > JUNGLE_BOX.x0 && wx < JUNGLE_BOX.x1 && wz > JUNGLE_BOX.z0 && wz < JUNGLE_BOX.z1) return "jungle";

  if (wz < -880) return "mountains";
  if (wz < -540) return wx < -650 ? "frost" : "hills";
  if (wx < -1120) return "forest";

  // Bayview Central landmarks (same chunks as the classic core)
  if (cx === 0 && cz === 2) return "monument";
  if (cx === 0 && cz === 1) return "park";
  if (cx === -1 && cz === 0) return "mall";
  if (cx === 1 && cz === 0) return "civic";

  if (wz >= 440) {
    if (wx > 860) return "slums";
    return "grove"; // Southshore suburbs + bay-side neighbourhoods
  }
  if (wx < -640) return "cyberpunk";
  if (wx < -380) return "grove"; // riverside
  if (wx > 420) return "industrial";
  if (wz > 330) return "grove"; // waterfront blocks between the ring and the promenade
  if (wz < -420) return "grove";
  return "downtown";
}

// ------------------------------------------------------------------ gameplay anchors
export const GANG_TURFS = [
  { id: "t_slums", gang: "crimson", x: 1130, z: 700, r: 46, name: "CRIMSON KINGS - BASTI TURF" },
  { id: "t_harbor", gang: "azure", x: 760, z: 60, r: 46, name: "AZURE WOLVES - PORT TURF" },
  { id: "t_neon", gang: "violet", x: -850, z: 70, r: 46, name: "VIOLET SYNDICATE - NAYA SHEHAR TURF" },
  { id: "t_desert", gang: "gold", x: -580, z: 1000, r: 46, name: "GOLD CARTEL - SONAPUR TURF" },
  { id: "t_bazaar", gang: "viper", x: -815, z: 600, r: 46, name: "VERDANT VIPERS - BAZAAR TURF" },
];

// cheat-menu teleports: [x, z, label]
export const TELEPORTS = {
  TPDOWNTOWN: [0, 35, "SAGARPUR CENTRAL"],
  TPSLUMS: [1130, 700, "PAHADI BASTI"],
  TPHARBOR: [760, 60, "SAGARPUR BANDARGAH"],
  TPNEON: [-850, 70, "NAYA SHEHAR"],
  TPDESERT: [-580, 1000, "SONAPUR CASINO CITY"],
  TPJUNGLE: [340, -690, "HARA JUNGLE"],
  TPFROST: [-860, -700, "BARFGAON"],
  TPTOWN: [-760, -1130, "DEVDAR GAON"],
  TPMOUNTAIN: [-40, -980, "HIMGIRI PASS"],
  TPLAKE: [500, -700, "NEEL JHEEL"],
  TPRIVER: [-520, 64, "CHANDI NADI PUL"],
  TPBAZAAR: [-822, 594, "SADAR BAZAAR"],
  TPSHERGARH: [-36, -706, "SHERGARH"],
  TPMIRZAGANJ: [1000, -707, "MIRZAGANJ"],
  TPRANGPUR: [-700, 612, "RANGPUR CITY"],
  TPPROMENADE: [250, 470, "MARINE DRIVE"],
  TPAIRPORT: [-1110, 850, "SAGARPUR AIRPORT"],
  TPMETRO: [0, -200, "SAGARPUR CENTRAL METRO"],
  TPGULCH: [-396, -756, "CHAMBAL GAON"],
  TPSOUK: [-612, -756, "SONAGARH MANDI"],
};

// businesses: [kind, name, x, z]
export const BUSINESS_SPOTS = [
  ["house", "GANDHI PARK APARTMENT", -231.4, 150], ["hotel", "SAGARPUR GRAND HOTEL", 180, 180], ["bank", "SAGARPUR CENTRAL BANK", -180, -60],
  ["club", "MARINE DRIVE CLUB", 150, 470], ["shop", "CHOWPATTY STALL", 350, 470],
  ["club", "RANGEEN RAATEIN", -775, 100], ["dealer", "ALLEY DEALER", -925, -100], ["house", "UNCHI ATARI", -775, -100], ["shop", "RAAT BAZAAR", -925, 100], ["bank", "NAYA SHEHAR SAHKARI BANK", -1075, 100],
  ["warehouse", "GHAT NO.7 GODOWN", 660, 100], ["buyer", "DOCK SMUGGLER", 660, -100], ["chop", "BANDARGAH MOTORS", 1060, 100], ["shop", "BANDARGAH STORE", 860, -100],
  ["dealer", "BASTI DEALER", 1130, 700], ["house", "BASTI HOUSE", 1146, 717], ["fence", "HILL FENCE", 1114, 682],
  ["house", "NADI KINARE HOUSE", -775, 580], ["gunshop", "NADI KINARE ARMS", -925, 700], ["buyer", "NADI KINARE CAR BUYER", -775, 700],
  ["hotel", "BARFGAON LODGE", -860, -700], ["house", "SNOW CABIN", -845, -720],
  ["house", "SHIVALIK VILLA", 450, -640], ["warehouse", "CARGO HANGAR", -850, 960],
  ["hotel", "SONAPUR CASINO HOTEL", -640, 900], ["bank", "SONAPUR BANK", -520, 900], ["club", "LUCKY 7 TEEN PATTI", -640, 1060], ["house", "DESERT VILLA", -520, 1060],
  ["buyer", "SETH JI BUYER", -640, 1190], ["gunshop", "DESERT ARMS", -520, 1190],
  ["shop", "SADAR BAZAAR SPORTS HOUSE", -880, 590], ["bank", "RANGPUR CENTRAL BANK", -800, 680], ["hotel", "HOTEL GHANTAGHAR INN", -900, 700],
  ["buyer", "GALI NO.4 BUYER", -950, 600], ["gunshop", "STATION ARMS", -760, 590],
  ["dealer", "JUNGLE LAB", 300, -700], ["warehouse", "JUNGLE STASH", 330, -660],
];

// ------------------------------------------------------------------ roads
// rn: RoadNetwork (splineRoad / lineRoad / buildRoadFromStations / buildGullyNetwork... ), H: helpers from RoadNetwork.js
export function buildBayRoads(rn, junctions, H) {
  const hw = { width: 20.0, sidewalkW: 1.8, hasDivider: true, hasSideWalls: false, variant: "highway", junctions };
  const av = (w = 13.0) => ({ width: w, sidewalkW: 1.5, hasDivider: false, hasSideWalls: false, variant: "avenue", junctions });
  const tr = (w = 7.5, variant = "dirt") => ({ width: w, sidewalkW: 0.4, hasDivider: false, hasSideWalls: false, variant, junctions });
  const g = (name) => ({ width: 6.0, sidewalkW: 0.7, hasDivider: false, hasSideWalls: false, variant: "gully", junctions, name });

  // a street of Rangpur, with a station on every edge of the streets it crosses: pavement, kerb and lamps stop there
  const street = (ax, c, a, b, opts) => {
    const kerb = (half) => (half > 5 ? 6 : 3);
    const cuts = CITIES.flatMap((q) => (ax === "x" ? q.ns : q.ew)).filter(([p, , u, v]) => p > a && p < b && c > u - 1 && c < v + 1).map(([p, half]) => [p - kerb(half), p + kerb(half)]);
    const edges = cuts.flat().filter((t) => t > a + 0.5 && t < b - 0.5), at = [a, b, ...edges];
    for (let t = a + 6; t < b - 1; t += 6) if (!edges.some((q) => Math.abs(q - t) < 1.5)) at.push(t);
    at.sort((p, q) => p - q);
    rn.buildRoadFromStations(at.map((t) => (ax === "x" ? { x: t, z: c, tx: 1, tz: 0 } : { x: c, z: t, tx: 0, tz: 1 })), { ...opts, cuts: cuts.map(([p, q]) => (ax === "x" ? [p, q, c - 9, c + 9] : [c - 9, c + 9, p, q])) });
  };

  // mountains first: their graded corridors reshape the terrain the other roads sample
  bayMountainNetwork(rn, junctions);

  // ---------------- HIGHWAYS ----------------
  rn.splineRoad([[340, 60], [520, 66], [700, 40], [880, 60], [1060, 90], [1240, 70], [1340, 70]], { ...hw, name: "hwy_east_port" });
  rn.splineRoad([[-340, 60], [-470, 64], [-600, 52], [-800, 70], [-1000, 56], [-1180, 40], [-1330, 30]], { ...hw, name: "hwy_west_neon" });
  rn.splineRoad([[0, -340], [0, -400], [0, -470], [0, -520], [0, -576]], { ...av(12), name: "hwy_north_crest" });
  // south-west motorway: neon -> Southshore -> airport -> bay bridge
  rn.splineRoad([[-1180, 40], [-1150, 250], [-1100, 450], [-1080, 650], [-1020, 800], [-860, 890], [-640, 930], [-430, 950]], { ...hw, name: "hwy_southwest" });
  // CORAL BAY BRIDGE: 1.36 km elevated deck across the bay mouth
  rn.buildRoadFromStations(H.buildStraightStations(-430, 950, 900, 950, 6.0), {
    name: "coral_bay_bridge", width: 18, sidewalkW: 1.4, closed: false, elevPeak: 14.0,
    rampStart: 0.0, rampTop: 0.1, rampDownStart: 0.9, rampEnd: 1.0,
    hasDivider: true, hasSideWalls: true, isFlyover: true, variant: "highway", junctions,
  });
  // south-east: bridge -> Favela Heights -> port
  rn.splineRoad([[900, 950], [960, 840], [975, 650], [965, 450], [960, 200]], { ...hw, name: "hwy_southeast" });

  // ---------------- BAY PROMENADE (north shore of the bay) ----------------
  rn.splineRoad([[-240, 340], [-260, 420], [-150, 470], [0, 478], [150, 470], [300, 462], [450, 455], [600, 440], [760, 400], [880, 350]], { ...av(14), name: "bay_promenade" });

  // ---------------- NEON QUARTER + SOUTHSHORE: long north-south avenues tie both together ----------------
  [-700, -850, -1000].forEach((x) => street("z", x, -380, 820, { ...av(12), desiFrom: -1e9, name: `neon_ns_${x}` }));
  [-300, -150, 200, 330].forEach((z) => rn.lineRoad(-640, z, -1120, z, { ...av(12), desiFrom: -1e9, name: `neon_ew_${z}` }));
  rn.buildRoadFromStations(H.buildStraightStations(-380, -70, -1120, -70, 6.0), {
    name: "neon_elevated_express", width: 18, sidewalkW: 1.4, closed: false, elevPeak: 10.0,
    rampStart: 0.03, rampTop: 0.14, rampDownStart: 0.86, rampEnd: 0.97,
    hasDivider: true, hasSideWalls: true, isFlyover: true, variant: "avenue", junctions,
  });
  [520, 640, 760].forEach((z) => street("x", z, -1060, -480, { ...av(12), desiFrom: -1e9, name: `southshore_ew_${z}` }));
  // the flyover over Rangpur: from the neon quarter over the roofs down to Station Road
  rn.splineRoad([[-640, 330], [-637, 430], [-618, 540], [-602, 640], [-600, 754]], {
    name: "rangpur_flyover", width: 13, sidewalkW: 0.8, elevPeak: 8.6, rampStart: 0.015, rampTop: 0.2, rampDownStart: 0.84, rampEnd: 0.985,
    hasDivider: true, hasSideWalls: true, isFlyover: true, variant: "avenue", desiFrom: -1e9, crossZ: [470, 520, 580, 640, 700], junctions,
  });

  // ---------------- PORT OF BAYVIEW ----------------
  [-200, -60, 200, 330].forEach((z) => rn.lineRoad(420, z, 1300, z, { ...av(15), name: `port_ew_${z}` }));
  [560, 760, 1160].forEach((x) => rn.lineRoad(x, -250, x, 400, { ...av(15), name: `port_ns_${x}` }));
  // canal crossing up into the eastern hills / Sakura Gardens
  rn.splineRoad([[960, 200], [960, -250], [960, -430], [960, -500], [960, -576]], { ...av(12), name: "port_north_link" });

  // ---------------- FAVELA HEIGHTS: alleys winding up the hill ----------------
  const alleys = [
    [[900, 520], [960, 640], [900, 760], [980, 890], [930, 1010], [1000, 1120]],
    [[1100, 560], [1050, 700], [1150, 810], [1080, 950], [1170, 1060], [1140, 1180]],
    [[900, 700], [1000, 690], [1100, 760], [1220, 740], [1300, 810]],
    [[920, 900], [1020, 960], [1120, 1000], [1240, 980]],
    [[1260, 600], [1230, 760], [1300, 900]],
    [[950, 560], [1080, 640], [1200, 600], [1300, 660]],
  ];
  alleys.forEach((pts, i) => rn.splineRoad(pts, { ...tr(6.4, "gully"), name: `favela_alley_${i}` }));

  // ---------------- NORTH: Crest Hills, lake ring, Frostvale, west coast ----------------
  rn.splineRoad([[144, -720], [200, -712], [290, -690], [380, -690], [500, -700]], { ...av(12), name: "crest_lake_road" });
  {
    const L = LAKES[0], R = L.r + 45, ring = [];
    for (let k = 0; k <= 16; k++) { const a = (k / 16) * Math.PI * 2; ring.push([L.x + Math.cos(a) * R, L.z + Math.sin(a) * R]); }
    rn.splineRoad(ring, { width: 10.5, sidewalkW: 0.9, hasDivider: false, hasSideWalls: false, variant: "avenue", junctions, name: "lake_scenic_ring" });
  }
  rn.splineRoad([[-612, -648], [-612, -596]], { ...av(9), name: "souk_spur" });
  rn.splineRoad([[-600, -560], [-450, -600], [-300, -560], [-144, -562], [-8, -560]], { ...av(11), name: "crest_hill_road" });
  rn.splineRoad([[-850, -380], [-860, -560], [-840, -700], [-800, -860], [-780, -1040]], { ...av(11), name: "frostvale_road" });
  rn.splineRoad([[-1330, 30], [-1250, -120], [-1250, -380], [-1120, -560], [-980, -640], [-843, -700]], { ...av(12), name: "westwood_coast_road" });
  rn.splineRoad([[-1330, 30], [-1300, 300], [-1270, 560], [-1230, 760]], { ...tr(8.5, "avenue"), name: "west_beach_road" });

  // ---------------- a little driving fun ----------------
  rn.addRamp(620, -150, Math.PI * 1.5, 12, 20, 4.2);
  rn.addRamp(860, 280, Math.PI, 12, 22, 5.0);
  [[-900, 64, Math.PI * 0.5], [800, 66, Math.PI * 1.5]].forEach(([x, z, yaw]) => {
    const px = Math.cos(yaw), pz = -Math.sin(yaw);
    rn.addBoostPad(x + px * 6.6, z + pz * 6.6, yaw);
    rn.addBoostPad(x - px * 6.6, z - pz * 6.6, yaw + Math.PI);
  });

  // ---------------- alleys in every city, then join / cap every loose end ----------------
  [-180, -60, 60, 180].forEach((x) => {
    rn.lineRoad(x, -113, x, -7, g(`gully_nn_${x}`));
    rn.lineRoad(x, 247, x, 333, g(`gully_ss_${x}`));
  });
  [-60, 60, 180].forEach((z) => rn.lineRoad(-240, z, 240, z, g(`gully_ew_${z}`)));
  [-775, -925].forEach((x) => rn.lineRoad(x, -300, x, 330, g(`neon_lane_${x}`)));
  [-225, 265].forEach((z) => rn.lineRoad(-640, z, -1120, z, g(`neon_alley_${z}`)));
  [660, 860, 1060].forEach((x) => rn.lineRoad(x, -200, x, 330, g(`port_lane_${x}`)));
  [-130, 265].forEach((z) => rn.lineRoad(420, z, 1300, z, g(`port_alley_${z}`)));
  [470, 580].forEach((z) => street("x", z, -1060, -480, { ...g(`southshore_lane_${z}`), desiFrom: -1e9 }));
  street("x", 700, -1060, -628, { ...g("southshore_lane_700"), desiFrom: -1e9 }); // the ramp of the flyover stands between the two
  street("x", 700, -572, -480, { ...g("southshore_lane_700b"), desiFrom: -1e9 });
  [-530, -665].forEach((x) => street("z", x, 470, 760, { ...g(`rangpur_gali_ns_${x}`), desiFrom: -1e9 }));

  // ---------------- BAYVIEW INTERNATIONAL: terminal forecourt road off the south-west motorway ----------------
  rn.splineRoad([[-1010, 806], [-1050, 836], [-1120, 838], [-1250, 838]], { ...av(14), name: "airport_access" });

  // ---------------- SADAR BAZAAR (old market): Station Road + Mandi Road run on the Southshore avenues, tight galis between them ----------------
  [560, 725].forEach((z) => street("x", z, -985, -715, { ...g(`meerut_gali_ew_${z}`), desiFrom: -1e9 }));
  [-930, -770].forEach((x) => street("z", x, 500, 790, { ...g(`meerut_gali_ns_${x}`), desiFrom: -1e9 }));

  // ---------------- SUNSTRIP CASINO CITY ----------------
  rn.lineRoad(-580, 800, -580, 1290, { ...av(16), name: "sunstrip_boulevard" });
  rn.lineRoad(-470, 840, -470, 1280, { ...av(12), name: "sunstrip_east_road" }); // closes the grid so no street dead-ends at the shore
  [1010, 1150].forEach((z) => rn.lineRoad(-720, z, -470, z, { ...av(14), name: `sunstrip_cross_${z}` }));
  [-660, -520].forEach((x) => rn.lineRoad(x, 860, x, 1280, g(`sunstrip_lane_${x}`)));
  [1080, 1220].forEach((z) => rn.lineRoad(-720, z, -470, z, g(`sunstrip_alley_${z}`)));

  // ---------------- EMERALD JUNGLE: dirt trails off the Crest Lake road ----------------
  rn.splineRoad([[250, -690], [290, -760], [370, -830], [460, -790], [490, -700]], { ...tr(8.0), name: "jungle_trail_a" });
  rn.splineRoad([[330, -690], [350, -620], [430, -570], [490, -560]], { ...tr(7.0), name: "jungle_trail_b" });
  rn.splineRoad([[250, -690], [250, -780], [300, -850]], { ...tr(6.5), name: "jungle_trail_c" });
  rn.splineRoad([[-216, -720], [-252, -714], [-300, -690], [-345, -668], [-384, -644], [-396, -612], [-396, -588]], { ...av(12), name: "shergarh_gulch_road" });
  // ---------------- SHERGARH and MIRZAGANJ: main roads and galis ----------------
  for (const c of MIX_CITIES) for (const ax of ["x", "z"]) for (const [p, half, a, e] of ax === "x" ? c.ew : c.ns)
    street(ax, p, a, e, { ...(half > 5 ? av(12) : g()), desiFrom: -1e9, name: `${c.id}_${half > 5 ? "road" : "gali"}_${ax}_${p}` });
  rn.resolveDeadEnds(junctions);
}

function bayMountainNetwork(rn, junctions) {
  const mt = (w = 9.5) => ({ width: w, sidewalkW: 0.8, hasDivider: false, hasSideWalls: false, variant: "avenue", junctions, grade: true });
  const T = Object.fromEntries(MOUNTAIN_TOWNS.map((t) => [t.id, t]));
  const ringR = (t) => Math.min(58, t.r * 0.6);
  const ringPt = (t, fx, fz) => {
    const dx = fx - t.x, dz = fz - t.z, d = Math.hypot(dx, dz) || 1;
    return [t.x + (dx / d) * ringR(t), t.z + (dz / d) * ringR(t)];
  };
  // Silverpeak pass: long graded S-curves from the Crest Hills up to Highmoor
  const sp = [];
  const z0 = -880, z1 = -1180;
  for (let z = z0; z >= z1; z -= 20) {
    const t = (z0 - z) / (z0 - z1);
    const env = Math.min(1, t * 5) * Math.min(1, (1 - t) * 5);
    sp.push([-60 * t + 88 * Math.sin(t * Math.PI * 2 * 1.2) * env, z]);
  }
  sp.push(ringPt(T.highmoor, -60, -1180));
  rn.splineRoad(sp, { ...mt(11), name: "silverpeak_pass" });

  MOUNTAIN_TOWNS.forEach((t) => {
    const R = ringR(t);
    const ring = [];
    for (let k = 0; k <= 14; k++) {
      const a = (k / 14) * Math.PI * 2;
      ring.push([t.x + Math.cos(a) * R, t.z + Math.sin(a) * R]);
    }
    rn.splineRoad(ring, { ...mt(9), name: `${t.id}_ring` });
    rn.lineRoad(t.x - R, t.z, t.x + R, t.z, { ...mt(9.5), name: `${t.id}_main_ew` });
    rn.lineRoad(t.x, t.z - R, t.x, t.z + R, { ...mt(9.5), name: `${t.id}_main_ns` });
    [-0.45, 0.45].forEach((f, i) => {
      const hx = Math.sqrt(1 - f * f) * R;
      rn.lineRoad(t.x - hx, t.z + f * R, t.x + hx, t.z + f * R, { ...mt(5.6), variant: "gully", sidewalkW: 0.6, name: `${t.id}_alley_${i}` });
      rn.lineRoad(t.x + f * R, t.z - hx, t.x + f * R, t.z + hx, { ...mt(5.6), variant: "gully", sidewalkW: 0.6, name: `${t.id}_lane_${i}` });
    });
  });

  const ep = (a, b) => ringPt(a, b.x, b.z);
  rn.splineRoad([ep(T.highmoor, T.pinecrest), [-300, -1230], [-480, -1190], [-640, -1150], ep(T.pinecrest, T.highmoor)], { ...mt(9), name: "link_highmoor_pinecrest" });
  rn.splineRoad([ep(T.highmoor, T.cloudrest), [40, -1250], [200, -1230], [330, -1200], ep(T.cloudrest, T.highmoor)], { ...mt(9), name: "link_highmoor_cloudrest" });
  rn.splineRoad([ep(T.cloudrest, T.stonebrook), [560, -1170], [720, -1130], [880, -1100], ep(T.stonebrook, T.cloudrest)], { ...mt(9), name: "link_cloudrest_stonebrook" });
  rn.splineRoad([[-780, -1040], ringPt(T.pinecrest, -780, -1040)], { ...mt(10), name: "link_pinecrest_frost" });
  {
    // the way down from Stonebrook falls 58 m in 270 m: a straight line is a 25 % wall, so it is laid out as hairpin switchbacks
    const A = ringPt(T.stonebrook, 1100, -760), B = [1116, -842];
    const dx = B[0] - A[0], dz = B[1] - A[1], L = Math.hypot(dx, dz) || 1, px = -dz / L, pz = dx / L;
    const pts = [A];
    const N = 14;
    for (let k = 1; k < N; k++) {
      const t = k / N, off = 95 * Math.sin(Math.PI * 2 * 3 * t) * Math.sin(Math.PI * t);
      pts.push([A[0] + dx * t + px * off, A[1] + dz * t + pz * off]);
    }
    pts.push(B);
    rn.splineRoad(pts, { ...mt(10), name: "link_stonebrook_sakura" });
  }
}
