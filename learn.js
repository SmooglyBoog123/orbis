'use strict';
/* Orbis learning engine: what to study and when.
   Sections: distance + MapTap scoring · FSRS scheduler · saved data · MapTap sync · picking places · building a session */

// ============================================================ distance + MapTap scoring
const DAY = 864e5;
function kmBetween(a, b) { return d3.geoDistance(a, b) * 6371; }
function ptsFor(km) { return km <= 22 ? 100 : km > 16250 ? 0 : Math.round(100 * Math.exp(-3.5 * km / 16250)); }   // maptap.gg/faq
// 4 = spot on, 3 = known (250 km ≈ 95 points), 2 = shaky, 1 = missed
function gradeKm(km) { return km <= 110 ? 4 : km <= 250 ? 3 : km <= 600 ? 2 : 1; }
function gradePts(p) { return p >= 98 ? 4 : p >= 95 ? 3 : p >= 88 ? 2 : 1; }
function dayStart(t) { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); }
function addDays(t, n) { const d = new Date(dayStart(t)); d.setDate(d.getDate() + n); return d.getTime(); }
function dayKey(t) { const d = new Date(t); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0'); }

// ============================================================ FSRS-5 (open spaced-repetition scheduler, default weights)
// s = stability: days until the chance of remembering falls to 90%. d = difficulty, 1–10.
const FSRS = (() => {
  const w = [0.40255, 1.18385, 3.173, 15.69105, 7.1949, 0.5345, 1.4604, 0.0046, 1.54575, 0.1192, 1.01925, 1.9395, 0.11, 0.29605, 2.2698, 0.2315, 2.9898, 0.51655, 0.6621];
  const F = 19 / 81, KEEP = 0.85, MAX = 180, FIRST = 3, SECOND = 21;
  const d0 = g => clamp(w[4] - Math.exp(w[5] * (g - 1)) + 1, 1, 10);
  const recall = (s, days) => Math.pow(1 + F * Math.max(0, days) / s, -0.5);
  const interval = s => clamp(Math.round(s / F * (Math.pow(KEEP, -2) - 1)), 1, MAX);
  // A guess is not knowledge, however close: it counts as a miss for the memory, but a close one waits until tomorrow.
  function rate(c, near, t, guess) {
    const g = guess ? 1 : near;
    if (!c.s) { c.s = w[g - 1]; c.d = d0(g); }
    else {
      const days = (t - c.l) / DAY;
      if (dayKey(t) === dayKey(c.l)) c.s *= Math.exp(w[17] * (g - 3 + w[18]));
      else {
        const r = recall(c.s, days);
        if (g === 1) c.s = Math.min(c.s, w[11] * Math.pow(c.d, -w[12]) * (Math.pow(c.s + 1, w[13]) - 1) * Math.exp(w[14] * (1 - r)));
        else c.s *= 1 + Math.exp(w[8]) * (11 - c.d) * Math.pow(c.s, -w[9]) * (Math.exp(w[10] * (1 - r)) - 1) * (g === 2 ? w[15] : g === 4 ? w[16] : 1);
      }
      const nd = c.d - w[6] * (g - 3) * (10 - c.d) / 9;
      c.d = clamp(w[7] * d0(4) + (1 - w[7]) * nd, 1, 10);
    }
    c.s = clamp(c.s, 0.1, 3650);
    c.l = t; c.r = (c.r || 0) + 1;
    // q = different days in a row it was right and sure; until there are two, the gap stays short (one hit can be luck)
    if (g === 1) c.q = 0;
    else if (g >= 3 && c.qd !== dayKey(t)) { c.q = (c.q || 0) + 1; c.qd = dayKey(t); }
    if (near === 1) { c.x = (c.x || 0) + 1; c.u = t + 6e5; }   // missed: back in 10 minutes
    else if (guess) c.u = addDays(t, 1);
    else c.u = addDays(t, Math.min(interval(c.s), (c.q || 0) < 2 ? FIRST : c.q === 2 ? SECOND : MAX));
    return c;
  }
  return { rate, recall, interval };
})();

// ============================================================ saved data
const L = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('orbis.learn.v1')) || {}; } catch (e) { s = {}; }
  return s;
})();
L.cards = L.cards || {};      // id → { n name, c country, a lat, o lon, s, d, l last, u due, r reviews, x misses, k last km }
L.mt = L.mt || {};            // id → { n, c, a, o, p plays, v average, z last score, t last played }
L.log = L.log || {};          // day → { n answers, p points, ms, w new }
// history for the stats page
//   ans: first tries in Today, [day number, km off, 1 review + 2 guess + 4 right]; snap: day -> [known, studied]; daily: day -> [MapTap score, misses over 1,000 km]
function historyL() { L.ans = L.ans || []; L.snap = L.snap || {}; L.daily = L.daily || {}; }
historyL();
function dayIndex(t) { return Math.round((dayStart(t) - new Date(2020, 0, 1).getTime()) / DAY); }
function snapDay() { const s = learnStats(); L.snap[dayKey(Date.now())] = [s.known, s.known + s.learning]; }
L.min = L.min || 20; L.sec = L.sec || 14; delete L.confirm;
function saveL() { try { localStorage.setItem('orbis.learn.v1', JSON.stringify(L)); } catch (e) { toast('Storage is full'); } }
// One-time tidy for progress saved before Guess/Sure existed: places only ever right once are checked again,
// spread out (at most 12 a day, over two weeks or more) so they do not pile up.
function migrateL() { migrateGuess(); migrateMap(); }
// Version 23 moved some land (French Guiana has its own page, Crimea is in Ukraine...). Work out again which country and continent
// the added places are in; nothing learned is touched.
function migrateMap() {
  if (L.ver >= 3) return;
  for (const id in L.mt) { const m = L.mt[id]; delete m.ct; if (['FRA', 'NLD', 'NZL', 'NOR', 'RUS', 'MAR', 'SOL', 'CYN'].includes(m.k)) delete m.k; }
  L.ver = 3; saveL();
}
// The same move, for what is saved by page: scores of a page that now lives elsewhere go along with it. Needs the places loaded; safe to run again.
function moveSaved() {
  const to = {}, reg = (code, name) => { const c = D.byCode[code], r = c && c.regions.find(x => x.name === name); return r ? 'r' + r.i : null; };
  to.cSOL = reg('SOM', 'Somaliland'); to.cCYN = reg('CYP', 'Northern Cyprus');
  for (const c of D.countries) if (c.regions.length === 1) to['r' + c.regions[0].i] = 'c' + c.code;
  let n = 0;
  const best = store.s.best;
  for (const k of Object.keys(best)) {
    const i = k.indexOf('|'), t = to[k.slice(0, i)]; if (!t) continue;
    const nk = t + k.slice(i), a = best[k], b = best[nk];
    if (!b || a.pct > b.pct || (a.pct === b.pct && a.ms < b.ms)) best[nk] = a;
    delete best[k]; n++;
  }
  for (const r of store.s.hist || []) if (to[r.k]) { r.k = to[r.k]; n++; }
  if (to[store.s.last]) { store.s.last = to[store.s.last]; n++; }
  if (n) store.save();
  seedMedals();
  // names shown with saved places: only where the old country or the old city name is still written
  const old = { GUF: 'France', MTQ: 'France', GLP: 'France', REU: 'France', MYT: 'France', BES: 'Netherlands', TKL: 'New Zealand', SOM: 'Somaliland', SAH: 'Morocco', CYP: 'Turkish Republic of Northern Cyprus', UKR: 'Autonomous Republic of Crimea, Russia' };
  let m = 0;
  for (const c of D.cities) {
    const was = old[D.countries[c.country].code]; if (!was && !c.idName) continue;
    const id = cityId(c), lb = cityLabel(c);
    for (const x of [L.cards[id], L.mt[id]]) if (x) {
      if (was && (x.c === was || (was.endsWith('Russia') && /^(Autonomous Republic of Crimea|Sevastopol), Russia$/.test(x.c)))) { x.c = lb.c; m++; }
      if (c.idName && x.n === c.idName) { x.n = lb.n; m++; }
    }
  }
  if (m) saveL();
}
function migrateGuess() {
  if (L.ver >= 2) return;
  const t = Date.now(), once = [];
  for (const id in L.cards) {
    const c = L.cards[id]; if (!c.s || c.q !== undefined) continue;
    const trusted = c.s === 30 && c.d === 5 && c.r === 1, plays = L.mt[id] ? L.mt[id].p : 0;
    c.q = trusted ? (plays >= 2 ? 2 : 1) : (c.r || 0) >= 3 ? 2 : 1;
    if (c.q === 1 && c.r === 1 && !c.x && c.u > addDays(t, 3)) once.push(c);
  }
  const days = Math.max(14, Math.ceil(once.length / 12));
  shuffle(once).forEach((c, i) => { c.u = Math.min(c.u, addDays(t, 1 + Math.floor(i * days / once.length))); });
  L.ver = 2; saveL();
}
migrateL();
// the MapTap key is kept apart so it never ends up in a backup
const mtKey = { get: () => { try { return localStorage.getItem('orbis.maptap.key') || ''; } catch (e) { return ''; } }, set(v) { v ? localStorage.setItem('orbis.maptap.key', v) : localStorage.removeItem('orbis.maptap.key'); } };

