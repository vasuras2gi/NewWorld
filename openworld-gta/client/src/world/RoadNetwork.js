import { lampsOffByDay } from '../engine/GfxShared';
import * as THREE from 'three';
import { propMaterial, roadLampGeometry } from './Props';
import { getTerrainHeight, registerBridgeZone, riverInfluence, registerRoadCorridor, enableCorridors, MOUNTAIN_TOWNS } from './Terrain';
import { buildBayRoads } from './maps/BayMap';
import { buildMetro } from './Metro';
import { resolveLandmarks } from './Landmarks';
import { finishDeadEnds } from './DeadEnds';
import { TextureFactory } from './TextureFactory';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { FAR_LAYER } from '../engine/ShaderPatch.js';
import { applySurface } from './SurfaceShading';
import { weldGeometry } from '../utils/PackGeo';

function createAsphaltTexture(variant = 'avenue') {
  const isWide = variant === 'highway';
  const c = document.createElement('canvas');
  c.width = isWide ? 256 : 128;
  c.height = 512;
  const ctx = c.getContext('2d');
  const W = c.width;

  ctx.fillStyle =
    variant === 'gully' ? '#2c313c' : variant === 'highway' ? '#1b1f27' : '#222730';
  ctx.fillRect(0, 0, W, 512);

  const grain = isWide ? 2000 : 1000;
  for (let i = 0; i < grain; i++) {
    const x = (i * 73) % W;
    const y = (i * 197) % 512;
    ctx.fillStyle = i % 2 === 0 ? 'rgba(255,255,255,0.028)' : 'rgba(0,0,0,0.075)';
    ctx.fillRect(x, y, 2, 2);
  }

  if (variant === 'dirt') {
    ctx.fillStyle = '#6b4f2f';
    ctx.fillRect(0, 0, W, 512);
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = i % 3 === 0 ? 'rgba(40,24,10,0.25)' : i % 3 === 1 ? 'rgba(190,150,90,0.18)' : 'rgba(90,70,40,0.25)';
      ctx.fillRect((i * 53) % W, (i * 131) % 512, 3 + (i % 4), 2 + (i % 3));
    }
    ctx.fillStyle = 'rgba(30,18,8,0.35)'; // wheel ruts
    ctx.fillRect(W * 0.26, 0, 6, 512);
    ctx.fillRect(W * 0.70, 0, 6, 512);
  } else if (variant === 'neon') {
    ctx.fillStyle = '#12151f';
    ctx.fillRect(0, 0, W, 512);
    ctx.fillStyle = '#22d3ee';
    ctx.fillRect(0, 0, 4, 512);
    ctx.fillRect(W - 4, 0, 4, 512);
    ctx.fillStyle = '#f0abfc';
    for (let y = 10; y < 512; y += 64) ctx.fillRect(W * 0.5 - 2, y, 4, 30);
    ctx.fillStyle = 'rgba(34,211,238,0.12)';
    for (let y = 0; y < 512; y += 128) ctx.fillRect(10, y, W - 20, 3);
  } else if (variant === 'gully') {
    // cracked, patched, stained slum-alley concrete: no road markings, grime piled along both edges, wet central drain
    let sd = 1234567;
    const rn = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
    ctx.fillStyle = '#4a4b4a';
    ctx.fillRect(0, 0, W, 512);
    // soft stain: a few faded spots on top of each other, so there is no outline and no clean shape
    const stain = (x, y, rx, ry, rgb, a) => {
      for (let k = 0; k < 4; k++) {
        const r = 0.5 + rn() * 0.5, px = x + (rn() - 0.5) * rx, py = y + (rn() - 0.5) * ry;
        ctx.save(); ctx.translate(px, py); ctx.scale(rx * r, ry * r);
        const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
        g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(0.45, `rgba(${rgb},${a * 0.55})`); g.addColorStop(1, `rgba(${rgb},0)`);
        ctx.fillStyle = g; ctx.fillRect(-1, -1, 2, 2); ctx.restore();
      }
    };
    for (let i = 0; i < 46; i++) { // old concrete / dirt / tar, one running into the other
      const g = rn();
      stain(rn() * W, rn() * 512, 10 + rn() * 26, 14 + rn() * 46, g < 0.35 ? '90,70,45' : g < 0.7 ? '25,25,25' : '150,150,140', g < 0.7 ? 0.14 : 0.09);
    }
    for (let i = 0; i < 2600; i++) { const l = rn(); ctx.fillStyle = l < 0.55 ? 'rgba(0,0,0,0.16)' : 'rgba(200,192,175,0.13)'; ctx.fillRect(rn() * W, rn() * 512, 1, 1 + rn()); } // grit
    ctx.fillStyle = 'rgba(15,15,15,0.55)'; // central open drain
    ctx.fillRect(W * 0.5 - 4, 0, 8, 512);
    ctx.fillStyle = 'rgba(60,70,70,0.5)';
    ctx.fillRect(W * 0.5 - 2, 0, 4, 512);
    for (let i = 0; i < 38; i++) { // hairline cracks
      let x = rn() * W, y = rn() * 512;
      ctx.strokeStyle = 'rgba(12,12,12,0.6)';
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(x, y);
      for (let k = 0; k < 5; k++) { x += (rn() - 0.5) * 22; y += 6 + rn() * 18; ctx.lineTo(x, y); }
      ctx.stroke();
    }
    for (let i = 0; i < 16; i++) { // oil stains and tyre scuffs
      stain(rn() * W, rn() * 512, 3 + rn() * 7, 5 + rn() * 14, '10,10,12', 0.2);
    }
    const edge = ctx.createLinearGradient(0, 0, W, 0); // grime / trash line along the walls
    edge.addColorStop(0, 'rgba(25,20,12,0.75)');
    edge.addColorStop(0.14, 'rgba(25,20,12,0)');
    edge.addColorStop(0.86, 'rgba(25,20,12,0)');
    edge.addColorStop(1, 'rgba(25,20,12,0.75)');
    ctx.fillStyle = edge;
    ctx.fillRect(0, 0, W, 512);
  } else if (isWide) {
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, 6, 512);
    ctx.fillRect(W - 6, 0, 6, 512);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(9, 0, 3, 512);
    ctx.fillRect(W - 12, 0, 3, 512);

    ctx.fillStyle = '#facc15';
    ctx.fillRect(W * 0.5 - 5, 0, 3, 512);
    ctx.fillRect(W * 0.5 + 2, 0, 3, 512);

    ctx.fillStyle = 'rgba(241, 245, 249, 0.85)';
    const lanes = [46, 84, 172, 210];
    for (let y = 16; y < 512; y += 64) {
      for (let i = 0; i < lanes.length; i++) {
        ctx.fillRect(lanes[i], y, 3, 28);
      }
    }
  } else {
    ctx.fillStyle = '#475569';
    ctx.fillRect(0, 0, 5, 512);
    ctx.fillRect(W - 5, 0, 5, 512);
    ctx.fillStyle = '#e2e8f0';
    ctx.fillRect(8, 0, 3, 512);
    ctx.fillRect(W - 11, 0, 3, 512);

    ctx.fillStyle = '#facc15';
    for (let y = 18; y < 512; y += 64) {
      ctx.fillRect(W * 0.5 - 2, y, 4, 28);
    }
  }

  if (variant === 'avenue' || variant === 'highway') {
    // ---- worn, lived-in tarmac: polished / darkened wheel tracks, expansion seams, patches, cracks, oil drips.
    // A matching roughness map (tracks are smoother -> streetlamps and headlights streak on them at night) and a bump map.
    let sd = isWide ? 777 : 4242;
    const rn = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
    const mk = () => { const k = document.createElement('canvas'); k.width = W; k.height = 512; return k; };
    const rc = mk(), bc = mk();
    const rx = rc.getContext('2d'), bx = bc.getContext('2d');
    rx.fillStyle = '#e4e4e4'; rx.fillRect(0, 0, W, 512);
    bx.fillStyle = '#808080'; bx.fillRect(0, 0, W, 512);
    for (let i = 0; i < (isWide ? 2600 : 1500); i++) { // aggregate grain
      const g = 90 + Math.floor(rn() * 90);
      bx.fillStyle = `rgb(${g},${g},${g})`;
      bx.fillRect(rn() * W, rn() * 512, 1 + rn() * 1.5, 1 + rn() * 1.5);
    }
    const centers = isWide ? [29, 65, 106, 150, 191, 227] : [W * 0.25, W * 0.75];
    const off = isWide ? 8 : 10;
    for (const cx of centers) {
      for (const sg of [-1, 1]) {
        for (let y = 0; y < 512; y += 6) {
          const a = 0.18 + rn() * 0.2;
          const x0 = cx + sg * off - 5 + (rn() - 0.5) * 1.5;
          ctx.fillStyle = `rgba(6,7,10,${a})`; ctx.fillRect(x0, y, 10, 6);
          rx.fillStyle = 'rgb(150,150,150)'; rx.fillRect(x0 + 1, y, 8, 6); // polished: lower roughness
          bx.fillStyle = 'rgb(112,112,112)'; bx.fillRect(x0 + 1, y, 8, 6);
        }
      }
      ctx.fillStyle = 'rgba(255,255,255,0.02)'; ctx.fillRect(cx - 3, 0, 6, 512); // dusty hump between the tracks
    }
    for (let y = 40; y < 512; y += 160 + Math.floor(rn() * 40)) { // expansion seams
      ctx.fillStyle = 'rgba(4,4,6,0.8)'; ctx.fillRect(10, y, W - 20, 2.2);
      bx.fillStyle = 'rgb(40,40,40)'; bx.fillRect(10, y, W - 20, 2);
    }
    for (let i = 0; i < (isWide ? 9 : 5); i++) { // repair patches
      const px = 12 + rn() * (W - 50), py = rn() * 480, pw = 16 + rn() * 34, ph = 24 + rn() * 60;
      ctx.fillStyle = rn() > 0.5 ? 'rgba(0,0,0,0.32)' : 'rgba(120,125,135,0.14)'; ctx.fillRect(px, py, pw, ph);
      rx.fillStyle = 'rgb(238,238,238)'; rx.fillRect(px, py, pw, ph);
      bx.fillStyle = 'rgb(150,150,150)'; bx.fillRect(px, py, pw, ph);
      bx.fillStyle = 'rgb(70,70,70)'; bx.fillRect(px, py, pw, 1.5); bx.fillRect(px, py + ph, pw, 1.5);
    }
    for (let i = 0; i < (isWide ? 14 : 8); i++) { // cracks
      let x = 12 + rn() * (W - 24), y = rn() * 512;
      ctx.strokeStyle = 'rgba(5,5,7,0.85)'; ctx.lineWidth = 1.3;
      bx.strokeStyle = 'rgb(35,35,35)'; bx.lineWidth = 1.4;
      ctx.beginPath(); bx.beginPath(); ctx.moveTo(x, y); bx.moveTo(x, y);
      for (let k = 0; k < 6; k++) { x += (rn() - 0.5) * 12; y += 5 + rn() * 14; ctx.lineTo(x, y); bx.lineTo(x, y); }
      ctx.stroke(); bx.stroke();
    }
    for (let i = 0; i < (isWide ? 10 : 6); i++) { // oil drips: dark and glossy
      const ox = 14 + rn() * (W - 28), oy = rn() * 512, orx = 2 + rn() * 5, ory = 3 + rn() * 9;
      ctx.fillStyle = 'rgba(2,2,5,0.4)'; ctx.beginPath(); ctx.ellipse(ox, oy, orx, ory, 0, 0, 6.3); ctx.fill();
      rx.fillStyle = 'rgb(105,105,105)'; rx.beginPath(); rx.ellipse(ox, oy, orx, ory, 0, 0, 6.3); rx.fill();
    }
    const edgeG = ctx.createLinearGradient(0, 0, W, 0); // gutter dirt along both kerbs
    edgeG.addColorStop(0, 'rgba(40,34,26,0.4)'); edgeG.addColorStop(0.07, 'rgba(40,34,26,0)');
    edgeG.addColorStop(0.93, 'rgba(40,34,26,0)'); edgeG.addColorStop(1, 'rgba(40,34,26,0.4)');
    ctx.fillStyle = edgeG; ctx.fillRect(0, 0, W, 512);
    const wrap = (k) => { const t = new THREE.CanvasTexture(k); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8; return t; };
    var extra = { rough: wrap(rc), bump: wrap(bc) };
  }

  const tex = new THREE.CanvasTexture(c);
  tex.wrapS = THREE.RepeatWrapping;
  tex.wrapT = THREE.RepeatWrapping;
  tex.anisotropy = 8;
  tex.colorSpace = THREE.SRGBColorSpace;
  if (typeof extra !== 'undefined') tex.userData.maps = extra;
  return tex;
}

/** Indian city street: tarmac mended a hundred times, potholes with gravel, dust blown in from both edges, a worn centre line.
 *  gali: cement and brick paving with a drain along both walls. */
