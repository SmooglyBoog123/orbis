'use strict';
/* Orbis study screens: satellite tap practice, the Today session, MapTap connection, typing in a game, backup. */

// ============================================================ satellite tap practice
const satCanvas = $('#sat'), tapbar = $('#tapbar');
const COMPASS = ['north', 'northeast', 'east', 'southeast', 'south', 'southwest', 'west', 'northwest'];
function bearing(a, b) {
  const l = (b[0] - a[0]) * RAD, p1 = a[1] * RAD, p2 = b[1] * RAD;
  const d = Math.atan2(Math.sin(l) * Math.cos(p2), Math.cos(p1) * Math.sin(p2) - Math.sin(p1) * Math.cos(p2) * Math.cos(l)) * DEG;
  return COMPASS[Math.round(((d + 360) % 360) / 45) % 8];
}
function fmtKm(k) { return (k < 10 ? k.toFixed(1) : Math.round(k).toLocaleString()) + ' km'; }
function dueText(u) {
  if (u - Date.now() < 36e5) return 'Again soon';
  const n = Math.round((dayStart(u) - dayStart(Date.now())) / DAY);
  return n <= 0 ? 'Later today' : n === 1 ? 'Tomorrow' : n < 30 ? 'In ' + n + ' days' : n < 60 ? 'In a month' : 'In ' + Math.round(n / 30) + ' months';
}

