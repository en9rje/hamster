const express = require("express");
const fs = require("fs");
const path = require("path");
const app = express();
app.use(express.json());

const FILE = path.join(__dirname, "data.json");
const ADMIN = process.env.ADMIN_CODE || "1487";
let db = {
  scores: {}, inbox: {},
  promos: { HAMSTER: { coins: 10000, used: {} }, KOMBAT: { coins: 10000, used: {} } }
};
try { db = Object.assign(db, JSON.parse(fs.readFileSync(FILE, "utf8"))); } catch (e) {}
const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(db)); } catch (e) {} };
const bad = (n) => !n || ["__proto__", "constructor", "prototype"].includes(n);
const clean = (s) => String(s || "").trim().slice(0, 16);
const isAdmin = (req) => req.headers["x-admin"] === ADMIN;

app.get("/api/top", (req, res) => {
  res.json(Object.entries(db.scores).map(([name, score]) => ({ name, score })).sort((a, b) => b.score - a.score).slice(0, 10));
});
app.post("/api/score", (req, res) => {
  const name = clean(req.body.name), score = Math.floor(Number(req.body.score));
  if (bad(name) || !isFinite(score) || score < 0) return res.status(400).json({ error: "bad" });
  if (!(name in db.scores) || score > db.scores[name]) { db.scores[name] = score; save(); }
  res.json({ ok: true });
});

app.post("/api/promo", (req, res) => {
  const name = clean(req.body.name), code = String(req.body.code || "").trim().toUpperCase();
  if (bad(name) || bad(code) || !db.promos[code]) return res.status(404).json({ error: "Промокод не найден" });
  const p = db.promos[code];
  if (p.used[name]) return res.status(400).json({ error: "Уже использован" });
  p.used[name] = 1; save();
  res.json({ coins: p.coins });
});

app.get("/api/inbox", (req, res) => {
  const name = clean(req.query.name);
  if (bad(name)) return res.json([]);
  const list = db.inbox[name] || [];
  if (list.length) { delete db.inbox[name]; save(); }
  res.json(list);
});

app.get("/api/admin/promos", (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "no" });
  res.json(Object.entries(db.promos).map(([code, p]) => ({ code, coins: p.coins, used: Object.keys(p.used).length })));
});
app.post("/api/admin/promos", (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "no" });
  const code = String(req.body.code || "").trim().toUpperCase().slice(0, 20);
  const coins = Math.floor(Number(req.body.coins));
  if (bad(code) || !(coins > 0)) return res.status(400).json({ error: "bad" });
  db.promos[code] = { coins, used: {} }; save();
  res.json({ ok: true });
});
app.delete("/api/admin/promos/:code", (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "no" });
  delete db.promos[req.params.code.toUpperCase()]; save();
  res.json({ ok: true });
});
app.post("/api/admin/give", (req, res) => {
  if (!isAdmin(req)) return res.status(403).json({ error: "no" });
  const name = clean(req.body.name);
  if (bad(name)) return res.status(400).json({ error: "bad" });
  const msg = {};
  const coins = Math.floor(Number(req.body.coins));
  if (coins > 0) msg.coins = coins;
  if (req.body.auto) msg.auto = true;
  if (req.body.reset) { msg.reset = true; delete db.scores[name]; }
  (db.inbox[name] = db.inbox[name] || []).push(msg);
  save();
  res.json({ ok: true });
});

const RATE = 0.00012;
const seen = new Map();
const history = [];
let round;
function newRound() {
  const r = Math.random();
  const crashAt = Math.min(100, Math.max(1, Math.floor((0.96 / (1 - r)) * 100) / 100));
  round = { id: (round ? round.id : 0) + 1, phase: "wait", start: Date.now() + 5000, flyStart: 0, endAt: 0, crashAt, bets: new Map() };
}
newRound();
const curMult = () => Math.min(round.crashAt, Math.floor(Math.exp(RATE * (Date.now() - round.flyStart)) * 100) / 100);

setInterval(() => {
  const now = Date.now();
  if (round.phase === "wait" && now >= round.start) { round.phase = "fly"; round.flyStart = now; }
  if (round.phase === "fly") {
    const m = curMult();
    for (const b of round.bets.values()) {
      if (!b.cash && b.auto > 1 && m >= b.auto && b.auto <= round.crashAt) b.cash = b.auto;
    }
    if (m >= round.crashAt) {
      round.phase = "crash"; round.endAt = now;
      history.unshift(round.crashAt); history.length = Math.min(history.length, 12);
    }
  }
  if (round.phase === "crash" && now - round.endAt > 3000) newRound();
}, 50);

app.get("/api/crash", (req, res) => {
  const now = Date.now();
  if (req.query.id) seen.set(String(req.query.id).slice(0, 20), now);
  for (const [k, t] of seen) if (now - t > 10000) seen.delete(k);
  res.json({
    id: round.id, phase: round.phase,
    mult: round.phase === "fly" ? curMult() : round.phase === "crash" ? round.crashAt : 1,
    left: round.phase === "wait" ? Math.max(0, round.start - now) : 0,
    bets: [...round.bets.entries()].map(([name, b]) => ({ name, bet: b.bet, cash: b.cash })),
    history, online: seen.size
  });
});
app.post("/api/crash/bet", (req, res) => {
  const name = clean(req.body.name), bet = Math.floor(Number(req.body.bet));
  const auto = Number(req.body.auto) || 0;
  if (round.phase !== "wait" || bad(name) || !(bet > 0) || bet > 1e12 || round.bets.has(name)) return res.status(400).json({ error: "bad" });
  round.bets.set(name, { bet, auto: auto > 1 ? Math.min(auto, 100) : 0, cash: 0 });
  res.json({ ok: true });
});
app.post("/api/crash/cancel", (req, res) => {
  const name = clean(req.body.name);
  const b = round.bets.get(name);
  if (round.phase !== "wait" || !b) return res.status(400).json({ error: "bad" });
  round.bets.delete(name);
  res.json({ refund: b.bet });
});
app.post("/api/crash/cash", (req, res) => {
  const b = round.bets.get(clean(req.body.name));
  if (round.phase !== "fly" || !b || b.cash) return res.status(400).json({ error: "bad" });
  const m = curMult();
  if (m >= round.crashAt) return res.status(400).json({ error: "late" });
  b.cash = m;
  res.json({ cash: m });
});

app.use(express.static(path.join(__dirname, "public")));
const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => console.log("Server on " + PORT));
