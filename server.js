const express = require("express");
const path = require("path");
const fs = require("fs");
const app = express();

const dirs = [path.join(__dirname, "public"), __dirname];
dirs.forEach((d) => app.use(express.static(d)));

app.get("/", (req, res) => {
  for (const d of dirs) {
    const f = path.join(d, "index.html");
    if (fs.existsSync(f)) return res.sendFile(f);
  }
  const list = (d) => (fs.existsSync(d) ? fs.readdirSync(d).join(", ") : "папки нет");
  res.status(404).send(
    "index.html не найден.<br>Корень: " + list(__dirname) +
    "<br>public: " + list(path.join(__dirname, "public"))
  );
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => console.log("Server on " + PORT));
