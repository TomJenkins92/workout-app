'use strict';

/* ---------- Storage ---------- */
const KEY_ACTIVE = 'wa.active';
const KEY_HISTORY = 'wa.history';
const load = (k, d) => { try { const v = localStorage.getItem(k); return v ? JSON.parse(v) : d; } catch { return d; } };
const save = (k, v) => localStorage.setItem(k, JSON.stringify(v));
let active = load(KEY_ACTIVE, null);
let hist = load(KEY_HISTORY, []);
const saveActive = () => active ? save(KEY_ACTIVE, active) : localStorage.removeItem(KEY_ACTIVE);
const saveHistory = () => save(KEY_HISTORY, hist);
const KEY_TEMPLATES = 'wa.templates';
let templates = load(KEY_TEMPLATES, []);
const saveTemplates = () => save(KEY_TEMPLATES, templates);

/* ---------- Plan parser ---------- */
function clean(line) {
  return line.replace(/\*\*|__/g, '').replace(/[⬆️⬇️🏃]/gu, '').replace(/\s+/g, ' ').trim();
}

function parseSetLine(body) {
  // e.g. "40kg x 10 (warm up)", "30kg / 25kg x 10", "BW x 30s", "130kg × 9-10"
  let warmup = false;
  let rest = body.replace(/\((warm[\s-]?up)\)/i, () => { warmup = true; return ''; }).trim();
  const m = rest.match(/^(.*?)\s*[x×]\s*(\d+(?:\.\d+)?\s*(?:-\s*\d+)?\s*(?:s|sec|secs|seconds|min|mins)?)\b(.*)$/i);
  if (!m) return null;
  const weights = m[1].split('/').map(w => w.trim()).filter(Boolean);
  return {
    warmup,
    target: { weights: weights.length ? weights : [''], reps: m[2].replace(/\s+/g, '') },
    extra: m[3].replace(/^[\s(),-]+|[\s()]+$/g, '')
  };
}

function parsePlan(text) {
  const lines = text.split(/\r?\n/);
  const start = lines.findIndex(l => /^\s*SESSION\s*:/i.test(clean(l)));
  if (start < 0) throw new Error('Could not find a line starting with "SESSION:". Paste the whole plan from Claude.');
  const plan = { title: '', date: '', warmups: [], finishers: [], items: [] };
  let cur = null;
  for (let i = start; i < lines.length; i++) {
    const line = clean(lines[i]);
    if (!line) continue;
    if (/^END\b/i.test(line)) break;
    const kv = line.match(/^([A-Z ]+?)\s*:\s*(.*)$/i);
    const key = kv ? kv[1].toUpperCase().replace(/\s+/g, ' ') : null;
    if (key === 'SESSION') { plan.title = kv[2]; continue; }
    if (key === 'DATE') { plan.date = kv[2]; continue; }
    if (key === 'WARM UP' || key === 'WARMUP') { plan.warmups.push(kv[2]); cur = null; continue; }
    if (key === 'FINISHER') { plan.finishers.push(kv[2]); cur = null; continue; }
    if (key === 'EXERCISE' || key === 'SUPERSET') {
      const names = key === 'SUPERSET' ? kv[2].split(/\s*\+\s*/).filter(Boolean) : [kv[2]];
      cur = { type: key.toLowerCase(), names, rest: '', note: '', sets: [] };
      plan.items.push(cur);
      continue;
    }
    if (key === 'REST' && cur) { cur.rest = kv[2]; continue; }
    if (key === 'NOTE' && cur) { cur.note = cur.note ? cur.note + ' ' + kv[2] : kv[2]; continue; }
    if (/^[-*•]/.test(line) && cur) {
      const s = parseSetLine(line.replace(/^[-*•]\s*/, ''));
      if (s) { cur.sets.push(s); continue; }
    }
    // Any other text under an exercise is treated as part of its note.
    if (cur && !key) cur.note = cur.note ? cur.note + ' ' + line : line;
  }
  if (!plan.items.length) throw new Error('Found the session title but no exercises. Check each one starts with "EXERCISE:" or "SUPERSET:".');
  return plan;
}

function topReps(r) {
  const m = String(r).match(/(\d+(?:\.\d+)?)(?:-(\d+(?:\.\d+)?))?(.*)$/);
  if (!m) return r;
  return (m[2] || m[1]) + (m[3] || '');
}

function planToSession(plan) {
  return {
    id: 's' + Date.now(),
    title: plan.title || 'Workout',
    date: plan.date || new Date().toISOString().slice(0, 10),
    startedAt: Date.now(),
    warmups: plan.warmups.map(t => ({ text: t, done: false })),
    finishers: plan.finishers.map(t => ({ text: t, done: false })),
    bodyweight: '', effort: '', sessionNote: '',
    items: plan.items.map((it, idx) => ({
      id: 'e' + idx + '_' + Math.random().toString(36).slice(2, 7),
      type: it.type, names: it.names, rest: it.rest, note: it.note,
      plannedIndex: idx, myNote: '', open: idx === 0,
      sets: it.sets.map(s => ({
        warmup: s.warmup, target: s.target,
        actual: { weights: s.target.weights.map(numOnly), reps: numOnly(topReps(s.target.reps)) },
        done: false, skipped: false
      }))
    }))
  };
}
function numOnly(s) { const m = String(s).match(/\d+(?:\.\d+)?/); return m ? m[0] : ''; }
function unitOf(s) { const m = String(s).match(/[a-z]+$/i); return m ? m[0] : ''; }

/* ---------- Log export ---------- */
const ord = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');

function fmtActualWeights(set) {
  return set.actual.weights.map((w, i) => {
    const t = set.target.weights[i] || '';
    if (/^bw/i.test(t)) return (w === '' || w === '0') ? 'BW' : 'BW+' + w + 'kg';
    if (w === '') return t;
    return w + (unitOf(t) || 'kg');
  }).join(' / ');
}
function fmtTarget(set) {
  const w = set.target.weights.filter(Boolean).join(' / ');
  const r = set.target.reps;
  if (!w && !r) return 'no target';
  if (!w) return r + ' reps';
  return w + ' x ' + (r || '?');
}
function fmtSet(set) {
  const wu = set.warmup ? ' (warm up)' : '';
  if (set.skipped || !set.done) return `- SKIPPED${wu}` + (fmtTarget(set) === 'no target' ? '' : ` | target ${fmtTarget(set)}`);
  const reps = set.actual.reps + (/s$/i.test(set.target.reps) && /^\d+$/.test(set.actual.reps) ? 's' : '');
  const t = set.added ? 'extra set' : fmtTarget(set) === 'no target' ? 'no target' : 'target ' + fmtTarget(set);
  return `- ${fmtActualWeights(set)} x ${reps}${wu} | ${t}`;
}

