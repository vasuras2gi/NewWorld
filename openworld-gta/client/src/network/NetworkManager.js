import * as THREE from 'three';
import { io } from 'socket.io-client';

export class NetworkManager {
  constructor(scene) {
    this.scene = scene;
    // multiplayer server is optional: try a few times, then stay quiet (it used to retry forever, spamming
    // failed requests, and buffered every 50 ms position update in memory while offline)
    this.socket = io('http://localhost:5000', { reconnectionAttempts: 3, reconnectionDelay: 4000, timeout: 4000 });
    this.remotePlayers = new Map(); // id -> { mesh, targetX, targetZ, targetHeading }
    this.lastEmit = 0;

    // Shared geometry for all remote cars (lightweight)
    this.bodyGeo = new THREE.BoxGeometry(2.1, 0.7, 4.4);
    this.cabinGeo = new THREE.BoxGeometry(1.75, 0.6, 2.2);
    this.cabinMat = new THREE.MeshStandardMaterial({ color: 0x1d232a, roughness: 0.2 });

    this.bindSocketEvents();
  }

  bindSocketEvents() {
    this.socket.on('currentPlayers', (list) => {
      list.forEach((p) => {
        if (p.id !== this.socket.id) this.addRemotePlayer(p);
      });
    });

    this.socket.on('playerJoined', (p) => {
      if (p.id !== this.socket.id) this.addRemotePlayer(p);
    });

    this.socket.on('playerMoved', (data) => {
      const remote = this.remotePlayers.get(data.id);
      if (!remote) return;
      remote.targetX = data.x;
      remote.targetZ = data.z;
      remote.targetHeading = data.heading;
    });

    this.socket.on('playerLeft', (id) => {
      const remote = this.remotePlayers.get(id);
      if (!remote) return;
      this.scene.remove(remote.mesh);
      this.remotePlayers.delete(id);
    });
  }

  addRemotePlayer(p) {
    if (this.remotePlayers.has(p.id)) return;

    const group = new THREE.Group();
    const bodyMat = new THREE.MeshStandardMaterial({
      color: p.color || 0x00b4d8,
      roughness: 0.3,
      metalness: 0.6,
    });

    const body = new THREE.Mesh(this.bodyGeo, bodyMat);
    body.position.y = 0.65;
    body.castShadow = true;

    const cabin = new THREE.Mesh(this.cabinGeo, this.cabinMat);
    cabin.position.set(0, 1.25, -0.2);
    cabin.castShadow = true;

    group.add(body, cabin);
    group.position.set(p.x, 0, p.z);
    group.rotation.y = p.heading;

    this.scene.add(group);
    this.remotePlayers.set(p.id, {
      mesh: group,
      targetX: p.x,
      targetZ: p.z,
      targetHeading: p.heading,
    });
  }

  // Called every frame in GameEngine.update()
  update(delta, localCar) {
    // 1. Emit local car position at 20Hz (every 50ms)
    const now = performance.now();
    if (this.socket.connected && now - this.lastEmit >= 50) {
      this.lastEmit = now;
      this.socket.emit('playerMove', {
        x: localCar.mesh.position.x,
        z: localCar.mesh.position.z,
        heading: localCar.heading,
      });
    }

    // 2. Smoothly interpolate remote cars at 60+ FPS
    const lerpFactor = 1 - Math.exp(-12 * delta);
    for (const remote of this.remotePlayers.values()) {
      remote.mesh.position.x = THREE.MathUtils.lerp(remote.mesh.position.x, remote.targetX, lerpFactor);
      remote.mesh.position.z = THREE.MathUtils.lerp(remote.mesh.position.z, remote.targetZ, lerpFactor);
      remote.mesh.rotation.y = THREE.MathUtils.lerp(remote.mesh.rotation.y, remote.targetHeading, lerpFactor);
    }
  }

  destroy() {
    this.socket.disconnect();
    for (const remote of this.remotePlayers.values()) {
      this.scene.remove(remote.mesh);
    }
    this.remotePlayers.clear();
    this.bodyGeo.dispose();
    this.cabinGeo.dispose();
    this.cabinMat.dispose();
  }
}