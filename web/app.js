/* NetPulse Map frontend - deliberately cheap:
 *  - map canvas: painted once per load/resize
 *  - marker canvas: repainted only when a telemetry frame arrives (~2 s)
 *  - packet canvas: 30 fps, sprites only, no text, paused while the page is hidden */
(() => {
  'use strict';

  // ---------- URL flags: ?side=left|right  ?hud=full|compact|off  ?brightness=low|normal|high
  const Q = new URLSearchParams(location.search);
  const pick = (k, allowed, dflt) => (allowed.includes(Q.get(k)) ? Q.get(k) : dflt);
  const root = document.documentElement;
  root.dataset.side = pick('side', ['left', 'right'], 'left');
  root.dataset.hud = pick('hud', ['full', 'compact', 'off'], 'full');
  root.dataset.bright = pick('brightness', ['low', 'normal', 'high'], 'normal');

  // ---------- palettes (Bangladesh + home stay red in every theme)
  const THEMES = {
    emerald: {
      ocean:'#020B06', vigIn:'#04140B', vigOut:'#010704', grid:'rgba(26,115,68,0.14)',
      land:'#071F12', border:'#145232', activeFill:'#0F3D24', activeLine:'#22C55E',
      staticLabel:'rgba(134,220,178,0.42)', liveLabel:'rgba(190,255,215,0.96)', appLabel:'rgba(110,231,183,0.82)',
      css:{ text:'#A7F3D0', muted:'#6EE7B7', down:'#4ADE80', up:'#2DD4BF', line:'rgba(34,197,94,0.24)', sig:'rgba(167,243,208,0.82)', sigGlow:'rgba(16,185,129,0.3)', sigLine:'rgba(34,197,94,0.55)' },
    },
    midnight: {
      ocean:'#050914', vigIn:'#0A1428', vigOut:'#02050D', grid:'rgba(56,189,248,0.13)',
      land:'#0B1730', border:'#1E3A6B', activeFill:'#123055', activeLine:'#38BDF8',
      staticLabel:'rgba(147,197,253,0.42)', liveLabel:'rgba(207,231,255,0.96)', appLabel:'rgba(125,211,252,0.82)',
      css:{ text:'#CBE7FF', muted:'#7DD3FC', down:'#60A5FA', up:'#22D3EE', line:'rgba(56,189,248,0.24)', sig:'rgba(147,197,253,0.85)', sigGlow:'rgba(56,189,248,0.35)', sigLine:'rgba(56,189,248,0.55)' },
    },
    obsidian: {
      ocean:'#08090B', vigIn:'#111318', vigOut:'#030405', grid:'rgba(229,231,235,0.09)',
      land:'#16181C', border:'#3A3F47', activeFill:'#2A2E35', activeLine:'#E5E7EB',
      staticLabel:'rgba(209,213,219,0.4)', liveLabel:'rgba(249,250,251,0.95)', appLabel:'rgba(156,163,175,0.85)',
      css:{ text:'#E5E7EB', muted:'#9CA3AF', down:'#D1D5DB', up:'#94A3B8', line:'rgba(229,231,235,0.2)', sig:'rgba(229,231,235,0.85)', sigGlow:'rgba(229,231,235,0.25)', sigLine:'rgba(229,231,235,0.5)' },
    },
    crimson: {
      ocean:'#110406', vigIn:'#1E080B', vigOut:'#080203', grid:'rgba(248,113,113,0.12)',
      land:'#2A0A0F', border:'#6B1D2A', activeFill:'#4A1220', activeLine:'#F87171',
      staticLabel:'rgba(254,202,202,0.42)', liveLabel:'rgba(255,228,230,0.96)', appLabel:'rgba(252,165,165,0.85)',
      css:{ text:'#FFD9DC', muted:'#FCA5A5', down:'#F87171', up:'#FB7185', line:'rgba(248,113,113,0.24)', sig:'rgba(255,205,210,0.85)', sigGlow:'rgba(239,68,68,0.35)', sigLine:'rgba(248,113,113,0.55)' },
    },
    amber: {
      ocean:'#0F0A03', vigIn:'#1B1206', vigOut:'#070501', grid:'rgba(251,191,36,0.12)',
      land:'#271B08', border:'#6B4A12', activeFill:'#402D0A', activeLine:'#FBBF24',
      staticLabel:'rgba(253,230,138,0.4)', liveLabel:'rgba(255,247,214,0.96)', appLabel:'rgba(252,211,77,0.85)',
      css:{ text:'#FFF0C7', muted:'#FCD34D', down:'#FBBF24', up:'#F59E0B', line:'rgba(251,191,36,0.24)', sig:'rgba(255,240,199,0.85)', sigGlow:'rgba(251,191,36,0.35)', sigLine:'rgba(251,191,36,0.55)' },
    },
    violet: {
      ocean:'#0A0512', vigIn:'#130A22', vigOut:'#050209', grid:'rgba(167,139,250,0.12)',
      land:'#1A0F2E', border:'#4C2A7A', activeFill:'#2E1A52', activeLine:'#A78BFA',
      staticLabel:'rgba(221,214,254,0.42)', liveLabel:'rgba(240,235,255,0.96)', appLabel:'rgba(196,181,253,0.85)',
      css:{ text:'#E9DEFF', muted:'#C4B5FD', down:'#A78BFA', up:'#C084FC', line:'rgba(167,139,250,0.24)', sig:'rgba(233,222,255,0.85)', sigGlow:'rgba(167,139,250,0.35)', sigLine:'rgba(167,139,250,0.55)' },
    },
    cyber: {
      ocean:'#050510', vigIn:'#0C0824', vigOut:'#020208', grid:'rgba(34,211,238,0.12)',
      land:'#120E2A', border:'#5B21B6', activeFill:'#241A4A', activeLine:'#22D3EE',
      staticLabel:'rgba(165,243,252,0.42)', liveLabel:'rgba(236,254,255,0.96)', appLabel:'rgba(244,114,182,0.85)',
      css:{ text:'#ECFEFF', muted:'#67E8F9', down:'#22D3EE', up:'#F472B6', line:'rgba(34,211,238,0.24)', sig:'rgba(236,254,255,0.85)', sigGlow:'rgba(34,211,238,0.4)', sigLine:'rgba(244,114,182,0.55)' },
    },
    ocean: {
      ocean:'#02100F', vigIn:'#05211D', vigOut:'#010806', grid:'rgba(45,212,191,0.13)',
      land:'#062923', border:'#0F5A4E', activeFill:'#0B4037', activeLine:'#2DD4BF',
      staticLabel:'rgba(153,246,228,0.42)', liveLabel:'rgba(224,255,247,0.96)', appLabel:'rgba(94,234,212,0.85)',
      css:{ text:'#C7FFF4', muted:'#5EEAD4', down:'#2DD4BF', up:'#14B8A6', line:'rgba(45,212,191,0.24)', sig:'rgba(199,255,244,0.85)', sigGlow:'rgba(45,212,191,0.35)', sigLine:'rgba(45,212,191,0.55)' },
    },
    forest: {
      ocean:'#060C06', vigIn:'#0D170D', vigOut:'#030603', grid:'rgba(132,204,22,0.12)',
      land:'#112013', border:'#2F5D32', activeFill:'#1D3A1E', activeLine:'#84CC16',
      staticLabel:'rgba(217,249,157,0.42)', liveLabel:'rgba(246,255,224,0.96)', appLabel:'rgba(190,242,100,0.85)',
      css:{ text:'#E2F5C8', muted:'#BEF264', down:'#A3E635', up:'#84CC16', line:'rgba(132,204,22,0.24)', sig:'rgba(226,245,200,0.85)', sigGlow:'rgba(132,204,22,0.35)', sigLine:'rgba(132,204,22,0.55)' },
    },
    solarized: {
      ocean:'#002B36', vigIn:'#073642', vigOut:'#001E26', grid:'rgba(181,137,0,0.14)',
      land:'#073642', border:'#1565A0', activeFill:'#0F4854', activeLine:'#B58900',
      staticLabel:'rgba(238,232,213,0.42)', liveLabel:'rgba(253,246,227,0.96)', appLabel:'rgba(181,137,0,0.9)',
      css:{ text:'#EEE8D5', muted:'#93A1A1', down:'#B58900', up:'#2AA198', line:'rgba(181,137,0,0.28)', sig:'rgba(238,232,213,0.85)', sigGlow:'rgba(181,137,0,0.35)', sigLine:'rgba(181,137,0,0.55)' },
    },
  };

  const MODES = ['map','nodes','apps','traffic'];
  const SCENE_ANIMATED = new Set(['nodes','apps']);
  // Traffic is the only frame-driven view: no packet canvas, almost free at idle.
  const PANEL_MODES = new Set(['traffic']);
  const MAX_APPS = 10;      // matches maxApps in telemetry.go
  const TRACE_MODES = ['packets','highlight','bubbles','nodes','beams','ripples','comets','radar','constellation','off'];
  const STATIC_MODES = new Set(['highlight','beams','off']);
  const PACKET_MODES = new Set(['packets','comets','ripples']);
  let vizMode = 'map';
  let showGrid = true;
  let showGraph = true;
  let bookmarkKey = '';
  let traceMode = 'packets';
  let currentTheme = 'emerald';

  // ---------- app filter ----------
  const CATEGORIES = ['browser','communication','download','media','work','system','other'];
  const CATEGORY_KEYWORDS = {
    browser: ['chrome','msedge','edge','firefox','opera','brave','vivaldi','safari'],
    communication: ['discord','teams','slack','zoom','skype','telegram','whatsapp','signal'],
    download: ['steam','epic','torrent','qbittorrent','transmission','downloader','wget','curl'],
    media: ['spotify','youtube','netflix','vlc','mpv','plex','twitch','music','video'],
    work: ['code','vscode','office','excel','word','powerpoint','git','docker','node','python','figma'],
    system: ['svchost','system','windows','updater','defender','dnsclient','service','searchapp'],
    other: [],
  };
  const appFilter = { enabled: new Set(CATEGORIES), overrides: {}, hidden: new Set() };
  const normApp = (v) => String(v || '').trim().toLowerCase().replace(/\.exe$/, '');
  function buildAppFilter(s) {
    appFilter.enabled = new Set(Array.isArray(s.enabled_categories)
      ? s.enabled_categories : CATEGORIES);
    appFilter.overrides = {};
    const rules = s.app_categories || {};
    for (const k in rules) {
      if (Object.prototype.hasOwnProperty.call(rules, k)) {
        appFilter.overrides[normApp(k)] = rules[k];
      }
    }
    appFilter.hidden = new Set((Array.isArray(s.hidden_apps) ? s.hidden_apps : []).map(normApp));
  }
  function categoryOf(name) {
    const key = normApp(name);
    if (appFilter.overrides[key] && CATEGORIES.includes(appFilter.overrides[key])) {
      return appFilter.overrides[key];
    }
    for (const cat of CATEGORIES) {
      for (const kw of CATEGORY_KEYWORDS[cat]) {
        if (key.includes(kw)) return cat;
      }
    }
    return 'other';
  }
  function appAllowed(name) {
    const key = normApp(name);
    if (!key || appFilter.hidden.has(key)) return false;
    return appFilter.enabled.has(categoryOf(key));
  }
  function filteredApps(f) {
    return ((f && f.apps) || []).filter((a) => appAllowed(a.name));
  }
  function filteredArcs(f) {
    return ((f && f.arcs) || []).filter((a) => !a.app || appAllowed(a.app));
  }

  function makePalette(t) {
    return {
      ocean:t.ocean, vigIn:t.vigIn, vigOut:t.vigOut, grid:t.grid,
      land:t.land, border:t.border, activeFill:t.activeFill, activeLine:t.activeLine,
      down:t.css.down, up:t.css.up, muted:t.css.muted,
      bdFill:'#B91C1C', bdLine:'#F87171',
      staticLabel:t.staticLabel, liveLabel:t.liveLabel, appLabel:t.appLabel,
    };
  }
  let C = makePalette(THEMES.emerald);

  function applyCssTheme(t) {
    const c = t.css;
    const set = {
      '--text':c.text, '--muted':c.muted, '--down':c.down, '--up':c.up, '--line':c.line,
      '--sig':c.sig, '--sig-glow':c.sigGlow, '--sig-line':c.sigLine,
    };
    for (const k in set) root.style.setProperty(k, set[k]);
  }

  function rgba(hex, a) {
    const h = hex.replace('#', '');
    const n = parseInt(h.length === 3 ? h.split('').map((x) => x + x).join('') : h, 16);
    return 'rgba(' + ((n >> 16) & 255) + ',' + ((n >> 8) & 255) + ',' + (n & 255) + ',' + a + ')';
  }
  const MONO = 'ui-monospace, "Cascadia Mono", Consolas, monospace';

  // small countries/territories missing from the 110m map data (or coded differently)
  const EXTRA_NAMES = {
    SG: 'Singapore', HK: 'Hong Kong', MO: 'Macau', TW: 'Taiwan', XK: 'Kosovo',
    MT: 'Malta', LI: 'Liechtenstein', MC: 'Monaco', SM: 'San Marino',
    VA: 'Vatican City', AD: 'Andorra', GI: 'Gibraltar', JE: 'Jersey', GG: 'Guernsey',
    IM: 'Isle of Man', BM: 'Bermuda', KY: 'Cayman Islands', VG: 'British Virgin Is.',
    VI: 'US Virgin Is.', GU: 'Guam', MP: 'N. Mariana Is.', AS: 'American Samoa',
    AG: 'Antigua and Barbuda', BB: 'Barbados', DM: 'Dominica', GD: 'Grenada',
    KN: 'St Kitts and Nevis', LC: 'St Lucia', VC: 'St Vincent and the Grenadines',
    ST: 'Sao Tome and Principe', CV: 'Cabo Verde', KM: 'Comoros', SC: 'Seychelles',
    MV: 'Maldives', MH: 'Marshall Is.', FM: 'Micronesia', PW: 'Palau',
    NR: 'Nauru', TV: 'Tuvalu', TO: 'Tonga', WS: 'Samoa', CK: 'Cook Is.',
    NU: 'Niue', PN: 'Pitcairn', FK: 'Falkland Is.', GF: 'French Guiana',
    GP: 'Guadeloupe', MQ: 'Martinique', RE: 'Reunion', YT: 'Mayotte',
    PF: 'French Polynesia', WF: 'Wallis and Futuna', BL: 'St Barthelemy',
    MF: 'St Martin', SX: 'Sint Maarten', CW: 'Curacao', AW: 'Aruba',
  };
  const nameOf = (cc) => ccNames.get(cc) || EXTRA_NAMES[cc] || cc;

  // visible latitude band (crops most of Antarctica)
  const LAT_TOP = 84, LAT_BOT = -58;

  const MAX_LOG = 10;      // live country list, up to 10 entries
  const MAX_STREAMS = 10;
  const MAX_PACKETS = 90;   // hard cap; pooled objects, no per-frame allocation
  const FRAME_MS = 32;      // ~30 fps is plenty for a wallpaper

  const mapC = document.getElementById('map');
  const markC = document.getElementById('markers');
  const pktC = document.getElementById('packets');
  const graphC = document.getElementById('speed-graph');
  const mctx = mapC.getContext('2d');
  const kctx = markC.getContext('2d');
  const pctx = pktC.getContext('2d');
  const gctx = graphC ? graphC.getContext('2d') : null;

  let W = 0, H = 0, dpr = 1, scale = 1, ox = 0, oy = 0;
  let features = [];            // [{cc, name, polys}]
  let allPath = null;           // every country, for the one-shot static paint
  let ccPaths = new Map();      // cc -> Path2D[] (used to light up active countries)
  let ccNames = new Map();      // cc -> country name (from world.json)
  let labels = [];              // faint fitted labels for every country
  let lastFrame = null;
  let originXY = null;
  let homeCC = 'BD';        // your location's country; painted once on the static map

  const project = (lon, lat) => [ox + (lon + 180) * scale, oy + (LAT_TOP - lat) * scale];

  // ---------- cheap glow sprites: built once, drawn as images every frame ----------
  function makeSprite(rgb) {
    const c = document.createElement('canvas');
    c.width = c.height = 24;
    const x = c.getContext('2d');
    const g = x.createRadialGradient(12, 12, 0, 12, 12, 12);
    g.addColorStop(0, 'rgba(235, 255, 243, 1)');
    g.addColorStop(0.22, 'rgba(' + rgb + ', 0.95)');
    g.addColorStop(1, 'rgba(' + rgb + ', 0)');
    x.fillStyle = g;
    x.fillRect(0, 0, 24, 24);
    return c;
  }
  const spriteOut = makeSprite('45, 212, 191');  // upload  / teal
  const spriteIn = makeSprite('74, 222, 128');   // download / green
  const packetPool = [];
  const newPacket = () => packetPool.pop() || {};

  // ---------- static map ----------
  function buildPaths() {
    allPath = new Path2D();
    ccPaths = new Map();
    ccNames = new Map();
    labels = [];
    for (const f of features) {
      const p = new Path2D();
      let best = null; // largest ring bbox -> where the label sits

      for (const poly of f.polys) {
        for (const ring of poly) {
          let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
          ring.forEach((pt, i) => {
            const [x, y] = project(pt[0], pt[1]);
            if (i === 0) p.moveTo(x, y); else p.lineTo(x, y);
            if (x < x0) x0 = x;
            if (x > x1) x1 = x;
            if (y < y0) y0 = y;
            if (y > y1) y1 = y;
          });
          p.closePath();
          const area = (x1 - x0) * (y1 - y0);
          if (!best || area > best.area) best = { x0, y0, x1, y1, area };
        }
      }

      allPath.addPath(p);
      if (f.cc && f.cc !== '-99') {
        ccNames.set(f.cc, f.name || f.cc);
        if (!ccPaths.has(f.cc)) ccPaths.set(f.cc, []);
        ccPaths.get(f.cc).push(p);
      }
      if (best && f.name && f.cc !== 'AQ') {
        const w = best.x1 - best.x0;
        const h = best.y1 - best.y0;
        labels.push({
          x: (best.x0 + best.x1) / 2, y: (best.y0 + best.y1) / 2, w, h, text: f.name,
          size: Math.max(5, Math.min(h * 0.55, Math.sqrt(w * h) * 0.34, 26)),
        });
      }
    }
  }

  function fitFont(g, text, size, maxW, maxH) {
    let s = Math.max(4.5, Math.min(size, maxH));
    g.font = '600 ' + s.toFixed(1) + 'px ' + MONO;
    const tw = g.measureText(text).width;
    if (tw > maxW) {
      s = Math.max(4.5, s * maxW / tw);
      g.font = '600 ' + s.toFixed(1) + 'px ' + MONO;
    }
    return g.measureText(text).width;
  }

  function drawStatic() {
    const g = mctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.fillStyle = C.ocean;
    g.fillRect(0, 0, W, H);

    const vig = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2, Math.hypot(W, H) / 2);
    vig.addColorStop(0, C.vigIn);
    vig.addColorStop(1, C.vigOut);
    g.fillStyle = vig;
    g.fillRect(0, 0, W, H);

    // Scene-specific backdrops keep Nodes and Apps from reading as the same
    // ring diagram. Each is one gradient, painted only on repaint.
    if (vizMode === 'nodes' || vizMode === 'apps') {
      const tint = vizMode === 'apps' ? '#F97316' : C.up;
      const glow = g.createRadialGradient(W / 2, H / 2, 0, W / 2, H / 2,
                                          Math.min(W, H) * 0.62);
      glow.addColorStop(0, rgba(tint, 0.10));
      glow.addColorStop(1, rgba(tint, 0));
      g.fillStyle = glow;
      g.fillRect(0, 0, W, H);
    }

    if (showGrid) {
      g.strokeStyle = C.grid;
      g.lineWidth = 1;
      g.beginPath();
      if (vizMode === 'map') {
        for (let lon = -180; lon <= 180; lon += 30) {
          const [x, y1] = project(lon, LAT_TOP);
          const [, y2] = project(lon, LAT_BOT);
          g.moveTo(Math.round(x) + 0.5, y1);
          g.lineTo(Math.round(x) + 0.5, y2);
        }
        for (let lat = -30; lat <= 60; lat += 30) {
          const [x1, y] = project(-180, lat);
          const [x2] = project(180, lat);
          g.moveTo(x1, Math.round(y) + 0.5);
          g.lineTo(x2, Math.round(y) + 0.5);
        }
      } else {
        // plain screen grid: no map projection involved
        const step = 64;
        for (let x = step; x < W; x += step) {
          g.moveTo(Math.round(x) + 0.5, 0);
          g.lineTo(Math.round(x) + 0.5, H);
        }
        for (let y = step; y < H; y += step) {
          g.moveTo(0, Math.round(y) + 0.5);
          g.lineTo(W, Math.round(y) + 0.5);
        }
      }
      g.stroke();
    }

    if (vizMode !== 'map') return; // other scenes only use the dark background

    if (allPath) {
      g.fillStyle = C.land;
      g.fill(allPath);
      g.strokeStyle = C.border;
      g.lineWidth = 1;
      g.lineJoin = 'round';
      g.stroke(allPath);
    }

    // Bangladesh and your location stay red in the base map (painted once)
    for (const cc of homeCC === 'BD' ? ['BD'] : ['BD', homeCC]) {
      const ps = ccPaths.get(cc);
      if (!ps) continue;
      g.save();
      g.fillStyle = C.bdFill;
      g.strokeStyle = C.bdLine;
      g.lineWidth = 1.4;
      g.shadowColor = 'rgba(239, 68, 68, 0.5)';
      g.shadowBlur = 9;
      for (const p of ps) { g.fill(p); g.stroke(p); }
      g.restore();
    }

    // faint country names, each fitted to the size of its own map shape
    g.save();
    g.textAlign = 'left';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    for (const L of labels) {
      if (L.x < -40 || L.x > W + 40 || L.y < -20 || L.y > H + 20) continue;
      const tw = fitFont(g, L.text, L.size, Math.max(14, L.w * 0.94), L.h * 0.9);
      g.lineWidth = 2.6;
      g.strokeStyle = 'rgba(2, 11, 6, 0.92)';
      g.strokeText(L.text, L.x - tw / 2, L.y);
      g.fillStyle = C.staticLabel;
      g.fillText(L.text, L.x - tw / 2, L.y);
    }
    g.restore();
  }

  function layout() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    W = window.innerWidth;
    H = window.innerHeight;
    for (const c of [mapC, markC, pktC]) {
      c.width = Math.max(1, Math.round(W * dpr));
      c.height = Math.max(1, Math.round(H * dpr));
    }
    const span = LAT_TOP - LAT_BOT;
    scale = Math.min(W / 360, H / span);
    ox = (W - 360 * scale) / 2;
    oy = (H - span * scale) / 2;

    // keep the bottom text centered, a few steps below South Africa on the map
    const saY = project(25, -30)[1] + 28;
    const sig = document.getElementById('signature');
    if (sig) sig.style.bottom = Math.max(24, Math.min(H * 0.45, H - saY)).toFixed(0) + 'px';

    buildPaths();
    drawStatic();
    if (lastFrame) syncStreams(lastFrame);
    drawMarkers();
    drawSpeedGraph(lastFrame);
  }

  // ---------- destination streams ----------
  const streams = new Map(); // key -> { cc, name, city, app, x, y, n, nextOut, nextIn, packets:[] }
  const ripples = [];
  const lastPing = new Map();

  // Small rolling history for the Traffic view (60 frames = ~2 minutes).
  const traffic = { rx: [], tx: [], max: 1 };
  function pushTraffic(f) {
    traffic.rx.push(f.rx || 0);
    traffic.tx.push(f.tx || 0);
    if (traffic.rx.length > 60) traffic.rx.shift();
    if (traffic.tx.length > 60) traffic.tx.shift();
    let m = 1024;
    for (const v of traffic.rx) if (v > m) m = v;
    for (const v of traffic.tx) if (v > m) m = v;
    traffic.max = m;
  }

  // Terminal view: logs only meaningful changes, not every frame.
  const term = { lines: [], topApp: '', busy: false, seenCC: new Set(), highAt: 0 };
  function stamp() {
    const d = new Date();
    return [d.getHours(), d.getMinutes(), d.getSeconds()]
      .map((n) => String(n).padStart(2, '0')).join(':');
  }
  function pushLog(text) {
    term.lines.push(stamp() + '  ' + text);
    if (term.lines.length > 14) term.lines.shift();
  }
  function updateTerminal(f) {
    const apps = filteredApps(f).slice(0, MAX_APPS);
    const arcs = filteredArcs(f).slice(0, MAX_STREAMS);
    const top = apps.length ? appName(apps[0]) : '';
    if (top && top !== term.topApp) {
      pushLog('TOP APP   ' + top + (apps[0].dir ? '  [' + apps[0].dir.toUpperCase() + ']' : ''));
      term.topApp = top;
    }
    for (const a of arcs) {
      if (!term.seenCC.has(a.cc)) {
        term.seenCC.add(a.cc);
        pushLog('ROUTE     ' + a.cc + (a.city ? ' / ' + a.city : '') + '  ' + a.n + ' sockets');
      }
    }
    const busy = (f.rx || 0) + (f.tx || 0) > 1024 * 1024;
    if (busy !== term.busy) {
      pushLog(busy ? 'TRAFFIC   HIGH  ' + fmtRate(f.rx) + ' / ' + fmtRate(f.tx)
                   : 'TRAFFIC   IDLE');
      term.busy = busy;
    }
    const high = arcs.find((a) => a.ping > 150);
    const now = Date.now();
    if (high && now - term.highAt > 20000) {
      pushLog('LATENCY   HIGH  ' + high.cc + ' ' + high.ping + 'ms');
      term.highAt = now;
    }
  }

  function syncStreams(f) {
    originXY = f.origin ? project(f.origin.lon, f.origin.lat) : null;
    const arcs = filteredArcs(f).slice(0, MAX_STREAMS);
    const keep = new Set();
    const now = performance.now();
    for (const a of arcs) {
      const key = a.cc + ':' + Math.round(a.lat * 10) + ':' + Math.round(a.lon * 10);
      keep.add(key);
      let s = streams.get(key);
      if (!s) {
        s = {
          cc: a.cc, name: nameOf(a.cc), city: a.city || '',
          app: a.app || '', host: a.host || '',
          ping: a.ping || 0, n: a.n,
          x: 0, y: 0, nextOut: now + Math.random() * 500, nextIn: now + Math.random() * 500,
          packets: [],
        };
        streams.set(key, s);
      }
      s.n = a.n;
      s.name = nameOf(a.cc);
      s.city = a.city || '';
      s.app = a.app || '';
      s.host = a.host || '';
      s.ping = a.ping || 0;
      [s.x, s.y] = project(a.lon, a.lat);
    }
    for (const [key, s] of streams) {
      if (keep.has(key)) continue;
      for (const p of s.packets) if (packetPool.length < MAX_PACKETS) packetPool.push(p);
      streams.delete(key);
    }
  }

  function pingRow(cc, now) {
    if (now - (lastPing.get(cc) || 0) < 650) return;
    lastPing.set(cc, now);
    const li = rowByCC.get(cc);
    if (!li) return;
    li.classList.remove('ping');
    void li.offsetWidth; // restart the CSS animation
    li.classList.add('ping');
  }

  function updatePackets(now) {
    if (!originXY) return;
    const rx = lastFrame ? lastFrame.rx : 0;
    const tx = lastFrame ? lastFrame.tx : 0;
    const outBusy = Math.min(1, Math.log10(1 + tx / 1024) / 3);
    const inBusy = Math.min(1, Math.log10(1 + rx / 1024) / 3);
    let total = 0;
    for (const s of streams.values()) total += s.packets.length;

    for (const s of streams.values()) {
      // outbound (upload) and inbound (download) are emitted independently
      if (tx > 512 && now >= s.nextOut && total < MAX_PACKETS) {
        spawn(s, now, 'out', outBusy); total++;
        s.nextOut = now + 950 - outBusy * 430 + Math.random() * 300;
      }
      if (rx > 512 && now >= s.nextIn && total < MAX_PACKETS) {
        spawn(s, now, 'in', inBusy); total++;
        s.nextIn = now + 950 - inBusy * 430 + Math.random() * 300;
      }
      for (let i = s.packets.length - 1; i >= 0; i--) {
        const p = s.packets[i];
        if (now - p.t0 >= p.dur) {
          ripples.push({ x: p.dir === 'out' ? s.x : originXY[0],
                         y: p.dir === 'out' ? s.y : originXY[1],
                         t0: now, dur: 800, dir: p.dir });
          if (packetPool.length < MAX_PACKETS) packetPool.push(p);
          s.packets.splice(i, 1);
          total--;
        }
      }
    }
    for (let i = ripples.length - 1; i >= 0; i--) {
      if (now - ripples[i].t0 > ripples[i].dur) ripples.splice(i, 1);
    }
  }

  function spawn(s, now, dir, busy) {
    const p = newPacket();
    p.t0 = now;
    p.dur = 1650 - busy * 450 + Math.random() * 550;
    p.sz = 5 + Math.random() * 2.5;
    p.bow = 0.18 + Math.random() * 0.14;
    p.dir = dir;
    s.packets.push(p);
    pingRow(s.cc, now);
  }

  // point on the invisible, upward-bowed path (works in both directions)
  function packetPoint(s, p, u) {
    const out = p.dir === 'out';
    const x0 = out ? originXY[0] : s.x, y0 = out ? originXY[1] : s.y;
    const x1 = out ? s.x : originXY[0], y1 = out ? s.y : originXY[1];
    const dx = x1 - x0, dy = y1 - y0;
    const dist = Math.hypot(dx, dy) || 1;
    let nx = -dy / dist, ny = dx / dist;
    if (ny > 0) { nx = -nx; ny = -ny; }
    const lift = Math.min(dist * p.bow, H * 0.3);
    const cx = (x0 + x1) / 2 + nx * lift, cy = (y0 + y1) / 2 + ny * lift;
    const v = 1 - u;
    return [v * v * x0 + 2 * v * u * cx + u * u * x1,
            v * v * y0 + 2 * v * u * cy + u * u * y1];
  }

  function hudBox() {
    if (root.dataset.hud === 'off') return { x0: 0, x1: 0, y0: 0, y1: 0 };
    const speedOn = el.speed && el.speed.style.display !== 'none';
    const listOn = el.dest && el.dest.style.display !== 'none';
    if (!speedOn && !listOn) return { x0: 0, x1: 0, y0: 0, y1: 0 };
    const left = root.dataset.side === 'left';
    let bottom = 0;
    if (speedOn) bottom = Math.max(bottom, el.speed.getBoundingClientRect().bottom + 10);
    if (listOn) bottom = Math.max(bottom, el.dest.getBoundingClientRect().bottom + 12);
    bottom = Math.min(H, bottom);
    return { x0: left ? 0 : W - 320, x1: left ? 320 : W, y0: 0, y1: bottom };
  }

  // ---------- non-map scenes: static layout shared by both canvases ----------
  // Nodes mode is pure screen geometry: no map projection, no geo origin.
  function sceneCenter() {
    return vizMode === 'nodes'
      ? [W / 2, H / 2] : (originXY || [W / 2, H / 2]);
  }

  function sceneLayout() {
    const pts = Array.from(streams.values()).slice(0, MAX_STREAMS);
    const c = sceneCenter();
    const cx = c[0], cy = c[1];
    const R = Math.min(W, H) * 0.32;
    const n = pts.length || 1;
    const nodes = [];
    for (let i = 0; i < pts.length; i++) {
      const s = pts[i];
      const a = -Math.PI / 2 + i * (Math.PI * 2 / n);
      nodes.push({
        s,
        x: cx + Math.cos(a) * R,
        y: cy + Math.sin(a) * R,
        r: 3 + Math.min(5, Math.log2(1 + s.n)),
        home: s.cc === 'BD' || s.cc === homeCC,
      });
    }
    return { cx, cy, R, nodes };
  }

  function drawSceneMarkers(g) {
    const { cx, cy, nodes } = sceneLayout();
    const accent = C.up;
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';

    // YOUR device is always the centre node
    g.beginPath();
    g.arc(cx, cy, 6, 0, Math.PI * 2);
    g.fillStyle = rgba(C.bdLine, 0.3);
    g.fill();
    g.strokeStyle = C.bdLine;
    g.lineWidth = 1.6;
    g.stroke();
    g.font = '700 10px ' + MONO;
    g.fillStyle = C.bdLine;
    g.fillText('YOU', cx, cy + 20);

    for (const nd of nodes) {
      const s = nd.s;
      const col = nd.home ? C.bdLine : accent;
      g.beginPath();
      g.arc(nd.x, nd.y, nd.r, 0, Math.PI * 2);
      g.fillStyle = rgba(col, 0.22);
      g.fill();
      g.strokeStyle = col;
      g.lineWidth = 1.2;
      g.stroke();

      // every node gets a name - no anonymous dots
      const primary = s.city ? nameOf(s.cc) + ' (' + s.city + ')' : nameOf(s.cc);
      let fs = 10.5;
      g.font = '700 ' + fs + 'px ' + MONO;
      let tw = g.measureText(primary).width;
      const maxW = Math.min(220, W - 24);
      if (tw > maxW) {
        fs = Math.max(8, fs * maxW / tw);
        g.font = '700 ' + fs + 'px ' + MONO;
      }
      const lx = Math.max(tw / 2 + 12, Math.min(W - tw / 2 - 12, nd.x));
      let ly = nd.y + 17;
      if (ly + 16 > H - 8) ly = nd.y - 17;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(0, 0, 0, 0.95)';
      g.strokeText(primary, lx, ly);
      g.fillStyle = nd.home ? C.bdLine : C.liveLabel;
      g.fillText(primary, lx, ly);

      const second = [s.host || s.app, s.ping ? s.ping + 'ms' : ''].filter(Boolean).join('  ');
      if (second) {
        g.font = '600 9px ' + MONO;
        g.strokeText(second, lx, ly + 12);
        g.fillStyle = C.appLabel;
        g.fillText(second, lx, ly + 12);
      }
    }
    g.restore();
  }

  // animated geometry only; all text stays on the slow marker canvas
  function drawScene(g, now) {
    const { cx, cy, nodes } = sceneLayout();
    const col = C.up;
    nodes.forEach((nd, i) => {
      const cc = nd.home ? C.bdLine : col;
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(nd.x, nd.y);
      g.strokeStyle = rgba(cc, 0.28);
      g.lineWidth = 1;
      g.stroke();
      const u = (now / 2200 + i * 0.17) % 1;
      g.beginPath();
      g.arc(cx + (nd.x - cx) * u, cy + (nd.y - cy) * u, 2, 0, Math.PI * 2);
      g.fillStyle = rgba(cc, 0.8);
      g.fill();
    });
  }

  // ---------- apps mode: INTERNET in the middle, one node per active app ----------
  function appLayout() {
    const apps = filteredApps(lastFrame || {}).slice(0, MAX_APPS);
    const cx = W / 2, cy = H / 2;
    const R = Math.max(90, Math.min(W, H) * 0.31);
    const n = apps.length || 1;
    return {
      cx, cy, apps,
      nodes: apps.map((a, i) => {
        const ang = -Math.PI / 2 + i * (Math.PI * 2 / n);
        return {
          a,
          x: cx + Math.cos(ang) * R,
          y: cy + Math.sin(ang) * R,
          r: 5 + Math.min(5, Math.log2(1 + a.sockets)),
        };
      }),
    };
  }

  function dirColor(dir) {
    return dir === 'in' ? C.down : dir === 'out' ? C.up : C.activeLine;
  }
  function appName(a) {
    return String(a.host || a.name || 'app').replace(/\.exe$/i, '');
  }

  function fitLabel(g, text, x, maxW, fs, weight) {
    g.font = weight + ' ' + fs.toFixed(1) + 'px ' + MONO;
    let tw = g.measureText(text).width;
    if (tw > maxW) {
      fs = Math.max(7.5, fs * maxW / tw);
      g.font = weight + ' ' + fs.toFixed(1) + 'px ' + MONO;
      tw = g.measureText(text).width;
    }
    return { tw, font: g.font, lx: Math.max(tw / 2 + 10, Math.min(W - tw / 2 - 10, x)) };
  }

  function drawAppMarkers(g) {
    const { cx, cy, nodes } = appLayout();
    const f = lastFrame || {};
    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';

    // the centre node is the internet itself
    g.save();
    g.shadowColor = rgba(C.activeLine, 0.65);
    g.shadowBlur = 16;
    g.beginPath();
    g.arc(cx, cy, 9, 0, Math.PI * 2);
    g.fillStyle = rgba(C.activeLine, 0.28);
    g.fill();
    g.strokeStyle = C.activeLine;
    g.lineWidth = 1.8;
    g.stroke();
    g.restore();
    g.font = '700 11px ' + MONO;
    g.lineWidth = 3;
    g.strokeStyle = 'rgba(2, 11, 6, 0.96)';
    g.strokeText('INTERNET', cx, cy - 22);
    g.fillStyle = C.liveLabel;
    g.fillText('INTERNET', cx, cy - 22);
    const hub = '↓ ' + fmtRate(f.rx || 0) + '   ↑ ' + fmtRate(f.tx || 0);
    g.font = '600 9px ' + MONO;
    g.strokeText(hub, cx, cy + 22);
    g.fillStyle = C.muted;
    g.fillText(hub, cx, cy + 22);

    const hb = hudBox();
    const placed = [];
    for (const nd of nodes) {
      const a = nd.a;
      const col = dirColor(a.dir);
      g.beginPath();
      g.arc(nd.x, nd.y, nd.r, 0, Math.PI * 2);
      g.fillStyle = rgba(col, 0.25);
      g.fill();
      g.strokeStyle = col;
      g.lineWidth = 1.4;
      g.stroke();

      const name = appName(a);
      const label = fitLabel(g, name, nd.x, Math.min(240, W - 24), 11, '700');
      let ly = nd.y + nd.r + 12;
      // flip above the node when the text would sit under the HUD
      if (label.lx - label.tw / 2 < hb.x1 && label.lx + label.tw / 2 > hb.x0 &&
          ly > hb.y0 && ly - 10 < hb.y1) {
        ly = nd.y - nd.r - 24;
      }
      for (let tries = 0; tries < 3; tries++) {
        const hit = placed.find((q) => Math.abs(q.y - ly) < 25 &&
          Math.abs(q.x - label.lx) < (q.w + label.tw) / 2 + 6);
        if (!hit) break;
        ly += 26;
      }
      placed.push({ x: label.lx, y: ly, w: label.tw });
      if (ly > H - 34) ly = Math.max(14, nd.y - nd.r - 24);

      g.font = label.font;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(2, 11, 6, 0.96)';
      g.strokeText(name, label.lx, ly);
      g.fillStyle = C.liveLabel;
      g.fillText(name, label.lx, ly);

      // direction badge + that app's estimated down/up speed
      const badge = (a.dir || 'idle').toUpperCase();
      const speeds = '≈ ↓ ' + fmtRate(a.rx || 0) + '  ↑ ' + fmtRate(a.tx || 0);
      g.font = '700 9px ' + MONO;
      const bw = g.measureText(badge).width + 8;
      const bx = Math.max(bw / 2 + 10, Math.min(W - bw / 2 - 10, label.lx));
      g.fillStyle = rgba(col, 0.18);
      g.fillRect(bx - bw / 2, ly + 5, bw, 11);
      g.strokeStyle = rgba(col, 0.6);
      g.lineWidth = 1;
      g.strokeRect(bx - bw / 2, ly + 5, bw, 11);
      g.fillStyle = col;
      g.fillText(badge, bx, ly + 11);
      g.font = '600 9px ' + MONO;
      const sw = g.measureText(speeds).width;
      const sx = Math.max(sw / 2 + 10, Math.min(W - sw / 2 - 10, label.lx));
      g.lineWidth = 2.4;
      g.strokeStyle = 'rgba(2, 11, 6, 0.95)';
      g.strokeText(speeds, sx, ly + 25);
      g.fillStyle = C.appLabel;
      g.fillText(speeds, sx, ly + 25);
    }
    g.restore();
  }

  // animated links only; all text stays on the slow marker canvas
  function drawAppScene(g, now) {
    const { cx, cy, nodes } = appLayout();
    nodes.forEach((nd, i) => {
      const a = nd.a;
      const col = dirColor(a.dir);
      const busy = Math.min(1, Math.log10(1 + (a.rx || 0) + (a.tx || 0)) / 5);
      g.beginPath();
      g.moveTo(cx, cy);
      g.lineTo(nd.x, nd.y);
      g.strokeStyle = rgba(col, 0.18 + busy * 0.18);
      g.lineWidth = 0.8 + busy;
      g.stroke();

      const phase = (now / 2200 + i * 0.17) % 1;
      const at = (fromCentre, u) => {
        const t = fromCentre ? u : 1 - u;
        return [cx + (nd.x - cx) * t, cy + (nd.y - cy) * t];
      };
      if (a.dir === 'both') { // one packet each way at the same time
        for (const fromCentre of [true, false]) {
          const [x, y] = at(fromCentre, phase);
          g.beginPath();
          g.arc(x, y, 2.1, 0, Math.PI * 2);
          g.fillStyle = rgba(fromCentre ? C.up : C.down, 0.85);
          g.fill();
        }
      } else {
        const [x, y] = at(a.dir === 'in', phase);
        g.beginPath();
        g.arc(x, y, 2.1, 0, Math.PI * 2);
        g.fillStyle = rgba(col, 0.85);
        g.fill();
      }
    });
  }

  // ---------- compact data views: no packets, no gradients, frame-driven only ----------
  const clamp01 = (v) => Math.max(0, Math.min(1, v || 0));
  const cut = (s, n) => {
    const t = String(s || '');
    return t.length > n ? t.slice(0, n - 1) + '…' : t;
  };

  function panelText(g, text, x, y, size, color, weight, align) {
    g.font = (weight || '600') + ' ' + size + 'px ' + MONO;
    g.textAlign = align || 'left';
    g.textBaseline = 'middle';
    g.fillStyle = color || C.liveLabel;
    g.fillText(String(text), x, y);
    g.textAlign = 'left';
  }
  function panelTitle(g, title, sub) {
    g.save();
    panelText(g, title, 28, 34, 13, C.liveLabel, '700');
    if (sub) panelText(g, sub, 28, 54, 9, C.muted, '600');
    g.strokeStyle = C.grid;
    g.lineWidth = 1;
    g.beginPath();
    g.moveTo(28, 68.5);
    g.lineTo(W - 28, 68.5);
    g.stroke();
    g.restore();
  }
  function panelBar(g, x, y, w, h, pct, color) {
    g.fillStyle = 'rgba(255,255,255,0.055)';
    g.fillRect(x, y, w, h);
    g.fillStyle = color || C.activeLine;
    g.fillRect(x, y, w * clamp01(pct), h);
  }
  function drawSeries(g, arr, max, color, x, y, w, h) {
    if (arr.length < 2) return;
    g.beginPath();
    for (let i = 0; i < arr.length; i++) {
      const px = x + i / (arr.length - 1) * w;
      const py = y + h - clamp01(arr[i] / max) * h * 0.92;
      if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
    }
    g.strokeStyle = color;
    g.lineWidth = 1.6;
    g.lineJoin = 'round';
    g.stroke();
  }
  // Bottom-left overlay. Repainted only on telemetry frames, resize and theme
  // changes - it never joins the 30 fps packet loop.
  function drawSpeedGraph(f) {
    if (!graphC || !gctx || !showGraph || root.dataset.hud === 'off') return;
    const w = graphC.clientWidth || 280;
    const h = graphC.clientHeight || 88;
    const d = Math.min(window.devicePixelRatio || 1, 2);
    const pw = Math.max(1, Math.round(w * d));
    const ph = Math.max(1, Math.round(h * d));
    if (graphC.width !== pw || graphC.height !== ph) {
      graphC.width = pw;
      graphC.height = ph;
    }
    const g = gctx;
    g.setTransform(d, 0, 0, d, 0, 0);
    g.clearRect(0, 0, w, h);
    const x = 10, y = 22, gw = w - 20, gh = h - 30;
    g.fillStyle = rgba(C.activeLine, 0.045);
    g.fillRect(x, y, gw, gh);
    g.strokeStyle = C.grid;
    g.lineWidth = 1;
    for (let i = 0; i <= 2; i++) {
      const yy = Math.round(y + i * gh / 2) + 0.5;
      g.beginPath(); g.moveTo(x, yy); g.lineTo(x + gw, yy); g.stroke();
    }
    panelText(g, 'NET FLOW', x, 11, 8, C.muted, '700');
    panelText(g, '↓ ' + fmtRate((f && f.rx) || 0), x + 58, 11, 9, C.down, '700');
    panelText(g, '↑ ' + fmtRate((f && f.tx) || 0), w - x, 11, 9, C.up, '700', 'right');
    drawSeries(g, traffic.rx, traffic.max, C.down, x, y, gw, gh);
    drawSeries(g, traffic.tx, traffic.max, C.up, x, y, gw, gh);
  }

  function pingColor(ms) {
    return ms <= 50 ? C.down : ms <= 150 ? C.activeLine : '#F87171';
  }

  function drawDashboard(g, f) {
    panelTitle(g, 'NETWORK DASHBOARD', (f.sockets || 0) + ' SOCKETS · ' + (f.countries || 0) + ' COUNTRIES · LIVE');
    const topH = Math.max(74, Math.min(150, H * 0.22));
    const cy = 90 + topH / 2;
    const big = Math.min(34, topH * 0.44);
    panelText(g, 'DOWNLOAD', W / 4, cy - 22, 10, C.muted, '700', 'center');
    panelText(g, fmtRate(f.rx || 0), W / 4, cy + 10, big, C.down, '700', 'center');
    panelText(g, 'UPLOAD', W * 0.75, cy - 22, 10, C.muted, '700', 'center');
    panelText(g, fmtRate(f.tx || 0), W * 0.75, cy + 10, big, C.up, '700', 'center');
    const apps = filteredApps(f).slice(0, 5);
    const arcs = filteredArcs(f).slice(0, 1);
    let y = 90 + topH + 14;
    panelText(g, 'TOP APPLICATIONS', 28, y, 10, C.muted, '700');
    y += 20;
    const rowH = Math.max(24, Math.min(38, (H - y - 30) / Math.max(1, apps.length)));
    let top = 1;
    for (const a of apps) top = Math.max(top, (a.rx || 0) + (a.tx || 0));
    apps.forEach((a, i) => {
      const ry = y + i * rowH;
      panelText(g, String(i + 1).padStart(2, '0'), 34, ry, 9, C.muted, '700');
      panelText(g, cut(appName(a), 26), 66, ry, 11, C.liveLabel, '700');
      panelText(g, (a.dir || 'idle').toUpperCase() + '  ' + a.sockets + ' skt', 66 + Math.min(240, W * 0.28), ry, 9, C.appLabel);
      panelText(g, '≈ ' + fmtRate((a.rx || 0) + (a.tx || 0)), W - 34, ry, 10, dirColor(a.dir), '700', 'right');
      panelBar(g, 66, ry + 9, Math.max(60, W - 220), 3, ((a.rx || 0) + (a.tx || 0)) / top, dirColor(a.dir));
    });
    if (arcs.length) {
      panelText(g, 'TOP COUNTRY  ' + nameOf(arcs[0].cc) + '  ·  ' + arcs[0].n + ' sockets',
                28, H - 18, 10, C.appLabel, '700');
    }
  }

  function drawTraffic(g, f) {
    panelTitle(g, 'LIVE THROUGHPUT', 'LAST ' + Math.max(1, traffic.rx.length) + ' SAMPLES · ~2 MINUTES');
    const x = 38, y = 90, w = W - 76, h = H - 160;
    g.save();
    g.strokeStyle = C.grid;
    g.lineWidth = 1;
    for (let i = 0; i <= 4; i++) {
      const yy = Math.round(y + i * h / 4) + 0.5;
      g.beginPath(); g.moveTo(x, yy); g.lineTo(x + w, yy); g.stroke();
      panelText(g, fmtRate(traffic.max * (1 - i / 4)), x - 8, yy, 8, C.muted, '600', 'right');
    }
    for (let i = 0; i <= 6; i++) {
      const xx = Math.round(x + i * w / 6) + 0.5;
      g.beginPath(); g.moveTo(xx, y); g.lineTo(xx, y + h); g.stroke();
    }
    drawSeries(g, traffic.rx, traffic.max, C.down, x, y, w, h);
    drawSeries(g, traffic.tx, traffic.max, C.up, x, y, w, h);
    g.restore();
    panelText(g, '● DOWN ' + fmtRate(f.rx || 0), 38, H - 30, 11, C.down, '700');
    panelText(g, '● UP ' + fmtRate(f.tx || 0), 190, H - 30, 11, C.up, '700');
    panelText(g, 'PEAK ' + fmtRate(traffic.max), W - 38, H - 30, 10, C.appLabel, '700', 'right');
  }

  function drawCountries(g, f) {
    panelTitle(g, 'TOP COUNTRIES', 'RANKED BY OPEN SOCKETS');
    const arcs = filteredArcs(f).slice().sort((a, b) => b.n - a.n).slice(0, 10);
    if (!arcs.length) { panelText(g, 'NO EXTERNAL CONNECTIONS', 28, 110, 12, C.muted, '700'); return; }
    const y0 = 88, rowH = Math.max(24, Math.min(48, (H - y0 - 24) / arcs.length));
    const top = arcs[0].n || 1;
    arcs.forEach((a, i) => {
      const y = y0 + i * rowH;
      panelText(g, String(i + 1).padStart(2, '0'), 34, y, 9, C.muted, '700');
      panelText(g, cut(nameOf(a.cc), 24), 66, y - 5, 11, C.liveLabel, '700');
      const second = [a.city, a.host || a.app, a.ping ? a.ping + 'ms' : ''].filter(Boolean).join(' · ');
      panelText(g, cut(second, 54), 66, y + 9, 9, C.appLabel);
      panelText(g, a.n + ' skt', W - 34, y, 10, C.liveLabel, '700', 'right');
      panelBar(g, 66, y + 16, Math.max(60, W - 170), 3, a.n / top, C.activeLine);
    });
  }

  function drawAppsBar(g, f) {
    panelTitle(g, 'TOP APPLICATIONS', 'ESTIMATED PER-APP DOWNLOAD / UPLOAD');
    const apps = filteredApps(f).slice()
      .sort((a, b) => ((b.rx || 0) + (b.tx || 0)) - ((a.rx || 0) + (a.tx || 0))).slice(0, 10);
    if (!apps.length) { panelText(g, 'NO ACTIVE APPLICATIONS', 28, 110, 12, C.muted, '700'); return; }
    const y0 = 88, rowH = Math.max(24, Math.min(48, (H - y0 - 24) / apps.length));
    let top = 1;
    for (const a of apps) top = Math.max(top, (a.rx || 0) + (a.tx || 0));
    apps.forEach((a, i) => {
      const y = y0 + i * rowH;
      const col = dirColor(a.dir);
      panelText(g, String(i + 1).padStart(2, '0'), 34, y, 9, C.muted, '700');
      panelText(g, cut(appName(a), 26), 66, y - 6, 11, C.liveLabel, '700');
      panelText(g, (a.dir || 'idle').toUpperCase() + ' · ' + a.sockets + ' sockets · ' + Math.round(a.share || 0) + '%',
                66, y + 8, 9, col);
      panelText(g, '≈ ↓ ' + fmtRate(a.rx || 0) + '  ↑ ' + fmtRate(a.tx || 0), W - 34, y, 10, col, '700', 'right');
      panelBar(g, 66, y + 15, Math.max(60, W - 170), 3, ((a.rx || 0) + (a.tx || 0)) / top, col);
    });
  }

  function drawLatency(g, f) {
    panelTitle(g, 'LATENCY MONITOR', 'ROUND-TRIP TIME BY DESTINATION');
    const arcs = filteredArcs(f).filter((a) => a.ping > 0).sort((a, b) => a.ping - b.ping).slice(0, 10);
    if (!arcs.length) { panelText(g, 'NO PING DATA YET', 28, 110, 12, C.muted, '700'); return; }
    const avg = Math.round(arcs.reduce((s, a) => s + a.ping, 0) / arcs.length);
    panelText(g, 'AVG ' + avg + 'ms', W - 28, 34, 10, C.appLabel, '700', 'right');
    const y0 = 88, rowH = Math.max(24, Math.min(48, (H - y0 - 24) / arcs.length));
    arcs.forEach((a, i) => {
      const y = y0 + i * rowH;
      const col = pingColor(a.ping);
      panelText(g, cut(nameOf(a.cc), 24), 34, y - 5, 11, C.liveLabel, '700');
      panelText(g, cut([a.city, a.host || a.app].filter(Boolean).join(' · '), 48), 34, y + 9, 9, C.appLabel);
      panelText(g, a.ping + 'ms', W - 34, y, 12, col, '700', 'right');
      panelBar(g, Math.min(240, W * 0.34), y + 14, Math.max(60, W * 0.45), 4,
               clamp01(a.ping / 300), col);
    });
  }

  function drawDirections(g, f) {
    panelTitle(g, 'IN / OUT SPLIT', 'WHICH APPS ARE DOWNLOADING AND UPLOADING');
    const apps = filteredApps(f);
    const down = apps.slice().sort((a, b) => (b.rx || 0) - (a.rx || 0)).slice(0, 5);
    const up = apps.slice().sort((a, b) => (b.tx || 0) - (a.tx || 0)).slice(0, 5);
    const colW = (W - 84) / 2;
    const drawCol = (list, x, label, key, color) => {
      panelText(g, label, x, 92, 11, color, '700');
      let top = 1;
      for (const a of list) top = Math.max(top, a[key] || 0);
      list.forEach((a, i) => {
        const y = 124 + i * Math.max(30, Math.min(52, (H - 150) / 5));
        panelText(g, cut(appName(a), 20), x, y - 6, 10, C.liveLabel, '700');
        panelText(g, fmtRate(a[key] || 0), x + colW - 8, y - 6, 10, color, '700', 'right');
        panelBar(g, x, y + 9, colW - 16, 3, (a[key] || 0) / top, color);
      });
    };
    drawCol(down, 28, '↓ DOWNLOAD', 'rx', C.down);
    drawCol(up, 56 + colW, '↑ UPLOAD', 'tx', C.up);
  }

  function drawConnections(g, f) {
    panelTitle(g, 'LIVE CONNECTIONS', (f.sockets || 0) + ' OPEN SOCKETS · TOP DESTINATIONS');
    const arcs = filteredArcs(f).slice().sort((a, b) => b.n - a.n).slice(0, 10);
    if (!arcs.length) { panelText(g, 'NO EXTERNAL CONNECTIONS', 28, 110, 12, C.muted, '700'); return; }
    const xRank = 34, xName = 66, xApp = Math.max(230, W * 0.42), xSock = W - 150, xPing = W - 34;
    panelText(g, '#', xRank, 88, 9, C.muted, '700');
    panelText(g, 'DESTINATION', xName, 88, 9, C.muted, '700');
    panelText(g, 'APP / CITY', xApp, 88, 9, C.muted, '700');
    panelText(g, 'SOCKETS', xSock, 88, 9, C.muted, '700', 'right');
    panelText(g, 'PING', xPing, 88, 9, C.muted, '700', 'right');
    const rowH = Math.max(24, Math.min(44, (H - 112) / arcs.length));
    arcs.forEach((a, i) => {
      const y = 108 + i * rowH;
      panelText(g, String(i + 1).padStart(2, '0'), xRank, y, 9, C.muted, '700');
      panelText(g, cut(nameOf(a.cc), 22), xName, y, 10, C.liveLabel, '700');
      panelText(g, cut([a.host || a.app, a.city].filter(Boolean).join(' / '), 30), xApp, y, 9, C.appLabel);
      panelText(g, a.n, xSock, y, 10, C.liveLabel, '700', 'right');
      panelText(g, a.ping ? a.ping + 'ms' : '—', xPing, y, 10, a.ping ? pingColor(a.ping) : C.muted, '700', 'right');
      g.strokeStyle = C.grid;
      g.beginPath(); g.moveTo(28, y + rowH * 0.5 + 0.5); g.lineTo(W - 28, y + rowH * 0.5 + 0.5); g.stroke();
    });
  }

  function drawTerminal(g, f) {
    panelTitle(g, 'EVENT LOG', 'DIAGNOSTIC CONSOLE · NO MAP');
    const lines = term.lines.length ? term.lines : ['--:--:--  WAITING FOR EVENTS...'];
    const rowH = Math.max(22, Math.min(30, (H - 110) / lines.length));
    lines.forEach((line, i) => {
      const y = 92 + i * rowH;
      const last = i === lines.length - 1;
      panelText(g, cut(line, Math.max(28, Math.floor((W - 64) / 7))), 28, y,
                last ? 11 : 10, last ? C.liveLabel : C.appLabel, last ? '700' : '600');
    });
    panelText(g, '↓ ' + fmtRate(f.rx || 0) + '  ↑ ' + fmtRate(f.tx || 0) + '  ·  ' +
                 (f.sockets || 0) + ' sockets', 28, H - 22, 9, C.muted, '600');
  }

  function drawMinimal(g, f) {
    const cx = W / 2, cy = H / 2;
    const big = Math.min(46, W / 12);
    panelText(g, 'DOWNLOAD', cx, cy - big * 0.95, 10, C.muted, '700', 'center');
    panelText(g, fmtRate(f.rx || 0), cx, cy - big * 0.45, big, C.down, '700', 'center');
    panelText(g, 'UPLOAD', cx, cy + big * 0.42, 10, C.muted, '700', 'center');
    panelText(g, fmtRate(f.tx || 0), cx, cy + big * 0.95, big * 0.8, C.up, '700', 'center');
    panelText(g, 'NETPULSE MAP', cx, H - 28, 9, C.appLabel, '700', 'center');
  }

  function drawPanel(g, f) {
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);

    // Traffic is the only frame-driven view. One gradient, no packet canvas.
    g.fillStyle = C.ocean;
    g.fillRect(0, 0, W, H);
    const grad = g.createLinearGradient(0, 68, 0, H);
    grad.addColorStop(0, rgba(C.down, 0.055));
    grad.addColorStop(1, rgba(C.up, 0.02));
    g.fillStyle = grad;
    g.fillRect(0, 68, W, H - 68);
    drawTraffic(g, f);
  }

  // ---------- markers: text + country glow, only on frame arrival / resize ----------
  function drawMarkers() {
    const g = kctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const f = lastFrame;
    if (!f) return;

    if (PANEL_MODES.has(vizMode)) {
      drawPanel(g, f);
      return;
    }
    if (vizMode === 'apps') {
      drawAppMarkers(g);
      return;
    }
    if (vizMode !== 'map') {
      drawSceneMarkers(g);
      return;
    }

    const isHome = (cc) => cc === 'BD' || cc === homeCC;

    g.save();
    g.fillStyle = C.activeFill;
    g.strokeStyle = C.activeLine;
    g.lineWidth = 1.2;
    g.shadowColor = 'rgba(34, 197, 94, 0.5)';
    g.shadowBlur = 8;
    for (const a of filteredArcs(f)) {
      if (isHome(a.cc)) continue; // keep red countries red
      const ps = ccPaths.get(a.cc);
      if (!ps) continue;
      for (const p of ps) { g.fill(p); g.stroke(p); }
    }
    g.restore();

    if (originXY) {
      g.save();
      g.shadowColor = 'rgba(239, 68, 68, 0.95)';
      g.shadowBlur = 12;
      g.beginPath();
      g.arc(originXY[0], originXY[1], 4.5, 0, Math.PI * 2);
      g.fillStyle = '#EF4444';
      g.fill();
      g.restore();
    }

    g.save();
    g.textAlign = 'center';
    g.textBaseline = 'middle';
    g.lineJoin = 'round';
    const hb = hudBox();
    const placed = [];

    for (const s of streams.values()) {
      g.beginPath();
      g.arc(s.x, s.y, 3.1, 0, Math.PI * 2);
      g.fillStyle = 'rgba(210, 255, 226, 0.95)';
      g.fill();
      g.beginPath();
      g.arc(s.x, s.y, 7.5, 0, Math.PI * 2);
      g.strokeStyle = isHome(s.cc) ? 'rgba(248, 113, 113, 0.6)' : 'rgba(74, 222, 128, 0.45)';
      g.lineWidth = 1;
      g.stroke();

      const primary = s.city ? s.name + ' (' + s.city + ')' : s.name;
      let fs = Math.min(13, 10.5 + Math.log2(1 + s.n));
      const maxW = Math.min(270, W - 20);
      g.font = '700 ' + fs.toFixed(1) + 'px ' + MONO;
      let tw = g.measureText(primary).width;
      if (tw > maxW) {
        fs = Math.max(8.5, fs * maxW / tw);
        g.font = '700 ' + fs.toFixed(1) + 'px ' + MONO;
        tw = g.measureText(primary).width;
      }

      // the name sits a few steps directly below the dot, centered on it
      let lx = Math.max(tw / 2 + 10, Math.min(W - tw / 2 - 10, s.x));
      let ly = Math.min(H - 26, s.y + 18);

      // if that spot is under the top-left overlays, flip to just above the dot
      if (lx - tw / 2 < hb.x1 && lx + tw / 2 > hb.x0 && ly > hb.y0 && ly - 9 < hb.y1) {
        ly = Math.max(22, s.y - 18);
      }

      // only tiny nudges for neighbours - never jump far from the dot
      for (let tries = 0; tries < 3; tries++) {
        const hit = placed.find((q) => Math.abs(q.y - ly) < 16 &&
          Math.abs(q.x - lx) < (q.w + tw) / 2 + 6);
        if (!hit) break;
        ly += 15;
      }
      placed.push({ x: lx, y: ly, w: tw });

      g.lineWidth = 3;
      g.strokeStyle = 'rgba(2, 11, 6, 0.96)';
      g.strokeText(primary, lx, ly);
      g.fillStyle = C.liveLabel;
      g.fillText(primary, lx, ly);

      const second = [s.host || s.app, s.ping ? s.ping + 'ms' : ''].filter(Boolean).join('  ');
      if (second) {
        g.font = '600 9.5px ' + MONO;
        g.lineWidth = 2.4;
        g.strokeText(second, lx, ly + 13);
        g.fillStyle = C.appLabel;
        g.fillText(second, lx, ly + 13);
      }
    }
    g.restore();
  }

  // ---------- trace layer: overlays every mode, no text, no shadowBlur ----------
  // Run fn with the origin + streams temporarily placed at pure screen
  // coordinates, so Nodes mode never touches the map projection. Restored after.
  function withNodeCoords(fn) {
    const savedOrigin = originXY;
    const savedXY = [];
    originXY = sceneCenter();
    for (const nd of sceneLayout().nodes) {
      savedXY.push([nd.s, nd.s.x, nd.s.y]);
      nd.s.x = nd.x;
      nd.s.y = nd.y;
    }
    try { fn(); } finally {
      originXY = savedOrigin;
      for (const [s, x, y] of savedXY) { s.x = x; s.y = y; }
    }
  }

  function drawPackets(now) {
    const g = pctx;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    if (PANEL_MODES.has(vizMode)) return; // traffic never animates
    if (vizMode === 'nodes') {
      drawScene(g, now);
      withNodeCoords(() => drawTrace(g, now));
      return;
    }
    if (vizMode === 'apps') {
      drawAppScene(g, now);
      return;
    }
    drawTrace(g, now);
  }

  function drawTrace(g, now) {
    if (!originXY) return;
    switch (traceMode) {
      case 'off':
      case 'highlight': return; // the country glow lives on the marker canvas
      case 'beams': drawBeams(g); return;
      case 'nodes': drawNodes(g, now); return;
      case 'radar': drawRadar(g, now); return;
      case 'bubbles': drawBubbles(g, now); return;
      case 'constellation': drawConstellation(g, now); return;
      default: drawParticles(g, now); return; // packets / comets / ripples
    }
  }

  function drawBeams(g) {
    const col = C.activeLine;
    for (const s of streams.values()) {
      const n = Math.log2(1 + s.n);
      g.beginPath();
      g.moveTo(originXY[0], originXY[1]);
      g.lineTo(s.x, s.y);
      g.strokeStyle = rgba(col, 0.1 + Math.min(0.4, n * 0.09));
      g.lineWidth = 0.6 + Math.min(2.4, n * 0.5);
      g.stroke();
    }
    g.beginPath();
    g.arc(originXY[0], originXY[1], 4, 0, Math.PI * 2);
    g.fillStyle = rgba(col, 0.8);
    g.fill();
  }

  function drawNodes(g, now) {
    const col = C.activeLine;
    const t = now / 2200;
    g.beginPath();
    g.arc(originXY[0], originXY[1], 6, 0, Math.PI * 2);
    g.fillStyle = rgba(col, 0.22);
    g.fill();
    g.strokeStyle = rgba(col, 0.9);
    g.lineWidth = 1.4;
    g.stroke();

    let i = 0;
    for (const s of streams.values()) {
      g.beginPath();
      g.moveTo(originXY[0], originXY[1]);
      g.lineTo(s.x, s.y);
      g.strokeStyle = rgba(col, 0.22);
      g.lineWidth = 1;
      g.stroke();

      const u = (t + i * 0.17) % 1;
      g.beginPath();
      g.arc(originXY[0] + (s.x - originXY[0]) * u,
            originXY[1] + (s.y - originXY[1]) * u, 2, 0, Math.PI * 2);
      g.fillStyle = rgba(col, 0.85);
      g.fill();

      const r = 3 + Math.min(5, Math.log2(1 + s.n));
      g.beginPath();
      g.arc(s.x, s.y, r, 0, Math.PI * 2);
      g.fillStyle = rgba(col, 0.16);
      g.fill();
      g.strokeStyle = rgba(col, 0.55);
      g.lineWidth = 1;
      g.stroke();
      i++;
    }
  }

  function drawRadarGrid(g) {
    const c = sceneCenter();
    const R = Math.min(W, H) * 0.46;
    g.save();
    g.strokeStyle = rgba(C.activeLine, 0.24);
    g.lineWidth = 1.2;
    for (let i = 1; i <= 4; i++) {
      g.beginPath();
      g.arc(c[0], c[1], R * i / 4, 0, Math.PI * 2);
      g.stroke();
    }
    g.beginPath();
    g.moveTo(c[0] - R, c[1]); g.lineTo(c[0] + R, c[1]);
    g.moveTo(c[0], c[1] - R); g.lineTo(c[0], c[1] + R);
    g.stroke();
    panelText(g, 'N', c[0], c[1] - R - 8, 9, C.muted, '700', 'center');
    panelText(g, 'S', c[0], c[1] + R + 8, 9, C.muted, '700', 'center');
    panelText(g, 'E', c[0] + R + 8, c[1], 9, C.muted, '700', 'center');
    panelText(g, 'W', c[0] - R - 8, c[1], 9, C.muted, '700', 'center');
    g.restore();
  }

  function drawRadar(g, now) {
    const col = C.activeLine;
    const R = Math.min(W, H) * 0.46;
    const a = (now / 3200) * Math.PI * 2;
    g.beginPath();
    g.moveTo(originXY[0], originXY[1]);
    g.arc(originXY[0], originXY[1], R, a - 0.35, a);
    g.closePath();
    g.fillStyle = rgba(col, 0.17);
    g.fill();
    g.beginPath();
    g.moveTo(originXY[0], originXY[1]);
    g.lineTo(originXY[0] + Math.cos(a) * R, originXY[1] + Math.sin(a) * R);
    g.strokeStyle = rgba(col, 0.9);
    g.lineWidth = 1.4;
    g.stroke();
    for (const s of streams.values()) {
      let d = Math.atan2(s.y - originXY[1], s.x - originXY[0]);
      if (d < 0) d += Math.PI * 2;
      let diff = a - d;
      if (diff < 0) diff += Math.PI * 2;
      if (diff > 0.45) continue;
      const k = 1 - diff / 0.45;
      g.beginPath();
      g.arc(s.x, s.y, 7 + k * 9, 0, Math.PI * 2);
      g.strokeStyle = rgba(col, k * 0.6);
      g.lineWidth = 1;
      g.stroke();
    }
  }

  function drawBubbles(g, now) {
    const col = C.activeLine;
    let i = 0;
    for (const s of streams.values()) {
      const drift = ((now / 26) + i * 23) % 46;
      const r = 3 + Math.min(9, Math.log2(1 + s.n) * 2.2) + Math.sin(now / 700 + i) * 1.2;
      const y = s.y - drift;
      g.beginPath();
      g.arc(s.x, y, r, 0, Math.PI * 2);
      g.fillStyle = rgba(col, 0.07);
      g.fill();
      g.strokeStyle = rgba(col, 0.45);
      g.lineWidth = 1;
      g.stroke();
      g.beginPath();
      g.arc(s.x - r * 0.3, y - r * 0.3, 1.1, 0, Math.PI * 2);
      g.fillStyle = rgba(col, 0.7);
      g.fill();
      i++;
    }
  }

  function drawConstellation(g, now) {
    const col = C.activeLine;
    const pts = Array.from(streams.values());
    if (!pts.length) return;
    const nodes = [originXY].concat(pts.map((s) => [s.x, s.y]));
    const edges = [];
    for (let i = 1; i < nodes.length; i++) edges.push([nodes[0], nodes[i]]);
    for (let i = 1; i < nodes.length - 1; i++) edges.push([nodes[i], nodes[i + 1]]);

    const t = now / 2600;
    let k = 0;
    for (const [p, q] of edges) {
      g.beginPath();
      g.moveTo(p[0], p[1]);
      g.lineTo(q[0], q[1]);
      g.strokeStyle = rgba(col, 0.18);
      g.lineWidth = 1;
      g.stroke();
      const u = (t + k * 0.13) % 1;
      g.beginPath();
      g.arc(p[0] + (q[0] - p[0]) * u, p[1] + (q[1] - p[1]) * u, 1.8, 0, Math.PI * 2);
      g.fillStyle = rgba(col, 0.75);
      g.fill();
      k++;
    }
    for (const n of nodes) {
      g.beginPath();
      g.arc(n[0], n[1], 2.6, 0, Math.PI * 2);
      g.fillStyle = rgba(col, 0.8);
      g.fill();
    }
  }

  function drawParticles(g, now) {
    const col = C.activeLine;

    // breathing rings at your location
    for (let k = 0; k < 2; k++) {
      const t = ((now / 1600) + k * 0.5) % 1;
      g.beginPath();
      g.arc(originXY[0], originXY[1], 7 + t * 18, 0, Math.PI * 2);
      g.strokeStyle = 'rgba(239, 68, 68, ' + ((1 - t) * 0.45).toFixed(3) + ')';
      g.lineWidth = 1;
      g.stroke();
    }

    // subtle pulse at each destination indicator
    const pulse = 0.5 + 0.5 * Math.sin(now / 420);
    g.strokeStyle = rgba(col, 0.15 + pulse * 0.22);
    g.lineWidth = 1;
    for (const s of streams.values()) {
      g.beginPath();
      g.arc(s.x, s.y, 9 + pulse * 3.5, 0, Math.PI * 2);
      g.stroke();
    }

    // arrival ripples
    const rippleMode = traceMode === 'ripples';
    for (const r of ripples) {
      const t = (now - r.t0) / r.dur;
      g.beginPath();
      g.arc(r.x, r.y, 3 + t * 15 * (rippleMode ? 1.8 : 1), 0, Math.PI * 2);
      g.strokeStyle = rgba(r.dir === 'out' ? '#2DD4BF' : col,
                           Math.min(0.9, (1 - t) * 0.55 * (rippleMode ? 1.5 : 1)));
      g.lineWidth = rippleMode ? 1.8 : 1.2;
      g.stroke();
    }
    if (rippleMode) { g.globalAlpha = 1; return; }

    // packet heads + trail sprites
    const comet = traceMode === 'comets';
    const steps = comet ? 3 : 1;
    for (const s of streams.values()) {
      for (const p of s.packets) {
        const raw = (now - p.t0) / p.dur;
        if (raw < 0 || raw > 1) continue;
        const u = Math.pow(raw, 0.92);
        const [x, y] = packetPoint(s, p, u);
        const sprite = p.dir === 'out' ? spriteOut : spriteIn;
        const fade = Math.sin(Math.PI * raw);
        const head = p.sz * (comet ? 1.25 : 1);
        g.globalAlpha = 0.55 + 0.45 * fade;
        g.drawImage(sprite, x - head, y - head, head * 2, head * 2);
        for (let k = steps; k >= 1; k--) {
          const uu = u - 0.026 * k;
          if (uu <= 0) continue;
          const [tx, ty] = packetPoint(s, p, uu);
          const scale = 1.2 - (k - 1) * 0.18;
          g.globalAlpha = (comet ? 0.34 / k : 0.3) * fade;
          g.drawImage(sprite, tx - p.sz * scale, ty - p.sz * scale,
                      p.sz * 2 * scale, p.sz * 2 * scale);
        }
      }
    }
    g.globalAlpha = 1;
  }

  // ---------- top-left HUD ----------
  const $ = (id) => document.getElementById(id);
  const el = {
    rx: $('rx'), tx: $('tx'), link: $('link'), speed: $('speed-meter'),
    dest: $('destinations'), destTitle: $('dest-title'), destBadge: $('dest-badge'),
    list: $('dest-list'), sig: $('signature'),
    bookmarks: $('bookmark-bar'), graph: $('speed-graph'),
  };

  // Bookmarks are launched through the local server: Lively's iframe cannot
  // reliably call window.open, but mouse clicks and this API both work.
  async function launchBookmark(url) {
    try {
      const r = await fetch('/api/open-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: url }),
      });
      if (!r.ok) throw new Error('link rejected');
    } catch (e) { /* keep the wallpaper quiet if a link fails */ }
  }

  function renderBookmarks(list) {
    if (!el.bookmarks) return;
    el.bookmarks.innerHTML = '';
    const items = (Array.isArray(list) ? list : []).filter((b) =>
      b && /^https?:\/\//i.test(String(b.url || '').trim()));
    if (!items.length) {
      const hint = document.createElement('span');
      hint.className = 'bm-empty';
      hint.textContent = 'NO BOOKMARKS - ADD IN FULL SETTINGS';
      el.bookmarks.appendChild(hint);
      return;
    }
    for (const b of items) {
      const url = String(b.url).trim();
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'bm-item';
      btn.textContent = String(b.label || 'LINK').slice(0, 24);
      btn.title = url;
      btn.addEventListener('click', () => launchBookmark(url));
      el.bookmarks.appendChild(btn);
    }
  }

  function fmtRate(b) {
    if (b >= 2 ** 30) return (b / 2 ** 30).toFixed(2) + ' GB/s';
    if (b >= 2 ** 20) return (b / 2 ** 20).toFixed(1) + ' MB/s';
    return (b / 1024).toFixed(0) + ' KB/s';
  }

  const rows = [];
  const rowByCC = new Map();
  for (let i = 0; i < MAX_LOG; i++) {
    const li = document.createElement('li');
    li.className = 'empty';
    li.innerHTML = '<span class="drk"></span>' +
                   '<span class="dnm"><b class="dco"></b><small class="dci"></small></span>' +
                   '<span class="dct"></span><i class="dbar"><b></b></i>';
    li.children[0].textContent = '#' + (i + 1);
    li.children[1].firstChild.textContent = '—';
    el.list.appendChild(li);
    rows.push({
      li,
      co: li.children[1].firstChild,
      ci: li.children[1].lastChild,
      ct: li.children[2],
      bar: li.children[3].firstChild,
    });
  }

  function updateHud(f) {
    el.rx.textContent = fmtRate(f.rx);
    el.tx.textContent = fmtRate(f.tx);

    if (vizMode === 'apps') {
      updateAppHud(f);
      return;
    }
    el.destTitle.textContent = 'COUNTRY LIST';
    el.destBadge.textContent = 'LIVE';
    const arcs = filteredArcs(f).slice(0, MAX_LOG);
    const top = arcs.length ? arcs[0].n : 1;
    rowByCC.clear();
    rows.forEach((r, i) => {
      const a = arcs[i];
      r.li.className = a ? '' : 'empty';
      r.co.textContent = a ? nameOf(a.cc) : '—';
      r.co.title = a ? r.co.textContent : '';
      const bits = [];
      if (a && a.city) bits.push('(' + a.city + ')');
      if (a && (a.host || a.app)) bits.push(a.host || a.app);
      if (a && a.ping) bits.push(a.ping + 'ms');
      r.ci.textContent = bits.join(' · ');
      r.ct.textContent = a ? a.n : '';
      r.bar.style.width = a ? Math.max(3, Math.min(100, a.n / (top || 1) * 100)) + '%' : '0';
      if (a) rowByCC.set(a.cc, r.li);
    });
  }

  // Apps mode reuses the same HUD rows, but lists applications and their speeds.
  function updateAppHud(f) {
    el.destTitle.textContent = 'APP LIST';
    el.destBadge.textContent = 'EST.';
    const apps = filteredApps(f).slice(0, MAX_LOG);
    let top = 1;
    for (const a of apps) top = Math.max(top, (a.rx || 0) + (a.tx || 0));
    rowByCC.clear();
    rows.forEach((r, i) => {
      const a = apps[i];
      r.li.className = a ? 'app-row' : 'empty';
      r.co.textContent = a ? appName(a) : '—';
      r.co.title = a ? a.name : '';
      const dir = (a && a.dir) || 'idle';
      r.ci.textContent = a ? dir.toUpperCase() + ' · ' + a.sockets + ' sockets' : '';
      r.ci.dataset.dir = dir;
      r.ct.textContent = a ? '≈ ↓ ' + fmtRate(a.rx || 0) + ' ↑ ' + fmtRate(a.tx || 0) : '';
      r.bar.style.width = a ? Math.max(3, Math.min(100, ((a.rx || 0) + (a.tx || 0)) / top * 100)) + '%' : '0';
    });
  }

  function needsAnimation() {
    if (PANEL_MODES.has(vizMode)) return false;
    if (vizMode !== 'map' && SCENE_ANIMATED.has(vizMode)) return true;
    return !STATIC_MODES.has(traceMode);
  }

  function applySettings(s) {
    if (!s) return;
    buildAppFilter(s);
    let repaint = false;
    if (s.mode && s.mode !== vizMode && MODES.includes(s.mode)) {
      vizMode = s.mode;
      root.dataset.mode = vizMode;
      repaint = true;
    }
    const panel = PANEL_MODES.has(vizMode);
    el.speed.style.display = s.show_speed && !panel ? '' : 'none';
    el.dest.style.display = s.show_list && !panel ? '' : 'none';
    root.dataset.bookmarks = s.show_bookmarks === false ? 'off' : 'on';
    const bkey = JSON.stringify(Array.isArray(s.bookmarks) ? s.bookmarks : []);
    if (bkey !== bookmarkKey) {
      bookmarkKey = bkey;
      renderBookmarks(s.bookmarks);
    }
    showGraph = s.show_graph !== false;
    root.dataset.graph = showGraph ? 'on' : 'off';
    if (typeof s.show_grid === 'boolean' && s.show_grid !== showGrid) {
      showGrid = s.show_grid;
      repaint = true; // grid toggles in every mode
    }
    if (s.theme && s.theme !== currentTheme && THEMES[s.theme]) {
      currentTheme = s.theme;
      C = makePalette(THEMES[s.theme]);
      root.dataset.theme = s.theme;
      applyCssTheme(THEMES[s.theme]);
      repaint = true;
    }
    if (s.trace && s.trace !== traceMode) {
      traceMode = TRACE_MODES.includes(s.trace) ? s.trace : 'packets';
    }
    if (repaint) drawStatic();
    if (needsAnimation()) startAnim(); else stopAnim();
    drawMarkers();
    drawPackets(performance.now());
  }

  function onFrame(f) {
    lastFrame = f;
    applySettings(f.settings);
    syncStreams(f);
    pushTraffic(f);
    drawSpeedGraph(f);
    updateTerminal(f);
    // repaint the map only if your location country actually changed (rare)
    const occ = f.origin && f.origin.cc;
    if (occ && occ !== homeCC) {
      homeCC = occ;
      drawStatic();
    }
    const sigText = (f.footer || '').trim();
    el.sig.textContent = sigText;
    el.sig.classList.toggle('show', !!sigText);
    if (root.dataset.hud !== 'off' && !PANEL_MODES.has(vizMode)) updateHud(f);
    drawMarkers();
    drawPackets(performance.now()); // keeps static trace modes in sync with new streams
  }

  // ---------- animation loop (30 fps, paused when hidden) ----------
  let animOn = false, raf = 0, lastDraw = 0;
  function frame(now) {
    if (!animOn) return;
    raf = requestAnimationFrame(frame);
    if (now - lastDraw < FRAME_MS) return;
    lastDraw = now;
    if (PACKET_MODES.has(traceMode)) {
      if (vizMode === 'nodes') withNodeCoords(() => updatePackets(now));
      else if (vizMode === 'map') updatePackets(now);
    }
    drawPackets(now);
  }
  function startAnim() {
    if (animOn || document.hidden || !needsAnimation()) return;
    animOn = true;
    raf = requestAnimationFrame(frame);
  }
  function stopAnim() {
    animOn = false;
    cancelAnimationFrame(raf);
  }

  // ---------- WebSocket + auto-pause ----------
  let ws = null, timer = 0, retry = 0;
  const wsUrl = () =>
    (location.protocol === 'https:' ? 'wss://' : 'ws://') + (location.host || '127.0.0.1:8765') + '/ws';
  function setLink(on) { el.link.classList.toggle('on', on); }

  function connect() {
    if (document.hidden || ws) return;
    clearTimeout(timer);
    timer = 0;
    let sock;
    try { sock = new WebSocket(wsUrl()); } catch (e) { schedule(); return; }
    ws = sock;
    sock.onopen = () => { retry = 0; setLink(true); };
    sock.onmessage = (ev) => {
      if (document.hidden) return;
      try { onFrame(JSON.parse(ev.data)); } catch (e) { /* ignore malformed frame */ }
    };
    sock.onclose = () => { if (ws === sock) ws = null; setLink(false); schedule(); };
    sock.onerror = () => { try { sock.close(); } catch (e) { /* already closed */ } };
  }

  function schedule() {
    if (document.hidden || timer) return;
    retry = Math.min(retry + 1, 8);
    timer = setTimeout(() => { timer = 0; connect(); }, Math.min(2000 * retry, 15000));
  }

  // Some wallpaper hosts block WebSockets. When the link is down, pick up
  // mode/filter changes from the tiny local API within 3 s. While the socket
  // is healthy this does no network work at all, so idle cost stays ~zero.
  async function settingsFallback() {
    if (ws || document.hidden) return;
    try {
      const r = await fetch('/api/settings', { cache: 'no-store' });
      if (r.ok) {
        applySettings(await r.json());
        drawSpeedGraph(lastFrame);
      }
    } catch (e) { /* server not ready yet */ }
  }
  window.setInterval(settingsFallback, 3000);

  function disconnect() {
    clearTimeout(timer);
    timer = 0;
    if (ws) {
      const s = ws;
      ws = null;
      s.onclose = null; s.onmessage = null; s.onerror = null;
      try { s.close(); } catch (e) { /* already closed */ }
    }
    setLink(false);
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) { disconnect(); stopAnim(); }
    else { connect(); startAnim(); }
  });

  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(layout, 150);
  });

  // ---------- boot ----------
  fetch('world.json')
    .then((r) => r.json())
    .then((geo) => {
      features = geo.features.map((f) => ({
        cc: f.properties.c, name: f.properties.n, polys: f.geometry.coordinates,
      }));
      layout();
    })
    .catch(() => layout())
    .finally(() => { connect(); startAnim(); });
})();
