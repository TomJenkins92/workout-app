'use strict';
/* Body weight log, per-exercise progress, and the line chart they share. */

const DAY = 86400000;
const LB = 0.45359237;
const isoOf = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
const todayIso = () => isoOf(new Date());
const timeOf = iso => new Date(iso + 'T12:00:00').getTime();
const validIso = s => /^\d{4}-\d{2}-\d{2}$/.test(s || '') && !isNaN(timeOf(s)) && isoOf(new Date(timeOf(s))) === s;
const num = s => { const n = parseFloat(String(s).replace(',', '.')); return isFinite(n) ? n : null; };
const r1 = n => String(Math.round(n * 10) / 10);
const shortDate = (t, year) => new Date(t).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', ...(year ? { year: 'numeric' } : {}) });

/* ---------- Body weight data: one entry per day, { date, kg }, oldest first ---------- */
const KEY_WEIGHTS = 'wa.weights';
const okWeight = kg => kg != null && kg >= 25 && kg <= 350;
let weights = load(KEY_WEIGHTS, null);
if (!weights) {
  // First run of this version: start from any bodyweights already entered on the Finish screen.
  weights = [];
  hist.forEach(s => logSessionWeight(s));
}
function addWeights(list) {
  const by = new Map(weights.map(w => [w.date, w]));
  list.forEach(w => by.set(w.date, { date: w.date, kg: Math.round(w.kg * 10) / 10 }));
  weights = [...by.values()].sort((a, b) => a.date < b.date ? -1 : 1);
  save(KEY_WEIGHTS, weights);
}
function logSessionWeight(s) {
  const kg = num(s.bodyweight);
  if (okWeight(kg)) addWeights([{ date: isoOf(new Date(s.finishedAt || s.startedAt)), kg }]);
}

/* ---------- Reading a pasted list of weigh-ins ---------- */
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const MON = '(jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\\.?';
function takeDate(line) {
  const make = (m, y, mo, d) => {
    let year = y ? +y : null;
    if (year != null && year < 100) year += 2000;
    const pad = n => String(n).padStart(2, '0');
    if (year == null) {
      // No year given: the most recent time that day came round.
      year = new Date().getFullYear();
      if (`${year}-${pad(mo)}-${pad(d)}` > todayIso()) year--;
    }
    const iso = `${year}-${pad(mo)}-${pad(d)}`;
    return validIso(iso) && iso <= todayIso() ? { iso, rest: line.slice(0, m.index) + ' ' + line.slice(m.index + m[0].length) } : null;
  };
  const mon = s => MONTHS.indexOf(s.slice(0, 3).toLowerCase()) + 1;
  let m;
  if ((m = line.match(/\b(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:T[\d:.]+Z?)?/))) return make(m, m[1], m[2], m[3]);
  if ((m = line.match(/\b(\d{1,2})[/.-](\d{1,2})[/.-](\d{4}|\d{2})\b/))) return +m[2] > 12 ? make(m, m[3], m[1], m[2]) : make(m, m[3], m[2], m[1]);
  if ((m = line.match(new RegExp('\\b(\\d{1,2})(?:st|nd|rd|th)?\\s+(?:of\\s+)?' + MON + '(?:,?\\s+(\\d{4})\\b)?', 'i')))) return make(m, m[3], mon(m[2]), m[1]);
  if ((m = line.match(new RegExp('\\b' + MON + '\\s+(\\d{1,2})(?:st|nd|rd|th)?\\b(?!\\.\\d)(?:,?\\s+(\\d{4})\\b)?', 'i')))) return make(m, m[3], mon(m[1]), m[2]);
  if ((m = line.match(/\b(\d{1,2})\/(\d{1,2})\b/))) return make(m, null, m[2], m[1]);
  if ((m = line.match(/\btoday\b/i))) return { iso: todayIso(), rest: line.replace(m[0], ' ') };
  if ((m = line.match(/\byesterday\b/i))) return { iso: isoOf(new Date(timeOf(todayIso()) - DAY)), rest: line.replace(m[0], ' ') };
  return null;
}
function takeWeight(text) {
  const t = text.replace(/(\d),(\d)/g, '$1.$2').replace(/\b\d{1,2}:\d{2}(:\d{2})?\s*(am|pm)?/gi, ' ');
  let m;
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*(?:st|stone)\b\.?\s*(?:(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)?)?/i))) return (+m[1] * 14 + +(m[2] || 0)) * LB;
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*(?:kgs?|kilos?|kilograms?)\b/i))) return +m[1];
  if ((m = t.match(/(\d+(?:\.\d+)?)\s*(?:lbs?|pounds?)\b/i))) return +m[1] * LB;
  if ((m = t.match(/(?:^|[^\d.])(\d{2,3}(?:\.\d+)?)(?![\d.]*\s*[%a-z\d])/i))) return +m[1];
  return null;
}
function parseWeights(text) {
  const found = new Map(); const missed = [];
  text.split(/\r?\n/).forEach(line => {
    const d = takeDate(line);
    const kg = d && takeWeight(d.rest);
    if (d && okWeight(kg)) found.set(d.iso, { date: d.iso, kg });
    else if (/\d/.test(line)) missed.push(line.trim());
  });
  return { entries: [...found.values()].sort((a, b) => a.date < b.date ? -1 : 1), missed };
}

