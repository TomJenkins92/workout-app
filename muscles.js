'use strict';
/* Which muscles each exercise works, and the small front/back body diagram that shows them. */

const MUSCLES = {
  chest: 'Chest', frontDelts: 'Front shoulders', sideDelts: 'Side shoulders', rearDelts: 'Rear shoulders',
  biceps: 'Biceps', triceps: 'Triceps', forearms: 'Forearms', traps: 'Traps', upperBack: 'Upper back', lats: 'Lats',
  lowerBack: 'Lower back', abs: 'Abs', obliques: 'Obliques', glutes: 'Glutes', quads: 'Quads',
  hamstrings: 'Hamstrings', adductors: 'Inner thighs', calves: 'Calves'
};

/* ---------- Exercise names ---------- */
// "BB Shoulder Press", "barbell shoulder-press" and "Barbell Shoulder Presses" are all the same lift.
function exerciseWords(name) {
  return String(name).toLowerCase()
    .replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ')
    .replace(/\brdls?\b/g, 'romanian deadlift').replace(/\bsldl\b/g, 'stiff leg deadlift')
    .replace(/\bohp\b/g, 'overhead press').replace(/\bbb\b/g, 'barbell').replace(/\bdbs?\b/g, 'dumbbell').replace(/\bkb\b/g, 'kettlebell')
    .replace(/\b(pull|push|chin|sit|step)(ups?)\b/g, '$1 up').replace(/\bpull downs?\b/g, 'pulldown').replace(/\bpush downs?\b/g, 'pushdown')
    .replace(/\bflyes\b|\bflys\b|\bflies\b/g, 'fly').replace(/\bcalves\b/g, 'calf').replace(/\b(press|crunch)es\b/g, '$1')
    .trim().split(/\s+/).map(w => (w.length > 2 && /[^s]s$/.test(w) && w !== 'abs' ? w.slice(0, -1) : w));
}
const exerciseKey = name => exerciseWords(name).sort().join(' ');

/* ---------- Exercise -> muscles. The first rule that matches wins, so specific ones come first. ---------- */
const MUSCLE_RULES = [
  [/calf/, 'calves', ''],
  [/wrist|grip (trainer|squeeze)|dead hang/, 'forearms', ''],
  [/face pull|rear delt|reverse (fly|pec)|bent over (lateral|fly)|pull apart/, 'rearDelts upperBack', 'traps'],
  [/upright row/, 'sideDelts traps', 'biceps'],
  [/shrug/, 'traps', 'forearms'],
  [/(lateral|side) raise/, 'sideDelts', 'traps'],
  [/front raise/, 'frontDelts', 'sideDelts'],
  [/(leg|knee) raise|toe to bar/, 'abs', 'obliques'],
  [/side plank|russian twist|wood ?chop|side bend|oblique|pallof/, 'obliques', 'abs'],
  [/plank|crunch|sit up|rollout|roll out|ab wheel|dead bug|hollow|mountain climber|\bab\b|\babs\b/, 'abs', 'obliques'],
  [/(leg|hamstring|nordic|lying|seated hamstring) curl/, 'hamstrings', 'calves'],
  [/leg extension|knee extension|sissy/, 'quads', ''],
  [/(back|hyper) ?extension|good morning|superman/, 'lowerBack', 'hamstrings glutes'],
  [/adduct|inner thigh|copenhagen/, 'adductors', ''],
  [/abduct|kickback glute|glute kickback|clam|glute/, 'glutes', 'hamstrings'],
  [/hip thrust|bridge/, 'glutes', 'hamstrings'],
  [/pull through|kettlebell swing|\bswing\b/, 'glutes hamstrings', 'lowerBack abs'],
  [/(romanian|stiff|straight leg|single leg) .*deadlift|deadlift .*(romanian|stiff)/, 'hamstrings glutes', 'lowerBack forearms'],
  [/sumo.*deadlift/, 'glutes adductors quads', 'hamstrings lowerBack traps forearms'],
  [/(trap|hex) bar.*deadlift/, 'quads glutes', 'hamstrings lowerBack traps forearms'],
  [/deadlift|rack pull/, 'glutes hamstrings lowerBack', 'quads traps lats forearms'],
  [/thruster/, 'quads glutes frontDelts', 'triceps abs'],
  [/\bclean\b|snatch|high pull/, 'glutes hamstrings traps', 'quads frontDelts lowerBack'],
  [/split squat|lunge|step up/, 'quads glutes', 'hamstrings adductors'],
  [/front squat|goblet|hack squat|wall sit/, 'quads', 'glutes adductors abs'],
  [/squat/, 'quads glutes', 'hamstrings adductors lowerBack'],
  [/leg press|sled|pendulum/, 'quads glutes', 'hamstrings adductors'],
  [/pushdown|skull|tricep|kickback|close grip bench|overhead extension|french press/, 'triceps', ''],
  [/hammer curl|reverse curl|zottman/, 'biceps forearms', ''],
  [/curl|bicep/, 'biceps', 'forearms'],
  [/\bdip\b/, 'chest triceps', 'frontDelts'],
  [/pullover|straight arm/, 'lats', 'chest triceps'],
  [/pulldown|pull up|chin up|\blat pull/, 'lats', 'biceps upperBack'],
  [/\brow\b/, 'upperBack lats', 'biceps rearDelts'],
  [/fly|pec deck|crossover/, 'chest', 'frontDelts'],
  [/(shoulder|overhead|military|arnold|landmine|push|strict|z) press|seated (dumbbell|barbell) press|handstand|pike push/, 'frontDelts sideDelts', 'triceps traps'],
  [/incline.*(bench|press|push)|(bench|press).*incline/, 'chest frontDelts', 'triceps'],
  [/bench|chest press|push up|floor press|(dumbbell|machine) press/, 'chest', 'triceps frontDelts'],
  [/farmer|carry|suitcase/, 'forearms traps', 'abs obliques']
];

