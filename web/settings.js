/* NetPulse Map control center. No WebSocket, no animation: it only talks to
 * the small local JSON API while the page is open. */
(function () {
  'use strict';

  var MODE_LABELS = {
    map: 'World Map',
    nodes: 'Connection Node',
    apps: 'Apps (Internet)',
    traffic: 'Traffic Graph'
  };
  var MODE_DESC = {
    map: 'Countries + live routes',
    nodes: 'Destinations around you',
    apps: 'Internet-centered app ring',
    traffic: 'Rolling ↓ / ↑ history'
  };
  var TRACE_LABELS = {
    packets: 'Packets', highlight: 'Highlight Only', bubbles: 'Bubbles',
    nodes: 'Nodes (Graph)', beams: 'Beams', ripples: 'Ripples',
    comets: 'Comets', radar: 'Radar', constellation: 'Constellation', off: 'Off'
  };
  var CATEGORY_LABELS = {
    browser: 'Browser', communication: 'Communication', download: 'Download',
    media: 'Media', work: 'Work', system: 'System', other: 'Other'
  };
  var CATEGORY_DESC = {
    browser: 'Chrome, Edge, Firefox, Opera, Brave',
    communication: 'Discord, Teams, Slack, Zoom, Telegram',
    download: 'Steam, torrent clients, downloaders',
    media: 'Spotify, video players, streaming apps',
    work: 'Editors, Git, Docker, Office, Python',
    system: 'Windows services, updater, DNS, Defender',
    other: 'Everything not matched by another rule'
  };
  var CATEGORY_ICON = {
    browser: 'BR', communication: 'CH', download: 'DL', media: 'MD',
    work: 'WK', system: 'SY', other: 'OT'
  };
  var CATEGORY_KEYWORDS = {
    browser: ['chrome', 'msedge', 'edge', 'firefox', 'opera', 'brave', 'vivaldi', 'safari'],
    communication: ['discord', 'teams', 'slack', 'zoom', 'skype', 'telegram', 'whatsapp', 'signal'],
    download: ['steam', 'epic', 'torrent', 'qbittorrent', 'transmission', 'downloader', 'wget', 'curl'],
    media: ['spotify', 'youtube', 'netflix', 'vlc', 'mpv', 'plex', 'twitch', 'music', 'video'],
    work: ['code', 'vscode', 'office', 'excel', 'word', 'powerpoint', 'git', 'docker', 'node', 'python', 'figma'],
    system: ['svchost', 'system', 'windows', 'updater', 'defender', 'dnsclient', 'service', 'searchapp'],
    other: []
  };
  var THEME_ACCENT = {
    emerald: '#22C55E', midnight: '#38BDF8', obsidian: '#E5E7EB',
    crimson: '#F87171', amber: '#FBBF24', violet: '#A78BFA',
    cyber: '#22D3EE', ocean: '#2DD4BF', forest: '#84CC16', solarized: '#B58900'
  };

  var state = { options: null, settings: null, filter: null, expanded: null, runningApps: [] };
  var statusEl = document.getElementById('status');

  function $(id) { return document.getElementById(id); }
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  function el(tag, cls, text) {
    var n = document.createElement(tag);
    if (cls) n.className = cls;
    if (text != null) n.textContent = text;
    return n;
  }

  function say(msg, bad) {
    statusEl.textContent = msg;
    statusEl.className = bad ? 'on bad' : 'on';
    if (say.timer) { window.clearTimeout(say.timer); }
    say.timer = window.setTimeout(function () { statusEl.className = ''; }, 2800);
  }
  function api(path, opts) {
    return fetch(path, opts).then(function (r) {
      if (!r.ok) { throw new Error('HTTP ' + r.status); }
      return r.json();
    });
  }
  function post(path, body) {
    return api(path, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body || {})
    });
  }
  function titleName(s) { return s ? s.charAt(0).toUpperCase() + s.slice(1) : s; }

  // Readable text size is a browser preference, not a network setting.
  var TEXT_SCALES = ['normal', 'large', 'xlarge'];
  function applyTextScale(scale) {
    if (TEXT_SCALES.indexOf(scale) < 0) scale = 'normal';
    document.documentElement.dataset.text = scale;
    try { localStorage.setItem('netpulse-text-scale', scale); } catch (e) { /* private mode */ }
    var b = $('textSize');
    if (b) b.textContent = 'TEXT: ' + scale.toUpperCase();
  }
  function initTextScale() {
    var saved = 'normal';
    try { saved = localStorage.getItem('netpulse-text-scale') || 'normal'; } catch (e) { /* private mode */ }
    applyTextScale(saved);
    $('textSize').addEventListener('click', function () {
      var at = TEXT_SCALES.indexOf(document.documentElement.dataset.text || 'normal');
      applyTextScale(TEXT_SCALES[(at + 1) % TEXT_SCALES.length]);
    });
  }

  // ---------- navigation ----------
  function switchSection(name) {
    var items = document.querySelectorAll('.nav-item');
    for (var i = 0; i < items.length; i++) {
      items[i].classList.toggle('active', items[i].getAttribute('data-section') === name);
    }
    var sections = document.querySelectorAll('.section');
    for (var j = 0; j < sections.length; j++) {
      sections[j].classList.toggle('active', sections[j].id === 'section-' + name);
    }
    if (location.hash !== '#' + name) {
      history.replaceState(null, '', '#' + name);
    }
  }
  var navItems = document.querySelectorAll('.nav-item');
  for (var ni = 0; ni < navItems.length; ni++) {
    navItems[ni].addEventListener('click', function () {
      switchSection(this.getAttribute('data-section'));
    });
  }

  // ---------- mode thumbnail renderer ----------
  function thumbPalette() {
    var theme = state.settings && state.settings.theme;
    return {
      bg: '#020806', line: 'rgba(132,204,22,.13)', text: '#E8F8EC',
      muted: '#6F8B78', accent: THEME_ACCENT[theme] || '#84CC16',
      down: '#A3E635', up: '#34D399', danger: '#FB7185', warn: '#FBBF24'
    };
  }
  function ttext(g, text, x, y, size, color, align, weight) {
    g.font = (weight || '600') + ' ' + size + 'px ui-monospace,Consolas,monospace';
    g.textAlign = align || 'left';
    g.textBaseline = 'middle';
    g.fillStyle = color;
    g.fillText(String(text), x, y);
    g.textAlign = 'left';
  }
  function tbar(g, x, y, w, h, pct, color) {
    g.fillStyle = 'rgba(255,255,255,.06)';
    g.fillRect(x, y, w, h);
    g.fillStyle = color;
    g.fillRect(x, y, Math.max(1, w * Math.max(0, Math.min(1, pct))), h);
  }
  function tdot(g, x, y, r, color, stroke) {
    g.beginPath(); g.arc(x, y, r, 0, Math.PI * 2);
    g.fillStyle = color; g.fill();
    if (stroke) { g.strokeStyle = stroke; g.lineWidth = 1; g.stroke(); }
  }
  function thumbBase(g, p, grid) {
    g.fillStyle = p.bg;
    g.fillRect(0, 0, 320, 170);
    if (grid === false) return;
    g.strokeStyle = p.line;
    g.lineWidth = 0.5;
    for (var x = 0; x <= 320; x += 32) { g.beginPath(); g.moveTo(x + .5, 0); g.lineTo(x + .5, 170); g.stroke(); }
    for (var y = 0; y <= 170; y += 32) { g.beginPath(); g.moveTo(0, y + .5); g.lineTo(320, y + .5); g.stroke(); }
  }
  function thumbTitle(g, p, title) {
    ttext(g, title, 12, 14, 8, p.muted, 'left', '700');
    g.strokeStyle = p.line;
    g.beginPath(); g.moveTo(12, 24.5); g.lineTo(308, 24.5); g.stroke();
  }
  function drawThumb(canvas, mode, p) {
    canvas.width = 640; canvas.height = 340;
    var g = canvas.getContext('2d');
    g.scale(2, 2);
    var cx = 160, cy = 92;

    if (mode === 'map') {
      thumbBase(g, p);
      g.fillStyle = 'rgba(132,204,22,.10)';
      g.strokeStyle = 'rgba(132,204,22,.28)';
      g.lineWidth = .8;
      var blobs = [[22,40,36,14],[70,34,44,12],[132,46,40,17],[202,38,48,13],[264,62,26,12],
                   [72,92,42,14],[146,108,52,17],[226,112,44,12],[112,142,28,9]];
      for (var i = 0; i < blobs.length; i++) {
        g.beginPath(); g.ellipse(blobs[i][0], blobs[i][1], blobs[i][2], blobs[i][3], 0, 0, Math.PI * 2);
        g.fill(); g.stroke();
      }
      g.strokeStyle = p.accent; g.lineWidth = 1;
      g.beginPath(); g.moveTo(112, 88); g.quadraticCurveTo(172, 38, 226, 66); g.stroke();
      g.beginPath(); g.moveTo(112, 88); g.quadraticCurveTo(168, 140, 226, 116); g.stroke();
      tdot(g, 112, 88, 4, '#EF4444', '#FCA5A5');
      ttext(g, 'BD', 112, 102, 7, '#FCA5A5', 'center', '700');
      return;
    }
    if (mode === 'nodes' || mode === 'apps') {
      thumbBase(g, p, mode === 'nodes');
      var centre = mode === 'nodes' ? 'YOU' : 'INTERNET';
      var n = mode === 'nodes' ? 6 : 7;
      var R = 57;
      for (var k = 0; k < n; k++) {
        var a = -Math.PI / 2 + k * Math.PI * 2 / n;
        var nx = cx + Math.cos(a) * R, ny = cy + Math.sin(a) * R;
        g.strokeStyle = 'rgba(132,204,22,.3)'; g.lineWidth = 1;
        g.beginPath(); g.moveTo(cx, cy); g.lineTo(nx, ny); g.stroke();
        tdot(g, nx, ny, 4.5, 'rgba(132,204,22,.25)', p.accent);
        ttext(g, ['US','DE','SG','GB','JP','IN','CA'][k], nx, ny + 13, 6.5, p.muted, 'center', '700');
      }
      tdot(g, cx, cy, 7, 'rgba(248,113,113,.25)', '#F87171');
      ttext(g, centre, cx, cy, 7, '#FCA5A5', 'center', '700');
      return;
    }
    if (mode === 'dashboard') {
      thumbBase(g, p, false); thumbTitle(g, p, 'NETWORK DASHBOARD');
      g.fillStyle = 'rgba(132,204,22,.06)'; g.fillRect(12, 30, 296, 46);
      ttext(g, 'DOWNLOAD', 84, 42, 7, p.muted, 'center', '700');
      ttext(g, '1.8 MB/s', 84, 60, 14, p.down, 'center', '700');
      ttext(g, 'UPLOAD', 236, 42, 7, p.muted, 'center', '700');
      ttext(g, '312 KB/s', 236, 60, 14, p.up, 'center', '700');
      ttext(g, 'TOP APPLICATIONS', 12, 90, 7, p.muted, 'left', '700');
      var appsD = ['msedge','discord','steam','code'];
      for (var d = 0; d < appsD.length; d++) {
        var dy = 105 + d * 15;
        ttext(g, appsD[d], 14, dy, 7, p.text, 'left', '600');
        tbar(g, 86, dy - 2, 150, 4, [0.9,0.62,0.45,0.3][d], p.accent);
        ttext(g, '↓', 250, dy, 7, p.down, 'left', '700');
      }
      return;
    }
    if (mode === 'traffic') {
      thumbBase(g, p, true); thumbTitle(g, p, 'LIVE THROUGHPUT');
      g.strokeStyle = p.line;
      for (var gy = 40; gy <= 150; gy += 27) { g.beginPath(); g.moveTo(12, gy); g.lineTo(308, gy); g.stroke(); }
      function series(vals, color, base) {
        g.beginPath();
        for (var q = 0; q < vals.length; q++) {
          var px = 14 + q * (292 / (vals.length - 1));
          var py = base - vals[q] * 72;
          if (q === 0) g.moveTo(px, py); else g.lineTo(px, py);
        }
        g.strokeStyle = color; g.lineWidth = 1.6; g.stroke();
      }
      series([.12,.24,.18,.36,.3,.52,.44,.68,.58,.82,.7,.9], p.down, 150);
      series([.06,.1,.08,.16,.12,.2,.18,.26,.22,.3,.27,.36], p.up, 150);
      ttext(g, '● DOWN', 14, 162, 7, p.down, 'left', '700');
      ttext(g, '● UP', 78, 162, 7, p.up, 'left', '700');
      return;
    }
    if (mode === 'countries') {
      thumbBase(g, p, false); thumbTitle(g, p, 'TOP COUNTRIES');
      var ccs = [['US',.95],['DE',.76],['SG',.62],['GB',.51],['JP',.4],['IN',.31]];
      for (var c = 0; c < ccs.length; c++) {
        var yy = 43 + c * 20;
        ttext(g, String(c + 1), 14, yy, 7, p.muted, 'left', '700');
        ttext(g, ccs[c][0], 32, yy, 8, p.text, 'left', '700');
        tbar(g, 66, yy - 3, 200, 5, ccs[c][1], p.accent);
        ttext(g, Math.round(ccs[c][1] * 28) + ' skt', 308, yy, 7, p.muted, 'right', '600');
      }
      return;
    }
    if (mode === 'appsbar') {
      thumbBase(g, p, false); thumbTitle(g, p, 'TOP APPLICATIONS');
      var bars = [['msedge',.92],['discord',.7],['steam',.56],['spotify',.43],['code',.34],['svchost',.22]];
      for (var b = 0; b < bars.length; b++) {
        var by = 42 + b * 20;
        ttext(g, bars[b][0], 14, by, 7, p.text, 'left', '700');
        tbar(g, 92, by - 3, 135, 5, bars[b][1], b % 2 ? p.up : p.down);
        ttext(g, '≈ ↓ ' + Math.round(bars[b][1] * 9) + ' MB/s', 308, by, 7, b % 2 ? p.up : p.down, 'right', '700');
      }
      return;
    }
    if (mode === 'latency') {
      thumbBase(g, p, false); thumbTitle(g, p, 'LATENCY MONITOR');
      g.fillStyle = 'rgba(163,230,53,.05)'; g.fillRect(12, 30, 296, 34);
      g.fillStyle = 'rgba(132,204,22,.05)'; g.fillRect(12, 64, 296, 62);
      g.fillStyle = 'rgba(251,113,133,.06)'; g.fillRect(12, 126, 296, 38);
      var pings = [['US',18],['CA',42],['DE',91],['SG',138],['IN',226]];
      for (var q = 0; q < pings.length; q++) {
        var py = 48 + q * 24;
        var col = pings[q][1] <= 50 ? p.down : pings[q][1] <= 150 ? p.accent : p.danger;
        ttext(g, pings[q][0], 16, py, 8, p.text, 'left', '700');
        tbar(g, 60, py - 3, 180, 5, Math.min(1, pings[q][1] / 300), col);
        ttext(g, pings[q][1] + 'ms', 308, py, 8, col, 'right', '700');
      }
      return;
    }
    if (mode === 'directions') {
      thumbBase(g, p, false); thumbTitle(g, p, 'IN / OUT SPLIT');
      g.fillStyle = 'rgba(163,230,53,.045)'; g.fillRect(12, 30, 144, 134);
      g.fillStyle = 'rgba(52,211,153,.045)'; g.fillRect(164, 30, 144, 134);
      g.strokeStyle = p.line; g.beginPath(); g.moveTo(160, 32); g.lineTo(160, 162); g.stroke();
      ttext(g, '↓ DOWNLOAD', 22, 42, 7, p.down, 'left', '700');
      ttext(g, '↑ UPLOAD', 174, 42, 7, p.up, 'left', '700');
      for (var s2 = 0; s2 < 4; s2++) {
        var sy = 66 + s2 * 24;
        ttext(g, ['edge','discord','steam','code'][s2], 22, sy, 7, p.text, 'left', '600');
        tbar(g, 22, sy + 8, 122, 4, [.9,.66,.44,.25][s2], p.down);
        ttext(g, ['msedge','teams','dropbox','node'][s2], 174, sy, 7, p.text, 'left', '600');
        tbar(g, 174, sy + 8, 122, 4, [.7,.52,.36,.2][s2], p.up);
      }
      return;
    }
    if (mode === 'connections') {
      thumbBase(g, p, false); thumbTitle(g, p, 'LIVE CONNECTIONS');
      ttext(g, '#', 16, 40, 6, p.muted, 'left', '700');
      ttext(g, 'DESTINATION', 42, 40, 6, p.muted, 'left', '700');
      ttext(g, 'APP / CITY', 150, 40, 6, p.muted, 'left', '700');
      ttext(g, 'PING', 306, 40, 6, p.muted, 'right', '700');
      var rows = [['US','msedge / Ashburn',18],['DE','discord / Frankfurt',42],['SG','steam / Singapore',91],['GB','teams / London',138]];
      for (var r = 0; r < rows.length; r++) {
        var ry = 61 + r * 25;
        g.fillStyle = r % 2 ? 'rgba(132,204,22,.035)' : 'transparent';
        g.fillRect(12, ry - 10, 296, 22);
        ttext(g, '0' + (r + 1), 16, ry, 7, p.muted, 'left', '700');
        ttext(g, rows[r][0], 42, ry, 8, p.text, 'left', '700');
        ttext(g, rows[r][1], 150, ry, 7, p.muted, 'left', '600');
        ttext(g, rows[r][2] + 'ms', 306, ry, 8, rows[r][2] > 100 ? p.danger : p.accent, 'right', '700');
      }
      return;
    }
    if (mode === 'radar') {
      thumbBase(g, p, true);
      for (var rr = 1; rr <= 4; rr++) {
        g.beginPath(); g.arc(cx, cy, rr * 17, 0, Math.PI * 2);
        g.strokeStyle = p.line; g.lineWidth = 1; g.stroke();
      }
      g.beginPath(); g.moveTo(cx - 70, cy); g.lineTo(cx + 70, cy);
      g.moveTo(cx, cy - 70); g.lineTo(cx, cy + 70); g.stroke();
      var ang = -0.7;
      g.beginPath(); g.moveTo(cx, cy);
      g.arc(cx, cy, 70, ang - .42, ang);
      g.closePath(); g.fillStyle = 'rgba(132,204,22,.14)'; g.fill();
      g.beginPath(); g.moveTo(cx, cy);
      g.lineTo(cx + Math.cos(ang) * 70, cy + Math.sin(ang) * 70);
      g.strokeStyle = p.accent; g.lineWidth = 1.4; g.stroke();
      var blips = [[202,58],[115,122],[196,132],[126,52]];
      for (var bl = 0; bl < blips.length; bl++) {
        g.beginPath(); g.arc(blips[bl][0], blips[bl][1], 7 - bl, 0, Math.PI * 2);
        g.strokeStyle = 'rgba(132,204,22,.5)'; g.stroke();
        tdot(g, blips[bl][0], blips[bl][1], 2, p.accent);
      }
      tdot(g, cx, cy, 4, '#F87171');
      ttext(g, 'YOU', cx, cy + 13, 6, '#FCA5A5', 'center', '700');
      return;
    }
    if (mode === 'terminal') {
      thumbBase(g, p, false);
      g.fillStyle = '#010403'; g.fillRect(0, 0, 320, 170);
      g.fillStyle = 'rgba(132,204,22,.05)';
      for (var ty = 0; ty < 170; ty += 5) g.fillRect(0, ty, 320, 1);
      ttext(g, 'EVENT LOG', 12, 14, 8, p.muted, 'left', '700');
      var logs = [
        '22:41:08  TOP APP   msedge [IN]',
        '22:41:10  ROUTE     US / Ashburn',
        '22:41:12  ROUTE     DE / Frankfurt',
        '22:41:14  TRAFFIC   HIGH  1.8MB/s',
        '22:41:16  LATENCY   HIGH  IN 226ms',
        '22:41:18  TOP APP   discord [BOTH]',
        '22:41:20  ROUTE     SG / Singapore'
      ];
      for (var li = 0; li < logs.length; li++) {
        ttext(g, logs[li], 12, 36 + li * 17, 7, li === logs.length - 1 ? p.text : p.muted, 'left', li === logs.length - 1 ? '700' : '600');
      }
      return;
    }
    if (mode === 'minimal') {
      thumbBase(g, p, false);
      var grad = g.createRadialGradient(cx, cy, 0, cx, cy, 110);
      grad.addColorStop(0, 'rgba(132,204,22,.10)');
      grad.addColorStop(1, p.bg);
      g.fillStyle = grad; g.fillRect(0, 0, 320, 170);
      ttext(g, 'DOWNLOAD', cx, 56, 8, p.muted, 'center', '700');
      ttext(g, '1.8 MB/s', cx, 79, 24, p.down, 'center', '700');
      ttext(g, 'UPLOAD', cx, 104, 8, p.muted, 'center', '700');
      ttext(g, '312 KB/s', cx, 126, 18, p.up, 'center', '700');
      return;
    }
  }

  function renderModes() {
    var grid = $('modeGrid');
    grid.innerHTML = '';
    var modes = (state.options && state.options.modes) || [];
    var active = state.settings && state.settings.mode;
    var p = thumbPalette();
    modes.forEach(function (mode) {
      var card = document.createElement('button');
      card.type = 'button';
      card.className = 'mode-card' + (mode === active ? ' active' : '');
      card.setAttribute('data-mode', mode);
      var canvas = document.createElement('canvas');
      canvas.className = 'thumb';
      card.appendChild(canvas);
      var meta = document.createElement('div');
      meta.className = 'mode-meta';
      var copy = document.createElement('div');
      copy.innerHTML = '<div class="mode-name">' + esc(MODE_LABELS[mode] || titleName(mode)) + '</div>' +
                       '<div class="mode-desc">' + esc(MODE_DESC[mode] || 'Live network view') + '</div>';
      var tag = document.createElement('span');
      tag.className = 'mode-tag';
      tag.textContent = mode === active ? 'ACTIVE' : 'SELECT';
      meta.appendChild(copy);
      meta.appendChild(tag);
      card.appendChild(meta);
      card.addEventListener('click', function () { selectMode(mode); });
      grid.appendChild(card);
      drawThumb(canvas, mode, p);
    });
    $('activeModeLabel').textContent = 'ACTIVE: ' + ((MODE_LABELS[active] || titleName(active)) || '--');
  }

  function selectMode(mode) {
    post('/api/settings', { mode: mode }).then(function (s) {
      applySettings(s);
      say('MODE: ' + (MODE_LABELS[mode] || titleName(mode)));
    }).catch(function (e) {
      say('SAVE FAILED - ' + e.message, true);
    });
  }

  // ---------- ordinary choice buttons ----------
  function makeChoices(id, values, selected, key, labels) {
    var host = $(id);
    host.innerHTML = '';
    (values || []).forEach(function (value) {
      var b = document.createElement('button');
      b.type = 'button';
      b.className = 'chip' + (value === selected ? ' active' : '');
      b.textContent = (labels && labels[value]) || titleName(value);
      b.addEventListener('click', function () {
        var patch = {}; patch[key] = value;
        post('/api/settings', patch).then(function (s) {
          applySettings(s);
          say('SAVED');
        }).catch(function (e) { say('SAVE FAILED - ' + e.message, true); });
      });
      host.appendChild(b);
    });
  }
  function bindToggle(id, key) {
    $(id).addEventListener('change', function () {
      var patch = {}, want = this.checked;
      patch[key] = want;
      post('/api/settings', patch).then(function (s) {
        applySettings(s);
        say('SAVED');
      }).catch(function (e) {
        $(id).checked = !want;
        say('SAVE FAILED - ' + e.message, true);
      });
    });
  }

  function applySettings(s) {
    state.settings = s;
    $('showSpeed').checked = !!s.show_speed;
    $('showList').checked = !!s.show_list;
    $('showGrid').checked = !!s.show_grid;
    $('showBookmarks').checked = s.show_bookmarks !== false;
    $('showGraph').checked = s.show_graph !== false;
    renderBookmarks();
    if (!state.options) return;
    renderModes();
    makeChoices('themeChoices', state.options.themes, s.theme, 'theme', null);
    makeChoices('traceChoices', state.options.traces, s.trace, 'trace', TRACE_LABELS);
  }

  // ---------- bookmarks ----------
  function labelFromUrl(raw) {
    try {
      var u = new URL(/^https?:\/\//i.test(raw) ? raw : 'https://' + raw);
      return u.hostname.replace(/^www\./, '').split('.')[0].toUpperCase().slice(0, 24) || 'LINK';
    } catch (e) { return 'LINK'; }
  }
  function renderBookmarks() {
    var host = $('bookmarkList');
    if (!host) return;
    host.innerHTML = '';
    var items = (state.settings && state.settings.bookmarks) || [];
    var count = $('bookmarkCount');
    if (count) count.textContent = items.length + ' / 12';
    if (!items.length) {
      host.appendChild(el('div', 'empty-line', 'No bookmarks yet. Add a label and link above.'));
      return;
    }
    items.forEach(function (b, i) {
      var line = el('div', 'bm-line');
      line.appendChild(el('span', 'bm-label', b.label || 'LINK'));
      line.appendChild(el('span', 'bm-url', b.url));
      var rm = el('button', 'btn ghost small', 'REMOVE');
      rm.type = 'button';
      rm.addEventListener('click', function () { removeBookmark(i); });
      line.appendChild(rm);
      host.appendChild(line);
    });
  }
  function saveBookmarks(items, message, expected) {
    return post('/api/settings', { bookmarks: items }).then(function (s) {
      applySettings(s);
      var ok = expected == null || ((s.bookmarks || []).length === expected);
      say(ok ? message : 'LINK REJECTED - USE HTTP(S)', !ok);
      return ok;
    }).catch(function (e) {
      say('SAVE FAILED - ' + e.message, true);
      return false;
    });
  }
  function addBookmark() {
    var raw = String(($('bookmarkUrl') && $('bookmarkUrl').value) || '').trim();
    if (!raw) { say('ENTER A LINK', true); return; }
    var label = String(($('bookmarkLabel') && $('bookmarkLabel').value) || '').trim() || labelFromUrl(raw);
    var items = ((state.settings && state.settings.bookmarks) || []).slice();
    if (items.length >= 12) { say('MAXIMUM 12 BOOKMARKS', true); return; }
    items.push({ label: label, url: raw });
    saveBookmarks(items, 'BOOKMARK ADDED', items.length).then(function (ok) {
      if (!ok) return;
      $('bookmarkLabel').value = '';
      $('bookmarkUrl').value = '';
    });
  }
  function removeBookmark(index) {
    var items = ((state.settings && state.settings.bookmarks) || []).slice();
    if (index < 0 || index >= items.length) return;
    items.splice(index, 1);
    saveBookmarks(items, 'BOOKMARK REMOVED', items.length);
  }

  // ---------- app filter ----------
  function normApp(name) {
    return String(name || '').trim().toLowerCase().replace(/\.exe$/, '');
  }
  function hasRule(name) {
    var rules = (state.filter && state.filter.app_categories) || {};
    var key = normApp(name);
    for (var k in rules) {
      if (rules.hasOwnProperty(k) && normApp(k) === key) return true;
    }
    return false;
  }
  function defaultCategory(name) {
    var lower = normApp(name);
    for (var cat in CATEGORY_KEYWORDS) {
      if (!CATEGORY_KEYWORDS.hasOwnProperty(cat)) continue;
      var words = CATEGORY_KEYWORDS[cat];
      for (var i = 0; i < words.length; i++) {
        if (lower.indexOf(words[i]) >= 0) return cat;
      }
    }
    return 'other';
  }
  function categoryOf(name) {
    var rules = (state.filter && state.filter.app_categories) || {};
    var key = normApp(name);
    for (var k in rules) {
      if (rules.hasOwnProperty(k) && normApp(k) === key &&
          (state.filter.categories || []).indexOf(rules[k]) >= 0) {
        return rules[k];
      }
    }
    return defaultCategory(name);
  }
  function isHidden(name) {
    var key = normApp(name);
    var hidden = (state.filter && state.filter.hidden_apps) || [];
    for (var i = 0; i < hidden.length; i++) {
      if (normApp(hidden[i]) === key) return true;
    }
    return false;
  }
  function postFilter(patch) {
    return post('/api/app-filter', patch).then(function (f) {
      state.filter = f;
      renderFilter();
      say('FILTER SAVED');
    }).catch(function (e) { say('SAVE FAILED - ' + e.message, true); });
  }
  function setCategoryEnabled(cat, on) {
    var arr = ((state.filter && state.filter.enabled_categories) || []).slice();
    var at = arr.indexOf(cat);
    if (on && at < 0) arr.push(cat);
    if (!on && at >= 0) arr.splice(at, 1);
    postFilter({ enabled_categories: arr });
  }
  function addRule(app, cat) {
    app = String(app || '').trim();
    if (!app) return;
    var rules = {};
    var old = (state.filter && state.filter.app_categories) || {};
    for (var k in old) if (old.hasOwnProperty(k)) rules[k] = old[k];
    rules[app] = cat;
    postFilter({ app_categories: rules });
  }
  function clearRule(app) {
    var rules = {};
    var old = (state.filter && state.filter.app_categories) || {};
    var key = normApp(app);
    for (var k in old) {
      if (old.hasOwnProperty(k) && normApp(k) !== key) rules[k] = old[k];
    }
    postFilter({ app_categories: rules });
  }
  function toggleHidden(app) {
    var arr = ((state.filter && state.filter.hidden_apps) || []).slice();
    var key = normApp(app);
    var at = -1;
    for (var i = 0; i < arr.length; i++) {
      if (normApp(arr[i]) === key) { at = i; break; }
    }
    if (at >= 0) arr.splice(at, 1); else arr.push(String(app).trim());
    postFilter({ hidden_apps: arr });
  }

  function renderFilter() {
    var f = state.filter;
    if (!f) return;
    var apps = f.apps || [];
    var hidden = f.hidden_apps || [];
    var rules = f.app_categories || {};
    $('filterSummary').innerHTML =
      '<div class="metric"><b>' + (f.enabled_categories || []).length + '/' + (f.categories || []).length + '</b><span>CATEGORIES ON</span></div>' +
      '<div class="metric"><b>' + apps.length + '</b><span>APPS SEEN</span></div>' +
      '<div class="metric"><b>' + Object.keys(rules).length + '</b><span>CUSTOM RULES</span></div>' +
      '<div class="metric"><b>' + hidden.length + '</b><span>HIDDEN APPS</span></div>';

    var grid = $('categoryGrid');
    grid.innerHTML = '';
    (f.categories || []).forEach(function (cat) {
      var enabled = (f.enabled_categories || []).indexOf(cat) >= 0;
      var card = el('div', 'cat-card' + (enabled ? '' : ' disabled') + (state.expanded === cat ? ' expanded' : ''));
      var head = el('div', 'cat-head');
      var icon = el('div', 'cat-icon', CATEGORY_ICON[cat] || titleName(cat).slice(0, 2).toUpperCase());
      var copy = el('div', 'cat-copy');
      copy.innerHTML = '<div class="cat-title">' + esc(CATEGORY_LABELS[cat] || titleName(cat)) + '</div>' +
                       '<div class="cat-sub">' + esc(CATEGORY_DESC[cat] || 'Custom category') + '</div>';
      var sw = el('label', 'mini-switch');
      var cb = document.createElement('input');
      cb.type = 'checkbox'; cb.checked = enabled;
      cb.addEventListener('change', function () { setCategoryEnabled(cat, cb.checked); });
      sw.appendChild(cb); sw.appendChild(el('i'));
      var conf = el('button', 'btn small', state.expanded === cat ? 'CLOSE' : 'CONFIGURE');
      conf.type = 'button';
      conf.addEventListener('click', function () {
        state.expanded = state.expanded === cat ? null : cat;
        renderFilter();
      });
      head.appendChild(icon); head.appendChild(copy); head.appendChild(sw); head.appendChild(conf);
      card.appendChild(head);

      var body = el('div', 'cat-body');
      body.appendChild(el('h4', null, 'APPS IN THIS CATEGORY'));
      var inCat = apps.filter(function (a) { return categoryOf(a) === cat; });
      if (!inCat.length) {
        body.appendChild(el('div', 'empty-line', 'No apps seen yet. Add a rule below.'));
      } else {
        inCat.forEach(function (app) {
          var line = el('div', 'app-line' + (isHidden(app) ? ' hidden-app' : ''));
          line.appendChild(el('span', 'who', app));
          var custom = hasRule(app);
          var meta = el('span', 'rule', custom ? 'RULE' : 'AUTO');
          line.appendChild(meta);
          var hb = el('button', 'btn small ' + (isHidden(app) ? '' : 'ghost'), isHidden(app) ? 'UNHIDE' : 'HIDE');
          hb.type = 'button';
          hb.addEventListener('click', function () { toggleHidden(app); });
          line.appendChild(hb);
          if (custom) {
            var rb = el('button', 'btn small ghost', 'AUTO');
            rb.type = 'button';
            rb.addEventListener('click', function () { clearRule(app); });
            line.appendChild(rb);
          }
          body.appendChild(line);
        });
      }
      body.appendChild(el('h4', null, 'ADD CUSTOM RULE'));
      var form = el('div', 'rule-form');
      var input = document.createElement('input');
      input.type = 'text'; input.maxLength = 80; input.placeholder = 'process.exe';
      var add = el('button', 'btn primary', 'ASSIGN');
      add.type = 'button';
      add.addEventListener('click', function () { addRule(input.value, cat); });
      input.addEventListener('keydown', function (e) {
        if (e.key === 'Enter') addRule(input.value, cat);
      });
      form.appendChild(input); form.appendChild(add);
      body.appendChild(form);
      card.appendChild(body);
      grid.appendChild(card);
    });

    var hiddenHost = $('hiddenList');
    hiddenHost.innerHTML = '';
    if (!hidden.length) {
      hiddenHost.appendChild(el('div', 'empty-line', 'No hidden applications.'));
    } else {
      hidden.forEach(function (app) {
        var line = el('div', 'app-line');
        line.appendChild(el('span', 'who', app));
        var un = el('button', 'btn small ghost', 'UNHIDE');
        un.type = 'button';
        un.addEventListener('click', function () { toggleHidden(app); });
        line.appendChild(un);
        hiddenHost.appendChild(line);
      });
    }
    renderRunningApps();
  }

  function loadRunningApps() {
    return api('/api/running-apps').then(function (j) {
      state.runningApps = j.apps || [];
      renderRunningApps();
      return state.runningApps;
    }).catch(function (e) {
      say('RUNNING APPS FAILED - ' + e.message, true);
    });
  }

  function renderRunningApps() {
    var host = $('runningList');
    if (!host) return;
    host.innerHTML = '';
    var query = String(($('runningSearch') && $('runningSearch').value) || '').trim().toLowerCase();
    var showHidden = !!($('showHiddenRunning') && $('showHiddenRunning').checked);
    var live = ((state.filter && state.filter.apps) || []).map(normApp);
    var apps = state.runningApps.filter(function (app) {
      if (!showHidden && isHidden(app)) return false;
      return !query || normApp(app).indexOf(query) >= 0;
    });
    $('runningCount').textContent = apps.length + ' / ' + state.runningApps.length + ' PROCESSES';
    var shown = apps.slice(0, 160);
    if (!shown.length) {
      var why = query ? 'No running process matches that search.'
        : showHidden ? 'No running processes reported.'
        : 'No visible processes. Enable SHOW HIDDEN to include hidden apps.';
      host.appendChild(el('div', 'empty-line', why));
      return;
    }
    var cats = (state.filter && state.filter.categories) || [];
    shown.forEach(function (app) {
      var line = el('div', 'run-line' + (isHidden(app) ? ' hidden-app' : ''));
      line.appendChild(el('span', 'who', app));
      if (live.indexOf(normApp(app)) >= 0) line.appendChild(el('span', 'badge', 'NETWORK'));
      var select = document.createElement('select');
      var auto = document.createElement('option');
      auto.value = 'auto'; auto.textContent = 'AUTO: ' + (CATEGORY_LABELS[categoryOf(app)] || titleName(categoryOf(app)));
      select.appendChild(auto);
      cats.forEach(function (cat) {
        var opt = document.createElement('option');
        opt.value = cat;
        opt.textContent = CATEGORY_LABELS[cat] || titleName(cat);
        if (hasRule(app) && categoryOf(app) === cat) opt.selected = true;
        select.appendChild(opt);
      });
      select.addEventListener('change', function () {
        if (select.value === 'auto') clearRule(app); else addRule(app, select.value);
      });
      line.appendChild(select);
      var hb = el('button', 'btn small ' + (isHidden(app) ? '' : 'ghost'), isHidden(app) ? 'UNHIDE' : 'HIDE');
      hb.type = 'button';
      hb.addEventListener('click', function () { toggleHidden(app); });
      line.appendChild(hb);
      host.appendChild(line);
    });
    if (apps.length > shown.length) {
      host.appendChild(el('div', 'empty-line', 'Showing first 160. Search to narrow the list.'));
    }
  }

  function loadFilter() {
    return api('/api/app-filter').then(function (f) {
      state.filter = f;
      renderFilter();
    });
  }

  // ---------- system controls ----------
  function saveFooter(text) {
    post('/api/footer', { text: text }).then(function (j) {
      $('footerText').value = j.text || '';
      say('TEXT SAVED');
    }).catch(function (e) { say('SAVE FAILED - ' + e.message, true); });
  }
  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text; ta.style.position = 'fixed'; ta.style.opacity = '0';
      document.body.appendChild(ta); ta.select();
      try { document.execCommand('copy'); resolve(); }
      catch (e) { reject(e); }
      finally { document.body.removeChild(ta); }
    });
  }
  function showStatus(j) {
    $('conn').textContent = 'ONLINE';
    $('conn').className = 'pill on';
    $('serverUrl').textContent = j.url || location.origin;
    $('footUrl').textContent = j.url || location.origin;
    $('version').textContent = 'v' + (j.version || 'dev');
    if (j.wallpaper) $('wallpaperPath').textContent = j.wallpaper;
  }

  bindToggle('showSpeed', 'show_speed');
  bindToggle('showList', 'show_list');
  bindToggle('showGrid', 'show_grid');
  bindToggle('showBookmarks', 'show_bookmarks');
  bindToggle('showGraph', 'show_graph');

  $('addBookmark').addEventListener('click', addBookmark);
  ['bookmarkLabel', 'bookmarkUrl'].forEach(function (id) {
    $(id).addEventListener('keydown', function (e) {
      if (e.key === 'Enter') { e.preventDefault(); addBookmark(); }
    });
  });

  $('saveFooter').addEventListener('click', function () { saveFooter($('footerText').value); });
  $('clearFooter').addEventListener('click', function () { $('footerText').value = ''; saveFooter(''); });
  $('footerText').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') saveFooter($('footerText').value);
  });
  $('autostart').addEventListener('change', function () {
    var want = this.checked;
    post('/api/autostart', { enabled: want }).then(function (j) {
      $('autostart').checked = !!j.enabled;
      say(want ? 'AUTO-START ENABLED' : 'AUTO-START DISABLED');
    }).catch(function (e) {
      $('autostart').checked = !want;
      say('AUTO-START FAILED - ' + e.message, true);
    });
  });
  $('copyWallpaper').addEventListener('click', function () {
    copyText($('wallpaperPath').textContent).then(function () { say('PATH COPIED'); })
      .catch(function () { say('COPY FAILED - SELECT THE PATH MANUALLY', true); });
  });
  $('openPreview').addEventListener('click', function () { window.open('/?v=' + Date.now(), '_blank'); });
  $('reload').addEventListener('click', function () { location.reload(); });
  $('clearGeo').addEventListener('click', function () {
    if (!window.confirm('Clear all cached IP locations?')) return;
    post('/api/geo-cache', {}).then(function () { say('GEO-CACHE CLEARED'); })
      .catch(function (e) { say('CLEAR FAILED - ' + e.message, true); });
  });
  $('reset').addEventListener('click', function () {
    if (!window.confirm('Reset display settings to defaults?')) return;
    post('/api/settings/reset', {}).then(function (s) {
      applySettings(s);
      return loadFilter();
    }).then(function () { say('DISPLAY SETTINGS RESET'); })
      .catch(function (e) { say('RESET FAILED - ' + e.message, true); });
  });
  $('resetFilter').addEventListener('click', function () {
    if (!window.confirm('Reset all app filter rules?')) return;
    postFilter({
      enabled_categories: ['browser','communication','download','media','work','system','other'],
      app_categories: {},
      hidden_apps: []
    });
  });
  $('addHidden').addEventListener('click', function () {
    var name = String($('hiddenAppInput').value || '').trim();
    if (!name) return;
    toggleHidden(name);
    $('hiddenAppInput').value = '';
  });
  $('hiddenAppInput').addEventListener('keydown', function (e) {
    if (e.key === 'Enter') $('addHidden').click();
  });
  $('runningSearch').addEventListener('input', renderRunningApps);
  $('showHiddenRunning').addEventListener('change', renderRunningApps);
  $('refreshRunning').addEventListener('click', function () {
    loadRunningApps().then(function () { say('RUNNING APPS REFRESHED'); });
  });
  initTextScale();

  Promise.all([
    api('/api/options'), api('/api/settings'), api('/api/footer'),
    api('/api/autostart'), api('/api/status'), api('/api/app-filter'),
    api('/api/running-apps')
  ]).then(function (r) {
    state.options = r[0];
    applySettings(r[1]);
    $('footerText').value = r[2].text || '';
    $('autostart').checked = !!r[3].enabled;
    showStatus(r[4]);
    state.filter = r[5];
    state.runningApps = r[6].apps || [];
    renderFilter();
    var hash = (location.hash || '').replace('#', '');
    switchSection(hash || 'modes');
  }).catch(function (e) {
    $('conn').textContent = 'OFFLINE';
    $('conn').className = 'pill off';
    say('NETPULSE IS NOT RUNNING - ' + e.message, true);
  });
})();
