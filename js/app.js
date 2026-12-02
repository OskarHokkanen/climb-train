import { loadState, getState, commit, flush, replaceState, getBackend } from './store.js';
import { CATEGORIES, TYPES, GRIPS, seedState } from './seed.js';
import { IntervalTimer, buildPhases, unlockAudio, setAudioSettings, keepAwake, PHASE_LABEL } from './timer.js';
import { lineChart, barChart } from './chart.js';
import {
  esc, uid, $, $$, num, fmtNum, fmtKg, fmtSecs, fmtClock, fmtDuration, fmtDate, fmtDateShort,
  todayISO, videoEmbed, resizeImage, saveFile, weekStart, clone, daysBetween,
} from './util.js';

const S = () => getState();
const viewEl = $('#view');

const ui = {
  exCat: 'all',
  exQuery: '',
  metric: {},      // exerciseId -> metric id
  filter: {},      // exerciseId -> { edge, grip, arms }
};
let draftWorkout = null;
let draftImage; // undefined = unchanged, null = removed, string = new image
let draftImageFor = null;
let activeTimer = null;
let pickCb = null;
let lastRouteKey = '';

// ======================================================================
// Lookups & helpers
// ======================================================================

const exById = (id) => S().exercises.find((e) => e.id === id);
const woById = (id) => S().workouts.find((w) => w.id === id);
const catById = (id) => CATEGORIES.find((c) => c.id === id) || { id, name: id, color: '#888' };
const sortedSessions = () => [...S().sessions].sort((a, b) => new Date(b.date) - new Date(a.date));

const fmtLoad = (w, bw) => (bw ? fmtKg(w) : `${fmtNum(num(w))} kg`);

function entriesFor(exId) {
  const out = [];
  for (const s of sortedSessions()) {
    for (const e of s.entries) if (e.exerciseId === exId && e.sets.length) out.push({ session: s, entry: e });
  }
  return out;
}

function setsSummary(entry) {
  const sets = entry.sets;
  if (!sets.length) return 'No sets';
  if (entry.type === 'hang') {
    const ws = [...new Set(sets.map((s) => fmtLoad(s.weight, entry.bw)))].join(' / ');
    const rw = [...new Set(sets.map((s) => `${num(s.reps) > 1 ? s.reps + '×' : ''}${fmtNum(num(s.work))}s`))].join(', ');
    return `${sets.length} × ${rw} @ ${ws} · ${entry.edge}mm ${entry.grip}${+entry.arms === 1 ? ' · one arm' : ''}`;
  }
  if (entry.type === 'time') {
    const rw = [...new Set(sets.map((s) => `${num(s.reps) > 1 ? s.reps + '×' : ''}${fmtSecs(num(s.work))}`))].join(', ');
    return `${sets.length} × ${rw}`;
  }
  const anyW = sets.some((s) => num(s.weight));
  return sets
    .map((s) => (anyW ? `${entry.bw ? fmtKg(s.weight) : fmtNum(num(s.weight)) + ' kg'} × ${s.reps}` : `${s.reps}`))
    .join(', ') + (anyW ? '' : ' reps');
}

function bwAt(date) {
  const list = S().bodyweight;
  if (!list.length) return null;
  const t = new Date(date).getTime() + 86400000;
  let best = null;
  for (const b of list) {
    const bt = new Date(b.date).getTime();
    if (bt <= t && (!best || bt > new Date(best.date).getTime())) best = b;
  }
  if (!best) best = [...list].sort((a, b) => new Date(a.date) - new Date(b.date))[0];
  return num(best.kg, null);
}

const maxW = (e) => Math.max(...e.sets.map((s) => num(s.weight)));
const sumBy = (e, f) => e.sets.reduce((a, s) => a + f(s), 0);

function metricsFor(ex) {
  if (ex.type === 'hang') {
    return [
      { id: 'load', name: ex.bodyweightBased ? 'Added load' : 'Load', unit: 'kg', f: (e) => maxW(e) },
      {
        id: 'pct', name: '% bodyweight', unit: '%',
        f: (e, s) => {
          const bw = bwAt(s.date);
          if (!bw) return null;
          return ((ex.bodyweightBased ? bw : 0) + maxW(e)) / bw * 100;
        },
        needsBw: true,
      },
      { id: 'tut', name: 'Total hang time', unit: 's', f: (e) => sumBy(e, (s) => num(s.reps, 1) * num(s.work)) },
    ];
  }
  if (ex.type === 'time') {
    return [
      { id: 'longest', name: 'Longest', unit: 's', f: (e) => Math.max(...e.sets.map((s) => num(s.work))) },
      { id: 'total', name: 'Total time', unit: 's', f: (e) => sumBy(e, (s) => num(s.reps, 1) * num(s.work)) },
    ];
  }
  return [
    { id: 'top', name: ex.bodyweightBased ? 'Top added weight' : 'Top weight', unit: 'kg', f: (e) => maxW(e) },
    {
      id: 'e1rm', name: ex.bodyweightBased ? 'Est. 1RM (incl. BW)' : 'Est. 1RM', unit: 'kg',
      f: (e, s) => {
        const bw = ex.bodyweightBased ? bwAt(s.date) : 0;
        if (bw === null) return null;
        return Math.max(...e.sets.map((x) => (bw + num(x.weight)) * (1 + num(x.reps) / 30)));
      },
      needsBw: ex.bodyweightBased,
    },
    { id: 'best', name: 'Best set', unit: 'reps', f: (e) => Math.max(...e.sets.map((s) => num(s.reps))) },
    { id: 'reps', name: 'Total reps', unit: 'reps', f: (e) => sumBy(e, (s) => num(s.reps)) },
  ];
}

function toast(msg, { action, label, ms = 3500 } = {}) {
  const t = $('#toast');
  t.innerHTML = `<span>${esc(msg)}</span>${action ? `<button class="btn small">${esc(label)}</button>` : ''}`;
  t.hidden = false;
  if (action) t.querySelector('button').onclick = () => { t.hidden = true; action(); };
  clearTimeout(t._h);
  if (ms) t._h = setTimeout(() => (t.hidden = true), ms);
}

// ---- Category icons used as placeholder images ----
const ICONS = {
  fingers: '<rect x="6" y="8" width="36" height="8" rx="2"/><path d="M15 16v13M21 16v17M27 16v17M33 16v13"/>',
  pull: '<path d="M6 8h36"/><circle cx="24" cy="22" r="4"/><path d="M14 8l6 10M34 8l-6 10M24 26v11M24 37l-5 7M24 37l5 7"/>',
  power: '<path d="M27 4L12 27h11l-3 17 16-24H25z"/>',
  antagonist: '<path d="M8 18v12M14 13v22M34 13v22M40 18v12M14 24h20"/>',
  core: '<circle cx="9" cy="27" r="4"/><path d="M13 28c8 3 15 2 27-5M17 30l-4 8M40 23l2-5"/>',
  flexibility: '<circle cx="35" cy="10" r="4"/><path d="M33 15l-8 12-15 3M25 27l10 12M25 27l-3 14"/>',
  warmup: '<path d="M24 44c-8 0-12-6-12-12 0-8 8-12 8-20 4 3 6 6 6 10 2-2 3-4 3-6 4 4 7 9 7 16 0 6-4 12-12 12z"/>',
};

function exImage(ex, cls = 'thumb') {
  if (ex?.image) return `<img class="${cls}" src="${ex.image}" alt="">`;
  const c = catById(ex?.category);
  return `<div class="${cls} ph" style="--c:${c.color}">
    <svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round">${ICONS[c.id] || ICONS.fingers}</svg>
  </div>`;
}

const chipRow = (items, active, action) =>
  `<div class="chips">${items
    .map((i) => `<button class="chip ${i.id === active ? 'on' : ''}" data-a="${action}" data-v="${esc(i.id)}">${esc(i.name)}</button>`)
    .join('')}</div>`;

const field = (label, inner, attrs = '') => `<label class="field" ${attrs}><span>${esc(label)}</span>${inner}</label>`;
const numInput = (name, value, attrs = '') =>
  `<input name="${name}" type="text" inputmode="decimal" autocomplete="off" value="${esc(value ?? '')}" ${attrs}>`;

// Weight input with a ± button (iOS decimal keyboard has no minus sign)
const weightInput = (value, attrs = '', allowNeg = true) =>
  `<span class="wfield">${allowNeg ? `<button type="button" class="pm" data-a="flipSign" tabindex="-1">±</button>` : ''}<input type="text" inputmode="decimal" autocomplete="off" value="${esc(value ?? '')}" ${attrs}></span>`;

const gripSelect = (value, attrs = '') =>
  `<select ${attrs}>${GRIPS.map((g) => `<option ${g === value ? 'selected' : ''}>${esc(g)}</option>`).join('')}${
    value && !GRIPS.includes(value) ? `<option selected>${esc(value)}</option>` : ''
  }</select>`;

const armsSelect = (value, attrs = '') =>
  `<select ${attrs}><option value="2" ${+value !== 1 ? 'selected' : ''}>Two arms</option><option value="1" ${+value === 1 ? 'selected' : ''}>One arm</option></select>`;

// ======================================================================
// Router
// ======================================================================

