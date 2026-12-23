'use strict';
/* Orbis stats: is it working, and where are the gaps?
   Opened from the chart button in the bottom sheet (for the place on screen) or from Progress in Today.
   Every number compares the last 30 days with the 30 before. */

const SPAN = 30;
let stScope = null, stTab = 'progress';
const el = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
const median = a => { if (!a.length) return null; const s = a.slice().sort((x, y) => x - y), m = s.length >> 1; return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2; };
const mean = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : null;
const dayTime = k => Date.parse(k + 'T12:00');
const shortDate = t => new Date(t).toLocaleDateString([], new Date(t).getFullYear() === new Date().getFullYear() ? { month: 'short', day: 'numeric' } : { month: 'short', day: 'numeric', year: 'numeric' });

// ---- numbers
// Latest result for every place met so far, from Orbis or MapTap, whichever is newer.
function placeResults() {
  const out = [];
  contOfId('', 0, 0);                              // makes sure the id lookup exists
  for (const id of new Set([...Object.keys(L.mt), ...Object.keys(L.cards)])) {
    const city = cityById.get(id); if (!city) continue;
    const c = L.cards[id], m = L.mt[id];
    const own = c && c.k != null && (!m || c.l >= (m.t || 0));
    if (!own && !m) continue;
    out.push({ city, co: D.countries[city.country], pts: own ? ptsFor(c.k) : m.z != null ? m.z : m.v, km: own ? c.k : null, t: own ? c.l : m.t || 0, own, misses: c ? c.x || 0 : 0, ...(own ? { tap: c.g || null } : tapOf(m)), id, known: !!(c && c.s >= 21 && c.q >= 2) });
  }
  return out;
}
// The daily-game tap, if it belongs to the result being shown (a later practice round has no tap).
function tapOf(m) {
  if (!m.gd || !m.t || Math.abs(m.t - dayTime(m.gd)) > 1.6 * DAY || (m.z != null && Math.abs(ptsFor(m.gk) - m.z) > 4)) return { tap: null, day: null };
  return { tap: m.gs || null, km: m.gk, day: m.gd };
}
// MapTap may give a day without a time (midnight UTC); read that as the day itself
function missDate(p) { return p.day ? shortDate(dayTime(p.day)) : p.t % DAY === 0 ? new Date(p.t).toLocaleDateString([], { month: 'short', day: 'numeric', timeZone: 'UTC' }) : shortDate(p.t); }
function inScope(co, v) { return v.lvl === 0 || (v.lvl === 1 ? co.cont === v.cont.i : co === v.country); }
function mapTapStats() {
  const t = dayStart(Date.now()), days = Object.keys(L.daily).filter(k => L.daily[k]).sort();
  const span = (a, b) => days.filter(k => { const d = (t - dayStart(dayTime(k))) / DAY; return d > a - 0.5 && d < b - 0.5; }).map(k => L.daily[k]);
  const cur = span(0, SPAN), old = span(SPAN, 2 * SPAN);
  const line = [], at = days.map(dayTime);
  let from = 0, sum = 0;
  days.forEach((k, i) => {
    sum += L.daily[k][0];
    while ((at[i] - at[from]) / DAY >= SPAN - 0.5) sum -= L.daily[days[from++]][0];
    if (i - from >= 6) line.push({ t: at[i], v: sum / (i - from + 1) });
  });
  const big = a => a.reduce((n, x) => n + x[1], 0);
  return { n: cur.length, avg: line.length && t - dayStart(line[line.length - 1].t) < 2 * DAY ? line[line.length - 1].v : mean(cur.map(x => x[0])), was: old.length >= 10 ? mean(old.map(x => x[0])) : null, big: big(cur), bigWas: old.length >= 10 ? big(old) : null, line };
}
function tapStats() {
  const d0 = dayIndex(Date.now());
  const pick = (a, b) => L.ans.filter(x => d0 - x[0] >= a && d0 - x[0] < b);
  const calc = x => {
    const rev = x.filter(r => r[2] & 1), sure = x.filter(r => !(r[2] & 2));
    const share = r => r.length >= 10 ? Math.round(100 * r.filter(q => q[2] & 4).length / r.length) : null;
    return { n: x.length, km: x.length >= 10 ? median(x.map(r => r[1])) : null, kept: share(rev), sure: share(sure) };
  };
  return { cur: calc(pick(0, SPAN)), was: calc(pick(SPAN, 2 * SPAN)) };
}
// Quizzes taken more than once with the same settings: first score against latest.
function quizStats(v) {
  const g = {};
  for (const r of store.s.hist || []) {
    const w = viewFromKey(r.k), co = w.country || null;
    if (v.lvl === 1 && !(w.cont ? w.cont === v.cont : co && co.cont === v.cont.i)) continue;
    if (v.lvl >= 2 && co !== v.country) continue;
    (g[[r.k, r.s, r.m, r.o, r.tr, r.n].join('|')] = g[[r.k, r.s, r.m, r.o, r.tr, r.n].join('|')] || []).push(r);
  }
  const rep = Object.values(g).filter(a => a.length > 1);      // newest first
  return { n: rep.length, first: mean(rep.map(a => a[a.length - 1].p)), last: mean(rep.map(a => a[0].p)) };
}

