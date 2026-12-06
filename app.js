'use strict';

/* ---------- Data ---------- */
const KEY = 'habit-tracker.v1';
const STREAK_MIN = 60; // a day counts toward the streak when it scores at least 60%

const DEFAULT_HABITS = [
  { id: 'walk',  name: 'Daily walk',             type: 'check', target: '30 min',        points: 25 },
  { id: 'neck',  name: 'Neck stretches',         type: 'check', target: '5 min routine', points: 15 },
  { id: 'push',  name: 'Push-ups',               type: 'count', goal: 50, unit: 'reps', step: 5, points: 20 },
  { id: 'bells', name: 'Dumbbells',              type: 'check', target: '3 sets',        points: 20 },
  { id: 'sd',    name: 'Stable Diffusion study', type: 'check', target: '45 min',        points: 20 }
];

function freshData() {
  return { version: 1, habits: structuredClone(DEFAULT_HABITS), log: {}, lastBackup: null };
}

function load() {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const d = JSON.parse(raw);
      if (isValid(d)) return d;
    }
  } catch (e) { /* fall through */ }
  return freshData();
}

function isValid(d) {
  return d && typeof d === 'object' && Array.isArray(d.habits) && d.log && typeof d.log === 'object' &&
    d.habits.every((h) => h && typeof h.id === 'string' && typeof h.name === 'string' &&
      (h.type === 'check' || h.type === 'count') && Number.isFinite(+h.points));
}

let data = load();
function save() { localStorage.setItem(KEY, JSON.stringify(data)); }

