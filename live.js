'use strict';
/* Orbis live: friends, and a quiz together. The only file that talks to the Orbis server (Supabase, free plan).
   This phone stays the original: the server holds a small copy (nickname, picture, places known per country).
   Nothing else in Orbis depends on this file. Without a nickname it loads nothing and contacts no one.
   Sections: who I am · server · people · friends card · pages · globe · room · quiz · settings · links */
const LIVE_URL = 'https://njtwyxxrekdnkjdbxvnz.supabase.co', LIVE_KEY = 'sb_publishable_6D4ORzxBQlTEjtYMcb1agQ_FWodSJLN';      // both are public by design; the database rules protect the data

// ============================================================ who I am. Kept apart from progress and never in a backup
const LC = (() => { try { return JSON.parse(localStorage.getItem('orbis.live.v1')) || {}; } catch (e) { return {}; } })();      // id, nick, pic, code, friends, sent, picDue
function saveLC() { try { localStorage.setItem('orbis.live.v1', JSON.stringify(LC)); } catch (e) { /* progress goes first; this is fetched again */ } }
const joined = () => !!(LC.id && LC.nick);
const ME = { c: '#ef7a3c', get id() { return LC.id; }, get n() { return LC.nick || ''; }, get pic() { return LC.pic || ''; } };
const CHEV = '<svg viewBox="0 0 24 24"><path d="M9 6l6 6-6 6"/></svg>';
const places = n => n.toLocaleString() + (n === 1 ? ' place' : ' places');

// ============================================================ the server
let sb = null, sbWait = null;
function server() {
  return sbWait || (sbWait = (async () => {
    if (!window.supabase) await new Promise((ok, no) => { const s = document.createElement('script'); s.src = 'lib/supabase.js'; s.onload = ok; s.onerror = () => { s.remove(); no(new Error('Failed to fetch')); }; document.head.append(s); });
    return sb = supabase.createClient(LIVE_URL, LIVE_KEY, { auth: { storageKey: 'orbis.live.auth', detectSessionInUrl: false } });
  })().catch(e => { sbWait = null; throw e; }));
}
async function ask(q) { const r = await q; if (r.error) throw r.error; return r.data; }
function errText(e) {
  const m = String(e && e.message || e);
  return navigator.onLine === false || /fetch|load failed|network/i.test(m) ? 'No connection' : /too many tries/.test(m) ? 'Too many tries. Wait an hour' : /too many friends/.test(m) ? 'That list is full' : e && e.status === 429 ? 'Too busy. Try again in an hour' : 'That didn’t work. Try again';
}
// the first time: a nickname is all it takes. Also changes the name later
let joining = null;
function setNick(name) {
  name = name.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u2028-\u202e\u2066-\u2069]/g, '').trim().slice(0, 20).trim();
  if (!name) return Promise.resolve(false);
  return joining || (joining = (async () => {
    await server();
    let s = (await sb.auth.getSession()).data.session;
    if (!s) s = (await ask(sb.auth.signInAnonymously())).session;
    const code = await ask(sb.rpc('join_orbis', { name }));
    const fresh = LC.id !== s.user.id; Object.assign(LC, { id: s.user.id, nick: name, code });
    if (fresh) { LC.sent = ''; LC.friends = []; LC.picDue = !!LC.pic; }
    saveLC(); refreshFaces(ME); pulse(true); return true;
  })().finally(() => { joining = null; }));
}
// places known per country, sent only when they change
function myKnown() {
  contOfId('', 0, 0); const k = {}; let n = 0;
  for (const id in L.cards) { const c = L.cards[id]; if (!(c.s >= 21 && c.q >= 2)) continue; n++; const co = countryOf(id, c.a, c.o); if (co) k[co.code] = (k[co.code] || 0) + 1; }
  return { k, n };
}
async function sendMine() {
  const m = myKnown(), j = JSON.stringify([m.k, m.n]);
  if (j !== LC.sent) { await ask(sb.from('players').update({ known: m.k, total: Math.min(20000, m.n) }).eq('id', LC.id)); LC.sent = j; saveLC(); }
  if (LC.picDue) { await ask(sb.rpc('set_picture', { p: LC.pic || '' })); LC.picDue = false; saveLC(); }
}
// says "I am here", sends what changed and fetches the list. Every 15 seconds with Today open, else once a minute
let pulsed = 0, pulsing = null;
function pulse(force) {
  if (!joined() || (!force && document.visibilityState !== 'visible')) return Promise.resolve();
  if (pulsing) return pulsing;
  pulsed = Date.now();
  return pulsing = (async () => {
    await D.placesReady; await server();
    const s = await sb.auth.getSession();
    if (s.error) throw s.error;
    if (!s.data.session) { LC.id = null; LC.friends = []; LC.sent = ''; saveLC(); drawCard(); return; }      // the account is gone: the nickname form comes back
    await sendMine();
    LC.friends = (await ask(sb.rpc('friends_now'))).map(r => ({ id: r.id, nick: r.nick, total: r.total, pic_at: r.pic_at, ago: r.ago, room: r.room })); LC.friends.forEach(meet);
    saveLC(); drawCard();
  })().catch(() => { for (const f of LC.friends || []) { f.ago = 1e9; f.room = null; } drawCard(); }).finally(() => { pulsing = null; });
}
setInterval(() => { if (Date.now() - pulsed > ($('#today').classList.contains('hidden') ? 59e3 : 14e3)) pulse(); }, 3000);
let awayAt = 0;
document.addEventListener('visibilitychange', () => { if (document.visibilityState !== 'visible') { awayAt = Date.now(); return; } pulse(); if (RM) { if (Date.now() - awayAt > 5000) wake(); else hello(); } });
window.addEventListener('online', () => { pulse(); if (RM && !RM.up) wake(); });