// ---- drawing
function card(title, big, unit, note) {
  const c = el('div', 'scard'), h = el('div', 'shead');
  h.append(el('span', 'stitle', title)); if (note) h.append(note); c.append(h);
  if (big != null) { const b = el('div', 'sbig'); b.append(el('b', '', big)); if (unit) b.append(el('span', '', unit)); c.append(b); }
  return c;
}
// change since the previous 30 days; better = +1 when higher is better, -1 when lower is
function change(cur, was, better, fmt) {
  if (cur == null || was == null) return null;
  const d = cur - was, same = Math.abs(d) < 0.5;
  const e = el('span', 'schg' + (same ? '' : d * better > 0 ? ' up' : ' down'));
  e.textContent = same ? 'Same as before' : (d > 0 ? '▲ ' : '▼ ') + fmt(Math.abs(d));
  return e;
}
// One line. Drag along it to read any day.
function lineChart(pts, fmt, label) {
  const W = 320, H = 96, L_ = 6, R = 10, T = 10, B = 78, ns = 'http://www.w3.org/2000/svg';
  const mk = (n, a) => { const e = document.createElementNS(ns, n); for (const k in a) e.setAttribute(k, a[k]); return e; };
  const t0 = pts[0].t, t1 = pts[pts.length - 1].t; let lo = Math.min(...pts.map(p => p.v)), hi = Math.max(...pts.map(p => p.v));
  const pad = Math.max((hi - lo) * 0.12, 1); lo -= pad; hi += pad;
  const X = t => L_ + (t - t0) / Math.max(1, t1 - t0) * (W - L_ - R), Y = v => B - (v - lo) / (hi - lo) * (B - T);
  const s = mk('svg', { viewBox: `0 0 ${W} ${H}`, class: 'schart', role: 'img', 'aria-label': `${label}: ${fmt(pts[0].v)} on ${shortDate(t0)}, ${fmt(pts[pts.length - 1].v)} on ${shortDate(t1)}` });
  s.append(mk('line', { x1: 0, x2: W, y1: B + 2, y2: B + 2, class: 'sax' }));
  s.append(mk('polyline', { points: pts.map(p => X(p.t).toFixed(1) + ',' + Y(p.v).toFixed(1)).join(' '), class: 'sline' }));
  const cross = mk('line', { y1: T - 4, y2: B + 2, class: 'scross', visibility: 'hidden' }), dot = mk('circle', { r: 4.5, class: 'sdot' });
  const a = mk('text', { x: 0, y: H - 3, class: 'stxt' }), b = mk('text', { x: W, y: H - 3, class: 'stxt', 'text-anchor': 'end' });
  s.append(cross, dot, a, b);
  const rest = () => { const p = pts[pts.length - 1]; cross.setAttribute('visibility', 'hidden'); dot.setAttribute('cx', X(p.t)); dot.setAttribute('cy', Y(p.v)); a.textContent = shortDate(t0) + ': ' + fmt(pts[0].v); b.textContent = shortDate(t1) + ': ' + fmt(p.v); };
  const at = e => {
    const r = s.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W;
    const p = pts.reduce((m, q) => Math.abs(X(q.t) - x) < Math.abs(X(m.t) - x) ? q : m);
    cross.setAttribute('visibility', 'visible'); cross.setAttribute('x1', X(p.t)); cross.setAttribute('x2', X(p.t));
    dot.setAttribute('cx', X(p.t)); dot.setAttribute('cy', Y(p.v)); a.textContent = shortDate(p.t) + ': ' + fmt(p.v); b.textContent = '';
  };
  s.addEventListener('pointerdown', at); s.addEventListener('pointermove', at);
  for (const n of ['pointerleave', 'pointerup', 'pointercancel']) s.addEventListener(n, rest);
  rest();
  return s;
}
function rowOf(name, value, was) { const r = el('div', 'sline2'); r.append(el('span', '', name)); const v = el('span', 'sval'); v.append(el('b', '', value)); if (was) v.append(el('small', '', was)); r.append(v); return r; }