Object.assign(ST, {
  begin(mode, queue, home) {
    closeOpts(); hideCallout(); S.sel = null; markRow(); stopMotion();
    Object.assign(ST, { on: true, barH: 0, mode, q: queue, i: -1, pin: null, shown: null, home: home || null, sum: 0, count: 0, missed: [], t0: now(), again_: {}, view: S.view, set: baseSet() });
    if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => { });
    document.body.classList.add('sat');
    S.globe = true; S.live = false; S.moving = false; S.scene = null;
    for (const s of ['#back', '#searchBtn', '#todayBtn']) $(s).classList.add('hidden');
    $('#hud').classList.remove('hidden'); tapbar.classList.remove('hidden');
    setSheet('hidden');
    S.cam = ST.homeCam();
    clearInterval(ST.timer);
    ST.timer = setInterval(() => $('#qtime').textContent = fmtTime(now() - ST.t0), 500);
    $('#qtime').textContent = '0:00';
    ST.next();
  },
  homeCam() {
    const g = globeCam(S.cam.lon, clamp(S.cam.lat, -25, 35));
    if (!ST.home) return g;
    const f = fitCam(ST.home);
    return { ...g, lon: f.lon, lat: f.lat, k: Math.max(g.k, f.k * 0.9) };
  },
  relayout() { const g = globeCam(S.cam.lon, S.cam.lat); S.cam.x = g.x; S.cam.y = g.y; request(); },
  place(x) { const c = L.cards[x.id]; return x.src || { n: c.n, c: c.c, a: c.a, o: c.o }; },
  next() {
    ST.i++; ST.pin = null; ST.shown = null;
    if (ST.i >= ST.q.length) { ST.finish(); return; }
    const x = ST.q[ST.i], p = ST.cur = ST.place(x);
    const pr = $('#prompt'); pr.className = 'prompt'; pr.textContent = p.n;
    const sm = document.createElement('small'); sm.textContent = p.c; pr.appendChild(sm);
    $('#qcount').textContent = (ST.i + 1) + '/' + ST.q.length;
    $('#qprog').style.width = (ST.i / ST.q.length * 100) + '%';
    ST.bar();
    ST.asked = now();
    const h = ST.homeCam();
    if (ST.i > 0 && (S.cam.k > h.k * 1.25 || ST.home)) animateCam(h, 420, () => scheduleCommit());
    request();
  },
  tap(x, y) {
    if (ST.mode === 'hist') { ST.tapHist(x, y); return; }
    if (ST.shown || !ST.cur) return;
    const c = S.cam;
    if (Math.hypot(x - c.x, y - c.y) > c.k * 0.995) return;
    const g = projFor(c).invert([x, y]);
    if (!g || isNaN(g[0])) return;
    ST.pin = g;
    if (navigator.vibrate) navigator.vibrate(5);
    ST.bar();
    request();
  },
  answer(guess) {
    if (ST.shown || !ST.cur || !ST.pin) return;
    const x = ST.q[ST.i], p = ST.cur, at = [p.o, p.a], ms = now() - ST.asked;
    const km = kmBetween(ST.pin, at), pts = ptsFor(km), g = gradeKm(km);
    const co = countryOf(x.id, p.a, p.o), hit = countryAt(ST.pin[0], ST.pin[1]) || (km < 40 ? co : null);
    let due = null;
    // for the stats: the first try at a place each day, noting whether it was one Orbis expected you to remember
    const was = L.cards[x.id];
    if (ST.mode === 'today' && !(was && was.l && dayKey(was.l) === dayKey(Date.now()))) {
      L.ans.push([dayIndex(Date.now()), Math.round(km), (was && was.s && was.q >= 1 ? 1 : 0) + (guess ? 2 : 0) + (g >= 3 ? 4 : 0)]);
      if (L.ans.length > 6000) L.ans.splice(0, 1000);
    }
    // In a quiz about one place you are told roughly where to look, so only misses and guesses count there.
    if (ST.mode === 'today' || g <= 2 || guess) {
      const c = newCard(x.id, p);
      FSRS.rate(c, g, Date.now(), guess); c.k = Math.round(km); c.g = ST.pin.map(v => Math.round(v * 100) / 100);
      due = c.u;
    }
    if (ST.mode === 'today' && g === 1) {
      const n = ST.again_[x.id] = (ST.again_[x.id] || 0) + 1;
      if (n < 3) ST.q.splice(Math.min(ST.q.length, ST.i + 4 + (Math.random() * 3 | 0)), 0, { id: x.id, src: p });
    }
    logAnswer(pts, ms, x.isNew); snapDay(); saveL();
    ST.sum += pts; ST.count++;
    if (g === 1 && !ST.missed.includes(p.n)) ST.missed.push(p.n);
    ST.shown = { km, pts, g, co, hit, due, at };
    if (navigator.vibrate) navigator.vibrate(g >= 3 ? 8 : [15, 40, 15]);
    flashHud(g >= 3 ? 'ok' : 'bad'); say(fmtKm(km) + ' off, ' + pts + ' points');
    ST.bar(); ST.showBoth();
  },
  // ---- looking back at misses (from the stats page): same globe and markers, nothing is scored
  startReview(list, i, back) {
    closeOpts(); hideCallout(); S.sel = null; markRow(); stopMotion();
    Object.assign(ST, { on: true, barH: 0, mode: 'review', q: list, i: i - 1, back, view: S.view, set: S.set, home: null });
    document.body.classList.add('sat');
    S.globe = true; S.live = false; S.moving = false; S.scene = null;
    for (const s of ['#back', '#searchBtn', '#todayBtn']) $(s).classList.add('hidden');
    $('#hud').classList.remove('hidden'); tapbar.classList.remove('hidden');
    setSheet('hidden');
    S.cam = globeCam(list[i].at[0], clamp(list[i].at[1], -60, 60));
    ST.nextMiss();
  },
  nextMiss() {
    if (++ST.i >= ST.q.length) { ST.quit(true); return; }
    const m = ST.q[ST.i], pr = $('#prompt');
    ST.cur = { n: m.name, c: m.sub }; ST.pin = m.tap;
    pr.className = 'prompt'; pr.textContent = m.name; pr.appendChild(Object.assign(document.createElement('small'), { textContent: m.sub }));
    $('#qcount').textContent = (ST.i + 1) + '/' + ST.q.length; $('#qtime').textContent = m.date;
    $('#qprog').style.width = ((ST.i + 1) / ST.q.length * 100) + '%';
    ST.shown = { km: m.km, pts: m.pts, co: countryOf(m.id, m.at[1], m.at[0]), hit: m.tap ? countryAt(m.tap[0], m.tap[1]) : null, due: null, at: m.at };
    ST.bar(); ST.showBoth();
  },
  // turn and zoom the globe so the guess and the real place are both in view
  showBoth() {
    const r = availRect(), g = globeCam(0, 0), at = ST.shown.at, R = Math.min(r.w, r.h) * 0.34;
    let c = at, k = 2600;
    if (ST.pin) {
      const a = d3.geoDistance(ST.pin, at);
      if (a < 2.4) { c = d3.geoInterpolate(ST.pin, at)(0.5); k = a < 1e-4 ? 2600 : R / Math.sin(a / 2); } else k = g.k;
    }
    animateCam({ lon: c[0], lat: clamp(c[1], -85, 85), k: clamp(k, g.k, 2600), x: g.x, y: g.y }, 650, () => scheduleCommit());
  },
  bar() {
    const s = ST.shown;
    $('#tbAsk').classList.toggle('hidden', !!s); $('#tbShow').classList.toggle('hidden', !s);
    for (const b of ['#tbGuess', '#tbSure']) $(b).classList.toggle('off', !ST.pin);
    $('#tbMap').classList.toggle('hidden', ST.mode !== 'review');
    $('#tbNext').textContent = ST.looking() && ST.i === ST.q.length - 1 ? 'Done' : 'Next';
    $('#tbLine').classList.add('hidden');
    if (!s) return;
    if (ST.mode === 'hist') { ST.barHist(); return; }
    if (ST.mode === 'review') {
      const m = ST.q[ST.i], pt = $('#tbPts');
      $('#tbKm').textContent = m.km == null ? 'Real spot' : fmtKm(m.km) + (m.tap ? ' ' + bearing(s.at, m.tap) + ' of it' : ' off');
      pt.textContent = Math.round(m.pts); pt.className = 'tpts ' + scoreClass(m.pts);
      $('#tbInfo').textContent = [m.tap ? (s.hit && s.co && s.hit === s.co ? 'Right country' : s.hit ? 'You tapped ' + s.hit.name : 'You tapped the sea') : 'Tap not saved', m.src, m.misses > 1 ? 'Missed ' + m.misses + ' times' : ''].filter(Boolean).join(' · ');
      return;
    }
    $('#tbKm').textContent = fmtKm(s.km) + (s.km > 30 ? ' ' + bearing(s.at, ST.pin) + ' of it' : ' away');
    const pt = $('#tbPts'); pt.textContent = s.pts; pt.className = 'tpts ' + scoreClass(s.pts);
    const parts = [];
    parts.push(s.hit && s.co && s.hit === s.co ? 'Right country' : s.hit ? 'You tapped ' + s.hit.name : 'You tapped the sea');
    if (s.due) parts.push(dueText(s.due));
    $('#tbInfo').textContent = parts.join(' · ');
  },
  draw(t) {
    const ok = SAT.draw(), c = ctx, cam = S.cam, dpr = S.dpr;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    c.clearRect(0, 0, S.W, S.H);
    const proj = projFor(cam).precision(0.8), path = d3.geoPath(proj);
    if (!ok) {
      // no satellite picture (offline or no WebGL): plain land and sea, still without borders
      c.fillStyle = '#0a1420'; c.fillRect(0, 0, S.W, S.H);
      c.beginPath(); c.arc(cam.x, cam.y, cam.k, 0, 7); c.fillStyle = '#6fa3bd'; c.fill();
      const part = buildPart(proj, { ctx: D.countries, near: [], fills: [], lines: [], dots: [] }, lvFor(cam.k), null, null, true);
      setCull(null); FCULL = null;
      c.fillStyle = '#7d9a70'; c.fill(part.ctx);
    }
    c.beginPath(); c.arc(cam.x, cam.y, cam.k + 1, 0, 7); c.strokeStyle = PC.ring; c.lineWidth = 2.5; c.stroke();
    const s = ST.shown;
    const spot = (g) => d3.geoDistance(g, [cam.lon, cam.lat]) < 1.56 ? proj(g) : null;
    if (s && s.co) {
      setCull(null);
      c.beginPath(); path.context(c)(geomOf(s.co, lvFor(cam.k)));
      c.lineJoin = 'round'; c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 3.4; c.stroke();
      c.strokeStyle = PC.out; c.lineWidth = 1.6; c.stroke();
    }
    const dot = (p, r, fill) => { c.beginPath(); c.arc(p[0], p[1], r, 0, 7); c.fillStyle = fill; c.fill(); c.lineWidth = r < 6 ? 1.4 : 2.4; c.strokeStyle = PC.edge; c.stroke(); };
    if (ST.mode === 'hist') { if (s) ST.drawHist(c, path, spot, dot); return; }
    if (s && ST.pin) {
      c.beginPath(); path.context(c)({ type: 'LineString', coordinates: [ST.pin, s.at] });
      c.setLineDash([5, 5]); c.strokeStyle = PC.edge; c.lineWidth = 1.8; c.stroke(); c.setLineDash([]);
    }
    if (ST.pin) {
      const p = spot(ST.pin);
      if (p) {
        if (!s) { c.beginPath(); c.arc(p[0], p[1], 17, 0, 7); c.strokeStyle = 'rgba(255,255,255,.75)'; c.lineWidth = 1.6; c.stroke(); }
        dot(p, 6.5, PC.guess);
      }
    }
    if (s) {
      const p = spot(s.at);
      if (p) {
        dot(p, 7.5, PC.real);
        c.font = '600 15px ' + PC.font; c.textAlign = 'center';
        c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = PC.halo; c.strokeText(ST.cur.n, p[0], p[1] - 16);
        c.fillStyle = PC.word; c.fillText(ST.cur.n, p[0], p[1] - 16);
      }
    }
  },
  finish() {
    clearInterval(ST.timer); ST.cur = null;
    $('#qprog').style.width = '100%';
    const n = ST.count, avg = n ? Math.round(ST.sum / n) : 0, ms = now() - ST.t0;
    if (ST.mode === 'set' && n) {
      const key = bestKey('sat'), old = store.s.best[key];
      if (!old || avg > old.pct) store.s.best[key] = { pct: avg, ms };
      const h = store.s.hist || (store.s.hist = []);
      h.unshift({ k: ST.view.key, t: ST.view.title, s: ST.set, sl: setLabel(ST.set), m: 'sat', o: 1, tr: 1, n: ST.set === 'cities' ? n : 0, p: avg, ms, d: Date.now() });
      if (h.length > 300) h.length = 300;
      store.save();
    }
    $('#rScore').textContent = avg;
    $('#rMeta').textContent = 'points per tap · ' + n + (n === 1 ? ' place' : ' places') + ' · ' + fmtTime(ms);
    const m = $('#rMissed'); m.innerHTML = '';
    if (ST.missed.length) { const b = document.createElement('b'); b.textContent = ST.missed.join(', '); m.appendChild(b); }
    $('#rAgain').textContent = ST.mode === 'today' ? 'Keep going' : 'Again'; showMisses([]);
    tapbar.classList.add('hidden');
    $('#result').classList.remove('hidden');
  },
  again() { const m = ST.mode; $('#result').classList.add('hidden'); ST.quit(true); if (m === 'today') ST.startToday(true); else ST.startSet(); },
  quit(quick) {
    clearInterval(ST.timer);
    stopMotion();
    ST.on = false; ST.barH = 0; ST.cur = null; ST.shown = null; ST.pin = null;
    document.body.classList.remove('sat');
    $('#rAgain').textContent = 'Again';
    for (const s of ['#hud', '#tapbar', '#result']) $(s).classList.add('hidden');
    for (const s of ['#searchBtn', '#todayBtn']) $(s).classList.remove('hidden');
    renderSheet(); setSheet('peek'); refit();
    if (ST.looking() && ST.back) { const b = ST.back; ST.back = null; b(); return; }
    if (!quick && ST.mode === 'today') openToday();
    startSpin();
  },
  startSet() {
    if (!S.items.length) return;
    const v = S.view;
    ST.begin('set', shuffle(quizItems().slice()).map(c => { const l = cityLabel(c); return { id: cityId(c), src: { n: l.n, c: l.c, a: c.lat, o: c.lon } }; }), v.lvl ? v.box : null);
  },
  async startToday(extra) {
    await D.placesReady;
    const q = mixSession(planToday(extra));
    if (!q.length) { toast('Nothing left to study'); return; }
    $('#today').classList.add('hidden');
    ST.begin('today', q, null);
  },
  renderChip() {
    const n = dueCards(Date.now()).length, b = $('#todayN');
    b.textContent = n > 99 ? '99+' : n; b.classList.toggle('hidden', !n);
  }
});
$('#tbSure').addEventListener('click', () => ST.answer(false));
$('#tbGuess').addEventListener('click', () => ST.answer(true));
$('#tbNext').addEventListener('click', () => { stopMotion(); if (ST.mode === 'review') ST.nextMiss(); else if (ST.mode === 'hist') ST.nextHist(); else ST.next(); });
$('#tbMap').addEventListener('click', () => { const c = ST.q[ST.i].city; ST.back = null; ST.quit(true); jumpTo(c); });
document.addEventListener('keydown', e => { if (!ST.on || e.repeat || !(e.key === 'Enter' || e.key === ' ')) return; if (ST.shown) { e.preventDefault(); $('#tbNext').click(); } else if (ST.pin) { e.preventDefault(); ST.answer(false); } });

