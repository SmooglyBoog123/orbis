'use strict';
/* Orbis medals: bronze, silver and gold for each country, earned by perfect quizzes that hold over time.
   Sections: rules · saving runs · pictures · one country (Stats) · the globe and lists (Stats) · running a medal quiz · Today

   Bronze = all regions, silver = the 25 biggest cities, gold = both by typing the names. Every place right first time.
   Each needs three perfect runs: the second at least 7 days after the first, the third at least 30 days after the second.
   About 180 days after its last perfect run a medal turns pale and asks for a refresh. Any normal quiz that fits counts.

   store.s.med (in orbis.v1, so in backups): code -> { b, s, g: up to 3 run times; at: { b, s, g: when it was won }; tr, tc: last perfect typed regions, cities } */

// ============================================================ rules
const TIERS = [{ k: 'b', n: 'Bronze' }, { k: 's', n: 'Silver' }, { k: 'g', n: 'Gold' }];
const GAPS = [0, 7, 30, 180];
const med = () => store.s.med || (store.s.med = {});
const runs = (code, i) => (med()[code] || {})[TIERS[i].k] || [];
const lastRun = l => l[l.length - 1];
const dueAt = l => l.length ? addDays(lastRun(l), GAPS[l.length]) : 0;
// how many places a quiz of this country asks
const asked = (f, set) => quizItems(V_country(f), itemsOf(V_country(f), set, 25)).length;
const hasRegions = f => f.regions.filter(r => !r.skip).length > 1;
const tiersOf = f => hasRegions(f) ? [0, 1, 2] : [1, 2];
// the best medal that is really won: silver needs bronze under it, gold proves both
function level(code) {
  const f = D.byCode[code], full = i => runs(code, i).length >= 3;
  return full(2) ? 2 : full(1) && (full(0) || !hasRegions(f)) ? 1 : full(0) ? 0 : -1;
}
const started = code => TIERS.some((t, i) => runs(code, i).length);
const pale = code => { const i = level(code); return i >= 0 && dueAt(runs(code, i)) <= Date.now(); };
const paleTier = (code, i) => i <= level(code) && pale(code);
// what a country offers now: again (a run is due), refresh, wait, new or done
function medalState(f) {
  const lv = level(f.code), open = tiersOf(f).filter(i => runs(f.code, i).length < 3);
  if (pale(f.code)) return { i: lv, kind: 'refresh' };
  const due = open.find(i => runs(f.code, i).length && dueAt(runs(f.code, i)) <= Date.now());
  if (due !== undefined) return { i: due, kind: 'again' };
  if (!open.length) return { i: 2, kind: 'done' };
  return { i: open[0], kind: runs(f.code, open[0]).length ? 'wait' : 'new' };
}
const inDays = t => { const n = Math.round((dayStart(t) - dayStart(Date.now())) / DAY); return n <= 0 ? 'today' : n === 1 ? 'tomorrow' : 'in ' + n + ' days'; };

// ============================================================ saving runs
// A perfect run of a whole quiz. Returns the medals it moved: [tier, ...]; empty = perfect, but too soon to count.
function noteRun(f, set, mode, n, t) {
  if (!f.quiz || (set !== 'regions' && set !== 'cities') || n < asked(f, set)) return null;
  const m = med()[f.code] || (med()[f.code] = {}), moved = [];
  const add = i => {
    const k = TIERS[i].k, l = m[k] || (m[k] = []);
    if (l.length >= 3) { if (t > l[2]) { if (dueAt(l) <= t) moved.push(i); l[2] = t; } return; }     // won: keeps it fresh
    if (l.length && t < dueAt(l)) return;
    l.push(t); moved.push(i); if (l.length === 3) (m.at || (m.at = {}))[k] = t;
  };
  add(set === 'regions' ? 0 : 1);
  if (mode === 'type') {
    m[set === 'regions' ? 'tr' : 'tc'] = t;
    const g = m.g || [], from = g.length >= 3 ? lastRun(g) + 1 : dueAt(g);       // both halves since the last gold run became due
    if (m.tc >= from && (!hasRegions(f) || m.tr >= from)) add(2);
  }
  return moved;
}
// Once: perfect quizzes already in the history count, with their real dates.
function seedMedals() {
  if (store.s.medv) return;
  for (const r of (store.s.hist || []).slice().reverse()) {
    if (r.p !== 100 || r.m === 'sat' || !/^c/.test(r.k) || r.n > 100) continue;           // over 100 places, 99.5% was rounded up
    const f = D.byCode[r.k.slice(1)]; if (!f) continue;
    if (r.d < Date.UTC(2026, 11, 29) && (f.code === 'MYS' || f.code === 'FSM')) continue;  // these asked only a part of the country then
    noteRun(f, r.s, r.m, r.s === 'cities' ? r.n : 1e3, r.d);
  }
  store.s.medv = 1; store.save();
}

