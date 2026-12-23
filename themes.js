'use strict';
/* Orbis themes: Old atlas and Classroom, chosen in Settings (classic = no theme).
   A theme is a set of map colours (COL), pin colours (PC), drawing steps (TH, called from draw() in app.js) and a body class for themes.css.
   Speed rules: while the map moves a theme only fills flat colours, like the classic look. Shading is drawn once on spare
   canvases, a few milliseconds at a time, after the map has come to rest, and then only copied. Paper wear is a fixed page layer.
   The satellite globe keeps its natural colours, and quiz colours keep their meaning (white, yellow, orange, red), in every theme. */
const THEMES = (() => {
  // ---- neighbours never share a colour: walk the borders and take the first free one
  let tints = null;
  function tintIndex(f) {
    if (f.kind === 'cont') return f.i % 5;
    if (f.kind === 'region') return (f.i * 2 + (f.i >> 2)) % 5;
    if (!tints) {
      const near = D.countries.map(() => new Set());
      for (const [a, b] of D.sides.values()) if (a >= 0 && b >= 0 && a !== b) { near[a].add(b); near[b].add(a); }
      tints = [];
      D.countries.map((c, i) => i).sort((a, b) => near[b].size - near[a].size).forEach(i => {
        const used = new Set([...near[i]].map(j => tints[j])), free = [0, 1, 2, 3, 4].filter(x => !used.has(x));
        tints[i] = free.length ? free[i % Math.min(2, free.length)] : i % 5;
      });
    }
    return tints[f.i];
  }
  const tinted = role => role === 'child' || role === 'focus';

  // ---- shading kept on two spare canvases: along the coast (under the land) and inside the borders (over it)
  const make = () => { const cv = document.createElement('canvas'); return { cv, c: cv.getContext('2d') }; };
  let coast = null, inner = null, key = '', done = false, shownAt = 0, timer = 0;
  const moving = () => S.moving || S.live || S.anim || S.inertia || ptrs.size > 1;
  const keyOf = (sc, T) => { const k = sc.cam; return [k.lon, k.lat, k.k, k.x, k.y, T.s, T.tx, T.ty, S.W, S.H, S.view.key, S.set, D.fineVer, Q.on, S.sel ? S.sel.kind + S.sel.i : ''].join(); };
  function forget() { key = ''; done = false; clearTimeout(timer); }
  function size(l, scale) { const w = Math.round(S.W * scale), h = Math.round(S.H * scale); if (l.cv.width !== w || l.cv.height !== h) { l.cv.width = w; l.cv.height = h; } else { l.c.setTransform(1, 0, 0, 1, 0, 0); l.c.clearRect(0, 0, w, h); } }
  // steps(sc) lists small pieces of work; they run in slices so a touch is never kept waiting
  function shade(sc, T, steps) {
    const k = keyOf(sc, T);
    if (k === key) return;
    key = k; done = false; clearTimeout(timer);
    timer = setTimeout(() => {
      if (moving() || ST.on || key !== k) { key = ''; return; }
      const list = steps(sc, T); let i = 0;
      const slice = () => {
        if (key !== k || moving() || ST.on) { if (key === k) key = ''; return; }
        const t0 = now();
        while (i < list.length && now() - t0 < 6) list[i++]();
        if (i < list.length) { timer = setTimeout(slice, 0); return; }
        done = true; shownAt = now(); request();
      };
      slice();
    }, 60);
  }
  function show(c, l, t) {
    if (!done || !l || moving()) return;
    const a = clamp((now() - shownAt) / 160, 0, 1); if (a < 1) request();
    c.save(); c.setTransform(S.dpr, 0, 0, S.dpr, 0, 0); c.globalAlpha = a; c.drawImage(l.cv, 0, 0, S.W, S.H); c.restore();
  }
  const place = (l, T, scale) => { l.c.setTransform(scale * T.s, 0, 0, scale * T.s, scale * T.tx, scale * T.ty); l.c.lineJoin = 'round'; l.c.lineCap = 'round'; };

  // ---- letters set along a line of latitude, as map engravers do
  function sweep(c, sc, T, text, lon, lat, size, step, style) {
    const px = size * sc.cam.k * T.s; if (px < 7) return;
    c.font = style.font(px); c.fillStyle = style.col; c.textAlign = 'center'; c.textBaseline = 'middle';
    for (let i = 0; i < text.length; i++) {
      const l = lon + (i - (text.length - 1) / 2) * step / Math.cos(lat * RAD);
      if (text[i] === ' ' || d3.geoDistance([l, lat], [sc.cam.lon, sc.cam.lat]) > 1.3) continue;
      const a = sc.proj([l - .5, lat]), b = sc.proj([l + .5, lat]); if (!a || !b) continue;
      const x = (a[0] + b[0]) / 2 * T.s + T.tx, y = (a[1] + b[1]) / 2 * T.s + T.ty; if (x < -20 || y < -20 || x > S.W + 20 || y > S.H + 20) continue;
      c.save(); c.translate(x, y); c.rotate(Math.atan2(b[1] - a[1], b[0] - a[0])); c.fillText(text[i], 0, 0); c.restore();
    }
    c.textBaseline = 'alphabetic';
  }
  const oceans = (names, style) => (c, sc, T) => { if (Q.on || !S.view || S.view.lvl > 1) return; for (const n of names) sweep(c, sc, T, ...n, style); };
  const seaEverywhere = c => { if (S.view && S.view.lvl) { c.fillStyle = COL.sea; c.fillRect(0, 0, S.W, S.H); } };
  const blend = (a, b, t) => mix(a, b, t);

  // ============================================================ old atlas
  const WASH = ['#c9705c', '#c9a13a', '#6f9668', '#5f8a96', '#a9764a'], LAND = '#eadbb3', FLAT = WASH.map(w => blend(LAND, w, .3));
  let chart = null, hatch = null;
  function compass(c, x, y) {
    const r = 38; c.save(); c.translate(x, y); c.strokeStyle = '#4a3322'; c.lineWidth = .8;
    for (const q of [.62, .68]) { c.beginPath(); c.arc(0, 0, r * q, 0, 7); c.stroke(); }
    for (const [off, len, count] of [[22.5, .5, 8], [45, .72, 4], [0, 1, 4]]) for (let i = 0; i < count; i++) {
      c.save(); c.rotate((off + i * 360 / count) * RAD); const w = r * len * .17;
      for (const [s, col] of [[1, '#4a3322'], [-1, off ? '#f1e3bd' : '#b0503c']]) { c.beginPath(); c.moveTo(0, -r * len); c.lineTo(s * w, -w); c.lineTo(0, 0); c.closePath(); c.fillStyle = col; c.fill(); c.stroke(); }
      c.restore();
    }
    c.fillStyle = '#4a3322'; c.font = '14px "IM Fell English", Georgia, serif'; c.textAlign = 'center'; c.fillText('N', 0, -r * 1.12); c.restore();
  }
  // child and focus are only seen in a quiz: green land, so every quiz colour stands out on it
  const atlas = {
    color: '#e6d3a6',
    fonts: 'family=Alegreya:ital,wght@0,400..700;1,400..700&family=IM+Fell+English:ital@0;1',
    load: ['20px "IM Fell English"', 'italic 20px "IM Fell English"', '16px Alegreya', 'italic 16px Alegreya'],
    col: {
      space: '#e6d3a6', sea: '#cdd2b4', seaEdge: '#4a3322', grat: 'rgba(74,51,34,.26)', ctx: '#dcc896', near: '#e2cf9f', child: '#97ab7c', focus: '#97ab7c', sel: '#e0a94a',
      line: 'rgba(74,48,28,.8)', line2: 'rgba(74,48,28,.5)', coast: '#3a2617', dot: '#f7edd0', dotRing: '#3a2617', box: '#3a2617', hi: '#3a2617',
      q: ['#fffaf0', '#f0c548', '#dd8436', '#b23a28'], qd: ['#4f9268', '#ebc04a', '#d27f35', '#b23a28'], wrong: '#b23a28'
    },
    pc: { guess: '#c23a26', real: '#4fa675', pal: '#3f7fa8', edge: '#fbf0d2', out: '#f2d488', word: '#fff6dc', halo: 'rgba(38,24,14,.85)', ring: '#3a2617', font: '"IM Fell English", Georgia, serif' },
    th: {
      still: true, satPaper: true,
      tint: (f, role) => tinted(role) ? FLAT[tintIndex(f)] : COL[role],
      back(c) {
        seaEverywhere(c);
        if (!S.view || S.view.lvl || Q.on) return;
        // sailing lines and compass, drawn once and then copied
        const W = Math.round(S.W * S.dpr), H = Math.round(S.H * S.dpr), k = W + 'x' + H + document.fonts.check('14px "IM Fell English"');
        if (!chart || chart.k !== k) {
          const cv = document.createElement('canvas'), g = cv.getContext('2d', { alpha: false }), x = 58, y = S.top + 14; cv.width = W; cv.height = H; g.scale(S.dpr, S.dpr);
          g.fillStyle = COL.space; g.fillRect(0, 0, S.W, S.H); g.strokeStyle = 'rgba(74,51,34,.2)'; g.lineWidth = .7; g.beginPath();
          for (let i = 0; i < 32; i++) { const a = i * Math.PI / 16; g.moveTo(x, y); g.lineTo(x + Math.cos(a) * 1300, y + Math.sin(a) * 1300); }
          g.stroke(); compass(g, x, y); chart = { k, cv };
        }
        c.save(); c.setTransform(1, 0, 0, 1, 0, 0); c.imageSmoothingEnabled = false; c.drawImage(chart.cv, 0, 0); c.restore();
      },
      // the globe's frame: a double ring with a light-and-dark degree scale
      sea(c, sc) {
        if (!sc.globe) return;
        const { x, y, k } = sc.cam; c.strokeStyle = '#3a2617'; c.lineWidth = 1.2;
        for (const r of [k + 3, k + 8]) { c.beginPath(); c.arc(x, y, r, 0, 7); c.stroke(); }
        c.lineWidth = 5; c.setLineDash([k * RAD * 5, k * RAD * 5]); c.beginPath(); c.arc(x, y, k + 5.5, 0, 7); c.stroke(); c.setLineDash([]);
      },
      under(c, sc, T, t) {
        if (moving()) return;
        shade(sc, T, (sc, T) => {
          coast = coast || make(); inner = inner || make(); size(coast, 1); size(inner, 1);
          const part = sc.parts[0], k = coast.c, i = inner.c, w = S.view.lvl > 1 ? 15 : S.view.lvl ? 10 : 7, list = [];
          if (!hatch) { const h = document.createElement('canvas'); h.width = 8; h.height = 6; const g = h.getContext('2d'); g.fillStyle = 'rgba(92,116,104,.24)'; g.fillRect(0, 0, 8, 6); g.fillStyle = 'rgba(58,42,28,.42)'; g.fillRect(0, 0, 8, 1); hatch = h; }
          if (part.lines[0]) list.push(() => { place(coast, T, 1); k.lineWidth = w / T.s; k.strokeStyle = '#000'; k.stroke(part.lines[0].path); },
            // engrave the finished band in one go instead of stroking the coast again
            () => { k.setTransform(1, 0, 0, 1, 0, 0); k.globalCompositeOperation = 'source-in'; k.fillStyle = k.createPattern(hatch, 'repeat'); k.fillRect(0, 0, S.W, S.H); k.globalCompositeOperation = 'source-over'; });
          if (!Q.on) for (const fl of part.fills) if (tinted(fl.role) && fl.f !== S.sel) list.push(() => {
            // a continent is made of its countries' shapes, so only its coast is followed
            const edge = fl.f.kind === 'cont' ? part.lines[0].path : fl.path;
            place(inner, T, 1); i.save(); i.clip(fl.path); i.strokeStyle = WASH[tintIndex(fl.f)];
            for (const [px, a] of S.view.lvl ? [[15, .2], [7, .34]] : [[9, .4]]) { i.globalAlpha = a; i.lineWidth = px / T.s; i.stroke(edge); }
            i.restore();
          });
          return list;
        });
        show(c, coast, t);
      },
      wash(c, t) { if (!Q.on) show(c, inner, t); },
      over: oceans([['Atlantic', -45, 33, .1, 4.6], ['Ocean', -41, 23, .1, 5], ['Pacific Ocean', -148, 6, .115, 6.4], ['Indian', 77, -14, .1, 6], ['Ocean', 78, -24, .1, 6], ['South', -14, -20, .075, 4], ['Atlantic', -14, -28, .075, 4]],
        { col: 'rgba(58,38,23,.72)', font: p => `italic ${p}px "IM Fell English", Georgia, serif` }),
      // the printed border scale round a map sheet
      after(c) {
        if (!S.view || !S.view.lvl) return;
        const W = S.W, H = S.H + 40; c.strokeStyle = '#3a2617'; c.lineWidth = 1; c.strokeRect(4.5, 4.5, W - 9, H); c.strokeRect(9.5, 9.5, W - 19, H);
        c.lineWidth = 5; c.setLineDash([26, 26]); c.strokeRect(7, 7, W - 14, H); c.setLineDash([]);
      }
    }
  };

  // ============================================================ classroom wall map
  const FLATS = ['#f2a08f', '#f7d05c', '#9cc27a', '#efae5d', '#c9a5c4'];
  const school = {
    color: '#f4c43c',
    fonts: 'family=Jost:wght@400..700&family=League+Gothic',
    load: ['20px "League Gothic"', '16px Jost'],
    col: {
      space: '#f4c43c', sea: '#a9dbe0', seaEdge: '#1f1e1c', grat: 'rgba(28,98,130,.35)', ctx: '#f4ead0', near: '#f4ead0', child: '#84b86c', focus: '#84b86c', sel: '#d63d2b',
      line: 'rgba(31,30,28,.85)', line2: 'rgba(31,30,28,.45)', coast: '#1c6282', dot: '#ffffff', dotRing: '#1f1e1c', box: '#1f1e1c', hi: '#1f1e1c',
      q: ['#ffffff', '#f7c62f', '#f08a34', '#d63d2b'], qd: ['#3a9150', '#f7c62f', '#f08a34', '#d63d2b'], wrong: '#d63d2b'
    },
    pc: { guess: '#e8432d', real: '#2f9a55', pal: '#2b72b8', out: '#f7d05c', ring: 'rgba(255,255,255,.35)', font: 'Jost, Futura, sans-serif' },
    th: {
      still: true,
      tint: (f, role) => tinted(role) ? FLATS[tintIndex(f)] : COL[role],
      back: seaEverywhere,
      under(c, sc, T, t) {
        if (moving()) return;
        shade(sc, T, (sc, T) => {
          coast = coast || make(); size(coast, 1);
          const line = sc.parts[0].lines[0], k = coast.c;
          return !line ? [] : (S.view.lvl ? [[20, '#bde4e6'], [10, '#d6f0ee']] : [[9, '#c4e8e8']]).map(([w, col]) => () => { place(coast, T, 1); k.strokeStyle = col; k.lineWidth = w / T.s; k.stroke(line.path); });
        });
        show(c, coast, t);
      },
      over: oceans([['ATLANTIC', -45, 33, .066, 4.9], ['OCEAN', -42, 24, .066, 5.2], ['PACIFIC OCEAN', -148, 6, .08, 7], ['INDIAN', 77, -14, .07, 6.4], ['OCEAN', 78, -23, .07, 6.4], ['SOUTH', -14, -20, .05, 4.2], ['ATLANTIC', -14, -27, .05, 4]],
        { col: '#1c6282', font: p => `600 ${p}px Jost, Futura, sans-serif` })
    }
  };
  return { atlas, school, forget };
})();

