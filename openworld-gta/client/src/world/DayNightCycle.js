import { inRangpur } from './maps/BayMap';
import * as THREE from 'three';
import { GFX } from '../engine/GfxShared';
import { SkyDome } from './SkyDome';
import { advanceClock } from './DayClock';

const col = (h) => new THREE.Color(h);
// [sun height, horizon, zenith]
const SKY = [
  [-0.26, col(0x131d36), col(0x060b19)],
  [-0.13, col(0x54536e), col(0x141d3c)],
  [-0.02, col(0xcf8a62), col(0x34496f)],
  [0.09, col(0xecb47e), col(0x466a98)],
  [0.24, col(0xd6d2c4), col(0x3f78b0)],
  [0.46, col(0xa3c3dc), col(0x1f58ac)],
];

export class DayNightCycle {
  constructor(scene, sunLight, hemiLight, chunkManager, car) {
    this.scene = scene;
    this.sunLight = sunLight;
    this.hemiLight = hemiLight;
    this.chunkManager = chunkManager;
    this.car = car;

    // 0.65 = GTA V Golden Afternoon (long dramatic building shadows immediately on boot!)
    this.time = 0.65;
    this.cycleSpeed = 0.0011;
    this.nightFactor = 0;

    this.skyDome = new SkyDome(this.scene);
    this.dayZenith = new THREE.Color(0x1d4ed8);
    this.sunsetZenith = new THREE.Color(0x312e81);
    this.nightZenith = new THREE.Color(0x03060f);
    this.curZenith = new THREE.Color();
    this.sunDir = new THREE.Vector3();

    this.daySky = new THREE.Color(0x87ceeb);
    this.sunsetSky = new THREE.Color(0xff844b);
    this.nightSky = new THREE.Color(0x0c1426);
    this.lightningColor = new THREE.Color(0xdbeafe);
    this.currentSky = new THREE.Color();

    this.sunColorDay = new THREE.Color(0xfff1d6);
    this.sunColorGolden = new THREE.Color(0xffb066); // low sun: long golden light
    this._sunCol = new THREE.Color();
    this.dayHemiGroundWarm = new THREE.Color(0x4a3b2c); // sunlit ground bouncing warm light into the shadows
    this.moonColorNight = new THREE.Color(0x7fa6e8);

    this.dayHemiSky = new THREE.Color(0xddeeff);
    this.nightHemiSky = new THREE.Color(0x44608f);
    this.dayHemiGround = new THREE.Color(0x2a2a2a);
    this.nightHemiGround = new THREE.Color(0x1a1f2e);

    // 4 High-Impact Pooled Street PointLights snapped to the 4 nearest lamps
    this.streetLights = [];
    for (let i = 0; i < 4; i++) {
      const light = new THREE.PointLight(0xffc978, 0, 38, 1.35);
      light.position.set(0, -20, 0);
      this.scene.add(light);
      this.streetLights.push(light);
    }
  }

  setTime(normTime) {
    this.time = ((normTime % 1) + 1) % 1;
  }

  getClockString() {
    const totalMins = Math.floor(this.time * 24 * 60);
    const hrs = Math.floor(totalMins / 60) % 24;
    const mins = totalMins % 60;
    return `${String(hrs).padStart(2, '0')}:${String(mins).padStart(2, '0')}`;
  }

