const express = require('express');
const http = require('http');
const path = require('path');
const { Server } = require('socket.io');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

app.use('/three', express.static(path.join(__dirname, 'node_modules/three')));
app.use(express.static(path.join(__dirname, 'public')));

const players = new Map();
let id = 0;
let state = 'WAIT';
let timer = 5;
let mult = 1;
let crashAt = 2;
let hist = [];
let bets = new Map();

function newCrashPoint() {
  const r = Math.random();
  return Math.min(1000, Math.max(1, Math.floor((0.97 / (1 - r)) * 100) / 100));
}

function payout(sid) {
  const b = bets.get(sid);
  if (!b || b.done) return;
  b.done = true;
  io.to(sid).emit('crash:win', { amount: Math.floor(b.amount * mult) });
}

function startRound() {
  id++;
  state = 'WAIT';
  timer = 5;
  mult = 1;
  crashAt = newCrashPoint();
  bets = new Map();
}
startRound();

setInterval(() => {
  if (state === 'WAIT') {
    timer -= 0.1;
    if (timer <= 0) {
      state = 'RUN';
      mult = 1;
    }
  } else if (state === 'RUN') {
    mult = Math.round(mult * 1.006 * 1000) / 1000 + 0.002;
    for (const [sid, b] of bets) {
      if (!b.done && b.auto > 1 && mult >= b.auto) payout(sid);
    }
    if (mult >= crashAt) {
      mult = crashAt;
      state = 'CRASH';
      timer = 3;
      hist.push(crashAt);
      hist = hist.slice(-30);
      io.emit('crash:hist', hist);
    }
  } else if (state === 'CRASH') {
    timer -= 0.1;
    if (timer <= 0) startRound();
  }
  io.emit('crash:tick', { id, st: state, m: mult, t: Math.max(0, timer) });
}, 100);

setInterval(() => {
  const top = [...players.values()]
    .sort((a, b) => b.coins - a.coins)
    .slice(0, 20);
  io.emit('top', top);
  io.emit('online', io.engine.clientsCount);
}, 2000);

io.on('connection', (socket) => {
  players.set(socket.id, { name: 'Хомяк', coins: 0 });
  socket.emit('crash:hist', hist);
  io.emit('online', io.engine.clientsCount);

  socket.on('player:sync', (d) => {
    if (!d) return;
    players.set(socket.id, {
      name: String(d.name || 'Хомяк').slice(0, 16),
      coins: Math.max(0, Math.floor(Number(d.coins) || 0))
    });
  });

  socket.on('crash:bet', (d) => {
    if (state !== 'WAIT' || bets.has(socket.id) || !d) return;
    const amount = Math.floor(Number(d.amount) || 0);
    if (amount < 1) return;
    bets.set(socket.id, { amount, auto: Number(d.auto) || 0, done: false });
  });

  socket.on('crash:cash', () => {
    if (state === 'RUN') payout(socket.id);
  });

  socket.on('disconnect', () => {
    players.delete(socket.id);
    io.emit('online', io.engine.clientsCount);
  });
});

const PORT = process.env.PORT || 10000;
server.listen(PORT, () => console.log('Server on ' + PORT));
