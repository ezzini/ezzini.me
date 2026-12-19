{
// =====================================================================
// Gym · ezzini.me — local-first workout tracker.
// Data lives in IndexedDB on the device and syncs to Cloudflare D1/R2
// through /api when the backend is reachable.
// =====================================================================

// ---------- helpers ----------
const $ = (s, r = document) => r.querySelector(s);
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k === 'style') e.style.cssText = v;
    else if (k in e && !['list', 'form', 'type'].includes(k)) e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}
const svgEl = (tag, attrs) => { const e = document.createElementNS('http://www.w3.org/2000/svg', tag); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); return e; };
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 7);
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const today = () => ymd(new Date());
const parseYmd = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const fmtDate = (s, o = { weekday: 'short', day: 'numeric', month: 'short' }) => parseYmd(s).toLocaleDateString('en-GB', o);
const num = v => { const n = parseFloat(String(v).replace(',', '.')); return isFinite(n) ? n : 0; };
const e1rm = (w, r) => r > 0 && w > 0 ? w * (1 + Math.min(r, 12) / 30) : 0;
const round = (x, d = 1) => Math.round(x * 10 ** d) / 10 ** d;
const fmtW = w => `${round(w)}${unit()}`;
function toast(m) { const t = $('#toast'); t.textContent = m; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2600); }
function dialog(title, body, actions) {
  const d = $('#dlg');
  $('#dlgf').replaceChildren(h('div', { class: 'dh' }, h('h2', { text: title }), h('button', { class: 'b ghost sm', value: 'x' }, 'Close')),
    h('div', { class: 'db' }, body), actions ? h('div', { class: 'df' }, actions) : null);
  d.showModal(); return d;
}
const confirmBox = (msg, label, yes) => dialog('Please confirm', h('p', { text: msg }), [h('button', { class: 'b ghost', value: 'no' }, 'Cancel'), h('button', { class: 'b danger', value: 'y', onclick: yes }, label)]);

// ---------- storage: IndexedDB with in-memory fallback ----------
const S = { synced: false, rec: new Map(), blobs: new Map(), api: false, syncing: false, plan: null, tab: 'overview', exSel: null, coach: [], photoSel: [], wid: null };
let idb = null;
function openDb() {
  return new Promise(res => {
    try {
      const r = indexedDB.open('gym', 1);
      r.onupgradeneeded = () => { r.result.createObjectStore('rec', { keyPath: 'id' }); r.result.createObjectStore('blobs'); };
      r.onsuccess = () => res(r.result); r.onerror = () => res(null);
    } catch { res(null); }
  });
}
const tx = (store, mode, fn) => new Promise(res => { if (!idb) return res(null); try { const t = idb.transaction(store, mode); const q = fn(t.objectStore(store)); t.oncomplete = () => res(q?.result); t.onerror = () => res(null); } catch { res(null); } });
async function loadAll() {
  const all = await tx('rec', 'readonly', s => s.getAll()) || [];
  for (const r of all) S.rec.set(r.id, r);
}
// record = { id, kind, u: updatedAt ms, del: bool, dirty: bool, d: data }
function save(kind, data) {
  data.id = data.id || uid();
  const r = { id: data.id, kind, u: Date.now(), del: false, dirty: true, d: data };
  S.rec.set(r.id, r); tx('rec', 'readwrite', s => s.put(r)); scheduleSync();
  return data;
}
function remove(id) {
  const r = S.rec.get(id); if (!r) return;
  r.del = true; r.dirty = true; r.u = Date.now(); tx('rec', 'readwrite', s => s.put(r)); scheduleSync();
}
const all = kind => [...S.rec.values()].filter(r => r.kind === kind && !r.del).map(r => r.d);
const get = id => { const r = S.rec.get(id); return r && !r.del ? r.d : null; };
const putBlob = (id, b) => { S.blobs.set(id, b); return tx('blobs', 'readwrite', s => s.put(b, id)); };
async function getBlob(id) {
  if (S.blobs.has(id)) return S.blobs.get(id);
  let b = await tx('blobs', 'readonly', s => s.get(id));
  if (!b && S.api) { try { const r = await fetch(`api/photo/${encodeURIComponent(id)}`); if (r.ok) { b = await r.blob(); putBlob(id, b); } } catch {} }
  if (b) S.blobs.set(id, b);
  return b;
}

// ---------- settings & exercises ----------
const settings = () => get('settings') || { id: 'settings', unit: 'kg', rest: 90, activePlan: null };
const setSettings = p => save('settings', { ...settings(), ...p });
const unit = () => settings().unit;
const exercises = () => { const saved = new Map(all('exercise').map(e => [e.id, e])); return [...window.EXERCISES.map(e => saved.has(e.id) ? { ...e, ...saved.get(e.id) } : e), ...[...saved.values()].filter(e => !window.EXERCISES.some(b => b.id === e.id))]; };
// small picture for an exercise: your own photo, the start-position photo, a drawn icon, or the muscle initial
function exThumb(ex, big) {
  const cls = 'thumb' + (big ? ' big' : '');
  if (ex.customImg) return h('img', { class: cls, src: ex.customImg, alt: '', loading: 'lazy' });
  if (ex.img) return h('img', { class: cls, src: ex.img + '0.jpg', alt: '', loading: 'lazy' });
  const s = h('span', { class: cls + ' ico', 'aria-hidden': 'true' });
  if (ex.icon) s.innerHTML = ex.icon; else s.textContent = (ex.muscle || '?')[0];
  return s;
}
function showExercise(id) {
  const ex = exById(id);
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  let pic;
  if (ex.customImg) pic = h('img', { class: 'demo', src: ex.customImg, alt: ex.name });
  else if (ex.img && reduce) pic = h('div', { class: 'demo2' }, h('img', { src: ex.img + '0.jpg', alt: 'Start position' }), h('img', { src: ex.img + '1.jpg', alt: 'End position' }));
  else if (ex.img) {
    pic = h('img', { class: 'demo', src: ex.img + '0.jpg', alt: `${ex.name}, start and end positions alternating` });
    let k = 0; const t = setInterval(() => { if (!pic.isConnected) return clearInterval(t); k = 1 - k; pic.src = ex.img + k + '.jpg'; }, 1000);
  } else { pic = h('div', { class: 'demo ico' }); if (ex.icon) pic.innerHTML = ex.icon; else pic.textContent = ex.muscle?.[0] || '?'; }
  const fileIn = h('input', { type: 'file', accept: 'image/*', hidden: true, onchange: async e => {
    const f = e.target.files[0]; if (!f) return;
    try { const img = await createImageBitmap(f); const sc = Math.min(1, 480 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      save('exercise', { ...(get(ex.id) || { id: ex.id, name: ex.name, muscle: ex.muscle, equipment: ex.equipment, custom: !window.EXERCISES.some(b => b.id === ex.id) }), customImg: c.toDataURL('image/jpeg', .8) });
      $('#dlg').close(); showExercise(ex.id); toast('Image saved'); } catch { toast('Could not read that image'); }
  } });
  const hs = exHistory(id);
  dialog(ex.name, h('div', {}, pic,
    h('p', { class: 'small muted', style: 'margin-top:8px', text: [ex.muscle, ex.equipment, (ex.targets || []).join(', ')].filter(Boolean).join(' · ') }),
    ex.how?.length ? h('ol', { class: 'how' }, ex.how.map(t => h('li', { text: t }))) : h('p', { class: 'muted small', text: 'No instructions for this exercise. Add your own photo or video still below.' }),
    hs.some(x => x.top > 0) ? h('p', { class: 'small' }, h('strong', { text: 'Your best: ' }), `${fmtW(Math.max(...hs.map(x => x.top)))} heaviest, ${fmtW(Math.max(...hs.map(x => x.e1)))} est. 1RM over ${hs.length} sessions`) : null,
    fileIn),
    [ex.customImg ? h('button', { class: 'b danger sm', value: 'r', onclick: () => { const o = get(ex.id); if (o) { delete o.customImg; save('exercise', o); } } }, 'Remove my image') : null,
      h('button', { class: 'b ghost sm', type: 'button', onclick: () => fileIn.click() }, ex.customImg ? 'Change image' : 'Use my own image'),
      hs.length ? h('button', { class: 'b ghost sm', value: 'p', onclick: () => { S.tab = 'exercises'; S.exSel = id; location.hash = 'history'; } }, 'Progress') : null,
      h('button', { class: 'b sm', value: 'ok' }, 'Done')].filter(Boolean));
}
const exById = id => exercises().find(e => e.id === id) || { id, name: id, muscle: 'Other', equipment: '' };
function exByName(name) {
  const n = name.toLowerCase().replace(/[^a-z]/g, '');
  const list = exercises();
  return list.find(e => e.name.toLowerCase().replace(/[^a-z]/g, '') === n)
    || list.find(e => { const m = e.name.toLowerCase().replace(/[^a-z]/g, ''); return m.includes(n) || n.includes(m); })
    || save('exercise', { id: 'x-' + uid(), name, muscle: 'Other', equipment: '', custom: true });
}

// ---------- sync ----------
let syncT;
function scheduleSync() { clearTimeout(syncT); if (S.api) syncT = setTimeout(sync, 1500); }
function syncLabel(t, on) { const b = $('#sync'); b.textContent = t; b.classList.toggle('on', !!on); }
async function sync() {
  if (!S.api || S.syncing) return;
  S.syncing = true; syncLabel('Syncing…');
  try {
    // upload photo files first
    for (const r of S.rec.values()) if (r.kind === 'photo' && r.dirty && !r.del && !r.d.uploaded) {
      const b = await getBlob(r.id); if (!b) continue;
      const res = await fetch(`api/photo/${encodeURIComponent(r.id)}`, { method: 'PUT', body: b, headers: { 'content-type': b.type || 'image/jpeg' } });
      if (res.ok) r.d.uploaded = true;
    }
    const since = Number(localStorage.getItem('gym:since') || 0);
    const changes = [...S.rec.values()].filter(r => r.dirty).map(({ dirty, ...r }) => r);
    const res = await fetch('api/sync', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ since, changes }) });
    if (!res.ok) throw new Error(res.status);
    const out = await res.json();
    for (const c of changes) { const r = S.rec.get(c.id); if (r && r.u === c.u) { r.dirty = false; tx('rec', 'readwrite', s => s.put(r)); } }
    let pulled = 0;
    for (const r of out.changes) {
      const cur = S.rec.get(r.id);
      if (!cur || r.u > cur.u) { const n = { ...r, dirty: false }; S.rec.set(n.id, n); tx('rec', 'readwrite', s => s.put(n)); pulled++; }
    }
    try { localStorage.setItem('gym:since', String(out.now)); } catch {}
    syncLabel('Synced', true); S.synced = true;
    if (pulled && !document.activeElement?.matches('input,textarea')) route();
  } catch { syncLabel('Offline'); }
  S.syncing = false;
}