// ---- page
function openStats(v) {
  stScope = v.lvl === 3 ? V_country(v.country) : v; stTab = 'progress';
  $('#history').classList.remove('hidden');
  D.placesReady.then(renderStats);
}
function renderStats() {
  const v = stScope;
  $('#stTitle').textContent = v.lvl === 0 ? 'Stats' : v.title;
  $('#stBack').classList.toggle('hidden', v.lvl === 0);
  for (const b of $('#stTabs').children) b.classList.toggle('on', b.dataset.t === stTab);
  $('#stBody').classList.toggle('hidden', stTab !== 'progress'); $('#histList').classList.toggle('hidden', stTab !== 'recent');
  if (stTab === 'recent') { renderRecent(); return; }
  const box = $('#stBody'); box.innerHTML = ''; box.scrollTop = 0;
  const all = placeResults(), mine = all.filter(p => inScope(p.co, v)), known = mine.filter(p => p.known).length;

  if (v.lvl === 0) {
    // 1 places known
    snapDay();
    const days = Object.keys(L.snap).sort(), snaps = days.map(k => ({ t: dayTime(k), v: L.snap[k][0] })), now_ = snaps[snaps.length - 1].v;
    const past = snaps.filter(p => p.t <= Date.now() - (SPAN - 1) * DAY).pop() || snaps[0], gained = now_ - past.v;
    const note = snaps.length > 1 ? change(now_, past.v, 1, d => d + ' since ' + shortDate(past.t)) : null;
    const c = card('Places known', now_.toLocaleString(), '', gained || snaps.length > 1 ? note : null);
    c.append(snaps.length > 1 ? lineChart(snaps, x => Math.round(x).toLocaleString(), 'Places known') : el('p', 'snote', 'Your growth line starts today.'));
    box.append(c);
    // 2 MapTap
    const m = mapTapStats();
    if (m.n) {
      const mc = card('MapTap', Math.round(m.avg), '30-day average', change(m.avg, m.was, 1, d => Math.round(d) + ' vs month before'));
      if (m.line.length > 1) mc.append(lineChart(m.line, x => String(Math.round(x)), 'MapTap 30-day average'));
      mc.append(rowOf('Misses over 1,000 km', m.big, m.bigWas != null ? 'was ' + m.bigWas : ''));
      box.append(mc);
    } else if (!mtKey.get()) { const mc = card('MapTap'); mc.append(el('p', 'snote', 'Connect MapTap in Today, under Settings, to see your scores here.')); box.append(mc); }
    // friends: their own card, so it shows even when no MapTap total could be read
    if (mtKey.get() || GS.f.length) { const fc = card('Friends'); fc.id = 'frCard'; fc.append(friendsBlock(m.avg)); box.append(fc); }
    // 3 satellite taps
    const s = tapStats(), sc = card('Satellite taps');
    if (s.cur.n >= 10) {
      const was = (x, u) => x == null ? '' : 'was ' + x + u;
      sc.append(rowOf('Typical miss', Math.round(s.cur.km).toLocaleString() + ' km', was(s.was.km == null ? null : Math.round(s.was.km), ' km')));
      if (s.cur.kept != null) sc.append(rowOf('Remembered at review', s.cur.kept + '%', s.was.kept == null ? 'goal 85%' : was(s.was.kept, '%')));
      if (s.cur.sure != null) sc.append(rowOf('Right when Sure', s.cur.sure + '%', was(s.was.sure, '%')));
    } else sc.append(el('p', 'snote', 'Shows after 10 taps in Today. ' + s.cur.n + ' so far.'));
    box.append(sc);
  } else {
    const c = card('Places known', known, 'of ' + mine.length + ' met');
    const bar = el('div', 'sbar'), f = el('i'); f.style.width = (mine.length ? known / mine.length * 100 : 0) + '%'; bar.append(f); c.append(bar);
    box.append(c);
  }
  // your daily-game guesses in this country
  const dg = v.lvl === 2 ? guessesIn(v.country) : [];
  if (dg.length) {
    const c = card('Daily guesses', dg.length, 'in MapTap\u2019s daily game');
    if (dg.length > 2) c.append(lineChart(dg.map(t => ({ t: dayTime(t.day), v: kmOrGuess(t) })), fmtKm, 'Distance off'));
    const b = el('button', 'smore', 'See them on the globe'); b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>');
    b.addEventListener('click', () => {
      const wasToday = !$('#today').classList.contains('hidden'), top = $('#stBody').scrollTop;
      $('#today').classList.add('hidden'); closeStats();
      ST.startHist([{ name: v.title, sub: 'Daily guesses', tries: dg, sel: dg.length - 1, all: true }], 0, () => { if (wasToday) { $('#today').classList.remove('hidden'); renderToday(); } $('#history').classList.remove('hidden'); renderStats(); $('#stBody').scrollTop = top; });
    });
    c.append(b); box.append(c);
  }
  // 4 quizzes
  const q = quizStats(v);
  if (q.n) { const qc = card('Quizzes you repeated'); qc.append(rowOf(q.n === 1 ? '1 quiz' : q.n + ' quizzes', Math.round(q.last) + '%', 'first try ' + Math.round(q.first) + '%')); box.append(qc); }

  // 5 strengths: weakest first, tap to look closer
  if (v.lvl < 2) {
    const g = new Map();
    for (const p of mine) { const k = v.lvl === 0 ? D.conts[p.co.cont] : p.co; if (!k) continue; const x = g.get(k) || [0, 0]; x[0]++; if (p.pts >= 95) x[1]++; g.set(k, x); }
    const rows = [...g].filter(([, x]) => x[0] >= 3).map(([k, x]) => ({ k, n: x[0], r: x[1] / x[0] })).sort((a, b) => a.r - b.r || b.n - a.n);
    if (rows.length) {
      const c = card(v.lvl === 0 ? 'Strength by continent' : 'Strength by country');
      c.append(el('p', 'snote', 'Places where your latest try scored 95 or better'));
      for (const r of rows) {
        const b = el('button', 'srow2'), bar = el('div', 'sbar'), f = el('i'); f.style.width = r.r * 100 + '%'; bar.append(f);
        b.append(el('span', '', r.k.name), bar, el('b', '', Math.round(r.r * 100) + '%'));
        b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>');
        b.setAttribute('aria-label', r.k.name + ', ' + Math.round(r.r * 100) + '% of ' + r.n + ' places');
        b.addEventListener('click', () => { stScope = r.k.kind === 'cont' ? V_cont(r.k.i) : V_country(r.k); renderStats(); });
        c.append(b);
      }
      box.append(c);
    }
  }
  // 6 worst misses of the last 30 days: what to look up in the atlas
  const bad = mine.filter(p => p.pts < 95 && p.t > Date.now() - SPAN * DAY).sort((a, b) => a.pts - b.pts).slice(0, v.lvl === 2 ? 10 : 5);
  if (bad.length) {
    const c = card('Worst misses');
    const list = bad.map(p => ({ id: p.id, city: p.city, name: p.city.name, sub: cityLabel(p.city).c, at: [p.city.lon, p.city.lat], tap: p.tap, km: p.km, pts: p.pts, misses: p.misses, src: p.own ? 'Orbis' : 'MapTap', date: missDate(p) }));
    list.forEach((p, i) => {
      const b = el('button', 'smiss'), t = el('span'), r = el('span', 'sval');
      t.append(el('b', '', p.name), el('small', '', p.sub + (p.misses > 1 ? ' · missed ' + p.misses + ' times' : '')));
      r.append(el('b', '', p.km != null ? fmtKm(p.km) + ' off' : Math.round(p.pts) + ' points'), el('small', '', p.date + ' · ' + p.src));
      b.append(t, r);
      b.addEventListener('click', () => {
        const wasToday = !$('#today').classList.contains('hidden'), top = $('#stBody').scrollTop;
        $('#today').classList.add('hidden'); closeStats();
        ST.startReview(list, i, () => { if (wasToday) { $('#today').classList.remove('hidden'); renderToday(); } $('#history').classList.remove('hidden'); renderStats(); $('#stBody').scrollTop = top; });
      });
      c.append(b);
    });
    box.append(c);
  }
  if (v.lvl === 2) { const b = el('button', 'btn primary wide', 'Practice ' + v.title); b.addEventListener('click', () => { closeStats(); if (!$('#today').classList.contains('hidden')) closeToday(); go(v, { set: 'cities' }); }); box.append(b); }
}
function closeStats() { $('#history').classList.add('hidden'); startSpin(); }
$('#histBtn').addEventListener('click', () => openStats(S.view));
$('#histClose').addEventListener('click', closeStats);
$('#stBack').addEventListener('click', () => { stScope = parentOf(stScope); renderStats(); });
$('#tdStats').addEventListener('click', () => openStats(V_world()));
for (const b of $('#stTabs').children) b.addEventListener('click', () => { stTab = b.dataset.t; renderStats(); });
