const express = require('express');
const fs = require('fs');
const path = require('path');

const app = express();
const PORT = process.env.PORT || 3000;
const DATA_FILE = path.join(__dirname, 'data.json');

app.use(express.json());
// Отдаем index.html и другие файлы из папки public
app.use(express.static(path.join(__dirname, 'public')));

// Если файла data.json еще нет — создаем его
if (!fs.existsSync(DATA_FILE)) {
  fs.writeFileSync(DATA_FILE, JSON.stringify({ message: 'Привет с Render!' }, null, 2));
}

// Получить данные
app.get('/api/data', (req, res) => {
  const data = fs.readFileSync(DATA_FILE, 'utf8');
  res.json(JSON.parse(data));
});

// Сохранить новые данные
app.post('/api/data', (req, res) => {
  fs.writeFileSync(DATA_FILE, JSON.stringify(req.body, null, 2));
  res.json({ status: 'ok', saved: req.body });
});

app.listen(PORT, () => console.log(`Сервер запущен на порту ${PORT}`));