  update(delta, playerX, playerZ, fastForward = false, weatherState = null) {
    const mult = fastForward ? 60 : 1;
    this.time = advanceClock(this.time, this.cycleSpeed * mult * delta);

    const angle = (this.time - 0.25) * Math.PI * 2;
    const sunHeight = Math.sin(angle);
    const sunDist = 90;

    const dayFactor = THREE.MathUtils.clamp((sunHeight + 0.1) / 0.4, 0, 1);
    const nightFactor = 1 - dayFactor;
    this.nightFactor = nightFactor;

    const lightY = dayFactor > 0.05 ? Math.max(sunHeight * sunDist, 14) : 65;
    const lightX = dayFactor > 0.05 ? playerX + Math.cos(angle) * sunDist : playerX - 45;
    this.sunLight.position.set(lightX, lightY, playerZ + 40);
    this.sunLight.target.position.set(playerX, 0, playerZ);
    this.sunLight.target.updateMatrixWorld();
    // Far back along the same line: a tower 200 m away must be between this light and the player, or its shadow is missing
    // around the player, exists beyond the near shadow map, and so seems to run ahead of the car.
    this.sunLight.position.sub(this.sunLight.target.position).setLength(330).add(this.sunLight.target.position);
    // sun colour follows its elevation: golden near the horizon, warm white at noon
    this._sunCol.lerpColors(this.sunColorGolden, this.sunColorDay, THREE.MathUtils.smoothstep(sunHeight, 0.06, 0.6));
    this.sunLight.color.lerpColors(this.moonColorNight, this._sunCol, dayFactor);

    // sky keyframes by sun height: blue day, pale gold, sunset, blue hour, night
    {
      let i = SKY.length - 2;
      while (i > 0 && sunHeight < SKY[i][0]) i--;
      const A = SKY[i], B = SKY[i + 1], t = THREE.MathUtils.smoothstep(sunHeight, A[0], B[0]);
      this.currentSky.lerpColors(A[1], B[1], t);
      this.curZenith.lerpColors(A[2], B[2], t);
    }

    let sunMult = 1.0;
    let lightning = 0.0;
    const haze = weatherState ? 1 - THREE.MathUtils.smoothstep(weatherState.fogFar, 75, 170) : 0; // how far up the fog swallows the sky
    if (weatherState) {
      sunMult = weatherState.sunMult;
      lightning = (weatherState.lightningFlash || 0) ** 2;
      if (lightning && weatherState.strike) this.skyDome.uniforms.uStrike.value.copy(weatherState.strike);

      if (weatherState.skyDarken > 0.01) {
        this.currentSky.lerp(weatherState.skyTint, weatherState.skyDarken * (0.4 + dayFactor * 0.6));
        this.curZenith.lerp(weatherState.skyTint, weatherState.skyDarken * 0.75);
      }
      // under rain clouds and in fog the air is grey, not blue
      const grey = Math.max(weatherState.rain * 0.8, haze * 0.8);
      if (grey > 0.01) {
        const S = this.currentSky, l = S.r * 0.3 + S.g * 0.59 + S.b * 0.11;
        S.setRGB(S.r + (l * 0.96 - S.r) * grey, S.g + (l - S.g) * grey, S.b + (l * 1.07 - S.b) * grey);
      }
      if (lightning > 0.01) {
        this.currentSky.lerp(this.lightningColor, lightning * 0.32);
        this.curZenith.lerp(this.lightningColor, lightning * 0.24);
      }
      this.scene.fog.near = weatherState.fogNear;
      this.scene.fog.far = weatherState.fogFar;
    }
    if (weatherState) {
      // dawn mist / dusk haze: the air gets thicker around sunrise and sunset, which also hides far pop-in
      const mist = Math.max(0, 1 - Math.abs(sunHeight) / 0.32);
      this.scene.fog.far *= 1 - 0.32 * mist;
      this.scene.fog.near *= 1 - 0.35 * mist;
    }

    this.scene.background.copy(this.currentSky);
    this.scene.fog.color.copy(this.currentSky);

    // Sync Procedural Sky Dome (Zenith gradient + Sun disc + Night stars)
    this.sunDir.set(Math.cos(angle), Math.max(-0.2, sunHeight), 0.42);
    this.sunStrength = dayFactor * sunMult * (sunHeight > 0 ? 1 : 0);
    this.skyDome.setCloudCover(Math.min(1, 0.12 + (weatherState?.cloudOpacity ?? 0.28) * 0.9));
    this.skyDome.setDeck(Math.max(haze, THREE.MathUtils.smoothstep(weatherState?.cloudOpacity ?? 0, 0.6, 0.9)), THREE.MathUtils.smoothstep(weatherState?.skyDarken ?? 0, 0.2, 0.64), haze * (1 - (weatherState?.rain || 0) * 0.75), lightning);
    this.skyDome.update(
      { x: playerX, y: 0, z: playerZ },
      {
        topColor: this.curZenith,
        horizonColor: this.currentSky,
        sunDir: this.sunDir,
        sunColor: this.sunLight.color,
        sunStrength: dayFactor * sunMult,
        starFactor:
          (1 - THREE.MathUtils.smoothstep(sunHeight, -0.2, -0.04)) *
          (1 - (weatherState?.rain || 0)) *
          (1 - (weatherState?.skyDarken || 0) * 0.7),
      }
    );

    // Modulate IBL car/window reflections naturally across day, storm & night
    // day light balance comes from GFX.look (sun vs ambient decides how deep shadows / contrast read)
    const L = GFX.look;
    this.scene.environmentIntensity = 0.26 + dayFactor * 0.86 * sunMult * L.env;

    const moonFloor = nightFactor * 0.40; // moonlight: a cool key light, not a flat blue wash
    this.sunLight.color.lerp(this.lightningColor, lightning);
    this.sunLight.intensity = (dayFactor * 1.65 * L.sun + moonFloor) * sunMult + lightning * 1.65;
    this.hemiLight.intensity = (0.44 + dayFactor * 0.50) * (0.62 + sunMult * 0.38) * (1 + (L.hemi - 1) * dayFactor) + lightning * 1.2;
    this.hemiLight.color.lerpColors(this.nightHemiSky, this.dayHemiSky, dayFactor).lerp(this.lightningColor, lightning);
    this.hemiLight.groundColor.lerpColors(this.nightHemiGround, this.dayHemiGroundWarm, dayFactor);

    const lampFactor = Math.max(nightFactor, weatherState ? weatherState.rain * 0.75 : 0);
    this.chunkManager.buildingMat.emissiveIntensity = lampFactor * 2.5; // lit windows pop against a darker city
    this.chunkManager.lampMat.emissiveIntensity = 0.25 + lampFactor * 4.8;
    this.chunkManager.lightPoolMat.opacity = lampFactor * 0.92;
    this.chunkManager.lightConeMat.opacity = lampFactor * 0.34;
    this.chunkManager.setNightGlowVisible(lampFactor > 0.06);

    this.car.setHeadlights(lampFactor > 0.32);

    // The lamps stay "visible" all day: a changing light count would need a second copy of every shader in the game.
    // A lamp with intensity 0 costs one uniform branch per draw (see ShaderPatch).
    const cap = this.lightCap ?? this.streetLights.length;
    if (lampFactor > 0.05) {
      const nearest = this.chunkManager.getNearestStreetlights(playerX, playerZ, this.streetLights.length);
      const intensity = lampFactor * 150; // warm pools of light on the street
      for (let i = 0; i < this.streetLights.length; i++) {
        const lamp = nearest[i];
        if (lamp && i < cap) {
          this.streetLights[i].position.set(lamp.x, (lamp.y || 0) + 5.8, lamp.z);
          const oldCity = inRangpur(lamp.x, lamp.z);
          // A stable mixture of amber sodium lamps and cooler LEDs, even as the pool is reassigned.
          const warm = oldCity || ((Math.round(lamp.x) ^ Math.round(lamp.z)) & 2);
          this.streetLights[i].color.setHex(oldCity ? 0xffb465 : warm ? 0xffce8c : 0xd5e7ff);
          this.streetLights[i].intensity = intensity * (oldCity ? 0.4 : warm ? 1 : 0.84);
        } else {
          this.streetLights[i].intensity = 0;
        }
      }
    } else {
      for (let i = 0; i < this.streetLights.length; i++) {
        this.streetLights[i].intensity = 0;
      }
    }
  }
}