function buildLog(s, withRequest = true) {
  const out = [];
  if (withRequest) out.push('Please review this workout and set my targets for next time.', '');
  out.push('WORKOUT LOG: ' + s.title, 'DATE: ' + s.date);
  const end = s.finishedAt || Date.now();
  out.push('DURATION: ' + Math.max(1, Math.round((end - s.startedAt) / 60000)) + ' min');
  if (s.bodyweight) out.push('BODYWEIGHT: ' + s.bodyweight + 'kg');
  if (s.effort) out.push('EFFORT: ' + s.effort + '/10');
  out.push('');
  s.warmups.forEach(w => out.push('WARM UP: ' + (w.done ? 'done' : 'skipped') + ' (' + w.text + ')'));
  if (s.warmups.length) out.push('');
  s.items.forEach((it, i) => {
    const moved = it.added ? ' (added during session)' : it.plannedIndex !== i ? ` (planned ${ord(it.plannedIndex + 1)})` : '';
    const anyDone = it.sets.some(x => x.done);
    out.push(`${i + 1}. ${it.names.join(' + ')}${moved}${!anyDone ? ' - SKIPPED' : ''}`);
    if (anyDone) it.sets.forEach(set => out.push(fmtSet(set)));
    if (it.myNote) out.push('MY NOTE: ' + it.myNote);
    out.push('');
  });
  s.finishers.forEach(f => out.push('FINISHER: ' + (f.done ? 'done' : 'skipped') + ' (' + f.text + ')'));
  if (s.sessionNote) out.push('SESSION NOTE: ' + s.sessionNote);
  return out.join('\n').trim();
}

/* ---------- Last time lookup ---------- */
function lastTime(name) {
  const n = name.toLowerCase();
  for (let i = hist.length - 1; i >= 0; i--) {
    const h = hist[i];
    const it = h.items.find(x => x.names.join(' + ').toLowerCase() === n || (x.names.length === 1 && x.names[0].toLowerCase() === n));
    if (it && it.sets.some(s => s.done && !s.warmup)) {
      const sets = it.sets.filter(s => s.done && !s.warmup).map(s => fmtActualWeights(s) + ' x ' + s.actual.reps);
      return { date: h.date, text: sets.join(', ') };
    }
  }
  return null;
}

/* ---------- Tiny DOM helper ---------- */
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (k === 'value') el.value = v;
    else if (k === 'checked') el.checked = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null && kid !== false) el.append(kid.nodeType ? kid : String(kid));
  return el;
}
const app = () => document.getElementById('app');
function toast(msg) {
  const t = document.getElementById('toast');
  t.textContent = msg; t.classList.add('show');
  clearTimeout(toast._t); toast._t = setTimeout(() => t.classList.remove('show'), 2200);
}
async function copyText(text) {
  try { await navigator.clipboard.writeText(text); toast('Copied. Paste it into Claude.'); return; } catch {}
  const ta = h('textarea', { style: 'position:fixed;opacity:0' }); ta.value = text; document.body.append(ta);
  ta.select(); try { document.execCommand('copy'); toast('Copied. Paste it into Claude.'); } catch { toast('Copy failed, select the text manually.'); }
  ta.remove();
}
function niceDate(d) {
  const dt = new Date(d + 'T12:00:00');
  return isNaN(dt) ? d : dt.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short' });
}

/* ---------- Views ---------- */
// False only if a phone briefly pairs this file with an older cached index.html that doesn't load the newer scripts.
const hasProgress = () => typeof muscleDiagram === 'function' && typeof exerciseView === 'function';
let view = active ? 'session' : 'home';
let reorderMode = false;
function go(v) { view = v; reorderMode = false; render(); window.scrollTo(0, 0); }

function render() {
  const root = app(); root.replaceChildren();
  if (view === 'home') root.append(homeView());
  else if (view === 'import') root.append(importView());
  else if (view === 'session' && active) root.append(sessionView());
  else if (view === 'finish' && active) root.append(finishView());
  else if (view.startsWith('hist:')) root.append(historyDetail(view.slice(5)));
  else if (view === 'build') root.append(builderView());
  else if (view === 'claude') root.append(claudeView());
  else if (view === 'weight') root.append(weightView());
  else if (view === 'weightpaste') root.append(weightPasteView());
  else if (view === 'exercises') root.append(exerciseListView());
  else if (view.startsWith('ex:')) root.append(exerciseView(view.slice(3)));
  else { view = 'home'; root.append(homeView()); }
}

function header(title, left) {
  return h('header', { class: 'top' }, left || h('span'), h('h1', {}, title), h('span'));
}

