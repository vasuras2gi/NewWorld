import * as THREE from 'three';

export class TextureFactory {
  static roadMaps = null;
  static buildingMaps = null;
  static detailBump = null;
  static lightPoolTex = null;
  static lightConeTex = null;

  static _initRoadMaps() {
    if (this.roadMaps) return this.roadMaps;

    const S = 1024;
    const curb = 102;  // 8m asphalt edge
    const inner = 154; // 12m inner block edge

    const colC = document.createElement('canvas');
    const rghC = document.createElement('canvas');
    const bmpC = document.createElement('canvas');
    colC.width = rghC.width = bmpC.width = S;
    colC.height = rghC.height = bmpC.height = S;

    const ctx = colC.getContext('2d');
    const rCtx = rghC.getContext('2d');
    const bCtx = bmpC.getContext('2d');

    // 1. Base Asphalt Albedo, Roughness (~0.72 -> value 184) & Bump (mid-low 100)
    ctx.fillStyle = '#383d47';
    ctx.fillRect(0, 0, S, S);
    rCtx.fillStyle = '#b8b8b8';
    rCtx.fillRect(0, 0, S, S);
    bCtx.fillStyle = '#646464';
    bCtx.fillRect(0, 0, S, S);

    // Realistic Asphalt Aggregate Grain & Micro-Pebble Bump
    for (let i = 0; i < 14000; i++) {
      const x = Math.random() * S;
      const y = Math.random() * S;
      const sz = 1 + Math.random() * 2.2;
      const v = 32 + Math.floor(Math.random() * 30);
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      ctx.fillRect(x, y, sz, sz);

      const bv = 70 + Math.floor(Math.random() * 65);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, sz, sz);
    }

    // Subtle Dark Tire Wear Tracks along driving lanes (makes roads feel lived-in!)
    const drawTireTrack = (x, y, w, h) => {
      ctx.fillStyle = 'rgba(14, 17, 22, 0.24)';
      ctx.fillRect(x, y, w, h);
      rCtx.fillStyle = '#929292'; // Slightly smoother worn rubber paths
      rCtx.fillRect(x, y, w, h);
    };
    const trackOffsets = [34, 68, S - 68 - 14, S - 34 - 14];
    trackOffsets.forEach((off) => {
      drawTireTrack(0, off, S, 14);
      drawTireTrack(off, 0, 14, S);
    });

    // Lived-in asphalt: repair patches, hairline cracks, oil drips, faint wear blotches
    const rnd = (a, b) => a + Math.random() * (b - a);
    for (let i = 0; i < 26; i++) { // big soft blotches of different tarmac age
      const x = rnd(0, S), y = rnd(0, S), r = rnd(40, 140);
      const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
      const light = Math.random() < 0.5;
      gr.addColorStop(0, light ? 'rgba(88,92,100,0.22)' : 'rgba(10,12,16,0.26)');
      gr.addColorStop(1, 'rgba(0,0,0,0)');
      ctx.fillStyle = gr; ctx.fillRect(x - r, y - r, r * 2, r * 2);
    }
    for (let i = 0; i < 4; i++) { // patch repairs (darker, slightly smoother), cut by hand: no two edges straight
      const w = rnd(60, 150), h = rnd(30, 80), x = rnd(0, S - w), y = rnd(0, S - h), P = [];
      for (const [x0, y0, x1, y1] of [[x, y, x + w, y], [x + w, y, x + w, y + h], [x + w, y + h, x, y + h], [x, y + h, x, y]])
        for (let k = 0; k < 5; k++) P.push([x0 + (x1 - x0) * k / 5 + rnd(-6, 6), y0 + (y1 - y0) * k / 5 + rnd(-6, 6)]);
      const trace = (g) => { g.beginPath(); P.forEach(([a, b], k) => (k ? g.lineTo(a, b) : g.moveTo(a, b))); g.closePath(); };
      ctx.fillStyle = 'rgba(20,23,29,0.24)'; trace(ctx); ctx.fill();
      ctx.strokeStyle = 'rgba(8,9,12,0.3)'; ctx.lineWidth = 1.2; ctx.stroke();
      rCtx.fillStyle = '#a0a0a0'; trace(rCtx); rCtx.fill();
      bCtx.fillStyle = '#777777'; trace(bCtx); bCtx.fill();
    }
    for (let i = 0; i < 16; i++) { // hairline cracks
      let x = rnd(0, S), y = rnd(0, S), a = rnd(0, 6.28);
      ctx.strokeStyle = 'rgba(6,7,9,0.65)'; ctx.lineWidth = rnd(0.8, 1.8);
      bCtx.strokeStyle = 'rgb(30,30,30)'; bCtx.lineWidth = 1.6;
      ctx.beginPath(); bCtx.beginPath(); ctx.moveTo(x, y); bCtx.moveTo(x, y);
      for (let k = 0; k < 14; k++) {
        a += rnd(-0.7, 0.7); x += Math.cos(a) * rnd(10, 26); y += Math.sin(a) * rnd(10, 26);
        ctx.lineTo(x, y); bCtx.lineTo(x, y);
      }
      ctx.stroke(); bCtx.stroke();
    }
    for (let i = 0; i < 14; i++) { // oil / fluid stains: dark and glossier
      const x = rnd(0, S), y = rnd(0, S), r = rnd(6, 20);
      const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(4,5,8,0.7)'); gr.addColorStop(1, 'rgba(4,5,8,0)');
      ctx.fillStyle = gr; ctx.fillRect(x - r, y - r, r * 2, r * 2);
      const rg = rCtx.createRadialGradient(x, y, 0, x, y, r);
      rg.addColorStop(0, 'rgba(70,70,70,0.9)'); rg.addColorStop(1, 'rgba(70,70,70,0)');
      rCtx.fillStyle = rg; rCtx.fillRect(x - r, y - r, r * 2, r * 2);
    }