// import * as THREE from "three";
// import { SkyDome } from "./SkyDome";

// export class DayNightCycle {
//   constructor(scene, sunLight, hemiLight, chunkManager, car) {
//     this.scene = scene;
//     this.sunLight = sunLight;
//     this.hemiLight = hemiLight;
//     this.chunkManager = chunkManager;
//     this.car = car;

//     this.time = 0.42; // 10:05 AM
//     this.cycleSpeed = 0.0011; // ~15 real mins per 24h cycle (hold T to fast-forward)
//     this.nightFactor = 0;

//     this.daySky = new THREE.Color(0x87ceeb);
//     this.sunsetSky = new THREE.Color(0xff7b47);
//     this.nightSky = new THREE.Color(0x131d36); // Rich deep twilight blue (never pitch-black!)
//     this.lightningColor = new THREE.Color(0xdbeafe);
//     this.currentSky = new THREE.Color();

//     this.sunColorDay = new THREE.Color(0xfff5e6);
//     this.moonColorNight = new THREE.Color(0x8bb4f0);

//     this.dayHemiSky = new THREE.Color(0xddeeff);
//     this.nightHemiSky = new THREE.Color(0x6482b8);
//     this.dayHemiGround = new THREE.Color(0x2a2a2a);
//     this.nightHemiGround = new THREE.Color(0x2c3244);

