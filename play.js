'use strict';
/* Orbis friend quizzes: the friend page, choosing a quiz on the main map, and playing it. Uses the room and the server calls of live.js.
   A quiz is a small note, "about": { k place, s set, w click|type, o outlines, t tries, c number of cities, r order, n how many, h check }.
   Every phone makes the same quiz from it. The live ones share a log of events; all that is on screen follows from that log,
   so late, repeated or missed messages cannot make two phones disagree.
   Sections: small things · the quiz itself · a friend · choosing on the map · inviting · the game · coop · race and borders · your pick · versus · the end · keeping up */

// ============================================================ small things
const svgOf = d => '<svg viewBox="0 0 24 24">' + d + '</svg>';
const IC = {
  versus: svgOf('<path d="M4 8.500h13M13.500 5l3.500 3.500L13.500 12M20 15.500H7M10.500 12L7 15.500l3.500 3.500"/>'), coop: svgOf('<circle cx="9" cy="12" r="5.500"/><circle cx="15" cy="12" r="5.500"/>'), race: svgOf('<path d="M6 21V4M6 5h12.500l-3 4 3 4H6"/>'),
  sat: ICON_SAT, borders: svgOf('<path d="M4 5h8v7H4zM12 8.500h8V19h-8zM4 12h8v7H4z"/>'), pick: svgOf('<path d="M12 21s6.500-5.800 6.500-10.700a6.500 6.500 0 0 0-13 0C5.500 15.200 12 21 12 21z"/><circle cx="12" cy="10.300" r="2.200"/>'),
  heart: svgOf('<path d="M12 20s-7.500-4.700-7.500-10.200A4 4 0 0 1 12 7.600a4 4 0 0 1 7.500 2.200C19.500 15.300 12 20 12 20z"/>'), close: svgOf('<path d="M6 6l12 12M18 6L6 18"/>'), plus: svgOf('<path d="M12 5v14M5 12h14"/>')
};
const MODES = {      // away: also works when the friend is not here now
  versus: { n: 'Versus', d: 'Same quiz, compare after', ways: ['click', 'type'], away: true }, coop: { n: 'Coop', d: 'Take turns, one score', ways: ['click', 'type'] }, race: { n: 'Race', d: 'Type them first', ways: ['type'] },
  borders: { n: 'Borders', d: 'Grow from neighbour to neighbour', ways: ['type'] }, pick: { n: 'Your pick', d: 'Choose for each other, 3 lives', ways: ['type'] }
};
function ico(k, cls = '') { const i = el('i', 'ic ' + cls); i.innerHTML = IC[k]; return i; }
const agoWords = s => s == null || s > 1e8 ? '' : s < 120 ? 'Here now' : s < 3600 ? Math.round(s / 60) + ' min ago' : s < 86400 ? Math.round(s / 3600) + ' h ago' : s < 172800 ? 'Yesterday' : Math.round(s / 86400) + ' days ago';
const friendOf = id => (LC.friends || []).find(f => f.id === id);
const isHere = p => { const f = friendOf(p.id); return !!f && f.ago < 120; };
function button(cls, icon, label, fn) { const b = el('button', cls); b.innerHTML = IC[icon]; b.setAttribute('aria-label', label); b.addEventListener('click', fn); return b; }

