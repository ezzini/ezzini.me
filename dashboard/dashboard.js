{
// ---------- state ----------
const FILES = ['site', 'publications', 'news', 'projects', 'team', 'teaching', 'service', 'experience', 'apps'];
const S = { data: {}, dirty: new Set(), api: null };
const $ = (s, r = document) => r.querySelector(s);
const store = {
  get: k => { try { return JSON.parse(localStorage.getItem('dash:' + k)); } catch { return null; } },
  set: (k, v) => { try { localStorage.setItem('dash:' + k, JSON.stringify(v)); } catch {} },
  del: k => { try { localStorage.removeItem('dash:' + k); } catch {} }
};
const clone = o => JSON.parse(JSON.stringify(o));

// tiny DOM helper: h('div', {class:'x', onclick:fn}, child, 'text')
function h(tag, attrs, ...kids) {
  const e = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'class') e.className = v;
    else if (k === 'text') e.textContent = v;
    else if (k in e && k !== 'list' && k !== 'form') e[k] = v;
    else e.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : String(c));
  return e;
}
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('on'); clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), 2600); }

function touch(file) { S.dirty.add(file); store.set(file, S.data[file]); updDirty(); }
function updDirty() {
  const n = S.dirty.size, d = $('#dirty');
  d.hidden = !n; d.textContent = `${n} unsaved ${n === 1 ? 'file' : 'files'}`;
  $('#publish').disabled = !n;
  document.querySelectorAll('#menu a').forEach(a => {
    const files = [].concat(FILE_OF[a.dataset.s] || []);
    a.querySelector('.dot').hidden = !files.some(f => S.dirty.has(f));
  });
}

// ---------- sections ----------
const SECTIONS = [
  ['overview', 'Overview', 'Home'], ['apps', 'Apps', 'Home'],
  ['profile', 'Profile and bio', 'Website'], ['home', 'Home page', 'Website'], ['theme', 'Theme', 'Website'],
  ['publications', 'Publications', 'Website'], ['news', 'News', 'Website'], ['projects', 'Projects', 'Website'],
  ['team', 'Team', 'Website'], ['teaching', 'Teaching', 'Website'], ['service', 'Service and CV', 'Website'],
  ['publish', 'Publishing', 'Settings']
];
const FILE_OF = { profile: 'site', home: 'site', theme: 'site', publications: 'publications', news: 'news', projects: 'projects', team: 'team', teaching: 'teaching', service: ['service', 'experience'], apps: 'apps' };

function buildMenu() {
  const m = $('#menu'); let g = '';
  for (const [id, label, grp] of SECTIONS) {
    if (grp !== g) { m.append(h('div', { class: 'grp', text: grp })); g = grp; }
    m.append(h('a', { href: '#' + id, 'data-s': id }, label, h('span', { class: 'dot', hidden: true })));
  }
}