// ============================================================ matching MapTap places to Orbis places
const r3 = v => Math.round(v * 1000) / 1000;
// idName = the name a place had when progress was first saved under it (Astana is still filed as Nur-Sultan)
function cityId(c) { return c.sid || 'o:' + norm(c.idName || c.name) + ':' + c.lat.toFixed(1) + ':' + c.lon.toFixed(1); }
// Same place under a slightly different name? The closer the two spots, the looser the check
// ("New York City" = "New York", but Newgrange stays itself).
function sameName(n, c, km) {
  for (const a of [c.name, ...c.alts]) {
    const m = norm(a);
    if (m === n) return true;
    if (km < 15 && Math.min(m.length, n.length) >= 4 && (m.includes(n) || n.includes(m))) return true;
    if (km < 10 && Math.min(m.length, n.length) >= 5 && lev(m, n) <= 2) return true;
  }
  return false;
}
let cityGrid = null;
function gridOf() {
  if (cityGrid) return cityGrid;
  cityGrid = new Map();
  for (const c of D.cities) { const k = Math.floor(c.lat) + ':' + Math.floor(c.lon); let a = cityGrid.get(k); if (!a) cityGrid.set(k, a = []); a.push(c); }
  return cityGrid;
}
function matchCity(name, lat, lon) {
  const g = gridOf(), n = norm(name.split(',')[0]);
  let best = null, bd = 30;
  for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) {
    const lo = Math.floor(lon) + j, a = g.get((Math.floor(lat) + i) + ':' + (lo > 179 ? lo - 360 : lo < -180 ? lo + 360 : lo));
    if (a) for (const c of a) {
      const km = kmBetween([c.lon, c.lat], [lon, lat]);
      if (km < bd && sameName(n, c, km)) { bd = km; best = c; }
    }
  }
  return best;
}
function idFor(name, lat, lon) { const c = matchCity(name, lat, lon); return c ? cityId(c) : 'm:' + norm(name); }
function cityLabel(c) {
  if (c.sid) return { n: c.name, c: c.sub };
  const co = D.countries[c.country];
  const big = ['USA', 'CAN', 'AUS', 'BRA', 'IND', 'CHN', 'RUS', 'MEX', 'ARG', 'IDN', 'PAK'].includes(co.code) && c.region && norm(c.region.name) !== norm(c.name);
  return { n: c.name, c: (big ? c.region.name + ', ' : '') + co.name };
}
// "Concord, New Hampshire, USA" → name "Concord", rest "New Hampshire, USA"
function splitPlace(p, country) { const i = p.indexOf(','); return i < 0 ? { n: p, c: country || '' } : { n: p.slice(0, i).trim(), c: p.slice(i + 1).trim() }; }
function newCard(id, src) { return L.cards[id] || (L.cards[id] = { n: src.n, c: src.c, a: src.a, o: src.o }); }

