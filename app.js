'use strict';
/* Orbis — geography quizzes from the globe down to cities.
   Sections: utils · data · geometry · views · camera + scene · drawing · gestures · hits · explore UI · quiz · boot */

// ============================================================ utils
const $ = s => document.querySelector(s);
const RAD = Math.PI / 180, DEG = 180 / Math.PI;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const lerp = (a, b, t) => a + (b - a) * t;
const easeIO = t => t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
const easeOut = t => 1 - Math.pow(1 - t, 3);
const wrap = d => ((d + 540) % 360) - 180;
const now = () => performance.now();
const CALM = window.matchMedia('(prefers-reduced-motion: reduce)');      // the phone's Reduce Motion setting
// a choice in a row of tabs: how it looks, and what VoiceOver is told
function setOn(b, on) { b.classList.toggle('on', on); b.setAttribute('aria-pressed', !!on); }
// spoken by VoiceOver only
function say(text) { $('#say').textContent = text; }
function norm(s) {
  return (s || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/&/g, ' and ').replace(/\bsaint\b/g, 'st').replace(/\bsainte\b/g, 'ste').replace(/\bmount\b/g, 'mt')
    .replace(/^the\s+/, '').replace(/[^a-z0-9]/g, '');
}
function lev(a, b) {
  if (Math.abs(a.length - b.length) > 2) return 9;
  const d = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    let p = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, p + (a[i - 1] === b[j - 1] ? 0 : 1)); p = t; }
  }
  return d[b.length];
}
function shuffle(a) { for (let i = a.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; }
function fmtTime(ms) { const s = Math.round(ms / 1000); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); }
function inBox(lon, lat, b, m = 0) {
  if (lat < b[1] - m || lat > b[3] + m) return false;
  const cx = (b[0] + b[2]) / 2;
  return Math.abs(wrap(lon - cx)) <= (b[2] - b[0]) / 2 + m;
}
function boxCenter(b) { return [wrap((b[0] + b[2]) / 2), (b[1] + b[3]) / 2]; }

// ============================================================ storage
const store = (() => {
  let s = {};
  try { s = JSON.parse(localStorage.getItem('orbis.v1')) || {}; } catch (e) { s = {}; }
  s.best = s.best || {};
  s.opts = Object.assign({ outlines: 1, tries: 3, count: 25 }, s.opts || {});
  return { s, save() { try { localStorage.setItem('orbis.v1', JSON.stringify(s)); } catch (e) { } } };
})();

// ============================================================ data
const D = { q: 1e4, conts: [], countries: [], byCode: {}, regions: [], cities: [], arcs: [], cls: '', sides: new Map(), intl: [], fineVer: 0, bundles: {}, placesReady: null };

function decodeArc(a, lv) {
  const n = a.length >> 1, c = new Float64Array(a.length), l = new Uint8Array(n);
  let x = 0, y = 0, x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i < n; i++) {
    x += a[2 * i]; y += a[2 * i + 1];
    const X = x / D.q, Y = y / D.q;
    c[2 * i] = X; c[2 * i + 1] = Y;
    if (X < x0) x0 = X; if (X > x1) x1 = X; if (Y < y0) y0 = Y; if (Y > y1) y1 = Y;
    const ch = lv.charCodeAt(i); l[i] = ch < 58 ? ch - 48 : ch - 87;
  }
  return y0 > -89.99 ? { c, l, b: [x0, y0, x1, y1] } : closePole(c, l);
}
// Antarctica is stored cut open along the 180° line, down to the pole and back. That cut is not a coast: drop it, so the ends meet.
function closePole(c, l) {
  const n = l.length, cut = i => i < 0 || i >= n || c[2 * i + 1] < -89.99 || Math.abs(c[2 * i]) > 179.999, keep = [];
  for (let i = 0; i < n; i++) if (!(cut(i) && cut(i - 1) && cut(i + 1))) keep.push(i);
  const C = new Float64Array(keep.length * 2), L_ = new Uint8Array(keep.length), b = [1e9, 1e9, -1e9, -1e9];
  keep.forEach((i, k) => { const x = C[2 * k] = c[2 * i], y = C[2 * k + 1] = c[2 * i + 1]; L_[k] = k && k < keep.length - 1 ? l[i] : 35; b[0] = Math.min(b[0], x); b[1] = Math.min(b[1], y); b[2] = Math.max(b[2], x); b[3] = Math.max(b[3], y); });
  return { c: C, l: L_, b };
}
async function getJSON(u) { const r = await fetch(u); if (!r.ok) throw new Error(u); return r.json(); }

async function loadWorld() {
  const w = await getJSON('data/world.json');
  D.q = w.q; D.cls = w.cls;
  D.arcs = w.arcs.map((a, i) => a === 0 ? null : decodeArc(a, w.lv[i]));
  for (let i = 0; i < w.sd.length; i += 3) { D.sides.set(w.sd[i], [w.sd[i + 1], w.sd[i + 2]]); D.intl.push(w.sd[i]); }
  // coastlines (land against water), leaving out the cut lines along the 180° meridian
  D.coast = [];
  for (let i = 0; i < D.cls.length; i++) {
    const a = D.arcs[i];
    if (D.cls[i] === '0' && a && !(Math.abs(a.b[0]) > 179.99 && Math.abs(a.b[2]) > 179.99)) D.coast.push(i);
  }
  D.countries = w.c.map((c, i) => ({
    i, kind: 'country', code: c.k, name: c.n, alts: c.a, cont: c.ct, bc: c.bc, quiz: !!c.q, sub: c.s, box: c.b, lp: c.p,
    area: c.ar, nr: c.nr, rt: c.rt, insets: c.in || null, polys: c.g, regions: [], cities: []
  }));
  D.countries.forEach(c => D.byCode[c.code] = c);
  D.conts = w.cont.map((c, i) => {
    const members = D.countries.filter(k => k.cont === i);
    return { i, kind: 'cont', name: c[0], alts: [], box: c[1], lp: boxCenter(c[1]), polys: [].concat(...members.map(m => m.polys)), area: 1e4, members };
  });
  D.conts.find(c => c.name === 'Europe').lp = [15, 50];
  D.conts.find(c => c.name === 'Asia').lp = [90, 45];
  D.conts.find(c => c.name === 'North America').lp = [-100, 45];
  D.conts.find(c => c.name === 'Oceania').lp = [134, -25];
  D.conts.find(c => c.name === 'Antarctica').lp = D.byCode.ATA.lp;
  D.placesReady = getJSON('data/places.json').then(p => {
    D.regions = p.r.map((r, i) => ({ i, kind: 'region', country: r[0], name: r[1], alts: r[2], lp: [r[3], r[4]], box: r[5], skip: !!r[6], polys: null, cities: [] }));
    D.regions.forEach(r => D.countries[r.country].regions.push(r));
    D.regions.forEach(r => { const b = r.box; r.area = Math.abs((b[2] - b[0]) * (b[3] - b[1]) * Math.cos(r.lp[1] * RAD)); });
    D.cities = p.c.map((c, i) => {
      const co = D.countries[c[6]];
      const ct = { i, kind: 'city', name: c[0], lon: c[1], lat: c[2], lp: [c[1], c[2]], pop: c[3], rank: c[4], flags: c[5], country: c[6], region: c[7] >= 0 ? co.regions[c[7]] : null, alts: c[8], idName: c[9] };
      co.cities.push(ct); if (ct.region) ct.region.cities.push(ct);
      return ct;
    });
  });
}
function loadBundle(k) {
  if (k < 0) return Promise.resolve();
  if (!D.bundles[k]) {
    D.bundles[k] = Promise.all([getJSON('data/b' + k + '.json'), D.placesReady]).then(([b]) => {
      b.id.forEach((id, j) => D.arcs[id] = decodeArc(b.arcs[j], b.lv[j]));
      for (const code in b.r) { const c = D.byCode[code]; b.r[code].forEach((polys, j) => { if (c.regions[j]) c.regions[j].polys = polys; }); }
      D.fineVer++;
      if (ST.bundleReady) ST.bundleReady(k);
    }).catch(e => { delete D.bundles[k]; throw e; });
  }
  return D.bundles[k];
}

// ============================================================ geometry
const FAR = 15;           // detail level used for parts far outside the view
// The view is a cap on the sphere (centre + angular radius); an arc is "near" if its own cap touches it.
let CULL = null, CULLKEY = 'n';
function setCull(c) {
  if (c && c.r >= Math.PI * 0.95) c = null;
  CULL = c ? { sl: Math.sin(c.c[1] * RAD), cl: Math.cos(c.c[1] * RAD), lon: c.c[0] * RAD, r: c.r } : null;
  CULLKEY = c ? c.c[0].toFixed(2) + ',' + c.c[1].toFixed(2) + ',' + c.r.toFixed(3) : 'n';
}
function arcCap(a) {
  const b = a.b, c = [(b[0] + b[2]) / 2, (b[1] + b[3]) / 2];
  let r = 0;
  for (const p of [[b[0], b[1]], [b[0], b[3]], [b[2], b[1]], [b[2], b[3]]]) r = Math.max(r, d3.geoDistance(c, p));
  a.sl = Math.sin(c[1] * RAD); a.cl = Math.cos(c[1] * RAD); a.lon = c[0] * RAD; a.rad = r;
}
function arcVisible(a) {
  if (!CULL) return true;
  if (a.rad === undefined) arcCap(a);
  const cd = CULL.sl * a.sl + CULL.cl * a.cl * Math.cos(a.lon - CULL.lon);
  return Math.acos(clamp(cd, -1, 1)) - a.rad < CULL.r;
}
// An arc's points at one detail level, worked out once and kept (a few levels per arc).
function arcPts(a, L) {
  const cache = a.lc || (a.lc = new Map());
  let c = cache.get(L);
  if (!c) {
    const src = a.c, l = a.l, n = l.length;
    let m = 0;
    for (let j = 0; j < n; j++) if (l[j] >= L) m++;
    c = new Float64Array(m * 2);
    for (let j = 0, k = 0; j < n; j++) if (l[j] >= L) { c[k++] = src[2 * j]; c[k++] = src[2 * j + 1]; }
    cache.set(L, c);
    if (cache.size > 4) cache.delete(cache.keys().next().value);
  }
  return c;
}
function pushArc(out, rf, lv) {
  const a = D.arcs[rf < 0 ? ~rf : rf];
  if (!a) return;
  const c = arcPts(a, arcVisible(a) ? lv : Math.max(lv, FAR)), n = c.length >> 1;
  if (rf >= 0) { for (let j = out.length ? 1 : 0; j < n; j++) out.push([c[2 * j], c[2 * j + 1]]); }
  else { for (let j = out.length ? n - 2 : n - 1; j >= 0; j--) out.push([c[2 * j], c[2 * j + 1]]); }
}
// A cap (centre + radius) around a whole shape, so shapes nowhere near the screen are skipped.
function featCap(f) {
  if (f._cap) return f._cap;
  let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9, ref = null, any = false;
  if (f.polys) for (const p of f.polys) for (const rf of p[0]) {
    const a = D.arcs[rf < 0 ? ~rf : rf]; if (!a) continue;
    const b = a.b;
    if (ref === null) ref = (b[0] + b[2]) / 2;
    // longitudes measured from the first piece, so shapes across the 180° line stay together
    const lo = ref + wrap(b[0] - ref), hi = lo + (b[2] - b[0]);
    x0 = Math.min(x0, lo); x1 = Math.max(x1, hi); y0 = Math.min(y0, b[1]); y1 = Math.max(y1, b[3]); any = true;
  }
  if (!any || x1 - x0 > 300) return (f._cap = { all: true });
  const c = [wrap((x0 + x1) / 2), (y0 + y1) / 2];
  let r = 0;
  for (const p of [[x0, y0], [x0, y1], [x1, y0], [x1, y1], [c[0], y0], [c[0], y1]]) r = Math.max(r, d3.geoDistance(c, p));
  return (f._cap = { sl: Math.sin(c[1] * RAD), cl: Math.cos(c[1] * RAD), lon: c[0] * RAD, r });
}
let FCULL = null;   // cap used to skip whole shapes (on the globe: the visible half)
function featNear(f) {
  const C = FCULL || CULL;
  if (!C) return true;
  const k = featCap(f);
  if (k.all) return true;
  const cd = C.sl * k.sl + C.cl * k.cl * Math.cos(k.lon - C.lon);
  return Math.acos(clamp(cd, -1, 1)) - k.r < C.r;
}
function ringOf(refs, lv) {
  const out = [];
  for (const rf of refs) pushArc(out, rf, lv);
  if (out.length < 3) return null;
  const f = out[0], e = out[out.length - 1];
  if (f[0] !== e[0] || f[1] !== e[1]) out.push(f);
  return out.length >= 4 ? out : null;
}
function planarArea(r) {
  let a = 0;
  for (let i = 0, n = r.length - 1; i < n; i++) a += r[i][0] * r[i + 1][1] - r[i + 1][0] * r[i][1];
  return a / 2;
}
// small per-shape cache (the main map and each framed box use different detail areas)
function cacheGet(owner, key) { const c = owner._gc; return c ? c.get(key) : undefined; }
function cachePut(owner, key, val) {
  const c = owner._gc || (owner._gc = new Map());
  c.set(key, val);
  if (c.size > 6) c.delete(c.keys().next().value);
  return val;
}
function geomOf(f, lv) {
  const key = lv + '|' + D.fineVer + '|' + CULLKEY;
  const hit = cacheGet(f, key);
  if (hit) { f._g = hit; return hit; }
  const coords = [];
  if (f.polys) for (const p of f.polys) {
    const ext = ringOf(p[0], lv); if (!ext) continue;
    // simplifying a tiny ring can flip its direction, which would fill the whole globe
    const ea = planarArea(ext);
    if (ea === 0) continue;
    if (ea > 0) ext.reverse();
    const rs = [ext];
    for (let i = 1; i < p.length; i++) { const h = ringOf(p[i], lv); if (h && planarArea(h) > 0) rs.push(h); }
    coords.push(rs);
  }
  f._g = cachePut(f, key, { type: 'MultiPolygon', coordinates: coords }); f._bounds = null;
  return f._g;
}
function linesOf(ids, lv) {
  const key = lv + '|' + D.fineVer + '|' + CULLKEY;
  const hit = cacheGet(ids, key);
  if (hit) return hit;
  const coords = [];
  for (const id of ids) {
    const a = D.arcs[id]; if (!a || !arcVisible(a)) continue;
    const c = arcPts(a, lv), n = c.length >> 1;
    if (n < 2) continue;
    const line = new Array(n);
    for (let j = 0; j < n; j++) line[j] = [c[2 * j], c[2 * j + 1]];
    coords.push(line);
  }
  return cachePut(ids, key, { type: 'MultiLineString', coordinates: coords });
}
// Land really there, in square degrees. A region's box is no guide for scattered islands (Chuuk is a big box of sea).
function landOf(f) {
  if (f.kind !== 'region' || !f.polys) return f.area;
  if (f._land === undefined) {
    const keep = CULL, key = CULLKEY; CULL = null; let a = 0;
    for (const p of f.polys) { const r = ringOf(p[0], 8); if (r) a += Math.abs(planarArea(r)); }
    CULL = keep; CULLKEY = key; f._land = a * Math.cos(f.lp[1] * RAD);
  }
  return f._land;
}
function regionArcs(c) {
  if (c._ra && c._raV === D.fineVer) return c._ra;
  const s = new Set();
  for (const r of c.regions) if (r.polys) for (const p of r.polys) for (const ring of p) for (const rf of ring) { const id = rf < 0 ? ~rf : rf; if (D.cls[id] === '2') s.add(id); }
  c._ra = [...s]; c._raV = D.fineVer;
  return c._ra;
}
function lvFor(k) {
  const p = DEG / k / 1.25, a = (0.7 * p) * (0.7 * p);
  return clamp(Math.floor(Math.log(a / 1e-9) / Math.log(4)), 3, 30);
}

