import * as THREE from 'three';
import { getTerrainHeight } from '../world/Terrain';
import { TELEPORTS as BAY_TELEPORTS } from '../world/maps/BayMap';
import { FIGHT_STYLES, STYLE_IDS } from '../animation/FightStyles';
import { useBiz } from '../entities/store/useBiz';
import { useGang } from '../entities/store/useGang';

export const CHEAT_LIST = [
  // Vehicles & Stunts
  { code: 'BIKE',       label: 'Superbike',      desc: 'Spawn Superbike (Shift: Wheelie, Space: Slide)', category: 'Vehicles' },
  { code: 'PLANE',      label: 'Stunt Plane',    desc: 'Spawn Stunt Plane (W + Space to Fly)',   category: 'Vehicles' },
  { code: 'HELI',       label: 'City Chopper',   desc: 'Spawn Helicopter (Space Up / C Down)',   category: 'Vehicles' },
  { code: 'MONSTER',    label: 'Monster Truck',  desc: 'Spawn Heavy Monster Truck',              category: 'Vehicles' },
  { code: 'SPORTS',     label: 'Sports Coupe',   desc: 'Spawn Sports Car',                       category: 'Vehicles' },
  { code: 'POLICE',     label: 'Police Cruiser', desc: 'Spawn Police Cruiser',                   category: 'Vehicles' },
  { code: 'REPAIR',     label: 'Repair Car',     desc: 'Fix & Flip Vehicle Upright',             category: 'Vehicles' },
  { code: 'FLIP',       label: 'Barrel Roll',    desc: 'Launch Vehicle into 3D Stunt Flip',      category: 'Vehicles' },

  // Weapons & Combat
  { code: 'WEAPONS',    label: 'All 12 Weapons', desc: 'Unlock all guns incl. Minigun, Grenade Launcher, Plasma Rifle & Railgun (keys 1-9, 0, -, =)', category: 'Combat' },
  { code: 'AMMO',       label: 'Infinite Ammo',  desc: 'Toggle Unlimited Ammo',                  category: 'Combat' },
  { code: 'GODMODE',    label: 'God Mode',       desc: 'Toggle Invincibility',                   category: 'Combat' },
  { code: 'HEAL',       label: 'Full Health',    desc: 'Restore 100% HP & Vehicle',              category: 'Combat' },
  { code: 'SUPERJUMP',  label: 'Super Jump',     desc: 'Toggle High Parkour Jump',               category: 'Combat' },
  { code: 'SUPERSPEED', label: 'Super Speed',    desc: 'Toggle Super Sprint',                    category: 'Combat' },
  { code: 'SUPERPUNCH', label: 'Super Punch',    desc: 'Toggle Mega Knockback Melee',            category: 'Combat' },
  { code: 'KUNGFU',     label: 'Style: Kung Fu',  desc: 'Chain punches, tiger and snake hands, crane, side and flying kicks, sweeps', category: 'Fight Styles' },
  { code: 'MUAYTHAI',   label: 'Style: Muay Thai',desc: 'Elbows, clinch knees, low and switch kicks, teep, flying knee', category: 'Fight Styles' },
  { code: 'BOXING',     label: 'Style: Boxing',   desc: 'Jab, cross, hooks, uppercuts, Dempsey roll, bolo and gazelle punch', category: 'Fight Styles' },
  { code: 'KARATE',     label: 'Style: Karate',   desc: 'Reverse and triple punch, knife hands, side kick, double flying kick', category: 'Fight Styles' },
  { code: 'TAEKWONDO',  label: 'Style: Taekwondo', desc: 'Double and triple kicks, axe, spinning hook, 540 and flying side kick', category: 'Fight Styles' },
  { code: 'CAPOEIRA',   label: 'Style: Capoeira',  desc: 'Armada, compasso, queixada, martelo, rasteira, cartwheel kick, aerial', category: 'Fight Styles' },
  { code: 'KRAVMAGA',   label: 'Style: Krav Maga', desc: 'Straight bursts, elbows, groin kick, headbutt, grab and knee', category: 'Fight Styles' },
  { code: 'FREESTYLE',  label: 'Style: Freestyle',desc: 'Street mix: jab, cross, uppercut, side kick, dropkick (default)', category: 'Fight Styles' },
  { code: 'STYLE',      label: 'Next Style',      desc: 'Cycle through the fighting styles (key Y)', category: 'Fight Styles' },

  // Superpowers
  { code: 'FLY',        label: 'Flight',         desc: 'Superhero flight: double-tap Space, W fly, Shift boost, C land', category: 'Powers' },
  { code: 'SLOWMO',     label: 'Bullet Time',    desc: 'Toggle Matrix-style Slow Motion',        category: 'Powers' },
  { code: 'SHOCKWAVE',  label: 'Shockwave',      desc: 'Blast everything around you away',       category: 'Powers' },
  { code: 'THOR',       label: 'Lightning Storm',desc: 'Call down lightning strikes nearby',     category: 'Powers' },
  { code: 'DEMON',      label: 'Summon Demon',   desc: 'Winged fire-demon appears in front of you', category: 'Monsters' },
  { code: 'REAPER',     label: 'Shadow Reaper',  desc: 'Blink-striking twin-blade assassin',       category: 'Monsters' },
  { code: 'KNIGHT',     label: 'Hellknight',     desc: 'Armoured sword & shield demon knight',     category: 'Monsters' },
  { code: 'WARLOCK',    label: 'Hex Warlock',    desc: 'Floating caster: orbs, eruptions, imps',   category: 'Monsters' },
  { code: 'HORDE',      label: 'Hell Horde',     desc: 'Imps, demons & a brute attack you',        category: 'Monsters' },
  { code: 'BOSS',       label: 'Hell Titan',     desc: 'Spawn the giant Hell Titan boss',          category: 'Monsters' },
  { code: 'DUEL',       label: 'Samurai Duel',   desc: 'Spawn two ronin duelling nearby (press H for your own sword)', category: 'World' },
  { code: 'RAGE',       label: 'Spartan Rage',   desc: 'Fill the rage meter (then press T)',        category: 'Powers' },
  { code: 'COLLAPSE',   label: 'Building Collapse', desc: 'Collapse the nearest building',          category: 'World' },
  { code: 'FIGHT',      label: 'Street Brawl',   desc: 'Two fighters brawl nearby - watch or join', category: 'World' },
  { code: 'DOJO',       label: 'Martial Arts',   desc: 'Sparring partners + a shadow boxer nearby', category: 'World' },
  { code: 'KUTTA',      label: 'Friendly Dog',   desc: 'A friendly street dog comes up - pet it with [E]', category: 'World' },
  { code: 'GAAY',       label: 'Cow',            desc: 'A cow nearby',                             category: 'World' },
  { code: 'SAAND',      label: 'Angry Bull',     desc: 'A bull that charges you - dodge it!',      category: 'World' },
  { code: 'JANWARFIGHT', label: 'Animal Fight',  desc: 'Two dogs or two bulls fight nearby',       category: 'World' },
  { code: 'CRIME',      label: 'Crime Scene',    desc: 'Spawn a random gang crime nearby',         category: 'World' },
  { code: 'TPDESERT',   label: 'Teleport: Sonapur', desc: 'Desert casino city',            category: 'Teleport' },
  { code: 'TPSHERGARH', label: 'Teleport: Shergarh', desc: 'Mixed city with a Charminar', category: 'Teleport' },
  { code: 'TPMIRZAGANJ', label: 'Teleport: Mirzaganj', desc: 'Mixed city with a Hawa Mahal', category: 'Teleport' },
  { code: 'TPRANGPUR',  label: 'Teleport: Rangpur',  desc: 'Old Indian city, galis & flyover', category: 'Teleport' },
  { code: 'TPSLUMS',    label: 'Teleport: Slums',    desc: 'Pahadi basti',               category: 'Teleport' },
  { code: 'TPJUNGLE',   label: 'Teleport: Jungle',   desc: 'Hara jungle trails',         category: 'Teleport' },
  { code: 'TPNEON',     label: 'Teleport: Naya Shehar', desc: 'New city towers',            category: 'Teleport' },
  { code: 'TPHARBOR',   label: 'Teleport: Harbor',   desc: 'Docks & industrial',            category: 'Teleport' },
  { code: 'TPFROST',    label: 'Teleport: Barfgaon', desc: 'Snow town',                     category: 'Teleport' },
  { code: 'TPBAZAAR',  label: 'Teleport: Rangpur Bazaar',   desc: 'Sadar Bazaar & Ghantaghar',     category: 'Teleport' },
  { code: 'TPTOWN',     label: 'Teleport: Mountain Town', desc: 'Devdar Gaon',          category: 'Teleport' },
  { code: 'TPMOUNTAIN', label: 'Teleport: Mountain', desc: 'Himgiri pass',               category: 'Teleport' },
  { code: 'TPLAKE',     label: 'Teleport: Lake',     desc: 'Neel Jheel',                 category: 'Teleport' },
  { code: 'TPRIVER',    label: 'Teleport: River',    desc: 'Chandi Nadi pul',             category: 'Teleport' },
  { code: 'TPDOWNTOWN', label: 'Teleport: Downtown', desc: 'Back to Sagarpur Central',         category: 'Teleport' },
  { code: 'HULK',       label: 'Hulk Mode',      desc: 'God mode + super jump/speed/punch',      category: 'Powers' },

  // Police & World
  { code: 'WANTED',     label: '+1 Wanted Star', desc: 'Increase Police Wanted Level',           category: 'World' },
  { code: 'CLEAR',      label: 'Clear Wanted',   desc: 'Reset Police Stars to 0',                category: 'World' },
  { code: 'NEVERWANTED',label: 'Never Wanted',   desc: 'Toggle No Police Response',              category: 'World' },
  { code: 'RAAT',       label: 'Midnight',       desc: 'Set Time to Midnight (Neon Bloom)',      category: 'World' },
  { code: 'DIN',        label: 'Golden Hour',    desc: 'Set Time to Golden Afternoon',           category: 'World' },
  { code: 'SUNNY',      label: 'Sunny',          desc: 'Clear Sunny Weather',                    category: 'World' },
  { code: 'RAIN',       label: 'Rain',           desc: 'Wet Reflective Roads & Rain',            category: 'World' },
  { code: 'STORM',      label: 'Thunderstorm',   desc: 'Heavy Storm & Lightning',                category: 'World' },
  { code: 'FOG',        label: 'Dense Fog',      desc: 'Heavy Atmospheric Fog',                  category: 'World' },
];

