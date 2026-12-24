// Single place for the numbers the design depends on.
export const RULES = {
  MAX_PLAYERS_PER_WORLD: 100,
  MAX_GANGS_PER_WORLD: 5,
  MAX_GANG_SIZE: 20,
  // free agents (no gang) may only fill a world up to this, so gang members always have room to join
  FREE_AGENT_CAP: 80,
  TERRITORY_CAP: 0.5, // a gang may hold at most 50% of the map (enforced when territory is built)
  AOI_RADIUS: 200, // metres a player can see other players
  AOI_FAR: 100, // beyond this, updates are sent at half rate
  TICK_HZ: 10,
  MAX_SPEED: 90, // m/s sanity limit for position updates (fast cars ~60)
  WORLD_LIMIT: 6000,
  MOVE_PER_SEC: 40, // max 'move' messages per second per socket
  INVITE_TTL_MS: 10 * 60 * 1000,
  // territory: capture is permanent. one member needs CAPTURE_SECONDS; more members speed it up (sqrt, up to 5)
  CAPTURE_SECONDS: Number(process.env.CAPTURE_SECONDS) || 120, // env override is for testing only
  CAPTURE_DECAY_PER_SEC: 2, // progress drains when nobody of the claimant gang is inside
  INCOME_INTERVAL_MS: 60_000,
  // businesses: bought by a gang on a district it owns, they multiply that district's income but can be raided
  BUSINESSES: { shop: { name: 'Shop', cost: 3000, bonus: 0.5 }, club: { name: 'Night club', cost: 8000, bonus: 1.2 }, lab: { name: 'Lab', cost: 15000, bonus: 2.5 } },
  RAID_SECONDS: 25, // rivals must hold the district this long with no defender inside
  RAID_STEAL: 0.1, // share of the victim treasury
  RAID_STEAL_CAP: 5000,
  RAID_COOLDOWN_MS: 10 * 60_000,
  RAID_LOOT_MS: 10 * 60_000, // a raided business produces no bonus income for this long
  OFFLINE_INCOME_MAX_INTERVALS: 720, // at most 12 h of income is caught up after the server slept
  INCOME_PER_VALUE: 100, // $ per district value per interval
  // combat: the server owns hp / damage / death. Clients only report which player a shot hit.
  MAX_HP: 100,
  RANGE_SLACK: 10, // m of tolerance on top of the weapon range (latency, interpolation)
  MELEE_SLACK: 4,
  HEAD_MULT: 3.2,
  LEG_MULT: 0.75,
  REGEN_DELAY_MS: 6000,
  REGEN_PER_SEC: 2,
  SPAWN_PROTECT_MS: 3000,
  MIN_DEAD_MS: 2000, // earliest a client may report its respawn
  MAX_DEAD_MS: 10_000, // server revives anyway
  KILL_REWARD: 100,
  HIT_BUCKET: 3, // burst of shots a client may have in flight
};

export const ROLES = ['boss', 'underboss', 'captain', 'member', 'recruit'];
export const CAN_INVITE = new Set(['boss', 'underboss', 'captain']);
export const CAN_KICK = new Set(['boss', 'underboss']);

export const validUsername = (s) => typeof s === 'string' && /^[A-Za-z0-9_]{3,16}$/.test(s);
export const validPassword = (s) => typeof s === 'string' && s.length >= 6 && s.length <= 72;
export const validGangName = (s) => typeof s === 'string' && /^[A-Za-z0-9 _-]{3,20}$/.test(s.trim());
export const validTag = (s) => typeof s === 'string' && /^[A-Z0-9]{2,4}$/.test(s);