// ============================================================ pictures
const MEDAL = ['#b8733d', '#8a98a8', '#e0ae2c'], LAND0 = '#d3ddd6', STARTED = '#efe3c4', CHEV = '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';
const palest = i => mix(MEDAL[i], '#ffffff', .62);
const medalPaint = f => { if (!f.quiz) return LAND0; const i = level(f.code); return i < 0 ? (started(f.code) ? STARTED : LAND0) : pale(f.code) ? palest(i) : MEDAL[i]; };
// what a medal asks: regions to tap, cities to tap, names to type
const GLYPH = ['<path d="M4 7l5-2.5 6 2.5 5-2.500v12.500l-5 2.500-6-2.500-5 2.500zM9 4.500v12.500M15 7v12.500"/>', '<circle cx="12" cy="12" r="3.200"/><circle cx="12" cy="12" r="7.500"/>', '<rect x="3" y="6.500" width="18" height="11" rx="2.500"/><path d="M7 10.500h.01M10.500 10.500h.01M14 10.500h.01M17.500 10.500h.01M8.500 14h7"/>'];
const plural = n => /[^aeiou]y$/.test(n) ? n.slice(0, -1) + 'ies' : n + 's';
function need(f, i) {
  if (i === 2) return 'All by name';
  const n = asked(f, i ? 'cities' : 'regions'), w = i ? 'city' : (f.rt || 'region').toLowerCase();
  return n + ' ' + (n === 1 ? w : plural(w));
}
// a medal in a ring that closes in three steps
function ring(code, i, size) {
  const n = Math.min(3, runs(code, i).length), old = paleTier(code, i), R = size / 2 - 5, C = size / 2, full = n === 3 && !old, at = d => { const a = (d - 90) * RAD; return (C + R * Math.cos(a)).toFixed(2) + ' ' + (C + R * Math.sin(a)).toFixed(2); };
  let g = '';
  for (let k = 0; k < 3; k++) g += `<path d="M${at(k * 120 + 9)}A${R} ${R} 0 0 1 ${at(k * 120 + 111)}" class="${k < n ? '' : 'off'}" stroke-width="5"/>`;
  const q = R - 7, z = q * 1.1 / 24;
  g += `<circle cx="${C}" cy="${C}" r="${q}" class="${full ? 'full' : 'empty'}"/><g class="${full ? 'on' : n ? '' : 'none'}" stroke-width="1.8" transform="translate(${C - 12 * z} ${C - 12 * z}) scale(${z})">${GLYPH[i]}</g>`;
  return `<svg class="ring${old ? ' old' : ''}" style="--m:${MEDAL[i]}" viewBox="0 0 ${size} ${size}" width="${size}" height="${size}" aria-hidden="true">${g}</svg>`;
}
const ringName = (f, i) => TIERS[i].n + ', ' + Math.min(3, runs(f.code, i).length) + ' of 3' + (paleTier(f.code, i) ? ', needs a refresh' : '') + ', ' + need(f, i);
function disc(i, old) { const d = el('i', 'disc' + (old ? ' old' : '')); d.style.setProperty('--m', MEDAL[i]); return d; }
// a canvas that draws itself at its own width; draw(ctx, W, H)
function picture(cls, H, label, draw) {
  const cv = el('canvas', cls); cv.style.height = H + 'px'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', label);
  let raf = 0;
  const paint = () => { raf = 0; const W = cv.clientWidth; if (!W) return; const r = Math.min(devicePixelRatio || 1, 2); cv.width = Math.round(W * r); cv.height = Math.round(H * r); const c = cv.getContext('2d'); c.scale(r, r); c.lineJoin = 'round'; draw(c, W, H); };
  cv.redraw = () => { if (!raf) raf = requestAnimationFrame(paint); };
  new ResizeObserver(cv.redraw).observe(cv);
  return cv;
}
// the country as the map draws it, with its regions
function countryPicture(f) {
  const cv = picture('cpic', 190, f.name, (c, W, H) => {
    const m = boxCenter(f.box), p = d3.geoOrthographic().clipAngle(90).precision(.4).rotate([-m[0], -m[1]]).scale(1).translate([0, 0]), b = projBounds(p, f.box), k = Math.min((W - 24) / (b[2] - b[0]), (H - 12) / (b[3] - b[1]));
    p.scale(k).translate([W / 2 - k * (b[0] + b[2]) / 2, H / 2 - k * (b[1] + b[3]) / 2]); setCull(null);
    const lv = lvFor(k), path = d3.geoPath(p, c), rs = f.regions.every(r => r.polys) && f.regions.length ? f.regions : [f];
    for (const r of rs) { c.beginPath(); path(geomOf(r, lv)); c.fillStyle = TH.tint ? TH.tint(r, 'child') : COL.child; c.fill(); c.strokeStyle = COL.line; c.lineWidth = .9; c.stroke(); }
    c.beginPath(); path(geomOf(f, lv)); c.strokeStyle = 'rgba(23,39,29,.4)'; c.lineWidth = 1; c.stroke();
  });
  loadBundle(f.bc).then(cv.redraw).catch(() => { });
  return cv;
}

