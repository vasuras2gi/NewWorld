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

## Protocol (socket.io, auth: { token } from POST /api/login or /api/register)
Client -> server: `move [x,y,z,ry,flags]`, `chat {scope,text}`, `gang:create|invite|invites|accept|decline|leave|kick|role` (ack replies).
Server -> client: `hello`, `snap {p,i,g}`, `world`, `gang:state`, `invites`, `chat`, `snapback`, `kicked`.

## Not built yet
Territory capture (50% map cap constant exists), businesses, combat/damage authority, interiors sync,
binary packets, horizontal scaling (one process holds all worlds).
