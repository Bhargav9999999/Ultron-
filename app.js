'use strict';

function boot(msg, kind) {
  const el = document.getElementById('bootStatus');
  if (el) {
    el.textContent = msg;
    el.className = 'boot-status ' + (kind || '');
    if (kind === 'ok') setTimeout(() => { el.style.opacity = '0.25'; }, 4000);
  }
  console.log('[ULTRON]', msg);
}
window.addEventListener('error', e => {
  boot('Error: ' + (e.message || 'unknown'), 'err');
});

function $(s) { return document.querySelector(s); }
function $$(s) { return document.querySelectorAll(s); }
function on(sel, evt, fn) {
  const el = typeof sel === 'string' ? document.querySelector(sel) : sel;
  if (el) { el.addEventListener(evt, fn); return el; }
  return null;
}
function setText(sel, v) { const el = $(sel); if (el) el.textContent = v; }
function setHTML(sel, v) { const el = $(sel); if (el) el.innerHTML = v; }
function setVal(sel, v) { const el = $(sel); if (el) el.value = v; }
function setCheck(sel, v) { const el = $(sel); if (el) el.checked = v; }
function getVal(sel, d) { const el = $(sel); return el ? el.value : (d || ''); }
function getCheck(sel, d) { const el = $(sel); return el ? el.checked : (d || false); }