// ============================================================ one country: its picture and three rings. Tap a ring to read it, tap it again to start
function medalCard(f) {
  const c = el('div', 'scard mcard'), box = el('div', 'mrings'), line = el('button', 'mline'), st = medalState(f); let sel = -1;
  const show = i => {
    sel = i; for (const b of box.children) b.classList.toggle('sel', +b.dataset.i === i);
    const l = runs(f.code, i), wait = l.length && dueAt(l) > Date.now() && l.length < 3;
    line.replaceChildren(el('span', '', need(f, i) + (wait ? ', again ' + inDays(dueAt(l)) : l.length >= 3 && !paleTier(f.code, i) ? ', ' + shortDate(med()[f.code].at[TIERS[i].k]) : ''))); line.insertAdjacentHTML('beforeend', CHEV);
  };
  for (const i of tiersOf(f)) {
    const b = el('button', 'mring'); b.dataset.i = i; b.innerHTML = ring(f.code, i, i === st.i ? 108 : 78); b.setAttribute('aria-label', ringName(f, i));
    b.addEventListener('click', () => { if (sel === i) startMedal(f, i); else show(i); }); box.append(b);
  }
  line.addEventListener('click', () => { if (sel >= 0) startMedal(f, sel); });
  c.append(countryPicture(f), box, line);
  return c;
}