/* ---------- Exercise progress data ---------- */
function setResult(set, ni, nameCount) {
  if (!set.done || set.warmup) return null;
  const many = set.actual.weights.length > 1;
  const wi = nameCount > 1 && many ? ni : 0;
  const target = set.target.weights[wi] || '';
  const bw = /^bw/i.test(target);
  let kg = num(nameCount === 1 && many ? Math.max(...set.actual.weights.map(w => num(w) || 0)) : set.actual.weights[wi]) || 0;
  if (/^(lbs?|pounds?)$/i.test(unitOf(target))) kg *= LB;
  let reps = num(set.actual.reps);
  if (!reps) return null;
  const timed = /(s|secs?|seconds|mins?)$/i.test(set.target.reps);
  if (/mins?$/i.test(set.target.reps)) reps *= 60;
  return { kg, reps, timed, bw, text: timed ? `${kg ? r1(kg) + 'kg × ' : ''}${reps}s` : kg ? `${bw ? 'BW+' : ''}${r1(kg)}kg × ${reps}` : `${reps} reps` };
}
const oneRepMax = (kg, reps) => reps === 1 ? kg : kg * (1 + reps / 30);

// Every day this exercise was done, oldest first.
function exerciseDays(name) {
  const key = exerciseKey(name); const days = new Map();
  hist.forEach(s => s.items.forEach(it => it.names.forEach((n, ni) => {
    if (exerciseKey(n) !== key) return;
    const sets = it.sets.map(x => setResult(x, ni, it.names.length)).filter(Boolean);
    if (!sets.length) return;
    const date = validIso(s.date) ? s.date : isoOf(new Date(s.finishedAt || s.startedAt));
    days.set(date, (days.get(date) || []).concat(sets));
  })));
  return [...days].map(([date, sets]) => ({ date, t: timeOf(date), sets })).sort((a, b) => a.t - b.t);
}
function exerciseProgress(name) {
  const days = exerciseDays(name);
  const all = days.flatMap(d => d.sets);
  const points = (f, pick) => days.map(d => ({ t: d.t, v: Math.max(...d.sets.filter(f).map(pick)) })).filter(p => isFinite(p.v));
  if (all.some(s => s.kg > 0)) {
    const added = all.some(s => s.bw);
    const series = [{ name: added ? 'Top added weight' : 'Top weight', color: 'var(--c1)', points: points(s => s.kg > 0, s => s.kg) }];
    // The estimate needs the whole load (so not bodyweight lifts) and gets unreliable on long sets.
    const est = added ? [] : points(s => s.kg > 0 && !s.timed && s.reps <= 12, s => oneRepMax(s.kg, s.reps));
    if (est.length) series.push({ name: 'Estimated one-rep max', color: 'var(--c2)', points: est });
    return { days, series, unit: 'kg', est: est.length > 0 };
  }
  const timed = all.some(s => s.timed);
  return { days, unit: timed ? 's' : ' reps', series: days.length ? [{ name: timed ? 'Longest set' : 'Most reps in a set', color: 'var(--c1)', points: points(s => s.timed === timed, s => s.reps) }] : [] };
}
function trackedExercises() {
  const map = new Map();
  hist.forEach(s => s.items.forEach(it => it.names.forEach(n => map.set(exerciseKey(n), n))));
  return [...map.values()].map(name => ({ name, days: exerciseDays(name) })).filter(x => x.days.length)
    .sort((a, b) => b.days[b.days.length - 1].t - a.days[a.days.length - 1].t || a.name.localeCompare(b.name));
}