    // Subtle Asphalt Tar Cracks & Street Manholes
    ctx.strokeStyle = 'rgba(15, 18, 24, 0.42)';
    bCtx.strokeStyle = '#303030';
    ctx.lineWidth = 2;
    bCtx.lineWidth = 2;
    for (let i = 0; i < 18; i++) {
      let cx = Math.random() * S;
      let cy = Math.random() < 0.5 ? Math.random() * curb : S - Math.random() * curb;
      ctx.beginPath(); bCtx.beginPath();
      ctx.moveTo(cx, cy); bCtx.moveTo(cx, cy);
      for (let s = 0; s < 5; s++) {
        cx += (Math.random() - 0.5) * 32;
        cy += (Math.random() - 0.5) * 20;
        ctx.lineTo(cx, cy); bCtx.lineTo(cx, cy);
      }
      ctx.stroke(); bCtx.stroke();
    }

    // Cast-iron street manholes
    [[260, 52], [760, S - 52], [52, 640], [S - 52, 340]].forEach(([mx, my]) => {
      ctx.fillStyle = '#20242c';
      ctx.beginPath(); ctx.arc(mx, my, 10, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#475569'; ctx.lineWidth = 2; ctx.stroke();
      rCtx.fillStyle = '#555555'; // Metallic sheen on manhole cover
      rCtx.beginPath(); rCtx.arc(mx, my, 10, 0, Math.PI * 2); rCtx.fill();
      bCtx.fillStyle = '#9a9a9a';
      bCtx.beginPath(); bCtx.arc(mx, my, 10, 0, Math.PI * 2); bCtx.fill();
    });

    // 2. Curb Contact Shadow (Ambient Occlusion gutter along asphalt edge!)
    ctx.strokeStyle = 'rgba(8, 10, 14, 0.55)';
    ctx.lineWidth = 10;
    ctx.strokeRect(curb - 4, curb - 4, S - (curb - 4) * 2, S - (curb - 4) * 2);

    // 3. Raised Concrete Sidewalk Band (Higher bump = 195, matte roughness = 228)
    ctx.fillStyle = '#7b838e';
    ctx.fillRect(curb, curb, S - curb * 2, S - curb * 2);
    rCtx.fillStyle = '#e4e4e4';
    rCtx.fillRect(curb, curb, S - curb * 2, S - curb * 2);
    bCtx.fillStyle = '#c8c8c8';
    bCtx.fillRect(curb, curb, S - curb * 2, S - curb * 2);

    // Sidewalk stone grain
    for (let i = 0; i < 4500; i++) {
      const x = curb + Math.random() * (S - curb * 2);
      const y = curb + Math.random() * (S - curb * 2);
      if (x > inner && x < S - inner && y > inner && y < S - inner) continue;
      const v = 108 + Math.floor(Math.random() * 28);
      ctx.fillStyle = `rgb(${v},${v + 3},${v + 7})`;
      ctx.fillRect(x, y, 2, 2);
    }

    // Crisp Highlighted Stone Curb Edge (pops in 3D via bumpMap!)
    ctx.strokeStyle = '#adb6c2';
    ctx.lineWidth = 8;
    ctx.strokeRect(curb + 4, curb + 4, S - (curb + 4) * 2, S - (curb + 4) * 2);
    bCtx.strokeStyle = '#f2f2f2';
    bCtx.lineWidth = 8;
    bCtx.strokeRect(curb + 4, curb + 4, S - (curb + 4) * 2, S - (curb + 4) * 2);

    // Sidewalk Concrete Expansion Joints (dark recessed grooves in albedo + bump)
    ctx.strokeStyle = 'rgba(26, 30, 38, 0.38)';
    bCtx.strokeStyle = '#606060';
    ctx.lineWidth = 2;
    bCtx.lineWidth = 2;
    for (let p = curb; p <= S - curb; p += 32) {
      ctx.beginPath(); ctx.moveTo(p, curb); ctx.lineTo(p, inner); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(p, S - inner); ctx.lineTo(p, S - curb); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(curb, p); ctx.lineTo(inner, p); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(S - inner, p); ctx.lineTo(S - curb, p); ctx.stroke();

      bCtx.beginPath(); bCtx.moveTo(p, curb); bCtx.lineTo(p, inner); bCtx.stroke();
      bCtx.beginPath(); bCtx.moveTo(p, S - inner); bCtx.lineTo(p, S - curb); bCtx.stroke();
      bCtx.beginPath(); bCtx.moveTo(curb, p); bCtx.lineTo(inner, p); bCtx.stroke();
      bCtx.beginPath(); bCtx.moveTo(S - inner, p); bCtx.lineTo(S - curb, p); bCtx.stroke();
    }

    // 4. Inner Block Base (neutral textured stone/grass base tinted by biome vertex colors)
    ctx.fillStyle = '#bfc7d1';
    ctx.fillRect(inner, inner, S - inner * 2, S - inner * 2);
    rCtx.fillStyle = '#ececec';
    rCtx.fillRect(inner, inner, S - inner * 2, S - inner * 2);
    bCtx.fillStyle = '#b4b4b4';
    bCtx.fillRect(inner, inner, S - inner * 2, S - inner * 2);

    for (let i = 0; i < 6000; i++) {
      const x = inner + Math.random() * (S - inner * 2);
      const y = inner + Math.random() * (S - inner * 2);
      const v = 170 + Math.floor(Math.random() * 34);
      ctx.fillStyle = `rgb(${v},${v + 2},${v + 4})`;
      ctx.fillRect(x, y, 3, 3);
      const bv = 155 + Math.floor(Math.random() * 45);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, 3, 3);
    }

