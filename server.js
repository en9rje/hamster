const express = require("express");
const fs = require("fs");
const path = require("path");

const app = express();
app.use(express.json());

// Раздаём фронт из ./public
app.use(express.static(path.join(__dirname, "public")));

// Файл базы
const FILE = path.join(__dirname, "data.json");
const ADMIN_CODE = process.env.ADMIN_CODE || "en9rje1488";

// Память
let db = {
  players: {},   // name -> state
  promos: {},    // code -> { coins, autoclicker, used: { [name]:1 } }
  adminTokens: {},
  rocketGames: {} // gameId -> rocket round
};

// Загрузка базы
try {
  const raw = fs.readFileSync(FILE, "utf8");
  Object.assign(db, JSON.parse(raw));
} catch (e) {}

const save = () => {
  try {
    fs.writeFileSync(FILE, JSON.stringify(db, null, 2));
  } catch (e) {
    console.error("save error", e);
  }
};

// ===== helpers =====
const badName = (n) => {
  if (!n) return true;
  const s = String(n).trim();
  if (["__proto__", "constructor", "prototype"].includes(s)) return true;
  return s.length < 1 || s.length > 32;
};

const cleanName = (n) => String(n || "").trim().slice(0, 32);

const getPlayer = (name) => {
  if (!db.players[name]) {
    db.players[name] = {
      coins: 0,
      clickPower: 1,
      skins: ["classic"], // сразу базовый скин
      hasAutoclicker: false,
      boostUntil: 0,
      lastCaseAt: 0
    };
  }
  return db.players[name];
};

const isAdmin = (req, playerName) => {
  const h = req.headers["x-admin"];
  if (h && h === ADMIN_CODE) {
    if (playerName) db.adminTokens[playerName] = true;
    return true;
  }
  if (playerName && db.adminTokens[playerName]) return true;
  return false;
};

// ===== конфиг скинов (как на скрине) =====
const SKINS = {
  classic: {
    title: "Классик",
    bonusClick: 1,  // x1 к тапу
    price: 0
  },
  boss: {
    title: "Босс в костюме",
    bonusClick: 2,  // x2 к тапу
    price: 50_000
  },
  cowboy: {
    title: "Ковбой",
    bonusClick: 3,
    price: 500_000
  },
  ninja: {
    title: "Ниндзя",
    bonusClick: 5,
    price: 5_000_000
  },
  cosmonaut: {
    title: "Космонавт",
    bonusClick: 8,
    price: 50_000_000
  },
  goldking: {
    title: "Золотой король",
    bonusClick: 15,
    price: 500_000_000
  }
};

// ===== STATE =====
app.get("/api/state", (req, res) => {
  const name = cleanName(req.query.name);
  if (badName(name)) return res.status(400).json({ error: "bad_name" });

  const p = getPlayer(name);
  const now = Date.now();
  const hasBoost = now < p.boostUntil;
  const boostRemaining = hasBoost ? Math.floor((p.boostUntil - now) / 1000) : 0;

  save();
  res.json({
    name,
    coins: p.coins,
    clickPower: p.clickPower,
    hasAutoclicker: p.hasAutoclicker,
    boostActive: hasBoost,
    boostRemaining
  });
});

// ===== TAP =====
app.post("/api/tap", (req, res) => {
  const name = cleanName(req.body.name);
  if (badName(name)) return res.status(400).json({ error: "bad_name" });

  const p = getPlayer(name);
  let count = Number(req.body.count || 1);
  if (!Number.isFinite(count) || count <= 0 || count > 100) {
    return res.status(400).json({ error: "bad_count" });
  }

  const now = Date.now();
  const boostX = now < p.boostUntil ? 2 : 1;
  const gain = p.clickPower * boostX * count;
  p.coins += gain;
  save();

  res.json({ ok: true, coins: p.coins, gain });
});

// ===== SKINS API =====
app.get("/api/skins", (req, res) => {
  const name = cleanName(req.query.name || "");
  const p = badName(name) ? null : db.players[name];

  const owned = p ? new Set(p.skins || []) : new Set();
  const list = Object.entries(SKINS).map(([id, s]) => ({
    id,
    title: s.title,
    bonusClick: s.bonusClick,
    price: s.price,
    owned: owned.has(id)
  }));

  res.json(list);
});

app.post("/api/skins/buy", (req, res) => {
  const name = cleanName(req.body.name);
  const skinId = String(req.body.skin || "");
  if (badName(name)) return res.status(400).json({ error: "bad_name" });
  if (!SKINS[skinId]) return res.status(400).json({ error: "bad_skin" });

  const p = getPlayer(name);
  if (!p.skins) p.skins = ["classic"];

  // если уже куплен
  if (p.skins.includes(skinId)) {
    return res.status(400).json({ error: "already_owned" });
  }

  const skin = SKINS[skinId];
  if (p.coins < skin.price) {
    return res.status(400).json({ error: "not_enough_coins", price: skin.price, coins: p.coins });
  }

  p.coins      -= skin.price;
  p.clickPower += skin.bonusClick;
  p.skins.push(skinId);
  save();

  res.json({ ok: true, coins: p.coins, clickPower: p.clickPower, skins: p.skins });
});

// ===== DAILY CASE =====
// 1000 / x2 на 1 минуту / автокликер навсегда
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
  let reward;

  if (roll < 0.001) {
    // ~0.1%
    p.hasAutoclicker = true;
    reward = { type: "autoclicker", permanent: true };
  } else if (roll < 0.2) {
    // ~19.9%
    p.boostUntil = now + 60 * 1000;
    reward = { type: "boost", x: 2, durationSec: 60 };
  } else {
    // 80%
    p.coins += 1000;
    reward = { type: "coins", amount: 1000 };
  }

  save();
  res.json({ ok: true, reward, coins: p.coins, hasAutoclicker: p.hasAutoclicker });
});