/* ---------- Line chart ---------- */
function niceTicks(lo, hi) {
  if (hi - lo < 2) { const mid = (hi + lo) / 2; lo = mid - 1; hi = mid + 1; }
  const raw = (hi - lo) / 3; const p = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map(k => k * p).find(k => k >= raw);
  const out = [];
  for (let v = Math.max(0, Math.floor(lo / step) * step); ; v += step) { out.push(+v.toFixed(4)); if (v >= hi - 1e-9) break; }
  return out;
}
// series: [{ name, color, points: [{ t, v }] }], all in the same unit.
function lineChart(series, unit, label) {
  const W = Math.min(560, window.innerWidth) - 58, H = 210, L = 34, R = 16, T = 20, B = 24;
  const pts = series.flatMap(s => s.points);
  const times = [...new Set(pts.map(p => p.t))].sort((a, b) => a - b);
  const t0 = times[0], t1 = times[times.length - 1];
  const ticks = niceTicks(Math.min(...pts.map(p => p.v)), Math.max(...pts.map(p => p.v)));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const x = t => t1 === t0 ? (L + W - R) / 2 : L + 8 + (t - t0) / (t1 - t0) * (W - L - R - 8);
  const y = v => H - B - (v - y0) / (y1 - y0) * (H - T - B);
  const text = (tx, ty, str, anchor, cls) => svgEl('text', { x: tx, y: ty, 'text-anchor': anchor, class: cls || 'c-axis' }, str);
  const svg = svgEl('svg', { viewBox: `0 0 ${W} ${H}`, class: 'chart', role: 'img', tabindex: 0, 'aria-label': label });
  ticks.forEach(v => svg.append(svgEl('line', { x1: L, x2: W - R, y1: y(v), y2: y(v), class: 'c-grid' }), text(L - 6, y(v) + 4, String(v), 'end')));
  const year = new Date(t0).getFullYear() !== new Date(t1).getFullYear();
  if (t0 === t1) svg.append(text(x(t0), H - 6, shortDate(t0), 'middle'));
  else svg.append(text(L, H - 6, shortDate(t0, year), 'start'), text(W - R, H - 6, shortDate(t1, year), 'end'));
  const cross = svgEl('line', { y1: T - 6, y2: H - B, class: 'c-cross', visibility: 'hidden' });
  svg.append(cross);
  series.forEach((s, si) => {
    svg.append(svgEl('polyline', { points: s.points.map(p => x(p.t) + ',' + y(p.v)).join(' '), class: 'c-line', style: 'stroke:' + s.color }));
    const dots = s.points.length <= 20 ? s.points : s.points.slice(-1);
    dots.forEach(p => svg.append(svgEl('circle', { cx: x(p.t), cy: y(p.v), r: 4, class: 'c-dot', style: 'fill:' + s.color })));
    const end = s.points[s.points.length - 1];
    // Label the latest value on the side the line isn't coming from; keep two close lines' labels apart.
    const prev = s.points[s.points.length - 2];
    const other = series.length > 1 && series[1 - si].points[series[1 - si].points.length - 1];
    const close = other && Math.abs(y(other.v) - y(end.v)) < 34;
    const below = close ? other.v > end.v : prev && prev.v > end.v;
    svg.append(text(Math.min(x(end.t) + 4, W - 2), y(end.v) + (below ? 19 : -10), r1(end.v) + unit, t0 === t1 ? 'middle' : 'end', 'c-end'));
  });
  const marks = series.map(s => { const c = svgEl('circle', { r: 6, class: 'c-dot', style: 'fill:' + s.color, visibility: 'hidden' }); svg.append(c); return c; });
  const tip = h('div', { class: 'c-tip', role: 'status' });
  let at = -1;
  const show = i => {
    at = i; const t = times[i]; const cx = x(t);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    tip.replaceChildren(h('div', { class: 'muted small' }, shortDate(t, true)));
    series.forEach((s, si) => {
      const p = s.points.find(q => q.t === t);
      marks[si].setAttribute('visibility', p ? 'visible' : 'hidden');
      if (!p) return;
      marks[si].setAttribute('cx', cx); marks[si].setAttribute('cy', y(p.v));
      tip.append(h('div', { class: 'c-row' }, h('i', { style: 'background:' + s.color }), h('strong', {}, r1(p.v) + unit), series.length > 1 ? h('span', { class: 'muted small' }, s.name) : null));
    });
    tip.classList.add('show');
    const box = svg.getBoundingClientRect();
    const left = cx / W * box.width;
    tip.style.left = Math.max(0, Math.min(box.width - tip.offsetWidth, left > box.width / 2 ? left - tip.offsetWidth - 10 : left + 10)) + 'px';
  };
  const hide = () => { at = -1; tip.classList.remove('show'); [cross, ...marks].forEach(m => m.setAttribute('visibility', 'hidden')); };
  const pick = e => {
    const box = svg.getBoundingClientRect(); const px = (e.clientX - box.left) / box.width * W;
    let best = 0; times.forEach((t, i) => { if (Math.abs(x(t) - px) < Math.abs(x(times[best]) - px)) best = i; });
    show(best);
  };
  svg.addEventListener('pointerdown', pick); svg.addEventListener('pointermove', pick);
  svg.addEventListener('pointerleave', e => { if (e.pointerType === 'mouse') hide(); });
  svg.addEventListener('blur', hide);
  svg.addEventListener('keydown', e => {
    if (e.key === 'ArrowLeft') show(at < 0 ? times.length - 1 : Math.max(0, at - 1));
    else if (e.key === 'ArrowRight') show(Math.min(times.length - 1, at + 1));
    else if (e.key === 'Escape') hide(); else return;
    e.preventDefault();
  });
  return h('div', { class: 'chartbox' },
    series.length > 1 ? h('div', { class: 'legend small' }, series.map(s => h('span', {}, h('i', { style: 'background:' + s.color }), s.name))) : null,
    h('div', { class: 'c-wrap' }, svg, tip));
}
const stat = (label, value, sub) => h('div', { class: 'stat' }, h('div', { class: 'muted small' }, label), h('div', { class: 'sval' }, value), sub ? h('div', { class: 'muted small' }, sub) : null);
const signed = (n, unit) => { const v = Math.round(n * 10) / 10; return v === 0 ? 'No change' : (v > 0 ? '+' : '−') + Math.abs(v) + unit; };