function homeView() {
  const wrap = h('div', {});
  wrap.append(header('Workout'));
  if (active) {
    wrap.append(h('div', { class: 'card accent' },
      h('div', { class: 'muted' }, 'In progress'),
      h('h2', {}, active.title),
      h('button', { class: 'btn primary block', onclick: () => go('session') }, 'Continue workout')));
  }
  wrap.append(h('button', { class: 'btn primary block big', onclick: () => go('import') }, active ? 'Import a new plan' : "Import today's plan"));
  wrap.append(h('p', { class: 'muted small center' }, "Ask Claude for today's session, copy its reply, then import it here."));
  wrap.append(h('button', { class: 'btn block', onclick: () => go('claude') }, 'Set up Claude as your coach'));
  wrap.append(h('button', { class: 'btn block', onclick: () => { draft = newDraft(); go('build'); } }, 'Build my own workout'));
  if (hasProgress()) {
    const w = weights[weights.length - 1]; const n = trackedExercises().length;
    wrap.append(h('h3', { class: 'section' }, 'Progress'));
    wrap.append(h('div', { class: 'tiles' },
      h('button', { class: 'card', onclick: () => go('weight') }, h('strong', {}, 'Body weight'), h('div', { class: 'muted small' }, w ? r1(w.kg) + 'kg · ' + shortDate(timeOf(w.date)) : 'Add a weigh-in')),
      h('button', { class: 'card', onclick: () => go('exercises') }, h('strong', {}, 'Exercises'), h('div', { class: 'muted small' }, n ? n + ' tracked' : 'None yet'))));
  }
  wrap.append(h('h3', { class: 'section' }, 'My workouts'));
  if (!templates.length) wrap.append(h('p', { class: 'muted small' }, 'Workouts you build or save will appear here, ready to start again any time.'));
  templates.forEach(t => {
    wrap.append(h('div', { class: 'card row-link' },
      h('div', { class: 'grow' }, h('strong', {}, t.plan.title), h('div', { class: 'muted small' }, t.plan.items.map(i => i.names.join(' + ')).join(', '))),
      h('div', { class: 'rowbtns' },
        h('button', { class: 'btn small', onclick: () => { draft = planToDraft(t.plan, t.id); go('build'); } }, 'Edit'),
        h('button', { class: 'btn small primary', onclick: () => startPlan(t.plan) }, 'Start'))));
  });
  wrap.append(h('h3', { class: 'section' }, 'History'));
  if (!hist.length) wrap.append(h('p', { class: 'muted' }, 'Finished workouts will appear here.'));
  [...hist].reverse().forEach(s => {
    const sets = s.items.reduce((a, it) => a + it.sets.filter(x => x.done && !x.warmup).length, 0);
    wrap.append(h('button', { class: 'card row-link', onclick: () => go('hist:' + s.id) },
      h('div', {}, h('strong', {}, s.title), h('div', { class: 'muted small' }, niceDate(s.date) + ' · ' + sets + ' working sets')),
      h('span', { class: 'chev' }, '›')));
  });
  return wrap;
}

function importView() {
  const wrap = h('div', {});
  wrap.append(header('Import plan', h('button', { class: 'link', onclick: () => go('home') }, '‹ Back')));
  const ta = h('textarea', { class: 'paste', placeholder: 'Paste the plan from Claude here (starting with SESSION:)' });
  const err = h('p', { class: 'error' });
  const preview = h('div', {});
  let parsed = null;
  const check = () => {
    err.textContent = ''; preview.replaceChildren(); parsed = null; startBtn.disabled = true;
    if (!ta.value.trim()) return;
    try {
      parsed = parsePlan(ta.value);
      startBtn.disabled = false;
      preview.append(h('div', { class: 'card' },
        h('h2', {}, parsed.title), h('div', { class: 'muted small' }, niceDate(parsed.date)),
        h('ol', { class: 'plist' }, parsed.items.map(it => h('li', {}, it.names.join(' + '), h('span', { class: 'muted' }, ' · ' + it.sets.length + ' sets'))))));
    } catch (e) { err.textContent = e.message; }
  };
  ta.addEventListener('input', check);
  const pasteBtn = h('button', { class: 'btn', onclick: async () => {
    try { ta.value = await navigator.clipboard.readText(); check(); } catch { ta.focus(); toast('Tap and hold in the box, then Paste.'); }
  } }, 'Paste from clipboard');
  const startBtn = h('button', { class: 'btn primary block big', disabled: true, onclick: () => parsed && startPlan(parsed) }, 'Start workout');
  const saveBtn = h('button', { class: 'btn block', onclick: () => {
    if (!parsed) return;
    templates.push({ id: 't' + Date.now(), plan: parsed }); saveTemplates(); toast('Saved to My workouts');
  } }, 'Save to My workouts');
  wrap.append(h('p', { class: 'muted small' }, 'First time? ', h('button', { class: 'link', onclick: () => go('claude') }, 'Set up Claude as your coach')));
  wrap.append(pasteBtn, ta, err, preview, startBtn, saveBtn);
  return wrap;
}

function setRow(it, set, si) {
  const isSuper = it.type === 'superset';
  const row = h('div', { class: 'set' + (set.done ? ' done' : '') + (set.skipped ? ' skipped' : '') + (set.warmup ? ' wu' : '') });
  const label = h('div', { class: 'slabel' }, set.warmup ? 'W' : String(it.sets.filter((x, i) => !x.warmup && i <= si).length));
  const tgt = h('div', { class: 'tgt small muted' }, set.added ? 'extra' : fmtTarget(set));
  const inputs = h('div', { class: 'inputs' });
  set.actual.weights.forEach((w, wi) => {
    if (wi) inputs.append(h('span', { class: 'sep' }, '/'));
    inputs.append(h('input', { class: 'num', inputmode: 'decimal', value: w, 'aria-label': 'Weight' + (isSuper ? ' ' + (wi + 1) : ''),
      oninput: e => { set.actual.weights[wi] = e.target.value.trim(); saveActive(); } }));
  });
  inputs.append(h('span', { class: 'unit' }, (unitOf(set.target.weights[0]) || 'kg').replace(/^bw$/i, 'kg+') + ' ×'));
  inputs.append(h('input', { class: 'num reps', inputmode: 'numeric', value: set.actual.reps, 'aria-label': 'Reps',
    oninput: e => { set.actual.reps = e.target.value.trim(); saveActive(); } }));
  const tick = h('button', { class: 'tick', 'aria-label': set.done ? 'Undo set' : 'Done', onclick: () => {
    set.done = !set.done; set.skipped = false; saveActive();
    if (set.done && it.rest) startRest(it.rest);
    if (set.done && it.sets.every(x => x.done)) {
      // Exercise finished: fold it away and open the next unfinished one.
      it.open = false;
      const next = active.items.find(x => x.sets.some(y => !y.done));
      if (next) next.open = true;
      saveActive();
    }
    render();
  } }, set.done ? '✓' : '');
  row.append(label, h('div', { class: 'grow' }, inputs, tgt), tick);
  return row;
}

