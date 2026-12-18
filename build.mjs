// Static site generator for ezzini.me. No dependencies: `node build.mjs` reads data/*.json and writes dist/.
import { readFileSync, writeFileSync, mkdirSync, cpSync, rmSync, readdirSync, existsSync } from 'node:fs';

const D = n => JSON.parse(readFileSync(`data/${n}.json`, 'utf8'));
const site = D('site'), pubs = D('publications'), news = D('news'), projects = D('projects'),
  team = D('team'), teaching = D('teaching'), service = D('service'), exp = D('experience');
const P = site.profile, T = site.theme;
const OUT = 'dist';

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const ext = u => /^https?:/.test(u) ? ' target="_blank" rel="noopener"' : '';
const me = a => esc(a).replace(/(S\. Ezzini|Saad Ezzini|Ezzini, S(?:aad|\.)?)/g, '<span class="me">$1</span>');
const fontQ = f => f.trim().replace(/ /g, '+');

const NAV = [
  ['research', 'Research'], ['publications', 'Publications'], ['team', 'Team'],
  ['teaching', 'Teaching'], ['service', 'Service'], ['cv', 'CV'], ['contact', 'Contact']
];

function layout({ slug, title, desc, body, glyph }) {
  const fonts = [...new Set([T.headingFont, T.bodyFont])].map(f => `family=${fontQ(f)}:wght@400;500;600;700`).join('&');
  const nav = NAV.map(([s, l]) => `<a href="${s}.html"${s === slug ? ' aria-current="page"' : ''}>${l}</a>`).join('');
  return `<!DOCTYPE html>
<html lang="en"${T.showMotif ? '' : ' class="no-motif"'}>
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
${slug === 'index' ? '<meta name="claude:search" content="Multi-page academic homepage for a computer science professor, with research themes, publications with filters, team, teaching, service, CV and contact pages. Deep teal and gold design with large Arabic letters as decoration, like a modern university faculty profile or al-folio site.">\n' : ''}<meta name="description" content="${esc(desc)}">
<meta property="og:title" content="${esc(title)}"><meta property="og:description" content="${esc(desc)}"><meta property="og:image" content="${esc(P.photo)}">
<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link rel="stylesheet" href="https://fonts.googleapis.com/css2?${fonts}&family=Noto+Kufi+Arabic:wght@500;700&display=swap">
<style>:root{--deep:${T.deep};--accent:${T.accent};--gold:${T.gold};--hl:${T.highlight};--canvas-l:${T.canvas};--ink-l:${T.ink};--head-font:"${T.headingFont}";--body-font:"${T.bodyFont}"}</style>
<link rel="stylesheet" href="styles.css">
</head>
<body>
<header class="top"><div class="wrap">
<a class="brand" href="./"><i aria-hidden="true">س</i><span>${esc(P.name)}<small>${esc(P.title)} · KFUPM</small></span></a>
<button class="menu" aria-expanded="false" aria-controls="nav">Menu</button>
<nav class="nav" id="nav">${nav}</nav>
</div></header>
<main>
${body}
</main>
<footer><div class="wrap">
<div><strong>${esc(P.prefix)} ${esc(P.name)}</strong><br>${esc(P.title)}, ${esc(P.affiliation)}<br>${esc(P.email)}</div>
<div>${P.links.map(l => `<a href="${esc(l.url)}"${ext(l.url)}>${esc(l.label)}</a>`).join(' · ')}</div>
<div class="muted" style="color:#9fbab4">© ${new Date().getFullYear()} · Updated ${new Date().toISOString().slice(0, 10)}</div>
</div></footer>
<script src="site.js" defer></script>
</body>
</html>`;
}

const head = (title, lead, glyph, kicker) => `<section class="band pagehead" data-glyph="${glyph}"><div class="wrap">
${kicker ? `<span class="kicker">${esc(kicker)}</span>` : ''}<h1>${esc(title)}</h1>${lead ? `<p>${esc(lead)}</p>` : ''}</div></section>`;