function esc(s) {
  return String(s).replace(/[&<>"']/g, c =>
    ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
}
function uid() { return Date.now().toString(36) + Math.random().toString(36).slice(2, 7); }

const DEFAULTS = {
  prefs: { name: '', voice: true, conversation: false },
  hist: [], tasks: [], rem: [], proj: [], lib: [],
  weak: [], avoid: [],
  daily: false, last: ''
};
function loadState() {
  try {
    const raw = JSON.parse(localStorage.ultron || '{}');
    const merged = JSON.parse(JSON.stringify(DEFAULTS));
    for (const k in raw) if (raw.hasOwnProperty(k)) merged[k] = raw[k];
    if (raw.prefs) for (const p in raw.prefs) if (raw.prefs.hasOwnProperty(p)) merged.prefs[p] = raw.prefs[p];
    for (const k of ['tasks','rem','proj','lib','hist','weak','avoid'])
      merged[k] = Array.isArray(merged[k]) ? merged[k] : [];
    return merged;
  } catch (e) { return JSON.parse(JSON.stringify(DEFAULTS)); }
}
var S = loadState();
function save() { try { localStorage.ultron = JSON.stringify(S); } catch (e) {} }

var coreState = 'idle';
function setState(s) {
  coreState = s;
  if (typeof window.setCoreState === 'function') window.setCoreState(s);
}

function fmtWhen(ts) {
  const d = new Date(ts), now = Date.now(), diff = now - ts;
  if (diff < 0) {
    const f = -diff;
    if (f < 3600000) return 'in ' + Math.ceil(f / 60000) + 'm';
    if (f < 86400000) return 'in ' + Math.ceil(f / 3600000) + 'h';
    return d.toLocaleString();
  }
  if (diff < 60000) return 'just now';
  if (diff < 3600000) return Math.floor(diff / 60000) + 'm ago';
  if (diff < 86400000) return Math.floor(diff / 3600000) + 'h ago';
  return d.toLocaleDateString();
}

function sparkline(el, data, color) {
  if (!el) return;
  const W = el.clientWidth || 120, H = el.clientHeight || 26;
  el.width = W; el.height = H;
  const g = el.getContext('2d');
  g.clearRect(0, 0, W, H);
  if (!data.length) return;
  const max = Math.max(1, ...data);
  const step = W / Math.max(1, data.length - 1);
  g.strokeStyle = color; g.lineWidth = 2;
  g.beginPath();
  data.forEach((v, i) => {
    const x = i * step;
    const y = H - (v / max) * (H - 4) - 2;
    i === 0 ? g.moveTo(x, y) : g.lineTo(x, y);
  });
  g.stroke();
  g.lineTo(W, H); g.lineTo(0, H); g.closePath();
  const grd = g.createLinearGradient(0, 0, 0, H);
  grd.addColorStop(0, color + '55');
  grd.addColorStop(1, color + '00');
  g.fillStyle = grd; g.fill();
}

const SPARK_HISTORY = { weak: [], avoid: [], overdue: [], intel: [] };

function render() {
  try {
    const open = S.tasks.filter(t => !t.done);
    const overdue = open.filter(t => t.due && new Date(t.due).getTime() < Date.now()).length;
    setText('#sW', (S.weak || []).length);
    setText('#sA', (S.avoid || []).length);
    setText('#sO', overdue);
    setText('#sI', S.lib.length);

    const push = (k, v) => { const a = SPARK_HISTORY[k]; a.push(v); if (a.length > 30) a.shift(); };
    push('weak', (S.weak || []).length);
    push('avoid', (S.avoid || []).length);
    push('overdue', overdue);
    push('intel', S.lib.length);
    sparkline($('#sparkW'), SPARK_HISTORY.weak, '#ff4040');
    sparkline($('#sparkA'), SPARK_HISTORY.avoid, '#ffa040');
    sparkline($('#sparkO'), SPARK_HISTORY.overdue, '#ff2080');
    sparkline($('#sparkI'), SPARK_HISTORY.intel, '#ffffff');

    let wh = '';
    if ((S.weak || []).length) {
      S.weak.forEach((w, i) => {
        wh += '<li><b>⚠ ' + esc(w.text) + '</b>' +
          '<small>' + fmtWhen(w.ts) + '</small>' +
          '<button class="del" data-del-weak="' + i + '" title="Delete">✕</button></li>';
      });
    } else wh = '<li>No weaknesses logged yet</li>';
    setHTML('#weak', wh);

    let ah = '';
    if ((S.avoid || []).length) {
      S.avoid.forEach((a, i) => {
        ah += '<li><b>🚩 ' + esc(a.text) + '</b>' +
          '<small>' + (a.until ? 'until ' + new Date(a.until).toLocaleDateString() : fmtWhen(a.ts)) + '</small>' +
          '<button class="del" data-del-avoid="' + i + '" title="Delete">✕</button></li>';
      });
    } else ah = '<li>Nothing avoided yet</li>';
    setHTML('#avoid', ah);

    const q = getVal('#q', '').toLowerCase();
    let lh = '';
    const fl = S.lib.filter(r => (r.topic + r.body).toLowerCase().indexOf(q) !== -1);
    if (fl.length) {
      fl.forEach(r => {
        lh += '<li><b data-doc="' + r.id + '">' + esc(r.topic) + '</b>' +
          '<small>' + r.date + '</small>' +
          '<button class="del" data-del-doc="' + r.id + '" title="Delete">✕</button></li>';
      });
    } else lh = '<li>No intel yet</li>';
    setHTML('#lib', lh);

    let rh = '';
    if (S.rem.length) {
      const sorted = [...S.rem].sort((a, b) => a.at - b.at);
      sorted.forEach(r => {
        rh += '<li><b>🔺 ' + esc(r.text) + '</b>' +
          '<small>' + fmtWhen(r.at) + '</small>' +
          '<button class="del" data-del-rem="' + r.at + '" title="Dismiss">✕</button></li>';
      });
    } else rh = '<li>No escalations</li>';
    setHTML('#rem', rh);

    renderBriefing();
  } catch (e) { console.error('render failed:', e); }
}

function renderBriefing() {
  try {
    const open = S.tasks.filter(t => !t.done);
    const overdue = open.filter(t => t.due && new Date(t.due).getTime() < Date.now());
    const parts = [];
    if (S.prefs.name) parts.push(esc(S.prefs.name) + '.');
    parts.push(open.length + ' open. ' + overdue.length + ' overdue.');
    if ((S.weak || []).length) parts.push((S.weak || []).length + ' weaknesses logged.');
    if ((S.avoid || []).length) parts.push((S.avoid || []).length + ' avoidances on record.');
    if (S.lib.length) parts.push('Latest intel: ' + esc(S.lib[S.lib.length-1].topic) + '.');
    parts.push("Don't waste the day.");
    setHTML('#briefing', parts.join(' '));
  } catch (e) { console.error('renderBriefing failed:', e); }
}

on('#weak', 'click', e => {
  const del = e.target.closest('[data-del-weak]');
  if (!del) return;
  const i = parseInt(del.getAttribute('data-del-weak'), 10);
  if (confirm('Forget this weakness?')) { S.weak.splice(i, 1); save(); render(); }
});

on('#avoid', 'click', e => {
  const del = e.target.closest('[data-del-avoid]');
  if (!del) return;
  const i = parseInt(del.getAttribute('data-del-avoid'), 10);
  if (confirm('Forget this avoidance?')) { S.avoid.splice(i, 1); save(); render(); }
});

on('#lib', 'click', e => {
  const del = e.target.closest('[data-del-doc]');
  if (del) {
    const id = del.getAttribute('data-del-doc');
    if (confirm('Delete intel?')) {
      S.lib = S.lib.filter(r => String(r.id) !== String(id));
      save(); render();
    }
    return;
  }
  const b = e.target.closest('[data-doc]'); if (!b) return;
  const d = S.lib.find(r => String(r.id) === String(b.getAttribute('data-doc')));
  if (d) say(d.html, 'a', false);
});

on('#rem', 'click', e => {
  const del = e.target.closest('[data-del-rem]');
  if (!del) return;
  const at = parseInt(del.getAttribute('data-del-rem'), 10);
  S.rem = S.rem.filter(r => r.at !== at);
  save(); render();
});

on('#q', 'input', render);

function say(text, who, speak) {
  who = who || 'a';
  speak = speak !== false;
  const log = $('#log'); if (!log) return null;
  const d = document.createElement('div');
  d.className = who;
  d.innerHTML = who === 'u' ? esc(text) : text;
  log.appendChild(d);
  log.scrollTop = log.scrollHeight;
  if (who === 'a' && speak && S.prefs.voice !== false) {
    try { speakOut(stripHtml(d.textContent || '')); } catch (e) {}
  }
  return d;
}
function stripHtml(s) {
  const t = document.createElement('div');
  t.innerHTML = s;
  return t.textContent || '';
}

var ultronVoice = null;
function pickUltronVoice() {
  if (!window.speechSynthesis) return null;
  try {
    const voices = speechSynthesis.getVoices();
    const prefs = [
      v => /Google US English Male/i.test(v.name),
      v => /Fred/i.test(v.name),
      v => v.lang === 'en-US' && /male/i.test(v.name),
      v => v.lang === 'en-US',
      v => v.lang.indexOf('en') === 0
    ];
    for (const p of prefs) for (const v of voices) if (p(v)) return v;
    return voices[0] || null;
  } catch (e) { return null; }
}
if (window.speechSynthesis) {
  speechSynthesis.onvoiceschanged = () => { ultronVoice = pickUltronVoice(); };
  ultronVoice = pickUltronVoice();
}
function speakOut(text) {
  if (S.prefs.voice === false || !window.speechSynthesis) return;
  const clean = text.replace(/\s+/g, ' ').trim().slice(0, 600);
  if (!clean) return;
  try { speechSynthesis.cancel(); } catch (e) {}
  const u = new SpeechSynthesisUtterance(clean);
  if (ultronVoice) u.voice = ultronVoice;
  u.lang = 'en-US';
  u.pitch = 0.55;
  u.rate = 1.05;
  u.onstart = () => setState('speaking');
  u.onend = () => {
    setState('idle');
    if (S.prefs.conversation) setTimeout(startListening, 350);
  };
  try { speechSynthesis.speak(u); } catch (e) {}
}

const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
let recog = null, recStream = null, actx = null, analyser = null;

function startListening() {
  if (!SR) return say('Speech recognition needs Chrome or Edge.', 'a', false);
  if (recog) return;
  navigator.mediaDevices.getUserMedia({ audio: true }).then(stream => {
    recStream = stream;
    actx = new (window.AudioContext || window.webkitAudioContext)();
    analyser = actx.createAnalyser();
    analyser.fftSize = 2048;
    actx.createMediaStreamSource(recStream).connect(analyser);
    if (typeof window.setCoreAnalyser === 'function') window.setCoreAnalyser(analyser);

    recog = new SR();
    recog.lang = 'en-US';
    recog.continuous = false;
    recog.interimResults = false;
    recog.onstart = () => {
      setState('listening');
      const m = $('#mic'); if (m) m.classList.add('rec');
    };
    recog.onresult = e => {
      const inEl = $('#in');
      if (inEl) inEl.value = e.results[0][0].transcript;
      if (window.sendMessage) window.sendMessage();
    };
    recog.onerror = () => {};
    recog.onend = () => {
      const m = $('#mic'); if (m) m.classList.remove('rec');
      if (coreState === 'listening') setState('idle');
      recog = null;
      if (recStream) { try { recStream.getTracks().forEach(t => t.stop()); } catch (e) {} }
      if (actx) { try { actx.close(); } catch (e) {} }
      recStream = null; actx = null; analyser = null;
      if (typeof window.setCoreAnalyser === 'function') window.setCoreAnalyser(null);
    };
    try { recog.start(); } catch (e) { recog = null; }
  }).catch(() => say('Microphone permission denied.', 'a', false));
}
function stopListening() { try { if (recog) recog.stop(); } catch (e) {} }
on('#mic', 'click', () => { if (recog) return stopListening(); startListening(); });

let swReg = null;
if ('serviceWorker' in navigator && location.protocol.indexOf('http') === 0) {
  navigator.serviceWorker.register('sw.js').then(r => { swReg = r; }).catch(() => {});
}
function requestNotify() {
  if (!('Notification' in window)) return Promise.resolve('unsupported');
  if (Notification.permission === 'granted') return Promise.resolve('granted');
  return Notification.requestPermission();
}
on('#nt', 'click', () => {
  requestNotify().then(p => {
    say('Alerts ' + p + '.', 'a', false);
    if (p === 'granted') notify('ULTRON', 'Alerts armed.');
  });
});
function notify(title, body) {
  if (!('Notification' in window) || Notification.permission !== 'granted') return;
  try {
    if (swReg) swReg.showNotification(title, { body, tag: 'ultron', vibrate: [120, 60, 120] });
    else new Notification(title, { body });
  } catch (e) {}
}

var focus = { running: false, remaining: 50 * 60, work: true, iv: null };
function fmtFocus(s) {
  const m = Math.floor(s / 60), ss = s % 60;
  return (m < 10 ? '0' : '') + m + ':' + (ss < 10 ? '0' : '') + ss;
}
function renderFocus() {
  const el = $('#focusTimer'); if (!el) return;
  el.textContent = fmtFocus(focus.remaining);
  el.classList.toggle('break', !focus.work);
  const s = $('#focusStart');
  if (s) s.textContent = focus.running ? 'Pause' : (focus.work ? 'Begin' : 'Resume');
}
function startFocus(minutes) {
  if (focus.iv) { clearInterval(focus.iv); focus.iv = null; }
  focus.work = true;
  focus.remaining = Math.round(minutes * 60);
  focus.running = true;
  renderFocus();
  focus.iv = setInterval(tickFocus, 1000);
}
function tickFocus() {
  focus.remaining--;
  if (focus.remaining <= 0) {
    if (focus.iv) { clearInterval(focus.iv); focus.iv = null; }
    if (focus.work) {
      notify('Siege complete', 'You survived. Break earned.');
      say('Fifty minutes. Done. Break.', 'a', true);
      focus.work = false; focus.remaining = 10 * 60;
    } else {
      notify('Break over', 'Back in.');
      say('Break over. Get up.', 'a', true);
      focus.work = true; focus.remaining = 50 * 60;
    }
    focus.running = false;
    renderFocus();
  } else renderFocus();
}
on('#focusStart', 'click', () => {
  if (focus.running) { clearInterval(focus.iv); focus.iv = null; focus.running = false; renderFocus(); }
  else { focus.running = true; focus.iv = setInterval(tickFocus, 1000); renderFocus(); }
});
on('#focusReset', 'click', () => {
  if (focus.iv) { clearInterval(focus.iv); focus.iv = null; }
  focus = { running: false, remaining: 50 * 60, work: true, iv: null };
  renderFocus();
});

$$('.tab').forEach(t => {
  t.addEventListener('click', () => {
    $$('.tab').forEach(x => x.classList.toggle('active', x === t));
    $$('.tab-panel').forEach(p =>
      p.classList.toggle('active', p.getAttribute('data-panel') === t.getAttribute('data-tab')));
  });
});

const palette = $('#palette'), paletteInput = $('#paletteInput'), paletteList = $('#paletteList');
let paletteItems = [], paletteIdx = 0;

function buildPalette(q) {
  const ql = q.toLowerCase();
  const items = [
    { label: 'Open settings', hint: '⚙', run: () => { closePalette(); openSettings(); } },
    { label: 'Export data', hint: 'json', run: () => { closePalette(); exportData(); } },
    { label: 'Start 50-minute siege', hint: 'siege', run: () => { closePalette(); startFocus(50); } }
  ];
  (S.weak || []).forEach(w =>
    items.push({ label: w.text, hint: 'weakness', run: () => { closePalette(); say('⚠ ' + esc(w.text), 'a', false); } }));
  (S.avoid || []).forEach(a =>
    items.push({ label: a.text, hint: 'avoidance', run: () => { closePalette(); say('🚩 ' + esc(a.text), 'a', false); } }));
  S.lib.forEach(d =>
    items.push({ label: d.topic, hint: 'intel', run: () => { closePalette(); say(d.html, 'a', false); } }));

  paletteItems = (ql ? items.filter(i => (i.label + ' ' + i.hint).toLowerCase().indexOf(ql) !== -1) : items).slice(0, 50);
  paletteIdx = 0;
  renderPalette();
}
function renderPalette() {
  if (!paletteList) return;
  let html = '';
  if (!paletteItems.length) html = '<li><small>No matches</small></li>';
  paletteItems.forEach((it, i) => {
    html += '<li data-idx="' + i + '" class="' + (i === paletteIdx ? 'active' : '') + '">' +
      '<span>' + esc(it.label) + '</span><small>' + esc(it.hint) + '</small></li>';
  });
  paletteList.innerHTML = html;
  paletteItems.forEach((it, idx) => {
    const li = paletteList.children[idx];
    if (li) li.addEventListener('click', () => it.run());
  });
}
function openPalette() {
  if (!palette) return;
  palette.classList.add('open');
  if (paletteInput) {
    paletteInput.value = ''; buildPalette('');
    setTimeout(() => paletteInput.focus(), 20);
  }
}
function closePalette() { if (palette) palette.classList.remove('open'); }
if (paletteInput) {
  paletteInput.addEventListener('input', () => buildPalette(paletteInput.value));
  paletteInput.addEventListener('keydown', e => {
    if (e.key === 'Escape') return closePalette();
    if (e.key === 'ArrowDown') { e.preventDefault(); paletteIdx = Math.min(paletteItems.length - 1, paletteIdx + 1); renderPalette(); }
    if (e.key === 'ArrowUp') { e.preventDefault(); paletteIdx = Math.max(0, paletteIdx - 1); renderPalette(); }
    if (e.key === 'Enter') { e.preventDefault(); if (paletteItems[paletteIdx]) paletteItems[paletteIdx].run(); }
  });
}
on('#paletteBtn', 'click', openPalette);
if (palette) palette.addEventListener('click', e => { if (e.target === palette) closePalette(); });

const settingsOverlay = $('#settingsOverlay');
function openSettings() {
  setVal('#cfgName', S.prefs.name || '');
  setVal('#cfgGeminiKey', localStorage.geminiKey || '');
  setVal('#cfgGeminiModel', localStorage.geminiModel || 'gemini-1.5-flash-lite');
  setVal('#cfgThinking', localStorage.thinking || 'HIGH');
  setCheck('#cfgVoice', S.prefs.voice !== false);
  setCheck('#cfgConversation', !!S.prefs.conversation);
  setCheck('#cfgDaily', !!S.daily);
  if (settingsOverlay) settingsOverlay.classList.add('open');
}
function closeSettings() { if (settingsOverlay) settingsOverlay.classList.remove('open'); }
on('#settingsBtn', 'click', openSettings);
on('#settingsClose', 'click', closeSettings);
if (settingsOverlay) settingsOverlay.addEventListener('click', e => {
  if (e.target === settingsOverlay) closeSettings();
});
on('#cfgSave', 'click', () => {
  S.prefs.name = getVal('#cfgName').trim();
  S.prefs.voice = getCheck('#cfgVoice', true);
  S.prefs.conversation = getCheck('#cfgConversation');
  S.daily = getCheck('#cfgDaily');
  localStorage.geminiKey = getVal('#cfgGeminiKey').trim();
  localStorage.geminiModel = getVal('#cfgGeminiModel').trim() || 'gemini-1.5-flash-lite';
  localStorage.thinking = getVal('#cfgThinking', 'HIGH');
  save(); render(); closeSettings();
  say('Config saved.', 'a', false);
});
on('#cfgExport', 'click', exportData);
on('#cfgImport', 'click', () => { const f = $('#importFile'); if (f) f.click(); });
on('#importFile', 'change', e => {
  const file = e.target.files && e.target.files[0]; if (!file) return;
  const r = new FileReader();
  r.onload = () => {
    try {
      const j = JSON.parse(r.result);
      if (j._geminiKey) localStorage.geminiKey = j._geminiKey;
      if (j._geminiModel) localStorage.geminiModel = j._geminiModel;
      if (j._thinking) localStorage.thinking = j._thinking;
      S = JSON.parse(JSON.stringify(DEFAULTS));
      for (const k in j) if (j.hasOwnProperty(k) && k[0] !== '_') S[k] = j[k];
      if (j.prefs) for (const p in j.prefs) if (j.prefs.hasOwnProperty(p)) S.prefs[p] = j.prefs[p];
      save(); render(); closeSettings();
      say('Data imported.', 'a', false);
    } catch (err) { say('Import failed: invalid JSON.', 'a', false); }
  };
  r.readAsText(file);
});
on('#cfgWipe', 'click', () => {
  if (!confirm('Wipe all Ultron data?')) return;
  localStorage.removeItem('ultron');
  S = JSON.parse(JSON.stringify(DEFAULTS)); save(); render(); closeSettings();
  location.reload();
});
function exportData() {
  const payload = Object.assign({}, S, {
    _geminiKey: localStorage.geminiKey || '',
    _geminiModel: localStorage.geminiModel || '',
    _thinking: localStorage.thin