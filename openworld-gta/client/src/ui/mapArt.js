// The picture of the world that the big map and the radar share: an aerial-style ground painted once (land, sea,
// hill shading, rooftops and tree cover), plus the road network as paths in world metres so it stays sharp at any zoom.
import { getTerrainHeight, getDistrict, WORLD_BOUNDS, ROAD_CONFIG } from "../world/Terrain";

export const HALF = WORLD_BOUNDS.halfSize;
const GROUND = {
  downtown: "#77746d", cyberpunk: "#5c5870", monument: "#8a826f", mall: "#7b7a78", civic: "#85806f", park: "#557a3a",
  slums: "#8d735c", hills: "#6f7d45", mountains: "#8f8d84", jungle: "#33602f", forest: "#41633a", industrial: "#6f6a62",
  grove: "#7d884b", desert: "#c4a269", frost: "#dfe7ec", alptown: "#cfd6da", meerut: "#8f7b66", coast: "#d8c58f",
  town: "#8c7e66", airport: "#75777a",
};
// roof colours, how many cells carry a building, its size in metres
const ROOFS = {
  downtown: [["#b9b4aa", "#9c968c", "#c9c2b2", "#8b8f94", "#a7735a"], 0.8, 13], cyberpunk: [["#8d87a8", "#6f6a8c", "#a29bbd", "#57627e"], 0.75, 13],
  mall: [["#c4bfb4", "#a9aaad", "#b59a7d"], 0.5, 15], civic: [["#c9bea4", "#a99f8a", "#b07a5c"], 0.55, 13], monument: [["#c4b79a", "#a89a80"], 0.2, 12],
  slums: [["#a8694e", "#8d8f8c", "#b5987a", "#6f7f8c", "#9a7a5c"], 0.95, 8], meerut: [["#c2a98c", "#a86f55", "#b8b0a0", "#8f9aa0", "#cbb68f"], 0.95, 9],
  industrial: [["#9ba0a3", "#7e858a", "#b08a6a"], 0.6, 16], grove: [["#c8b394", "#a96f55", "#d6cbb3"], 0.22, 10], town: [["#c8ab8a", "#a96a50", "#d8ccb4"], 0.5, 10],
};
const TREES = { park: 0.55, forest: 0.85, jungle: 0.95, hills: 0.4, grove: 0.25, mountains: 0.12, civic: 0.1 };

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const hash = (a, b) => { const s = Math.sin(a * 127.1 + b * 311.7) * 43758.5453; return s - Math.floor(s); };

function paintGround() {
  const N = 380, step = (HALF * 2) / N, cs = ROAD_CONFIG.chunkSize;
  const H = new Float32Array(N * N);
  for (let j = 0; j < N; j++) for (let i = 0; i < N; i++) H[j * N + i] = getTerrainHeight(-HALF + (i + 0.5) * step, -HALF + (j + 0.5) * step);
  const small = document.createElement("canvas");
  small.width = small.height = N;
  const sg = small.getContext("2d"), img = sg.createImageData(N, N), D = img.data, memo = {};
  for (let j = 0; j < N; j++) {
    for (let i = 0; i < N; i++) {
      const k = j * N + i, h = H[k];
      let c;
      if (h < -1.2) { // sea and river: pale over the shallows, dark in the deep
        const t = Math.min(1, (-1.2 - h) / 9);
        c = [58 - 38 * t, 128 - 66 * t, 142 - 50 * t];
      } else {
        const d = getDistrict(Math.floor((-HALF + (i + 0.5) * step) / cs), Math.floor((-HALF + (j + 0.5) * step) / cs));
        c = memo[d] || (memo[d] = rgb(GROUND[d] || "#7a776c"));
        if (h < -0.2) c = [203, 188, 140]; // beach
        if (h > 46) { const t = Math.min(1, (h - 46) / 20); c = c.map((v) => v + (238 - v) * t); }
        // light from the north-west
        const shade = Math.max(0.68, Math.min(1.3, 1 + ((h - (H[k - N - 1] ?? h)) * 1.6) / step));
        c = [c[0] * shade, c[1] * shade, c[2] * shade];
      }
      const grain = (hash(i, j) - 0.5) * 12;
      D.set([c[0] + grain, c[1] + grain, c[2] + grain, 255], k * 4);
    }
  }
  sg.putImageData(img, 0, 0);

  const S = 2048, ppm = S / (HALF * 2);
  const base = document.createElement("canvas");
  base.width = base.height = S;
  const g = base.getContext("2d");
  g.imageSmoothingQuality = "high";
  g.drawImage(small, 0, 0, S, S);
  g.setTransform(ppm, 0, 0, ppm, S / 2, S / 2); // from here on in world metres

  const CELL = 17;
  for (let x = -HALF; x < HALF; x += CELL) {
    for (let z = -HALF; z < HALF; z += CELL) {
      const i = Math.floor((x + HALF) / step), j = Math.floor((z + HALF) / step);
      if (H[j * N + i] < -0.2) continue;
      const d = getDistrict(Math.floor(x / cs), Math.floor(z / cs));
      const r = ROOFS[d];
      if (r && hash(x, z) < r[1]) {
        const w = r[2] * (0.6 + hash(z, x) * 0.5), l = r[2] * (0.6 + hash(x + 3, z) * 0.5);
        const bx = x + (CELL - w) * hash(x, z + 5), bz = z + (CELL - l) * hash(z, x + 9);
        g.fillStyle = "rgba(20,18,16,0.4)"; g.fillRect(bx + 2.2, bz + 2.6, w, l); // its shadow
        g.fillStyle = r[0][Math.floor(hash(x + 1, z + 1) * r[0].length)]; g.fillRect(bx, bz, w, l);
        g.fillStyle = "rgba(255,255,255,0.18)"; g.fillRect(bx, bz, w, 1.4);
      }
      for (let n = 0; n < 4; n++) {
        if (hash(x + n * 7, z - n * 13) >= (TREES[d] || 0)) continue;
        const tx = x + hash(x + n, z) * CELL, tz = z + hash(x, z + n) * CELL, rad = 2 + hash(tx, tz) * 2.6;
        g.fillStyle = "rgba(15,25,12,0.45)"; g.beginPath(); g.arc(tx + 1.6, tz + 2, rad, 0, 7); g.fill();
        g.fillStyle = hash(tz, tx) < 0.5 ? "#3f6b2e" : "#2f5528"; g.beginPath(); g.arc(tx, tz, rad, 0, 7); g.fill();
      }
    }
  }
  return base;
}

