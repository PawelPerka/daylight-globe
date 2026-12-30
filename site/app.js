{
const $ = id => document.getElementById(id), DAY = 864e5, geo = d3;
const countries = topojson.feature(WORLD, WORLD.objects.countries).features;
countries.forEach(f => { // bounds for finding a click; centre and reach for skipping what is out of sight
  f.box = geo.geoBounds(f); f.mid = geo.geoCentroid(f); f.reach = 0;
  for (const poly of f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates)
    for (const p of poly[0]) f.reach = Math.max(f.reach, geo.geoDistance(p, f.mid));
});

/* ---------- dates and wording ---------- */
// Dates are held as UTC midnights of the viewer's calendar date, so clock changes never matter.
const todayMs = () => { const d = new Date(); return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()); };
const addMonths = (ms, n) => {
  const d = new Date(ms), y = d.getUTCFullYear(), m = d.getUTCMonth() + n;
  return Date.UTC(y, m, Math.min(d.getUTCDate(), new Date(Date.UTC(y, m + 1, 0)).getUTCDate()));
};
const fmt = o => { const f = new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...o }); return ms => f.format(ms); };
const dShort = fmt({ day: 'numeric', month: 'short' }), dLong = fmt({ weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
const dDate = fmt({ day: 'numeric', month: 'short', year: '2-digit' }), dMonth = fmt({ month: 'short' }), dYear = fmt({ year: 'numeric' });
const hm = h => { const m = Math.round(h * 60); return `${Math.floor(m / 60)} h ${String(m % 60).padStart(2, '0')} min`; };
const change = h => { // signed, to the second under an hour
  const s = Math.round(Math.abs(h) * 3600), sign = s === 0 ? '' : h > 0 ? '+' : '−';
  if (s >= 3600) return sign + hm(s / 3600);
  return sign + (s >= 60 ? `${Math.floor(s / 60)} min ${String(s % 60).padStart(2, '0')} s` : `${s} s`);
};
const gapOf = (a, b) => { // difference that agrees with the rounded lengths shown beside it
  const m = Math.round(a * 60) - Math.round(b * 60); return Math.abs(m) < 60 ? a - b : m / 60;
};
const coord = (v, a, b) => `${Math.abs(v).toFixed(2)}° ${v >= 0 ? a : b}`;
const coords = p => `${coord(p.lat, 'N', 'S')}, ${coord(p.lon, 'E', 'W')}`;

/* ---------- place lookup ---------- */
const inBox = ([[w, s], [e, n]], lon, lat) => lat >= s && lat <= n && (w <= e ? lon >= w && lon <= e : lon >= w || lon <= e);
const countryAt = ([lon, lat]) => countries.find(f => inBox(f.box, lon, lat) && geo.geoContains(f, [lon, lat]));
function nearest(point, codes) {
  let best = null;
  for (const c of codes) for (const [name, lat, lon] of CITIES[c] || []) {
    const km = geo.geoDistance(point, [lon, lat]) * 6371;
    if (!best || km < best.km) best = { name, km, code: c, lat, lon };
  }
  return best;
}
// The lookup is coarse near borders, so a country's own list of zones has the last word.
function zoneAt(lat, lon, country, city) {
  const own = country && ZONES[country.id];
  if (own?.length === 1) return own[0];
  const zone = tzlookup(lat, lon);
  return own && !own.includes(zone) && city ? tzlookup(city.lat, city.lon) : zone;
}
function clock(zone) {
  const make = o => new Intl.DateTimeFormat('en-GB', { timeZone: zone, ...o });
  try { make({}); } catch { zone = 'UTC'; } // a browser too old to know this zone
  const time = make({ hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }), part = make({ timeZoneName: 'shortOffset' });
  return {
    time: ms => time.format(Math.round(ms / 6e4) * 6e4),
    offset: ms => part.formatToParts(ms).find(p => p.type === 'timeZoneName').value.replace('GMT', 'UTC'),
  };
}
const nameOf = Object.fromEntries(countries.map(f => [f.id, f.properties.n]));

/* ---------- globe ---------- */
const canvas = $('map'), ctx = canvas.getContext('2d');
const proj = geo.geoOrthographic().clipAngle(90);
const path = geo.geoPath(proj, ctx), graticule = geo.geoGraticule10();
let size = 0, zoom = 1, picked = null, queued = false, onView = false, col = {};
{ const [lon] = Sun.overhead(Date.now()); proj.rotate([-lon, -20]); } // open on the sunlit side

const CIRCLES = [['Arctic Circle', 66.56], ['Tropic of Cancer', 23.44], ['Equator', 0], ['Tropic of Capricorn', -23.44], ['Antarctic Circle', -66.56]]
  .map(([name, lat]) => ({ name, lat, type: 'LineString', coordinates: Array.from({ length: 181 }, (_, i) => [i * 2 - 180, lat]) }));
function readColours() {
  const css = getComputedStyle(document.documentElement);
  for (const k of ['sea', 'sea2', 'land', 'border', 'pick', 'night', 'day']) col[k] = css.getPropertyValue(`--${k}`).trim();
}
function resize() {
  size = canvas.clientWidth; const r = Math.min(devicePixelRatio || 1, 2);
  canvas.width = canvas.height = size * r; ctx.setTransform(r, 0, 0, r, 0, 0);
  redraw();
}
const redraw = () => { if (!queued) { queued = true; requestAnimationFrame(draw); } };
function draw() {
  queued = false; if (!size) return;
  proj.translate([size / 2, size / 2]).scale((size / 2 - 2) * zoom);
  proj.precision(0); // outlines are dense enough to draw point to point
  const fill = (o, c) => { ctx.beginPath(); path(o); ctx.fillStyle = c; ctx.fill(); };
  const stroke = (o, c, w) => { ctx.beginPath(); path(o); ctx.strokeStyle = c; ctx.lineWidth = w; ctx.stroke(); };
  ctx.clearRect(0, 0, size, size);
  ctx.save(); ctx.beginPath(); ctx.arc(size / 2, size / 2, size / 2 - 1, 0, 7); ctx.clip();
  const glow = ctx.createRadialGradient(size / 2, size / 2, size * .1, size / 2, size / 2, size / 2);
  glow.addColorStop(0, col.sea); glow.addColorStop(.75, col.sea); glow.addColorStop(1, col.sea2); // lit rim
  fill({ type: 'Sphere' }, glow);
  proj.precision(0.4); stroke(graticule, '#9ff2ee26', 0.7); proj.precision(0);
  const c = proj.invert([size / 2, size / 2]), view = Math.asin(1 / zoom) + .02;
  const land = { type: 'FeatureCollection', features: countries.filter(f => geo.geoDistance(f.mid, c) < view + f.reach) };
  ctx.lineJoin = 'round'; ctx.strokeStyle = col.border; ctx.lineWidth = zoom > 3 ? 1.1 : 0.7;
  ctx.beginPath(); path(land); ctx.fillStyle = col.land; ctx.fill(); ctx.stroke();
  if (picked?.country) { fill(picked.country, col.pick); ctx.strokeStyle = col.border; ctx.stroke(); }
  const [lon, lat] = Sun.overhead(Date.now());
  const night = geo.geoCircle().center([lon + 180, -lat]).radius(90)();
  fill(night, col.night);
  for (const o of CIRCLES) { ctx.setLineDash(o.lat ? [5, 4] : []); stroke(o, '#ffffffb3', .9); }
  ctx.setLineDash([]);
  if (zoom > 1.5) { // names need the room that zooming gives
    ctx.font = '500 13px Saira, sans-serif'; ctx.textAlign = 'center'; ctx.lineWidth = 3; ctx.strokeStyle = '#061216'; ctx.fillStyle = '#fff';
    for (const o of CIRCLES) {
      const at = [c[0] - Math.min(40, 16 / zoom / Math.max(.3, Math.cos(o.lat * Math.PI / 180))), o.lat], [x, y] = proj(at);
      if (geo.geoDistance(at, c) < 1.4 && Math.hypot(x - size / 2, y - size / 2) < size / 2 - 30) { ctx.strokeText(o.name, x, y - 5); ctx.fillText(o.name, x, y - 5); }
    }
  }
  proj.precision(.4); stroke({ type: 'LineString', coordinates: night.coordinates[0] }, col.day, 1.6);
  ctx.restore();
  drawPin();
}
// The pin's dot sits on the globe; its text sits beside it, joined by a line while the point faces us.
function drawPin() {
  const line = $('leader').firstElementChild, c = proj.invert([size / 2, size / 2]);
  const xy = picked && proj([picked.lon, picked.lat]);
  onView = !!picked && geo.geoDistance([picked.lon, picked.lat], c) < Math.PI / 2 && Math.hypot(xy[0] - size / 2, xy[1] - size / 2) < size / 2;
  if (!onView) return line.setAttribute('d', '');
  const [x, y] = xy;
  ctx.beginPath(); ctx.arc(x, y, 5, 0, 7); ctx.fillStyle = '#061216'; ctx.fill(); ctx.lineWidth = 2.5; ctx.strokeStyle = '#fff'; ctx.stroke();
  ctx.beginPath(); ctx.arc(x, y, 11, 0, 7); ctx.lineWidth = 1.5; ctx.strokeStyle = col.day; ctx.stroke();
  const o = $('stage').getBoundingClientRect(), g = canvas.getBoundingClientRect(), p = $('pin').getBoundingClientRect();
  const px = g.left - o.left + x, py = g.top - o.top + y;
  if (p.top > g.bottom - 4) return line.setAttribute('d', `M${px} ${py + 11}V${p.top - o.top}`); // text below the globe
  const tx = p.left - o.left, ty = p.top - o.top + 20, bend = Math.max(px, tx - 36), a = Math.atan2(ty - py, bend - px);
  line.setAttribute('d', `M${px + 11 * Math.cos(a)} ${py + 11 * Math.sin(a)}L${bend} ${ty}H${tx}`);
}
function setZoom(z) {
  zoom = Math.max(1, Math.min(12, z));
  $('zoomIn').disabled = zoom >= 12; $('zoomOut').disabled = zoom <= 1; redraw();
}
function turn(dx, dy) {
  const k = 57.3 / proj.scale(), [a, b] = proj.rotate();
  proj.rotate([a + dx * k, Math.max(-90, Math.min(90, b - dy * k))]); redraw();
}
function pickAt(x, y) {
  if (Math.hypot(x - size / 2, y - size / 2) > size / 2 - 2) return;
  const p = proj.invert([x, y]); if (!p || p.some(Number.isNaN)) return;
  let country = countryAt(p);
  // A click within a few pixels of a shore counts as that country, so small islands can be hit.
  for (let i = 0; !country && i < 24; i++) { // nearest ring first
    const r = [2, 3.5, 5][i >> 3], q = proj.invert([x + r * Math.cos(i * Math.PI / 4), y + r * Math.sin(i * Math.PI / 4)]);
    if (q && !q.some(Number.isNaN)) country = countryAt(q);
  }
  select(p[0], p[1], country);
}

const touches = new Map(); let moved = 0, pinch = 0, multi = false;
canvas.addEventListener('pointerdown', e => {
  if (e.button) return;
  canvas.setPointerCapture(e.pointerId); touches.set(e.pointerId, [e.offsetX, e.offsetY]);
  if (touches.size === 1) { moved = 0; multi = false; } else { multi = true; pinch = 0; }
});
canvas.addEventListener('pointermove', e => {
  const old = touches.get(e.pointerId); if (!old) return;
  const now = [e.offsetX, e.offsetY]; touches.set(e.pointerId, now);
  if (touches.size > 1) {
    const [a, b] = [...touches.values()], d = Math.hypot(a[0] - b[0], a[1] - b[1]);
    if (pinch) setZoom(zoom * d / pinch); pinch = d; return;
  }
  const dx = now[0] - old[0], dy = now[1] - old[1]; moved += Math.hypot(dx, dy);
  if (moved > 5) { canvas.classList.add('drag'); turn(dx, dy); }
});
const lift = e => {
  if (!touches.delete(e.pointerId)) return;
  pinch = 0; canvas.classList.remove('drag');
  if (e.type === 'pointerup' && !touches.size && !multi && moved <= 5) pickAt(e.offsetX, e.offsetY);
};
canvas.addEventListener('pointerup', lift); canvas.addEventListener('pointercancel', lift);
// Only a pinch or Ctrl + wheel zooms, so the wheel still scrolls the page.
canvas.addEventListener('wheel', e => { if (e.ctrlKey) { e.preventDefault(); setZoom(zoom * Math.exp(-e.deltaY / 150)); } }, { passive: false });
canvas.addEventListener('keydown', e => {
  const step = { ArrowLeft: [40, 0], ArrowRight: [-40, 0], ArrowUp: [0, 40], ArrowDown: [0, -40] }[e.key];
  if (step) turn(...step);
  else if (e.key === '+' || e.key === '=') setZoom(zoom * 1.5);
  else if (e.key === '-') setZoom(zoom / 1.5);
  else if (e.key === 'Enter' || e.key === ' ') pickAt(size / 2, size / 2);
  else return;
  e.preventDefault();
});
$('zoomIn').onclick = () => {
  if (onView) proj.rotate([-picked.lon, -picked.lat]); // keep the pin in view
  setZoom(zoom * 1.6);
};
$('zoomOut').onclick = () => setZoom(zoom / 1.6);

/* ---------- the picked place ---------- */
const REACH = 12, VIEW = 4; // months each side of today: all, and visible at once
let today = todayMs(), days = [], t0 = 0, cursor = null;
function select(lon, lat, country) {
  const first = !picked;
  const city = country ? nearest([lon, lat], [country.id]) : nearest([lon, lat], Object.keys(CITIES));
  picked = { lon, lat, country, city, clock: clock(zoneAt(lat, lon, country, city)) };
  compute(); render(first); redraw();
}
function compute() {
  const { lat, lon } = picked, from = addMonths(today, -REACH), to = addMonths(today, REACH);
  days = []; let prev = Sun.day(from - DAY, lat, lon).h;
  for (let t = from; t <= to; t += DAY) { const s = Sun.day(t, lat, lon); days.push({ t, ...s, d: s.h - prev }); prev = s.h; }
  t0 = Math.round((today - from) / DAY);
}
const noSun = d => d.h > 0 ? 'Sun up all day' : 'Sun down all day';
function render(centre) {
  const { country, city } = picked, now = days[t0];
  const place = country ? country.properties.n : 'Open water';
  const km = city && (city.km < 10 ? 'under 10' : Math.round(city.km).toLocaleString('en-GB'));
  const near = !city ? 'No large city in this territory'
    : `${country ? 'Nearest large city' : 'Nearest large city on land'}: ${city.name}${country ? '' : ', ' + nameOf[city.code]}, ${km}\u00a0km`;
  $('pin').hidden = false; $('hint').hidden = true; $('pinLen').textContent = hm(now.h); $('pinPlace').textContent = place;
  const at = picked.clock;
  $('sunTimes').textContent = now.rise ? `Sunrise ${at.time(now.rise)}   Sunset ${at.time(now.set)}` : noSun(now);
  const high = now.h > 0 ? Math.max(0, now.high) : now.high;
  $('sunHigh').textContent = `Highest sun ${high < 0 ? '−' : ''}${Math.abs(high).toFixed(1)}°${high < 0 ? ', below the horizon' : ` at ${at.time(now.noon)}`}`;
  $('sunZone').textContent = now.rise ? `Local time there, ${at.offset(now.noon)}` : `No sunrise or sunset today, ${at.offset(now.noon)}`;
  $('pinCity').textContent = near; $('pinPos').textContent = coords(picked);

  const ahead = days[Math.round((addMonths(today, 2) - days[0].t) / DAY)];
  const year = days.filter(d => d.t >= addMonths(today, -6) && d.t <= addMonths(today, 6));
  const min = year.reduce((a, b) => b.h < a.h ? b : a), max = year.reduce((a, b) => b.h > a.h ? b : a);
  const edge = (d, all, none) => d.h >= 24 ? all : d.h <= 0 ? none : dShort(d.t);
  const facts = [
    ['Since yesterday', change(now.d), Math.abs(now.d * 3600) < .5 ? (now.h >= 24 ? 'The sun stays up all day' : now.h <= 0 ? 'The sun stays down all day' : 'No change') : now.d > 0 ? 'Days are getting longer' : 'Days are getting shorter'],
    ['In two months', change(gapOf(ahead.h, now.h)), `${hm(ahead.h)} on ${dShort(ahead.t)}`],
    ['Yearly swing', change(gapOf(max.h, min.h)).replace('+', ''), `${hm(min.h)} (${edge(min, 'midnight sun', 'polar night')}) to ${hm(max.h)} (${edge(max, 'midnight sun', 'polar night')})`],
  ];
  $('facts').replaceChildren(...facts.map(f => {
    const box = document.createElement('div'), [dt, dd, sm] = ['dt', 'dd', 'small'].map((n, i) => Object.assign(document.createElement(n), { textContent: f[i] }));
    box.append(dt, dd, sm); return box;
  }));
  $('rows').replaceChildren(...days.filter((_, i) => (i - t0) % 7 === 0).map(d => {
    const tr = document.createElement('tr'); if (d.t === today) tr.className = 'today';
    for (const s of [dDate(d.t) + (d.t === today ? ', today' : ''), d.rise ? picked.clock.time(d.rise) : '–', d.set ? picked.clock.time(d.set) : '–', hm(d.h), change(d.d)]) tr.insertCell().textContent = s;
    return tr;
  }));
  $('empty').hidden = true; $('result').hidden = false;
  hover(null); plot(centre);
}

/* ---------- chart ---------- */
const H = { top: 22, len: 0, gap: 36, delta: 0, foot: 20 }, scroller = $('scroller'); // len and delta share the height left over
let step = 8, plotted = 0, tall = 0, Y2 = 0, TOTAL = 0;
const X = i => (i + .5) * step, YL = h => H.top + H.len * (1 - h / 24);
const centreToday = smooth => scroller.scrollTo({ left: X(t0) - scroller.clientWidth / 2, behavior: smooth && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 'smooth' : 'auto' });
function plot(centre) {
  const view = scroller.clientWidth; if (!view || !days.length) return;
  TOTAL = tall = scroller.clientHeight;
  const room = Math.max(120, TOTAL - H.top - H.gap - H.foot); H.len = Math.round(room * .6); H.delta = room - H.len;
  Y2 = H.top + H.len + H.gap; $('deltaTitle').style.top = Y2 - 25 + 'px';
  // Keep the same day in the middle when the width changes.
  const mid = plotted ? (scroller.scrollLeft + plotted / 2) / step : t0 + .5;
  const span = (addMonths(today, VIEW) - addMonths(today, -VIEW)) / DAY + 1;
  step = view / span; const W = step * days.length;

  // Daily change scale: a round limit above the largest change, at least one minute.
  const top = Math.max(...days.map(d => Math.abs(d.d * 60)));
  const lim = [1, 2, 3, 4, 6, 8, 10, 15, 20, 30, 60, 120, 240, 480, 960, 1440].find(v => v >= top - 1e-6) || 1440;
  const inHours = lim > 60, tick = v => (v > 0 ? '+' : v < 0 ? '−' : '') + Math.abs(inHours ? v / 60 : v);
  $('unit').textContent = inHours ? 'hours' : 'minutes';
  const zero = Y2 + H.delta / 2, YD = m => zero - m / lim * H.delta / 2;

  let ax = '', s = '';
  for (const h of [0, 6, 12, 18, 24]) ax += `<text x="28" y="${YL(h) + 4}" text-anchor="end">${h}</text>`;
  for (const m of [lim, 0, -lim]) ax += `<text x="28" y="${YD(m) + 4}" text-anchor="end">${tick(m)}</text>`;
  $('axis').innerHTML = ax;

  const line = days.map((d, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)} ${YL(d.h).toFixed(1)}`).join('');
  s += `<rect y="${H.top}" width="${W}" height="${H.len}" fill="var(--panel)"/><defs><linearGradient id="lit" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${YL(20)}" y2="${YL(0)}"><stop stop-color="#dfff4f" stop-opacity=".62"/><stop offset="1" stop-color="#dfff4f" stop-opacity=".1"/></linearGradient></defs>`;
  s += `<path d="${line}L${W} ${YL(days.at(-1).h)}V${YL(0)}H0V${YL(days[0].h)}Z" fill="url(#lit)"/><path d="${line}" fill="none" stroke="var(--day)" stroke-width="2"/>`;
  for (const h of [6, 12, 18]) s += `<path d="M0 ${YL(h)}H${W}" stroke="#9ff2ee" stroke-opacity=".16"/>`;
  for (const m of [lim, -lim]) s += `<path d="M0 ${YD(m)}H${W}" stroke="var(--line)"/>`;
  days.forEach((d, i) => {
    const m = d.d * 60, y = YD(m), w = step > 5 ? step - 2 : step > 3 ? step - 1 : step + .1;
    if (Math.abs(m) > .004) s += `<rect x="${(X(i) - w / 2).toFixed(1)}" y="${Math.min(y, zero).toFixed(1)}" width="${w.toFixed(1)}" height="${Math.abs(y - zero).toFixed(1)}" rx="${step > 3 ? 1 : 0}" fill="var(--${m > 0 ? 'gain' : 'loss'})"/>`;
    const day = new Date(d.t).getUTCDate();
    if (day === 1) {
      const x = i * step;
      s += `<path d="M${x} ${H.top}V${H.top + H.len}M${x} ${Y2}V${Y2 + H.delta + 5}" stroke="#9ff2ee" stroke-opacity=".16"/>`;
      const jan = new Date(d.t).getUTCMonth() === 0, wide = step > 2;
      if (W - x > 60) s += `<text ${jan ? 'class="b" ' : ''}x="${x + 4}" y="${TOTAL - 5}">${jan && !wide ? dYear(d.t) : dMonth(d.t) + (jan ? ' ' + dYear(d.t) : '')}</text>`;
    }
  });
  s += `<path d="M0 ${zero}H${W}" stroke="var(--soft)"/>`;

  // Name the turning points, unless the days barely vary or the sun stays up or down.
  days.forEach(({ h, t }, i) => {
    if (h <= 0 || h >= 24 || i < 20 || i > days.length - 21) return;
    const near = days.slice(Math.max(0, i - 60), i + 61).map(d => d.h), lo = Math.min(...near), hi = Math.max(...near);
    if (hi - lo < .1 || (h !== lo && h !== hi)) return;
    const long = h === hi, inDay = long || h > 5, left = i <= t0;
    s += `<circle cx="${X(i)}" cy="${YL(h)}" r="4" fill="var(--bg)" stroke="#fff" stroke-width="2"/>`;
    s += `<text class="b" x="${X(i) + (left ? -8 : 8)}" y="${YL(h) + (inDay ? 20 : -10)}" text-anchor="${left ? 'end' : 'start'}">${long ? 'Longest' : 'Shortest'}, ${dShort(t)}</text>`;
  });
  const x = X(t0);
  s += `<path d="M${x} ${H.top - 6}V${H.top + H.len}M${x} ${Y2}V${Y2 + H.delta}" stroke="#fff" stroke-width="1.5"/>`;
  s += `<circle cx="${x}" cy="${YL(days[t0].h)}" r="5" fill="var(--day)" stroke="#061216" stroke-width="2"/>`;
  s += `<text class="b" x="${x}" y="${H.top - 8}" text-anchor="middle">Today, ${dShort(today)}</text>`;
  s += `<g id="cross" visibility="hidden"><path d="M0 ${H.top}V${H.top + H.len}" stroke="#fff"/><path d="M0 ${H.top}V${H.top + H.len}" stroke="#061216" stroke-dasharray="4 4"/><path d="M0 ${Y2}V${Y2 + H.delta}" stroke="var(--ink)" stroke-dasharray="4 4"/><circle r="4.5" fill="#fff" stroke="#061216" stroke-width="2"/></g>`;
  const svg = $('plot'); svg.setAttribute('width', W); svg.setAttribute('height', TOTAL); svg.innerHTML = s;
  plotted = view;
  if (centre) centreToday(false); else scroller.scrollLeft = mid * step - view / 2;
  hover(cursor);
}
function hover(i) {
  cursor = i; const tip = $('tip'), cross = $('cross');
  tip.hidden = i === null; cross?.setAttribute('visibility', i === null ? 'hidden' : 'visible');
  if (i === null || !cross) return;
  const d = days[i], vs = d.h - days[t0].h;
  cross.setAttribute('transform', `translate(${X(i)})`); cross.querySelector('circle').setAttribute('cy', YL(d.h));
  const b = document.createElement('b'); b.textContent = hm(d.h);
  const row = s => Object.assign(document.createElement('div'), { textContent: s });
  tip.replaceChildren(row(dLong(d.t)), b, row(d.rise ? `Sunrise ${picked.clock.time(d.rise)}, sunset ${picked.clock.time(d.set)}` : noSun(d)), row(`${change(d.d)} from the day before`), ...(i === t0 ? [] : [row(`${change(vs)} against today`)]));
  const x = scroller.offsetLeft + X(i) - scroller.scrollLeft, w = tip.offsetWidth, full = $('chart').clientWidth;
  tip.style.left = Math.max(0, Math.min(full - w, x + 14 + w > full ? x - 14 - w : x + 14)) + 'px';
}
const dayAt = e => Math.max(0, Math.min(days.length - 1, Math.floor((e.clientX - $('plot').getBoundingClientRect().left) / step)));
scroller.addEventListener('pointermove', e => { if (e.pointerType === 'mouse') hover(dayAt(e)); });
scroller.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hover(null); });
scroller.addEventListener('click', e => { if (dragged <= 5) hover(dayAt(e)); });