/* ---------- Dates (local time) ---------- */
const pad = (n) => String(n).padStart(2, '0');
const keyOf = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const fromKey = (k) => { const [y, m, d] = k.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (k, n) => { const d = fromKey(k); d.setDate(d.getDate() + n); return keyOf(d); };
const todayKey = () => keyOf(new Date());

/* ---------- Scoring ---------- */
function earned(h, v) {
  if (h.type === 'count') {
    const n = Number(v) || 0;
    return Math.round(h.points * Math.min(n, h.goal) / h.goal);
  }
  return v ? h.points : 0;
}
function isDone(h, v) { return h.type === 'count' ? (Number(v) || 0) >= h.goal : !!v; }
function isPartial(h, v) { return h.type === 'count' && (Number(v) || 0) > 0 && !isDone(h, v); }

function dayScore(k) {
  const entry = data.log[k] || {};
  let got = 0, total = 0, done = 0;
  for (const h of data.habits) {
    total += h.points;
    got += earned(h, entry[h.id]);
    if (isDone(h, entry[h.id])) done++;
  }
  return { got, total, done, pct: total ? Math.round(100 * got / total) : 0 };
}

function streaks() {
  const today = todayKey();
  // Current: count back from today; today still in progress, so start at yesterday if today isn't there yet.
  let k = dayScore(today).pct >= STREAK_MIN ? today : addDays(today, -1);
  let current = 0;
  while (dayScore(k).pct >= STREAK_MIN) { current++; k = addDays(k, -1); }
  // Best: scan from the first logged day.
  const keys = Object.keys(data.log).sort();
  let best = 0, run = 0;
  if (keys.length) {
    for (let d = keys[0]; d <= today; d = addDays(d, 1)) {
      run = dayScore(d).pct >= STREAK_MIN ? run + 1 : 0;
      best = Math.max(best, run);
    }
  }
  return { current, best: Math.max(best, current) };
}

/* ---------- Helpers ---------- */
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const $ = (sel, root = document) => root.querySelector(sel);
const view = $('#view');
const ICON = {
  flame: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2c1 4 5 6 5 11a5 5 0 0 1-10 0c0-2 1-3.5 2-4.5 0 2 1 3 2 3 0-3-1-6 1-9.5z"/></svg>',
  tick: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>',
  left: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M15 6l-6 6 6 6"/></svg>',
  right: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  plus: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>',
  chevron: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M9 6l6 6-6 6"/></svg>',
  down: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 3v12M7 10l5 5 5-5M5 21h14"/></svg>',
  up: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 15V3M7 8l5-5 5 5M5 21h14"/></svg>'
};

function toast(msg) {
  const t = document.createElement('div');
  t.className = 'toast'; t.textContent = msg; t.setAttribute('role', 'status');
  document.body.appendChild(t);
  setTimeout(() => t.remove(), 2600);
}

/* ---------- Views ---------- */
let tab = 'today';
let selDay = todayKey();

function render() {
  document.querySelectorAll('.tabs button').forEach((b) => {
    const on = b.dataset.tab === tab;
    b.classList.toggle('active', on);
    if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
  });
  ({ today: renderToday, progress: renderProgress, habits: renderHabits, backup: renderBackup })[tab]();
}

function renderToday() {
  const today = todayKey();
  const isToday = selDay === today;
  const d = fromKey(selDay);
  const dateLabel = d.toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' });
  const s = dayScore(selDay);
  const { current } = streaks();
  const entry = data.log[selDay] || {};
  const offset = (251.3 * (1 - Math.min(s.pct, 100) / 100)).toFixed(1);
  const msg = s.pct >= 100 ? 'perfect day!' : s.pct >= STREAK_MIN ? 'streak safe' : s.pct > 0 ? 'keep going' : 'let’s start';

  const rows = data.habits.map((h) => {
    const v = entry[h.id];
    const done = isDone(h, v);
    const detail = h.type === 'count' ? `Goal ${h.goal} ${esc(h.unit)}` : esc(h.target);
    const stepper = h.type === 'count' ? `
      <div class="stepper">
        <button data-act="dec" data-id="${esc(h.id)}" aria-label="Fewer ${esc(h.unit)}">−</button>
        <span class="val">${Number(v) || 0}</span>
        <button data-act="inc" data-id="${esc(h.id)}" aria-label="More ${esc(h.unit)}">+</button>
      </div>` : '';
    return `
      <div class="habit${done ? ' done' : ''}">
        <button class="check" data-act="toggle" data-id="${esc(h.id)}" aria-pressed="${done}" aria-label="${esc(h.name)} done">
          <span class="box">${ICON.tick}</span>
        </button>
        <div class="info"><span class="name">${esc(h.name)}</span><span class="detail">${detail}</span></div>
        ${stepper}
        <span class="pts">${earned(h, v)}/${h.points}</span>
      </div>`;
  }).join('');

  view.innerHTML = `
    <div class="head">
      <div>
        <div class="sub">${esc(dateLabel)}</div>
        <h1>${isToday ? 'Today' : (selDay === addDays(today, -1) ? 'Yesterday' : 'Past day')}</h1>
      </div>
      <div class="daynav">
        <button class="icon-btn" data-act="prev" aria-label="Previous day">${ICON.left}</button>
        <button class="icon-btn" data-act="next" aria-label="Next day" ${isToday ? 'disabled' : ''}>${ICON.right}</button>
      </div>
    </div>
    <div class="score">
      <svg class="ring" viewBox="0 0 96 96" role="img" aria-label="Score ${s.pct} percent">
        <circle class="track" cx="48" cy="48" r="40"/>
        <circle class="bar" cx="48" cy="48" r="40" stroke-dasharray="251.3" stroke-dashoffset="${offset}" transform="rotate(-90 48 48)"/>
        <text x="48" y="56" text-anchor="middle">${s.pct}</text>
      </svg>
      <div>
        <div class="label">Daily score</div>
        <span class="big">${s.got} / ${s.total} pts</span>
        <span class="note">${s.done} of ${data.habits.length} done · ${msg}</span>
      </div>
    </div>
    <div class="section-head">
      <h2>Checklist</h2>
      <span class="streak">${ICON.flame}${current}-day streak</span>
    </div>
    <div class="list">${rows || '<p>No habits yet. Add some in the Habits tab.</p>'}</div>
  `;
}

function renderProgress() {
  const today = todayKey();
  const days = Array.from({ length: 7 }, (_, i) => addDays(today, i - 6));
  const scores = days.map(dayScore);
  const avg = Math.round(scores.reduce((a, s) => a + s.pct, 0) / 7);
  const { current, best } = streaks();

  const bars = days.map((k, i) => {
    const d = fromKey(k);
    const label = d.toLocaleDateString(undefined, { weekday: 'narrow' });
    const h = Math.max(2, Math.round(scores[i].pct * 1.1));
    return `<div class="col${k === today ? ' today' : ''}"><span class="v">${scores[i].pct}</span><div class="b" style="height:${h}px"></div><span class="d">${esc(label)}</span></div>`;
  }).join('');

  const grid = data.habits.map((h) => {
    let n = 0;
    const cells = days.map((k) => {
      const v = (data.log[k] || {})[h.id];
      if (isDone(h, v)) { n++; return '<span class="on"></span>'; }
      return isPartial(h, v) ? '<span class="part"></span>' : '<span></span>';
    }).join('');
    return `<div class="grid-row"><span class="n">${esc(h.name)}</span><div class="cells" aria-label="${n} of 7 days">${cells}</div><span class="t">${n}/7</span></div>`;
  }).join('');

  const first = fromKey(days[0]).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });
  const last = fromKey(today).toLocaleDateString(undefined, { day: 'numeric', month: 'short' });

  view.innerHTML = `
    <div class="head"><div><div class="sub">${esc(first)} – ${esc(last)}</div><h1>Progress</h1></div></div>
    <div class="stats">
      <div class="stat"><span>7-day avg</span><b>${avg}%</b></div>
      <div class="stat"><span>Streak</span><b class="warm">${current} d</b></div>
      <div class="stat"><span>Best</span><b>${best} d</b></div>
    </div>
    <div class="card"><h2>Daily score, last 7 days</h2><div class="bars">${bars}</div></div>
    <div class="card"><h2>Habit consistency</h2>${grid || '<p>No habits yet.</p>'}</div>
    <p class="hint">A day counts toward your streak when it scores ${STREAK_MIN}% or more.</p>
  `;
}