// ============================================================ Today
function openToday() { $('#today').classList.remove('hidden'); D.placesReady.then(renderToday); autoSync(); SAT.warm(); }
function closeToday() { dayShown = null; $('#today').classList.add('hidden'); ST.renderChip(); startSpin(); }
$('#todayBtn').addEventListener('click', openToday);
$('#todayCard').addEventListener('click', openToday);
$('#todayClose').addEventListener('click', closeToday);
$('#tdStart').addEventListener('click', () => ST.startToday(ST.extra));
function agoText(t) { const m = Math.round((Date.now() - t) / 6e4); return m < 1 ? 'just now' : m < 60 ? m + ' min ago' : m < 1440 ? Math.round(m / 60) + ' h ago' : Math.round(m / 1440) + ' days ago'; }
function renderToday() {
  if ($('#today').classList.contains('hidden')) return;
  let p = planToday(false), n = p.reviews.length + p.fresh;
  ST.extra = p.done.n > 0 && n === 0;
  if (ST.extra) p = planToday(true);
  const total = p.reviews.length + p.fresh;
  $('#tdDone').classList.toggle('hidden', !ST.extra);
  $('#tdN').textContent = total;
  $('#tdMix').textContent = [p.reviews.length ? p.reviews.length + ' to review' : '', p.fresh ? p.fresh + ' new' : ''].filter(Boolean).join(' · ');
  $('#tdStart').textContent = ST.extra ? 'Keep going' : p.done.n ? 'Continue' : 'Start';
  $('#tdStart').classList.toggle('off', !total);
  for (const b of $('#tdMin').children) setOn(b, +b.dataset.v === L.min);
  const s = learnStats();
  $('#tdKnown').textContent = s.known; $('#tdLearning').textContent = s.learning; $('#tdMissed').textContent = s.missed;
  const wk = $('#tdWeek'), top = Math.max(1, ...s.week); wk.innerHTML = '';
  s.week.forEach((v, i) => {
    const d = document.createElement('div'), b = document.createElement('b'), i_ = document.createElement('i'), l = document.createElement('small');
    b.textContent = v || ''; i_.style.height = Math.max(3, Math.round(v / top * 44)) + 'px';
    l.textContent = i === 0 ? 'Today' : new Date(addDays(Date.now(), i)).toLocaleDateString([], { weekday: 'short' });
    d.append(b, i_, l); wk.appendChild(d);
  });
  renderMt();
}
for (const b of $('#tdMin').children) b.addEventListener('click', () => { L.min = +b.dataset.v; saveL(); renderToday(); });

