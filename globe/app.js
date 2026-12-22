/* Lofi Forecast · World Weather — live browser globe prototype (private, local only).
   Draws the approved lofi globe live with WebGL, runs the eastward tour from global/make_global.py
   (globe orbit -> continents -> biggest cities -> holiday spots -> back), cream cards, MET Norway weather
   via the local server (/api/weather), full Temple Street playlist crossfaded (radio under the TV picture).
   URL options: ?t=SECONDS freeze the tour at a time; ?still=1 also freeze icons/sky; ?clean=1 hide controls. */
'use strict';
const W = 1920, H = 1080, FOCAL = 1900;
const Q = new URLSearchParams(location.search);
if (Q.get('clean')) document.body.classList.add('clean');

let PLACES = {};          // filled from /places.json
let CONTINENTS = {};
let PLACE_META = {};      // key -> {kind, continent}
let LOOP_T = 300;         // recomputed after tour build
let stops = [];
let camera = () => ({ c: [1,0,0], R: 410, cx: 960 });
const GLOBE_R = 410, CITY_R = 1700;
const NAVY = '#0e1b34', CREAM = '#f6edd8', AMBER = '#f3a83c', ORANGE = '#dd5a2e', TEAL = '#28968c';

let WX = {}, WXMETA = null;
const DASH = '–';
function wx(k) { return WX[k] || null; }
function fmtC(v) { return (v === null || v === undefined) ? DASH : Math.round(v) + '°'; }
function fmtF(v) { return (v === null || v === undefined) ? DASH : Math.round(v * 9 / 5 + 32) + '°'; }
function tempColour(v) {
  if (v === null || v === undefined) return NAVY;
  if (v <= 0) return '#3f7fd6';
  if (v <= 10) return '#2f9fd0';
  if (v <= 18) return '#1f9a86';
  if (v <= 25) return '#d99a1e';
  if (v <= 31) return '#e0702a';
  return '#d8412f';
}
function localTime(tz) {
  const d = new Date();
  const t = new Intl.DateTimeFormat('en-GB', { hour: '2-digit', minute: '2-digit', hour12: false, timeZone: tz }).format(d);
  const day = new Intl.DateTimeFormat('en-GB', { weekday: 'short', timeZone: tz }).format(d).toUpperCase();
  return [t, day];
}
async function loadWeather() {
  try {
    const r = await fetch('weather.json', { cache: 'no-store' });
    const j = await r.json();
    WX = j.places; WXMETA = j;
    const vals = Object.values(WX);
    const n = vals.filter(Boolean).length, st = vals.filter(p => p && p.stale).length;
    document.getElementById('status').textContent = 'MET Norway: ' + n + '/' + vals.length + ' cities' + (st ? ' (' + st + ' last good)' : '');
  } catch (e) {
    document.getElementById('status').textContent = 'Weather refresh failed; showing last good values';
  }
}

const rad = Math.PI / 180;
function vec(lat, lon) { const a = lat * rad, o = lon * rad; return [Math.cos(a) * Math.cos(o), Math.cos(a) * Math.sin(o), Math.sin(a)]; }
function dot(a, b) { return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]; }
function norm(a) { const l = Math.hypot(...a) || 1; return a.map(x => x / l); }
function cross(a, b) { return [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]; }
function slerp(a, b, s) {
  const om = Math.acos(Math.max(-1, Math.min(1, dot(a, b))));
  if (om < 1e-6) return a;
  return a.map((x, i) => (Math.sin((1 - s) * om) * x + Math.sin(s * om) * b[i]) / Math.sin(om));
}
function pchipSlopes(t, y) {
  const n = t.length, h = [], dl = [], m = new Array(n).fill(0);
  for (let k = 0; k < n - 1; k++) { h.push(t[k + 1] - t[k]); dl.push((y[k + 1] - y[k]) / h[k]); }
  for (let k = 1; k < n - 1; k++) {
    if (dl[k - 1] * dl[k] <= 0) m[k] = 0;
    else { const w1 = 2 * h[k] + h[k - 1], w2 = h[k] + 2 * h[k - 1]; m[k] = (w1 + w2) / (w1 / dl[k - 1] + w2 / dl[k]); }
  }
  m[0] = dl[0]; m[n - 1] = dl[n - 2];
  return m;
}
function pchipEval(t, Y, M, x, j) {
  let k = 0; while (k < t.length - 2 && t[k + 1] < x) k++;
  const h = t[k + 1] - t[k], s = (x - t[k]) / h;
  const h00 = 2 * s ** 3 - 3 * s ** 2 + 1, h10 = s ** 3 - 2 * s ** 2 + s, h01 = -2 * s ** 3 + 3 * s ** 2, h11 = s ** 3 - s ** 2;
  return h00 * Y[k][j] + h10 * h * M[k] + h01 * Y[k + 1][j] + h11 * h * M[k + 1];
}
const G_HOLD = 18;
const HOLD_CITY = 7.2;
const HOLD_CONT = 11.5;
function travel(a, b, Ra, Rb) {
  const th = Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) / rad;
  return 2.4 + 2.6 * th / 90 + 0.9 * Math.abs(Math.log(Ra / Rb));
}
let REGIONAL = null;      // tour-regional.json (BBC-style boards); null = classic 216-place tour
// Highlight timing for a 15 s board: rows finish arriving by ~2.8 s, then one city every 2.7 s,
// so all four rows are highlighted once before the card leaves (the old 4.2 s / 5.0 s timing was for 48 s).
const BOARD_SWEEP0 = 3.1, BOARD_SWEEP_STEP = 2.7;
const HOLD_BOARD = 15.0;   // v3 (21 Dec 2026): Avi asked for 15 s per regional board (was 48 s); ?hold=S overrides
const BOARD_R = { asia: 640, oceania: 600, namerica: 640, samerica: 640, africa: 640, europe: 760 };
function centroid(keys) {
  const ps = keys.map(k => PLACES[k]).filter(Boolean);
  const v = [0, 0, 0];
  for (const p of ps) { const u = vec(p[2], p[3]); for (let j = 0; j < 3; j++) v[j] += u[j]; }
  const n = norm(v);
  return [Math.asin(n[2]) / rad, Math.atan2(n[1], n[0]) / rad];
}
function buildTour(doc, regional) {
  REGIONAL = regional || null;
  PLACES = {};
  PLACE_META = {};
  for (const p of doc.places) {
    PLACES[p.key] = [p.name, p.sub, p.lat, p.lon, p.tz];
    PLACE_META[p.key] = { kind: p.kind, continent: p.continent };
  }
  CONTINENTS = {};
  for (const [k, c] of Object.entries(doc.continents)) {
    CONTINENTS[k] = [c.name, c.lat, c.lon, c.R, c.reps];
  }
  stops.length = 0;
  if (REGIONAL) {
    const boards = REGIONAL.boards.filter(b => b.cities.every(k => PLACES[k]));
    const perCont = {};
    for (const b of boards) perCont[b.continent] = (perCont[b.continent] || 0) + 1;
    const seen = {};
    boards.forEach((b, i) => {
      const c = CONTINENTS[b.continent];
      seen[b.continent] = (seen[b.continent] || 0) + 1;
      const [la, lo] = centroid(b.cities);
      // regional framing: keep the whole continent readable, never the old close-up zoom
      const R = b.R || BOARD_R[b.continent] || 640;
      stops.push({ kind: 'board', key: b.continent + '-' + seen[b.continent], cont: b.continent, name: c[0], title: b.title,
        lat: la + (b.dlat || 0), lon: lo + (b.dlon || 0), R, cx: b.cx || 640, drift: b.drift || 8.0, reps: b.cities.slice(0, 4),
        bidx: seen[b.continent], bn: perCont[b.continent], hold: b.hold || (Q.has('hold') ? parseFloat(Q.get('hold')) : 0), labels: b.labels || {}, idx: doc.tour_continents.indexOf(b.continent) + 1, n: doc.tour_continents.length, i });
    });
  } else {
  const cityCounts = {};
  for (const step of doc.tour) {
    if (step.kind === 'continent') {
      const [name, la, lo, R, reps] = CONTINENTS[step.key];
      const idx = doc.tour_continents.indexOf(step.key) + 1;
      stops.push({ kind: 'continent', key: step.key, name, lat: la, lon: lo, R, cx: 640, w: HOLD_CONT / HOLD_CITY, drift: 2.0, idx, n: doc.tour_continents.length, reps });
    } else {
      const p = PLACES[step.key];
      if (!p) continue;
      const cont = PLACE_META[step.key].continent;
      cityCounts[cont] = (cityCounts[cont] || 0) + 1;
      const idx = cityCounts[cont];
      stops.push({ kind: 'city', key: step.key, name: p[0], lat: p[2], lon: p[3], R: CITY_R, cx: 700, w: 1.0, drift: 0.8, idx, n: 0, placeKind: PLACE_META[step.key].kind });
    }
  }
  // fill n for city stops within continent groups
  const contTotals = {};
  for (const s of stops) if (s.kind === 'city') contTotals[PLACE_META[s.key].continent] = (contTotals[PLACE_META[s.key].continent] || 0) + 1;
  for (const s of stops) if (s.kind === 'city') s.n = contTotals[PLACE_META[s.key].continent];
  }

  const cGA = vec(6, 78), cGS = vec(12, 89), cGD = vec(17, 100);
  const centers = stops.map(s => vec(s.lat, s.lon));
  const D = [travel(cGD, centers[0], GLOBE_R, stops[0].R) + 0.6];
  for (let i = 0; i < stops.length - 1; i++) D.push(travel(centers[i], centers[i + 1], stops[i].R, stops[i + 1].R));
  D.push(travel(centers[centers.length - 1], cGA, stops[stops.length - 1].R, GLOBE_R) + 0.6);
  const holdOf = s => s.kind === 'board' ? (s.hold || HOLD_BOARD) : s.kind === 'continent' ? HOLD_CONT : HOLD_CITY;
  const holdSum = stops.reduce((a, s) => a + holdOf(s), 0);
  LOOP_T = G_HOLD + D.reduce((a, b) => a + b, 0) + holdSum;
  const kf = [];
  function mid(t, dur, ca, cb, Ra, Rb, cxa, cxb) {
    for (const s of [0.3, 0.7]) kf.push([t + dur * s, slerp(ca, cb, s * s * (3 - 2 * s)), Math.exp(Math.log(Ra) + (Math.log(Rb) - Math.log(Ra)) * s), cxa + (cxb - cxa) * s]);
  }
  let tt = G_HOLD / 2;
  kf.push([0, cGS, GLOBE_R, 960]); kf.push([tt, cGD, GLOBE_R, 960]);
  let prevC = cGD, prevR = GLOBE_R, prevX = 960;
  stops.forEach((s, i) => {
    const ca = vec(s.lat, s.lon - s.drift / 2), cd = vec(s.lat, s.lon + s.drift / 2);
    mid(tt, D[i], prevC, ca, prevR, s.R, prevX, s.cx); tt += D[i];
    const hold = holdOf(s);
    s.ta = tt; s.td = tt + hold;
    kf.push([tt, ca, s.R, s.cx]); kf.push([tt + hold, cd, s.R * 1.05, s.cx]); tt += hold;
    prevC = cd; prevR = s.R * 1.05; prevX = s.cx;
  });
  mid(tt, D[D.length - 1], prevC, cGA, prevR, GLOBE_R, prevX, 960); tt += D[D.length - 1];
  kf.push([tt, cGA, GLOBE_R, 960]);
  let ts = kf.map(k => k[0]);
  let Y = kf.map(k => [...k[1], Math.log(k[2]), k[3]]);
  ts = [...ts.slice(-5).map(x => x - LOOP_T), ...ts, ...ts.slice(0, 6).map(x => x + LOOP_T)];
  Y = [...Y.slice(-5), ...Y, ...Y.slice(0, 6)];
  const MT = [0, 1, 2, 3, 4].map(j => pchipSlopes(ts, Y.map(r => r[j])));
  camera = function(t) {
    t = ((t % LOOP_T) + LOOP_T) % LOOP_T;
    const v = [0, 1, 2, 3, 4].map(j => pchipEval(ts, Y, MT[j], t, j));
    return { c: norm(v.slice(0, 3)), R: Math.exp(v[3]), cx: v[4] };
  };
  window.__stops = stops.map(s => ({ key: s.key, kind: s.kind, reps: s.reps || null, title: s.title || null, placeKind: s.placeKind || null, ta: +s.ta.toFixed(2), td: +s.td.toFixed(2) }));
  window.__loopT = LOOP_T;
  window.__placeCount = Object.keys(PLACES).length;
}