// teleport entries carry the place names of the map
for (const c of CHEAT_LIST) {
  const t = BAY_TELEPORTS[c.code];
  if (t) { c.label = `Teleport: ${t[2].split(' ').map((w) => w[0] + w.slice(1).toLowerCase()).join(' ')}`; c.desc = 'Sagarpur'; }
}
CHEAT_LIST.push({ code: 'TPAIRPORT', label: 'Teleport: Sagarpur Airport', desc: 'Sagarpur International', category: 'Teleport' });
CHEAT_LIST.push({ code: 'TPMETRO', label: 'Teleport: Central Metro Station', desc: 'Sagar Metro', category: 'Teleport' });

// everything that can be typed straight into the game
const TYPED = [...new Set([...CHEAT_LIST.map((c) => c.code), 'GUNS', 'NOCOPS'])].filter((c) => /^[A-Z]{3,}$/.test(c));

export class CheatManager {
  constructor(engine, onToast) {
    this.engine = engine;
    this.onToast = onToast || (() => {});
    this.godMode = false;
    this.typed = []; // letters of the code being typed: { ch, snap }
    this.lastKey = 0;

    // Runs before every other key handler: from the fourth letter that spells a code the letters no
    // longer reach the game, and whatever the first ones switched on (studio, map, crouch) is undone.
    this.onKeyDown = (e) => {
      if (this._own || e.ctrlKey || e.altKey || e.metaKey) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      const letter = /^Key([A-Z])$/.exec(e.code || '')?.[1];
      if (!letter) { if (!/^Shift/.test(e.code)) this.typed.length = 0; return; }
      const now = performance.now(), T = this.typed;
      if (e.repeat) { if (T.length >= 4) e.stopImmediatePropagation(); return; }
      if (now - this.lastKey > 1600) T.length = 0;
      this.lastKey = now;
      if (this.engine.studioOpen && !(T.length && !T[0].snap.studio)) { T.length = 0; return; }
      T.push({ ch: letter, snap: this.snapshot() });
      let word = T.map((t) => t.ch).join('');
      while (word && !TYPED.some((c) => c.startsWith(word))) { T.shift(); word = word.slice(1); }
      const done = TYPED.includes(word);
      if (T.length < 4 && !done) return;
      e.stopImmediatePropagation();
      e.preventDefault();
      const snap = T[0].snap;
      this.undo(snap);
      if (!done) return;
      T.length = 0;
      this.execute(word);
      if (snap.locked) this.relock();
    };
    window.addEventListener('keydown', this.onKeyDown, true);
  }