// ============================================================ the globe and lists on top of Stats
function medalGlobe(color, tap) {
  const cam = { lon: 5, lat: 24 }, H = 270, k = H / 2 - 6; let W = 0, drag = null, sel = null;
  const proj = () => d3.geoOrthographic().clipAngle(90).precision(1).rotate([-cam.lon, -cam.lat]).scale(k).translate([W / 2, H / 2]);
  const cv = picture('mglobe', H, 'Your medals on the globe', (c, w) => {
    W = w; const p = proj(), path = d3.geoPath(p, c), lv = lvFor(k) + 1;
    c.beginPath(); c.arc(W / 2, H / 2, k, 0, 7); c.fillStyle = COL.sea; c.fill();
    setCull(null); FCULL = { sl: Math.sin(cam.lat * RAD), cl: Math.cos(cam.lat * RAD), lon: cam.lon * RAD, r: Math.PI / 2 + .05 };
    c.lineWidth = .7; c.strokeStyle = COL.line;
    for (const f of D.countries) if (featNear(f)) { c.beginPath(); path(geomOf(f, lv)); c.fillStyle = color(f); c.fill(); c.stroke(); }
    FCULL = null;
    if (sel) { c.beginPath(); path(geomOf(sel, lv)); c.strokeStyle = '#17271d'; c.lineWidth = 1.8; c.stroke(); }
  });
  cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }; try { cv.setPointerCapture(e.pointerId); } catch (x) { } });
  // sideways turns the globe; up and down is left to the page, except with a mouse
  cv.addEventListener('pointermove', e => { if (!drag) return; cam.lon = wrap(cam.lon - (e.clientX - drag.x) / k * DEG); if (e.pointerType === 'mouse') cam.lat = clamp(cam.lat + (e.clientY - drag.y) / k * DEG, -60, 70); drag.x = e.clientX; drag.y = e.clientY; cv.redraw(); });
  cv.addEventListener('pointercancel', () => { drag = null; });
  cv.addEventListener('pointerup', e => {
    const d = drag; drag = null; if (!d || Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6) return;
    const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, g = Math.hypot(x - W / 2, y - H / 2) < k ? proj().invert([x, y]) : null;
    sel = g ? countryAt(g[0], g[1]) : null; tap(sel); cv.redraw();
  });
  return cv;
}
const openMedals = f => { stScope = V_country(f); renderStats(); };
function medalStats() {
  const list = D.countries.filter(f => f.quiz), won = list.filter(f => level(f.code) >= 0), out = [];
  // the globe, with the country you tap named under it
  const c = el('div', 'scard mgcard'), cap = el('button', 'mline'), leg = el('div', 'mleg');
  const rest = won.length === 1 ? '1 country with a medal' : won.length + ' countries with a medal';
  c.append(medalGlobe(medalPaint, f => {
    if (!f || !f.quiz) { cap.replaceChildren(el('span', '', f ? f.name : rest)); cap.onclick = null; return; }
    const i = level(f.code);
    cap.replaceChildren(el('b', '', f.name), el('span', '', i < 0 ? (started(f.code) ? 'On the way' : '') : pale(f.code) ? 'Refresh' : TIERS[i].n)); cap.insertAdjacentHTML('beforeend', CHEV);
    cap.onclick = () => openMedals(f);
  }), cap, leg); cap.append(el('span', '', rest));
  const fresh = i => won.filter(f => level(f.code) === i && !pale(f.code)).length;
  for (const [col, name, n] of [[MEDAL[2], 'Gold', fresh(2)], [MEDAL[1], 'Silver', fresh(1)], [MEDAL[0], 'Bronze', fresh(0)], [palest(0), 'Refresh', won.filter(f => pale(f.code)).length], [STARTED, 'On the way', list.filter(f => level(f.code) < 0 && started(f.code)).length]])
    if (n) { const s = el('span'), d = el('i'); d.style.background = col; s.append(d, name + ' ' + n); leg.append(s); }
  out.push(c); if (!won.length) return out;
  const by = card('By continent');
  for (const k of D.conts) {
    const all = k.members.filter(f => f.quiz); if (!all.length) continue;
    const r = el('div', 'mrow'), b = el('span', 'mbar');
    for (let i = 2; i >= 0; i--) { const s = el('i'); s.style.width = all.filter(f => level(f.code) === i).length / all.length * 100 + '%'; s.style.background = MEDAL[i]; b.append(s); }
    r.append(el('span', 'mn', k.name), b, el('small', '', all.filter(f => level(f.code) >= 0).length + ' of ' + all.length)); by.append(r);
  }
  out.push(by);
  const when = f => med()[f.code].at[TIERS[level(f.code)].k], rows = won.slice().sort((a, b) => when(b) - when(a)), mc = card('Medals');
  const fill = n => {
    for (const x of mc.querySelectorAll('.mrow, .smore')) x.remove();
    for (const f of rows.slice(0, n)) { const b = el('button', 'mrow'); b.append(disc(level(f.code), pale(f.code)), el('span', 'mn', f.name), el('small', '', new Date(when(f)).toLocaleDateString([], { day: 'numeric', month: 'short', year: 'numeric' }))); b.insertAdjacentHTML('beforeend', CHEV); b.setAttribute('aria-label', f.name + ', ' + TIERS[level(f.code)].n); b.addEventListener('click', () => openMedals(f)); mc.append(b); }
    if (rows.length > n) { const m = el('button', 'smore', 'All ' + rows.length); m.insertAdjacentHTML('beforeend', CHEV); m.addEventListener('click', () => fill(1e3)); mc.append(m); }
  };
  fill(5); out.push(mc);
  return out;
}

