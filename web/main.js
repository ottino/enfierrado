/**
 * Cliente.
 *
 * El cliente renderiza y manda intención. Nunca decide un resultado: el
 * server es dueño del catálogo, de la economía, de la semilla y del
 * resultado.
 *
 * El canvas es 320x200, la resolución que usaba el original, dibujado con
 * píxeles duros y sin suavizado.
 */

const API = ''; // mismo origen
const PLAYER_ID = 'demo';

const canvas = document.getElementById('screen');
const ctx = canvas.getContext('2d');
ctx.imageSmoothingEnabled = false;

const logEl = document.getElementById('log');
const hudLeft = document.getElementById('hud-left');
const hudRight = document.getElementById('hud-right');

const PALETTE = {
  sky: '#8fa7bd',
  ground: '#6b5a42',
  road: '#3a342c',
  roadEdge: '#c8bda3',
  car: '#9b2f24',
  carDark: '#6d1f18',
  white: '#e8dcc4',
  yellow: '#d9a441',
};

let catalog = null;
let state = null;
let raceAnimation = null;

function log(message, cls = '') {
  const line = document.createElement('div');
  if (cls) line.className = cls;
  line.textContent = message;
  logEl.appendChild(line);
  logEl.scrollTop = logEl.scrollHeight;
}

async function api(path, body) {
  const res = await fetch(API + path, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ playerId: PLAYER_ID, ...body }),
  });
  const data = await res.json();
  if (data && data.error) {
    log(`error: ${data.error}`, 'err');
    return null;
  }
  return data;
}

/* ------------------------------------------------------------------ */
/* Dibujo                                                             */
/* ------------------------------------------------------------------ */

function drawScene(progress = 0, speedKmh = 0, gear = 1) {
  const w = canvas.width;
  const h = canvas.height;

  ctx.fillStyle = PALETTE.sky;
  ctx.fillRect(0, 0, w, h);

  // Horizonte.
  const horizon = 70;
  ctx.fillStyle = PALETTE.ground;
  ctx.fillRect(0, horizon, w, h - horizon);

  // La ruta, con scroll para fingir velocidad.
  const roadTop = horizon + 10;
  const roadBottom = h;
  const roadLeft = 30;
  const roadRight = w - 30;
  ctx.fillStyle = PALETTE.road;
  ctx.fillRect(roadLeft, roadTop, roadRight - roadLeft, roadBottom - roadTop);

  // Línea central punteada, con scroll.
  ctx.fillStyle = PALETTE.roadEdge;
  const scroll = (progress * 400) % 20;
  for (let y = roadTop + scroll; y < roadBottom; y += 20) {
    ctx.fillRect(w / 2 - 1, y, 2, 10);
  }

  // Líneas laterales.
  ctx.fillRect(roadLeft, roadTop, 2, roadBottom - roadTop);
  ctx.fillRect(roadRight - 2, roadTop, 2, roadBottom - roadTop);

  // El auto, visto desde atrás.
  const cx = w / 2;
  const cy = h - 34;
  ctx.fillStyle = PALETTE.carDark;
  ctx.fillRect(cx - 14, cy - 6, 28, 20);
  ctx.fillStyle = PALETTE.car;
  ctx.fillRect(cx - 12, cy - 4, 24, 16);
  ctx.fillStyle = '#2b2118';
  ctx.fillRect(cx - 10, cy + 8, 5, 5);
  ctx.fillRect(cx + 5, cy + 8, 5, 5);
  // Humo del escape cuando se mueve.
  if (speedKmh > 5) {
    ctx.fillStyle = 'rgba(220,210,190,0.5)';
    const puff = (Date.now() / 60) % 3;
    ctx.fillRect(cx - 16 - puff * 2, cy + 12, 4, 3);
    ctx.fillRect(cx + 12 + puff * 2, cy + 12, 4, 3);
  }

 // Lectura del velocímetro, dibujada en el canvas como un tablero.
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(4, 4, 74, 26);
  ctx.fillStyle = PALETTE.yellow;
  ctx.font = '8px monospace';
  ctx.fillText(`${Math.round(speedKmh)} KM/H`, 8, 14);
  ctx.fillStyle = PALETTE.white;
  ctx.fillText(`GEAR ${gear}`, 8, 25);
}

function drawGarage(label) {
  const w = canvas.width;
  const h = canvas.height;
  ctx.fillStyle = '#241a12';
  ctx.fillRect(0, 0, w, h);

  // Un box de garage simple.
  ctx.fillStyle = '#3a2c1e';
  ctx.fillRect(20, 40, w - 40, h - 60);
  ctx.strokeStyle = '#5a4830';
  ctx.strokeRect(20.5, 40.5, w - 41, h - 61);

  // El auto, de costado.
  ctx.fillStyle = PALETTE.car;
  ctx.fillRect(80, 100, 160, 34);
  ctx.fillStyle = PALETTE.carDark;
  ctx.fillRect(80, 120, 160, 14);
  ctx.fillStyle = '#2b2118';
  ctx.fillRect(96, 126, 22, 22);
  ctx.fillRect(206, 126, 22, 22);
  ctx.fillStyle = '#6b6b6b';
  ctx.fillRect(100, 130, 14, 14);
  ctx.fillRect(210, 130, 14, 14);

  ctx.fillStyle = PALETTE.white;
  ctx.font = '8px monospace';
  ctx.fillText(label, 26, 32);
}

/* ------------------------------------------------------------------ */
/* Animación de carrera                                               */
/* ------------------------------------------------------------------ */