// ============================================================ switching
const CLASSIC = { col: { ...COL }, pc: { ...PC }, color: '#e6edf0' };
function setTheme(name) {
  const th = THEMES[name] && THEMES[name].col ? THEMES[name] : null;
  store.s.theme = th ? name : ''; THEMES.forget();
  Object.assign(COL, CLASSIC.col, th ? th.col : {}); Object.assign(PC, CLASSIC.pc, th ? th.pc : {});
  for (const k in TH) delete TH[k]; if (th) Object.assign(TH, th.th);
  for (const n of ['atlas', 'school']) document.body.classList.toggle('t-' + n, n === name);
  document.querySelector('meta[name="theme-color"]').content = (th || CLASSIC).color;
  for (const b of $('#thPick').children) b.classList.toggle('on', b.dataset.v === store.s.theme);
  const fit = () => { if (!S.view) return; layoutSheet(); if (ST.on || Q.on || S.anim) request(); else refit(); };
  fit();
  if (!th) return;
  // the lettering comes from Google Fonts the first time a theme is used; the service worker keeps it for offline use
  if (!document.getElementById('f-' + name)) {
    const l = document.createElement('link'); l.id = 'f-' + name; l.rel = 'stylesheet'; l.crossOrigin = 'anonymous'; l.referrerPolicy = 'no-referrer';
    l.href = 'https://fonts.googleapis.com/css2?' + th.fonts + '&display=swap';
    l.onload = () => Promise.all(th.load.map(f => document.fonts.load(f, 'Aé Ōł 0'))).then(() => { if (store.s.theme === name) fit(); }).catch(() => { });
    document.head.append(l);
  }
}
for (const b of $('#thPick').children) b.addEventListener('click', () => { if (b.dataset.v !== store.s.theme) { setTheme(b.dataset.v); store.save(); } });
setTheme(store.s.theme || '');