  snapshot() {
    const e = this.engine, p = e.player;
    return { studio: !!e.studioOpen, map: !!e.mapOpen, cine: !!e.camCine, crouch: !!p?.isCrouching, style: p?.fightStyle, locked: !!document.pointerLockElement };
  }

  undo(was) {
    const e = this.engine, p = e.player;
    if (e.studioOpen && !was.studio) this.press('KeyB');
    if (e.mapOpen && !was.map) {
      const biz = useBiz.getState(), gang = useGang.getState();
      if (biz.open || gang.open) {
        if (biz.open) biz.setOpen(false);
        if (gang.open) gang.setOpen(false);
        window.__MAP__?.setOpen(false);
      } else this.press('KeyM');
    }
    if (!!e.camCine !== was.cine) e.toggleCinematic();
    if (p) { p.isCrouching = was.crouch; if (was.style && p.fightStyle !== was.style) p.setFightStyle(was.style, false); }
  }

  press(code) {
    this._own = true;
    for (const type of ['keydown', 'keyup']) window.dispatchEvent(new KeyboardEvent(type, { code, key: code.slice(3).toLowerCase(), bubbles: true }));
    this._own = false;
  }

  /** the mouse goes back to the game after a code was typed */
  relock() {
    if (this.engine.input?.touchMode || document.pointerLockElement) return;
    try { this.engine.renderer.domElement.requestPointerLock?.()?.catch?.(() => {}); } catch { /* the next click does it */ }
  }

