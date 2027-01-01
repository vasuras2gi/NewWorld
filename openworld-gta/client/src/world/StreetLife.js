import { makeRng, MEERUT_SITES } from "./DistrictBuilders";
import { getTerrainHeight, getTown, MEERUT_BOX } from "./Terrain";
import { streetSpots } from "./StreetRoutine";

// Each row is a small grouping in metres. Negative local Z faces the street.
const layouts = {
  coffee: [["cafe", -1.65, 0], ["cafe", 1.65, 0], ["aframe", 0, -1.6]],
  news: [["newsstand", 0, 0], ["bin", -2.15, 0], ["aframe", 2.1, -0.6]],
  lunch: [["foodtruck", 0, 0], ["bin", 3.25, 0]],
  transit: [["busstop", 0, 0], ["bin", 2.45, 0], ["sign", -2.6, 0]],
  bikes: [["bikerack", -1.2, 0], ["scooter", 0.65, 0], ["scooter", 1.6, 0]],
  rest: [["planter", -2.15, 0], ["bench", 0, 0], ["parklamp", 1.65, 0]],
  freight: [["pallet", -0.9, 0], ["handtruck", 0.5, 0], ["drum", 1.45, 0], ["crate", -0.8, -1.1]],
  garden: [["picnic", 0, 0], ["bin", 1.8, 0]],
  beach: [["parasol", 0, 0], ["lounger", -1.9, 0.4], ["lounger", 1.9, 0.4]],
  corner: [["vending", -0.6, 0], ["vending", 0.48, 0], ["bin", 1.6, 0]],
};
const city = ["coffee", "news", "lunch", "transit", "bikes", "rest", "corner"];
const menus = {
  park: ["rest", "garden", "bikes"], grove: ["rest", "bikes", "garden", "news"],
  industrial: ["freight", "freight", "lunch", "bikes"], coast: ["beach", "rest", "beach"],
  town: ["garden", "rest", "bikes"], alptown: ["garden", "rest"],
  slums: ["freight", "bikes", "lunch"], frost: ["rest", "transit", "news"],
  cyberpunk: ["corner", "news", "coffee", "bikes", "lunch"],
};
const colors = [0xb7442d, 0x147473, 0x315272, 0xe19b36, 0x903641, 0x39735b];
const wild = new Set(["hills", "forest", "mountains", "jungle"]);

// Bake soft shade into the terrain grid once. Fade at shared chunk edges.
function groundShade(geo, x, z, halfW, halfD, strength) {
  const n = geo.parameters.widthSegments, step = geo.parameters.width / n;
  const c = geo.attributes.color, ix = x / step + n / 2, iz = z / step + n / 2;
  const w = halfW / step, d = halfD / step;
  for (let j = Math.max(1, Math.floor(iz - d - 2)); j <= Math.min(n - 1, iz + d + 2); j++) {
    for (let i = Math.max(1, Math.floor(ix - w - 2)); i <= Math.min(n - 1, ix + w + 2); i++) {
      const dx = Math.max(0, Math.abs(i - ix) - w), dz = Math.max(0, Math.abs(j - iz) - d);
      const k = 1 - strength * Math.max(0, 1 - (dx * dx + dz * dz) * 0.32) ** 2;
      const v = j * (n + 1) + i;
      c.setXYZ(v, c.getX(v) * k, c.getY(v) * k, c.getZ(v) * k);
    }
  }
}