// ===== ROCKET GAME (депалка-ракетка) =====
function randomCrashMultiplier() {
  const r = Math.random();
  const m = 1 / (1 - r);            // экспоненциальное распределение
  return Math.min(20, Math.max(1.01, parseFloat(m.toFixed(2))));
}

function makeGameId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// старт раунда
app.post("/api/rocket/start", (req, res) => {
  const name = cleanName(req.body.name);
  const bet = Math.floor(Number(req.body.bet || 0));
  if (badName(name)) return res.status(400).json({ error: "bad_name" });
  if (!Number.isFinite(bet) || bet < 1 || bet > 10_000_000_000) {
    return res.status(400).json({ error: "bad_bet" });
  }

  const p = getPlayer(name);
  if (p.coins < bet) return res.status(400).json({ error: "not_enough_coins" });

  p.coins -= bet; // снимаем ставку
  const crash = randomCrashMultiplier();
  const gameId = makeGameId();

  db.rocketGames[gameId] = {
    name,
    bet,
    crash,
    cashedOut: false,
    result: null
  };

  save();

  res.json({ ok: true, gameId, bet, coins: p.coins });
});

// забрать
app.post("/api/rocket/cashout", (req, res) => {
  const name = cleanName(req.body.name);
  const gameId = String(req.body.gameId || "");
  const at = parseFloat(req.body.at);

  if (badName(name)) return res.status(400).json({ error: "bad_name" });
  if (!db.rocketGames[gameId]) return res.status(404).json({ error: "game_not_found" });
  if (!Number.isFinite(at) || at < 1.0) return res.status(400).json({ error: "bad_multiplier" });

  const g = db.rocketGames[gameId];
  const p = getPlayer(name);

  if (g.name !== name) return res.status(403).json({ error: "not_your_game" });
  if (g.cashedOut) return res.status(400).json({ error: "already_cashed" });

  let win = false;
  let amount = 0;

  if (at < g.crash) {
    win = true;
    amount = Math.floor(g.bet * at);
    p.coins += amount;
  } else {
    win = false;
    amount = 0;
  }

  g.cashedOut = true;
  g.result = { win, amount, at, crash: g.crash };
  save();

  res.json({ ok: true, win, amount, at, crash: g.crash, coins: p.coins });
});

// ===== PROMOS & ADMIN PANEL =====
app.post("/api/promo", (req, res) => {
  const name = cleanName(req.body.name);
  const code = String(req.body.code || "").trim().toUpperCase().slice(0, 32);
  if (badName(name) || !code) return res.status(400).json({ error: "bad_input" });

  const p = getPlayer(name);

  if (code === ADMIN_CODE) {
    db.adminTokens[name] = true;
    save();
    return res.json({ ok: true, admin: true });
  }

  const promo = db.promos[code];
  if (!promo) return res.status(404).json({ error: "promo_not_found" });

  if (!promo.used) promo.used = {};
  if (promo.used[name]) return res.status(400).json({ error: "already_used" });

  promo.used[name] = 1; // один раз на игрока

  if (promo.coins) p.coins += promo.coins;
  if (promo.autoclicker) p.hasAutoclicker = true;

  save();
  res.json({ ok: true, coins: p.coins, added: promo.coins || 0, autoclicker: !!promo.autoclicker });
});

app.get("/api/admin/promos", (req, res) => {
  const name = cleanName(req.query.name);
  if (badName(name) || !isAdmin(req, name)) return res.status(403).json({ error: "no" });

  const list = Object.entries(db.promos).map(([code, p]) => ({
    code,
    coins: p.coins || 0,
    autoclicker: !!p.autoclicker,
    used: p.used ? Object.keys(p.used).length : 0
  }));

  res.json(list);
});

app.post("/api/admin/promos", (req, res) => {
  const name = cleanName(req.body.name);
  if (badName(name) || !isAdmin(req, name)) return res.status(403).json({ error: "no" });

  const code = String(req.body.code || "").trim().toUpperCase().slice(0, 32);
  const coins = Math.floor(Number(req.body.coins || 0));
  const autoclicker = !!req.body.autoclicker;

  if (!code || (!Number.isFinite(coins) && !autoclicker)) {
    return res.status(400).json({ error: "bad" });
  }

  db.promos[code] = {
    coins: coins > 0 ? coins : 0,
    autoclicker,
    used: {}
  };
  save();

  res.json({ ok: true });
});

app.post("/api/admin/grant", (req, res) => {
  const adminName = cleanName(req.body.adminName);
  if (badName(adminName) || !isAdmin(req, adminName)) return res.status(403).json({ error: "no" });

  const targetName = cleanName(req.body.target);
  if (badName(targetName)) return res.status(400).json({ error: "bad_target" });

  const coins = Math.floor(Number(req.body.coins || 0));
  const autoclicker = !!req.body.autoclicker;

  const p = getPlayer(targetName);
  if (coins > 0) p.coins += coins;
  if (autoclicker) p.hasAutoclicker = true;
  save();

  res.json({ ok: true, target: targetName, coins: p.coins, autoclicker: p.hasAutoclicker });
});

// ===== TOP =====
app.get("/api/top", (req, res) => {
  const top = Object.entries(db.players)
    .map(([name, p]) => ({ name, coins: p.coins }))
    .sort((a, b) => b.coins - a.coins)
    .slice(0, 50);

  res.json(top);
});

// ===== START SERVER =====
const PORT = process.env.PORT || 3000;
app.listen(PORT, () => {
  console.log("Hamster server listening on", PORT);
});
    