// ============================================================ places from MapTap that Orbis did not have
// They join the same lists as the built-in places, so the map, search and every quiz treat them alike.
function addExtras() {
  let added = 0;
  const have = new Set(D.cities.filter(c => c.sid).map(c => c.sid));
  for (const id of Object.keys(L.mt)) {
    if (!id.startsWith('m:') || have.has(id)) continue;
    const m = L.mt[id], twin = matchCity(m.n, m.a, m.o);
    if (twin) { joinIds(id, cityId(twin)); continue; }
    let co = m.k ? D.byCode[m.k] : null;
    if (!co) { co = countryOf(id, m.a, m.o) || nearestCity(m.a, m.o, 300, c => D.countries[c.country]); if (!co) continue; m.k = co.code; }
    const c = { i: D.cities.length, kind: 'city', sid: id, name: m.n, sub: m.c, lon: m.o, lat: m.a, lp: [m.o, m.a], pop: m.pop || 0, rank: 6, flags: 0, country: co.i, region: null, alts: [] };
    D.cities.push(c); co.cities.push(c); byPop(co.cities); placeRegion(c);
    added++;
    // keep the lookups in step instead of rebuilding them for every place
    if (cityById) cityById.set(id, c);
    const gk = Math.floor(c.lat) + ':' + Math.floor(c.lon), g = gridOf(); if (!g.has(gk)) g.set(gk, []); if (!g.get(gk).includes(c)) g.get(gk).push(c);
  }
  if (added) searchIndex = null;
  return added;
}
// Saved under its own id before the matching knew it was a built-in place: move the progress across.
function joinIds(from, to) {
  const a = L.mt[from], b = L.mt[to], x = L.cards[from], y = L.cards[to];
  if (a && (!b || a.t > b.t)) L.mt[to] = { ...a, p: (a.p || 1) + (b ? b.p || 1 : 0) };
  if (x && (!y || (x.r || 0) > (y.r || 0))) L.cards[to] = x;
  delete L.mt[from]; delete L.cards[from];
}
function nearestCity(lat, lon, max, get) {
  let best = null, bd = max;
  for (const c of D.cities) { if (Math.abs(c.lat - lat) * 111 > bd) continue; const km = kmBetween([c.lon, c.lat], [lon, lat]); if (km < bd) { const v = get(c); if (v) { bd = km; best = v; } } }
  return best;
}
// The state or region is only known once that continent's detailed borders are loaded.
function placeRegion(c) {
  const rs = D.countries[c.country].regions;
  if (c.region || !rs.length || !rs.every(r => r.polys)) return;
  setCull(null);
  const near = d => rs.find(r => Math.abs(wrap(c.lon - (r.box[0] + r.box[2]) / 2)) < (r.box[2] - r.box[0]) / 2 + 1 && Math.abs(c.lat - (r.box[1] + r.box[3]) / 2) < (r.box[3] - r.box[1]) / 2 + 1 && d3.geoContains(geomOf(r, 6), d));
  c.region = near([c.lon, c.lat]) || nearestCity(c.lat, c.lon, 300, k => k !== c && k.country === c.country ? k.region : null);
  if (c.region) { c.region.cities.push(c); byPop(c.region.cities); }
}
ST.bundleReady = k => { for (const c of D.cities) if (c.sid && D.countries[c.country].bc === k) placeRegion(c); };
// city lists run biggest first; that order decides the top 10, 25 and 50
function byPop(list) { list.sort((a, b) => b.pop - a.pop); }
// MapTap does not send population, so look each added place up once (Open-Meteo place search, GeoNames data).
let popBusy = false;
async function fillPop() {
  if (popBusy) return;
  popBusy = true;
  let found = 0;
  try {
    for (const c of D.cities.filter(x => x.sid && L.mt[x.sid] && L.mt[x.sid].pop === undefined)) {
      const r = await fetch('https://geocoding-api.open-meteo.com/v1/search?count=20&format=json&name=' + encodeURIComponent(c.name), { referrerPolicy: 'no-referrer' });
      if (!r.ok) break;
      const n = norm(c.name);
      let best = null, bd = 20;
      for (const x of (await r.json()).results || []) {
        if (!x.population || !String(x.feature_code).startsWith('PPL')) continue;
        const km = kmBetween([x.longitude, x.latitude], [c.lon, c.lat]);
        if (km < bd && sameName(n, { name: x.name, alts: [] }, km)) { bd = km; best = x; }
      }
      const m = L.mt[c.sid]; if (!m) continue;
      m.pop = best ? best.population : 0;       // 0 = no figure known (ruins, battlefields): stays last
      if (m.pop) { c.pop = m.pop; byPop(D.countries[c.country].cities); if (c.region) byPop(c.region.cities); found++; }
      await new Promise(ok => setTimeout(ok, 120));
    }
  } catch (e) { /* offline: tried again next time */ }
  popBusy = false; saveL();
  if (found) refreshCities();
}
function refreshCities() {
  if (!S.view || Q.on || ST.on || S.view.lvl < 2 || baseSet() !== 'cities') return;
  refreshItems(); renderSheet(); rebuild();
}
// after a sync: add what is new and refresh what is on screen
function showExtras() {
  if (addExtras()) { guessIdx = null; refreshCities(); }
  fillPop();
}