    // 5. Double-Yellow Avenue Center Lines + Dashed Lane Dividers + Zebra Crosswalks
    const intClear = 124;
    ctx.fillStyle = '#eab308';
    ctx.fillRect(intClear, 0, S - intClear * 2, 5);
    ctx.fillRect(intClear, S - 5, S - intClear * 2, 5);
    ctx.fillRect(0, intClear, 5, S - intClear * 2);
    ctx.fillRect(S - 5, intClear, 5, S - intClear * 2);

    ctx.fillStyle = 'rgba(235, 240, 248, 0.78)';
    for (let d = intClear + 16; d < S - intClear - 16; d += 56) {
      ctx.fillRect(d, 50, 28, 4);
      ctx.fillRect(d, S - 54, 28, 4);
      ctx.fillRect(50, d, 4, 28);
      ctx.fillRect(S - 54, d, 4, 28);
    }

    ctx.fillStyle = 'rgba(241, 245, 249, 0.86)';
    for (let z = 12; z < curb - 8; z += 18) {
      ctx.fillRect(108, z, 28, 10);
      ctx.fillRect(S - 136, z, 28, 10);
      ctx.fillRect(108, S - z - 10, 28, 10);
      ctx.fillRect(S - 136, S - z - 10, 28, 10);

      ctx.fillRect(z, 108, 10, 28);
      ctx.fillRect(z, S - 136, 10, 28);
      ctx.fillRect(S - z - 10, 108, 10, 28);
      ctx.fillRect(S - z - 10, S - 136, 10, 28);
    }