function exerciseCard(it, idx) {
  const done = it.sets.filter(s => s.done).length;
  const allDone = it.sets.length && done === it.sets.length;
  const card = h('div', { class: 'card ex' + (allDone ? ' complete' : '') });
  const head = h('button', { class: 'exhead', onclick: () => { it.open = !it.open; saveActive(); render(); } },
    h('div', {}, h('div', { class: 'exname' }, (idx + 1) + '. ' + it.names.join(' + ')),
      h('div', { class: 'muted small' }, (it.type === 'superset' ? 'Superset · ' : '') + done + '/' + it.sets.length + ' sets' + (it.rest ? ' · rest ' + it.rest : ''))),
    h('span', { class: 'chev' + (it.open ? ' open' : '') }, '›'));
  card.append(head);
  if (!it.open) return card;
  if (hasProgress()) {
    card.append(muscleDiagram(it.names));
    it.names.filter(n => { const m = musclesFor(n); return !m.main.length && !m.support.length; })
      .forEach(n => card.append(h('button', { class: 'link small', onclick: () => openExercise(n, true) }, 'Choose muscles for ' + n)));
  }
  if (it.note) card.append(h('div', { class: 'note' }, it.note));
  const lt = lastTime(it.names.join(' + '));
  if (lt) card.append(h('div', { class: 'last small' }, 'Last time (' + niceDate(lt.date) + '): ' + lt.text));
  it.sets.forEach((s, si) => card.append(setRow(it, s, si)));
  const bar = h('div', { class: 'exbar' },
    h('button', { class: 'btn small', onclick: () => {
      const prev = it.sets[it.sets.length - 1];
      it.sets.push({ warmup: false, added: true, target: prev ? JSON.parse(JSON.stringify(prev.target)) : { weights: [''], reps: '' },
        actual: prev ? JSON.parse(JSON.stringify(prev.actual)) : { weights: it.names.map(() => ''), reps: '' }, done: false, skipped: false });
      saveActive(); render();
    } }, '+ Add set'),
    it.rest ? h('button', { class: 'btn small', onclick: () => startRest(it.rest) }, 'Rest timer') : null,
    hasProgress() ? it.names.map(n => h('button', { class: 'btn small', onclick: () => openExercise(n) }, it.names.length > 1 ? n + ' progress' : 'Progress')) : null);
  card.append(bar);
  card.append(h('input', { class: 'mynote', placeholder: 'Your note for Claude (optional)', value: it.myNote,
    oninput: e => { it.myNote = e.target.value; saveActive(); } }));
  return card;
}

function simpleCheck(label, obj) {
  return h('label', { class: 'card check' + (obj.done ? ' complete' : '') },
    h('input', { type: 'checkbox', checked: obj.done, onchange: e => { obj.done = e.target.checked; saveActive(); render(); } }),
    h('div', {}, h('div', { class: 'exname' }, label), h('div', { class: 'muted small' }, obj.text)));
}

function sessionView() {
  const wrap = h('div', {});
  wrap.append(header(active.title, h('button', { class: 'link', onclick: () => go('home') }, '‹ Home')));
  wrap.append(h('div', { class: 'toolbar' },
    h('span', { class: 'muted small' }, niceDate(active.date)),
    h('button', { class: 'btn small' + (reorderMode ? ' primary' : ''), onclick: () => { reorderMode = !reorderMode; render(); } }, reorderMode ? 'Done reordering' : 'Reorder')));
  if (reorderMode) { wrap.append(reorderList()); return wrap; }
  active.warmups.forEach(w => wrap.append(simpleCheck('Warm up', w)));
  active.items.forEach((it, i) => wrap.append(exerciseCard(it, i)));
  const nameIn = h('input', { class: 'mynote', list: 'exnames', placeholder: 'Exercise name' });
  wrap.append(h('div', { class: 'card addex' }, h('div', { class: 'exname' }, 'Add an exercise'),
    h('div', { class: 'addrow' }, nameIn, h('button', { class: 'btn small', onclick: () => {
      const name = nameIn.value.trim(); if (!name) { nameIn.focus(); return; }
      active.items.forEach(x => x.open = false);
      active.items.push({ id: 'e' + Date.now(), type: 'exercise', names: [name], rest: '90 sec', note: '', plannedIndex: -1, added: true, myNote: '', open: true,
        sets: [0, 1, 2].map(() => ({ warmup: false, added: true, target: { weights: [''], reps: '' }, actual: { weights: [''], reps: '' }, done: false, skipped: false })) });
      saveActive(); render();
    } }, 'Add')), exerciseDatalist()));
  active.finishers.forEach(f => wrap.append(simpleCheck('Finisher', f)));
  wrap.append(h('button', { class: 'btn primary block big', onclick: () => go('finish') }, 'Finish workout'));
  return wrap;
}

function reorderList() {
  const list = h('div', { class: 'rlist' });
  list.append(h('p', { class: 'muted small' }, 'Drag the handle, or use the arrows, to change the order.'));
  const move = (from, to) => {
    if (to < 0 || to >= active.items.length) return;
    const [x] = active.items.splice(from, 1); active.items.splice(to, 0, x); saveActive(); render();
  };
  active.items.forEach((it, i) => {
    const row = h('div', { class: 'rrow', 'data-i': i },
      h('span', { class: 'handle', 'aria-label': 'Drag to reorder' }, '≡'),
      h('span', { class: 'grow' }, it.names.join(' + ')),
      h('button', { class: 'arrow', 'aria-label': 'Move up', onclick: () => move(i, i - 1) }, '↑'),
      h('button', { class: 'arrow', 'aria-label': 'Move down', onclick: () => move(i, i + 1) }, '↓'));
    list.append(row);
  });
  // Pointer drag on handles
  list.addEventListener('pointerdown', e => {
    const handle = e.target.closest('.handle'); if (!handle) return;
    e.preventDefault();
    const row = handle.closest('.rrow');
    const from = +row.dataset.i;
    const rows = [...list.querySelectorAll('.rrow')];
    const rects = rows.map(r => r.getBoundingClientRect());
    const startY = e.clientY;
    let to = from;
    row.classList.add('dragging');
    handle.setPointerCapture(e.pointerId);
    const onMove = ev => {
      const dy = ev.clientY - startY;
      row.style.transform = `translateY(${dy}px)`;
      const mid = rects[from].top + rects[from].height / 2 + dy;
      to = rects.findIndex(r => mid < r.top + r.height / 2);
      if (to < 0) to = rects.length - 1;
      const h0 = rects[from].height + 8;
      rows.forEach((r, j) => {
        if (j === from) return;
        let shift = 0;
        if (from < to && j > from && j <= to) shift = -h0;
        if (from > to && j < from && j >= to) shift = h0;
        r.style.transform = shift ? `translateY(${shift}px)` : '';
      });
    };
    const onUp = () => {
      handle.removeEventListener('pointermove', onMove);
      handle.removeEventListener('pointerup', onUp);
      handle.removeEventListener('pointercancel', onUp);
      move(from, to);
      if (from === to) render();
    };
    handle.addEventListener('pointermove', onMove);
    handle.addEventListener('pointerup', onUp);
    handle.addEventListener('pointercancel', onUp);
  });
  return list;
}