  spawnVehicleInFront(type, colorHex, label) {
    const e = this.engine;
    const car = e.car;
    if (e.mode === 'foot') {
      const p = e.player.mesh.position;
      const h = e.player.heading;
      const dist = type === 'plane' || type === 'heli' ? 8.5 : 5.0;
      const sx = p.x - Math.sin(h) * dist;
      const sz = p.z - Math.cos(h) * dist;
      car.mesh.position.set(sx, getTerrainHeight(sx, sz), sz);
      car.heading = h;
      car.mesh.rotation.set(0, h, 0);
    }
    car.swapVehicle(type, colorHex);
    car.repair();
    this.onToast(`SPAWNED: ${label}`);
  }

  execute(rawCode) {
    const code = String(rawCode || '').trim().toUpperCase();
    if (!code) return false;
    const e = this.engine;
    const activePos = e.mode === 'car' ? e.car.mesh.position : e.player.mesh.position;

    switch (code) {
      // ==================== VEHICLES ====================
      case 'BIKE':
      case 'MOTO':
        this.spawnVehicleInFront('bike', 0x0ea5e9, 'SUPERBIKE (Shift: Wheelie, Space: Slide)');
        return true;

      case 'PLANE':
      case 'JET':
        this.spawnVehicleInFront('plane', 0xef4444, 'STUNT PLANE (W: Thrust | Space: Pitch Up | Shift: Afterburner)');
        return true;

      case 'HELI':
      case 'CHOPPER':
        this.spawnVehicleInFront('heli', 0x1e293b, 'CITY CHOPPER (Space: Up | C/Ctrl: Down | Q/E: Strafe)');
        return true;

      case 'MONSTER':
      case 'TRUCK':
        this.spawnVehicleInFront('monster', 0xf97316, 'MONSTER TRUCK');
        return true;

      case 'CAR':
      case 'SPORTS':
        this.spawnVehicleInFront('sports', 0xe63946, 'SPORTS COUPE');
        return true;

      case 'POLICE':
      case 'COPCAR':
        this.spawnVehicleInFront('police', 0x1f2736, 'POLICE CRUISER');
        return true;

      case 'REPAIR':
      case 'FIX':
        e.car.repair();
        this.onToast('VEHICLE REPAIRED & UPRIGHT');
        return true;

      case 'FLIP':
      case 'STUNT':
        e.car.applyCrashImpulse({ x: -Math.sin(e.car.heading) * 6, z: -Math.cos(e.car.heading) * 6 }, 8.5, 9.5);
        this.onToast('BARREL ROLL LAUNCH!');
        return true;

      // ==================== FULL 8-WEAPON ARSENAL ====================
      case 'WEAPONS':
      case 'GUNS':
      case 'ARSENAL':
        e.player.addAllWeapons();
        this.onToast('ALL 12 WEAPONS UNLOCKED (Keys 1-9, 0, -, =)');
        return true;

      case 'AMMO':
      case 'INFAMMO':
        e.player.infiniteAmmo = !e.player.infiniteAmmo;
        this.onToast(`INFINITE AMMO: ${e.player.infiniteAmmo ? 'ON' : 'OFF'}`);
        return true;

      // ==================== PLAYER POWERS ====================
      case 'GOD':
      case 'GODMODE':
        this.godMode = !this.godMode;
        if (this.godMode) {
          e.playerHealth = 100;
          e.syncCombatHUD();
        }
        this.onToast(`GOD MODE: ${this.godMode ? 'ON' : 'OFF'}`);
        return true;

      case 'HEAL':
      case 'TURTLE':
        e.playerHealth = 100;
        e.car.repair();
        e.syncCombatHUD();
        this.onToast('HEALTH & VEHICLE 100%');
        return true;

      case 'SUPERJUMP':
      case 'JUMP':
        e.player.superJump = !e.player.superJump;
        this.onToast(`SUPER JUMP: ${e.player.superJump ? 'ON' : 'OFF'}`);
        return true;

      case 'SUPERSPEED':
      case 'SPEED':
        e.player.superSpeed = !e.player.superSpeed;
        this.onToast(`SUPER SPEED: ${e.player.superSpeed ? 'ON' : 'OFF'}`);
        return true;

      case 'KUNGFU':
      case 'MUAYTHAI':
      case 'BOXING':
      case 'KARATE':
      case 'TAEKWONDO':
      case 'CAPOEIRA':
      case 'KRAVMAGA':
      case 'FREESTYLE':
      case 'STYLE': {
        let id = code.toLowerCase();
        if (code === 'STYLE') id = STYLE_IDS[(STYLE_IDS.indexOf(e.player.fightStyle) + 1) % STYLE_IDS.length];
        const was = e.mode === 'foot';
        e.player.setFightStyle(id, was);
        this.onToast(`${FIGHT_STYLES[id].name.toUpperCase()}   LMB hands · RMB legs · Shift + RMB flying · Y next style`);
        return true;
      }

      case 'SUPERPUNCH':
      case 'PUNCH':
        e.player.superPunch = !e.player.superPunch;
        this.onToast(`SUPER PUNCH: ${e.player.superPunch ? 'ON' : 'OFF'}`);
        return true;

      // ==================== SUPERPOWERS ====================
      case 'FLY':
      case 'FLIGHT': {
        const pl = e.player;
        pl.flyUnlocked = !pl.flyUnlocked;
        if (pl.flyUnlocked) {
          if (e.mode === 'foot') pl.startFlight(false);
          this.onToast('FLIGHT UNLOCKED: W fly (camera aims) | Space/C up/down | Shift boost | C near ground to land | double-tap Space to take off again');
        } else {
          pl.stopFlight();
          this.onToast('FLIGHT: OFF');
        }
        return true;
      }

      case 'SLOWMO':
      case 'BULLETTIME':
        e.bulletTime = !e.bulletTime;
        this.onToast(`BULLET TIME: ${e.bulletTime ? 'ON' : 'OFF'}`);
        return true;

      case 'SHOCKWAVE':
      case 'BLAST': {
        const c = new THREE.Vector3(activePos.x, activePos.y, activePos.z);
        e.npcs.applyExplosion(c, 30, e.pickups);
        e.police.applyExplosion(c, 30, e.pickups);
        for (let i = 0; i < e.traffic.cars.length; i++) {
          const t = e.traffic.cars[i];
          if (!t.mesh.visible || t.destroyed) continue;
          const d = Math.hypot(t.mesh.position.x - c.x, t.mesh.position.z - c.z);
          if (d < 28) e.traffic.damageCar(t, 220 * (1 - d / 28), (p) => e.triggerExplosion(p, false));
        }
        for (let k = 0; k < 6; k++) {
          const a = (k / 6) * Math.PI * 2;
          e.vehicleFX.spawnExplosion(new THREE.Vector3(c.x + Math.cos(a) * 7, c.y, c.z + Math.sin(a) * 7));
        }
        e.weapons.spawnBurst(c.x, c.y + 1, c.z, 40);
        e.camShake = Math.max(e.camShake, 0.8);
        e.triggerSlowMo(0.3, 0.9);
        this.onToast('SHOCKWAVE!');
        return true;
      }

      case 'THOR':
      case 'LIGHTNING': {
        for (let k = 0; k < 6; k++) {
          setTimeout(() => {
            const a = Math.random() * Math.PI * 2;
            const r = 12 + Math.random() * 22;
            const x = activePos.x + Math.cos(a) * r;
            const z = activePos.z + Math.sin(a) * r;
            e.triggerExplosion(new THREE.Vector3(x, getTerrainHeight(x, z), z), false);
          }, k * 260);
        }
        this.onToast('LIGHTNING STORM!');
        return true;
      }

      case 'DEMON':
      case 'REAPER':
      case 'KNIGHT':
      case 'WARLOCK':
      case 'HORDE':
      case 'BOSS': {
        const heading = e.mode === 'car' ? e.car.heading : e.player.heading;
        e.life.summon(code.toLowerCase(), activePos, heading, e.chunkManager);
        this.onToast(code === 'DEMON' ? 'A DEMON APPEARS!' : code === 'REAPER' ? 'A SHADOW REAPER STALKS YOU!' : code === 'KNIGHT' ? 'A HELLKNIGHT MARCHES!' : code === 'WARLOCK' ? 'A HEX WARLOCK RISES!' : code === 'HORDE' ? 'HELL HORDE INCOMING!' : 'HELL TITAN!');
        return true;
      }

      case 'RAGE': {
        e.rage = 100;
        this.onToast('RAGE READY - press T');
        return true;
      }

      case 'COLLAPSE': {
        const n = e.chunkManager.destruction.damageBuildings(activePos.x, activePos.z, activePos.y, 60, 99999);
        this.onToast(n ? `${n} building(s) collapsing!` : 'No building nearby');
        return true;
      }

      case 'FIGHT':
      case 'DUEL':
      case 'DOJO': {
        const sc = e.life.spawnCrimeScene(activePos, e.chunkManager, code === 'FIGHT' ? 6 : code === 'DUEL' ? 8 : 7);
        this.onToast(sc ? `${sc.name} nearby!` : 'No open spot found - move to open ground');
        return true;
      }

      case 'KUTTA': case 'GAAY': case 'SAAND': case 'JANWARFIGHT': {
        const A = e.animals; if (!A?.ready) { this.onToast('Animals are still loading'); return true; }
        const f = (r, s) => { const x = activePos.x - Math.sin(e.camYaw) * r + Math.cos(e.camYaw) * s, z = activePos.z - Math.cos(e.camYaw) * r - Math.sin(e.camYaw) * s; return A.spot(x, z, 0.4, true) || e.chunkManager.freeNear(x, z, 0.7, activePos.y) || { x, z }; };
        if (code === 'JANWARFIGHT') {
          const sp = Math.random() < 0.5 ? 'dog' : 'bull', g = sp === 'dog' ? 2 : 4, p = f(9, -g), q = f(9, g);
          A.quarrel(A.spawn(sp, p.x, p.z), A.spawn(sp, q.x, q.z)); this.onToast(sp === 'dog' ? 'KUTTE LAD RAHE HAIN' : 'SAAND LAD RAHE HAIN'); return true;
        }
        const p = f(code === 'KUTTA' ? 4 : code === 'GAAY' ? 7 : 14, 0);
        const a = A.spawn(code === 'KUTTA' ? 'dog' : code === 'GAAY' ? 'cow' : 'bull', p.x, p.z, code === 'SAAND' ? { temper: 'mean' } : { temper: 'kind' });
        if (code === 'SAAND') { a.foe = { kind: 'player' }; a.go('warn', 2.2); }
        this.onToast(code === 'KUTTA' ? 'KUTTA AAYA - [E] SE PYAAR KARO' : code === 'GAAY' ? 'GAAY MATA' : 'SAAND GUSSE ME HAI - BACHO!');
        return true;
      }

      case 'CRIME': {
        const sc = e.life.spawnCrimeScene(activePos, e.chunkManager);
        this.onToast(sc ? `${sc.name} nearby - find it & intervene!` : 'No crime spot found here - move to a city district');
        return true;
      }

      case 'TPDESERT': case 'TPSLUMS': case 'TPJUNGLE': case 'TPNEON': case 'TPHARBOR':
      case 'TPFROST': case 'TPTOWN': case 'TPBAZAAR': case 'TPRANGPUR': case 'TPSHERGARH': case 'TPMIRZAGANJ': case 'TPMOUNTAIN': case 'TPLAKE': case 'TPRIVER': case 'TPDOWNTOWN': case 'TPAIRPORT': case 'TPMETRO': {
        const pick = BAY_TELEPORTS[code];
        if (!pick) { this.onToast('No such place on this map'); return true; }
        const [tx, tz, name] = pick;
        const y = (window.__SURFACE_HEIGHT__ ? window.__SURFACE_HEIGHT__(tx, tz, 100) : getTerrainHeight(tx, tz)) + 0.6;
        if (e.mode === 'car') {
          e.car.mesh.position.set(tx, y, tz);
          e.car.vx = 0; e.car.vz = 0; e.car.speed = 0;
        } else {
          e.player.mesh.position.set(tx, y, tz);
          e.player.vy = 0;
        }
        this.onToast(`TELEPORTED: ${name}`);
        return true;
      }

      case 'HULK': {
        this.godMode = true;
        e.playerHealth = 100;
        e.syncCombatHUD();
        e.player.superJump = true;
        e.player.superSpeed = true;
        e.player.superPunch = true;
        this.onToast('HULK MODE: GOD + SUPER JUMP / SPEED / PUNCH');
        return true;
      }

      // ==================== POLICE & WORLD ====================
      case 'WANTED':
      case 'STARS':
        e.police.neverWanted = false;
        e.police.addWantedStar(activePos);
        this.onToast(`WANTED LEVEL: ${e.police.wantedLevel} STARS`);
        return true;

      case 'CLEAR':
      case 'NOCOPS':
        e.police.resetWanted();
        this.onToast('WANTED LEVEL CLEARED');
        return true;

      case 'NEVERWANTED':
        e.police.neverWanted = !e.police.neverWanted;
        if (e.police.neverWanted) e.police.resetWanted();
        this.onToast(`NEVER WANTED: ${e.police.neverWanted ? 'ON' : 'OFF'}`);
        return true;

      case 'RAAT':
      case 'NIGHT':
        e.dayNight.setTime(0.95);
        this.onToast('TIME SET: MIDNIGHT');
        return true;

      case 'DIN':
      case 'DAY':
      case 'MORNING':
        e.dayNight.setTime(0.65);
        this.onToast('TIME SET: GOLDEN AFTERNOON');
        return true;

      case 'SUNNY':
      case 'CLOUDY':
      case 'MIST':
      case 'FOG':
      case 'RAIN':
      case 'STORM': {
        const wKey = code.toLowerCase();
        e.weather.setWeather(wKey);
        this.onToast(`WEATHER: ${e.weather.getLabel()}`);
        return true;
      }

      default:
        this.onToast(`UNKNOWN CHEAT: ${code}`);
        return false;
    }
  }

  destroy() {
    window.removeEventListener('keydown', this.onKeyDown, true);
  }
}