/* ---------- Date range shared by both charts ---------- */
let range = 0;
const RANGES = [[30, '1 month'], [91, '3 months'], [365, '1 year'], [0, 'All']];
const inRange = t => !range || t >= Date.now() - range * DAY;
const rangeBar = () => h('div', { class: 'ranges', role: 'group', 'aria-label': 'Date range' }, RANGES.map(([d, name]) =>
  h('button', { class: 'btn small' + (range === d ? ' on' : ''), 'aria-pressed': String(range === d), onclick: () => { range = d; render(); } }, name)));

/* ---------- Body weight screen ---------- */
function weightView() {
  const wrap = h('div', {});
  wrap.append(header('Body weight', h('button', { class: 'link', onclick: () => go('home') }, '‹ Home')));
  const kgIn = h('input', { class: 'num kg', inputmode: 'decimal', placeholder: 'kg', 'aria-label': 'Weight in kg' });
  const dateIn = h('input', { class: 'num date', type: 'date', value: todayIso(), max: todayIso(), 'aria-label': 'Date' });
  const add = () => {
    const kg = num(kgIn.value);
    if (!okWeight(kg)) { toast('Enter your weight in kg, such as 84.2'); kgIn.focus(); return; }
    if (!validIso(dateIn.value) || dateIn.value > todayIso()) { toast('Pick a date up to today.'); return; }
    addWeights([{ date: dateIn.value, kg }]); toast('Saved'); render();
  };
  wrap.append(h('div', { class: 'card' }, h('div', { class: 'exname' }, 'Add a weigh-in'),
    h('div', { class: 'addrow' }, kgIn, dateIn, h('button', { class: 'btn primary', onclick: add }, 'Add'))));
  const shown = weights.filter(w => inRange(timeOf(w.date)));
  if (weights.length > 1) wrap.append(rangeBar());
  if (shown.length) {
    const first = shown[0], last = shown[shown.length - 1];
    wrap.append(h('div', { class: 'card' },
      h('div', { class: 'stats' }, stat('Latest', r1(last.kg) + 'kg', shortDate(timeOf(last.date))),
        shown.length > 1 ? stat('Change', signed(last.kg - first.kg, 'kg'), 'since ' + shortDate(timeOf(first.date), true)) : null),
      lineChart([{ name: 'Body weight', color: 'var(--c1)', points: shown.map(w => ({ t: timeOf(w.date), v: w.kg })) }], 'kg', 'Body weight over time'),
      shown.length === 1 ? h('p', { class: 'muted small center' }, 'Your trend will show from the second weigh-in.') : null));
  } else wrap.append(h('p', { class: 'muted center' }, weights.length ? 'No weigh-ins in this period.' : 'Add your first weigh-in to start the chart.'));
  wrap.append(h('button', { class: 'btn block', onclick: () => go('weightpaste') }, 'Paste a list of weigh-ins'));
  if (weights.length) {
    wrap.append(h('h3', { class: 'section' }, 'All weigh-ins'));
    wrap.append(h('div', { class: 'card rows' }, [...weights].reverse().map(w => h('div', { class: 'drow' },
      h('span', { class: 'grow' }, shortDate(timeOf(w.date), true)), h('strong', {}, r1(w.kg) + 'kg'),
      h('button', { class: 'arrow danger', 'aria-label': 'Delete ' + shortDate(timeOf(w.date), true), onclick: () => {
        if (!confirm('Delete the weigh-in for ' + shortDate(timeOf(w.date), true) + '?')) return;
        weights = weights.filter(x => x !== w); save(KEY_WEIGHTS, weights); render();
      } }, '×')))));
  }
  return wrap;
}