// ============================================================ MapTap sync (official API, read-only)
const MT = { busy: false, err: '' };
async function mtFetch(path) {
  const r = await fetch('https://maptap.gg/api/v1/' + path, { headers: { Authorization: 'Bearer ' + mtKey.get() }, cache: 'no-store', referrerPolicy: 'no-referrer' });
  if (r.status === 401) throw new Error('MapTap didn’t accept that key');
  if (r.status === 429) throw new Error('MapTap is busy. Try again in a minute');
  if (!r.ok) throw new Error('MapTap error ' + r.status);
  return r.json();
}
async function mtSync(force) {
  if (!mtKey.get() || MT.busy) return false;
  if (!force && L.sync && Date.now() - L.sync < 6e5) return false;
  MT.busy = true; MT.err = '';
  try {
    await D.placesReady;
    const t = Date.now(), first = !L.sync;
    // look back two weeks every time: MapTap may list a daily game late or without a time of day. Repeats are ignored
    const q = first ? 'me/places?limit=1000' : 'me/places?limit=1000&since=' + encodeURIComponent(new Date(L.sync - 14 * DAY).toISOString());
    const j = await mtFetch(q);
    const got = applyPlaces(j.places || [], first, t);
    if (j.player && j.player.nickname) L.nick = j.player.nickname;
    if (GS.me !== L.nick) { if (GS.me) GS.d = {}; GS.me = L.nick; }          // another account: start its guesses afresh
    for (const day of [dayKey(t), dayKey(t - DAY)]) got.places += await syncDaily(day);
    L.sync = t; showExtras(); snapDay(); saveL(); saveG(); fillPast();
    MT.last = got;
    return got;
  } catch (e) { MT.err = e instanceof TypeError ? 'Offline' : e.message; return false; }
  finally { MT.busy = false; }
}
function num(...v) { for (const x of v) { const n = typeof x === 'string' ? parseFloat(x) : x; if (typeof n === 'number' && isFinite(n)) return n; } return null; }
function spot(o) { return o && typeof o === 'object' ? [num(o.lat, o.latitude), num(o.lng, o.lon, o.longitude)] : [null, null]; }
// Where you tapped in a daily round (field names are not documented), kept with the place it belongs to.
function noteTaps(day, rounds) {
  const byName = new Map(Object.keys(L.mt).map(id => [norm(L.mt[id].n + L.mt[id].c), id]));
  for (const r of rounds) {
    const name = [r.place, r.cityName, r.name, r.place && r.place.name].find(x => typeof x === 'string' && x), m = name && L.mt[byName.get(norm(name))];
    if (!m || (m.gd && m.gd > day)) continue;
    let [lat, lng] = [r.guess, r.guessLocation, r.tap, r.user, r.guessed].map(spot).find(x => x[0] != null && x[1] != null) || [num(r.guessLat, r.userLat, r.tapLat), num(r.guessLng, r.userLng, r.tapLng, r.guessLon)];
    const said = num(r.distance, r.distanceKm, r.km), real = lat == null || lng == null ? null : kmBetween([lng, lat], [m.o, m.a]);
    // believe the spot only if it is as far off as MapTap says
    const ok = real != null && (said == null || Math.abs(real - said) <= Math.max(30, said * 0.1));
    if (!ok && said == null) continue;
    m.gd = day; m.gk = Math.round(ok ? real : said);
    if (ok) m.gs = [Math.round(lng * 100) / 100, Math.round(lat * 100) / 100]; else delete m.gs;
  }
}
function roundsOf(j) { return [j, j.game, j.daily, j.score, j.result].map(x => x && x.rounds).find(Array.isArray) || []; }
// Keep a day's MapTap total and its big misses for the stats page.
function dailyTotal(j, rounds) {
  const W = [1, 1, 2, 3, 3], g = j.game || j.daily || j.result || {};
  let s = num(j.score, j.finalScore, j.total, j.totalScore, g.score, g.finalScore, g.total);
  if (s != null && (s < 0 || s > 1000)) s = null;
  if (s == null && rounds.length === 5) { const p = rounds.map(r => num(r.score, r.points)); if (p.every(x => x != null)) s = p.reduce((a, x, i) => a + x * W[i], 0); }
  return s == null || s < 0 || s > 1000 ? null : s;
}
function noteDaily(day, j, rounds) {
  const s = dailyTotal(j, rounds);
  if (s == null) return false;
  L.daily[day] = [Math.round(s), rounds.filter(r => { const km = num(r.distance, r.distanceKm, r.km); return km != null ? km > 1000 : num(r.score, r.points) < 81; }).length, 1];
  noteTaps(day, rounds);
  return true;
}
// Second route for the daily game itself, in case the places list does not have it yet.
// The reply's exact field names are not documented, so several likely ones are accepted; anything odd is skipped.
async function syncDaily(day) {
  if (!L.nick) return 0;
  let n = 0;
  try {
    const j = await mtFetch('score?nickname=' + encodeURIComponent(L.nick) + '&day=' + day);
    const rounds = roundsOf(j);
    noteDaily(day, j, rounds);
    await keepGuesses(day, j);
    const rows = GS.d[day] || [];
    for (const [i, r] of rounds.entries()) {
      const o = [r.place, r.location, r.target, r.answer, r.city].find(x => x && typeof x === 'object');
      const name = [r.place, r.cityName, r.name, r.location, r.city, o && o.name, o && o.place].find(x => typeof x === 'string' && x);
      const score = num(r.score, r.points);
      if (!name || score == null || score > 100) continue;
      let [lat, lng] = spot(o);
      if (lat == null) { lat = num(r.cityLat, r.placeLat, r.targetLat, r.lat); lng = num(r.cityLng, r.placeLng, r.targetLng, r.lng); }
      if (lat == null || lng == null) { const w = rows.find(x => x[8] === i); if (w) [lat, lng] = [w[2], w[3]]; }     // already looked up
      if (lat == null || lng == null) continue;
      const id = idFor(name, lat, lng), old = L.mt[id];
      if (old && old.t >= dayStart(Date.parse(day + 'T12:00'))) continue;       // the places list already had it
      const p = old ? old.p || 1 : 0;
      n += applyPlaces([{ place: name, lat, lng, plays: p + 1, averageScore: ((old ? old.v * p : 0) + score) / (p + 1), lastScore: score, lastPlayed: new Date().toISOString() }], false, Date.now()).places;
    }
    noteTaps(day, rounds);        // again, now that places new to Orbis exist
    guessIdx = null;
  } catch (e) { /* no game that day, or a reply this does not understand: the places list is still the main route */ }
  return n;
}
// Turn MapTap results into learning evidence. A place you just played counts as a review.
function applyPlaces(list, first, t) {
  const out = { places: 0, missed: 0 };
  list.forEach((p, i) => {
    if (typeof p.lat !== 'number' || typeof p.lng !== 'number' || !p.place) return;
    const id = idFor(p.place, p.lat, p.lng), nm = splitPlace(p.place, p.country);
    const played = p.lastPlayed ? Date.parse(p.lastPlayed) : 0, old = L.mt[id];
    const m = L.mt[id] = { n: nm.n, c: nm.c, a: r3(p.lat), o: r3(p.lng), p: p.plays || 1, v: p.averageScore, z: p.lastScore == null ? null : p.lastScore, t: played || 0, ct: old && old.ct !== undefined ? old.ct : contOfId(id, p.lat, p.lng) };
    if (old) { if (old.k) m.k = old.k; if (old.pop !== undefined) m.pop = old.pop; if (old.gd) { m.gd = old.gd; m.gk = old.gk; if (old.gs) m.gs = old.gs; } }   // looked up once, kept
    if (old && played && old.t === played) return;
    out.places++;
    const c = L.cards[id];
    if (played && m.z != null) {
      if (c && c.l && played <= c.l + 6e4) return;
      const g = gradePts(m.z);
      FSRS.rate(newCard(id, m), g, played);
      L.cards[id].k = null; delete L.cards[id].g;
      if (g === 1 || g === 2) { out.missed++; L.cards[id].u = Math.min(L.cards[id].u, t); }
    } else if (first && !c && m.v >= 95) {
      // long-known place without a date: trust it, and spread the first checks over the coming weeks
      const k = newCard(id, m);
      const twice = (m.p || 1) >= 2;             // a single high score may have been luck
      k.s = 30; k.d = 5; k.l = t; k.r = 1; k.q = twice ? 2 : 1; k.u = addDays(t, twice ? 14 + (i * 37) % 46 : 1 + (i * 37) % 28);
    }
  });
  return out;
}
// Backup route: a game typed in by hand. rows = [{ city, score }]
function applyGame(rows, t) {
  let n = 0;
  for (const r of rows) {
    if (!r.city || r.score == null) continue;
    const id = cityId(r.city), g = gradePts(r.score), lb = cityLabel(r.city), old = L.mt[id];
    L.mt[id] = { n: lb.n, c: lb.c, a: r3(r.city.lat), o: r3(r.city.lon), p: old ? old.p + 1 : 1, v: old ? (old.v * old.p + r.score) / (old.p + 1) : r.score, z: r.score, t };
    FSRS.rate(newCard(id, L.mt[id]), g, t);
    if (g <= 2) L.cards[id].u = Math.min(L.cards[id].u, t);
    n++;
  }
  saveL();
  return n;
}

