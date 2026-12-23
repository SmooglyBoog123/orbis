'use strict';
/* Orbis daily guesses: every MapTap daily-game guess, kept by day, and friends' daily games.
   Sections: saved data · reading a reply · reading past games · looking guesses up · friends · history view · daily games in Today */

// ============================================================ saved data (apart from the learning data, which is saved after every tap)
//   d: day -> 0 (no game) or rows [name, country, lat, lon, points, km, tap lat, tap lon, round]; km and tap may be null
//   f: friends [{ n nickname, d: day -> 0 or [total, [[round, points, tap lat, tap lon]]] }];  me: whose games these are
const GS = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('orbis.guess.v1')) || {}; } catch (e) { s = {}; }
  s.d = s.d || {}; s.f = s.f || [];
  return s;
})();
function saveG() { try { localStorage.setItem('orbis.guess.v1', JSON.stringify(GS)); } catch (e) { toast('Storage is full'); } }
const FRIEND_MAX = 10;

// ============================================================ reading a reply (MapTap does not document the field names)
const r2 = v => Math.round(v * 100) / 100;
function tapIn(r) {
  for (const x of [r.guess, r.guessLocation, r.tap, r.user, r.guessed]) {
    const p = Array.isArray(x) ? [num(x[0]), num(x[1])] : spot(x);
    if (p[0] != null && p[1] != null) return p;
  }
  const p = [num(r.guessLat, r.userLat, r.tapLat), num(r.guessLng, r.userLng, r.tapLng, r.guessLon)];
  return p[0] != null && p[1] != null ? p : null;
}
function readRound(r) {
  const o = [r.place, r.location, r.target, r.answer, r.city].find(x => x && typeof x === 'object') || null;
  const name = [r.place, r.cityName, r.name, r.location, r.city, o && o.name, o && o.place].find(x => typeof x === 'string' && x) || '';
  let [lat, lon] = spot(o);
  if (lat == null || lon == null) { lat = num(r.cityLat, r.placeLat, r.targetLat, r.lat); lon = num(r.cityLng, r.placeLng, r.targetLng, r.lng); }
  const pts = num(r.score, r.points);
  return { name, country: [r.country, o && o.country].find(x => typeof x === 'string' && x) || '', lat, lon, pts: pts != null && pts >= 0 && pts <= 100 ? pts : null, said: num(r.distance, r.distanceKm, r.km), tap: tapIn(r) };
}
// Believe a tap only if it is as far off as MapTap says (kilometres, miles or metres) or earns the same points.
function checkTap(r, at) {
  const real = r.tap ? kmBetween([r.tap[1], r.tap[0]], at) : null, s = r.said;
  const near = v => Math.abs(real - v) <= Math.max(30, v * 0.1);
  const ok = real != null && (s == null ? r.pts == null || Math.abs(ptsFor(real) - r.pts) <= 4 : near(s) || near(s * 1.609) || near(s / 1000) || (r.pts != null && Math.abs(ptsFor(real) - r.pts) <= 3));
  return { ok, km: ok ? real : s };
}
// null = MapTap has nothing there (4xx). Offline, busy or a fault at MapTap is passed on, so it is never saved as "no game".
async function askMt(path) {
  try { return await mtFetch(path); } catch (e) { if (/MapTap error 4/.test(e.message)) return null; throw e; }
}
// One day's rounds with the real spot of each place.
async function placeRows(day, j) {
  const rounds = roundsOf(j).map(readRound), out = [];
  if (!rounds.length) return out;
  const names = new Map();
  for (const id in L.mt) { const m = L.mt[id]; names.set(norm(m.n + m.c), [m.n, m.c, m.a, m.o]); }
  for (const k in GS.d) for (const r of GS.d[k] || []) { const n = norm(r[0] + r[1]); if (!names.has(n)) names.set(n, r.slice(0, 4)); }
  let list;
  for (let i = 0; i < rounds.length; i++) {
    const r = rounds[i]; if (!r.name) continue;
    let p = names.get(norm(r.name)) || names.get(norm(r.name + r.country));
    if (!p) {
      const s = splitPlace(r.name, r.country);
      let lat = r.lat, lon = r.lon;
      if (lat == null || lon == null) {
        if (list === undefined) { const q = await askMt('daily?day=' + day); list = (q && q.rounds) || []; }
        const q = list.find(x => x && norm(x.place) === norm(r.name)) || (list.length === rounds.length ? list[i] : null);
        if (q) { [lat, lon] = spot(q); if (q.place) Object.assign(s, splitPlace(q.place, r.country)); }
      }
      if (lat == null || lon == null) {
        const q = await askMt('location?name=' + encodeURIComponent(r.name));
        if (q) { [lat, lon] = spot(q); if (lat == null) [lat, lon] = spot(q.location || q.place); }
      }
      if (lat == null || lon == null) continue;
      p = [s.n, s.c, r3(lat), r3(lon)];
    }
    const t = checkTap(r, [p[3], p[2]]), pts = r.pts != null ? r.pts : t.km != null ? ptsFor(t.km) : null;
    if (pts == null) continue;
    out.push([...p, Math.round(pts), t.km == null ? null : Math.round(t.km * 10) / 10, t.ok ? r2(r.tap[0]) : null, t.ok ? r2(r.tap[1]) : null, i]);
  }
  return out;
}
async function keepGuesses(day, j) {
  const rows = await placeRows(day, j);
  if (rows.length) { GS.d[day] = rows; guessIdx = null; }
  return rows.length;
}