function animateRace(result, opponentName) {
  const duration = Math.min(result.elapsedS, 30) * 1000;
  const start = performance.now();
  const topSpeed = Math.max(result.topSpeedKmh, 40);

  raceAnimation = requestAnimationFrame(function frame(now) {
    const t = Math.min(1, (now - start) / duration);
    // Arranca suave, después se mantiene cerca de la velocidad máxima.
    const ramp = Math.min(1, t * 6);
    const speed = topSpeed * ramp * (0.85 + 0.15 * Math.sin(t * 20));
    const gear = 1 + Math.floor(ramp * 3);
    drawScene(t, speed, gear);
    hudLeft.textContent = `${Math.round(t * 100)}%`;
    hudRight.textContent = opponentName;

    if (t < 1) {
      raceAnimation = requestAnimationFrame(frame);
    } else {
      raceAnimation = null;
      drawScene(1, 0, 1);
    }
  });
}

/* ------------------------------------------------------------------ */
/* Acciones                                                           */
/* ------------------------------------------------------------------ */

async function loadCatalog() {
  catalog = await api('/api/catalog');
  if (!catalog) return;
  log(`catalog: ${catalog.cars.length} cars, ${catalog.parts.length} parts`, 'ok');
  log('');
  for (const c of catalog.cars) {
    log(
      `${c.name}  $${c.price}  (stock parts $${c.stockPartsValue})`,
    );
  }
}

async function loadState() {
  state = await api('/api/state');
  if (!state) return;
  hudRight.textContent = `$${state.cash}`;
  if (state.cars.length === 0) {
    drawGarage('no car yet - buy one');
  } else {
    const names = state.cars.map((c) => c.carId).join(', ');
    drawGarage(`garage: ${names}`);
  }
}

async function buyCar() {
  if (!catalog) await loadCatalog();
  const cheapest = catalog.cars.reduce((a, b) => (a.price < b.price ? a : b));
  const res = await api('/api/buy-car', { carId: cheapest.id });
  if (!res) return;
  log(`bought ${cheapest.name} for $${cheapest.price}`, 'ok');
  await loadState();
}

async function tuneCar() {
  if (!state || state.cars.length === 0) {
    log('buy a car first', 'err');
    return;
  }
  const carId = state.cars[0].carId;
  const upgrades = [
    ['tires', 'tires_slick'],
    ['carb', 'carb_4b'],
    ['heads', 'heads_finned'],
    ['exhaust', 'exhaust_headers'],
  ];
  for (const [slot, partId] of upgrades) {
    const def = catalog.parts.find((p) => p.id === partId);
    const bought = await api('/api/buy-part', { partId });
    if (!bought) continue;
    // El nuevo repuesto es el último de la lista.
    const idx = bought.spares.length - 1;
    const fitted = await api('/api/fit', { carId, slot, spareIndex: idx });
    if (fitted) log(`fitted ${def.name} ($${def.price})`, 'ok');
  }
  await loadState();
}

async function raceBot() {
  if (!state || state.cars.length === 0) {
    log('buy a car first', 'err');
    return;
  }
  const carId = state.cars[0].carId;
  const res = await api('/api/race-bot', { carId, difficulty: 1.05 });
  if (!res) return;
  log(
    `vs bot: you ${res.playerTimeS.toFixed(2)}s / bot ${res.botTimeS.toFixed(2)}s`,
    res.won ? 'ok' : 'err',
  );
  log(res.won ? 'you win' : 'you lose');
  animateRace(
    { elapsedS: res.playerTimeS, topSpeedKmh: 180, distanceM: 402 },
    'Rival',
  );
}

async function raceLadder() {
  if (!state || state.cars.length === 0) {
    log('buy a car first', 'err');
    return;
  }
  const carId = state.cars[0].carId;
  const res = await api('/api/race-ladder', { carId });
  if (!res) return;
  log(
    `vs ${res.rung.name}: you ${res.playerTimeS.toFixed(2)}s / bot ${res.botTimeS.toFixed(2)}s`,
    res.won ? 'ok' : 'err',
  );
  animateRace(
    { elapsedS: res.playerTimeS, topSpeedKmh: 180, distanceM: 402 },
    res.rung.name,
  );
}

async function stripCar() {
  if (!state || state.cars.length === 0) {
    log('buy a car first', 'err');
    return;
  }
  const carId = state.cars[0].carId;
  const before = state.cash;
  const owned = state.cars[0];
  for (const slot of Object.keys(owned.build)) {
    const res = await api('/api/remove', { carId, slot });
    if (!res) break;
  }
  // Vendé cada repuesto al precio que pague el server.
  let guard = 0;
  while (state.spares.length > 0 && guard++ < 40) {
    const offer = await api('/api/sell-offer', { index: 0 });
    if (!offer) break;
    const res = await api('/api/sell-spare', { index: 0, offer: offer.offer });
    if (!res) break;
    state = res;
  }
  const after = state?.cash ?? before;
  log(
    `stripped the car: $${before} -> $${after} (${after < before ? 'loss, as it must be' : 'PROFIT! BUG'})`,
    after < before ? 'ok' : 'err',
  );
  await loadState();
}

async function reset() {
  localStorage.clear();
  location.reload();
}

/* ------------------------------------------------------------------ */

document.getElementById('btn-catalog').addEventListener('click', loadCatalog);
document.getElementById('btn-buy').addEventListener('click', buyCar);
document.getElementById('btn-tune').addEventListener('click', tuneCar);
document.getElementById('btn-race').addEventListener('click', raceBot);
document.getElementById('btn-ladder').addEventListener('click', raceLadder);
document.getElementById('btn-strip').addEventListener('click', stripCar);
document.getElementById('btn-reset').addEventListener('click', reset);

drawGarage('loading...');
loadCatalog().then(loadState);
