import * as THREE from 'three';

export const WEATHER_CONFIGS = {
  sunny: {
    label: 'SUNNY',
    fogNear: 95, fogFar: 275,
    sunMult: 1.0, skyDarken: 0.0, skyTint: 0x87ceeb,
    rain: 0.0, wind: 0.2, cloudOpacity: 0.28, cloudColor: 0xffffff,
    roadRoughness: 0.90, lightning: false,
  },
  cloudy: {
    label: 'CLOUDY',
    fogNear: 75, fogFar: 225,
    sunMult: 0.78, skyDarken: 0.16, skyTint: 0x7b93b0,
    rain: 0.0, wind: 0.45, cloudOpacity: 0.72, cloudColor: 0xdbe4ef,
    roadRoughness: 0.85, lightning: false,
  },
  mist: {
    label: 'MIST',
    fogNear: 28, fogFar: 125,
    sunMult: 0.72, skyDarken: 0.16, skyTint: 0xcbd5e1,
    rain: 0.0, wind: 0.15, cloudOpacity: 0.52, cloudColor: 0xe2e8f0,
    roadRoughness: 0.74, lightning: false,
  },
  fog: {
    label: 'DENSE FOG',
    fogNear: 12, fogFar: 66,
    sunMult: 0.48, skyDarken: 0.24, skyTint: 0x94a3b8,
    rain: 0.0, wind: 0.1, cloudOpacity: 0.86, cloudColor: 0xcbd5e1,
    roadRoughness: 0.68, lightning: false,
  },
  rain: {
    label: 'RAIN',
    fogNear: 30, fogFar: 135,
    sunMult: 0.42, skyDarken: 0.44, skyTint: 0x475569,
    rain: 0.72, wind: 0.9, cloudOpacity: 0.90, cloudColor: 0x64748b,
    roadRoughness: 0.30, lightning: false,
  },
  storm: {
    label: 'THUNDERSTORM',
    fogNear: 18, fogFar: 92,
    sunMult: 0.24, skyDarken: 0.64, skyTint: 0x1e293b,
    rain: 1.0, wind: 2.2, cloudOpacity: 0.95, cloudColor: 0x334155,
    roadRoughness: 0.20, lightning: true,
  },
};

const WEATHER_ORDER = ['sunny', 'cloudy', 'mist', 'rain', 'storm', 'fog'];

export class WeatherSystem {
  constructor(scene, chunkManager) {
    this.scene = scene;
    this.chunkManager = chunkManager;
    this.cloudTick = 0;

    this.currentId = 'sunny';
    this.targetId = 'sunny';
    this.autoChangeTimer = 180;

    this.state = {
      fogNear: 95,
      fogFar: 275,
      sunMult: 1.0,
      skyDarken: 0.0,
      skyTint: new THREE.Color(0x87ceeb),
      rain: 0.0,
      wind: 0.2,
      cloudOpacity: 0.28,
      cloudColor: new THREE.Color(0xffffff),
      roadRoughness: 0.90,
      lightningFlash: 0.0,
      strike: new THREE.Vector3(0, -1, 0), // horizontal direction and bolt seed
    };

    this.targetTintColor = new THREE.Color(0x87ceeb);
    this.targetCloudColor = new THREE.Color(0xffffff);
    this.lightningTimer = 4.5;

    this.dummy = new THREE.Object3D();
    this.initRain();
    this.initClouds();
  }

