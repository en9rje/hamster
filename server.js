const express = require("express");
const fs = require("fs");
const path = require("path");
const app = express();
app.use(express.json());

const FILE = path.join(__dirname, "data.json");
let db = new Map();
try { db = new Map(Object.entries(JSON.parse(fs.readFileSync(FILE, "utf8")))); } catch (e) {}
const save = () => { try { fs.writeFileSync(FILE, JSON.stringify(Object.fromEntries(db))); } catch (e) {} };

app.get("/api/top", (req, res) => {
  const top = [...db.entries()]
    .map(([name, score]) => ({ name, score }))
    .sort((a, b) => b.score - a.score)
    .slice(0, 10);
  res.json(top);
});

app.post("/api/score", (req, res) => {
  const name = String(req.body.name || "").trim().slice(0, 16);
  const score = Math.floor(Number(req.body.score));
  if (!name || !isFinite(score) || score < 0) return res.status(400).json({ error: "bad" });
  if (!db.has(name) || score > db.get(name)) { db.set(name, score); save(); }
  res.json({ ok: true });
});

app.use(express.static(path.join(__dirname, "public")));

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => console.log("Server on " + PORT));