export function* dressStreet(cm, ctx, district, geo, slots, spots) {
  const { worldX, worldZ, colliders, prop, arch, p } = ctx;
  const rnd = makeRng(Math.imul(worldX, 73856093) ^ Math.imul(worldZ, 19349663));
  const pick = list => list[Math.floor(rnd() * list.length)];
  const natural = wild.has(district), coastal = district === "coast";
  const theme = district === "town" && getTown(worldX, worldZ, 2)?.theme;
  const dry = district === "desert" || theme === "westgulch" || theme === "souk";
  const cold = ["frost", "alptown", "mountains"].includes(district) || theme === "nordic";
  const menu = menus[district] || city;
  const blocked = [...colliders, ...ctx.parkingBounds];
  // Later street dressing must not fill the openings with a tree or kiosk.
  for (const lot of ctx.lots || []) {
    if (lot.style === "plot") {
      blocked.push({ minX: worldX + lot.x - lot.hx, maxX: worldX + lot.x + lot.hx,
        minZ: worldZ + lot.z - lot.hz, maxZ: worldZ + lot.z + lot.hz });
      continue;
    }
    if (!lot.fenced) continue;
    const x = worldX + lot.x, z = worldZ + lot.z;
    const hx = lot.hx ?? 7.45, hz = lot.hz ?? 7.45;
    const lane = Math.min(2.5, (lot.gap ?? 5) / 2);
    blocked.push({ minX:x-lane, maxX:x+lane, minZ:z-hz-1, maxZ:z+hz+1 },
      { minX:x-hx-1, maxX:x+hx+1, minZ:z-lane, maxZ:z+lane });
  }
  // The tank, steps and clock square extend past the landmark's own chunk.
  if (district === "meerut") {
    for (const [dx, dz, r] of MEERUT_SITES) {
      const x = MEERUT_BOX.x + dx, z = MEERUT_BOX.z + dz;
      blocked.push({ minX:x-r, maxX:x+r, minZ:z-r, maxZ:z+r });
    }
  }
  for (const b of slots) {
    const x = worldX + b.lx, z = worldZ + b.lz;
    blocked.push({ minX: x - b.w/2 - 1.6, maxX: x + b.w/2 + 1.6, minZ: z - b.d/2 - 1.6, maxZ: z + b.d/2 + 1.6 });
    groundShade(geo, b.lx, b.lz, b.w/2, b.d/2, 0.37);
  }
  for (const {x,z} of spots) blocked.push({minX:x-1, maxX:x+1, minZ:z-1, maxZ:z+1});
  blocked.push(...(cm.clearings || []));
  // Keep the initial arsenal, the player's vehicle and the main town squares clear.
  blocked.push({minX:-7,maxX:7,minZ:8,maxZ:42});
  if (theme || district === "monument") {
    blocked.push({minX:worldX-14,maxX:worldX+14,minZ:worldZ-17,maxZ:worldZ+17});
  }
  const roads = cm.roadNetwork;
  const free = (x,z,r) => {
    if (theme && (Math.abs(x-worldX) < 4.6+r || Math.abs(z-worldZ) < 4.6+r)) return false;
    if (roads.isNearCurvedRoad(x,z,r-0.45)) return false;
    for (const b of blocked) {
      if (x+r > b.minX && x-r < b.maxX && z+r > b.minZ && z-r < b.maxZ) return false;
    }
    return true;
  };
  let groups = 0, trees = 0;
  const treeLimit = natural ? 8 : district === "slums" || district === "industrial" ? 6 : 12;
  const groupLimit = natural ? 0 : district === "slums" ? 2 : 4;
  // Permute an 8x8 jittered grid. Work is spread across the chunk's time slices.
  const start = Math.floor(rnd()*64);
  for (let i = 0; i < 64; i++) {
    if (trees >= treeLimit && groups >= groupLimit) break;
    if (i % 16 === 15) yield;
    const cell = (start + 37*i) % 64;
    const lx = (cell%8-3.5)*9 + (rnd()-.5)*2, lz = ((cell>>3)-3.5)*9 + (rnd()-.5)*2;
    const x = worldX + lx, z = worldZ + lz;
    if (!free(x,z,1.7)) continue;
    const y = getTerrainHeight(x,z);
    if (y < -0.35 || Math.abs(roads.getSurfaceHeight(x,z,y)-y) > 0.18) continue;
    const slope = Math.max(Math.abs(getTerrainHeight(x+1,z)-getTerrainHeight(x-1,z)), Math.abs(getTerrainHeight(x,z+1)-getTerrainHeight(x,z-1)));
    if (slope > 0.58) continue;
    if (groups < groupLimit && slope < 0.075 && rnd() < 0.55 && free(x,z,3.55)) {
      let name = pick(menu);
      const first = Math.floor(rnd()*4);
      let side = first, street = false;
      for (let k=0;k<4;k++) {
        const a = (first+k)%4;
        if (roads.isNearCurvedRoad(x-Math.sin(a*Math.PI/2)*6,z-Math.cos(a*Math.PI/2)*6,0)) {
          side=a; street=true; break;
        }
      }
      if (!street && name === "transit") name = "rest";
      const ry = side*Math.PI/2, c = Math.round(Math.cos(ry)), s = Math.round(Math.sin(ry));
      const items = layouts[name].map(([kind,u,v]) => {
        const px = lx+u*c+v*s, pz = lz+v*c-u*s;
        return {kind,px,pz,py:getTerrainHeight(worldX+px,worldZ+pz)};
      });
      if (items.some(o => Math.abs(o.py-y)>0.12)) continue;
      for (const {kind,px,pz,py} of items) prop(kind,px,py,pz,{ry,tint:pick(colors)});
      if (!coastal) streetSpots(name,x,y,z,ry,spots,ctx.counters);
      groundShade(geo,lx,lz,s?0.7:2,c?0.7:2,0.34);
      groups++;
    } else if (trees < treeLimit) {
      const palm = coastal || dry || theme === "santorini" || district === "slums";
      const kind = cold ? pick(["pine","pine2"]) : palm ? pick(["palm","palm2"]) : pick(["neem","neem2","peepal","gulmohar"]);
      const sc = .8 + rnd()*.43, tone = .82 + rnd()*.29;
      // Trunks use the same collision and unloading path as existing map trees.
      arch.push({geo:p.trunk,color:0x604535,pos:[lx,y+1.3*sc,lz],scale:[sc,sc,sc],
        tree:{kind,y,s:sc,ry:rnd()*6.28,tint:[tone,tone,tone*.94],snow:cold ? .72 : 0}});
      if (!palm && !cold && rnd()<.55) {
        const h = getTerrainHeight(x+.72,z-.56);
        arch.push({geo:p.bush,pos:[lx+.72,h+.32,lz-.56],tree:{kind:"bush",y:h+.32,s:.83,ry:rnd()*6.28,tint:[.87,.92,.78]}});
      }
      groundShade(geo,lx,lz,.35,.35,.46);
      trees++;
    }
  }
  geo.attributes.color.needsUpdate = true;
  return groups + trees;
}
