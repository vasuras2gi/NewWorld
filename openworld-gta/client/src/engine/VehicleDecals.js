// Everything printed on a vehicle, drawn once into one canvas: number plates, dashboard art, taxi and police lettering,
// the side of the box truck. Places (u, v from the bottom) are fixed by the models: see UV in tools/vehgen/assemble.mjs.
import * as THREE from "three";

export const LIVERY = { none: 0, police: 1, taxi: 2 };

/** Speedometer, rev counter and the info between them. w x h pixels at (x, y). Also used live for the player's car. */
export function drawCluster(g, x, y, w, h, { speed = 0, rpm = 0.12, gear = "N", fuel = 0.7, hp = 1, clock = "", lights = false, left = false, right = false } = {}) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = "#05070a"; g.fillRect(x, y, w, h);
  const r = h * 0.44, cy = y + h * 0.52;
  const dial = (cx, val, max, step, sub, label, red) => {
    const A = Math.PI * 0.78, B = Math.PI * 1.44;
    const bg = g.createRadialGradient(cx, cy, r * 0.2, cx, cy, r);
    bg.addColorStop(0, "#10161d"); bg.addColorStop(1, "#070a0e");
    g.fillStyle = bg; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    g.lineWidth = r * 0.03; g.strokeStyle = "#3d4753"; g.stroke();
    g.lineWidth = r * 0.05; g.strokeStyle = "rgba(90,190,255,.85)";
    g.beginPath(); g.arc(cx, cy, r * 0.95, A, A + B * Math.min(1, val / max)); g.stroke();
    for (let i = 0; i <= max + 1e-6; i += step / sub) {
      const big = Math.abs(i / step - Math.round(i / step)) < 1e-3, a = A + (i / max) * B, k = big ? 0.78 : 0.84;
      g.strokeStyle = red && i >= red ? "#ff4038" : "#dfe6ee"; g.lineWidth = r * (big ? 0.035 : 0.016);
      g.beginPath(); g.moveTo(cx + Math.cos(a) * r * k, cy + Math.sin(a) * r * k); g.lineTo(cx + Math.cos(a) * r * 0.9, cy + Math.sin(a) * r * 0.9); g.stroke();
      if (big) { g.fillStyle = red && i >= red ? "#ff6a60" : "#eef3f8"; g.font = `600 ${r * 0.17}px Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(String(Math.round(i)), cx + Math.cos(a) * r * 0.62, cy + Math.sin(a) * r * 0.62); }
    }
    const a = A + Math.min(1.02, val / max) * B;
    g.strokeStyle = "#ff7a2a"; g.lineCap = "round"; g.lineWidth = r * 0.045;
    g.beginPath(); g.moveTo(cx - Math.cos(a) * r * 0.12, cy - Math.sin(a) * r * 0.12); g.lineTo(cx + Math.cos(a) * r * 0.84, cy + Math.sin(a) * r * 0.84); g.stroke();
    g.fillStyle = "#1b222a"; g.beginPath(); g.arc(cx, cy, r * 0.11, 0, 7); g.fill();
    g.fillStyle = "#8b98a6"; g.font = `500 ${r * 0.13}px Arial, sans-serif`; g.fillText(label, cx, cy + r * 0.42);
  };
  dial(x + w * 0.225, rpm * 8, 8, 1, 4, "x1000 rpm", 6.5);
  dial(x + w * 0.775, speed, 240, 20, 2, "km/h", 0);
  const mx = x + w / 2, F = (s, t, dy, c = "#eef3f8") => { g.fillStyle = c; g.font = `700 ${h * s}px Arial, sans-serif`; g.textAlign = "center"; g.textBaseline = "middle"; g.fillText(t, mx, y + h * dy); };
  F(0.24, String(Math.round(speed)), 0.30); F(0.075, "km/h", 0.45, "#8b98a6"); F(0.15, gear, 0.62, "#5ec2ff"); if (clock) F(0.08, clock, 0.10, "#aab6c2");
  const bar = (yy, v, c) => { g.fillStyle = "#1c242d"; g.fillRect(mx - w * 0.07, y + h * yy, w * 0.14, h * 0.035); g.fillStyle = c; g.fillRect(mx - w * 0.07, y + h * yy, w * 0.14 * Math.max(0, Math.min(1, v)), h * 0.035); };
  bar(0.78, fuel, fuel < 0.2 ? "#ffb020" : "#58d68d"); bar(0.86, hp, hp < 0.35 ? "#ff4038" : "#cfd8e0");
  const lamp = (px, on, c, d) => { g.fillStyle = on ? c : "#141a20"; g.beginPath(); g.moveTo(px - d * h * 0.05, y + h * 0.10); g.lineTo(px + d * h * 0.01, y + h * 0.05); g.lineTo(px + d * h * 0.01, y + h * 0.15); g.fill(); };
  lamp(mx - w * 0.10, left, "#38e06a", 1); lamp(mx + w * 0.10, right, "#38e06a", -1);
  g.fillStyle = lights ? "#4aa8ff" : "#141a20"; g.beginPath(); g.arc(mx, y + h * 0.945, h * 0.02, 0, 7); g.fill();
  g.restore();
}

/** Navigation screen. map: optional function drawing into (g, x, y, w, h). */
export function drawScreen(g, x, y, w, h, { title = "MG ROAD", song = "Raat Baaki  -  Sagarpur FM 98.3", time = "18:05", map = null } = {}) {
  g.save();
  g.beginPath(); g.rect(x, y, w, h); g.clip();
  g.fillStyle = "#1c232c"; g.fillRect(x, y, w, h);
  if (map) map(g, x, y, w, h); else {
    g.fillStyle = "#24382d"; g.fillRect(x + w * 0.62, y + h * 0.10, w * 0.22, h * 0.34);
    g.fillStyle = "#1d3a52"; g.beginPath(); g.moveTo(x, y + h * 0.72); g.quadraticCurveTo(x + w * 0.3, y + h * 0.60, x + w * 0.42, y + h); g.lineTo(x, y + h); g.fill();
    g.strokeStyle = "#3d4855"; g.lineWidth = h * 0.05;
    for (let i = 0; i < 9; i++) { g.beginPath(); g.moveTo(x + w * (i * 0.14 - 0.1), y); g.lineTo(x + w * (i * 0.14 + 0.08), y + h); g.stroke(); }
    for (let i = 0; i < 5; i++) { g.beginPath(); g.moveTo(x, y + h * (i * 0.22 + 0.05)); g.lineTo(x + w, y + h * (i * 0.22 - 0.04)); g.stroke(); }
    g.strokeStyle = "#a5813a"; g.lineWidth = h * 0.075; g.beginPath(); g.moveTo(x, y + h * 0.52); g.lineTo(x + w, y + h * 0.38); g.stroke();
    g.strokeStyle = "#2d7ff0"; g.lineWidth = h * 0.05; g.lineJoin = "round"; g.beginPath(); g.moveTo(x + w * 0.47, y + h * 0.70); g.lineTo(x + w * 0.435, y + h * 0.455); g.lineTo(x + w * 0.80, y + h * 0.405); g.lineTo(x + w * 0.755, y + h * 0.10); g.stroke();
  }
  g.fillStyle = "#1769e0"; g.strokeStyle = "#fff"; g.lineWidth = h * 0.012; g.beginPath(); g.moveTo(x + w * 0.47, y + h * 0.62); g.lineTo(x + w * 0.445, y + h * 0.74); g.lineTo(x + w * 0.47, y + h * 0.71); g.lineTo(x + w * 0.495, y + h * 0.74); g.closePath(); g.fill(); g.stroke();
  g.fillStyle = "rgba(14,20,28,.92)"; g.fillRect(x, y, w, h * 0.13); g.fillRect(x, y + h * 0.84, w, h * 0.16);
  g.fillStyle = "#fff"; g.textBaseline = "middle"; g.font = `600 ${h * 0.075}px Arial, sans-serif`; g.textAlign = "left"; g.fillText(title, x + w * 0.03, y + h * 0.068); g.textAlign = "right"; g.fillText(time, x + w * 0.97, y + h * 0.068);
  g.textAlign = "left"; g.font = `500 ${h * 0.072}px Arial, sans-serif`; g.fillText("\u266B  " + song, x + w * 0.03, y + h * 0.92);
  g.restore();
}

const PLATES = ["BV 01 AK 7321", "BV 03 CX 0459", "BV 02 BR 8810", "BV 07 M 1947", "BV 05 GH 2603", "BV 01 ZT 5178", "BV 09 LP 3344", "BV 04 DV 9062", "BV 02 KN 1206", "BV 06 SR 7007", "BV 08 EE 4415", "BV 01 WA 6839", "BV 01 T 2284", "BV 03 T 9130", "BV 02 T 5561", "BV 05 T 0778"];

export function vehicleDecals(S = 2048) {
  const c = document.createElement("canvas");
  c.width = c.height = S;
  const g = c.getContext("2d");
  g.clearRect(0, 0, S, S);
  const at = (u0, v0, u1, v1) => [u0 * S, (1 - v1) * S, (u1 - u0) * S, (v1 - v0) * S];
  const text = (t, x, y, px, fill, o = {}) => { g.font = `${o.weight || 700} ${px}px ${o.font || "Arial Narrow, Arial, sans-serif"}`; g.textAlign = o.align || "center"; g.textBaseline = "middle"; g.fillStyle = fill; if (o.max) g.fillText(t, x, y, o.max); else g.fillText(t, x, y); };

  // number plates: twelve white ones, four yellow ones (taxis, trucks)
  PLATES.forEach((t, i) => {
    const [x, y, w, h] = at((i % 4) * 0.25, 1 - (Math.floor(i / 4) + 1) * 0.06, (i % 4) * 0.25 + 0.25, 1 - Math.floor(i / 4) * 0.06);
    g.fillStyle = i < 12 ? "#f1f2f0" : "#f3bd18"; g.fillRect(x, y, w, h);
    g.strokeStyle = "#15171a"; g.lineWidth = h * 0.035; g.strokeRect(x + h * 0.05, y + h * 0.05, w - h * 0.1, h * 0.9);
    g.fillStyle = "#1b3f9c"; g.fillRect(x + h * 0.14, y + h * 0.60, h * 0.24, h * 0.22); text("IND", x + h * 0.26, y + h * 0.71, h * 0.13, "#fff");
    g.fillStyle = "#b9bec4"; g.beginPath(); g.arc(x + h * 0.26, y + h * 0.33, h * 0.085, 0, 7); g.fill();
    text(t, x + w * 0.54, y + h * 0.54, h * 0.72, "#111315", { max: w * 0.82, weight: 800 });
    g.fillStyle = "rgba(0,0,0,.35)"; for (const k of [0.16, 0.84]) { g.beginPath(); g.arc(x + w * k, y + h * 0.13, h * 0.03, 0, 7); g.fill(); }
  });
  { const [x, y, w, h] = at(0, 0.64, 0.25, 0.76); drawCluster(g, x, y, w, h, { clock: "18:05" }); }
  { const [x, y, w, h] = at(0.25, 0.64, 0.5, 0.76); drawScreen(g, x, y, w, h); }
  { // roof sign of the taxi
    const [x, y, w, h] = at(0, 0.57, 0.25, 0.64);
    g.fillStyle = "#ffd23c"; g.fillRect(x, y, w, h);
    text("TAXI", x + w / 2, y + h * 0.54, h * 0.86, "#14110a", { weight: 900, max: w * 0.72 });
    for (let i = 0; i < 6; i++) { g.fillStyle = i & 1 ? "#14110a" : "#ffd23c"; for (const k of [0, 1]) g.fillRect(x + (k ? w - h * 0.2 : 0), y + (i * h) / 6, h * 0.1, h / 6 + 1); }
  }
  { const [x, y, w, h] = at(0.25, 0.57, 0.5, 0.64); text("POLICE", x + w / 2, y + h * 0.54, h * 0.9, "#f4f6f8", { weight: 900, max: w * 0.9 }); }
  { // box truck
    const [x, y, w, h] = at(0.5, 0.5, 1, 0.76);
    g.fillStyle = "#f2efe6"; g.fillRect(x, y, w, h);
    g.fillStyle = "#b8321f"; g.beginPath(); g.moveTo(x, y + h); g.lineTo(x, y + h * 0.62); g.quadraticCurveTo(x + w * 0.4, y + h * 0.95, x + w, y + h * 0.42); g.lineTo(x + w, y + h); g.fill();
    g.fillStyle = "#e9a22b"; g.beginPath(); g.moveTo(x, y + h * 0.62); g.quadraticCurveTo(x + w * 0.4, y + h * 0.95, x + w, y + h * 0.42); g.lineTo(x + w, y + h * 0.35); g.quadraticCurveTo(x + w * 0.4, y + h * 0.88, x, y + h * 0.55); g.fill();
    text("Chacha Chai", x + w * 0.06, y + h * 0.26, h * 0.235, "#6d1f12", { font: "Georgia, serif", weight: 700, align: "left" });
    text("Kadak. Garam. Roz.", x + w * 0.065, y + h * 0.46, h * 0.085, "#3b2a20", { font: "Georgia, serif", weight: 400, align: "left" });
    text("SAGARPUR TEA TRADERS  -  0141 555 0198", x + w * 0.06, y + h * 0.92, h * 0.062, "#fff3df", { align: "left" });
    // a glass of tea
    const cx = x + w * 0.9, cy = y + h * 0.36, r = h * 0.115;
    g.fillStyle = "#c97a34"; g.beginPath(); g.moveTo(cx - r, cy - r * 1.25); g.lineTo(cx + r, cy - r * 1.25); g.lineTo(cx + r * 0.72, cy + r * 1.35); g.lineTo(cx - r * 0.72, cy + r * 1.35); g.fill();
    g.strokeStyle = "#6d1f12"; g.lineWidth = h * 0.012; g.stroke();
    for (const k of [-0.5, 0, 0.5]) { g.beginPath(); g.moveTo(cx + k * r, cy - r * 1.6); g.bezierCurveTo(cx + k * r + r * 0.35, cy - r * 1.95, cx + k * r - r * 0.35, cy - r * 2.2, cx + k * r, cy - r * 2.55); g.stroke(); }
  }
  { // police: white doors with lettering. The strip covers 4.8 m x 1.2 m of the car's side, centred on the doors.
    const [x, y, w, h] = at(0, 0.25, 1, 0.5), m = w / 4.8, X = (z) => x + w / 2 + z * m, Y = (v) => y + h - ((v - 0.15) / 1.2) * h;
    g.fillStyle = "#eef0f1"; g.beginPath(); g.moveTo(X(-1.02), Y(0.15)); g.lineTo(X(-0.92), Y(1.35)); g.lineTo(X(0.92), Y(1.35)); g.lineTo(X(1.02), Y(0.15)); g.fill();
    text("POLICE", X(0), Y(0.70), h * 0.27, "#10203f", { weight: 900, font: "Arial, sans-serif", max: m * 1.5 });
    g.fillStyle = "#b3211d"; g.fillRect(X(-0.99), Y(0.545), m * 1.98, h * 0.018);
    text("SEVA  \u2022  SURAKSHA", X(0), Y(0.485), h * 0.062, "#10203f", { weight: 700 });
    text("112", X(-1.62), Y(0.62), h * 0.17, "#eef0f1", { weight: 900 }); text("112", X(1.62), Y(0.62), h * 0.17, "#eef0f1", { weight: 900 });
  }
  { // taxi: checker belt and lettering
    const [x, y, w, h] = at(0, 0, 1, 0.25), m = w / 4.8, X = (z) => x + w / 2 + z * m, Y = (v) => y + h - ((v - 0.15) / 1.2) * h;
    const s = m * 0.05;
    for (let r = 0; r < 2; r++) for (let i = 0; i < 68; i++) if ((i + r) & 1) { g.fillStyle = "#15140f"; g.fillRect(X(-1.7) + i * s, Y(0.735) + r * s, s + 0.5, s + 0.5); }
    text("TAXI", X(0.42), Y(0.55), h * 0.17, "#15140f", { weight: 900, font: "Arial, sans-serif" }); text("TAXI", X(-0.42), Y(0.55), h * 0.17, "#15140f", { weight: 900, font: "Arial, sans-serif" });
    text("SAGARPUR CAB CO.   0141 555 0123", X(0), Y(0.40), h * 0.062, "#15140f", { weight: 700 });
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  t.generateMipmaps = true;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  return t;
}
