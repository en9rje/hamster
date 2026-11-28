const express = require('express');
const http = require('http');
const WebSocket = require('ws');

const app = express();
app.use(express.static('public'));
const server = http.createServer(app);
const wss = new WebSocket.Server({ server });

let phase = 'wait';
let mult = 1;
let waitLeft = 8;
let crashPoint = 2;
let startTime = 0;
let history = [];
const bets = new Map();

function newCrashPoint() {
  const r = Math.random();
  const v = Math.floor((100 * 0.95) / (1 - r)) / 100;
  return Math.min(100, Math.max(1, v));
}

function send(ws, obj) {
  if (ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(obj));
}

function broadcast(obj) {
  wss.clients.forEach((c) => send(c, obj));
}

function snapshot() {
  const list = [];
  bets.forEach((b) => list.push({ name: b.name, amount: b.amount, cashed: b.cashed ? b.cashMult : 0 }));
  return {
    type: 'state',
    phase,
    mult: Math.round(mult * 100) / 100,
    waitLeft: Math.ceil(waitLeft),
    history,
    online: wss.clients.size,
    bets: list,
  };
}

setInterval(() => {
  if (phase === 'wait') {
    waitLeft -= 0.1;
    if (waitLeft <= 0) {
      phase = 'run';
      mult = 1;
      crashPoint = newCrashPoint();
      startTime = Date.now();
    }
  } else if (phase === 'run') {
    const t = (Date.now() - startTime) / 1000;
    mult = Math.exp(0.1 * t);
    if (mult >= crashPoint) {
      mult = crashPoint;
      phase = 'crash';
      history.unshift(Math.round(crashPoint * 100) / 100);
      history = history.slice(0, 10);
      waitLeft = 4;
    }
  } else if (phase === 'crash') {
    waitLeft -= 0.1;
    if (waitLeft <= 0) {
      phase = 'wait';
      waitLeft = 8;
      mult = 1;
      bets.clear();
    }
  }
  broadcast(snapshot());
}, 100);

wss.on('connection', (ws) => {
  send(ws, snapshot());
  ws.on('message', (raw) => {
    let m;
    try { m = JSON.parse(raw); } catch (e) { return; }
    if (m.type === 'bet' && phase === 'wait' && !bets.has(ws)) {
      const amount = Math.floor(Number(m.amount));
      if (amount > 0) {
        bets.set(ws, {
          name: String(m.name || 'Хомяк').slice(0, 12),
          amount,
          cashed: false,
          cashMult: 0,
        });
      }
    }
    if (m.type === 'cashout' && phase === 'run') {
      const b = bets.get(ws);
      if (b && !b.cashed) {
        b.cashed = true;
        b.cashMult = Math.round(mult * 100) / 100;
        send(ws, { type: 'win', amount: Math.floor(b.amount * b.cashMult) });
      }
    }
  });
  ws.on('close', () => {});
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log('Server on ' + PORT));