// ============================================================ the quiz itself: the same places in the same order on every phone
const setsPlain = setsOf;      // without the change made below for friend quizzes
// what is asked. Leaves out places that only this player has (added from MapTap), and does not depend on what happens to be loaded
function sharedItems(v, s, count) {
  if (s === 'continents') return D.conts.slice();
  if (s === 'countries') return D.countries.filter(c => c.quiz && (v.lvl === 0 || c.cont === v.cont.i));
  if (s === 'capitals') return D.cities.filter(c => !c.sid && (c.flags & 1) && D.countries[c.country].quiz && D.countries[c.country].cont === v.cont.i);
  const near = (l, m) => { const n = l.filter(f => inViewLp(v, f.lp, m)); return n.length ? n : l; };
  if (s === 'regions') return near(v.country.regions.filter(r => !r.skip), 0.5);
  if (s === 'cities') return near((v.lvl === 3 ? v.region : v.country).cities.filter(c => !c.sid && !(c.flags & 4)), v.lvl === 3 ? Math.max(0.3, (v.box[3] - v.box[1]) * 0.15) : 0.5).sort((a, b) => b.pop - a.pop || a.i - b.i).slice(0, count || Infinity);
  return [];
}
const checkOf = l => { let h = 7; for (const f of l) for (const c of f.name) h = (h * 31 + c.charCodeAt(0)) | 0; return h; };
function ordered(list, seed) { const l = list.slice().sort((a, b) => a.i - b.i); let s = seed | 0; const rnd = () => { s = s + 0x6D2B79F5 | 0; let t = Math.imul(s ^ s >>> 15, 1 | s); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; for (let i = l.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [l[i], l[j]] = [l[j], l[i]]; } return l; }
function aboutHere(way) { const o = store.s.opts, c = S.set === 'cities' ? o.count : 0, l = sharedItems(S.view, S.set, c); return { k: S.view.key, s: S.set, w: way, o: o.outlines ? 1 : 0, t: o.tries, c, r: Math.random() * 2 ** 31 | 0, n: l.length, h: checkOf(l) }; }
const again = a => ({ ...a, r: Math.random() * 2 ** 31 | 0 });
// from another phone or the server: believe nothing
function aboutOk(a) { return !!a && typeof a === 'object' && typeof a.k === 'string' && /^(w|k\d|c[A-Z0-9-]{2,4}|r\d{1,5})$/.test(a.k) && viewFromKey(a.k).key === a.k && setsPlain(viewFromKey(a.k)).includes(a.s) && a.s !== 'satellite' && ['click', 'type'].includes(a.w) && [1, 3].includes(a.t) && [0, 10, 25, 50].includes(a.c) && Number.isInteger(a.r); }
function itemsOfAbout(a) { const l = sharedItems(viewFromKey(a.k), a.s, a.c); return l.length > 0 && l.length === a.n && checkOf(l) === a.h ? ordered(l, a.r) : null; }
function setName(v, s) { const n = s === 'regions' && v.country && v.country.rt; return n ? (/[^aeiou]y$/i.test(n) ? n.slice(0, -1) + 'ies' : n + 's') : SETS[s] ? SETS[s][0] : ''; }
const aboutText = a => { if (!aboutOk(a)) return 'Quiz'; const v = viewFromKey(a.k); return v.title + ', ' + setName(v, a.s).toLowerCase(); };
// goes to a place on the map and waits until it is there
async function openAt(k, s) {
  await D.placesReady; const v = viewFromKey(k), there = () => S.view.key === v.key && S.set === s && !S.anim;
  if (!there()) { go(v, { set: s }); const t = Date.now(); await new Promise(r => setTimeout(r, 60)); while (Date.now() - t < 3500 && (S.busy > 0 || !there())) await new Promise(r => setTimeout(r, 40)); if (!there()) { S.anim = null; await go(v, { set: s, instant: true }); S.anim = null; } }
  return S.view.key === v.key && S.set === s && (v.lvl < 2 || v.country.regions.length < 2 || v.country.regions.every(r => r.polys));
}

// ============================================================ the Friends card in Today
palsCard = function () {
  const c = card('Friends'); c.id = 'nPals'; c.classList.add('intoday', 'fcard');
  if (!joined()) { const a = el('a', 'nshare', 'What is shared'); a.href = 'privacy.html'; c.append(nickForm('Join', () => { drawCard(); profile(); }), a); return c; }
  for (const r of LC.friends || []) {
    const p = person(r.id), row = el('div', 'nrow'), b = el('button', 'nmain'), s = el('span', 'nn'), w = whatNow(r); if (!p.n) meet(r);
    const sm = el('small', '', w ? w.text : agoWords(r.ago)); if (w) sm.prepend(ico(w.icon)); s.append(nameOf(p)); if (sm.textContent) s.append(sm);
    b.append(face(p, r.ago < 120 ? 'here' : ''), s); b.setAttribute('aria-label', p.n + (sm.textContent ? ', ' + sm.textContent : '')); b.addEventListener('click', () => openPal(p)); row.append(b);
    if (w) { const j = el('button', 'btn primary njoin', w.act); j.setAttribute('aria-label', w.act + ', ' + p.n); j.addEventListener('click', w.go); row.append(j); } else b.insertAdjacentHTML('beforeend', CHEV);
    c.append(row);
  }
  const row = el('div', 'nacts'), a = el('button', 'textbtn', 'Add friend'), g = el('button', 'textbtn', 'Play together'); a.addEventListener('click', () => openAdd()); g.addEventListener('click', () => lobby()); row.append(a, g); c.append(row); return c;
};
// the one thing a friend has for you now: an invitation, an open satellite quiz, your turn in Versus, or a Versus they finished
function whatNow(r) {
  const p = person(r.id);
  if (r.ask && aboutOk(r.ask_about) && MODES[r.ask_about.m]) return { icon: r.ask_about.m, text: aboutText(r.ask_about), act: 'Join', go: () => joinQuiz(r.ask, p, r.ask_about) };
  if (r.room) return { icon: 'sat', text: 'Satellite', act: 'Join', go: () => lobby(r.room) };
  if (r.turn && aboutOk(r.turn_about)) return { icon: 'versus', text: aboutText(r.turn_about), act: 'Play', turn: r.turn, go: () => playVersus(r.turn, r.turn_about, [p]) };
  if (r.news && aboutOk(r.news_about) && !(LC.saw || []).includes(r.news + r.id)) return { icon: 'versus', text: aboutText(r.news_about), act: 'See', go: () => showVersus(r.news, r.news_about, [p]) };
  return null;
}
// whose result of which Versus was looked at
const saw = (g, rows) => { const n = rows.filter(r => r.id !== LC.id).map(r => g + r.id); LC.saw = [...n, ...(LC.saw || []).filter(x => !n.includes(x))].slice(0, 60); saveLC(); };

// ============================================================ a friend: what they have for you, the globes, a quiz, and what you played
openPal = function (p) {
  const box = page('nPal', p.n, p), wait = el('div'), past = el('div'), go_ = el('button', 'btn primary wide ngo', 'Quiz together'), f = friendOf(p.id), w = f && whatNow(f); box.classList.add('fpage');
  if (w) {
    const r = el('div', 'fwait'), x = el('span', 'nn'), b = el('button', 'fgo', w.act); x.append(el('b', '', w.text), el('small', '', w.act === 'Play' ? p.n + ' finished. Your turn' : w.act === 'See' ? p.n + ' finished too' : p.n + ' is waiting')); b.addEventListener('click', w.go); r.append(ico(w.icon), x, b);
    if (w.turn) r.append(button('fmini', 'close', 'Not this one', async () => { try { await server(); await ask(sb.rpc('drop_versus', { g: w.turn })); f.turn = null; wait.replaceChildren(); drawCard(); } catch (e) { toast(errText(e)); } })); wait.append(r);
  }
  go_.addEventListener('click', () => friendMap([p])); const off = el('button', 'textbtn nquiet', 'Remove friend');
  twoTaps(off, async () => { try { await server(); const [a, b] = [LC.id, p.id].sort(); await ask(sb.from('friends').delete().eq('a', a).eq('b', b)); LC.friends = LC.friends.filter(q => q.id !== p.id); saveLC(); shut(); drawCard(); } catch (e) { toast(errText(e)); } });
  const globes = globeCard(p); box.append(wait, globes, go_, past, off);
  server().then(() => ask(sb.from('players').select('known,total').eq('id', p.id).maybeSingle())).then(r => { if (r) { p.known = r.known && typeof r.known === 'object' ? r.known : {}; p.total = r.total; } globes.draw(); }).catch(e => globes.draw(errText(e)));
  server().then(() => ask(sb.rpc('my_games', { other: p.id }))).then(l => { if (l.length) past.append(el('div', 'sec', 'Played together'), pastList(p, l)); }).catch(() => { });
};
function globeCard(p) {
  const c = el('div', 'scard ncard'), seg = el('div', 'seg small pseg'), cap = el('p', 'ncap'), mine = myKnown(), of = f => f.cities.filter(x => (x.rank || 0) <= 7 && !hidden(x)).length, a = f => mine.k[f.code] || 0, b = f => p.known && p.known[f.code] | 0 || 0; let both = false, err = '';
  const rest = () => { cap.textContent = !p.known ? err : both ? 'You ' + mine.n.toLocaleString() + ', ' + p.n + ' ' + places(p.total || 0) : p.n + ' knows ' + places(p.total || 0) + ', you ' + mine.n.toLocaleString(); };
  const g = globe(f => { const x = a(f), y = b(f); if (!both) return !y ? '#d3ddd6' : mix('#c3dfcb', '#1d6a3d', Math.min(1, y / Math.min(6, Math.max(1, of(f))))); if (!x && !y) return '#d3ddd6'; const d = (x - y) / Math.max(x, y); return Math.abs(d) < .15 ? '#f3e3b0' : d > 0 ? mix('#fbd9c5', '#ef7a3c', d) : mix('#cfe0fb', '#3b82f6', -d); },
    f => { if (!f || !p.known) { rest(); return; } cap.textContent = f.name + ': ' + p.n + ' ' + b(f) + ', you ' + a(f) + ' of ' + Math.max(of(f), a(f), b(f)); }, p.n + '’s globe');
  for (const [n, on] of [[p.n, false], ['Compare', true]]) { const x = el('button', '', n); setOn(x, on === both); x.addEventListener('click', () => { both = on; for (const y of seg.children) setOn(y, y === x); rest(); g.redraw(); }); seg.append(x); }
  c.append(seg, g, cap); c.draw = e => { err = e || ''; rest(); g.redraw(); }; c.draw(); return c;
}
function pastList(p, list) {
  const c = el('div', 'scard fpast'); let all = false; const day = t => { const d = new Date(t), n = Math.round((dayStart(Date.now()) - dayStart(d)) / DAY); return n < 1 ? 'Today' : n === 1 ? 'Yesterday' : shortDate(d); };
  const draw = () => { c.replaceChildren(...list.filter(g => MODES[g.mode] && aboutOk(g.about)).slice(0, all ? 40 : 5).map(g => {
    const r = el('button', 'prow'), x = el('span', 'nn'), v = el('span', 'pv'), me = g.players.find(q => q.id === LC.id) || {}, th = g.players.find(q => q.id === p.id) || {}, vs = g.mode === 'versus', open = vs && !me.done; x.append(el('b', '', aboutText(g.about)), el('small', '', MODES[g.mode].n + ' · ' + day(g.made)));
    if (open) v.append(el('b', 'fplay', 'Play')); else if (g.mode === 'coop') v.append(el('b', '', Math.round(g.players.reduce((n, q) => n + (q.score || 0), 0) / g.about.n * 100) + '%')); else v.append(el('b', me.score >= (th.done ? th.score : 0) ? 'win' : '', me.score + (vs ? '%' : '')), el('b', th.done && th.score >= me.score ? 'win' : '', th.done ? th.score + (vs ? '%' : '') : '…'));
    const with_ = g.players.filter(q => q.id !== LC.id).map(q => { const z = person(q.id); if (!z.n) z.n = q.nick; return z; });
    r.append(ico(g.mode), x, v); r.addEventListener('click', () => open ? playVersus(g.id, g.about, with_) : vs ? showVersus(g.id, g.about, with_) : friendMap([p], g.about)); return r; }));
    if (!all && list.length > 5) { const m = el('button', 'prow fall', 'All ' + list.length); m.addEventListener('click', () => { all = true; draw(); }); c.append(m); } }; draw(); return c;
}

// ============================================================ choosing on the main map. FM = with whom
const FM = { on: false, with: [], sig: '' };
function closeAll() { shut(); for (const o of document.querySelectorAll('.overlay')) o.classList.add('hidden'); }
async function friendMap(pals, a) { closeAll(); if (GM.on) endQuiz(true); Object.assign(FM, { on: true, with: pals.slice(0, 7) }); document.body.classList.add('fm'); renderSheet(); setSheet('peek'); if (a) { if (!await openAt(a.k, a.s)) toast('No connection'); } else await openAt('w', 'continents'); }
function leaveMap() { FM.on = false; FM.sig = ''; document.body.classList.remove('fm'); $('.actions').prepend($('#optsBtn')); $('.actions').classList.remove('hidden'); for (const s of ['#fstrip', '#fmodes']) { const x = $(s); if (x) x.remove(); } renderSheet(); setSheet('peek'); refit(); }
setsOf = v => FM.on ? setsPlain(v).filter(s => s !== 'satellite') : setsPlain(v);
const sheetPlain = renderSheet, listPlain = renderList;
renderList = function () { listPlain(); if (FM.on) { const l = $('#list'); l.firstChild.remove(); l.firstChild.remove(); } };      // the solo scores make room for the friend quizzes
// which ones fit this place: Borders needs land with neighbours, Your pick needs something to choose from
const modesHere = () => { const n = S.items.length; return Object.keys(MODES).filter(k => k === 'borders' ? (S.set === 'countries' || S.set === 'regions') && n >= 6 : k === 'pick' ? n >= 6 : n > 1); };
renderSheet = function () {
  sheetPlain(); if (!FM.on) return; $('#todayCard').classList.add('hidden');
  let st = $('#fstrip'), mo = $('#fmodes'); if (!st) { st = el('div', 'tcard fstrip'); st.id = 'fstrip'; $('#sets').before(st); } if (!mo) { mo = el('div'); mo.id = 'fmodes'; $('.actions').before(mo); } $('.actions').classList.add('hidden'); $('.sh-title').append($('#optsBtn'));
  const names = FM.with.map(p => p.n), fs = el('span', 'ffaces'); fs.append(face(ME), ...FM.with.map(p => face(p))); st.replaceChildren(fs, el('b', '', 'With ' + (names.length > 2 ? names.length + ' friends' : names.join(' and ')))); if (FM.with.length < 7 && (LC.friends || []).some(f => !FM.with.includes(person(f.id)))) st.append(button('fmini', 'plus', 'Add another friend', addPal)); st.append(button('fmini', 'close', 'Stop', leaveMap));
  const here = FM.with.every(isHere), box = el('div', 'scores fscores'); FM.sig = String(here);
  for (const k of modesHere()) { const m = MODES[k], r = el('div', 'srow' + (!here && !m.away ? ' off' : '')), t = el('span'); t.append(el('b', '', m.n), el('small', '', m.d)); r.append(ico(k), t); for (const w of m.ways) { const b = el('button', 'pill'); b.innerHTML = MODE_ICON[w]; b.setAttribute('aria-label', m.n + ', ' + MODE_NAME[w]); b.addEventListener('click', () => startMode(k, w)); r.append(b); } box.append(r); }
  mo.replaceChildren(box); layoutSheet();
};
function addPal() { const box = page('nMore', 'Add to the quiz'), c = el('div', 'scard fcard'); for (const f of LC.friends || []) { const p = person(f.id); if (FM.with.includes(p)) continue; const b = el('button', 'nmain'), s = el('span', 'nn'); s.append(nameOf(p), el('small', '', agoWords(f.ago))); b.append(face(p, f.ago < 120 ? 'here' : ''), s); b.addEventListener('click', () => { FM.with.push(p); shut(); renderSheet(); refit(); }); const r = el('div', 'nrow'); r.append(b); c.append(r); } box.append(c); }
const quizPlain = startQuiz;

// ============================================================ inviting. ASK = the card on screen while people come in
let ASK = null;
function startMode(mode, way) {
  if (!S.items.length || S.anim || S.busy) return; closeOpts(); const a = aboutHere(way); if (!a.n) return;
  if (mode === 'versus') { startGame({ g: crypto.randomUUID(), m: mode, a, who: [LC.id, ...FM.with.map(p => p.id)] }); return; }
  askCard({ mode, a, host: true, who: FM.with.map(p => p.id) }, async () => { const c = await ask(sb.rpc('ask_room', { about: { ...a, m: mode }, who: FM.with.map(p => p.id) })); return c; });
}
async function joinQuiz(code, from, a) {
  await D.placesReady; closeAll(); if (GM.on) endQuiz(true); if (LV.on) return;
  if (!joined()) { const box = page('nJoin', 'Quiz together'); askNick(box, 'Orbis on your Home Screen? Open it there and press Join next to your friend.', () => joinQuiz(code, from, a)); return; }
  if (a) openAt(a.k, a.s);
  askCard({ mode: a ? a.m : '', a: a || null, host: false, who: from ? [from.id] : [] }, async () => { if (!await ask(sb.rpc('join_room', { r: code }))) throw new Error('over'); return code; });
}
function askCard(A, open) {
  if (ASK) ASK.box.remove(); const m = el('div', 'modal npage'), c = el('div', 'card glass fask'), row = el('div', 'nfaces'), title = el('b', 'ftitle'), sub = el('p'), msg = el('p', 'bad'), go_ = el('button', 'btn primary wide off', 'Start'), link = el('button', 'textbtn', 'Send link'), no = el('button', 'btn wide', 'Cancel'); ASK = Object.assign(A, { box: m });
  A.draw = () => {
    title.textContent = MODES[A.mode] ? MODES[A.mode].n : 'Quiz together'; sub.textContent = A.a ? aboutText(A.a) : ''; const up = RM && RM.up, ids = [LC.id, ...new Set([...A.who, ...everyone().filter(id => id !== LC.id)])], was = new Map([...row.children].map(s => [s._id, s]));
    row.replaceChildren(...ids.map(id => { const p = person(id), s = was.get(id) || el('span'); if (!s._id) { s._id = id; s.append(face(p, 'big'), nameOf(p, 'small')); } s.firstChild.classList.toggle('wait', !up || !RM.here.has(id)); return s; }));
    const n = up ? RM.here.size : 1; go_.classList.toggle('hidden', !A.host || A.who.length < 2 && n < 2); go_.classList.toggle('off', n < 2); link.classList.toggle('hidden', !A.host || !up);
    if (A.host && up && A.who.length && A.who.every(id => RM.here.has(id)) && !A.t) A.t = setTimeout(() => { if (ASK === A) begin_(); }, 900);      // everyone who was asked is in: go
    if (A.t && !(up && A.who.every(id => RM.here.has(id)))) { clearTimeout(A.t); A.t = null; }
  };
  const begin_ = () => { if (!RM || !RM.up || RM.here.size < 2 || !A.a) return; hostStart(A.mode, A.a); };
  go_.addEventListener('click', begin_); link.addEventListener('click', () => { if (RM) share(linkTo('quiz', RM.code), link); }); no.addEventListener('click', () => { ASK = null; m.remove(); leaveRoom(); });
  c.append(row, title, sub, msg, go_, no, link); m.append(c); document.body.append(m); A.draw();
  (async () => { try { await server(); if (RM) leaveRoom(); const code = await open(); if (ASK !== A) { sb.rpc('leave_room', { r: code }).then(() => { }, () => { }); return; } connect(code); A.draw(); } catch (e) { if (ASK === A) msg.textContent = e.message === 'over' ? 'This quiz is over or full' : errText(e); } })();
}
function hostStart(mode, a) {
  const g = crypto.randomUUID(), who = shuffle(everyone().slice(0, 8)), items = itemsOfAbout(a); if (!items) return;
  const m = { k: 'q-start', g, m: mode, a, who, st: mode === 'borders' ? startLands(items, who.length) : [] }; tell(m); sb.rpc('close_room', { r: RM.code }).then(() => { }, () => { }); startGame(m);
}

// ============================================================ the game. GM = the one being played
// ids and who: the players in one order on every phone. log: the events, by key (see put). t0: when it began
const GM = { on: false }, GREY = 12, FRONT = 13, TURN_S = 30, RACE_S = 4;
const later = (ms, f) => { const g = GM.g; GM.t.push(setTimeout(() => { if (GM.on && GM.g === g) f(); }, ms)); };
const live = () => GM.on && GM.mode !== 'versus', meNo = () => GM.ids.indexOf(LC.id);
let prep = null;      // a game being opened: events that arrive meanwhile wait here
async function startGame(m, ms = 0) {
  if (!aboutOk(m.a) || !MODES[m.m] || !Array.isArray(m.who) || m.who.length > 8 || !m.who.includes(LC.id) || !m.who.every(x => typeof x === 'string') || typeof m.g !== 'string') return;
  const t0 = Date.now() - ms, P_ = prep = { g: m.g, e: [] }; if (ASK) { clearTimeout(ASK.t); ASK = null; } closeAll(); if (Q.on) { GM.keep = true; endQuiz(true); GM.keep = false; } if (ST.on) ST.quit(true);
  Object.assign(FM, { on: true, with: m.who.filter(id => id !== LC.id).map(person) }); document.body.classList.add('fm'); const ok = await openAt(m.a.k, m.a.s); if (prep !== P_) return; prep = null;
  const items = ok && itemsOfAbout(m.a); if (!items) { toast(ok ? 'Update Orbis to play this one' : 'No connection'); if (m.m !== 'versus') leaveRoom(); renderSheet(); return; }
  const who = m.who.map(person); Object.assign(GM, { on: true, over: false, view: !!m.view, g: m.g, mode: m.m, a: m.a, ids: m.who, who, items, st: m.st || [], mine: !!m.mine, log: new Map(), t0, t: [], pts: who.map(() => 0), lives: who.map(() => 3), i: -1, k: -1, phase: '', step: false, go: false, turn: null, vs: null, used: new Set(), saved: false, only: null, res: null, see: '', ms: 0 });
  COL.q = [...COL.q.slice(0, 4), ...who.map(p => p.c)]; COL.qd = [...COL.qd.slice(0, 4), ...who.map(p => p.c)]; COL.q[GREY] = COL.qd[GREY] = '#5c6670'; COL.q[FRONT] = COL.qd[FRONT] = mix('#ef7a3c', '#ffffff', .62);
  document.body.classList.add('game', 'g-' + m.m); strip(); layoutSheet(); S.items = items; S.itemSet = new Set(items); S.anim = null; rebuild();
  quizPlain(m.m === 'versus' && m.a.w === 'click' || GM.view || m.m === 'coop' && m.a.w === 'click' ? 'click' : 'type', items); Object.assign(Q, { items, outlines: !!m.a.o || m.m === 'borders' || m.m === 'pick' || GM.view, maxTries: m.a.t, practice: false });
  GM.first = P_.e; if (GM.st.length) GM.st.forEach((f, w) => put(['c', f, w, -1]));
}
const layoutPlain = layoutSheet; layoutSheet = function () { layoutPlain(); if (live()) S.top += 54; };
const rectPlain = availRect; availRect = function () {
  if (GM.on && Q.mode === 'free') { Q.mode = 'type'; const r = rectPlain(); Q.mode = 'free'; return r; }
  const r = rectPlain(), m = GM.on && $('#gmap'); return m ? { ...r, h: Math.max(160, S.H - r.y - m.offsetHeight - 16) } : r;
};
// ---- the log. An event that is already there is settled by a fixed rule, the same on every phone
//   c place, who, ms: claimed (race, borders); the earlier one wins      a question, who, right: answered (coop)      p turn, place, who: picked      n turn, right, who: named      x who, turn: left (your pick)
const EV = { c: (o, n) => n[3] < o[3] || n[3] === o[3] && n[2] < o[2], a: (o, n) => n[3] > o[3] || n[3] === o[3] && n[2] < o[2], p: (o, n) => n[3] < o[3], n: (o, n) => n[2] > o[2] || n[2] === o[2] && n[3] < o[3], x: (o, n) => n[2] < o[2] };
function put(e) {
  if (!Array.isArray(e) || !EV[e[0]] || !e.slice(1).every(Number.isInteger)) return false; const n = GM.items.length, w = GM.ids.length, k = e[0], whoAt = k === 'c' || k === 'a' ? 2 : k === 'x' ? 1 : 3;
  if (!(e[whoAt] >= 0 && e[whoAt] < w) || e[1] < 0 || (k === 'c' || k === 'a') && e[1] >= n || k === 'p' && !(e[2] >= 0 && e[2] < n) || (k === 'p' || k === 'n') && e[1] > n) return false;
  const key = k + e[1], old = GM.log.get(key); if (old && !EV[k](old, e)) return false; GM.log.set(key, e.slice(0, 4)); return true;
}
function act(e) { if (!put(e)) return; tell({ k: 'q-ev', g: GM.g, e: [e] }); follow([e]); }
function merge(list) { if (!Array.isArray(list)) return; const news = list.slice(0, 600).filter(put); if (news.length) follow(news); }
// what the log now says, on screen
function follow(news) { if (!GM.on || GM.i < 0 && GM.k < 0 && !GM.go) return; ({ coop: coopFollow, race: raceFollow, borders: raceFollow, pick: pickFollow })[GM.mode](news); request(); }

// the strip under the question: who is playing, and how it stands
function strip() {
  let s = $('#gwho'); if (!live()) { if (s) s.remove(); return; } if (!s) { s = el('div'); s.id = 'gwho'; document.body.append(s); }
  const bar = (GM.mode === 'race' || GM.mode === 'borders') && GM.who.length < 5, me = meNo(), here = everyone(), off = p => p !== ME && !here.includes(p.id) && !GM.over ? ' away' : ''; s.className = 'glass gwho' + (bar ? ' bar' : '') + (GM.who.length > 4 ? ' many' : '') + (GM.who.length > 6 ? ' most' : '');
  if (bar) { const b = el('div', 'gbar'), seg = i => { const x = el('i'); x.style.background = GM.who[i].c; x.style.width = GM.pts[i] / GM.items.length * 100 + '%'; return x; }, o = GM.who.map((_, i) => i).filter(i => i !== me); b.append(seg(me), el('em'), ...o.map(seg)); s.replaceChildren(face(ME), el('b', '', GM.pts[me]), b, ...o.flatMap(i => [el('b', '', GM.pts[i]), face(GM.who[i], off(GM.who[i]))])); return; }
  s.replaceChildren(...GM.who.map((p, i) => { const x = el('span', 'gp' + (GM.turn === i ? ' now' : GM.turn != null ? ' dim' : '')); x.append(face(p, off(p))); if (GM.mode === 'pick') x.append(hearts(GM.lives[i], GM.who.length > 3)); else x.append(el('b', '', GM.pts[i])); return x; }));
}
function hearts(n, short) { const h = el('span', 'ghearts'); h.setAttribute('aria-label', n + ' lives'); if (short) h.append(ico('heart', n ? 'full' : ''), el('b', '', n)); else for (let i = 0; i < 3; i++) h.append(ico('heart', i < n ? 'full' : '')); return h; }
// a name that pops up on the map where someone just answered
function tag(f, p, text) { const at = screenOf(f); if (!at || at[0] < 10 || at[0] > S.W - 10) return; const t = el('div', 'gtag'); t.append(face(p), el('span', '', text || f.name)); t.style.left = clamp(at[0], 70, S.W - 70) + 'px'; t.style.top = at[1] + 'px'; document.body.append(t); setTimeout(() => t.remove(), 1700); }
function ask1(big, small, cls = '') { const pr = $('#prompt'); clearNote(); pr.className = 'prompt ' + cls; pr.textContent = big; if (small) pr.append(el('small', '', small)); }
const turnText = () => GM.turn === meNo() ? 'Your turn' : GM.who[GM.turn].n + '’s turn';

// ---- hooks into the ordinary quiz
const nextPlain = nextItem, goodPlain = good, missPlain = miss, tapPlain = quizTap, endPlain = endQuiz, finishPlain = finishQuiz;
nextItem = function (first) {
  if (!GM.on || GM.mode === 'versus' && !GM.view) { nextPlain(first); return; } if (!first) return; if (GM.view) { versusEnd(); return; }
  clearInterval(Q.timer); Q.cur = null; GM.go = true; Q.timer = setInterval(tickGame, 200); if (GM.mode === 'coop') coopNext(); else if (GM.mode === 'pick') { Q.mode = 'click'; GM.k = -1; pickFollow([]); } else raceStart(); const e = GM.first || []; GM.first = null; merge(e);
};
good = function () { if (!live()) { goodPlain(); return; } if (Q.lock) return; if (GM.mode === 'coop') act(['a', GM.i, meNo(), 1]); else act(['n', GM.k, 1, meNo()]); };
miss = function (t, at) { if (!live()) { missPlain(t, at); return; } if (Q.lock) return; if (++Q.tries >= Q.maxTries) { act(GM.mode === 'coop' ? ['a', GM.i, meNo(), 0] : ['n', GM.k, 0, meNo()]); return; } flashHud('bad'); if (t && Q.mode === 'click') showMine({ f: GM.items.indexOf(t) }); request(); };
quizTap = function (x, y) {
  if (!live()) { if (!GM.view && !GM.over || !GM.on) tapPlain(x, y); return; } if (GM.over) return;
  if (GM.mode === 'pick') { if (GM.phase === 'choose' && GM.turn === meNo() && !Q.lock) { const f = hitAt(x, y), i = GM.items.indexOf(f); if (i >= 0 && !used(i)) act(['p', GM.k, i, meNo()]); else if (i >= 0) quizNote('Already named'); } return; }
  if (GM.mode === 'coop' && GM.turn !== meNo()) { quizNote(turnText()); return; } tapPlain(x, y);
};
// the others see your wrong taps and what you type
let shown = 0, showLater = 0; function showMine(o) { if (!live() || GM.turn !== meNo()) return; clearTimeout(showLater); const send = () => { shown = Date.now(); tell({ k: 'q-see', g: GM.g, ...o }); }; if (Date.now() - shown > 350) send(); else showLater = setTimeout(send, 360); }
answer.addEventListener('input', () => { if (!live() || GM.over) return; if (Q.mode === 'free') typedFree(); else if (GM.turn === meNo()) { if (!Q.lock) showMine({ x: answer.value.slice(0, 40) }); } else answer.value = ''; });
$('#typebar').addEventListener('submit', () => { if (live() && Q.mode === 'free' && !GM.over) enteredFree(); });
function tickGame() {
  if (!live() || GM.over) return; const s = (Date.now() - GM.t0) / 1000;
  if (GM.mode === 'race' || GM.mode === 'borders') { raceTick(s); return; }
  const left = TURN_S - (Date.now() - GM.at) / 1000; $('#qtime').textContent = left <= 10 && GM.turn != null ? Math.max(0, Math.ceil(left)) + ' s' : ''; if (GM.mode === 'coop') coopTick(left); else pickTick(left);
}

// ============================================================ coop: take turns, one score
const coopAt = () => { let i = 0; while (GM.log.has('a' + i)) i++; return i; };
// whose turn: the next in line who is here. After 30 seconds, or when someone leaves, it moves on
function coopTurn() { const h = everyone(), n = GM.ids.length, from = GM.i + GM.skip; for (let j = 0, seen = 0; j < n * 2; j++) { const w = (from + j) % n; if (h.includes(GM.ids[w]) && seen++ >= 0) return w; } return meNo(); }
function coopNext() {
  const i = coopAt(); GM.i = i; GM.skip = 0; GM.at = Date.now(); GM.see = ''; GM.step = false; if (i >= GM.items.length) { gameOver(); return; }
  Q.cur = GM.items[i]; Q.i = i; Q.tries = 0; answer.value = ''; $('#qcount').textContent = (i + 1) + '/' + GM.items.length; $('#qprog').style.width = i / GM.items.length * 100 + '%'; if (Q.mode === 'type') bringIntoView(Q.cur, null); coopShow(); request();
}
function coopShow() {
  GM.turn = coopTurn(); const mine = GM.turn === meNo(); Q.lock = !mine; $('#typebar').classList.toggle('theirs', !mine); if (Q.mode === 'click') ask1(Q.cur.name, turnText(), mine ? '' : 'theirs'); else ask1(!mine && GM.see || turnText(), !mine && GM.see ? GM.who[GM.turn].n : setLabel(Q.set, true), mine ? '' : 'theirs'); strip();
}
function coopTick(left) { if (GM.step) return; const others = everyone().filter(id => GM.ids.includes(id)).length > 1; if (left <= 0) { if (others) { GM.skip++; Q.tries = 0; answer.value = ''; GM.see = ''; } GM.at = Date.now(); if (others) coopShow(); } }
function coopFollow() {
  GM.pts = GM.ids.map(() => 0); Q.score = 0; Q.missed = []; Q.state = new Map(); for (let i = 0; i < GM.items.length; i++) { const e = GM.log.get('a' + i); if (!e) continue; const f = GM.items[i]; if (e[3]) { GM.pts[e[2]]++; Q.score++; Q.state.set(f, 4 + e[2]); } else { Q.missed.push(f); Q.state.set(f, GREY); } }
  if (GM.over) { showEnd(); return; } const i = coopAt(); if (i <= GM.i || GM.step) { strip(); return; }
  const e = GM.log.get('a' + (i - 1)), f = GM.items[i - 1], p = GM.who[e[2]]; GM.step = true; Q.lock = true; flashHud(e[3] ? 'ok' : 'bad'); if (e[3]) tag(f, p); else tag(f, p, 'Missed'); if (Q.mode === 'type' || !e[3]) ask1(f.name, '', e[3] ? 'ok' : 'bad'); if (navigator.vibrate) navigator.vibrate(e[3] ? 8 : [15, 40, 15]); strip(); later(e[3] ? (p === ME ? 380 : 700) : 1200, coopNext);
}

// ============================================================ race and borders: type a name and it is yours, live
const total = () => clamp(GM.items.length * RACE_S, 60, 600), ownerOf = i => { const e = GM.log.get('c' + i); return e ? e[2] : -1; };
function raceStart() { Q.mode = 'free'; GM.i = 0; answer.placeholder = GM.mode === 'borders' ? 'A neighbour' : 'Any ' + setLabel(Q.set, true).toLowerCase(); $('#skip').classList.add('hidden'); if (GM.mode === 'borders') { GM.near = nearOf(GM.items); GM.st.forEach((f, w) => later(500, () => tag(GM.items[f], GM.who[w]))); if (S.globe) bringIntoView(GM.items[GM.st[meNo()]], null); } raceFollow([]); refitQuiz(); }
function raceTick(s) {
  const left = Math.max(0, total() - s), open = GM.items.length - GM.pts.reduce((a, b) => a + b, 0), pr = $('#prompt'); if (!pr.querySelector('.note')) ask1(fmtTime(left * 1000), open + ' left', 'gclock' + (left < 11 ? ' bad' : '')); $('#qcount').textContent = $('#qtime').textContent = ''; $('#qprog').style.width = left / total() * 100 + '%'; if (!left || !open) gameOver();
}
function raceFollow(news) {
  GM.pts = GM.ids.map(() => 0); Q.state = new Map(); GM.items.forEach((f, i) => { const w = ownerOf(i); if (w >= 0) { GM.pts[w]++; Q.state.set(f, 4 + w); } }); if (GM.over) { showEnd(); return; }
  for (const e of news) { if (e[0] !== 'c' || e[3] < 0) continue; const f = GM.items[e[1]], p = GM.who[e[2]]; if (news.length < 4) tag(f, p); if (p === ME) { flashHud('ok'); if (navigator.vibrate) navigator.vibrate(8); if (S.globe) bringIntoView(f, null); } }
  if (GM.mode === 'borders') for (const i of reachable(meNo())) Q.state.set(GM.items[i], FRONT); strip(); raceTick((Date.now() - GM.t0) / 1000);
}
let hold = 0; const freeOf = v => GM.items.findIndex((f, i) => ownerOf(i) < 0 && matches(f, v));
// Niger waits a moment: it may become Nigeria
function typedFree() { clearTimeout(hold); const raw = answer.value, v = norm(raw), i = v ? freeOf(raw) : -1; if (i < 0) return; const longer = GM.items.some((f, j) => j !== i && ownerOf(j) < 0 && norm(f.name).startsWith(v)); const got = () => { if (GM.on && !GM.over && norm(answer.value) === v && ownerOf(i) < 0) claim(i); }; if (longer) hold = setTimeout(got, 700); else got(); }
function enteredFree() { const raw = answer.value; if (!raw.trim()) return; clearTimeout(hold); const i = freeOf(raw); if (i >= 0) { claim(i); return; } const t = GM.items.find(f => matches(f, raw)), tb = $('#typebar'); if (t) quizNote(t.name + ' is taken'); tb.classList.remove('bad'); void tb.offsetWidth; tb.classList.add('bad'); setTimeout(() => tb.classList.remove('bad'), 400); answer.value = ''; }
function claim(i) { answer.value = ''; if (GM.mode === 'borders' && !reachable(meNo()).includes(i)) { flashHud('bad'); quizNote(GM.items[i].name + ' is not next to you'); return; } act(['c', i, meNo(), Date.now() - GM.t0]); }
// who touches whom: a shared piece of border. Islands reach the nearest places instead
function nearOf(items) {
  const m = items.map(() => new Set()), at = new Map(), link = (a, b) => { if (a !== b) { m[a].add(b); m[b].add(a); } };
  if (items[0].kind === 'country') { const no = new Map(items.map((f, i) => [f, i])); for (const id of D.intl) { const [a, b] = D.sides.get(id).map(i => no.get(D.countries[i])); if (a != null && b != null) link(a, b); } }
  else items.forEach((f, i) => { for (const p of f.polys || []) for (const ring of p) for (const rf of ring) { const id = rf < 0 ? ~rf : rf; if (at.has(id)) link(at.get(id), i); else at.set(id, i); } });
  items.forEach((f, i) => { if (!m[i].size) closest(items, [i], items.map((_, j) => j).filter(j => j !== i)).slice(0, 2).forEach(j => link(i, j)); }); return m;
}
function closest(items, from, to) { const d = new Map(to.map(j => [j, Math.min(...from.map(i => d3.geoDistance(items[i].lp, items[j].lp)))])); return to.slice().sort((a, b) => d.get(a) - d.get(b) || a - b); }
function reachable(w) { const s = new Set(), own = [], open = []; GM.items.forEach((_, i) => { const o = ownerOf(i); if (o === w) own.push(i); else if (o < 0) open.push(i); }); for (const i of own) for (const j of GM.near[i]) if (ownerOf(j) < 0) s.add(j); return s.size || !own.length ? [...s] : closest(GM.items, own, open).slice(0, 2); }      // walled in: the two nearest free ones
function startLands(items, n) { const near = nearOf(items), pool = items.map((_, i) => i).filter(i => near[i].size > 2), all = pool.length >= n ? pool : items.map((_, i) => i), out = [all[Math.random() * all.length | 0]]; while (out.length < n) out.push(closest(items, out, all.filter(i => !out.includes(i))).pop()); return out; }

// ============================================================ your pick: choose a place for the next player to name. Three lives each
const used = i => GM.used.has(i);
function pickState() {
  const n = GM.ids.length, lives = GM.ids.map(() => 3), right = GM.ids.map(() => 0), out = GM.ids.map((_, w) => { const x = GM.log.get('x' + w); return x ? x[2] : Infinity; }), done = [], seen = new Set(); let c = 0;
  for (let k = 0; ; k++) {
    const alive = w => lives[w] > 0 && out[w] > k, from = (w, j0) => { for (let j = j0; j < n + j0; j++) if (alive((w + j) % n)) return (w + j) % n; return -1; }; if (GM.ids.filter((_, w) => alive(w)).length < 2 || seen.size >= GM.items.length) return { k, over: true, lives, right, done, seen, out };
    c = from(c, 0); const nm = from(c, 1), p = GM.log.get('p' + k); if (!p || seen.has(p[2])) return { k, phase: 'choose', turn: c, to: nm, lives, right, done, seen, out }; const e = GM.log.get('n' + k); if (!e) return { k, phase: 'name', turn: nm, by: c, f: p[2], lives, right, done, seen, out };
    seen.add(p[2]); if (e[2]) right[nm]++; else lives[nm]--; done.push([p[2], nm, e[2]]); c = nm;
  }
}
function pickFollow() {
  const s = pickState(); GM.used = s.seen; GM.lives = s.lives.map((l, w) => s.out[w] <= s.k ? 0 : l); GM.pts = s.right; Q.state = new Map(); Q.missed = []; for (const [i, w, ok] of s.done) { Q.state.set(GM.items[i], ok ? 4 + w : GREY); if (!ok) Q.missed.push(GM.items[i]); } if (GM.over) { showEnd(); return; }
  const was = GM.k + GM.phase, last = s.done[s.k - 1]; if (GM.k >= 0 && s.k > GM.k && last && !GM.step) {      // show how the last one went, then go on
    const f = GM.items[last[0]], p = GM.who[last[1]]; GM.step = true; GM.k = s.k; GM.phase = ''; Q.lock = true; Q.cur = Q.peek = null; flashHud(last[2] ? 'ok' : 'bad'); ask1(f.name, p === ME ? '' : p.n, last[2] ? 'ok' : 'bad'); if (last[2]) tag(f, p); else tag(f, p, 'Missed'); GM.turn = null; strip(); later(last[2] ? 900 : 1500, () => { GM.step = false; pickFollow([]); }); return;
  }
  if (GM.step) return; if (s.over) { gameOver(); return; } if (was === s.k + s.phase && GM.turn === s.turn) { strip(); return; }
  Object.assign(GM, { k: s.k, phase: s.phase, turn: s.turn, to: s.to, at: Date.now(), see: '' }); const mine = s.turn === meNo(), typing = s.phase === 'name' && mine; Q.tries = 0; Q.lock = !mine; Q.mode = typing ? 'type' : 'click'; Q.cur = s.phase === 'name' ? GM.items[s.f] : null; Q.peek = s.phase === 'name' && !mine ? Q.cur : null; $('#typebar').classList.toggle('hidden', !typing); answer.value = ''; if (typing) answer.focus(); else answer.blur();
  $('#qcount').textContent = ''; $('#qprog').style.width = s.seen.size / GM.items.length * 100 + '%'; pickAsk(); strip(); refitQuiz(); if (Q.cur) bringIntoView(Q.cur, null);
}
function pickAsk() { const mine = GM.turn === meNo(), n = GM.who[GM.turn].n; if (GM.phase === 'choose') ask1(mine ? 'Pick one for ' + GM.who[GM.to].n : n + ' is picking', mine ? 'Tap the map' : GM.to === meNo() ? 'For you' : 'For ' + GM.who[GM.to].n, mine ? '' : 'theirs'); else ask1(mine ? 'Name it' : GM.see || n + ' is naming it', mine ? setLabel(Q.set, true) : GM.see ? n : '', mine ? '' : 'theirs'); }
// too slow: a random place, or a miss. If that phone is silent, the first of the others does it a little later
function pickTick(left) { if (GM.step || !GM.phase) return; const mine = GM.turn === meNo(), first = everyone().filter(id => GM.ids.includes(id) && id !== GM.ids[GM.turn])[0] === LC.id; if (!(mine ? left <= 0 : first && left <= -4)) return; if (GM.phase === 'choose') { const open = GM.items.map((_, i) => i).filter(i => !used(i)); act(['p', GM.k, open[Math.random() * open.length | 0], meNo()]); } else act(['n', GM.k, 0, meNo()]); }

// ============================================================ versus: everyone plays when it suits them, then compare on the map
function playVersus(g, a, pals) { if (!aboutOk(a)) return; startGame({ g, m: 'versus', a, who: [LC.id, ...pals.map(p => p.id)].slice(0, 8), mine: true }); }
async function showVersus(g, a, pals) { if (!aboutOk(a)) return; let rows; try { await server(); rows = await ask(sb.rpc('game_results', { g })); } catch (e) { toast(errText(e)); return; } if (!rows.some(r => r.id === LC.id)) return; saw(g, rows); await startGame({ g, m: 'versus', a, who: [LC.id, ...pals.map(p => p.id)].slice(0, 8), view: true }); if (GM.on && GM.g === g) addRows(rows); }
// the results are in, maybe also of someone this phone did not know took part
function addRows(rows) { GM.res = rows; for (const r of rows) if (!GM.ids.includes(r.id) && GM.ids.length < 8) { const p = person(r.id); if (!p.n) p.n = r.nick; GM.ids.push(r.id); GM.who.push(p); COL.q[3 + GM.ids.length] = COL.qd[3 + GM.ids.length] = p.c; } }
finishQuiz = function () {
  if (!GM.on) { finishPlain(); return; } clearInterval(Q.timer); GM.ms = Math.round(now() - Q.t0); Q.cur = null; answer.blur(); $('#typebar').classList.add('hidden'); const g = GM.g, res = GM.items.map(f => Math.min(3, Q.state.get(f) || 0)).join(''), score = Math.round(Q.score / GM.items.length * 100);
  GM.res = [{ id: LC.id, score, ms: GM.ms, res }]; LC.due = [...(LC.due || []), GM.mine ? ['finish_versus', { g, score, ms: GM.ms, res }] : ['send_versus', { g, about: GM.a, who: GM.ids.filter(id => id !== LC.id), score, ms: GM.ms, res }]].slice(-20); saveLC(); say(score + '%'); versusEnd();
  sendDue().then(() => ask(sb.rpc('game_results', { g }))).then(rows => { if (rows.length) saw(g, rows); if (GM.on && GM.g === g && rows.length) { addRows(rows); versusEnd(); } pulse(true); }).catch(e => { if (GM.on && GM.g === g) toast(errText(e) === 'No connection' ? 'Sent when you are online' : errText(e)); });
};
// results wait on this phone until the server has them
let sending = null; function sendDue() { return sending || (sending = (async () => { await server(); while (LC.due && LC.due.length) { const d = LC.due[0]; try { await ask(sb.rpc(d[0], d[1])); } catch (e) { if (errText(e) === 'No connection' || e.status === 429) throw e; } LC.due = LC.due.filter(x => x !== d); saveLC(); } })().finally(() => { sending = null; })); }
function versusEnd() {
  const n = GM.items.length, row = id => (GM.res || []).find(r => r.id === id && typeof r.res === 'string' && r.res.length === n), me = row(LC.id); if (!me) return; const done = GM.who.filter(p => p !== ME && row(p.id)); if (!done.includes(GM.vs)) GM.vs = done[0] || null; const p = GM.vs, r = p && row(p.id), w = p ? GM.who.indexOf(p) : 0;
  GM.over = true; Q.mode = 'click'; Q.cur = null; Q.lock = true; clearInterval(Q.timer); placeName(); const sets = p ? { both: [], me: [], them: [], none: [] } : { me: [], none: [] };
  GM.items.forEach((f, i) => { const a = me.res[i] === '0', b = r && r.res[i] === '0', k = !p ? (a ? 'me' : 'none') : a ? (b ? 'both' : 'me') : b ? 'them' : 'none'; sets[k].push(f); Q.state.set(f, k === 'both' ? 0 : k === 'me' ? 4 + meNo() : k === 'them' ? 4 + w : GREY); });
  let b = $('#gmap'); if (!b) { b = el('div', 'glass gmap'); b.id = 'gmap'; document.body.append(b); } GM.only = null; const top = Math.max(...GM.who.map(q => row(q.id) ? row(q.id).score : -1)), duel = el('div', 'gduel' + (GM.who.length > 2 ? ' many' : ''));
  for (const q of GM.who.slice().sort((x, y) => (y === ME) - (x === ME))) { const d = row(q.id), s = el(q === ME || !d ? 'span' : 'button', (d && d.score === top ? 'win' : '') + (q === p && done.length > 1 ? ' vs' : '') + (d ? '' : ' wait')); s.append(face(q), el('b', '', d ? d.score + '%' : '…'), el('small', '', d ? fmtTime(d.ms) : 'Not yet')); if (s.tagName === 'BUTTON') s.addEventListener('click', () => { GM.vs = q; versusEnd(); }); duel.append(s); }
  const leg = el('div', 'gleg'), names = el('div', 'gnames'), list = l => { names.textContent = l.slice(0, 60).map(f => f.name).join(', ') + (l.length > 60 ? '…' : ''); }; leg.style.gridTemplateColumns = 'repeat(' + Object.keys(sets).length + ', 1fr)';
  for (const [k, t, c] of [['both', 'Both', COL.q[0]], ['me', p ? 'Only you' : 'Right', ME.c], ['them', p ? 'Only ' + p.n : '', p ? p.c : ''], ['none', p ? 'Neither' : 'Missed', COL.q[GREY]]]) { if (!sets[k]) continue; const x = el('button'), d = el('i'); d.style.background = c; x.append(d, el('b', '', sets[k].length), el('small', '', t)); x.addEventListener('click', () => { const on = x.classList.toggle('on'); for (const y of leg.children) if (y !== x) y.classList.remove('on'); GM.only = on ? new Set(sets[k]) : null; list(on ? sets[k] : []); request(); }); leg.append(x); }
  const btns = el('div', 'rrow'), d = el('button', 'btn', 'Done'), a = el('button', 'btn primary', 'Again'); d.addEventListener('click', () => endQuiz()); a.addEventListener('click', () => { const m = { g: crypto.randomUUID(), m: 'versus', a: again(GM.a), who: [LC.id, ...GM.ids.filter(id => id !== LC.id && friendOf(id))] }; if (m.who.length > 1) startGame(m); else endQuiz(); }); btns.append(d, a); b.replaceChildren(duel, leg, names, btns); refitQuiz(); request();
}
const colorPlain = fillColor; fillColor = function (f, role, t) { const c = colorPlain(f, role, t); return GM.on && GM.only && Q.state.has(f) && !GM.only.has(f) && c.startsWith('#') ? mix(c, '#9fb6a6', .75) : c; };

// ============================================================ how it ended
function placeName() { ask1(S.view.title, setLabel(S.set)); $('#qcount').textContent = $('#qtime').textContent = ''; $('#qprog').style.width = '0'; }
function gameOver() {
  if (GM.over) return; GM.over = true; GM.turn = null; Q.cur = null; Q.peek = null; Q.lock = true; clearInterval(Q.timer); clearTimeout(hold); answer.blur(); answer.value = ''; $('#typebar').classList.add('hidden'); if (Q.mode === 'free') Q.mode = 'click'; else if (GM.mode === 'pick') Q.mode = 'type'; for (const f of GM.items) if (Q.state.get(f) === FRONT) Q.state.delete(f); placeName(); strip(); refitQuiz(); showEnd();
  later(2500 + 1500 * Math.max(0, everyone().filter(id => GM.ids.includes(id)).indexOf(LC.id)), saveGame);
}
function saveGame() { if (GM.saved || !GM.over || !live()) return; GM.saved = true; sb.rpc('save_game', { g: GM.g, kind: GM.mode, about: GM.a, who: GM.ids, scores: GM.mode === 'pick' ? GM.lives : GM.pts }).then(() => { }, () => { }); }
// the usual result card with the players on top; drawn again if a late message changes the score
function showEnd() {
  strip();
  const n = GM.items.length, m = GM.mode, open = GM.items.filter(f => !Q.state.has(f)), list = m === 'race' || m === 'borders' ? open : Q.missed; let h = $('#gHead'); if (h) h.remove(); h = el('div'); h.id = 'gHead'; $('#rScore').before(h); $('#rMissed').replaceChildren(); $('#rScore').textContent = m === 'coop' ? Math.round(Q.score / n * 100) + '%' : ''; $('#rMeta').textContent = (m === 'race' || m === 'borders') && open.length ? 'Nobody got ' + open.length : '';
  if (m === 'coop') { h.className = 'gteam'; GM.who.forEach((p, i) => { const s = el('span'); s.append(face(p, 'big'), el('b', '', GM.pts[i])); h.append(s); }); } else h.append(podOf(GM.who.map((p, i) => ({ p, v: m === 'pick' ? GM.lives[i] + GM.pts[i] / 1000 : GM.pts[i], show: m === 'pick' ? hearts(GM.lives[i], false) : el('b', '', GM.pts[i]) }))));
  showMisses(list); $('#rFix').classList.toggle('hidden', !list.length || m === 'race' || m === 'borders'); $('#rAgain').textContent = 'Again'; $('#rAgain').classList.add('primary'); if (!Q.peek) later(450, () => { if (GM.over && !Q.peek) $('#result').classList.remove('hidden'); });
}
function podOf(list) {
  list.sort((a, b) => b.v - a.v); const place = x => list.filter(y => y.v > x.v).length + 1, box = el('div'), pod = el('div', 'npod'); (list.length > 2 ? [1, 0, 2] : [0, 1]).filter(i => list[i]).forEach(i => { const x = list[i], s = el('div', 'p' + (place(x) - 1)); s.append(face(x.p, 'big'), nameOf(x.p, 'small'), x.show, el('i', 'step', place(x))); pod.append(s); }); box.append(pod);
  list.slice(3).forEach(x => { const r = el('p', 'nrest'); r.append(el('span', '', place(x)), face(x.p), nameOf(x.p, 'span'), x.show); box.append(r); }); return box;
}
endQuiz = function (quick) {
  if (GM.on) {
    const room = live() && !GM.keep; if (live() && GM.over) saveGame(); for (const t of GM.t) clearTimeout(t); clearTimeout(hold); document.body.classList.remove('game', 'g-' + GM.mode); Object.assign(GM, { on: false, go: false, over: false, view: false, only: null, vs: null, first: null, step: false, phase: '' }); for (const s of ['#gwho', '#gmap', '#gHead']) { const x = $(s); if (x) x.remove(); } for (const t of document.querySelectorAll('.gtag')) t.remove();
    $('#skip').classList.remove('hidden'); $('#typebar').classList.remove('theirs'); $('#result').classList.add('hidden'); COL.q = COL.q.slice(0, 4); COL.qd = COL.qd.slice(0, 4); refreshItems(); if (room) { leaveRoom(); setTimeout(() => pulse(true), 400); }
  }
  endPlain(quick);
};
$('#rAgain').addEventListener('click', e => { if (!GM.on) return; e.stopImmediatePropagation(); const a = again(GM.a), m = GM.mode; saveGame(); if (RM && RM.up && RM.here.size > 1) { hostStart(m, a); return; } endQuiz(); if (FM.with.every(isHere)) startMode(m, a.w); }, true);

// ============================================================ keeping up with the others (called from live.js)
// news from the friends list: an invitation on top of whatever is open, and rows that follow who is here
const nope = new Set();
function friendNews() {
  if (FM.on && !Q.on && !ST.on && !S.anim && FM.sig !== String(FM.with.every(isHere))) renderSheet(); const f = (LC.friends || []).find(r => r.ask && !nope.has(r.ask) && aboutOk(r.ask_about) && MODES[r.ask_about.m]), old = $('#finv');
  if (old && (!f || old._c !== f.ask)) old.remove(); if (!f || $('#finv') || Q.on || ST.on || RM || ASK || prep) return; const p = person(f.id), b = el('div', 'glass finv npage'), t = el('span', 'nn'), j = el('button', 'btn primary njoin', 'Join'); b.id = 'finv'; b._c = f.ask;
  t.append(nameOf(p), el('small', '', MODES[f.ask_about.m].n + ': ' + aboutText(f.ask_about))); j.addEventListener('click', () => joinQuiz(f.ask, p, f.ask_about)); b.append(face(p), t, j, button('fmini', 'close', 'Not now', () => { nope.add(f.ask); b.remove(); })); document.body.append(b); if (navigator.vibrate) navigator.vibrate(10); say(p.n + ' invites you, ' + MODES[f.ask_about.m].n);
}
function playRoom() { if (ASK) { ASK.draw(); if (!ASK.host && ASK.met && RM && RM.up && RM.here.size < 2) { const a = ASK; ASK = null; a.box.remove(); leaveRoom(); toast('The quiz was called off'); } else if (RM && RM.here.size > 1) ASK.met = true; } if (live() && !GM.over && GM.go) { if (GM.mode === 'coop' && !GM.step && coopTurn() !== GM.turn) { GM.at = Date.now(); Q.tries = 0; coopShow(); } else strip(); } }
function playGone(id) { const w = live() && !GM.over ? GM.ids.indexOf(id) : -1; if (w < 0) return; toast((person(id).n || 'Someone') + ' left'); if (GM.mode === 'pick') later(12000, () => { if (!everyone().includes(id) && everyone().filter(x => GM.ids.includes(x))[0] === LC.id) act(['x', w, Math.max(0, GM.k)]); }); }
// my own part, sent along when I am back on the line
const playMine = () => live() ? { g: GM.g, e: [...GM.log.values()] } : null;
function playHello(m) {
  if (ASK && ASK.host && ASK.a) { tell({ k: 'q-about', m: ASK.mode, a: ASK.a }); return; } if (!live()) return; if (m.q && m.q.g === GM.g) merge(m.q.e); if (!GM.ids.includes(m.id)) return; const g = GM.g, t0 = Date.now(), wait = Math.max(0, everyone().filter(id => id !== m.id).indexOf(LC.id)) * 700;
  setTimeout(() => { if (!live() || GM.g !== g || GM.told && GM.told.id === m.id && GM.told.t >= t0) return; tell({ k: 'q-state', to: m.id, g, m: GM.mode, a: GM.a, who: GM.ids, st: GM.st, ms: Date.now() - GM.t0, over: GM.over, e: [...GM.log.values()] }); }, wait);
}
function playHeard(m) {
  if (m.k === 'q-start') { const run = live() && !GM.over || prep; if (run && !(m.g > (prep ? prep.g : GM.g) && (prep || Date.now() - GM.t0 < 4000))) return; if (GM.on) { GM.keep = true; endQuiz(true); GM.keep = false; } startGame(m); return; }      // two people press Again at once: the higher number counts, on every phone
  if (m.k === 'q-about') { if (ASK && !ASK.host && !ASK.a && aboutOk(m.a) && MODES[m.m]) { ASK.a = m.a; ASK.mode = m.m; ASK.draw(); openAt(m.a.k, m.a.s); } return; }
  if (m.k === 'q-state') { if (m.to !== LC.id) { GM.told = { id: m.to, t: Date.now() }; return; } if (live() && m.g === GM.g) { merge(m.e); return; } if (m.over || !Array.isArray(m.who) || !m.who.includes(LC.id) || prep && prep.g === m.g) return; startGame(m, clamp(+m.ms || 0, 0, 36e5)); if (prep && Array.isArray(m.e)) prep.e.push(...m.e); return; }
  if (prep && m.g === prep.g) { if (m.k === 'q-ev' && Array.isArray(m.e)) prep.e.push(...m.e); return; } if (!live() || m.g !== GM.g) { if (m.k === 'q-ev') hello(); return; }
  if (m.k === 'q-ev') merge(m.e);
  if (m.k === 'q-see' && !GM.over && GM.turn != null && GM.ids[GM.turn] === m.id && !GM.step) { if (Number.isInteger(m.f) && GM.items[m.f]) { S.flash = { f: GM.items[m.f] }; S.flashUntil = now() + 650; tag(GM.items[m.f], GM.who[GM.turn]); request(); } if (typeof m.x === 'string') { GM.see = m.x.slice(0, 40); if (GM.mode === 'coop') coopShow(); else pickAsk(); } }
}