function desiTexture(gali) {
  const W = 512, H = 1024, mk = () => { const c = document.createElement('canvas'); c.width = W; c.height = H; return c; };
  const cs = [mk(), mk(), mk()], [ctx, rx, bx] = cs.map((c) => c.getContext('2d')); let sd = gali ? 99 : 1234;
  const rn = () => { sd = (sd * 1664525 + 1013904223) >>> 0; return sd / 4294967296; };
  const fill = (g, c) => { g.fillStyle = c; g.fillRect(0, 0, W, H); };
  fill(ctx, gali ? '#5b554c' : '#3a3a3b'); fill(rx, '#dcdcdc'); fill(bx, '#808080');
  const wrapY = (y, h, f) => { f(y); if (y + h > H) f(y - H); if (y - h < 0) f(y + H); }; // the texture repeats along the road
  const blob = (g, x, y, r, col) => wrapY(y, r * 1.4, (yy) => { g.fillStyle = col; g.beginPath(); for (let i = 0; i <= 14; i++) { const a = (i / 14) * 6.2832, q = r * (0.72 + 0.3 * Math.abs(Math.sin(a * 2.3 + x)) + 0.12 * Math.sin(a * 5 + y)); g.lineTo(x + Math.cos(a) * q, yy + Math.sin(a) * q * 1.3); } g.fill(); });
  for (let i = 0; i < (gali ? 9000 : 22000); i++) { const x = rn() * W, y = rn() * H, l = rn(); ctx.fillStyle = l < 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(205,195,175,0.12)'; ctx.fillRect(x, y, 1.6, 1.6); const g = 96 + (rn() * 70 | 0); bx.fillStyle = `rgb(${g},${g},${g})`; bx.fillRect(x, y, 1.6, 1.6); }
  if (gali) { // brick-on-edge paving showing through worn cement
    for (let y = 0; y < H; y += 8) for (let x = (y / 8 % 2) * 11 - 11; x < W; x += 22) { if (Math.sin(x * 0.0105 + 1) + Math.sin(y * 6.2832 / H * 3 + x * 0.005) + rn() * 0.9 < 0.45) continue; const t = 64 + rn() * 30; ctx.fillStyle = `rgba(${t + 17},${t},${t - 11},0.8)`; ctx.fillRect(x + 1, y + 1, 20, 6.5); bx.fillStyle = '#9a9a9a'; bx.fillRect(x + 1, y + 1, 20, 6.5); }
  } else {
    ctx.fillStyle = 'rgba(214,206,186,0.5)'; for (let y = 10; y < H; y += 128) for (let k = 0; k < 14; k++) if (rn() > 0.3) ctx.fillRect(W / 2 - 4 + rn() * 1.5, y + k * 4, 7, 4); // what is left of the centre line
    for (const c of [W * 0.27, W * 0.73]) for (const s of [-26, 26]) for (let y = 0; y < H; y += 8) { ctx.fillStyle = `rgba(14,14,15,${0.12 + rn() * 0.14})`; ctx.fillRect(c + s - 13, y, 26, 8); rx.fillStyle = 'rgb(168,168,168)'; rx.fillRect(c + s - 12, y, 24, 8); }
  }
  for (let i = 0; i < (gali ? 4 : 6); i++) { // patches, each from another year; ragged edges, or they tile into a chequer board
    const w = 34 + rn() * (gali ? 50 : 90), h = 40 + rn() * 110, x = rn() * (W - w), y = rn() * H, c = ['rgba(18,18,19,0.3)', 'rgba(30,30,32,0.26)', 'rgba(128,120,106,0.16)'][Math.floor(rn() * 3)], P = [];
    for (const [x0, y0, x1, y1] of [[0, 0, w, 0], [w, 0, w, h], [w, h, 0, h], [0, h, 0, 0]]) for (let k = 0; k < 6; k++) P.push([x0 + (x1 - x0) * k / 6 + (rn() - 0.5) * 13, y0 + (y1 - y0) * k / 6 + (rn() - 0.5) * 13]);
    wrapY(y, h, (yy) => { for (const [g, col] of [[ctx, c], [bx, '#939393']]) { g.fillStyle = col; g.beginPath(); for (const [a, b] of P) g.lineTo(x + a, yy + b); g.closePath(); g.fill(); } bx.strokeStyle = '#5c5c5c'; bx.lineWidth = 2; bx.stroke(); });
  }
  for (let i = 0; i < (gali ? 5 : 9); i++) { // potholes: broken rim, gravel and dust inside
    const x = W * (0.12 + rn() * 0.76), y = rn() * H, r = 10 + rn() * (gali ? 18 : 22);
    blob(ctx, x, y, r * 1.18, 'rgba(14,13,12,0.6)'); blob(ctx, x, y, r, 'rgba(66,58,48,0.94)'); blob(bx, x, y, r * 1.12, '#5a5a5a'); blob(bx, x, y, r * 0.9, '#2e2e2e'); blob(rx, x, y, r, '#f4f4f4');
    for (let k = 0; k < r * 5; k++) { const a = rn() * 6.28, q = Math.sqrt(rn()) * r * 0.95, g = 44 + rn() * 58; ctx.fillStyle = `rgb(${g + 12},${g + 4},${g - 8})`; ctx.fillRect(x + Math.cos(a) * q, y + Math.sin(a) * q * 1.2, 2 + rn() * 2, 2 + rn() * 2); }
  }
  for (let i = 0; i < (gali ? 14 : 34); i++) { // cracks
    let x = rn() * W, y = rn() * H; for (const [g, c, l] of [[ctx, 'rgba(8,8,8,0.7)', 1.6], [bx, 'rgb(34,34,34)', 2]]) { const k0 = sd; g.strokeStyle = c; g.lineWidth = l; g.beginPath(); let a = x, b = y; g.moveTo(a, b); for (let k = 0; k < 9; k++) { a += (rn() - 0.5) * 26; b += 5 + rn() * 17; g.lineTo(a, b); } g.stroke(); if (g === ctx) sd = k0; }
  }
  for (let i = 0; i < (gali ? 10 : 26); i++) { const x = rn() * W, y = rn() * H, r = 4 + rn() * 13; blob(ctx, x, y, r, i % 5 ? 'rgba(6,6,8,0.32)' : 'rgba(110,26,18,0.4)'); blob(rx, x, y, r, '#8c8c8c'); } // oil, and paan
  for (let i = 0; i < (gali ? 40 : 110); i++) { const x = rn() * W, y = rn() * H; ctx.save(); ctx.translate(x, y); ctx.rotate(rn() * 3); ctx.fillStyle = ['#a59c86', '#8d3a2c', '#c4bfae', '#4f6a7c'][Math.floor(rn() * 4)]; ctx.globalAlpha = 0.6; ctx.fillRect(0, 0, 2 + rn() * 5, 2 + rn() * 3); ctx.restore(); } // wrappers and leaves pressed into the road
  const e = ctx.createLinearGradient(0, 0, W, 0), dust = gali ? '70,60,46' : '132,112,84', w = gali ? 0.16 : 0.13; e.addColorStop(0, `rgba(${dust},0.92)`); e.addColorStop(w * 0.5, `rgba(${dust},0.5)`); e.addColorStop(w, `rgba(${dust},0)`); e.addColorStop(1 - w, `rgba(${dust},0)`); e.addColorStop(1 - w * 0.5, `rgba(${dust},0.5)`); e.addColorStop(1, `rgba(${dust},0.92)`); fill(ctx, e);
  if (gali) for (const x of [8, W - 32]) { ctx.fillStyle = '#17181a'; ctx.fillRect(x, 0, 24, H); ctx.fillStyle = 'rgba(70,82,72,0.6)'; ctx.fillRect(x + 7, 0, 10, H); bx.fillStyle = '#1c1c1c'; bx.fillRect(x, 0, 24, H); rx.fillStyle = '#5c5c5c'; rx.fillRect(x + 5, 0, 14, H); }
  const tex = cs.map((c) => { const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 16; return t; });
  tex[0].colorSpace = THREE.SRGBColorSpace; tex[0].userData.maps = { rough: tex[1], bump: tex[2] }; return tex[0];
}

const _m4 = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
const _pos = new THREE.Vector3();
const _scl = new THREE.Vector3();
const _v = new THREE.Vector3();
const _col = new THREE.Color();

export function mergeFlatParts(parts, material) {
  if (!parts.length) return null;
  let total = 0;
  for (let i = 0; i < parts.length; i++) {
    const g = parts[i].geo;
    total += g.index ? g.index.count : g.attributes.position.count;
  }

  const outPos = new Float32Array(total * 3);
  const outCol = new Float32Array(total * 3);
  let off = 0;

  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    const g = p.geo;
    const pAttr = g.attributes.position;
    const idx = g.index;
    const count = idx ? idx.count : pAttr.count;

    _pos.set(p.pos[0], p.pos[1], p.pos[2]);
    _e.set(p.rot ? p.rot[0] : 0, p.rot ? p.rot[1] : 0, p.rot ? p.rot[2] : 0, 'YXZ');
    _q.setFromEuler(_e);
    _scl.set(p.scale[0], p.scale[1], p.scale[2]);
    _m4.compose(_pos, _q, _scl);
    _col.setHex(p.color ?? 0xffffff);

    for (let k = 0; k < count; k++) {
      const vi = idx ? idx.getX(k) : k;
      const o3 = (off + k) * 3;
      _v.fromBufferAttribute(pAttr, vi).applyMatrix4(_m4);
      outPos[o3] = _v.x;
      outPos[o3 + 1] = _v.y;
      outPos[o3 + 2] = _v.z;
      outCol[o3] = _col.r;
      outCol[o3 + 1] = _col.g;
      outCol[o3 + 2] = _col.b;
    }
    off += count;
  }

  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(outPos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(outCol, 3));
  geo.computeVertexNormals();
  geo.computeBoundingSphere();
  return new THREE.Mesh(weldGeometry(geo), material);
}

function smoothstep(edge0, edge1, x) {
  const t = THREE.MathUtils.clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

function buildRoundedRingStations(halfExtent = 340, cornerRadius = 85, stepDist = 6.0) {
  const R = cornerRadius;
  const H = halfExtent;
  const straightLen = 2 * (H - R);
  const arcLen = Math.PI * 0.5 * R;
  const totalPerimeter = 4 * straightLen + 4 * arcLen;
  const numSteps = Math.round(totalPerimeter / stepDist);

  const segs = [
    { type: 'line', len: straightLen, x0: -H + R, z0: -H, dx: 1, dz: 0 },
    { type: 'arc',  len: arcLen, cx: H - R, cz: -H + R, a0: -Math.PI * 0.5, a1: 0 },
    { type: 'line', len: straightLen, x0: H, z0: -H + R, dx: 0, dz: 1 },
    { type: 'arc',  len: arcLen, cx: H - R, cz: H - R, a0: 0, a1: Math.PI * 0.5 },
    { type: 'line', len: straightLen, x0: H - R, z0: H, dx: -1, dz: 0 },
    { type: 'arc',  len: arcLen, cx: -H + R, cz: H - R, a0: Math.PI * 0.5, a1: Math.PI },
    { type: 'line', len: straightLen, x0: -H, z0: H - R, dx: 0, dz: -1 },
    { type: 'arc',  len: arcLen, cx: -H + R, cz: -H + R, a0: Math.PI, a1: Math.PI * 1.5 },
  ];

  const pts = [];
  for (let i = 0; i <= numSteps; i++) {
    let d = (i / numSteps) * totalPerimeter;
    if (d >= totalPerimeter) d = 0;

    let acc = 0;
    for (let s = 0; s < segs.length; s++) {
      const seg = segs[s];
      if (d <= acc + seg.len || s === segs.length - 1) {
        const localD = Math.min(seg.len, Math.max(0, d - acc));
        const t = localD / seg.len;
        if (seg.type === 'line') {
          pts.push({
            x: seg.x0 + seg.dx * localD,
            z: seg.z0 + seg.dz * localD,
            tx: seg.dx,
            tz: seg.dz,
          });
        } else {
          const a = seg.a0 + (seg.a1 - seg.a0) * t;
          pts.push({
            x: seg.cx + Math.cos(a) * R,
            z: seg.cz + Math.sin(a) * R,
            tx: -Math.sin(a),
            tz: Math.cos(a),
          });
        }
        break;
      }
      acc += seg.len;
    }
  }
  return pts;
}

function buildStraightStations(x0, z0, x1, z1, stepDist = 6.0) {
  const dx = x1 - x0;
  const dz = z1 - z0;
  const len = Math.hypot(dx, dz) || 1;
  const steps = Math.max(2, Math.round(len / stepDist));
  const tx = dx / len;
  const tz = dz / len;
  const pts = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    pts.push({ x: x0 + dx * t, z: z0 + dz * t, tx, tz });
  }
  return pts;
}

function buildSplineStations(controlPtsXZ, samples = 100) {
  const pts3 = controlPtsXZ.map(([x, z]) => new THREE.Vector3(x, 0, z));
  const curve = new THREE.CatmullRomCurve3(pts3, false, 'catmullrom', 0.35);
  const sampled = curve.getSpacedPoints(samples);
  const count = sampled.length;
  const out = [];
  for (let i = 0; i < count; i++) {
    const curr = sampled[i];
    const prev = sampled[Math.max(0, i - 1)];
    const next = sampled[Math.min(count - 1, i + 1)];
    const tx = next.x - prev.x;
    const tz = next.z - prev.z;
    const len = Math.hypot(tx, tz) || 1;
    out.push({ x: curr.x, z: curr.z, tx: tx / len, tz: tz / len });
  }
  return out;
}

export class RoadNetwork {
  constructor(scene, smash = null) {
    this.scene = scene;
    this.smash = smash;
    this.group = new THREE.Group();
    this.routes = [];
    this.collisionSamples = [];
    this.roundabouts = [];

    this.cellSize = 20;
    this.deckGrid = new Map();
    this.wallGrid = new Map();
    this._gridVer = 0;
    this._wnCache = new Map();
    this._checkedIds = new Set();
    this._nextColliderId = 1;

    this.structParts = [];
    this.glowParts = [];
    this.prims = {
      box: new THREE.BoxGeometry(1, 1, 1),
      cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 8),
      round: new THREE.CylinderGeometry(0.5, 0.5, 1, 24),
    };

