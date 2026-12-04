import express from 'express';
import http from 'http';
import { Server } from 'socket.io';
import cors from 'cors';

const app = express();
app.use(cors());
app.use(express.json());

const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' },
});

// Active players in memory: { socketId: { id, x, z, heading, color } }
const players = new Map();

io.on('connection', (socket) => {
  console.log(`Player connected: ${socket.id}`);

  // Assign random car color to each player
  const colors = [0x00b4d8, 0xffbe0b, 0x8338ec, 0x3a86ff, 0x2ec4b6];
  const color = colors[Math.floor(Math.random() * colors.length)];

  const newPlayer = { id: socket.id, x: 0, z: 35, heading: 0, color };
  players.set(socket.id, newPlayer);

  // Send existing players to the newly joined player
  socket.emit('currentPlayers', Array.from(players.values()));

  // Notify others about the new player
  socket.broadcast.emit('playerJoined', newPlayer);

  // Receive throttled position updates (20Hz)
  socket.on('playerMove', (data) => {
    const p = players.get(socket.id);
    if (!p) return;
    p.x = data.x;
    p.z = data.z;
    p.heading = data.heading;

    socket.broadcast.emit('playerMoved', {
      id: socket.id,
      x: p.x,
      z: p.z,
      heading: p.heading,
    });
  });

  socket.on('disconnect', () => {
    console.log(`Player disconnected: ${socket.id}`);
    players.delete(socket.id);
    io.emit('playerLeft', socket.id);
  });
});

const PORT = process.env.PORT || 5000;
server.listen(PORT, () => {
  console.log(`Game Server running on http://localhost:${PORT}`);
});