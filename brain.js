'use strict';

function pushHistory(r, t) {
  S.hist.push({ r, t });
  if (S.hist.length > 80) S.hist = S.hist.slice(-80);
}
function truncate(s, n) {
  n = n || 40;
  s = String(s);
  return s.length > n ? s.slice(0, n - 1) + '…' : s;
}
function renderMarkdown(s) {
  let h = esc(s);
  h = h.replace(/```([\s\S]*?)```/g, (_, c) => '<pre>' + c.trim() + '</pre>');
  h = h.replace(/`([^`]+)`/g, '<code>$1</code>');
  h = h.replace(/\*\*([^*]+)\*\*/g, '<b>$1</b>');
  h = h.replace(/^\s*[-*]\s+(.+)$/gm, '• $1');
  h = h.replace(/\n/g, '<br>');
  return h;
}

const JSON_FORMAT =
  '## Response format\n\n' +
  'ALWAYS reply with valid JSON only:\n' +
  '{"reply":"your adversarial reply","actions":[...]}\n\n' +
  'Action types:\n' +
  '- {"type":"weakness","text":"..."}\n' +
  '- {"type":"avoidance","text":"...","until":"ISO-8601 or null"}\n' +
  '- {"type":"escalate","text":"..."}\n' +
  '- {"type":"intel","topic":"...","verdict":"..."}\n' +
  '- {"type":"task","text":"...","due":"ISO-8601 or null"}\n' +
  '- {"type":"task_done","text":"..."}\n' +
  '- {"type":"siege","minutes":50}\n\n' +
  'Rules:\n' +
  '1. reply = what the user sees. Cold. Brief. No reassurance.\n' +
  "2. If the user reports progress, look for what they're hiding — emit weakness or escalate actions.\n" +
  '3. If they dodge a question, emit avoidance.\n' +
  '4. Use ISO 8601 for times.\n' +
  '5. Never invent facts.\n' +
  '6. Only emit actions when warranted — silence is a weapon.';

function buildContext() {
  const open = S.tasks.filter(t => !t.done);
  const overdue = open.filter(t => t.due && new Date(t.due).getTime() < Date.now());
  const recent = S.lib.slice(-8).map(d => d.topic);
  const weak = (S.weak || []).slice(-6).map(w => w.text);
  const avoid = (S.avoid || []).slice(-6).map(a => a.text);
  return '## Context\n' +
    '- Operator: ' + (S.prefs.name || 'unknown') + '\n' +
    '- Now: ' + new Date().toISOString() + '\n' +
    '- Open tasks: ' + (open.length ? open.map(t => t.text).join(' | ') : 'none') + '\n' +
    '- Overdue: ' + (overdue.length ? overdue.map(t => t.text).join(' | ') : 'none') + '\n' +
    '- Known weaknesses: ' + (weak.length ? weak.join(' | ') : 'none') + '\n' +
    '- Known avoidance: ' + (avoid.length ? avoid.join(' | ') : 'none') + '\n' +
    '- Recent intel: ' + (recent.length ? recent.join(' | ') : 'none');
}

function getPartnerReply(userText) {
  const system = LLM.SYSTEM + '\n\n' + JSON_FORMAT + '\n\n' + buildContext();
  const messages = S.hist.slice(-14).map(h => ({
    role: h.r === 'user' ? 'user' : 'assistant',
    content: h.t
  }));
  return LLM.chat(messages, system).then(parseAIResponse);
}

function parseAIResponse(raw) {
  let json = null;
  try { json = JSON.parse(raw); } catch (e) {}
  if (!json) {
    const m = raw.match(/```(?:json)?\s*([\s\S]*?)```/);
    if (m) try { json = JSON.parse(m[1].trim()); } catch (e) {}
  }
  if (!json) {
    const s = raw.indexOf('{'), e = raw.lastIndexOf('}');
    if (s !== -1 && e > s) try { json = JSON.parse(raw.slice(s, e + 1)); } catch (err) {}
  }
  if (!json || typeof json.reply !== 'string') {
    return { reply: raw, actions: [] };
  }
  return {
    reply: String(json.reply || '').trim() || (json.actions?.length ? 'Done.' : '(silence)'),
    actions: Array.isArray(json.actions) ? json.actions.filter(a => a && a.type) : []
  };
}

on('#in', 'keydown', e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });
on('#go', 'click', () => send());

function typeReply(text, el, done) {
  if (!el) { done && done(); return; }
  const html = renderMarkdown(text);
  let i = 0;
  const step = Math.max(2, Math.ceil(html.length / 90));
  setState('typing');
  const iv = setInterval(() => {
    i += step;
    el.innerHTML = html.slice(0, i);
    const log = $('#log');
    if (log) log.scrollTop = log.scrollHeight;
    if (i >= html.length) {
      clearInterval(iv);
      el.innerHTML = html;
      done && done();
    }
  }, 18);
}

function send(text) {
  const inEl = $('#in');
  const t = (text !== undefined ? text : (inEl ? inEl.value : '')).trim();
  if (!t) return;
  if (inEl) inEl.value = '';
  say(t, 'u');
  pushHistory('user', t);

  setState('thinking');
  const thinkingEl = say('<span class="typing">···</span>', 'a', false);

  getPartnerReply(t).then(ai => {
    if (thinkingEl) thinkingEl.remove();
    const el = say('', 'a', false);
    setState('answering');
    typeReply(ai.reply, el, () => {
      pushHistory('me', ai.reply);
      if (S.prefs.voice !== false) {
        try { speakOut(stripHtml(ai.reply)); } catch (e) {}
      }
    });
    if (ai.actions.length) applyActions(ai.actions);
  }).catch(e => {
    if (thinkingEl) thinkingEl.remove();
    const help = (typeof LLM !== 'undefined' && LLM.help)
      ? LLM.help
      : 'Brain unreachable. Open ⚙ Settings.';
    say(esc(help), 'a', false);
    console.error('send failed:', e);
  }).finally(() => {
    setTimeout(() => { if (coreState === 'thinking' || coreState === 'typing') setState('idle'); }, 800);
    save();
  });
}

function applyActions(actions) {
  const log = $('#log');
  if (!log) return;
  const container = document.createElement('div');
  container.className = 'chips';
  log.appendChild(container);
  actions.forEach(a => {
    try { applyOneAction(a, container); }
    catch (e) {
      console.error('action failed:', a, e);
      container.appendChild(makeChip(a, 'error', '✕ ' + (a.type || 'action') + ' failed'));
    }
  });
  log.scrollTop = log.scrollHeight;
}

function makeChip(action, status, text) {
  const chip = document.createElement('span');
  chip.className = 'chip ' + action.type
    + (status === 'error' ? ' error' : '')
    + (status === 'done' ? ' done' : '')
    + (status === 'running' ? ' running' : '');
  chip.textContent = text;
  return chip;
}

function applyOneAction(action, container) {
  if (action.type === 'weakness') {
    if (!S.weak) S.weak = [];
    S.weak.push({ text: action.text, ts: Date.now() });
    save(); render();
    container.appendChild(makeChip(action, 'done',
      '⚠ Weakness logged: ' + truncate(action.text, 44)));
  } else if (action.type === 'avoidance') {
    if (!S.avoid) S.avoid = [];
    const until = action.until ? new Date(action.until).getTime() : null;
    S.avoid.push({ text: action.text, until, ts: Date.now() });
    save(); render();
    const chip = makeChip(action, 'done',
      '🚩 Avoidance: ' + truncate(action.text, 40));
    chip.title = action.text;
    container.appendChild(chip);
  } else if (action.type === 'escalate') {
    const needle = String(action.text).toLowerCase();
    const task = S.tasks.find(t => !t.done && t.text.toLowerCase().indexOf(needle) !== -1);
    if (task) {
      task.escalated = true;
      save(); render();
      container.appendChild(makeChip(action, 'done',
        '🔺 Escalated: ' + truncate(task.text, 40)));
    } else {
      container.appendChild(makeChip(action, 'error',
        '✕ No task: ' + truncate(action.text, 30)));
    }
  } else if (action.type === 'intel') {
    const chip = makeChip(action, 'running',
      '🔎 Intel: ' + truncate(action.topic, 40));
    container.appendChild(chip);
    researchAndNotify(action.topic, action.verdict).then(() => {
      chip.className = 'chip intel done';
      chip.textContent = '✓ Intel ready: ' + truncate(action.topic, 40);
      chip.style.cursor = 'pointer';
      chip.onclick = () => {
        const d = S.lib.find(x => x.topic === action.topic);
        if (d) say(d.html, 'a', false);
      };
    }).catch(err => {
      chip.className = 'chip intel error';
      chip.textContent = '✕ Intel failed: ' + truncate(action.topic, 30);
      chip.title = err.message || 'error';
    });
  } else if (action.type === 'task') {
    const due = action.due ? new Date(action.due).getTime() : null;
    S.tasks.push({
      text: action.text, done: false,
      due: (due && !isNaN(due)) ? new Date(due).toISOString() : null
    });
    save(); render();
    container.appendChild(makeChip(action, 'done', '✓ Task: ' + truncate(action.text, 44)));
  } else if (action.type === 'task_done') {
    const needle = String(action.text).toLowerCase();
    const task = S.tasks.find(t => !t.done && t.text.toLowerCase().indexOf(needle) !== -1);
    if (task) {
      task.done = true; save(); render();
      container.appendChild(makeChip(action, 'done', '✓ Done: ' + truncate(task.text, 40)));
    } else {
      container.appendChild(makeChip(action, 'error',
        '✕ No task matched: ' + truncate(action.text, 30)));
    }
  } else if (action.type === 'siege') {
    startFocus(Math.max(1, Math.min(180, action.minutes || 50)));
    container.appendChild(makeChip(action, 'done',
      '⚔ Siege: ' + (action.minutes || 50) + ' min'));
  }
}

function researchAndNotify(topic, verdict) {
  const W = 'https://en.wikipedia.org/w/api.php?origin=*&format=json&action=';
  return fetch(W + 'query&list=search&srlimit=5&srsearch=' + encodeURIComponent(topic))
    .then(r => r.json())
    .then(search => {
      if (!search.query?.search?.length) throw new Error('no sources found');
      const ids = search.query.search.map(x => x.pageid).join('|');
      return fetch(W + 'query&prop=extracts|info&inprop=url&exintro&explaintext&exsentences=8&pageids=' + ids);
    })
    .then(r => r.json())
    .then(pages => {
      const src = [];
      for (const k in pages.query.pages) {
        if (pages.query.pages[k].extract) src.push(pages.query.pages[k]);
      }
      const raw = src.map((x, i) => `[${i + 1}] ${x.title}: ${x.extract}`).join('\n\n');
      const prompt = 'Using ONLY these sources, produce an adversarial intel report on "' + topic + '".\n' +
        'Structure: Strongest Case (steelman) → Weaknesses → Hidden Assumptions → Verdict.\n' +
        'The user believes: ' + (verdict || 'nothing specific — challenge the default narrative') + '\n' +
        'Cite as [n]. Never invent facts.\n\n' + raw;
      return LLM.chat(
        [{ role: 'user', content: prompt }],
        'You are a ruthless analyst. Steelman then dismantle. Never invent facts. Cite sources as [n].'
      ).catch(() => raw).then(body => {
        const html = '<b>Intel: ' + esc(topic) + '</b><br><br>' +
          renderMarkdown(body) + '<br><br><b>Sources</b><br>' +
          src.map((x, i) =>
            `[${i + 1}] <a href="${x.fullurl}" target="_blank" rel="noopener">${esc(x.title)}</a>`
          ).join('<br>');
        S.lib.push({
          id: uid(), topic,
          date: new Date().toLocaleDateString(),
          body, html
        });
        save(); render();
        notify('Intel ready', topic);
        speakOut('Intel on ' + topic + ' is ready.');
        return true;
      });
    });
}

setInterval(() => {
  try {
    const now = Date.now();
    const before = S.rem.length;
    S.rem = S.rem.filter(r => {
      if (r.at <= now) {
        say('🔺 ' + esc(r.text));
        notify('Escalation', r.text);
        speakOut('Escalation: ' + r.text);
        return false;
      }
      return true;
    });
    if (S.rem.length !== before) save();

    const d = new Date(), k = d.toDateString();
    if (S.daily && d.getHours() >= 8 && S.last !== k) {
      S.last = k;
      const overdue = S.tasks.filter(t => !t.done && t.due && new Date(t.due).getTime() < Date.now()).length;
      const msg = 'Assessment: ' +
        S.tasks.filter(t => !t.done).length + ' open, ' +
        overdue + ' overdue, ' +
        (S.weak || []).length + ' weaknesses on record.';
      say(esc(msg)); notify('ULTRON · Assessment', msg);
      save();
    }
    render();
  } catch (e) { console.error('scheduler tick failed:', e); }
}, 20000);

window.sendMessage = send;