    this.highwayTex = createAsphaltTexture('highway');
    this.avenueTex = createAsphaltTexture('avenue');
    this.gullyTex = createAsphaltTexture('gully');
    this.puddleMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.08, metalness: 0.0, transparent: true, opacity: 0, visible: false, polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -4 });
    this.puddleParts = [];

    this.highwayMat = new THREE.MeshStandardMaterial({
      map: this.highwayTex,
      roughnessMap: this.highwayTex.userData.maps?.rough,
      bumpMap: this.highwayTex.userData.maps?.bump,
      bumpScale: 1.2,
      roughness: 1.0,
      metalness: 0.08,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2,
    });
    this.avenueMat = new THREE.MeshStandardMaterial({
      map: this.avenueTex,
      roughnessMap: this.avenueTex.userData.maps?.rough,
      bumpMap: this.avenueTex.userData.maps?.bump,
      bumpScale: 1.2,
      roughness: 1.0,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.gullyMat = new THREE.MeshStandardMaterial({
      map: this.gullyTex,
      roughness: 0.94,
      metalness: 0.04,
      polygonOffset: true,
      polygonOffsetFactor: -1,
      polygonOffsetUnits: -1,
    });
    this.desiTex = desiTexture(false);
    this.desiGaliTex = desiTexture(true);
    const desi = (t) => new THREE.MeshStandardMaterial({ map: t, roughnessMap: t.userData.maps.rough, bumpMap: t.userData.maps.bump, bumpScale: 1.6, roughness: 1.0, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.desiMat = desi(this.desiTex);
    this.desiGaliMat = desi(this.desiGaliTex);
    this.dirtTex = createAsphaltTexture('dirt');
    this.neonTex = createAsphaltTexture('neon');
    this.dirtMat = new THREE.MeshStandardMaterial({ map: this.dirtTex, roughness: 1.0, metalness: 0.0, polygonOffset: true, polygonOffsetFactor: -1, polygonOffsetUnits: -1 });
    this.neonMat = new THREE.MeshStandardMaterial({ map: this.neonTex, roughness: 0.55, metalness: 0.25, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 });
    this.signalJunctions = [];
    this.roadLamps = [];
    this._utilTiles = new Map();
    this.breakables = [];
    this._brkGrid = new Map();
    this._fallActive = [];
    this._fallPool = [];
    this.onBreak = null;
    this.onLampDead = null;
    this.boostPads = [];
    this._sampleGrid = new Map();
    this.plazaMat = new THREE.MeshStandardMaterial({
      color: 0x20252e,
      roughness: 0.90,
      metalness: 0.06,
      polygonOffset: true,
      polygonOffsetFactor: -3,
      polygonOffsetUnits: -3,
    });
    this.sidewalkMat = new THREE.MeshStandardMaterial({
      color: 0xa09d96, // was 0xc6ccd6: pavements read as snow under the midday sun
      map: TextureFactory.getPavingTexture(),
      flatShading: true,
      roughness: 0.90,
    });
    this.structMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      roughness: 0.80,
      metalness: 0.16,
    });
    this.glowMat = lampsOffByDay(new THREE.MeshBasicMaterial({
      vertexColors: true,
      toneMapped: false,
    }));

    for (const m of [this.highwayMat, this.avenueMat, this.desiMat]) applySurface(m, 'road', m === this.avenueMat);
    applySurface(this.sidewalkMat, 'pave');
    applySurface(this.plazaMat, 'pave');
    this.plazaMat.color.setHex(0x4a4a48);
    applySurface(this.structMat, 'concrete');
    this.structMat.metalness = 0.02;
    this.structMat.roughness = 0.88;

    this.buildMultiLevelPlannedCity();
    this.buildSampleGrid();
    this._addRoadSkirts();

    // one mesh per 160 m tile: a single world-sized mesh is never frustum-culled (it was ~half a million triangles in
    // every pass, for a view that shows a tenth of them)
    const tiled = (parts, mat, setup) => {
      const tiles = new Map();
      for (const p of parts) {
        const k = `${Math.floor(p.pos[0] / 160)},${Math.floor(p.pos[2] / 160)}`;
        let a = tiles.get(k);
        if (!a) tiles.set(k, (a = []));
        a.push(p);
      }
      for (const a of tiles.values()) {
        const m = mergeFlatParts(a, mat);
        if (!m) continue;
        m.userData.noMerge = true;
        setup?.(m);
        this.group.add(m);
      }
    };
    tiled(this.structParts, this.structMat, (m) => { m.castShadow = true; m.receiveShadow = true; });
    tiled(this.glowParts, this.glowMat);
    tiled(this.puddleParts, this.puddleMat, (m) => { m.renderOrder = 2; });

    // roadside lamp posts + power lines: one instanced mesh per 360 m tile (frustum-culled) so each pole can break
    this._buildUtilityMeshes();

    this.structParts.length = 0;
    this.glowParts.length = 0;
    this.puddleParts.length = 0;
    this._mergeStaticMeshes();
    this._buildFlatGrid();
    this.scene.add(this.group);
  }

  registerInGrid(grid, entry, cx, cz, radius) {
    this._gridVer++;
    const minX = Math.floor((cx - radius) / this.cellSize);
    const maxX = Math.floor((cx + radius) / this.cellSize);
    const minZ = Math.floor((cz - radius) / this.cellSize);
    const maxZ = Math.floor((cz + radius) / this.cellSize);
    for (let gx = minX; gx <= maxX; gx++) {
      for (let gz = minZ; gz <= maxZ; gz++) {
        const k = `${gx},${gz}`;
        let arr = grid.get(k);
        if (!arr) {
          arr = [];
          grid.set(k, arr);
        }
        arr.push(entry);
      }
    }
  }

  addWallCollider(cx, cz, yaw, halfW, halfL, minY, maxY) {
    const entry = {
      id: this._nextColliderId++,
      cx,
      cz,
      cos: Math.cos(yaw),
      sin: Math.sin(yaw),
      halfW,
      halfL,
      minY,
      maxY,
    };
    this.registerInGrid(this.wallGrid, entry, cx, cz, Math.hypot(halfW, halfL) + 2.5);
    return entry;
  }

  addDeckSegment(cx, cz, yaw, roadHalfW, totalHalfW, halfL, y0, y1) {
    const entry = {
      id: this._nextColliderId++,
      cx,
      cz,
      cos: Math.cos(yaw),
      sin: Math.sin(yaw),
      roadHalfW,
      totalHalfW,
      halfL,
      y0,
      y1,
    };
    this.registerInGrid(this.deckGrid, entry, cx, cz, Math.hypot(totalHalfW, halfL) + 2.5);
  }

  isNearJunction(junctions, x, z, extra = 0) {
    if (!junctions || junctions.length === 0) return false;
    for (let i = 0; i < junctions.length; i++) {
      const j = junctions[i];
      const r = j.r + extra;
      const dx = x - j.x;
      const dz = z - j.z;
      if (dx * dx + dz * dz < r * r) return true;
    }
    return false;
  }

  addIntersectionPlaza(x, z, size = 16.5) {
    const y = getTerrainHeight(x, z) + 0.11;
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(size, size), this.plazaMat);
    mesh.rotation.x = -Math.PI / 2;
    mesh.position.set(x, y, z);
    mesh.receiveShadow = true;
    this.group.add(mesh);
    this.collisionSamples.push({ x, z, r: size * 0.62 + 1.5 });
  }

  // Where the ground falls away beside a ground road, a stone wall hangs from the pavement edge down to it, so the road
  // never floats over a gap. Walls only, no top: whatever the slope, nothing can end up lying over a carriageway.
  _addRoadSkirts() {
    const CELL = 24, grid = new Map();
    for (const road of this._polys || []) {
      const st = road.stations;
      for (let i = 0; i + 1 < st.length; i++) {
        const a = st[i], c = st[i + 1], pad = road.half + 1, seg = { a, c, road, i };
        for (let gx = Math.floor((Math.min(a.x, c.x) - pad) / CELL); gx <= Math.floor((Math.max(a.x, c.x) + pad) / CELL); gx++)
          for (let gz = Math.floor((Math.min(a.z, c.z) - pad) / CELL); gz <= Math.floor((Math.max(a.z, c.z) + pad) / CELL); gz++) {
            const k = gx * 100003 + gz;
            let l = grid.get(k);
            if (!l) grid.set(k, (l = []));
            l.push(seg);
          }
      }
    }
    // would a wall here (top at y) stand across a road? (one passing well above it does not count)
    const crosses = (road, i, x, z, y) => {
      for (const s of grid.get(Math.floor(x / CELL) * 100003 + Math.floor(z / CELL)) || []) {
        if (s.road === road && Math.abs(s.i - i) <= 3) continue;
        const dx = s.c.x - s.a.x, dz = s.c.z - s.a.z, l2 = dx * dx + dz * dz || 1;
        const t = Math.max(0, Math.min(1, ((x - s.a.x) * dx + (z - s.a.z) * dz) / l2));
        if (Math.hypot(x - s.a.x - dx * t, z - s.a.z - dz * t) > s.road.half + 0.6) continue;
        if (s.a.yC + (s.c.yC - s.a.yC) * t < y + 0.6) return true;
      }
      return false;
    };
    for (const road of this._polys || []) {
      if (road.isFlyover) continue;
      const st = road.stations;
      for (let i = 0; i + 1 < st.length; i++) {
        const a = st[i], c = st[i + 1];
        if (road.bridgeFlags[i] || road.bridgeFlags[i + 1] || !a.paved || !c.paved || (a.elev + c.elev) * 0.5 >= 0.5) continue;
        for (const side of [-1, 1]) {
          const [ax, ay, az] = side < 0 ? [a.olx, a.yOL, a.olz] : [a.orx, a.yOR, a.orz];
          const [cx, cy, cz] = side < 0 ? [c.olx, c.yOL, c.olz] : [c.orx, c.yOR, c.orz];
          const mx = (ax + cx) / 2, mz = (az + cz) / 2, my = (ay + cy) / 2, nx = (a.nx + c.nx) / 2, nz = (a.nz + c.nz) / 2;
          let drop = 0;
          for (const o of [0.8, 2.4]) drop = Math.max(drop, my - getTerrainHeight(mx + nx * side * o, mz + nz * side * o));
          if (drop <= 0.9 || crosses(road, i, mx, mz, my) || crosses(road, i, ax, az, ay) || crosses(road, i, cx, cz, cy)) continue;
          const t = Math.min(26, drop + 1.2);
          const top = [ax - mx, ay - 0.02, az - mz], end = [cx - mx, cy - 0.02, cz - mz];
          const low = [top[0], top[1] - t, top[2]], lowEnd = [end[0], end[1] - t, end[2]];
          const quad = side > 0 ? [top, low, end, end, low, lowEnd] : [top, end, low, end, lowEnd, low]; // facing away from the road
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.Float32BufferAttribute(quad.flat(), 3));
          this.structParts.push({ geo, color: 0x78716c, pos: [mx, 0, mz], scale: [1, 1, 1] });
        }
      }
    }
    this._polys = null;
  }

  buildMultiLevelPlannedCity() {
    const gridXs = [-240, -120, 0, 120, 240];
    const gridZs = [-120, 0, 120, 240];

    const junctions = [];
    for (let xi = 0; xi < gridXs.length; xi++) {
      for (let zi = 0; zi < gridZs.length; zi++) {
        const x = gridXs[xi];
        const z = gridZs[zi];
        junctions.push({ x, z, r: 12.5 });
        this.addIntersectionPlaza(x, z, 15.6);
      }
    }
    const ringJunctions = [
      { x: 0, z: 340, r: 24 },
      { x: 0, z: -340, r: 24 },
      { x: -340, z: 60, r: 24 },
      { x: 340, z: 60, r: 24 },
      { x: -240, z: 340, r: 24 },
      { x: 240, z: 340, r: 24 },
    ];
    ringJunctions.forEach((j) => junctions.push(j));

    // ==================== 1. OUTER 6-LANE COASTAL RING HIGHWAY (R = 340m) ====================
    this.buildRoadFromStations(buildRoundedRingStations(340, 85, 6.0), {
      name: 'coastal_ring_highway',
      width: 20.0,
      sidewalkW: 1.8,
      closed: true,
      hasDivider: true,
      hasSideWalls: false,
      variant: 'highway',
      junctions,
    });

    // ==================== 2. LEVEL-0 CITY GRID AVENUES (14m WIDE) ====================
    gridXs.forEach((x) => {
      let zEnd = x === 0 || x === -240 || x === 240 ? 340 : 240;
      let zBeg = -120;
      // the centre avenue is carried by the express overpass at both ends (its ramps ARE the road there):
      // a ground road under a low ramp deck would overlap it, so the ground avenue only runs between the two cross streets
      if (x === 0) { zBeg = 0; zEnd = 240; }
      this.buildRoadFromStations(buildStraightStations(x, zBeg, x, zEnd, 6.0), {
        name: `avenue_ns_${x}`,
        width: 14.0,
        sidewalkW: 1.8,
        closed: false,
        hasDivider: false,
        hasSideWalls: false,
        variant: 'avenue',
        junctions,
      });
    });

    gridZs.forEach((z) => {
      this.buildRoadFromStations(buildStraightStations(-240, z, 240, z, 6.0), {
        name: `avenue_ew_${z}`,
        width: 14.0,
        sidewalkW: 1.8,
        closed: false,
        hasDivider: false,
        hasSideWalls: false,
        variant: 'avenue',
        junctions,
      });
    });

    // ==================== 3. NEIGHBORHOOD GULLYS / ALLEYS (6.5m WIDE) ====================
    const gullyXs = [-180, -60, 60, 180];
    gullyXs.forEach((gx) => {
      this.buildRoadFromStations(buildStraightStations(gx, 7, gx, 113, 6.0), {
        name: `gully_n_${gx}`,
        width: 6.5,
        sidewalkW: 0.7,
        closed: false,
        hasDivider: false,
        hasSideWalls: false,
        variant: 'gully',
        junctions,
      });
      this.buildRoadFromStations(buildStraightStations(gx, 127, gx, 233, 6.0), {
        name: `gully_s_${gx}`,
        width: 6.5,
        sidewalkW: 0.7,
        closed: false,
        hasDivider: false,
        hasSideWalls: false,
        variant: 'gully',
        junctions,
      });
    });

    // ==================== 4A. LEVEL-1 ELEVATED EAST-WEST FLYOVER (+6.5m ALONG z = 60) ====================
    this.buildRoadFromStations(buildStraightStations(-336, 60, 336, 60, 6.0), {
      name: 'metro_elevated_flyover',
      width: 20.0,
      sidewalkW: 1.6,
      closed: false,
      elevPeak: 6.5,
      rampStart: 0.02,
      rampTop: 0.11,
      rampDownStart: 0.89,
      rampEnd: 0.98,
      hasDivider: true,
      hasSideWalls: true,
      isFlyover: true,
      variant: 'highway',
      junctions,
    });

    // ==================== 4B. LEVEL-2 NORTH-SOUTH EXPRESS OVERPASS (+14.5m ALONG x = 0) ====================
    // Crosses 8m ABOVE the E-W Flyover at (0, 60) -> True 3-Level AAA Stack Interchange!
    this.buildRoadFromStations(buildStraightStations(0, -110, 0, 336, 6.0), {
      name: 'ns_express_overpass_L2',
      width: 18.0,
      sidewalkW: 1.5,
      closed: false,
      elevPeak: 14.5,
      rampGrade: 12,
      rampStart: 0.03,
      rampTop: 0.16,
      rampDownStart: 0.84,
      rampEnd: 0.97,
      hasDivider: true,
      hasSideWalls: true,
      isFlyover: true,
      variant: 'highway',
      junctions,
    });

    // ==================== 4C. OVERHEAD GREEN HIGHWAY SIGN GANTRIES ====================
    const addGantry = (gx, gz, yaw, spanW = 24, baseY = 0) => {
      const gBox = this.prims.box;
      const gCyl = this.prims.cyl;
      const cos = Math.cos(yaw);
      const sin = Math.sin(yaw);
      const half = spanW * 0.5;
      this.structParts.push(
        { geo: gCyl, color: 0x64748b, pos: [gx - cos * half, baseY + 4.2, gz + sin * half], scale: [0.42, 8.4, 0.42] },
        { geo: gCyl, color: 0x64748b, pos: [gx + cos * half, baseY + 4.2, gz - sin * half], scale: [0.42, 8.4, 0.42] },
        { geo: gBox, color: 0x475569, pos: [gx, baseY + 8.1, gz], rot: [0, yaw, 0], scale: [spanW + 0.8, 0.55, 0.55] },
        { geo: gBox, color: 0x15803d, pos: [gx, baseY + 7.8, gz], rot: [0, yaw, 0], scale: [spanW * 0.46, 2.1, 0.22] }
      );
      this.glowParts.push(
        { geo: gBox, color: 0xf8fafc, pos: [gx, baseY + 8.15, gz], rot: [0, yaw, 0], scale: [spanW * 0.34, 0.26, 0.28] },
        { geo: gBox, color: 0xf8fafc, pos: [gx, baseY + 7.45, gz], rot: [0, yaw, 0], scale: [spanW * 0.24, 0.22, 0.28] },
        { geo: gBox, color: 0xfacc15, pos: [gx - cos * (half * 0.6), baseY + 6.9, gz + sin * (half * 0.6)], rot: [0, yaw, 0], scale: [0.6, 0.16, 0.35] },
        { geo: gBox, color: 0xfacc15, pos: [gx + cos * (half * 0.6), baseY + 6.9, gz - sin * (half * 0.6)], rot: [0, yaw, 0], scale: [0.6, 0.16, 0.35] }
      );
    };

    addGantry(-250, 60, Math.PI / 2, 24, 2.2);
    addGantry( 250, 60, Math.PI / 2, 24, 2.2);
    addGantry(   0, 290, 0,          22, 2.2);
    addGantry(   0, 340, 0,          24, 0.0);

    // ==================== 5. VINEWOOD HILLS SCENIC ROAD ====================
    this.buildRoadFromStations(
      buildSplineStations(
        [
          [   0, -122],
          [ -54, -168],
          [-112, -210],
          [ -34, -254],
          [  92, -284],
          [  40, -316],
          [   0, -340],
        ],
        120
      ),
      {
        name: 'vinewood_hill_road',
        width: 12.6,
        sidewalkW: 1.2,
        closed: false,
        hasDivider: false,
        hasSideWalls: true,
        variant: 'avenue',
        junctions,
      }
    );

    this.signalJunctions = [];
    for (let xi = 0; xi < gridXs.length; xi++) for (let zi = 0; zi < gridZs.length; zi++) this.signalJunctions.push({ x: gridXs[xi], z: gridZs[zi] });

    buildBayRoads(this, junctions, { buildStraightStations });
    buildMetro(this);
    resolveLandmarks(this);
  }

  buildRoadFromStations(
    rawPts,
    {
      width = 14.0,
      sidewalkW = 1.6,
      closed = false,
      elevPeak = 0,
      rampGrade = 16, // ramp length per metre of rise (16 = ~6% average slope)
      rampStart = 0.02,
      rampTop = 0.12,
      rampDownStart = 0.88,
      rampEnd = 0.98,
      hasDivider = false,
      hasSideWalls = false,
      isFlyover = false,
      variant = 'avenue',
      junctions = null,
      name = 'road',
      grade = false,
      noEnds = false,
      desiFrom = null, // south of this z the road is a worn Indian city street
      cuts = null, // [x0, x1, z0, z1] of crossing carriageways: no pavement, kerb or lamp there
      crossZ = null, // flyover: streets passing below, no pillar on them
    }
  ) {
    const count = rawPts.length;
    const halfW = width * 0.5;
    const totalHalfW = halfW + sidewalkW;
    const inCut = cuts ? (x, z, m = 0) => cuts.some((q) => x > q[0] - m && x < q[1] + m && z > q[2] - m && z < q[3] + m) : () => false;

    // ---- Rivers: any station inside a river's influence becomes a causeway/bridge (terrain not carved there)
    const bridgeFlags = new Array(count).fill(false);
    for (let i = 0; i < count; i++) {
      if (riverInfluence(rawPts[i].x, rawPts[i].z) > 0.02) {
        for (let k = Math.max(0, i - 2); k <= Math.min(count - 1, i + 2); k++) bridgeFlags[k] = true;
      }
    }
    const bridgeR = totalHalfW + 3.5;
    for (let i = 0; i < count; i++) {
      if (bridgeFlags[i]) registerBridgeZone(rawPts[i].x, rawPts[i].z, bridgeR + 4);
    }

    // ---- Graded roads: smooth the centre-line profile (max ~11% grade) and level the ground across the road so it
    //      never tilts sideways or "folds" over ridges. Mountain roads asked for it; now any road that would climb
    //      steeper than 8% on raw terrain gets it too (cliff-steep sections used to throw cars into the air).
    if (!grade && !isFlyover && count > 3) {
      let steep = 0;
      let hPrev = getTerrainHeight(rawPts[0].x, rawPts[0].z);
      for (let i = 1; i < count; i++) {
        const h = getTerrainHeight(rawPts[i].x, rawPts[i].z);
        const dd = Math.hypot(rawPts[i].x - rawPts[i - 1].x, rawPts[i].z - rawPts[i - 1].z) || 1;
        steep = Math.max(steep, Math.abs(h - hPrev) / dd);
        hPrev = h;
      }
      if (steep > 0.08) grade = true;
    }
    if (grade && count > 3) {
      const raw = rawPts.map((q) => getTerrainHeight(q.x, q.z));
      let y = raw.slice();
      for (let pass = 0; pass < 5; pass++) {
        const n = y.slice();
        for (let i = 1; i < count - 1; i++) {
          let a = 0, c = 0;
          for (let k = -4; k <= 4; k++) {
            const j = Math.min(count - 1, Math.max(0, i + k));
            a += y[j];
            c++;
          }
          n[i] = a / c;
        }
        y = n;
      }
      const stepD = Math.max(1, Math.hypot(rawPts[1].x - rawPts[0].x, rawPts[1].z - rawPts[0].z));
      // slope limit: 11%, or whatever the two ends really need (a link joining a town plateau 8 m higher in 50 m cannot
      // do it at 11%: better a steady 17% climb than a 4 m cliff at the end). Both ends stay on the real ground so
      // the road meets the ring / junction / coast it connects to without a step.
      // places where this road crosses or merges into a road that already exists are pinned to that road's surface too
      const pin = new Array(count).fill(false);
      pin[0] = pin[count - 1] = true;
      if (this._stGrid) {
        for (let i = 1; i < count - 1; i++) {
          const gx = Math.floor(rawPts[i].x / 24), gz = Math.floor(rawPts[i].z / 24);
          let best = null, bd = 1e9;
          for (let dx = -1; dx <= 1; dx++) for (let dz = -1; dz <= 1; dz++) {
            const l = this._stGrid.get((gx + dx) * 100003 + gz + dz);
            if (!l) continue;
            for (let k = 0; k < l.length; k++) {
              const q = l[k];
              if ((q.e || 0) > 1.5) continue;
              const d = Math.hypot(q.x - rawPts[i].x, q.z - rawPts[i].z);
              if (d < q.hw + 3 && d < bd) { bd = d; best = q; }
            }
          }
          if (best) { raw[i] = best.y; y[i] = best.y; pin[i] = true; }
        }
      }
      let need = 0;
      for (let a = 0, i = 1; i < count; i++) {
        if (!pin[i]) continue;
        need = Math.max(need, (Math.abs(raw[i] - raw[a]) / Math.max(1, (i - a) * stepD)) * 1.35);
        a = i;
      }
      const maxD = Math.max(0.11, need) * stepD;
      for (let it = 0; it < 4; it++) {
        for (let i = 0; i < count; i++) if (pin[i]) y[i] = raw[i];
        for (let i = 1; i < count; i++) y[i] = Math.max(y[i - 1] - maxD, Math.min(y[i - 1] + maxD, y[i]));
        for (let i = 0; i < count; i++) if (pin[i]) y[i] = raw[i];
        for (let i = count - 2; i >= 0; i--) y[i] = Math.max(y[i + 1] - maxD, Math.min(y[i + 1] + maxD, y[i]));
      }
      for (let i = 0; i < count; i++) if (pin[i]) y[i] = raw[i];
      enableCorridors();
      for (let i = 0; i < count; i++) registerRoadCorridor(rawPts[i].x, rawPts[i].z, y[i] - 0.1, totalHalfW + 1.2, 16);
      this._gradeDbg = this._gradeDbg || {};
      this._gradeDbg[name] = { raw, y: y.slice() };
    }

    const roadPos = [];
    const roadUv = [];
    const roadIdx = [];
    const walkPos = [];
    const walkIdx = [];

    // ---- Elevated roads (flyovers, bridges): deck profile worked out up front.
    //  * ramps are as long as the climb needs (about 6% average grade, 9% at the steepest point of the S-curve):
    //    the old fixed fractions made short roads climb at 15-20% and the sudden slope read as a bump
    //  * the deck rides a smoothed ground line that never dips below sea level, so a bridge crosses the water at one
    //    height instead of sagging with the sea floor
    //  * at both feet the deck blends into the real terrain, so the road leaves the ground with no step
    let elevArr = null, baseArr = null;
    if (elevPeak > 0) {
      const d = new Array(count).fill(0);
      for (let i = 1; i < count; i++) d[i] = d[i - 1] + Math.hypot(rawPts[i].x - rawPts[i - 1].x, rawPts[i].z - rawPts[i - 1].z);
      const L = d[count - 1] || 1;
      const rampUp = Math.max((rampTop - rampStart) * L, elevPeak * rampGrade);
      const rampDn = Math.max((rampEnd - rampDownStart) * L, elevPeak * rampGrade);
      const upBeg = rampStart * L, upEnd = upBeg + rampUp;
      const dnEnd = rampEnd * L, dnBeg = dnEnd - rampDn;
      elevArr = d.map((x) => elevPeak * Math.min(smoothstep(upBeg, upEnd, x), 1 - smoothstep(dnBeg, dnEnd, x)));
      const hc0 = rawPts.map((q) => getTerrainHeight(q.x, q.z));
      let g = hc0.map((h) => Math.max(h, 0));
      const step = Math.max(1, L / Math.max(1, count - 1));
      const rad = Math.max(2, Math.round(45 / step));
      for (let pass = 0; pass < 3; pass++) {
        const n = g.slice();
        for (let i = 0; i < count; i++) {
          let a = 0, c = 0;
          for (let k = -rad; k <= rad; k++) { const j = Math.min(count - 1, Math.max(0, i + k)); a += g[j]; c++; }
          n[i] = a / c;
        }
        g = n;
      }
      baseArr = hc0.map((h, i) => {
        const w = Math.min(1, elevArr[i] / Math.max(0.5, elevPeak * 0.35));
        return h + (g[i] - h) * w;
      });
    }

    const stations = [];
    let accDist = 0;

    for (let i = 0; i < count; i++) {
      const curr = rawPts[i];
      if (i > 0) {
        const prev = rawPts[i - 1];
        accDist += Math.hypot(curr.x - prev.x, curr.z - prev.z);
      }

      const utx = curr.tx;
      const utz = curr.tz;
      const nx = -utz;
      const nz = utx;

      const elev = elevArr ? elevArr[i] : 0;

      const lx = curr.x - nx * halfW;
      const lz = curr.z - nz * halfW;
      const rx = curr.x + nx * halfW;
      const rz = curr.z + nz * halfW;

      const hc = getTerrainHeight(curr.x, curr.z);
      const hl = getTerrainHeight(lx, lz);
      const hr = getTerrainHeight(rx, rz);

      let yL, yC, yR;
      if (isFlyover && elev > 0.02) {
        const deckY = baseArr[i] + elev + 0.12;
        yL = deckY;
        yC = deckY;
        yR = deckY;
      } else {
        const lift = variant === 'gully' ? 0.06 : 0.08;
        yL = hl + lift;
        yC = hc + lift + 0.01;
        yR = hr + lift;
      }

      stations.push({
        x: curr.x,
        z: curr.z,
        yC,
        yL,
        yR,
        groundY: hc,
        elev,
        nx,
        nz,
        tx: utx,
        tz: utz,
        dist: accDist,
      });

      const vUv = accDist / (variant === 'highway' ? 18.0 : 14.0);
      roadPos.push(lx, yL, lz, curr.x, yC, curr.z, rx, yR, rz);
      roadUv.push(0, vUv, 0.5, vUv, 1, vUv);

      const olx = curr.x - nx * totalHalfW;
      const olz = curr.z - nz * totalHalfW;
      const orx = curr.x + nx * totalHalfW;
      const orz = curr.z + nz * totalHalfW;
      const fpLift = isFlyover ? 0.22 : 0.09;
      const yOL = isFlyover && elev > 0.02 ? yL + fpLift : getTerrainHeight(olx, olz) + fpLift + 0.03;
      const yOR = isFlyover && elev > 0.02 ? yR + fpLift : getTerrainHeight(orx, orz) + fpLift + 0.03;

      // the outer pavement edges, for the skirts hung under them once every road is laid
      Object.assign(stations[i], { olx, olz, yOL, orx, orz, yOR, paved: isFlyover || !(this.isNearJunction(junctions, curr.x, curr.z, 2.0) || inCut(curr.x, curr.z)) });

      walkPos.push(
        lx, yL + fpLift, lz,   olx, yOL, olz,
        rx, yR + fpLift, rz,   orx, yOR, orz
      );

      if (i < count - 1) {
        const b = i * 3;
        roadIdx.push(
          b,     b + 1, b + 3,  b + 1, b + 4, b + 3,
          b + 1, b + 2, b + 4,  b + 2, b + 5, b + 4
        );

        const skipWalk =
          !isFlyover && (this.isNearJunction(junctions, curr.x, curr.z, 2.0) || inCut((curr.x + rawPts[i + 1].x) / 2, (curr.z + rawPts[i + 1].z) / 2));
        if (!skipWalk) {
          const wb = i * 4;
          walkIdx.push(wb, wb + 4, wb + 1, wb + 1, wb + 4, wb + 5);
          walkIdx.push(wb + 2, wb + 3, wb + 6, wb + 3, wb + 7, wb + 6);
        }
      }

      // Tight sidewalk-hug exclusion so buildings sit right along sidewalks with zero empty gaps
      if (i % 2 === 0) {
        this.collisionSamples.push({
          x: curr.x,
          z: curr.z,
          r: totalHalfW + (variant === 'gully' ? 1.0 : 1.6),
        });
      }
    }

    (this._polys || (this._polys = [])).push({ stations, half: totalHalfW, isFlyover, bridgeFlags });

    let lastPillarDist = -999;
    let lastLampDist = -999;
    let gapOffset = -1;
    const gBox = this.prims.box;
    const gCyl = this.prims.cyl;

    for (let i = 0; i < count - 1; i++) {
      const s0 = stations[i];
      const s1 = stations[i + 1];
      const dx = s1.x - s0.x;
      const dz = s1.z - s0.z;
      const segLen = Math.hypot(dx, dz);
      if (segLen < 0.05) continue;

      const mx = (s0.x + s1.x) * 0.5;
      const mz = (s0.z + s1.z) * 0.5;
      const my = (s0.yC + s1.yC) * 0.5;
      const mElev = (s0.elev + s1.elev) * 0.5;
      const mGround = (s0.groundY + s1.groundY) * 0.5;

      const yaw = Math.atan2(dx, dz);
      const pitch = -Math.atan2(s1.yC - s0.yC, segLen);
      const nx = (s0.nx + s1.nx) * 0.5;
      const nz = (s0.nz + s1.nz) * 0.5;

      if (isFlyover) {
        this.addDeckSegment(mx, mz, yaw, halfW, totalHalfW, segLen * 0.55, s0.yC, s1.yC);
      }

      if (isFlyover && mElev > 0.02) {
        const deckSpanW = totalHalfW * 2 + 0.3;
        if (mElev < 3.6) {
          // solid fill under a low ramp: a slab parallel to the deck, thick enough to sink into the ground at both ends
          const t = Math.max(0.5, my - mGround + Math.abs(s1.yC - s0.yC) * 0.5 + 0.45);
          this.structParts.push({
            geo: gBox,
            color: 0x64748b,
            pos: [mx, my - t * 0.5 - 0.03, mz],
            rot: [pitch, yaw, 0],
            scale: [deckSpanW, t, segLen + 0.32],
          });
        } else {
          this.structParts.push(
            {
              geo: gBox,
              color: 0x6b7280,
              pos: [mx, my - 0.46, mz],
              rot: [pitch, yaw, 0],
              scale: [deckSpanW, 0.88, segLen + 0.34],
            },
            {
              geo: gBox,
              color: 0x334155,
              pos: [mx, my - 1.10, mz],
              rot: [pitch, yaw, 0],
              scale: [width * 0.54, 0.50, segLen + 0.28],
            }
          );

          const nearCrossRoad = crossZ ? crossZ.some((z) => Math.abs(mz - z) < 10) :
            Math.abs(((mx % 60) + 60) % 60) < 12 ||
            Math.abs(((mx % 60) + 60) % 60 - 60) < 12 ||
            Math.abs(((mz % 60) + 60) % 60) < 12 ||
            Math.abs(((mz % 60) + 60) % 60 - 60) < 12;

          if (s0.dist - lastPillarDist >= 30 && !nearCrossRoad) {
            lastPillarDist = s0.dist;
            const pillarH = Math.max(1.2, my - 1.10 - mGround);
            this.structParts.push(
              { geo: gBox, color: 0x64748b, pos: [mx, mGround + pillarH * 0.5, mz], rot: [0, yaw, 0], scale: [1.9, pillarH, 1.9] },
              { geo: gBox, color: 0x475569, pos: [mx, my - 1.38, mz], rot: [0, yaw, 0], scale: [width * 0.80, 0.86, 2.0] },
              { geo: gBox, color: 0x334155, pos: [mx, mGround + 0.35, mz], rot: [0, yaw, 0], scale: [2.6, 0.70, 2.6] }
            );
            this.addWallCollider(mx, mz, yaw, 1.05, 1.05, mGround - 1.0, my - 1.2);
          }
        }
      }

      const nearJunction = !isFlyover && this.isNearJunction(junctions, mx, mz, 5.0);
      const nearOpenEnd = !closed && (i < 4 || i > count - 6);
      // the median is cut every ~130 m (12 m wide) so you can turn round; never on flyovers / bridges, near the
      // ends of a road or next to a junction. The offset is per road so parallel carriageways do not line up.
      let uTurnGap = false;
      if (hasDivider && !isFlyover && !bridgeFlags[i] && !bridgeFlags[i + 1]) {
        if (gapOffset < 0) { let h = 7; for (let c = 0; c < name.length; c++) h = (h * 31 + name.charCodeAt(c)) | 0; gapOffset = Math.abs(h) % 130; }
        const ph = (((s0.dist + gapOffset) % 130) + 130) % 130;
        uTurnGap = ph < 12 && s0.dist > 70 && accDist - s0.dist > 70;
      }

      if (hasDivider && !nearJunction && !nearOpenEnd && !uTurnGap) {
        const divH = isFlyover ? 0.86 : 0.70;
        this.structParts.push(
          { geo: gBox, color: 0x94a3b8, pos: [mx, my + 0.20, mz], rot: [pitch, yaw, 0], scale: [0.80, 0.38, segLen + 0.14] },
          { geo: gBox, color: 0xcbd5e1, pos: [mx, my + divH * 0.54, mz], rot: [pitch, yaw, 0], scale: [0.44, divH * 0.80, segLen + 0.12] }
        );
        if (!isFlyover && i % 3 === 1) {
          this.structParts.push({
            geo: gBox,
            color: 0x2d6a4f,
            pos: [mx, my + divH + 0.14, mz],
            rot: [pitch, yaw, 0],
            scale: [0.48, 0.26, segLen * 0.88],
          });
        }
        this.addWallCollider(mx, mz, yaw, 0.44, segLen * 0.52, my - 0.4, my + divH + 0.22);

        if (isFlyover && mElev > 1.8 && s0.dist - lastLampDist >= 28) {
          lastLampDist = s0.dist;
          this.structParts.push(
            { geo: gCyl, color: 0x1e293b, pos: [mx, my + 3.4, mz], rot: [0, yaw, 0], scale: [0.16, 6.4, 0.16] },
            { geo: gBox, color: 0x1e293b, pos: [mx, my + 6.5, mz], rot: [0, yaw, 0], scale: [3.6, 0.14, 0.14] }
          );
          this.glowParts.push(
            { geo: gBox, color: 0xfff3c4, pos: [mx - nx * 1.65, my + 6.38, mz - nz * 1.65], rot: [0, yaw, 0], scale: [0.64, 0.14, 0.34] },
            { geo: gBox, color: 0xfff3c4, pos: [mx + nx * 1.65, my + 6.38, mz + nz * 1.65], rot: [0, yaw, 0], scale: [0.64, 0.14, 0.34] }
          );
        }
      }

      const onBridge = !isFlyover && bridgeFlags[i] && bridgeFlags[i + 1];
      if ((hasSideWalls || onBridge) && !nearJunction && !nearOpenEnd) {
        const wallH = isFlyover ? 1.18 : 0.72;
        const wallOff = totalHalfW + 0.22;
        const wlX = mx - nx * wallOff;
        const wlZ = mz - nz * wallOff;
        const wrX = mx + nx * wallOff;
        const wrZ = mz + nz * wallOff;
        const wlY = isFlyover && mElev > 0.02 ? my : getTerrainHeight(wlX, wlZ) + 0.08;
        const wrY = isFlyover && mElev > 0.02 ? my : getTerrainHeight(wrX, wrZ) + 0.08;

        this.structParts.push(
          { geo: gBox, color: 0x94a3b8, pos: [wlX, wlY + wallH * 0.5 + 0.06, wlZ], rot: [pitch, yaw, 0], scale: [0.42, wallH, segLen + 0.18] },
          { geo: gBox, color: 0x94a3b8, pos: [wrX, wrY + wallH * 0.5 + 0.06, wrZ], rot: [pitch, yaw, 0], scale: [0.42, wallH, segLen + 0.18] }
        );

        if (onBridge) {
          // concrete abutment walls dropping into the water + bridge lamps
          this.structParts.push(
            { geo: gBox, color: 0x64748b, pos: [wlX, wlY - 2.0, wlZ], rot: [pitch, yaw, 0], scale: [0.9, 4.6, segLen + 0.2] },
            { geo: gBox, color: 0x64748b, pos: [wrX, wrY - 2.0, wrZ], rot: [pitch, yaw, 0], scale: [0.9, 4.6, segLen + 0.2] }
          );
          if (s0.dist - lastLampDist >= 22) {
            lastLampDist = s0.dist;
            this.structParts.push(
              { geo: gCyl, color: 0x1e293b, pos: [wlX, wlY + 2.6, wlZ], scale: [0.14, 5.2, 0.14] },
              { geo: gCyl, color: 0x1e293b, pos: [wrX, wrY + 2.6, wrZ], scale: [0.14, 5.2, 0.14] }
            );
            this.glowParts.push(
              { geo: gBox, color: 0xfff3c4, pos: [wlX, wlY + 5.3, wlZ], scale: [0.5, 0.2, 0.5] },
              { geo: gBox, color: 0xfff3c4, pos: [wrX, wrY + 5.3, wrZ], scale: [0.5, 0.2, 0.5] }
            );
          }
        }
        const minColY = isFlyover && mElev < 3.6 ? mGround - 0.5 : Math.min(wlY, wrY) - 0.4;
        const maxColY = Math.max(wlY, wrY) + wallH + 0.1;
        this.addWallCollider(wlX, wlZ, yaw, 0.34, segLen * 0.52, minColY, maxColY);
        this.addWallCollider(wrX, wrZ, yaw, 0.34, segLen * 0.52, minColY, maxColY);
      }
    }

    if (!isFlyover && (variant === 'avenue' || variant === 'highway' || variant === 'neon' || variant === 'gully')) {
      this.addRoadGrime(stations, { variant, name, halfW, totalHalfW, bridgeFlags, desi: desiFrom !== null });
      this.addRoadsideUtilities(stations, { halfW, totalHalfW, junctions, bridgeFlags, closed, count, inCut, spacing: variant === 'gully' ? 22 : 36 });
    }

    const allIdx = roadIdx.slice(), desiIdx = []; // normals need every triangle, also the ones drawn by the second mesh
    if (desiFrom !== null) for (let i = roadIdx.length / 12 - 1; i >= 0; i--) if (roadPos[roadIdx[i * 12] * 3 + 2] >= desiFrom) desiIdx.push(...roadIdx.splice(i * 12, 12));
    if (desiFrom !== null && !isFlyover && variant !== 'gully') this.paintKerbs(stations, halfW, desiFrom, junctions, bridgeFlags, inCut);
    const roadGeo = new THREE.BufferGeometry();
    roadGeo.setAttribute('position', new THREE.Float32BufferAttribute(roadPos, 3));
    roadGeo.setAttribute('uv', new THREE.Float32BufferAttribute(roadUv, 2));
    roadGeo.setIndex(allIdx);
    roadGeo.computeVertexNormals();
    roadGeo.setIndex(roadIdx);
    const mat =
      variant === 'highway'
        ? this.highwayMat
        : variant === 'gully'
          ? this.gullyMat
          : variant === 'dirt'
            ? this.dirtMat
            : variant === 'neon'
              ? this.neonMat
              : this.avenueMat;
    const roadMesh = new THREE.Mesh(roadGeo, mat);
    roadMesh.receiveShadow = true;
    if (roadIdx.length) this.group.add(roadMesh);
    if (desiIdx.length) {
      const g2 = roadGeo.clone();
      g2.setIndex(desiIdx);
      const m2 = new THREE.Mesh(g2, variant === 'gully' ? this.desiGaliMat : this.desiMat);
      m2.receiveShadow = true;
      this.group.add(m2);
    }

    if (walkIdx.length > 0) {
      const walkGeo = new THREE.BufferGeometry();
      walkGeo.setAttribute('position', new THREE.Float32BufferAttribute(walkPos, 3));
      walkGeo.setIndex(walkIdx);
      walkGeo.computeVertexNormals();
      {
        // world-space UVs: slabs on top faces, vertical kerb faces by horizontal run x height
        const P = walkGeo.attributes.position, N = walkGeo.attributes.normal, uvs = new Float32Array(P.count * 2);
        for (let i = 0; i < P.count; i++) {
          if (N.getY(i) > 0.6) { uvs[i * 2] = P.getX(i) / 2; uvs[i * 2 + 1] = P.getZ(i) / 2; }
          else { uvs[i * 2] = (P.getX(i) + P.getZ(i)) / 2; uvs[i * 2 + 1] = P.getY(i) / 2; }
        }
        walkGeo.setAttribute('uv', new THREE.BufferAttribute(uvs, 2));
      }
      const walkMesh = new THREE.Mesh(walkGeo, this.sidewalkMat);
      walkMesh.receiveShadow = true;
      this.group.add(walkMesh);
    }

    // remember where this road starts / ends so dead ends can be joined or capped afterwards
    this._roadId = (this._roadId || 0) + 1;
    const rid = this._roadId;
    this._allStations = this._allStations || [];
    this._roadEnds = this._roadEnds || [];
    this._stGrid = this._stGrid || new Map();
    for (let i = 0; i < stations.length; i += 2) {
      const ent = { x: stations[i].x, z: stations[i].z, rid, i, n: stations.length, hw: halfW, e: stations[i].elev || 0, name, variant, y: stations[i].yC };
      this._allStations.push(ent);
      const gk = Math.floor(ent.x / 24) * 100003 + Math.floor(ent.z / 24);
      let gl = this._stGrid.get(gk);
      if (!gl) this._stGrid.set(gk, (gl = []));
      gl.push(ent);
    }
    if (!closed && !noEnds && stations.length > 3) {
      const a = stations[0], b = stations[stations.length - 1];
      const opts = { width, sidewalkW, variant, hasDivider: false, hasSideWalls: false, junctions, grade };
      this._roadEnds.push({ rid, idx: 0, x: a.x, z: a.z, tx: -a.tx, tz: -a.tz, width, opts, name });
      this._roadEnds.push({ rid, idx: stations.length - 1, x: b.x, z: b.z, tx: b.tx, tz: b.tz, width, opts, name });
    }

    (this.allStations = this.allStations || []).push({ name, variant, width, stations });
    if (variant !== 'gully') {
      this.routes.push({
        name,
        closed,
        width,
        elevPeak,
        isServiceRoad: variant !== 'highway',
        variant,
        stations,
      });
    }
  }

  // ===================================================================================
  //  WORLD-SCALE ROAD NETWORK: interstates to every region + a distinct street plan per city
  // ===================================================================================
  splineRoad(points, opts) {
    let len = 0;
    for (let i = 1; i < points.length; i++) len += Math.hypot(points[i][0] - points[i - 1][0], points[i][1] - points[i - 1][1]);
    const samples = Math.max(8, Math.ceil(len / 6));
    this.buildRoadFromStations(buildSplineStations(points, samples), opts);
  }

  lineRoad(x0, z0, x1, z1, opts) {
    this.buildRoadFromStations(buildStraightStations(x0, z0, x1, z1, 6.0), opts);
  }

  // Lamp posts every ~36 m alternating sides along the outer kerb, an arm reaching over the carriageway, and two
  // power lines sagging between same-side poles. Everything follows the road centre-line. Posts, lamp heads and
  // wire segments are kept as per-tile instance data so a car can knock a single post (and its wires) down.
  // Wear and tear on the tarmac: puddles that mirror the lamps at night, manholes, oil patches; in slum alleys also an open
  // drain, rubbish piles along the walls and laundry / cable lines strung across. Deterministic per road name.
  /** Kerb stones painted black and yellow, two metres each. */
  paintKerbs(stations, halfW, from, junctions, bridgeFlags, inCut) {
    for (let i = 0; i < stations.length - 1; i++) {
      const a = stations[i], b = stations[i + 1];
      if (a.z < from || bridgeFlags[i] || this.isNearJunction(junctions, (a.x + b.x) / 2, (a.z + b.z) / 2, 6) || inCut((a.x + b.x) / 2, (a.z + b.z) / 2)) continue;
      const L = Math.hypot(b.x - a.x, b.z - a.z), n = Math.max(1, Math.round(L / 2)), yaw = Math.atan2(b.x - a.x, b.z - a.z);
      for (let k = 0; k < n; k++) for (const s of [-1, 1]) {
        const t = (k + 0.5) / n, y = (s < 0 ? a.yL + (b.yL - a.yL) * t : a.yR + (b.yR - a.yR) * t);
        this.structParts.push({ geo: this.prims.box, color: (i * n + k) % 2 ? 0x23211e : 0xb8922e, pos: [a.x + (b.x - a.x) * t + a.nx * s * (halfW + 0.02), y + 0.05, a.z + (b.z - a.z) * t + a.nz * s * (halfW + 0.02)], rot: [0, yaw, 0], scale: [0.2, 0.15, L / n - 0.05] });
      }
    }
  }

  addRoadGrime(stations, { variant, name, halfW, totalHalfW, bridgeFlags, desi }) {
    let h = 2166136261;
    for (let i = 0; i < name.length; i++) h = Math.imul(h ^ name.charCodeAt(i), 16777619) >>> 0;
    const rnd = () => { h = (h * 1664525 + 1013904223) >>> 0; return h / 4294967296; };
    const gB = this.prims.box, gC = this.prims.cyl;
    const gully = variant === 'gully';
    const step = gully ? 30 : 38;
    const bagCols = [0x111827, 0x1f2937, 0x0f172a, 0xe5e7eb, 0x14532d, 0x7f1d1d];
    const cloth = [0xe11d74, 0xfacc15, 0x38bdf8, 0xffffff, 0xf97316, 0x84cc16];
    let next = rnd() * step;
    let nextWire = 6 + rnd() * 6;
    for (let i = 2; i < stations.length - 2; i++) {
      const s = stations[i];
      if (s.elev > 0.4 || bridgeFlags[i]) continue;
      const tx = s.tx ?? 0, tz = s.tz ?? 1;
      const yawT = Math.atan2(tx, tz);
      const yawN = Math.atan2(s.nx, s.nz);
      // decals lie on the tarmac: tilted with the road, at the height it has that far off the centre line
      const p0 = stations[i - 1], p1 = stations[i + 1];
      const pitch = -Math.atan2(p1.yC - p0.yC, Math.hypot(p1.x - p0.x, p1.z - p0.z) || 1);
      const across = Math.sign(s.nx * tz - s.nz * tx); // which way a part's local x runs along the road normal
      const lie = (o) => {
        const rise = (o < 0 ? s.yL : s.yR) - s.yC;
        return { y: y0 + rise * Math.min(1, Math.abs(o) / halfW), rot: [pitch, yawT, Math.atan(across * (o < 0 ? -rise : rise) / halfW)] };
      };
      const y0 = (s.yC ?? getTerrainHeight(s.x, s.z)) + 0.02;
      if (gully) {
        // open drain channel down the middle
        if (!desi) this.structParts.push({ geo: gB, color: 0x14181d, pos: [s.x, y0 + 0.004, s.z], rot: [pitch, yawT, 0], scale: [0.42, 0.012, 6.2] });
        if (s.dist >= nextWire) {
          nextWire = s.dist + 9 + rnd() * 9;
          const wy = y0 + 5.0 + rnd() * 1.6;
          const sag = (rnd() - 0.5) * 0.3;
          const len = halfW * 2 + 3.2;
          this.structParts.push({ geo: gB, color: 0x0b0f14, pos: [s.x, wy, s.z], rot: [sag, yawN, 0], scale: [0.03, 0.03, len] });
          if (rnd() > 0.5) this.structParts.push({ geo: gB, color: 0x0b0f14, pos: [s.x + tx * 0.5, wy - 0.22, s.z + tz * 0.5], rot: [-sag, yawN, 0], scale: [0.025, 0.025, len] });
          const n = 1 + Math.floor(rnd() * 3);
          for (let k = 0; k < n; k++) { // washing on the line
            const o = (rnd() - 0.5) * halfW * 1.7;
            this.structParts.push({ geo: gB, color: cloth[Math.floor(rnd() * cloth.length)], pos: [s.x + s.nx * o, wy - 0.42, s.z + s.nz * o], rot: [0, yawT, (rnd() - 0.5) * 0.2], scale: [0.04, 0.7 + rnd() * 0.5, 0.55 + rnd() * 0.3] });
          }
        }
      }
      if (s.dist < next) continue;
      next = s.dist + step * (0.7 + rnd() * 0.8);
      if (gully) {
        // a small rubbish heap pushed against the wall (never mid-road) - every piece can be smashed by fists, kicks or a car
        if (rnd() > 0.6 && this.smash) {
          const side = rnd() > 0.5 ? 1 : -1;
          const o = side * (halfW - 0.55);
          const bx = s.x + s.nx * o, bz = s.z + s.nz * o;
          const nb = 1 + Math.floor(rnd() * 3);
          for (let k = 0; k < nb; k++) {
            const sc = 0.3 + rnd() * 0.25;
            this.smash.add('road', { x: bx + (rnd() - 0.5) * 0.7, y: y0, z: bz + (rnd() - 0.5) * 0.5, sx: sc * 1.2, sy: sc, sz: sc, ry: rnd() * 3.1, kind: 'bag', color: bagCols[Math.floor(rnd() * bagCols.length)], hp: 1 });
          }
          if (rnd() > 0.6) this.smash.add('road', { x: bx + (rnd() - 0.5), y: y0, z: bz + (rnd() - 0.5), sx: 0.7, sy: 0.45, sz: 0.55, ry: rnd() * 3, color: 0xa3825a, hp: 1, kind: 'carton' });
          if (rnd() > 0.8) this.smash.add('road', { x: bx + 0.8, y: y0, z: bz - 0.3, sx: 0.6, sy: 0.28, sz: 0.6, ry: rnd(), color: 0x1a1b1e, hp: 1, kind: 'tyre' });
        }
        // puddle in the dip
        if (rnd() > 0.35) {
          const po = (rnd() - 0.5) * halfW * 1.1;
          const at = lie(po);
          this.puddleParts.push({ geo: this.prims.round, color: 0x1a2634, pos: [s.x + s.nx * po, at.y + 0.012, s.z + s.nz * po], rot: at.rot, scale: [1.4 + rnd() * 1.6, 0.01, 2.0 + rnd() * 2.2] });
        }
      } else {
        const r = rnd();
        const lane = (rnd() > 0.5 ? 1 : -1) * halfW * (0.35 + rnd() * 0.45);
        const px = s.x + s.nx * lane, pz = s.z + s.nz * lane, at = lie(lane);
        if (r < 0.5) this.puddleParts.push({ geo: this.prims.round, color: 0x1b2430, pos: [px, at.y + 0.012, pz], rot: at.rot, scale: [1.6 + rnd() * 1.6, 0.01, 3.0 + rnd() * 3.5] });
        else if (r < 0.78) { // manhole
          this.structParts.push({ geo: gC, color: 0x2b2f36, pos: [px, at.y + 0.01, pz], rot: at.rot, scale: [0.95, 0.02, 0.95] });
          this.structParts.push({ geo: gC, color: 0x4b5058, pos: [px, at.y + 0.02, pz], rot: at.rot, scale: [0.72, 0.02, 0.72] });
        } else { // oil / patched asphalt
          this.structParts.push({ geo: gB, color: rnd() > 0.5 ? 0x15181e : 0x2a2f38, pos: [px, at.y + 0.006, pz], rot: at.rot, scale: [1.4 + rnd() * 2.2, 0.012, 2.4 + rnd() * 4.0] });
        }
      }
    }
  }

  addRoadsideUtilities(stations, { halfW, totalHalfW, junctions, bridgeFlags, closed, count, inCut = () => false, spacing = 36 }) {
    const tileOf = (x, z) => {
      const k = `${Math.floor(x / 360)},${Math.floor(z / 360)}`;
      let t = this._utilTiles.get(k);
      if (!t) this._utilTiles.set(k, (t = { posts: [], heads: [], wires: [], post: [], head: [], wire: [] }));
      return t;
    };
    let nextDist = 14, side = 1;
    const last = { '-1': null, '1': null };
    const ARM = 4.6;
    const addWire = (tile, A, B) => {
      const L = Math.hypot(B[0] - A[0], B[2] - A[2]);
      const sag = L * 0.022;
      const N = 5;
      const at = (t) => [A[0] + (B[0] - A[0]) * t, A[1] + (B[1] - A[1]) * t - sag * 4 * t * (1 - t), A[2] + (B[2] - A[2]) * t];
      const start = tile.wire.length;
      for (let k = 0; k < N; k++) {
        const P = at(k / N), Q = at((k + 1) / N);
        const dx = Q[0] - P[0], dy = Q[1] - P[1], dz = Q[2] - P[2];
        const hl = Math.hypot(dx, dz), len = Math.hypot(hl, dy);
        tile.wire.push({ pos: [(P[0] + Q[0]) / 2, (P[1] + Q[1]) / 2, (P[2] + Q[2]) / 2], rot: [-Math.atan2(dy, hl), Math.atan2(dx, dz), 0], scale: [0.035, 0.035, len + 0.02] });
      }
      return [start, N];
    };
    for (let i = 4; i < stations.length - 4; i++) {
      const s = stations[i];
      if (s.dist < nextDist) continue;
      nextDist = s.dist + spacing;
      side = -side;
      if (s.elev > 0.4 || bridgeFlags[i]) continue;
      if (!closed && (i < 4 || i > count - 6)) continue;
      if (this.isNearJunction(junctions, s.x, s.z, 14) || inCut(s.x, s.z, 3)) continue;
      const off = totalHalfW + 0.5;
      const px = s.x + s.nx * side * off, pz = s.z + s.nz * side * off;
      const gy = getTerrainHeight(px, pz) + 0.12;
      const inx = -s.nx * side, inz = -s.nz * side;
      const yaw = Math.atan2(inx, inz);
      const tile = tileOf(px, pz);
      const hx = px + inx * (ARM - 0.3), hz = pz + inz * (ARM - 0.3);
      const lamp = { x: hx, y: getTerrainHeight(hx, hz), z: hz, dead: false, idx: this.roadLamps.length };
      this.roadLamps.push(lamp);
      const post = { kind: 'lamp', x: px, z: pz, y: gy, yaw, tile, postIdx: tile.post.length, headIdx: tile.head.length, lamp, broken: false, spanPrev: null, spanNext: null, col: null, topY: gy + 7.3 };
      tile.post.push({ pos: [px, gy, pz], yaw });
      tile.head.push({ pos: [px, gy, pz], yaw });
      post.col = this.addWallCollider(px, pz, 0, 0.22, 0.22, gy - 0.2, gy + 6.5);
      // wire attachment points (cross offsets along the road normal)
      const att = (o) => [px + s.nx * o, gy + 6.6, pz + s.nz * o];
      post.att = att;
      const prev = last[side];
      if (prev && Math.hypot(prev.x - px, prev.z - pz) < 95) {
        const a1 = addWire(tile, prev.att(-0.5), att(-0.5));
        const a2 = addWire(tile, prev.att(0.5), att(0.5));
        post.spanPrev = [a1, a2];
        prev.spanNext = [a1, a2];
        prev.spanNextTile = tile;
      }
      post.spanTile = tile;
      last[side] = post;
      this.registerBreakable(post);
    }
  }

  registerBreakable(b) {
    this.breakables.push(b);
    const k = `${Math.floor(b.x / 16)},${Math.floor(b.z / 16)}`;
    let a = this._brkGrid.get(k);
    if (!a) this._brkGrid.set(k, (a = []));
    a.push(b);
  }

  // Every road / pavement / plaza / turnaround used to be its own mesh (hundreds of draw calls, most of them tiny).
  // Bake them into one mesh per material per 240 m tile: same look, a fraction of the draw calls, still frustum-culled.
  _mergeStaticMeshes() {
    const TILE = 240;
    const buckets = new Map();
    const keep = [];
    const sph = new THREE.Sphere();
    for (const o of this.group.children) {
      if (!o.isMesh || !o.visible || o.isInstancedMesh || o.userData.noMerge || Array.isArray(o.material)) { keep.push(o); continue; }
      const g = o.geometry;
      if (!g.attributes.position) { keep.push(o); continue; }
      o.updateMatrix();
      if (!g.boundingSphere) g.computeBoundingSphere();
      sph.copy(g.boundingSphere).applyMatrix4(o.matrix);
      const attrs = Object.keys(g.attributes).sort().join(',');
      const key = `${o.material.uuid}|${attrs}|${g.index ? 1 : 0}|${o.castShadow ? 1 : 0}${o.receiveShadow ? 1 : 0}|${Math.floor(sph.center.x / TILE)},${Math.floor(sph.center.z / TILE)}`;
      let b = buckets.get(key);
      if (!b) buckets.set(key, (b = { mat: o.material, cast: o.castShadow, recv: o.receiveShadow, items: [] }));
      b.items.push(o);
    }
    let merged = 0;
    for (const b of buckets.values()) {
      if (b.items.length < 2) { keep.push(...b.items); continue; }
      const geos = b.items.map((o) => o.geometry.clone().applyMatrix4(o.matrix));
      const geo = mergeGeometries(geos, false);
      geos.forEach((g) => g.dispose());
      if (!geo) { keep.push(...b.items); continue; }
      geo.computeBoundingSphere();
      geo.computeBoundingBox();
      const m = new THREE.Mesh(geo, b.mat);
      m.castShadow = b.cast;
      m.receiveShadow = b.recv;
      m.matrixAutoUpdate = false;
      keep.push(m);
      merged += b.items.length;
    }
    for (const o of [...this.group.children]) this.group.remove(o);
    for (const o of keep) { this.group.add(o); if (o.isMesh && o.castShadow) o.layers.enable(FAR_LAYER); }
    this._mergedCount = merged;
  }

  _buildUtilityMeshes() {
    const gBox = this.prims.box, gCyl = this.prims.cyl;
    [this._postGeo, this._headGeo] = roadLampGeometry(4.6); // +z = towards the road
    this._postMat = propMaterial();
    this._postFar = roadLampGeometry(4.6, true);
    // the lamps around the camera are drawn in full from this one pool, every other one uses the light model
    const pn = this._postNear = new THREE.InstancedMesh(this._postGeo, this._postMat, 40);
    pn.count = 0; pn.frustumCulled = false; pn.castShadow = pn.receiveShadow = false; pn.matrixAutoUpdate = false;
    this.group.add(pn);
    const wireGeo = new THREE.BoxGeometry(1, 1, 1);
    const wc = new Float32Array(wireGeo.attributes.position.count * 3);
    const wcol = new THREE.Color(0x14171c);
    for (let i = 0; i < wireGeo.attributes.position.count; i++) { wc[i * 3] = wcol.r; wc[i * 3 + 1] = wcol.g; wc[i * 3 + 2] = wcol.b; }
    wireGeo.setAttribute('color', new THREE.BufferAttribute(wc, 3));
    this._wireGeo = wireGeo;
    const m = new THREE.Matrix4(), q = new THREE.Quaternion(), e = new THREE.Euler(), v = new THREE.Vector3(), sc = new THREE.Vector3(1, 1, 1);
    for (const t of this._utilTiles.values()) {
      if (t.post.length) {
        const pm = new THREE.InstancedMesh(this._postFar, this._postMat, t.post.length);
        const hm = new THREE.InstancedMesh(this._headGeo, this.glowMat, t.head.length);
        for (let i = 0; i < t.post.length; i++) {
          const d = t.post[i];
          q.setFromAxisAngle(new THREE.Vector3(0, 1, 0), d.yaw);
          m.compose(v.set(d.pos[0], d.pos[1], d.pos[2]), q, sc);
          pm.setMatrixAt(i, m); hm.setMatrixAt(i, m);
        }
        pm.castShadow = false; pm.receiveShadow = false;
        pm.computeBoundingSphere(); hm.computeBoundingSphere();
        this.group.add(pm, hm);
        t.postMesh = pm; t.headMesh = hm;
      }
      if (t.wire.length) {
        const wm = new THREE.InstancedMesh(this._wireGeo, this.structMat, t.wire.length);
        for (let i = 0; i < t.wire.length; i++) {
          const d = t.wire[i];
          e.set(d.rot[0], d.rot[1], d.rot[2], 'YXZ');
          q.setFromEuler(e);
          m.compose(v.set(d.pos[0], d.pos[1], d.pos[2]), q, sc.set(d.scale[0], d.scale[1], d.scale[2]));
          wm.setMatrixAt(i, m);
        }
        sc.set(1, 1, 1);
        wm.computeBoundingSphere();
        this.group.add(wm);
        t.wireMesh = wm;
      }
    }
  }

  /** Lamp posts near the camera get the full model. */
  updateLamps(cam) {
    const at = this._lampAt || (this._lampAt = new THREE.Vector3(1e9, 0, 0)), N = this._postNear;
    if (!N || at.distanceToSquared(cam) < 36) return;
    at.copy(cam);
    const m = this._lm || (this._lm = new THREE.Matrix4()), q = this._lq || (this._lq = new THREE.Quaternion()), v = this._lv || (this._lv = new THREE.Vector3());
    const one = this._l1 || (this._l1 = new THREE.Vector3(1, 1, 1)), up = this._lu || (this._lu = new THREE.Vector3(0, 1, 0));
    let n = 0;
    for (const t of this._utilTiles.values()) {
      const pm = t.postMesh;
      if (!pm) continue;
      let dirty = false;
      for (let i = 0; i < t.post.length; i++) {
        const d = t.post[i];
        if (d.dead) continue;
        const dx = d.pos[0] - cam.x, dy = d.pos[1] + 4 - cam.y, dz = d.pos[2] - cam.z, near = dx * dx + dy * dy + dz * dz < 2500 && n < 40;
        if (!near && !d.near) continue;
        m.compose(v.set(d.pos[0], d.pos[1], d.pos[2]), q.setFromAxisAngle(up, d.yaw), one);
        if (near) N.setMatrixAt(n++, m);
        if (near !== !!d.near) { d.near = near; if (near) m.makeScale(0, 0, 0); pm.setMatrixAt(i, m); dirty = true; }
      }
      if (dirty) pm.instanceMatrix.needsUpdate = true;
    }
    N.count = n;
    N.visible = n > 0;
    N.instanceMatrix.needsUpdate = true;
  }

  _zeroInstance(mesh, i) {
    if (!mesh) return;
    mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
    mesh.instanceMatrix.needsUpdate = true;
  }

  _killSpan(post, span, tile) {
    if (!span) return;
    const mesh = tile?.wireMesh;
    if (!mesh) return;
    for (const [start, n] of span) for (let k = 0; k < n; k++) this._zeroInstance(mesh, start + k);
  }

  // knock a breakable (lamp post / signal pole) over; dirX,dirZ = direction of the hit
  breakPole(b, dirX, dirZ) {
    if (b.broken) return;
    b.broken = true;
    if (b.kind === 'lamp') {
      this._zeroInstance(b.tile.postMesh, b.postIdx);
      b.tile.post[b.postIdx].dead = true;
      this._lampAt?.set(1e9, 0, 0); // rebuild the near ones without it
      this._zeroInstance(b.tile.headMesh, b.headIdx);
      this._killSpan(b, b.spanPrev, b.spanTile);
      this._killSpan(b, b.spanNext, b.spanNextTile || b.spanTile);
      if (b.lamp) { b.lamp.dead = true; this.onLampDead?.(b.lamp); }
      if (b.col) { b.col.minY = 1e9; b.col.maxY = -1e9; }
      this.spawnFall(this._postGeo, this._postMat, b.x, b.y, b.z, dirX, dirZ, b.yaw);
    } else if (b.kind === 'signal') {
      b.onBreak?.();
      if (b.col) { b.col.minY = 1e9; b.col.maxY = -1e9; }
      this.spawnFall(b.fallGeo, b.fallMat, b.x, b.y, b.z, dirX, dirZ, 0);
    }
    this.onBreak?.(b);
  }

  // test a circle (x,z,r) against breakable poles; returns the first one broken
  breakPolesNear(x, z, r, dirX, dirZ) {
    const cx = Math.floor(x / 16), cz = Math.floor(z / 16);
    let hit = null;
    for (let ox = -1; ox <= 1; ox++) for (let oz = -1; oz <= 1; oz++) {
      const a = this._brkGrid.get(`${cx + ox},${cz + oz}`);
      if (!a) continue;
      for (const b of a) {
        if (b.broken) continue;
        const dx = b.x - x, dz = b.z - z;
        if (dx * dx + dz * dz < (r + 0.35) * (r + 0.35)) { this.breakPole(b, dirX, dirZ); hit = hit || b; }
      }
    }
    return hit;
  }

  spawnFall(geo, mat, x, y, z, dirX, dirZ, yaw) {
    let f = this._fallPool.pop();
    if (!f) {
      if (this._fallActive.length >= 16) { f = this._fallActive.shift(); }
      else { f = { mesh: new THREE.Mesh(geo, mat), t: 0 }; }
    }
    f.mesh.geometry = geo; f.mesh.material = mat;
    f.mesh.castShadow = true;
    f.t = 0; f.life = 30;
    f.x = x; f.y = y; f.z = z; f.yaw = yaw;
    const l = Math.hypot(dirX, dirZ) || 1;
    f.dx = dirX / l; f.dz = dirZ / l;
    f.mesh.position.set(x, y, z);
    f.mesh.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), yaw);
    f.mesh.visible = true;
    if (!f.mesh.parent) this.group.add(f.mesh);
    this._fallActive.push(f);
  }

  updateFalling(dt) {
    const up = new THREE.Vector3(0, 1, 0);
    for (let i = this._fallActive.length - 1; i >= 0; i--) {
      const f = this._fallActive[i];
      f.t += dt; f.life -= dt;
      // ease-in fall to ~84 deg, then two small bounces
      let ang;
      if (f.t < 0.85) { const k = f.t / 0.85; ang = k * k * 1.47; }
      else if (f.t < 1.15) { const k = (f.t - 0.85) / 0.3; ang = 1.47 - Math.sin(k * Math.PI) * 0.1; }
      else ang = 1.47;
      const axis = new THREE.Vector3(f.dz, 0, -f.dx);
      const qT = new THREE.Quaternion().setFromAxisAngle(axis, ang);
      const qY = new THREE.Quaternion().setFromAxisAngle(up, f.yaw);
      f.mesh.quaternion.copy(qT).multiply(qY);
      if (f.life <= 0) {
        f.mesh.visible = false;
        this._fallActive.splice(i, 1);
        this._fallPool.push(f);
      }
    }
  }

  addBoostPad(x, z, yaw) {
    const gBox = this.prims.box;
    const y = getTerrainHeight(x, z) + 0.16;
    for (let k = 0; k < 3; k++) {
      const off = (k - 1) * 3.0;
      const px = x - Math.sin(yaw) * off;
      const pz = z - Math.cos(yaw) * off;
      this.glowParts.push(
        { geo: gBox, color: 0x22d3ee, pos: [px + Math.cos(yaw) * 1.5, y, pz - Math.sin(yaw) * 1.5], rot: [0, yaw + 0.6, 0], scale: [3.2, 0.06, 0.7] },
        { geo: gBox, color: 0x22d3ee, pos: [px - Math.cos(yaw) * 1.5, y, pz + Math.sin(yaw) * 1.5], rot: [0, yaw - 0.6, 0], scale: [3.2, 0.06, 0.7] }
      );
    }
    this.boostPads.push({ x, z, r: 6.5 });
  }

  // Stunt kicker: drive in the direction `appr` (car-heading convention) to launch off the lip
  addRamp(x, z, appr, width = 11, length = 18, height = 3.6) {
    const gBox = this.prims.box;
    const yaw = appr + Math.PI;
    const y0 = getTerrainHeight(x, z) + 0.05;
    const y1 = y0 + height;
    const pitch = -Math.atan2(height, length);
    const slab = Math.hypot(length, height);
    this.addDeckSegment(x, z, yaw, width * 0.5, width * 0.5 + 0.2, length * 0.5, y0, y1);
    this.structParts.push(
      { geo: gBox, color: 0xf59e0b, pos: [x, (y0 + y1) * 0.5 - 0.2, z], rot: [pitch, yaw, 0], scale: [width, 0.5, slab + 0.2] },
      { geo: gBox, color: 0x1f2937, pos: [x, (y0 + y1) * 0.5 - 1.0, z], rot: [pitch, yaw, 0], scale: [width - 1.4, 1.2, slab * 0.92] },
      { geo: gBox, color: 0x92400e, pos: [x + Math.sin(yaw) * length * 0.38, y0 + height * 0.18, z + Math.cos(yaw) * length * 0.38], rot: [0, yaw, 0], scale: [width - 1.8, height * 0.36, length * 0.2] }
    );
    this.glowParts.push(
      { geo: gBox, color: 0xfacc15, pos: [x + Math.sin(yaw) * length * 0.5, y1 + 0.1, z + Math.cos(yaw) * length * 0.5], rot: [0, yaw, 0], scale: [width, 0.16, 0.35] }
    );
    this.collisionSamples.push({ x, z, r: length * 0.6 });
  }

  // ===================================================================================
  //  NO LOOSE ENDS: every road end is either joined to the nearest road ahead of it
  //  or finished with a proper turnaround circle.
  // ===================================================================================
  resolveDeadEnds(junctions) {
    const ends = this._roadEnds || [];
    const st = this._allStations || [];
    let linkId = 0;
    const unresolved = [];
    for (let n = 0; n < ends.length; n++) {
      const e = ends[n];
      let connected = false;
      // on a mountain shelf two roads that nearly touch must not get a stub link (it just overlaps both)
      const highEnd = getTerrainHeight(e.x, e.z) > 8;
      for (let k = 0; k < st.length; k++) {
        const q = st[k];
        if (q.rid === e.rid && Math.abs(q.i - e.idx) < 30) continue;
        if ((q.e || 0) > 2) continue;
        if (Math.hypot(q.x - e.x, q.z - e.z) < q.hw + (highEnd ? 17 : 9)) { connected = true; break; }
      }
      if (connected) continue;
      let best = null, bd = 1e9;
      for (let k = 0; k < st.length; k++) {
        const q = st[k];
        if (q.rid === e.rid && Math.abs(q.i - e.idx) < 40) continue;
        const dx = q.x - e.x, dz = q.z - e.z;
        const d = Math.hypot(dx, dz);
        if ((q.e || 0) > 0.4) continue; // never hang a link off a ramp (it would run under the deck)
        if (q.name && /express|overpass|flyover|bridge/.test(q.name)) continue;
        if (d < 14 || d > 280) continue;
        if ((dx * e.tx + dz * e.tz) / d < 0.55) continue;
        if (d < bd) { bd = d; best = q; }
      }
      if (best) {
        const dx = best.x - e.x, dz = best.z - e.z, d = Math.hypot(dx, dz);
        const L1 = Math.min(26, d * 0.3);
        const ap = Math.min(22, d * 0.3);
        this.splineRoad(
          [[e.x, e.z], [e.x + e.tx * L1, e.z + e.tz * L1], [best.x - (dx / d) * ap, best.z - (dz / d) * ap], [best.x, best.z]],
          { ...e.opts, junctions, noEnds: true, name: `link_${++linkId}_${e.name}` }
        );
      } else {
        unresolved.push(e);
      }
    }
    // whatever could not simply join the road ahead: frontage boulevards, long links, then a destination
    // (pier plaza / cul-de-sac colony / shop closing an alley) - never a bare stub
    finishDeadEnds(this, unresolved, junctions);
  }

  addTurnaround(e) {
    (this.turnarounds = this.turnarounds || []).push({ x: e.x, z: e.z, tx: e.tx, tz: e.tz, name: e.name, width: e.width, variant: e.opts && e.opts.variant });
    const R = Math.max(9, e.width * 0.9);
    const cx = e.x + e.tx * R * 0.7, cz = e.z + e.tz * R * 0.7;
    const y = getTerrainHeight(cx, cz) + 0.12;
    const disc = new THREE.Mesh(new THREE.CircleGeometry(R, 28), this.plazaMat);
    disc.rotation.x = -Math.PI / 2;
    disc.position.set(cx, y, cz);
    disc.receiveShadow = true;
    this.group.add(disc);
    const curb = new THREE.Mesh(new THREE.RingGeometry(R, R + 1.3, 28), this.sidewalkMat);
    curb.rotation.x = -Math.PI / 2;
    curb.position.set(cx, y + 0.06, cz);
    curb.receiveShadow = true;
    this.group.add(curb);
    // reflective bollards on the far half so it reads as a deliberate cul-de-sac
    const gBox = this.prims.box;
    const base = Math.atan2(e.tz, e.tx);
    for (let k = -3; k <= 3; k++) {
      const a = base + k * 0.4;
      this.structParts.push({ geo: gBox, color: k % 2 ? 0xf59e0b : 0xe2e8f0, pos: [cx + Math.cos(a) * (R + 0.7), y + 0.5, cz + Math.sin(a) * (R + 0.7)], rot: [0, 0, 0], scale: [0.28, 1.0, 0.28] });
    }
    this.collisionSamples.push({ x: cx, z: cz, r: R + 2.4 });
  }

  _deckNeighbors(gx, gz) {
    const key = gx * 100003 + gz;
    if (!this._dnCache) this._dnCache = new Map();
    const sz = this._gridVer;
    const e = this._dnCache.get(key);
    if (e && e.sz === sz) return e.lists;
    if (this._dnCache.size > 4000) this._dnCache.clear();
    const lists = [];
    for (let dx = -1; dx <= 1; dx++)
      for (let dz = -1; dz <= 1; dz++) {
        const l = this.deckGrid.get(`${gx + dx},${gz + dz}`);
        if (l && l.length) lists.push(l);
      }
    this._dnCache.set(key, { sz, lists });
    return lists;
  }

  getDeckHeight(x, z, refY = 0) {
    const gx = Math.floor(x / this.cellSize);
    const gz = Math.floor(z / this.cellSize);
    let bestY = -Infinity;

    const nl = this._deckNeighbors(gx, gz);
    {
      for (let li = 0; li < nl.length; li++) {
        const list = nl[li];
        for (let i = 0; i < list.length; i++) {
          const d = list[i];
          const rx = x - d.cx;
          const rz = z - d.cz;
          const lx = rx * d.cos - rz * d.sin;
          const lz = rx * d.sin + rz * d.cos;
          if (Math.abs(lx) <= d.totalHalfW && Math.abs(lz) <= d.halfL + 0.45) {
            const t = THREE.MathUtils.clamp((lz + d.halfL) / Math.max(0.01, d.halfL * 2), 0, 1);
            let deckY = d.y0 + (d.y1 - d.y0) * t;
            if (Math.abs(lx) > d.roadHalfW) deckY += 0.22;
            if (refY >= deckY - 2.6 && deckY > bestY) {
              bestY = deckY;
            }
          }
        }
      }
    }
    return bestY;
  }

  getSurfaceHeight(x, z, refY = 0) {
    const groundY = this.ground?.at(x, z, refY) ?? getTerrainHeight(x, z);
    const deckY = this.getDeckHeight(x, z, refY);
    return this.drawnTop(x, z, deckY > groundY ? deckY : groundY);
  }

  // Every upward triangle of the drawn road and pavement, sorted into 4 m cells: ground roads are drawn 6-17 cm over the
  // terrain, and whatever stands, drives or bleeds there has to use that height or it sinks into what you see.
  _buildFlatGrid() {
    const mats = new Set([this.highwayMat, this.avenueMat, this.gullyMat, this.dirtMat, this.neonMat, this.sidewalkMat, this.plazaMat, this.desiMat, this.desiGaliMat]);
    const grid = new Map(), tris = [], v = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
    this.group.updateMatrixWorld(true);
    for (const o of this.group.children) {
      if (!o.isMesh || o.isInstancedMesh || !mats.has(o.material)) continue;
      const P = o.geometry.attributes.position, I = o.geometry.index?.array, n = I ? I.length : P.count;
      for (let i = 0; i + 2 < n; i += 3) {
        for (let q = 0; q < 3; q++) v[q].fromBufferAttribute(P, I ? I[i + q] : i + q).applyMatrix4(o.matrixWorld);
        const [a, b, d] = v, ux = b.x - a.x, uy = b.y - a.y, uz = b.z - a.z, wx = d.x - a.x, wy = d.y - a.y, wz = d.z - a.z;
        const nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx;
        if (Math.abs(ny) <= 0.7 * Math.hypot(nx, ny, nz)) continue; // kerb sides and walls are not floors
        const at = tris.length;
        tris.push(a.x, a.y, a.z, b.x, b.y, b.z, d.x, d.y, d.z);
        for (let gx = Math.floor(Math.min(a.x, b.x, d.x) / 4); gx <= Math.floor(Math.max(a.x, b.x, d.x) / 4); gx++) {
          for (let gz = Math.floor(Math.min(a.z, b.z, d.z) / 4); gz <= Math.floor(Math.max(a.z, b.z, d.z) / 4); gz++) {
            const k = gx * 100003 + gz;
            let l = grid.get(k);
            if (!l) grid.set(k, (l = []));
            l.push(at);
          }
        }
      }
    }
    this._flatGrid = grid;
    this._flatTris = Float64Array.from(tris);
  }

  // Top of the drawn road / pavement at (x,z) if it lies up to 45 cm above y, else y.
  drawnTop(x, z, y) {
    const l = this._flatGrid?.get(Math.floor(x / 4) * 100003 + Math.floor(z / 4));
    if (!l) return y;
    const T = this._flatTris;
    let top = y;
    for (let i = 0; i < l.length; i++) {
      const k = l[i];
      const ax = T[k] - x, az = T[k + 2] - z, bx = T[k + 3] - x, bz = T[k + 5] - z, cx = T[k + 6] - x, cz = T[k + 8] - z;
      const u = bx * cz - cx * bz, v = cx * az - ax * cz, w = ax * bz - bx * az;
      if ((u < 0 || v < 0 || w < 0) && (u > 0 || v > 0 || w > 0)) continue;
      const det = u + v + w;
      if (Math.abs(det) < 1e-9) continue;
      const h = (T[k + 1] * u + T[k + 4] * v + T[k + 7] * w) / det;
      if (h > top && h <= y + 0.45) top = h;
    }
    return top;
  }

  // the 3x3 cells of wall lists around a cell, cached (string keys + Map lookups every call were a hot spot with many NPCs)
  _wallNeighbors(gx, gz) {
    const key = gx * 100003 + gz;
    let e = this._wnCache.get(key);
    if (e && e.ver === this._gridVer) return e.lists;
    if (this._wnCache.size > 900) this._wnCache.clear();
    const lists = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const l = this.wallGrid.get(`${gx + dx},${gz + dz}`);
        if (l && l.length) lists.push(l);
      }
    }
    this._wnCache.set(key, { ver: this._gridVer, lists });
    return lists;
  }

  // top of any road wall / median / barrier at (x,z) (pad = reach around it), -Infinity if none: lets walkers judge a vault
  wallTopAt(x, z, pad, refY) {
    let top = -Infinity;
    const lists = this._wallNeighbors(Math.floor(x / this.cellSize), Math.floor(z / this.cellSize));
    for (let li = 0; li < lists.length; li++) {
      const list = lists[li];
      for (let i = 0; i < list.length; i++) {
        const w = list[i];
        if (refY + 1.6 < w.minY || refY > w.maxY) continue;
        const rx = x - w.cx, rz = z - w.cz;
        const lx = rx * w.cos - rz * w.sin, lz = rx * w.sin + rz * w.cos;
        if (Math.abs(lx) <= w.halfW + pad && Math.abs(lz) <= w.halfL + pad && w.maxY > top) top = w.maxY;
      }
    }
    return top;
  }

  resolveRoadColliders(x, z, radius = 1.55, refY = 0) {
    let newX = x;
    let newZ = z;
    let hit = false;
    const r2 = radius * radius;

    for (let pass = 0; pass < 2; pass++) {
      if (pass === 1 && !hit) break; // nothing pushed us in pass 1: pass 2 would find the same nothing
      const lists = this._wallNeighbors(Math.floor(newX / this.cellSize), Math.floor(newZ / this.cellSize));
      for (let li = 0; li < lists.length; li++) {
        const list = lists[li];
        for (let i = 0; i < list.length; i++) {
          const w = list[i];
          if (refY + 1.6 < w.minY || refY > w.maxY) continue;

          const rx = newX - w.cx;
          const rz = newZ - w.cz;
          const lx = rx * w.cos - rz * w.sin;
          const lz = rx * w.sin + rz * w.cos;

          const cx = Math.max(-w.halfW, Math.min(lx, w.halfW));
          const cz = Math.max(-w.halfL, Math.min(lz, w.halfL));
          const dlx = lx - cx;
          const dlz = lz - cz;
          const dSq = dlx * dlx + dlz * dlz;

          if (dSq < r2) {
            hit = true;
            let pushX = 0;
            let pushZ = 0;
            if (dSq < 1e-6) {
              const penX = w.halfW - Math.abs(lx);
              const penZ = w.halfL - Math.abs(lz);
              if (penX < penZ) pushX = (lx >= 0 ? 1 : -1) * (penX + radius);
              else pushZ = (lz >= 0 ? 1 : -1) * (penZ + radius);
            } else {
              const dist = Math.sqrt(dSq);
              const overlap = radius - dist;
              pushX = (dlx / dist) * overlap;
              pushZ = (dlz / dist) * overlap;
            }
            newX += pushX * w.cos + pushZ * w.sin;
            newZ += -pushX * w.sin + pushZ * w.cos;
          }
        }
      }
    }

    return { x: newX, z: newZ, hit };
  }

  buildSampleGrid() {
    const C = 64;
    this._sampleCell = C;
    this._sampleGrid.clear();
    const samples = this.collisionSamples;
    for (let i = 0; i < samples.length; i++) {
      const sm = samples[i];
      const k = `${Math.floor(sm.x / C)},${Math.floor(sm.z / C)}`;
      let l = this._sampleGrid.get(k);
      if (!l) this._sampleGrid.set(k, (l = []));
      l.push(sm);
    }
  }

  isNearCurvedRoad(wx, wz, extraPad = 4.5) {
    const C = this._sampleCell || 64;
    const gx = Math.floor(wx / C);
    const gz = Math.floor(wz / C);
    for (let ox = -1; ox <= 1; ox++) {
      for (let oz = -1; oz <= 1; oz++) {
        const l = this._sampleGrid.get(`${gx + ox},${gz + oz}`);
        if (!l) continue;
        for (let i = 0; i < l.length; i++) {
          const s = l[i];
          const dx = wx - s.x;
          const dz = wz - s.z;
          const lim = s.r + extraPad;
          if (dx * dx + dz * dz < lim * lim) return true;
        }
      }
    }
    return false;
  }

  destroy() {
    this.scene.remove(this.group);
    this.group.traverse((obj) => {
      if (obj.geometry) obj.geometry.dispose();
    });
    this.prims.box.dispose();
    this.prims.cyl.dispose();
    this.highwayTex.dispose();
    this.avenueTex.dispose();
    for (const t of [this.desiTex, this.desiGaliTex]) { t.userData.maps.rough.dispose(); t.userData.maps.bump.dispose(); t.dispose(); }
    this.desiMat.dispose();
    this.desiGaliMat.dispose();
    this.gullyTex.dispose();
    this.highwayMat.dispose();
    this.avenueMat.dispose();
    this.gullyMat.dispose();
    this.plazaMat.dispose();
    this.sidewalkMat.dispose();
    this.structMat.dispose();
    this.glowMat.dispose();
  }
}