// ---------- domain logic ----------
const workouts = () => all('workout').sort((a, b) => (b.date + (b.startedAt || '')).localeCompare(a.date + (a.startedAt || '')));
const finished = () => workouts().filter(w => w.endedAt);
const active = () => workouts().find(w => !w.endedAt);
const doneSets = e => e.sets.filter(s => s.done && num(s.r) > 0);
const volume = w => w.entries.reduce((t, e) => t + doneSets(e).reduce((a, s) => a + num(s.w) * num(s.r), 0), 0);
function lastPerf(exId, beforeId) {
  for (const w of finished()) { if (w.id === beforeId) continue; const e = w.entries.find(x => x.exId === exId); if (e && doneSets(e).length) return { date: w.date, sets: doneSets(e) }; }
  return null;
}
function exHistory(exId) {
  return finished().slice().reverse().map(w => {
    const e = w.entries.find(x => x.exId === exId); if (!e) return null;
    const s = doneSets(e); if (!s.length) return null;
    const best = s.reduce((a, x) => e1rm(num(x.w), num(x.r)) > e1rm(num(a.w), num(a.r)) ? x : a, s[0]);
    return { date: w.date, wid: w.id, sets: s, top: Math.max(...s.map(x => num(x.w))), e1: e1rm(num(best.w), num(best.r)), vol: s.reduce((a, x) => a + num(x.w) * num(x.r), 0), reps: s.reduce((a, x) => a + num(x.r), 0) };
  }).filter(Boolean);
}
function prsIn(w) {
  const out = [];
  for (const e of w.entries) {
    const before = exHistory(e.exId).filter(x => x.date < w.date || (x.date === w.date && x.wid !== w.id));
    const prev = Math.max(0, ...before.map(x => x.e1)), prevTop = Math.max(0, ...before.map(x => x.top));
    const s = doneSets(e); if (!s.length || !before.length) continue;
    const e1 = Math.max(...s.map(x => e1rm(num(x.w), num(x.r)))), top = Math.max(...s.map(x => num(x.w)));
    if (top > prevTop) out.push(`${exById(e.exId).name}: heaviest ${fmtW(top)}`);
    else if (e1 > prev) out.push(`${exById(e.exId).name}: best estimated 1RM ${fmtW(e1)}`);
  }
  return out;
}
// a day may offer alternatives (e.g. with / without football): d.options = [{id, label, note, items}]
const opts = d => d.options?.length ? d.options : [{ id: '', label: '', note: '', items: d.items || [] }];
const dayItems = d => opts(d)[0].items;
const activePlan = () => get(settings().activePlan) || all('plan')[0] || null;
function nextDay(plan) {
  if (!plan?.days?.length) return null;
  let last = finished().find(w => w.planId === plan.id), i = last ? plan.days.findIndex(d => d.id === last.dayId) : -1;
  if (!last) { // new plan: carry on from the position reached in the plan you trained last
    const prev = finished().find(w => w.planId && get(w.planId)); const pp = prev && get(prev.planId);
    if (pp) i = Math.min(pp.days.findIndex(d => d.id === prev.dayId), plan.days.length - 1);
  }
  return plan.days[(i + 1) % plan.days.length];
}
function startWorkout(plan, day, opt) {
  if (day?.options?.length > 1 && !opt) return chooseOption(plan, day);
  const o = opt || (day ? opts(day)[0] : null);
  const w = {
    id: uid(), date: today(), startedAt: new Date().toISOString(), endedAt: null, planId: plan?.id || null, dayId: day?.id || null,
    title: day ? (o?.label ? day.name.split(' · ')[0] + ' · ' + o.label : day.name) : 'Workout', notes: '', optId: o?.id || null,
    entries: (o?.items || []).map(it => {
      const last = lastPerf(it.exId); const n = Math.max(1, num(it.sets) || 3);
      return { exId: it.exId, rest: it.rest || null, target: `${it.sets}×${it.reps}${it.weight ? ' @ ' + it.weight : ''}${it.note ? ' (' + it.note + ')' : ''}`,
        sets: Array.from({ length: n }, (_, i) => ({ w: last?.sets[i]?.w ?? last?.sets.at(-1)?.w ?? (it.weight || ''), r: last?.sets[i]?.r ?? String(it.reps).split(/[-–]/)[0] ?? '', done: false })) };
    })
  };
  save('workout', w); S.wid = w.id; location.hash = 'workout';
}

// ---------- rest timer ----------
let tEnd = 0, tInt;
function startTimer(sec) {
  tEnd = Date.now() + sec * 1000; $('#timer').hidden = false; clearInterval(tInt); tick(); tInt = setInterval(tick, 250);
}
function tick() {
  const left = Math.max(0, Math.round((tEnd - Date.now()) / 1000));
  $('#tleft').textContent = `${Math.floor(left / 60)}:${pad(left % 60)}`;
  if (!left) { clearInterval(tInt); $('#timer').hidden = true; try { navigator.vibrate?.([200, 100, 200]); } catch {} toast('Rest over: next set'); }
}