function finishView() {
  const wrap = h('div', {});
  wrap.append(header('Finish', h('button', { class: 'link', onclick: () => go('session') }, '‹ Back')));
  const field = (label, key, attrs) => h('label', { class: 'field' }, h('span', {}, label),
    h(attrs.tag || 'input', { ...attrs, tag: null, value: active[key], oninput: e => { active[key] = e.target.value; saveActive(); } }));
  wrap.append(h('div', { class: 'card' },
    field('Bodyweight (kg, optional)', 'bodyweight', { inputmode: 'decimal', class: 'num wide' }),
    field('How hard was it? 1 to 10 (optional)', 'effort', { inputmode: 'numeric', class: 'num wide' }),
    field('Session note (optional)', 'sessionNote', { tag: 'textarea', class: 'snote' })));
  const pending = active.items.reduce((a, it) => a + it.sets.filter(s => !s.done).length, 0);
  if (pending) wrap.append(h('p', { class: 'muted small' }, pending + ' set(s) not ticked will be logged as skipped.'));
  wrap.append(h('button', { class: 'btn primary block big', onclick: async () => {
    active.finishedAt = Date.now();
    timer = null; tickTimer();
    const log = buildLog(active);
    hist.push(active); saveHistory();
    if (hasProgress()) logSessionWeight(active);
    const id = active.id; active = null; saveActive();
    await copyText(log);
    go('hist:' + id);
  } }, 'Save and copy for Claude'));
  wrap.append(h('button', { class: 'btn block', onclick: () => copyText(buildLog(active)) }, 'Copy for Claude without finishing'));
  wrap.append(h('button', { class: 'btn danger block', onclick: () => {
    if (!confirm('Discard this workout? It will not be saved.')) return;
    active = null; saveActive(); go('home');
  } }, 'Discard workout'));
  return wrap;
}

/* Past workouts: the same cards as a live session, but read-only. */
const histClosed = new Set(); // cards folded away while looking; not saved
function pastSetRow(it, set, si) {
  const label = h('div', { class: 'slabel' }, set.warmup ? 'W' : String(it.sets.filter((x, i) => !x.warmup && i <= si).length));
  const tick = h('span', { class: 'tick past', role: 'img', 'aria-label': set.done ? 'Done' : 'Skipped' }, set.done ? '✓' : '–');
  const target = set.added ? 'extra set' : fmtTarget(set) === 'no target' ? '' : 'target ' + fmtTarget(set);
  const row = h('div', { class: 'set' + (set.done ? ' done' : ' missed') + (set.warmup ? ' wu' : '') }, label);
  if (!set.done) { row.append(h('div', { class: 'grow' }, h('div', { class: 'muted' }, 'Skipped'), target ? h('div', { class: 'tgt small muted' }, target) : null), tick); return row; }
  const vals = h('div', { class: 'inputs' });
  fmtActualWeights(set).split(' / ').forEach((w, i) => {
    if (i) vals.append(h('span', { class: 'sep' }, '/'));
    const m = w.match(/^(\d+(?:\.\d+)?)([a-z]+)$/i);
    vals.append(h('span', { class: 'num past' }, m ? m[1] : w || '–'), m ? h('span', { class: 'unit' }, m[2]) : '');
  });
  const timed = /s$/i.test(set.target.reps);
  vals.append(h('span', { class: 'unit' }, '×'), h('span', { class: 'num past' }, set.actual.reps || '–'), timed ? h('span', { class: 'unit' }, 'sec') : '');
  row.append(h('div', { class: 'grow' }, vals, target ? h('div', { class: 'tgt small muted' }, target) : null), tick);
  return row;
}
function pastExerciseCard(it, idx) {
  const done = it.sets.filter(x => x.done).length; const open = !histClosed.has(it.id);
  const moved = it.added ? ' · added' : it.plannedIndex !== idx ? ' · planned ' + ord(it.plannedIndex + 1) : '';
  const card = h('div', { class: 'card ex' });
  card.append(h('button', { class: 'exhead', 'aria-expanded': String(open), onclick: () => { open ? histClosed.add(it.id) : histClosed.delete(it.id); render(); } },
    h('div', {}, h('div', { class: 'exname' }, (idx + 1) + '. ' + it.names.join(' + ')),
      h('div', { class: 'muted small' }, (it.type === 'superset' ? 'Superset · ' : '') + done + '/' + it.sets.length + ' sets' + (it.rest ? ' · rest ' + it.rest : '') + moved)),
    h('span', { class: 'chev' + (open ? ' open' : '') }, '›')));
  if (!open) return card;
  if (hasProgress()) card.append(muscleDiagram(it.names));
  if (it.note) card.append(h('div', { class: 'note' }, it.note));
  it.sets.forEach((x, si) => card.append(pastSetRow(it, x, si)));
  if (it.myNote) card.append(h('div', { class: 'note mine' }, h('span', { class: 'muted small' }, 'Your note'), h('div', {}, it.myNote)));
  if (hasProgress()) card.append(h('div', { class: 'exbar' }, it.names.map(n => h('button', { class: 'btn small', onclick: () => openExercise(n) }, it.names.length > 1 ? n + ' progress' : 'Progress'))));
  return card;
}
function pastCheck(label, obj) {
  return h('div', { class: 'card check past' + (obj.done ? ' done' : '') },
    h('span', { class: 'tick past', role: 'img', 'aria-label': obj.done ? 'Done' : 'Skipped' }, obj.done ? '✓' : '–'),
    h('div', { class: 'grow' }, h('div', { class: 'exname' }, label), h('div', { class: 'muted small' }, obj.text)));
}