function weightPasteView() {
  const wrap = h('div', {});
  wrap.append(header('Paste weigh-ins', h('button', { class: 'link', onclick: () => go('weight') }, '‹ Back')));
  wrap.append(h('p', { class: 'muted small' }, 'One weigh-in per line with a date, such as "2026-12-28: 84.2kg" or "28 Dec 84.2". Claude can write your weigh-ins out like this. Stones and pounds are converted to kg.'));
  const ta = h('textarea', { class: 'paste', placeholder: '2026-12-21: 84.9kg\n2026-12-28: 84.2kg' });
  const preview = h('div', {}); let found = [];
  const addBtn = h('button', { class: 'btn primary block big', disabled: true, onclick: () => {
    addWeights(found); toast('Added ' + found.length + (found.length === 1 ? ' weigh-in' : ' weigh-ins')); go('weight');
  } }, 'Add weigh-ins');
  const check = () => {
    const r = parseWeights(ta.value); found = r.entries; preview.replaceChildren();
    addBtn.disabled = !found.length;
    addBtn.textContent = found.length ? 'Add ' + found.length + (found.length === 1 ? ' weigh-in' : ' weigh-ins') : 'Add weigh-ins';
    if (r.missed.length) preview.append(h('p', { class: 'error small' }, 'Could not read: ' + r.missed.slice(0, 3).join(' · ') + (r.missed.length > 3 ? ' and ' + (r.missed.length - 3) + ' more' : '')));
    if (found.length) preview.append(h('div', { class: 'card rows' }, [...found].reverse().map(w => {
      const old = weights.find(x => x.date === w.date);
      return h('div', { class: 'drow' }, h('span', { class: 'grow' }, shortDate(timeOf(w.date), true),
        old && r1(old.kg) !== r1(w.kg) ? h('span', { class: 'muted small' }, ' · replaces ' + r1(old.kg) + 'kg') : null), h('strong', {}, r1(w.kg) + 'kg'));
    })));
  };
  ta.addEventListener('input', check);
  wrap.append(h('button', { class: 'btn', onclick: async () => {
    try { ta.value = await navigator.clipboard.readText(); check(); } catch { ta.focus(); toast('Tap and hold in the box, then Paste.'); }
  } }, 'Paste from clipboard'), ta, preview, addBtn);
  return wrap;
}