const glc = document.getElementById('gl');
const gl = glc.getContext('webgl', { alpha: true, premultipliedAlpha: false, antialias: true });
const VS = 'attribute vec2 p; varying vec2 v; void main(){ v = p; gl_Position = vec4(p, 0.0, 1.0); }';
const FS = [
'precision highp float;',
'varying vec2 v;',
'uniform sampler2D tex;',
'uniform vec3 right, up, fwd, L;',
'uniform float dist, bob, cxpx;',
'void main(){',
'  float px = (v.x * 0.5 + 0.5) * 1920.0;',
'  float py = (0.5 - v.y * 0.5) * 1080.0;',
'  float nx = (px - cxpx) / 1900.0, ny = -(py - 540.0 - bob) / 1900.0;',
'  vec3 d = normalize(fwd + right * nx + up * ny);',
'  vec3 o = -fwd * dist;',
'  float b = dot(o, d);',
'  float cc = dot(o, o) - 1.0;',
'  float disc = b * b - cc;',
'  float R = 1900.0 / sqrt(dist * dist - 1.0);',
'  vec2 ctr = vec2(cxpx, 540.0 + bob);',
'  float rr = length(vec2(px, py) - ctr);',
'  float dd = rr - R;',
'  float outr = clamp(min(dd + 0.5, 2.6 - dd), 0.0, 1.0) * 0.55 + exp(-max(dd, 0.0) / 7.0) * 0.10;',
'  if (dd < -1.0) outr = 0.0;',
'  if (disc < 0.0) { gl_FragColor = vec4(0.965, 0.929, 0.847, outr); return; }',
'  float t = -b - sqrt(disc);',
'  vec3 p = o + d * t;',
'  float lat = asin(clamp(p.z, -1.0, 1.0));',
'  float lon = atan(p.y, p.x);',
'  vec3 col = texture2D(tex, vec2(lon / 6.2831853 + 0.5, 0.5 - lat / 3.14159265)).rgb;',
'  float lam = clamp(dot(p, L), 0.0, 1.0);',
'  float band = 0.80 + 0.22 * smoothstep(0.18, 0.34, lam);',
'  col *= band;',
'  vec3 Hv = normalize(L - fwd);',
'  float nh = clamp(dot(p, Hv), 0.0, 1.0);',
'  col += smoothstep(0.965, 0.985, nh) * 0.16 * vec3(1.0, 0.95, 0.85);',
'  float limb = max(2.0, min(5.0, R / 140.0));',
'  float ring = clamp(rr - (R - limb) + 0.5, 0.0, 1.0);',
'  col = mix(col, vec3(0.055, 0.106, 0.204), ring);',
'  float aa = clamp(R - rr + 0.5, 0.0, 1.0);',
'  vec3 rgb = mix(vec3(0.965, 0.929, 0.847), col, aa);',
'  float alpha = max(aa, outr * (1.0 - aa));',
'  gl_FragColor = vec4(rgb, alpha);',
'}'].join('\n');
function sh(type, src) { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) console.error(gl.getShaderInfoLog(s)); return s; }
let prog = null, texOK = false;
if (gl) {
  prog = gl.createProgram(); gl.attachShader(prog, sh(gl.VERTEX_SHADER, VS)); gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, FS)); gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) console.error(gl.getProgramInfoLog(prog));
  gl.useProgram(prog);
  const buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(prog, 'p'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  const img = new Image();
  img.onload = () => {
    const tx = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, tx);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGB, gl.RGB, gl.UNSIGNED_BYTE, img);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR_MIPMAP_LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.generateMipmap(gl.TEXTURE_2D);
    texOK = true;
  };
  img.src = 'assets/lofi-texture.jpg';
}
const U = n => gl.getUniformLocation(prog, n);
function basis(c) {
  const fwd = [-c[0], -c[1], -c[2]];
  let right = cross(fwd, [0, 0, 1]);
  if (Math.hypot(...right) < 1e-6) right = [0, 1, 0];
  right = norm(right);
  const up = norm(cross(right, fwd));
  return { fwd, right, up };
}
function project(cam, lat, lon, cy) {
  const p = vec(lat, lon), { fwd, right, up } = basis(cam.c);
  const dist = Math.sqrt((FOCAL / cam.R) ** 2 + 1);
  const o = fwd.map(x => -x * dist);
  const facing = dot(p, norm(o));   // >0 when the point faces the camera
  const rel = [p[0] - o[0], p[1] - o[1], p[2] - o[2]];
  const z = dot(rel, fwd); if (z <= 0) return null;
  const x = cam.cx + FOCAL * dot(rel, right) / z, y = cy - FOCAL * dot(rel, up) / z;
  return [x, y, facing];
}
function drawGlobe(cam, bob) {
  if (!gl || !texOK) return;
  gl.viewport(0, 0, W, H); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  const { fwd, right, up } = basis(cam.c);
  const dist = Math.sqrt((FOCAL / cam.R) ** 2 + 1);
  gl.uniform3fv(U('right'), right); gl.uniform3fv(U('up'), up); gl.uniform3fv(U('fwd'), fwd);
  const L = norm([0, 1, 2].map(i => -fwd[i] - right[i] * 0.45 + up[i] * 0.5));
  gl.uniform3fv(U('L'), L);
  gl.uniform1f(U('dist'), dist); gl.uniform1f(U('bob'), bob); gl.uniform1f(U('cxpx'), cam.cx);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

const sky = document.getElementById('sky').getContext('2d');
const rng = (s => () => { s = (s * 16807) % 2147483647; return s / 2147483647; })(7);
const stars = Array.from({ length: 90 }, () => [rng() * W, rng() * H, 0.6 + rng() * 1.6, 0.2 + rng() * 0.5]);
function puff(g, x, y, s, a) {
  g.save(); g.globalAlpha = a; g.translate(x, y); g.scale(s, s);
  g.fillStyle = '#f3ead6';
  g.beginPath();
  g.arc(-34, 8, 22, 0, 7); g.arc(-8, -8, 30, 0, 7); g.arc(24, 0, 24, 0, 7); g.arc(44, 12, 16, 0, 7);
  g.rect(-40, 6, 90, 24); g.fill();
  g.fillStyle = 'rgba(120,150,170,0.35)';
  g.beginPath(); g.rect(-40, 22, 90, 8); g.fill();
  g.restore();
}
const SKY_STOPS = [
  [[24, 38, 66], [13, 22, 42]], [[50, 36, 80], [22, 20, 48]], [[20, 56, 76], [12, 26, 44]], [[62, 40, 66], [18, 20, 42]],
];
function mix(a, b, t) { return a.map((x, i) => Math.round(x + (b[i] - x) * t)); }
function drawSky(t, cam) {
  const cyc = (t / 60) % SKY_STOPS.length, i = Math.floor(cyc), f = cyc - i;
  const A = SKY_STOPS[i], B = SKY_STOPS[(i + 1) % SKY_STOPS.length];
  const top = mix(A[0], B[0], f), bot = mix(A[1], B[1], f);
  const g = sky.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgb(' + top + ')'); g.addColorStop(1, 'rgb(' + bot + ')');
  sky.fillStyle = g; sky.fillRect(0, 0, W, H);
  for (const [col, ph, ox, oy] of [['rgba(243,168,60,0.22)', 0, 0.22, 0.28], ['rgba(226,96,110,0.18)', 2.1, 0.78, 0.72], ['rgba(70,180,168,0.20)', 4.2, 0.55, 0.12]]) {
    const x = W * ox + Math.sin(t / 23 + ph) * 160, y = H * oy + Math.cos(t / 29 + ph) * 90;
    const rg = sky.createRadialGradient(x, y, 0, x, y, 640);
    rg.addColorStop(0, col); rg.addColorStop(1, 'rgba(0,0,0,0)');
    sky.fillStyle = rg; sky.fillRect(0, 0, W, H);
  }
  for (const [x, y, r, a] of stars) { sky.fillStyle = 'rgba(246,237,216,' + (a * (0.7 + 0.3 * Math.sin(t * 0.8 + x))) + ')'; sky.beginPath(); sky.arc(x, y, r, 0, 7); sky.fill(); }
  const zoom = Math.min(1, Math.max(0, (cam.R - 430) / 1070));
  const fade = 1 - Math.min(1, Math.max(0, (zoom - 0.2) / 0.5));
  if (fade > 0.01) {
    for (let k = 0; k < 7; k++) {
      const sp = 6 + (k % 3) * 4;
      const x = ((k * 330 + t * sp) % (W + 400)) - 200, y = 120 + ((k * 197) % 820);
      puff(sky, x, y + Math.sin(t / 5 + k) * 6, 0.8 + (k % 3) * 0.35, 0.28 * fade);
    }
  }
  const R = cam.R, sy = H / 2 + R * 1.06;
  if (sy < H + 40) {
    sky.save(); sky.translate(cam.cx, sy); sky.scale(R * 0.8, R * 0.075);
    const sg = sky.createRadialGradient(0, 0, 0, 0, 0, 1); sg.addColorStop(0, 'rgba(0,0,0,0.30)'); sg.addColorStop(1, 'rgba(0,0,0,0)');
    sky.fillStyle = sg; sky.beginPath(); sky.arc(0, 0, 1, 0, 7); sky.fill(); sky.restore();
  }
}

const ui = document.getElementById('ui').getContext('2d');
const logo = new Image(); logo.src = 'assets/sun-logo.png';
function bc(size, w = 700) { return w + ' ' + size + "px 'Barlow Condensed', sans-serif"; }
function rr(g, x, y, w, h, r) { g.beginPath(); g.moveTo(x + r, y); g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r); g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath(); }
function tracked(g, text, x, y, sp, align = 'left') {
  const chars = [...text], ws = chars.map(ch => g.measureText(ch).width);
  const tot = ws.reduce((a, b) => a + b, 0) + sp * (chars.length - 1);
  let cx = align === 'right' ? x - tot : align === 'center' ? x - tot / 2 : x;
  const old = g.textAlign; g.textAlign = 'left';
  chars.forEach((ch, i) => { g.fillText(ch, cx, y); cx += ws[i] + sp; });
  g.textAlign = old; return tot;
}
function smooth(t, a, b) { const s = Math.min(1, Math.max(0, (t - a) / (b - a))); return s * s * (3 - 2 * s); }

