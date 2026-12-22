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