// ============================================================ views
const SETS = { continents: ['Continents', 'Continent'], countries: ['Countries', 'Country'], capitals: ['Capitals', 'Capital'], regions: ['Regions', 'Region'], cities: ['Cities', 'City'], satellite: ['Satellite', 'Satellite'] };
function V_world() { return { lvl: 0, key: 'w', title: 'World' }; }
// Antarctica is a continent with one page: the land itself
function V_cont(i) { const c = D.conts[i]; if (c.name === 'Antarctica') return V_country(D.byCode.ATA); return { lvl: 1, key: 'k' + i, cont: c, title: c.name, box: c.box }; }
function V_country(c) { return { lvl: 2, key: 'c' + c.code, country: c, title: c.name, box: c.box, insets: c.insets }; }
function V_region(r) { if (D.countries[r.country].regions.length < 2) return V_country(D.countries[r.country]); return { lvl: 3, key: 'r' + r.i, region: r, country: D.countries[r.country], title: r.name, box: r.box }; }
function viewFromKey(k) {
  if (!k || k === 'w') return V_world();
  if (k[0] === 'k') return D.conts[+k.slice(1)] ? V_cont(+k.slice(1)) : V_world();
  if (k[0] === 'c') return D.byCode[k.slice(1)] ? V_country(D.byCode[k.slice(1)]) : V_world();
  if (k[0] === 'r') return D.regions[+k.slice(1)] ? V_region(D.regions[+k.slice(1)]) : V_world();
  return V_world();
}
function parentOf(v) {
  if (v.lvl === 3) return V_country(v.country);
  if (v.lvl === 2) return v.country.cont >= 0 && v.country.code !== 'ATA' ? V_cont(v.country.cont) : V_world();
  return V_world();
}
function setsOf(v) {
  if (v.lvl === 0) return ['continents', 'countries'];
  if (v.lvl === 1) return ['countries', 'capitals', 'satellite'];
  if (v.lvl === 2) return v.country.regions.length >= 2 ? ['regions', 'cities', 'satellite'] : ['cities', 'satellite'];
  return ['cities', 'satellite'];
}
const isDotSet = s => s === 'capitals' || s === 'cities' || s === 'satellite';
// The Satellite tab shows the same places as Cities (or Capitals), and its scores are saved under that name
const satSet = v => v.lvl === 1 ? 'capitals' : 'cities';
const baseSet = (s = S.set, v = S.view) => s === 'satellite' ? satSet(v) : s;
const satView = () => S.set === 'satellite' && !!S.view && S.view.lvl > 0 && !Q.on && !ST.on;
// "States", "Provinces", "Counties"… for the country being shown
function setLabel(s, single) {
  if (s === 'regions' && S.view && S.view.country && S.view.country.rt) {
    const n = S.view.country.rt;
    return single ? n : (/[^aeiou]y$/i.test(n) ? n.slice(0, -1) + 'ies' : n + 's');
  }
  if (s === 'cities' && S.view && S.view.country && S.view.country.code === 'ATA') return single ? 'Place' : 'Places';
  return SETS[s][single ? 1 : 0];
}
function insetBoxes(v) { return v.lvl === 2 && v.insets ? v.insets : []; }
// the satellite picture is one piece: far parts are reached by moving the map instead of in framed boxes
const drawnInsets = v => S.set === 'satellite' ? [] : insetBoxes(v);
function inViewLp(v, lp, m) {
  if (inBox(lp[0], lp[1], v.box, m)) return true;
  return insetBoxes(v).some(b => inBox(lp[0], lp[1], b, 0.2));
}
// Everything that belongs to a place, far islands included, as one box: the map can be moved this far.
// Pieces more than 45 degrees away are left out (75 for places with framed boxes: Hawaii).
function reach(f) {
  if (f._reach && f._reachV === D.fineVer) return f._reach;
  const b = f.box, cx = (b[0] + b[2]) / 2, out = b.slice();
  const lim = f.insets ? 75 : 45;
  if (b[2] - b[0] < 300) for (const p of f.polys || []) for (const rf of p[0]) {
    const a = D.arcs[rf < 0 ? ~rf : rf]; if (!a) continue;
    const mid = wrap((a.b[0] + a.b[2]) / 2 - cx), half = (a.b[2] - a.b[0]) / 2;
    if (Math.abs(mid) > lim || Math.abs((a.b[1] + a.b[3]) / 2 - (b[1] + b[3]) / 2) > 45) continue;
    out[0] = Math.min(out[0], cx + mid - half); out[2] = Math.max(out[2], cx + mid + half);
    out[1] = Math.min(out[1], a.b[1]); out[3] = Math.max(out[3], a.b[3]);
  }
  f._reach = out; f._reachV = D.fineVer;
  return out;
}
const reachOf = v => reach(v.lvl === 3 ? v.region : v.country);
// Quizzes ask only what is in the opening view; far islands can be looked at but are not asked.
// Tiny places the source confused with a big namesake (Natal in the Amazon), and doubles: only there if MapTap or Today brought them up.
const hidden = c => (c.flags & 4) > 0 && (typeof L === 'undefined' || !L.mt[cityId(c)] && !L.cards[cityId(c)]);      // learn.js may still be loading
function quizItems(v = S.view, items = S.items) {
  if (v.lvl < 2) return items;
  const m = v.lvl === 3 ? Math.max(0.3, (v.box[3] - v.box[1]) * 0.15) : 0.5, near = items.filter(f => inViewLp(v, f.lp, m));
  return near.length ? near : items;
}
// A medal quiz (medals.js) brings its own options: RUN = { f country, i medal, o options }
let RUN = null;
const optsNow = () => RUN ? { ...store.s.opts, ...RUN.o } : store.s.opts;
function countFor(set, c = optsNow().count) { return set === 'cities' && c > 0 ? c : Infinity; }
function itemsOf(v, set, count) {
  set = baseSet(set, v);
  if (set === 'continents') return D.conts.slice();
  if (set === 'countries') return D.countries.filter(c => c.quiz && (v.lvl === 0 || c.cont === v.cont.i)).sort((a, b) => a.name.localeCompare(b.name));
  if (set === 'capitals') return D.cities.filter(ct => (ct.flags & 1) && D.countries[ct.country].quiz && D.countries[ct.country].cont === v.cont.i).sort((a, b) => a.name.localeCompare(b.name));
  if (set === 'regions') return v.country.regions.filter(r => !r.skip && (inViewLp(v, r.lp, 0.5) || (!v.insets && inBox(r.lp[0], r.lp[1], reachOf(v), 0.2)))).sort((a, b) => a.name.localeCompare(b.name));
  if (set === 'cities') {
    const src = v.lvl === 3 ? v.region.cities : v.country.cities;
    const m = v.lvl === 3 ? Math.max(0.3, (v.box[3] - v.box[1]) * 0.15) : 0.5;
    // biggest first; places added from MapTap are ranked by population too (see fillPop in learn.js)
    return src.filter(c => !hidden(c) && (inViewLp(v, c.lp, m) || (!v.insets && inBox(c.lp[0], c.lp[1], reachOf(v), 0.3)))).slice(0, countFor(set, count));
  }
  return [];
}
function canEnter(f) {
  if (!f) return false;
  if (f.kind === 'cont' || f.kind === 'country') return true;
  if (f.kind === 'region') return f.cities.some(c => !hidden(c));
  return false;
}
function viewOf(f) {
  if (f.kind === 'cont') return V_cont(f.i);
  if (f.kind === 'country') return V_country(f);
  if (f.kind === 'region') return V_region(f);
  return null;
}

// ============================================================ app state
const S = {
  W: 0, H: 0, dpr: 1, top: 64, bottom: 200,
  view: null, set: null, items: [], itemSet: new Set(),
  cam: { lon: 10, lat: 25, k: 200, x: 0, y: 0 }, globe: true,
  T: { s: 1, tx: 0, ty: 0 }, scene: null, live: false, anim: null, inertia: null,
  sel: null, selAt: null, callout: null, pulse: 0, busy: 0, boost: 0, moving: false
};
const COL = {
  space: '#e6edf0', sea: '#a9d3e5', seaEdge: 'rgba(60,110,130,.25)', grat: 'rgba(255,255,255,.35)',
  ctx: '#a3c1a9', near: '#7eac89', child: '#4b9862', focus: '#4b9862', sel: '#f3cf57', box: 'rgba(255,255,255,.95)', hi: '#fff',
  line: 'rgba(255,255,255,.95)', line2: 'rgba(255,255,255,.75)', coast: 'rgba(255,255,255,.9)', dot: '#ffffff', dotRing: '#1d3b28',
  q: ['#fbfaf4', '#f3cf57', '#ef9a48', '#e0574c'], qd: ['#2fbf63', '#f3cf57', '#ef9a48', '#e0574c'], wrong: '#e0574c'
};

// satellite practice (study.js); declared here because drawing and gestures check it
const ST = { on: false };

const canvas = $('#map');
const ctx = canvas.getContext('2d');
const P = d3.geoOrthographic().clipAngle(90).precision(0.6);

// Themes (themes.js) change COL and PC and add drawing steps to TH; empty means the classic look.
const TH = {}, PC = { guess: '#ef7a3c', real: '#2fbf63', pal: '#3b82f6', edge: '#fff', out: '#f3cf57', word: '#fff', halo: 'rgba(8,16,26,.8)', ring: 'rgba(150,200,255,.35)', font: '-apple-system, system-ui, "Segoe UI", sans-serif' };

const GRAT = d3.geoGraticule10();
// curve-smoothing tolerance in pixels: looser while moving (cheaper), fine when still
function projFor(cam) { return d3.geoOrthographic().clipAngle(90).precision(S.moving || S.live ? 2.5 : S.globe ? 1.2 : 0.6).rotate([-cam.lon, -cam.lat]).scale(cam.k).translate([cam.x, cam.y]); }

function resize() {
  const vv = window.visualViewport;
  // 2x is as sharp as the eye can tell on a map; 3x phones would paint 2.25x the pixels for nothing
  S.dpr = Math.min(window.devicePixelRatio || 1, 2);
  const W = window.innerWidth, H = window.innerHeight;
  const changed = W !== S.W || H !== S.H;
  S.W = W; S.H = H;
  canvas.width = Math.round(W * S.dpr); canvas.height = Math.round(H * S.dpr);
  const kb = vv ? Math.max(0, H - vv.height - vv.offsetTop) : 0;
  document.documentElement.style.setProperty('--kb', kb + 'px');
  document.body.classList.toggle('kb', kb > 80);
  S.kb = kb > 80 ? kb : 0;
  layoutSheet();
  if (changed && S.view) { if (ST.on) ST.relayout(); else refit(); }
  request();
}
function availRect() {
  const top = S.top, bottom = ST.on ? (ST.barH || 150) + safeBottom() : Q.on ? (Q.peek ? 86 + safeBottom() : Q.mode === 'type' ? S.kb + 76 + safeBottom() : 16 + safeBottom()) : S.bottom;
  return { x: 0, y: top, w: S.W, h: Math.max(120, S.H - top - bottom) };
}
function safeBottom() { return parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--sbpx')) || 0; }

// ============================================================ camera + scene
function globeCam(lon, lat) {
  const r = availRect();
  return { lon, lat, k: Math.min(r.w, r.h) * 0.45, x: r.w / 2, y: r.y + r.h / 2 };
}
function fitCam(box, pad = 0.94) {
  const c = boxCenter(box), r = availRect();
  const p = d3.geoOrthographic().clipAngle(90).rotate([-c[0], -c[1]]).scale(1).translate([0, 0]);
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    for (const pt of [[lerp(box[0], box[2], t), box[1]], [lerp(box[0], box[2], t), box[3]], [box[0], lerp(box[1], box[3], t)], [box[2], lerp(box[1], box[3], t)]]) {
      const q = p(pt); if (!q) continue;
      x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
    }
  }
  const w = Math.max(x1 - x0, 1e-6), h = Math.max(y1 - y0, 1e-6);
  const k = Math.min((r.w - 24) / w, (r.h - 16) / h) * pad;
  return { lon: c[0], lat: c[1], k, x: r.w / 2 - k * (x0 + x1) / 2, y: r.y + r.h / 2 - k * (y0 + y1) / 2, hpx: k * h };
}
const SAT_K = 13000;
function camForView(v) {
  if (v.lvl === 0) return globeCam(S.cam.lon, clamp(S.cam.lat, -40, 50));
  if (v.lvl === 2 && v.country.code === 'ATA') { const r = availRect(); return { lon: 0, lat: -85, k: Math.min(r.w - 24, r.h - 16), x: r.w / 2, y: r.y + r.h / 2 }; }
  const c = fitCam(v.box);
  // leave the room under the mainland for the far-part boxes
  // the satellite picture has about 500 m to a dot: small places are shown with their surroundings instead of blown up
  if (S.set === 'satellite' && c.k > SAT_K) { const r = availRect(), m = boxCenter(v.box); return { lon: m[0], lat: m[1], k: SAT_K, x: r.w / 2, y: r.y + r.h / 2 }; }
  if (drawnInsets(v).length) { const r = availRect(), free = r.h - c.hpx; if (free > 140) c.y -= free * 0.32; }
  return c;
}

