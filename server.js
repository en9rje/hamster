const express = require("express");
const path = require("path");
const fs = require("fs");
const app = express();

const pub = path.join(__dirname, "public");
app.use(express.static(pub));

app.get("/", (req, res) => {
  const files = fs.existsSync(pub) ? fs.readdirSync(pub) : [];
  const name = files.find((f) => f.toLowerCase().startsWith("index.html"));
  if (name) return res.sendFile(path.join(pub, name));
  res.status(404).send("index.html не найден. public: " + files.join(", "));
});

const PORT = process.env.PORT || 3000;
app.listen(PORT, "0.0.0.0", () => console.log("Server on " + PORT));