// ============================================================ people: name, colour, picture or letter
const PEOPLE = new Map(), COLORS = ['#3b82f6', '#a45bd0', '#1f9d8a', '#d0567c', '#8a6d3b', '#4b57c9', '#2f8f4e'];
const colorNo = id => { let h = 0; for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h % COLORS.length; };
function person(id) { if (id === LC.id) return ME; let p = PEOPLE.get(id); if (!p) PEOPLE.set(id, p = { id, n: '', pic: '', c: COLORS[colorNo(id)] }); return p; }
function meet(row) {
  const p = person(row.id); if (p === ME) return p;
  p.n = row.nick; if (row.total != null) p.total = row.total;
  if (p.pic_at !== row.pic_at) { p.pic_at = row.pic_at; loadPic(p); }
  refreshFaces(p); return p;
}
// pictures are fetched once and kept in the browser's own database, away from the space progress is saved in
const PICS = {
  open() { return this.db || (this.db = new Promise((ok, no) => { const r = indexedDB.open('orbis-live', 1); r.onupgradeneeded = () => r.result.createObjectStore('pics'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); })); },
  async run(mode, f) { try { const s = (await this.open()).transaction('pics', mode).objectStore('pics'), r = f(s); return await new Promise((ok, no) => { r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); }); } catch (e) { return null; } },
  get(id) { return this.run('readonly', s => s.get(id)); }, set(id, v) { return this.run('readwrite', s => s.put(v, id)); }, clear() { return this.run('readwrite', s => s.clear()); }
};
async function loadPic(p) {
  const at = p.pic_at; if (!at) { p.pic = ''; return; }
  let r = await PICS.get(p.id);
  if (!r || r.at !== at) try { await server(); const d = await ask(sb.from('pictures').select('pic').eq('id', p.id).maybeSingle()); if (!d || !/^data:image\/jpeg;base64,[A-Za-z0-9+/]+=*$/.test(d.pic)) return; r = { at, pic: d.pic }; PICS.set(p.id, r); } catch (e) { if (p.pic_at === at) p.pic_at = undefined; return; }
  if (p.pic_at === at) { p.pic = r.pic; refreshFaces(p); }
}
const letter = p => ([...(p.n || '')][0] || '').toUpperCase();
function fillFace(f, p) { f.style.setProperty('--c', p.c); f.classList.toggle('pic', !!p.pic); if (p.pic) { const im = el('img'); im.src = p.pic; im.alt = ''; im.draggable = false; f.replaceChildren(im); } else f.textContent = letter(p); }
function face(p, cls = '') { const f = el('i', 'face ' + cls); f._p = p; fillFace(f, p); return f; }
function nameOf(p, tag = 'b', cls = '') { const e = el(tag, 'pname ' + cls, p === ME ? 'You' : p.n); e._p = p; return e; }
function refreshFaces(p) { for (const f of document.querySelectorAll('.face')) if (f._p === p) fillFace(f, p); for (const e of document.querySelectorAll('.pname')) if (e._p === p) e.textContent = p === ME ? 'You' : p.n; if (LV.on) request(); }
function faceImage(p) { if (!p.pic) return null; if (!p.im || p.im.src !== p.pic) { p.im = new Image(); p.im.onload = request; p.im.src = p.pic; } return p.im.complete && p.im.naturalWidth ? p.im : null; }