// Which features are drawn and how, for the current view, set and quiz.
function layers(v) {
  const L = { ctx: [], near: [], fills: [], lines: [], dots: [] };
  const items = S.itemSet, outlines = !Q.on || Q.outlines;
  const dots = isDotSet(S.set);
  if (v.lvl === 0) {
    if (S.set === 'continents') {
      for (const c of D.countries) if (c.cont < 0) L.ctx.push(c);
      for (const k of D.conts) L.fills.push({ f: k, role: 'child' });
      if (!D.contLines) D.contLines = D.intl.filter(id => { const s = D.sides.get(id); return D.countries[s[0]].cont !== D.countries[s[1]].cont && D.countries[s[0]].cont >= 0 && D.countries[s[1]].cont >= 0; });
      if (outlines) L.lines.push({ ids: D.contLines, w: 1, c: COL.line });
    } else {
      // territories stay grey and are never asked, but a tap names them
      for (const c of D.countries) if (items.has(c)) L.fills.push({ f: c, role: 'child' }); else if (!Q.on) L.fills.push({ f: c, role: 'ctx' }); else L.ctx.push(c);
      L.lines.push({ ids: outlines ? D.intl : D.intl.filter(id => { const s = D.sides.get(id); return !(items.has(D.countries[s[0]]) && items.has(D.countries[s[1]])); }), w: .7, c: COL.line });
    }
  } else if (v.lvl === 1) {
    const ci = v.cont.i;
    for (const c of D.countries) {
      if (!dots && items.has(c)) L.fills.push({ f: c, role: 'child' });
      else if (dots && c.cont === ci && c.quiz) L.fills.push({ f: c, role: 'focus' });
      else if (!dots && c.cont === ci && !Q.on) L.fills.push({ f: c, role: 'ctx' });
      else L.ctx.push(c);
    }
    L.lines.push({ ids: (outlines || dots) ? D.intl : D.intl.filter(id => { const s = D.sides.get(id); return !(items.has(D.countries[s[0]]) && items.has(D.countries[s[1]])); }), w: 1, c: COL.line });
    if (dots) L.dots = S.items;
  } else {
    const c = v.country, regionsOk = c.regions.length >= 2 && c.regions.every(r => r.polys);
    for (const o of D.countries) if (o !== c) L.ctx.push(o);
    if (v.lvl === 2) {
      if (S.set === 'regions' && regionsOk) {
        for (const r of c.regions) if (items.has(r)) L.fills.push({ f: r, role: 'child' }); else L.near.push(r);
      } else L.fills.push({ f: c, role: 'focus' });
      if (regionsOk && (outlines || dots)) L.lines.push({ ids: regionArcs(c), w: dots ? .6 : .9, c: dots ? COL.line2 : COL.line });
    } else {
      if (regionsOk) { for (const r of c.regions) if (r === v.region) L.fills.push({ f: r, role: 'focus' }); else L.near.push(r); }
      else L.fills.push({ f: c, role: 'focus' });
      if (regionsOk) L.lines.push({ ids: regionArcs(c), w: .9, c: COL.line });
    }
    L.lines.push({ ids: D.intl, w: 1.2, c: COL.line });
    if (dots) L.dots = S.items;
  }
  // outline along every coast and lake shore (kept even with outlines off: it is the land's own shape)
  L.lines.unshift({ ids: D.coast, w: v.lvl === 0 ? 0.6 : 1, c: COL.coast });
  return L;
}

function cullFor(proj) {
  // the part of the sphere the screen can show (with room to pan) as a cap around the screen centre
  const W = S.W, H = S.H, m = 0.3;
  const c = proj.invert([W / 2, H / 2]);
  if (!c || isNaN(c[0])) return null;
  let r = 0;
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    for (const [x, y] of [[lerp(-m * W, W * (1 + m), t), -m * H], [lerp(-m * W, W * (1 + m), t), H * (1 + m)], [-m * W, lerp(-m * H, H * (1 + m), t)], [W * (1 + m), lerp(-m * H, H * (1 + m), t)]]) {
      const g = proj.invert([x, y]);
      if (!g || isNaN(g[0])) return null;
      r = Math.max(r, d3.geoDistance(g, c));
    }
  }
  return { c, r: Math.min(Math.PI, r * 1.05) };
}
function boxCull(b) { const c = boxCenter(b); return { c, r: d3.geoDistance(c, [b[0], b[1]]) * 1.2 + 0.03 }; }

// Fast drawing for map views: the orthographic formula applied directly, with long straight
// lon/lat edges (like the 49th parallel) bent in small steps. Shapes that reach behind the
// globe's horizon return false and are drawn by d3 instead, which clips them properly.
function fastProjector(proj) {
  const r = proj.rotate(), k = proj.scale(), t = proj.translate();
  const l0 = -r[0] * RAD, p0 = -r[1] * RAD, s0 = Math.sin(p0), c0 = Math.cos(p0);
  const step = Math.max(0.02, 6 / (k * RAD));   // degrees per ~6 px
  let x = 0, y = 0;
  const put = (lon, lat) => {
    const l = lon * RAD - l0, p = lat * RAD, cp = Math.cos(p), sp = Math.sin(p), cl = Math.cos(l);
    if (s0 * sp + c0 * cp * cl < 0.02) return false;
    x = t[0] + k * cp * Math.sin(l); y = t[1] - k * (c0 * sp - s0 * cp * cl);
    return true;
  };
  function ring(pts, ctx, line) {
    let pl = 0, pa = 0, pen = false;
    for (let i = 0; i < pts.length; i++) {
      const lon = pts[i][0], lat = pts[i][1];
      if (pen) {
        // across the 180° line the short way round
        const dl = Math.abs(lon - pl) > 180 ? wrap(lon - pl) : lon - pl, da = lat - pa, m = Math.max(Math.abs(dl), Math.abs(da));
        if (m > step) {
          const n = Math.min(200, Math.ceil(m / step));
          for (let j = 1; j < n; j++) { if (!put(pl + dl * j / n, pa + da * j / n)) { if (!line) return false; pen = false; break; } ctx.lineTo(x, y); }
        }
      }
      if (!put(lon, lat)) { if (!line) return false; pen = false; }
      else { if (pen) ctx.lineTo(x, y); else { ctx.moveTo(x, y); pen = true; } }
      pl = lon; pa = lat;
    }
    if (!line) ctx.closePath();
    return true;
  }
  return {
    // one piece at a time: only pieces that reach the horizon go to the slower clipping path
    polys(g, ctx, slow) {
      const cs = g.coordinates;
      if (cs.length === 1) { for (const rr of cs[0]) if (!ring(rr, ctx, false)) return false; return true; }
      for (const poly of cs) {
        const tp = new Path2D();
        let ok = true;
        for (const rr of poly) if (!ring(rr, tp, false)) { ok = false; break; }
        if (ok) ctx.addPath(tp); else slow(poly, ctx);
      }
      return true;
    },
    lines(g, ctx) { for (const ln of g.coordinates) ring(ln, ctx, true); }
  };
}

function buildPart(proj, L, lv, cull, rect, half) {
  setCull(cull);
  // on the globe, shapes wholly on the far side are skipped (detail stays the same everywhere)
  const hc = half ? [-proj.rotate()[0], -proj.rotate()[1]] : null;
  FCULL = hc ? { sl: Math.sin(hc[1] * RAD), cl: Math.cos(hc[1] * RAD), lon: hc[0] * RAD, r: Math.PI / 2 + 0.05 } : null;
  const path = d3.geoPath(proj);
  const fast = (cull || half) && !rect ? fastProjector(proj) : null;
  const slow = (poly, ctx) => { path.context(ctx); path({ type: 'Polygon', coordinates: poly }); };
  const shape = (g) => {
    let p = new Path2D();
    if (fast && fast.polys(g, p, slow)) return p;
    p = new Path2D(); path.context(p); path(g); return p;
  };
  const part = { proj, lv, rect, fills: [], lines: [], dots: [], ctx: null, near: null, center: [-proj.rotate()[0], -proj.rotate()[1]] };
  const multi = (list) => { const p = new Path2D(); for (const f of list) if (featNear(f)) p.addPath(shape(geomOf(f, lv))); return p; };
  part.ctx = multi(L.ctx);
  part.near = multi(L.near);
  for (const fl of L.fills) {
    if (!featNear(fl.f)) continue;
    const g = geomOf(fl.f, lv);
    part.fills.push({ f: fl.f, role: fl.role, path: shape(g), g });
  }
  for (const ln of L.lines) {
    const p = new Path2D(), g = linesOf(ln.ids, lv);
    if (fast) fast.lines(g, p); else { path.context(p); path(g); }
    part.lines.push({ path: p, w: ln.w, c: ln.c });
  }
  for (const c of L.dots) {
    if (d3.geoDistance(c.lp, part.center) > 1.5) continue;
    const xy = proj(c.lp);
    part.dots.push({ f: c, x: xy[0], y: xy[1] });
  }
  return part;
}

function buildScene(cam, lvOverride) {
  const v = S.view, proj = projFor(cam);
  const lv = lvOverride != null ? lvOverride : lvFor(cam.k);
  const L = layers(v);
  const center = [cam.lon, cam.lat];
  const sc = { cam: { ...cam }, proj, globe: v.lvl === 0, parts: [] };
  if (sc.globe) {
    sc.parts.push(buildPart(proj, L, lv, null, null, true));
  } else {
    const ins = drawnInsets(v);
    if (ins.length) {
      // far parts (Alaska, Hawaii, Canaries…) get their own small framed maps
      const inItem = f => ins.findIndex(b => inBox(f.lp[0], f.lp[1], b, 0.2));
      const mainL = { ...L, fills: [], dots: [], near: L.near.slice() };
      const insL = ins.map(() => ({ ctx: L.ctx, near: [], fills: [], lines: L.lines, dots: [] }));
      for (const fl of L.fills) {
        if (fl.f.kind === 'country') { mainL.fills.push(fl); insL.forEach(x => x.fills.push(fl)); continue; }   // whole country: draw it in every box
        const k = fl.f.kind === 'region' ? inItem(fl.f) : -1;
        if (k >= 0) { insL[k].fills.push(fl); mainL.near.push(fl.f); } else mainL.fills.push(fl);
      }
      for (const n of L.near) { const k = inItem(n); if (k >= 0) insL[k].near.push(n); }
      for (const d of L.dots) { const k = inItem(d); if (k >= 0) insL[k].dots.push(d); else mainL.dots.push(d); }
      sc.parts.push(buildPart(proj, mainL, lv, cullCached(proj, cam.k)));
      const bb = projBounds(proj, v.box), ar = availRect();
      // on a tall screen there is room under the mainland: put the boxes there, bigger
      const spare = (ar.y + ar.h) - bb[3] - 14;
      const below = spare > 70;
      const bw = bb[2] - bb[0], bh = bb[3] - bb[1];
      let x = bb[0] + 4;
      const rects = [];
      ins.forEach((b, k) => {
        const c = boxCenter(b);
        const p1 = d3.geoOrthographic().clipAngle(90).rotate([-c[0], -c[1]]).scale(1).translate([0, 0]);
        const ib = projBounds(p1, b);
        const share = ins.length === 1 ? 0.4 : (k === 0 ? 0.52 : 0.4 / (ins.length - 1));
        const maxW = bw * (below ? share : share * 0.6), maxH = below ? Math.min(spare - 6, bh * 0.75) : bh * 0.3;
        const ks = Math.min(maxW / (ib[2] - ib[0]), maxH / (ib[3] - ib[1]));
        const w = (ib[2] - ib[0]) * ks + 8, h = (ib[3] - ib[1]) * ks + 8;
        const rect = below ? [x, bb[3] + 10, x + w, bb[3] + 10 + h] : [x, bb[3] - h, x + w, bb[3]];
        rects.push(rect);
        const pi = d3.geoOrthographic().clipAngle(90).precision(0.6).rotate([-c[0], -c[1]]).scale(ks)
          .translate([rect[0] + 4 - ks * ib[0], rect[1] + 4 - ks * ib[1]]).clipExtent([[rect[0], rect[1]], [rect[2], rect[3]]]);
        sc.parts.push(buildPart(pi, insL[k], lvFor(ks), boxCull(b), rect));
        x += w + 8;
      });
      sc.bounds = projBounds(proj, v.box);
      for (const r of rects) { sc.bounds[0] = Math.min(sc.bounds[0], r[0]); sc.bounds[1] = Math.min(sc.bounds[1], r[1]); sc.bounds[2] = Math.max(sc.bounds[2], r[2]); sc.bounds[3] = Math.max(sc.bounds[3], r[3]); }
    } else { sc.parts.push(buildPart(proj, L, lv, cullCached(proj, cam.k))); sc.bounds = projBounds(proj, v.box); }
  }
  setCull(null); FCULL = null;
  return sc;
}
// Reuse the drawn area while the view moves a little, so shapes stay cached between frames.
let cullCache = null;
function cullCached(proj, k) {
  const c = proj.invert([S.W / 2, S.H / 2]);
  const cc = cullCache;
  if (cc && c && !isNaN(c[0]) && cc.k / k < 1.25 && k / cc.k < 1.25 && d3.geoDistance(c, cc.cap.c) < cc.cap.r * 0.12) return cc.cap;
  const cap = cullFor(proj);
  cullCache = cap ? { cap, k } : null;
  return cap;
}
function projBounds(proj, box) {
  let x0 = 1e9, y0 = 1e9, x1 = -1e9, y1 = -1e9;
  for (let i = 0; i <= 12; i++) {
    const t = i / 12;
    for (const pt of [[lerp(box[0], box[2], t), box[1]], [lerp(box[0], box[2], t), box[3]], [box[0], lerp(box[1], box[3], t)], [box[2], lerp(box[1], box[3], t)]]) {
      const q = proj(pt); x0 = Math.min(x0, q[0]); x1 = Math.max(x1, q[0]); y0 = Math.min(y0, q[1]); y1 = Math.max(y1, q[1]);
    }
  }
  return [x0, y0, x1, y1];
}

