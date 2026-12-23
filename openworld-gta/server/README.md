# Game server (multiplayer)

Realtime server for the online mode: accounts, gangs, persistent world shards, player sync.

    npm install
    npm run dev        # nodemon, http://localhost:5000
    npm test           # end-to-end rules test (memory store, no database needed)

## Rules (src/game/rules.js)
- A world (shard) holds **100** players and **5** gangs; a gang holds **20** members.
- Free agents (no gang) only fill a world to 80, so gang members can always join.
- Gang, world and cash persist in the store; with `MONGODB_URI` set it is MongoDB, otherwise memory.
- Players only receive others within 200 m (area of interest), as deltas, at 10 Hz.

## Territory (src/game/territory.js, districts.json)
- The 3000 m map is 64 districts (8x8, 375 m). Each has a value (1-5) that sets its income.
- Only gang members capture. One member needs 120 s (`CAPTURE_SECONDS`); more members are faster (sqrt, up to 5).
  Rival gangs inside a neutral district freeze the capture. Progress drains when the claimant leaves.
- Capture is **permanent**: an owned district cannot be taken. A gang may hold at most 50% of the map.
  A gang that disbands releases its districts.
- Owned districts pay `value x $100` into the gang treasury every minute (only while that world is loaded in memory).

## Protocol (socket.io, auth: { token } from POST /api/login or /api/register)
Client -> server: `move [x,y,z,ry,flags]`, `chat {scope,text}`, `gang:create|invite|invites|accept|decline|leave|kick|role` (ack replies).
Server -> client: `capture`, `territory`, `territory:update`, `gang:income`, `hello`, `snap {p,i,g}`, `world`, `gang:state`, `invites`, `chat`, `snapback`, `kicked`.

## Not built yet
Businesses on districts, raids, combat/damage authority, interiors sync,
binary packets, horizontal scaling (one process holds all worlds).

## Combat (server-authoritative)

The server owns hp, damage, death and rewards (`src/game/combat.js`, weapon table in `src/game/weapons.json`,
generated from the client's `WeaponDefs.js`). The server has no map geometry, so the client reports *which player a shot hit*
(`hit {t, w, z, n}`); the server validates weapon, range (from the positions it knows), fire rate, team (no friendly fire),
spawn protection and liveness, then computes the damage itself.

- Events in: `hit`, `died` (client died to NPC/police/etc.), `respawned`.
- Events out: `hurt`, `hitmark`, `hp`, `stats`, `kill` (world feed). Snapshots set flag bit 4 for dead players.
- Dead players cannot move, shoot or capture. Server auto-revives after 10 s. Kills pay $100 and are persisted.
- Not yet covered: explosives, flamethrower, melee. Line-of-sight is trusted to the client (no server map).

### Melee and explosives
`hit` also accepts melee weapons (reach checked with a 4 m slack). `explode {w, x, y, z}` (rpg / grenade) makes the server find every
player inside the blast radius, apply distance falloff, skip allies, and credit the kill to the shooter. Flamethrower is still local-only.

## Businesses and raids
A gang's boss/underboss can build a business on a district the gang owns (`business:buy {district, type}`): shop ($3k, +50% income),
night club ($8k, +120%) or lab ($15k, +250%). The money comes out of the gang treasury (atomic, double-buys are impossible).
Rivals can raid a district that has a business: one rival gang alone inside with no defender for 25 s steals 10% of the owner's
treasury (max $5000), then that district is safe for 10 minutes. Income is also paid for time the server slept (max 12 h).

## Load test
`node src/test/load.mjs 100 20` runs 100 bots (moving, shooting, chatting) for 20 s in one 120 m square, the worst case for
area-of-interest. Local result (bots and server in the same process, in-memory store): 27% of one core, event-loop lag p99 27 ms,
110 MB RSS, ~10 snapshots/s and ~10 KB/s download per player, no errors. Free agents are capped at 80 per world so gang
members always have room (100 players = 80 + 20 in two worlds).