// ---------- generic form fields ----------
// def: {k:key, l:label, t:type, o:options, h:hint, full:true, f:[fields] (list), sum:item=>string, nu:()=>newItem}
function field(obj, def, file, rerender) {
  const set = v => { obj[def.k] = v; touch(file); def.after && def.after(); };
  const lab = (...c) => h('label', { class: 'f' + (def.full ? ' full' : '') }, def.l, def.h ? h('span', { class: 'hint', text: def.h }) : null, ...c);
  const t = def.t || 'text';
  if (t === 'check') return h('label', { class: 'chk' + (def.full ? ' full' : '') }, h('input', { type: 'checkbox', checked: !!obj[def.k], onchange: e => set(e.target.checked) }), def.l);
  if (t === 'area') return lab(h('textarea', { value: obj[def.k] ?? '', rows: def.rows || 4, oninput: e => set(e.target.value) }));
  if (t === 'number') return lab(h('input', { type: 'number', value: obj[def.k] ?? '', oninput: e => set(e.target.value === '' ? '' : Number(e.target.value)) }));
  if (t === 'select') return lab(h('select', { onchange: e => set(e.target.value) }, def.o.map(o => h('option', { value: o, selected: obj[def.k] === o, text: o || '(none)' }))));
  if (t === 'tags') {
    const cur = new Set(obj[def.k] || []);
    return lab(h('div', { class: 'tags' }, def.o.map(o => h('label', {}, h('input', { type: 'checkbox', checked: cur.has(o), onchange: e => { e.target.checked ? cur.add(o) : cur.delete(o); set([...cur]); } }), o))));
  }
  if (t === 'strl') {
    const arr = obj[def.k] = obj[def.k] || [];
    const box = h('div', { class: 'strl' });
    const draw = () => {
      box.replaceChildren(...arr.map((s, i) => h('div', { class: 'it' },
        def.big ? h('textarea', { value: s, rows: 3, oninput: e => { arr[i] = e.target.value; touch(file); } }) : h('input', { value: s, oninput: e => { arr[i] = e.target.value; touch(file); } }),
        h('button', { type: 'button', class: 'b ghost sm', title: 'Move up', 'aria-label': 'Move up', disabled: !i, onclick: () => { [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; touch(file); draw(); } }, '↑'),
        h('button', { type: 'button', class: 'b danger sm', 'aria-label': 'Remove', onclick: () => { arr.splice(i, 1); touch(file); draw(); } }, '✕'))),
        h('button', { type: 'button', class: 'b ghost sm', style: 'align-self:flex-start', onclick: () => { arr.push(''); touch(file); draw(); box.querySelector('.it:last-of-type input,.it:last-of-type textarea')?.focus(); } }, '+ Add'));
    };
    draw();
    return lab(box);
  }
  if (t === 'list') return h('div', { class: 'full' }, def.l ? h('h3', { text: def.l }) : null, listEditor(obj[def.k] = obj[def.k] || [], def, file));
  if (t === 'links') {
    const l = obj[def.k] = obj[def.k] || {};
    return h('div', { class: 'full form' }, ['pdf', 'doi', 'code', 'slides', 'data'].map(k => field(l, { k, l: k.toUpperCase() + ' link', t: 'text' }, file)));
  }
  return lab(h('input', { type: t === 'url' ? 'url' : 'text', value: obj[def.k] ?? '', dir: def.rtl ? 'rtl' : null, placeholder: def.ph || '', oninput: e => set(e.target.value) }));
}
const form = (obj, defs, file) => h('div', { class: 'form' }, defs.map(d => field(obj, d, file)));

function listEditor(arr, def, file) {
  const box = h('div', { class: 'items' });
  const draw = (openIdx = -1) => {
    box.replaceChildren(
      h('div', { class: 'row' }, h('button', { type: 'button', class: 'b sm', onclick: () => { const it = def.nu(); def.top ? arr.unshift(it) : arr.push(it); touch(file); draw(def.top ? 0 : arr.length - 1); } }, '+ Add ' + (def.one || 'item')), h('span', { class: 'muted', text: `${arr.length} ${arr.length === 1 ? 'entry' : 'entries'}` })),
      ...arr.map((it, i) => {
        const sumEl = h('span', { text: def.sum(it) || '(untitled)' });
        const d = h('details', { class: 'item' + (it.placeholder ? ' ph' : ''), open: i === openIdx },
          h('summary', {}, sumEl, def.sub ? h('span', { class: 's', text: def.sub(it) }) : null,
            h('span', { class: 'tools' },
              h('button', { type: 'button', class: 'b ghost sm', 'aria-label': 'Move up', disabled: !i, onclick: e => { e.preventDefault(); [arr[i - 1], arr[i]] = [arr[i], arr[i - 1]]; touch(file); draw(i - 1); } }, '↑'),
              h('button', { type: 'button', class: 'b ghost sm', 'aria-label': 'Move down', disabled: i === arr.length - 1, onclick: e => { e.preventDefault(); [arr[i + 1], arr[i]] = [arr[i], arr[i + 1]]; touch(file); draw(i + 1); } }, '↓'),
              h('button', { type: 'button', class: 'b danger sm', onclick: e => { e.preventDefault(); confirmBox(`Delete “${def.sum(it) || 'this entry'}”?`, () => { arr.splice(i, 1); touch(file); draw(); }); } }, 'Delete'))),
          h('div', { class: 'body' }, form(it, def.f.map(f => ({ ...f, after: () => { sumEl.textContent = def.sum(it) || '(untitled)'; } })), file)));
        return d;
      }));
  };
  draw();
  return box;
}

// ---------- dialogs ----------
function dialog(title, body, actions) {
  const d = $('#dlg'), f = $('#dlgf');
  f.replaceChildren(h('div', { class: 'dh' }, h('h2', { text: title }), h('button', { class: 'b ghost sm', value: 'close' }, 'Close')),
    h('div', { class: 'db' }, body), h('div', { class: 'df' }, actions || []));
  d.showModal();
  return d;
}
function confirmBox(msg, yes) {
  dialog('Please confirm', h('p', { text: msg }), [h('button', { class: 'b ghost', value: 'no' }, 'Cancel'), h('button', { class: 'b danger', value: 'yes', onclick: yes }, 'Delete')]);
}

// ---------- views ----------
const V = {};

V.overview = () => {
  const p = S.data.publications, site = S.data.site;
  return h('div', {},
    h('h2', { text: `Welcome back, ${site.profile.name.split(' ')[0]}` }),
    h('p', { class: 'muted', text: 'Your apps and website in one place. Edits are kept as drafts until you publish them.' }),
    h('div', { class: 'kpis' },
      [[p.length, 'publications'], [p.filter(x => x.selected).length, 'selected on home page'], [S.data.news.length, 'news items'], [S.dirty.size, 'files with unsaved edits']]
        .map(([v, l]) => h('div', { class: 'card' }, h('strong', { text: v }), h('span', { class: 'muted', text: l })))),
    h('div', { class: 'row', style: 'margin-top:24px' }, h('h2', { text: 'Apps', style: 'margin:0' }), h('span', { class: 'spacer' }), h('a', { class: 'b ghost sm', href: '#apps' }, 'Edit apps')),
    appGrid(),
    h('h2', { text: 'Quick actions', style: 'margin-top:28px' }),
    h('div', { class: 'row', style: 'margin-top:10px' },
      h('button', { class: 'b', onclick: () => { location.hash = 'news'; } }, 'Post news'),
      h('button', { class: 'b ghost', onclick: () => { location.hash = 'publications'; setTimeout(importDialog, 50); } }, 'Import from Google Scholar'),
      h('button', { class: 'b ghost', onclick: () => { location.hash = 'theme'; } }, 'Change theme'),
      h('button', { class: 'b ghost', onclick: () => { location.hash = 'team'; } }, 'Add students')));
};
const appGrid = () => h('div', { class: 'apps' }, S.data.apps.map(a => h('a', { class: 'card app', href: a.url, target: a.url.startsWith('http') ? '_blank' : null, rel: 'noopener' },
  h('i', { text: a.glyph || a.name[0] }), h('span', {}, h('strong', { text: a.name }), h('span', { class: 'badge' + (a.status === 'live' ? ' live' : ''), text: a.status }), h('small', { text: a.desc })))));

V.apps = () => h('div', {}, h('h2', { text: 'Apps' }), h('p', { class: 'muted', text: 'Tiles on the overview. Add each new personal tool here, for example gym.ezzini.me once it is live.' }),
  listEditor(S.data.apps, { one: 'app', sum: a => a.name, sub: a => a.url, nu: () => ({ name: 'New app', url: 'https://', desc: '', glyph: '', status: 'link' }),
    f: [{ k: 'name', l: 'Name' }, { k: 'url', l: 'Link', t: 'url' }, { k: 'desc', l: 'Description', full: true }, { k: 'glyph', l: 'Icon letter', h: 'One letter, Arabic or Latin' }, { k: 'status', l: 'Status', t: 'select', o: ['live', 'planned', 'link'] }] }, 'apps'));

V.profile = () => {
  const P = S.data.site.profile;
  return h('div', {}, h('h2', { text: 'Profile and bio' }), h('p', { class: 'muted', text: 'Shown on the home page, CV, contact page and footer.' }),
    h('div', { class: 'card row', style: 'margin:16px 0;align-items:center' },
      h('img', { src: '../' + P.photo, alt: 'Current portrait', style: 'width:84px;height:84px;border-radius:14px;object-fit:cover' }),
      h('div', {}, h('strong', { text: 'Portrait and CV' }), h('br'), h('span', { class: 'muted', text: S.api ? 'Upload a new photo (cropped to a square) or a new CV PDF.' : 'Uploads work once the dashboard is connected to GitHub.' })),
      h('span', { class: 'spacer' }),
      upload('Replace photo', 'image/*', 'public/img/portrait.jpg', true), upload('Replace CV (PDF)', 'application/pdf', 'public/cv.pdf', false)),
    form(P, [
      { k: 'prefix', l: 'Prefix', h: 'e.g. Dr.' }, { k: 'name', l: 'Name' },
      { k: 'nameAr', l: 'Name in Arabic', h: 'Shown under your name in the hero', rtl: true }, { k: 'title', l: 'Title' },
      { k: 'affiliation', l: 'Affiliation', full: true }, { k: 'units', l: 'Departments and centres', t: 'strl', full: true },
      { k: 'tagline', l: 'One-line description', t: 'area', rows: 2, full: true },
      { k: 'bio', l: 'Bio paragraphs', t: 'strl', big: true, full: true },
      { k: 'email', l: 'Email' }, { k: 'phone', l: 'Phone' }, { k: 'office', l: 'Office', full: true }, { k: 'officeHours', l: 'Office hours', full: true },
      { k: 'links', l: 'Profile links', t: 'list', one: 'link', sum: l => l.label, sub: l => l.url, nu: () => ({ label: 'New link', url: 'https://' }), f: [{ k: 'label', l: 'Label' }, { k: 'url', l: 'URL', t: 'url' }] }
    ], 'site'));
};

function upload(label, accept, path, isImg) {
  const inp = h('input', { type: 'file', accept, hidden: true, onchange: async e => {
    const file = e.target.files[0]; if (!file) return;
    if (!S.api) return toast('Connect GitHub first (see Publishing)');
    let b64;
    if (isImg) {
      const img = await createImageBitmap(file), s = Math.min(img.width, img.height), c = document.createElement('canvas');
      c.width = c.height = 720;
      c.getContext('2d').drawImage(img, (img.width - s) / 2, (img.height - s) / 2, s, s, 0, 0, 720, 720);
      b64 = c.toDataURL('image/jpeg', .86).split(',')[1];
    } else b64 = await new Promise(r => { const fr = new FileReader(); fr.onload = () => r(fr.result.split(',')[1]); fr.readAsDataURL(file); });
    toast('Uploading…');
    const ok = await put(path, null, b64, `Update ${path.split('/').pop()} from dashboard`);
    toast(ok ? 'Uploaded. The site rebuilds in about a minute.' : 'Upload failed');
  } });
  return h('span', {}, inp, h('button', { type: 'button', class: 'b ghost sm', disabled: !S.api, onclick: () => inp.click() }, label));
}

V.home = () => {
  const s = S.data.site;
  return h('div', {}, h('h2', { text: 'Home page' }), h('p', { class: 'muted', text: 'Figures, research themes, awards and the open-positions banner.' }),
    form(s, [
      { k: 'stats', l: 'Figures (4 work best)', t: 'list', one: 'figure', sum: x => `${x.value} ${x.label}`, nu: () => ({ value: '0', label: 'label' }), f: [{ k: 'value', l: 'Value' }, { k: 'label', l: 'Label' }] },
      { k: 'themes', l: 'Research themes', t: 'list', one: 'theme', sum: x => x.name, nu: () => ({ name: 'New theme', glyph: 'ب', items: [] }), f: [{ k: 'name', l: 'Name' }, { k: 'glyph', l: 'Arabic letter', h: 'Decorative letter on the card' }, { k: 'items', l: 'Topics', t: 'strl', full: true }] },
      { k: 'awards', l: 'Awards', t: 'strl', full: true }
    ], 'site'),
    h('h3', { text: 'Open positions banner', style: 'margin-top:24px' }),
    form(s.openPositions, [{ k: 'show', l: 'Show the banner', t: 'check', full: true }, { k: 'title', l: 'Heading', full: true }, { k: 'text', l: 'Text', t: 'area', full: true }], 'site'));
};

const PRESETS = [
  { preset: 'Abjad teal', deep: '#173F3D', accent: '#1C6B65', gold: '#D4AD61', highlight: '#8B3342', canvas: '#F5F7F6', ink: '#20262D' },
  { preset: 'Desert dusk', deep: '#3B2A20', accent: '#9A5B2E', gold: '#E0B56A', highlight: '#6E3B5C', canvas: '#F8F4EE', ink: '#2A221C' },
  { preset: 'Kufic indigo', deep: '#2B2350', accent: '#5146A0', gold: '#D7B36A', highlight: '#A23B5A', canvas: '#F5F4FA', ink: '#211E2E' },
  { preset: 'Olive grove', deep: '#26341F', accent: '#4F6B2E', gold: '#D9B45A', highlight: '#8A3B2E', canvas: '#F5F6F0', ink: '#23281E' },
  { preset: 'Ink and paper', deep: '#1E2226', accent: '#3A5A78', gold: '#C9A45C', highlight: '#9B3B3B', canvas: '#F7F7F5', ink: '#1E2226' }
];
const HEAD_FONTS = ['Source Serif 4', 'Fraunces', 'Libre Caslon Text', 'IBM Plex Serif', 'Lora', 'DM Sans'];
const BODY_FONTS = ['DM Sans', 'Inter', 'IBM Plex Sans', 'Source Sans 3', 'Work Sans'];
const COLOR_KEYS = [['deep', 'Header and footer'], ['accent', 'Links and buttons'], ['gold', 'Highlights and years'], ['highlight', 'Third theme colour'], ['canvas', 'Page background'], ['ink', 'Text']];

V.theme = () => {
  const T = S.data.site.theme;
  const pv = h('div', { class: 'pv' });
  const loadFont = f => { const id = 'gf-' + f.replace(/\W/g, ''); if (!document.getElementById(id)) document.head.append(h('link', { id, rel: 'stylesheet', href: `https://fonts.googleapis.com/css2?family=${f.replace(/ /g, '+')}:wght@400;600&display=swap` })); };
  const drawPv = () => {
    loadFont(T.headingFont); loadFont(T.bodyFont);
    pv.replaceChildren(
      h('div', { class: 'h', style: `background:${T.deep};font-family:'${T.bodyFont}'` },
        T.showMotif ? h('span', { class: 'g', text: 'ع' }) : null,
        h('b', { style: `color:${T.gold}`, text: 'Assistant Professor · ICS' }),
        h('strong', { style: `font-family:'${T.headingFont}',serif`, text: S.data.site.profile.name }),
        h('div', { class: 'btns' }, h('span', { style: `background:${T.gold};color:#1d1a12`, text: 'Publications' }), h('span', { style: 'border:1px solid rgb(255 255 255 / .4)', text: 'Research' }))),
      h('div', { class: 'c', style: `background:${T.canvas};color:${T.ink};font-family:'${T.bodyFont}'` },
        h('div', { style: `font:600 22px '${T.headingFont}',serif;color:${T.gold};margin-bottom:6px`, text: '2026' }),
        h('div', { style: `font:600 16px '${T.headingFont}',serif`, text: 'AraReasoner: Evaluating Reasoning-Based LLMs for Arabic NLP' }),
        h('div', { style: 'font-size:13px;opacity:.75;margin:4px 0 10px', text: 'EMNLP 2025' }),
        h('div', { style: 'display:flex;gap:6px' }, ...['accent', 'gold', 'highlight'].map(k => h('span', { style: `flex:1;height:6px;border-radius:3px;background:${T[k]}` }))),
        h('a', { style: `color:${T.accent};font-size:14px;display:inline-block;margin-top:10px`, text: 'A link looks like this →' })));
  };
  const presetBox = h('div', { class: 'swatches' });
  const colorBox = h('div', { class: 'colors' });
  const change = () => { touch('site'); drawPv(); drawPresets(); };
  const drawPresets = () => presetBox.replaceChildren(...PRESETS.map(p => h('button', { type: 'button', class: 'preset', 'aria-pressed': T.preset === p.preset, onclick: () => { Object.assign(T, p); change(); drawColors(); } },
    p.preset, h('span', {}, ...['deep', 'accent', 'gold', 'highlight', 'canvas'].map(k => h('i', { style: `background:${p[k]};border:1px solid rgb(0 0 0 / .08)` }))))));
  const drawColors = () => colorBox.replaceChildren(...COLOR_KEYS.map(([k, l]) => {
    const txt = h('input', { type: 'text', value: T[k], 'aria-label': l + ' hex', oninput: e => { if (/^#[0-9a-f]{6}$/i.test(e.target.value)) { T[k] = e.target.value.toUpperCase(); col.value = T[k]; T.preset = 'Custom'; change(); } } });
    const col = h('input', { type: 'color', value: T[k], 'aria-label': l, oninput: e => { T[k] = e.target.value.toUpperCase(); txt.value = T[k]; T.preset = 'Custom'; change(); } });
    return h('label', {}, col, h('span', {}, l, txt));
  }));
  drawPresets(); drawColors(); drawPv();
  return h('div', { class: 'split' },
    h('div', {}, h('h2', { text: 'Theme' }), h('p', { class: 'muted', text: 'Pick a preset or set your own colours and fonts. The preview updates as you go.' }),
      h('h3', { text: 'Presets', style: 'margin-top:16px' }), presetBox,
      h('h3', { text: 'Colours', style: 'margin-top:20px' }), colorBox,
      h('h3', { text: 'Type and details', style: 'margin-top:20px' }),
      form(T, [{ k: 'headingFont', l: 'Heading font', t: 'select', o: HEAD_FONTS, after: drawPv }, { k: 'bodyFont', l: 'Body font', t: 'select', o: BODY_FONTS, after: drawPv },
        { k: 'showMotif', l: 'Large Arabic letters in page headers', t: 'check', full: true, after: drawPv }, { k: 'heroAnimation', l: 'Code → requirement → Arabic card on the home page', t: 'check', full: true }], 'site')),
    h('div', { class: 'sticky' }, h('h3', { text: 'Preview' }), pv));
};

// ----- publications -----
const PUB_F = [
  { k: 'title', l: 'Title', full: true }, { k: 'authors', l: 'Authors', full: true, h: 'Your name is bolded automatically' },
  { k: 'venue', l: 'Venue', full: true }, { k: 'year', l: 'Year', t: 'number' },
  { k: 'type', l: 'Type', t: 'select', o: ['conference', 'journal', 'workshop', 'preprint', 'book', 'patent'] },
  { k: 'rank', l: 'Rank badge', t: 'select', o: ['', 'CORE A*', 'CORE A', 'CORE B', 'Q1', 'Q2', 'Q3'] },
  { k: 'topics', l: 'Topics (for filters)', t: 'tags', o: ['SE', 'NLP', 'Robotics', 'Mobility'] },
  { k: 'selected', l: 'Show on home page (selected papers)', t: 'check', full: true },
  { k: 'links', l: 'Links', t: 'links' }
];
let pubQ = '', pubSort = ['year', -1];
V.publications = () => {
  const P = S.data.publications;
  const tb = h('tbody');
  const draw = () => {
    const q = pubQ.toLowerCase();
    const rows = P.map((p, i) => ({ p, i })).filter(({ p }) => !q || `${p.title} ${p.authors} ${p.venue} ${p.year}`.toLowerCase().includes(q))
      .sort((a, b) => { const [k, d] = pubSort; return (a.p[k] > b.p[k] ? 1 : a.p[k] < b.p[k] ? -1 : 0) * d; });
    tb.replaceChildren(...rows.map(({ p, i }) => h('tr', { class: 'r', onclick: () => editPub(i, draw) },
      h('td', {}, h('button', { class: 'star' + (p.selected ? ' on' : ''), title: 'Show on home page', 'aria-label': 'Selected on home page', 'aria-pressed': !!p.selected, onclick: e => { e.stopPropagation(); p.selected = !p.selected; touch('publications'); draw(); } }, '★')),
      h('td', { text: p.year }), h('td', { class: 't', text: p.title }), h('td', { text: p.venue }), h('td', { text: p.rank || '' }), h('td', { text: p.type }))));
    cnt.textContent = `${rows.length} of ${P.length}`;
  };
  const cnt = h('span', { class: 'muted' });
  const th = (k, l) => h('th', { onclick: () => { pubSort = [k, pubSort[0] === k ? -pubSort[1] : 1]; draw(); } }, l);
  setTimeout(draw);
  return h('div', {}, h('div', { class: 'row' }, h('div', {}, h('h2', { text: 'Publications' }), h('p', { class: 'muted', style: 'margin:0', text: 'Click a row to edit. The star puts a paper on the home page.' })), h('span', { class: 'spacer' }),
    h('button', { class: 'b ghost', onclick: importDialog }, 'Import BibTeX / Scholar CSV'),
    h('button', { class: 'b', onclick: () => { P.unshift({ id: 'p' + Date.now(), year: new Date().getFullYear(), type: 'conference', title: '', authors: 'S. Ezzini', venue: '', rank: '', topics: [], selected: false, links: {} }); touch('publications'); editPub(0, draw); } }, '+ Add paper')),
    h('div', { class: 'row', style: 'margin:16px 0' }, h('input', { type: 'search', placeholder: 'Search title, author, venue, year', value: pubQ, style: 'max-width:420px', 'aria-label': 'Search publications', oninput: e => { pubQ = e.target.value; draw(); } }), cnt),
    h('div', { class: 'scroll' }, h('table', { class: 'tbl' }, h('thead', {}, h('tr', {}, h('th', {}, '★'), th('year', 'Year'), th('title', 'Title'), th('venue', 'Venue'), th('rank', 'Rank'), th('type', 'Type'))), tb)));
};
function editPub(i, redraw) {
  const P = S.data.publications, p = P[i];
  dialog(p.title ? 'Edit paper' : 'New paper', form(p, PUB_F, 'publications'), [
    h('button', { class: 'b danger', value: 'del', onclick: () => { P.splice(i, 1); touch('publications'); redraw(); toast('Paper deleted'); } }, 'Delete'),
    h('button', { class: 'b', value: 'ok' }, 'Done')]).addEventListener('close', redraw, { once: true });
}

// BibTeX + Scholar CSV import
function parseBib(src) {
  const out = []; const re = /@(\w+)\s*\{\s*([^,]*),/g; let m;
  while ((m = re.exec(src))) {
    let i = re.lastIndex, depth = 1;
    while (i < src.length && depth) { if (src[i] === '{') depth++; else if (src[i] === '}') depth--; i++; }
    const body = src.slice(re.lastIndex, i - 1), f = {};
    const fr = /(\w+)\s*=\s*/g; let fm;
    while ((fm = fr.exec(body))) {
      let j = fr.lastIndex, v = '';
      if (body[j] === '{') { let d = 1, k = j + 1; while (k < body.length && d) { if (body[k] === '{') d++; else if (body[k] === '}') d--; k++; } v = body.slice(j + 1, k - 1); fr.lastIndex = k; }
      else if (body[j] === '"') { const k = body.indexOf('"', j + 1); v = body.slice(j + 1, k); fr.lastIndex = k + 1; }
      else { const k = body.slice(j).search(/[,\n}]/); v = body.slice(j, j + (k < 0 ? undefined : k)); fr.lastIndex = j + Math.max(k, 0); }
      f[fm[1].toLowerCase()] = v.replace(/[{}]/g, '').replace(/\s+/g, ' ').trim();
    }
    re.lastIndex = i;
    const type = m[1].toLowerCase();
    out.push({ title: f.title || '', authors: fmtAuthors(f.author || ''), venue: f.journal || f.booktitle || f.publisher || f.school || '', year: Number(f.year) || '',
      type: type === 'article' ? 'journal' : type === 'patent' ? 'patent' : /misc|unpublished/.test(type) ? 'preprint' : 'conference', links: f.doi ? { doi: 'https://doi.org/' + f.doi } : f.url ? { pdf: f.url } : {} });
  }
  return out;
}
const fmtAuthors = a => a.split(/\s+and\s+/i).map(n => {
  const [last, first] = n.includes(',') ? n.split(',').map(s => s.trim()) : [n.trim().split(' ').pop(), n.trim().split(' ').slice(0, -1).join(' ')];
  return (first ? first.split(/[\s-]+/).filter(Boolean).map(x => x[0].toUpperCase() + '.').join(' ') + ' ' : '') + last;
}).join(', ');
function parseCSV(src) {
  const rows = []; let row = [], cell = '', q = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (q) { if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; } else if (c === '"') q = false; else cell += c; }
    else if (c === '"') q = true; else if (c === ',') { row.push(cell); cell = ''; } else if (c === '\n' || c === '\r') { if (c === '\r' && src[i + 1] === '\n') i++; row.push(cell); rows.push(row); row = []; cell = ''; } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  const hd = rows.shift().map(x => x.trim().toLowerCase()), col = n => hd.indexOf(n);
  return rows.filter(r => r[col('title')]).map(r => ({ title: r[col('title')], authors: (r[col('authors')] || '').split(';').map(s => s.trim()).filter(Boolean).map(n => { const [l, f] = n.split(',').map(x => x.trim()); return f ? f.split(/\s+/).map(x => x[0] + '.').join(' ') + ' ' + l : n; }).join(', '),
    venue: r[col('publication')] || r[col('publisher')] || '', year: Number(r[col('year')]) || '', type: /journal|transactions|letters/i.test(r[col('publication')] || '') ? 'journal' : 'conference', links: {} }));
}
const norm = t => String(t).toLowerCase().replace(/[^a-z0-9]/g, '');
function importDialog() {
  const ta = h('textarea', { rows: 10, placeholder: 'Paste BibTeX here, or choose the file you exported from Google Scholar (BibTeX or CSV).' });
  const res = h('div', { style: 'margin-top:14px' });
  let found = [];
  const analyse = txt => {
    try { found = /^\s*@/m.test(txt) ? parseBib(txt) : parseCSV(txt); } catch { found = []; }
    const have = new Set(S.data.publications.map(p => norm(p.title)));
    found.forEach(p => { p.dup = have.has(norm(p.title)); p.pick = !p.dup; });
    res.replaceChildren(found.length ? h('div', {},
      h('p', {}, h('strong', { text: `${found.filter(p => !p.dup).length} new` }), ` · ${found.filter(p => p.dup).length} already on your site (skipped)`),
      h('div', { class: 'items' }, found.map(p => h('label', { class: 'chk', style: `font-weight:500;opacity:${p.dup ? .5 : 1}` }, h('input', { type: 'checkbox', checked: p.pick, disabled: p.dup, onchange: e => { p.pick = e.target.checked; } }), `${p.year} · ${p.title} — ${p.venue}`)))) : h('p', { class: 'muted', text: txt.trim() ? 'No entries found. Check that this is BibTeX or a Scholar CSV export.' : '' }));
  };
  ta.addEventListener('input', () => analyse(ta.value));
  const fileIn = h('input', { type: 'file', accept: '.bib,.csv,.txt', onchange: async e => { const f = e.target.files[0]; if (f) { ta.value = await f.text(); analyse(ta.value); } } });
  dialog('Import publications', h('div', {},
    h('p', { class: 'muted', text: 'In Google Scholar: tick your papers → Export → BibTeX (or CSV). Duplicates are detected by title.' }),
    h('label', { class: 'f' }, 'Export file', fileIn), h('label', { class: 'f', style: 'margin-top:12px' }, 'Or paste', ta), res),
    [h('button', { class: 'b ghost', value: 'no' }, 'Cancel'), h('button', { class: 'b', value: 'ok', onclick: () => {
      const add = found.filter(p => p.pick && !p.dup).map(({ dup, pick, ...p }) => ({ id: 'p' + Math.random().toString(36).slice(2, 9), rank: '', topics: [], selected: false, ...p }));
      if (!add.length) return;
      S.data.publications.push(...add); touch('publications'); route(); toast(`Imported ${add.length} ${add.length === 1 ? "paper" : "papers"}. Review rank and topics, then publish.`);
    } }, 'Import selected')]);
}

V.news = () => h('div', {}, h('h2', { text: 'News' }), h('p', { class: 'muted', text: 'Newest first. The home page shows the top six.' }),
  listEditor(S.data.news, { one: 'news item', top: true, sum: n => n.text, sub: n => n.date, nu: () => ({ date: new Date().toLocaleDateString('en-GB', { month: 'short', year: 'numeric' }), text: '', link: '' }),
    f: [{ k: 'date', l: 'Date', h: 'e.g. Mar 2026' }, { k: 'link', l: 'Link (optional)', t: 'url' }, { k: 'text', l: 'Text', t: 'area', full: true, rows: 3 }] }, 'news'));

V.projects = () => h('div', {}, h('h2', { text: 'Projects' }), h('p', { class: 'muted', text: 'Funded and industry projects, shown on the Research page.' }),
  listEditor(S.data.projects, { one: 'project', top: true, sum: p => p.title, sub: p => `${p.years} · ${p.status}`, nu: () => ({ title: 'New project', years: String(new Date().getFullYear()), role: 'PI', funder: '', budget: '', place: '', status: 'active', summary: '' }),
    f: [{ k: 'title', l: 'Title', full: true }, { k: 'years', l: 'Years' }, { k: 'status', l: 'Status', t: 'select', o: ['active', 'completed'] }, { k: 'role', l: 'Your role' }, { k: 'funder', l: 'Funder or partner' }, { k: 'budget', l: 'Budget' }, { k: 'place', l: 'Location' }, { k: 'summary', l: 'Short description', t: 'area', full: true }] }, 'projects'));

V.team = () => {
  const T = S.data.team;
  return h('div', {}, h('h2', { text: 'Team' }), h('p', { class: 'muted', text: 'Dashed cards are placeholders. Untick “placeholder” once a real student is in.' }),
    form(T, [
      { k: 'current', l: 'Current members', t: 'list', one: 'member', sum: m => m.name, sub: m => `${m.role} · ${m.topic}`, nu: () => ({ name: '', role: 'PhD student', topic: '', since: String(new Date().getFullYear()), link: '', placeholder: false }),
        f: [{ k: 'name', l: 'Name' }, { k: 'role', l: 'Role', t: 'select', o: ['PhD student', 'MS student', 'Research assistant', 'Postdoc', 'Undergraduate', 'Visiting researcher'] }, { k: 'topic', l: 'Topic', full: true }, { k: 'since', l: 'Since' }, { k: 'link', l: 'Personal page', t: 'url' }, { k: 'placeholder', l: 'Placeholder', t: 'check' }] },
      { k: 'alumni', l: 'Alumni', t: 'list', one: 'alumnus', sum: m => m.name, sub: m => m.now || '', nu: () => ({ name: '', role: 'MS', years: '', now: '' }), f: [{ k: 'name', l: 'Name' }, { k: 'role', l: 'Degree or role' }, { k: 'years', l: 'Years' }, { k: 'now', l: 'Now at' }] },
      { k: 'collaborators', l: 'Collaborators', t: 'list', one: 'collaborator', sum: m => m.name, sub: m => m.org, nu: () => ({ name: '', org: '' }), f: [{ k: 'name', l: 'Name' }, { k: 'org', l: 'Organisation' }] }
    ], 'team'));
};

V.teaching = () => h('div', {}, h('h2', { text: 'Teaching' }),
  listEditor(S.data.teaching, { one: 'course', top: true, sum: c => `${c.code ? c.code + ': ' : ''}${c.title}`, sub: c => c.years, nu: () => ({ code: '', title: '', where: 'KFUPM', years: String(new Date().getFullYear()), level: 'Undergraduate', note: '' }),
    f: [{ k: 'code', l: 'Code' }, { k: 'title', l: 'Title' }, { k: 'where', l: 'Institution' }, { k: 'years', l: 'Years' }, { k: 'level', l: 'Level' }, { k: 'note', l: 'Note', h: 'Class size, evaluation, materials link' }] }, 'teaching'));

V.service = () => h('div', {}, h('h2', { text: 'Service and CV' }),
  form(S.data.service, [{ k: 'editorial', l: 'Editorial roles', t: 'strl', full: true }, { k: 'organisation', l: 'Conference and workshop organisation', t: 'strl', full: true }, { k: 'keynotes', l: 'Keynotes and tutorials', t: 'strl', full: true },
    { k: 'sharedTasks', l: 'Shared tasks', t: 'area', full: true }, { k: 'pc', l: 'Program committees', t: 'area', full: true }, { k: 'reviewer', l: 'Reviewing', t: 'area', full: true }], 'service'),
  h('h2', { text: 'Experience and education', style: 'margin-top:28px' }),
  listEditor(S.data.experience, { one: 'position', top: true, sum: e => e.role, sub: e => `${e.org} · ${e.years}`, nu: () => ({ years: '', role: '', org: '', place: '' }), f: [{ k: 'role', l: 'Role or degree' }, { k: 'years', l: 'Years' }, { k: 'org', l: 'Organisation' }, { k: 'place', l: 'Place' }] }, 'experience'));

V.publish = () => h('div', {}, h('h2', { text: 'Publishing' }),
  h('div', { class: 'card', style: 'margin:14px 0' }, S.api
    ? h('p', { style: 'margin:0' }, 'Connected to ', h('strong', { text: S.api.repo }), ` as ${S.api.user}. “Publish changes” commits your edits to GitHub, and Cloudflare rebuilds the site in about a minute.`)
    : h('p', { style: 'margin:0' }, h('strong', { text: 'Preview mode. ' }), 'Edits are saved as drafts in this browser only. Once the site runs on Cloudflare with the GitHub connection (see README in the project), the same button publishes straight to ezzini.me. Until then, copy the JSON below into the matching file in data/.')),
  h('h3', { text: 'Files' }),
  h('div', { class: 'items' }, FILES.map(f => h('div', { class: 'item' }, h('div', { class: 'row', style: 'padding:12px 14px' },
    h('strong', { text: `data/${f}.json` }), S.dirty.has(f) ? h('span', { class: 'dirty', text: 'unsaved' }) : null, h('span', { class: 'spacer' }),
    h('button', { class: 'b ghost sm', onclick: () => copy(JSON.stringify(S.data[f], null, 2)) }, 'Copy JSON'),
    S.dirty.has(f) ? h('button', { class: 'b danger sm', onclick: () => confirmBox(`Discard your unsaved edits to ${f}.json?`, async () => { store.del(f); S.dirty.delete(f); S.data[f] = await (await fetch(`../data/${f}.json`, { cache: 'no-store' })).json(); updDirty(); route(); }) }, 'Discard edits') : null)))));
async function copy(t) { try { await navigator.clipboard.writeText(t); toast('Copied'); } catch { toast('Copy failed: select and copy manually'); } }

// ---------- API ----------
async function put(path, content, base64, message) {
  try {
    const r = await fetch('../api/content', { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ path, content, base64, message }) });
    return r.ok;
  } catch { return false; }
}
async function publish() {
  if (!S.api) { location.hash = 'publish'; return toast('Preview mode: copy the JSON or connect GitHub'); }
  const btn = $('#publish'); btn.disabled = true; btn.textContent = 'Publishing…';
  let ok = 0;
  for (const f of [...S.dirty]) {
    if (await put(`data/${f}.json`, JSON.stringify(S.data[f], null, 2) + '\n', null, `Update ${f} from dashboard`)) { ok++; S.dirty.delete(f); store.del(f); }
  }
  btn.textContent = 'Publish changes'; updDirty();
  toast(S.dirty.size ? `Published ${ok}; ${S.dirty.size} failed. Try again.` : 'Published. ezzini.me updates in about a minute.');
}

// ---------- routing ----------
function route() {
  const id = (location.hash.slice(1) || 'overview');
  const sec = SECTIONS.find(s => s[0] === id) || SECTIONS[0];
  $('#title').textContent = sec[1];
  document.querySelectorAll('#menu a').forEach(a => a.toggleAttribute('aria-current', a.dataset.s === sec[0]));
  $('#view').replaceChildren(V[sec[0]]());
  document.querySelector('.side').classList.remove('open');
  window.scrollTo(0, 0);
}

async function start() {
  buildMenu();
  $('#toggle').onclick = () => document.querySelector('.side').classList.toggle('open');
  $('#publish').onclick = publish;
  await Promise.all(FILES.map(async f => {
    const draft = store.get(f);
    if (draft) { S.data[f] = draft; S.dirty.add(f); }
    else S.data[f] = await (await fetch(`../data/${f}.json`, { cache: 'no-store' })).json();
  }));
  try { const r = await fetch('../api/status', { cache: 'no-store' }); if (r.ok) S.api = await r.json(); } catch {}
  $('#mode').innerHTML = '';
  $('#mode').append(S.api ? h('span', {}, h('b', { text: 'Connected' }), h('br'), `${S.api.user}`) : h('span', {}, h('b', { text: 'Preview mode' }), h('br'), 'Drafts stay in this browser until GitHub is connected.'));
  updDirty();
  addEventListener('hashchange', route);
  route();
}
start().catch(e => { $('#view').textContent = 'Could not load site data: ' + e.message; });
}