// Once motion stops, draw once more at full detail.
let commitTimer = 0;
function scheduleCommit(ms = 120) { clearTimeout(commitTimer); commitTimer = setTimeout(() => { if (!ptrs.size && !S.inertia && !S.anim) finish(); }, ms); }
function finish() { S.moving = false; S.live = false; S.boost = 0; rebuild(); }

function rebuild() {
  if (!S.view) return;
  S.T = { s: 1, tx: 0, ty: 0 };
  if (S.globe) { S.scene = null; request(); return; }
  S.scene = buildScene(S.cam);
  request();
}

// ============================================================ drawing
let rafId = 0;
function request() { if (!rafId) rafId = requestAnimationFrame(frame); }
function frame(t) {
  rafId = 0;
  let more = false;
  if (S.anim) { more = stepAnim(t) || more; }
  if (S.inertia) { more = stepInertia(t) || more; }
  if (ST.on) { ST.draw(t); if (more) request(); return; }
  const t0 = now(), rebuilt = !!(S.view && (S.globe || S.live || S.moving));
  if (rebuilt) S.scene = buildScene(S.cam, clamp(lvFor(S.cam.k) + (S.spinning ? 1 : S.boost), 3, 30));
  draw(t);
  if (rebuilt && (S.moving || S.live || S.anim)) {
    // while moving, draw coarser if this device can't keep up (it remembers what worked),
    // stepping detail back up only after a run of quick frames so it doesn't flicker between levels
    const dt = now() - t0;
    if (dt > 18) { S.boost = Math.min(4, S.boost + 1); S.fast = 0; }
    else if (dt < 7) { if (++S.fast > 24 && S.boost > 0) { S.boost--; S.fast = 0; } }
    else S.fast = 0;
    S.learned = S.boost;
  }
  if (Q.on && (Q.mode === 'type' || Q.blink || Q.peek)) more = true;
  if (S.flashUntil && t < S.flashUntil) more = true;
  if (more) request();
}

function fillColor(f, role, t) {
  if (Q.on) {
    const st = Q.state.get(f);
    if (Q.peek === f) return mix('#f3cf57', '#fff3c4', (0.5 + 0.5 * Math.sin(t / 220)) * 0.6);
    if (st !== undefined) {
      if (st === 3 && Q.blink && Q.blink.f === f && t < Q.blink.until) return (Math.floor((Q.blink.until - t) / 170) % 2) ? COL.q[3] : COL.child;
      return COL.q[st];
    }
    if (S.flash && S.flash.f === f && t < S.flashUntil) return COL.wrong;
    if (Q.mode === 'type' && Q.cur === f) { const a = 0.5 + 0.5 * Math.sin(t / 220); return mix('#f3cf57', '#fff3c4', a * 0.6); }
    return COL[role];
  }
  if (S.sel === f) return COL.sel;
  return TH.tint ? TH.tint(f, role) : COL[role];
}
function mix(a, b, t) {
  const pa = parseInt(a.slice(1), 16), pb = parseInt(b.slice(1), 16);
  const r = Math.round(lerp(pa >> 16, pb >> 16, t)), g = Math.round(lerp((pa >> 8) & 255, (pb >> 8) & 255, t)), bl = Math.round(lerp(pa & 255, pb & 255, t));
  return `rgb(${r},${g},${bl})`;
}

function draw(t) {
  const c = ctx, dpr = S.dpr, sc = S.scene;
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  c.fillStyle = COL.space;
  c.fillRect(0, 0, S.W, S.H);
  if (!sc) return;
  const sat = satView(); document.body.classList.toggle('satv', sat);
  if (!sat) satIn = 0; else if (drawSat(sc, t)) return;
  if (TH.back) TH.back(c);
  const T = S.T;
  // once zoomed in past globe size, the edge of the world reads as more sea
  const kg = Math.min(availRect().w, availRect().h) * 0.45, ke = sc.cam.k * T.s;
  const seaA = clamp((ke - kg * 1.3) / (kg * 0.6), 0, 1);
  if (seaA > 0) { c.globalAlpha = seaA; c.fillStyle = COL.sea; c.fillRect(0, 0, S.W, S.H); c.globalAlpha = 1; }
  const sphere = new Path2D(); d3.geoPath(sc.proj).context(sphere)({ type: 'Sphere' });
  c.setTransform(dpr * T.s, 0, 0, dpr * T.s, dpr * T.tx, dpr * T.ty);
  c.fillStyle = COL.sea; c.fill(sphere);
  if (TH.sea) TH.sea(c, sc);
  if (sc.globe) {
    const g = new Path2D(); d3.geoPath(sc.proj).context(g)(GRAT);
    c.strokeStyle = COL.grat; c.lineWidth = 0.6 / T.s; c.stroke(g);
  }
  if (TH.under) TH.under(c, sc, T, t);
  sc.parts.forEach((part, i) => {
    c.save();
    if (part.rect) {
      const r = part.rect;
      c.beginPath(); roundRect(c, r[0], r[1], r[2] - r[0], r[3] - r[1], 6);
      c.fillStyle = COL.sea; c.fill(); c.clip();
    }
    drawPart(part, t, T);
    c.restore();
    if (part.rect) {
      const r = part.rect;
      c.beginPath(); roundRect(c, r[0], r[1], r[2] - r[0], r[3] - r[1], 6);
      c.strokeStyle = COL.box; c.lineWidth = 1.5 / T.s; c.stroke();
    }
  });
  if (sc.globe) { c.strokeStyle = COL.seaEdge; c.lineWidth = 1; c.stroke(sphere); }
  // screen-space marks: small-place rings, dots, quiz marks
  c.setTransform(dpr, 0, 0, dpr, 0, 0);
  if (TH.over) TH.over(c, sc, T);
  for (const part of sc.parts) drawMarks(part, t, T);
  if (S.missMark && t < S.missMark.until) {
    const a = (S.missMark.until - t) / 700;
    c.beginPath(); c.arc(S.missMark.x, S.missMark.y, 14 + (1 - a) * 10, 0, 7);
    c.strokeStyle = `rgba(224,87,76,${a})`; c.lineWidth = 3; c.stroke();
  }
  if (TH.after) TH.after(c);
}
// The Satellite tab: the photo (its own canvas, under this one) with everything around the place dimmed, and names on it.
// Until the first pictures are in, or without a connection, the drawn map stays.
let satIn = 0;
function drawSat(sc, t) {
  if (!SAT.draw()) { satIn = 0; return false; }
  // Antarctica: nothing around it to dim, and its outline leaves out the ice shelves, which would turn grey
  const c = ctx, T = S.T, part = sc.parts[0], ice = S.view.country && S.view.country.code === 'ATA', focus = part.fills.filter(f => f.role === 'focus');
  c.clearRect(0, 0, S.W, S.H);
  if (!satIn) satIn = t;
  const a = CALM.matches ? 1 : clamp((t - satIn) / 350, 0, 1); if (a < 1) request();
  c.setTransform(S.dpr * T.s, 0, 0, S.dpr * T.s, S.dpr * T.tx, S.dpr * T.ty);
  const dim = new Path2D(); dim.rect(-S.W * 4, -S.H * 4, S.W * 9, S.H * 9);
  for (const f of focus) dim.addPath(f.path);
  c.globalAlpha = a; c.fillStyle = 'rgba(8,14,24,.56)'; if (!ice) c.fill(dim, 'evenodd');
  c.lineJoin = 'round'; c.lineCap = 'round';
  // borders inside: country lines on a continent, states and provinces in a country
  if (S.view.lvl < 3) for (const ln of part.lines.slice(1, 2)) { c.strokeStyle = 'rgba(255,255,255,.72)'; c.lineWidth = 1 / T.s; c.stroke(ln.path); }
  if (S.view.lvl > 1 && !ice) for (const f of focus) { c.strokeStyle = 'rgba(0,0,0,.4)'; c.lineWidth = 3.4 / T.s; c.stroke(f.path); c.strokeStyle = '#fff'; c.lineWidth = 1.5 / T.s; c.stroke(f.path); }
  let picked = (focus.find(f => f.f === S.sel) || {}).path;
  if (S.sel && S.sel.kind === 'region' && S.sel.polys) { setCull(null); picked = new Path2D(); d3.geoPath(part.proj).context(picked)(geomOf(S.sel, part.lv)); }
  if (picked) { c.strokeStyle = PC.out; c.lineWidth = 2.6 / T.s; c.stroke(picked); }
  c.setTransform(S.dpr, 0, 0, S.dpr, 0, 0);
  drawMarks(part, t, T);
  satNames(part, T);
  c.globalAlpha = 1;
  if (TH.after) TH.after(c);
  return true;
}
// Names beside the dots, biggest places first; one that would cover another name or dot waits until you zoom in.
function satNames(part, T) {
  const c = ctx, used = [], top = S.top, low = S.H - S.bottom, hit = (x0, y0, x1, y1) => used.some(b => x0 < b[2] && x1 > b[0] && y0 < b[3] && y1 > b[1]);
  const spots = [];
  for (const d of part.dots) { const x = d.x * T.s + T.tx, y = d.y * T.s + T.ty; if (x > 0 && x < S.W && y > top && y < low) { spots.push([d.f, x, y]); used.push([x - 5, y - 5, x + 5, y + 5]); } }
  c.font = '600 12.5px ' + PC.font; c.textBaseline = 'middle'; c.lineJoin = 'round'; c.lineWidth = 3.4;
  for (const [f, x, y] of spots) {
    if (S.sel === f) continue;                       // its name is in the bubble at the top
    const w = c.measureText(f.name).width;
    for (const [x0, y0] of [[x + 9, y], [x - 9 - w, y], [x - w / 2, y - 15], [x - w / 2, y + 15]]) {
      if (x0 < 6 || x0 + w > S.W - 6 || hit(x0 - 1, y0 - 8, x0 + w + 1, y0 + 8)) continue;
      used.push([x0 - 1, y0 - 8, x0 + w + 1, y0 + 8]);
      c.textAlign = 'left'; c.strokeStyle = 'rgba(8,14,24,.8)'; c.strokeText(f.name, x0, y0); c.fillStyle = '#fff'; c.fillText(f.name, x0, y0);
      break;
    }
  }
  c.textBaseline = 'alphabetic';
}
function roundRect(c, x, y, w, h, r) { c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }

function drawPart(part, t, T) {
  const c = ctx;
  c.fillStyle = COL.ctx; c.fill(part.ctx);
  c.fillStyle = COL.near; c.fill(part.near);
  for (const fl of part.fills) { c.fillStyle = fillColor(fl.f, fl.role, t); c.fill(fl.path); }
  if (TH.wash && !part.rect) TH.wash(c, t);
  c.lineJoin = 'round'; c.lineCap = 'round';
  for (const ln of part.lines) { c.strokeStyle = ln.c; c.lineWidth = ln.w / T.s; c.stroke(ln.path); }
  // ring around the picked place
  const hi = S.sel && !Q.on ? part.fills.find(f => f.f === S.sel) : null;
  if (hi) { c.strokeStyle = COL.hi; c.lineWidth = 2.2 / T.s; c.stroke(hi.path); }
  if (Q.on && Q.mode === 'type' && Q.cur && !isDotSet(S.set)) {
    const fl = part.fills.find(f => f.f === Q.cur);
    if (fl) { c.strokeStyle = COL.hi; c.lineWidth = 2.4 / T.s; c.stroke(fl.path); }
  }
}

// Places too small to see get a ring; cities get dots.
function drawMarks(part, t, T) {
  const c = ctx, k = part.proj.scale() * T.s * RAD;
  const toScreen = (x, y) => [x * T.s + T.tx, y * T.s + T.ty];
  const inRect = (x, y) => !part.rect || (x >= part.rect[0] && x <= part.rect[2] && y >= part.rect[1] && y <= part.rect[3]);
  part.marks = [];
  for (const fl of part.fills) {
    if (fl.role !== 'child' && !(fl.role === 'ctx' && S.sel === fl.f)) continue;
    const size = Math.sqrt(landOf(fl.f)) * k;
    if (size > 5.5) continue;
    if (d3.geoDistance(fl.f.lp, part.center) > 1.5) continue;
    const p = part.proj(fl.f.lp);
    if (!inRect(p[0], p[1])) continue;
    const [x, y] = toScreen(p[0], p[1]);
    if (x < -20 || y < -20 || x > S.W + 20 || y > S.H + 20) continue;
    part.marks.push({ f: fl.f, x, y });
    const outlines = !Q.on || Q.outlines || Q.state.has(fl.f);
    if (!outlines && Q.cur !== fl.f) continue;
    c.beginPath(); c.arc(x, y, 6.5, 0, 7);
    c.fillStyle = fillColor(fl.f, 'child', t); c.globalAlpha = 0.85; c.fill(); c.globalAlpha = 1;
    c.lineWidth = 1.6; c.strokeStyle = COL.hi; c.stroke();
  }
  const hideDots = Q.on && !Q.outlines;
  for (const d of part.dots) {
    if (!inRect(d.x, d.y)) continue;
    const [x, y] = toScreen(d.x, d.y);
    if (x < -10 || y < -10 || x > S.W + 10 || y > S.H + 10) continue;
    const f = d.f, st = Q.on ? Q.state.get(f) : undefined;
    const isCur = Q.on && ((Q.mode === 'type' && Q.cur === f) || Q.peek === f);
    if (hideDots && st === undefined && !isCur) continue;
    const picked = !Q.on && S.sel === f, cap = f.flags & 1, r = (cap ? 5.5 : 4.5) + (picked ? 2 : 0);
    if (picked) { c.beginPath(); c.arc(x, y, r + 5, 0, 7); c.fillStyle = 'rgba(243,207,87,.45)'; c.fill(); }
    if (isCur) {
      const a = 0.5 + 0.5 * Math.sin(t / 220);
      c.beginPath(); c.arc(x, y, 11 + a * 5, 0, 7); c.fillStyle = `rgba(243,207,87,${0.35 + a * 0.25})`; c.fill();
    }
    c.beginPath(); c.arc(x, y, r, 0, 7);
    let fill = COL.dot;
    if (st !== undefined) fill = (st === 3 && Q.blink && Q.blink.f === f && t < Q.blink.until && Math.floor((Q.blink.until - t) / 170) % 2) ? '#fff' : COL.qd[st];
    else if (S.flash && S.flash.f === f && t < S.flashUntil) fill = COL.wrong;
    else if (isCur) fill = '#f3cf57';
    else if (!Q.on && S.sel === f) fill = COL.sel;
    c.fillStyle = fill; c.fill();
    c.lineWidth = cap ? 2.2 : 1.6; c.strokeStyle = COL.dotRing; c.stroke();
    if (cap) { c.beginPath(); c.arc(x, y, 1.6, 0, 7); c.fillStyle = COL.dotRing; c.fill(); }
  }
}