const KEY_MUSCLES = 'wa.muscles';
// The person's own corrections, by exerciseKey: { main: [...], support: [...] }
let muscleEdits = load(KEY_MUSCLES, {});
function setMuscles(name, value) {
  if (value) muscleEdits[exerciseKey(name)] = value; else delete muscleEdits[exerciseKey(name)];
  save(KEY_MUSCLES, muscleEdits);
}
function musclesFor(name) {
  const own = muscleEdits[exerciseKey(name)];
  if (own) return own;
  const text = exerciseWords(name).join(' ');
  const rule = MUSCLE_RULES.find(r => r[0].test(text));
  const list = s => s.split(' ').filter(Boolean);
  return rule ? { main: list(rule[1]), support: list(rule[2]) } : { main: [], support: [] };
}
function musclesForAll(names) {
  const all = names.map(musclesFor);
  const main = [...new Set(all.flatMap(m => m.main))];
  return { main, support: [...new Set(all.flatMap(m => m.support))].filter(m => !main.includes(m)) };
}

/* ---------- Body diagram: left half of each figure, mirrored to make the right ---------- */
const BODY_HALF = 'M50 22H45L44.5 30C40 33 34 34 30 36C25 38 23 43 22.5 50C21.5 58 20 64 18 71C16 79 14 87 12.5 96L11 104C10 108 12 111 14.5 110C17 109 18 105 18.5 101C21 92 24.5 84 26.5 75C28 69 29.5 64 31 59C32 68 33.5 76 33.5 84C31.5 92 29.5 99 29.5 108C29 122 31.5 134 33.5 146C32.5 156 33 166 35.5 178L36.5 192C34 197 33 200 35 201H43C44.5 199 44 195 43.5 190C44 178 46 166 45.5 154C46 140 48.5 126 49.5 112H50Z';
const UPPER_ARM = 'M24 55.5C26.5 54.5 29 53 30.5 52.5C31 58 28.5 66 26.5 71C24.5 72 22 72 20.5 71C21.5 65 23 60 24 55.5Z';
const FOREARM = 'M20 73.5C22 74.5 24.5 74.5 26 73.5C25 81 21.5 89 18.5 97L14.5 96C16 88 18 80 20 73.5Z';
const BODY_FRONT = {
  traps: 'M45.3 27L44.8 31C41 33.5 37 34.6 34 35.6L47 36.2L49 33Z',
  sideDelts: 'M31 37.2C25 39 23.6 46 23.5 53C25.5 50 27 46.5 28.4 43.5C29.3 41.3 30.3 39.2 31 37.2Z',
  frontDelts: 'M32.3 37C35.5 36.8 37.8 37.3 39 38C36 40.5 33 45.5 30 50C28.3 51.8 26 53 24.6 54C26 50.5 28.3 47 29.6 44Z',
  chest: 'M40.3 38.5C43 37.5 47 37.5 49.2 38.5V54C45 57.5 38 57.5 34 54C32 51.5 32 49 33 47C35 43.5 37.3 41 40.3 38.5Z',
  biceps: UPPER_ARM, forearms: FOREARM,
  abs: 'M42 58.5C45 59 47.5 58 49.3 56.5V67H41.9ZM41.9 68.3H49.3V77H42.1ZM42.2 78.3H49.3V86.5H42.9ZM43.1 87.8H49.3V100C46.5 98 44 93 43.1 87.8Z',
  obliques: 'M33 57C36 58.8 38.5 59.3 40.7 59C40.2 69 40.5 79 41.5 88C39 87 36.5 86 35 84C35 75 33.5 66 33 57Z',
  quads: 'M34.5 90C39 94 43 101 45.5 110C46 121 45 133 42.5 142C40.5 146 37 146 35 142C32 131 30.5 120 31 108C31.5 101 32.5 95 34.5 90Z',
  adductors: 'M43 98C45.5 102 48 105 49.2 108C49 117 47.5 125 46 133C47.2 122 47.3 114 46.7 108C46 104.5 44.8 101 43 98Z'
};
const BODY_BACK = {
  traps: 'M49.3 24H46L45.2 31C41 34 36 35.5 33 36.5C38 38 42 40 44 43C46 50 48 58 49.3 64Z',
  rearDelts: 'M31.5 37.5C26 39.5 24 45 23.8 53C27 51 31 48 34 43.5C36 41.5 37.5 40.5 38.5 40C36 38.7 34 38 31.5 37.5Z',
  upperBack: 'M39.5 41C41.5 42 42.7 43.5 43.3 45C44.7 51 46 56 47.3 61C43 59 38 56 34 51C33.5 48 36 44 39.5 41Z',
  lats: 'M33 52.5C38 58 43 61 48 63.5L49.2 67C48 73 45 79 41 83C38 81 35.5 78 34.5 74C34 67 33 60 33 52.5Z',
  lowerBack: 'M49.3 70V92C46 91 42.5 88.5 40.5 86C45 81.5 48 76 49.3 70Z',
  triceps: UPPER_ARM, forearms: FOREARM,
  glutes: 'M36 86.5C40 87.5 45 92 49.3 94V109C44 113 36 112.5 31.5 108C31 100 33 92 36 86.5Z',
  hamstrings: 'M31.5 111C36 114.5 43.5 114.8 48.5 112C48 123 45.5 135 44 145C41 143 38 143 35.5 145C33 134 31 122 31.5 111Z',
  calves: 'M35.5 149C38 146.5 42 146.5 44.3 149C46 157 44.5 167 42 174C40 176 38 176 37 174C34.5 166 34 157 35.5 149Z'
};