// Drag with the mouse to move through time, with a little glide. Touch already does this natively.
let grab = null, dragged = 0, glide = 0;
scroller.addEventListener('pointerdown', e => {
  cancelAnimationFrame(glide);
  if (e.pointerType !== 'mouse' || e.button || e.offsetY > scroller.clientHeight && e.target === scroller) return;
  dragged = 0; grab = { x: e.clientX, left: scroller.scrollLeft, at: e.timeStamp, v: 0 };
  scroller.setPointerCapture(e.pointerId);
});
scroller.addEventListener('pointermove', e => {
  if (!grab) return;
  const dx = e.clientX - grab.x, before = scroller.scrollLeft; dragged = Math.max(dragged, Math.abs(dx));
  if (dragged <= 5) return;
  scroller.classList.add('drag'); scroller.scrollLeft = grab.left - dx;
  const dt = Math.max(1, e.timeStamp - grab.at); grab.v = .7 * (scroller.scrollLeft - before) / dt + .3 * grab.v; grab.at = e.timeStamp;
});
const release = e => {
  if (!grab) return; let v = e.timeStamp - grab.at < 60 ? grab.v * 16 : 0; grab = null; scroller.classList.remove('drag');
  if (matchMedia('(prefers-reduced-motion:reduce)').matches) return;
  const roll = () => { if (Math.abs(v) < .5) return; scroller.scrollLeft += v; v *= .93; glide = requestAnimationFrame(roll); };
  roll();
};
scroller.addEventListener('pointerup', release); scroller.addEventListener('pointercancel', release);
scroller.addEventListener('scroll', () => {
  if (cursor !== null) { const x = X(cursor) - scroller.scrollLeft; hover(x < 0 || x > scroller.clientWidth ? null : cursor); }
  $('back').disabled = scroller.scrollLeft < 2; $('fwd').disabled = scroller.scrollLeft > scroller.scrollWidth - scroller.clientWidth - 2;
});
scroller.addEventListener('blur', () => hover(null));
scroller.addEventListener('keydown', e => {
  const by = { ArrowLeft: -1, ArrowRight: 1, PageUp: -30, PageDown: 30 }[e.key];
  if (e.key === 'Escape') return hover(null);
  if (!by) return; e.preventDefault();
  const i = Math.max(0, Math.min(days.length - 1, (cursor ?? t0) + by)), x = X(i) - scroller.scrollLeft;
  if (x < 20 || x > scroller.clientWidth - 20) scroller.scrollLeft = X(i) - scroller.clientWidth / 2;
  hover(i);
});
const page = n => scroller.scrollBy({ left: n * scroller.clientWidth / 2, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
$('back').onclick = () => page(-1); $('fwd').onclick = () => page(1); $('now').onclick = () => centreToday(true);

$('table').addEventListener('toggle', () => $('rows').querySelector('.today')?.scrollIntoView({ block: 'center' }));

/* ---------- keep up with size and time ---------- */
new ResizeObserver(resize).observe(canvas); new ResizeObserver(redraw).observe($('stage'));
new ResizeObserver(() => { if (scroller.clientWidth !== plotted || scroller.clientHeight !== tall) plot(false); }).observe(scroller);
setInterval(() => { // the night edge moves; at midnight so does "today"
  if (todayMs() !== today) { today = todayMs(); if (picked) { compute(); render(true); } }
  redraw();
}, 6e4);
readColours(); setZoom(1); resize();
}
