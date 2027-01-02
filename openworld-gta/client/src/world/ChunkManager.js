import { GroundMap } from './GroundMap';
import { GrassField } from './GrassField';
import { DestructionSystem } from "./DestructionSystem";
import { SmashProps } from "./SmashProps";
import { TinRoofs, sheetTop } from "./TinRoofs";
import { ClimbHolds } from "./ClimbHolds";
import * as THREE from "three";
import { TextureFactory } from "./TextureFactory";
import { mergeColoredParts } from "../utils/GeometryMerger";
import { applyArchWeathering } from "./ArchWeathering";
import { createFacadeMaterial } from "./FacadeMaterial";
import { snowZone } from "./SnowZone";
import { TreeBatch } from "./Trees";
import { PropBatch, PROPS } from "./Props";
import { createFoliageMaterials, tuftGeometry } from "./Foliage";
import { isBeachAt, getDistrict, getTown, getTerrainHeight, ROAD_CONFIG, WORLD_BOUNDS, riverInfluence, getMountainTown, MOUNTAIN_TOWNS, TEMPLE_CHUNK } from "./Terrain";
import { createWaterMaterial } from "./WaterSurface";
import { chainCompile, addWorldPos, lampsOffByDay } from "../engine/GfxShared";
import { autoSolidify, clearRoadProps, solidifyRoofs } from "./AutoCollide";
import { airportChunk } from "./AirportBuilder";
import { landmarkChunk } from "./Landmarks";
import { rangpurChunk, cityPlan } from "./IndianCity";
import { isCourseRoof, roofCourse } from "./RoofCourse";
import { bazaarStall, makeRng, lotFiller, miniLot, slumBlock, jungleBlock, desertBlock, frostBlock, harborBlock, cyberExtras, cyberPlaza, alpineTownChunk, meerutLandmarks, cityClutter, realismDetails, parkourExtras } from "./DistrictBuilders";
import { buildBoundaries, addCityPlot } from "./Boundaries";
import { RoadNetwork } from "./RoadNetwork";
import { dressStreet } from "./StreetLife";
import { compoundKind, buildCompound } from "./Compounds";
import { themedTownChunk } from "./Towns";
import { InteriorBuilder, mergeShells } from "./InteriorBuilder";
import { posterMesh, ART_COUNT } from "./Posters";
import { freezeBounds, groupBounds } from "../engine/DrawCull.js";
import { FAR_LAYER } from "../engine/ShaderPatch.js";
import { GLSL_NZ } from "../engine/NoiseTex.js";

const INTERIOR_LABELS = {
  mall: "GRAND PLAZA MALL (INDOORS)",
  office: "CORPORATE OFFICE (INDOORS)",
  police_station: "CITY POLICE PRECINCT (INDOORS)",
  house: "RESIDENTIAL HOUSE (INDOORS)",
  gang_colony: "GANG COLONY COMPOUND",
  slum_shack: "RUST-BELT SHACK (INDOORS)",
  cyber_club: "NEO-VICE CYBER CLUB (INDOORS)",
};

const GROUND_FLOOR_H = 4.4; // walk-in ground floor under every solid building