function svgEl(tag, attrs, ...kids) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const [k, v] of Object.entries(attrs || {})) if (v != null) el.setAttribute(k, v);
  el.append(...kids.filter(k => k != null));
  return el;
}
function bodyFigure(shapes, m, label) {
  const half = flip => svgEl('g', flip ? { transform: 'translate(100) scale(-1,1)' } : {},
    svgEl('path', { d: BODY_HALF, class: 'b-skin' }),
    ...Object.entries(shapes).map(([k, d]) => svgEl('path', { d, 'data-m': k,
      class: m.main.includes(k) ? 'b-main' : m.support.includes(k) ? 'b-support' : 'b-rest' })));
  return h('div', { class: 'bodyfig' },
    svgEl('svg', { viewBox: '8 2 84 201', 'aria-hidden': 'true' }, svgEl('ellipse', { cx: 50, cy: 14, rx: 8, ry: 10.5, class: 'b-skin' }), half(false), half(true)),
    h('span', {}, label));
}
// names: one exercise, or both halves of a superset.
function muscleDiagram(names) {
  const m = musclesForAll(names);
  const line = (cls, title, list) => list.length ? h('div', { class: 'mline' }, h('i', { class: 'mkey ' + cls }),
    h('div', {}, h('span', { class: 'muted small' }, title), h('div', {}, list.map(k => MUSCLES[k]).join(', ')))) : null;
  return h('div', { class: 'muscles' },
    h('div', { class: 'bodies' }, bodyFigure(BODY_FRONT, m, 'Front'), bodyFigure(BODY_BACK, m, 'Back')),
    h('div', { class: 'grow' }, line('main', 'Main', m.main), line('support', 'Supporting', m.support),
      !m.main.length && !m.support.length ? h('p', { class: 'muted small' }, "I don't know which muscles this one works yet.") : null));
}