// ============================================================ reading past games (once, slowly: MapTap allows 60 requests a minute)
// Recent own games come first, then friends' last month, then the rest of your own as far back as there are games.
const PAST = { run: false, job: null, skip: new Set(), tried: new Set() };
const GAP = 45;            // this many days in a row without a game means the beginning was reached
const waitMs = ms => new Promise(r => setTimeout(r, ms));
const backDay = i => dayKey(addDays(Date.now(), -i) + DAY / 2);
function ownGap(max) {
  let empty = 0;
  for (let i = 2; i <= max; i++) {
    const day = backDay(i), v = GS.d[day];
    if (v === undefined && !PAST.skip.has(day)) return { day };
    empty = v ? 0 : empty + 1;
    if (empty >= GAP) return null;
  }
  return null;
}
function friendGap() {
  for (const f of GS.f) for (let i = 0; i <= 30; i++) {
    const day = backDay(i), k = f.n + '|' + day;
    if (f.d[day] !== undefined || PAST.skip.has(k) || PAST.tried.has(k)) continue;
    if (i === 0 && !GS.d[day]) continue;               // never ahead of your own game
    return { day, f, k };
  }
  return null;
}
const nextPast = () => ownGap(31) || friendGap() || ownGap(3000);
async function readPast(job) {
  const j = await askMt('score?nickname=' + encodeURIComponent(job.f ? job.f.n : L.nick) + '&day=' + job.day);
  if (job.f) {
    const v = j ? friendDay(j) : null;
    if (v) job.f.d[job.day] = v; else if (job.day <= backDay(2)) job.f.d[job.day] = 0; else PAST.tried.add(job.k);   // may still play today
    return;
  }
  const had = L.daily[job.day], ok = j && noteDaily(job.day, j, roundsOf(j));
  if (!ok && !had) L.daily[job.day] = 0;
  if (!j || !await keepGuesses(job.day, j)) GS.d[job.day] = 0;
}
async function fillPast() {
  if (PAST.run || !L.nick || !mtKey.get()) return;
  PAST.run = true; PAST.tried.clear(); PAST.skip.clear();
  let n = 0, busyTimes = 0, faults = 0;
  try {
    await D.placesReady;
    if (!GS.v) {
      // before orbis-20 a fault at MapTap could be saved as a day without a game: read those days once more
      const first = gameDays()[0];
      for (const d of [GS.d, ...GS.f.map(f => f.d)]) for (const k in d) if (d[k] === 0 && k > first) delete d[k];
      GS.v = 1; saveG();
    }
    while ((PAST.job = nextPast())) {
      if (document.visibilityState !== 'visible' || !mtKey.get()) break;
      showPast();
      try { await readPast(PAST.job); busyTimes = 0; }
      catch (e) {
        // a fault at MapTap: leave this day for next time and go on, unless it keeps happening
        if (/MapTap error/.test(e.message) && ++faults <= 5) { PAST.skip.add(PAST.job.k || PAST.job.day); await waitMs(3000); continue; }
        if (!/busy/.test(e.message) || ++busyTimes > 4) break;      // offline or key refused: carry on next time
        await waitMs(20000); continue;
      }
      if (++n % 10 === 0) { saveG(); saveL(); }
      await waitMs(1300);
    }
  } finally {
    PAST.run = false; PAST.job = null; guessIdx = null;
    if (n) { saveG(); saveL(); }
    showPast(); renderGame();
    if (n && window.renderStats && !$('#history').classList.contains('hidden') && stScope && stTab === 'progress' && !$('#frName')) { const top = $('#stBody').scrollTop; renderStats(); $('#stBody').scrollTop = top; }
  }
}
// The line under Sync. MapTap does not say how many games there are, so it counts up and shows the date reached.
function showPast() {
  const box = $('#mtPast'), days = Object.keys(GS.d).filter(k => GS.d[k]).sort(), n = days.length;
  const back = n ? ', back to ' + shortDate(dayTime(days[0])) : '', games = n + (n === 1 ? ' daily game' : ' daily games');
  const job = PAST.run ? PAST.job : null, done = !job && L.sync && !PAST.skip.size && !ownGap(3000);
  box.classList.toggle('hidden', !mtKey.get() || !L.nick || !(job || done || n));
  box.className = 'mtpast' + (box.classList.contains('hidden') ? ' hidden' : '') + (job ? ' run' : done ? ' done' : '');
  $('#mtPastT').textContent = job ? (job.f ? 'Reading ' + job.f.n + '’s games' : 'Reading past games: ' + n + back) : done ? 'All ' + games + ' read' + back : 'Paused: ' + games + ' read' + back;
}