// ---- settings: everything that is not about today
$('#setBtn').addEventListener('click', () => $('#settings').classList.remove('hidden'));
$('#mtAsk').addEventListener('click', () => $('#settings').classList.remove('hidden'));
$('#setClose').addEventListener('click', () => $('#settings').classList.add('hidden'));

// ---- MapTap connection
function renderMt() {
  const has = !!mtKey.get();
  $('#mtOff').classList.toggle('hidden', has); $('#mtOn').classList.toggle('hidden', !has);
  for (const s of ['#mtFriends', '#mtForget']) $(s).classList.toggle('hidden', !has);
  // Today only mentions the connection when there is something to do about it
  const ask = !has ? 'Connect MapTap' : !MT.busy && /key/.test(MT.err) ? MT.err : '';
  $('#mtAsk').classList.toggle('hidden', !ask); $('#mtAsk span').textContent = ask;
  $('#mtWho').textContent = L.nick || 'MapTap';
  $('#mtState').textContent = MT.busy ? 'Syncing…' : MT.err ? MT.err : L.sync ? 'Synced ' + agoText(L.sync) : '';
  $('#mtState').classList.toggle('bad', !MT.busy && !!MT.err);
  showPast(); renderGame();
}
async function runSync(force) {
  const p = mtSync(force); renderMt();
  const got = await p;
  renderToday(); ST.renderChip();
  if (got && got.places) toast(got.places + ' places from MapTap');
  return got;
}
function autoSync() { if (mtKey.get()) { runSync(false); fillPast(); } }
$('#mtForm').addEventListener('submit', async e => {
  e.preventDefault();
  const v = $('#mtKey').value.trim(); if (!v) return;
  if (!/^[\x21-\x7e]+$/.test(v)) { $('#mtHint').textContent = 'That doesn’t look like a key'; return; }
  mtKey.set(v); L.sync = 0; $('#mtKey').value = ''; $('#mtKey').blur(); $('#mtHint').textContent = '';
  const got = await runSync(true);
  if (got === false && /key/.test(MT.err)) { mtKey.set(''); renderMt(); $('#mtHint').textContent = MT.err; MT.err = ''; }
});
$('#mtSync').addEventListener('click', () => runSync(true));
$('#mtForget').addEventListener('click', e => {
  const b = e.currentTarget;
  if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Tap again'; setTimeout(() => { delete b.dataset.armed; b.textContent = 'Disconnect'; }, 2500); return; }
  mtKey.set(''); MT.err = ''; renderMt();
});
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !ST.on && !Q.on) autoSync(); });