// ============================================================ animation
function animateCam(to, ms, done, flight) {
  const from = { ...S.cam }, interp = d3.geoInterpolate([from.lon, from.lat], [to.lon, to.lat]);
  // only flights between places dip out and back in; springing back after a swipe must not zoom
  const dist = flight ? d3.geoDistance([from.lon, from.lat], [to.lon, to.lat]) : 0;
  if (CALM.matches) ms = 1;
  ms = ms || clamp(450 + dist * 380 + Math.abs(Math.log(to.k / from.k)) * 120, 500, 1100);
  S.live = true;
  S.anim = {
    t0: now(), ms, step(e) {
      const ll = interp(e);
      // zoom out a little in the middle of long flights so the path reads
      const bump = Math.sin(Math.PI * e) * Math.min(0.5, dist * 0.35);
      const k = Math.exp(lerp(Math.log(from.k), Math.log(to.k), e) - bump);
      S.cam = { lon: ll[0], lat: ll[1], k, x: lerp(from.x, to.x, e), y: lerp(from.y, to.y, e) };
    }, done(cut) { S.live = false; if (done) done(cut); }
  };
  request();
}
function stepAnim(t) {
  const a = S.anim, e = clamp((t - a.t0) / a.ms, 0, 1);
  a.step(easeIO(e));
  if (e >= 1) { S.anim = null; if (a.done) a.done(); return false; }
  return true;
}
function stopMotion() { if (S.anim && !S.anim.locked) { const a = S.anim; S.anim = null; if (a.done) a.done(true); } S.inertia = null; }

// ============================================================ navigation
async function go(v, opts = {}) {
  const prev = S.view;
  hideCallout(); S.sel = null;
  closeOpts();
  const needBundle = v.lvl >= 2 ? v.country.bc : (v.lvl === 1 ? v.cont.i : -1);
  if (v.lvl >= 1) await D.placesReady;
  if (v.lvl >= 2 && needBundle >= 0) {
    busy(1);
    try { await loadBundle(needBundle); } catch (e) { busy(-1); toast('Offline — map detail not loaded'); }
    busy(-1);
  }
  S.view = v;
  // a place opens on its first tab. Satellite stays on only while stepping in or out from it, and never at World
  const sets = setsOf(v), near = prev && prev.lvl && v.lvl && (parentOf(v).key === prev.key || parentOf(prev).key === v.key);
  S.set = sets.includes(opts.set) ? opts.set : S.set === 'satellite' && near ? 'satellite' : sets[0];
  refreshItems();
  store.s.last = v.key; store.save();
  renderSheet();
  if (v.lvl === 1) loadBundle(v.cont.i).then(() => { if (S.view === v && !S.anim) rebuild(); }).catch(() => { });
  const to = camForView(v);
  S.kFit = to.k;
  const toGlobe = v.lvl === 0;
  if (opts.instant || !prev) {
    S.globe = toGlobe; S.cam = to; S.live = false; S.T = { s: 1, tx: 0, ty: 0 };
    rebuild(); if (opts.after) opts.after();
    startSpin();
    return;
  }
  stopMotion();
  S.globe = false; S.moving = false;
  animateCam(to, null, () => {
    S.globe = toGlobe; S.cam = to; S.boost = 0;
    rebuild();
    if (opts.after) opts.after();
    startSpin();
  }, true);
}
// ---- the world turns slowly each time you come back to it, until you touch it (classic look only: the user wants the themes still)
// About 30 frames a second at slightly coarser detail, and paused under a full-screen page, to be easy on the battery.
let spinRun = 0;
const canSpin = () => S.view && S.view.lvl === 0 && !S.sel && !Q.on && !ST.on && !TH.still && !CALM.matches;
function startSpin() {
  if (S.spinning || !canSpin()) return;
  S.spinning = true;
  const run = ++spinRun; let last = 0;
  const step = t => {
    if (!S.spinning || run !== spinRun) return;
    if (!canSpin()) { stopSpin(); return; }
    requestAnimationFrame(step);
    if (S.anim || S.inertia || S.moving || sheetState === 'full' || document.querySelector('.overlay:not(.hidden)')) { last = 0; return; }
    if (!last) { last = t; return; }
    if (t - last < 30) return;
    S.cam.lon = wrap(S.cam.lon + Math.min(t - last, 100) * 0.004); last = t; request();
  };
  requestAnimationFrame(step);
}
function stopSpin() { if (S.spinning) { S.spinning = false; request(); } }
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') startSpin(); });
function goUp() { if (Q.on || !S.view || S.view.lvl === 0) return; go(parentOf(S.view)); }
function refit() { if (!S.view || Q.on || ST.on) return; stopMotion(); S.cam = camForView(S.view); S.kFit = S.cam.k; S.globe = S.view.lvl === 0; S.live = false; rebuild(); }
function refreshItems() { S.items = itemsOf(S.view, S.set); S.itemSet = new Set(S.items); }
function busy(d) { S.busy += d; $('#loadbar').classList.toggle('on', S.busy > 0); }
let toastT = 0;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.remove('hidden'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.add('hidden'), 2200); }

// ============================================================ gestures
const ptrs = new Map();
let G = null;          // current gesture
function pt(e) { return { x: e.clientX, y: e.clientY }; }
// the empty space around a whole globe (map or satellite)
const offGlobe = p => S.globe && Math.hypot(p.x - S.cam.x, p.y - S.cam.y) > S.cam.k + 4;
canvas.addEventListener('pointerdown', e => {
  // a first finger means no other finger is down: drop any touch whose "up" never arrived,
  // or the new swipe would be read as a pinch against that stale point (zooming in and out)
  if (e.isPrimary) { ptrs.clear(); if (G && !G.quiet) G = null; }
  try { canvas.setPointerCapture(e.pointerId); } catch (x) { }
  ptrs.set(e.pointerId, pt(e));
  clearTimeout(commitTimer);
  if (S.anim && S.anim.locked) return;
  // a touch beside the globe lets it go on turning; only a drag or a second finger takes hold of it
  const free = ptrs.size === 1 && !S.anim && offGlobe(pt(e));
  if (!free && (S.anim || S.inertia)) { const wasInertia = !!S.inertia; stopMotion(); if (wasInertia) G = { quiet: true }; }
  if (!free) stopSpin();          // after stopMotion: cutting a flight short lands it, which would start the spin
  if (sheetState !== 'peek' && !Q.on && !ST.on) setSheet('peek');
  closeOpts();
  if (ptrs.size === 1) {
    const p = pt(e);
    G = { x0: p.x, y0: p.y, t0: now(), last: p, moved: false, free, quiet: free ? !!S.inertia : G && G.quiet, samples: [{ t: now(), x: p.x, y: p.y }] };
  } else if (ptrs.size === 2) {
    const [a, b] = [...ptrs.values()];
    G = G || {};
    G.moved = true; G.pinch = { d: Math.hypot(a.x - b.x, a.y - b.y), cx: (a.x + b.x) / 2, cy: (a.y + b.y) / 2 };
  }
});
canvas.addEventListener('pointermove', e => {
  if (!ptrs.has(e.pointerId) || !G) return;
  ptrs.set(e.pointerId, pt(e));
  if (S.anim && S.anim.locked) return;
  if (ptrs.size >= 2 && G.pinch) {
    const [a, b] = [...ptrs.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y), cx = (a.x + b.x) / 2, cy = (a.y + b.y) / 2;
    // fingers almost touching give wild ratios; one event never zooms more than 1.5x
    if (d > 24 && G.pinch.d > 24) zoomBy(clamp(d / G.pinch.d, 0.67, 1.5), cx, cy);
    panBy(cx - G.pinch.cx, cy - G.pinch.cy);
    G.pinch = { d, cx, cy };
    G.samples = [];
    return;
  }
  if (ptrs.size !== 1 || G.pinch) return;
  const p = pt(e);
  if (!G.moved && Math.hypot(p.x - G.x0, p.y - G.y0) > 7) { G.moved = true; G.last = p; if (G.free) { stopSpin(); stopMotion(); } }
  if (G.moved) {
    panBy(p.x - G.last.x, p.y - G.last.y);
    G.last = p;
    G.samples.push({ t: now(), x: p.x, y: p.y });
    while (G.samples.length > 2 && now() - G.samples[0].t > 100) G.samples.shift();
  }
});
function endPtr(e) {
  if (!ptrs.has(e.pointerId)) return;
  ptrs.delete(e.pointerId);
  if (!G) return;
  if (ptrs.size === 1) {
    // pinch → one finger: carry on panning from the remaining finger
    const p = [...ptrs.values()][0];
    G.pinch = null; G.last = p; G.samples = [{ t: now(), x: p.x, y: p.y }];
    return;
  }
  if (ptrs.size > 0) return;
  const g = G; G = null;
  if (g.free && !g.moved && S.inertia) return;      // still turning: it settles by itself
  if (!g.moved && !g.quiet && now() - g.t0 < 600 && e.type !== 'pointercancel') { onTap(g.x0, g.y0); settle(); return; }
  const s = g.samples || [];
  if (s.length >= 2) {
    const a = s[0], b = s[s.length - 1], dt = Math.max(16, b.t - a.t);
    const sp = Math.hypot(b.x - a.x, b.y - a.y) / dt, cap = Math.min(1, 2.5 / Math.max(sp, 1e-6));
    const vx = (b.x - a.x) / dt * cap, vy = (b.y - a.y) / dt * cap;
    if (Math.hypot(vx, vy) > 0.15 && now() - b.t < 80) { S.inertia = { vx, vy, t: now() }; request(); return; }
  }
  settle();
}
canvas.addEventListener('pointerup', endPtr);
canvas.addEventListener('pointercancel', endPtr);
canvas.addEventListener('lostpointercapture', e => { if (ptrs.has(e.pointerId)) endPtr({ pointerId: e.pointerId, type: 'pointercancel' }); });
canvas.addEventListener('wheel', e => { e.preventDefault(); stopSpin(); zoomBy(Math.exp(-e.deltaY * 0.002), e.clientX, e.clientY); clearTimeout(wheelT); wheelT = setTimeout(settle, 160); }, { passive: false });
let wheelT = 0;

// Every level is the same globe: dragging turns it, pinching changes its size.
const K_MAX = DEG / 0.0005;
function kMin() { return S.globe ? Math.min(availRect().w, availRect().h) * 0.45 * 0.85 : 0.6 * (S.kFit || S.cam.k); }
function kMaxNow() { return ST.on ? 9000 : S.set === 'satellite' && !S.globe ? Math.max(SAT_K * 1.3, S.kFit || 0) : S.globe ? Math.min(availRect().w, availRect().h) * 0.45 * 6 : K_MAX; }
// how far the centre may wander from the place being shown (lon/lat box)
function camBounds() {
  const v = S.view; if (!v || v.lvl === 0 || ST.on) return null;
  const b = v.box, w = b[2] - b[0], h = b[3] - b[1];
  const mx = w * 0.3 + 1, my = h * 0.3 + 1, extra = drawnInsets(v).length ? h * 0.8 : 0;
  const B = [b[0] - mx, b[1] - my - extra, b[2] + mx, b[3] + my];
  if (v.lvl >= 2 && !drawnInsets(v).length) {
    // far to one side there may be more of this place (the other half of Malaysia, Chatham Islands): let the map go there too
    const r = reachOf(v), ex = Math.min(4, (r[2] - r[0]) * 0.1 + 0.3), ey = Math.min(4, (r[3] - r[1]) * 0.1 + 0.3);
    B[0] = Math.min(B[0], r[0] - ex); B[1] = Math.min(B[1], r[1] - ey); B[2] = Math.max(B[2], r[2] + ex); B[3] = Math.max(B[3], r[3] + ey);
  } else if (v.cont.name === 'Oceania') B[2] = 236;      // as far as Pitcairn
  return [B[0], Math.max(-85, B[1]), B[2], Math.min(85, B[3])];
}
// start each drag at the detail level this device managed last time
function startMoving() { if (!S.moving) { S.boost = S.learned || 0; S.fast = 0; S.moving = true; } }
function panBy(dx, dy) {
  const k = S.cam.k;
  if (ST.on) {
    S.cam.lon = wrap(S.cam.lon - dx / (k * Math.max(0.3, Math.cos(S.cam.lat * RAD))) * DEG);
    S.cam.lat = clamp(S.cam.lat + dy / k * DEG, -85, 85);
    startMoving(); request(); return;
  }
  if (S.globe) {
    S.cam.lon = wrap(S.cam.lon - dx / k * DEG);
    S.cam.lat = clamp(S.cam.lat + dy / k * DEG, -70, 75);
    startMoving(); request(); return;
  }
  let dLon = -dx / (k * Math.max(0.3, Math.cos(S.cam.lat * RAD))) * DEG, dLat = dy / k * DEG;
  const B = camBounds();
  if (B) {
    // resist past the edge of the place
    const bc = (B[0] + B[2]) / 2, rel = wrap(S.cam.lon - bc);
    if ((rel + dLon > B[2] - bc && dLon > 0) || (rel + dLon < B[0] - bc && dLon < 0)) dLon *= 0.25;
    if ((S.cam.lat + dLat > B[3] && dLat > 0) || (S.cam.lat + dLat < B[1] && dLat < 0)) dLat *= 0.25;
  }
  S.cam.lon = wrap(S.cam.lon + dLon);
  S.cam.lat = clamp(S.cam.lat + dLat, -88, 88);
  startMoving();
  request();
}
function zoomBy(f, x, y) {
  const lo = kMin(), hi = kMaxNow();
  let k = S.cam.k * f;
  if (k > hi) k = hi * Math.pow(k / hi, 0.3);
  if (k < lo) k = lo * Math.pow(k / lo, 0.3);
  const f2 = k / S.cam.k;
  S.cam.k = k;
  if (S.globe && !ST.on) { startMoving(); request(); return; }
  // keep the spot under the fingers where it is
  panBy((x - S.cam.x) * (1 - f2), (y - S.cam.y) * (1 - f2));
}
function stepInertia(t) {
  const I = S.inertia, dt = Math.min(40, t - I.t); I.t = t;
  if (dt <= 0) return true;
  panBy(I.vx * dt, I.vy * dt);
  // past the edge of the place, brake hard (then settle springs back)
  const B = camBounds();
  let out = false;
  if (B) { const bc = (B[0] + B[2]) / 2, rel = wrap(S.cam.lon - bc); out = rel < B[0] - bc || rel > B[2] - bc || S.cam.lat < B[1] || S.cam.lat > B[3]; }
  const d = Math.exp(-dt / (out ? 60 : 325));
  I.vx *= d; I.vy *= d;
  if (Math.hypot(I.vx, I.vy) < 0.02) { S.inertia = null; settle(); return false; }
  return true;
}
// spring back inside the limits, then rebuild detail
function settle() {
  const c = S.cam;
  let k = clamp(c.k, kMin(), kMaxNow()), lon = c.lon, lat = c.lat;
  const B = camBounds();
  if (B) { const bc = (B[0] + B[2]) / 2; lon = wrap(bc + clamp(wrap(lon - bc), B[0] - bc, B[2] - bc)); lat = clamp(lat, B[1], B[3]); }
  if (Math.abs(k / c.k - 1) > 1e-3 || Math.abs(wrap(lon - c.lon)) > 1e-4 || Math.abs(lat - c.lat) > 1e-4) {
    const keepGlobe = S.globe;
    animateCam({ ...c, lon, lat, k }, 320, () => { S.globe = keepGlobe; scheduleCommit(); });
  } else scheduleCommit();
}