// ============================================================ looking guesses up
let guessIdx = null;       // place id -> guesses, oldest first
function guessesById() {
  if (guessIdx) return guessIdx;
  guessIdx = new Map();
  for (const day of Object.keys(GS.d).sort()) for (const r of GS.d[day] || []) {
    const id = idFor(r[0], r[2], r[3]);
    let a = guessIdx.get(id); if (!a) guessIdx.set(id, a = []);
    a.push({ id, day, name: r[0], sub: r[1], at: [r[3], r[2]], pts: r[4], km: r[5], tap: r[6] == null ? null : [r[7], r[6]], round: r[8], co: a.length ? a[0].co : countryOf(id, r[2], r[3]) });
  }
  return guessIdx;
}
function guessesIn(country) {
  return [...guessesById().values()].filter(a => a[0].co === country).flat().sort((a, b) => a.day < b.day ? -1 : a.day > b.day ? 1 : a.round - b.round);
}
const kmOrGuess = t => t.km != null ? t.km : Math.min(20000, -Math.log(Math.max(t.pts, 1) / 100) * 16250 / 3.5);   // only to place a dot when MapTap gave points alone

// ============================================================ friends (their daily games are public in MapTap)
function friendDay(j) {
  const raw = roundsOf(j), total = dailyTotal(j, raw);
  if (total == null) return null;
  return [Math.round(total), raw.map(readRound).map((r, i) => r.tap ? [i, r.pts == null ? null : Math.round(r.pts), r2(r.tap[0]), r2(r.tap[1])] : null).filter(Boolean)];
}
function friendPins(t) {
  const out = [];
  for (const f of GS.f) { const r = f.d[t.day] && f.d[t.day][1].find(x => x[0] === t.round); if (r) { const tap = [r[3], r[2]]; out.push({ n: f.n, tap, km: kmBetween(tap, t.at) }); } }
  return out;
}
function friendAvg(f) {
  const v = []; for (let i = 0; i < 30; i++) { const d = f.d[backDay(i)]; if (d) v.push(d[0]); }
  return { n: v.length, avg: v.length ? v.reduce((a, b) => a + b, 0) / v.length : null };
}
async function addFriend(name) {
  if (norm(name) === norm(L.nick || '')) return 'That’s you';
  if (GS.f.some(f => f.n.toLowerCase() === name.toLowerCase())) return 'Already added';
  if (GS.f.length >= FRIEND_MAX) return 'Up to ' + FRIEND_MAX + ' friends';
  const f = { n: name, d: {} };
  try {
    for (let i = GS.d[backDay(0)] ? 0 : 1; i <= 7; i++) {
      const j = await askMt('score?nickname=' + encodeURIComponent(name) + '&day=' + backDay(i)), v = j ? friendDay(j) : null;
      if (v) { f.d[backDay(i)] = v; break; }
      await waitMs(250);
    }
  } catch (e) { return e instanceof TypeError ? 'Offline' : e.message; }
  if (!Object.keys(f.d).length) return 'No daily games in the last week under that name';
  GS.f.push(f); saveG(); fillPast();
  return '';
}
// From Today: straight to the Friends card, with the name field open if there is nobody yet.
$('#mtFriends').addEventListener('click', () => {
  openStats(V_world());
  D.placesReady.then(() => { const c = $('#frCard'); if (!c) return; c.scrollIntoView({ block: 'center' }); if (!GS.f.length) c.querySelector('.textbtn').click(); });
});
// The Friends card in Stats.
function friendsBlock(mine) {
  const box = el('div', 'frbox');
  if (GS.f.length) {
    const rows = [{ n: 'You', avg: mine, me: true }, ...GS.f.map(f => ({ ...friendAvg(f), games: friendAvg(f).n, n: f.n, f }))].sort((a, b) => (b.avg || 0) - (a.avg || 0));
    for (const r of rows) {
      const b = el(r.me ? 'div' : 'button', 'frrow' + (r.me ? ' me' : '')), v = el('span', 'sval');
      if (!r.me) v.append(el('small', '', r.games + (r.games === 1 ? ' game' : ' games')));
      v.append(el('b', '', r.avg == null ? '–' : Math.round(r.avg)));
      b.append(el('span', 'frn', r.n), v);
      if (r.f) b.addEventListener('click', () => {
        if (!b.dataset.armed) { b.dataset.armed = 1; v.textContent = 'Tap again to remove'; setTimeout(() => { if (b.isConnected && b.dataset.armed) box.replaceWith(friendsBlock(mine)); }, 2500); return; }
        delete b.dataset.armed; GS.f = GS.f.filter(x => x !== r.f); saveG(); box.replaceWith(friendsBlock(mine));
      });
      box.append(b);
    }
  }
  if (!mtKey.get() || GS.f.length >= FRIEND_MAX) return box;
  const add = el('button', 'textbtn', 'Add friend');
  add.addEventListener('click', () => {
    const form = el('form'), row = el('div', 'mtrow'), i = el('input'), go_ = el('button', 'btn primary', 'Add'), msg = el('p', 'bad');
    form.autocomplete = 'off'; i.type = 'text'; i.id = 'frName'; i.placeholder = 'MapTap nickname'; i.autocomplete = 'off'; i.spellcheck = false; i.maxLength = 40;
    i.setAttribute('autocorrect', 'off'); i.setAttribute('autocapitalize', 'off');
    row.append(i, go_); form.append(row, msg); add.replaceWith(form); i.focus();
    form.addEventListener('submit', async e => {
      e.preventDefault();
      const n = i.value.trim(); if (!n || form.dataset.busy) return;
      form.dataset.busy = 1; go_.textContent = 'Looking…'; msg.textContent = '';
      const err = await addFriend(n);
      delete form.dataset.busy; go_.textContent = 'Add'; msg.textContent = err;
      if (!err && box.isConnected) box.replaceWith(friendsBlock(mine));
    });
  });
  box.append(add);
  return box;
}