// [variant, fill, casing], drawn in this order so that bigger roads lie on top
const ROADS = [
  ["dirt", "#b59060", null], ["gully", "#d8d2c4", "#5f594e"], ["avenue", "#f6f3ea", "#4e4a42"],
  ["neon", "#f3d9ee", "#5a3a56"], ["highway", "#f5c451", "#6e4f10"],
];
function roadPaths(st) {
  const groups = new Map();
  let prev = null, path = null;
  for (let k = 0; k < st.length; k++) {
    const s = st[k], v = ROADS.some((r) => r[0] === s.variant) ? s.variant : "avenue";
    if (!prev || prev.rid !== s.rid || s.i !== prev.i + 2) {
      const width = Math.round((s.hw || 4) * 2), key = v + width;
      let gr = groups.get(key);
      if (!gr) groups.set(key, (gr = { v, width, path: new Path2D() }));
      path = gr.path;
      path.moveTo(s.x, s.z);
    } else path.lineTo(s.x, s.z);
    prev = s;
  }
  return ROADS.flatMap(([v, fill, casing]) => [...groups.values()].filter((g) => g.v === v).map((g) => ({ ...g, fill, casing })));
}

let art = null;
export function getMapArt() {
  const st = window.__NAV__?.st;
  if (!art && st?.length) art = { base: paintGround(), roads: roadPaths(st) };
  return art;
}

// ctx must already be transformed to world metres; s = screen pixels per metre
export function drawGroundAndRoads(ctx, { base, roads }, s) {
  ctx.drawImage(base, -HALF, -HALF, HALF * 2, HALF * 2);
  ctx.lineCap = ctx.lineJoin = "round";
  for (const r of roads) {
    if (!r.casing) continue;
    ctx.strokeStyle = r.casing;
    ctx.lineWidth = Math.max(r.width, 1.5 / s) + 2 / s;
    ctx.stroke(r.path);
  }
  for (const r of roads) {
    ctx.strokeStyle = r.fill;
    ctx.lineWidth = Math.max(r.width, 1.5 / s);
    ctx.stroke(r.path);
  }
}

const MISSION = { goal: "#ffd23f", car: "#ffd23f", next: "#a89048", enemy: "#f0564a", ally: "#35c2dd", start: "#ffd23f" };
/** A mark of a mission: a diamond for the goal, dots for people, an M where one can be started. */
export function drawMission(ctx, x, y, kind, r = 6) {
  ctx.save();
  ctx.fillStyle = MISSION[kind] || "#ffd23f"; ctx.strokeStyle = "#1a1408"; ctx.lineWidth = Math.max(1.5, r * 0.28);
  ctx.beginPath();
  if (kind === "enemy" || kind === "ally" || kind === "next") ctx.arc(x, y, r, 0, 7);
  else if (kind === "start") ctx.roundRect(x - r * 1.15, y - r * 1.15, r * 2.3, r * 2.3, r * 0.4);
  else { ctx.moveTo(x, y - r * 1.4); ctx.lineTo(x + r * 1.4, y); ctx.lineTo(x, y + r * 1.4); ctx.lineTo(x - r * 1.4, y); ctx.closePath(); }
  ctx.fill(); ctx.stroke();
  if (kind === "start") { ctx.fillStyle = "#1a1408"; ctx.font = `800 ${Math.round(r * 1.75)}px system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("M", x, y + r * 0.1); }
  ctx.restore();
}

// a map pin whose point is at (x, y) on screen
export function drawPin(ctx, x, y, r = 10) {
  ctx.save();
  ctx.fillStyle = "rgba(0,0,0,0.4)";
  ctx.beginPath(); ctx.ellipse(x + 2, y + 1, r * 0.7, r * 0.3, 0, 0, 7); ctx.fill();
  ctx.fillStyle = "#e11d48"; ctx.strokeStyle = "#fff"; ctx.lineWidth = Math.max(1.5, r * 0.22);
  ctx.beginPath();
  ctx.moveTo(x, y);
  ctx.bezierCurveTo(x - r * 0.35, y - r * 0.9, x - r, y - r * 1.2, x - r, y - r * 2);
  ctx.arc(x, y - r * 2, r, Math.PI, 0);
  ctx.bezierCurveTo(x + r, y - r * 1.2, x + r * 0.35, y - r * 0.9, x, y);
  ctx.fill(); ctx.stroke();
  ctx.fillStyle = "#fff";
  ctx.beginPath(); ctx.arc(x, y - r * 2, r * 0.38, 0, 7); ctx.fill();
  ctx.restore();
}