// ---- typing in a game (no key needed)
let gameRows = [], gameDay = 0;
function parseShare(text) {
  const out = { scores: [], day: 0 };
  const m = text.match(/maptap\.gg\s+([A-Za-z]{3,9})\s+(\d{1,2})/i);
  if (m) { const y = new Date().getFullYear(); let d = Date.parse(m[1] + ' ' + m[2] + ', ' + y + ' 12:00'); if (d > Date.now() + DAY) d = Date.parse(m[1] + ' ' + m[2] + ', ' + (y - 1) + ' 12:00'); if (!isNaN(d)) out.day = Math.min(d, Date.now()); }
  for (const line of text.split(/\n/)) {
    if (/final|maptap/i.test(line)) continue;
    const n = (line.match(/\d{1,3}/g) || []).map(Number).filter(v => v <= 100);
    if (n.length >= 5) out.scores = n.slice(0, 5);
  }
  if (!out.scores.length) {
    const n = text.replace(/final.*|.*maptap.*/gi, '').match(/\b\d{1,3}\b/g);
    if (n && n.length === 5) out.scores = n.map(Number).filter(v => v <= 100);
  }
  return out;
}
function openGame() {
  gameRows = [0, 1, 2, 3, 4].map(() => ({ city: null, score: null })); gameDay = 0;
  $('#gmText').value = ''; $('#gmMsg').textContent = '';
  const box = $('#gmRows'); box.innerHTML = '';
  gameRows.forEach((r, i) => {
    const row = document.createElement('div'); row.className = 'grow';
    const p = document.createElement('input'); p.type = 'text'; p.placeholder = 'Place ' + (i + 1); p.autocomplete = 'off'; p.spellcheck = false; p.setAttribute('autocorrect', 'off');
    const s = document.createElement('input'); s.type = 'text'; s.inputMode = 'numeric'; s.maxLength = 3; s.placeholder = '0–100'; s.className = 'gs';
    const sug = document.createElement('div'); sug.className = 'gsug';
    p.addEventListener('input', () => {
      r.city = null; p.classList.remove('ok'); sug.innerHTML = '';
      const n = norm(p.value); if (n.length < 2) return;
      const hits = [];
      for (const c of D.cities) { if (hidden(c)) continue; const q = norm(c.name); const k = q === n ? 0 : q.startsWith(n) ? 1 : c.alts.some(a => norm(a).startsWith(n)) ? 2 : -1; if (k >= 0) hits.push([k * 100 + (c.rank || 0), c]); }
      hits.sort((a, b) => a[0] - b[0]);
      for (const [, c] of hits.slice(0, 4)) {
        const l = cityLabel(c), b = document.createElement('button'); b.type = 'button'; b.textContent = l.n + ', ' + l.c;
        b.addEventListener('click', () => { r.city = c; p.value = l.n + ', ' + l.c; p.classList.add('ok'); sug.innerHTML = ''; if (r.score == null) s.focus(); });
        sug.appendChild(b);
      }
      if (!hits.length) { const e = document.createElement('small'); e.textContent = 'Not in Orbis yet. Connect MapTap to add it'; sug.appendChild(e); }
    });
    s.addEventListener('input', () => { const v = parseInt(s.value, 10); r.score = v >= 0 && v <= 100 ? v : null; });
    r.sEl = s;
    row.append(p, s, sug); box.appendChild(row);
  });
  $('#game').classList.remove('hidden');
}
$('#gmText').addEventListener('input', e => {
  const r = parseShare(e.target.value);
  if (r.scores.length === 5) { r.scores.forEach((v, i) => { gameRows[i].score = v; gameRows[i].sEl.value = v; }); gameDay = r.day; }
});
$('#gameBtn').addEventListener('click', () => D.placesReady.then(openGame));
$('#gmClose').addEventListener('click', () => $('#game').classList.add('hidden'));
$('#gmSave').addEventListener('click', () => {
  const ok = gameRows.filter(r => r.city && r.score != null);
  if (!ok.length) { $('#gmMsg').textContent = 'Pick at least one place and give its score'; return; }
  applyGame(ok, gameDay || Date.now());
  $('#game').classList.add('hidden'); toast(ok.length + ' saved'); renderToday(); ST.renderChip();
});