//     this.skyDome = new SkyDome(this.scene);
//     this.dayZenith = new THREE.Color(0x1d4ed8);
//     this.sunsetZenith = new THREE.Color(0x312e81);
//     this.nightZenith = new THREE.Color(0x060b19);
//     this.curZenith = new THREE.Color();
//     this.sunDir = new THREE.Vector3();

//     // 4 High-Impact Pooled Street PointLights snapped to the 4 nearest lamps around the player
//     this.streetLights = [];
//     for (let i = 0; i < 4; i++) {
//       const light = new THREE.PointLight(0xffc978, 0, 38, 1.35);
//       light.position.set(0, -20, 0);
//       this.scene.add(light);
//       this.streetLights.push(light);
//     }
//   }

//   setTime(normTime) {
//     this.time = ((normTime % 1) + 1) % 1;
//   }

//   getClockString() {
//     const totalMins = Math.floor(this.time * 24 * 60);
//     const hrs = Math.floor(totalMins / 60) % 24;
//     const mins = totalMins % 60;
//     return `${String(hrs).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
//   }

//   update(delta, playerX, playerZ, fastForward = false, weatherState = null) {
//     const mult = fastForward ? 60 : 1;
//     this.time = (this.time + this.cycleSpeed * mult * delta) % 1;

//     const angle = (this.time - 0.25) * Math.PI * 2;
//     const sunHeight = Math.sin(angle);
//     const sunDist = 90;

//     const dayFactor = THREE.MathUtils.clamp((sunHeight + 0.1) / 0.4, 0, 1);
//     const nightFactor = 1 - dayFactor;
//     this.nightFactor = nightFactor;

//     // During night, directional light smoothly shifts to an angled high Moonlight so roads & hills stay clear!
//     const lightY = dayFactor > 0.05 ? Math.max(sunHeight * sunDist, 14) : 65;
//     const lightX =
//       dayFactor > 0.05 ? playerX + Math.cos(angle) * sunDist : playerX - 45;
//     this.sunLight.position.set(lightX, lightY, playerZ + 40);
//     this.sunLight.target.position.set(playerX, 0, playerZ);
//     this.sunLight.target.updateMatrixWorld();
//     this.sunLight.color.lerpColors(
//       this.moonColorNight,
//       this.sunColorDay,
//       dayFactor,
//     );

//     if (sunHeight > 0.2) {
//       this.currentSky.copy(this.daySky);
//     } else if (sunHeight > -0.15) {
//       const t = (sunHeight + 0.15) / 0.35;
//       if (t < 0.5)
//         this.currentSky.lerpColors(this.nightSky, this.sunsetSky, t * 2);
//       else
//         this.currentSky.lerpColors(this.sunsetSky, this.daySky, (t - 0.5) * 2);
//     } else {
//       this.currentSky.copy(this.nightSky);
//     }

//     let sunMult = 1.0;
//     let lightning = 0.0;
//     if (weatherState) {
//       sunMult = weatherState.sunMult;
//       lightning = weatherState.lightningFlash || 0;

//       if (weatherState.skyDarken > 0.01) {
//         this.currentSky.lerp(
//           weatherState.skyTint,
//           weatherState.skyDarken * (0.4 + dayFactor * 0.6),
//         );
//       }
//       if (lightning > 0.01) {
//         this.currentSky.lerp(this.lightningColor, lightning * 0.72);
//       }
//       this.scene.fog.near = weatherState.fogNear;
//       this.scene.fog.far = weatherState.fogFar;
//     }