function renderHabits() {
  const total = data.habits.reduce((a, h) => a + h.points, 0);
  const rows = data.habits.map((h) => `
    <button class="edit-row" data-act="edit" data-id="${esc(h.id)}" aria-label="Edit ${esc(h.name)}">
      <div class="info">
        <div class="name" style="font-weight:600">${esc(h.name)}</div>
        <div class="chips">
          <span class="chip blue">${h.type === 'count' ? 'Counter' : 'Checkbox'}</span>
          <span class="chip">${h.type === 'count' ? `Goal ${h.goal} ${esc(h.unit)}` : (esc(h.target) || 'No target')}</span>
          <span class="chip">${h.points} pts</span>
        </div>
      </div>
      ${ICON.chevron}
    </button>`).join('');
  view.innerHTML = `
    <div class="head"><div><div class="sub">Points add up to ${total}</div><h1>Habits</h1></div></div>
    <div class="list">${rows}</div>
    <button class="add" data-act="add">${ICON.plus}Add habit</button>
    <p class="hint">Tap a habit to change its name, goal or points. Your score is shown as a percentage, so the points don’t have to add up to 100.</p>
  `;
}

function renderBackup() {
  const last = data.lastBackup ? new Date(data.lastBackup) : null;
  const daysAgo = last ? Math.floor((Date.now() - last.getTime()) / 86400000) : null;
  const lastText = last ? `Last backup: ${last.toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' })}${daysAgo ? ` (${daysAgo} day${daysAgo === 1 ? '' : 's'} ago)` : ' (today)'}` : 'No backup made yet.';
  const logged = Object.keys(data.log).length;
  view.innerHTML = `
    <div class="head"><div><div class="sub">${logged} day${logged === 1 ? '' : 's'} recorded</div><h1>Backup</h1></div></div>
    ${!last || daysAgo >= 7 ? `<div class="warn">${esc(lastText)} Save a backup regularly. Clearing Chrome’s data erases your history.</div>` : `<p>${esc(lastText)}</p>`}
    <div class="card">
      <h2>Save a backup</h2>
      <p>Creates a small file with your habits and full history. Save it to Google Drive or Downloads.</p>
      <div class="btn-row"><button class="primary" data-act="export">${ICON.down}Save backup file</button></div>
    </div>
    <div class="card">
      <h2>Restore from backup</h2>
      <p>Replaces everything in the app with the contents of a backup file.</p>
      <div class="btn-row"><button class="secondary" data-act="import">${ICON.up}Restore from file</button></div>
      <input type="file" id="import-file" accept="application/json,.json" hidden>
    </div>
    <div class="card">
      <h2>Start over</h2>
      <p>Erase all history and go back to the starting five habits.</p>
      <div class="btn-row"><button class="danger" data-act="reset">Erase everything</button></div>
    </div>
  `;
}

/* ---------- Actions ---------- */
function setEntry(id, value) {
  const entry = data.log[selDay] || (data.log[selDay] = {});
  if (value === false || value === 0 || value == null) delete entry[id]; else entry[id] = value;
  if (!Object.keys(entry).length) delete data.log[selDay];
  save(); render();
}

view.addEventListener('click', (e) => {
  const btn = e.target.closest('[data-act]');
  if (!btn) return;
  const id = btn.dataset.id;
  const h = data.habits.find((x) => x.id === id);
  const v = (data.log[selDay] || {})[id];
  switch (btn.dataset.act) {
    case 'toggle':
      if (h.type === 'count') setEntry(id, isDone(h, v) ? 0 : h.goal);
      else setEntry(id, !v);
      if (navigator.vibrate) navigator.vibrate(15);
      break;
    case 'inc': setEntry(id, Math.min((Number(v) || 0) + h.step, 99999)); break;
    case 'dec': setEntry(id, Math.max((Number(v) || 0) - h.step, 0)); break;
    case 'prev': selDay = addDays(selDay, -1); render(); break;
    case 'next': if (selDay < todayKey()) { selDay = addDays(selDay, 1); render(); } break;
    case 'edit': openEditor(h); break;
    case 'add': openEditor(null); break;
    case 'export': exportBackup(); break;
    case 'import': $('#import-file').click(); break;
    case 'reset':
      if (confirm('Erase all habits and history? This cannot be undone.') &&
          confirm('Really erase everything? Consider saving a backup first.')) {
        data = freshData(); save(); toast('Everything erased'); render();
      }
      break;
  }
});

