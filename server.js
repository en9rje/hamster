const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

let players = {};

io.on('connection', (socket) => {
  io.emit('online', io.engine.clientsCount);

  socket.on('sync', (data) => {
    if (!data || !data.id) return;
    players[data.id] = {
      nick: String(data.nick || 'Игрок').slice(0, 16),
      coins: Number(data.coins) || 0,
      updated: Date.now()
    };
    const top = Object.values(players)
      .sort((a, b) => b.coins - a.coins)
      .slice(0, 20);
    io.emit('top', top);
  });

  socket.on('disconnect', () => {
    io.emit('online', io.engine.clientsCount);
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server running on port ' + PORT));
