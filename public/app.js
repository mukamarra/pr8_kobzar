// ЛПЗ №8 — веб-карта (Студент №10: R = 400 м, eps = 100 м)
const UNIVERSITY = [50.42891, 30.47708];          // [широта, довгота] — порядок Leaflet

const map = L.map('map').setView(UNIVERSITY, 15);

const osmLayer = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; учасники <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
}).addTo(map);

const cartoLayer = L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
  maxZoom: 19,
  attribution: '&copy; учасники <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> &copy; CARTO',
});

// Назви приходять з OpenStreetMap, тож перед вставкою в HTML їх екрануємо
function escapeHtml(text) {
  return String(text ?? '').replace(/[&<>"']/g, c => ({
    '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
  }[c]));
}

// Відповідь API -> дані; відповідь з помилкою (400, 500) -> виняток з текстом помилки сервера
function getJson(url) {
  return fetch(url).then(response => response.json().then(data => {
    if (!response.ok) throw new Error(data.error || `HTTP ${response.status}`);
    return data;
  }));
}

// --- 1. Полігони з площею, порахованою в базі ---
map.createPane('areasPane');
map.getPane('areasPane').style.zIndex = 350;

const areasLayer = L.layerGroup().addTo(map);

getJson('/api/areas').then(data => {
  L.geoJSON(data, {
    pane: 'areasPane',
    style: feature => ({
      color: feature.properties.kind === 'університет' ? '#7b3294' : '#1a9850',
      weight: 2,
      fillOpacity: 0.2,
    }),
    onEachFeature: (feature, layer) => layer.bindPopup(
      `<b>${escapeHtml(feature.properties.name)}</b><br>площа: ${feature.properties.area_m2.toLocaleString('uk-UA')} м²`
    ),
  }).addTo(areasLayer);
});

// --- 2. Заклади, розфарбовані за кластерами (Завдання 3) ---
const clusterLayer = L.layerGroup().addTo(map);

function clusterColor(cluster) {
  if (cluster === null) return '#9e9e9e';                    // шум — сірий
  return `hsl(${(cluster * 137.5) % 360}, 75%, 42%)`;        // сусідні номери — далекі відтінки
}

function loadClusters() {
  const eps = document.getElementById('eps').value;
  const infoEl = document.getElementById('clusterInfo');

  getJson(`/api/clusters?eps=${encodeURIComponent(eps)}`)
    .then(data => {
      clusterLayer.clearLayers();

      const clusterIds = new Set();
      let noiseCount = 0;

      L.geoJSON(data, {
        pointToLayer: (feature, latlng) => {
          const { name, category, cluster } = feature.properties;
          if (cluster === null) {
            noiseCount++;
          } else {
            clusterIds.add(cluster);
          }

          const title = name ? escapeHtml(name) : 'без назви';
          const clusterLabel = cluster === null ? 'шум' : `кластер #${cluster}`;

          return L.circleMarker(latlng, {
            radius: 5.5,
            color: '#222',
            weight: 1,
            fillColor: clusterColor(cluster),
            fillOpacity: 0.85,
          }).bindTooltip(`<b>${title}</b><br>${escapeHtml(category)}<br>${clusterLabel}`);
        },
      }).addTo(clusterLayer);

      infoEl.textContent =
        `eps = ${eps} м: закладів ${data.features.length}, ` +
        `кластерів ${clusterIds.size}, шуму ${noiseCount}`;
    })
    .catch(err => {
      infoEl.textContent = `Помилка: ${err.message}`;
    });
}

document.getElementById('eps').addEventListener('change', loadClusters);
loadClusters();

// --- 3. Об'єкти в радіусі: по кліку на карті або від університету (Завдання 4) ---
const withinLayer = L.layerGroup().addTo(map);

function showWithin(lat, lon) {
  const rRaw = document.getElementById('radius').value.trim();
  const infoEl = document.getElementById('withinInfo');
  const listEl = document.getElementById('withinList');

  getJson(`/api/within?lat=${lat}&lon=${lon}&r=${encodeURIComponent(rRaw)}`)
    .then(data => {
      withinLayer.clearLayers();
      listEl.innerHTML = '';

      const r = Number(rRaw);
      L.circle([lat, lon], {
        radius: r,
        color: '#1d4ed8',
        weight: 2,
        fillColor: '#3b82f6',
        fillOpacity: 0.08,
        interactive: false,
      }).addTo(withinLayer);

      L.geoJSON(data, {
        pointToLayer: (feature, latlng) => {
          const { name, category, distance_m } = feature.properties;
          const title = name ? escapeHtml(name) : 'без назви';
          return L.circleMarker(latlng, {
            radius: 9,
            color: '#d90429',
            weight: 2.5,
            fill: false,
          }).bindTooltip(`<b>${title}</b><br>${escapeHtml(category)}, ${distance_m} м`);
        },
      }).addTo(withinLayer);

      infoEl.textContent = `У радіусі ${r} м знайдено об'єктів: ${data.features.length}`;

      data.features.slice(0, 10).forEach(feature => {
        const { name, category, distance_m } = feature.properties;
        const li = document.createElement('li');
        li.textContent = `${name || 'без назви'} (${category}) — ${distance_m} м`;
        listEl.appendChild(li);
      });
    })
    .catch(err => {
      withinLayer.clearLayers();
      listEl.innerHTML = '';
      infoEl.textContent = `Помилка: ${err.message}`;
    });
}

map.on('click', event => showWithin(event.latlng.lat, event.latlng.lng));
document.getElementById('university').addEventListener('click', () => showWithin(...UNIVERSITY));

// --- 4. Бонус (Завдання 6): перемикач шарів і легенда ---
L.control.layers(
  {
    'OpenStreetMap': osmLayer,
    'CARTO Voyager (резервна OSM)': cartoLayer,
  },
  {
    'Полігони (парки й університети)': areasLayer,
    'Заклади (кластери DBSCAN)': clusterLayer,
    'Пошук у радіусі': withinLayer,
  },
  { collapsed: false }
).addTo(map);

const legend = L.control({ position: 'bottomleft' });
legend.onAdd = () => {
  const div = L.DomUtil.create('div', 'legend');
  div.innerHTML = `
    <div class="legend-title">Легенда</div>
    <div class="legend-row"><span class="legend-box" style="border-color:#1a9850;background:rgba(26,152,80,0.2)"></span> Парки та сквери</div>
    <div class="legend-row"><span class="legend-box" style="border-color:#7b3294;background:rgba(123,50,148,0.2)"></span> Території університетів</div>
    <div class="legend-row"><span class="legend-dot" style="background:hsl(200,75%,42%)"></span> Заклади кластера (колір — номер кластера)</div>
    <div class="legend-row"><span class="legend-dot" style="background:#9e9e9e"></span> Шум (поодинокі заклади)</div>
    <div class="legend-row"><span class="legend-ring"></span> Об'єкти в обраному радіусі</div>
  `;
  return div;
};
legend.addTo(map);