// ============================================================ history view: every guess at a place (or in a country), oldest to newest
// item = { name, sub, tries, sel, day }; day is the game it was opened from, and friends show for that game only
Object.assign(ST, {
  looking() { return ST.mode === 'review' || ST.mode === 'hist'; },
  startHist(items, i, back) {
    closeOpts(); hideCallout(); S.sel = null; markRow(); stopMotion();
    Object.assign(ST, { on: true, mode: 'hist', q: items, i: i - 1, back, view: S.view, set: S.set, home: null, lineFor: null });
    document.body.classList.add('sat');
    S.globe = true; S.live = false; S.moving = false; S.scene = null;
    for (const s of ['#back', '#searchBtn', '#todayBtn']) $(s).classList.add('hidden');
    $('#hud').classList.remove('hidden'); tapbar.classList.remove('hidden');
    setSheet('hidden');
    const at = items[i].tries[items[i].sel].at;
    S.cam = globeCam(at[0], clamp(at[1], -60, 60));
    ST.nextHist();
  },
  nextHist() {
    if (++ST.i >= ST.q.length) { ST.quit(true); return; }
    const h = ST.hist = ST.q[ST.i], pr = $('#prompt');
    ST.barH = h.tries.length > 1 ? 212 : 150;
    ST.cur = { n: h.name, c: h.sub };
    pr.className = 'prompt'; pr.textContent = h.name; pr.appendChild(Object.assign(document.createElement('small'), { textContent: h.sub }));
    $('#qcount').textContent = ST.q.length > 1 ? (ST.i + 1) + '/' + ST.q.length : ''; $('#qtime').textContent = '';
    $('#qprog').style.width = ((ST.i + 1) / ST.q.length * 100) + '%';
    ST.pick(h.sel);
    const pts = [];
    for (const t of h.tries) { pts.push(t.at); if (t.tap) pts.push(t.tap); }
    for (const f of ST.pals) pts.push(f.tap);
    ST.fit(pts);
  },
  pick(i, look) {
    const h = ST.hist, t = h.tries[i]; h.sel = i;
    ST.pin = t.tap; ST.pals = t.day === h.day ? friendPins(t) : [];
    ST.shown = { km: t.km, pts: t.pts, co: t.co, hit: t.tap ? countryAt(t.tap[0], t.tap[1]) : null, due: null, at: t.at };
    ST.bar();
    // stay put while stepping through, unless this guess is out of sight
    if (look && t.tap) { const r = availRect(), p = projFor(S.cam); if ([t.tap, t.at].some(g => { const q = p(g); return d3.geoDistance(g, [S.cam.lon, S.cam.lat]) > 1.4 || q[0] < 8 || q[0] > r.w - 8 || q[1] < r.y || q[1] > r.y + r.h; })) ST.showBoth(); }
    request();
  },
  // smallest view that holds every point
  fit(pts) {
    let c = pts[0], far = 0;
    for (let i = 1; i <= 60; i++) { let m = null, d = -1; for (const p of pts) { const a = d3.geoDistance(c, p); if (a > d) { d = a; m = p; } } far = d; if (d < 1e-4) break; c = d3.geoInterpolate(c, m)(1 / (i + 1)); }
    far = Math.max(...pts.map(p => d3.geoDistance(c, p)));
    const r = availRect(), g = globeCam(0, 0), k = far < 1e-4 ? 2600 : far > 1.3 ? g.k : Math.min(r.w, r.h) * 0.4 / Math.sin(far);
    if (far > 1.3) c = ST.shown.at;
    animateCam({ lon: c[0], lat: clamp(c[1], -85, 85), k: clamp(k, g.k, 2600), x: g.x, y: g.y }, 650, () => scheduleCommit());
  },
  // tap a pin to choose that guess
  tapHist(x, y) {
    const p = projFor(S.cam), h = ST.hist; let best = -1, bd = 26;
    h.tries.forEach((t, i) => { if (!t.tap || d3.geoDistance(t.tap, [S.cam.lon, S.cam.lat]) > 1.56) return; const q = p(t.tap), d = Math.hypot(q[0] - x, q[1] - y); if (d < bd) { bd = d; best = i; } });
    if (best >= 0 && best !== h.sel) ST.pick(best);
  },
  barHist() {
    const h = ST.hist, t = h.tries[h.sel], s = ST.shown, pt = $('#tbPts'), line = $('#tbLine');
    $('#tbKm').textContent = t.km == null ? 'Distance not saved' : fmtKm(t.km) + (t.tap && t.km > 30 ? ' ' + bearing(t.at, t.tap) + ' of it' : ' off');
    pt.textContent = t.pts; pt.className = 'tpts ' + scoreClass(t.pts);
    $('#tbInfo').textContent = [h.all ? t.name : '', shortDate(dayTime(t.day)), !t.tap ? 'Tap not saved' : s.hit && s.co && s.hit === s.co ? 'Right country' : s.hit ? 'You tapped ' + s.hit.name : 'You tapped the sea'].filter(Boolean).join(' · ');
    line.classList.toggle('hidden', h.tries.length < 2);
    if (h.tries.length < 2) return;
    if (ST.lineFor !== h) { ST.lineFor = h; line.replaceChildren(triesLine(h.tries, i => ST.pick(i, true))); }
    line.firstChild.choose(h.sel);
  },
  drawHist(c, path, spot, dot) {
    const h = ST.hist, n = h.tries.length, sel = h.tries[h.sel], nums = n > 1 && n <= 12;
    const link = (a, b, w, col, dash) => { c.beginPath(); path.context(c)({ type: 'LineString', coordinates: [a, b] }); c.setLineDash(dash || []); c.strokeStyle = col; c.lineWidth = w; c.stroke(); c.setLineDash([]); };
    // names: the first free line of the ones offered, so they never cover each other
    const used = [], word = (txt, p, size, col, lines) => {
      c.font = '600 ' + size + 'px ' + PC.font; c.textAlign = 'center';
      const w = c.measureText(txt).width / 2 + 3, x = clamp(p[0], w + 4, Math.max(w + 4, S.W - w - 4));
      const free = d => used.every(b => x + w < b[0] || x - w > b[1] || p[1] + d < b[2] || p[1] + d - size > b[3]), d = lines.find(free), y = p[1] + (d === undefined ? lines[0] : d);
      used.push([x - w, x + w, y - size, y + 3]);
      c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = PC.halo; c.strokeText(txt, x, y); c.fillStyle = col; c.fillText(txt, x, y);
    };
    const pin = (t, i, big) => {
      const p = t.tap && spot(t.tap); if (!p) return;
      const e = n > 1 ? i / (n - 1) : 1, col = big ? PC.guess : `rgb(${Math.round(lerp(255, 242, e))},${Math.round(lerp(238, 146, e))},${Math.round(lerp(226, 92, e))})`;
      dot(p, nums ? (big ? 10.5 : 8.5) : big ? 7 : 4.5, col);
      if (nums) { c.font = '700 11px ' + PC.font; c.textAlign = 'center'; c.fillStyle = '#4a1b0c'; c.fillText(i + 1, p[0], p[1] + 4); }
    };
    h.tries.forEach((t, i) => { if (t.tap && i !== h.sel) link(t.tap, t.at, 1, 'rgba(255,255,255,.35)'); });
    for (const f of ST.pals) link(f.tap, sel.at, 1.2, 'rgba(120,180,255,.7)');
    if (h.all) h.tries.forEach(t => { const p = t.at !== sel.at && spot(t.at); if (p) dot(p, 3.5, PC.real); });
    h.tries.forEach((t, i) => { if (i !== h.sel) pin(t, i, false); });
    if (sel.tap) link(sel.tap, sel.at, 2, '#fff', [5, 5]);
    const p = spot(sel.at);
    if (p) dot(p, 7.5, PC.real);
    pin(sel, h.sel, true);
    // the name goes on the far side of a close guess, so it does not cover the pin; friends' names point away from it
    const q = p && sel.tap && spot(sel.tap), under = q && q[1] < p[1] && Math.hypot(q[0] - p[0], q[1] - p[1]) < 60;
    const pals = ST.pals.map(f => ({ n: f.n, at: spot(f.tap) })).filter(f => f.at);
    for (const f of pals) dot(f.at, 6.5, PC.pal);
    if (p) word(sel.name, p, 15, '#fff', [under ? 25 : -16]);
    for (const f of pals) word(f.n, f.at, 12.5, '#d5e6ff', p && f.at[1] < p[1] ? [-12, -28, -44, -60, 21] : [21, 37, 53, 69, -12]);
  }
});
// Distance of each guess in order. Tap or drag along it to choose one. The height uses a square-root scale so one wild guess does not flatten the rest.
function triesLine(tries, onPick) {
  const W = 320, H = 72, T = 12, B = 50, ns = 'http://www.w3.org/2000/svg', n = tries.length;
  const mk = (t, a, x) => { const e = document.createElementNS(ns, t); for (const k in a) e.setAttribute(k, a[k]); if (x != null) e.textContent = x; return e; };
  const top = Math.sqrt(Math.max(50, ...tries.map(kmOrGuess))), X = i => 14 + i * (W - 28) / (n - 1), Y = t => B - Math.sqrt(kmOrGuess(t)) / top * (B - T);
  const s = mk('svg', { viewBox: `0 0 ${W} ${H}`, class: 'hline', role: 'slider', tabindex: 0, 'aria-label': 'Guesses, oldest to newest', 'aria-valuemin': 1, 'aria-valuemax': n });
  s.append(mk('line', { x1: 0, x2: W, y1: B + 6, y2: B + 6, class: 'sax' }), mk('polyline', { points: tries.map((t, i) => X(i).toFixed(1) + ',' + Y(t).toFixed(1)).join(' '), class: 'hpath' }));
  const r = n > 40 ? 2 : n > 20 ? 3 : 4, dots = tries.map((t, i) => { const e = mk('circle', { cx: X(i), cy: Y(t), r, class: 'hdot' }); s.append(e); return e; });
  s.append(mk('text', { x: 0, y: H - 2, class: 'stxt' }, shortDate(dayTime(tries[0].day))), mk('text', { x: W, y: H - 2, class: 'stxt', 'text-anchor': 'end' }, shortDate(dayTime(tries[n - 1].day))));
  let cur = -1, down = false;
  s.choose = i => { if (cur >= 0) { dots[cur].classList.remove('on'); dots[cur].setAttribute('r', r); } cur = i; dots[i].classList.add('on'); dots[i].setAttribute('r', 6.5); s.append(dots[i]); s.setAttribute('aria-valuenow', i + 1); s.setAttribute('aria-valuetext', shortDate(dayTime(tries[i].day)) + (tries[i].km == null ? '' : ', ' + fmtKm(tries[i].km))); };
  const at = e => { const b = s.getBoundingClientRect(), i = clamp(Math.round(((e.clientX - b.left) / b.width * W - 14) / ((W - 28) / (n - 1))), 0, n - 1); if (i !== cur) onPick(i); };
  s.addEventListener('pointerdown', e => { down = true; try { s.setPointerCapture(e.pointerId); } catch (x) { } at(e); });
  s.addEventListener('pointermove', e => { if (down) at(e); });
  for (const k of ['pointerup', 'pointercancel']) s.addEventListener(k, () => { down = false; });
  s.addEventListener('keydown', e => { const d = e.key === 'ArrowRight' ? 1 : e.key === 'ArrowLeft' ? -1 : 0; if (d && tries[cur + d]) { e.preventDefault(); onPick(cur + d); } });
  return s;
}