  initRain() {
    this.rainCount = 300;
    const rainGeo = new THREE.BoxGeometry(0.014, 0.84, 0.014);
    this.rainMat = new THREE.MeshBasicMaterial({
      color: 0xb8dcff,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    // a drop right in front of the lens would be a thick white bar: leave those out
    this.rainMat.onBeforeCompile = (sh) => {
      sh.vertexShader = sh.vertexShader
        .replace("#include <common>", "#include <common>\nvarying float rainFade, rainHeight;")
        .replace("#include <project_vertex>", `#include <project_vertex>
          rainHeight = position.y / 0.42;
          rainFade = smoothstep(2.6, 6.0, -mvPosition.z) * (1.0 - smoothstep(19.0, 32.0, -mvPosition.z));`);
      sh.fragmentShader = sh.fragmentShader
        .replace("#include <common>", "#include <common>\nvarying float rainFade, rainHeight;")
        .replace("#include <color_fragment>", `#include <color_fragment>
          diffuseColor.a *= rainFade * (1.0 - abs(rainHeight));`);
    };
    this.rainMesh = new THREE.InstancedMesh(rainGeo, this.rainMat, this.rainCount);
    this.rainMesh.frustumCulled = false;
    this.rainMesh.visible = false;

    this.drops = [];
    for (let i = 0; i < this.rainCount; i++) {
      this.drops.push({
        ox: (Math.random() - 0.5) * 48,
        y: Math.random() * 24,
        oz: (Math.random() - 0.5) * 48,
        speed: 32 + Math.random() * 14,
      });
    }
    this.scene.add(this.rainMesh);
  }

  initClouds() {
    this.cloudCount = 24;
    const cloudGeo = new THREE.DodecahedronGeometry(1, 1);
    this.cloudMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.28,
      fog: true,
    });
    this.cloudMesh = new THREE.InstancedMesh(cloudGeo, this.cloudMat, this.cloudCount);
    this.cloudMesh.frustumCulled = false;
    this.cloudMesh.visible = false; // the sky shader draws soft clouds now (these flat polygons looked cut-out)

    this.clouds = [];
    for (let i = 0; i < this.cloudCount; i++) {
      this.clouds.push({
        ox: (Math.random() - 0.5) * 280,
        y: 82 + Math.random() * 18,
        oz: (Math.random() - 0.5) * 280,
        sx: 18 + Math.random() * 24,
        sy: 4 + Math.random() * 4,
        sz: 14 + Math.random() * 20,
        speed: 1.5 + Math.random() * 2.5,
      });
    }
    this.scene.add(this.cloudMesh);
  }

  setWeather(weatherId) {
    if (!WEATHER_CONFIGS[weatherId]) return false;
    this.targetId = weatherId;
    this.currentId = weatherId;
    this.autoChangeTimer = 210;
    return true;
  }

  cycleWeather() {
    const idx = WEATHER_ORDER.indexOf(this.targetId);
    const next = WEATHER_ORDER[(idx + 1) % WEATHER_ORDER.length];
    this.setWeather(next);
    return WEATHER_CONFIGS[next].label;
  }

  getLabel() {
    return WEATHER_CONFIGS[this.targetId]?.label || 'SUNNY';
  }

