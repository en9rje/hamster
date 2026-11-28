const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use(express.static(path.join(__dirname, 'public')));

const players = new Map();
let state = 'WAIT';
let timer = 5;
let mult = 1;
let crashPoint = 2;
let startedAt = 0;
let roundId = 139621;
let history = [7.22, 3.96, 201.96, 2.04, 1.83, 1.32];
const bets = new Map();

function newCrashPoint() {
  const r = Math.random();
  const v = Math.floor((99 / (1 - r))) / 100;
  return Math.max(1, Math.min(1000, v));
}

function startWait() {
  state = 'WAIT';
  timer = 5;
  mult = 1;
  bets.clear();
  roundId++;
  crashPoint = newCrashPoint();
}

function startRun() {
  state = 'RUN';
  startedAt = Date.now();
  io.emit('crash:start', { roundId });
}

function endRound() {
  state = 'END';
  history = history.concat(Number(crashPoint.toFixed(2))).slice(-20);
  io.emit('crash:end', { crashPoint: crashPoint.toFixed(2), history });
  setTimeout(startWait, 3000);
}

setInterval(() => {
  if (state === 'WAIT') {
    timer = Math.max(0, timer - 0.1);
    io.emit('crash:tick', { state: 'WAIT', timer: timer.toFixed(1) });
    if (timer <= 0) startRun();
  } else if (state === 'RUN') {
    const ms = Date.now() - startedAt;
    mult = Math.exp(0.00008 * ms);
    if (mult >= crashPoint) {
      mult = crashPoint;
      endRound();
    } else {
      io.emit('crash:tick', { state: 'RUN', mult: mult.toFixed(2) });
    }
  }
}, 100);

function sendTop() {
  const list = [...players.values()]
    .filter(p => p.name)
    .sort((a, b) => b.coins - a.coins)
    .slice(0, 10);
  io.emit('leaderboard:update', list);
}
setInterval(sendTop, 3000);

io.on('connection', socket => {
  players.set(socket.id, { name: '', coins: 0 });
  io.emit('online:count', io.engine.clientsCount);

  socket.on('player:sync', d => {
    if (!d) return;
    players.set(socket.id, {
      name: String(d.name || '').slice(0, 20),
      coins: Math.max(0, Math.floor(Number(d.coins) || 0))
    });
  });

  socket.on('crash:bet', d => {
    if (state !== 'WAIT' || !d) return;
    const amount = Math.floor(Number(d.amount) || 0);
    if (amount <= 0) return;
    bets.set(socket.id, { amount, cashed: false });
  });

  socket.on('crash:cashout', () => {
    const b = bets.get(socket.id);
    if (state !== 'RUN' || !b || b.cashed) return;
    b.cashed = true;
    socket.emit('crash:win', { win: Math.floor(b.amount * mult) });
  });

  socket.on('disconnect', () => {
    players.delete(socket.id);
    bets.delete(socket.id);
    io.emit('online:count', io.engine.clientsCount);
  });
});

startWait();
const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server on ' + PORT));