function route() {
  const h = location.hash.replace(/^#\/?/, '');
  return h.split('?')[0].split('/').filter(Boolean);
}

function go(path) {
  location.hash = '#/' + path;
}

function render() {
  const parts = route();
  const [a, b, c] = parts;
  const key = parts.join('/');
  const changed = key !== lastRouteKey;
  lastRouteKey = key;
  let out;
  switch (a) {
    case 'exercises': out = viewExercises(); break;
    case 'exercise': out = c === 'edit' ? viewExerciseEdit(b) : viewExercise(b); break;
    case 'workouts': out = viewWorkouts(); break;
    case 'workout': out = c === 'edit' ? viewWorkoutEdit(b) : viewWorkout(b); break;
    case 'session': out = viewSession(); break;
    case 'progress': out = b ? viewProgress(b) : viewProgressHome(); break;
    case 'log': out = viewLog(b); break;
    case 'bodyweight': out = viewBodyweight(); break;
    case 'settings': out = viewSettings(); break;
    case 'timer': out = viewQuickTimer(); break;
    default: out = viewHome();
  }
  if (!out) out = { html: `<div class="page"><p class="muted">Not found.</p><a href="#/" class="btn">Home</a></div>`, tab: 'home' };
  viewEl.innerHTML = out.html;
  $$('.tabbar a').forEach((t) => t.classList.toggle('on', t.dataset.tab === out.tab));
  renderPill(a);
  if (changed) window.scrollTo(0, 0);
  out.mount?.();
  keepAwake(a === 'session' || a === 'timer' || !!activeTimer);
}

function renderPill(routeName) {
  const pill = $('#pill');
  const act = S().active;
  if (act && routeName !== 'session') {
    pill.hidden = false;
    pill.innerHTML = `<a href="#/session"><span class="rec"></span> ${esc(act.name)} · <span data-elapsed></span> <b>Resume ›</b></a>`;
  } else pill.hidden = true;
  tickElapsed();
}

function tickElapsed() {
  const act = S()?.active;
  if (!act) return;
  const sec = (Date.now() - new Date(act.startedAt)) / 1000;
  $$('[data-elapsed]').forEach((el) => (el.textContent = fmtClock(sec)));
}
setInterval(tickElapsed, 1000);

// ======================================================================
// Event delegation
// ======================================================================

const A = {}; // actions

document.addEventListener('click', (e) => {
  const el = e.target.closest('[data-a]');
  if (!el) return;
  const fn = A[el.dataset.a];
  if (fn) {
    e.preventDefault();
    fn(el, e);
  }
});

// Inputs bound to the active session or the workout draft
document.addEventListener('input', (e) => {
  const el = e.target;
  if (el.dataset.bind === 'session') return bindSession(el);
  if (el.dataset.bind === 'wdraft') return bindDraft(el);
});
document.addEventListener('change', (e) => {
  const el = e.target;
  if (el.dataset.bind === 'session') return bindSession(el);
  if (el.dataset.bind === 'wdraft') return bindDraft(el);
});
// Select the content of number fields on focus for quick overwrite
document.addEventListener('focusin', (e) => {
  const el = e.target;
  if (el.matches('input[inputmode="decimal"]')) setTimeout(() => { try { el.select(); } catch {} }, 0);
});

A.flipSign = (btn) => {
  const input = btn.parentElement.querySelector('input');
  const v = num(input.value, 0);
  input.value = v ? String(-v) : '-';
  input.dispatchEvent(new Event('input', { bubbles: true }));
  input.focus();
};

// ---- Modal ----
function openModal(html, mount) {
  const m = $('#modal');
  m.innerHTML = `<div class="backdrop" data-a="closeModal"></div><div class="sheet">${html}</div>`;
  m.hidden = false;
  document.body.classList.add('noscroll');
  mount?.(m.querySelector('.sheet'));
}
function closeModal() {
  const m = $('#modal');
  m.hidden = true;
  m.innerHTML = '';
  document.body.classList.remove('noscroll');
}
A.closeModal = closeModal;

// ======================================================================
// Home
// ======================================================================

function viewHome() {
  const s = S();
  const act = s.active;
  const ws = weekStart(new Date());
  const thisWeek = s.sessions.filter((x) => new Date(x.date) >= ws);
  const weekTime = thisWeek.reduce((a, x) => a + (x.durationSec || 0), 0);
  const recent = sortedSessions().slice(0, 3);
  const isIOS = /iphone|ipad|ipod/i.test(navigator.userAgent);
  const standalone = navigator.standalone || matchMedia('(display-mode: standalone)').matches;
  const lastBackup = s.settings.lastBackup;
  const needBackup = s.sessions.length >= 3 && (!lastBackup || daysBetween(lastBackup, new Date()) > 14);
  const latestBw = [...s.bodyweight].sort((a, b) => new Date(b.date) - new Date(a.date))[0];

  return {
    tab: 'home',
    html: `<div class="page">
      <header class="hero">
        <div class="muted">${esc(new Date().toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' }))}</div>
        <h1>Training</h1>
        <div class="stats">
          <div><b>${thisWeek.length}</b><span>sessions this week</span></div>
          <div><b>${fmtDuration(weekTime)}</b><span>trained this week</span></div>
          <div><b>${latestBw ? fmtNum(num(latestBw.kg)) + ' kg' : '–'}</b><span><a href="#/bodyweight">bodyweight ›</a></span></div>
        </div>
      </header>

      ${isIOS && !standalone && !s.settings.hideInstall ? `
        <div class="card note">
          <div><b>Install on your iPhone:</b> tap the Share button in Safari, then <b>Add to Home Screen</b>. It then opens full screen and works offline.</div>
          <button class="btn small ghost" data-a="hideInstall">Hide</button>
        </div>` : ''}

      ${needBackup ? `
        <div class="card note warn">
          <div>Your training log only lives on this phone. ${lastBackup ? `Last backup ${daysBetween(lastBackup, new Date())} days ago.` : 'You have not made a backup yet.'}</div>
          <button class="btn small" data-a="exportJson">Back up now</button>
        </div>` : ''}

      ${act ? `
        <a class="card resume" href="#/session">
          <div><span class="rec"></span> Session in progress</div>
          <h2>${esc(act.name)}</h2>
          <div class="muted"><span data-elapsed></span> · ${act.entries.reduce((a, e) => a + e.sets.filter((x) => x.done).length, 0)} sets done</div>
          <span class="btn primary">Resume ›</span>
        </a>` : ''}

      <h2 class="section">Start training</h2>
      <div class="list">
        ${s.workouts.map((w) => `
          <a class="row" href="#/workout/${w.id}">
            <div class="grow"><div class="title">${esc(w.name)}</div>
            <div class="muted small">${w.items.length ? `${w.items.length} exercises` : ''}${w.videoUrl ? `${w.items.length ? ' · ' : ''}▶ follow-along video` : ''}${!w.items.length && !w.videoUrl ? 'Empty' : ''}</div></div>
            <span class="chev">›</span>
          </a>`).join('')}
      </div>
      <div class="btn-row">
        <button class="btn" data-a="startEmpty">+ Empty session</button>
        <a class="btn" href="#/timer">⏱ Interval timer</a>
      </div>

      ${recent.length ? `
        <h2 class="section">Recent</h2>
        <div class="list">${recent.map(sessionRow).join('')}</div>
        <a class="small-link" href="#/progress">All history & progress ›</a>` : ''}
    </div>`,
  };
}

function sessionRow(x) {
  const sets = x.entries.reduce((a, e) => a + e.sets.length, 0);
  return `<a class="row" href="#/log/${x.id}">
    <div class="date-badge"><b>${new Date(x.date).getDate()}</b><span>${new Date(x.date).toLocaleDateString(undefined, { month: 'short' })}</span></div>
    <div class="grow"><div class="title">${esc(x.name)}</div>
    <div class="muted small">${fmtDuration(x.durationSec)}${sets ? ` · ${x.entries.length} exercises · ${sets} sets` : ''}${x.rpe ? ` · RPE ${x.rpe}` : ''}</div></div>
    <span class="chev">›</span></a>`;
}

A.hideInstall = () => {
  S().settings.hideInstall = true;
  commit();
  render();
};

// ======================================================================
// Exercise library
// ======================================================================

function viewExercises() {
  const q = ui.exQuery.trim().toLowerCase();
  const list = S().exercises.filter(
    (e) => (ui.exCat === 'all' || e.category === ui.exCat) && (!q || e.name.toLowerCase().includes(q))
  );
  const groups = CATEGORIES.map((c) => ({ c, items: list.filter((e) => e.category === c.id) })).filter((g) => g.items.length);
  return {
    tab: 'exercises',
    html: `<div class="page">
      <div class="page-head"><h1>Exercises</h1><a class="btn primary small" href="#/exercise/new/edit">+ New</a></div>
      <input type="search" class="search" placeholder="Search exercises" value="${esc(ui.exQuery)}" id="exq">
      ${chipRow([{ id: 'all', name: 'All' }, ...CATEGORIES], ui.exCat, 'exCat')}
      ${groups.map((g) => `
        <h2 class="section"><span class="dot-c" style="--c:${g.c.color}"></span>${esc(g.c.name)}</h2>
        <div class="list">${g.items.map((e) => `
          <a class="row" href="#/exercise/${e.id}">
            ${exImage(e)}
            <div class="grow"><div class="title">${esc(e.name)}</div><div class="muted small">${esc(defaultsSummary(e))}</div></div>
            <span class="chev">›</span>
          </a>`).join('')}</div>`).join('') || '<p class="muted pad">No exercises match.</p>'}
    </div>`,
    mount() {
      const inp = $('#exq');
      inp.addEventListener('input', () => {
        ui.exQuery = inp.value;
        const pos = inp.selectionStart;
        render();
        const n = $('#exq');
        n.focus();
        try { n.setSelectionRange(pos, pos); } catch {}
      });
    },
  };
}

A.exCat = (el) => {
  ui.exCat = el.dataset.v;
  render();
};

function defaultsSummary(e, d = e.defaults) {
  if (e.type === 'hang') {
    return `${d.sets} × ${d.reps > 1 ? `${d.reps} × ${d.work}s on / ${d.restRep}s off` : `${d.work}s`} · ${d.edge}mm ${d.grip}${+d.arms === 1 ? ' · one arm' : ''}`;
  }
  if (e.type === 'time') return `${d.sets} × ${d.reps > 1 ? d.reps + ' × ' : ''}${fmtSecs(d.work)}`;
  return `${d.sets} × ${d.reps}${num(d.weight) ? ` @ ${fmtLoad(d.weight, e.bodyweightBased)}` : ''}`;
}

function viewExercise(id) {
  const e = exById(id);
  if (!e) return null;
  const c = catById(e.category);
  const hist = entriesFor(id);
  return {
    tab: 'exercises',
    html: `<div class="page">
      <div class="page-head"><a class="back" href="#/exercises">‹ Exercises</a><a class="btn small" href="#/exercise/${id}/edit">Edit</a></div>
      ${exImage(e, 'hero-img')}
      <h1>${esc(e.name)}</h1>
      <div class="badges"><span class="badge" style="--c:${c.color}">${esc(c.name)}</span><span class="badge">${esc(TYPES[e.type])}</span></div>
      ${e.description ? `<p>${esc(e.description).replace(/\n/g, '<br>')}</p>` : ''}
      ${e.cues ? `<div class="card cues"><b>Cues</b><p>${esc(e.cues).replace(/\n/g, '<br>')}</p></div>` : ''}
      ${e.videoUrl ? `<h2 class="section">Video</h2>${videoEmbed(e.videoUrl)}` : ''}
      <h2 class="section">Default protocol</h2>
      <p class="muted">${esc(defaultsSummary(e))}${e.defaults.restSet ? ` · ${fmtSecs(e.defaults.restSet)} between sets` : ''}</p>
      <button class="btn primary full" data-a="doExercise" data-id="${id}">▶ Do this exercise now</button>
      ${hist.length ? `
        <h2 class="section">Progress</h2>
        <div class="card"><div id="mini-chart"></div>
        <a class="small-link" href="#/progress/${id}">Full progress & history (${hist.length}) ›</a></div>
        <div class="muted small">Last: ${esc(setsSummary(hist[0].entry))} (${fmtDateShort(hist[0].session.date)})</div>` : ''}
    </div>`,
    mount() {
      if (hist.length) {
        const m = metricsFor(e)[0];
        const pts = hist.map((h) => ({ date: h.session.date, y: m.f(h.entry, h.session) })).filter((p) => p.y !== null && Number.isFinite(p.y));
        lineChart($('#mini-chart'), pts, { unit: m.unit, height: 150 });
      }
    },
  };
}

A.doExercise = (el) => {
  const ex = exById(el.dataset.id);
  if (!S().active) startSession({ name: ex.name, entries: [] });
  addEntryToActive(ex);
  go('session');
};

// ---- Exercise editor ----
function viewExerciseEdit(id) {
  const isNew = id === 'new';
  const e = isNew
    ? {
        id: 'new', name: '', category: ui.exCat !== 'all' ? ui.exCat : 'fingers', type: 'strength', bodyweightBased: false,
        description: '', cues: '', image: null, videoUrl: '',
        defaults: { sets: 3, reps: 8, work: 10, restRep: 0, restSet: 120, weight: 0, edge: 20, grip: 'Half crimp', arms: 2 },
      }
    : exById(id);
  if (!e) return null;
  if (draftImageFor !== id) {
    draftImage = undefined;
    draftImageFor = id;
  }
  const img = draftImage === undefined ? e.image : draftImage;
  const d = e.defaults;
  return {
    tab: 'exercises',
    html: `<div class="page">
      <div class="page-head"><a class="back" href="${isNew ? '#/exercises' : `#/exercise/${id}`}">‹ Cancel</a><h1 class="h-small">${isNew ? 'New exercise' : 'Edit exercise'}</h1></div>
      <form id="exform" class="form" data-type="${e.type}" onsubmit="return false">
        <div class="img-edit">
          <div id="img-prev">${img ? `<img class="hero-img" src="${img}" alt="">` : exImage({ ...e, image: null }, 'hero-img')}</div>
          <div class="btn-row">
            <label class="btn small">📷 ${img ? 'Replace image' : 'Add image / GIF'}<input type="file" accept="image/*" id="img-file" hidden></label>
            ${img ? '<button type="button" class="btn small ghost" data-a="removeImage">Remove image</button>' : ''}
          </div>
        </div>
        ${field('Name', `<input name="name" value="${esc(e.name)}" placeholder="e.g. Max hangs" required>`)}
        <div class="grid2">
          ${field('Category', `<select name="category">${CATEGORIES.map((c) => `<option value="${c.id}" ${c.id === e.category ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}</select>`)}
          ${field('Tracking', `<select name="type" id="type-sel">${Object.entries(TYPES).map(([k, v]) => `<option value="${k}" ${k === e.type ? 'selected' : ''}>${esc(v)}</option>`).join('')}</select>`)}
        </div>
        <label class="check" data-types="hang strength"><input type="checkbox" name="bodyweightBased" ${e.bodyweightBased ? 'checked' : ''}>
          <span>Weight is added to bodyweight <small class="muted">(hangboard, pull-ups: + added / − assisted)</small></span></label>
        ${field('Description / how to', `<textarea name="description" rows="4">${esc(e.description)}</textarea>`)}
        ${field('Cues', `<textarea name="cues" rows="2">${esc(e.cues)}</textarea>`)}
        ${field('Video link (YouTube)', `<input name="videoUrl" type="url" value="${esc(e.videoUrl)}" placeholder="https://youtu.be/…  (add ?t=90 to start at 1:30)">`)}

        <h2 class="section">Defaults</h2>
        <div class="grid3">
          ${field('Sets', numInput('sets', d.sets))}
          ${field('Reps', numInput('reps', d.reps), 'data-types="hang strength time"')}
          ${field('Seconds', numInput('work', d.work), 'data-types="hang time"')}
          ${field('Rest between reps (s)', numInput('restRep', d.restRep), 'data-types="hang time"')}
          ${field('Rest between sets (s)', numInput('restSet', d.restSet))}
          ${field('Weight (kg)', weightInput(d.weight, 'name="weight"'), 'data-types="hang strength"')}
          ${field('Edge (mm)', numInput('edge', d.edge), 'data-types="hang"')}
          ${field('Grip', gripSelect(d.grip, 'name="grip"'), 'data-types="hang"')}
          ${field('Arms', armsSelect(d.arms, 'name="arms"'), 'data-types="hang"')}
        </div>
        <button type="button" class="btn primary full" data-a="saveExercise" data-id="${id}">Save</button>
        ${isNew ? '' : '<button type="button" class="btn danger full" data-a="deleteExercise" data-id="' + id + '">Delete exercise</button>'}
      </form>
    </div>`,
    mount() {
      const form = $('#exform');
      const applyType = () => {
        const t = $('#type-sel').value;
        $$('[data-types]', form).forEach((f) => (f.hidden = !f.dataset.types.split(' ').includes(t)));
      };
      $('#type-sel').addEventListener('change', applyType);
      applyType();
      $('#img-file').addEventListener('change', async (ev) => {
        const file = ev.target.files[0];
        if (!file) return;
        try {
          draftImage = await resizeImage(file);
          $('#img-prev').innerHTML = `<img class="hero-img" src="${draftImage}" alt="">`;
          toast('Image ready — remember to Save');
        } catch {
          toast('Could not read that image');
        }
      });
    },
  };
}

A.removeImage = () => {
  draftImage = null;
  $('#img-prev').innerHTML = exImage({ category: $('#exform [name=category]').value }, 'hero-img');
};

A.saveExercise = (el) => {
  const form = $('#exform');
  const v = (n) => form.querySelector(`[name="${n}"]`)?.value ?? '';
  const name = v('name').trim();
  if (!name) return toast('Give the exercise a name');
  const id = el.dataset.id;
  const isNew = id === 'new';
  const ex = isNew ? { id: uid(), builtin: false, image: null } : exById(id);
  Object.assign(ex, {
    name,
    category: v('category'),
    type: v('type'),
    bodyweightBased: form.querySelector('[name=bodyweightBased]').checked && v('type') !== 'time',
    description: v('description').trim(),
    cues: v('cues').trim(),
    videoUrl: v('videoUrl').trim(),
    defaults: {
      sets: num(v('sets'), 3),
      reps: num(v('reps'), 1),
      work: num(v('work'), 10),
      restRep: num(v('restRep'), 0),
      restSet: num(v('restSet'), 0),
      weight: num(v('weight'), 0),
      edge: num(v('edge'), 20),
      grip: v('grip') || 'Half crimp',
      arms: num(v('arms'), 2),
    },
  });
  if (draftImage !== undefined) ex.image = draftImage;
  if (isNew) S().exercises.push(ex);
  draftImage = undefined;
  draftImageFor = null;
  commit();
  toast('Saved');
  go(`exercise/${ex.id}`);
};

A.deleteExercise = (el) => {
  const id = el.dataset.id;
  const ex = exById(id);
  const inWorkouts = S().workouts.filter((w) => w.items.some((i) => i.exerciseId === id));
  if (!confirm(`Delete "${ex.name}"?${inWorkouts.length ? ` It will also be removed from ${inWorkouts.length} workout(s).` : ''} Logged history is kept.`)) return;
  S().exercises = S().exercises.filter((e) => e.id !== id);
  inWorkouts.forEach((w) => (w.items = w.items.filter((i) => i.exerciseId !== id)));
  commit();
  go('exercises');
};

// ---- Exercise picker (modal) ----
function pickExercise(cb, title = 'Add exercise') {
  pickCb = cb;
  let cat = 'all';
  let q = '';
  openModal(
    `<div class="sheet-head"><h3>${esc(title)}</h3><button class="icon" data-a="closeModal">✕</button></div>
     <input type="search" class="search" placeholder="Search" id="pick-q">
     <div id="pick-cats"></div>
     <div class="list" id="pick-list"></div>`,
    (root) => {
      const draw = () => {
        $('#pick-cats', root).innerHTML = `<div class="chips">${[{ id: 'all', name: 'All' }, ...CATEGORIES]
          .map((c) => `<button class="chip ${c.id === cat ? 'on' : ''}" data-cat="${c.id}">${esc(c.name)}</button>`)
          .join('')}</div>`;
        const list = S().exercises.filter((e) => (cat === 'all' || e.category === cat) && e.name.toLowerCase().includes(q));
        $('#pick-list', root).innerHTML = list
          .map((e) => `<button class="row" data-a="pick" data-id="${e.id}">${exImage(e)}<div class="grow"><div class="title">${esc(e.name)}</div><div class="muted small">${esc(catById(e.category).name)}</div></div><span class="plus">+</span></button>`)
          .join('') || '<p class="muted pad">Nothing found.</p>';
      };
      root.addEventListener('click', (ev) => {
        const b = ev.target.closest('[data-cat]');
        if (b) { cat = b.dataset.cat; draw(); }
      });
      $('#pick-q', root).addEventListener('input', (ev) => { q = ev.target.value.toLowerCase(); draw(); });
      draw();
    }
  );
}
A.pick = (el) => {
  const cb = pickCb;
  closeModal();
  cb?.(exById(el.dataset.id));
};

function showHowTo(ex) {
  openModal(`<div class="sheet-head"><h3>${esc(ex.name)}</h3><button class="icon" data-a="closeModal">✕</button></div>
    ${exImage(ex, 'hero-img')}
    ${ex.description ? `<p>${esc(ex.description).replace(/\n/g, '<br>')}</p>` : ''}
    ${ex.cues ? `<div class="card cues"><b>Cues</b><p>${esc(ex.cues).replace(/\n/g, '<br>')}</p></div>` : ''}
    ${ex.videoUrl ? videoEmbed(ex.videoUrl) : ''}`);
}

// ======================================================================
// Workouts
// ======================================================================

function viewWorkouts() {
  return {
    tab: 'workouts',
    html: `<div class="page">
      <div class="page-head"><h1>Workouts</h1><button class="btn primary small" data-a="newWorkout">+ New</button></div>
      <div class="list">${S().workouts.map((w) => `
        <a class="row" href="#/workout/${w.id}">
          <div class="grow"><div class="title">${esc(w.name)}</div>
          <div class="muted small">${esc(w.items.map((i) => exById(i.exerciseId)?.name).filter(Boolean).join(' · ') || (w.videoUrl ? 'Follow-along video' : 'Empty'))}</div></div>
          ${w.videoUrl ? '<span class="badge">▶ video</span>' : ''}<span class="chev">›</span>
        </a>`).join('') || '<p class="muted pad">No workouts yet.</p>'}</div>
      <p class="muted small pad">Tip: a workout can be a list of exercises, a follow-along YouTube video, or both.</p>
    </div>`,
  };
}

A.newWorkout = () => {
  draftWorkout = null;
  go('workout/new/edit');
};

function itemSummary(item) {
  const ex = exById(item.exerciseId);
  return ex ? defaultsSummary(ex, { ...ex.defaults, ...item }) : '';
}

function viewWorkout(id) {
  const w = woById(id);
  if (!w) return null;
  return {
    tab: 'workouts',
    html: `<div class="page">
      <div class="page-head"><a class="back" href="#/workouts">‹ Workouts</a>
        <div><button class="btn small ghost" data-a="dupWorkout" data-id="${id}">Duplicate</button> <a class="btn small" href="#/workout/${id}/edit">Edit</a></div></div>
      <h1>${esc(w.name)}</h1>
      ${w.description ? `<p class="muted">${esc(w.description)}</p>` : ''}
      ${w.videoUrl ? videoEmbed(w.videoUrl) : ''}
      <button class="btn primary full big" data-a="startWorkout" data-id="${id}">▶ Start workout</button>
      ${w.items.length ? `<div class="list">${w.items.map((it, i) => {
        const ex = exById(it.exerciseId);
        if (!ex) return '';
        return `<a class="row" href="#/exercise/${ex.id}">${exImage(ex)}<div class="grow"><div class="title">${i + 1}. ${esc(ex.name)}</div><div class="muted small">${esc(itemSummary(it))}</div></div><span class="chev">›</span></a>`;
      }).join('')}</div>` : (w.videoUrl ? '' : `<p class="muted pad">This workout is empty. Tap <b>Edit</b> to add exercises or a video link.</p>`)}
    </div>`,
  };
}

A.dupWorkout = (el) => {
  const w = clone(woById(el.dataset.id));
  w.id = uid();
  w.name += ' (copy)';
  S().workouts.push(w);
  commit();
  go(`workout/${w.id}/edit`);
};

// ---- Workout editor ----
function viewWorkoutEdit(id) {
  const isNew = id === 'new';
  if (!draftWorkout || draftWorkout._for !== id) {
    const src = isNew ? { id: 'new', name: '', description: '', videoUrl: '', items: [] } : woById(id);
    if (!src) return null;
    draftWorkout = { ...clone(src), _for: id };
  }
  const w = draftWorkout;
  const b = (i, k) => `data-bind="wdraft" data-i="${i}" data-k="${k}"`;
  return {
    tab: 'workouts',
    html: `<div class="page">
      <div class="page-head"><a class="back" href="#/${isNew ? 'workouts' : 'workout/' + id}" data-a="cancelDraft">‹ Cancel</a><h1 class="h-small">${isNew ? 'New workout' : 'Edit workout'}</h1></div>
      <div class="form">
        ${field('Name', `<input value="${esc(w.name)}" ${b(-1, 'name')} placeholder="e.g. Tuesday fingers">`)}
        ${field('Description', `<textarea rows="2" ${b(-1, 'description')}>${esc(w.description)}</textarea>`)}
        ${field('Follow-along video (YouTube link, optional)', `<input type="url" value="${esc(w.videoUrl)}" ${b(-1, 'videoUrl')} placeholder="https://www.youtube.com/watch?v=…">`)}
        <h2 class="section">Exercises</h2>
        ${w.items.map((it, i) => {
          const ex = exById(it.exerciseId);
          if (!ex) return '';
          const d = { ...ex.defaults, ...it };
          const t = ex.type;
          return `<div class="card item">
            <div class="item-head">${exImage(ex)}<div class="grow title">${i + 1}. ${esc(ex.name)}</div>
              <button class="icon" data-a="moveItem" data-i="${i}" data-d="-1" ${i === 0 ? 'disabled' : ''}>↑</button>
              <button class="icon" data-a="moveItem" data-i="${i}" data-d="1" ${i === w.items.length - 1 ? 'disabled' : ''}>↓</button>
              <button class="icon" data-a="removeItem" data-i="${i}">✕</button></div>
            <div class="grid3 compact">
              ${field('Sets', numInput('', d.sets, b(i, 'sets')))}
              ${field('Reps', numInput('', d.reps, b(i, 'reps')))}
              ${t !== 'strength' ? field('Seconds', numInput('', d.work, b(i, 'work'))) : ''}
              ${t !== 'strength' ? field('Rest/rep (s)', numInput('', d.restRep, b(i, 'restRep'))) : ''}
              ${field('Rest/set (s)', numInput('', d.restSet, b(i, 'restSet')))}
              ${t !== 'time' ? field('Kg', weightInput(d.weight, b(i, 'weight'), ex.bodyweightBased)) : ''}
              ${t === 'hang' ? field('Edge mm', numInput('', d.edge, b(i, 'edge'))) : ''}
              ${t === 'hang' ? field('Grip', gripSelect(d.grip, b(i, 'grip'))) : ''}
              ${t === 'hang' ? field('Arms', armsSelect(d.arms, b(i, 'arms'))) : ''}
            </div>
          </div>`;
        }).join('')}
        <button class="btn full" data-a="addItem">+ Add exercise</button>
        <button class="btn primary full" data-a="saveWorkout">Save workout</button>
        ${isNew ? '' : `<button class="btn danger full" data-a="deleteWorkout" data-id="${id}">Delete workout</button>`}
      </div>
    </div>`,
  };
}

function bindDraft(el) {
  if (!draftWorkout) return;
  const i = +el.dataset.i;
  const k = el.dataset.k;
  const isText = ['name', 'description', 'videoUrl', 'grip'].includes(k);
  const val = isText ? el.value : num(el.value, 0);
  if (i < 0) draftWorkout[k] = val;
  else draftWorkout.items[i][k] = val;
}

A.cancelDraft = () => {
  const id = draftWorkout?._for;
  draftWorkout = null;
  go(id && id !== 'new' ? `workout/${id}` : 'workouts');
};
A.moveItem = (el) => {
  const i = +el.dataset.i;
  const j = i + +el.dataset.d;
  const items = draftWorkout.items;
  if (j < 0 || j >= items.length) return;
  [items[i], items[j]] = [items[j], items[i]];
  render();
};
A.removeItem = (el) => {
  draftWorkout.items.splice(+el.dataset.i, 1);
  render();
};
A.addItem = () => {
  pickExercise((ex) => {
    draftWorkout.items.push({ exerciseId: ex.id, ...clone(ex.defaults) });
    render();
    setTimeout(() => $$('.card.item').pop()?.scrollIntoView({ behavior: 'smooth', block: 'center' }), 50);
  });
};
A.saveWorkout = () => {
  const w = draftWorkout;
  if (!w.name.trim()) return toast('Give the workout a name');
  const { _for, ...clean } = w;
  if (_for === 'new') {
    clean.id = uid();
    S().workouts.push(clean);
  } else {
    const idx = S().workouts.findIndex((x) => x.id === _for);
    S().workouts[idx] = clean;
  }
  draftWorkout = null;
  commit();
  toast('Workout saved');
  go(`workout/${clean.id}`);
};
A.deleteWorkout = (el) => {
  if (!confirm('Delete this workout? Logged sessions are kept.')) return;
  S().workouts = S().workouts.filter((w) => w.id !== el.dataset.id);
  draftWorkout = null;
  commit();
  go('workouts');
};

// ======================================================================
// Active session
// ======================================================================

function makeEntry(ex, item) {
  const p = { ...ex.defaults, ...(item || {}) };
  const last = entriesFor(ex.id)[0]?.entry;
  let weight = num(p.weight, 0);
  let edge = p.edge;
  let grip = p.grip;
  let arms = p.arms;
  if (last && ex.type !== 'time') {
    weight = maxW(last);
    if (ex.type === 'hang') {
      edge = last.edge ?? edge;
      grip = last.grip ?? grip;
      arms = last.arms ?? arms;
    }
  }
  const nSets = Math.max(1, Math.round(num(p.sets, 1)));
  return {
    id: uid(),
    exerciseId: ex.id,
    name: ex.name,
    type: ex.type,
    bw: !!ex.bodyweightBased,
    edge, grip, arms,
    restRep: num(p.restRep, 0),
    restSet: num(p.restSet, 0),
    open: false,
    sets: Array.from({ length: nSets }, () => ({ weight, reps: num(p.reps, 1), work: num(p.work, 10), done: false })),
  };
}

function startSession({ name, workoutId = null, videoUrl = '', entries }) {
  S().active = { id: uid(), name, workoutId, videoUrl, startedAt: new Date().toISOString(), entries };
  if (entries[0]) entries[0].open = true;
  commit();
}

function addEntryToActive(ex) {
  const act = S().active;
  act.entries.forEach((e) => (e.open = false));
  const entry = makeEntry(ex);
  entry.open = true;
  act.entries.push(entry);
  commit();
}

A.startWorkout = (el) => {
  unlockAudio();
  if (S().active && !confirm(`You have a session in progress (${S().active.name}). Discard it and start a new one?`)) return;
  const w = woById(el.dataset.id);
  const entries = w.items.map((it) => exById(it.exerciseId) && makeEntry(exById(it.exerciseId), it)).filter(Boolean);
  startSession({ name: w.name, workoutId: w.id, videoUrl: w.videoUrl, entries });
  go('session');
};

A.startEmpty = () => {
  unlockAudio();
  if (S().active) return go('session');
  startSession({ name: 'Training session', entries: [] });
  go('session');
};

function entryRows(e) {
  const b = (k, i) => `data-bind="session" data-e="${e.id}" data-s="${i}" data-k="${k}"`;
  const head =
    e.type === 'hang' ? '<span>#</span><span>kg</span><span>reps</span><span>sec</span><span></span>'
    : e.type === 'time' ? '<span>#</span><span>reps</span><span>sec</span><span></span>'
    : '<span>#</span><span>kg</span><span>reps</span><span></span>';
  const firstUndone = e.sets.findIndex((s) => !s.done);
  return `<div class="sets t-${e.type}">
    <div class="sets-head">${head}</div>
    ${e.sets.map((s, i) => `
      <div class="set-row ${s.done ? 'done' : ''} ${i === firstUndone ? 'next' : ''}">
        <span class="n">${i + 1}</span>
        ${e.type !== 'time' ? weightInput(s.weight, b('weight', i), e.bw) : ''}
        <input type="text" inputmode="decimal" value="${esc(s.reps)}" ${b('reps', i)}>
        ${e.type !== 'strength' ? `<input type="text" inputmode="decimal" value="${esc(s.work)}" ${b('work', i)}>` : ''}
        <button class="tick" data-a="tick" data-e="${e.id}" data-s="${i}" aria-label="Mark set done">✓</button>
      </div>`).join('')}
  </div>`;
}

function viewSession() {
  const act = S().active;
  if (!act) {
    return {
      tab: 'home',
      html: `<div class="page"><h1>No session running</h1><p class="muted">Start a workout or an empty session from Home.</p><a class="btn primary" href="#/">Home</a></div>`,
    };
  }
  const b = (e, k) => `data-bind="session" data-e="${e.id}" data-k="${k}"`;
  return {
    tab: 'home',
    html: `<div class="page session">
      <div class="session-head">
        <div class="grow"><div class="muted small"><span class="rec"></span> <span data-elapsed></span></div><h1 class="h-small">${esc(act.name)}</h1></div>
        <button class="btn primary small" data-a="finish">Finish</button>
      </div>
      ${act.videoUrl ? `<details class="card" open><summary>Follow-along video</summary>${videoEmbed(act.videoUrl)}</details>` : ''}
      ${act.entries.map((e) => {
        const ex = exById(e.exerciseId) || { name: e.name, category: 'fingers', type: e.type };
        const done = e.sets.filter((s) => s.done).length;
        const last = entriesFor(e.exerciseId)[0];
        const allDone = done === e.sets.length && done > 0;
        return `<div class="card entry ${e.open ? 'open' : ''} ${allDone ? 'complete' : ''}" id="entry-${e.id}">
          <button class="entry-head" data-a="toggleEntry" data-e="${e.id}">
            ${exImage(ex)}
            <div class="grow"><div class="title">${esc(e.name)}</div><div class="muted small">${done}/${e.sets.length} sets${allDone ? ' ✓' : ''}</div></div>
            <span class="chev">${e.open ? '⌃' : '⌄'}</span>
          </button>
          ${e.open ? `<div class="entry-body">
            ${last ? `<div class="last">Last time (${fmtDateShort(last.session.date)}): ${esc(setsSummary(last.entry))}</div>` : '<div class="last">First time logging this exercise.</div>'}
            ${e.type === 'hang' ? `<div class="grid3 compact">
              ${field('Edge mm', `<input type="text" inputmode="decimal" value="${esc(e.edge)}" ${b(e, 'edge')}>`)}
              ${field('Grip', gripSelect(e.grip, b(e, 'grip')))}
              ${field('Arms', armsSelect(e.arms, b(e, 'arms')))}
            </div>` : ''}
            ${entryRows(e)}
            <div class="rest-cfg">
              ${e.type !== 'strength' ? `<label>Rest/rep <input type="text" inputmode="decimal" value="${esc(e.restRep)}" ${b(e, 'restRep')}>s</label>` : ''}
              <label>Rest/set <input type="text" inputmode="decimal" value="${esc(e.restSet)}" ${b(e, 'restSet')}>s</label>
            </div>
            <div class="btn-row">
              ${e.type !== 'strength' ? `<button class="btn primary grow" data-a="runEntry" data-e="${e.id}" ${done === e.sets.length ? 'disabled' : ''}>▶ Start timer</button>` : ''}
              <button class="btn small" data-a="addSet" data-e="${e.id}">+ Set</button>
              <button class="btn small ghost" data-a="removeSet" data-e="${e.id}">− Set</button>
            </div>
            <div class="btn-row links">
              <button class="link" data-a="howTo" data-e="${e.id}">How to ⓘ</button>
              <button class="link danger" data-a="removeEntry" data-e="${e.id}">Remove</button>
            </div>
          </div>` : ''}
        </div>`;
      }).join('')}
      ${!act.entries.length && !act.videoUrl ? '<p class="muted pad center">Add exercises to start logging.</p>' : ''}
      <button class="btn full" data-a="addEntry">+ Add exercise</button>
    </div>`,
  };
}

const findEntry = (id) => S().active?.entries.find((e) => e.id === id);

function bindSession(el) {
  const e = findEntry(el.dataset.e);
  if (!e) return;
  const k = el.dataset.k;
  const val = k === 'grip' ? el.value : num(el.value, 0);
  if (el.dataset.s !== undefined) {
    const i = +el.dataset.s;
    e.sets[i][k] = val;
    // Changing load on a set carries forward to following un-done sets
    if (k === 'weight' || k === 'work' || k === 'reps') {
      for (let j = i + 1; j < e.sets.length; j++) {
        if (!e.sets[j].done) {
          e.sets[j][k] = val;
          const inp = $(`[data-bind="session"][data-e="${e.id}"][data-s="${j}"][data-k="${k}"]`);
          if (inp && el.value !== '-') inp.value = el.value;
        }
      }
    }
  } else e[k] = val;
  commit({ silent: true });
}

A.toggleEntry = (el) => {
  const act = S().active;
  act.entries.forEach((e) => (e.open = e.id === el.dataset.e ? !e.open : false));
  commit({ silent: true });
  render();
  $(`#entry-${el.dataset.e}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' });
};

A.tick = (el) => {
  unlockAudio();
  const e = findEntry(el.dataset.e);
  const i = +el.dataset.s;
  const s = e.sets[i];
  s.done = !s.done;
  commit({ silent: true });
  render();
  const hasNext = e.sets.some((x, j) => j > i && !x.done);
  if (s.done && hasNext && e.restSet > 0 && e.type === 'strength') {
    const next = e.sets.find((x, j) => j > i && !x.done);
    runTimer({
      title: e.name,
      phases: [{ kind: 'setrest', dur: e.restSet, set: i + 1, totalSets: e.sets.length, totalReps: 1 }],
      info: () => `Next: ${num(next.weight) || !e.bw ? fmtLoad(next.weight, e.bw) + ' × ' : ''}${next.reps} reps`,
    });
  } else if (s.done && !hasNext && e.sets.every((x) => x.done)) {
    openNextEntry(e);
  }
};

function openNextEntry(e) {
  const act = S().active;
  const idx = act.entries.indexOf(e);
  const next = act.entries.slice(idx + 1).find((x) => x.sets.some((s) => !s.done));
  if (next) {
    act.entries.forEach((x) => (x.open = x === next));
    commit({ silent: true });
    render();
    toast(`Next up: ${next.name}`);
    setTimeout(() => $(`#entry-${next.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
  }
}

A.addSet = (el) => {
  const e = findEntry(el.dataset.e);
  const last = e.sets[e.sets.length - 1] || { weight: 0, reps: 1, work: 10 };
  e.sets.push({ weight: last.weight, reps: last.reps, work: last.work, done: false });
  commit({ silent: true });
  render();
};
A.removeSet = (el) => {
  const e = findEntry(el.dataset.e);
  if (!e.sets.length) return;
  if (e.sets[e.sets.length - 1].done && !confirm('Remove the last (completed) set?')) return;
  e.sets.pop();
  commit({ silent: true });
  render();
};
A.removeEntry = (el) => {
  const act = S().active;
  const e = findEntry(el.dataset.e);
  if (e.sets.some((s) => s.done) && !confirm(`Remove ${e.name} from this session?`)) return;
  act.entries = act.entries.filter((x) => x !== e);
  commit();
  render();
};
A.howTo = (el) => {
  const e = findEntry(el.dataset.e);
  const ex = exById(e.exerciseId);
  if (ex) showHowTo(ex);
};
A.addEntry = () => pickExercise((ex) => {
  addEntryToActive(ex);
  render();
  const last = S().active.entries.at(-1);
  setTimeout(() => $(`#entry-${last.id}`)?.scrollIntoView({ block: 'start', behavior: 'smooth' }), 50);
});

A.runEntry = (el) => {
  unlockAudio();
  const e = findEntry(el.dataset.e);
  const start = e.sets.findIndex((s) => !s.done);
  if (start < 0) return;
  const prep = num(S().settings.prepSeconds, 5);
  const phases = [];
  const undone = e.sets.map((s, i) => i).filter((i) => !e.sets[i].done);
  const base = (i) => ({ set: i + 1, totalSets: e.sets.length, setIdx: i });
  if (prep > 0) phases.push({ ...base(start), kind: 'prep', dur: prep, rep: 1, totalReps: num(e.sets[start].reps, 1) });
  undone.forEach((i, k) => {
    const st = e.sets[i];
    const reps = Math.max(1, Math.round(num(st.reps, 1)));
    const work = Math.max(1, num(st.work, 10));
    for (let r = 1; r <= reps; r++) {
      phases.push({ ...base(i), kind: 'work', dur: work, rep: r, totalReps: reps });
      if (r < reps && e.restRep > 0) phases.push({ ...base(i), kind: 'rest', dur: e.restRep, rep: r, totalReps: reps });
    }
    phases.push({ ...base(i), kind: 'setdone', dur: 0 });
    if (k < undone.length - 1 && e.restSet > 0) phases.push({ ...base(i), kind: 'setrest', dur: e.restSet, totalReps: 1 });
  });
  const loadText = (st) =>
    e.type === 'hang'
      ? `${fmtLoad(st.weight, e.bw)} · ${e.edge}mm ${e.grip}${+e.arms === 1 ? ' · one arm' : ''}`
      : '';
  runTimer({
    title: e.name,
    phases,
    workWord: e.type === 'hang' ? 'Hang' : 'Go',
    info: (p) => {
      if (p.kind === 'setrest') {
        const nextIdx = undone.find((i) => i > p.setIdx);
        const st = e.sets[nextIdx];
        return st ? `Next set: ${loadText(st) || fmtSecs(num(st.work))}` : '';
      }
      return loadText(e.sets[p.setIdx]);
    },
    onSetDone: (setNo) => {
      e.sets[setNo - 1].done = true;
      commit({ silent: true });
      render();
    },
    onDone: () => {
      render();
      if (e.sets.every((s) => s.done)) openNextEntry(e);
    },
  });
};

// ---- Finish ----
A.finish = () => {
  const act = S().active;
  const undoneFilled = act.entries.reduce((a, e) => a + e.sets.filter((s) => !s.done).length, 0);
  const doneCount = act.entries.reduce((a, e) => a + e.sets.filter((s) => s.done).length, 0);
  openModal(`<div class="sheet-head"><h3>Finish session</h3><button class="icon" data-a="closeModal">✕</button></div>
    <p class="muted">${esc(act.name)} · <span data-elapsed></span> · ${doneCount} sets done</p>
    <div class="field"><span>How hard was it? (RPE 1–10)</span>
      <div class="rpe">${Array.from({ length: 10 }, (_, i) => `<button class="chip" data-rpe="${i + 1}">${i + 1}</button>`).join('')}</div></div>
    ${field('Notes', '<textarea id="fin-notes" rows="3" placeholder="How did it feel? Any niggles?"></textarea>')}
    ${undoneFilled ? `<label class="check"><input type="checkbox" id="fin-all"><span>Also save the ${undoneFilled} set(s) not marked done</span></label>` : ''}
    <button class="btn primary full" data-a="saveSession">Save session</button>
    <button class="btn danger full ghost" data-a="discardSession">Discard session</button>`,
  (root) => {
    tickElapsed();
    root.addEventListener('click', (ev) => {
      const b = ev.target.closest('[data-rpe]');
      if (!b) return;
      $$('[data-rpe]', root).forEach((x) => x.classList.toggle('on', x === b));
      root.dataset.rpe = b.dataset.rpe;
    });
  });
};

A.saveSession = () => {
  const root = $('#modal .sheet');
  const act = S().active;
  const all = $('#fin-all')?.checked;
  const session = {
    id: act.id,
    workoutId: act.workoutId,
    name: act.name,
    date: act.startedAt,
    durationSec: Math.round((Date.now() - new Date(act.startedAt)) / 1000),
    rpe: root.dataset.rpe ? +root.dataset.rpe : null,
    notes: $('#fin-notes').value.trim(),
    videoUrl: act.videoUrl || '',
    entries: act.entries
      .map((e) => ({
        exerciseId: e.exerciseId,
        name: e.name,
        type: e.type,
        bw: e.bw,
        ...(e.type === 'hang' ? { edge: num(e.edge), grip: e.grip, arms: num(e.arms, 2) } : {}),
        sets: e.sets
          .filter((s) => s.done || all)
          .map((s) => ({ weight: num(s.weight), reps: num(s.reps), work: num(s.work) })),
      }))
      .filter((e) => e.sets.length),
  };
  S().sessions.push(session);
  S().active = null;
  commit();
  flush();
  closeModal();
  keepAwake(false);
  toast('Session saved 💪');
  go(`log/${session.id}`);
};

A.discardSession = () => {
  if (!confirm('Discard this session? Nothing will be saved.')) return;
  S().active = null;
  commit();
  closeModal();
  keepAwake(false);
  go('');
};

// ======================================================================
// Timer overlay
// ======================================================================

function runTimer({ title, phases, workWord = 'Go', info = () => '', onSetDone = () => {}, onDone = () => {} }) {
  closeTimer();
  const ov = $('#overlay');
  ov.hidden = false;
  document.body.classList.add('noscroll');
  ov.innerHTML = `<div class="timer" data-kind="prep">
    <div class="t-title">${esc(title)}</div>
    <div class="t-meta"></div>
    <div class="t-phase"></div>
    <div class="t-count">0</div>
    <div class="t-bar"><div></div></div>
    <div class="t-info"></div>
    <div class="t-next"></div>
    <div class="t-controls">
      <button data-a="tAdj" data-v="-10">−10s</button>
      <button data-a="tPause" class="t-pause">Pause</button>
      <button data-a="tSkip">Skip ›</button>
      <button data-a="tAdj" data-v="10">+10s</button>
    </div>
    <button class="t-stop" data-a="tStop">Stop timer</button>
  </div>`;
  const root = ov.firstElementChild;
  const q = (s) => root.querySelector(s);
  activeTimer = new IntervalTimer(phases, {
    workWord,
    onPhase: (p, i) => {
      root.dataset.kind = p.kind;
      q('.t-phase').textContent = p.kind === 'work' ? workWord : PHASE_LABEL[p.kind];
      const parts = [];
      if (p.totalSets) parts.push(p.kind === 'setrest' ? `Set ${p.set}/${p.totalSets} done` : `Set ${p.set}/${p.totalSets}`);
      if (p.totalReps > 1 && (p.kind === 'work' || p.kind === 'rest')) parts.push(`Rep ${p.rep}/${p.totalReps}`);
      q('.t-meta').textContent = parts.join(' · ');
      q('.t-info').textContent = info(p) || '';
      const nxt = phases.slice(i + 1).find((x) => x.kind !== 'setdone');
      q('.t-next').textContent = nxt ? `Next: ${nxt.kind === 'work' ? workWord : PHASE_LABEL[nxt.kind]} ${fmtSecs(nxt.dur)}` : p.kind === 'work' ? 'Last one!' : '';
      q('.t-pause').textContent = 'Pause';
    },
    onTick: (rem, p) => {
      q('.t-count').textContent = p.dur >= 60 ? fmtClock(rem) : String(Math.max(0, Math.ceil(rem)));
      q('.t-bar div').style.width = `${Math.min(100, (1 - rem / p.dur) * 100)}%`;
    },
    onSetDone,
    onDone: () => {
      activeTimer = null;
      closeTimer();
      onDone();
    },
  });
  activeTimer.start();
}

function closeTimer() {
  if (activeTimer) activeTimer.stop();
  activeTimer = null;
  const ov = $('#overlay');
  ov.hidden = true;
  ov.innerHTML = '';
  document.body.classList.remove('noscroll');
}

A.tPause = (el) => {
  const paused = activeTimer?.togglePause();
  el.textContent = paused ? 'Resume' : 'Pause';
  el.closest('.timer').classList.toggle('paused', !!paused);
};
A.tSkip = () => activeTimer?.skip();
A.tAdj = (el) => activeTimer?.adjust(+el.dataset.v);
A.tStop = () => {
  closeTimer();
  render();
};

// ---- Quick interval timer ----
function viewQuickTimer() {
  const qt = (S().settings.quickTimer ||= { work: 7, rest: 3, reps: 6, sets: 3, setRest: 180 });
  const presets = [
    { name: '7:3 repeaters', work: 7, rest: 3, reps: 6, sets: 3, setRest: 180 },
    { name: 'Max hangs 10s', work: 10, rest: 0, reps: 1, sets: 5, setRest: 180 },
    { name: 'Rest 3 min', work: 180, rest: 0, reps: 1, sets: 1, setRest: 0 },
    { name: 'EMOM 10', work: 60, rest: 0, reps: 10, sets: 1, setRest: 0 },
  ];
  return {
    tab: 'home',
    html: `<div class="page">
      <div class="page-head"><a class="back" href="#/">‹ Home</a><h1 class="h-small">Interval timer</h1></div>
      <p class="muted">A standalone timer. Nothing is logged.</p>
      <div class="chips">${presets.map((p, i) => `<button class="chip" data-a="qtPreset" data-i="${i}">${esc(p.name)}</button>`).join('')}</div>
      <div class="grid3" id="qt">
        ${field('Work (s)', numInput('work', qt.work))}
        ${field('Rest (s)', numInput('rest', qt.rest))}
        ${field('Reps', numInput('reps', qt.reps))}
        ${field('Sets', numInput('sets', qt.sets))}
        ${field('Rest between sets (s)', numInput('setRest', qt.setRest))}
      </div>
      <button class="btn primary full big" data-a="qtStart">▶ Start</button>
    </div>`,
    mount() {
      A.qtPreset = (el) => {
        Object.assign(qt, presets[+el.dataset.i]);
        delete qt.name;
        commit({ silent: true });
        render();
      };
    },
  };
}

A.qtStart = () => {
  unlockAudio();
  const qt = S().settings.quickTimer;
  ['work', 'rest', 'reps', 'sets', 'setRest'].forEach((k) => (qt[k] = num($(`#qt [name=${k}]`).value, qt[k])));
  commit({ silent: true });
  runTimer({
    title: 'Interval timer',
    phases: buildPhases({ sets: qt.sets, reps: qt.reps, work: Math.max(1, qt.work), restRep: qt.rest, restSet: qt.setRest, prep: num(S().settings.prepSeconds, 5) }),
    onDone: () => toast('Timer done'),
  });
};

// ======================================================================
// History & progress
// ======================================================================

function viewProgressHome() {
  const s = S();
  const sessions = sortedSessions();
  // Sessions per week, last 10 weeks
  const ws = weekStart(new Date());
  const weeks = Array.from({ length: 10 }, (_, k) => {
    const start = new Date(ws);
    start.setDate(start.getDate() - (9 - k) * 7);
    const end = new Date(start);
    end.setDate(end.getDate() + 7);
    const inWeek = s.sessions.filter((x) => new Date(x.date) >= start && new Date(x.date) < end);
    return {
      label: k === 9 ? 'now' : start.toLocaleDateString(undefined, { day: 'numeric', month: 'numeric' }),
      value: inWeek.length,
      title: `Week of ${fmtDateShort(start)}: ${inWeek.length} sessions`,
    };
  });
  const tracked = s.exercises
    .map((e) => ({ e, h: entriesFor(e.id) }))
    .filter((x) => x.h.length)
    .sort((a, b) => new Date(b.h[0].session.date) - new Date(a.h[0].session.date));
  const latestBw = [...s.bodyweight].sort((a, b) => new Date(b.date) - new Date(a.date))[0];
  // Group sessions by month
  const byMonth = {};
  sessions.forEach((x) => {
    const k = new Date(x.date).toLocaleDateString(undefined, { month: 'long', year: 'numeric' });
    (byMonth[k] ||= []).push(x);
  });

  return {
    tab: 'progress',
    html: `<div class="page">
      <h1>Progress</h1>
      <div class="card"><div class="card-title">Sessions per week</div><div id="weeks"></div></div>
      <a class="card row" href="#/bodyweight"><div class="grow"><div class="title">Bodyweight</div>
        <div class="muted small">${latestBw ? `${fmtNum(num(latestBw.kg))} kg · ${fmtDate(latestBw.date)}` : 'Not logged yet. Used for % bodyweight on hangs.'}</div></div><span class="chev">›</span></a>

      <h2 class="section">Exercises</h2>
      ${tracked.length ? `<div class="list">${tracked.map(({ e, h }) => `
        <a class="row" href="#/progress/${e.id}">${exImage(e)}
          <div class="grow"><div class="title">${esc(e.name)}</div><div class="muted small">${esc(setsSummary(h[0].entry))}</div></div>
          <span class="muted small">${h.length}×</span><span class="chev">›</span></a>`).join('')}</div>`
        : '<p class="muted pad">Log your first session and your exercises will show up here.</p>'}

      <h2 class="section">History</h2>
      ${Object.entries(byMonth).map(([m, list]) => `<div class="month">${esc(m)}</div><div class="list">${list.map(sessionRow).join('')}</div>`).join('') || '<p class="muted pad">No sessions yet.</p>'}
    </div>`,
    mount() {
      barChart($('#weeks'), weeks);
    },
  };
}

function viewProgress(id) {
  const ex = exById(id);
  const histAll = entriesFor(id);
  const name = ex?.name || histAll[0]?.entry.name || 'Exercise';
  const exLike = ex || { id, name, type: histAll[0]?.entry.type || 'strength', bodyweightBased: histAll[0]?.entry.bw, category: 'fingers' };
  const metrics = metricsFor(exLike);
  const mId = ui.metric[id] || metrics[0].id;
  const metric = metrics.find((m) => m.id === mId) || metrics[0];
  const f = (ui.filter[id] ||= { edge: 'all', grip: 'all', arms: 'all' });
  let hist = histAll;
  if (exLike.type === 'hang') {
    hist = histAll.filter(({ entry }) =>
      (f.edge === 'all' || String(entry.edge) === f.edge) &&
      (f.grip === 'all' || entry.grip === f.grip) &&
      (f.arms === 'all' || String(entry.arms) === f.arms));
  }
  const pts = hist
    .map((h) => ({ date: h.session.date, y: metric.f(h.entry, h.session), note: h.entry.type === 'hang' ? `${h.entry.edge}mm ${h.entry.grip}` : '' }))
    .filter((p) => p.y !== null && Number.isFinite(p.y));
  const best = pts.reduce((a, p) => (!a || p.y > a.y ? p : a), null);
  const opts = (vals, cur, label) =>
    `<select data-filter="${label}"><option value="all">All ${label === 'edge' ? 'edges' : label === 'grip' ? 'grips' : 'arms'}</option>${vals
      .map((v) => `<option value="${esc(v)}" ${String(v) === cur ? 'selected' : ''}>${esc(label === 'edge' ? v + 'mm' : label === 'arms' ? (v == 1 ? 'One arm' : 'Two arms') : v)}</option>`)
      .join('')}</select>`;
  const uniq = (k) => [...new Set(histAll.map((h) => String(h.entry[k])))].sort((a, b) => num(a) - num(b) || a.localeCompare(b));

  return {
    tab: 'progress',
    html: `<div class="page">
      <div class="page-head"><a class="back" href="#/progress">‹ Progress</a>${ex ? `<a class="btn small ghost" href="#/exercise/${id}">Exercise ›</a>` : ''}</div>
      <h1>${esc(name)}</h1>
      ${chipRow(metrics.map((m) => ({ id: m.id, name: m.name })), metric.id, 'metric').replace(/data-a="metric"/g, `data-a="metric" data-ex="${id}"`)}
      ${exLike.type === 'hang' && histAll.length ? `<div class="filters">${opts(uniq('edge'), f.edge, 'edge')}${opts(uniq('grip'), f.grip, 'grip')}${opts(uniq('arms'), f.arms, 'arms')}</div>` : ''}
      <div class="card">
        ${best ? `<div class="pr"><span class="muted small">Best</span> <b>${fmtNum(best.y)} ${esc(metric.unit)}</b> <span class="muted small">${fmtDate(best.date)}</span></div>` : ''}
        <div id="chart"></div>
        ${metric.needsBw && !S().bodyweight.length ? '<p class="muted small">Log your <a href="#/bodyweight">bodyweight</a> to see this metric.</p>' : ''}
      </div>
      <h2 class="section">Sessions</h2>
      <div class="list">${hist.map(({ session, entry }) => `
        <a class="row" href="#/log/${session.id}"><div class="date-badge"><b>${new Date(session.date).getDate()}</b><span>${new Date(session.date).toLocaleDateString(undefined, { month: 'short' })}</span></div>
        <div class="grow"><div class="small">${esc(setsSummary(entry))}</div><div class="muted small">${esc(session.name)}${session.rpe ? ` · RPE ${session.rpe}` : ''}</div></div></a>`).join('') || '<p class="muted pad">No sessions match.</p>'}</div>
    </div>`,
    mount() {
      lineChart($('#chart'), pts, { unit: metric.unit });
      $$('[data-filter]').forEach((sel) =>
        sel.addEventListener('change', () => {
          f[sel.dataset.filter] = sel.value;
          render();
        })
      );
    },
  };
}

A.metric = (el) => {
  ui.metric[el.dataset.ex] = el.dataset.v;
  render();
};

function viewLog(id) {
  const x = S().sessions.find((s) => s.id === id);
  if (!x) return null;
  return {
    tab: 'progress',
    html: `<div class="page">
      <div class="page-head"><a class="back" href="#/progress">‹ History</a><button class="btn small danger ghost" data-a="deleteLog" data-id="${id}">Delete</button></div>
      <div class="muted">${fmtDate(x.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}</div>
      <h1>${esc(x.name)}</h1>
      <div class="stats">
        <div><b>${fmtDuration(x.durationSec)}</b><span>duration</span></div>
        <div><b>${x.entries.reduce((a, e) => a + e.sets.length, 0)}</b><span>sets</span></div>
        <div><b>${x.rpe ?? '–'}</b><span>RPE</span></div>
      </div>
      ${x.entries.map((e) => `
        <div class="card">
          <div class="card-title"><a href="#/progress/${e.exerciseId}">${esc(e.name)} ›</a></div>
          ${e.type === 'hang' ? `<div class="muted small">${e.edge}mm · ${esc(e.grip)}${+e.arms === 1 ? ' · one arm' : ''}</div>` : ''}
          <table class="log-table">${e.sets.map((s, i) => `<tr><td class="muted">${i + 1}</td><td>${
            e.type === 'strength' ? `${num(s.weight) || !e.bw ? fmtLoad(s.weight, e.bw) + ' × ' : ''}${s.reps} reps`
            : e.type === 'hang' ? `${fmtLoad(s.weight, e.bw)} · ${num(s.reps) > 1 ? s.reps + ' × ' : ''}${fmtNum(num(s.work))}s`
            : `${num(s.reps) > 1 ? s.reps + ' × ' : ''}${fmtSecs(num(s.work))}`}</td></tr>`).join('')}</table>
        </div>`).join('')}
      ${x.videoUrl ? `<div class="card"><div class="card-title">Video</div><a class="small-link" href="${esc(x.videoUrl)}" target="_blank" rel="noopener">${esc(x.videoUrl)}</a></div>` : ''}
      ${field('Notes', `<textarea id="log-notes" rows="3">${esc(x.notes || '')}</textarea>`)}
      ${x.workoutId && woById(x.workoutId) ? `<button class="btn full" data-a="startWorkout" data-id="${x.workoutId}">↻ Do this workout again</button>` : ''}
    </div>`,
    mount() {
      $('#log-notes').addEventListener('input', (ev) => {
        x.notes = ev.target.value;
        commit({ silent: true });
      });
    },
  };
}

A.deleteLog = (el) => {
  if (!confirm('Delete this session from your history?')) return;
  S().sessions = S().sessions.filter((s) => s.id !== el.dataset.id);
  commit();
  go('progress');
};

// ---- Bodyweight ----
function viewBodyweight() {
  const list = [...S().bodyweight].sort((a, b) => new Date(b.date) - new Date(a.date));
  return {
    tab: 'progress',
    html: `<div class="page">
      <div class="page-head"><a class="back" href="#/progress">‹ Progress</a><h1 class="h-small">Bodyweight</h1></div>
      <div class="card">
        <div class="grid2">
          ${field('Weight (kg)', numInput('bwkg', list[0]?.kg ?? '', 'id="bw-kg"'))}
          ${field('Date', `<input type="date" id="bw-date" value="${todayISO()}">`)}
        </div>
        <button class="btn primary full" data-a="addBw">Add</button>
      </div>
      <div class="card"><div id="bw-chart"></div></div>
      <div class="list">${list.map((b) => `<div class="row"><div class="grow">${fmtNum(num(b.kg))} kg</div><div class="muted small">${fmtDate(b.date)}</div><button class="icon" data-a="delBw" data-id="${b.id}">✕</button></div>`).join('')}</div>
    </div>`,
    mount() {
      lineChart($('#bw-chart'), list.map((b) => ({ date: b.date, y: num(b.kg) })), { unit: 'kg', height: 170 });
    },
  };
}
A.addBw = () => {
  const kg = num($('#bw-kg').value, NaN);
  if (!Number.isFinite(kg) || kg <= 0) return toast('Enter your weight in kg');
  const date = $('#bw-date').value || todayISO();
  const list = S().bodyweight;
  const same = list.find((b) => b.date.slice(0, 10) === date);
  if (same) same.kg = kg;
  else list.push({ id: uid(), date: new Date(date + 'T12:00:00').toISOString(), kg });
  commit();
  render();
  toast('Bodyweight saved');
};
A.delBw = (el) => {
  S().bodyweight = S().bodyweight.filter((b) => b.id !== el.dataset.id);
  commit();
  render();
};

// ======================================================================
// Settings, backup
// ======================================================================

function viewSettings() {
  const st = S().settings;
  const s = S();
  const t = (key, label, hint = '') =>
    `<label class="toggle"><span><b>${esc(label)}</b>${hint ? `<small class="muted">${esc(hint)}</small>` : ''}</span><input type="checkbox" data-setting="${key}" ${st[key] ? 'checked' : ''}></label>`;
  return {
    tab: 'settings',
    html: `<div class="page">
      <h1>Settings</h1>
      <h2 class="section">Timer</h2>
      <div class="card">
        ${t('sound', 'Beeps')}
        ${t('voice', 'Voice cues', '"Hang", "Rest", "Done"')}
        ${t('ignoreSilent', 'Play sounds in silent mode', 'May pause music from other apps while the timer runs')}
        <label class="toggle"><span><b>Get-ready countdown</b><small class="muted">Seconds before the first rep</small></span>
          <input type="text" inputmode="decimal" class="tiny" data-setting-num="prepSeconds" value="${esc(st.prepSeconds)}"></label>
        <button class="btn small" data-a="testSound">🔊 Test sound</button>
      </div>

      <h2 class="section">Backup</h2>
      <div class="card">
        <p class="muted small">Everything is stored on this device only. Export a backup now and then (e.g. save it to iCloud Drive in Files). ${st.lastBackup ? `Last backup: ${fmtDate(st.lastBackup)}.` : 'No backup yet.'}</p>
        <button class="btn full" data-a="exportJson">⬆ Export backup (.json)</button>
        <label class="btn full">⬇ Import backup<input type="file" accept="application/json,.json" id="import-file" hidden></label>
        <button class="btn full ghost" data-a="exportCsv">Export sets as spreadsheet (.csv)</button>
      </div>

      <h2 class="section">Data</h2>
      <div class="card">
        <p class="muted small">${s.exercises.length} exercises · ${s.workouts.length} workouts · ${s.sessions.length} sessions · storage: ${esc(getBackend())}</p>
        <button class="btn full ghost" data-a="restoreStarter">Add missing starter exercises & workouts</button>
        <button class="btn full danger ghost" data-a="resetAll">Erase everything</button>
      </div>
      <p class="muted small center pad">Climb Train · offline PWA</p>
    </div>`,
    mount() {
      $$('[data-setting]').forEach((cb) =>
        cb.addEventListener('change', () => {
          st[cb.dataset.setting] = cb.checked;
          setAudioSettings(st);
          commit({ silent: true });
        })
      );
      $$('[data-setting-num]').forEach((inp) =>
        inp.addEventListener('input', () => {
          st[inp.dataset.settingNum] = num(inp.value, 0);
          commit({ silent: true });
        })
      );
      $('#import-file').addEventListener('change', async (ev) => {
        const file = ev.target.files[0];
        if (!file) return;
        try {
          const data = JSON.parse(await file.text());
          if (!Array.isArray(data.exercises) || !Array.isArray(data.sessions)) throw new Error('bad');
          if (!confirm(`Import backup with ${data.sessions.length} sessions and ${data.exercises.length} exercises? This replaces everything currently in the app.`)) return;
          await replaceState(data);
          setAudioSettings(S().settings);
          toast('Backup imported');
          render();
        } catch {
          toast('That file is not a valid backup');
        }
        ev.target.value = '';
      });
    },
  };
}

A.testSound = () => {
  unlockAudio();
  import('./timer.js').then((t) => {
    t.beep(880, 0.15);
    setTimeout(() => t.beep(1320, 0.35), 250);
    t.say('Hang');
  });
};

A.exportJson = async () => {
  const s = S();
  const name = `climb-train-backup-${todayISO()}.json`;
  const ok = await saveFile(name, JSON.stringify(s), 'application/json');
  if (ok) {
    s.settings.lastBackup = new Date().toISOString();
    commit();
    if (route()[0] === 'settings' || !route()[0]) render();
  }
};

A.exportCsv = () => {
  const rows = [['date', 'session', 'exercise', 'type', 'set', 'weight_kg', 'reps', 'seconds', 'edge_mm', 'grip', 'arms', 'rpe', 'notes']];
  sortedSessions().reverse().forEach((x) =>
    x.entries.forEach((e) =>
      e.sets.forEach((s, i) =>
        rows.push([x.date.slice(0, 10), x.name, e.name, e.type, i + 1, s.weight, s.reps, e.type === 'strength' ? '' : s.work,
          e.edge ?? '', e.grip ?? '', e.arms ?? '', x.rpe ?? '', i === 0 ? x.notes || '' : ''])
      )
    )
  );
  const csv = rows.map((r) => r.map((v) => `"${String(v ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
  saveFile(`climb-train-sets-${todayISO()}.csv`, csv, 'text/csv');
};

A.restoreStarter = () => {
  const seed = seedState();
  const s = S();
  let added = 0;
  seed.exercises.forEach((e) => {
    if (!s.exercises.some((x) => x.id === e.id || x.name === e.name)) { s.exercises.push(e); added++; }
  });
  seed.workouts.forEach((w) => {
    if (!s.workouts.some((x) => x.id === w.id || x.name === w.name)) {
      w.items = w.items.filter((i) => s.exercises.some((x) => x.id === i.exerciseId));
      s.workouts.push(w);
      added++;
    }
  });
  commit();
  toast(added ? `Added ${added} items` : 'Nothing missing');
  render();
};

A.resetAll = async () => {
  if (!confirm('Erase ALL exercises, workouts and history? Export a backup first if you want to keep anything.')) return;
  if (!confirm('Really erase everything? This cannot be undone.')) return;
  await replaceState(seedState());
  toast('Reset to starter data');
  go('');
};

// ======================================================================
// Boot
// ======================================================================

window.addEventListener('save-error', () => toast('Could not save — storage may be full. Export a backup.', { ms: 6000 }));

async function boot() {
  await loadState();
  setAudioSettings(S().settings);
  window.addEventListener('hashchange', render);
  render();

  if ('serviceWorker' in navigator && location.protocol !== 'file:') {
    try {
      const reg = await navigator.serviceWorker.register('./sw.js');
      const offerUpdate = (worker) =>
        toast('A new version is available', {
          label: 'Update',
          ms: 0,
          action: () => worker.postMessage('SKIP_WAITING'),
        });
      if (reg.waiting && navigator.serviceWorker.controller) offerUpdate(reg.waiting);
      reg.addEventListener('updatefound', () => {
        const w = reg.installing;
        w?.addEventListener('statechange', () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller) offerUpdate(w);
        });
      });
      let reloaded = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (reloaded) return;
        reloaded = true;
        flush().then(() => location.reload());
      });
      // Check for updates when the app comes back to the foreground
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState === 'visible') reg.update().catch(() => {});
      });
    } catch (e) {
      console.warn('Service worker not registered', e);
    }
  }
}

boot();
