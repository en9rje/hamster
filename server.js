const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());

// Serve static front-end from ./public
app.use(express.static(path.join(__dirname, "public")));

// Data file
const FILE = path.join(__dirname, "data.json");

// Admin code from env or default
const ADMIN_CODE = process.env.ADMIN_CODE || "en9rje1488";

// In‑memory DB structure
let db = {
  players: {},       // name -> { coins, clickPower, multiplier, hasAutoclicker, lastCaseAt }
  promos: {},        // code -> { coins, used: { [name]: 1 } }
  adminTokens: {}    // name -> true (who is admin)
};

// Load db from file if exists
try {
  const raw = fs.readFileSync(FILE, "utf8");
  Object.assign(db, JSON.parse(raw));
} catch (e) {
  // ignore if file not found / invalid
}

// Save helper
const save = () => {
  try {
    fs.writeFileSync(FILE, JSON.stringify(db, null, 2));
  } catch (e) {
    console.error("Save error", e);
  }
};

// Basic validation helpers
const badName = (n) => {
  if (!n) return true;
  const s = String(n).trim();
  if (["__proto__", "constructor", "prototype"].includes(s)) return true;
  return s.length < 1 || s.length > 16;
};

const cleanName = (n) => String(n || "").trim().slice(0, 16);

// Get or create player
const getPlayer = (name) => {
  if (!db.players[name]) {
    db.players[name] = {
      coins: 0,
      clickPower: 1,
      multiplier: 1,
      hasAutoclicker: false,
      lastCaseAt: 0
    };
  }
  return db.players[name];
};

// Simple admin check by header OR stored token
const isAdmin = (req, playerName) => {
  const adminHeader = req.headers["x-admin"];
  if (adminHeader && adminHeader === ADMIN_CODE) {
    if (playerName) db.adminTokens[playerName] = true;
    return true;
  }
  if (playerName && db.adminTokens[playerName]) return true;
  return false;
};

// -------- Public API --------

// Get player state
app.get("/api/state", (req, res) => {
  const name = cleanName(req.query.name);
  if (badName(name)) return res.status(400).json({ error: "bad_name" });

  const p = getPlayer(name);
  save();
  res.json({
    name,
    coins: p.coins,
    clickPower: p.clickPower,
    multiplier: p.multiplier,
    hasAutoclicker: p.hasAutoclicker
  });
});

// Tap endpoint
app.post("/api/tap", (req, res) => {
  const name = cleanName(req.body.name);
  if (badName(name)) return res.status(400).json({ error: "bad_name" });

  const p = getPlayer(name);

  let count = Number(req.body.count || 1);
  if (!Number.isFinite(count) || count <= 0 || count > 100) {
    return res.status(400).json({ error: "bad_count" });
  }

  const gain = p.clickPower * p.multiplier * count;
  p.coins += gain;
  save();

  res.json({ ok: true, coins: p.coins, gain });
});

// Upgrade click power: +10 per level, price = 100 * (level + 1)
app.post("/api/upgrade", (req, res) => {
  const name = cleanName(req.body.name);
  if (badName(name)) return res.status(400).json({ error: "bad_name" });

  const p = getPlayer(name);
  const level = Math.floor((p.clickPower - 1) / 10);
  const price = 100 * (level + 1);

  if (p.coins < price) {
    return res.status(400).json({ error: "not_enough_coins", price, coins: p.coins });
  }

  p.coins -= price;
  p.clickPower += 10;
  save();

  res.json({ ok: true, coins: p.coins, clickPower: p.clickPower, priceNext: 100 * (level + 2) });
});

// Skins
const SKINS = {
  "basic_suit": { price: 1000, multiplier: 1.5 },
  "gold_suit": { price: 10000, multiplier: 2.0 },
  "diamond_suit": { price: 100000, multiplier: 3.0 }
};

app.post("/api/skin", (req, res) => {
  const name = cleanName(req.body.name);
  const skinId = String(req.body.skin || "");
  if (badName(name)) return res.status(400).json({ error: "bad_name" });
  if (!SKINS[skinId]) return res.status(400).json({ error: "bad_skin" });

  const p = getPlayer(name);
  const skin = SKINS[skinId];

  if (p.coins < skin.price) {
    return res.status(400).json({ error: "not_enough_coins", price: skin.price, coins: p.coins });
  }

  p.coins -= skin.price;
  p.multiplier = skin.multiplier;
  save();

  res.json({ ok: true, coins: p.coins, multiplier: p.multiplier });
});

// Daily case
app.post("/api/case", (req, res) => {
  const name = cleanName(req.body.name);
  if (badName(name)) return res.status(400).json({ error: "bad_name" });

  const p = getPlayer(name);
  const now = Date.now();

  if (now - p.lastCaseAt < 24 * 60 * 60 * 1000) {
    return res.status(400).json({ error: "already_opened" });
  }

  p.lastCaseAt = now;

  const roll = Math.random();
  let reward = { type: "coins", amount: 1000 };

  if (roll < 0.001) {
    p.hasAutoclicker = true;
    reward = { type: "autoclicker", permanent: true };
  } else if (roll < 0.2) {
    reward = { type: "boost", x: 2, durationSec: 60 };
  } else {
    p.coins += 1000;
    reward = { type: "coins", amount: 1000 };
  }

  save();
  res.json({ ok: true, reward, coins: p.coins, hasAutoclicker: p.hasAutoclicker });
});

// Promo code + admin activation
app.post("/api/promo", (req, res) => {
  const name = cleanName(req.body.name);
  const code = String(req.body.code || "").trim().toUpperCase().slice(0, 20);
  if (badName(name) || !code) return res.status(400).json({ error: "bad_input" });

  const p = getPlayer(name);
  const promo = db.promos[code];

  if (!promo) {
    if (code === ADMIN_CODE) {
      db.adminTokens[name] = true;
      save();
      return res.json({ ok: true, admin: true });
    }
    return res.status(404).json({ error: "promo_not_found" });
  }

  if (!promo.used) promo.used = {};
  if (promo.used[name]) return res.status(400).json({ error: "already_used" });

  promo.used[name] = 1;
  p.coins += promo.coins;
  save();

  res.json({ ok: true, coins: p.coins, added: promo.coins });
});

// -------- Admin API --------

app.get("/api/admin/promos", (req, res) => {
  const name = cleanName(req.query.name);
  if (badName(name) || !isAdmin(req, name)) {
    return res.status(403).json({ error: "no" });
  }

  const list = Object.entries(db.promos).map(([code, p]) => ({
    code,
    coins: p.coins,
    used: p.used ? Object.keys(p.used).length : 0
  }));

  res.json(list);
});

app.post("/api/admin/promos", (req, res) => {
  const name = cleanName(req.body.name);
  if (badName(name) || !isAdmin(req, name)) {
    return res.status(403).json({ error: "no" });
  }

  const code = String(req.body.code || "").trim().toUpperCase().slice(0, 20);
  const coins = Math.floor(Number(req.body.coins || 0));

  if (!code || !Number.isFinite(coins) || coins <= 0) {
    return res.status(400).json({ error: "bad" });
  }

  db.promos[code] = { coins, used: {} };
  save();

  res.json({ ok: true });
});

// Leaderboard
app.get("/api/top", (req, res) => {
  const top = Object.entries(db.players)
    .map(([name, p]) => ({ name, coins: p.coins }))
    .sort((a, b) => b.coins - a.coins)
    .slice(0, 50);

  res.json(top);
});

// Start server
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("Hamster server listening on", PORT);
});
  