function historyDetail(id) {
  const s = hist.find(x => x.id === id);
  if (!s) { view = 'home'; return homeView(); }
  const wrap = h('div', {});
  wrap.append(header(s.title, h('button', { class: 'link', onclick: () => go('home') }, '‹ Home')));
  const log = buildLog(s);
  wrap.append(h('button', { class: 'btn primary block big', onclick: () => copyText(log) }, 'Copy for Claude'));
  if (navigator.share) wrap.append(h('button', { class: 'btn block', onclick: () => navigator.share({ text: log }).catch(() => {}) }, 'Share…'));
  const facts = [niceDate(s.date), s.finishedAt ? Math.max(1, Math.round((s.finishedAt - s.startedAt) / 60000)) + ' min' : '',
    s.bodyweight ? s.bodyweight + 'kg body weight' : '', s.effort ? 'effort ' + s.effort + '/10' : ''].filter(Boolean);
  wrap.append(h('p', { class: 'muted small' }, facts.join(' · ')));
  if (s.sessionNote) wrap.append(h('div', { class: 'note mine' }, h('span', { class: 'muted small' }, 'Session note'), h('div', {}, s.sessionNote)));
  s.warmups.forEach(w => wrap.append(pastCheck('Warm up', w)));
  s.items.forEach((it, i) => wrap.append(pastExerciseCard(it, i)));
  s.finishers.forEach(f => wrap.append(pastCheck('Finisher', f)));
  wrap.append(h('details', { class: 'card' }, h('summary', {}, 'See the text for Claude'), h('pre', { class: 'log' }, buildLog(s, false))));
  wrap.append(h('button', { class: 'btn block', onclick: () => {
    templates.push({ id: 't' + Date.now(), plan: sessionToPlan(s) }); saveTemplates(); toast('Saved to My workouts');
  } }, 'Save as one of My workouts'));
  wrap.append(h('button', { class: 'btn danger block', onclick: () => {
    if (!confirm('Delete this workout from your history?')) return;
    hist = hist.filter(x => x.id !== id); saveHistory(); go('home');
  } }, 'Delete'));
  return wrap;
}

/* ---------- Starting, templates and the builder ---------- */
function startPlan(plan) {
  if (active && !confirm('Replace the workout in progress?')) return;
  active = planToSession(JSON.parse(JSON.stringify(plan))); saveActive(); go('session');
}

function sessionToPlan(s) {
  return {
    title: s.title, date: '',
    warmups: s.warmups.map(w => w.text), finishers: s.finishers.map(f => f.text),
    items: s.items.map(it => ({ type: it.type, names: it.names, rest: it.rest, note: it.note,
      sets: it.sets.map(x => ({ warmup: x.warmup, target: x.added
        ? { weights: x.actual.weights.map(w => w ? w + 'kg' : ''), reps: x.actual.reps } : x.target })) }))
  };
}

const COMMON_EXERCISES = ['Back Squat', 'Front Squat', 'Goblet Squat', 'Deadlift', 'Romanian Deadlift', 'Leg Press', 'Lunges',
  'Bulgarian Split Squat', 'Leg Extension', 'Leg Curl', 'Hip Thrust', 'Calf Raise', 'Bench Press', 'Incline Bench Barbell',
  'Dumbbell Bench Press', 'Incline Dumbbell Press', 'Push Ups', 'Dips', 'Chest Fly', 'Barbell Shoulder Press',
  'Dumbbell Shoulder Press', 'Lateral Raise', 'Face Pull', 'Pull Ups', 'Chin Ups', 'Lat Pulldown', 'Seated Cable Row',
  'Barbell Row', 'Dumbbell Row', 'Cable Curls', 'Dumbbell Curls', 'Hammer Curls', 'Cable Pushdowns', 'Skull Crushers',
  'Plank', 'Hanging Leg Raise', 'Cable Crunch', 'Kettlebell Swing', 'Farmer Carry'];
function exerciseDatalist() {
  const names = new Set(COMMON_EXERCISES);
  hist.forEach(s => s.items.forEach(it => it.names.forEach(n => names.add(n))));
  templates.forEach(t => t.plan.items.forEach(it => it.names.forEach(n => names.add(n))));
  return h('datalist', { id: 'exnames' }, [...names].sort().map(n => h('option', { value: n })));
}

let draft = null;
const blankSet = n => ({ warmup: false, w: Array(n).fill(''), reps: '' });
function newDraft() {
  return { id: null, title: '', warmup: '', finisher: '', items: [{ superset: false, names: [''], rest: '90 sec', note: '', sets: [blankSet(1), blankSet(1), blankSet(1)] }] };
}
function planToDraft(plan, id) {
  return { id, title: plan.title, warmup: plan.warmups.join(' '), finisher: plan.finishers.join(' '),
    items: plan.items.map(it => ({ superset: it.type === 'superset', names: [...it.names], rest: it.rest, note: it.note,
      sets: it.sets.map(x => ({ warmup: x.warmup, w: x.target.weights.map(w => /^bw$/i.test(w) ? 'BW' : numOnly(w)), reps: x.target.reps })) })) };
}
function draftToPlan(d) {
  const kg = w => { w = String(w).trim(); return !w ? '' : /^\d+(\.\d+)?$/.test(w) ? w + 'kg' : w; };
  return {
    title: d.title.trim() || 'My workout', date: '',
    warmups: d.warmup.trim() ? [d.warmup.trim()] : [], finishers: d.finisher.trim() ? [d.finisher.trim()] : [],
    items: d.items.filter(it => it.names.some(n => n.trim())).map(it => ({
      type: it.superset ? 'superset' : 'exercise', names: it.names.map(n => n.trim()).filter(Boolean), rest: it.rest.trim(), note: it.note.trim(),
      sets: it.sets.map(x => ({ warmup: x.warmup, target: { weights: x.w.map(kg), reps: String(x.reps).trim() } }))
    }))
  };
}