view.addEventListener('change', (e) => {
  if (e.target.id === 'import-file' && e.target.files[0]) importBackup(e.target.files[0]);
});

document.querySelector('.tabs').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tab]');
  if (!b) return;
  tab = b.dataset.tab;
  if (tab === 'today' && selDay > todayKey()) selDay = todayKey();
  render();
  window.scrollTo(0, 0);
});

/* ---------- Habit editor ---------- */
const dlg = $('#editor');
const form = $('#editor-form');
let editing = null;

function openEditor(h) {
  editing = h;
  $('#editor-title').textContent = h ? 'Edit habit' : 'New habit';
  $('#editor-delete').hidden = !h;
  const f = form.elements;
  f.name.value = h?.name ?? '';
  f.type.value = h?.type ?? 'check';
  f.target.value = h?.target ?? '';
  f.goal.value = h?.goal ?? 20;
  f.unit.value = h?.unit ?? 'reps';
  f.step.value = h?.step ?? 5;
  f.points.value = h?.points ?? 10;
  form.dataset.type = f.type.value;
  dlg.showModal();
}

form.elements.type.addEventListener('change', () => { form.dataset.type = form.elements.type.value; });
$('#editor-cancel').addEventListener('click', () => dlg.close());
$('#editor-delete').addEventListener('click', () => {
  if (editing && confirm(`Delete "${editing.name}"? Its past entries will stop counting.`)) {
    data.habits = data.habits.filter((x) => x !== editing);
    save(); dlg.close(); render();
  }
});

form.addEventListener('submit', (e) => {
  e.preventDefault();
  const f = form.elements;
  const clampInt = (x, lo, hi, dflt) => { const n = Math.round(Number(x)); return Number.isFinite(n) ? Math.min(hi, Math.max(lo, n)) : dflt; };
  const h = editing || { id: 'h' + Date.now().toString(36) };
  h.name = f.name.value.trim() || 'Untitled';
  h.type = f.type.value === 'count' ? 'count' : 'check';
  h.points = clampInt(f.points.value, 0, 100, 10);
  if (h.type === 'count') {
    h.goal = clampInt(f.goal.value, 1, 10000, 20);
    h.unit = f.unit.value.trim() || 'reps';
    h.step = clampInt(f.step.value, 1, 1000, 1);
    delete h.target;
  } else {
    h.target = f.target.value.trim();
    delete h.goal; delete h.unit; delete h.step;
  }
  if (!editing) data.habits.push(h);
  save(); dlg.close(); render();
});

/* ---------- Backup ---------- */
async function exportBackup() {
  const stamp = todayKey();
  const json = JSON.stringify({ ...data, exportedAt: new Date().toISOString() }, null, 2);
  const name = `habits-backup-${stamp}.json`;
  const file = new File([json], name, { type: 'application/json' });
  let ok = false;
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Habit Tracker backup' });
      ok = true;
    }
  } catch (err) {
    if (err && err.name === 'AbortError') return; // user closed the share sheet
  }
  if (!ok) {
    const url = URL.createObjectURL(file);
    const a = document.createElement('a');
    a.href = url; a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }
  data.lastBackup = new Date().toISOString();
  save(); toast('Backup saved'); render();
}

function importBackup(file) {
  const reader = new FileReader();
  reader.onload = () => {
    try {
      const d = JSON.parse(reader.result);
      if (!isValid(d)) throw new Error('bad');
      const days = Object.keys(d.log).length;
      if (!confirm(`Restore ${d.habits.length} habits and ${days} days of history? This replaces what is in the app now.`)) return;
      delete d.exportedAt;
      d.version = 1;
      d.lastBackup = d.lastBackup || new Date().toISOString();
      data = d; save(); selDay = todayKey(); toast('Backup restored'); render();
    } catch (err) {
      alert('That file is not a valid Habit Tracker backup.');
    }
  };
  reader.readAsText(file);
}

/* ---------- Start ---------- */
// When the app is reopened on a new day, jump to that day.
let openedOn = todayKey();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState !== 'visible' || todayKey() === openedOn) return;
  openedOn = todayKey(); selDay = openedOn; render();
});

if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

render();