function icon(g, kind, x, y, s, t) {
  g.save(); g.translate(x, y);
  const u = s / 100; g.scale(u, u);
  if (!kind) { g.fillStyle = NAVY; g.font = bc(50, 700); g.textAlign = 'center'; g.fillText(DASH, 0, 15); g.restore(); return; }
  const sun = (cx, cy, r) => {
    g.save(); g.translate(cx, cy); g.rotate(t * 0.25);
    g.strokeStyle = '#e8912d'; g.lineWidth = 5; g.lineCap = 'round';
    for (let i = 0; i < 8; i++) { const a = i * Math.PI / 4, l2 = r + 15 + 2 * Math.sin(t * 2); g.beginPath(); g.moveTo(Math.cos(a) * (r + 7), Math.sin(a) * (r + 7)); g.lineTo(Math.cos(a) * l2, Math.sin(a) * l2); g.stroke(); }
    g.restore();
    g.fillStyle = '#f5b53d'; g.beginPath(); g.arc(cx, cy, r, 0, 7); g.fill();
    g.strokeStyle = NAVY; g.lineWidth = 3.5; g.stroke();
  };
  const moon = (cx, cy, r) => {
    g.save(); g.translate(cx, cy); g.rotate(-0.35);
    g.fillStyle = '#efe0b0'; g.strokeStyle = NAVY; g.lineWidth = 3.5; g.lineJoin = 'round';
    g.beginPath();
    g.arc(0, 0, r, 0.42 * Math.PI, 1.58 * Math.PI, false);
    g.quadraticCurveTo(-r * 0.25, 0, Math.cos(0.42 * Math.PI) * r, Math.sin(0.42 * Math.PI) * r);
    g.closePath(); g.fill(); g.stroke();
    g.restore();
  };
  const cloud = (cx, cy, w, col = '#fbf6ea') => {
    const bob = Math.sin(t * 1.3) * 2;
    g.save(); g.translate(cx, cy + bob);
    g.fillStyle = col; g.strokeStyle = NAVY; g.lineWidth = 4; g.lineJoin = 'round';
    g.beginPath(); g.moveTo(-w / 2, 14); g.arc(-w * 0.28, 4, w * 0.2, Math.PI * 0.6, Math.PI * 1.5);
    g.arc(-w * 0.02, -10, w * 0.26, Math.PI * 1.05, Math.PI * 1.95);
    g.arc(w * 0.28, 2, w * 0.21, Math.PI * 1.3, Math.PI * 0.35);
    g.lineTo(-w / 2, 14); g.closePath(); g.fill(); g.stroke();
    g.restore();
  };
  const drops = (cx, cy, n) => {
    for (let i = 0; i < n; i++) {
      const ph = ((t * 0.9 + i / n) % 1), dx = cx + (i - (n - 1) / 2) * 18 + ph * 4, dy = cy + ph * 22;
      g.globalAlpha = 1 - ph * 0.6; g.fillStyle = '#3d86c6';
      g.beginPath(); g.ellipse(dx, dy, 3.5, 6.5, 0.2, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  };
  const flakes = (cx, cy, n) => {
    for (let i = 0; i < n; i++) {
      const ph = ((t * 0.45 + i / n) % 1), dx = cx + (i - (n - 1) / 2) * 20 + Math.sin(t * 2 + i) * 4, dy = cy + ph * 22;
      g.globalAlpha = 1 - ph * 0.6; g.fillStyle = '#8fb8dc';
      g.beginPath(); g.arc(dx, dy, 4.5, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
  };
  if (kind === 'sun') sun(0, 0, 26);
  else if (kind === 'moon') moon(0, 0, 28);
  else if (kind === 'sun_cloud') { sun(-14, -16, 20); cloud(8, 8, 70); }
  else if (kind === 'moon_cloud') { moon(-14, -16, 20); cloud(8, 8, 70); }
  else if (kind === 'cloud') { cloud(0, -6, 64, '#e6e2d6'); cloud(4, 6, 78); }
  else if (kind === 'fog') { cloud(0, -10, 76); g.strokeStyle = '#8a96a8'; g.lineWidth = 5; g.lineCap = 'round'; for (let i = 0; i < 3; i++) { const o = Math.sin(t * 1.5 + i) * 6; g.beginPath(); g.moveTo(-32 + o, 18 + i * 11); g.lineTo(32 + o, 18 + i * 11); g.stroke(); } }
  else if (kind === 'rain') { cloud(0, -12, 76, '#dfe3e6'); drops(0, 16, 3); }
  else if (kind === 'sun_rain') { sun(-16, -20, 17); cloud(6, -6, 70); drops(6, 20, 3); }
  else if (kind === 'snow') { cloud(0, -12, 76, '#eef1f3'); flakes(0, 16, 3); }
  else if (kind === 'thunder') { cloud(0, -12, 76, '#cfd3da'); g.fillStyle = '#f5b53d'; g.strokeStyle = NAVY; g.lineWidth = 2.5; g.globalAlpha = 0.75 + 0.25 * Math.abs(Math.sin(t * 5)); g.beginPath(); g.moveTo(4, 10); g.lineTo(-10, 30); g.lineTo(-1, 30); g.lineTo(-7, 46); g.lineTo(12, 24); g.lineTo(3, 24); g.closePath(); g.fill(); g.stroke(); g.globalAlpha = 1; }
  else cloud(0, 0, 76);
  g.restore();
}

function header() {
  const g = ui;
  g.save(); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  if (logo.complete && logo.naturalWidth) g.drawImage(logo, 60, 44, 50, 50);
  g.fillStyle = CREAM; g.font = bc(40, 800);
  const w = tracked(g, 'LOFI FORECAST', 124, 84, 1.6);
  g.strokeStyle = 'rgba(246,237,216,.5)'; g.lineWidth = 2; g.beginPath(); g.moveTo(124 + w + 16, 54); g.lineTo(124 + w + 16, 86); g.stroke();
  g.font = "450 27px Inter, sans-serif"; g.fillStyle = 'rgba(246,237,216,.85)'; g.fillText('World Weather', 124 + w + 32, 82);
  let upd = 'UPDATED ' + DASH;
  if (WXMETA) {
    const ups = Object.values(WX).filter(Boolean).map(p => p.updated_utc).filter(Boolean).sort();
    if (ups.length) { const d = new Date(ups[ups.length - 1]);
      upd = 'UPDATED ' + d.toISOString().slice(11, 16) + ' UTC · ' + d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' }).toUpperCase(); }
  }
  g.font = bc(28, 700);
  const tw = [...upd].reduce((a, ch) => a + g.measureText(ch).width, 0) + 2 * (upd.length - 1);
  rr(g, W - 64 - tw - 44, 50, tw + 44, 46, 23); g.fillStyle = 'rgba(14,27,52,.72)'; g.fill();
  g.fillStyle = CREAM; tracked(g, upd, W - 64, 82, 2, 'right');
  g.restore();
}
function footer(title) {
  const g = ui; g.save(); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.font = "400 22px Inter, sans-serif";
  g.fillStyle = 'rgba(246,237,216,.7)'; g.fillText('now playing', 62, H - 50);
  const x0 = 62 + g.measureText('now playing').width + 16;
  g.fillStyle = CREAM; g.font = "600 23px Inter, sans-serif"; g.fillText('Temple Street  ·  ' + title, x0, H - 50);
  g.font = "400 17px Inter, sans-serif"; g.fillStyle = 'rgba(246,237,216,.6)'; g.textAlign = 'right';
  g.fillText('Weather data: MET Norway  ·  Map: Natural Earth  ·  Land colours: NASA Blue Marble', W - 60, H - 50);
  g.restore();
}
function cardBase(x, y, w, h, label, headCol) {
  const g = ui;
  g.save(); g.shadowColor = 'rgba(0,0,0,.45)'; g.shadowBlur = 34; g.shadowOffsetY = 16;
  rr(g, x, y, w, h, 22); g.fillStyle = CREAM; g.fill(); g.restore();
  g.save(); rr(g, x, y, w, h, 22); g.clip();
  g.fillStyle = headCol; g.fillRect(x, y, w, 76);
  g.fillStyle = AMBER; g.fillRect(x, y + 76, w, 8); g.fillStyle = ORANGE; g.fillRect(x, y + 84, w, 6);
  g.fillStyle = CREAM; g.font = bc(32, 700); g.textBaseline = 'alphabetic';
  tracked(g, label, x + w / 2, y + 50, 4, 'center');
  g.restore();
}
const CARD_X = 1236, CARD_Y = 236, CW = 600, CH = 650;
function deg(g, txt, x, y, size, weight) {
  g.font = bc(size, weight); g.fillText(txt, x, y);
  let e = x + g.measureText(txt).width;
  if (txt !== DASH) { g.font = bc(size * 0.48, weight); g.fillText('C', e + 2, y); e += 2 + g.measureText('C').width; }
  return e;
}
function cityCard(s, x, y, t) {
  const g = ui, p = PLACES[s.key], d = wx(s.key);
  const pk = s.placeKind || (s.key === 'hongkong' ? 'home' : 'capital');
  const lab = pk === 'home' ? 'HOME  ·  HONG KONG SAR'
    : pk === 'major' ? 'MAJOR CITIES  ·  ' + s.idx + ' / ' + s.n
    : 'CAPITALS  ·  ' + s.idx + ' / ' + s.n;
  cardBase(x, y, CW, CH, lab, (s.placeKind === 'home' || s.placeKind === 'major') ? NAVY : '#205860');
  g.save(); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  const name = p[0].toUpperCase();
  let fs = 96; g.font = bc(fs, 800); while (g.measureText(name).width + name.length > CW - 80 && fs > 50) { fs -= 4; g.font = bc(fs, 800); }
  g.fillStyle = NAVY; tracked(g, name, x + 40, y + 196, 1);
  if (s.key !== 'hongkong') { g.font = bc(32, 700); g.fillStyle = ORANGE; tracked(g, p[1].toUpperCase(), x + 42, y + 240, 4); }
  const [lt, ld] = localTime(p[4]);
  g.font = bc(28, 600); g.fillStyle = 'rgba(14,27,52,.75)'; tracked(g, 'LOCAL TIME ' + lt + '  ' + ld, x + CW - 40, y + 240, 2, 'right');
  g.fillStyle = 'rgba(14,27,52,.2)'; g.fillRect(x + 40, y + 258, CW - 80, 2);
  icon(g, d && d.symbol ? d.symbol.kind : null, x + 125, y + 365, 178, t);
  const tc = d ? d.temp_c : null;
  g.fillStyle = NAVY; deg(g, fmtC(tc), x + 238, y + 420, 150, 800);
  g.font = bc(40, 700); g.fillStyle = TEAL; tracked(g, fmtF(tc) + 'F', x + 244, y + 462, 2);
  const cond = d && d.symbol && d.symbol.label ? d.symbol.label.toUpperCase() : DASH;
  g.font = bc(40, 700); g.fillStyle = ORANGE; tracked(g, cond, x + 42, y + 506, 3);
  g.fillStyle = 'rgba(14,27,52,.2)'; g.fillRect(x + 40, y + 526, CW - 80, 2);
  const hv = d ? d.high_c : null, lv = d ? d.low_c : null;
  g.font = bc(26, 700); g.fillStyle = ORANGE; tracked(g, 'HIGH', x + 42, y + 566, 3);
  let xx = x + 42 + 64;
  g.fillStyle = tempColour(hv); xx = deg(g, fmtC(hv), xx, y + 568, 44, 800) + 6;
  g.font = bc(26, 600); g.fillStyle = 'rgba(14,27,52,.6)'; g.fillText(fmtF(hv) + 'F', xx, y + 566);
  xx = x + 310;
  g.font = bc(26, 700); g.fillStyle = TEAL; tracked(g, 'LOW', xx, y + 566, 3); xx += 52;
  g.fillStyle = tempColour(lv); xx = deg(g, fmtC(lv), xx, y + 568, 44, 800) + 6;
  g.font = bc(26, 600); g.fillStyle = 'rgba(14,27,52,.6)'; g.fillText(fmtF(lv) + 'F', xx, y + 566);
  g.fillStyle = 'rgba(14,27,52,.2)'; g.fillRect(x + 40, y + 588, CW - 80, 2);
  const td = "TODAY'S FORECAST:  " + (d && d.today && d.today.label ? d.today.label.toUpperCase() : DASH);
  g.font = bc(28, 600); g.fillStyle = 'rgba(14,27,52,.75)'; tracked(g, td, x + 42, y + 626, 2);
  g.restore();
}

// Regional event note: only from MET Norway fields already on each city (today's symbol codes,
// current temperature, today's low). No typhoon / tropical-cyclone label: MET point forecasts do not name them.
function cityEventBits(k) {
  const d = wx(k), name = (PLACES[k] ? PLACES[k][0] : k).toUpperCase();
  if (!d) return [];
  const ev = d.events || {};
  const bits = [];
  const add = (kind, when, label) => { if (when) bits.push({ kind, when, label, name }); };
  add('thunder', ev.thunder, 'THUNDER');
  add('snow', ev.snow, 'SNOW');
  add('sleet', ev.sleet, 'SLEET');
  const coldNow = d.temp_c !== null && d.temp_c !== undefined && d.temp_c <= 0;
  const coldToday = d.low_c !== null && d.low_c !== undefined && d.low_c <= 0;
  if (coldNow) bits.push({ kind: 'cold', when: 'now', label: 'COLD', name });
  else if (coldToday) bits.push({ kind: 'cold', when: 'today', label: 'COLD', name });
  add('heavy', ev.heavy, 'HEAVY RAIN');
  return bits;
}
function regionalNote(s) {
  if (!s || s.kind !== 'board') return null;
  const order = ['thunder', 'snow', 'sleet', 'cold', 'heavy'];
  const all = [];
  for (const k of s.reps) all.push(...cityEventBits(k));
  if (!all.length) return null;
  const parts = [];
  for (const kind of order) {
    const hits = all.filter(b => b.kind === kind);
    if (!hits.length) continue;
    // prefer cities where it is happening now
    const nowHits = hits.filter(b => b.when === 'now');
    const use = nowHits.length ? nowHits : hits;
    const later = !nowHits.length;
    const names = [];
    for (const h of use) if (!names.includes(h.name)) names.push(h.name);
    const shown = names.slice(0, 2);
    let text = use[0].label + (later ? ' LATER TODAY' : '') + '  ·  ' + shown.join(', ');
    if (names.length > 2) text += ' +' + (names.length - 2);
    parts.push(text);
    if (parts.length === 2) break;
  }
  return parts.join('     ');
}
function drawBoardChrome(s, x, y, tTourNow) {
  // Timer bar under the card, and a regional note above the bar when the forecast supports one.
  // No numbers, no clock. Progress is the share of this card's hold that has elapsed.
  const g = ui;
  const hold = Math.max(0.001, s.td - s.ta);
  const prog = Math.max(0, Math.min(1, (tTourNow - s.ta) / hold));
  const note = regionalNote(s);
  const barY = y + CH + 54;
  const barX = x + 28, barW = CW - 56, barH = 12;
  g.save();
  if (note) {
    g.textBaseline = 'alphabetic'; g.textAlign = 'center';
    g.font = bc(26, 700);
    let size = 26;
    const widthOf = () => { g.font = bc(size, 700); return [...note].reduce((a, ch) => a + g.measureText(ch).width, 0) + 1.6 * Math.max(0, note.length - 1); };
    while (widthOf() > CW - 36 && size > 18) size -= 1;
    g.font = bc(size, 700);
    g.fillStyle = AMBER;
    tracked(g, note, x + CW / 2, y + CH + 36, 1.6, 'center');
  }
  // track
  rr(g, barX, barY, barW, barH, barH / 2);
  g.fillStyle = 'rgba(246,237,216,.22)'; g.fill();
  g.strokeStyle = 'rgba(243,168,60,.55)'; g.lineWidth = 1.5; g.stroke();
  // fill
  const fw = Math.max(barH, barW * prog);
  if (prog > 0.004) {
    g.save();
    rr(g, barX, barY, barW, barH, barH / 2); g.clip();
    const grad = g.createLinearGradient(barX, 0, barX + barW, 0);
    grad.addColorStop(0, AMBER); grad.addColorStop(1, ORANGE);
    rr(g, barX, barY, fw, barH, barH / 2);
    g.fillStyle = grad; g.fill();
    g.restore();
  }
  g.restore();
}
function continentCard(s, x, y, t, tTourNow) {
  const g = ui, board = s.kind === 'board';
  const head = board
    ? ((s.title || s.name).toUpperCase() + (s.bn > 1 ? '  ·  ' + s.bidx + ' / ' + s.bn : ''))
    : 'CONTINENT  ·  ' + s.idx + ' / ' + s.n;
  cardBase(x, y, CW, CH, head, '#205860');
  g.save(); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.fillStyle = NAVY;
  const title = s.name.toUpperCase();
  let titleSize = 100;
  g.font = bc(titleSize, 800);
  const titleWidth = () => [...title].reduce((a, ch) => a + g.measureText(ch).width, 0) + Math.max(0, title.length - 1);
  while (titleWidth() > CW - 80 && titleSize > 56) { titleSize -= 2; g.font = bc(titleSize, 800); }
  tracked(g, title, x + 40, y + 190, 1);
  const top = 222, rh = 104;
  const since = board && tTourNow !== undefined ? tTourNow - s.ta : 99;
  // after the rows have arrived, a soft highlight drifts down the four rows, one city at a time (calm, looping)
  const SWEEP0 = BOARD_SWEEP0, SWEEP_STEP = BOARD_SWEEP_STEP;
  let sweep = -1, sweepA = 0;
  if (board && since > SWEEP0) {
    const u = (since - SWEEP0) / SWEEP_STEP, c = Math.floor(u), f = u - c;
    sweep = c % s.reps.length;
    sweepA = smooth(f, 0.04, 0.30) * (1 - smooth(f, 0.70, 0.96));
  }
  s.reps.forEach((k, j) => {
    const p = PLACES[k], d = wx(k), yy = y + top + j * rh;
    // rows arrive one after another, then rest (calm, readable)
    const a = board ? smooth(since, 0.35 + j * 0.55, 1.15 + j * 0.55) : 1;
    if (a <= 0.01) return;
    const slide = (1 - a) * 34;
    g.save(); g.globalAlpha *= a; g.translate(slide, 0);
    if (j === sweep && sweepA > 0.01) {
      g.save(); g.globalAlpha *= sweepA;
      rr(g, x + 24, yy + 8, CW - 48, rh - 16, 14); g.fillStyle = 'rgba(243,168,60,.20)'; g.fill();
      rr(g, x + 24, yy + 16, 6, rh - 32, 3); g.fillStyle = ORANGE; g.fill();
      g.restore();
    }
    g.fillStyle = 'rgba(14,27,52,.18)'; g.fillRect(x + 40 - slide, yy, CW - 80 + slide, 2);
    icon(g, d && d.symbol ? d.symbol.kind : null, x + 77, yy + 50, 74, t + j);
    g.fillStyle = NAVY; g.font = bc(40, 800); tracked(g, p[0].toUpperCase(), x + 130, yy + 50, 1);
    const [lt] = localTime(p[4]);
    g.font = bc(25, 600); g.fillStyle = ORANGE; tracked(g, (d && d.symbol && d.symbol.label ? d.symbol.label.toUpperCase() : DASH) + '  ·  ' + lt, x + 131, yy + 80, 2);
    const tv = d ? d.temp_c : null;
    g.fillStyle = tempColour(tv); g.textAlign = 'right';
    let cwid = 0;
    if (tv !== null) { g.font = bc(31, 800); cwid = g.measureText('C').width + 2; }
    if (!board) {
      g.font = bc(64, 800); g.fillText(fmtC(tv), x + CW - 40 - cwid, yy + 60);
      if (tv !== null) { g.font = bc(31, 800); g.fillText('C', x + CW - 40, yy + 60); }
      g.font = bc(24, 700); g.fillStyle = TEAL; g.fillText(fmtF(tv) + 'F', x + CW - 40, yy + 84);
    } else {
      // boards: current temperature on top, today's high / low underneath (as on the old city cards)
      g.font = bc(60, 800); g.fillText(fmtC(tv), x + CW - 40 - cwid, yy + 54);
      if (tv !== null) { g.font = bc(29, 800); g.fillText('C', x + CW - 40, yy + 54); }
      const hv = d ? d.high_c : null, lv = d ? d.low_c : null;
      let rx = x + CW - 40;
      const seg = (txt, size, weight, col, gap) => { g.font = bc(size, weight); g.fillStyle = col; g.fillText(txt, rx, yy + 86); rx -= g.measureText(txt).width + gap; };
      seg(fmtC(lv), 25, 800, tempColour(lv), 3);
      seg('L', 20, 700, TEAL, 7);
      seg(fmtC(hv), 25, 800, tempColour(hv), 3);
      seg('H', 20, 700, ORANGE, 0);
    }
    g.textAlign = 'left';
    g.restore();
  });
  g.restore();
}
function marker(x, y) {
  const g = ui;
  g.fillStyle = 'rgba(14,27,52,.9)'; g.beginPath(); g.arc(x, y, 13, 0, 7); g.fill();
  g.fillStyle = CREAM; g.beginPath(); g.arc(x, y, 9, 0, 7); g.fill();
  g.fillStyle = ORANGE; g.beginPath(); g.arc(x, y, 5.5, 0, 7); g.fill();
}
function pill(text, temp, x, y, anchor) {
  const g = ui; g.save(); g.textBaseline = 'alphabetic'; g.textAlign = 'left';
  g.font = bc(30, 700);
  const s1 = text.toUpperCase();
  const w1 = [...s1].reduce((a, ch) => a + g.measureText(ch).width, 0) + 2 * (s1.length - 1);
  g.font = bc(30, 800); const w2 = temp ? g.measureText(temp).width + 12 : 0;
  const w = w1 + w2 + 34, h = 42;
  const lx = anchor === 'center' ? x - w / 2 : anchor === 'right' ? x - w : x;
  rr(g, lx, y, w, h, 21); g.fillStyle = 'rgba(14,27,52,.85)'; g.fill();
  g.fillStyle = CREAM; g.font = bc(30, 700); tracked(g, s1, lx + 16, y + 30, 2);
  if (temp) { g.fillStyle = AMBER; g.font = bc(30, 800); g.textAlign = 'right'; g.fillText(temp, lx + w - 16, y + 30); }
  g.restore();
  return [lx, y, lx + w, y + h];
}

// Board map labels: measure the real pill width, try positions all around each marker (near first, then a little
// further out with a thin leader line), and score them so labels stay off other labels, off every city marker,
// and inside the map area. Optional per-board pin: labels {city: 'left'|'right'|'above'|'below'|...}.
function pillWidth(text, temp) {
  ui.font = bc(30, 700);
  const s1 = text.toUpperCase();
  const w1 = [...s1].reduce((a, ch) => a + ui.measureText(ch).width, 0) + 2 * (s1.length - 1);
  ui.font = bc(30, 800); const w2 = temp ? ui.measureText(temp).width + 12 : 0;
  return w1 + w2 + 34;
}
function overlapArea(a, b, pad) {
  const w = Math.min(a[2], b[2] + pad) - Math.max(a[0], b[0] - pad), h = Math.min(a[3], b[3] + pad) - Math.max(a[1], b[1] - pad);
  return w > 0 && h > 0 ? w * h : 0;
}
function boardLabels(s, cam, cy, e, t) {
  const items = [];
  for (const [jk, k] of s.reps.entries()) {
    const la_ = smooth(t, s.ta + 0.25 + jk * 0.55, s.ta + 0.95 + jk * 0.55);
    if (la_ <= 0.01) continue;
    const pr = project(cam, PLACES[k][2], PLACES[k][3], cy);
    if (!pr || pr[2] < 0.15) continue;
    const [x, y] = pr; if (!(30 < x && x < CARD_X - 30 && 30 < y && y < H - 30)) continue;
    const d = wx(k), temp = fmtC(d ? d.temp_c : null);
    items.push({ k, jk, x, y, la_, temp, w: pillWidth(PLACES[k][0], temp) });
  }
  const placed = [];
  const markers = items.map(it => [it.x - 15, it.y - 15, it.x + 15, it.y + 15]);
  const since = t - s.ta;
  // highlight sweep on the map marker, same timing as the card rows
  let sweep = -1, sweepA = 0;
  if (since > BOARD_SWEEP0) { const u = (since - BOARD_SWEEP0) / BOARD_SWEEP_STEP, c = Math.floor(u), f = u - c; sweep = c % s.reps.length; sweepA = smooth(f, 0.04, 0.30) * (1 - smooth(f, 0.70, 0.96)); }
  const pins = s.labels || {};
  const order = items.map((_, i) => i).sort((a, b) => {
    const near = i => items.filter((o, j) => j !== i && Math.hypot(o.x - items[i].x, o.y - items[i].y) < 260).length;
    return near(b) - near(a);
  });
  const chosenFor = {};
  for (const i of order) {
    const it = items[i], w = it.w, h = 42, x = it.x, y = it.y;
    const mk = (dir, gap) => {
      const dxs = 20 + gap, dys = 24 + gap, dg = 16 + gap * 0.8;
      switch (dir) {
        case 'right': return [x + dxs, y - 21, 'left'];
        case 'left': return [x - dxs, y - 21, 'right'];
        case 'above': return [x, y - dys - h, 'center'];
        case 'below': return [x, y + dys, 'center'];
        case 'aboveright': return [x + dg, y - dg - h, 'left'];
        case 'aboveleft': return [x - dg, y - dg - h, 'right'];
        case 'belowright': return [x + dg, y + dg, 'left'];
        case 'belowleft': return [x - dg, y + dg, 'right'];
      }
    };
    const dirs = ['right', 'left', 'above', 'below', 'aboveright', 'aboveleft', 'belowright', 'belowleft'];
    const pin = pins[it.k];
    let best = null;
    const gaps = pin ? [0, 26, 52] : [0, 26, 52, 80];
    for (const gap of gaps) for (const dir of (pin ? [pin] : dirs)) {
      const [ax, ay, an] = mk(dir, gap);
      const lx = an === 'center' ? ax - w / 2 : an === 'right' ? ax - w : ax;
      const q = [lx, ay, lx + w, ay + h];
      let score = gap * 1.6 + dirs.indexOf(dir) * 3;
      if (q[0] < 24 || q[2] > CARD_X - 20 || q[1] < 104 || q[3] > H - 84) score += 1e6;
      for (const r of placed) score += overlapArea(q, r, 8) * 20;
      markers.forEach((m, j) => { if (j !== i) score += overlapArea(q, m, 4) * 30; });
      // mild preference: don't stray over the card edge side
      if (!best || score < best.score) best = { score, ax, ay, an, q, gap };
      if (best.score < 1 && gap === 0 && !pin) break;
    }
    placed.push(best.q);
    chosenFor[i] = best;
  }
  items.forEach((it, i) => {
    const b = chosenFor[i];
    ui.save(); ui.globalAlpha = e * it.la_;
    if (b.gap > 0) {
      // leader line from marker to the nearest edge of the moved label
      const q = b.q, tx = Math.max(q[0], Math.min(it.x, q[2])), ty = Math.max(q[1], Math.min(it.y, q[3]));
      ui.strokeStyle = 'rgba(246,237,216,.75)'; ui.lineWidth = 2;
      ui.beginPath(); ui.moveTo(it.x, it.y); ui.lineTo(tx, ty); ui.stroke();
    }
    // gentle breathing ring on each marker; the city whose row is highlighted gets a warm ring
    const ph = ((t * 0.35 + it.jk * 0.25) % 1);
    ui.strokeStyle = 'rgba(246,237,216,' + (0.55 * (1 - ph)) + ')'; ui.lineWidth = 2.5;
    ui.beginPath(); ui.arc(it.x, it.y, 15 + 22 * ph, 0, 7); ui.stroke();
    if (it.jk === sweep && sweepA > 0.01) {
      ui.strokeStyle = 'rgba(243,168,60,' + (0.9 * sweepA) + ')'; ui.lineWidth = 4;
      ui.beginPath(); ui.arc(it.x, it.y, 20 + 4 * sweepA, 0, 7); ui.stroke();
    }
    marker(it.x, it.y);
    pill(PLACES[it.k][0], it.temp, b.ax, b.ay, b.an);
    ui.restore();
  });
}

let tracks = [];
const audio = [new Audio(), new Audio()];
audio.forEach(a => { a.preload = 'auto'; a.playsInline = true; a.setAttribute('playsinline', ''); });
const XF = 3.0;
let musicOn = false, curA = 0, curTrack = 0, fading = null, musicTitle = 'Temple Street';
function loadPlaylist(pl) {
  tracks = (pl.tracks || []).map(t => ({ title: t.title, src: t.url.replace(/^\//, ''), album: t.album }));
  if (!tracks.length) musicTitle = 'Temple Street';
  else musicTitle = tracks[0].title;
  audio[0].src = tracks[0] ? tracks[0].src : '';
  if (tracks[1]) audio[1].src = tracks[1].src;
  window.__playlistCount = tracks.length;
}
const unlocking = [false, false];
const unlockPrevMuted = [false, false];
const unlockHeldMute = [false, false];
function restoreUnlockMute(idx, el) {
  if (!unlockHeldMute[idx]) return;
  unlockHeldMute[idx] = false;
  el.muted = unlockPrevMuted[idx];
}
function unlockPlayer(el) {
  // iOS only allows later play() on an element that already played during a tap.
  const idx = audio.indexOf(el);
  unlockPrevMuted[idx] = el.muted;
  unlocking[idx] = true;
  unlockHeldMute[idx] = true;
  el.muted = true;
  const p = el.play();
  const done = () => {
    if (!unlocking[idx]) { restoreUnlockMute(idx, el); return; }
    unlocking[idx] = false;
    el.pause();
    try { el.currentTime = 0; } catch (e) {}
    restoreUnlockMute(idx, el);
  };
  if (p && p.then) p.then(done).catch(() => { unlocking[idx] = false; restoreUnlockMute(idx, el); });
  else done();
}
function claimPlayer(el) {
  const idx = audio.indexOf(el);
  unlocking[idx] = false;
  restoreUnlockMute(idx, el);
}
function startMusic() {
  if (!tracks.length) return;
  curA = 0; curTrack = 0; fading = null;
  audio[0].src = tracks[0].src; audio[0].currentTime = 0; audio[0].volume = 1; audio[1].volume = 0;
  unlockPlayer(audio[1]);
  audio[0].play().then(() => { musicOn = true; musicTitle = tracks[0].title; document.getElementById('sound').textContent = '❚❚ Mute'; }).catch(() => {});
}
function continueOn(el, nextTrack) {
  el.src = tracks[nextTrack].src;
  el.currentTime = 0;
  el.volume = 1;
  curA = audio.indexOf(el);
  curTrack = nextTrack;
  fading = null;
  musicTitle = tracks[curTrack].title;
  claimPlayer(el);
  el.play().catch(() => {});
}
audio.forEach((el, idx) => {
  el.addEventListener('ended', () => {
    if (!musicOn || !tracks.length) return;
    const other = audio[1 - idx];
    if (!other.paused && !other.ended) return;
    if (idx !== curA && fading === null) return;
    const nextTrack = fading !== null ? fading.nextTrack : (curTrack + 1) % tracks.length;
    continueOn(el, nextTrack);
  });
});
document.getElementById('sound').onclick = () => {
  if (!musicOn) { startMusic(); return; }
  const muted = !audio[0].muted; audio.forEach(a => a.muted = muted);
  document.getElementById('sound').textContent = muted ? '▶ Unmute' : '❚❚ Mute';
};
function tickMusic() {
  if (!musicOn || tracks.length < 1) return;
  const a = audio[curA], nx = 1 - curA, b = audio[nx];
  if (!isFinite(a.duration) || a.duration < 1) return;
  const left = a.duration - a.currentTime;
  if (fading === null && left <= XF) {
    const nextTrack = (curTrack + 1) % tracks.length;
    if (b.src !== location.origin + tracks[nextTrack].src && !b.src.endsWith(tracks[nextTrack].src)) {
      b.src = tracks[nextTrack].src;
    }
    b.currentTime = 0; b.volume = 0;
    claimPlayer(b);
    const started = b.play();
    if (started && started.catch) started.catch(() => {});
    fading = { t0: performance.now(), nextTrack, nextStarted: false };
    if (started && started.then) started.then(() => { if (fading) fading.nextStarted = true; }).catch(() => {});
    else fading.nextStarted = !b.paused;
  }
  if (fading !== null) {
    const f = Math.min(1, (performance.now() - fading.t0) / (XF * 1000));
    a.volume = Math.cos(f * Math.PI / 2); b.volume = Math.sin(f * Math.PI / 2);
    if (f > 0.5) musicTitle = tracks[fading.nextTrack].title;
    if (f >= 1) {
      if (b.paused || b.ended) {
        const nextTrack = fading.nextTrack;
        a.pause();
        continueOn(a, nextTrack);
        const idle = audio[1 - curA];
        const fol = tracks[(curTrack + 1) % tracks.length];
        if (fol) idle.src = fol.src;
        return;
      }
      a.pause(); curA = nx; curTrack = fading.nextTrack; fading = null; musicTitle = tracks[curTrack].title;
      // prefetch following track into the now-idle element
      const idle = audio[1 - curA];
      const fol = tracks[(curTrack + 1) % tracks.length];
      if (fol) idle.src = fol.src;
    }
  }
}

let paused = false;
const frozen = Q.has('t');
let tTour = frozen ? parseFloat(Q.get('t')) : (Q.has('start') ? parseFloat(Q.get('start')) : 0), last = performance.now();
let tAnim = frozen ? parseFloat(Q.get('t')) : 0;
document.getElementById('pause').onclick = e => { paused = !paused; e.target.textContent = paused ? 'Resume tour' : 'Pause tour'; };
function frame(now) {
  const dt = Math.min(0.1, (now - last) / 1000); last = now;
  if (!paused) { if (!frozen) tTour += dt; if (!Q.has('still')) tAnim += dt; }
  const t = tTour, cam = camera(t);
  const bob = 9 * Math.min(1, 430 / cam.R) * Math.sin(2 * Math.PI * tAnim / 4.8);
  drawSky(tAnim, cam);
  drawGlobe(cam, bob);
  ui.clearRect(0, 0, W, H);
  header(); footer(musicTitle);
  const cy = H / 2 + bob;
  for (const s of stops) {
    if (!(s.ta - 1.2 < t && t < s.td + 1.0)) continue;
    const ein = smooth(t, s.ta - 0.55, s.ta + 0.35), eout = 1 - smooth(t, s.td - 0.35, s.td + 0.45), e = ein * eout;
    if (e <= 0.003) continue;
    ui.save(); ui.globalAlpha = e;
    if (s.kind === 'continent' || s.kind === 'board') {
      const placed = [];
      if (s.kind === 'board') {
        boardLabels(s, cam, cy, e, t);
      } else
      for (const [jk, k] of s.reps.entries()) {
        ui.save(); ui.globalAlpha = e;
        const p = PLACES[k], pr = project(cam, p[2], p[3], cy);
        if (!pr || pr[2] < 0.15) { ui.restore(); continue; }
        const [x, y] = pr; if (!(30 < x && x < CARD_X - 30 && 30 < y && y < H - 30)) { ui.restore(); continue; }
        marker(x, y);
        const d = wx(k), right = x + 20 + 270 < CARD_X - 24;
        let ly = y - 21;
        const probe = right ? [x + 20, ly, x + 290, ly + 42] : [x - 290, ly, x - 20, ly + 42];
        for (const q of placed) if (probe[0] < q[2] && probe[2] > q[0] && ly < q[3] && ly + 42 > q[1]) ly = q[3] + 4;
        placed.push(pill(p[0], fmtC(d ? d.temp_c : null), right ? x + 20 : x - 20, ly, right ? 'left' : 'right'));
        ui.restore();
      }
    } else {
      const p = PLACES[s.key], pr = project(cam, p[2], p[3], cy);
      if (pr) {
        const [x, y] = pr, ph = ((t - s.ta) / 2.2) % 1;
        ui.strokeStyle = 'rgba(246,237,216,' + (0.8 * (1 - ph) ** 1.5) + ')'; ui.lineWidth = 2.5;
        ui.beginPath(); ui.arc(x, y, 14 + 40 * ph, 0, 7); ui.stroke();
        marker(x, y);
        pill(p[0], null, x, y + 24, 'center');
      }
    }
    ui.restore();
    const dx = (1 - ein) * 70 + (1 - eout) * 40;
    ui.save(); ui.globalAlpha = e;
    if (s.kind === 'continent' || s.kind === 'board') continentCard(s, CARD_X + dx, CARD_Y, tAnim, t); else cityCard(s, CARD_X + dx, CARD_Y, tAnim);
    if (s.kind === 'board') drawBoardChrome(s, CARD_X + dx, CARD_Y, t);
    ui.restore();
  }
  tickMusic();
  window.__ready = texOK;
  requestAnimationFrame(frame);
}
async function boot() {
  document.getElementById('status').textContent = 'Loading places & playlist…';
  const [placesDoc, playlistDoc, regionalDoc] = await Promise.all([
    fetch('places.json', { cache: 'no-store' }).then(r => r.json()),
    fetch('playlist.json', { cache: 'no-store' }).then(r => r.json()),
    Q.get('tour') === '216' ? Promise.resolve(null) : fetch('tour-regional.json', { cache: 'no-store' }).then(r => r.ok ? r.json() : null).catch(() => null),
  ]);
  buildTour(placesDoc, regionalDoc);
  loadPlaylist(playlistDoc);
  document.getElementById('status').textContent = 'Loading weather from MET Norway…';
  await loadWeather();
  setInterval(loadWeather, 10 * 60 * 1000);
  await Promise.all([document.fonts.load(bc(40, 800)), document.fonts.load(bc(40, 700)), document.fonts.load(bc(40, 600)), document.fonts.load("400 22px Inter")]);
  const mins = (LOOP_T / 60).toFixed(1);
  document.getElementById('status').textContent += ' · ' + (REGIONAL ? 'regional boards ' + stops.length : 'classic tour') + ' · tour ' + mins + ' min · ' + tracks.length + ' tracks';
  requestAnimationFrame(frame);
}
boot().catch(e => { document.getElementById('status').textContent = 'Boot failed: ' + e; console.error(e); });
