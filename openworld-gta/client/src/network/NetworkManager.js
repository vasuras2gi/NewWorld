import * as THREE from 'three';
import { ACTIVE_MAP } from '../world/Terrain';
import { io } from 'socket.io-client';
import { useOnline } from '../entities/store/useOnline';
import { tagColor } from './tagColor';
import { VehicleFactory } from '../entities/VehicleFactory';
import { CharacterFactory } from '../entities/CharacterFactory';

// Multiplayer client. It is OPT-IN: nothing connects until the player logs in from the Online panel, so story mode
// never touches the network. The server URL comes from VITE_SERVER_URL (dev falls back to localhost:5000).
const SERVER = import.meta.env.VITE_SERVER_URL || (import.meta.env.DEV ? 'http://localhost:5000' : '');
const TOKEN_KEY = 'openworld_online_token';
const SEND_MS = 80; // ~12 Hz
const FL_CAR = 1;
const FL_SPRINT = 2;
const FL_DEAD = 4;

const NO_TARGETS = [];
const r2 = (v) => Math.round(v * 100) / 100;
export class NetworkManager {
  constructor(scene) {
    this.scene = scene;
    this.socket = null;
    this.remote = new Map(); // sid -> avatar
    this.lastSend = 0;
    this.pendingSnap = null;
    this.mySid = 0;

    this.geo = {
      body: new THREE.BoxGeometry(0.55, 0.85, 0.3),
      head: new THREE.BoxGeometry(0.3, 0.3, 0.3),
      leg: new THREE.BoxGeometry(0.22, 0.75, 0.25),
      visor: new THREE.BoxGeometry(0.22, 0.08, 0.05),
      car: new THREE.BoxGeometry(2.1, 0.7, 4.4),
      cabin: new THREE.BoxGeometry(1.75, 0.6, 2.2),
    };
    this.mat = {
      skin: new THREE.MeshStandardMaterial({ color: 0xe0b48f, roughness: 0.8 }),
      pants: new THREE.MeshStandardMaterial({ color: 0x1f2937, roughness: 0.9 }),
      visor: new THREE.MeshBasicMaterial({ color: 0x111827 }),
      cabin: new THREE.MeshStandardMaterial({ color: 0x1d232a, roughness: 0.2 }),
    };
    this.bodyMats = new Map(); // tag colour -> material
    this.tagTex = new Map(); // "name|tag" -> texture

    useOnline.getState().patch({ enabled: !!SERVER });
    window.__NET__ = this;
  }

