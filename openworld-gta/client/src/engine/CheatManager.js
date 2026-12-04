import { getTerrainHeight } from '../world/Terrain';

export const CHEAT_LIST = [
  // Vehicles & Stunts
  { code: 'BIKE',       label: 'Superbike',      desc: 'Spawn Superbike (Shift/Space: Wheelie)', category: 'Vehicles' },
  { code: 'PLANE',      label: 'Stunt Plane',    desc: 'Spawn Stunt Plane (W + Space to Fly)',   category: 'Vehicles' },
  { code: 'HELI',       label: 'City Chopper',   desc: 'Spawn Helicopter (Space Up / C Down)',   category: 'Vehicles' },
  { code: 'MONSTER',    label: 'Monster Truck',  desc: 'Spawn Heavy Monster Truck',              category: 'Vehicles' },
  { code: 'SPORTS',     label: 'Sports Coupe',   desc: 'Spawn Sports Car',                       category: 'Vehicles' },
  { code: 'POLICE',     label: 'Police Cruiser', desc: 'Spawn Police Cruiser',                   category: 'Vehicles' },
  { code: 'REPAIR',     label: 'Repair Car',     desc: 'Fix & Flip Vehicle Upright',             category: 'Vehicles' },
  { code: 'FLIP',       label: 'Barrel Roll',    desc: 'Launch Vehicle into 3D Stunt Flip',      category: 'Vehicles' },

  // Weapons & Combat
  { code: 'WEAPONS',    label: 'All 8 Weapons',  desc: 'Unlock Pistol, Shotgun, Rifle, SMG, Sniper, RPG & Flamethrower', category: 'Combat' },
  { code: 'AMMO',       label: 'Infinite Ammo',  desc: 'Toggle Unlimited Ammo',                  category: 'Combat' },
  { code: 'GODMODE',    label: 'God Mode',       desc: 'Toggle Invincibility',                   category: 'Combat' },
  { code: 'HEAL',       label: 'Full Health',    desc: 'Restore 100% HP & Vehicle',              category: 'Combat' },
  { code: 'SUPERJUMP',  label: 'Super Jump',     desc: 'Toggle High Parkour Jump',               category: 'Combat' },
  { code: 'SUPERSPEED', label: 'Super Speed',    desc: 'Toggle Super Sprint',                    category: 'Combat' },
  { code: 'SUPERPUNCH', label: 'Super Punch',    desc: 'Toggle Mega Knockback Melee',            category: 'Combat' },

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

export class CheatManager {
  constructor(engine, onToast) {
    this.engine = engine;
    this.onToast = onToast || (() => {});
    this.godMode = false;
    this.keyBuffer = '';

    this.onKeyDown = (e) => {
      if (this.engine.studioOpen) return;
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key.length === 1 && /[a-zA-Z]/.test(e.key)) {
        this.keyBuffer = (this.keyBuffer + e.key.toUpperCase()).slice(-14);
        this.checkBufferMatch();
      }
    };
    window.addEventListener('keydown', this.onKeyDown);
  }

  checkBufferMatch() {
    const quickCodes = [
      'BIKE', 'PLANE', 'HELI', 'MONSTER', 'SPORTS', 'POLICE',
      'WEAPONS', 'GUNS', 'AMMO', 'GODMODE', 'HEAL', 'REPAIR', 'FLIP',
      'WANTED', 'CLEAR', 'NOCOPS', 'NEVERWANTED', 'RAAT', 'DIN',
      'RAIN', 'STORM', 'SUNNY', 'SUPERJUMP', 'SUPERSPEED', 'SUPERPUNCH',
    ];
    for (let i = 0; i < quickCodes.length; i++) {
      if (this.keyBuffer.endsWith(quickCodes[i])) {
        this.keyBuffer = '';
        this.execute(quickCodes[i]);
        break;
      }
    }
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
        this.spawnVehicleInFront('bike', 0x0ea5e9, 'SUPERBIKE (Shift/Space: Wheelie)');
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
        this.onToast('ALL 8 WEAPONS UNLOCKED (Keys 1-8: Fists to Flamethrower!)');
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

      case 'SUPERPUNCH':
      case 'PUNCH':
        e.player.superPunch = !e.player.superPunch;
        this.onToast(`SUPER PUNCH: ${e.player.superPunch ? 'ON' : 'OFF'}`);
        return true;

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
    window.removeEventListener('keydown', this.onKeyDown);
  }
}