// ============================================================ picking places
// Orbis places already know their country, which is far quicker than testing every border
let cityById = null;
function contOfId(id, lat, lon) {
  if (!cityById) cityById = new Map(D.cities.map(c => [cityId(c), c]));
  const c = cityById.get(id);
  return c ? D.countries[c.country].cont : continentOf(lat, lon);
}
function continentOf(lat, lon) { const co = countryAt(lon, lat); return co ? co.cont : -1; }
// How you do on each continent in MapTap (used to aim new places at weaker areas).
function contAverages() {
  const sum = {}, cnt = {};
  for (const id in L.mt) { const m = L.mt[id]; if (m.ct === undefined) m.ct = contOfId(id, m.a, m.o); sum[m.ct] = (sum[m.ct] || 0) + m.v; cnt[m.ct] = (cnt[m.ct] || 0) + 1; }
  const out = {};
  for (const k in sum) if (cnt[k] >= 5) out[k] = sum[k] / cnt[k];
  return out;
}
// Two lists, best first: places missed in MapTap, and well-known places never seen.
function candidates() {
  const t = Date.now(), weak = [], fresh = [];
  for (const id in L.mt) {
    if (L.cards[id]) continue;
    const m = L.mt[id], est = m.z != null ? m.z : m.v;
    if (est >= 95) continue;
    weak.push({ id, n: m.n, c: m.c, a: m.a, o: m.o, pr: (100 - est) + (m.t && t - m.t < 7 * DAY ? 25 : 0) });
  }
  const av = contAverages();
  for (const c of D.cities) {
    if ((c.rank || 0) > 7 || (c.flags & 4)) continue;
    const id = cityId(c);
    if (L.cards[id] || L.mt[id]) continue;
    if (D.countries[c.country].code === 'ATA') continue;      // Antarctic stations only come up if MapTap asked for them
    const co = D.countries[c.country], a = av[co.cont];
    const lb = cityLabel(c);
    fresh.push({ id, n: lb.n, c: lb.c, a: r3(c.lat), o: r3(c.lon), pr: 40 - 4 * (c.rank || 0) + ((c.flags & 1) ? 12 : 0) + (a ? clamp(95 - a, 0, 15) : 0) });
  }
  const by = (x, y) => y.pr - x.pr;
  return { weak: weak.sort(by), fresh: fresh.sort(by) };
}
// Take n places in small neighbourhoods: the most useful one, then up to 3 good ones near it.
function takeBlocks(list, n) {
  const pool = list.slice(0, 400), blocks = [];
  let got = 0;
  while (got < n && pool.length) {
    const a = pool.shift(), b = [a];
    for (let i = 0; i < pool.length && b.length < 4 && got + b.length < n; i++) {
      if (pool[i].pr >= a.pr * 0.55 && kmBetween([a.o, a.a], [pool[i].o, pool[i].a]) < 1200) { b.push(pool[i]); pool.splice(i--, 1); }
    }
    blocks.push(b); got += b.length;
  }
  return blocks;
}