// ============================================================ hit testing
function partAt(bx, by) {
  const sc = S.scene; if (!sc) return null;
  for (let i = sc.parts.length - 1; i >= 0; i--) { const p = sc.parts[i]; if (!p.rect || (bx >= p.rect[0] && bx <= p.rect[2] && by >= p.rect[1] && by <= p.rect[3])) return p; }
  return null;
}
function boundsHas(f, g) {
  if (!f._bounds) f._bounds = d3.geoBounds(f._g || { type: 'MultiPolygon', coordinates: [] });
  const [[w, s], [e, n]] = f._bounds;
  if (g[1] < s - 0.01 || g[1] > n + 0.01) return false;
  return w <= e ? (g[0] >= w - 0.01 && g[0] <= e + 0.01) : (g[0] >= w || g[0] <= e);
}
function shapeAt(part, bx, by, role = 'child') {
  const g = part.proj.invert([bx, by]);
  if (!g || isNaN(g[0]) || d3.geoDistance(g, part.center) > Math.PI / 2) return null;
  for (const fl of part.fills) {
    if (fl.role !== role) continue;
    fl.f._g = fl.g;
    if (boundsHas(fl.f, g) && d3.geoContains(fl.g, g)) return fl.f;
  }
  return null;
}
function regionAt(part, bx, by) {
  const g = part.proj.invert([bx, by]), rs = S.view.country.regions;
  if (!g || isNaN(g[0]) || rs.length < 2) return null;
  setCull(null);
  return rs.find(r => r.polys && !r.skip && Math.abs(wrap(g[0] - (featBox(r)[0] + featBox(r)[2]) / 2)) <= (featBox(r)[2] - featBox(r)[0]) / 2 + .1 && g[1] >= featBox(r)[1] - .1 && g[1] <= featBox(r)[3] + .1 && d3.geoContains(geomOf(r, part.lv), g)) || null;
}
const featBox = r => reach(r);
// Is this point on the earth at all? Past the edge, the projection answers with the nearest point on the rim,
// so a tap in the empty space would count as whatever lies there. The far-part boxes are maps of their own.
function onEarth(sx, sy) {
  const sc = S.scene; if (!sc) return false;
  const T = S.T, bx = (sx - T.tx) / T.s, by = (sy - T.ty) / T.s, part = partAt(bx, by), o = sc.proj.translate();
  return !!part && (!!part.rect || Math.hypot(bx - o[0], by - o[1]) <= sc.proj.scale() + 4 / T.s);
}
// What is under a tap: dots, small-place rings, then shapes (with a little slack around the finger).
function hitAt(sx, sy, opts = {}) {
  if (!onEarth(sx, sy)) return null;
  const T = S.T, bx = (sx - T.tx) / T.s, by = (sy - T.ty) / T.s, part = partAt(bx, by);
  if (isDotSet(S.set)) {
    let best = null, bd = opts.radius || (S.set === 'satellite' && !Q.on ? 16 : 24);
    for (const d of part.dots) { const x = d.x * T.s + T.tx, y = d.y * T.s + T.ty, dd = Math.hypot(x - sx, y - sy); if (dd < bd) { bd = dd; best = d.f; } }
    // on the satellite picture, countries of a continent and regions of a country can be picked too
    if (best || S.set !== 'satellite' || Q.on) return best;
    return S.view.lvl === 1 ? shapeAt(part, bx, by, 'focus') : S.view.lvl === 2 ? regionAt(part, bx, by) : null;
  }
  if (part.marks) {
    let best = null, bd = 18;
    for (const m of part.marks) { const dd = Math.hypot(m.x - sx, m.y - sy); if (dd < bd) { bd = dd; best = m.f; } }
    // on a neighbour's land, and nearer to the middle of it than to the ring: the neighbour was meant
    if (best) { const n = shapeAt(part, bx, by), p = n && n !== best && screenOf(n); return p && Math.hypot(p[0] - sx, p[1] - sy) < bd ? n : best; }
  }
  let f = shapeAt(part, bx, by) || (!Q.on && shapeAt(part, bx, by, 'ctx'));      // a territory only when nothing is being asked
  if (f) return f;
  for (const r of [10, 20]) for (let a = 0; a < 8; a++) {
    const x = sx + Math.cos(a * Math.PI / 4) * r, y = sy + Math.sin(a * Math.PI / 4) * r;
    f = shapeAt(part, (x - T.tx) / T.s, (y - T.ty) / T.s);
    if (f) return f;
  }
  // near the middle of a tiny territory
  if (Q.on) return null;
  let best = null, bd = 18;
  for (const fl of part.fills) {
    if (fl.role !== 'ctx' || Math.sqrt(fl.f.area) * part.proj.scale() * T.s * RAD > 30 || d3.geoDistance(fl.f.lp, part.center) > 1.5) continue;
    const p = part.proj(fl.f.lp), dd = Math.hypot(p[0] * T.s + T.tx - sx, p[1] * T.s + T.ty - sy); if (dd < bd) { bd = dd; best = fl.f; }
  }
  return best;
}
function screenOf(f) {
  const sc = S.scene; if (!sc) return null;
  const T = S.T;
  for (const part of sc.parts) {
    const has = part.fills.some(x => x.f === f) || part.dots.some(x => x.f === f);
    if (!has) continue;
    if (d3.geoDistance(f.lp, part.center) > 1.5) return null;
    const p = part.proj(f.lp);
    return [p[0] * T.s + T.tx, p[1] * T.s + T.ty];
  }
  return null;
}

// ============================================================ explore UI
const callout = $('#callout');
function showCallout(f, at, bad) {
  S.callout = { f };
  callout.firstElementChild.textContent = f.name;
  const n = guessesAt(f).length;
  if (n) { const b = document.createElement('b'), s = document.createElement('small'); b.textContent = f.name; s.textContent = n + (n === 1 ? ' guess' : ' guesses'); callout.firstElementChild.replaceChildren(b, s); }
  callout.classList.toggle('leaf', !n && (!canEnter(f) || Q.on));
  callout.classList.toggle('bad', !!bad);
  callout.classList.remove('hidden');
  callout.style.animation = 'none'; void callout.offsetWidth; callout.style.animation = '';
}
function hideCallout() { S.callout = null; callout.classList.add('hidden'); }
// In a quiz the question owns the top of the screen, so names show as a small line under it.
let noteT = 0;
function quizNote(text) {
  const pr = $('#prompt'); clearNote();
  const s = document.createElement('small'); s.className = 'note'; s.textContent = text; pr.appendChild(s);
  noteT = setTimeout(clearNote, 1600);
}
function clearNote() { clearTimeout(noteT); const s = document.querySelector('#prompt .note'); if (s) s.remove(); }
callout.addEventListener('click', () => {
  if (Q.on || !S.callout) return;
  const f = S.callout.f, t = guessesAt(f);
  if (canEnter(f)) go(viewOf(f));
  else if (t.length) { const l = cityLabel(f); ST.startHist([{ name: l.n, sub: l.c, tries: t, sel: t.length - 1, day: t[t.length - 1].day }], 0, () => pickFromList(f)); }
});
// your MapTap daily guesses at a city (none during a quiz)
function guessesAt(f) { return f && f.kind === 'city' && !Q.on && !ST.on && guessesById().get(cityId(f)) || []; }

function onTap(x, y) {
  if (ST.on) { ST.tap(x, y); return; }
  if (Q.on) { quizTap(x, y); return; }
  const f = hitAt(x, y);
  if (!f) { S.sel = null; hideCallout(); markRow(); request(); return; }
  if (S.sel === f && canEnter(f)) { go(viewOf(f)); return; }
  S.sel = f; showCallout(f, [x, y]); markRow(f); request();
}

// Follows one finger pulling down. The first movement decides: down and allowed = a pull, anything else stays a normal scroll or tap.
function onPull(box, allowed, h) {
  let p = null;
  box.addEventListener('touchstart', e => { p = e.touches.length === 1 && allowed(e) ? { x: e.touches[0].clientX, y: e.touches[0].clientY, last: e.touches[0].clientY } : null; }, { passive: true });
  box.addEventListener('touchmove', e => {
    if (!p) return;
    const t = e.touches[0], dy = t.clientY - p.y;
    if (!p.on) {
      if (dy === 0 && t.clientX === p.x) return;
      if (dy <= Math.abs(t.clientX - p.x) || !e.cancelable) { p = null; return; }
      p.on = true; h.start(p.y);
    }
    e.preventDefault(); p.last = t.clientY; h.move(t.clientY);
  }, { passive: false });
  const done = () => { const q = p; p = null; if (q && q.on) h.end(q.last); };
  box.addEventListener('touchend', done); box.addEventListener('touchcancel', done);
}
// iPhones only show a pressed state when the page listens for touches
document.addEventListener('touchstart', () => { }, { passive: true });
// Full pages close with a pull down, from the top bar or from content that is at its top. Not "Type in a game": that would lose what was typed.
for (const ov of document.querySelectorAll('.overlay')) {
  if (ov.id === 'game') continue;
  let y0 = 0, s = [];
  const put = (y, ms) => { ov.style.transition = ms ? 'transform ' + ms + 'ms cubic-bezier(.2,.8,.2,1)' : 'none'; ov.style.transform = y ? 'translateY(' + y + 'px)' : ''; };
  onPull(ov, e => { const sc = e.target.closest('.td, .sv-list, .help-body'); return !e.target.closest('input, textarea, .schart') && !(sc && sc.scrollTop > 0); }, {
    start: y => { y0 = y; s = [{ t: now(), y }]; },
    move: y => { put(Math.max(0, y - y0)); s.push({ t: now(), y }); while (s.length > 2 && now() - s[0].t > 100) s.shift(); },
    end: y => {
      const v = (y - s[0].y) / Math.max(16, now() - s[0].t);
      if (y - y0 < 130 && !(v > 0.5 && y - y0 > 30)) { put(0, 260); return; }
      const ms = CALM.matches ? 0 : 200;
      put(innerHeight, ms);
      setTimeout(() => { ov.querySelector('.sv-bar .textbtn').click(); put(0); }, ms);
    }
  });
}

// ---- bottom sheet
const sheet = $('#sheet'), sheetHead = $('#sheetHead');
let sheetState = 'peek', sheetY = 0, det = { peek: 0, half: 0, full: 0, hidden: 0 };
function layoutSheet() {
  const H = S.H || innerHeight;
  const st = parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--stpx')) || 0;
  const fullTop = st + 64;
  const hgt = H - fullTop;
  sheet.style.height = hgt + 'px';
  const peekH = 22 + sheetHead.offsetHeight + safeBottom() + 6;
  det = { full: 0, half: Math.max(0, hgt - Math.round(H * 0.55)), peek: Math.max(0, hgt - peekH), hidden: hgt + 20 };
  S.top = st + 62;
  const wide = S.W >= 700;
  S.bottom = wide ? 16 : peekH;
  setSheet(Q.on || ST.on ? 'hidden' : sheetState, false);
}
function setSheet(state, anim = true) {
  sheetState = state;
  sheetY = det[state];
  sheet.classList.toggle('anim', anim);
  sheet.style.transform = `translateY(${sheetY}px)`;
}
(() => {
  let drag = null;
  const start = e => {
    if (e.target.closest('button')) return;
    begin(e.clientY, e.pointerId);
  };
  const begin = (y, id) => { drag = { y0: y, s0: sheetY, samples: [{ t: now(), y }], id }; sheet.classList.remove('anim'); };
  const move = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const dy = e.clientY - drag.y0;
    if (!drag.on && Math.abs(dy) < 5) return;
    if (!drag.on) { drag.on = true; try { e.target.setPointerCapture(e.pointerId); } catch (x) { } }
    let y = drag.s0 + dy;
    if (y < 0) y = y * 0.25;
    sheetY = y; sheet.style.transform = `translateY(${y}px)`;
    drag.samples.push({ t: now(), y: e.clientY });
    while (drag.samples.length > 2 && now() - drag.samples[0].t > 100) drag.samples.shift();
  };
  const end = e => {
    if (!drag || e.pointerId !== drag.id) return;
    const d = drag; drag = null;
    if (!d.on) { if (e.target.closest('.grab')) setSheet(sheetState === 'peek' ? 'half' : 'peek'); return; }
    const a = d.samples[0], b = d.samples[d.samples.length - 1];
    const v = (b.y - a.y) / Math.max(16, b.t - a.t);
    const target = sheetY + v * 250;
    let bestK = 'peek', bd = 1e9;
    for (const k of ['full', 'half', 'peek']) { const dd = Math.abs(det[k] - target); if (dd < bd) { bd = dd; bestK = k; } }
    setSheet(bestK);
  };
  for (const el of [sheet.querySelector('.grab'), sheetHead]) { el.addEventListener('pointerdown', start); }
  window.addEventListener('pointermove', move);
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
  // a pull down on the list, when it is already at its top, takes the sheet with it
  onPull($('#list'), () => sheetState !== 'peek' && $('#list').scrollTop <= 0, {
    start: y => begin(y, 'list'),
    move: y => move({ clientY: y, pointerId: 'list', target: sheet }),
    end: y => end({ clientY: y, pointerId: 'list', target: sheet })
  });
})();