  // ------------------------------------------------------------------ account
  async _auth(path, username, password) {
    if (!SERVER) throw new Error('no_server');
    let res;
    try {
      // a sleeping free-tier host needs up to ~1 minute to wake up, so allow a long wait
      res = await fetch(`${SERVER}/api/${path}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ username, password }), signal: AbortSignal.timeout(75000) });
    } catch { throw new Error('server_unreachable'); }
    const j = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(j.error || 'failed');
    localStorage.setItem(TOKEN_KEY, j.token);
    return j.token;
  }

  async login(username, password, register = false) {
    const st = useOnline.getState();
    st.patch({ status: 'connecting', error: '' });
    try {
      const token = await this._auth(register ? 'register' : 'login', username, password);
      this.connect(token);
    } catch (e) {
      st.patch({ status: 'offline', error: e.message });
    }
  }

  // fire-and-forget ping so a sleeping free-tier server starts waking up as soon as the panel opens
  wake() {
    if (!SERVER || this._wokeAt && performance.now() - this._wokeAt < 60000) return;
    this._wokeAt = performance.now();
    fetch(`${SERVER}/health`, { signal: AbortSignal.timeout(75000) }).catch(() => {});
  }

  hasSavedLogin() { return !!localStorage.getItem(TOKEN_KEY); }
  resume() { const t = localStorage.getItem(TOKEN_KEY); if (t) { useOnline.getState().patch({ status: 'connecting', error: '' }); this.connect(t); } }

  logout() {
    localStorage.removeItem(TOKEN_KEY);
    this.disconnect();
  }

  // ------------------------------------------------------------------ socket
  connect(token) {
    this.disconnect(true);
    const st = useOnline.getState();
    const s = io(SERVER, { auth: { token, map: ACTIVE_MAP }, transports: ['websocket'], reconnectionAttempts: 6, reconnectionDelay: 4000, timeout: 20000 });
    this.socket = s;

    s.on('connect_error', (e) => {
      const bad = e.message === 'bad_token' || e.message === 'no_token';
      if (bad) localStorage.removeItem(TOKEN_KEY);
      st.patch({ status: 'offline', error: bad ? 'session_expired' : 'server_unreachable' });
      if (bad) { s.close(); }
    });
    s.on('fatal', (m) => { st.patch({ status: 'offline', error: m }); });
    s.on('kicked', () => { st.patch({ status: 'offline', error: 'logged_in_elsewhere' }); this._clearRemote(); });
    s.on('disconnect', () => { this._clearRemote(); if (useOnline.getState().status === 'online') useOnline.getState().patch({ status: 'offline', error: 'disconnected' }); });

    s.on('hello', (h) => {
      this.mySid = h.you.sid;
      this._combat = h.combat || null;
      this._clearRemote();
      st.patch({
        status: 'online', error: '', you: h.you, world: h.world, gang: h.gang, invites: h.invites, chat: [],
        districts: (h.districts || []).map(([id, name, region, value, x, z, size]) => ({ id, name, region, value, x, z, size })),
        owners: h.territory || {}, cap: h.cap || 0, capture: null, combat: h.combat || null, feed: [],
      });
    });
    s.on('territory', (o) => st.patch({ owners: o, capture: null }));
    s.on('territory:update', (u) => {
      const owners = { ...useOnline.getState().owners };
      if (u.owner) owners[u.id] = u.owner; else delete owners[u.id];
      st.patch({ owners });
    });
    s.on('capture', (c) => st.patch({ capture: { ...c, t: performance.now() } }));
    s.on('gang:income', ({ amount }) => {
      const g = useOnline.getState().gang;
      if (g) st.patch({ gang: { ...g, treasury: g.treasury + amount } });
    });
    s.on('world', (w) => {
      const cur = useOnline.getState().world;
      if (!cur || cur.id !== w.id) this._clearRemote(); // the server forgets what we knew only when the world changes
      st.patch({ world: w });
    });
    s.on('gang:state', (g) => st.patch({ gang: g }));
    s.on('invites', (i) => st.patch({ invites: i }));
    s.on('chat', (m) => st.addChat(m));
    s.on('snapback', (p) => { this.pendingSnap = p; });
    // ---- combat: the server owns hp; the engine mirrors it so the existing wasted/respawn flow runs
    s.on('hurt', (m) => {
      const e = this.engine;
      st.patch({ combat: { ...(useOnline.getState().combat || {}), hp: m.hp } });
      if (!e || e.isWasted) return;
      e.damagePlayer(m.d);
      if (e.playerHealth > m.hp) e.playerHealth = m.hp; // the server's number wins (local block/parry must not out-heal it)
      if (m.hp <= 0 && !e.isWasted) { e.playerHealth = 1; e.damagePlayer(5); }
    });
    s.on('hp', (m) => {
      const e = this.engine;
      st.patch({ combat: { ...(useOnline.getState().combat || {}), hp: m.hp } });
      if (e && !e.isWasted && !m.revived && e.playerHealth < m.hp) e.playerHealth = m.hp;
    });
    s.on('hitmark', (m) => { this.hitmark = { t: performance.now(), kill: !!m.k, head: !!m.h }; this.engine?.showToast?.(m.k ? 'ELIMINATED' : (m.h ? 'HEADSHOT' : 'HIT'), 600); });
    s.on('stats', (c) => st.patch({ combat: c }));
    s.on('raid', (r) => st.patch({ raid: { ...r, t: performance.now() } }));
    s.on('kill', (k) => st.addFeed(k));
    s.on('snap', (m) => this._onSnap(m));
  }

  disconnect(keepStore = false) {
    if (this.socket) { this.socket.removeAllListeners(); this.socket.close(); this.socket = null; }
    this._clearRemote();
    if (!keepStore) useOnline.getState().reset();
  }

  // ack-style call: resolves { ok, error?, ... }
  call(event, arg = {}) {
    return new Promise((resolve) => {
      if (!this.socket || !this.socket.connected) return resolve({ ok: false, error: 'offline' });
      this.socket.timeout(6000).emit(event, arg, (err, res) => resolve(err ? { ok: false, error: 'timeout' } : res));
    });
  }

  // ------------------------------------------------------------------ remote players
  _bodyMat(tag) {
    const c = tagColor(tag);
    let m = this.bodyMats.get(c);
    if (!m) { m = new THREE.MeshStandardMaterial({ color: c, roughness: 0.7 }); this.bodyMats.set(c, m); }
    return m;
  }

  _tagTexture(name, tag) {
    const key = `${name}|${tag}`;
    let t = this.tagTex.get(key);
    if (t) return t;
    const cv = document.createElement('canvas');
    cv.width = 256; cv.height = 64;
    const g = cv.getContext('2d');
    g.font = 'bold 30px system-ui, sans-serif';
    g.textAlign = 'center'; g.textBaseline = 'middle';
    const label = tag ? `[${tag}] ${name}` : name;
    g.lineWidth = 6; g.strokeStyle = 'rgba(0,0,0,0.85)'; g.strokeText(label, 128, 32);
    g.fillStyle = tag ? '#' + new THREE.Color(tagColor(tag)).getHexString() : '#e5e7eb';
    g.fillText(label, 128, 32);
    t = new THREE.CanvasTexture(cv);
    t.colorSpace = THREE.SRGBColorSpace;
    this.tagTex.set(key, t);
    return t;
  }

  _makeAvatar(sid, name, tag) {
    const group = new THREE.Group();
    // a real sculpted character in the gang's colour (procedurally animated below), not a capsule
    let h = 0; for (let i = 0; i < name.length; i++) h = (h * 31 + name.charCodeAt(i)) >>> 0;
    const SKIN = [0xf1c29b, 0xe0ac69, 0xc68642, 0x8d5524, 0xffdbac];
    const HAIR = [0x1c1614, 0x3b2618, 0x6b4423, 0x111111, 0xa0522d];
    const rig = CharacterFactory.createHumanoid({
      role: 'npc', gender: 'male', job: 'citizen',
      shirtColor: tag ? tagColor(tag) : 0x64748b, pantsColor: 0x1f2937,
      skinColor: SKIN[h % SKIN.length], hairColor: HAIR[(h >> 3) % HAIR.length],
    });
    const foot = new THREE.Group();
    foot.add(rig.group);
    const car = new THREE.Group(); // the real vehicle model is built the first time this player drives (lazy)
    car.visible = false;
    const tex = this._tagTexture(name, tag);
    const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, transparent: true, depthTest: false }));
    sprite.scale.set(2.8, 0.7, 1); sprite.position.y = 2.5; sprite.renderOrder = 10;
    group.add(foot, car, sprite);
    group.traverse((o) => { if (o.isMesh) o.castShadow = true; });
    this.scene.add(group);
    const a = { sid, name, tag, group, foot, car, sprite, rig, tx: 0, ty: 0, tz: 0, try: 0, fresh: true, inCar: false, bob: Math.random() * 6 };
    this.remote.set(sid, a);
    return a;
  }

  _onSnap(m) {
    if (m.i) for (const [sid, name, tag] of m.i) if (!this.remote.has(sid)) this._makeAvatar(sid, name, tag);
    if (m.p) {
      for (const [sid, x, y, z, ry, fl] of m.p) {
        const a = this.remote.get(sid);
        if (!a) continue;
        a.tx = x; a.ty = y; a.tz = z; a.try = ry;
        a.dead = (fl & FL_DEAD) !== 0;
        a.inCar = (fl & FL_CAR) !== 0;
        a.sprint = (fl & FL_SPRINT) !== 0;
        if (a.fresh) { a.fresh = false; a.group.position.set(x, y, z); a.group.rotation.y = ry; }
      }
    }
    if (m.g) for (const sid of m.g) this._removeAvatar(sid);
  }

  // targets the local player may shoot: real players that are alive and not in my own gang
  getShootables() {
    if (!this.socket || !this.socket.connected) return NO_TARGETS;
    const mine = useOnline.getState().gang;
    const myTag = mine ? mine.tag : null;
    const out = this._shoot || (this._shoot = []);
    out.length = 0;
    for (const a of this.remote.values()) {
      if (a.dead || a.fresh || (myTag && a.tag === myTag)) continue;
      // one stable object per avatar (melee de-duplicates hits by reference)
      out.push(a.shoot || (a.shoot = { sid: a.sid, pos: a.group.position, get ry() { return a.group.rotation.y; } }));
    }
    return out;
  }

  reportHit(sid, w, z, n) {
    if (this.socket && this.socket.connected) this.socket.emit('hit', { t: sid, w, z, n }, () => {});
  }
  reportExplosion(pos, w) {
    if ((w === 'rpg' || w === 'grenade') && this.socket && this.socket.connected) {
      this.socket.emit('explode', { w, x: r2(pos.x), y: r2(pos.y), z: r2(pos.z) }, () => {});
    }
  }
  notifyDied() { if (this.socket && this.socket.connected) this.socket.emit('died'); }
  notifyRespawned() { if (this.socket && this.socket.connected) this.socket.emit('respawned'); }

  _removeAvatar(sid) {
    const a = this.remote.get(sid);
    if (!a) return;
    this.scene.remove(a.group);
    a.sprite.material.dispose(); // the texture is cached and shared
    if (a.rig) a.rig.group.traverse((m) => { if (m.isMesh && m.geometry) m.geometry.dispose(); }); // per-character geometry; the material is shared
    this.remote.delete(sid);
  }

  _clearRemote() { for (const sid of [...this.remote.keys()]) this._removeAvatar(sid); }

  _updateHere(o) {
    const st = useOnline.getState();
    if (!o || !st.districts.length) return;
    const d = st.districts[0];
    const size = d.size;
    const gx = Math.floor((o.position.x + 1500) / size), gz = Math.floor((o.position.z + 1500) / size);
    const here = gx >= 0 && gz >= 0 && gx < 8 && gz < 8 ? st.districts[gz * 8 + gx] : null;
    if ((here && here.id) !== (st.here && st.here.id)) useOnline.setState({ here });
  }

  // ------------------------------------------------------------------ per frame
  update(delta, engine) {
    this.engine = engine;
    const s = this.socket;
    const connected = !!(s && s.connected);

    if (connected) {
      const now = performance.now();
      const car = engine.mode === 'car' && engine.car && engine.car.mesh;
      const o = car ? engine.car.mesh : engine.player && engine.player.mesh;
      if (o) {
        if (this.pendingSnap) {
          const p = this.pendingSnap; this.pendingSnap = null;
          o.position.set(p[0], p[1], p[2]);
        }
        if (now - this.lastSend >= SEND_MS) {
          this.lastSend = now;
          const fl = (car ? FL_CAR : 0) | (engine.player && engine.player.sprintingNow ? FL_SPRINT : 0);
          s.volatile.emit('move', [r2(o.position.x), r2(o.position.y), r2(o.position.z), r2(o.rotation.y), fl]);
        }
      }
    }

    if (connected && performance.now() - (this._hereAt || 0) > 400) {
      this._hereAt = performance.now();
      const o = engine.mode === 'car' && engine.car && engine.car.mesh ? engine.car.mesh : engine.player && engine.player.mesh;
      this._updateHere(o);
    }

    if (this.remote.size === 0) return;
    const k = 1 - Math.exp(-10 * delta);
    const cam = engine.camera ? engine.camera.position : null;
    for (const a of this.remote.values()) {
      const g = a.group;
      const dx = a.tx - g.position.x, dz = a.tz - g.position.z;
      if (dx * dx + dz * dz > 900) g.position.set(a.tx, a.ty, a.tz); // far behind -> snap
      else {
        g.position.x += dx * k;
        g.position.y += (a.ty - g.position.y) * k;
        g.position.z += dz * k;
      }
      let dr = a.try - g.rotation.y;
      dr = Math.atan2(Math.sin(dr), Math.cos(dr));
      g.rotation.y += dr * k;
      if (a.inCar && !a.carBuilt) {
        a.carBuilt = true;
        const model = VehicleFactory.createVehicle('sports', tagColor(a.tag), { sharedLights: true });
        model.traverse((o) => { if (o.isMesh) o.castShadow = true; });
        a.car.add(model);
      }
      a.foot.visible = !a.inCar;
      a.car.visible = a.inCar;
      // a downed player lies flat on the ground
      const lie = a.dead ? 1 : 0;
      a.lie = (a.lie || 0) + (lie - (a.lie || 0)) * k;
      a.foot.rotation.x = -a.lie * 1.5;
      if (a.dead) { a.foot.position.y = 0.25 * a.lie; a.sprite.visible = false; continue; }
      if (!a.inCar && a.rig) { // procedural walk / run cycle, eased in and out
        const moving = dx * dx + dz * dz > 0.002;
        a.walk = (a.walk || 0) + ((moving ? 1 : 0) - (a.walk || 0)) * Math.min(1, delta * 8);
        a.bob += delta * (a.sprint ? 11 : 7.5);
        const w = a.walk, amp = (a.sprint ? 0.85 : 0.55) * w, sn = Math.sin(a.bob);
        const r = a.rig;
        r.leftLeg.rotation.x = sn * amp; r.rightLeg.rotation.x = -sn * amp;
        r.lKnee.rotation.x = Math.max(0, -sn) * amp * 1.1; r.rKnee.rotation.x = Math.max(0, sn) * amp * 1.1;
        r.leftArm.rotation.x = -sn * amp * 0.8; r.rightArm.rotation.x = sn * amp * 0.8;
        r.lElbow.rotation.x = -0.25 * w - 0.1; r.rElbow.rotation.x = -0.25 * w - 0.1;
        a.foot.position.y = Math.abs(Math.cos(a.bob)) * 0.04 * w;
      }
      if (cam) { // name tags fade out with distance
        const d2 = (cam.x - g.position.x) ** 2 + (cam.z - g.position.z) ** 2;
        a.sprite.visible = d2 < 70 * 70;
      }
    }
  }

  destroy() {
    this.disconnect(true);
    for (const t of this.tagTex.values()) t.dispose();
    for (const m of this.bodyMats.values()) m.dispose();
    Object.values(this.geo).forEach((g) => g.dispose());
    Object.values(this.mat).forEach((m) => m.dispose());
    if (window.__NET__ === this) delete window.__NET__;
  }
}