export class ChunkManager {
  constructor(scene) {
    this.scene = scene;
    this.chunkSize = ROAD_CONFIG.chunkSize;
    this.maxChunkIdx = ROAD_CONFIG.finiteChunkRadius;
    this.renderDistance = 2;
    this.activeChunks = new Map();
    // versioned Map: any set / delete / clear invalidates the neighbour-box cache used by resolveCollision
    const owner = this;
    this._colVer = 0;
    this._nbCache = new Map();
    this.chunkColliders = new (class extends Map {
      set(k, v) { owner._colVer++; owner.clearColliders(v); return super.set(k, v); }
      delete(k) { owner._colVer++; return super.delete(k); }
      clear() { owner._colVer++; return super.clear(); }
    })();
    this.chunkLamps = new Map();
    this.chunkMeta = new Map();
    this.chunkInteriors = new Map();
    this.chunkVendors = new Map(); // market stalls and open shopfronts, for the sellers standing at them
    this.chunkActivities = new Map();
    this.chunkBuildings = new Map();
    this.destroyed = new Set();
    this._activityBuf = [];
    this.nightGlowMeshes = [];
    this.loadQueue = [];
    this.queuedKeys = new Set();
    this.currentChunkKey = "";
    this.nightGlowVisible = false;

    this.props = new PropBatch(scene);
    this.smash = new SmashProps(this.props);
    this.roadNetwork = new RoadNetwork(scene, this.smash);
    this.ground = this.roadNetwork.ground = new GroundMap(this.chunkSize);
    this.destruction = new DestructionSystem(scene, this);
    this.smash.destruction = this.destruction;
    this.tins = new TinRoofs(scene, this);
    this.holds = new ClimbHolds();
    this.parkingSpots = new Map(); // chunk key -> [{id,x,y,z,yaw,h,collider}]
    this.stolenSpots = new Set();
    if (import.meta.env?.DEV) window.__mkStall = (kind, x, y, z, r = 0) => bazaarStall({ smash: (o) => this.smash.add('dev', o), activity: () => {} }, makeRng((x * 31 + z) | 0), x, y, z, r, kind, false);
    window.__DRAWN_TOP__ = (x, z, y) => this.roadNetwork.drawnTop(x, z, y);
    window.__SURFACE_HEIGHT__ = (x, z, refY = 0) =>
      this.roadNetwork.getSurfaceHeight(x, z, refY);
    window.__ROAD_NETWORK__ = this.roadNetwork;
    // where a body comes to rest: the road or ground, or the roof / crate / wall under it
    window.__BODY_FLOOR__ = (x, z, y = 0) => Math.max(this.roadNetwork.getSurfaceHeight(x, z, y + 0.6), this.getSupportY(x, z, y, 0.15, 0.02));

    // Wide ocean plane matching the 2200m x 2200m Mega Island horizon
    this.oceanGeo = new THREE.PlaneGeometry(4200, 4200);
    this.oceanGeo.rotateX(-Math.PI / 2);
    // the same shader as the rivers / lake (depth tint, fresnel, waves, foam, caustics, reflection)
    this.oceanMat = createWaterMaterial({ level: WORLD_BOUNDS.waterLevel, flow: [0.02, 0.01], deep: 0x06284a, shallow: 0x35b0a8 });
    this.oceanMesh = new THREE.Mesh(this.oceanGeo, this.oceanMat);
    this.oceanMesh.position.y = WORLD_BOUNDS.waterLevel;
    this.oceanMesh.receiveShadow = true;
    this.scene.add(this.oceanMesh);

    this.interiorLight = new THREE.PointLight(0xffe8c2, 0, 26, 1.5);
    this.interiorLight.position.set(0, -40, 0);
    this.scene.add(this.interiorLight);
    this.activeInterior = null;

    this.extraColliders = []; // dynamic colliders (shop kiosks etc.)
    this.groundMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: false,
      roughness: 0.92,
      metalness: 0.0,
      map: ChunkManager.makeGroundDetailTexture(),
      color: new THREE.Color(0.8, 0.8, 0.8), // was 1.22: with sun + sky light the ground read as snow
    });

    // procedural ground detail (no textures): large-scale colour drift that breaks tiling, a two-octave normal
    // perturbation from analytic noise gradients, and wet / dry roughness patches. Fades out by ~190 m.
    chainCompile(this.groundMat, "groundDetail2", (shader) => {
      addWorldPos(shader);
      shader.fragmentShader = shader.fragmentShader
        .replace("#include <common>", "#include <common>\n" + GLSL_NZ)
        .replace(
          "#include <color_fragment>",
          `#include <color_fragment>
          float gdFade = (1.0 - smoothstep(70.0, 190.0, distance(gWP, cameraPosition))) * uGDetail;
          vec4 gn0 = vec4(0.5), gn1 = vec4(0.5);
          {
            // ground paints were tuned bright and very saturated: bring grass / earth / paving back to natural pigments
            float gl = dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722));
            float gmx = max(diffuseColor.r, max(diffuseColor.g, diffuseColor.b)), gmn = min(diffuseColor.r, min(diffuseColor.g, diffuseColor.b));
            float gs = (gmx - gmn) / max(gmx, 1e-3);
            bool green = diffuseColor.g > diffuseColor.r * 1.08 && diffuseColor.g > diffuseColor.b * 1.15;
            diffuseColor.rgb = mix(vec3(gl), diffuseColor.rgb, mix(1.0, 0.62, smoothstep(0.2, 0.85, gs)));
            if (green) diffuseColor.rgb *= vec3(0.76, 0.79, 0.68);
            if (gdFade > 0.001) {
              gn0 = nz(gWP.xz * 0.05);
              gn1 = nz(gWP.xz * 1.1);
              vec3 tint = mix(vec3(0.84, 0.88, 0.82), vec3(1.12, 1.07, 0.96), gn0.b);
              diffuseColor.rgb *= mix(vec3(1.0), tint * (0.86 + 0.28 * gn1.b) * (0.94 + 0.12 * gn1.r), gdFade);
              // Damp soil collects in the same low patches as the roughness variation.
              float damp = smoothstep(0.28, 0.78, gn0.r * 0.8 + gn1.g * 0.2);
              diffuseColor.rgb *= 1.0 - gdFade * damp * (0.12 + 0.38 * uGRain);
              if (green) {
                // Dry straw between darker clumps, using the existing ground noise.
                float straw = smoothstep(0.48, 0.73, 0.55 * gn0.g + 0.45 * gn1.b);
                vec3 clumps = mix(vec3(0.73, 0.86, 0.82), vec3(1.42, 1.10, 0.81), straw);
                diffuseColor.rgb *= mix(vec3(1.0), clumps * (0.68 + 0.64 * gn1.r), gdFade);
              }
            }
          }`
        )
        .replace(
          "#include <roughnessmap_fragment>",
          `#include <roughnessmap_fragment>
          roughnessFactor = clamp(roughnessFactor - (gn0.r - 0.5) * (0.24 + 0.48 * uGRain) * gdFade, 0.3, 1.0);`
        )
        .replace(
          "#include <normal_fragment_maps>",
          `#include <normal_fragment_maps>
          if (gdFade > 0.001) {
            vec3 Nw = inverseTransformDirection(normal, viewMatrix);
            if (Nw.y <= 0.55) {
              // cliffs: ragged rock relief (strata + fractures), sampled on a vertical-ish plane so it does not stretch
              vec2 cp = vec2(gWP.x * 0.8 + gWP.z * 0.8, gWP.y * 1.7);
              Nw = gTiltUp(Nw, nzGrad(cp).xy * 0.8 + nzGrad(cp * 3.1 + 5.7).zw * 1.6, 0.16 * gdFade);
              normal = normalize((viewMatrix * vec4(Nw, 0.0)).xyz);
            } else {
              vec2 gr = nzGrad(gWP.xz * 0.85).xy * 0.47 + nzGrad(gWP.xz * 3.4 + 11.3).zw * 0.75;
              Nw = gTiltUp(Nw, gr, 0.075 * gdFade);
              normal = normalize((viewMatrix * vec4(Nw, 0.0)).xyz);
            }
          }`
        );
    });

    this.buildingGeo = new THREE.BoxGeometry(1, 1, 1);
    this.buildingGeo.translate(0, 0.5, 0);
    {
      // roof (+Y) face: sample one plain concrete texel instead of the window grid (no shimmering windows on roofs)
      const uv = this.buildingGeo.attributes.uv;
      for (let i = 8; i < 12; i++) uv.setXY(i, 82 / 512, 1 - 76 / 1024);
      uv.needsUpdate = true;
    }
    // procedural facades: real-scale windows and a per-building architectural style (see FacadeMaterial.js)
    this.buildingMat = createFacadeMaterial();

    this.archMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      flatShading: true,
      bumpMap: TextureFactory.getDetailBumpTexture(),
      bumpScale: 0.035,
      roughness: 0.9,
      metalness: 0.0,
      // trim / parapets / cornices hug the building boxes: win depth ties instead of flickering at distance
      // (constant bias only: a slope-scaled one pulls steep walls in front of the parapet they stand behind)
      polygonOffset: true,
      polygonOffsetFactor: 0,
      polygonOffsetUnits: -10,
    });

    applyArchWeathering(this.archMat);
    this.trees = new TreeBatch(scene);
    this.grass = new GrassField(scene, this);
    this.foliage = createFoliageMaterials(); // leaf / bark / grass shaders (see Foliage.js)

    this.lampMat = new THREE.MeshStandardMaterial({
      vertexColors: true,
      color: 0xffffff,
      emissive: new THREE.Color(0xffffff),
      emissiveIntensity: 0.65,
      roughness: 0.35,
    });
    this.lampMat.onBeforeCompile = (shader) => {
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <emissivemap_fragment>",
        `#include <emissivemap_fragment>
        #ifdef USE_COLOR
          totalEmissiveRadiance *= diffuseColor.rgb;
        #endif`
      );
    };
    lampsOffByDay(this.lampMat);

    this.lightPoolGeo = new THREE.PlaneGeometry(24, 24);
    this.lightPoolGeo.rotateX(-Math.PI / 2);
    this.lightPoolMat = new THREE.MeshBasicMaterial({
      map: TextureFactory.getLightPoolTexture(),
      transparent: true,
      opacity: 0,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    });

    this.lightConeGeo = new THREE.ConeGeometry(4.2, 6.4, 12, 1, true);
    this.lightConeGeo.translate(0, 3.2, 0);
    // soft volumetric lamp beam: bright under the lamp, fading to nothing at the ground and at the silhouette edges
    // (a flat textured cone read as a solid orange pyramid, especially through bloom)
    this.lightConeMat = new THREE.ShaderMaterial({
      uniforms: { uOpacity: { value: 0 }, uColor: { value: new THREE.Color(0xffd28a) } },
      vertexShader: `
        varying float vH; varying vec3 vN; varying vec3 vV;
        void main() {
          vec4 p = vec4(position, 1.0);
          vec3 n = normal;
          #ifdef USE_INSTANCING
            p = instanceMatrix * p;
            n = mat3(instanceMatrix) * n;
          #endif
          vec4 mv = modelViewMatrix * p;
          vH = position.y / 6.4;
          vN = normalize(normalMatrix * n);
          vV = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform float uOpacity; uniform vec3 uColor;
        varying float vH; varying vec3 vN; varying vec3 vV;
        void main() {
          float facing = abs(dot(normalize(vN), normalize(vV)));
          float edge = pow(facing, 2.2);
          float h = clamp(vH, 0.0, 1.0);
          float vert = h * h * (0.35 + 0.65 * h);
          float a = uOpacity * edge * vert * 0.55;
          if (a < 0.003) discard;
          gl_FragColor = vec4(uColor, a);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
      depthWrite: false,
      fog: false,
    });
    // DayNightCycle drives .opacity: keep the uniform in step
    Object.defineProperty(this.lightConeMat, "opacity", {
      get() { return this.uniforms.uOpacity.value; },
      set(v) { if (this.uniforms) this.uniforms.uOpacity.value = v; },
    });

    this.prims = {
      box: new THREE.BoxGeometry(1, 1, 1),
      roofPyramid: new THREE.ConeGeometry(0.75, 1, 4),
      cyl: new THREE.CylinderGeometry(0.5, 0.5, 1, 10),
      dome: new THREE.SphereGeometry(
        1,
        12,
        8,
        0,
        Math.PI * 2,
        0,
        Math.PI * 0.5
      ),
      pineCone: new THREE.ConeGeometry(1.45, 3.2, 9, 2),
      leafCluster: new THREE.IcosahedronGeometry(1.25, 1),
      bush: new THREE.IcosahedronGeometry(0.68, 1),
      rock: new THREE.IcosahedronGeometry(1.25, 7), // fine facets: the merged world material is flat shaded
      trunk: new THREE.CylinderGeometry(0.16, 0.28, 2.6, 8, 3),
      pole: new THREE.CylinderGeometry(0.08, 0.14, 6.8, 6),
      arm: new THREE.BoxGeometry(0.12, 0.12, 2.5),
      lampHead: new THREE.BoxGeometry(0.52, 0.16, 0.85),
      waterDisc: new THREE.CylinderGeometry(5.2, 5.2, 0.35, 14),
    };
    this.prims.roofPyramid.rotateY(Math.PI / 4);
    {
      // organic crowns: wobble the vertices by a position hash (same point -> same offset, so no cracks)
      const h3 = (x, y, z) => { const v = Math.sin(x * 127.1 + y * 311.7 + z * 74.7) * 43758.5453; return v - Math.floor(v); };
      const wobble = (geo, amt, keepBase) => {
        const a = geo.attributes.position;
        for (let i = 0; i < a.count; i++) {
          const x = a.getX(i), y = a.getY(i), z = a.getZ(i);
          if (keepBase && Math.hypot(x, z) < 1e-3) continue; // cone tip stays on the axis
          const k = 1 + (h3(Math.round(x * 100), Math.round(y * 100), Math.round(z * 100)) - 0.5) * amt;
          a.setXYZ(i, x * k, y * (1 + (k - 1) * 0.5), z * k);
        }
        geo.computeVertexNormals();
      };
      wobble(this.prims.leafCluster, 0.42);
      wobble(this.prims.bush, 0.38);
      // a boulder: a ball with flat faces broken off it, then roughened
      const a = this.prims.rock.attributes.position, v = new THREE.Vector3();
      const cuts = Array.from({ length: 16 }, (_, i) => [new THREE.Vector3(h3(i, 1, 2) - 0.5, h3(i, 3, 4) - 0.35, h3(i, 5, 6) - 0.5).normalize(), 0.72 + h3(i, 7, 8) * 0.24]);
      for (let i = 0; i < a.count; i++) {
        v.fromBufferAttribute(a, i).normalize();
        let r = 1;
        for (const [n, d] of cuts) { const q = v.dot(n); if (q > 0.01) r = Math.min(r, d / q); }
        r += 0.04 * Math.sin(v.x * 7 + v.y * 5) * Math.cos(v.z * 6) + 0.022 * Math.sin(v.x * 17 - v.z * 13) * Math.sin(v.y * 15) + 0.01 * Math.sin(v.x * 31 + v.z * 23) * Math.sin(v.y * 29 - v.x * 19);
        r *= 1 + (h3(Math.round(v.x * 300), Math.round(v.y * 300), Math.round(v.z * 300)) - 0.5) * 0.075; // break up the even triangle grid
        v.multiplyScalar(r * 1.33);
        a.setXYZ(i, v.x, v.y, v.z);
      }
      this.prims.rock.computeVertexNormals();
    }

    this.dummy = new THREE.Object3D();
    this.color = new THREE.Color();
    this.buildRoadLampGlow();
    cityPlan(this.roadNetwork); // a quarter of a second: spent while loading, not on the first drive into the city
  }

  seededRandom(seed) {
    const x = Math.sin(seed) * 10000;
    return x - Math.floor(x);
  }

  setNightGlowVisible(visible) {
    if (this.nightGlowVisible === visible) return;
    this.nightGlowVisible = visible;
    for (let i = 0; i < this.nightGlowMeshes.length; i++) {
      this.nightGlowMeshes[i].visible = visible;
    }
  }

  // a building that collapses loses its walk-in ground floor (rubble fills the footprint)
  demolishInterior(slot) {
    const e = slot && slot.enter;
    if (!e || e.gone) return;
    e.gone = true;
    e.group.visible = false;
    const drop = (list, items) => {
      for (const it of items) { const i = list.indexOf(it); if (i >= 0) list.splice(i, 1); }
    };
    drop(e.colList, e.colliders);
    drop(e.spotList, e.spots);
    drop(e.metaList, [e.meta]);
    delete e.solid.minY;
    this._colVer++;
  }

  /** Is this spot inside a walk-in building? */
  roomAt(x, z) {
    for (const list of this.chunkInteriors.values()) for (const m of list) if (x > m.minX - 0.5 && x < m.maxX + 0.5 && z > m.minZ - 0.5 && z < m.maxZ + 0.5) return true;
    return false;
  }

  updateInteriors(playerPos, isFirstPerson = false) {
    let inside = null;
    const px = playerPos.x;
    const pz = playerPos.z;
    const cullSq = 40 * 40;
    this._swapShells(px, pz);

    for (const list of this.chunkInteriors.values()) {
      for (let i = 0; i < list.length; i++) {
        const meta = list[i];
        const dx = meta.wx - px;
        const dz = meta.wz - pz;
        const near = dx * dx + dz * dz < cullSq;

        if (meta.interiorMesh) meta.interiorMesh.visible = near;
        if (near && meta.furnish) meta.furnish(px, playerPos.y, pz);

        const isIn =
          px >= meta.minX &&
          px <= meta.maxX &&
          pz >= meta.minZ &&
          pz <= meta.maxZ &&
          playerPos.y <= meta.baseY + meta.h + 1.0;

        if (meta.roofMesh) {
          meta.roofMesh.visible = !isIn || isFirstPerson;
        }
        if (isIn) {
          inside = meta;
        }
      }
    }

    this.activeInterior = inside;
    if (inside) {
      let ly = inside.baseY + Math.min(inside.h - 0.6, 4.4);
      if (inside.floors) {
        const fl = Math.max(0, Math.min(inside.floors - 1, Math.round((playerPos.y - inside.baseY - inside.floor0) / inside.floorH)));
        ly = inside.baseY + inside.floor0 + fl * inside.floorH + 3.0;
      }
      this.interiorLight.position.set(inside.wx, ly, inside.wz);
      const lightColor =
        inside.type === "cyber_club"
          ? 0xff2a9d
          : inside.type === "gang_colony" || inside.type === "slum_shack"
            ? 0xff8c3b
            : 0xffe8c2;
      this.interiorLight.color.setHex(lightColor);
      this.interiorLight.intensity =
        inside.type === "mall" || inside.type === "tower"
          ? 28
          : inside.type === "cyber_club"
            ? 24
            : inside.type === "gang_colony"
              ? 22
              : 18;
      if (inside.dim !== undefined) this.interiorLight.intensity *= inside.dim; // a dark room of a mission
    } else {
      this.interiorLight.intensity = 0;
    }

    return inside
      ? { type: inside.type, label: inside.label || INTERIOR_LABELS[inside.type] || "INDOORS" }
      : null;
  }

  getActivitySpots() {
    this._activityBuf.length = 0;
    for (const list of this.chunkActivities.values()) {
      for (let i = 0; i < list.length; i++) {
        this._activityBuf.push(list[i]);
      }
    }
    return this._activityBuf;
  }

  update(playerX, playerZ) {
    const cx = THREE.MathUtils.clamp(
      Math.floor(playerX / this.chunkSize),
      -this.maxChunkIdx,
      this.maxChunkIdx
    );
    const cz = THREE.MathUtils.clamp(
      Math.floor(playerZ / this.chunkSize),
      -this.maxChunkIdx,
      this.maxChunkIdx
    );
    const key = `${cx},${cz}`;
    const isInitialLoad = this.activeChunks.size === 0;

    if (key !== this.currentChunkKey) {
      this.currentChunkKey = key;
      const needed = (this.needed = new Set());
      this.loadQueue.length = 0;
      this.queuedKeys.clear();

      for (let dx = -this.renderDistance; dx <= this.renderDistance; dx++) {
        for (let dz = -this.renderDistance; dz <= this.renderDistance; dz++) {
          const nx = cx + dx;
          const nz = cz + dz;
          if (Math.abs(nx) > this.maxChunkIdx || Math.abs(nz) > this.maxChunkIdx) {
            continue;
          }
          const chunkKey = `${nx},${nz}`;
          needed.add(chunkKey);

          if (
            !this.activeChunks.has(chunkKey) &&
            this._job?.key !== chunkKey &&
            !this.queuedKeys.has(chunkKey)
          ) {
            this.queuedKeys.add(chunkKey);
            this.loadQueue.push({
              cx: nx,
              cz: nz,
              key: chunkKey,
              distSq: dx * dx + dz * dz,
            });
          }
        }
      }

      this.loadQueue.sort((a, b) => a.distSq - b.distSq);

      for (const meta of this.chunkMeta.values()) {
        if (meta.detailMesh) {
          meta.detailMesh.visible =
            Math.abs(meta.cx - cx) <= 1 && Math.abs(meta.cz - cz) <= 1;
        }
      }
    }

    if (isInitialLoad) {
      while (this.loadQueue.length > 0) {
        const q = this.loadQueue.shift();
        this.queuedKeys.delete(q.key);
        for (const _ of this._chunkJob(q, cx, cz)); // eslint-disable-line no-unused-vars
      }
      return;
    }

    // a few milliseconds per frame for the street ahead. Only what the player is about to stand in may take longer.
    const t0 = performance.now(), slice = this.calm ? 2 : this.sliceMs || 4;
    const near = [this._job, this.loadQueue[0]].some((q) => q && Math.abs(q.cx - cx) <= 1 && Math.abs(q.cz - cz) <= 1);
    let steps = 0;
    while (this._job || this.loadQueue.length) {
      if (!this._job) {
        const q = this.loadQueue.shift();
        this.queuedKeys.delete(q.key);
        if (this.activeChunks.has(q.key)) continue;
        this._job = q;
        q.run = this._chunkJob(q, cx, cz);
      }
      if (this._job.run.next().done) this._job = null;
      steps++;
      if (performance.now() - t0 > (!this.activeChunks.has(key) ? 1e9 : near ? slice * 2 : slice)) break;
    }
    if (!steps || this.activeChunks.size > this.needed.size + 12) this._unloadOne(); // never in the same frame as building
  }

  /** Takes one chunk that is out of range off the map (one per frame: freeing dozens of buffers at once was a hitch). */
  _unloadOne() {
    if (!this.needed || this.activeChunks.size <= this.needed.size) return;
    for (const [chunkKey, group] of this.activeChunks) {
      if (this.needed.has(chunkKey)) continue;
      this.scene.remove(group);
      group.traverse((child) => {
        if (child.userData.disposeGeo && child.geometry) child.geometry.dispose();
        if (child.isInstancedMesh) {
          child.dispose();
          const gIdx = this.nightGlowMeshes.indexOf(child);
          if (gIdx !== -1) this.nightGlowMeshes.splice(gIdx, 1);
        }
      });
      this.smash.removeKey(chunkKey);
      this.trees.remove(chunkKey); this.tins.remove(chunkKey); this.holds.remove(chunkKey); this.props.remove(chunkKey);
      this.parkingSpots.delete(chunkKey);
      this.activeChunks.delete(chunkKey);
      this.ground.remove(...chunkKey.split(',').map(Number));
      this.chunkColliders.delete(chunkKey);
      this.chunkLamps.delete(chunkKey);
      this.chunkMeta.delete(chunkKey);
      this.chunkInteriors.delete(chunkKey);
      this.chunkVendors.delete(chunkKey);
      this.chunkActivities.delete(chunkKey);
      this.chunkBuildings.delete(chunkKey);
      return;
    }
  }

  // A chunk never moves after it is built: bake its matrices once and take the whole subtree out of the
  // per-frame scene.updateMatrixWorld() walk (that walk over thousands of static meshes cost ~5 ms every frame).
  _freezeStatic(group) {
    if (!group) return;
    group.updateMatrixWorld(true);
    const sh = (group.userData.shells = mergeShells(group));
    if (sh) { group.add(sh.mesh); sh.mesh.updateMatrixWorld(true); }
    group.traverse((o) => {
      o.matrixAutoUpdate = false;
      if (o.isMesh) freezeBounds(o);
      if (o.material === this.archMat) o.receiveShadow = true;
      if (o.isMesh && o.castShadow) o.layers.enable(FAR_LAYER); // also drawn into the city-wide shadow map
    });
    if (sh) sh.mesh.layers.mask = 0; // off until the player is far enough
    group.matrixWorldAutoUpdate = false;
    groupBounds(group);
  }

  /** From outside a chunk its walk-in buildings are one mesh instead of two per building. */
  _swapShells(px, pz) {
    const half = this.chunkSize / 2, on = 1 | (1 << FAR_LAYER);
    for (const g of this.activeChunks.values()) {
      const s = g.userData.shells;
      if (!s) continue;
      const b = g.userData.bounds.center, d = Math.max(Math.abs(b.x - px), Math.abs(b.z - pz)) - half, far = d > (s.far ? 20 : 26);
      if (far === s.far) continue;
      s.far = far;
      s.mesh.layers.mask = far ? on : 0;
      for (const o of s.src) o.layers.mask = far ? 0 : on;
    }
  }

  // ground taken by a building raised after the chunk (the walk-in shops): nothing grows or stands inside it
  addClearing(r) {
    (this.clearings || (this.clearings = [])).push(r);
    this.trees.clear(r);
    this.tins.clear(r);
    this.props.clear(r);
    // Some walk-in stores are built after the street furniture has streamed in.
    const inside = p => p.originX > r.minX && p.originX < r.maxX && p.originZ > r.minZ && p.originZ < r.maxZ;
    for (const meta of this.chunkMeta.values()) {
      if (meta.counters?.length) meta.counters = meta.counters.filter(p => !inside(p));
    }
    for (const spots of this.chunkActivities.values()) {
      for (let i = spots.length - 1; i >= 0; i--) {
        if (!spots[i].street || !inside(spots[i])) continue;
        spots[i].removed = true;
        spots.splice(i, 1);
      }
    }
    for (const boxes of this.chunkColliders.values()) this.clearColliders(boxes);
    this._colVer++;
  }

  clearColliders(boxes) { // only the small stuff: trunks, poles, bins - never a wall
    for (const r of this.clearings || []) for (let i = boxes.length - 1; i >= 0; i--) {
      const b = boxes[i], x = (b.minX + b.maxX) / 2, z = (b.minZ + b.maxZ) / 2;
      if (x > r.minX && x < r.maxX && z > r.minZ && z < r.maxZ && b.maxX - b.minX < 2.6 && b.maxZ - b.minZ < 2.6) boxes.splice(i, 1);
    }
  }

  cleared(t) { return !!this.clearings?.some((r) => t.x > r.minX && t.x < r.maxX && t.z > r.minZ && t.z < r.maxZ); }

  /** Takes the trees and green leaf balls out of a part list and grows real plants in their place (Trees.js). */
  plant(key, parts, worldX, worldZ) {
    const out = [], furn = [], hedges = [], c = new THREE.Color(), { bush, leafCluster, box } = this.prims; let w = 0;
    for (const q of parts) {
      if (q.prop) { furn.push({ ...q.prop, x: worldX + q.pos[0], y: q.prop.y, z: worldZ + q.pos[2] }); continue; }
      if (q.tree) { out.push({ ...q.tree, x: worldX + q.pos[0], z: worldZ + q.pos[2] }); continue; }
      if (q.geo === box && q.scale && !(q.rot && (q.rot[0] || q.rot[2]))) { // a green block on the ground is a clipped hedge
        const [a, h, b] = q.scale, L = Math.max(a, b), D = Math.min(a, b), wx = worldX + q.pos[0], wz = worldZ + q.pos[2];
        c.setHex(q.color);
        if (h < 0.4 && c.g > c.r && c.g > c.b && hedges.some((e) => Math.hypot(e[0] - wx, e[1] - wz) < 0.4)) continue; // the flat lid of a hedge
        if (h >= 0.4 && h <= 1.7 && D >= 0.35 && D <= 1.8 && L >= 1.2 && c.g > c.r * 1.3 && c.g > c.b * 1.3 && c.g < 0.4 && Math.abs(q.pos[1] - h / 2 - getTerrainHeight(wx, wz)) < 0.35) {
          const ry = (q.rot?.[1] || 0) + (b > a ? -Math.PI / 2 : 0), n = Math.max(2, Math.round(L / 0.62)), ch = Math.cos(ry), sh = -Math.sin(ry);
          for (let i = 0; i < n; i++) { const t = ((i + 0.5) / n - 0.5) * (L - 0.3), j = Math.abs(Math.sin(wx * 3.1 + wz * 5.7 + i * 2.3)); out.push({ kind: "bush", x: wx + ch * t, y: q.pos[1] + h * 0.04, z: wz + sh * t, ry: j * 6.28, s: [D * 0.85 + 0.15, h * 0.86, D * 0.85 + 0.15], tint: [0.82 + j * 0.12, 0.86 + j * 0.1, 0.8] }); }
          hedges.push([wx, wz]);
          parts[w++] = { ...q, color: 0x1c2a14, scale: [a * 0.78, h * 0.84, b * 0.78] };
          continue;
        }
      }
      if (q.geo !== bush && q.geo !== leafCluster) { parts[w++] = q; continue; }
      c.setHex(q.color);
      if (!(c.g > c.r * 1.12 && c.g > c.b * 1.12)) { parts[w++] = q; continue; } // stones, snow and flowers stay
      const s = q.scale || [1, 1, 1], r = Math.max(s[0], s[2]), k = q.geo === bush ? "bush" : "clump", l = c.g * 0.72 + c.r * 0.2 + 0.05;
      const h = Math.abs(Math.sin((worldX + q.pos[0]) * 12.9 + (worldZ + q.pos[2]) * 78.2) * 4375.5) % 1, t = THREE.MathUtils.clamp(0.72 + l * 1.5, 0.78, 1.2);
      const tint = [t * (0.94 + c.r / (c.g + 0.01) * 0.15), t, t * 0.95], at = (dx, dy, dz, sc) => out.push({ kind: k, x: worldX + q.pos[0] + dx, y: q.pos[1] + dy, z: worldZ + q.pos[2] + dz, ry: (h * 50 + dx * 3) % 6.28, s: sc, tint });
      if (r <= 4) { at(0, 0, 0, s); continue; }
      const R = 1.25 * r, H = 1.25 * s[1]; // a huge crown is many clumps
      for (let i = 0; i < 15; i++) { const y = 1 - ((i + 0.5) / 15) * 1.5, d = Math.sqrt(1 - y * y) * 0.68, a = i * 2.4 + h * 6; at(Math.cos(a) * d * R, y * H * 0.6, Math.sin(a) * d * R, r * (0.32 + ((h * (i + 3) * 7.7) % 1) * 0.1)); }
    }
    parts.length = w;
    if (out.length) this.trees.add(key, this.clearings ? out.filter((t) => !this.cleared(t)) : out);
    if (furn.length) this.props.add(key, this.clearings ? furn.filter((t) => !this.cleared(t)) : furn);
  }

  // seamless procedural detail (grass blades, soil specks, pebbles) multiplied over the district colours
  static makeGroundDetailTexture() {
    const S = 512; // one tile is about 5 m: a centimetre a pixel
    const c = document.createElement("canvas");
    c.width = c.height = S;
    const g = c.getContext("2d");
    g.fillStyle = "#cfcfcf";
    g.fillRect(0, 0, S, S);
    let seed = 12345;
    const rnd = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    // draw again across the edges it touches, so the tile repeats without a seam
    const wrap = (x, y, r, draw) => {
      for (const ox of x < r ? [0, S] : x > S - r ? [0, -S] : [0]) for (const oy of y < r ? [0, S] : y > S - r ? [0, -S] : [0]) draw(x + ox, y + oy);
    };
    const disc = (x, y, r, col) => { g.fillStyle = col; wrap(x, y, r, (a, b) => { g.beginPath(); g.arc(a, b, r, 0, 6.3); g.fill(); }); };
    for (let i = 0; i < 80; i++) { const v = 150 + Math.floor(rnd() * 100); disc(rnd() * S, rnd() * S, 16 + rnd() * 52, `rgba(${v},${v},${v},0.10)`); }
    for (let i = 0; i < 16000; i++) { // soil and sand
      const v = 90 + Math.floor(rnd() * 165), x = rnd() * S, y = rnd() * S;
      g.fillStyle = `rgba(${v},${v},${v},0.26)`; g.fillRect(x, y, 1 + rnd() * 1.6, 1 + rnd() * 1.6);
    }
    g.lineCap = "round";
    for (let i = 0; i < 3800; i++) { // blades and clippings lying every way, so no direction shows when the tile repeats
      const x = rnd() * S, y = rnd() * S, a = rnd() * 6.283, l = 2 + rnd() * 5, v = rnd() < 0.5 ? 140 + rnd() * 40 : 215 + rnd() * 40;
      g.strokeStyle = `rgba(${v | 0},${v | 0},${v | 0},0.2)`; g.lineWidth = 0.8 + rnd() * 0.9;
      wrap(x, y, 11, (p, q) => { g.beginPath(); g.moveTo(p, q); g.lineTo(p + Math.cos(a) * l, q + Math.sin(a) * l); g.stroke(); });
    }
    for (let i = 0; i < 420; i++) { // small stones with a shaded side
      const x = rnd() * S, y = rnd() * S, r = 1 + rnd() * 2.2, v = 170 + Math.floor(rnd() * 80);
      disc(x + 1, y + 1, r, "rgba(60,60,60,0.22)"); disc(x, y, r, `rgba(${v},${v},${v},0.36)`);
    }
    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
    tex.repeat.set(14, 14);
    tex.colorSpace = THREE.SRGBColorSpace;
    tex.anisotropy = 8;
    return tex;
  }

  buildTerrainGeometry(worldX, worldZ, district) {
    const segs = 24;
    const geo = new THREE.PlaneGeometry(
      this.chunkSize,
      this.chunkSize,
      segs,
      segs
    );
    geo.rotateX(-Math.PI / 2);

    const pos = geo.attributes.position;
    const colors = new Float32Array(pos.count * 3);

    const districtPalette = {
      park: [0.27, 0.46, 0.15],
      civic: [0.30, 0.29, 0.27],
      mall: [0.27, 0.28, 0.30],
      cyberpunk: [0.16, 0.18, 0.26],
      hills: [0.31, 0.43, 0.16],
      mountains: [0.36, 0.40, 0.44],
      jungle: [0.12, 0.42, 0.18],
      forest: [0.17, 0.31, 0.12],
      industrial: [0.22, 0.23, 0.24],
      grove: [0.62, 0.58, 0.50],
      downtown: [0.24, 0.25, 0.27], // weathered concrete (vertex colours are linear: 0.6 read as near-white)
      coast: [0.86, 0.78, 0.56],
      ocean: [0.16, 0.44, 0.62],
      slums: [0.46, 0.42, 0.36],
      desert: [0.88, 0.74, 0.48],
      meerut: [0.40, 0.35, 0.29],
      frost: [0.92, 0.95, 0.99],
      monument: [0.36, 0.34, 0.30],
      airport: [0.33, 0.34, 0.35],
    }[district] || [0.25, 0.26, 0.28];
    const townHere = district === "town" ? getTown(worldX, worldZ, 2) : null;
    if (townHere) { districtPalette[0] = townHere.ground[0]; districtPalette[1] = townHere.ground[1]; districtPalette[2] = townHere.ground[2]; }

    for (let i = 0; i < pos.count; i++) {
      const lx = pos.getX(i);
      const lz = pos.getZ(i);
      const wx = worldX + lx;
      const wz = worldZ + lz;
      const h = getTerrainHeight(wx, wz);
      pos.setY(i, h);

      const isBeach = isBeachAt(wx, wz);
      let baseCol = isBeach ? [0.86, 0.78, 0.56] : districtPalette;

      let alpine = null;
      if (district === "mountains" || (h > 14 && snowZone(wx, wz) > 0.3)) {
        // Silverpeak: green foothills -> bare rock strata -> snow above a ragged snow line; steep faces stay rocky
        const e = 1.2;
        const sx = (getTerrainHeight(wx + e, wz) - h) / e, sz = (getTerrainHeight(wx, wz + e) - h) / e;
        const slope = Math.hypot(sx, sz);
        const nz = Math.sin(wx * 0.045 + Math.sin(wz * 0.031) * 2.2) * 5 + Math.sin(wz * 0.09 + wx * 0.07) * 2.5 + Math.sin(wx * 0.21 + wz * 0.17) * 0.8;
        const lineH = 30 + nz;
        const smooth = (a, b, x) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };
        let snow = smooth(lineH, lineH + 14, h);
        snow *= 1 - smooth(0.7, 1.35, slope) * 0.85;          // cliffs shed the snow
        snow = Math.min(1, snow + smooth(0.0, 0.5, snow) * 0.15);
        const strata = 0.82 + 0.18 * Math.sin(h * 0.85 + wx * 0.02) + 0.06 * Math.sin(h * 2.3);
        const warm = 0.5 + 0.5 * Math.sin(wx * 0.05 + wz * 0.035);
        const rock = [(0.30 + 0.10 * warm) * strata, (0.285 + 0.06 * warm) * strata, (0.27 + 0.02 * warm) * strata];
        const meadow = [0.20, 0.30, 0.13];
        const rockT = Math.max(smooth(10, 26, h + nz * 0.5), smooth(0.45, 0.9, slope));
        const base = [meadow[0] + (rock[0] - meadow[0]) * rockT, meadow[1] + (rock[1] - meadow[1]) * rockT, meadow[2] + (rock[2] - meadow[2]) * rockT];
        const sn = [0.93, 0.96, 1.0];
        const shadeSnow = 1 - 0.10 * smooth(0.3, 1.0, slope);  // faint blue shading in the folds
        alpine = [base[0] + (sn[0] * shadeSnow - base[0]) * snow, base[1] + (sn[1] * shadeSnow - base[1]) * snow, base[2] + (sn[2] - base[2]) * snow];
        baseCol = alpine;
      } else if (h > 32 && snowZone(wx, wz) > 0.3) {
        baseCol = [0.92, 0.96, 1.0];
      }

      const slopeShade = 0.90 + Math.min(0.18, Math.max(0, h) * 0.008);
      // large soft colour patches (lush / dry / bare earth) so open ground never looks flat
      const n1 = Math.sin(wx * 0.021 + Math.sin(wz * 0.017) * 2.0) * Math.cos(wz * 0.026 - wx * 0.011);
      const n2 = Math.sin(wx * 0.085 + wz * 0.07) * Math.sin(wz * 0.093 - wx * 0.052);
      const patch = 1 + n1 * 0.10 + n2 * 0.05;
      const green = baseCol[1] > baseCol[0] * 1.15 && baseCol[1] > baseCol[2] * 1.15;
      const dryT = green ? Math.max(0, n1) * 0.22 : 0;      // grass -> dry straw
      const bareT = alpine ? 0 : Math.max(0, n2 - 0.35) * 0.25;           // occasional bare soil
      const idx = i * 3;
      let r = baseCol[0] * patch, gg = baseCol[1] * patch, b = baseCol[2] * patch;
      r = r + (0.62 - r) * (dryT + bareT);
      gg = gg + (0.52 - gg) * (dryT + bareT * 1.2);
      b = b + (0.32 - b) * (dryT + bareT);
      colors[idx] = Math.min(1, r * slopeShade);
      colors[idx + 1] = Math.min(1, gg * slopeShade);
      colors[idx + 2] = Math.min(1, b * slopeShade);
    }

    geo.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    geo.computeVertexNormals();
    return geo;
  }

  /** Builds one chunk in one go (loading screen, tests). */
  loadChunk(cx, cz, key, playerCx, playerCz) {
    for (const _ of this._buildChunk(cx, cz, key, playerCx, playerCz)); // eslint-disable-line no-unused-vars
  }

  // Everything of a finished chunk that is still to do before it stands still for good.
  *_finishChunk(job) {
    const group = this.activeChunks.get(job.key);
    this.ground.add(job.cx, job.cz, group);
    yield;
    this._freezeStatic(group);
    const m = this.chunkMeta.get(job.key), [px, pz] = this.currentChunkKey.split(",").map(Number);
    if (m?.detailMesh) m.detailMesh.visible = Math.abs(m.cx - px) <= 1 && Math.abs(m.cz - pz) <= 1; // the player may have moved on meanwhile
  }

  *_chunkJob(job, pcx, pcz) {
    yield* this._buildChunk(job.cx, job.cz, job.key, pcx, pcz);
    yield* this._finishChunk(job);
  }

  // The world of a chunk is put together in small steps: every yield is a place where the frame may be drawn first.
  *_buildChunk(cx, cz, key, playerCx, playerCz) {
    const group = new THREE.Group();
    const worldX = (cx + 0.5) * this.chunkSize;
    const worldZ = (cz + 0.5) * this.chunkSize;
    const district = getDistrict(cx, cz);
    group.position.set(worldX, 0, worldZ);

    const terrainGeo = this.buildTerrainGeometry(worldX, worldZ, district);
    const ground = new THREE.Mesh(terrainGeo, this.groundMat);
    ground.receiveShadow = true;
    ground.userData.disposeGeo = true;
    ground.userData.isGround = true;
    group.add(ground);
    yield;

    const colliders = [];
    const buildingSlots = [];
    const archParts = [];
    const detailParts = [];
    const emissiveParts = [];
    const interiors = [];
    const posters = []; // pictures on hoardings and walls, one mesh for the chunk
    const activitySpots = [];
    const p = this.prims;

    // ==================== HELPER FUNCTIONS (DECLARED FIRST) ====================
    const isFootprintClearOfRoads = (wx, wz, w, d, pad = 1.6) => {
      const hw = w * 0.5 + pad;
      const hd = d * 0.5 + pad;
      return !(
        this.roadNetwork.isNearCurvedRoad(wx, wz, pad) ||
        this.roadNetwork.isNearCurvedRoad(wx - hw, wz - hd, 0.8) ||
        this.roadNetwork.isNearCurvedRoad(wx + hw, wz - hd, 0.8) ||
        this.roadNetwork.isNearCurvedRoad(wx - hw, wz + hd, 0.8) ||
        this.roadNetwork.isNearCurvedRoad(wx + hw, wz + hd, 0.8)
      );
    };

    const addOutdoorActivity = (type, lx, lz, yaw, anim = "social_talk", extra = null) => {
      const wx = worldX + lx;
      const wz = worldZ + lz;
      if (this.roadNetwork.isNearCurvedRoad(wx, wz, 2.2)) return false;
      activitySpots.push({
        ...(extra || {}),
        type,
        buildingType: "outdoor",
        x: wx,
        y: getTerrainHeight(wx, wz),
        z: wz,
        yaw,
        anim,
        occupiedBy: null,
      });
      return true;
    };

    const spawnEnterable = ({ type, lx, lz, baseY, w, h, d, doorSide = "S", tower = null }) => {
      if (!isFootprintClearOfRoads(worldX + lx, worldZ + lz, w, d, 1.8)) {
        return false;
      }
      const built = tower
        ? InteriorBuilder.buildEnterableTower({ worldX, worldZ, lx, lz, baseY, w, d, floors: tower.floors, seed: tower.seed, doorSide })
        : InteriorBuilder.buildEnterableBuilding({
        type,
        worldX,
        worldZ,
        lx,
        lz,
        baseY,
        w,
        h,
        d,
        doorSide,
      });
      if (built.walls) {
        // floors / stairs / partitions live in the road network grids (permanent): register each tower once
        this._towerKeys = this._towerKeys || new Set();
        const tk = `${Math.round(worldX + lx)},${Math.round(worldZ + lz)}`;
        if (!this._towerKeys.has(tk)) {
          this._towerKeys.add(tk);
          for (const wl of built.walls) this.roadNetwork.addWallCollider(wl.cx, wl.cz, 0, wl.halfW, wl.halfL, wl.minY, wl.maxY);
          for (const dk of built.decks) this.roadNetwork.addDeckSegment(dk.cx, dk.cz, 0, dk.halfW, dk.halfW, dk.halfL, dk.y0, dk.y1);
        }
      }
      group.add(built.group);
      for (let i = 0; i < built.colliders.length; i++) {
        colliders.push(built.colliders[i]);
      }
      for (let i = 0; i < built.activitySpots.length; i++) {
        activitySpots.push(built.activitySpots[i]);
      }
      interiors.push(built.meta);
      return true;
    };

    const portalSides = new Map();
    // a base course round a building: solid under a closed one, only the rim (open at the door) round a walk-in ground floor
    const baseCourse = (geo, color, lx, y, lz, w, h, d, side) => {
      if (!side) return [{ geo, color, pos: [lx, y, lz], scale: [w, h, d] }];
      const T = 0.3, gap = 3.2, L = [];
      for (const s of ["N", "S", "E", "W"]) {
        const ns = s === "N" || s === "S", sg = s === "S" || s === "E" ? 1 : -1, span = ns ? w : d - 2 * T, off = sg * ((ns ? d : w) - T) / 2;
        const put = (u, len) => L.push({ geo, color, pos: ns ? [lx + u, y, lz + off] : [lx + off, y, lz + u], scale: ns ? [len, h, T] : [T, h, len] });
        if (s !== side) put(0, span); else { const q = (span - gap) / 2; if (q > 0.05) { put(-(gap + q) / 2, q); put((gap + q) / 2, q); } }
      }
      return L;
    };
    const portalParts = new Map(); // what a painted-on entrance added, so a real doorway can take its door leaf out again
    const addBuildingPortal = (o) => {
      const L = [archParts, detailParts, emissiveParts], n = L.map((q) => q.length);
      paintPortal(o);
      portalParts.set(`${Math.round(o.lx * 4)},${Math.round(o.lz * 4)}`, L.map((q, i) => [q, q.slice(n[i])]));
    };
    const openPortal = (b, side) => {
      const P = portalParts.get(`${Math.round(b.lx * 4)},${Math.round(b.lz * 4)}`); if (!P) return;
      const ns = side === "N" || side === "S", sg = side === "S" || side === "E" ? 1 : -1, half = (ns ? b.d : b.w) / 2;
      for (const [list, parts] of P) for (const q of parts) {
        const slab = q.scale[0] > b.w && q.scale[2] > b.d, u = ns ? q.pos[0] - b.lx : q.pos[2] - b.lz, out = sg * (ns ? q.pos[2] - b.lz : q.pos[0] - b.lx) - half;
        const y0 = q.pos[1] - q.scale[1] / 2 - b.baseY, leaf = Math.abs(u) < 1.4 && Math.abs(out) < 0.75 && y0 < 2.7 && q.scale[1] > 0.4;
        if (!slab && !leaf) continue;
        const i = list.indexOf(q); if (i < 0) continue;
        list.splice(i, 1, ...(slab ? baseCourse(q.geo, q.color, q.pos[0], q.pos[1], q.pos[2], q.scale[0], q.scale[1], q.scale[2], side) : []));
      }
    };
    const paintPortal = ({
      lx,
      lz,
      baseY,
      w,
      h,
      d,
      side = "S",
      style = "commercial",
      accentColor = 0x1d4ed8,
      signColor = 0x38bdf8,
    }) => {
      portalSides.set(`${Math.round(lx * 4)},${Math.round(lz * 4)}`, side);
      const isZ = side === "N" || side === "S";
      const dir = side === "S" || side === "E" ? 1 : -1;
      const faceW = isZ ? w : d;
      const halfDepth = (isZ ? d : w) * 0.5;

      const pushFace = (
        list,
        geo,
        color,
        u,
        v,
        out,
        su,
        sv,
        sout,
        tilt = 0
      ) => {
        if (isZ) {
          list.push({
            geo,
            color,
            pos: [lx + u, baseY + v, lz + dir * (halfDepth + out)],
            rot: [dir * tilt, 0, 0],
            scale: [su, sv, sout],
          });
        } else {
          list.push({
            geo,
            color,
            pos: [lx + dir * (halfDepth + out), baseY + v, lz + u],
            rot: [0, 0, -dir * tilt],
            scale: [sout, sv, su],
          });
        }
      };

      const darkFrame = 0x141923;
      const glassDoor = 0x1c2730;
      const chrome = 0xe2e8f0;

      archParts.push({
        geo: p.box,
        color: style === "villa" ? 0xcbd5e1 : 0x242c38,
        pos: [lx, baseY + 0.34, lz],
        scale: [w + 0.28, 0.68, d + 0.28],
      });

      if (style === "civic") {
        const gw = 5.4;
        const gh = 4.6;
        pushFace(archParts, p.box, 0xcbd5e1, 0, 0.18, 0.75, gw + 2.0, 0.36, 1.5);
        pushFace(archParts, p.box, 0xe7e5e0, -gw * 0.5 - 0.35, gh * 0.5, 0.28, 0.70, gh, 0.56);
        pushFace(archParts, p.box, 0xe7e5e0,  gw * 0.5 + 0.35, gh * 0.5, 0.28, 0.70, gh, 0.56);
        pushFace(archParts, p.box, 0xd6d3cd, 0, gh + 0.35, 0.34, gw + 1.8, 0.70, 0.68);
        pushFace(archParts, p.box, 0x451a03, 0, gh * 0.5, 0.10, gw, gh, 0.22);
        pushFace(detailParts, p.box, 0x290f02, 0, gh * 0.5, 0.22, 0.14, gh, 0.08);
        pushFace(detailParts, p.box, 0xfacc15, -0.34, 1.8, 0.26, 0.10, 0.72, 0.10);
        pushFace(detailParts, p.box, 0xfacc15,  0.34, 1.8, 0.26, 0.10, 0.72, 0.10);
        [-gw * 0.5 - 0.35, gw * 0.5 + 0.35].forEach((sx) => {
          pushFace(emissiveParts, p.box, 0xffe4a3, sx, 2.8, 0.60, 0.28, 0.52, 0.22);
        });
        return;
      }

      if (style === "warehouse") {
        const gw = Math.min(5.2, faceW * 0.44);
        const gh = 3.8;
        pushFace(archParts, p.box, 0x475569, -1.2, 0.14, 0.55, gw + 0.8, 0.28, 1.1);
        pushFace(archParts, p.box, 0x1e293b, -1.2 - gw * 0.5 - 0.16, gh * 0.5, 0.18, 0.32, gh, 0.36);
        pushFace(archParts, p.box, 0x1e293b, -1.2 + gw * 0.5 + 0.16, gh * 0.5, 0.18, 0.32, gh, 0.36);
        pushFace(archParts, p.box, 0x1e293b, -1.2, gh + 0.16, 0.22, gw + 0.64, 0.32, 0.44);
        pushFace(archParts, p.box, 0x64748b, -1.2, gh * 0.5, 0.08, gw, gh, 0.16);
        for (let r = 0.7; r < gh; r += 0.65) {
          pushFace(detailParts, p.box, 0x334155, -1.2, r, 0.18, gw - 0.15, 0.10, 0.06);
        }
        [-1.2 - gw * 0.5 - 0.32, -1.2 + gw * 0.5 + 0.32].forEach((bx) => {
          pushFace(detailParts, p.cyl, 0xeab308, bx, 0.55, 0.55, 0.24, 1.1, 0.24);
        });
        pushFace(emissiveParts, p.box, 0xfbbf24, -1.2, gh + 0.42, 0.26, 1.2, 0.22, 0.18);
        return;
      }

      if (style === "villa") {
        const doorU = -faceW * 0.22;
        const garU = faceW * 0.20;
        pushFace(detailParts, p.box, 0x94a3b8, doorU, 0.15, 0.65, 2.5, 0.30, 1.3);
        pushFace(detailParts, p.box, 0x451a03, doorU, 1.35, 0.08, 1.45, 2.45, 0.18);
        pushFace(detailParts, p.box, 0xf8fafc, doorU - 0.80, 1.35, 0.12, 0.18, 2.55, 0.22);
        pushFace(detailParts, p.box, 0xf8fafc, doorU + 0.80, 1.35, 0.12, 0.18, 2.55, 0.22);
        pushFace(detailParts, p.box, 0x78350f, doorU, 2.75, 0.68, 2.6, 0.20, 1.35, 0.16);
        pushFace(emissiveParts, p.box, 0xffe4a3, doorU - 1.05, 2.1, 0.18, 0.22, 0.34, 0.18);
        if (faceW > 7.8) {
          const garW = Math.min(3.6, faceW * 0.38);
          pushFace(detailParts, p.box, 0x334155, garU, 1.35, 0.08, garW + 0.25, 2.65, 0.18);
          pushFace(detailParts, p.box, 0xe2e8f0, garU, 1.32, 0.14, garW, 2.45, 0.10);
          pushFace(emissiveParts, p.box, 0xffe4a3, garU, 2.82, 0.20, 0.55, 0.16, 0.16);
        }
        return;
      }

      const isApt = style === "apartment";
      const gateW = Math.min(4.2, Math.max(2.6, faceW * 0.34));
      const gateH = isApt ? 3.0 : 3.6;

      pushFace(archParts, p.box, 0x475569, 0, 0.14, 0.48, gateW + 1.0, 0.28, 0.96);
      pushFace(archParts, p.box, darkFrame, -gateW * 0.5 - 0.18, gateH * 0.5, 0.18, 0.36, gateH, 0.40);
      pushFace(archParts, p.box, darkFrame,  gateW * 0.5 + 0.18, gateH * 0.5, 0.18, 0.36, gateH, 0.40);
      pushFace(archParts, p.box, darkFrame, 0, gateH + 0.16, 0.20, gateW + 0.72, 0.32, 0.42);
      pushFace(archParts, p.box, isApt ? 0x2a1d17 : glassDoor, 0, gateH * 0.48, 0.08, gateW, gateH - 0.12, 0.16);
      pushFace(detailParts, p.box, darkFrame, 0, gateH * 0.48, 0.17, 0.10, gateH - 0.12, 0.08);
      pushFace(detailParts, p.box, chrome, -0.22, 1.38, 0.23, 0.06, 0.54, 0.06);
      pushFace(detailParts, p.box, chrome,  0.22, 1.38, 0.23, 0.06, 0.54, 0.06);
      pushFace(emissiveParts, p.box, 0xffe8b0, 0, gateH - 0.24, 0.19, gateW - 0.22, 0.36, 0.06);
      pushFace(detailParts, p.box, isApt ? accentColor : 0x1e293b, 0, gateH + 0.24, 0.78, gateW + 1.4, 0.24, 1.55, isApt ? 0.22 : 0);
      pushFace(emissiveParts, p.box, 0xfff3c4, 0, gateH + 0.10, 0.72, gateW + 0.4, 0.08, 0.85);

      if (!isApt || faceW > 10) {
        pushFace(detailParts, p.box, darkFrame, 0, gateH + 0.92, 0.18, gateW + 0.9, 0.64, 0.22);
        pushFace(emissiveParts, p.box, signColor, 0, gateH + 0.92, 0.31, gateW + 0.45, 0.38, 0.05);
      }

      if (faceW > 9.4) {
        const winOff = gateW * 0.5 + 1.85;
        [-winOff, winOff].forEach((wu) => {
          if (Math.abs(wu) + 1.25 > faceW * 0.48) return;
          pushFace(detailParts, p.box, darkFrame, wu, 1.85, 0.10, 2.2, 2.3, 0.18);
          pushFace(emissiveParts, p.box, 0xffdfae, wu, 1.85, 0.19, 1.9, 1.95, 0.04);
          if (isApt) {
            pushFace(detailParts, p.box, accentColor, wu, 3.15, 0.48, 2.35, 0.16, 0.90, 0.28);
          }
        });
      }

      if (isApt && h >= 10) {
        const floors = Math.min(3, Math.floor((h - 5) / 4.2));
        for (let fl = 1; fl <= floors; fl++) {
          const by = 4.5 + fl * 3.8;
          if (by > h - 2.0) break;
          const balW = Math.min(3.8, faceW * 0.36);
          pushFace(detailParts, p.box, 0x475569, 0, by, 0.42, balW, 0.18, 0.85);
          pushFace(detailParts, p.box, darkFrame, 0, by + 0.45, 0.80, balW, 0.72, 0.08);
          pushFace(detailParts, p.box, darkFrame, -balW * 0.5, by + 0.45, 0.42, 0.08, 0.72, 0.80);
          pushFace(detailParts, p.box, darkFrame,  balW * 0.5, by + 0.45, 0.42, 0.08, 0.72, 0.80);
        }
      }

      if (!isApt && h >= 26) {
        archParts.push({
          geo: p.box,
          color: 0x334155,
          pos: [lx, baseY + h * 0.55, lz],
          scale: [w + 0.42, 0.55, d + 0.42],
        });
      }
    };

    // seeded per-tree variation so a street never shows the same tree twice
    const treeRand = (lx, lz) => {
      let sd = Math.abs(Math.sin((worldX + lx) * 91.7 + (worldZ + lz) * 47.3) * 9631.123);
      return () => ((sd = (sd * 16807 + 7) % 2147483647) / 2147483647);
    };
    const shadeHex = (hex, m) => {
      const c = new THREE.Color(hex);
      return c.setRGB(Math.min(1, c.r * m), Math.min(1, c.g * m), Math.min(1, c.b * m)).getHex();
    };

    const addTree = (lx, lz, isPine) => {
      if (this.roadNetwork.isNearCurvedRoad(worldX + lx, worldZ + lz, 4.5)) return;
      const y = getTerrainHeight(worldX + lx, worldZ + lz);
      const rr = treeRand(lx, lz);
      const sc = 0.82 + rr() * 0.5;          // overall size
      const tone = 0.88 + rr() * 0.26;       // leaf brightness
      const bark = shadeHex(0x5c3d2e, 0.8 + rr() * 0.4);
      const snowy = Math.max(snowZone(worldX + lx, worldZ + lz), y > 30 ? 0.8 : 0); // snow settles on the crown
      const kind = isPine ? (rr() < 0.55 ? "pine" : "pine2") : (rr(), ["neem", "peepal", "neem2", "gulmohar", "neem"][Math.floor(rr() * 4.99)]);
      const warm = 0.94 + rr() * 0.14;
      // the trunk stays in the part list: it gives the tree its collider and takes it off the road, plant() swaps it for the model
      archParts.push({
        geo: p.trunk, color: bark, pos: [lx, y + 1.3 * sc, lz], scale: [sc, sc, sc],
        tree: { kind, y, s: sc, ry: rr() * 6.28, tint: [tone * warm, tone, tone * (2 - warm)], snow: snowy > 0.3 ? snowy : 0 },
      });
      if (rr() < 0.4) archParts.push({ geo: p.bush, tree: { kind: "bush", y: y + 0.3, s: 0.8 * sc, ry: rr() * 6.28, tint: [tone, tone, tone], snow: snowy > 0.3 ? snowy : 0 }, color: 0x2d6a4f, pos: [lx + 0.9 * sc, y + 0.3, lz - 0.7 * sc], scale: [0.8, 0.55, 0.8] });
    };

    const addPalmTree = (lx, lz) => {
      if (this.roadNetwork.isNearCurvedRoad(worldX + lx, worldZ + lz, 3.8)) return;
      const y = getTerrainHeight(worldX + lx, worldZ + lz);
      if (y < WORLD_BOUNDS.waterLevel + 0.5) return;
      const rr = treeRand(lx, lz);
      const sc = 0.85 + rr() * 0.4;
      const tone = 0.9 + rr() * 0.22;
      archParts.push({ geo: p.cyl, color: 0x7c5836, pos: [lx, y + 1.4 * sc, lz], scale: [0.42 * sc, 2.8 * sc, 0.42 * sc], tree: { kind: rr() < 0.5 ? "palm" : "palm2", y, s: sc, ry: rr() * 6.28, tint: [tone, tone, tone] } });
    };

    const addBoulder = (lx, lz, scale = 1.6, snowTop = false) => {
      if (this.roadNetwork.isNearCurvedRoad(worldX + lx, worldZ + lz, 3.5)) return;
      const y = getTerrainHeight(worldX + lx, worldZ + lz);
      const yaw = Math.abs(lx * 13.7 + lz * 7.3) % 6.28, py = y + scale * 0.45;
      archParts.push({ geo: p.rock, color: snowTop ? 0x75726d : 0x5e5c58, pos: [lx, py, lz], rot: [0, yaw, 0], scale: [scale * 1.2, scale * 0.85, scale] });
      // snow lies on top of a rock, it does not paint it white all over
      if (snowTop) archParts.push({ geo: p.rock, color: 0xdfe7f0, pos: [lx, py + scale * 0.62, lz], rot: [0, yaw + 0.4, 0], scale: [scale * 0.98, scale * 0.4, scale * 0.82] });
    };

    const addJungleCanopy = (lx, lz, seedVal) => {
      if (this.roadNetwork.isNearCurvedRoad(worldX + lx, worldZ + lz, 4.0)) return;
      const y = getTerrainHeight(worldX + lx, worldZ + lz);
      const sc = 0.85 + seedVal * 0.6, t = 0.85 + ((seedVal * 7.3) % 1) * 0.3;
      archParts.push(
        { geo: p.cyl, color: 0x4a321f, pos: [lx, y + 3 * sc, lz], scale: [0.62 * sc, 6 * sc, 0.62 * sc], tree: { kind: "jungle", y, s: sc, ry: seedVal * 50, tint: [t, t, t] } },
        { geo: p.bush, color: 0x2c7a3c, pos: [lx - 1.5, y + 0.6, lz + 1.2], scale: [1.6, 1.1, 1.6] }
      );
      if (seedVal > 0.72) {
        emissiveParts.push({
          geo: p.box,
          color: seedVal > 0.86 ? 0x38bdf8 : 0x4ade80,
          pos: [lx + 1.4, y + 1.1, lz + 1.0],
          scale: [0.45, 0.75, 0.45],
        });
      }
    };

    // modelled street furniture (Props.js): the box it stands for only carries the collider, plant() swaps it for the model
    const tins = [];
    const parkingBounds = [];
    const park = (lx, lz, yaw, type, tint, base) => {
        const wx = worldX + lx, wz = worldZ + lz, id = Math.round(wx * 2) + "_" + Math.round(wz * 2);
        if (this.stolenSpots.has(id)) return true;
        const y = base ?? getTerrainHeight(wx, wz), h = Math.abs(Math.round(wx * 7.3 + wz * 13.1)) | 0;
        const [w,d] = type === "scooter" ? [.32,.84] : type === "auto" ? [.65,1.32] : [1,2.28];
        const c = Math.abs(Math.cos(yaw)), r = Math.abs(Math.sin(yaw));
        const long = [w*c+d*r, w*r+d*c];
        const collider = { minX: wx - long[0], maxX: wx + long[0], minZ: wz - long[1], maxZ: wz + long[1], maxY: y + 1.6 };

        parkingBounds.push(collider);
        let l = this.parkingSpots.get(key);
        if (!l) this.parkingSpots.set(key, (l = []));
        l.push({ id, key, chunk: key, x: wx, y, z: wz, yaw, h, collider, type, tint });
        return true;
      };
    const prop = (kind, lx, y, lz, { ry = 0, rx = 0, rz = 0, tint, s = 1, fit, soft = false, tin = "awning" } = {}) => { // fit: [w, h, d] it is stretched to
      if (kind === "auto" || kind === "scooter") return park(lx,lz,ry,kind,tint,y);
      const [w, h, d] = PROPS[kind].size;
      if (fit) {
        const q = { kind, y, ry, rx, rz, tint, s: fit.map((v, i) => (v ? v / PROPS[kind].size[i] : 1)) };
        if (kind === "tinroof") tins.push((q.tin = { ...q, type: tin, x: worldX + lx, z: worldZ + lz, w: 4 * q.s[0], d: 4 * q.s[2] }));
        detailParts.push({ geo: null, color: 0, pos: [lx, y, lz], prop: q });
        return;
      }
      detailParts.push({ geo: soft ? null : p.box, color: 0, pos: [lx, y + (h * s) / 2, lz], rot: [0, ry, 0], scale: [w * s, h * s, d * s], prop: { kind, y, ry, tint, s: [s, s, s] } });
    };
    const addBench = (lx, lz, rotY) => {
      if (this.roadNetwork.isNearCurvedRoad(worldX + lx, worldZ + lz, 2.4)) return;
      prop("bench", lx, getTerrainHeight(worldX + lx, worldZ + lz), lz, { ry: rotY });
    };

    const addPlanter = (lx, lz) => {
      if (this.roadNetwork.isNearCurvedRoad(worldX + lx, worldZ + lz, 2.2)) return;
      const y = getTerrainHeight(worldX + lx, worldZ + lz);
      prop("planter", lx, y, lz, { tint: 0x9a958a });
      detailParts.push(
        { geo: p.bush, color: 0x2d6a4f, pos: [lx, y + 0.95, lz], scale: [1.0, 0.78, 1.0] }
      );
    };

    const addUmbrellaTable = (lx, lz, color) => {
      if (this.roadNetwork.isNearCurvedRoad(worldX + lx, worldZ + lz, 2.8)) return;
      const y = getTerrainHeight(worldX + lx, worldZ + lz);
      prop("cafe", lx, y, lz, { tint: color });
      addOutdoorActivity("cafe_sit", lx - 1.15, lz, -Math.PI / 2, "social_talk");
      addOutdoorActivity("cafe_sit", lx + 1.15, lz,  Math.PI / 2, "social_talk");
    };

    const addDumpster = (lx, lz, rotY) => {
      if (this.roadNetwork.isNearCurvedRoad(worldX + lx, worldZ + lz, 2.4)) return;
      const y = getTerrainHeight(worldX + lx, worldZ + lz);
      this.smash.add(key, { x: worldX + lx, y, z: worldZ + lz, sx: 1.9, sy: 1.3, sz: 1.1, ry: rotY, color: 0x1f5a3a, hp: 4, kind: "dumpster" });
    };

    // Sidewalk street furniture hugging each block's edge (solid, small colliders)
    const addStreetFurniture = (lx, lz, r1, r2, r3, glow) => {
      const sides = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      const edge = 7.1;
      const used = new Set();
      for (let n = 0; n < 3; n++) {
        const rr = n === 0 ? r1 : n === 1 ? r3 : r2;
        const si = Math.floor(rr * 4) % 4;
        const sKey = `${si}`;
        if (used.has(sKey) && n > 0) continue;
        used.add(sKey);
        const [sx, sz] = sides[si];
        const kind = Math.floor(((rr * 977 + n * 0.37) % 1) * 8);
        const along = ((rr * 53.7) % 1 - 0.5) * 7.0;
        const px = lx + sx * edge + -sz * along;
        const pz = lz + sz * edge + sx * along;
        if (this.roadNetwork.isNearCurvedRoad(worldX + px, worldZ + pz, 1.6)) continue;
        const y = getTerrainHeight(worldX + px, worldZ + pz);
        const wxp = worldX + px;
        const wzp = worldZ + pz;
        const yaw = Math.atan2(-sx, -sz); // its front (-z) looks at the street
        const solid = (hx, hz) =>
          colliders.push({ minX: wxp - hx, maxX: wxp + hx, minZ: wzp - hz, maxZ: wzp + hz, maxY: y + 4 });

        switch (kind) {
          case 0: prop("hydrant", px, y, pz, { ry: yaw, tint: 0xb3261e }); break;
          case 1: // trash can
            this.smash.add(key, { x: wxp, y, z: wzp, sx: 0.6, sy: 0.98, sz: 0.6, color: 0x2f5d43, hp: 2, kind: "bin", ry: yaw });
            break;
          case 2: prop("postbox", px, y, pz, { ry: yaw, tint: 0xa81d18 }); break;
          case 3: // bollard row
            for (let b = -1; b <= 1; b++) prop("bollard", px + -sz * b * 1.25, y, pz + sx * b * 1.25);
            break;
          case 4: // street-name sign pole
            prop("sign", px, y, pz, { ry: yaw, tint: 0x14613a, soft: true }); solid(0.2, 0.2);
            break;
          case 5: prop("kiosk", px, y, pz, { ry: yaw, tint: rr > 0.5 ? 0x2b6f7c : 0x8c3b24 }); break;
          case 6: // parking meters
            for (let m = 0; m < 2; m++) prop("meter", px + -sz * (m - 0.5) * 1.6, y, pz + sx * (m - 0.5) * 1.6, { ry: yaw });
            break;
          default: // road cones (soft, drive-through)
            for (let c = 0; c < 3; c++) this.smash.add(key, { x: wxp + c * 0.7 * -sz, y, z: wzp + c * 0.7 * sx, sx: 0.42, sy: 0.72, sz: 0.42, ry: c, color: 0xe4571b, hp: 1, kind: "cone" });
        }

        if (glow && n === 0) {
          // Cyberpunk neon holo-sign pole
          const nc = [0x00f5ff, 0xff007f, 0xbc13fe, 0x39ff14][Math.floor(r2 * 4) % 4];
          detailParts.push({ geo: p.cyl, color: 0x1f2937, pos: [px + sx * 1.1, y + 2.0, pz + sz * 1.1], scale: [0.14, 4.0, 0.14] });
          emissiveParts.push({ geo: p.box, color: nc, pos: [px + sx * 1.1, y + 4.2, pz + sz * 1.1], scale: [sz !== 0 ? 1.7 : 0.1, 0.8, sz !== 0 ? 0.1 : 1.7] });
          colliders.push({ minX: worldX + px + sx * 1.1 - 0.15, maxX: worldX + px + sx * 1.1 + 0.15, minZ: worldZ + pz + sz * 1.1 - 0.15, maxZ: worldZ + pz + sz * 1.1 + 0.15, maxY: y + 6 });
        }
      }
    };
    const furnitureDistricts = new Set(["downtown", "cyberpunk", "mall", "civic", "industrial", "grove", "desert", "frost", "alptown"]);

    // ==================== OCEAN & COAST EARLY RETURNS ====================
    if (district === "ocean") {
      this.scene.add(group);
      this.activeChunks.set(key, group);
      this.chunkColliders.set(key, colliders);
      this.chunkLamps.set(key, []);
      this.chunkMeta.set(key, { cx, cz, detailMesh: null });
      this.chunkInteriors.set(key, interiors);
      this.chunkActivities.set(key, activitySpots);
      return;
    }

    // Bayview International: runway, taxiways, terminal, tower, hangars, aircraft
    if (district === "airport") {
      airportChunk({
        p, arch: archParts, detail: detailParts, glow: emissiveParts, colliders, worldX, worldZ,
        palm: addPalmTree, prop,
      });
      this.plant(key, archParts, worldX, worldZ);
      this.plant(key, detailParts, worldX, worldZ);
      if (archParts.length > 0) {
        const archMesh = new THREE.Mesh(mergeColoredParts(archParts, 'plain'), this.archMat);
        archMesh.userData.disposeGeo = true;
        group.add(archMesh);
      }
      if (emissiveParts.length > 0) {
        const neonMesh = new THREE.Mesh(mergeColoredParts(emissiveParts), this.lampMat);
        neonMesh.userData.disposeGeo = true;
        group.add(neonMesh);
      }
      this.scene.add(group);
      this.activeChunks.set(key, group);
      this.chunkColliders.set(key, colliders);
      this.chunkLamps.set(key, []);
      this.chunkMeta.set(key, { cx, cz, detailMesh: null });
      this.chunkInteriors.set(key, interiors);
      this.chunkActivities.set(key, activitySpots);
      return;
    }

    if (district === "coast") {
      const dressing = yield* dressStreet(this, { worldX, worldZ, colliders, parkingBounds, arch: archParts, prop, p }, district, terrainGeo, [], activitySpots);
      autoSolidify([archParts, detailParts], colliders, worldX, worldZ, p, getTerrainHeight);
      this.plant(key, archParts, worldX, worldZ);
      this.plant(key, detailParts, worldX, worldZ);
      if (archParts.length > 0) {
        const archMesh = new THREE.Mesh(mergeColoredParts(archParts, 'wall'), this.archMat);
        archMesh.userData.disposeGeo = true;
        group.add(archMesh);
      }
      this.scene.add(group);
      this.activeChunks.set(key, group);
      this.chunkColliders.set(key, colliders);
      this.chunkLamps.set(key, []);
      this.chunkMeta.set(key, { cx, cz, detailMesh: null, dressing });
      this.chunkInteriors.set(key, interiors);
      this.chunkActivities.set(key, activitySpots);
      return;
    }

    // ==================== MYSTERIOUS MONUMENTS & ICONIC LANDMARKS ====================
    let hasCenterLandmark =
      district === "mall" ||
      district === "civic" ||
      district === "park" ||
      district === "monument";

    if (district === "monument") {
      const cy = getTerrainHeight(worldX, worldZ);
      archParts.push(
        { geo: p.box, color: 0xe2e8f0, pos: [-6.5, cy + 7.0, 0], scale: [3.2, 14.0, 4.2] },
        { geo: p.box, color: 0xe2e8f0, pos: [ 6.5, cy + 7.0, 0], scale: [3.2, 14.0, 4.2] },
        { geo: p.box, color: 0xcbd5e1, pos: [0, cy + 13.5, 0], scale: [17.0, 3.6, 4.8] },
        { geo: p.roofPyramid, color: 0xfacc15, pos: [0, cy + 16.5, 0], scale: [4.2, 2.8, 4.2] },
        { geo: p.waterDisc, color: 0x0ea5e9, pos: [0, cy + 0.25, 14], scale: [1.6, 0.6, 1.6] }
      );
      emissiveParts.push(
        { geo: p.box, color: 0xfacc15, pos: [0, cy + 13.5, 2.5], scale: [11.0, 0.65, 0.18] },
        { geo: p.box, color: 0x38bdf8, pos: [0, cy + 4.5, 14], scale: [1.2, 8.5, 1.2] }
      );
      // Solid pillar colliders (center arch stays open & drivable!)
      colliders.push(
        { minX: worldX - 8.1, maxX: worldX - 4.9, minZ: worldZ - 2.1, maxZ: worldZ + 2.1, maxY: 20 },
        { minX: worldX + 4.9, maxX: worldX + 8.1, minZ: worldZ - 2.1, maxZ: worldZ + 2.1, maxY: 20 }
      );
      addOutdoorActivity("crowd_gather", -3.0, 10.0, -Math.PI * 0.3, "social_talk");
      addOutdoorActivity("crowd_gather",  3.0, 10.0,  Math.PI * 0.3, "social_talk");
    }

    if (district === "jungle" && cx === TEMPLE_CHUNK.cx && cz === TEMPLE_CHUNK.cz) {
      hasCenterLandmark = true;
      const cy = getTerrainHeight(worldX, worldZ);
      [26, 20, 14, 8].forEach((sz, tier) => {
        archParts.push({
          geo: p.box,
          color: tier % 2 === 0 ? 0x57534e : 0x44403c,
          pos: [0, cy + tier * 3.4 + 1.7, 0],
          scale: [sz, 3.4, sz],
        });
      });
      emissiveParts.push(
        { geo: p.box, color: 0x10b981, pos: [0, cy + 14.6, 0], scale: [3.2, 2.2, 3.2] },
        { geo: p.cyl, color: 0x34d399, pos: [0, cy + 42.0, 0], scale: [0.85, 56, 0.85] }
      );
      colliders.push({ minX: worldX - 13, maxX: worldX + 13, minZ: worldZ - 13, maxZ: worldZ + 13, maxY: 45 });
    }

    landmarkChunk({ p, arch: archParts, glow: emissiveParts, colliders, worldX, worldZ }, this.roadNetwork);

    // (the old radar-dome block that sat across Silverpeak Pass has been removed)

    if (district === "cyberpunk" && cx === -8 && cz === 0) {
      hasCenterLandmark = true;
      const cy = getTerrainHeight(worldX, worldZ);
      archParts.push({ geo: p.box, color: 0x09090b, pos: [0, cy + 26, 0], scale: [7.5, 36, 7.5] });
      emissiveParts.push(
        { geo: p.box, color: 0xbc13fe, pos: [0, cy + 26, 0], scale: [12.5, 0.6, 0.6] },
        { geo: p.box, color: 0x00f5ff, pos: [0, cy + 26, 0], scale: [0.6, 0.6, 12.5] },
        { geo: p.box, color: 0xff007f, pos: [0, cy + 16, 0], scale: [10.0, 0.4, 10.0] }
      );
    }

    if (district === "mall") {
      const cy = getTerrainHeight(worldX, worldZ);
      spawnEnterable({ type: "mall", lx: 0, lz: -2, baseY: cy, w: 28, h: 7.5, d: 18, doorSide: "S" });
      addUmbrellaTable(-10, 13, 0xef4444);
      addUmbrellaTable( 10, 13, 0xf59e0b);
      addPlanter(-7, 8.5);
      addPlanter( 7, 8.5);
      addOutdoorActivity("crowd_gather", -2.0, 13.5, -Math.PI * 0.4, "social_talk");
      addOutdoorActivity("crowd_gather",  2.0, 13.5,  Math.PI * 0.4, "social_talk");
    } else if (district === "civic") {
      const cy = getTerrainHeight(worldX, worldZ);
      if (isFootprintClearOfRoads(worldX - 10, worldZ - 4, 15, 13, 2.0)) {
        buildingSlots.push({ lx: -10, lz: -4, baseY: cy, w: 15, h: 13, d: 13, r: 0.92, g: 0.9, b: 0.84 });
        colliders.push({ minX: worldX - 17.5, maxX: worldX - 2.5, minZ: worldZ - 10.5, maxZ: worldZ + 2.5, maxY: 22 });
        addBuildingPortal({ lx: -10, lz: -4, baseY: cy, w: 15, h: 13, d: 13, side: "S", style: "civic" });
        archParts.push(
          { geo: p.roofPyramid, color: 0xcbc6bd, pos: [-10, cy + 14.8, -4], scale: [16.5, 3.2, 14.5] },
          { geo: p.dome, color: 0x3b8266, pos: [-10, cy + 15.8, -4], scale: [4.0, 4.0, 4.0] }
        );
      }
      spawnEnterable({ type: "police_station", lx: 11, lz: -4, baseY: cy, w: 14, h: 5.4, d: 12, doorSide: "S" });
      park(7, 7, Math.PI, "police");
      park(15, 7, Math.PI, "police");
      addOutdoorActivity("crowd_gather", -4.5, 12, -Math.PI / 2, "social_talk");
      addOutdoorActivity("crowd_gather",  4.5, 12,  Math.PI / 2, "social_talk");
    } else if (district === "park") {
      const cy = getTerrainHeight(worldX, worldZ);
      if (isFootprintClearOfRoads(worldX, worldZ, 10, 10, 2.0)) {
        archParts.push(
          { geo: p.waterDisc, color: 0x94a3b8, pos: [0, cy + 0.28, 0], scale: [1.2, 1.4, 1.2] },
          { geo: p.waterDisc, color: 0x0ea5e9, pos: [0, cy + 0.45, 0], scale: [1.0, 1.0, 1.0] },
          { geo: p.cyl, color: 0xe2e8f0, pos: [0, cy + 2.1, 0], scale: [1.2, 3.6, 1.2] }
        );
        colliders.push({ minX: worldX - 5.5, maxX: worldX + 5.5, minZ: worldZ - 5.5, maxZ: worldZ + 5.5, maxY: 20 });
      }
      addOutdoorActivity("park_workout", -8.0,  0.0,  Math.PI / 2, "workout");
      addOutdoorActivity("park_workout", -8.0,  2.4,  Math.PI / 2, "workout");
      addOutdoorActivity("crowd_gather",  8.2, -1.5, -Math.PI * 0.4, "gang_hype");
      addOutdoorActivity("crowd_gather",  8.2,  1.5, -Math.PI * 0.6, "social_talk");
    }

    const vendors = [];
    this.chunkVendors.set(key, vendors);
    const lots = [];
    if (district === "park") lots.push({ x: 0, z: -8, hx: 18, hz: 9, gap: 7, style: "park" });
    if (district === "civic") {
      lots.push({ x: 11, z: -2, hx: 9.2, hz: 10, gap: 6, style: "police", openSouth: true });
      lots.push({ x: -10, z: -4, hx: 9.4, hz: 9, gap: 6, style: "civic" });
    }
    const lifeCtx = {
      lots,
      counters: [],
      p,
      poster: (x, y, z, ry, w, h, i) => posters.push({ x, y, z, ry, w, h, i }),
      arch: archParts,
      detail: detailParts,
      glow: emissiveParts,
      colliders,
      worldX,
      worldZ,
      clear: (wx, wz, w, d, pad) => isFootprintClearOfRoads(wx, wz, w, d, pad),
      height: getTerrainHeight,
      activity: addOutdoorActivity,
      vendor: (o) => vendors.push({ ...o, x: worldX + o.x, z: worldZ + o.z }),
      park, parkingBounds,
      prop,
      smash: (o) => this.smash.add(key, { ...o, x: worldX + o.x, z: worldZ + o.z }),
      palm: addPalmTree,
      tree: addTree,
      slot: (sl) => buildingSlots.push(sl),
    };

    let compoundBuilt = false;
    if (district === "town") compoundBuilt = themedTownChunk(lifeCtx, cx, cz);
    if (!hasCenterLandmark) {
      const ck = compoundKind(district, cx, cz);
      if (ck) {
        compoundBuilt = buildCompound(ck, lifeCtx, spawnEnterable, cx, cz);
        if (import.meta.env?.DEV) (window.__COMPOUNDS = window.__COMPOUNDS || []).push(`${ck}@${cx},${cz}:${compoundBuilt ? "ok" : buildCompound.fail}`);
      }
    }
    if (district === "alptown") alpineTownChunk(lifeCtx, MOUNTAIN_TOWNS);
    if (district === "meerut") { meerutLandmarks(lifeCtx); rangpurChunk(lifeCtx, cx, cz, this.roadNetwork, spawnEnterable); compoundBuilt = true; }

    yield;
    // ==================== AAA DENSE 4x4 MULTI-ARCHETYPE CITY BLOCKS ====================
    const offsets = [-25.5, -8.5, 8.5, 25.5];
    const neonColors = [0x38bdf8, 0xf43f5e, 0xfacc15, 0x4ade80, 0xc084fc, 0xf97316];
    const awningColors = [0xdc2626, 0x0284c7, 0x16a34a, 0xd97706, 0x7c3aed, 0x0f766e];
    let idx = 0;

    for (let bx = 0; bx < 4; bx++) {
      for (let bz = 0; bz < 4; bz++) {
        if (hasCenterLandmark && (bx === 1 || bx === 2) && (bz === 1 || bz === 2)) {
          continue;
        }
        if (compoundBuilt) continue;

        yield;
        const seed = (cx * 73856093) ^ (cz * 19349663) ^ (idx * 83492791);
        const r1 = this.seededRandom(seed);
        const r2 = this.seededRandom(seed + 17);
        const r3 = this.seededRandom(seed + 41);
        idx++;

        const lx = offsets[bx];
        const lz = offsets[bz];
        const wx = worldX + lx;
        const wz = worldZ + lz;

        // never build on river banks / in the riverbed
        if (
          riverInfluence(wx, wz) > 0.005 ||
          riverInfluence(wx - 8, wz - 8) > 0.005 ||
          riverInfluence(wx + 8, wz - 8) > 0.005 ||
          riverInfluence(wx - 8, wz + 8) > 0.005 ||
          riverInfluence(wx + 8, wz + 8) > 0.005
        ) continue;
        if (district === "alptown" && getMountainTown(wx, wz, -22)) continue; // town core is built by alpineTownChunk
        // slums & jungle place each prop individually (they check roads themselves)
        if (district !== "slums" && district !== "jungle" && !isFootprintClearOfRoads(wx, wz, 11.5, 11.5, 1.4)) continue;

        const baseY = getTerrainHeight(wx, wz);
        const streetSide = bz === 0 ? "N" : bz === 3 ? "S" : bx === 0 ? "W" : "E";

        // Preserve the south row of enterable buildings and police parking.
        if ((district === "downtown" || district === "civic") && bz !== 3 &&
            r3 >= 0.1 && r3 < 0.25 && !lots.some(l => l.style === "plot") &&
            addCityPlot(lifeCtx, lx, lz, streetSide, seed, this.clearings)) continue;
        if (district !== "jungle") realismDetails(lifeCtx, lx, lz, seed, district);
        const station = district === "downtown" && bx === 3 && bz === 3 && Math.abs(cx + cz) % 2 === 0;
        lots.push({ x: lx, z: lz, seed, style: station ? "police" : district,
          gap: district === "industrial" || station ? 6.4 : 5, openSouth: station });
        if (furnitureDistricts.has(district)) {
          addStreetFurniture(lx, lz, r1, r2, r3, district === "cyberpunk");
        }
        if (furnitureDistricts.has(district) || district === "slums") cityClutter(lifeCtx, lx, lz, seed);

        if (district === "slums") {
          slumBlock(lifeCtx, lx, lz, seed);
          continue;
        }

        if (district === "cyberpunk") {
          if (bx === 2 && bz === 3 && (Math.abs(cx + cz * 2) % 2) === 0) {
            const sd = Math.abs(cx * 83492791 ^ cz * 2654435761) + 5;
            if (spawnEnterable({ type: "tower", lx, lz, baseY, w: 14.5, h: 0, d: 14, doorSide: "S", tower: { floors: 4 + (sd % 4), seed: sd } })) continue;
          }
          if (bx === 0 && bz === 3) {
            spawnEnterable({ type: "cyber_club", lx, lz, baseY, w: 12.6, h: 4.8, d: 11.4, doorSide: "S" });
            continue;
          }
          if (r3 < 0.14 && bx !== 0 && cyberPlaza(lifeCtx, lx, lz, seed)) continue;
          cyberExtras(lifeCtx, lx, lz, seed + 7, streetSide);
          const w = 10.8 + r2 * 2.8;
          const d = 10.8 + r1 * 2.8;
          const h = r1 > 0.55 ? 36 + r2 * 44 : 18 + r1 * 22;
          const cyberNeon = [0x00f5ff, 0xff007f, 0xbc13fe, 0x39ff14, 0xffbe0b][Math.floor(r2 * 5)];

          buildingSlots.push({ lx, lz, baseY, w, h, d, r: 0.14, g: 0.16, b: 0.24, dress: true });
          colliders.push({ minX: wx - w / 2, maxX: wx + w / 2, minZ: wz - d / 2, maxZ: wz + d / 2, maxY: baseY + h + 0.9, top: baseY + h });

          addBuildingPortal({
            lx, lz, baseY, w, h, d, side: streetSide,
            style: "commercial", signColor: cyberNeon,
          });

          emissiveParts.push(
            { geo: p.box, color: cyberNeon, pos: [lx - w * 0.5, baseY + h * 0.5, lz - d * 0.5], scale: [0.28, h, 0.28] },
            { geo: p.box, color: cyberNeon, pos: [lx + w * 0.5, baseY + h * 0.5, lz + d * 0.5], scale: [0.28, h, 0.28] }
          );

          if (h > 42) {
            emissiveParts.push(
              { geo: p.box, color: cyberNeon, pos: [lx, baseY + h + 4.5, lz], scale: [w + 2.4, 0.55, 0.55] },
              { geo: p.box, color: cyberNeon, pos: [lx, baseY + h + 4.5, lz], scale: [0.55, 0.55, d + 2.4] },
              { geo: p.cyl, color: cyberNeon, pos: [lx, baseY + h + 16, lz], scale: [0.35, 24, 0.35] }
            );
          } else {
            archParts.push({ geo: p.box, color: 0x0f172a, pos: [lx, baseY + h + 2.6, lz], scale: [7.6, 3.6, 0.4] });
            emissiveParts.push({ geo: p.box, color: cyberNeon, pos: [lx, baseY + h + 2.6, lz + 0.24], scale: [7.2, 3.2, 0.16] });
            posters.push({ x: lx, y: baseY + h + 2.6, z: lz + 0.35, ry: 0, w: 7, h: 3, i: Math.floor(r1 * ART_COUNT) });
          }
          continue;
        }

        if (district === "mountains") {
          if (baseY > 28) {
            if (r1 > 0.45) addBoulder(lx, lz, 2.2 + r2 * 2.2, true);
          } else {
            addTree(lx, lz, true);
            if (r3 > 0.55) addBoulder(lx + 3.2, lz - 2.4, 1.5 + r2, false);
          }
          continue;
        }

        if (district === "jungle") {
          jungleBlock(lifeCtx, lx, lz, seed);
          continue;
        }

        if (district === "forest") {
          if (bx === 1 && bz === 1 && r1 > 0.55) {
            spawnEnterable({ type: "house", lx, lz, baseY, w: 10.2, h: 4.0, d: 9.2, doorSide: "S" });
          } else {
            addTree(lx - 1.8, lz - 1.5, true);
            addTree(lx + 2.2, lz + 1.8, true);
            if (r3 > 0.72) addBoulder(lx, lz, 1.4, false);
          }
          continue;
        }

        if (district === "desert") {
          desertBlock(lifeCtx, lx, lz, seed, r1);
          continue;
        }

        if (district === "frost" || district === "alptown") {
          if (frostBlock(lifeCtx, lx, lz, seed, r1)) continue;
          if (r3 < 0.3) {
            addTree(lx - 2.2, lz - 1.8, true);
            addTree(lx + 2.4, lz + 2.0, true);
            addTree(lx + 0.4, lz - 3.4, true);
            continue;
          }
          const w = 9.0 + r2 * 2.4;
          const d = 9.0 + r1 * 2.4;
          const h = 5.5 + r1 * 6.5;
          const wood = r2 > 0.5 ? [0.74, 0.55, 0.40] : [0.88, 0.80, 0.70];
          buildingSlots.push({ lx, lz, baseY, w, h, d, r: wood[0], g: wood[1], b: wood[2] });
          colliders.push({ minX: wx - w / 2, maxX: wx + w / 2, minZ: wz - d / 2, maxZ: wz + d / 2, maxY: baseY + h + 0.9, top: baseY + h });
          addBuildingPortal({ lx, lz, baseY, w, h, d, side: streetSide, style: "villa" });
          Object.assign(colliders[colliders.length - 1], { roofH: 3.8, roofHx: 0.53 * w * 1.18, roofHz: 0.53 * d * 1.18 });
          archParts.push(
            { geo: p.roofPyramid, color: 0xf8fafc, pos: [lx, baseY + h + 1.9, lz], scale: [w * 1.18, 3.8, d * 1.18] },
            { geo: p.box, color: 0x57534e, pos: [lx + w * 0.25, baseY + h + 2.6, lz - d * 0.2], scale: [0.9, 2.4, 0.9] }
          );
          emissiveParts.push({ geo: p.box, color: 0xfbbf24, pos: [lx + w * 0.25, baseY + h + 3.9, lz - d * 0.2], scale: [0.5, 0.25, 0.5] });
          if (r3 > 0.55) {
            const sx = lx + w * 0.5 + 1.6;
            archParts.push(
              { geo: p.bush, color: 0xf8fafc, pos: [sx, baseY + 0.7, lz + d * 0.4], scale: [1.5, 1.5, 1.5] },
              { geo: p.bush, color: 0xf8fafc, pos: [sx, baseY + 1.7, lz + d * 0.4], scale: [1.0, 1.0, 1.0] },
              { geo: p.box, color: 0xf97316, pos: [sx, baseY + 1.7, lz + d * 0.4 - 0.55], scale: [0.14, 0.14, 0.3] }
            );
          }
          addTree(lx - w * 0.5 - 1.8, lz - d * 0.4, true);
          continue;
        }

        if (
          district === "downtown" ||
          district === "civic" ||
          district === "mall" ||
          district === "monument"
        ) {
          if (district === "downtown" && bx === 0 && bz === 3) {
            spawnEnterable({ type: "office", lx, lz, baseY, w: 12.2, h: 5.2, d: 11.4, doorSide: "S" });
            continue;
          }
          if (district === "downtown" && bx === 1 && bz === 3 && (((cx * 7 + cz * 3) % 3) + 3) % 3 === 0) {
            const sd = Math.abs(cx * 73856093 ^ cz * 19349663) + 11;
            if (spawnEnterable({ type: "tower", lx, lz, baseY, w: 14.5, h: 0, d: 14, doorSide: "S", tower: { floors: 4 + (sd % 4), seed: sd } })) continue;
          }
          if (station) {
            spawnEnterable({ type: "police_station", lx, lz, baseY, w: 12.2, h: 5.2, d: 11.4, doorSide: "S" });
            if (!this.roadNetwork.isNearCurvedRoad(worldX+lx+4,worldZ+lz+9,2)) park(lx+4,lz+9,Math.PI,"police");
            continue;
          }

          if (r3 < 0.10 && (bx === 1 || bx === 2)) {
            addTree(lx - 2.5, lz - 2.0, false);
            addTree(lx + 2.5, lz + 2.0, false);
            addBench(lx, lz, r2 > 0.5 ? 0 : Math.PI / 2);
            continue;
          }

          if ((district === "downtown" || district === "civic" || district === "mall") && r3 > 0.49) {
            Object.assign(lots[lots.length - 1], { style: "courtyard", gap: 4.4, gate: streetSide });
          }
          const w = 10.6 + r2 * 2.6;
          const d = 10.6 + r1 * 2.6;
          const isMegaTower = r1 > 0.62;
          const h = isMegaTower ? 28 + r2 * 34 : 12 + r1 * 18;
          const shade = 0.68 + r2 * 0.36;

          buildingSlots.push({ lx, lz, baseY, w, h, d, r: shade * 0.88, g: shade * 0.96, b: shade * 1.10, dress: true });
          colliders.push({ minX: wx - w / 2, maxX: wx + w / 2, minZ: wz - d / 2, maxZ: wz + d / 2, maxY: baseY + h + 0.9, top: baseY + h });

          addBuildingPortal({
            lx, lz, baseY, w, h, d, side: streetSide,
            style: h < 18 ? "apartment" : "commercial",
            accentColor: awningColors[Math.floor(r3 * awningColors.length)],
            signColor: neonColors[Math.floor(r2 * neonColors.length)],
          });

          if (isMegaTower && r3 > 0.55) {
            const tierH = 5 + r2 * 7;
            archParts.push(
              { geo: p.box, color: 0x334155, pos: [lx, baseY + h + tierH * 0.5, lz], scale: [w * 0.64, tierH, d * 0.64] },
              { geo: p.cyl, color: 0x94a3b8, pos: [lx, baseY + h + tierH + 4.5, lz], scale: [0.32, 9.0, 0.32] }
            );
            emissiveParts.push({ geo: p.box, color: 0xef4444, pos: [lx, baseY + h + tierH + 9.2, lz], scale: [0.55, 0.55, 0.55] });
          } else {
            archParts.push({ geo: p.box, color: 0x334155, pos: [lx, baseY + h + 0.45, lz], scale: [w + 0.4, 0.9, d + 0.4] });
            colliders[colliders.length - 1].top = baseY + h + 0.9;
            if (r2 > 0.48) {
              const bCol = neonColors[Math.floor(r1 * neonColors.length)];
              archParts.push({ geo: p.box, color: 0x1e293b, pos: [lx, baseY + h + 2.6, lz - d * 0.38], scale: [6.8, 3.2, 0.36] });
              emissiveParts.push({ geo: p.box, color: bCol, pos: [lx, baseY + h + 2.6, lz - d * 0.38 - 0.22], scale: [6.2, 2.6, 0.14] });
              posters.push({ x: lx, y: baseY + h + 2.6, z: lz - d * 0.38 - 0.32, ry: Math.PI, w: 6, h: 2.42, i: Math.floor(r1 * ART_COUNT) });
            }
          }
        } else if (district === "hills" || district === "park") {
          if (district === "hills" && bx === 1 && bz === 3) {
            spawnEnterable({ type: "house", lx, lz, baseY, w: 10.6, h: 4.2, d: 9.6, doorSide: "S" });
            continue;
          }
          if (r3 < 0.36) {
            addTree(lx - 2.0, lz - 1.5, true);
            addTree(lx + 2.2, lz + 1.8, r2 > 0.4);
            continue;
          }
          const w = 8.8 + r2 * 2.2;
          const d = 8.4 + r1 * 2.2;
          const h = 4.6 + r1 * 3.8;
          const stucco = [0xf5ebe0, 0xede0d4, 0xe2e8f0, 0xfef3c7, 0xdbeafe][Math.floor(r2 * 5)];
          const colObj = new THREE.Color(stucco);
          buildingSlots.push({ lx, lz, baseY, w, h, d, r: colObj.r, g: colObj.g, b: colObj.b });
          colliders.push({ minX: wx - w / 2, maxX: wx + w / 2, minZ: wz - d / 2, maxZ: wz + d / 2, maxY: baseY + h + 0.9, top: baseY + h });
          addBuildingPortal({ lx, lz, baseY, w, h, d, side: streetSide, style: "villa" });
          Object.assign(colliders[colliders.length - 1], { roofH: 3.3, roofHx: 0.53 * w * 1.12, roofHz: 0.53 * d * 1.12 });
          archParts.push({
            geo: p.roofPyramid,
            color: r3 > 0.5 ? 0x9a3412 : 0x334155,
            pos: [lx, baseY + h + 1.65, lz],
            scale: [w * 1.12, 3.3, d * 1.12],
          });
          // ---- villa detailing: eaves, quoins, chimney, balconies, hedges, garden lights, solar ----
          {
            const top = baseY + h;
            const trimC = 0xf1e7d6, woodC = 0x6b4423, hedgeC = 0x365314, ironC = 0x1f2937;
            // roof eave band + ridge cap
            archParts.push(
              { geo: p.box, color: trimC, pos: [lx, top + 0.12, lz], scale: [w + 1.0, 0.26, d + 1.0] },
              { geo: p.box, color: woodC, pos: [lx, top - 0.1, lz], scale: [w + 0.5, 0.2, d + 0.5] }
            );
            // corner quoins
            for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
              archParts.push({ geo: p.box, color: trimC, pos: [lx + sx * (w / 2 + 0.03), baseY + h / 2, lz + sz * (d / 2 + 0.03)], scale: [0.5, h, 0.5] });
            }
            // chimney with cap
            const chx = lx + (r1 > 0.5 ? 1 : -1) * w * 0.26, chz = lz + (r2 > 0.5 ? 1 : -1) * d * 0.2;
            archParts.push(
              { geo: p.box, color: 0x9a5b3c, pos: [chx, top + 2.1, chz], scale: [0.95, 2.6, 0.95] },
              { geo: p.box, color: 0x4b5563, pos: [chx, top + 3.5, chz], scale: [1.25, 0.2, 1.25] }
            );
            // side balconies on the upper floor, with iron railing
            for (const sx of [-1, 1]) {
              const bxp = lx + sx * (w / 2 + 0.85), by = baseY + h * 0.52;
              archParts.push(
                { geo: p.box, color: trimC, pos: [bxp, by, lz], scale: [1.7, 0.2, d * 0.5] },
                { geo: p.box, color: ironC, pos: [bxp + sx * 0.78, by + 0.55, lz], scale: [0.06, 1.0, d * 0.5] },
                { geo: p.box, color: ironC, pos: [bxp, by + 0.55, lz - d * 0.25], scale: [1.7, 1.0, 0.06] },
                { geo: p.box, color: ironC, pos: [bxp, by + 0.55, lz + d * 0.25], scale: [1.7, 1.0, 0.06] },
                { geo: p.box, color: woodC, pos: [bxp + sx * 0.78, by - 1.0, lz - d * 0.24], scale: [0.14, 1.9, 0.14] },
                { geo: p.box, color: woodC, pos: [bxp + sx * 0.78, by - 1.0, lz + d * 0.24], scale: [0.14, 1.9, 0.14] }
              );
            }
            // clipped hedges + planters along front/back walls, plus a garden light at each
            for (const sz of [-1, 1]) {
              for (const k of [-1, 1]) {
                const hx = lx + k * w * 0.43, hz = lz + sz * (d / 2 + 1.1);
                archParts.push({ geo: p.box, color: hedgeC, pos: [hx, baseY + 0.45, hz], scale: [w * 0.13, 0.9, 0.9] });
                archParts.push({ geo: p.cyl, color: 0x3f6212, pos: [hx, baseY + 1.05, hz], scale: [0.7, 0.5, 0.7] });
              }
              archParts.push({ geo: p.cyl, color: ironC, pos: [lx, baseY + 0.5, lz + sz * (d / 2 + 2.0)], scale: [0.1, 1.0, 0.1] });
              emissiveParts.push({ geo: p.box, color: 0xffe4a3, pos: [lx, baseY + 1.12, lz + sz * (d / 2 + 2.0)], scale: [0.26, 0.26, 0.26] });
            }
          }
        } else if (district === "industrial") {
          if (bx === 0 && bz === 3) {
            spawnEnterable({ type: "gang_colony", lx, lz, baseY, w: 12.4, h: 3.4, d: 11.4, doorSide: "S" });
            continue;
          }
          if (harborBlock(lifeCtx, lx, lz, seed, r1)) continue;
          if (r3 < 0.32) {
            const cColors = [0xb91c1c, 0x1d4ed8, 0xd97706, 0x15803d, 0x475569];
            archParts.push(
              { geo: p.box, color: cColors[Math.floor(r1 * 5)], pos: [lx - 2.2, baseY + 1.4, lz], scale: [3.2, 2.8, 8.2] },
              { geo: p.box, color: cColors[Math.floor(r2 * 5)], pos: [lx + 2.2, baseY + 1.4, lz], scale: [3.2, 2.8, 8.2] }
            );
            if (r2 > 0.45) {
              archParts.push({ geo: p.box, color: cColors[Math.floor(r3 * 5)], pos: [lx - 2.2, baseY + 4.2, lz], scale: [3.2, 2.8, 8.2] });
            }
            colliders.push({ minX: wx - 4.2, maxX: wx + 4.2, minZ: wz - 4.2, maxZ: wz + 4.2, maxY: baseY + 7 });
            continue;
          }
          const w = 11.6;
          const d = 10.8;
          const h = 7.6 + r1 * 5.2;
          buildingSlots.push({ lx, lz, baseY, w, h, d, r: 0.60, g: 0.64, b: 0.68 });
          colliders.push({ minX: wx - w / 2, maxX: wx + w / 2, minZ: wz - d / 2, maxZ: wz + d / 2, maxY: baseY + h + 0.9, top: baseY + h });
          addBuildingPortal({ lx, lz, baseY, w, h, d, side: streetSide, style: "warehouse" });
          Object.assign(colliders[colliders.length - 1], { roofH: 3.0, roofHx: 0.53 * w * 1.03, roofHz: 0.53 * d * 1.03 });
          archParts.push({ geo: p.roofPyramid, color: 0x475569, pos: [lx, baseY + h + 1.5, lz], scale: [w * 1.03, 3.0, d * 1.03] });
          addDumpster(lx + 4.4, lz - 5.6, 0);
        } else {
          if (bx === 0 && bz === 3) {
            spawnEnterable({ type: "house", lx, lz, baseY, w: 10.6, h: 4.2, d: 9.6, doorSide: "S" });
            continue;
          }
          if (bx === 3 && bz === 3) {
            spawnEnterable({ type: "gang_colony", lx, lz, baseY, w: 12.4, h: 3.4, d: 11.4, doorSide: "S" });
            continue;
          }
          const w = 10.0 + r2 * 2.0;
          const d = 10.0 + r1 * 2.0;
          const h = 7.4 + r1 * 11.0;
          const brickTints = [
            [0.86, 0.68, 0.58],
            [0.82, 0.78, 0.68],
            [0.74, 0.78, 0.82],
            [0.88, 0.74, 0.66],
          ];
          const bt = brickTints[Math.floor(r2 * brickTints.length)];
          buildingSlots.push({ lx, lz, baseY, w, h, d, r: bt[0], g: bt[1], b: bt[2], dress: true });
          colliders.push({ minX: wx - w / 2, maxX: wx + w / 2, minZ: wz - d / 2, maxZ: wz + d / 2, maxY: baseY + h + 0.9, top: baseY + h });
          addBuildingPortal({
            lx, lz, baseY, w, h, d, side: streetSide, style: "apartment",
            accentColor: awningColors[Math.floor(r3 * awningColors.length)],
            signColor: neonColors[Math.floor(r1 * neonColors.length)],
          });
          // (the old dark roof cap is gone: it z-fought with the new parapet / trim; roofs are the building's own top face)
          if (r3 > 0.62) {
            archParts.push(
              { geo: p.cyl, color: 0x78350f, pos: [lx + 1.8, baseY + h + 2.6, lz - 1.4], scale: [2.2, 2.4, 2.2] },
              { geo: p.roofPyramid, color: 0x451a03, pos: [lx + 1.8, baseY + h + 4.3, lz - 1.4], scale: [2.5, 1.1, 2.5] }
            );
          }
        }
      }
    }

    // blocks that came out empty get a use (car park, pocket park, construction site, market, court, billboard plaza)
    if (!compoundBuilt && (district === "downtown" || district === "civic" || district === "mall" || district === "town" || district === "industrial")) {
      const greens = [];
      for (let bx = 0; bx < 4; bx++) {
        for (let bz = 0; bz < 4; bz++) {
          if (hasCenterLandmark && (bx === 1 || bx === 2) && (bz === 1 || bz === 2)) continue;
          const lx = offsets[bx], lz = offsets[bz], wx = worldX + lx, wz = worldZ + lz;
          const busy =
            lots.some(l => l.style === "plot" && l.x === lx && l.z === lz) ||
            buildingSlots.some((sl) => Math.abs(sl.lx - lx) < 9.5 && Math.abs(sl.lz - lz) < 9.5) ||
            colliders.some((cl) => (cl.maxX - cl.minX > 2.2 || cl.maxZ - cl.minZ > 2.2) && Math.abs((cl.minX + cl.maxX) / 2 - wx) < 9.5 && Math.abs((cl.minZ + cl.maxZ) / 2 - wz) < 9.5);
          if (busy) continue;
          const cell = { lx, lz, lotted: false };
          if (district !== "industrial") greens.push(cell);
          const big = isFootprintClearOfRoads(wx, wz, 14, 14, 0.3);
          const small = !big && isFootprintClearOfRoads(wx, wz, 8, 8, 0.4);
          if (!big && !small) continue;
          if (import.meta.env?.DEV) (window.__LOTS = window.__LOTS || []).push([wx, wz, big ? 1 : 0]);
          const sd = (cx * 73856093) ^ (cz * 19349663) ^ ((bx * 4 + bz) * 2654435761);
          cell.lotted = true;
          if (!big && (district === "town" || district === "downtown") && (sd & 3) === 1 &&
              !lots.some(l => l.style === "plot") &&
              addCityPlot(lifeCtx, lx, lz, bz < 2 ? "N" : "S", sd, this.clearings, 3.05)) continue;
          if (big) lotFiller(lifeCtx, lx, lz, sd); else miniLot(lifeCtx, lx, lz, sd);
        }
      }
      // ground that nothing was built on turns into lawn (soft-edged), with trees: no more bare grey plazas next to the parks
      const plots = lots.filter(l => l.style === "plot");
      if (greens.length || plots.length) {
        const gc = terrainGeo.attributes.color, gp = terrainGeo.attributes.position;
        for (let i = 0; i < gp.count; i++) {
          const x = gp.getX(i), z = gp.getZ(i);
          const plot = plots.find(l => Math.max(Math.abs(x - l.x), Math.abs(z - l.z)) <= l.hx + 0.18);
          if (plot) {
            const n = 0.91 + 0.1 * Math.sin(x * 5.7 + z * 3.9);
            gc.setXYZ(i, 0.46 * n, 0.31 * n, 0.17 * n);
            continue;
          }
          let t = 0;
          for (const g of greens) { const dd = Math.max(Math.abs(x - g.lx), Math.abs(z - g.lz)); const k = 1 - Math.min(1, Math.max(0, (dd - 6.6) / 2.4)); t = Math.max(t, k * k * (3 - 2 * k)); }
          if (t <= 0) continue;
          const n = 0.88 + 0.2 * (0.5 + 0.5 * Math.sin((worldX + x) * 0.31) * Math.cos((worldZ + z) * 0.27));
          gc.setXYZ(i, gc.getX(i) + (0.19 * n - gc.getX(i)) * t, gc.getY(i) + (0.40 * n - gc.getY(i)) * t, gc.getZ(i) + (0.14 * n - gc.getZ(i)) * t);
        }
        gc.needsUpdate = true;
        for (const g of greens) {
          if (g.lotted) continue;
          const r0 = this.seededRandom((cx * 7919) ^ (cz * 104729) ^ ((g.lx * 31 + g.lz) | 0));
          for (let k = 0; k < 3; k++) addTree(g.lx + (((r0 * (k + 3) * 13.7) % 1) - 0.5) * 11, g.lz + (((r0 * (k + 5) * 7.9) % 1) - 0.5) * 11, false);
        }
      }
    }

    yield;
    for (const s of buildingSlots) if (isCourseRoof(s, worldX, worldZ)) { // not where a hoarding or a tower already stands
      const top = s.baseY + s.h; let y = top, free = true;
      for (const l of [archParts, detailParts, emissiveParts]) for (const q of l) {
        if (!q.pos || q.pos[1] < top + 0.3 || Math.abs(q.pos[0] - s.lx) > s.w / 2 || Math.abs(q.pos[2] - s.lz) > s.d / 2) continue;
        if (q.pos[1] < top + 0.6 && q.scale && q.scale[0] > s.w && q.scale[2] > s.d) y = Math.max(y, q.pos[1] + q.scale[1] / 2); // the cap on top of the building is what he stands on
        else free = false;
      }
      if (free) { s.course = true; s.roofY = y; }
    }
    parkourExtras(lifeCtx, district, cx, cz, buildingSlots);

    // ---- every solid building gets a walk-in GROUND FLOOR (cached interior template; the upper mass stays the
    // instanced box, so tall buildings cost nothing extra and destruction keeps working) ----
    {
      const SZ = [9, 11, 13, 16, 20, 26, 34];
      const snap = (v) => { let best = SZ[0]; for (const q of SZ) if (Math.abs(q - v) < Math.abs(best - v)) best = q; return best; };
      const tc = (v) => Math.max(0, Math.min(255, Math.round((v * 0.6 + 0.4) * 255 / 20) * 20));
      for (let i = 0; i < buildingSlots.length; i++) {
        const b = buildingSlots[i];
        if (b.noEnter || b.w < 8 || b.d < 8 || b.h < GROUND_FLOOR_H + 1.1) continue;
        const wx = worldX + b.lx, wz = worldZ + b.lz;
        // the solid collider created for this slot (its centre matches the slot centre)
        let solid = null;
        for (let k = 0; k < colliders.length; k++) {
          const c = colliders[k];
          if (c.top === undefined || c.minY !== undefined) continue;
          if (Math.abs((c.minX + c.maxX) / 2 - wx) < 0.7 && Math.abs((c.minZ + c.maxZ) / 2 - wz) < 0.7 && Math.abs(c.maxX - c.minX - b.w) < 0.8) { solid = c; break; }
        }
        if (!solid) continue;
        // door side: the street-facing portal side when free, otherwise the first side nobody is standing against
        const free = (side) => {
          const ns = side === "N" || side === "S";
          const off = (ns ? b.d : b.w) / 2 + 2.4;
          const px = b.lx + (side === "E" ? off : side === "W" ? -off : 0);
          const pz = b.lz + (side === "S" ? off : side === "N" ? -off : 0);
          for (let k = 0; k < buildingSlots.length; k++) {
            const o = buildingSlots[k];
            if (o === b) continue;
            if (Math.abs(px - o.lx) < o.w / 2 + 0.6 && Math.abs(pz - o.lz) < o.d / 2 + 0.6) return false;
          }
          return true;
        };
        const pref = portalSides.get(`${Math.round(b.lx * 4)},${Math.round(b.lz * 4)}`);
        let doorSide = null;
        for (const sd of [pref, "S", "N", "E", "W"]) { if (sd && free(sd)) { doorSide = sd; break; } }
        if (!doorSide) continue;
        yield;
        const swap = doorSide === "E" || doorSide === "W";
        const fitW = swap ? b.d : b.w, fitD = swap ? b.w : b.d; // template frame: door on +z
        const hash = Math.floor(Math.abs(Math.sin(wx * 12.9898 + wz * 78.233) * 43758.5453));
        const type = district === "cyberpunk"
          ? (hash % 3 === 0 ? "cyber_club" : "office")
          : b.h > 18 ? "office" : (hash % 4 === 0 ? "office" : "house");
        const built = InteriorBuilder.buildEnterableBuilding({
          type, worldX, worldZ, lx: b.lx, lz: b.lz, baseY: b.baseY,
          w: snap(fitW), h: GROUND_FLOOR_H, d: snap(fitD), fitW, fitD, doorSide, foundation: 5,
          tint: (tc(b.r) << 16) | (tc(b.g) << 8) | tc(b.b),
        });
        group.add(built.group);
        for (let k = 0; k < built.colliders.length; k++) {
          const c = built.colliders[k];
          colliders.push(c);
          // an outer wall: seen from outside it goes on up into the facade, so he can climb it
          if (c.maxY > b.baseY + 3.4 && c.top === undefined && (Math.abs(c.minX - solid.minX) < 0.5 || Math.abs(c.maxX - solid.maxX) < 0.5 || Math.abs(c.minZ - solid.minZ) < 0.5 || Math.abs(c.maxZ - solid.maxZ) < 0.5)) c.up = solid;
        }
        for (let k = 0; k < built.activitySpots.length; k++) activitySpots.push(built.activitySpots[k]);
        interiors.push(built.meta);
        solid.minY = b.baseY + GROUND_FLOOR_H - 0.05; // walkable below, solid above
        // things on the roof stand on the roof: without this they were invisible pillars in the rooms below
        for (const c of colliders) {
          if (c === solid || c.minY !== undefined || !(c.top > b.baseY + GROUND_FLOOR_H + 1)) continue;
          const x = (c.minX + c.maxX) / 2, z = (c.minZ + c.maxZ) / 2;
          if (x > solid.minX && x < solid.maxX && z > solid.minZ && z < solid.maxZ) c.minY = Math.min(solid.top, c.top) - 0.6;
        }
        openPortal(b, doorSide);
        b.enter = {
          side: doorSide, group: built.group, colliders: built.colliders, spots: built.activitySpots, meta: built.meta, solid,
          colList: colliders, spotList: activitySpots, metaList: interiors, gone: false,
        };
      }
    }

    // ---- a big banner high on a building wall that looks on to a road: a landmark here and there, one in a chunk at most
    const banner = Math.abs(cx * 7 + cz * 13) % (district === "cyberpunk" || district === "downtown" ? 2 : 4) === 0;
    for (const b of banner ? buildingSlots : []) {
      if (posters.some((q) => q.wall)) break;
      if (b.h < 10) continue;
      let seed = Math.abs(Math.floor(Math.sin((worldX + b.lx) * 41.17 + (worldZ + b.lz) * 289.3) * 43758.5453)) % 2147483647 || 1;
      const rr = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
      const first = Math.floor(rr() * 4);
      for (let k = 0; k < 4; k++) {
        const ry = (((first + k) % 4) * Math.PI) / 2, nx = Math.round(Math.sin(ry)), nz = Math.round(Math.cos(ry));
        const face = nx ? b.d : b.w, out = (nx ? b.w : b.d) / 2;
        const bw = Math.min(11, face - 1.8), bh = bw * 0.5625;
        const lo = b.baseY + GROUND_FLOOR_H + 1.2, hi = b.baseY + b.h - 1.1 - bh;
        if (bw < 5 || hi < lo) continue;
        const at = (o) => [b.lx + nx * o, b.lz + nz * o];
        const [rx, rz] = at(out + 10);
        if (!this.roadNetwork.isNearCurvedRoad(worldX + rx, worldZ + rz, 7)) continue;
        const hidden = [3, 9].some((o) => { const [px, pz] = at(out + o); return buildingSlots.some((q) => q !== b && Math.abs(px - q.lx) < q.w / 2 + 0.5 && Math.abs(pz - q.lz) < q.d / 2 + 0.5); });
        if (hidden) continue;
        const y = Math.min(hi, lo + rr() * 6) + bh / 2;
        const [fx, fz] = at(out + 0.16), [px, pz] = at(out + 0.31);
        archParts.push({ geo: p.box, color: 0x15181c, pos: [fx, y, fz], scale: nx ? [0.26, bh + 0.3, bw + 0.3] : [bw + 0.3, bh + 0.3, 0.26] });
        posters.push({ x: px, y, z: pz, ry, w: bw, h: bh, i: Math.floor(rr() * ART_COUNT), wall: true });
        break;
      }
    }

    yield;
    // ---- architectural dressing: every box building gets trim, pilasters and rooftop clutter ----
    {
      const tc = new THREE.Color();
      const hexOf = (r, g, b, mul, mix) => tc.setRGB(Math.min(1, r * mul + mix), Math.min(1, g * mul + mix), Math.min(1, b * mul + mix)).getHex();
      for (let i = 0; i < buildingSlots.length; i++) {
        const b = buildingSlots[i];
        const { lx, lz, baseY, w, h, d } = b;
        if (!b.dress || h < 6 || w < 5 || d < 5) continue;
        let seed = Math.abs(Math.sin((worldX + lx) * 12.9898 + (worldZ + lz) * 78.233) * 43758.5453);
        const rr = () => ((seed = (seed * 16807 + 11) % 2147483647) / 2147483647);
        const light = hexOf(b.r, b.g, b.b, 0.5, 0.3); // trim always reads as stone (dark towers had near-black parapets)
        const dark = hexOf(b.r, b.g, b.b, 0.5, 0.0);
        const top = baseY + h;
        const rb = b.capped ? 0.7 : 0; // roof clutter sits on the cap when the building has one
        const tall = h > 22;
        // ground plinth + cornice band + parapet rim
        archParts.push(...baseCourse(p.box, dark, lx, baseY + 0.3, lz, w + 0.34, 0.6, d + 0.34, b.enter?.side));
        archParts.push({ geo: p.box, color: light, pos: [lx, top - 0.35, lz], scale: [w + 0.6, 0.5, d + 0.6] });
        const pt = 0.3, ph = 0.95;
        archParts.push(
          { geo: p.box, color: light, pos: [lx, top + ph / 2, lz - d / 2 - 0.05], scale: [w + 0.5, ph, pt] },
          { geo: p.box, color: light, pos: [lx, top + ph / 2, lz + d / 2 + 0.05], scale: [w + 0.5, ph, pt] },
          // side walls run INTO the front / back walls (their end caps used to sit exactly on the front wall's
          // inner face -> coplanar z-fighting flicker at every roof corner)
          { geo: p.box, color: light, pos: [lx - w / 2 - 0.05, top + ph / 2 - 0.01, lz], scale: [pt, ph - 0.02, d + 0.1] },
          { geo: p.box, color: light, pos: [lx + w / 2 + 0.05, top + ph / 2 - 0.01, lz], scale: [pt, ph - 0.02, d + 0.1] }
        );
        // corner pilasters (stone quoins) give the box a structural frame
        if (h > 9) {
          for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
            archParts.push({ geo: p.box, color: dark, pos: [lx + sx * (w / 2 + 0.02), baseY + (h - 0.6) / 2 + 0.6, lz + sz * (d / 2 + 0.02)], scale: [0.7, h - 0.9, 0.7] });
          }
        }
        // mid-height setback ledge on tall towers
        if (tall) archParts.push({ geo: p.box, color: light, pos: [lx, baseY + h * 0.55, lz], scale: [w + 0.45, 0.35, d + 0.45] });
        if (b.course) { roofCourse(p.box, archParts, detailParts, lx, b.roofY, lz, w, d, rr); continue; } // a parkour roof stays free of the rest
        // rooftop clutter (kept clear of the edges so it reads from the street too)
        const mx = Math.max(1.2, w / 2 - 1.8), mz = Math.max(1.2, d / 2 - 1.8);
        const nAC = 1 + Math.floor(rr() * 3);
        for (let k = 0; k < nAC; k++) {
          const ax = lx + (rr() * 2 - 1) * mx, az = lz + (rr() * 2 - 1) * mz;
          archParts.push(
            { geo: p.box, color: 0x9ca3af, pos: [ax, top + rb + 0.4, az], scale: [1.7, 0.75, 1.2] },
            { geo: p.cyl, color: 0x374151, pos: [ax - 0.3, top + rb + 0.85, az], scale: [0.7, 0.16, 0.7] }
          );
        }
        if (rr() < 0.55) { // stair / elevator bulkhead
          const bx = lx + (rr() * 2 - 1) * mx * 0.7, bz = lz + (rr() * 2 - 1) * mz * 0.7;
          archParts.push(
            { geo: p.box, color: light, pos: [bx, top + rb + 1.1, bz], scale: [2.6, 2.2, 2.4] },
            { geo: p.box, color: 0x1f2937, pos: [bx, top + rb + 0.75, bz + 1.22], scale: [0.9, 1.5, 0.06] }
          );
        }
        // vent stacks + skylight + satellite dish + solar row: reads as a lived-in roof from above
        for (let k = 0, nv = 1 + Math.floor(rr() * 3); k < nv; k++) {
          const vx = lx + (rr() * 2 - 1) * mx, vz = lz + (rr() * 2 - 1) * mz;
          archParts.push(
            { geo: p.cyl, color: 0x6b7280, pos: [vx, top + rb + 0.55, vz], scale: [0.22, 1.1, 0.22] },
            { geo: p.cyl, color: 0x4b5563, pos: [vx, top + rb + 1.15, vz], scale: [0.38, 0.12, 0.38] }
          );
        }
        if (rr() < 0.5) {
          const sx = lx + (rr() * 2 - 1) * mx, sz = lz + (rr() * 2 - 1) * mz;
          archParts.push(
            { geo: p.box, color: 0x374151, pos: [sx, top + rb + 0.14, sz], scale: [1.9, 0.28, 1.3] },
            { geo: p.box, color: 0x9bd1e6, pos: [sx, top + rb + 0.32, sz], scale: [1.6, 0.08, 1.0] }
          );
        }
        if (rr() < 0.45) {
          const dx = lx + (rr() * 2 - 1) * mx, dz = lz + (rr() * 2 - 1) * mz;
          archParts.push(
            { geo: p.cyl, color: 0x9ca3af, pos: [dx, top + rb + 0.5, dz], scale: [0.1, 1.0, 0.1] },
            { geo: p.cyl, color: 0xe5e7eb, pos: [dx, top + rb + 1.15, dz], scale: [0.8, 0.12, 0.8] }
          );
        }
        if (rr() < 0.4 && w > 8) {
          const px0 = lx + (rr() * 2 - 1) * mx * 0.4, pz0 = lz + (rr() * 2 - 1) * mz * 0.4;
          for (let k = 0; k < 3; k++) {
            archParts.push({ geo: p.box, color: 0x1e3a8a, pos: [px0 + (k - 1) * 1.35, top + rb + 0.34, pz0], scale: [1.25, 0.08, 2.0] });
            archParts.push({ geo: p.box, color: 0x6b7280, pos: [px0 + (k - 1) * 1.35, top + rb + 0.15, pz0], scale: [0.12, 0.3, 0.12] });
          }
        }
        if (h > 14 && rr() < 0.6) { // water tank on legs
          const tx = lx + (rr() * 2 - 1) * mx, tz = lz + (rr() * 2 - 1) * mz;
          for (const lx2 of [-0.6, 0.6]) for (const lz2 of [-0.6, 0.6])
            archParts.push({ geo: p.box, color: 0x4b5563, pos: [tx + lx2, top + rb + 0.95, tz + lz2], scale: [0.14, 1.9, 0.14] });
          archParts.push(
            { geo: p.cyl, color: 0x7c4a2a, pos: [tx, top + rb + 2.6, tz], scale: [1.9, 1.7, 1.9] },
            { geo: p.roofPyramid, color: 0x5b3320, pos: [tx, top + rb + 3.85, tz], scale: [2.1, 0.8, 2.1] }
          );
        }
        if (tall) { // antenna mast with a red beacon
          const mx2 = lx + (rr() * 2 - 1) * (w / 4), mz2 = lz + (rr() * 2 - 1) * (d / 4);
          archParts.push({ geo: p.cyl, color: 0x6b7280, pos: [mx2, top + rb + 4.25, mz2], scale: [0.18, 8.5, 0.18] });
          emissiveParts.push({ geo: p.box, color: 0xff2a2a, pos: [mx2, top + rb + 8.6, mz2], scale: [0.45, 0.45, 0.45] });
        }
      }
    }

    yield;
    if (buildingSlots.length > 0) {
      // per-chunk copy of the 24-vertex box so it can carry the per-building facade attribute
      const bGeo = this.buildingGeo.clone();
      const facade = new Float32Array(buildingSlots.length * 2);
      const instancedBuildings = new THREE.InstancedMesh(
        bGeo,
        this.buildingMat,
        buildingSlots.length
      );
      instancedBuildings.userData.disposeGeo = true;
      instancedBuildings.userData.isBuildings = true;
      instancedBuildings.castShadow = true;
      instancedBuildings.receiveShadow = true;

      for (let i = 0; i < buildingSlots.length; i++) {
        const b = buildingSlots[i];
        const foundation = 5.0;
        this.dummy.rotation.set(0, 0, 0);
        if (b.enter) {
          this.dummy.position.set(b.lx, b.baseY + GROUND_FLOOR_H, b.lz);
          this.dummy.scale.set(b.w, b.h - GROUND_FLOOR_H, b.d);
        } else {
          this.dummy.position.set(b.lx, b.baseY - foundation, b.lz);
          this.dummy.scale.set(b.w, b.h + foundation, b.d);
        }
        this.dummy.updateMatrix();
        instancedBuildings.setMatrixAt(i, this.dummy.matrix);
        // style: dark cyber towers lean to glass / fins, brick-tinted slots to residential, the rest is mixed
        const hs = Math.abs(Math.sin((worldX + b.lx) * 12.9898 + (worldZ + b.lz) * 78.233) * 43758.5453) % 1;
        let style = hs;
        if (b.r < 0.3) style = 0.2 + hs * 0.2 + (hs > 0.5 ? 0.6 : 0);              // glass or fins
        else if (b.r > 0.8 && b.g < 0.8) style = 0.6 + hs * 0.2;                   // warm brick tones -> brick
        else if (b.h < 9) style = hs < 0.5 ? 0.62 + hs * 0.3 : hs * 0.2;           // low blocks: brick / punched
        facade[i * 2] = Math.min(0.999, style);
        facade[i * 2 + 1] = b.enter ? -GROUND_FLOOR_H : 5.0;
        this.color.setRGB(b.r, b.g, b.b);
        instancedBuildings.setColorAt(i, this.color);
      }
      bGeo.setAttribute("aFacade", new THREE.InstancedBufferAttribute(facade, 2));
      instancedBuildings.instanceMatrix.needsUpdate = true;
      if (instancedBuildings.instanceColor)
        instancedBuildings.instanceColor.needsUpdate = true;
      group.add(instancedBuildings);
    }

    const lampConfigsAll = [
      { x: -24, z: -16, rotY: -Math.PI / 2, lightX: -26.5, lightZ: -16 },
      { x: -24, z:  16, rotY: -Math.PI / 2, lightX: -26.5, lightZ:  16 },
      { x:  24, z: -16, rotY:  Math.PI / 2, lightX:  26.5, lightZ: -16 },
      { x:  24, z:  16, rotY:  Math.PI / 2, lightX:  26.5, lightZ:  16 },
      { x: -16, z:  24, rotY: 0,            lightX: -16,   lightZ:  26.5 },
      { x:  16, z:  24, rotY: 0,            lightX:  16,   lightZ:  26.5 },
      { x: -16, z: -24, rotY: Math.PI,      lightX: -16,   lightZ: -26.5 },
      { x:  16, z: -24, rotY: Math.PI,      lightX:  16,   lightZ: -26.5 },
    ];

    // roads carry their own lamp posts now (RoadNetwork.addRoadsideUtilities); the old chunk-grid lamps only remain
    // in towns, whose streets are not part of the road network
    const lampConfigs = ["town", "alptown"].includes(district) ? lampConfigsAll : [];
    const lightPools = new THREE.InstancedMesh(this.lightPoolGeo, this.lightPoolMat, Math.max(1, lampConfigs.length));
    const lightCones = new THREE.InstancedMesh(this.lightConeGeo, this.lightConeMat, Math.max(1, lampConfigs.length));
    lightPools.count = lampConfigs.length;
    lightCones.count = lampConfigs.length;
    lightPools.visible = this.nightGlowVisible;
    lightCones.visible = this.nightGlowVisible;
    this.nightGlowMeshes.push(lightPools, lightCones);

    const worldLampList = [];
    const poleOK = (wx, wz) =>
      getTerrainHeight(wx, wz) > WORLD_BOUNDS.waterLevel + 0.6 && !this.roadNetwork.isNearCurvedRoad(wx, wz, 2.2);

    lampConfigs.forEach((cfg, i) => {
      const py = getTerrainHeight(worldX + cfg.x, worldZ + cfg.z);
      const ly = getTerrainHeight(worldX + cfg.lightX, worldZ + cfg.lightZ);
      const sin = Math.sin(cfg.rotY);
      const cos = Math.cos(cfg.rotY);
      const hasPole = poleOK(worldX + cfg.x, worldZ + cfg.z);

      if (hasPole) {
        archParts.push({ geo: p.pole, color: 0x2c323b, pos: [cfg.x, py + 3.4, cfg.z] });
        archParts.push({ geo: p.arm, color: 0x2c323b, pos: [cfg.x + sin * 1.2, py + 6.75, cfg.z + cos * 1.2], rot: [0, cfg.rotY, 0] });
        emissiveParts.push({ geo: p.lampHead, color: 0xfff3c4, pos: [cfg.x + sin * 2.3, py + 6.66, cfg.z + cos * 2.3], rot: [0, cfg.rotY, 0] });
      }

      // no pole -> no glow pool / cone / real light floating in mid-air
      const sc = hasPole ? 1 : 0;
      this.dummy.position.set(cfg.lightX, ly + 0.08, cfg.lightZ);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(sc, sc, sc);
      this.dummy.updateMatrix();
      lightPools.setMatrixAt(i, this.dummy.matrix);

      this.dummy.position.set(cfg.lightX, ly, cfg.lightZ);
      this.dummy.updateMatrix();
      lightCones.setMatrixAt(i, this.dummy.matrix);

      if (hasPole) worldLampList.push({ x: worldX + cfg.lightX, y: ly, z: worldZ + cfg.lightZ });
    });

    yield;
    // every upright prop no builder gave a collider to becomes solid (palm trunks, benches, bins, kiosks, planters...)
    this.roadPropsRemoved = (this.roadPropsRemoved || 0) + clearRoadProps([archParts, detailParts], colliders, worldX, worldZ, p, getTerrainHeight, this.roadNetwork);
    yield;
    autoSolidify([archParts, detailParts], colliders, worldX, worldZ, p, getTerrainHeight);
    const boundaries = yield* buildBoundaries(lifeCtx, lots, activitySpots, this.clearings);
    const a0 = archParts.length, d0 = detailParts.length;
    const dressing = yield* dressStreet(this, lifeCtx, district, terrainGeo, buildingSlots, activitySpots);
    if (dressing) {
      autoSolidify([archParts.slice(a0), detailParts.slice(d0)], colliders, worldX, worldZ, p, getTerrainHeight);
    }
    yield;
    solidifyRoofs([archParts, detailParts], colliders, worldX, worldZ, p, getTerrainHeight, PROPS);
    this.tins.place(key, tins, colliders);
    yield;
    this.holds.build(key, [archParts, detailParts], colliders, tins, worldX, worldZ, p.box, getTerrainHeight, PROPS); // before plant() empties the lists
    yield;
    this.plant(key, archParts, worldX, worldZ);
    this.plant(key, detailParts, worldX, worldZ);
    this.tins.ready(key);
    yield;

    // grass tufts scattered over the open ground of green districts
    {
      const grassCfg = { park: 1.0, hills: 0.9, forest: 0.8, grove: 0.5, jungle: 0.9, mountains: 0.6 }[district];
      if (grassCfg) {
        const rnd = this.seededRandom.bind(this);
        const gp = [];
        const N = Math.floor(430 * grassCfg);
        const half = this.chunkSize / 2;
        const rn = this.roadNetwork;
        for (let i = 0; i < N; i++) {
          if (i % 60 === 59) yield;
          const lx = (rnd(cx * 9301 + cz * 49297 + i * 13.17) - 0.5) * this.chunkSize;
          const lz = (rnd(cx * 7919 + cz * 31337 + i * 29.31 + 5.5) - 0.5) * this.chunkSize;
          const gx = worldX + lx, gz = worldZ + lz;
          const gy = getTerrainHeight(gx, gz);
          if (gy < WORLD_BOUNDS.waterLevel + 0.45 || isBeachAt(gx, gz)) continue;
          if (snowZone(gx, gz) > 0.35 && gy > 26) continue;
          if (rn.isNearCurvedRoad(gx, gz, 3.4)) continue;
          let blocked = false;
          for (let k = 0; k < buildingSlots.length && !blocked; k++) {
            const b = buildingSlots[k];
            if (Math.abs(lx - b.lx) < b.w / 2 + 1.5 && Math.abs(lz - b.lz) < b.d / 2 + 1.5) blocked = true;
          }
          for (let k = 0; k < colliders.length && !blocked; k++) {
            const c = colliders[k];
            if (gx > c.minX - 1.2 && gx < c.maxX + 1.2 && gz > c.minZ - 1.2 && gz < c.maxZ + 1.2) { blocked = true; break; }
          }
          if (blocked) continue;
          const r1 = rnd(i * 3.7 + cx * 1.3 + cz * 2.9), r2 = rnd(i * 5.1 + cx * 4.1 - cz * 1.7);
          const dry = Math.max(0, Math.sin(gx * 0.02 + Math.sin(gz * 0.017) * 2) * 0.5 + 0.1);
          const col = new THREE.Color().setRGB(0.80 + dry * 0.45 + r2 * 0.12, 0.98 - dry * 0.14 + r1 * 0.10, 0.62 + r2 * 0.08).getHex();
          const s = 0.55 + r1 * 0.75;
          gp.push({ geo: tuftGeometry(), color: col, pos: [lx, gy - 0.03, lz], rot: [0, r2 * 6.28, 0], scale: [s * 0.95, s * (0.7 + r2 * 0.5), s * 0.95] });
        }
        if (gp.length) {
          const m = new THREE.Mesh(mergeColoredParts(gp), this.foliage.grassMat);
          m.userData.disposeGeo = true; m.receiveShadow = true;
          group.add(m);
        }
      }
    }

    if (archParts.length > 0) {
      const archMesh = new THREE.Mesh(mergeColoredParts(archParts, 'wall'), this.archMat);
      // The themed towns use merged buildings instead of the usual tower instances.
      archMesh.castShadow = district === "town" || district === "alptown";
      archMesh.userData.disposeGeo = true;
      group.add(archMesh);
    }

    yield;
    let detailMesh = null;
    if (detailParts.length > 0) {
      detailMesh = new THREE.Mesh(mergeColoredParts(detailParts, 'wall'), this.archMat);
      detailMesh.userData.disposeGeo = true;
      detailMesh.visible = Math.abs(cx - playerCx) <= 1 && Math.abs(cz - playerCz) <= 1;
      group.add(detailMesh);
    }

    yield;
    if (emissiveParts.length > 0) {
      const neonMesh = new THREE.Mesh(mergeColoredParts(emissiveParts), this.lampMat);
      neonMesh.userData.disposeGeo = true;
      group.add(neonMesh);
    }

    group.add(lightPools, lightCones);
    if (posters.length) group.add(posterMesh(posters));

    this.scene.add(group);
    this.activeChunks.set(key, group);
    this.chunkColliders.set(key, colliders);
    this.chunkLamps.set(key, worldLampList);
    this.chunkMeta.set(key, { cx, cz, detailMesh, dressing, boundaries, counters: lifeCtx.counters });
    this.chunkInteriors.set(key, interiors);
    this.chunkActivities.set(key, activitySpots);
    if (buildingSlots.length > 0) {
      const binfo = { mesh: group.children.find((c) => c.isInstancedMesh && c.userData.isBuildings), slots: buildingSlots, group, worldX, worldZ };
      if (binfo.mesh) {
        this.chunkBuildings.set(key, binfo);
        this.destruction.restoreChunk(binfo, colliders);
      }
    }
  }

  getNearestStreetlights(px, pz, maxCount = 4) {
    const cx = Math.floor(px / this.chunkSize);
    const cz = Math.floor(pz / this.chunkSize);
    const candidates = [];

    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const list = this.chunkLamps.get(`${cx + dx},${cz + dz}`);
        if (!list) continue;
        for (let i = 0; i < list.length; i++) {
          const l = list[i];
          const ddx = l.x - px;
          const ddz = l.z - pz;
          candidates.push({ x: l.x, y: l.y, z: l.z, distSq: ddx * ddx + ddz * ddz });
        }
      }
    }

    // lamp posts that follow the roads (bucketed lazily by 36 m cells)
    const rl = this.roadNetwork?.roadLamps;
    if (rl && rl.length) {
      if (!this._rlGrid) {
        this._rlGrid = new Map();
        for (const l of rl) {
          const k = `${Math.floor(l.x / 36)},${Math.floor(l.z / 36)}`;
          let a = this._rlGrid.get(k);
          if (!a) this._rlGrid.set(k, (a = []));
          a.push(l);
        }
      }
      const gx = Math.floor(px / 36), gz = Math.floor(pz / 36);
      for (let dx = -2; dx <= 2; dx++) for (let dz = -2; dz <= 2; dz++) {
        const a = this._rlGrid.get(`${gx + dx},${gz + dz}`);
        if (!a) continue;
        for (const l of a) {
          if (l.dead) continue;
          const ddx = l.x - px, ddz = l.z - pz;
          candidates.push({ x: l.x, y: l.y, z: l.z, distSq: ddx * ddx + ddz * ddz });
        }
      }
    }

    candidates.sort((a, b) => a.distSq - b.distSq);
    return candidates.slice(0, maxCount);
  }

  // one instanced glow pool + light cone per road lamp (shares the night-fade materials with the chunk lamps)
  buildRoadLampGlow() {
    const rl = this.roadNetwork?.roadLamps;
    if (!rl || !rl.length || this._roadGlow) return;
    const pools = new THREE.InstancedMesh(this.lightPoolGeo, this.lightPoolMat, rl.length);
    const cones = new THREE.InstancedMesh(this.lightConeGeo, this.lightConeMat, rl.length);
    for (let i = 0; i < rl.length; i++) {
      this.dummy.position.set(rl[i].x, rl[i].y + 0.1, rl[i].z);
      this.dummy.rotation.set(0, 0, 0);
      this.dummy.scale.set(0.8, 1, 0.8);
      this.dummy.updateMatrix();
      pools.setMatrixAt(i, this.dummy.matrix);
      this.dummy.position.set(rl[i].x, rl[i].y, rl[i].z);
      this.dummy.scale.set(1, 1, 1);
      this.dummy.updateMatrix();
      cones.setMatrixAt(i, this.dummy.matrix);
    }
    pools.frustumCulled = false;
    cones.frustumCulled = false;
    pools.visible = this.nightGlowVisible;
    cones.visible = this.nightGlowVisible;
    this.nightGlowMeshes.push(pools, cones);
    this.scene.add(pools, cones);
    this._roadGlow = [pools, cones];
    const zero = new THREE.Matrix4().makeScale(0, 0, 0);
    this.roadNetwork.onLampDead = (lamp) => {
      pools.setMatrixAt(lamp.idx, zero); cones.setMatrixAt(lamp.idx, zero);
      pools.instanceMatrix.needsUpdate = true; cones.instanceMatrix.needsUpdate = true;
    };
  }

  // Highest walkable top (roof / crate / wall / platform) under (x,z) that the feet can reach this frame
  getSupportY(x, z, refY, step = 0.7, r = 0.2) {
    let best = -Infinity;
    const cx = Math.floor(x / this.chunkSize);
    const cz = Math.floor(z / this.chunkSize);
    const lim = refY + step;
    const test = (b) => {
      let t = b.top;
      if (t === undefined) return;
      if (b.roofH) t += b.roofH * Math.max(0, 1 - Math.max(Math.abs(x - (b.minX + b.maxX) / 2) / b.roofHx, Math.abs(z - (b.minZ + b.maxZ) / 2) / b.roofHz)); // pyramid roof: stand ON the slope, not inside it
      if (b.sheet) t = sheetTop(b, x, z);
      if (t > lim || t <= best) return;
      if (b.minY !== undefined && b.minY > refY + 1.8) return;
      if (x < b.minX - r || x > b.maxX + r || z < b.minZ - r || z > b.maxZ + r) return;
      best = t;
    };
    if (r <= 1.9) {
      const boxes = this._cellBoxes(x, z);
      for (let i = 0; i < boxes.length; i++) test(boxes[i]);
    } else for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const boxes = this.chunkColliders.get(`${cx + dx},${cz + dz}`);
        if (boxes) for (let i = 0; i < boxes.length; i++) test(boxes[i]);
      }
    }
    for (let i = 0; i < this.extraColliders.length; i++) test(this.extraColliders[i]);
    return best;
  }

  // 2D ray vs. the walkable-top colliders: nearest solid face ahead (for vault / mantle / climb / wall-run)
  rayBox(x, z, dx, dz, maxD, feetY) {
    const cx = Math.floor(x / this.chunkSize);
    const cz = Math.floor(z / this.chunkSize);
    let best = null;
    const test = (b) => {
      const up = b.up, top = up ? up.top : b.top;
      if (b.step) return;
      if (top === undefined || top <= feetY + 0.35) return;
      if (up && (feetY > b.maxY || (x > up.minX && x < up.maxX && z > up.minZ && z < up.maxZ))) return; // indoors it is only a wall
      if (b.minY !== undefined && b.minY > feetY + 1.9) return;
      let tmin = 0, tmax = maxD, nx = 0, nz = 0;
      // X slab
      if (Math.abs(dx) < 1e-6) { if (x < b.minX || x > b.maxX) return; }
      else {
        let t1 = (b.minX - x) / dx, t2 = (b.maxX - x) / dx, n = -Math.sign(dx);
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
        if (t1 > tmin) { tmin = t1; nx = n; nz = 0; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return;
      }
      if (Math.abs(dz) < 1e-6) { if (z < b.minZ || z > b.maxZ) return; }
      else {
        let t1 = (b.minZ - z) / dz, t2 = (b.maxZ - z) / dz, n = -Math.sign(dz);
        if (t1 > t2) { const tt = t1; t1 = t2; t2 = tt; }
        if (t1 > tmin) { tmin = t1; nz = n; nx = 0; }
        if (t2 < tmax) tmax = t2;
        if (tmin > tmax) return;
      }
      if (tmin > maxD || (b.sheet && !nx && !nz)) return; // under a tin sheet: nothing ahead
      if (!best || tmin < best.dist) best = { dist: tmin, out: tmax, nx, nz, top, box: up || b };
    };
    for (let ddx = -1; ddx <= 1; ddx++) {
      for (let ddz = -1; ddz <= 1; ddz++) {
        const boxes = this.chunkColliders.get(`${cx + ddx},${cz + ddz}`);
        if (boxes) for (let i = 0; i < boxes.length; i++) test(boxes[i]);
      }
    }
    for (let i = 0; i < this.extraColliders.length; i++) test(this.extraColliders[i]);
    return best;
  }

  _neighborBoxes(cx, cz) {
    const key = cx * 100003 + cz;
    const e = this._nbCache.get(key);
    if (e && e.ver === this._colVer) return e.lists;
    if (this._nbCache.size > 400) this._nbCache.clear();
    const lists = [];
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const boxes = this.chunkColliders.get(`${cx + dx},${cz + dz}`);
        if (boxes && boxes.length) lists.push(boxes);
      }
    }
    this._nbCache.set(key, { ver: this._colVer, lists });
    return lists;
  }

  // boxes that can touch an 8 m cell (AABB grown by 2 m), cached: a collision query then scans a handful of boxes
  // instead of every box of the 3x3 chunks around it (NPCs, traffic and the camera call this hundreds of times a frame)
  _cellBoxes(x, z) {
    const C = 8;
    const fx = Math.floor(x / C), fz = Math.floor(z / C);
    const key = fx * 100003 + fz;
    if (!this._cbCache) this._cbCache = new Map();
    const e = this._cbCache.get(key);
    if (e && e.ver === this._colVer) return e.list;
    if (this._cbCache.size > 4000) this._cbCache.clear();
    const x0 = fx * C - 2, x1 = fx * C + C + 2, z0 = fz * C - 2, z1 = fz * C + C + 2;
    const lists = this._neighborBoxes(Math.floor((fx * C + 4) / this.chunkSize), Math.floor((fz * C + 4) / this.chunkSize));
    const list = [];
    for (let li = 0; li < lists.length; li++) {
      const boxes = lists[li];
      for (let i = 0; i < boxes.length; i++) {
        const b = boxes[i];
        if (b.maxX < x0 || b.minX > x1 || b.maxZ < z0 || b.minZ > z1) continue;
        list.push(b);
      }
    }
    this._cbCache.set(key, { ver: this._colVer, list });
    return list;
  }

  // top height of whatever solid is at (x,z) for something standing at refY: -Infinity if nothing (used by vaulting)
  obstacleTop(x, z, refY, pad = 0.35) {
    let top = -Infinity;
    const boxes = this._cellBoxes(x, z);
    for (let i = 0; i < boxes.length; i++) {
      const b = boxes[i];
      if (b.sheet) continue;
      if (b.maxY !== undefined && refY > (b.top !== undefined ? b.top - 0.12 : b.maxY - 0.2)) continue;
      if (b.minY !== undefined && refY + 1.8 < b.minY) continue;
      if (x < b.minX - pad || x > b.maxX + pad || z < b.minZ - pad || z > b.maxZ + pad) continue;
      const t = b.top !== undefined ? b.top : b.maxY;
      if (t > top) top = t;
    }
    for (let i = 0; i < this.extraColliders.length; i++) {
      const b = this.extraColliders[i];
      if (b.step) continue;
      if (refY > (b.top !== undefined ? b.top - 0.12 : b.maxY - 0.2)) continue;
      if (x < b.minX - pad || x > b.maxX + pad || z < b.minZ - pad || z > b.maxZ + pad) continue;
      const t = b.top !== undefined ? b.top : b.maxY;
      if (t > top) top = t;
    }
    const rt = this.roadNetwork.wallTopAt(x, z, pad, refY);
    return rt > top ? rt : top;
  }

  /** Nearest free place around a point that is wedged between boxes (null if there is none within 7 m). */
  freeNear(x, z, r, refY) {
    for (let d = 0.8; d <= 7; d += 0.8) for (let k = 0; k < 12; k++) {
      const a = k * 0.5236 + d, q = x + Math.cos(a) * d, w = z + Math.sin(a) * d;
      if (!this.resolveCollision(q, w, r, refY).hit) return { x: q, z: w };
    }
    return null;
  }

  /** First visible triangle of the static world on the piece of a ray from `back` metres before p to `ahead` metres behind it. */
  traceVisible(p, d, back, ahead) {
    const A = this._trA || (this._trA = new THREE.Vector3()), B = this._trB || (this._trB = new THREE.Vector3()), inv = this._trM || (this._trM = new THREE.Matrix4());
    const cs = this.chunkSize, seen = new Set(), len = back + ahead;
    const bm = this._trN || (this._trN = new THREE.Matrix4()), im = this._trI || (this._trI = new THREE.Matrix4());
    let best = 1, n = null;
    const scan = (o, M) => {
      const g = o.geometry, P = g.attributes.position.array, I = g.index ? g.index.array : null, st = g.attributes.position.itemSize;
      inv.copy(M).invert();
      A.copy(p).addScaledVector(d, -back).applyMatrix4(inv); B.copy(p).addScaledVector(d, ahead).applyMatrix4(inv);
      const x0 = Math.min(A.x, B.x), x1 = Math.max(A.x, B.x), y0 = Math.min(A.y, B.y), y1 = Math.max(A.y, B.y), z0 = Math.min(A.z, B.z), z1 = Math.max(A.z, B.z);
      const bs = g.boundingSphere;
      if (!bs || (A.distanceTo(bs.center) < bs.radius + len)) {
        const dx = B.x - A.x, dy = B.y - A.y, dz = B.z - A.z, cnt = I ? I.length : P.length / st, dr = g.drawRange, i0 = dr.start, i1 = Math.min(cnt, dr.start + dr.count);
        for (let i = i0; i + 2 < i1; i += 3) {
          const a = (I ? I[i] : i) * st, b = (I ? I[i + 1] : i + 1) * st, c = (I ? I[i + 2] : i + 2) * st;
          const ax = P[a], bx = P[b], cx = P[c];
          if ((ax < x0 && bx < x0 && cx < x0) || (ax > x1 && bx > x1 && cx > x1)) continue;
          const az = P[a + 2], bz = P[b + 2], cz = P[c + 2];
          if ((az < z0 && bz < z0 && cz < z0) || (az > z1 && bz > z1 && cz > z1)) continue;
          const ay = P[a + 1], by = P[b + 1], cy = P[c + 1];
          if ((ay < y0 && by < y0 && cy < y0) || (ay > y1 && by > y1 && cy > y1)) continue;
          const e1x = bx - ax, e1y = by - ay, e1z = bz - az, e2x = cx - ax, e2y = cy - ay, e2z = cz - az;
          const hx = dy * e2z - dz * e2y, hy = dz * e2x - dx * e2z, hz = dx * e2y - dy * e2x, det = e1x * hx + e1y * hy + e1z * hz;
          if (Math.abs(det) < 1e-9) continue;
          const f = 1 / det, sx = A.x - ax, sy = A.y - ay, sz = A.z - az, u = f * (sx * hx + sy * hy + sz * hz);
          if (u < 0 || u > 1) continue;
          const qx = sy * e1z - sz * e1y, qy = sz * e1x - sx * e1z, qz = sx * e1y - sy * e1x, v = f * (dx * qx + dy * qy + dz * qz);
          if (v < 0 || u + v > 1) continue;
          const t = f * (e2x * qx + e2y * qy + e2z * qz);
          if (t < 0 || t >= best) continue;
          best = t; bm.copy(M); (n || (n = new THREE.Vector3())).set(e1y * e2z - e1z * e2y, e1z * e2x - e1x * e2z, e1x * e2y - e1y * e2x);
        }
      }
    };
    const visit = (o) => {
      if (!o.visible) return;
      if (o.isMesh && !o.isBatchedMesh && !o.userData.isGround && !o.userData.noStand && o.geometry.attributes.position && !o.geometry.attributes.position.isInterleavedBufferAttribute) {
        if (!o.isInstancedMesh) scan(o, o.matrixWorld);
        else if (o.count <= 80 && o.geometry.attributes.position.count < 400) // plain house blocks
          for (let i = 0; i < o.count; i++) { o.getMatrixAt(i, im); scan(o, im.premultiply(o.matrixWorld)); }
      }
      for (let i = 0; i < o.children.length; i++) visit(o.children[i]);
    };
    for (const s of [-1, 1]) for (const r of [-1, 1]) { // the chunk it is in, and a neighbour whose house reaches over the border
      const k = `${Math.floor((p.x + s * 5) / cs)},${Math.floor((p.z + r * 5) / cs)}`;
      if (seen.has(k)) continue;
      seen.add(k);
      const g = this.activeChunks.get(k);
      if (g) visit(g.group || g);
    }
    if (!n) return null;
    n.applyNormalMatrix(new THREE.Matrix3().getNormalMatrix(bm)).normalize();
    if (n.dot(d) > 0) n.negate();
    return { point: new THREE.Vector3().copy(p).addScaledVector(d, best * len - back), normal: n };
  }

  resolveCollision(x, z, radius = 1.55, refY = 0) {
    let newX = x;
    let newZ = z;
    let hit = false;
    const r2 = radius * radius;
    const one = [null];

    for (let pass = 0; pass < 2; pass++) {
      if (pass === 1 && !hit) break; // pass 2 only re-checks after something pushed us
      let lists;
      if (radius <= 1.95) { one[0] = this._cellBoxes(newX, newZ); lists = one; }
      else lists = this._neighborBoxes(Math.floor(newX / this.chunkSize), Math.floor(newZ / this.chunkSize));
      for (let li = 0; li < lists.length; li++) {
        const boxes = lists[li];
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          if (b.sheet) continue; // stood on or jumped against, never a wall
          if (b.maxY !== undefined && refY > (b.top !== undefined ? b.top - (b.low ? 0.5 : 0.12) : b.maxY - 0.2)) continue;
          if (b.minY !== undefined && refY + 1.8 < b.minY) continue;
          if (b.thin && this.camProbe) continue;
          const closestX = Math.max(b.minX, Math.min(newX, b.maxX));
          const closestZ = Math.max(b.minZ, Math.min(newZ, b.maxZ));
          const distX = newX - closestX;
          const distZ = newZ - closestZ;
          const distSq = distX * distX + distZ * distZ;

          if (distSq < r2) {
            hit = true;
            if (distSq < 1e-9) { // already inside the box: out through the nearest side
              const l = newX - b.minX, r = b.maxX - newX, n = newZ - b.minZ, f = b.maxZ - newZ, m = Math.min(l, r, n, f);
              if (m === l) newX = b.minX - radius; else if (m === r) newX = b.maxX + radius; else if (m === n) newZ = b.minZ - radius; else newZ = b.maxZ + radius;
              continue;
            }
            const dist = Math.sqrt(distSq) || 0.001;
            const overlap = radius - dist;
            newX += (distX / dist) * overlap;
            newZ += (distZ / dist) * overlap;
          }
        }
      }

      for (let i = 0; i < this.extraColliders.length; i++) {
        const b = this.extraColliders[i];
        if (b.step) continue; // stairs of a mission room: walked on, never bumped into
        if (refY > (b.top !== undefined ? b.top - 0.12 : b.maxY - 0.2)) continue;
        if (b.minY !== undefined && refY + 1.8 < b.minY) continue;
        const ex = Math.max(b.minX, Math.min(newX, b.maxX));
        const ez = Math.max(b.minZ, Math.min(newZ, b.maxZ));
        const ddx = newX - ex, ddz = newZ - ez;
        const dsq = ddx * ddx + ddz * ddz;
        if (dsq < r2) {
          hit = true;
          if (dsq < 1e-9) {
            const l = newX - b.minX, r = b.maxX - newX, n = newZ - b.minZ, f = b.maxZ - newZ, m = Math.min(l, r, n, f);
            if (m === l) newX = b.minX - radius; else if (m === r) newX = b.maxX + radius; else if (m === n) newZ = b.minZ - radius; else newZ = b.maxZ + radius;
            continue;
          }
          const dd = Math.sqrt(dsq) || 0.001;
          newX += (ddx / dd) * (radius - dd);
          newZ += (ddz / dd) * (radius - dd);
        }
      }

      const roadCol = this.roadNetwork.resolveRoadColliders(newX, newZ, radius, refY);
      if (roadCol.hit) {
        newX = roadCol.x;
        newZ = roadCol.z;
        hit = true;
      }
    }

    const bound = WORLD_BOUNDS.halfSize - 12;
    if (refY < 6 && (Math.abs(newX) > bound || Math.abs(newZ) > bound)) {
      newX = THREE.MathUtils.clamp(newX, -bound, bound);
      newZ = THREE.MathUtils.clamp(newZ, -bound, bound);
      hit = true;
    }

    return { x: newX, z: newZ, hit };
  }

  // Highest rooftop / top surface under (x,z) that an airborne player is currently above (for flight landing)
  getRoofY(x, z, refY) {
    const cx = Math.floor(x / this.chunkSize);
    const cz = Math.floor(z / this.chunkSize);
    let best = -Infinity;
    for (let dx = -1; dx <= 1; dx++) {
      for (let dz = -1; dz <= 1; dz++) {
        const boxes = this.chunkColliders.get(`${cx + dx},${cz + dz}`);
        if (!boxes) continue;
        for (let i = 0; i < boxes.length; i++) {
          const b = boxes[i];
          if (b.maxY === undefined || b.sheet) continue;
          if (x < b.minX || x > b.maxX || z < b.minZ || z > b.maxZ) continue;
          const top = b.maxY - 0.1;
          if (refY >= top - 2.5 && top > best) best = top;
        }
      }
    }
    return best;
  }

  getActiveColliders() {
    return this.chunkColliders;
  }

  destroy() {
    this.destruction?.destroy();
    this.roadNetwork?.destroy();
    delete window.__SURFACE_HEIGHT__;
    delete window.__BODY_FLOOR__;
    delete window.__DRAWN_TOP__;
    delete window.__ROAD_NETWORK__;
    this.scene.remove(this.interiorLight, this.oceanMesh);
    this.oceanGeo.dispose();
    this.oceanMat.dispose();

    for (const group of this.activeChunks.values()) {
      this.scene.remove(group);
      group.traverse((child) => {
        if (child.userData.disposeGeo && child.geometry)
          child.geometry.dispose();
        if (child.isInstancedMesh) child.dispose();
      });
    }
    this.activeChunks.clear();
    this.chunkColliders.clear();
    this.chunkLamps.clear();
    this.chunkMeta.clear();
    this.chunkInteriors.clear();
    this.chunkVendors.clear();
    this.chunkActivities.clear();
    this.nightGlowMeshes.length = 0;

    this.groundMat.dispose();
    this.buildingGeo.dispose();
    this.buildingMat.dispose();
    this.archMat.dispose();
    this.trees.dispose(); this.grass.dispose(); this.props.dispose(); this.foliage.grassMat.map?.dispose(); this.foliage.grassMat.dispose();
    this.lampMat.dispose();
    this.lightPoolGeo.dispose();
    this.lightPoolMat.dispose();
    this.lightConeGeo.dispose();
    this.lightConeMat.dispose();
    Object.values(this.prims).forEach((g) => g.dispose());
  }
}