function renderSheet() {
  const v = S.view;
  $('#title').textContent = v.title;
  $('#count').textContent = S.items.length || '';
  $('#back').classList.toggle('hidden', v.lvl === 0 || Q.on);
  const sets = setsOf(v), seg = $('#sets');
  seg.innerHTML = '';
  seg.classList.toggle('single', sets.length < 2);
  for (const s of sets) {
    const b = document.createElement('button');
    b.textContent = setLabel(s); setOn(b, s === S.set);
    b.addEventListener('click', () => { if (S.set !== s) pickSet(s); });
    seg.appendChild(b);
  }
  renderBest();
  renderList();
  layoutSheet();
}
function pickSet(s) {
  const frame = S.set === 'satellite' || s === 'satellite';
  S.set = s; S.sel = null; satIn = 0; hideCallout(); refreshItems(); renderSheet();
  if (frame) refit(); else rebuild();      // the two pictures are framed differently
}
function bestKey(mode) {
  const o = mode === 'sat' ? { outlines: 1, tries: 1, count: store.s.opts.count } : optsNow();
  return [S.view.key, baseSet(), mode, o.outlines, o.tries, baseSet() === 'cities' ? o.count : ''].join('|');
}
function renderBest() {
  for (const b of document.querySelectorAll('.mode')) b.classList.toggle('hidden', (b.dataset.mode === 'sat') !== (S.set === 'satellite'));
  $('#todayCard').classList.toggle('hidden', S.view.lvl !== 0);
  if (ST.renderChip) ST.renderChip();
  for (const m of ['click', 'type', 'sat']) {
    const b = store.s.best[bestKey(m)];
    document.querySelector(`[data-best="${m}"]`).textContent = b ? fmtScore(m, b.pct) : '';
  }
}
// ---- scores
const ICON_CLICK = '<svg viewBox="0 0 24 24"><path d="M9 4v9l-2.2-2a1.6 1.6 0 0 0-2.3 2.2L9 18c1 1.3 2.2 2 3.8 2H15a4 4 0 0 0 4-4v-4.5a1.5 1.5 0 0 0-3 0V11V9.5a1.5 1.5 0 0 0-3 0V11V8.5a1.5 1.5 0 0 0-3 0V4a1.5 1.5 0 0 0-3 0z"/></svg>';
const ICON_TYPE = '<svg viewBox="0 0 24 24"><rect x="3" y="6" width="18" height="12" rx="2.5"/><path d="M7 10h.01M10.5 10h.01M14 10h.01M17.5 10h.01M8 14h8"/></svg>';
const ICON_SAT = '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8.5"/><path d="M3.5 12h17M12 3.5c5 5 5 12 0 17M12 3.5c-5 5-5 12 0 17"/></svg>';
const MODE_ICON = { click: ICON_CLICK, type: ICON_TYPE, sat: ICON_SAT }, MODE_NAME = { click: 'Click', type: 'Type', sat: 'Satellite' };
// Click and Type score a percentage; Satellite scores MapTap points
const fmtScore = (m, p) => m === 'sat' ? p : p + '%';
function scoreClass(p) { return p == null ? '' : p >= 90 ? 's-hi' : p >= 60 ? 's-mid' : 's-lo'; }
// best result for a place/set/mode with any options
function bestAny(viewKey, set, mode) {
  let best = null;
  const pre = viewKey + '|' + set + '|' + mode + '|';
  for (const k in store.s.best) if (k.startsWith(pre)) { const b = store.s.best[k]; if (!best || b.pct > best.pct || (b.pct === best.pct && b.ms < best.ms)) best = b; }
  return best;
}
// how a place is going overall: its best score and how many quizzes have been taken there
function placeSummary(viewKey) {
  let best = null, n = 0;
  const pre = viewKey + '|';
  for (const k in store.s.best) if (k.startsWith(pre)) { n++; const p = store.s.best[k].pct; if (best == null || p > best) best = p; }
  return best == null ? null : { best, n };
}
function childKey(f) { return f.kind === 'cont' ? (f.name === 'Antarctica' ? 'cATA' : 'k' + f.i) : f.kind === 'country' ? 'c' + f.code : f.kind === 'region' ? 'r' + f.i : null; }

function renderList() {
  const list = $('#list');
  list.innerHTML = '';
  const frag = document.createDocumentFragment();
  const v = S.view;
  // quizzes for this place, with best scores; tap one to start it
  const sec1 = document.createElement('div'); sec1.className = 'sec'; sec1.textContent = 'Quizzes'; frag.appendChild(sec1);
  const box = document.createElement('div'); box.className = 'scores';
  for (const s of setsOf(v)) {
    const kept = baseSet(s, v);
    const row = document.createElement('div'); row.className = 'srow';
    const name = document.createElement('span'); name.textContent = setLabel(s); row.appendChild(name);
    for (const m of s === 'satellite' ? ['sat'] : ['click', 'type']) {
      const b = bestAny(v.key, kept, m);
      const pill = document.createElement('button');
      pill.className = 'pill ' + scoreClass(b && b.pct);
      pill.innerHTML = MODE_ICON[m] + '<b></b>';
      pill.querySelector('b').textContent = b ? fmtScore(m, b.pct) : '–';
      pill.setAttribute('aria-label', MODE_NAME[m] + ' quiz, ' + setLabel(s));
      pill.addEventListener('click', () => {
        if (S.set !== s) pickSet(s);
        startQuiz(m);
      });
      row.appendChild(pill);
    }
    box.appendChild(row);
  }
  frag.appendChild(box);
  const sec2 = document.createElement('div'); sec2.className = 'sec';
  sec2.textContent = setLabel(baseSet()) + ' ';
  const cnt = document.createElement('b'); cnt.textContent = S.items.length; sec2.appendChild(cnt);
  frag.appendChild(sec2);
  for (const f of S.items) {
    const row = document.createElement('button');
    row.className = 'row'; row._f = f;
    const sp = document.createElement('span'); sp.textContent = f.name; row.appendChild(sp);
    if (f.kind === 'city' && S.view.lvl === 2 && f.region && S.view.country.regions.length > 1) { const em = document.createElement('em'); em.textContent = f.region.name; row.appendChild(em); }
    const ck = childKey(f), sum = ck && placeSummary(ck);
    if (sum) {
      const chip = document.createElement('em'); chip.className = 'chip ' + scoreClass(sum.best);
      chip.textContent = sum.best + '%';
      if (sum.n > 1) { const sm = document.createElement('small'); sm.textContent = '×' + sum.n; chip.appendChild(sm); }
      row.appendChild(chip);
    }
    if (canEnter(f)) {
      const go_ = document.createElement('i'); go_.className = 'go';
      go_.innerHTML = '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';
      go_.addEventListener('click', e => { e.stopPropagation(); go(viewOf(f)); });
      row.appendChild(go_);
    }
    row.addEventListener('click', () => pickFromList(f));
    frag.appendChild(row);
  }
  list.appendChild(frag);
  list.scrollTop = 0;
}
function markRow(f) { for (const r of $('#list').children) if (r.classList.contains('row')) r.classList.toggle('sel', r._f === f); }

// ---- recent quizzes
function renderRecent() {
  const list = $('#histList'); list.innerHTML = '';
  const h = store.s.hist || [];
  if (!h.length) { const e = document.createElement('div'); e.className = 'empty'; e.textContent = 'No quizzes yet'; list.appendChild(e); }
  const today = new Date().toDateString(), yest = new Date(Date.now() - 864e5).toDateString();
  for (const r of h) {
    const row = document.createElement('button'); row.className = 'hrow';
    const t = document.createElement('div'); t.className = 'ht';
    const b = document.createElement('b'); b.textContent = r.t + ' · ' + r.sl;
    const d = new Date(r.d), ds = d.toDateString();
    const when = ds === today ? d.toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' }) : ds === yest ? 'Yesterday' : shortDate(d);
    const tags = [MODE_NAME[r.m]];
    if (!r.o) tags.push('no outlines');
    if (r.tr === 1 && r.m !== 'sat') tags.push('1 try');
    if (r.n) tags.push(r.n + ' places');
    const sm = document.createElement('small'); sm.textContent = tags.join(' · ') + ' · ' + when;
    t.append(b, sm);
    const s = document.createElement('div'); s.className = 'hs ' + scoreClass(r.p);
    const pb = document.createElement('b'); pb.textContent = fmtScore(r.m, r.p);
    const ps = document.createElement('small'); ps.textContent = fmtTime(r.ms);
    s.append(pb, ps);
    row.append(t, s);
    row.addEventListener('click', () => { $('#history').classList.add('hidden'); go(viewFromKey(r.k), { set: r.m === 'sat' ? 'satellite' : r.s }); });
    list.appendChild(row);
  }
}
function pickFromList(f) {
  setSheet('peek');
  S.sel = f; markRow(f);
  bringIntoView(f, () => { showCallout(f); request(); });
  request();
}
// Pan (and zoom if tiny) so a place sits in the clear part of the screen.
function bringIntoView(f, done, force) {
  const r = availRect();
  if (S.globe) {
    const to = { ...S.cam, lon: f.lp[0], lat: clamp(f.lp[1], -60, 70) };
    const p = projFor(S.cam)(f.lp), vis = d3.geoDistance(f.lp, [S.cam.lon, S.cam.lat]) < 1.1;
    if (!force && vis && p[0] > 40 && p[0] < r.w - 40 && p[1] > r.y + 40 && p[1] < r.y + r.h - 40) { if (done) done(); return; }
    S.live = false;
    const from = { ...S.cam }, interp = d3.geoInterpolate([from.lon, from.lat], [to.lon, to.lat]);
    S.anim = { t0: now(), ms: CALM.matches ? 1 : 650, step(e) { const ll = interp(e); S.cam = { ...S.cam, lon: ll[0], lat: ll[1] }; }, done };
    request(); return;
  }
  const p = screenOf(f), sc = S.scene;
  if (!sc) { if (done) done(); return; }
  const part = sc.parts.find(pp => pp.fills.some(x => x.f === f) || pp.dots.some(x => x.f === f)) || sc.parts[0];
  const m = 50, onScreen = p && p[0] > m && p[0] < r.w - m && p[1] > r.y + m && p[1] < r.y + r.h - m;
  // places in the framed boxes (Alaska…) move with the mainland: just show the whole country again
  if (part.rect) { if (onScreen) { if (done) done(); return; } const to = camForView(S.view); animateCam(to, 450, () => { scheduleCommit(); if (done) done(); }); return; }
  let k = S.cam.k;
  if (f.kind !== 'city' && f.area) { const size = Math.sqrt(landOf(f)) * k * RAD; if (size < 10) k = Math.min(K_MAX, k * 14 / Math.max(size, 1)); }
  if (onScreen && k === S.cam.k) { if (done) done(); return; }
  animateCam({ lon: f.lp[0], lat: f.lp[1], k, x: r.w / 2, y: r.y + r.h / 2 }, 450, () => { scheduleCommit(); if (done) done(); });
}

// ---- options popover
const optsEl = $('#opts');
function openOpts() {
  const o = store.s.opts;
  for (const seg of optsEl.querySelectorAll('[data-opt]')) for (const b of seg.children) setOn(b, +b.dataset.v === o[seg.dataset.opt]);
  $('#countOpt').classList.toggle('hidden', baseSet() !== 'cities');
  for (const x of optsEl.querySelectorAll('.opt:not(#countOpt)')) x.classList.toggle('hidden', S.set === 'satellite');
  optsEl.classList.remove('hidden');
  optsEl.style.bottom = (S.H - sheet.getBoundingClientRect().top + 10) + 'px';
  $('#optsBtn').classList.add('on');
}
function closeOpts() { optsEl.classList.add('hidden'); $('#optsBtn').classList.remove('on'); }
$('#optsBtn').addEventListener('click', () => optsEl.classList.contains('hidden') ? openOpts() : closeOpts());
for (const seg of optsEl.querySelectorAll('[data-opt]')) for (const b of seg.children) b.addEventListener('click', () => {
  store.s.opts[seg.dataset.opt] = +b.dataset.v; store.save();
  for (const x of seg.children) setOn(x, x === b);
  if (seg.dataset.opt === 'count' && baseSet() === 'cities') { refreshItems(); renderList(); $('#count').textContent = S.items.length; rebuild(); }
  renderBest();
});

// ---- top buttons
$('#back').addEventListener('click', goUp);
$('#searchBtn').addEventListener('click', openSearch);

// ---- search
let searchIndex = null;
function buildSearch() {
  const out = [];
  const add = (f, sub, rank) => out.push({ f, n: norm(f.name), alts: (f.alts || []).map(norm), sub, rank });
  D.conts.forEach(c => add(c, 'Continent', 0));
  D.countries.forEach(c => c.code !== 'ATA' && add(c, c.cont >= 0 ? D.conts[c.cont].name : '', c.quiz ? 1 : 2));
  D.regions.forEach(r => !r.skip && D.countries[r.country].regions.length > 1 && add(r, D.countries[r.country].name, 3));
  // big cities before small regions of the same name
  D.cities.forEach(c => !hidden(c) && add(c, (c.region && D.countries[c.country].regions.length > 1 ? c.region.name + ', ' : '') + D.countries[c.country].name, ((c.rank || 0) <= 3 ? 2.5 : 4) + (c.rank || 0) / 20));
  return out;
}
function openSearch() {
  if (Q.on || ST.on) return;
  $('#searchview').classList.remove('hidden');
  const q = $('#q'); q.value = ''; renderSearch('');
  q.focus();
  D.placesReady.then(() => { if (!searchIndex) { searchIndex = buildSearch(); renderSearch(q.value); } });
}
function closeSearch() { $('#q').blur(); $('#searchview').classList.add('hidden'); startSpin(); }
$('#svClose').addEventListener('click', closeSearch);
$('#q').addEventListener('input', e => renderSearch(e.target.value));
$('#q').addEventListener('keydown', e => { if (e.key === 'Enter') { const first = $('#svList').firstElementChild; if (first) first.click(); } });
function renderSearch(q) {
  const list = $('#svList'); list.innerHTML = '';
  const n = norm(q);
  if (!n || !searchIndex) return;
  const res = [];
  for (const e of searchIndex) {
    let sc = -1;
    if (e.n === n) sc = 0; else if (e.n.startsWith(n)) sc = 1;
    else if (e.alts.some(a => a === n)) sc = 0.5; else if (e.alts.some(a => a.startsWith(n))) sc = 1.5;
    else if (n.length >= 3 && e.n.includes(n)) sc = 2;
    if (sc >= 0) res.push([sc * 10 + e.rank, e]);
  }
  res.sort((a, b) => a[0] - b[0]);
  const frag = document.createDocumentFragment();
  for (const [, e] of res.slice(0, 60)) {
    const row = document.createElement('button'); row.className = 'row';
    const sp = document.createElement('span');
    const b = document.createElement('b'); b.textContent = e.f.name; b.style.fontWeight = 500;
    const sm = document.createElement('small'); sm.textContent = e.sub;
    sp.append(b, sm); row.appendChild(sp);
    row.addEventListener('click', () => { closeSearch(); jumpTo(e.f); });
    frag.appendChild(row);
  }
  list.appendChild(frag);
}
function jumpTo(f) {
  const select = () => { if (!S.itemSet.has(f)) return; S.sel = f; markRow(f); bringIntoView(f, () => { showCallout(f); request(); }); };
  if (f.kind === 'cont' || f.kind === 'country') { go(viewOf(f), { after: () => { } }); return; }
  if (f.kind === 'region') { go(V_region(f)); return; }
  const v = f.region && f.region.cities.length ? V_region(f.region) : V_country(D.countries[f.country]);
  go(v, {
    set: 'cities', after: () => {
      if (!S.itemSet.has(f)) { S.items = [f, ...S.items]; S.itemSet = new Set(S.items); renderList(); rebuild(); }
      select();
    }
  });
}