function builderView() {
  const d = draft || (draft = newDraft());
  const wrap = h('div', {});
  wrap.append(header(d.id ? 'Edit workout' : 'Build a workout', h('button', { class: 'link', onclick: () => go('home') }, '‹ Back')));
  const txt = (obj, key, ph, cls) => h('input', { class: cls || 'mynote', placeholder: ph, value: obj[key], oninput: e => { obj[key] = e.target.value; } });
  wrap.append(h('div', { class: 'card' },
    h('label', { class: 'field' }, h('span', {}, 'Workout name'), txt(d, 'title', 'e.g. Upper Body A')),
    h('label', { class: 'field' }, h('span', {}, 'Warm up (optional)'), txt(d, 'warmup', 'e.g. 5 min bike, easy pace')),
    h('label', { class: 'field' }, h('span', {}, 'Finisher (optional)'), txt(d, 'finisher', 'e.g. 10 min incline walk'))));
  wrap.append(exerciseDatalist());
  d.items.forEach((it, i) => {
    const card = h('div', { class: 'card' });
    card.append(h('div', { class: 'toolbar' }, h('div', { class: 'exname' }, 'Exercise ' + (i + 1)),
      h('div', { class: 'rowbtns' },
        h('button', { class: 'arrow', 'aria-label': 'Move up', onclick: () => { if (i) { d.items.splice(i - 1, 0, d.items.splice(i, 1)[0]); render(); } } }, '↑'),
        h('button', { class: 'arrow', 'aria-label': 'Move down', onclick: () => { if (i < d.items.length - 1) { d.items.splice(i + 1, 0, d.items.splice(i, 1)[0]); render(); } } }, '↓'),
        h('button', { class: 'arrow danger', 'aria-label': 'Remove exercise', onclick: () => { d.items.splice(i, 1); render(); } }, '×'))));
    it.names.forEach((n, ni) => card.append(h('input', { class: 'mynote', list: 'exnames', placeholder: ni ? 'Second exercise' : 'Exercise name', value: n,
      oninput: e => { it.names[ni] = e.target.value; } })));
    card.append(h('label', { class: 'inline' }, h('input', { type: 'checkbox', checked: it.superset, onchange: e => {
      it.superset = e.target.checked;
      const n = it.superset ? 2 : 1;
      it.names = it.superset ? [it.names[0], it.names[1] || ''] : [it.names[0]];
      it.sets.forEach(x => { x.w = x.w.slice(0, n); while (x.w.length < n) x.w.push(''); });
      render();
    } }), ' Superset (two exercises back to back)'));
    card.append(h('div', { class: 'addrow' }, h('span', { class: 'muted small' }, 'Rest'), txt(it, 'rest', 'e.g. 90 sec', 'mynote short')));
    it.sets.forEach((x, si) => {
      const row = h('div', { class: 'set' });
      row.append(h('button', { class: 'slabel wbtn' + (x.warmup ? ' on' : ''), title: 'Toggle warm-up set', onclick: () => { x.warmup = !x.warmup; render(); } }, x.warmup ? 'W' : String(it.sets.filter((y, j) => !y.warmup && j <= si).length)));
      const inputs = h('div', { class: 'inputs grow' });
      x.w.forEach((w, wi) => {
        if (wi) inputs.append(h('span', { class: 'sep' }, '/'));
        inputs.append(h('input', { class: 'num', inputmode: 'decimal', placeholder: 'kg', value: w, oninput: e => { x.w[wi] = e.target.value; } }));
      });
      inputs.append(h('span', { class: 'unit' }, 'kg ×'));
      inputs.append(h('input', { class: 'num reps', placeholder: 'reps', value: x.reps, oninput: e => { x.reps = e.target.value; } }));
      row.append(inputs, h('button', { class: 'arrow', 'aria-label': 'Remove set', onclick: () => { it.sets.splice(si, 1); render(); } }, '−'));
      card.append(row);
    });
    card.append(h('div', { class: 'exbar' }, h('button', { class: 'btn small', onclick: () => {
      const last = it.sets[it.sets.length - 1];
      it.sets.push(last ? { warmup: false, w: [...last.w], reps: last.reps } : blankSet(it.names.length)); render();
    } }, '+ Add set')));
    card.append(txt(it, 'note', 'Coaching note (optional)'));
    wrap.append(card);
  });
  wrap.append(h('button', { class: 'btn block', onclick: () => {
    d.items.push({ superset: false, names: [''], rest: '90 sec', note: '', sets: [blankSet(1), blankSet(1), blankSet(1)] }); render();
  } }, '+ Add exercise'));
  wrap.append(h('p', { class: 'muted small' }, 'Tap a set number to mark it as a warm-up. Weight can be left blank or written as BW for bodyweight. Reps can be a range like 8-10 or a time like 30s.'));
  const valid = () => {
    const plan = draftToPlan(d);
    if (!plan.items.length) { toast('Add at least one exercise name.'); return null; }
    return plan;
  };
  const persist = plan => {
    if (d.id) { const t = templates.find(x => x.id === d.id); if (t) t.plan = plan; }
    else { d.id = 't' + Date.now(); templates.push({ id: d.id, plan }); }
    saveTemplates();
  };
  wrap.append(h('button', { class: 'btn primary block big', onclick: () => { const p = valid(); if (p) { persist(p); startPlan(p); } } }, 'Save and start'));
  wrap.append(h('button', { class: 'btn block', onclick: () => { const p = valid(); if (p) { persist(p); toast('Saved to My workouts'); go('home'); } } }, 'Save to My workouts'));
  wrap.append(h('button', { class: 'btn block', onclick: () => { const p = valid(); if (p) startPlan(p); } }, 'Start without saving'));
  if (d.id) wrap.append(h('button', { class: 'btn danger block', onclick: () => {
    if (!confirm('Delete this workout from My workouts?')) return;
    templates = templates.filter(x => x.id !== d.id); saveTemplates(); go('home');
  } }, 'Delete workout'));
  return wrap;
}