// ============================================================ running a medal quiz (RUN in app.js lends it one try and 25 cities, without touching your own options)
async function startMedal(f, i) {
  const m = med()[f.code] || {}, g = m.g || [], from = g.length >= 3 ? lastRun(g) + 1 : dueAt(g);
  // gold comes in two halves: the regions, then the cities
  const set = i === 0 ? 'regions' : i === 1 || !hasRegions(f) || (m.tr >= from && !(m.tc >= from)) ? 'cities' : 'regions';
  closeStats(); $('#today').classList.add('hidden');
  await go(V_country(f), { instant: true, set });
  if (S.set !== set || (set === 'regions' && !f.regions.every(r => r.polys))) return;      // offline: the detailed map is not there
  RUN = { f, i, o: { outlines: 1, tries: 1, count: 25 } }; refreshItems();
  startQuiz(i === 2 ? 'type' : 'click');
}
// Under the score: the ring this run moved, or what is next
function medalResult(perfect, moved) {
  const box = $('#rMedal'), again = $('#rAgain'), f = Q.view.country, i = RUN ? RUN.i : moved && moved.length ? Math.max(...moved) : -1;
  box.classList.add('hidden'); again.dataset.to = '';
  if (i < 0 || (!RUN && !perfect)) return;
  const l = runs(f.code, i), half = RUN && i === 2 && perfect && !moved.includes(2) && Q.set === 'regions';
  box.innerHTML = ring(f.code, i, 104);
  box.append(el('small', '', !perfect ? 'Not yet' : half ? 'Now the cities' : l.length >= 3 ? (moved.includes(i) ? TIERS[i].n + ' is yours' : TIERS[i].n) : 'Again ' + inDays(dueAt(l))));
  box.classList.remove('hidden');
  if (RUN && perfect) { again.dataset.to = half ? 'half' : 'medals'; again.textContent = half ? 'Cities' : 'Medals'; }
}
// "Again" on the result of a medal quiz
function medalAgain() {
  if (!RUN) return false;
  const { f, i } = RUN, to = $('#rAgain').dataset.to;
  $('#result').classList.add('hidden'); stopMotion(); endQuiz(true);
  if (to === 'medals') openStats(V_country(f)); else startMedal(f, i);
  return true;
}

// ============================================================ Today: one country whose next run is due
function renderDue() {
  const box = $('#tdMedal'), all = D.countries.filter(f => f.quiz && med()[f.code]).map(f => ({ f, st: medalState(f) }));
  const x = all.find(a => a.st.kind === 'again') || all.find(a => a.st.kind === 'refresh');
  box.classList.toggle('hidden', !x); if (!x) return;
  const s = el('span'); s.innerHTML = ring(x.f.code, x.st.i, 34); s.append(x.f.name);
  box.replaceChildren(s); box.insertAdjacentHTML('beforeend', CHEV); box.setAttribute('aria-label', x.f.name + ', ' + ringName(x.f, x.st.i));
  box.onclick = () => startMedal(x.f, x.st.i);
}