const links = l => {
  const k = [['pdf', 'PDF'], ['doi', 'DOI'], ['code', 'Code'], ['slides', 'Slides'], ['data', 'Data']].filter(([k]) => l?.[k]);
  return k.length ? `<div class="lk">${k.map(([k, n]) => `<a href="${esc(l[k])}"${ext(l[k])}>${n}</a>`).join('')}</div>` : '';
};
const pubItem = p => `<li class="pub" data-type="${p.type}" data-topics="${esc((p.topics || []).join(' '))}" data-year="${p.year}">
<p class="t">${esc(p.title)}${p.rank ? `<span class="pill${p.rank === 'CORE A*' ? ' star' : ''}">${esc(p.rank)}</span>` : ''}${p.type === 'patent' ? '<span class="pill">Patent</span>' : ''}</p>
${p.authors ? `<p class="a">${me(p.authors)}</p>` : ''}<p class="v"><em>${esc(p.venue)}</em>, ${p.year}</p>${links(p.links)}</li>`;
const sorted = [...pubs].sort((a, b) => b.year - a.year);

// ---------- pages ----------
const pages = {};

pages.index = layout({
  slug: 'index', title: `${P.name} · ${P.title}, KFUPM`, desc: P.tagline,
  body: `<section class="band hero" data-glyph="ع"><div class="wrap">
<div>
<span class="kicker">${esc(P.title)} · ${esc(P.units[0])}</span>
<h1>${esc(P.name)}${P.nameAr ? `<br><span class="ar" style="font-size:.55em;color:var(--gold)">${esc(P.nameAr)}</span>` : ''}</h1>
<p class="who">${esc(P.affiliation)}</p>
<p class="lead">${esc(P.tagline)}</p>
<div class="cta"><a class="btn gold" href="publications.html">Publications</a><a class="btn ghost" href="research.html">Research</a><a class="btn ghost" href="${esc(P.cv)}">Download CV</a><a class="btn ghost" href="contact.html">Contact</a></div>
</div>
<div class="portrait"><img src="${esc(P.photo)}" alt="Portrait of ${esc(P.name)}" width="720" height="720">
${T.heroAnimation ? `<div class="morph" aria-label="Code, requirement and Arabic sentence expressing the same rule">
<div class="st on"><b>Code</b><code>assert amount &lt;= balance</code></div>
<div class="st"><b>Requirement</b>The system shall reject withdrawals above the balance.</div>
<div class="st"><b>بالعربية</b><div class="ar">يرفض النظام أي سحب يتجاوز الرصيد.</div></div>
</div>` : ''}</div>
</div></section>
<div class="stats"><div class="wrap">${site.stats.map(s => `<div class="stat"><strong>${esc(s.value)}</strong><span>${esc(s.label)}</span></div>`).join('')}</div></div>
<section><div class="wrap">
<div class="sec-head"><div><span class="kicker">Research themes</span><h2>Where software, language and robots meet</h2></div><a href="research.html">All research →</a></div>
<div class="themes">${site.themes.map(t => `<div class="card theme"><span class="g" aria-hidden="true">${esc(t.glyph)}</span><h3>${esc(t.name)}</h3><ul>${t.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</div>
</div></section>
<section style="padding-top:0"><div class="wrap two">
<div><div class="sec-head"><h2>News</h2></div><ul class="news">${news.slice(0, 6).map(n => `<li><time>${esc(n.date)}</time><span>${n.link ? `<a href="${esc(n.link)}"${ext(n.link)}>${esc(n.text)}</a>` : esc(n.text)}</span></li>`).join('')}</ul></div>
<div><div class="sec-head"><h2>Selected papers</h2><a href="publications.html">All ${pubs.length} →</a></div><ul class="pubs">${sorted.filter(p => p.selected).slice(0, 5).map(pubItem).join('')}</ul></div>
</div></section>
${site.openPositions.show ? `<section class="sand"><div class="wrap join"><div><span class="kicker">Open positions</span><h2>${esc(site.openPositions.title)}</h2><p style="max-width:62ch;margin:0">${esc(site.openPositions.text)}</p></div><a class="btn gold" href="contact.html">How to apply</a></div></section>` : ''}`
});

pages.research = layout({
  slug: 'research', title: `Research · ${P.name}`, desc: 'Research themes and funded projects.',
  body: `${head('Research', P.bio[1], 'ب', 'Research')}
<section><div class="wrap"><div class="themes">${site.themes.map(t => `<div class="card theme"><span class="g" aria-hidden="true">${esc(t.glyph)}</span><h3>${esc(t.name)}</h3><ul>${t.items.map(i => `<li>${esc(i)}</li>`).join('')}</ul></div>`).join('')}</div></div></section>
<section style="padding-top:0"><div class="wrap">
<div class="sec-head"><div><span class="kicker">Projects and funding</span><h2>Projects</h2></div></div>
<div class="grid3">${projects.map(p => `<div class="card proj"><div class="meta"><span class="status ${p.status}">${p.status === 'active' ? 'Active' : 'Completed'}</span><span class="tag">${esc(p.years)}</span></div><h3>${esc(p.title)}</h3><span class="tag">${esc([p.role, p.funder, p.budget, p.place].filter(Boolean).join(' · '))}</span>${p.summary ? `<p class="muted" style="margin:6px 0 0;font-size:15px">${esc(p.summary)}</p>` : ''}</div>`).join('')}
<div class="card proj ph"><h3>More projects coming</h3><span class="tag">Project pages with descriptions, demos and datasets will appear here.</span></div></div>
</div></section>`
});

const years = [...new Set(sorted.map(p => p.year))];
const maxY = Math.max(...years.map(y => pubs.filter(p => p.year === y).length));
pages.publications = layout({
  slug: 'publications', title: `Publications · ${P.name}`, desc: 'Papers, journal articles and patents.',
  body: `${head('Publications', `${pubs.length} entries. Full list and citations on Google Scholar.`, 'ن', 'Publications')}
<section><div class="wrap">
<div class="strip" aria-label="Publications per year">${[...years].reverse().map(y => { const n = pubs.filter(p => p.year === y).length; return `<div><span>${n}</span><i style="height:${Math.round(n / maxY * 60) + 4}px"></i><span>${y}</span></div>`; }).join('')}</div>
<div class="filters" role="group" aria-label="Filter publications">
<button aria-pressed="true" data-f="all">All</button><button aria-pressed="false" data-f="journal">Journals</button><button aria-pressed="false" data-f="conference">Conferences</button><button aria-pressed="false" data-f="patent">Patents</button>
<button aria-pressed="false" data-f="SE">Software Eng.</button><button aria-pressed="false" data-f="NLP">NLP</button><button aria-pressed="false" data-f="Robotics">Robotics</button>
<input type="search" id="q" placeholder="Search titles, authors, venues" aria-label="Search publications"></div>
<p class="muted" id="count" style="font-size:14px"></p>
${years.map(y => `<div class="yg" data-y="${y}"><div class="year">${y}</div><ul class="pubs">${sorted.filter(p => p.year === y).map(pubItem).join('')}</ul></div>`).join('')}
<p style="margin-top:32px"><a href="${esc(P.links[0].url)}" target="_blank" rel="noopener">Google Scholar profile →</a></p>
</div></section>`
});

pages.team = layout({
  slug: 'team', title: `Team · ${P.name}`, desc: 'Students, alumni and collaborators.',
  body: `${head('Team', 'Students and researchers I supervise, and the people I work with.', 'ف', 'Team')}
<section><div class="wrap">
<div class="sec-head"><h2>Current members</h2></div>
<div class="grid3">${team.current.map(m => `<div class="card person${m.placeholder ? ' ph' : ''}"><span class="avatar" aria-hidden="true">${m.placeholder ? '؟' : esc(m.name[0])}</span><div><strong>${m.link ? `<a href="${esc(m.link)}"${ext(m.link)}>${esc(m.name)}</a>` : esc(m.name)}</strong><br><span class="tag">${esc(m.role)} · since ${esc(m.since)}</span><br><span class="tag">${esc(m.topic)}</span></div></div>`).join('')}</div>
${team.current.some(m => m.placeholder) ? '<p class="muted" style="font-size:14px;margin-top:12px">Placeholder entries: the student list will be added soon.</p>' : ''}
${team.alumni.length ? `<div class="sec-head" style="margin-top:48px"><h2>Alumni</h2></div><ul class="rows">${team.alumni.map(a => `<li><span class="w">${esc(a.years || '')}</span><span><strong>${esc(a.name)}</strong>, ${esc(a.role || '')}${a.now ? ` · now ${esc(a.now)}` : ''}</span></li>`).join('')}</ul>` : ''}
<div class="sec-head" style="margin-top:48px"><h2>Collaborators</h2></div>
<div class="grid3">${team.collaborators.map(c => `<div class="card" style="padding:16px 20px"><strong>${esc(c.name)}</strong><br><span class="tag">${esc(c.org)}</span></div>`).join('')}</div>
</div></section>
${site.openPositions.show ? `<section class="sand"><div class="wrap join"><div><h2>${esc(site.openPositions.title)}</h2><p style="max-width:62ch;margin:0">${esc(site.openPositions.text)}</p></div><a class="btn gold" href="contact.html">Get in touch</a></div></section>` : ''}`
});

pages.teaching = layout({
  slug: 'teaching', title: `Teaching · ${P.name}`, desc: 'Courses taught at KFUPM and Lancaster University.',
  body: `${head('Teaching', 'Courses at KFUPM and Lancaster University, plus tutorials and invited lectures.', 'ت', 'Teaching')}
<section><div class="wrap"><ul class="rows">${teaching.map(c => `<li><span class="w">${esc(c.years)}</span><span><strong>${c.code ? esc(c.code) + ': ' : ''}${esc(c.title)}</strong><br><span class="tag">${esc([c.where, c.level, c.note].filter(Boolean).join(' · '))}</span></span></li>`).join('')}</ul></div></section>`
});

pages.service = layout({
  slug: 'service', title: `Service · ${P.name}`, desc: 'Editorial roles, conference and workshop organisation, shared tasks, talks.',
  body: `${head('Service', 'Editorial work, conference and workshop organisation, shared tasks and talks.', 'خ', 'Service')}
<section><div class="wrap two">
<div><h2>Editorial</h2><ul class="bullets">${service.editorial.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
<h2 style="margin-top:40px">Keynotes and tutorials</h2><ul class="bullets">${service.keynotes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>
<div><h2>Organisation</h2><ul class="bullets">${service.organisation.map(x => `<li>${esc(x)}</li>`).join('')}</ul>
<h2 style="margin-top:40px">Shared tasks</h2><p>${esc(service.sharedTasks)}</p></div>
</div></section>
<section class="sand"><div class="wrap two"><div><h3>Program committees</h3><p class="muted">${esc(service.pc)}</p></div><div><h3>Reviewing</h3><p class="muted">${esc(service.reviewer)}</p></div></div></section>`
});

pages.cv = layout({
  slug: 'cv', title: `CV · ${P.name}`, desc: 'Curriculum vitae.',
  body: `${head('Curriculum vitae', '', 'س', 'CV')}
<section><div class="wrap two">
<div class="bio">${P.bio.map(p => `<p>${esc(p)}</p>`).join('')}<p><a class="btn gold" href="${esc(P.cv)}">Download full CV (PDF)</a></p></div>
<div><h2>Experience and education</h2><ul class="rows">${exp.map(e => `<li><span class="w">${esc(e.years)}</span><span><strong>${esc(e.role)}</strong><br><span class="tag">${esc(e.org)} · ${esc(e.place)}</span></span></li>`).join('')}</ul>
<h2 style="margin-top:40px">Awards</h2><ul class="bullets">${site.awards.map(a => `<li>${esc(a)}</li>`).join('')}</ul></div>
</div></section>`
});

pages.contact = layout({
  slug: 'contact', title: `Contact · ${P.name}`, desc: 'Email, office and office hours.',
  body: `${head('Contact', 'Email is the best way to reach me.', 'و', 'Contact')}
<section><div class="wrap two">
<div class="card"><h3>Email</h3><p><a href="mailto:${esc(P.email)}">${esc(P.email)}</a></p><h3>Phone</h3><p>${esc(P.phone)}</p><h3>Office</h3><p>${esc(P.office)}</p><h3>Office hours</h3><p style="margin:0">${esc(P.officeHours)}</p></div>
<div><h2>Prospective students</h2><p>${esc(site.openPositions.text)}</p><h3 style="margin-top:28px">Elsewhere</h3><ul class="bullets">${P.links.map(l => `<li><a href="${esc(l.url)}"${ext(l.url)}>${esc(l.label)}</a></li>`).join('')}</ul></div>
</div></section>`
});

pages['404'] = layout({ slug: '', title: 'Page not found', desc: '', body: `${head('Page not found', 'That page does not exist. Try the menu above.', '؟')}` });

// ---------- write ----------
rmSync(OUT, { recursive: true, force: true });
mkdirSync(`${OUT}/data`, { recursive: true });
for (const [n, html] of Object.entries(pages)) writeFileSync(`${OUT}/${n}.html`, html);
cpSync('public', OUT, { recursive: true });
cpSync('src/styles.css', `${OUT}/styles.css`);
cpSync('src/site.js', `${OUT}/site.js`);
if (existsSync('dashboard')) cpSync('dashboard', `${OUT}/dashboard`, { recursive: true });
for (const f of readdirSync('data')) cpSync(`data/${f}`, `${OUT}/data/${f}`);
writeFileSync(`${OUT}/robots.txt`, 'User-agent: *\nDisallow: /dashboard\nDisallow: /api/\n');
console.log('Built', Object.keys(pages).length, 'pages into', OUT);