// ============================================================ building a session
function dueCards(t) {
  const end = addDays(t, 1) - 1, out = [];
  for (const id in L.cards) { const c = L.cards[id]; if (c.s && c.u <= end) out.push(id); }
  // most forgotten first, so if time runs short the right ones got done
  return out.sort((x, y) => { const a = L.cards[x], b = L.cards[y]; return FSRS.recall(a.s, (t - a.l) / DAY) - FSRS.recall(b.s, (t - b.l) / DAY); });
}
// Reviews come first (up to 3/4 of the time); new places fill what is left.
function planToday(extra) {
  const t = Date.now(), done = L.log[dayKey(t)] || { n: 0, ms: 0 };
  const left = Math.max(0, L.min * 6e4 - (extra ? 0 : done.ms));
  const room = Math.floor(left / 1000 / L.sec);
  const due = dueCards(t), rev = due.slice(0, Math.max(Math.min(due.length, 5), Math.floor(room * 0.75)));
  const nNew = Math.max(0, Math.floor((room - rev.length) / 2.2));      // a new place takes about two goes
  const c = candidates();
  let nFresh = c.weak.length ? Math.round(nNew / 3) : nNew;
  let nWeak = Math.min(c.weak.length, nNew - nFresh);
  nFresh = Math.min(c.fresh.length, nNew - nWeak);
  return { due: due.length, reviews: rev, blocks: [...takeBlocks(c.weak, nWeak), ...takeBlocks(c.fresh, nFresh)], fresh: nWeak + nFresh, room, done };
}
// Reviews are mixed up; each little block of new places is slotted in between them.
function mixSession(plan) {
  const q = shuffle(plan.reviews.slice()).map(id => ({ id })), blocks = shuffle(plan.blocks.slice());
  if (!q.length) return blocks.flat().map(p => ({ id: p.id, src: p, isNew: true }));
  const out = [], every = q.length / (blocks.length + 1);
  let b = 0;
  q.forEach((x, i) => { out.push(x); while (b < blocks.length && i + 1 >= every * (b + 1)) out.push(...blocks[b++].map(p => ({ id: p.id, src: p, isNew: true }))); });
  while (b < blocks.length) out.push(...blocks[b++].map(p => ({ id: p.id, src: p, isNew: true })));
  return out;
}
function learnStats() {
  const t = Date.now(), week = [0, 0, 0, 0, 0, 0, 0];
  let known = 0, learning = 0;
  for (const id in L.cards) {
    const c = L.cards[id]; if (!c.s) continue;
    if (c.s >= 21 && c.q >= 2) known++; else learning++;
    for (let i = 0; i < 7; i++) if (c.u < addDays(t, i + 1)) { week[i]++; break; }
  }
  return { known, learning, week, missed: Object.keys(L.mt).filter(id => !L.cards[id] && (L.mt[id].z != null ? L.mt[id].z : L.mt[id].v) < 95).length };
}
function logAnswer(pts, ms, isNew) {
  const k = dayKey(Date.now()), d = L.log[k] || (L.log[k] = { n: 0, p: 0, ms: 0, w: 0 });
  d.n++; d.p += pts; d.ms += Math.min(ms, 6e4); if (isNew) d.w++;
  L.sec = clamp(L.sec * 0.95 + Math.min(ms, 6e4) / 1000 * 0.05, 5, 30);
}

// The country a place belongs to. Coastal places can sit just outside the simplified border, so look around them too.
function countryOf(id, lat, lon) {
  contOfId(id, lat, lon);
  const c = cityById.get(id);
  if (c) return D.countries[c.country];
  let co = countryAt(lon, lat);
  for (const r of [0.15, 0.4]) for (let a = 0; a < 8 && !co; a++) co = countryAt(lon + r * Math.cos(a * Math.PI / 4) / Math.max(0.2, Math.cos(lat * RAD)), lat + r * Math.sin(a * Math.PI / 4));
  return co;
}

// ============================================================ which country is this point in?
function countryAt(lon, lat) {
  const x = Math.sin(lat * RAD), y = Math.cos(lat * RAD), l = lon * RAD;
  setCull(null);
  for (const c of D.countries) {
    const k = featCap(c);
    if (!k.all && Math.acos(clamp(k.sl * x + k.cl * y * Math.cos(k.lon - l), -1, 1)) > k.r + 0.01) continue;
    if (d3.geoContains(geomOf(c, 10), [lon, lat])) return c;
  }
  return null;
}