/* ---------- Exercise list and exercise screen ---------- */
function exerciseListView() {
  const wrap = h('div', {});
  wrap.append(header('Exercise progress', h('button', { class: 'link', onclick: () => go('home') }, '‹ Home')));
  const list = trackedExercises();
  if (!list.length) wrap.append(h('p', { class: 'muted center' }, 'Finish a workout and each exercise you did will appear here.'));
  list.forEach(({ name, days }) => wrap.append(h('button', { class: 'card row-link', onclick: () => openExercise(name) },
    h('div', { class: 'grow' }, h('strong', {}, name), h('div', { class: 'muted small' }, days.length + (days.length === 1 ? ' session' : ' sessions') + ' · last ' + shortDate(days[days.length - 1].t))),
    h('span', { class: 'chev' }, '›'))));
  return wrap;
}

let exFrom = { view: 'exercises', y: 0 };
let editMuscles = false;
function openExercise(name, edit) {
  exFrom = { view, y: window.scrollY }; editMuscles = !!edit; go('ex:' + name);
}
function exerciseView(name) {
  const wrap = h('div', {});
  wrap.append(header(name, h('button', { class: 'link', onclick: () => { const f = exFrom; go(f.view); window.scrollTo(0, f.y); } }, '‹ Back')));
  wrap.append(h('div', { class: 'card' }, muscleDiagram([name]),
    h('button', { class: 'link small', onclick: () => { editMuscles = !editMuscles; render(); } }, editMuscles ? 'Done' : 'Change muscles'),
    editMuscles ? muscleEditor(name) : null));
  const p = exerciseProgress(name);
  if (!p.days.length) { wrap.append(h('p', { class: 'muted center' }, 'Your progress chart will appear once you finish a workout with this exercise.')); return wrap; }
  if (p.days.length > 1) wrap.append(rangeBar());
  const series = p.series.map(s => ({ ...s, points: s.points.filter(q => inRange(q.t)) })).filter(s => s.points.length);
  if (series.length) {
    wrap.append(h('div', { class: 'card' },
      h('div', { class: 'stats' }, series.map(s => {
        const a = s.points[0], b = s.points[s.points.length - 1];
        return stat(s.name, r1(b.v) + p.unit, s.points.length > 1 ? signed(b.v - a.v, p.unit) + ' since ' + shortDate(a.t) : shortDate(b.t));
      })),
      lineChart(series, p.unit, name + ' progress over time'),
      p.days.length === 1 ? h('p', { class: 'muted small center' }, 'Your trend will show from the second session.') : null,
      p.est ? h('p', { class: 'muted small' }, 'The one-rep max is an estimate from your sets of 12 reps or fewer. It goes up when you add weight or reps.') : null));
  } else wrap.append(h('p', { class: 'muted center' }, 'No sessions in this period.'));
  wrap.append(h('h3', { class: 'section' }, 'Every session'));
  wrap.append(h('div', { class: 'card rows' }, [...p.days].reverse().map(d => h('div', { class: 'drow top' },
    h('span', { class: 'muted small ddate' }, shortDate(d.t, true)), h('span', { class: 'grow' }, d.sets.map(s => s.text).join(', '))))));
  return wrap;
}
function muscleEditor(name) {
  const m = musclesFor(name);
  const level = k => m.main.includes(k) ? 'main' : m.support.includes(k) ? 'support' : '';
  return h('div', {}, h('p', { class: 'muted small' }, 'Tap once for a main muscle, twice for supporting, three times to clear.'),
    h('div', { class: 'chips' }, Object.entries(MUSCLES).map(([k, title]) => h('button', { class: 'chip ' + level(k), 'aria-label': title + ': ' + ({ main: 'main', support: 'supporting' }[level(k)] || 'not worked'), onclick: () => {
      const next = { '': 'main', main: 'support', support: '' }[level(k)];
      const value = { main: m.main.filter(x => x !== k), support: m.support.filter(x => x !== k) };
      if (next) value[next].push(k);
      setMuscles(name, value); render();
    } }, title))),
    muscleEdits[exerciseKey(name)] ? h('button', { class: 'link small', onclick: () => { setMuscles(name, null); render(); } }, 'Reset to default') : null);
}