/* ---------- Claude setup ---------- */
const KEY_PROFILE = 'wa.profile';
let profile = load(KEY_PROFILE, { goals: '', equipment: '' });
function setupPrompt() {
  const goals = profile.goals.trim() || 'build strength and general fitness';
  const equip = profile.equipment.trim() || 'a full commercial gym';
  return `You are my strength coach. My goals: ${goals}. My equipment: ${equip}.

When I ask for a workout, write the session in exactly this layout so my workout app can import it. You can chat before or after it, but the session itself must follow these rules:

- Start with "SESSION:" and a title, then "DATE:" as YYYY-MM-DD.
- Optional "WARM UP:" and "FINISHER:" lines describe cardio or mobility in one line each.
- Each lift starts with "EXERCISE:" and its name. Two lifts done back to back start with "SUPERSET:" and both names joined by " + ".
- Next line "REST:" with the rest time, e.g. "2 min" or "60-90 sec".
- Then one line per set starting with "- ": weight, " x ", reps. Weight in kg, or BW for bodyweight. Reps can be a range (6-8) or a time (30s). Add "(warm up)" to warm-up sets. For a superset write both weights: "30kg / 25kg x 10".
- Optional "NOTE:" line with one short coaching note for that exercise, e.g. why the weight went up.
- Leave a blank line between exercises and finish with a line saying "END".

Example:
SESSION: Full Body
DATE: 2026-01-05
WARM UP: 5 min bike, easy pace

EXERCISE: Romanian Deadlift
REST: 2 min
- 40kg x 10 (warm up)
- 80kg x 10
- 85kg x 8
NOTE: You hit 80kg x 10 twice, so nudge up.

SUPERSET: Cable Curls + Cable Pushdowns
REST: 60-90 sec
- 30kg / 25kg x 10
- 30kg / 25kg x 10

FINISHER: 10 min incline walk
END

Base each session on the workout logs I paste back to you, and use progressive overload when I hit my targets. If you don't know my current weights yet, ask me a few questions or suggest conservative starting weights.`;
}

function claudeView() {
  const wrap = h('div', {});
  wrap.append(header('Claude as your coach', h('button', { class: 'link', onclick: () => go('home') }, '‹ Back')));
  wrap.append(h('div', { class: 'card' },
    h('div', { class: 'exname' }, 'One-time setup'),
    h('ol', { class: 'steps' },
      h('li', {}, 'Fill in your goals and equipment below.'),
      h('li', {}, 'Tap Copy setup prompt, open Claude and paste it into a new chat. A Claude Project works even better: paste it into the project instructions.'),
      h('li', {}, "From then on, ask that chat for today's workout, copy the reply and tap Import today's plan."),
      h('li', {}, 'After training, tap Copy for Claude and paste your log back into the same chat for a review.'))));
  const field = (label, key, ph) => h('label', { class: 'field' }, h('span', {}, label),
    h('input', { class: 'mynote', placeholder: ph, value: profile[key], oninput: e => { profile[key] = e.target.value; save(KEY_PROFILE, profile); } }));
  wrap.append(h('div', { class: 'card' },
    field('Your goals', 'goals', 'e.g. get stronger and lose weight, 3 days a week'),
    field('Your equipment', 'equipment', 'e.g. full gym, or dumbbells at home')));
  wrap.append(h('button', { class: 'btn primary block big', onclick: () => copyText(setupPrompt()) }, 'Copy setup prompt'));
  wrap.append(h('a', { class: 'btn block center', href: 'https://claude.ai/new', target: '_blank', rel: 'noopener' }, 'Open Claude'));
  wrap.append(h('button', { class: 'btn block', onclick: () => copyText("Please give me today's workout in the app layout.") }, "Copy \"give me today's workout\""));
  const pre = h('pre', { class: 'log' }, setupPrompt());
  wrap.append(h('details', { class: 'card' }, h('summary', {}, 'See the full prompt'), pre));
  return wrap;
}

/* ---------- Rest timer ---------- */
let timer = null;
function parseRest(r) {
  const nums = (String(r).match(/\d+(?:\.\d+)?/g) || []).map(Number);
  if (!nums.length) return 90;
  const n = Math.max(...nums);
  return /min/i.test(r) ? Math.round(n * 60) : n;
}
function beep() {
  try {
    const ctx = beep.ctx || (beep.ctx = new (window.AudioContext || window.webkitAudioContext)());
    [0, 0.25, 0.5].forEach(t => {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = 880; o.connect(g); g.connect(ctx.destination);
      g.gain.setValueAtTime(0.3, ctx.currentTime + t); g.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + t + 0.2);
      o.start(ctx.currentTime + t); o.stop(ctx.currentTime + t + 0.2);
    });
  } catch {}
  if (navigator.vibrate) navigator.vibrate([200, 100, 200]);
}
function startRest(rest) {
  // Unlock audio on this tap so the beep can play later on iOS.
  try { const c = beep.ctx || (beep.ctx = new (window.AudioContext || window.webkitAudioContext)()); c.resume(); } catch {}
  timer = { end: Date.now() + parseRest(rest) * 1000, beeped: false };
  tickTimer();
}
function tickTimer() {
  const bar = document.getElementById('timer');
  if (!timer) { bar.classList.remove('show'); return; }
  const left = Math.round((timer.end - Date.now()) / 1000);
  if (left <= 0 && !timer.beeped) { timer.beeped = true; beep(); }
  const a = Math.abs(left);
  document.getElementById('tleft').textContent = (left < 0 ? '+' : '') + Math.floor(a / 60) + ':' + String(a % 60).padStart(2, '0');
  bar.classList.toggle('over', left <= 0);
  bar.classList.add('show');
  clearTimeout(tickTimer._t); tickTimer._t = setTimeout(tickTimer, 250);
}

/* ---------- Boot ---------- */
document.addEventListener('DOMContentLoaded', () => {
  document.getElementById('tplus').addEventListener('click', () => { if (timer) { timer.end += 30000; timer.beeped = false; } });
  document.getElementById('tstop').addEventListener('click', () => { timer = null; tickTimer(); });
  render();
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) navigator.serviceWorker.register('sw.js').catch(() => {});
});

if (typeof module !== 'undefined') module.exports = { parsePlan, planToSession, buildLog, draftToPlan, planToDraft, sessionToPlan };