// ---- help
$('#helpBtn').addEventListener('click', () => { closeSearch(); $('#help').classList.remove('hidden'); });
$('#helpClose').addEventListener('click', () => { $('#help').classList.add('hidden'); startSpin(); });
$('#resetBtn').addEventListener('click', e => {
  const b = e.currentTarget;
  if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Tap again to reset'; setTimeout(() => { delete b.dataset.armed; b.textContent = 'Reset scores'; }, 3000); return; }
  store.s.best = {}; store.s.hist = []; store.s.med = {}; store.save(); renderBest(); renderList(); delete b.dataset.armed; b.textContent = 'Scores reset';
});

// ============================================================ quiz
const Q = { on: false, state: new Map() };
const answer = $('#answer');
for (const b of document.querySelectorAll('.mode')) b.addEventListener('click', () => startQuiz(b.dataset.mode));
// only = the places to practice (missed last time): not scored as a quiz
function startQuiz(mode, only) {
  if (!S.items.length || S.anim) return;
  if (mode === 'sat') { ST.startSet(); return; }
  closeOpts(); hideCallout(); S.sel = null; markRow();
  const o = optsNow();
  Object.assign(Q, {
    on: true, mode, practice: !!only, peek: null, items: shuffle((only || quizItems()).slice()), i: 0, tries: 0, state: new Map(), score: 0, t0: now(), missed: [],
    outlines: !!o.outlines, maxTries: o.tries, cur: null, blink: null, view: S.view, set: S.set, key: bestKey(mode), lock: false
  });
  if (mode === 'type') { answer.value = ''; answer.placeholder = setLabel(S.set, true); $('#typebar').classList.remove('hidden'); answer.focus(); }
  $('#hud').classList.remove('hidden');
  for (const s of ['#back', '#searchBtn', '#todayBtn']) $(s).classList.add('hidden');
  setSheet('hidden');
  Q.timer = setInterval(() => $('#qtime').textContent = fmtTime(now() - Q.t0), 250);
  $('#qtime').textContent = '0:00';
  rebuild();
  setTimeout(() => { refitQuiz(); nextItem(true); }, mode === 'type' ? 350 : 0);
}
// the clear map area changes when the keyboard and quiz bar show, so fit again
function refitQuiz() {
  if (!Q.on) return;
  if (S.globe) { const c = globeCam(S.cam.lon, S.cam.lat); S.cam.k = c.k; S.cam.x = c.x; S.cam.y = c.y; request(); return; }
  S.cam = camForView(S.view); S.kFit = S.cam.k; S.T = { s: 1, tx: 0, ty: 0 }; rebuild();
}
function nextItem(first) {
  if (!first) Q.i++;
  Q.tries = 0;
  if (Q.i >= Q.items.length) { finishQuiz(); return; }
  Q.cur = Q.items[Q.i];
  const pr = $('#prompt');
  pr.className = 'prompt';
  pr.textContent = Q.mode === 'click' ? Q.cur.name : '';
  if (Q.mode === 'type') { pr.innerHTML = '<small>' + setLabel(Q.set, true) + '</small>'; answer.value = ''; bringIntoView(Q.cur, null); }
  $('#qcount').textContent = (Q.i + 1) + '/' + Q.items.length;
  $('#qprog').style.width = (Q.i / Q.items.length * 100) + '%';
  request();
}
function credit(tries) { return [1, 0.5, 0.25][tries] || 0; }
function good() {
  const f = Q.cur;
  Q.state.set(f, Q.tries); Q.score += credit(Q.tries);
  flashHud('ok'); say('Right');
  if (Q.mode === 'type') { const pr = $('#prompt'); pr.className = 'prompt ok'; pr.textContent = f.name; }
  if (navigator.vibrate) navigator.vibrate(8);
  Q.lock = true;
  setTimeout(() => { Q.lock = false; nextItem(); }, Q.mode === 'type' ? 450 : 120);
}
function miss(tapped, at) {
  Q.tries++;
  flashHud('bad'); say(Q.tries >= Q.maxTries ? 'Missed ' + Q.cur.name : 'Wrong');
  if (navigator.vibrate) navigator.vibrate([15, 40, 15]);
  if (Q.tries >= Q.maxTries) {
    const f = Q.cur;
    Q.state.set(f, 3); Q.missed.push(f);
    Q.blink = { f, until: now() + 1100 };
    if (Q.mode === 'type') { const pr = $('#prompt'); pr.className = 'prompt bad'; pr.textContent = f.name; Q.lock = true; setTimeout(() => { Q.lock = false; nextItem(); }, 1300); }
    else { nextItem(); if (Q.cur) quizNote('Missed ' + f.name); }
  }
  request();
}
function flashHud(k) { const h = $('#hud'); h.classList.remove('flash-ok', 'flash-bad'); void h.offsetWidth; h.classList.add('flash-' + k); clearTimeout(flashHud.t); flashHud.t = setTimeout(() => h.classList.remove('flash-' + k), 450); }
function quizTap(x, y) {
  if (Q.mode !== 'click' || Q.lock || !Q.cur || !onEarth(x, y)) return;
  const dots = isDotSet(S.set);
  if (dots && !Q.outlines) {
    // no dots shown: the tap must land near the place
    const p = screenOf(Q.cur);
    if (p && Math.hypot(p[0] - x, p[1] - y) < 26) { hideCallout(); good(); return; }
    S.missMark = { x, y, until: now() + 700 }; S.flashUntil = now() + 700;
    miss(null); return;
  }
  const f = hitAt(x, y);
  if (!f) return;
  if (f === Q.cur) { hideCallout(); good(); return; }
  if (Q.state.has(f)) { quizNote('That is ' + f.name); return; }
  S.flash = { f }; S.flashUntil = now() + 650;
  quizNote('That is ' + f.name);
  miss(f);
}
function matches(f, text) {
  const n = norm(text);
  if (!n) return false;
  if (norm(f.name) === n) return true;
  // another name for it, unless that is what another place in this quiz is called
  return (f.alts || []).some(a => norm(a) === n) && !(Q.on && Q.items.some(o => o !== f && norm(o.name) === n));
}
answer.addEventListener('input', () => { if (Q.on && Q.mode === 'type' && !Q.lock && matches(Q.cur, answer.value)) good(); });
$('#typebar').addEventListener('submit', e => {
  e.preventDefault();
  if (!Q.on || Q.lock || !Q.cur) return;
  const v = answer.value.trim(); if (!v) return;
  // spelled right or not right: a near miss is often another place (Iceland, Ireland). Accents and capitals do not matter
  if (matches(Q.cur, v)) { good(); return; }
  const tb = $('#typebar'); tb.classList.remove('bad'); void tb.offsetWidth; tb.classList.add('bad'); setTimeout(() => tb.classList.remove('bad'), 400);
  answer.value = '';
  miss(null);
});
$('#skip').addEventListener('pointerdown', e => e.preventDefault());   // keep the keyboard up
$('#skip').addEventListener('click', () => { if (!Q.on || Q.lock) return; Q.tries = Q.maxTries - 1; miss(null); answer.focus(); });
$('#quit').addEventListener('click', () => ST.on ? ST.quit() : endQuiz());
function finishQuiz() {
  const ms = now() - Q.t0, n = Q.items.length, pct = Math.round(Q.score / n * 100);
  $('#qprog').style.width = '100%';
  const old = store.s.best[Q.key];
  const better = !Q.practice && (!old || pct > old.pct || (pct === old.pct && ms < old.ms));
  if (better) store.s.best[Q.key] = { pct, ms };
  const hist = store.s.hist || (store.s.hist = []);
  if (!Q.practice) hist.unshift({ k: Q.view.key, t: Q.view.title, s: Q.set, sl: setLabel(Q.set), m: Q.mode, o: Q.outlines ? 1 : 0, tr: Q.maxTries, n: Q.set === 'cities' ? n : 0, p: pct, ms, d: Date.now() });
  if (hist.length > 300) hist.length = 300;
  // every place right first time may move a medal
  const perfect = !Q.missed.length && Q.score === n, moved = perfect && !Q.practice && Q.view.lvl === 2 ? noteRun(Q.view.country, Q.set, Q.mode, n, Date.now()) || [] : [];
  store.save();
  $('#rScore').textContent = pct + '%';
  $('#rMeta').textContent = fmtTime(ms) + (Q.practice ? ' · ' + n + (n === 1 ? ' place' : ' places') : old && !better ? ' · Best ' + old.pct + '%' : better && old ? ' · New best' : '');
  $('#rMissed').innerHTML = ''; $('#rAgain').textContent = Q.practice ? 'Full quiz' : 'Again';
  medalResult(perfect, moved);
  showMisses(Q.missed); say(pct + '%, ' + (Q.missed.length || 'none') + ' missed');
  answer.blur();
  clearInterval(Q.timer);
  Q.cur = null;
  setTimeout(() => $('#result').classList.remove('hidden'), 350);
}
// ---- the places missed: look at one on the map, or practice only those
function showMisses(list) {
  const box = $('#rList'), fix = $('#rFix');
  box.replaceChildren(...list.map(f => {
    const b = document.createElement('button'), n = document.createElement('span'), s = document.createElement('small');
    n.textContent = f.name;
    if (f.kind === 'city') s.textContent = S.view.lvl === 1 ? D.countries[f.country].name : S.view.lvl === 2 && f.region && S.view.country.regions.length > 1 ? f.region.name : '';
    b.append(n, s); b.insertAdjacentHTML('beforeend', '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>');
    b.addEventListener('click', () => peekMiss(f));
    return b;
  }));
  box.scrollTop = 0;
  box.classList.toggle('hidden', !list.length); fix.classList.toggle('hidden', !list.length);
  fix.textContent = list.length === 1 ? 'Practice the one you missed' : 'Practice the ' + list.length + ' you missed';
  $('#rAgain').classList.toggle('primary', !list.length);
}
function peekMiss(f) {
  Q.peek = f;
  $('#result').classList.add('hidden'); $('#typebar').classList.add('hidden'); $('#peekbar').classList.remove('hidden');
  const pr = $('#prompt'); clearNote(); pr.className = 'prompt'; pr.textContent = f.name;
  $('#qcount').textContent = ''; $('#qtime').textContent = '';
  bringIntoView(f); request();
}
$('#peekBack').addEventListener('click', () => { Q.peek = null; $('#peekbar').classList.add('hidden'); $('#result').classList.remove('hidden'); request(); });
$('#rFix').addEventListener('click', () => { const mode = Q.mode, only = Q.missed.slice(); $('#result').classList.add('hidden'); stopMotion(); endQuiz(true); startQuiz(mode, only); });
$('#rAgain').addEventListener('click', () => { if (ST.on) { ST.again(); return; } if (medalAgain()) return; const mode = Q.mode; $('#result').classList.add('hidden'); stopMotion(); endQuiz(true); startQuiz(mode); });
$('#rDone').addEventListener('click', () => { if (ST.on) { ST.quit(); return; } $('#result').classList.add('hidden'); endQuiz(); });
function endQuiz(quick) {
  clearInterval(Q.timer);
  Q.on = false; Q.cur = null; Q.state = new Map(); Q.blink = null; Q.peek = null; $('#peekbar').classList.add('hidden');
  answer.blur();
  $('#hud').classList.add('hidden'); $('#typebar').classList.add('hidden');
  for (const s of ['#searchBtn', '#todayBtn']) $(s).classList.remove('hidden');
  hideCallout();
  if (RUN) { RUN = null; refreshItems(); }
  renderSheet();
  setSheet('peek');
  if (!quick) refit(); else rebuild();
  startSpin();
}

// ============================================================ boot
function readSafe() {
  // measure env(safe-area-inset-*) once so JS can use it
  const d = document.createElement('div');
  d.style.cssText = 'position:fixed;top:0;left:0;height:env(safe-area-inset-top,0px);width:env(safe-area-inset-bottom,0px);visibility:hidden';
  document.body.appendChild(d);
  document.documentElement.style.setProperty('--stpx', d.offsetHeight);
  document.documentElement.style.setProperty('--sbpx', d.offsetWidth);
  d.remove();
}
window.addEventListener('resize', resize);
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', () => { resize(); if (Q.on && Q.mode === 'type') setTimeout(refitQuiz, 50); });
  window.visualViewport.addEventListener('scroll', () => window.scrollTo(0, 0));
}
document.addEventListener('gesturestart', e => e.preventDefault());
document.addEventListener('dblclick', e => e.preventDefault());

async function boot() {
  readSafe();
  resize();
  busy(1);
  try { await loadWorld(); } catch (e) { busy(-1); toast('Could not load the map'); return; }
  busy(-1);
  if ((store.s.last || '')[0] === 'r') await D.placesReady;      // regions are only known once the places are loaded
  const v0 = viewFromKey(store.s.last);
  if (v0.lvl > 0) await D.placesReady;
  S.cam = globeCam(-20, 25);
  await go(v0.lvl > 0 ? v0 : V_world(), { instant: true });
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => { });
}
boot();