// ---------- charts ----------
// points: [{x: number (time or index), y, label}] ; drawn at the element's real width
function lineChart(points, { yfmt = v => round(v), color = 'var(--accent)', area = true, xfmt } = {}) {
  const svg = svgEl('svg', { class: 'chart', role: 'img' });
  const draw = () => {
    const W = svg.clientWidth || 320, H = 190, L = 40, R = 10, T = 12, B = 24;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.replaceChildren();
    if (points.length < 2) { const t = svgEl('text', { x: W / 2, y: H / 2, 'text-anchor': 'middle' }); t.textContent = points.length ? 'One data point so far' : 'No data yet'; svg.append(t); return; }
    const xs = points.map(p => p.x), ys = points.map(p => p.y);
    const x0 = Math.min(...xs), x1 = Math.max(...xs); let y0 = Math.min(...ys), y1 = Math.max(...ys);
    const padY = (y1 - y0) * .15 || 1; y0 -= padY; y1 += padY;
    const X = x => L + (x - x0) / (x1 - x0 || 1) * (W - L - R), Y = y => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
    for (let i = 0; i <= 3; i++) {
      const v = y0 + (y1 - y0) * i / 3, y = Y(v);
      svg.append(svgEl('line', { x1: L, x2: W - R, y1: y, y2: y, stroke: 'var(--line)' }));
      const t = svgEl('text', { x: L - 6, y: y + 4, 'text-anchor': 'end' }); t.textContent = yfmt(v); svg.append(t);
    }
    const d = points.map((p, i) => `${i ? 'L' : 'M'}${X(p.x).toFixed(1)} ${Y(p.y).toFixed(1)}`).join('');
    if (area) svg.append(svgEl('path', { d: `${d}L${X(x1)} ${H - B}L${X(x0)} ${H - B}Z`, fill: color, 'fill-opacity': .1 }));
    svg.append(svgEl('path', { d, fill: 'none', stroke: color, 'stroke-width': 2.5, 'stroke-linejoin': 'round' }));
    points.forEach(p => svg.append(svgEl('circle', { cx: X(p.x), cy: Y(p.y), r: 3.5, fill: color })));
    const lab = (p, anchor) => { const t = svgEl('text', { x: X(p.x), y: H - 6, 'text-anchor': anchor }); t.textContent = xfmt ? xfmt(p) : p.label; svg.append(t); };
    lab(points[0], 'start'); lab(points.at(-1), 'end');
  };
  const ro = new ResizeObserver(draw); ro.observe(svg);
  return svg;
}
function barChart(bars, { yfmt = v => round(v) } = {}) {
  const svg = svgEl('svg', { class: 'chart', role: 'img' });
  const draw = () => {
    const W = svg.clientWidth || 320, H = 190, L = 40, T = 12, B = 24, R = 6;
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`); svg.replaceChildren();
    const max = Math.max(1, ...bars.map(b => b.y)), bw = (W - L - R) / bars.length;
    for (let i = 0; i <= 2; i++) { const v = max * i / 2, y = T + (1 - v / max) * (H - T - B); svg.append(svgEl('line', { x1: L, x2: W - R, y1: y, y2: y, stroke: 'var(--line)' })); const t = svgEl('text', { x: L - 6, y: y + 4, 'text-anchor': 'end' }); t.textContent = yfmt(v); svg.append(t); }
    bars.forEach((b, i) => {
      const hgt = b.y / max * (H - T - B);
      svg.append(svgEl('rect', { x: L + i * bw + 3, y: H - B - hgt, width: Math.max(2, bw - 6), height: hgt, rx: 4, fill: i === bars.length - 1 ? 'var(--gold)' : 'var(--accent)' }));
      const step = Math.ceil(bars.length / 5); if (i % step === 0 && (bars.length - 1 - i >= step / 2 || i === bars.length - 1) || (i === bars.length - 1 && (bars.length - 1) % step >= step / 2)) { const t = svgEl('text', { x: L + i * bw + bw / 2, y: H - 6, 'text-anchor': 'middle' }); t.textContent = b.label; svg.append(t); }
    });
  };
  const ro = new ResizeObserver(draw); ro.observe(svg);
  return svg;
}
const weekStart = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };

// ---------- exercise picker ----------
function pickExercise(onPick) {
  let q = '', grp = 'All';
  const list = h('div', { class: 'pick' }), chips = h('div', { class: 'chips', style: 'margin:10px 0' });
  const groups = ['All', ...new Set(exercises().map(e => e.muscle))];
  const draw = () => {
    chips.replaceChildren(...groups.map(g => h('button', { type: 'button', class: 'chip', 'aria-pressed': String(g === grp), onclick: () => { grp = g; draw(); } }, g)));
    const ql = q.toLowerCase();
    const items = exercises().filter(e => (grp === 'All' || e.muscle === grp) && (!ql || e.name.toLowerCase().includes(ql)));
    list.replaceChildren(...items.map(e => h('button', { type: 'button', value: 'ok', onclick: () => { $('#dlg').close(); onPick(e); } }, exThumb(e), h('span', { class: 'nm' }, e.name, h('small', { text: `${e.muscle} · ${e.equipment}` })))),
      q && !items.some(e => e.name.toLowerCase() === ql) ? h('button', { type: 'button', onclick: () => { const e = save('exercise', { id: 'x-' + uid(), name: q.trim(), muscle: grp === 'All' ? 'Other' : grp, equipment: '', custom: true }); $('#dlg').close(); onPick(e); } }, `+ Add “${q.trim()}” as a new exercise`, h('span', { text: 'custom' })) : null);
  };
  const search = h('input', { type: 'search', placeholder: 'Search or type a new exercise', 'aria-label': 'Search exercises', oninput: e => { q = e.target.value; draw(); } });
  draw();
  dialog('Choose exercise', h('div', {}, search, chips, list));
  setTimeout(() => search.focus(), 50);
}

// =====================================================================
// VIEWS
// =====================================================================
const V = {};
const TITLES = { today: 'Today', workout: 'Workout', plan: 'Plan', planedit: 'Edit plan', history: 'Progress', body: 'Body', coach: 'Coach' };
const TAB_OF = { workout: 'today', planedit: 'plan' };

// ----- Today -----
V.today = () => {
  const plan = activePlan(), day = nextDay(plan), act = active(), fin = finished();
  const wk = weekStart(new Date()), thisWeek = fin.filter(w => parseYmd(w.date) >= wk);
  const bw = all('bodyweight').sort((a, b) => b.date.localeCompare(a.date))[0];
  const box = h('div', {});
  if (act) box.append(h('div', { class: 'card hero' }, h('p', { class: 'muted', text: 'Workout in progress' }), h('h2', { text: act.title }), h('p', { class: 'muted', text: `Started ${new Date(act.startedAt).toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })} · ${act.entries.reduce((a, e) => a + doneSets(e).length, 0)} sets done` }),
    h('button', { class: 'b gold wide', onclick: () => { S.wid = act.id; location.hash = 'workout'; } }, 'Resume workout')));
  else if (day) box.append(h('div', { class: 'card hero' }, h('p', { class: 'muted', text: `Next in ${plan.name}` }), h('h2', { text: day.name }),
    day.note ? h('p', { class: 'muted small', text: day.note }) : null,
    day.options?.length > 1
      ? h('div', {}, ...day.options.map((o, k) => h('button', { class: 'b wide ' + (k ? 'ghost' : 'gold'), style: 'margin-bottom:8px;flex-direction:column;align-items:flex-start;height:auto;padding:10px 14px', onclick: () => startWorkout(plan, day, o) },
          h('span', { text: o.label }), h('small', { style: 'font-weight:400;opacity:.8;text-align:left', text: o.items.map(i => exById(i.exId).name).join(' · ') }))),
          h('button', { class: 'b ghost sm', onclick: () => chooseDay(plan) }, 'Other day'))
      : h('div', {}, h('p', { class: 'muted', text: dayItems(day).map(i => exById(i.exId).name).join(' · ') || 'No exercises yet' }),
          h('div', { class: 'row' }, h('button', { class: 'b gold', style: 'flex:1', onclick: () => startWorkout(plan, day) }, `Start ${day.name}`),
            h('button', { class: 'b ghost sm', onclick: () => chooseDay(plan) }, 'Other day')))));
  else box.append(h('div', { class: 'card hero' }, h('h2', { text: 'Ready to train?' }), h('p', { class: 'muted', text: 'Build a plan, let the coach write one, or just log a free workout.' }),
    h('div', { class: 'row' }, h('a', { class: 'b gold', href: '#plan' }, 'Build a plan'), h('a', { class: 'b ghost', href: '#coach' }, 'Ask the coach'))));
  box.append(h('div', { class: 'kpis' },
    h('div', { class: 'kpi' }, h('strong', { text: thisWeek.length }), h('span', { text: 'workouts this week' })),
    h('div', { class: 'kpi' }, h('strong', { text: thisWeek.length ? `${round(thisWeek.reduce((a, w) => a + volume(w), 0) / 1000)}t` : '0' }), h('span', { text: 'volume this week' })),
    h('div', { class: 'kpi' }, h('strong', { text: bw ? fmtW(bw.kg) : '–' }), h('span', { text: 'body weight' }))));
  if (!act) box.append(h('button', { class: 'b ghost wide', style: 'margin-bottom:12px', onclick: () => startWorkout(null, null) }, '+ Empty workout'));
  if (fin.length) {
    box.append(h('h3', { text: 'Recent', style: 'margin-top:8px' }), h('div', { class: 'card list' }, fin.slice(0, 4).map(workoutRow)));
  } else {
    box.append(h('div', { class: 'card empty' }, h('p', { text: 'No workouts logged yet.' }), h('button', { class: 'b ghost sm', onclick: () => { seedSample(); route(); toast('Sample data loaded'); } }, 'Load sample data to explore'), h('p', { class: 'small', style: 'margin-top:8px', text: 'You can clear it later in Body → Settings.' })));
  }
  return box;
};
function chooseOption(plan, day) {
  dialog(day.name, h('div', { class: 'pick' }, day.options.map(o => h('button', { type: 'button', value: 'ok', onclick: () => startWorkout(plan, day, o) },
    h('span', { class: 'nm' }, o.label, h('small', { text: (o.note ? o.note + ' · ' : '') + o.items.map(i => exById(i.exId).name).join(', ') }))))));
}
function chooseDay(plan) {
  dialog('Choose a day', h('div', { class: 'pick' }, plan.days.map(d => h('button', { type: 'button', value: 'ok', onclick: () => setTimeout(() => startWorkout(plan, d)) }, d.name, h('span', { text: d.options?.length > 1 ? `${d.options.length} options` : `${dayItems(d).length} exercises` })))));
}
function workoutRow(w) {
  const d = parseYmd(w.date);
  return h('div', { class: 'it', role: 'button', tabindex: 0, onclick: () => showWorkout(w.id), onkeydown: e => e.key === 'Enter' && showWorkout(w.id) },
    h('div', { class: 'date' }, h('b', { text: d.getDate() }), d.toLocaleDateString('en-GB', { month: 'short' })),
    h('div', { style: 'flex:1' }, h('strong', { text: w.title }), h('div', { class: 'small muted', text: `${w.entries.length} exercises · ${w.entries.reduce((a, e) => a + doneSets(e).length, 0)} sets · ${round(volume(w))} ${unit()}` })),
    h('span', { class: 'muted', text: '›' }));
}
function showWorkout(id) {
  const w = get(id); if (!w) return;
  const prs = prsIn(w);
  const body = h('div', {},
    h('p', { class: 'muted', text: `${fmtDate(w.date, { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })} · ${round(volume(w))} ${unit()} total` }),
    prs.length ? h('p', { class: 'pr', text: '★ ' + prs.join(' · ') }) : null,
    ...w.entries.map(e => h('div', { style: 'margin:14px 0' }, h('h3', { text: exById(e.exId).name }),
      h('table', { class: 'log' }, h('tr', {}, h('th', { text: 'Set' }), h('th', { text: `Weight (${unit()})` }), h('th', { text: 'Reps' }), h('th', { text: 'Est. 1RM' })),
        e.sets.map((s, i) => h('tr', { style: s.done ? '' : 'opacity:.45' }, h('td', { text: i + 1 }), h('td', { text: s.w || '–' }), h('td', { text: s.r || '–' }), h('td', { text: s.done ? round(e1rm(num(s.w), num(s.r))) : 'not done' })))))),
    w.notes ? h('p', { text: 'Notes: ' + w.notes }) : null);
  dialog(w.title, body, [h('button', { class: 'b danger', value: 'd', onclick: () => confirmBox('Delete this workout? This cannot be undone.', 'Delete', () => { remove(w.id); route(); toast('Workout deleted'); }) }, 'Delete'),
    h('button', { class: 'b ghost', value: 'e', onclick: () => { S.wid = w.id; location.hash = 'workout'; } }, 'Edit'), h('button', { class: 'b', value: 'ok' }, 'Done')]);
}

// ----- Workout logger -----
V.workout = () => {
  const w = get(S.wid) || active();
  if (!w) { setTimeout(() => location.hash = 'today'); return h('p', { text: 'No workout open.' }); }
  S.wid = w.id;
  const persist = () => save('workout', w);
  const box = h('div', {});
  const draw = () => {
    box.replaceChildren(
      h('div', { class: 'card' }, h('label', { class: 'f' }, 'Workout name', h('input', { value: w.title, oninput: e => { w.title = e.target.value; persist(); } })),
        h('label', { class: 'f', style: 'margin:0' }, 'Date', h('input', { type: 'date', value: w.date, onchange: e => { w.date = e.target.value || today(); persist(); } }))),
      ...w.entries.map((e, ei) => exerciseBlock(w, e, ei, persist, draw)),
      h('button', { class: 'b ghost wide', style: 'margin-bottom:12px', onclick: () => pickExercise(ex => { const last = lastPerf(ex.id, w.id); w.entries.push({ exId: ex.id, sets: (last?.sets || [{}, {}, {}]).map(s => ({ w: s.w || '', r: s.r || '', done: false })) }); persist(); draw(); }) }, '+ Add exercise'),
      h('div', { class: 'card' }, h('label', { class: 'f', style: 'margin:0' }, 'Notes', h('textarea', { value: w.notes || '', placeholder: 'How did it feel? Sleep, energy, pain…', oninput: e => { w.notes = e.target.value; persist(); } }))),
      h('div', { class: 'row', style: 'margin-bottom:20px' },
        h('button', { class: 'b danger', onclick: () => confirmBox('Discard this workout? Everything logged in it will be deleted.', 'Discard', () => { remove(w.id); $('#timer').hidden = true; location.hash = 'today'; }) }, 'Discard'),
        h('span', { class: 'sp' }),
        h('button', { class: 'b gold', onclick: () => finish(w) }, w.endedAt ? 'Save changes' : 'Finish workout')));
  };
  draw();
  return box;
};
function exerciseBlock(w, e, ei, persist, redraw) {
  const ex = exById(e.exId), last = lastPerf(e.exId, w.id);
  const grid = h('div', { class: 'sets' }, h('span', { class: 'hd', text: 'Set' }), h('span', { class: 'hd', text: unit() }), h('span', { class: 'hd', text: 'Reps' }), h('span', { class: 'hd', text: '✓' }));
  e.sets.forEach((s, si) => {
    const wi = h('input', { inputmode: 'decimal', value: s.w, 'aria-label': `Set ${si + 1} weight`, class: s.done ? 'ok' : '', oninput: ev => { s.w = ev.target.value; persist(); } });
    const ri = h('input', { inputmode: 'numeric', value: s.r, 'aria-label': `Set ${si + 1} reps`, class: s.done ? 'ok' : '', oninput: ev => { s.r = ev.target.value; persist(); } });
    const btn = h('button', { class: 'done' + (s.done ? ' on' : ''), 'aria-label': `Mark set ${si + 1} done`, 'aria-pressed': String(!!s.done), onclick: () => {
      s.done = !s.done; persist(); btn.classList.toggle('on', s.done); btn.setAttribute('aria-pressed', String(s.done)); wi.classList.toggle('ok', s.done); ri.classList.toggle('ok', s.done);
      if (s.done) { startTimer(num(e.rest) || settings().rest); const nxt = e.sets[si + 1]; if (nxt && !nxt.w) nxt.w = s.w; }
    } }, '✓');
    grid.append(h('span', { class: 'n', text: si + 1 }), wi, ri, btn);
  });
  return h('div', { class: 'card exblock' },
    h('div', { class: 'exhead' }, h('button', { class: 'thumbbtn', 'aria-label': `How to do ${ex.name}`, onclick: () => showExercise(ex.id) }, exThumb(ex)), h('h3', { text: ex.name, onclick: () => showExercise(ex.id), style: 'cursor:pointer' }),
      h('button', { class: 'b ghost sm', 'aria-label': 'Move up', disabled: !ei, onclick: () => { [w.entries[ei - 1], w.entries[ei]] = [w.entries[ei], w.entries[ei - 1]]; persist(); redraw(); } }, '↑'),
      h('button', { class: 'b danger sm', 'aria-label': 'Remove exercise', onclick: () => confirmBox(`Remove ${ex.name} from this workout?`, 'Remove', () => { w.entries.splice(ei, 1); persist(); redraw(); }) }, '✕')),
    h('p', { class: 'prev', text: [e.target ? `Plan: ${e.target}` : '', last ? `Last (${fmtDate(last.date, { day: 'numeric', month: 'short' })}): ${last.sets.map(s => s.w ? `${s.w}×${s.r}` : `${s.r} reps`).join(', ')}` : 'First time logging this'].filter(Boolean).join(' · ') }),
    grid,
    h('div', { class: 'row', style: 'margin-top:8px' },
      h('button', { class: 'b ghost sm', onclick: () => { const l = e.sets.at(-1) || {}; e.sets.push({ w: l.w || '', r: l.r || '', done: false }); persist(); redraw(); } }, '+ Set'),
      e.sets.length > 1 ? h('button', { class: 'b ghost sm', onclick: () => { e.sets.pop(); persist(); redraw(); } }, '− Set') : null));
}
function finish(w) {
  const wasNew = !w.endedAt;
  w.endedAt = w.endedAt || new Date().toISOString(); save('workout', w); $('#timer').hidden = true; clearInterval(tInt);
  const prs = prsIn(w), mins = Math.round((new Date(w.endedAt) - new Date(w.startedAt)) / 60000);
  location.hash = 'today';
  if (wasNew) dialog('Workout saved', h('div', {},
    h('div', { class: 'kpis' }, h('div', { class: 'kpi' }, h('strong', { text: w.entries.reduce((a, e) => a + doneSets(e).length, 0) }), h('span', { text: 'sets' })),
      h('div', { class: 'kpi' }, h('strong', { text: round(volume(w)) }), h('span', { text: `${unit()} lifted` })), h('div', { class: 'kpi' }, h('strong', { text: mins > 0 && mins < 600 ? mins : '–' }), h('span', { text: 'minutes' }))),
    prs.length ? h('div', {}, h('h3', { text: 'New records' }), ...prs.map(p => h('p', { class: 'pr', text: '★ ' + p }))) : h('p', { class: 'muted', text: 'Logged. Keep it consistent and the records will come.' })),
    [h('button', { class: 'b', value: 'ok' }, 'Nice')]);
  else toast('Changes saved');
}

// ----- Plan -----
const target = i => `${i.sets}×${i.reps}${i.weight ? ' @ ' + i.weight : ''}`;
function planRow(i) {
  const ex = exById(i.exId);
  return h('button', { type: 'button', class: 'ex', onclick: () => showExercise(i.exId), 'aria-label': `${ex.name}, ${target(i)}. Show how it is done` },
    exThumb(ex), h('span', { class: 'nm' }, h('b', { text: ex.name }), i.note ? h('small', { text: i.note }) : null), h('span', { class: 'tg', text: target(i) }));
}
V.plan = () => {
  const plans = all('plan'), cur = activePlan();
  const box = h('div', {});
  if (!plans.length) {
    box.append(h('div', { class: 'card empty' }, h('h2', { text: 'No plan yet' }), h('p', { text: 'Build one day by day, or have the coach draft one from your goal.' }),
      h('div', { class: 'row', style: 'justify-content:center' }, h('button', { class: 'b', onclick: newPlan }, 'Build a plan'), h('a', { class: 'b ghost', href: '#coach' }, 'Generate with AI'))));
    return box;
  }
  box.append(h('div', { class: 'chips', style: 'margin-bottom:12px' }, plans.map(p => h('button', { class: 'chip', 'aria-pressed': String(p.id === cur?.id), onclick: () => { setSettings({ activePlan: p.id }); route(); } }, p.name)),
    h('button', { class: 'chip', onclick: newPlan }, '+ New')));
  box.append(h('div', { class: 'row', style: 'margin-bottom:6px' }, h('div', { style: 'flex:1' }, h('h2', { text: cur.name }), h('p', { class: 'muted small', style: 'margin:0', text: `${cur.days.length} days · ${cur.days.reduce((a, d) => a + dayItems(d).length, 0)} exercises · ${cur.days.reduce((a, d) => a + dayItems(d).reduce((b, i) => b + num(i.sets), 0), 0)} sets per cycle${cur.id === settings().activePlan ? ' · active' : ''}` })),
    h('button', { class: 'b ghost sm', onclick: () => { S.plan = cur.id; location.hash = 'planedit'; } }, 'Edit')));
  if (cur.notes) box.append(h('p', { class: 'muted small', text: cur.notes }));
  if (cur.image) box.append(h('button', { class: 'card planimg', onclick: () => dialog(cur.name, h('img', { src: cur.image, alt: `Original plan: ${cur.name}`, style: 'width:100%;border-radius:12px' })) }, h('img', { src: cur.image, alt: '' }), h('span', {}, h('strong', { text: 'Original plan' }), h('small', { text: 'Tap to view the full image' }))));
  // muscle balance across the cycle
  const sets = {}; cur.days.forEach(d => dayItems(d).forEach(i => { const m = exById(i.exId).muscle; sets[m] = (sets[m] || 0) + num(i.sets); }));
  const maxS = Math.max(1, ...Object.values(sets));
  const nd = nextDay(cur);
  box.append(h('div', { class: 'week', style: 'margin:12px 0' }, cur.days.map(d => h('div', { class: 'card day' },
    h('div', { class: 'row' }, h('h3', { text: d.name, style: 'flex:1;margin:0' }), d.id === nd?.id ? h('span', { class: 'pr', text: 'NEXT' }) : null),
    d.note ? h('p', { class: 'small muted', style: 'margin:2px 0 4px', text: d.note }) : null,
    ...(d.options?.length > 1
      ? d.options.map((o, k) => h('div', { class: 'opt' + (k ? '' : ' first') }, h('div', { class: 'row' }, h('strong', { class: 'olabel', text: o.label, style: 'flex:1' }), h('button', { class: 'b ghost sm', onclick: () => startWorkout(cur, d, o) }, 'Start')),
          o.note ? h('p', { class: 'small muted', style: 'margin:0 0 4px', text: o.note }) : null, ...o.items.map(i => planRow(i))))
      : [...dayItems(d).map(i => planRow(i)), dayItems(d).length ? null : h('p', { class: 'muted small', text: 'Rest or empty day' }),
        h('button', { class: 'b ghost sm', style: 'margin-top:10px', onclick: () => startWorkout(cur, d) }, 'Start this day')])))));
  box.append(h('div', { class: 'card' }, h('h3', { text: 'Weekly sets by muscle' }), cur.days.some(d => d.options?.length > 1) ? h('p', { class: 'small muted', style: 'margin-top:-4px', text: 'Days with options count their first option.' }) : null,
    ...Object.entries(sets).sort((a, b) => b[1] - a[1]).map(([m, n]) => h('div', { style: 'display:grid;grid-template-columns:90px 1fr 32px;gap:8px;align-items:center;margin:6px 0;font-size:14px' },
      h('span', { text: m }), h('div', { style: 'height:10px;border-radius:5px;background:var(--soft)' }, h('div', { style: `height:10px;border-radius:5px;background:var(--accent);width:${n / maxS * 100}%` })), h('b', { text: n })))));
  box.append(h('div', { class: 'row' }, h('a', { class: 'b ghost', href: '#coach', onclick: () => { S.coachMode = 'adjust'; } }, 'Adjust with AI'),
    cur.id !== settings().activePlan ? h('button', { class: 'b ghost', onclick: () => { setSettings({ activePlan: cur.id }); route(); toast('Active plan set'); } }, 'Make active') : null));
  return box;
};
function newPlan() {
  const p = save('plan', { name: 'My plan', notes: '', days: [{ id: uid(), name: 'Day 1', items: [] }] });
  if (!settings().activePlan) setSettings({ activePlan: p.id });
  S.plan = p.id; location.hash = 'planedit';
}
V.planedit = () => {
  const p = get(S.plan) || activePlan();
  if (!p) { setTimeout(() => location.hash = 'plan'); return h('p', {}); }
  const persist = () => save('plan', p);
  const box = h('div', {});
  const draw = () => box.replaceChildren(
    h('div', { class: 'card' }, h('label', { class: 'f' }, 'Plan name', h('input', { value: p.name, oninput: e => { p.name = e.target.value; persist(); } })),
      h('label', { class: 'f' }, 'Notes (goal, progression rule)', h('textarea', { value: p.notes || '', placeholder: 'e.g. Add 2.5 kg when all sets reach the top of the rep range', oninput: e => { p.notes = e.target.value; persist(); } })),
      h('div', { class: 'row' }, p.image ? h('img', { src: p.image, alt: 'Plan image', style: 'width:56px;height:72px;object-fit:cover;border-radius:8px' }) : null,
        h('span', { class: 'small muted', style: 'flex:1', text: p.image ? 'Reference image attached' : 'Attach a screenshot or photo of the plan for reference' }),
        h('input', { type: 'file', accept: 'image/*', hidden: true, id: 'pimg', onchange: async e => { const f = e.target.files[0]; if (!f) return; const img = await createImageBitmap(f); const sc = Math.min(1, 1200 / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * sc); c.height = Math.round(img.height * sc); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); p.image = c.toDataURL('image/jpeg', .8); persist(); draw(); } }),
        h('button', { class: 'b ghost sm', onclick: () => $('#pimg').click() }, p.image ? 'Replace' : 'Attach image'),
        p.image ? h('button', { class: 'b danger sm', onclick: () => { delete p.image; persist(); draw(); } }, 'Remove') : null)),
    ...p.days.map((d, di) => h('div', { class: 'card day' },
      h('div', { class: 'row', style: 'margin-bottom:8px' }, h('input', { value: d.name, 'aria-label': 'Day name', style: 'flex:1;font-weight:700', oninput: e => { d.name = e.target.value; persist(); } }),
        h('button', { class: 'b ghost sm', 'aria-label': 'Move day up', disabled: !di, onclick: () => { [p.days[di - 1], p.days[di]] = [p.days[di], p.days[di - 1]]; persist(); draw(); } }, '↑'),
        h('button', { class: 'b danger sm', 'aria-label': 'Delete day', onclick: () => confirmBox(`Delete ${d.name}?`, 'Delete', () => { p.days.splice(di, 1); persist(); draw(); }) }, '✕')),
      h('input', { value: d.note || '', placeholder: 'Day note (e.g. fasted until sunset)', 'aria-label': 'Day note', style: 'font-size:14px;margin-bottom:4px', oninput: e => { d.note = e.target.value; persist(); } }),
      ...(d.options?.length ? d.options.map((o, oi) => h('div', { class: 'opt' + (oi ? '' : ' first') },
          h('div', { class: 'row' }, h('input', { value: o.label, 'aria-label': 'Option name', placeholder: 'Option name', style: 'flex:1;font-weight:600', oninput: e => { o.label = e.target.value; persist(); } }),
            h('button', { class: 'b danger sm', 'aria-label': 'Delete option', onclick: () => confirmBox(`Delete the option “${o.label}”?`, 'Delete', () => { d.options.splice(oi, 1); if (d.options.length === 1) { d.items = d.options[0].items; delete d.options; } persist(); draw(); }) }, '✕')),
          h('input', { value: o.note || '', placeholder: 'When to choose it', 'aria-label': 'Option note', style: 'font-size:14px;margin-top:6px', oninput: e => { o.note = e.target.value; persist(); } }),
          ...itemsEditor(o.items)))
        : itemsEditor(d.items = d.items || [])),
      h('button', { class: 'b ghost sm', style: 'margin-top:8px;margin-left:6px', onclick: () => { if (!d.options?.length) d.options = [{ id: uid(), label: 'Option A', note: '', items: d.items || [] }]; d.options.push({ id: uid(), label: `Option ${String.fromCharCode(65 + d.options.length)}`, note: '', items: [] }); d.items = []; persist(); draw(); } }, '+ Alternative'))),
    h('div', { class: 'row', style: 'margin-bottom:20px' },
      h('button', { class: 'b ghost', onclick: () => { p.days.push({ id: uid(), name: `Day ${p.days.length + 1}`, items: [] }); persist(); draw(); } }, '+ Add day'),
      h('button', { class: 'b danger', onclick: () => confirmBox(`Delete the plan “${p.name}”? Logged workouts are kept.`, 'Delete plan', () => { remove(p.id); if (settings().activePlan === p.id) setSettings({ activePlan: all('plan')[0]?.id || null }); location.hash = 'plan'; }) }, 'Delete plan'),
      h('span', { class: 'sp' }), h('a', { class: 'b', href: '#plan' }, 'Done')));
  const itemsEditor = items => [
      ...items.map((it, ii) => h('div', { style: 'border-top:1px solid var(--line);padding:10px 0' },
        h('div', { class: 'row' }, exThumb(exById(it.exId)), h('strong', { text: exById(it.exId).name, style: 'flex:1', role: 'button', tabindex: 0, onclick: () => showExercise(it.exId) }),
          h('button', { class: 'b ghost sm', 'aria-label': 'Move up', disabled: !ii, onclick: () => { [items[ii - 1], items[ii]] = [items[ii], items[ii - 1]]; persist(); draw(); } }, '↑'),
          h('button', { class: 'b danger sm', 'aria-label': 'Remove', onclick: () => { items.splice(ii, 1); persist(); draw(); } }, '✕')),
        h('div', { style: 'display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:6px;margin-top:6px' },
          ...[['sets', 'Sets', 'numeric'], ['reps', 'Reps', 'text'], ['weight', `Weight`, 'decimal'], ['rest', 'Rest s', 'numeric']].map(([k, l, im]) =>
            h('label', { class: 'f', style: 'margin:0' }, l, h('input', { value: it[k] ?? '', inputmode: im, oninput: e => { it[k] = e.target.value; persist(); } })))),
        h('input', { value: it.note || '', placeholder: 'Note (e.g. light, or push-ups)', 'aria-label': 'Exercise note', style: 'margin-top:6px;font-size:14px', oninput: e => { it.note = e.target.value; persist(); } }))),
      h('button', { class: 'b ghost sm', style: 'margin-top:8px', onclick: () => pickExercise(ex => { items.push({ exId: ex.id, sets: 3, reps: '8-12', weight: '', rest: 90 }); persist(); draw(); }) }, '+ Exercise')];
  draw();
  return box;
};

// ----- Progress -----
V.history = () => {
  const box = h('div', {});
  const tabs = [['overview', 'Overview'], ['exercises', 'Exercises'], ['log', 'Log']];
  box.append(h('div', { class: 'chips', style: 'margin-bottom:12px' }, tabs.map(([k, l]) => h('button', { class: 'chip', 'aria-pressed': String(S.tab === k), onclick: () => { S.tab = k; route(); } }, l))));
  const fin = finished();
  if (!fin.length) { box.append(h('div', { class: 'card empty' }, h('p', { text: 'Log a workout and your charts appear here.' }))); return box; }
  if (S.tab === 'overview') {
    // heatmap: last 18 weeks, Monday-first columns
    const days = new Map(); fin.forEach(w => days.set(w.date, (days.get(w.date) || 0) + 1));
    const start = weekStart(new Date()); start.setDate(start.getDate() - 7 * 17);
    const cells = []; for (let i = 0; i < 18 * 7; i++) { const d = new Date(start); d.setDate(start.getDate() + i); const k = ymd(d); cells.push(h('i', { class: (days.get(k) ? (days.get(k) > 1 ? 'l2' : 'l1') : '') + (k === today() ? ' t' : ''), title: k })); }
    const weeks = []; for (let i = 11; i >= 0; i--) { const s = weekStart(new Date()); s.setDate(s.getDate() - 7 * i); const e = new Date(s); e.setDate(s.getDate() + 7); weeks.push({ label: s.toLocaleDateString('en-GB', { day: 'numeric', month: 'short' }), y: fin.filter(w => { const d = parseYmd(w.date); return d >= s && d < e; }).reduce((a, w) => a + volume(w), 0) }); }
    const streak = (() => { let n = 0; const s = weekStart(new Date()); for (;;) { const e = new Date(s); e.setDate(s.getDate() + 7); if (fin.some(w => { const d = parseYmd(w.date); return d >= s && d < e; })) { n++; s.setDate(s.getDate() - 7); } else break; } return n; })();
    box.append(h('div', { class: 'kpis' }, h('div', { class: 'kpi' }, h('strong', { text: fin.length }), h('span', { text: 'workouts logged' })),
      h('div', { class: 'kpi' }, h('strong', { text: streak }), h('span', { text: 'week streak' })),
      h('div', { class: 'kpi' }, h('strong', { text: fin.reduce((a, w) => a + w.entries.reduce((b, e) => b + doneSets(e).length, 0), 0) }), h('span', { text: 'sets in total' }))),
      h('div', { class: 'card' }, h('h3', { text: 'Training days, last 18 weeks' }), h('div', { class: 'heat' }, cells)),
      h('div', { class: 'card' }, h('h3', { text: `Weekly volume (${unit()} × reps)` }), barChart(weeks, { yfmt: v => v >= 1000 ? round(v / 1000) + 'k' : round(v, 0) })));
    // top lifts
    const counts = {}; fin.forEach(w => w.entries.forEach(e => { if (doneSets(e).length) counts[e.exId] = (counts[e.exId] || 0) + 1; }));
    const top = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 6);
    box.append(h('div', { class: 'card' }, h('h3', { text: 'Main lifts: best estimated 1RM' }),
      h('table', { class: 'log' }, h('tr', {}, h('th', { text: 'Exercise' }), h('th', { text: 'Best' }), h('th', { text: 'Change, first → latest' })),
        top.map(([id]) => { const hs = exHistory(id); const best = Math.max(...hs.map(x => x.e1)); const ch = hs.at(-1).e1 - hs[0].e1;
          return h('tr', { style: 'cursor:pointer', onclick: () => { S.tab = 'exercises'; S.exSel = id; route(); } }, h('td', { text: exById(id).name }), h('td', { text: fmtW(best) }), h('td', { style: `color:${ch >= 0 ? 'var(--good)' : 'var(--hl)'}`, text: `${ch >= 0 ? '+' : ''}${round(ch)} ${unit()}` })); }))));
  }
  if (S.tab === 'exercises') {
    const used = [...new Set(fin.flatMap(w => w.entries.filter(e => doneSets(e).length).map(e => e.exId)))];
    if (!S.exSel || !used.includes(S.exSel)) S.exSel = used[0];
    const hs = exHistory(S.exSel), ex = exById(S.exSel);
    const sel = h('select', { 'aria-label': 'Exercise', onchange: e => { S.exSel = e.target.value; route(); } }, used.map(id => h('option', { value: id, selected: id === S.exSel, text: exById(id).name })));
    const best = hs.reduce((a, x) => x.e1 > a.e1 ? x : a, hs[0]), heaviest = hs.reduce((a, x) => x.top > a.top ? x : a, hs[0]);
    const pts = k => hs.map(x => ({ x: parseYmd(x.date).getTime(), y: x[k], label: fmtDate(x.date, { day: 'numeric', month: 'short' }) }));
    box.append(h('div', { class: 'row' }, h('button', { class: 'thumbbtn', 'aria-label': `How to do ${ex.name}`, onclick: () => showExercise(ex.id) }, exThumb(ex)), h('div', { style: 'flex:1' }, sel)),
      h('div', { class: 'kpis' }, h('div', { class: 'kpi' }, h('strong', { text: fmtW(best.e1) }), h('span', { text: 'best est. 1RM' })),
        h('div', { class: 'kpi' }, h('strong', { text: fmtW(heaviest.top) }), h('span', { text: 'heaviest set' })), h('div', { class: 'kpi' }, h('strong', { text: hs.length }), h('span', { text: 'sessions' }))),
      h('div', { class: 'card' }, h('h3', { text: `${ex.name}: estimated 1RM` }), lineChart(pts('e1'))),
      h('div', { class: 'card' }, h('h3', { text: 'Heaviest set per session' }), lineChart(pts('top'), { color: 'var(--gold)' })),
      h('div', { class: 'card' }, h('h3', { text: 'Every set' }), h('table', { class: 'log' }, h('tr', {}, h('th', { text: 'Date' }), h('th', { text: `Sets (${unit()} × reps)` }), h('th', { text: 'Volume' })),
        hs.slice().reverse().map(x => h('tr', { style: 'cursor:pointer', onclick: () => showWorkout(x.wid) }, h('td', { text: fmtDate(x.date, { day: 'numeric', month: 'short', year: '2-digit' }) }), h('td', { text: x.sets.map(s => `${s.w}×${s.r}`).join(', ') }), h('td', { text: round(x.vol, 0) }))))));
  }
  if (S.tab === 'log') box.append(h('div', { class: 'card list' }, fin.map(workoutRow)));
  return box;
};

// ----- Body: weight, photos, settings -----
const TAGS = ['Front', 'Back', 'Side', 'Arms', 'Chest', 'Legs', 'Other'];
V.body = () => {
  const box = h('div', {});
  const bws = all('bodyweight').sort((a, b) => a.date.localeCompare(b.date));
  const kgIn = h('input', { inputmode: 'decimal', placeholder: bws.at(-1)?.kg ? String(bws.at(-1).kg) : 'e.g. 78.4', 'aria-label': `Body weight in ${unit()}` });
  const dIn = h('input', { type: 'date', value: today(), 'aria-label': 'Date' });
  box.append(h('div', { class: 'card' }, h('h3', { text: 'Body weight' }),
    h('div', { style: 'display:grid;grid-template-columns:1fr 1fr auto;gap:8px' }, kgIn, dIn, h('button', { class: 'b', onclick: () => {
      const v = num(kgIn.value); if (!v) return toast('Enter your weight');
      const ex = all('bodyweight').find(b => b.date === dIn.value);
      save('bodyweight', { ...(ex || {}), date: dIn.value, kg: v }); toast('Weight saved'); route();
    } }, 'Save')),
    bws.length ? h('div', {}, h('div', { class: 'row small muted', style: 'margin-top:10px' },
      `Latest ${fmtW(bws.at(-1).kg)}`, bws.length > 1 ? ` · ${bws.at(-1).kg - bws[0].kg >= 0 ? '+' : ''}${round(bws.at(-1).kg - bws[0].kg)} ${unit()} since ${fmtDate(bws[0].date, { day: 'numeric', month: 'short' })}` : ''),
      lineChart(bws.map(b => ({ x: parseYmd(b.date).getTime(), y: b.kg, label: fmtDate(b.date, { day: 'numeric', month: 'short' }) })), { color: 'var(--hl)' }),
      h('details', {}, h('summary', { class: 'small muted', text: 'All entries' }), h('table', { class: 'log' }, bws.slice().reverse().map(b => h('tr', {}, h('td', { text: fmtDate(b.date) }), h('td', { text: fmtW(b.kg) }), h('td', {}, h('button', { class: 'b danger sm', onclick: () => { remove(b.id); route(); } }, 'Delete'))))))) : null));
  // photos
  const photos = all('photo').sort((a, b) => b.date.localeCompare(a.date));
  const fileIn = h('input', { type: 'file', accept: 'image/*', hidden: true, multiple: true, onchange: e => addPhotos([...e.target.files]) });
  S.photoTag = S.photoTag || 'All';
  const shown = photos.filter(p => S.photoTag === 'All' || p.tag === S.photoTag);
  box.append(h('div', { class: 'card' }, h('div', { class: 'row' }, h('h3', { text: 'Progress photos', style: 'flex:1;margin:0' }), fileIn, h('button', { class: 'b sm', onclick: () => fileIn.click() }, '+ Add photos')),
    h('p', { class: 'small muted', style: 'margin:6px 0 10px', text: 'Private: stored on this phone and in your own Cloudflare storage. Tap two photos to compare them.' }),
    photos.length ? h('div', { class: 'chips', style: 'margin-bottom:10px' }, ['All', ...TAGS].map(t => h('button', { class: 'chip', 'aria-pressed': String(S.photoTag === t), onclick: () => { S.photoTag = t; route(); } }, t))) : null,
    shown.length ? h('div', { class: 'photos' }, shown.map(p => h('button', { class: S.photoSel.includes(p.id) ? 'sel' : '', 'aria-label': `${p.tag} photo ${p.date}`, onclick: () => tapPhoto(p) }, h('img', { src: p.thumb, alt: '' }), h('span', { text: `${fmtDate(p.date, { day: 'numeric', month: 'short' })} · ${p.tag}` }))))
      : h('p', { class: 'empty', text: 'No photos yet. Take them in the same spot and light each time for fair comparisons.' })));
  // settings
  const st = settings();
  box.append(h('div', { class: 'card' }, h('h3', { text: 'Settings' }),
    h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px' },
      h('label', { class: 'f' }, 'Unit', h('select', { onchange: e => { setSettings({ unit: e.target.value }); route(); } }, ['kg', 'lb'].map(u => h('option', { value: u, selected: st.unit === u, text: u })))),
      h('label', { class: 'f' }, 'Default rest (seconds)', h('input', { inputmode: 'numeric', value: st.rest, onchange: e => setSettings({ rest: num(e.target.value) || 90 }) }))),
    h('p', { class: 'small muted', text: S.api ? 'Sync is on: your data is backed up to your Cloudflare account.' : 'Sync is off: data is kept on this device only. It turns on when the app runs at gym.ezzini.me.' }),
    h('div', { class: 'row' }, h('button', { class: 'b ghost sm', onclick: exportData }, 'Export data (JSON)'),
      h('button', { class: 'b danger sm', onclick: () => confirmBox('Delete ALL workouts, plans, weights and photos on this device? Synced copies are deleted too.', 'Delete everything', () => { for (const r of S.rec.values()) if (!r.del) remove(r.id); route(); toast('All data deleted'); }) }, 'Delete all data'))));
  return box;
};
async function addPhotos(files) {
  for (const f of files) {
    try {
      const img = await createImageBitmap(f);
      const scale = (max) => { const s = Math.min(1, max / Math.max(img.width, img.height)); const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s); c.getContext('2d').drawImage(img, 0, 0, c.width, c.height); return c; };
      const big = await new Promise(r => scale(1600).toBlob(r, 'image/jpeg', .85));
      const thumb = scale(360).toDataURL('image/jpeg', .7);
      const id = 'ph-' + uid();
      await putBlob(id, big);
      const d = f.lastModified ? ymd(new Date(f.lastModified)) : today();
      save('photo', { id, date: d > today() ? today() : d, tag: 'Front', note: '', thumb, uploaded: false });
    } catch { toast('Could not read one of the images'); }
  }
  route(); toast('Photos added. Tap one to set its tag and date.');
}
async function tapPhoto(p) {
  if (S.photoSel.length === 1 && S.photoSel[0] !== p.id) {
    const a = get(S.photoSel[0]); S.photoSel = []; route();
    const [ba, bb] = await Promise.all([getBlob(a.id), getBlob(p.id)]);
    const [x, y] = [a, p].sort((m, n) => m.date.localeCompare(n.date));
    const src = (rec, b) => b ? URL.createObjectURL(b) : rec.thumb;
    const days = Math.round((parseYmd(y.date) - parseYmd(x.date)) / 864e5);
    return dialog('Compare', h('div', {}, h('div', { class: 'compare' }, h('img', { src: src(x, x === a ? ba : bb), alt: 'Earlier photo' }), h('img', { src: src(y, y === a ? ba : bb), alt: 'Later photo' })),
      h('div', { class: 'compare small muted', style: 'margin-top:6px' }, h('span', { text: `${fmtDate(x.date)} · ${x.tag}` }), h('span', { text: `${fmtDate(y.date)} · ${y.tag} · ${days} days later` }))));
  }
  const b = await getBlob(p.id);
  const tagSel = h('select', { onchange: e => { p.tag = e.target.value; save('photo', p); } }, TAGS.map(t => h('option', { value: t, selected: p.tag === t, text: t })));
  dialog(fmtDate(p.date), h('div', {}, h('img', { src: b ? URL.createObjectURL(b) : p.thumb, alt: `${p.tag} progress photo`, style: 'width:100%;border-radius:12px' }),
    h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-top:10px' }, h('label', { class: 'f' }, 'Body part', tagSel),
      h('label', { class: 'f' }, 'Date', h('input', { type: 'date', value: p.date, onchange: e => { p.date = e.target.value; save('photo', p); } }))),
    h('label', { class: 'f' }, 'Note', h('input', { value: p.note || '', oninput: e => { p.note = e.target.value; save('photo', p); } }))),
    [h('button', { class: 'b danger', value: 'd', onclick: () => confirmBox('Delete this photo?', 'Delete', () => { remove(p.id); route(); }) }, 'Delete'),
      h('button', { class: 'b ghost', value: 'c', onclick: () => { S.photoSel = [p.id]; route(); toast('Now tap a second photo to compare'); } }, 'Compare…'),
      h('button', { class: 'b', value: 'ok', onclick: () => route() }, 'Done')]);
}
function exportData() {
  const data = { exported: new Date().toISOString(), records: [...S.rec.values()].filter(r => !r.del).map(({ dirty, ...r }) => r) };
  const blob = new Blob([JSON.stringify(data, null, 1)], { type: 'application/json' });
  const a = h('a', { href: URL.createObjectURL(blob), download: `gym-export-${today()}.json` }); document.body.append(a); a.click(); a.remove();
  toast('Export started (photos are not included)');
}

// ----- Coach (AI) -----
function summary() {
  const plan = activePlan(), fin = finished(), since = new Date(); since.setDate(since.getDate() - 56);
  const recent = fin.filter(w => parseYmd(w.date) >= since);
  const ids = [...new Set(recent.flatMap(w => w.entries.map(e => e.exId)))];
  const lifts = ids.map(id => { const hs = exHistory(id).filter(x => parseYmd(x.date) >= since); if (!hs.length) return null;
    return `${exById(id).name}: ${hs.length} sessions; first ${hs[0].date} ${hs[0].sets.map(s => `${s.w}x${s.r}`).join(', ')}; latest ${hs.at(-1).date} ${hs.at(-1).sets.map(s => `${s.w}x${s.r}`).join(', ')}; est 1RM ${round(hs[0].e1)} -> ${round(hs.at(-1).e1)} ${unit()}`; }).filter(Boolean);
  const bws = all('bodyweight').sort((a, b) => a.date.localeCompare(b.date)).filter(b => parseYmd(b.date) >= since);
  return [
    `Unit: ${unit()}. Today: ${today()}.`,
    plan ? `Active plan "${plan.name}": ` + plan.days.map(d => `${d.name} = ${opts(d).map(o => (o.label ? `[${o.label}] ` : '') + o.items.map(i => `${exById(i.exId).name} ${i.sets}x${i.reps}${i.weight ? '@' + i.weight : ''}`).join('; ')).join(' OR ')}`).join(' | ') + (plan.notes ? ` Notes: ${plan.notes}` : '') : 'No active plan.',
    `Workouts in last 8 weeks: ${recent.length} (${round(recent.length / 8)} per week).`,
    lifts.length ? 'Lifts:\n' + lifts.join('\n') : 'No lifts logged recently.',
    bws.length ? `Body weight: ${bws[0].kg} on ${bws[0].date} → ${bws.at(-1).kg} on ${bws.at(-1).date}.` : 'No body weight logged.',
    recent.slice(0, 5).map(w => w.notes ? `Note ${w.date}: ${w.notes}` : '').filter(Boolean).join('\n')
  ].filter(Boolean).join('\n').slice(0, 6000);
}
async function askAI(task, prompt) {
  if (!S.api) throw new Error('offline');
  const r = await fetch('api/ai', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ task, prompt, context: summary(), exercises: exercises().map(e => e.name) }) });
  if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || r.status);
  return r.json();
}
function planFromAI(j) {
  return { name: j.name || 'AI plan', notes: j.notes || '', ai: true,
    days: (j.days || []).map(d => ({ id: uid(), name: d.name || 'Day', note: d.note || '', items: (d.items || d.exercises || []).map(i => ({ exId: exByName(i.exercise || i.name || 'Exercise').id, sets: i.sets || 3, reps: String(i.reps || '8-12'), weight: i.weight ? String(i.weight) : '', rest: i.rest || 90 })) })) };
}
V.coach = () => {
  const box = h('div', {});
  const out = h('div', {}, S.coach.map(m => h('div', { class: 'msg ' + m.role }, m.text, m.plan ? planPreview(m.plan) : null)));
  const busy = h('p', { class: 'muted', hidden: true, text: 'Thinking…' });
  const run = async (task, prompt, label) => {
    S.coach.push({ role: 'me', text: label || prompt }); busy.hidden = false; out.append(h('div', { class: 'msg me', text: label || prompt }));
    try {
      const res = await askAI(task, prompt);
      const m = { role: 'ai', text: res.text || '', plan: res.plan ? planFromAI(res.plan) : null };
      S.coach.push(m); out.append(h('div', { class: 'msg ai' }, m.text, m.plan ? planPreview(m.plan) : null));
    } catch (e) {
      const t = String(e.message) === 'offline' ? 'The coach needs the online backend. It works once the app runs at gym.ezzini.me with Workers AI enabled (see README).' : `The coach could not answer (${e.message}). Try again in a moment.`;
      S.coach.push({ role: 'ai', text: t }); out.append(h('div', { class: 'msg ai', text: t }));
    }
    busy.hidden = true; out.lastChild.scrollIntoView({ behavior: 'smooth', block: 'start' });
  };
  // generator form
  const f = { goal: 'Build muscle', days: '4', mins: '60', level: 'Intermediate', equip: 'Full gym', extra: '' };
  const sel = (k, opts, l) => h('label', { class: 'f' }, l, h('select', { onchange: e => f[k] = e.target.value }, opts.map(o => h('option', { value: o, selected: f[k] === o, text: o }))));
  box.append(!S.api ? h('div', { class: 'card', style: 'border-color:var(--gold)' }, h('p', { class: 'small', style: 'margin:0', text: 'Preview mode: the AI coach answers once the app is deployed with its backend. Everything else works offline.' })) : null,
    h('details', { class: 'card', open: S.coachMode !== 'adjust' }, h('summary', {}, h('strong', { text: 'Generate a plan' })),
      h('div', { style: 'display:grid;grid-template-columns:1fr 1fr;gap:0 8px;margin-top:10px' },
        sel('goal', ['Build muscle', 'Get stronger', 'Lose fat', 'General fitness', 'Strength + hypertrophy'], 'Goal'), sel('days', ['2', '3', '4', '5', '6'], 'Days per week'),
        sel('mins', ['30', '45', '60', '75', '90'], 'Minutes per session'), sel('level', ['Beginner', 'Intermediate', 'Advanced'], 'Experience'),
        sel('equip', ['Full gym', 'Dumbbells only', 'Home gym (barbell + rack)', 'Bodyweight only'], 'Equipment')),
      h('label', { class: 'f' }, 'Anything else', h('textarea', { placeholder: 'Injuries, weak points, favourite lifts, schedule…', oninput: e => f.extra = e.target.value })),
      h('button', { class: 'b wide', onclick: () => run('plan', `Create a ${f.days}-day-per-week plan. Goal: ${f.goal}. Session length: ${f.mins} minutes. Experience: ${f.level}. Equipment: ${f.equip}. ${f.extra}`, `New plan: ${f.goal}, ${f.days} days/week, ${f.mins} min, ${f.level}, ${f.equip}${f.extra ? '. ' + f.extra : ''}`) }, 'Generate plan')),
    h('div', { class: 'card' }, h('strong', { text: 'Adjust or review' }),
      h('div', { class: 'row', style: 'margin-top:10px' },
        h('button', { class: 'b ghost sm', onclick: () => run('review', 'Review my training over the last 8 weeks: consistency, progress on each lift, stalls, body weight trend, and 3 concrete changes for next week.', 'Review my progress') }, 'Review my progress'),
        h('button', { class: 'b ghost sm', onclick: () => run('adjust', 'Adjust my active plan based on my recent progress: progress the weights where I hit my reps, change exercises that stalled.', 'Update my plan from my progress') }, 'Update plan from progress'))),
    out, busy,
    h('div', { class: 'card', style: 'position:sticky;bottom:calc(76px + env(safe-area-inset-bottom))' },
      h('div', { class: 'row' }, h('input', { id: 'ask', placeholder: 'Ask the coach, or say how to change the plan…', style: 'flex:1', onkeydown: e => { if (e.key === 'Enter' && e.target.value.trim()) { const v = e.target.value.trim(); e.target.value = ''; run(/plan|swap|replace|change|add|remove/i.test(v) ? 'adjust' : 'ask', v); } } }),
        h('button', { class: 'b', onclick: () => { const i = $('#ask'); const v = i.value.trim(); if (v) { i.value = ''; run(/plan|swap|replace|change|add|remove/i.test(v) ? 'adjust' : 'ask', v); } } }, 'Send'))));
  S.coachMode = null;
  return box;
};
function planPreview(p) {
  return h('div', { style: 'margin-top:10px;white-space:normal' }, h('div', { class: 'week' }, p.days.map(d => h('div', { class: 'card day', style: 'margin:0' }, h('h3', { text: d.name }),
    ...dayItems(d).map(i => planRow(i))))),
    h('div', { class: 'row', style: 'margin-top:10px' }, h('button', { class: 'b gold sm', onclick: e => { const saved = save('plan', JSON.parse(JSON.stringify(p))); setSettings({ activePlan: saved.id }); e.target.disabled = true; e.target.textContent = 'Saved as active plan'; toast('Plan saved'); } }, 'Use this plan'),
      h('button', { class: 'b ghost sm', onclick: e => { save('plan', JSON.parse(JSON.stringify(p))); e.target.disabled = true; e.target.textContent = 'Saved'; } }, 'Save without activating')));
}

// ---------- your plan: 7-day chest, arms and V-taper (added once) ----------
const VT_ID = 'plan-vtaper-7d';
const VT = { id: VT_ID, name: '7-Day Chest, Arms & V-Taper', image: 'plans/vtaper-7day.jpg',
  notes: 'Hypertrophy, upper-body width and posture. Adapted for football and fasting: days 1 and 4 are trained fasted until sunset, days 3 and 7 are football match days with light accessory work.',
  days: [
    { id: 'vt-d1', name: 'Day 1 · Chest & Biceps', note: 'Fasted until sunset', items: [['incline-db', 4, '8-12'], ['chest-fly', 3, '12-15'], ['bb-curl', 4, '8-12'], ['cable-hammer', 3, '12-15']] },
    { id: 'vt-d2', name: 'Day 2 · Lats, Dorsal & Triceps', note: '', items: [['wide-pulldown', 4, '10-12'], ['cable-row', 3, '10-12'], ['incline-db-curl', 3, '10-12'], ['oh-ext', 3, '10-12']] },
    { id: 'vt-d3', name: 'Day 3 · Football + Light Pump', note: 'Match day', items: [['chest-fly', 2, '15', 'Light'], ['straight-arm', 2, '15'], ['db-curl', 2, '15', 'Light'], ['football', 1, '120-180', '2 to 3 hours']] },
    { id: 'vt-d4', name: 'Day 4 · Chest & Arms', note: 'Fasted until sunset', items: [['bench', '3-4', '8-12', 'Flat press'], ['incline-cable-fly', 3, '12-15'], ['preacher', 3, '10-12'], ['pushdown', 3, '12-15']] },
    { id: 'vt-d5', name: 'Day 5 · V-Taper & Bicep Focus', note: '', items: [['single-pulldown', 3, '12'], ['chest-row', '3-4', '10-12'], ['concentration', 3, '12-15'], ['face-pull', 3, '15']] },
    { id: 'vt-d6', name: 'Day 6 · Chest Finisher & Arm Thickness', note: '', items: [['incline-machine', 3, '10-12'], ['dips', 3, '10-12', 'Or push-ups'], ['hammer-curl', 3, '12-15'], ['pushdown', '2-3', '12-15', 'Tricep pressdown']] },
    { id: 'vt-d7', name: 'Day 7 · Football + Light Posture', note: 'Match day', items: [['band-pull', 3, '15'], ['thoracic', 1, '5-10 min'], ['football', 1, '120-180', '2 to 3 hours']] }
  ].map(d => ({ ...d, items: d.items.map(([exId, sets, reps, note]) => ({ exId, sets, reps, weight: '', rest: exId === 'football' || exId === 'thoracic' ? 0 : 90, note: note || '' })) }))
};
function loggedFromPlan(id, date, day) {
  return { id, date, startedAt: `${date}T19:00:00`, endedAt: `${date}T20:15:00`, planId: VT_ID, dayId: day.id, title: day.name,
    notes: 'Logged afterwards from the plan. Weights were not recorded: open this workout, tap Edit, and fill in what you lifted.',
    entries: day.items.map(it => ({ exId: it.exId, target: `${it.sets}×${it.reps}`, sets: Array.from({ length: Math.max(1, Math.floor(num(it.sets))) }, () => ({ w: '', r: String(it.reps).split(/[-–]/)[0], done: true })) })) };
}
function ensureUserPlan() {
  if (S.rec.has(VT_ID)) return;            // already added (or deliberately deleted)
  save('plan', JSON.parse(JSON.stringify(VT)));
  setSettings({ activePlan: VT_ID });
  if (!S.rec.has('w-vt-20261217')) save('workout', loggedFromPlan('w-vt-20261217', '2026-12-17', VT.days[0]));
  if (!S.rec.has('w-vt-20261218')) save('workout', loggedFromPlan('w-vt-20261218', '2026-12-18', VT.days[1]));
}


// turn compact [exId, sets, reps, note] rows into plan items (also inside day options)
const HEAVY = ['incline-db', 'db-bench', 'wide-pulldown', 'cable-row', 'pullup', 'chest-row', 'incline-machine', 'dips', 'rdl', 'leg-press', 'bulgarian', 'inverted-row', 'decline-pushup'];
const mkItems = rows => rows.map(([exId, sets, reps, note]) => ({ exId, sets, reps, weight: '', rest: ['football', 'thoracic', 'bike', 'treadmill', 'jump-rope'].includes(exId) ? 0 : HEAVY.includes(exId) ? 150 : 75, note: note || '' }));
const mkDay = d => d.options ? { ...d, items: [], options: d.options.map(o => ({ ...o, items: mkItems(o.items) })) } : { ...d, items: mkItems(d.items) };
// ---------- plan v2: hypertrophy, adjusted from the progress photo (added once) ----------
const V2_ID = 'plan-vtaper-hyp-v2';
const V2 = { id: V2_ID, rev: 3, name: 'V-Taper Hypertrophy v2',
  notes: 'Upper body only (no direct leg training; football covers the legs). Priorities: upper chest, side delts and lat width; arms kept at a recoverable volume. Effort: stop 1-2 reps before failure, last set of each exercise 0-1 reps from failure. Progression: when every set reaches the top of the rep range, add the smallest weight step. Rest 2-3 min on presses, pulldowns and rows; 60-90 s on isolation work. Fasted days: train after iftar if possible. Deload every 6-8 weeks (half the sets, same weights). Lean bulk: small surplus, about 0.5-1 kg body weight gain per month.',
  days: [
    { id: 'v2-d1', name: 'Day 1 · Upper Chest & Biceps', note: 'Fasted until sunset: train after iftar if you can', items: [['incline-db', 4, '6-10'], ['incline-cable-fly', 3, '12-15'], ['bb-curl', 3, '8-12'], ['cable-lat-raise', 3, '12-20']] },
    { id: 'v2-d2', name: 'Day 2 · Lat Width & Triceps', note: '', items: [['wide-pulldown', 4, '8-12'], ['cable-row', 3, '10-12'], ['straight-arm', 2, '12-15', 'Lat focus'], ['oh-ext', 3, '10-12'], ['cable-lat-raise', 4, '12-20']] },
    { id: 'v2-d3', name: 'Day 3 · Match Day or Extra Session', note: 'Pick on the day', options: [
      { id: 'v2-d3-fb', label: 'With football', note: '2 to 3 hours of football is enough: no extra lifting', items: [['band-pull', 2, '15', 'Warm-up'], ['football', 1, '120-180', '2 to 3 hours']] },
      { id: 'v2-d3-no', label: 'No football: upper pump', note: 'About 45 minutes', items: [['cable-lat-raise', 3, '15-20'], ['straight-arm', 2, '12-15'], ['incline-cable-fly', 2, '15'], ['rear-delt', 3, '15-20'], ['bike', 1, '20', 'Optional cardio, minutes']] }] },
    { id: 'v2-d4', name: 'Day 4 · Chest & Arms', note: 'Fasted until sunset: train after iftar if you can', items: [['db-bench', 3, '6-10'], ['incline-cable-fly', 3, '12-15'], ['preacher', 3, '10-12'], ['pushdown', 3, '10-15']] },
    { id: 'v2-d5', name: 'Day 5 · V-Taper', note: '', items: [['pullup', 3, '6-10', 'Or single-arm pulldown'], ['chest-row', 3, '10-12'], ['cable-lat-raise', 4, '12-20'], ['oh-ext', 3, '10-12']] },
    { id: 'v2-d6', name: 'Day 6 · Upper Chest & Arm Thickness', note: '', items: [['incline-machine', 3, '8-12'], ['dips', 3, '8-12', 'Lean forward for chest'], ['hammer-curl', 3, '10-12'], ['concentration', 2, '12-15']] },
    { id: 'v2-d7', name: 'Day 7 · Match Day or Posture & Core', note: 'Pick on the day', options: [
      { id: 'v2-d7-fb', label: 'With football', note: 'Posture warm-up, then play', items: [['band-pull', 3, '15'], ['face-pull', 2, '15', 'Light'], ['thoracic', 1, '5-10 min'], ['football', 1, '120-180', '2 to 3 hours']] },
      { id: 'v2-d7-no', label: 'No football: posture + core', note: 'About 40 minutes', items: [['face-pull', 3, '15'], ['band-pull', 2, '15'], ['thoracic', 1, '5-10 min'], ['hanging-raise', 3, '10-15'], ['plank', 3, '45', 'Seconds'], ['treadmill', 1, '20', 'Optional cardio, minutes']] }] }
  ].map(mkDay)
};
function ensureV2() {
  const r = S.rec.get(V2_ID);
  if (!r) { save('plan', JSON.parse(JSON.stringify(V2))); setSettings({ activePlan: V2_ID }); return; }
  if (r.del || (r.d.rev || 1) >= V2.rev) return;   // deleted on purpose, or already up to date
  const p = r.d, from = p.rev || 1;
  if (from < 3) { // upper body only now: these days are replaced; elsewhere only leg exercises are removed, your other edits stay
    for (const id of ['v2-d3', 'v2-d5', 'v2-d7']) { const i = p.days.findIndex(d => d.id === id), nd = V2.days.find(d => d.id === id); if (i >= 0) p.days[i] = JSON.parse(JSON.stringify(nd)); }
    const leg = it => ['Legs', 'Glutes', 'Calves'].includes(exById(it.exId).muscle);
    for (const d of p.days) { d.items = (d.items || []).filter(it => !leg(it)); (d.options || []).forEach(o => { o.items = o.items.filter(it => !leg(it)); }); }
    p.notes = V2.notes;
  }
  p.rev = V2.rev;
  save('plan', p);
}

// ---------- travel plan: no gym, same 7-day layout so fasting days and the cycle line up ----------
const TR_ID = 'plan-travel-home';
const TR = { id: TR_ID, rev: 1, name: 'Travel · No Gym',
  notes: 'Same 7-day layout as your gym plan, so you can switch to it on the road and switch back without losing your place. Equipment: bodyweight, a chair or bed, a sturdy table, and ideally one long resistance band (about 100 g in a bag); a loaded backpack works as weight. Hypertrophy without weights: take every set close to failure, lower in 3 seconds, pause 1 second at the stretch. When you pass the top of a rep range, make it harder: feet higher, backpack on, slower tempo, or one arm/leg at a time. Rest 60-90 s.',
  days: [
    { id: 'tr-d1', name: 'Day 1 · Upper Chest & Biceps', note: 'Fasted until sunset: train after iftar if you can', items: [['decline-pushup', 4, '8-20', 'Feet on a chair; slow 3 s down'], ['band-fly', 3, '15-20'], ['band-curl', 4, '12-20', 'Or backpack curl'], ['band-lat-raise', 3, '15-25']] },
    { id: 'tr-d2', name: 'Day 2 · Back & Triceps', note: '', items: [['inverted-row', 4, '8-15', 'Under a sturdy table or low bar'], ['band-row', 3, '12-20'], ['close-pushup', 3, '8-20'], ['band-oh-tri', 3, '12-20'], ['band-lat-raise', 3, '15-25']] },
    { id: 'tr-d3', name: 'Day 3 · Match Day or Legs & Conditioning', note: 'Pick on the day', options: [
      { id: 'tr-d3-fb', label: 'With football', note: 'If you find a game', items: [['band-pull', 2, '15', 'Warm-up'], ['football', 1, '90-180']] },
      { id: 'tr-d3-no', label: 'No football: legs + conditioning', note: 'About 40 minutes', items: [['bulgarian', 3, '10-15', 'Per leg, bodyweight or backpack'], ['glute-bridge', 3, '12-15', 'Per leg'], ['bw-lunge', 2, '20', 'Steps'], ['burpees', 3, '10'], ['jump-rope', 1, '10', 'Minutes; or 3 x 30 s mountain climbers']] }] },
    { id: 'tr-d4', name: 'Day 4 · Chest & Arms', note: 'Fasted until sunset: train after iftar if you can', items: [['pushup', 4, '10-25', 'Slow 3 s down, pause at the bottom'], ['pike-pushup', 3, '6-12'], ['band-curl', 3, '12-20'], ['chair-dips', 3, '10-20']] },
    { id: 'tr-d5', name: 'Day 5 · V-Taper & Legs', note: '', items: [['pullup', 3, '5-12', 'Door-frame bar or playground; else inverted rows'], ['band-row', 3, '15-20', 'One arm at a time'], ['band-lat-raise', 4, '15-25'], ['band-oh-tri', 3, '12-20'], ['bulgarian', 3, '10-15', 'Per leg'], ['glute-bridge', 2, '15', 'Per leg']] },
    { id: 'tr-d6', name: 'Day 6 · Upper Chest & Arm Thickness', note: '', items: [['decline-pushup', 3, '8-20'], ['chair-dips', 3, '10-20', 'Lean forward for chest'], ['band-curl', 3, '12-20', 'Hammer grip'], ['band-rear-fly', 3, '15-20']] },
    { id: 'tr-d7', name: 'Day 7 · Match Day or Posture & Core', note: 'Pick on the day', options: [
      { id: 'tr-d7-fb', label: 'With football', note: 'Posture warm-up, then play', items: [['band-pull', 3, '15'], ['thoracic', 1, '5-10 min'], ['football', 1, '90-180']] },
      { id: 'tr-d7-no', label: 'No football: posture + core', note: 'About 35 minutes', items: [['band-rear-fly', 3, '15-20'], ['superman', 3, '12-15'], ['side-plank', 3, '30-45', 'Seconds per side'], ['plank', 3, '45', 'Seconds'], ['bw-lunge', 3, '20', 'Steps'], ['jump-rope', 1, '15', 'Minutes']] }] }
  ].map(mkDay)
};
function ensureTravel() {
  if (S.rec.has(TR_ID)) return;            // added once; not made active, switch to it when you travel
  save('plan', JSON.parse(JSON.stringify(TR)));
}

// ---------- sample data (for exploring) ----------
function seedSample() {
  const plan = save('plan', { name: 'Push / Pull / Legs (sample)', notes: 'Sample plan. Add 2.5 kg when every set reaches the top of the rep range.', days: [
    { id: uid(), name: 'Push', items: [{ exId: 'bench', sets: 4, reps: '6-8', weight: '70', rest: 150 }, { exId: 'ohp', sets: 3, reps: '8-10', weight: '40', rest: 120 }, { exId: 'incline-db', sets: 3, reps: '10-12', weight: '24', rest: 90 }, { exId: 'lat-raise', sets: 3, reps: '12-15', weight: '10', rest: 60 }, { exId: 'pushdown', sets: 3, reps: '10-12', weight: '25', rest: 60 }] },
    { id: uid(), name: 'Pull', items: [{ exId: 'deadlift', sets: 3, reps: '5', weight: '110', rest: 180 }, { exId: 'pullup', sets: 3, reps: '6-10', weight: '', rest: 120 }, { exId: 'cable-row', sets: 3, reps: '10-12', weight: '55', rest: 90 }, { exId: 'face-pull', sets: 3, reps: '15', weight: '20', rest: 60 }, { exId: 'db-curl', sets: 3, reps: '10-12', weight: '12', rest: 60 }] },
    { id: uid(), name: 'Legs', items: [{ exId: 'squat', sets: 4, reps: '6-8', weight: '90', rest: 180 }, { exId: 'rdl', sets: 3, reps: '8-10', weight: '80', rest: 120 }, { exId: 'leg-press', sets: 3, reps: '12', weight: '160', rest: 90 }, { exId: 'leg-curl', sets: 3, reps: '12', weight: '40', rest: 60 }, { exId: 'calf-raise', sets: 4, reps: '12-15', weight: '60', rest: 60 }] }] });
  setSettings({ activePlan: plan.id });
  const start = new Date(); start.setDate(start.getDate() - 42);
  let k = 0;
  for (let d = 0; d < 42; d++) {
    const date = new Date(start); date.setDate(start.getDate() + d);
    if (![1, 2, 4, 5].includes(date.getDay())) continue;
    const day = plan.days[k % 3], prog = Math.floor(k / 3); k++;
    const w = { id: uid(), date: ymd(date), startedAt: new Date(date.setHours(18, 0)).toISOString(), endedAt: new Date(date.setHours(19, 5)).toISOString(), planId: plan.id, dayId: day.id, title: day.name, notes: '',
      entries: day.items.map(it => { const base = num(it.weight) || 0, wt = base ? round(base + prog * (base > 60 ? 2.5 : 1), 1) : ''; const top = num(String(it.reps).split('-').pop());
        return { exId: it.exId, sets: Array.from({ length: num(it.sets) }, (_, i) => ({ w: String(wt), r: String(Math.max(3, top - (i > 1 ? 1 : 0) - ((prog + i) % 3 === 0 ? 1 : 0))), done: true })) }; }) };
    save('workout', w);
  }
  for (let d = 0; d <= 42; d += 3) { const date = new Date(start); date.setDate(start.getDate() + d); save('bodyweight', { date: ymd(date), kg: round(80.5 - d * 0.035 + Math.sin(d) * 0.3) }); }
}

// ---------- routing & boot ----------
function route() {
  let v = location.hash.slice(1) || 'today';
  if (!V[v]) v = 'today';
  $('#title').textContent = TITLES[v];
  document.querySelectorAll('.tabs a').forEach(a => a.toggleAttribute('aria-current', a.dataset.v === (TAB_OF[v] || v)));
  $('#view').replaceChildren(V[v]());
}
async function boot() {
  idb = await openDb(); await loadAll();
  $('#tstop').onclick = () => { tEnd = Date.now(); tick(); };
  $('#tplus').onclick = () => { tEnd += 15000; tick(); };
  $('#tminus').onclick = () => { tEnd -= 15000; tick(); };
  $('#sync').onclick = () => S.api ? sync() : toast('Local mode: data stays on this device');
  addEventListener('hashchange', () => { route(); scrollTo(0, 0); });
  route();
  try { if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('sw.js').catch(() => {}); } catch {}
  try { const r = await fetch('api/me', { cache: 'no-store' }); if (r.ok && (r.headers.get('content-type') || '').includes('json')) { S.api = true; syncLabel('Synced', true); } } catch {}
  // add your plan once: online only after the first successful sync, so a plan you deleted is not brought back
  if (S.api) { await sync(); if (S.synced) { ensureUserPlan(); ensureV2(); ensureTravel(); route(); } } else { ensureUserPlan(); ensureV2(); ensureTravel(); route(); }
  addEventListener('online', () => S.api && sync());
  setInterval(() => S.api && sync(), 60000);
}
boot();
}
