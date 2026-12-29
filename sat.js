'use strict';
/* Orbis satellite globe: NASA Blue Marble tiles (shaded relief + sea depth) drawn on a sphere with WebGL.
   Uses the same camera as the vector globe (S.cam), so gestures and taps work unchanged. */
const SAT = (() => {
  const URL_ = 'https://gibs.earthdata.nasa.gov/wmts/epsg4326/best/BlueMarble_ShadedRelief_Bathymetry/default/500m/';
  const ZMAX = 7, SPAN0 = 288, KEEP = 72, PARALLEL = 6;
  const cv = $('#sat');
  let gl = null, loc = null, grids = {}, failed = false, clock = 0, active = 0;
  const tiles = new Map();          // "z/y/x" → { z, x, y, tex, state, used }

  function init() {
    if (gl || failed) return !!gl;
    gl = cv.getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true });
    if (!gl) { failed = true; return false; }
    const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
    const p = gl.createProgram();
    gl.attachShader(p, sh(gl.VERTEX_SHADER, `
      attribute vec2 a; uniform vec4 box, uv, cam; uniform vec2 lat0, size; varying vec2 t; varying float z;
      void main() {
        float l = box.x + a.x * box.z, p = box.y - a.y * box.w, cp = cos(p), sp = sin(p), cl = cos(l);
        z = lat0.x * sp + lat0.y * cp * cl;
        float x = cam.x + cam.z * cp * sin(l), y = cam.y - cam.z * (lat0.y * sp - lat0.x * cp * cl);
        t = uv.xy + a * uv.zw;
        gl_Position = vec4(x / size.x * 2.0 - 1.0, 1.0 - y / size.y * 2.0, 0.0, 1.0);
      }`));
    gl.attachShader(p, sh(gl.FRAGMENT_SHADER, `
      precision mediump float; uniform sampler2D img; varying vec2 t; varying float z;
      void main() {
        if (z < 0.0) discard;
        vec3 c = texture2D(img, t).rgb;
        c = pow(c, vec3(0.82)) * 1.08;                       // the originals are dark on a phone screen
        gl_FragColor = vec4(c * (0.72 + 0.28 * smoothstep(0.0, 0.35, z)), 1.0);
      }`));
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) { gl = null; failed = true; return false; }
    gl.useProgram(p);
    loc = { a: gl.getAttribLocation(p, 'a') };
    for (const n of ['box', 'uv', 'cam', 'lat0', 'size']) loc[n] = gl.getUniformLocation(p, n);
    grids = { 64: grid(64), 20: grid(20) };
    return true;
  }
  function grid(n) {
    const v = new Float32Array((n + 1) * (n + 1) * 2), ix = new Uint16Array(n * n * 6);
    let k = 0;
    for (let j = 0; j <= n; j++) for (let i = 0; i <= n; i++) { v[k++] = i / n; v[k++] = j / n; }
    k = 0;
    for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) { const q = j * (n + 1) + i; ix[k++] = q; ix[k++] = q + 1; ix[k++] = q + n + 1; ix[k++] = q + 1; ix[k++] = q + n + 2; ix[k++] = q + n + 1; }
    const vb = gl.createBuffer(), ib = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, vb); gl.bufferData(gl.ARRAY_BUFFER, v, gl.STATIC_DRAW);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, ix, gl.STATIC_DRAW);
    return { vb, ib, n: ix.length };
  }
  cv.addEventListener('webglcontextlost', e => { e.preventDefault(); gl = null; tiles.clear(); active = 0; });
  cv.addEventListener('webglcontextrestored', () => request());

  // ---- tiles: level z covers 288/2^z degrees per tile from the top-left corner (-180, 90)
  const spanOf = z => SPAN0 / Math.pow(2, z);
  function visible(z, x, y, v) {
    const s = spanOf(z), w = -180 + x * s, n = 90 - y * s;
    if (w >= 180 || n <= -90) return false;
    const e = Math.min(180, w + s), b = Math.max(-90, n - s);
    if (e - w > 100) return true;
    const c = [(w + e) / 2, (n + b) / 2];
    let r = 0;
    for (const p of [[w, n], [w, b], [w, c[1]]]) r = Math.max(r, d3.geoDistance(c, p));
    return d3.geoDistance(c, v.c) - r < v.r;
  }
  function collect(target, v) {
    let cur = [];
    for (const x of [0, 1]) if (visible(0, x, 0, v)) cur.push([0, x, 0]);
    const levels = [cur];
    for (let z = 1; z <= target; z++) {
      const next = [];
      for (const [, x, y] of cur) for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) if (visible(z, 2 * x + i, 2 * y + j, v)) next.push([z, 2 * x + i, 2 * y + j]);
      levels.push(cur = next);
    }
    return levels;
  }
  function tile(z, x, y, want) {
    const k = z + '/' + y + '/' + x;
    let t = tiles.get(k);
    if (t) { t.used = clock; if (t.state === 'bad' && now() - t.at > 8000) t.state = 'idle'; }
    else if (want) { t = { z, x, y, k, tex: null, state: 'idle', used: clock }; tiles.set(k, t); }
    if (t && want && t.state === 'idle' && active < PARALLEL) load(t);
    return t;
  }
  // Tiles that reach past the pole or past 180° are blank there, and the blank bleeds in as a dark smudge or seam: carry the last row and column on.
  function filled(t, im) {
    const s = spanOf(t.z), w = Math.round(Math.min(1, (180 - (-180 + t.x * s)) / s) * 512), h = Math.round(Math.min(1, (90 - t.y * s + 90) / s) * 512);
    if (w >= 512 && h >= 512) return im;
    const cv = document.createElement('canvas'), g = cv.getContext('2d'); cv.width = cv.height = 512; g.drawImage(im, 0, 0, 512, 512);
    if (w < 512) g.drawImage(cv, w - 2, 0, 1, 512, w - 1, 0, 513 - w, 512);
    if (h < 512) g.drawImage(cv, 0, h - 2, 512, 1, 0, h - 1, 512, 513 - h);
    return cv;
  }
  function load(t) {
    t.state = 'loading'; active++;
    const im = new Image(), g = gl;
    im.crossOrigin = 'anonymous';
    im.onload = () => {
      active--;
      if (gl !== g || !tiles.has(t.k)) return;
      const tex = gl.createTexture();
      gl.bindTexture(gl.TEXTURE_2D, tex);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, filled(t, im));
      gl.generateMipmap(gl.TEXTURE_2D);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      t.tex = tex; t.state = 'ready';
      request();
    };
    im.onerror = () => { active--; t.state = 'bad'; t.at = now(); request(); };
    im.src = URL_ + t.k + '.jpeg';
  }
  function trim() {
    if (tiles.size <= KEEP) return;
    const old = [...tiles.values()].filter(t => t.z > 0 && t.used < clock && t.state !== 'loading').sort((a, b) => a.used - b.used);
    for (const t of old.slice(0, tiles.size - KEEP)) { if (t.tex) gl.deleteTexture(t.tex); tiles.delete(t.k); }
  }

  function draw() {
    if (!init()) return false;
    clock++;
    const W = Math.round(S.W * S.dpr), H = Math.round(S.H * S.dpr), c = S.cam;
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    gl.viewport(0, 0, W, H);
    if (TH.satPaper) gl.clearColor(0, 0, 0, 0); else gl.clearColor(0.035, 0.06, 0.1, 1); gl.clear(gl.COLOR_BUFFER_BIT);
    const far = Math.hypot(Math.max(c.x, S.W - c.x), Math.max(c.y, S.H - c.y));
    const v = { c: [c.lon, c.lat], r: far >= c.k ? Math.PI / 2 : Math.asin(far / c.k) };
    const need = c.k * RAD * S.dpr * 0.8;       // texels per degree wanted
    let z = 0; while (z < ZMAX && 512 / spanOf(z) < need) z++;
    const levels = collect(z, v);
    for (const [a, x, y] of levels[0]) tile(a, x, y, true);
    for (const [a, x, y] of levels[z]) tile(a, x, y, true);
    const ready = t => t && t.state === 'ready';
    const full = levels[z].every(([a, x, y]) => ready(tiles.get(a + '/' + y + '/' + x)));
    gl.uniform4f(loc.cam, c.x, c.y, c.k, 0);
    gl.uniform2f(loc.lat0, Math.sin(c.lat * RAD), Math.cos(c.lat * RAD));
    gl.uniform2f(loc.size, S.W, S.H);
    let any = false;
    // coarse first, sharper on top, until everything sharp has arrived
    for (let q = full ? z : 0; q <= z; q++) {
      const g = grids[q < 2 ? 64 : 20];
      gl.bindBuffer(gl.ARRAY_BUFFER, g.vb); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, g.ib);
      gl.enableVertexAttribArray(loc.a); gl.vertexAttribPointer(loc.a, 2, gl.FLOAT, false, 0, 0);
      for (const [a, x, y] of levels[q]) {
        const t = tiles.get(a + '/' + y + '/' + x);
        if (!ready(t)) continue;
        any = true; t.used = clock;
        const s = spanOf(a), w = -180 + x * s, n = 90 - y * s, dw = Math.min(s, 180 - w), dh = Math.min(s, n + 90);
        gl.uniform4f(loc.box, wrap(w - c.lon) * RAD, n * RAD, dw * RAD, dh * RAD);
        const e = 0.5 / 512;
        gl.uniform4f(loc.uv, e, e, dw / s - 2 * e, dh / s - 2 * e);
        gl.bindTexture(gl.TEXTURE_2D, t.tex);
        gl.drawElements(gl.TRIANGLES, g.n, gl.UNSIGNED_SHORT, 0);
      }
    }
    trim();
    return any;
  }
  // fetch the whole-world levels once so the globe still works offline (the service worker keeps them)
  let warmed = false;
  function warm() {
    if (warmed || !navigator.serviceWorker || !navigator.serviceWorker.controller) return;
    warmed = true;
    const list = [];
    for (let z = 0; z <= 3; z++) { const s = spanOf(z); for (let y = 0; 90 - y * s > -90; y++) for (let x = 0; -180 + x * s < 180; x++) list.push(z + '/' + y + '/' + x); }
    const next = () => { const k = list.shift(); if (k) fetch(URL_ + k + '.jpeg').catch(() => { list.length = 0; }).then(() => setTimeout(next, 60)); };
    next();
  }
  return { draw, warm, tiles, get failed() { return failed; } };
})();