//     this.scene.background.copy(this.currentSky);
//     this.scene.fog.color.copy(this.currentSky);

//     // Sync Procedural Sky Dome (Zenith gradient + Sun disc + Stars!)
//     if (sunHeight > 0.2) this.curZenith.copy(this.dayZenith);
//     else if (sunHeight > -0.15) {
//       const t = (sunHeight + 0.15) / 0.35;
//       if (t < 0.5)
//         this.curZenith.lerpColors(this.nightZenith, this.sunsetZenith, t * 2);
//       else
//         this.curZenith.lerpColors(
//           this.sunsetZenith,
//           this.dayZenith,
//           (t - 0.5) * 2,
//         );
//     } else this.curZenith.copy(this.nightZenith);

//     if (weatherState && weatherState.skyDarken > 0.01) {
//       this.curZenith.lerp(weatherState.skyTint, weatherState.skyDarken * 0.75);
//     }
//     this.sunDir.set(Math.cos(angle), Math.max(-0.2, sunHeight), 0.42);
//     this.skyDome.update(
//       { x: playerX, y: 0, z: playerZ },
//       {
//         topColor: this.curZenith,
//         horizonColor: this.currentSky,
//         sunDir: this.sunDir,
//         sunColor: this.sunLight.color,
//         sunStrength: dayFactor * sunMult,
//         starFactor:
//           nightFactor *
//           (1 - (weatherState?.rain || 0)) *
//           (1 - (weatherState?.skyDarken || 0) * 0.7),
//       },
//     );
//     // Dim environment reflections naturally at night so cars don't glow unnaturally
//     this.scene.environmentIntensity = 0.28 + dayFactor * 0.78 * sunMult;

//     // Bright daylight sun -> crisp silvery Moonlight (0.42) at night!
//     const moonFloor = nightFactor * 0.42;
//     this.sunLight.intensity =
//       (dayFactor * 1.5 + moonFloor) * sunMult + lightning * 2.8;
//     this.hemiLight.intensity =
//       (0.56 + dayFactor * 0.3) * (0.62 + sunMult * 0.38) + lightning * 1.2;
//     this.hemiLight.color.lerpColors(
//       this.nightHemiSky,
//       this.dayHemiSky,
//       dayFactor,
//     );
//     this.hemiLight.groundColor.lerpColors(
//       this.nightHemiGround,
//       this.dayHemiGround,
//       dayFactor,
//     );

//     // Streetlights, Neon Signs & Road Light Pools glow strongly at night & during storms!
//     const lampFactor = Math.max(
//       nightFactor,
//       weatherState ? weatherState.rain * 0.75 : 0,
//     );
//     this.chunkManager.buildingMat.emissiveIntensity = lampFactor * 1.85;
//     this.chunkManager.lampMat.emissiveIntensity = 0.25 + lampFactor * 3.4;
//     this.chunkManager.lightPoolMat.opacity = lampFactor * 0.92;
//     this.chunkManager.lightConeMat.opacity = lampFactor * 0.34;
//     this.chunkManager.setNightGlowVisible(lampFactor > 0.06);

//     this.car.setHeadlights(lampFactor > 0.32);

//     if (lampFactor > 0.05) {
//       const nearest = this.chunkManager.getNearestStreetlights(
//         playerX,
//         playerZ,
//         this.streetLights.length,
//       );
//       const intensity = lampFactor * 95;
//       for (let i = 0; i < this.streetLights.length; i++) {
//         const lamp = nearest[i];
//         if (lamp && i < cap) {
//           this.streetLights[i].position.set(
//             lamp.x,
//             (lamp.y || 0) + 5.8,
//             lamp.z,
//           );
//           this.streetLights[i].intensity = intensity;
//         } else {
//           this.streetLights[i].intensity = 0;
//         }
//       }
//     } else {
//       for (let i = 0; i < this.streetLights.length; i++) {
//         this.streetLights[i].intensity = 0;
//       }
//     }
//   }
// }
