// ЛПЗ №8 — тонкий API між базою PostGIS (робота №7) і веб-картою
const path = require('path');
const express = require('express');
const { Pool } = require('pg');

// Підключення до бази з роботи №7 (контейнер postgis-lab)
const pool = new Pool({
  host: '127.0.0.1',
  port: Number(process.env.DB_PORT || 21702),
  user: 'postgres',
  password: 'lab',
  database: 'postgres',
});

const app = express();
app.use(express.static(path.join(__dirname, 'public')));

function parseNum(value) {
  if (value === undefined || value === null || String(value).trim() === '') {
    return NaN;
  }
  return Number(value);
}

// Рядки з колонкою geometry (GeoJSON-геометрія) -> GeoJSON FeatureCollection
function featureCollection(rows) {
  return {
    type: 'FeatureCollection',
    features: rows.map(({ geometry, ...properties }) => ({
      type: 'Feature',
      geometry,
      properties,
    })),
  };
}

// Полігони парків і університетів; площу рахує база
app.get('/api/areas', async (req, res) => {
  const { rows } = await pool.query(`
    SELECT name, kind, round(ST_Area(geom::geography)) AS area_m2,
           ST_AsGeoJSON(geom)::json AS geometry
    FROM areas`);
  res.json(featureCollection(rows));
});

// Завдання 1. Заклади з номером кластера DBSCAN (null — шум); eps у метрах
app.get('/api/clusters', async (req, res) => {
  const eps = parseNum(req.query.eps);
  if (!Number.isFinite(eps) || eps <= 0) {
    return res.status(400).json({ error: 'Параметр eps має бути додатним числом (у метрах)' });
  }

  const { rows } = await pool.query(
    `SELECT name, category,
            ST_ClusterDBSCAN(ST_Transform(geom::geometry, 32636), eps := $1::double precision, minpoints := 5) OVER () AS cluster,
            ST_AsGeoJSON(geom)::json AS geometry
     FROM places
     WHERE category IN ('кафе', 'ресторан', 'фастфуд', 'магазин')`,
    [eps]
  );

  res.json(featureCollection(rows));
});

// Завдання 2. Об'єкти в радіусі r метрів від точки (lat, lon), найближчі першими
app.get('/api/within', async (req, res) => {
  const lat = parseNum(req.query.lat);
  const lon = parseNum(req.query.lon);
  const r = parseNum(req.query.r);

  if (!Number.isFinite(lat) || lat < -90 || lat > 90) {
    return res.status(400).json({ error: 'Параметр lat має бути числом від −90 до 90' });
  }
  if (!Number.isFinite(lon) || lon < -180 || lon > 180) {
    return res.status(400).json({ error: 'Параметр lon має бути числом від −180 до 180' });
  }
  if (!Number.isFinite(r) || r <= 0) {
    return res.status(400).json({ error: 'Параметр r має бути додатним числом (у метрах)' });
  }

  const { rows } = await pool.query(
    `SELECT name, category,
            round(ST_Distance(geom, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography)) AS distance_m,
            ST_AsGeoJSON(geom)::json AS geometry
     FROM places
     WHERE ST_DWithin(geom, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography, $3)
     ORDER BY ST_Distance(geom, ST_SetSRID(ST_MakePoint($2, $1), 4326)::geography)`,
    [lat, lon, r]
  );

  res.json(featureCollection(rows));
});

// Обробник помилок сервера, щоб браузер завжди отримував JSON
app.use((err, req, res, next) => {
  console.error(err);
  res.status(500).json({ error: err.message || 'Внутрішня помилка сервера' });
});

const PORT = Number(process.env.PORT) || 21703;
app.listen(PORT, '127.0.0.1', error => {
  if (error) {
    console.error(
      `Не вдалося запустити сервер на порту ${PORT} (${error.code}).`,
      'Найімовірніше, попередній сервер ще працює в іншому вікні терміналу: зупиніть його (Ctrl+C).'
    );
    process.exit(1);
  }
  console.log(`Карта: http://localhost:${PORT}`);
});