// ============================================================ the Friends card in Today
function nickForm(label, then) {
  const f = el('form', 'mtrow'), i = el('input'), b = el('button', 'btn primary', label); f.autocomplete = 'off';
  i.type = 'text'; i.placeholder = 'Nickname'; i.maxLength = 20; i.autocomplete = 'off'; i.spellcheck = false; i.enterKeyHint = 'done'; i.value = LC.nick || ''; f.append(i, b);
  f.addEventListener('submit', async e => { e.preventDefault(); if (!i.value.trim() || b.disabled) return; b.disabled = true; i.blur(); try { if (await setNick(i.value)) then(); } catch (x) { toast(errText(x)); } b.disabled = false; });
  return f;
}
function palsCard() {
  const c = card('Friends'); c.id = 'nPals'; c.classList.add('intoday');
  if (!joined()) { const a = el('a', 'nshare', 'What is shared'); a.href = 'privacy.html'; c.append(nickForm('Join', () => { drawCard(); profile(); }), a); return c; }
  for (const r of LC.friends || []) {
    const p = person(r.id), here = r.ago < 120, row = el('div', 'nrow'), b = el('button', 'nmain'), s = el('span', 'nn'); if (!p.n) meet(r);
    s.append(nameOf(p)); b.append(face(p, here ? 'here' : ''), s); b.setAttribute('aria-label', p.n + ', ' + places(r.total) + ' known' + (here ? ', here now' : '')); b.addEventListener('click', () => openPal(p)); row.append(b);
    if (r.room) { const j = el('button', 'btn primary njoin', 'Join'); j.setAttribute('aria-label', 'Join ' + p.n + '’s quiz'); j.addEventListener('click', () => lobby(r.room)); row.append(j); }
    else { b.append(el('small', '', places(r.total))); b.insertAdjacentHTML('beforeend', CHEV); }
    c.append(row);
  }
  const row = el('div', 'nacts'), a = el('button', 'textbtn', 'Add friend'), g = el('button', 'textbtn', 'Play together'); a.addEventListener('click', () => openAdd()); g.addEventListener('click', () => lobby()); row.append(a, g); c.append(row);
  return c;
}
function drawCard() {
  if ($('#today').classList.contains('hidden')) return;
  const old = $('#nPals'); if (old && old.contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return;      // not while typing
  const c = palsCard(); if (old) old.replaceWith(c); else $('.tdhero').after(c);
}
{
  const stats = renderStats, today = renderToday, game = renderGame;
  renderStats = function () { stats(); const o = $('#frCard .stitle'); if (o) o.textContent = 'MapTap friends'; };
  renderGame = function () { game(); $('#mtFriends').textContent = 'MapTap friends'; };
  renderToday = function () { today(); drawCard(); if (Date.now() - pulsed > 4000) pulse(); };
}

// ============================================================ full pages
function page(id, title, p, done) {
  const old = document.getElementById(id); if (old) old.remove();
  const o = el('div', 'overlay npage'); o.id = id; const bar = el('div', 'sv-bar'), x = el('button', 'textbtn', 'Done'); x.addEventListener('click', () => { o.remove(); if (done) done(); });
  if (p) bar.append(face(p)); const h = el('h2', '', title); if (p && p !== ME) { h.className = 'pname'; h._p = p; } bar.append(h, x); const td = el('div', 'td'); o.append(bar, td); document.body.append(o); return td;
}
const shut = () => { for (const p of document.querySelectorAll('.npage')) p.remove(); };
const linkTo = (k, v) => location.origin + location.pathname.replace(/index\.html$/, '') + '#' + k + '=' + v;
// the phone's share sheet, or the clipboard on a computer
async function share(url, b) {
  if (navigator.share && matchMedia('(pointer: coarse)').matches) { try { await navigator.share({ url }); } catch (e) { } return; }
  const was = b.textContent; try { await navigator.clipboard.writeText(url); b.textContent = 'Link copied'; } catch (e) { b.textContent = 'Copying didn’t work'; } setTimeout(() => { b.textContent = was; }, 1500);
}
const twoTaps = (b, does) => { const was = b.textContent; b.addEventListener('click', () => { if (!b.dataset.armed) { b.dataset.armed = 1; b.textContent = 'Tap again'; setTimeout(() => { delete b.dataset.armed; b.textContent = was; }, 2500); return; } does(); }); };
// A link opens in Safari, which knows nothing of the Orbis on the Home Screen: say what to do there
const inSafari = () => /iPhone|iPad/.test(navigator.userAgent) && !navigator.standalone;
// a nickname first, for someone who came in by link
function askNick(box, tip, then) { const c = el('div', 'scard nadd'); c.append(el('p', '', 'Pick a nickname')); const a = el('a', 'nshare', 'What is shared'); a.href = 'privacy.html'; a.target = '_blank'; c.append(nickForm('Next', () => { profile(); then(); }), a); if (inSafari()) c.append(el('small', 'ntip', tip)); box.replaceChildren(c); }

// ---- adding a friend. A link only fills in the code; adding stays your own tap
const tidyCode = s => { const t = s.toUpperCase().replace(/[^A-Z0-9]/g, ''), m = t.match(/^([A-Z]{4})([A-Z]{4})(\d{3})$/); return m ? m.slice(1).join(' ') : s.trim(); };
function openAdd(code) {
  const box = page('nAdd', 'Add friend');
  if (!joined()) { askNick(box, 'Orbis on your Home Screen? Open it there and add ' + tidyCode(code || '') + '.', () => openAdd(code)); return; }
  const c = el('div', 'scard nadd'), send = el('button', 'btn' + (code ? '' : ' primary') + ' wide', 'Send my link'); send.addEventListener('click', () => share(linkTo('add', LC.code.replace(/ /g, '-')), send));
  c.append(face(ME, 'big'), el('b', 'ncode', LC.code), send);
  const d = el('form', 'scard nadd'), row = el('div', 'mtrow'), i = el('input'), g = el('button', 'btn primary', 'Add'), msg = el('p', 'bad'); i.type = 'text'; i.placeholder = 'Friend’s code'; i.autocomplete = 'off'; i.spellcheck = false; i.maxLength = 20; i.setAttribute('autocapitalize', 'characters'); i.setAttribute('autocorrect', 'off'); if (code) i.value = tidyCode(code); row.append(i, g); d.append(row, msg);
  d.addEventListener('submit', async e => {
    e.preventDefault(); const v = tidyCode(i.value); if (!v || g.disabled) return; msg.textContent = ''; if (v === LC.code) { msg.textContent = 'That is your own code'; return; }
    g.disabled = true; i.blur();
    try {
      await server(); const id = await ask(sb.rpc('add_friend', { their: v }));
      if (!id) msg.textContent = 'Nobody has that code';
      else { await pulse(true); await pulse(true); const p = person(id), k = el('div', 'scard nadd'), t = el('p'); t.append(nameOf(p), ' is your friend now.'); k.append(face(p, 'big'), t); box.replaceChildren(k); }
    } catch (x) { msg.textContent = errText(x); }
    g.disabled = false;
  });
  if (code) box.append(d, c); else box.append(c, d);
}
// ---- a friend's globe
function openPal(p) {
  const box = page('nPal', p.n, p), c = el('div', 'scard ncard'), cap = el('p', 'ncap'), mine = myKnown();
  const of = f => f.cities.filter(x => (x.rank || 0) <= 7 && !hidden(x)).length, theirs = f => p.known && p.known[f.code] | 0 || 0, me = f => mine.k[f.code] || 0;
  const rest = () => { cap.textContent = p.known ? p.n + ' knows ' + places(p.total || 0) + ', you ' + mine.n.toLocaleString() : ''; }; rest();
  const g = globe(f => { const n = theirs(f); return !n ? '#d3ddd6' : mix('#c3dfcb', '#1d6a3d', Math.min(1, n / Math.min(6, Math.max(1, of(f))))); }, f => { if (!f || !p.known) { rest(); return; } cap.textContent = f.name + ': ' + p.n + ' ' + theirs(f) + ', you ' + me(f) + ' of ' + Math.max(of(f), theirs(f), me(f)); }, p.n + '’s globe');
  c.append(g, cap);
  const play = el('button', 'btn primary wide ngo', 'Play together'); play.addEventListener('click', () => lobby('', p));
  const off = el('button', 'textbtn nquiet', 'Remove friend'); twoTaps(off, async () => { try { await server(); const [a, b] = [LC.id, p.id].sort(); await ask(sb.from('friends').delete().eq('a', a).eq('b', b)); LC.friends = LC.friends.filter(f => f.id !== p.id); saveLC(); shut(); drawCard(); } catch (e) { toast(errText(e)); } });
  box.append(c, play, off);
  server().then(() => ask(sb.from('players').select('known,total').eq('id', p.id).maybeSingle())).then(r => { if (r) { p.known = r.known || {}; p.total = r.total; } rest(); g.redraw(); }).catch(e => { if (!p.known) cap.textContent = errText(e); });
}
function globe(color, tap, label) {
  const cv = el('canvas', 'nglobe'), H = 290, k = H / 2 - 6, cam = { lon: 10, lat: 20 }; cv.style.height = H + 'px'; cv.setAttribute('role', 'img'); cv.setAttribute('aria-label', label); let W = 0, drag = null, raf = 0, sel = null;
  const proj = () => d3.geoOrthographic().clipAngle(90).precision(1).rotate([-cam.lon, -cam.lat]).scale(k).translate([W / 2, H / 2]);
  const paint = () => {
    raf = 0; W = cv.clientWidth; if (!W) return; const r = Math.min(devicePixelRatio || 1, 2); cv.width = W * r; cv.height = H * r; const c = cv.getContext('2d'), path = d3.geoPath(proj(), c), lv = lvFor(k) + 1; c.scale(r, r); c.lineJoin = 'round';
    c.beginPath(); c.arc(W / 2, H / 2, k, 0, 7); c.fillStyle = COL.sea; c.fill(); setCull(null); FCULL = { sl: Math.sin(cam.lat * RAD), cl: Math.cos(cam.lat * RAD), lon: cam.lon * RAD, r: Math.PI / 2 + .05 }; c.lineWidth = .7; c.strokeStyle = COL.line;
    for (const f of D.countries) if (featNear(f)) { c.beginPath(); path(geomOf(f, lv)); c.fillStyle = color(f); c.fill(); c.stroke(); } FCULL = null;
    if (sel) { c.beginPath(); path(geomOf(sel, lv)); c.strokeStyle = '#17271d'; c.lineWidth = 1.8; c.stroke(); }
  };
  const ask_ = cv.redraw = () => { if (!raf) raf = requestAnimationFrame(paint); }; new ResizeObserver(ask_).observe(cv);
  cv.addEventListener('pointerdown', e => { drag = { x: e.clientX, y: e.clientY, x0: e.clientX, y0: e.clientY }; try { cv.setPointerCapture(e.pointerId); } catch (x) { } });
  cv.addEventListener('pointermove', e => { if (!drag) return; cam.lon = wrap(cam.lon - (e.clientX - drag.x) / k * DEG); if (e.pointerType === 'mouse') cam.lat = clamp(cam.lat + (e.clientY - drag.y) / k * DEG, -60, 70); drag.x = e.clientX; drag.y = e.clientY; ask_(); });
  cv.addEventListener('pointercancel', () => { drag = null; });
  cv.addEventListener('pointerup', e => { const d = drag; drag = null; if (!d || Math.hypot(e.clientX - d.x0, e.clientY - d.y0) > 6) return; const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top, g = Math.hypot(x - W / 2, y - H / 2) < k ? proj().invert([x, y]) : null; sel = g ? countryAt(g[0], g[1]) : null; tap(sel); ask_(); });
  return cv;
}

// ============================================================ a room: the people who are connected right now
// RM = { code, ch, up, here: ids present, n: number of the last quiz }. Connected only while a lobby or quiz is open.
let RM = null;
const everyone = () => RM ? [...RM.here].sort() : [LC.id];
function connect(code) {
  leaveRoom(); const r = RM = { code, here: new Set([LC.id]), now: new Set(), at: new Map(), bye: new Set(), up: false, fails: 0, n: 0, ch: null };
  r.keep = setInterval(() => { if (r.up && everyone()[0] === LC.id) sb.rpc('keep_room', { r: code }).then(() => { }, () => { }); }, 35000);
  dial(r);
}
async function dial(r) {
  if (RM !== r || r.ch || r.waking) return;
  try { await sb.realtime.setAuth(); } catch (e) { redial(r); return; }
  if (RM !== r || r.ch || r.waking) return;
  const ch = r.ch = sb.channel('room:' + r.code, { config: { private: true, broadcast: { self: false }, presence: { key: LC.id } } }), mine = () => RM === r && r.ch === ch;
  ch.on('presence', { event: 'sync' }, () => { if (mine()) present(r, Object.keys(ch.presenceState())); });
  ch.on('broadcast', { event: 'm' }, m => { if (mine() && m.payload) heard(m.payload); });
  ch.subscribe(s => { if (!mine()) return; if (s === 'SUBSCRIBED') { r.up = true; r.fails = 0; ch.track({ on: 1 }); hello(true); roomChanged(); } else redial(r); });
}
// lost the line, or the server was still waking up: a new try after 1, 2, 4, then every 8 seconds
function redial(r) {
  if (RM !== r) return;
  const old = r.ch; r.ch = null; r.up = false; if (old) sb.removeChannel(old); roomChanged();
  const n = r.fails++; setTimeout(async () => { if (RM !== r) return; if (n % 4 === 2) await sb.rpc('join_room', { r: r.code }).then(() => { }, () => { }); dial(r); }, Math.min(8000, 1000 * 2 ** n));
}
// back from another app: phones cut the line without telling, so take a new one at once
async function wake() { const r = RM; if (!r || r.waking) return; r.waking = true; const old = r.ch; r.ch = null; r.up = false; r.fails = 0; roomChanged(); try { if (old) await Promise.race([sb.removeChannel(old), new Promise(ok => setTimeout(ok, 700))]); await sb.realtime.disconnect(); } catch (e) { } r.waking = false; dial(r); }
function present(r, ids) {
  ids = ids.filter(id => !r.bye.has(id)); r.now = new Set(ids); r.now.add(LC.id);
  const fresh = ids.filter(id => id !== LC.id && !r.here.has(id)); for (const id of r.now) r.here.add(id);
  if (fresh.length) { getNames(fresh); LV.away && fresh.forEach(id => LV.away.delete(id)); }
  for (const id of r.here) if (!r.now.has(id)) maybeGone(r, id);
  roomChanged();
}
// The server's list is up to 3 seconds behind, so arriving phones also say so themselves; the list is for noticing who dropped out. A short gap in the line is not leaving
function maybeGone(r, id) { setTimeout(() => { if (RM !== r || !r.up || r.now.has(id) || !r.here.has(id)) return; if (Date.now() - (r.at.get(id) || 0) < 6000) maybeGone(r, id); else gone(r, id); }, 3000); }
function arrive(id) { const r = RM; r.bye.delete(id); if (r.here.has(id)) return; r.here.add(id); if (!r.now.has(id)) maybeGone(r, id); getNames([id]); roomChanged(); }
function gone(r, id) { if (!r.here.delete(id)) return; if (LV.on && !LV.ended && LV.who.includes(id)) toast((person(id).n || 'Someone') + ' left'); roomChanged(); }
async function getNames(ids, again) { ids = ids.filter(id => !person(id).n || !again); try { (await ask(sb.from('players').select('id,nick,total,pic_at').in('id', ids))).forEach(meet); } catch (e) { } if (!again && ids.some(id => !person(id).n)) setTimeout(() => getNames(ids, true), 1500); }
function tell(m) { if (RM && RM.up) RM.ch.send({ type: 'broadcast', event: 'm', payload: { ...m, id: LC.id } }); }
function leaveRoom() { const r = RM; if (!r) return; tell({ k: 'bye' }); RM = null; clearInterval(r.keep); if (r.ch) sb.removeChannel(r.ch); sb.rpc('leave_room', { r: r.code }).then(() => { }, () => { }); }
let drawLobby = null;
function roomChanged() { paletteRoom(); if (drawLobby) drawLobby(); if (LV.on) { calc(); if (!LV.ended) { liveBar(); tick(); } } }
// eight people, eight colours: whoever comes later in the list gives way
function paletteRoom() { const used = new Set(); for (const id of everyone()) { if (id === LC.id) continue; let k = colorNo(id); while (used.has(k)) k = (k + 1) % COLORS.length; used.add(k); const p = person(id); if (p.c !== COLORS[k]) { p.c = COLORS[k]; refreshFaces(p); } } }

// ---- the lobby. Without a code it opens a room, or steps into the one that friend already has open
async function lobby(code, friend) {
  await D.placesReady; const box = page('nLobby', 'Play together', null, () => { drawLobby = null; leaveRoom(); pulse(true); });
  if (!joined()) { askNick(box, 'Orbis on your Home Screen? Open it there, press Today, then Join next to your friend.', () => lobby(code, friend)); return; }
  const c = el('div', 'scard nadd'), row = el('div', 'nfaces'), go_ = el('button', 'btn primary wide off', 'Start'), inv = el('button', 'btn wide off', 'Invite'), msg = el('p', 'bad'), open = () => box.isConnected;
  drawLobby = () => {
    if (!row.isConnected) return; const up = RM && RM.up, ids = [LC.id, ...everyone().filter(id => id !== LC.id)], was = new Map([...row.children].map(s => [s._id, s]));
    row.replaceChildren(...ids.map(id => { const p = person(id), s = was.get(id) || el('span'); if (!s._id) { s._id = id; s.append(face(p, 'big'), nameOf(p, 'small')); } s.firstChild.classList.toggle('wait', !up); return s; }));
    go_.classList.toggle('off', !up || ids.length < 2); inv.classList.toggle('off', !up || ids.length > 7);
  };
  go_.addEventListener('click', () => { if (RM && RM.up && RM.here.size > 1) newGame(); }); inv.addEventListener('click', () => { if (RM) share(linkTo('play', RM.code), inv); });
  c.append(row, go_, inv, msg); box.append(c); SAT.warm(); drawLobby();
  if (RM && RM.code === code) { drawLobby(); return; }
  try {
    await server();
    if (friend) { await pulse(true); const f = (LC.friends || []).find(x => x.id === friend.id); if (f && f.room) code = f.room; }
    if (!open()) return;
    if (code && !await ask(sb.rpc('join_room', { r: code }))) { msg.textContent = 'This quiz is over or full'; return; }
    if (!code) code = await ask(sb.rpc('make_room'));
    if (!open()) { sb.rpc('leave_room', { r: code }).then(() => { }, () => { }); return; }
    connect(code);
  } catch (e) { msg.textContent = errText(e); }
}

// ============================================================ a quiz together
// Everyone holds the whole quiz: the ten places come with the start, and each phone hears every tap. So nobody is in charge, and anyone can drop out.
// Messages: start (places) · tap (round, spot) · ready (round) · hello (I am new or back) · state, here (the answers to hello) · bye
// LV = { on, ended, g: quiz id, list, i: round, open, t0, who: ids that took part, taps: per round id -> spot or null, ready: per round ids, away: silent phones nobody waits for, rows: worked out for drawing }
const LV = { on: false }, ROUNDS = 10, SECS = 20, PATIENCE = 15;
const spotOk = p => p === null || (Array.isArray(p) && p.length === 2 && Number.isFinite(p[0]) && Number.isFinite(p[1]) && Math.abs(p[0]) <= 180 && Math.abs(p[1]) <= 90);
const listOk = l => Array.isArray(l) && l.length > 0 && l.length <= 20 && l.every(c => Array.isArray(c) && typeof c[0] === 'string' && c[0].length < 90 && typeof c[1] === 'string' && c[1].length < 120 && spotOk([c[2], c[3]]) && typeof c[4] === 'string');
const newer = (a, b) => { if (!b) return true; const [n, r] = a.split('.'), [m, q] = b.split('.'); return +n > +m || (n === m && r > q); };      // two people press Start at once: everyone ends up in the same one
// well-known cities (the biggest names, and capitals of 300,000 or more), at most two from a continent and one from a country
function pickPlaces() {
  const conts = {}, seen = new Set(), out = [];
  for (const c of shuffle(D.cities.filter(c => !c.sid && ((c.rank || 0) <= 2 || ((c.flags & 1) && c.pop >= 3e5)) && !(c.flags & 4) && D.countries[c.country].quiz && D.countries[c.country].cont < 6))) {
    const co = D.countries[c.country]; if (seen.has(co) || (conts[co.cont] || 0) >= 2) continue; seen.add(co); conts[co.cont] = (conts[co.cont] || 0) + 1;
    out.push([c.name, cityLabel(c).c, r3(c.lon), r3(c.lat), co.code]); if (out.length === ROUNDS) break;
  }
  return shuffle(out);
}
function newGame() { const g = (RM.n + 1) + '.' + Math.random().toString(36).slice(2, 8), list = pickPlaces(), who = everyone(); tell({ k: 'start', g, list, who }); begin(g, list, who); }
function begin(g, list, who) {
  drawLobby = null; if (Q.on) endQuiz(true); if (ST.on && !LV.on) ST.quit(true); shut(); for (const o of document.querySelectorAll('.overlay')) o.classList.add('hidden');
  clearInterval(LV.timer); RM.n = Math.max(RM.n, +g.split('.')[0] || 0); LV.room = RM.code;
  Object.assign(LV, { on: true, ended: false, g, list, i: -1, open: false, who: who.slice(), taps: list.map(() => new Map()), ready: list.map(() => new Set()), away: new Set(), rows: [], back: 0 });
  Object.assign(ST, { on: true, mode: 'live', q: list, i: 0, pin: null, shown: null, cur: null, home: null, back: null, view: S.view, set: S.set, barH: 96 });
  closeOpts(); hideCallout(); S.sel = null; stopMotion(); document.body.classList.add('sat', 'live'); S.globe = true; S.live = false; S.moving = false; S.scene = null;
  for (const s of ['#back', '#searchBtn', '#todayBtn', '#result', '#tbAsk', '#tbShow']) $(s).classList.add('hidden'); $('#hud').classList.remove('hidden'); tapbar.classList.remove('hidden'); setSheet('hidden');
  if (!$('#lvBar')) { const b = el('div'); b.id = 'lvBar'; tapbar.append(b); }
  S.cam = globeCam(10, 20); goRound(0); LV.timer = setInterval(tick, 200);
}
function goRound(i, ms = 0) {
  if (i >= LV.list.length) { endGame(); return; }
  const first = LV.i < 0, c = LV.list[i], pr = $('#prompt'); Object.assign(LV, { i, open: true, t0: Date.now() - ms, first: 0 });
  ST.pin = null; ST.shown = null; ST.cur = { n: c[0], c: c[1] }; pr.className = 'prompt'; pr.textContent = c[0]; pr.appendChild(el('small', '', c[1])); $('#qcount').textContent = (i + 1) + '/' + LV.list.length;
  if (!first) animateCam(globeCam(S.cam.lon, clamp(S.cam.lat, -25, 35)), 420, () => scheduleCommit());
  calc(); liveBar(); tick(); request();
}
const waitFor = () => everyone().filter(id => id === LC.id || !LV.away.has(id));
function putTap(i, id, p) { const t = LV.taps[i]; if (!t || !spotOk(p) || (t.has(id) && t.get(id))) return; if (!LV.who.includes(id)) { if (LV.who.length >= 24) return; LV.who.push(id); } t.set(id, p); }
function tick() {
  if (!LV.on || LV.ended || LV.i < 0) return;
  const T = LV.taps[LV.i], bar = left => { $('#qtime').textContent = Math.ceil(left) + ' s'; $('#qprog').style.width = left / SECS * 100 + '%'; };
  if (LV.open) {
    const el_ = (Date.now() - LV.t0) / 1000; bar(clamp(SECS - el_, 0, SECS));
    if (el_ >= SECS && !T.has(LC.id)) lockIn(true);
    if (waitFor().every(id => T.has(id))) reveal();
    else if (el_ >= SECS + 1.5) { for (const id of everyone()) if (!T.has(id)) LV.away.add(id); reveal(); }
  } else if (LV.i < LV.list.length - 1) {
    // on to the next when all have pressed Next, or 15 seconds after the first did
    const R = LV.ready[LV.i]; if (!R.size) return; if (!LV.first) LV.first = Date.now();
    const left = PATIENCE - (Date.now() - LV.first) / 1000; bar(Math.max(0, left));
    if (left <= 0 || waitFor().every(id => R.has(id))) goRound(LV.i + 1);
  }
}
function lockIn(late) {
  const T = LV.taps[LV.i]; if (!LV.on || !LV.open || T.has(LC.id) || (!ST.pin && !late)) return;
  const p = ST.pin ? ST.pin.map(v => Math.round(v * 1000) / 1000) : null; T.set(LC.id, p); tell({ k: 'tap', g: LV.g, i: LV.i, p }); calc(); liveBar(); if (!late) tick();
}
function reveal() {
  if (!LV.open) return; LV.open = false; const c = LV.list[LV.i], at = [c[2], c[3]];
  if (!LV.taps[LV.i].has(LC.id)) LV.taps[LV.i].set(LC.id, null);
  calc(); ST.pin = null; ST.shown = { co: D.byCode[c[4]] || null, at }; ST.cur.n = ''; $('#qtime').textContent = ''; $('#qprog').style.width = '0';
  liveBar(); ST.fit([at, ...LV.rows.filter(w => w.tap).map(w => w.tap)]); say(LV.rows.map(w => (w.p === ME ? 'You' : w.p.n) + ' ' + w.pts).join(', '));
}
function next() {
  if (!LV.on || LV.open || LV.ended) return; if (LV.i === LV.list.length - 1) { endGame(); return; }
  if (LV.ready[LV.i].has(LC.id)) return; LV.ready[LV.i].add(LC.id); tell({ k: 'ready', g: LV.g, i: LV.i }); calc(); liveBar(); tick();
}
const ptsOf = (i, p) => p ? ptsFor(kmBetween(p, [LV.list[i][2], LV.list[i][3]])) : 0;
// points always follow from the taps, so a late one simply corrects the picture on every phone
function calc() {
  if (!LV.on) return; const upTo = LV.ended ? LV.list.length : LV.i + (LV.open ? 0 : 1), T = LV.taps[LV.i] || new Map();
  const ids = [...new Set([...everyone(), ...LV.who])].filter(id => RM && RM.here.has(id) || LV.taps.some(t => t.get(id)));
  LV.rows = ids.map(id => { let sum = 0; for (let i = 0; i < upTo; i++) sum += ptsOf(i, LV.taps[i].get(id)); return { id, p: person(id), here: !RM || RM.here.has(id), tap: T.get(id) || null, done: T.has(id), ok: LV.ready[LV.i] && LV.ready[LV.i].has(id), pts: ptsOf(Math.max(0, LV.i), T.get(id)), sum }; }).sort((a, b) => (b.p === ME) - (a.p === ME) || (a.id < b.id ? -1 : 1));
}
const ranked = k => LV.rows.slice().sort((a, b) => b[k] - a[k]);
function heard(m) {
  if (typeof m.id !== 'string' || m.id === LC.id) return; if (LV.away) LV.away.delete(m.id);
  if (m.k === 'bye') { RM.bye.add(m.id); gone(RM, m.id); return; }
  RM.at.set(m.id, Date.now()); if (RM.here.size < 8 || RM.here.has(m.id)) arrive(m.id);
  if (m.k === 'here') return;
  if (m.k === 'start') { if (typeof m.g === 'string' && listOk(m.list) && Array.isArray(m.who) && (!LV.g || LV.room !== RM.code || newer(m.g, LV.g))) { begin(m.g, m.list, m.who.filter(x => typeof x === 'string').slice(0, 8)); } return; }
  if (m.k === 'hello') { if (m.fresh) tell({ k: 'here' }); if (LV.on) { if (m.g === LV.g) takeTaps(m.id, m.mine); answer_(m); } return; }
  if (m.k === 'state') { if (m.to !== LC.id) { LV.told = { id: m.to, t: Date.now() }; return; } catchUp(m); return; }
  if (!LV.on || m.g !== LV.g) { hello(); return; }      // something about a quiz this phone missed the start of
  if (!Number.isInteger(m.i) || m.i < 0 || m.i >= LV.list.length) return;
  if (m.k === 'tap') { putTap(m.i, m.id, m.p); if (LV.ended) { calc(); podium(); return; } if (m.i > LV.i) goRound(m.i); }
  if (m.k === 'ready' && LV.ready[m.i]) { LV.ready[m.i].add(m.id); if (!LV.ended && m.i > LV.i) goRound(m.i); }
  if (!LV.ended) { calc(); liveBar(); tick(); request(); }
}
// back after a gap, or new here: send what I have, and ask how far everyone is (at most once a second)
let helloT = 0;
function hello(fresh) { if (!RM || !RM.up || (!fresh && Date.now() - helloT < 1000)) return; helloT = Date.now(); const on = LV.on && LV.room === RM.code; tell({ k: 'hello', fresh: !!fresh, g: on ? LV.g : '', i: on ? LV.i : -1, mine: on ? LV.taps.map(t => t.has(LC.id) ? [t.get(LC.id)] : 0) : [] }); }
function takeTaps(id, list) { if (Array.isArray(list)) list.forEach((t, i) => { if (Array.isArray(t)) putTap(i, id, t[0]); }); }
// one answer is enough: the first in the list gives it, the others only if it stays quiet
function answer_(m) {
  const g = LV.g, wait = Math.max(0, everyone().filter(id => id !== m.id).indexOf(LC.id)) * 700, t0 = Date.now();
  setTimeout(() => {
    if (!LV.on || LV.g !== g || (LV.told && LV.told.id === m.id && LV.told.t >= t0)) return; const all = {}; for (const id of LV.who) all[id] = LV.taps.map(t => t.has(id) ? [t.get(id)] : 0);
    tell({ k: 'state', to: m.id, g, list: LV.list, i: LV.ended ? LV.list.length : LV.i, open: LV.open, ms: Date.now() - LV.t0, taps: all });
  }, wait);
  calc(); if (!LV.ended) { liveBar(); tick(); }
}
function catchUp(m) {
  if (typeof m.g !== 'string' || !listOk(m.list) || !Number.isInteger(m.i) || !m.taps) return;
  RM.n = Math.max(RM.n, +m.g.split('.')[0] || 0); const same = LV.on && LV.g === m.g; if (!same && m.i >= m.list.length) return;      // they are looking at the result: wait for the next one
  if (!same) { if (LV.on && LV.room === RM.code && !newer(m.g, LV.g)) return; begin(m.g, m.list, []); }
  for (const id in m.taps) if (id !== LC.id || !same) takeTaps(id, m.taps[id]);
  if (LV.ended) { calc(); podium(); return; }
  if (m.i > LV.i || !same) { if (m.i >= LV.list.length) { calc(); LV.i = LV.list.length - 1; endGame(); return; } goRound(m.i, clamp(+m.ms || 0, 0, 18e3)); if (!m.open) reveal(); }
  calc(); liveBar(); tick(); request();
}

// ---- the bar under the globe
function liveBar() {
  const b = $('#lvBar'); if (!b || LV.ended) return; const last = LV.i === LV.list.length - 1, me = LV.rows.find(w => w.p === ME) || {}, many = LV.rows.length > 4 ? ' many' : ''; b.className = 'lv';
  const row = el('div', (LV.open ? 'lvwho' : 'lvpts') + many), go_ = el('button', 'btn primary');
  if (LV.open) {
    for (const w of LV.rows) if (w.here) row.append(face(w.p, w.done ? 'done' : 'wait'));
    go_.textContent = me.done ? 'Waiting' : 'Lock in'; go_.classList.toggle('off', !ST.pin || !!me.done); go_.addEventListener('click', () => lockIn()); ST.barH = 90;
  } else {
    for (const w of ranked('pts')) if (w.here || w.tap) { const s = el('span'); s.append(face(w.p, w.ok ? 'done' : ''), el('b', 'tpts ' + scoreClass(w.pts), w.pts)); row.append(s); }
    go_.textContent = last ? 'Results' : me.ok ? 'Waiting' : 'Next'; go_.classList.toggle('off', !last && !!me.ok); go_.addEventListener('click', next); ST.barH = 104;
  }
  b.replaceChildren(row, go_);
}
function endGame() { LV.ended = true; LV.open = false; clearInterval(LV.timer); calc(); podium(); }
function podium() {
  const list = ranked('sum'), old = $('#nEnd'), m = el('div', 'modal npage'), c = el('div', 'card glass nend'); m.id = 'nEnd'; if (old) old.remove();
  const place = w => list.filter(x => x.sum > w.sum).length + 1, pod = el('div', 'npod');      // the same points, the same step
  [1, 0, 2].filter(i => list[i]).forEach(i => { const w = list[i], n = place(w), s = el('div', 'p' + (n - 1)); s.append(face(w.p, 'big'), nameOf(w.p, 'small'), el('b', '', w.sum), el('i', 'step', n)); pod.append(s); }); c.append(pod);
  list.slice(3).forEach(w => { const r = el('p', 'nrest'); r.append(el('span', '', place(w)), face(w.p), nameOf(w.p, 'span'), el('b', '', w.sum)); c.append(r); });
  const row = el('div', 'rrow'), d = el('button', 'btn', 'Done'), a = el('button', 'btn primary', 'Again');
  d.addEventListener('click', () => { stopLive(); openToday(); }); a.addEventListener('click', () => { if (RM && RM.up && RM.here.size > 1) newGame(); else { const code = RM && RM.code; quitScreen(); openToday(); lobby(code); } });
  row.append(d, a); c.append(row); m.append(c); document.body.append(m); tapbar.classList.add('hidden');
}
// back to the map; the room stays unless you leave it
function quitScreen() { if (!LV.on) return; LV.on = false; LV.g = ''; clearInterval(LV.timer); shut(); document.body.classList.remove('live'); const b = $('#lvBar'); if (b) b.remove(); ST.quit(true); }
function stopLive() { quitScreen(); leaveRoom(); pulse(true); }
// a pin on the map: the picture in a ring of its owner's colour, or the letter
function drawFace(c, p, q) {
  const im = faceImage(p), r = im ? 15 : 10.5;
  c.beginPath(); c.arc(q[0], q[1], r + 2.5, 0, 7); c.fillStyle = '#fff'; c.fill(); c.beginPath(); c.arc(q[0], q[1], r + 1, 0, 7); c.fillStyle = p.c; c.fill();
  if (im) { c.save(); c.beginPath(); c.arc(q[0], q[1], r - 1, 0, 7); c.clip(); c.drawImage(im, q[0] - r + 1, q[1] - r + 1, 2 * r - 2, 2 * r - 2); c.restore(); }
  else { c.font = '700 11.5px ' + PC.font; c.textAlign = 'center'; c.fillStyle = '#fff'; c.fillText(letter(p), q[0], q[1] + 4); }
}
{
  const bar = ST.bar, drawOn = ST.draw, quit = ST.quit, tapOn = ST.tap;
  ST.bar = () => LV.on ? liveBar() : bar();
  ST.quit = q => LV.on ? stopLive() : quit(q);
  ST.tap = (x, y) => { if (LV.on && (!LV.open || LV.taps[LV.i].has(LC.id))) return; tapOn(x, y); };
  ST.draw = t => {
    drawOn(t); if (!LV.on || LV.open || !ST.shown) return;
    const c = ctx, p = projFor(S.cam), path = d3.geoPath(p, c), seen = g => d3.geoDistance(g, [S.cam.lon, S.cam.lat]) < 1.56 ? p(g) : null, at = ST.shown.at;
    for (const w of ranked('pts').reverse()) { if (!w.tap) continue; c.beginPath(); path({ type: 'LineString', coordinates: [w.tap, at] }); c.strokeStyle = w.p.c; c.globalAlpha = .8; c.lineWidth = 1.6; c.stroke(); c.globalAlpha = 1; const q = seen(w.tap); if (q) drawFace(c, w.p, q); }
    // the name goes on the side where no pin is
    const o = seen(at), n = LV.list[LV.i][0]; if (!o) return;
    const near = LV.rows.map(w => w.tap && seen(w.tap)).filter(q => q && Math.abs(q[0] - o[0]) < 60), free = y => near.every(q => Math.abs(q[1] - (o[1] + y)) > 26), y = [-19, 29, -38, 48].find(free) || -19;
    c.font = '600 15px ' + PC.font; c.textAlign = 'center'; c.lineWidth = 4; c.lineJoin = 'round'; c.strokeStyle = PC.halo; c.strokeText(n, o[0], o[1] + y); c.fillStyle = PC.word; c.fillText(n, o[0], o[1] + y);
  };
  document.addEventListener('keydown', e => { if (LV.on && !LV.ended && (e.key === 'Enter' || e.key === ' ')) { e.preventDefault(); e.stopImmediatePropagation(); if (e.repeat) return; if (LV.open) lockIn(); else next(); } }, true);
}

// ============================================================ Settings: your nickname and picture
// The picture is cut to a 160-pixel square on this phone (a few KB). The original never leaves it, and what a photo knows about place and time is dropped.
const PIC = 160;
function profile() {
  const td = $('#settings .td'), old = $('#nProfile'); if (old) old.remove();
  const box = el('div'), pic = el('button', 'npic'), name = el('input'), file = el('input'), acts = el('div', 'npacts'); box.id = 'nProfile';
  file.type = 'file'; file.accept = 'image/*'; file.className = 'hidden'; pic.setAttribute('aria-label', ME.pic ? 'Change your picture' : 'Add a picture');
  pic.append(face(ME, 'big')); pic.insertAdjacentHTML('beforeend', '<svg class="cam" viewBox="0 0 24 24"><path d="M4 8h3.500l1.500-2.500h6L16.500 8H20v11H4z"/><circle cx="12" cy="13" r="3.300"/></svg>');
  name.type = 'text'; name.value = LC.nick || ''; name.placeholder = 'Nickname'; name.maxLength = 20; name.autocomplete = 'off'; name.spellcheck = false; name.enterKeyHint = 'done';
  name.addEventListener('keydown', e => { if (e.key === 'Enter') name.blur(); });
  name.addEventListener('change', async () => { const was = joined(); if (!name.value.trim()) { name.value = LC.nick || ''; return; } try { await setNick(name.value); name.value = LC.nick; if (!was) profile(); drawCard(); } catch (e) { name.value = LC.nick || ''; toast(errText(e)); } });
  pic.addEventListener('click', () => file.click());
  file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) cropPicture(f); });
  box.append(el('div', 'sec', 'Profile'), pic, name, file);
  if (ME.pic) { const off = el('button', 'textbtn', 'Remove picture'); off.addEventListener('click', () => setPic('')); acts.append(off); }
  if (joined()) { const del = el('button', 'textbtn', 'Delete profile'); twoTaps(del, deleteMe); acts.append(del); }
  if (acts.children.length) box.append(acts); td.prepend(box);
}
function setPic(p) { LC.pic = p; LC.picDue = true; saveLC(); profile(); refreshFaces(ME); if (joined()) pulsing ? pulsing.then(() => pulse(true)) : pulse(true); }
// everything on the server goes at once; quizzes and places learned stay on this phone
async function deleteMe() {
  try { await server(); leaveRoom(); await ask(sb.rpc('delete_me')); } catch (e) { toast(errText(e)); return; }
  await sb.auth.signOut({ scope: 'local' }).catch(() => { }); for (const k in LC) delete LC[k]; localStorage.removeItem('orbis.live.v1'); PICS.clear(); PEOPLE.clear(); profile(); drawCard(); toast('Profile deleted');
}
// Drag to place it, pinch (or scroll) to zoom
async function cropPicture(f) {
  const im = new Image(), url = URL.createObjectURL(f); im.src = url;
  try { await im.decode(); } catch (e) { URL.revokeObjectURL(url); toast('That picture can’t be opened'); return; }
  const box = page('nCrop', 'Picture', null, () => URL.revokeObjectURL(url)); $('#nCrop .textbtn').textContent = 'Cancel'; const cv = el('canvas', 'ncrop'), V = 280, r = 2, ok = el('button', 'btn primary wide', 'Use'); cv.width = cv.height = V * r; const g = cv.getContext('2d');
  const low = V / Math.min(im.naturalWidth, im.naturalHeight); let k = low, x = (V - im.naturalWidth * k) / 2, y = im.naturalHeight > im.naturalWidth ? (V - im.naturalHeight * k) * .3 : 0;      // faces sit high in tall photos
  const fit = () => { x = clamp(x, V - im.naturalWidth * k, 0); y = clamp(y, V - im.naturalHeight * k, 0); g.setTransform(r, 0, 0, r, 0, 0); g.fillStyle = '#fff'; g.fillRect(0, 0, V, V); g.drawImage(im, x, y, im.naturalWidth * k, im.naturalHeight * k); };
  const zoom = (z, cx, cy) => { const n = clamp(k * z, low, low * 6); x = cx - (cx - x) * n / k; y = cy - (cy - y) * n / k; k = n; fit(); };
  const p = new Map(), at = e => { const b = cv.getBoundingClientRect(); return [(e.clientX - b.left) * V / b.width, (e.clientY - b.top) * V / b.height]; }, gap = a => Math.hypot(a[0][0] - a[1][0], a[0][1] - a[1][1]);
  cv.addEventListener('pointerdown', e => { p.set(e.pointerId, at(e)); try { cv.setPointerCapture(e.pointerId); } catch (z) { } });
  cv.addEventListener('pointermove', e => { if (!p.has(e.pointerId)) return; const b = p.get(e.pointerId), n = at(e); if (p.size === 1) { x += n[0] - b[0]; y += n[1] - b[1]; p.set(e.pointerId, n); fit(); return; } const o = gap([...p.values()]); p.set(e.pointerId, n); const a = [...p.values()]; zoom(gap(a) / Math.max(1, o), (a[0][0] + a[1][0]) / 2, (a[0][1] + a[1][1]) / 2); });
  for (const t of ['pointerup', 'pointercancel']) cv.addEventListener(t, e => p.delete(e.pointerId));
  cv.addEventListener('wheel', e => { e.preventDefault(); zoom(Math.exp(-e.deltaY * .002), ...at(e)); }, { passive: false });
  ok.addEventListener('click', () => {
    const o = el('canvas'), s = PIC / V; o.width = o.height = PIC; const q = o.getContext('2d'); q.imageSmoothingQuality = 'high'; q.fillStyle = '#fff'; q.fillRect(0, 0, PIC, PIC); q.drawImage(im, x * s, y * s, im.naturalWidth * k * s, im.naturalHeight * k * s);
    let out = '', z = .8; do { out = o.toDataURL('image/jpeg', z); z -= .15; } while (out.length > 23000 && z > .1); URL.revokeObjectURL(url); $('#nCrop').remove(); setPic(out);
  });
  const c = el('div', 'scard nadd'); c.append(cv, ok); box.append(c); fit();
}
profile();

// ============================================================ links: #add=KIWI-LIMA-482 and #play=ROOM (the part after # is never sent to a server)
async function openLink() {
  const h = location.hash.match(/^#(add|play)=([A-Za-z0-9-]{3,24})$/); if (!h) return; history.replaceState(null, '', location.pathname + location.search);
  while (!D.placesReady || !S.view) await new Promise(r => setTimeout(r, 40)); await D.placesReady;
  if (LV.on && !LV.ended) return; if (h[1] === 'add') openAdd(h[2]); else lobby(h[2].toUpperCase());
}
window.addEventListener('hashchange', openLink); openLink();
(async () => { while (!D.placesReady) await new Promise(r => setTimeout(r, 60)); (LC.friends || []).forEach(f => { f.ago = 1e9; f.room = null; meet(f); }); setTimeout(pulse, 1500); })();