  update(delta, playerPos, nightFactor = 0) {
    this.autoChangeTimer -= delta;
    if (this.autoChangeTimer <= 0) {
      const nextId = WEATHER_ORDER[Math.floor(Math.random() * WEATHER_ORDER.length)];
      this.setWeather(nextId);
    }

    const cfg = WEATHER_CONFIGS[this.targetId];
    const k = 1 - Math.exp(-0.55 * delta);

    this.state.fogNear = THREE.MathUtils.lerp(this.state.fogNear, cfg.fogNear, k);
    this.state.fogFar = THREE.MathUtils.lerp(this.state.fogFar, cfg.fogFar, k);
    this.state.sunMult = THREE.MathUtils.lerp(this.state.sunMult, cfg.sunMult, k);
    this.state.skyDarken = THREE.MathUtils.lerp(this.state.skyDarken, cfg.skyDarken, k);
    this.state.rain = THREE.MathUtils.lerp(this.state.rain, cfg.rain, k);
    this.state.wind = THREE.MathUtils.lerp(this.state.wind, cfg.wind, k);
    this.state.cloudOpacity = THREE.MathUtils.lerp(this.state.cloudOpacity, cfg.cloudOpacity, k);
    this.state.roadRoughness = THREE.MathUtils.lerp(this.state.roadRoughness, cfg.roadRoughness, k);

    this.targetTintColor.setHex(cfg.skyTint);
    this.state.skyTint.lerp(this.targetTintColor, k);

    this.targetCloudColor.setHex(cfg.cloudColor);
    if (nightFactor > 0.1) this.targetCloudColor.multiplyScalar(1 - nightFactor * 0.72);
    this.state.cloudColor.lerp(this.targetCloudColor, k);

    if (this.chunkManager && this.chunkManager.groundMat) {
      // open ground stays matte when dry (a low roughness mirrored the bright sky: pavements looked like snow); wet = glossier
      this.chunkManager.groundMat.roughness = 0.94 - this.state.rain * 0.4;
      this.chunkManager.groundMat.metalness = 0.06 + this.state.rain * 0.24;
    }

    this.state.lightningFlash = Math.max(0, this.state.lightningFlash - delta * 3.6);
    if (cfg.lightning && this.state.rain > 0.65) {
      this.lightningTimer -= delta;
      if (this.lightningTimer <= 0) {
        const angle = Math.random() * Math.PI * 2;
        this.state.strike.set(Math.sin(angle), Math.cos(angle), Math.random() * 91);
        this.state.lightningFlash = 1;
        this.lightningTimer = 5 + Math.random() * 8;
      }
    }

    this.cloudMat.opacity = this.state.cloudOpacity * (1 - nightFactor * 0.25);
    this.cloudMat.color.copy(this.state.cloudColor);
    if (this.state.lightningFlash > 0.2) {
      this.cloudMat.color.offsetHSL(0, 0, this.state.lightningFlash * 0.45);
    }

    this.cloudTick++;
    if (this.cloudTick === 1 || this.cloudTick % 2 === 0) {
      const cDelta = this.cloudTick === 1 ? delta : delta * 2;
      const windDrift = this.state.wind * 3.5;
      for (let i = 0; i < this.cloudCount; i++) {
        const c = this.clouds[i];
        c.ox += (c.speed + windDrift) * cDelta;
        if (c.ox > 140) c.ox = -140;

        this.dummy.position.set(playerPos.x + c.ox, c.y, playerPos.z + c.oz);
        this.dummy.rotation.set(0, i * 0.6, 0);
        this.dummy.scale.set(c.sx, c.sy, c.sz);
        this.dummy.updateMatrix();
        this.cloudMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.cloudMesh.instanceMatrix.needsUpdate = true;
    }

    if (this.state.rain > 0.03) {
      this.rainMesh.visible = true;
      this.rainMat.opacity = this.state.rain * 0.45;
      const windX = this.state.wind * 5.2;
      const slantZ = Math.atan2(windX, 38);
      const minRainY = (playerPos.y || 0) - 2;

      for (let i = 0; i < this.rainCount; i++) {
        const d = this.drops[i];
        d.y -= d.speed * delta;
        d.ox += windX * delta;

        if (d.y < minRainY || d.y > minRainY + 30) {
          d.y = (playerPos.y || 0) + 20 + Math.random() * 5;
          d.ox = (Math.random() - 0.5) * 48;
          d.oz = (Math.random() - 0.5) * 48;
        }
        if (d.ox > 24) d.ox -= 48;

        this.dummy.position.set(playerPos.x + d.ox, d.y, playerPos.z + d.oz);
        this.dummy.rotation.set(0, 0, slantZ);
        this.dummy.scale.set(1, (0.6 + this.state.rain * 0.46) * d.speed / 38, 1);
        this.dummy.updateMatrix();
        this.rainMesh.setMatrixAt(i, this.dummy.matrix);
      }
      this.rainMesh.instanceMatrix.needsUpdate = true;
    } else {
      this.rainMesh.visible = false;
    }

    return this.state;
  }

  destroy() {
    this.scene.remove(this.rainMesh, this.cloudMesh);
    this.rainMesh.geometry.dispose();
    this.rainMat.dispose();
    this.cloudMesh.geometry.dispose();
    this.cloudMat.dispose();
  }
}