// ---- backup (never includes the MapTap key)
$('#bkSave').addEventListener('click', async () => {
  const name = 'orbis-' + dayKey(Date.now()) + '.json', blob = new Blob([JSON.stringify({ app: 'orbis', v: 1, learn: L, quiz: store.s, guess: GS })], { type: 'application/json' });
  const file = new File([blob], name, { type: 'application/json' });
  if (navigator.canShare && navigator.canShare({ files: [file] })) { try { await navigator.share({ files: [file] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 4000);
});
$('#bkLoad').addEventListener('click', () => $('#bkFile').click());
$('#bkFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const j = JSON.parse(await f.text());
    if (j.app !== 'orbis' || !j.learn || typeof j.learn.cards !== 'object') throw 0;
    for (const k in L) delete L[k];
    Object.assign(L, { cards: {}, mt: {}, log: {}, min: 20, sec: 14 }, j.learn); historyL(); migrateL(); showExtras(); saveL();
    if (j.guess && j.guess.d) { GS.d = j.guess.d; GS.f = j.guess.f || []; GS.me = j.guess.me; guessIdx = null; saveG(); }
    if (j.quiz) { store.s.best = j.quiz.best || {}; store.s.hist = j.quiz.hist || []; store.save(); }
    moveSaved();
    renderToday(); renderSheet(); toast('Backup restored');
  } catch (x) { toast('That file isn’t an Orbis backup'); }
});

(async () => { while (!D.placesReady) await new Promise(r => setTimeout(r, 60)); await D.placesReady; moveSaved(); showExtras(); saveL(); ST.renderChip(); autoSync(); })();