    const map = new THREE.CanvasTexture(colC);
    map.anisotropy = 16;
    map.colorSpace = THREE.SRGBColorSpace;

    const roughnessMap = new THREE.CanvasTexture(rghC);
    roughnessMap.anisotropy = 4;

    const bumpMap = new THREE.CanvasTexture(bmpC);
    bumpMap.anisotropy = 4;

    this.roadMaps = { map, roughnessMap, bumpMap };
    return this.roadMaps;
  }

  static _initBuildingMaps() {
    if (this.buildingMaps) return this.buildingMaps;

    const W = 512;
    const H = 1024;
    const colC = document.createElement('canvas');
    const rghC = document.createElement('canvas');
    const bmpC = document.createElement('canvas');
    const emiC = document.createElement('canvas');
    colC.width = rghC.width = bmpC.width = emiC.width = W;
    colC.height = rghC.height = bmpC.height = emiC.height = H;

    const ctx = colC.getContext('2d');
    const rCtx = rghC.getContext('2d');
    const bCtx = bmpC.getContext('2d');
    const eCtx = emiC.getContext('2d');

    // 1. Concrete / Architectural Stone Facade Base (Matte roughness = 228, raised bump = 190)
    ctx.fillStyle = '#c9d0da';
    ctx.fillRect(0, 0, W, H);
    rCtx.fillStyle = '#e6e6e6';
    rCtx.fillRect(0, 0, W, H);
    bCtx.fillStyle = '#bebebe';
    bCtx.fillRect(0, 0, W, H);
    eCtx.fillStyle = '#000000';
    eCtx.fillRect(0, 0, W, H);

    // Subtle concrete/plaster weathering noise
    for (let i = 0; i < 9000; i++) {
      const x = Math.random() * W;
      const y = Math.random() * H;
      const v = 175 + Math.floor(Math.random() * 40);
      ctx.fillStyle = `rgba(${v},${v + 2},${v + 6},0.35)`;
      ctx.fillRect(x, y, 4, 2);
      const bv = 165 + Math.floor(Math.random() * 45);
      bCtx.fillStyle = `rgb(${bv},${bv},${bv})`;
      bCtx.fillRect(x, y, 4, 2);
    }

    // Vertical Architectural Pilasters (columns between window bays)
    for (let col = 0; col <= 6; col++) {
      const px = col * 84 + 2;
      ctx.fillStyle = 'rgba(255,255,255,0.16)';
      ctx.fillRect(px, 0, 12, H - 96);
      bCtx.fillStyle = '#e0e0e0';
      bCtx.fillRect(px, 0, 12, H - 96);
    }

    // Horizontal Floor Ledges & Cornices with Drop Shadow
    for (let y = 0; y < H - 96; y += 64) {
      ctx.fillStyle = '#9aa3b0';
      ctx.fillRect(0, y, W, 8);
      ctx.fillStyle = 'rgba(15, 23, 42, 0.28)';
      ctx.fillRect(0, y + 8, W, 5);
      bCtx.fillStyle = '#f5f5f5';
      bCtx.fillRect(0, y, W, 8);
    }

    // 2. Detailed Recessed Glass Windows (Glossy Roughness = 34, Deep Recess Bump = 40!)
    const warmLights = ['#ffe4a3', '#ffd27d', '#fff0c7', '#c7e6ff'];
    for (let row = 0; row < 14; row++) {
      const y = 18 + row * 64;
      for (let col = 0; col < 6; col++) {
        const x = 22 + col * 84;
        const ww = 54;
        const wh = 38;

        const seed = Math.sin(row * 31.7 + col * 17.3 + 4.2) * 1000;
        const r = seed - Math.floor(seed);

        // Outer window recess shadow & sill
        ctx.fillStyle = '#334155';
        ctx.fillRect(x - 3, y - 3, ww + 6, wh + 6);
        ctx.fillStyle = '#e2e8f0';
        ctx.fillRect(x - 4, y + wh + 2, ww + 8, 4); // Stone window sill
        bCtx.fillStyle = '#ffffff';
        bCtx.fillRect(x - 4, y + wh + 2, ww + 8, 4);

        // Glass gradient (reflects sky above, dark room interior below)
        const gGrad = ctx.createLinearGradient(x, y, x, y + wh);
        gGrad.addColorStop(0, '#4f7396');
        gGrad.addColorStop(0.45, '#2b435e');
        gGrad.addColorStop(1, '#162231');
        ctx.fillStyle = gGrad;
        ctx.fillRect(x, y, ww, wh);

        // Interior blinds/curtains variation (adds huge realism!)
        if (r > 0.55) {
          ctx.fillStyle = 'rgba(203, 213, 225, 0.25)';
          ctx.fillRect(x + 2, y + 2, ww - 4, wh * 0.42);
        }

        // Window mullion frame divider
        ctx.fillStyle = '#1e293b';
        ctx.fillRect(x + ww / 2 - 1, y, 2, wh);
        ctx.fillRect(x, y + wh * 0.55, ww, 2);

        // Glossy glass in RoughnessMap (dark = mirror-like!) & deep recess in BumpMap
        rCtx.fillStyle = '#222222';
        rCtx.fillRect(x, y, ww, wh);
        bCtx.fillStyle = '#282828';
        bCtx.fillRect(x, y, ww, wh);

        // Emissive lit interior rooms at night
        if (r > 0.38) {
          eCtx.fillStyle = warmLights[Math.floor(r * warmLights.length) % warmLights.length];
          eCtx.fillRect(x + 3, y + 3, ww - 6, wh - 6);
          eCtx.fillStyle = '#000000';
          eCtx.fillRect(x + ww / 2 - 1, y, 2, wh);
        }
      }
    }

    // 3. Ground Floor Storefront / Lobby + Contact AO Gradient at Base (grounds buildings!)
    ctx.fillStyle = '#333c48';
    ctx.fillRect(0, H - 96, W, 96);
    for (let col = 0; col < 4; col++) {
      const sx = 24 + col * 122;
      ctx.fillStyle = '#1b2b3d';
      ctx.fillRect(sx, H - 80, 88, 68);
      rCtx.fillStyle = '#1e1e1e';
      rCtx.fillRect(sx, H - 80, 88, 68);
      bCtx.fillStyle = '#303030';
      bCtx.fillRect(sx, H - 80, 88, 68);
      eCtx.fillStyle = '#ffdfa0';
      eCtx.fillRect(sx + 6, H - 74, 76, 54);
    }

    // Ambient Occlusion darkening near sidewalk base
    const aoGrad = ctx.createLinearGradient(0, H - 64, 0, H);
    aoGrad.addColorStop(0, 'rgba(0,0,0,0)');
    aoGrad.addColorStop(1, 'rgba(0,0,0,0.48)');
    ctx.fillStyle = aoGrad;
    ctx.fillRect(0, H - 64, W, 64);

    const map = new THREE.CanvasTexture(colC);
    map.wrapS = map.wrapT = THREE.RepeatWrapping;
    map.anisotropy = 16;
    map.colorSpace = THREE.SRGBColorSpace;

    const roughnessMap = new THREE.CanvasTexture(rghC);
    roughnessMap.wrapS = roughnessMap.wrapT = THREE.RepeatWrapping;

    const bumpMap = new THREE.CanvasTexture(bmpC);
    bumpMap.wrapS = bumpMap.wrapT = THREE.RepeatWrapping;

    const emissiveMap = new THREE.CanvasTexture(emiC);
    emissiveMap.wrapS = emissiveMap.wrapT = THREE.RepeatWrapping;
    emissiveMap.colorSpace = THREE.SRGBColorSpace;

    this.buildingMaps = { map, roughnessMap, bumpMap, emissiveMap };
    return this.buildingMaps;
  }

  // Seamless micro-stone/concrete bump map for merged roofs, pillars, walls & props!
  static getDetailBumpTexture() {
    if (this.detailBump) return this.detailBump;
    const S = 256;
    const c = document.createElement('canvas');
    c.width = c.height = S;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#808080';
    ctx.fillRect(0, 0, S, S);
    for (let i = 0; i < 6500; i++) {
      const v = 90 + Math.floor(Math.random() * 85);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(Math.random() * S, Math.random() * S, 3, 2);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(3, 3);
    this.detailBump = tex;
    return tex;
  }

  // paving slabs: 2x2 tiles per texture, tone variation, grout lines, chips and stains
  static getPavingTexture() {
    if (this._paving) return this._paving;
    const S = 256, c = document.createElement('canvas');
    c.width = c.height = S;
    const x = c.getContext('2d');
    x.fillStyle = '#6f7580'; x.fillRect(0, 0, S, S); // grout
    for (let ty = 0; ty < 2; ty++) for (let tx = 0; tx < 2; tx++) {
      const v = 176 + Math.floor(Math.random() * 40);
      x.fillStyle = `rgb(${v},${v + 3},${v + 8})`;
      x.fillRect(tx * 128 + 3, ty * 128 + 3, 122, 122);
    }
    for (let i = 0; i < 2600; i++) { // grain
      const v = 120 + Math.floor(Math.random() * 110);
      x.fillStyle = `rgba(${v},${v},${v + 4},0.35)`;
      x.fillRect(Math.random() * S, Math.random() * S, 1.4, 1.4);
    }
    for (let i = 0; i < 5; i++) { // stains
      const px = Math.random() * S, py = Math.random() * S, r = 14 + Math.random() * 26;
      const g = x.createRadialGradient(px, py, 0, px, py, r);
      g.addColorStop(0, 'rgba(60,56,50,0.22)'); g.addColorStop(1, 'rgba(60,56,50,0)');
      x.fillStyle = g; x.fillRect(px - r, py - r, r * 2, r * 2);
    }
    const t = new THREE.CanvasTexture(c);
    t.wrapS = t.wrapT = THREE.RepeatWrapping;
    t.colorSpace = THREE.SRGBColorSpace;
    t.anisotropy = 4;
    this._paving = t;
    return t;
  }

  static getRoadTexture() { return this._initRoadMaps().map; }
  static getRoadRoughnessTexture() { return this._initRoadMaps().roughnessMap; }
  static getRoadBumpTexture() { return this._initRoadMaps().bumpMap; }

  static getBuildingTexture() { return this._initBuildingMaps().map; }
  static getBuildingRoughnessTexture() { return this._initBuildingMaps().roughnessMap; }
  static getBuildingBumpTexture() { return this._initBuildingMaps().bumpMap; }
  static getBuildingEmissiveTexture() { return this._initBuildingMaps().emissiveMap; }

  static getLightPoolTexture() {
    if (this.lightPoolTex) return this.lightPoolTex;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createRadialGradient(64, 64, 2, 64, 64, 64);
    grad.addColorStop(0.0, 'rgba(255, 238, 185, 1.0)');
    grad.addColorStop(0.28, 'rgba(255, 210, 125, 0.82)');
    grad.addColorStop(0.62, 'rgba(255, 175, 80, 0.34)');
    grad.addColorStop(1.0, 'rgba(255, 150, 50, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 128, 128);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.lightPoolTex = tex;
    return tex;
  }

  static getLightConeTexture() {
    if (this.lightConeTex) return this.lightConeTex;
    const canvas = document.createElement('canvas');
    canvas.width = 64;
    canvas.height = 128;
    const ctx = canvas.getContext('2d');
    const grad = ctx.createLinearGradient(0, 0, 0, 128);
    grad.addColorStop(0.0, 'rgba(255, 235, 175, 0.95)');
    grad.addColorStop(0.45, 'rgba(255, 200, 115, 0.36)');
    grad.addColorStop(1.0, 'rgba(255, 180, 80, 0.0)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 64, 128);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    this.lightConeTex = tex;
    return tex;
  }
}