// ============================================================ daily games in Today: the latest one, with arrows and a calendar to step back
let dayShown = null;       // null = the latest game
const gameDays = () => Object.keys(GS.d).filter(k => GS.d[k]).sort();
function shownGame(days) { const day = dayShown && GS.d[dayShown] ? dayShown : days[days.length - 1]; return { day, rows: GS.d[day] }; }
function renderGame() {
  $('#mtFriends').textContent = GS.f.length ? 'Friends' : 'Add friend';
  const box = $('#mtGame'), days = mtKey.get() ? gameDays() : [];
  box.classList.toggle('hidden', !days.length);
  if (!days.length || $('#today').classList.contains('hidden')) return;
  const g = shownGame(days), at = days.indexOf(g.day), total = L.daily[g.day], pick = $('#gmDate'), t = dayTime(g.day);
  $('#gmDay').textContent = new Date(t).toLocaleDateString([], { weekday: 'short', month: 'short', day: 'numeric', ...(new Date(t).getFullYear() === new Date().getFullYear() ? {} : { year: 'numeric' }) });
  $('#gmTotal').textContent = total ? total[0] : '';
  $('#gmPrev').disabled = at === 0; $('#gmNext').disabled = at === days.length - 1;
  pick.min = days[0]; pick.max = days[days.length - 1];
  if (document.activeElement !== pick) pick.value = g.day;       // leave the calendar alone while it is open
  $('#gmPlaces').replaceChildren(...g.rows.map((r, i) => {
    const b = el('button', 'gmrow'), s = el('span');
    s.append(el('b', '', r[0]), el('small', '', r[1]));
    b.append(s, el('em', 'chip ' + scoreClass(r[4]), r[4]));
    b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>');
    b.addEventListener('click', () => openGame_(g, i));
    return b;
  }));
  askPals(g.day);
}
// Friends' last month is read with every sync; an older day is read when you stop on it.
let palsT = 0;
function askPals(day) {
  clearTimeout(palsT);
  if (day > backDay(2) || !GS.f.some(f => f.d[day] === undefined)) return;
  palsT = setTimeout(async () => {
    let n = 0;
    try { for (const f of GS.f.slice()) if (f.d[day] === undefined) { await readPast({ day, f, k: f.n + '|' + day }); n++; } } catch (e) { /* offline or busy: asked again next time */ }
    if (!n) return;
    saveG();
    if (ST.on && ST.mode === 'hist' && ST.hist.day === day) ST.pick(ST.hist.sel);      // opened before they arrived
  }, 500);
}
function stepGame(by) { const days = gameDays(), i = clamp(days.indexOf(shownGame(days).day) + by, 0, days.length - 1); dayShown = i === days.length - 1 ? null : days[i]; renderGame(); }
$('#gmPrev').addEventListener('click', () => stepGame(-1));
$('#gmNext').addEventListener('click', () => stepGame(1));
$('#gmDate').addEventListener('click', e => { try { e.target.showPicker(); } catch (x) { /* opens by itself */ } });
$('#gmDate').addEventListener('change', e => {
  const v = e.target.value, days = gameDays(); if (!v || !days.length) return;
  const day = days.filter(d => d <= v).pop() || days[0];
  if (day !== v) toast('No game on ' + shortDate(dayTime(v)));
  dayShown = day === days[days.length - 1] ? null : day; renderGame();
});
$('#gmDate').addEventListener('blur', () => renderGame());
function openGame_(g, i) {
  const by = guessesById(), td = $('#today .td'), top = td.scrollTop;
  const items = g.rows.map(r => { const tries = by.get(idFor(r[0], r[2], r[3])); return { name: r[0], sub: r[1], tries, sel: tries.findIndex(t => t.day === g.day && t.round === r[8]), day: g.day }; });
  $('#today').classList.add('hidden');
  ST.startHist(items, i, () => { openToday(); requestAnimationFrame(() => { td.scrollTop = top; }); });
}
