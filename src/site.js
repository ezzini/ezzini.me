{
  // mobile menu
  const btn = document.querySelector('.menu'), nav = document.getElementById('nav');
  btn?.addEventListener('click', () => {
    const open = nav.classList.toggle('open');
    btn.setAttribute('aria-expanded', open);
  });

  // hero: code -> requirement -> Arabic
  const st = [...document.querySelectorAll('.morph .st')];
  if (st.length && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
    let i = 0;
    setInterval(() => { st[i].classList.remove('on'); i = (i + 1) % st.length; st[i].classList.add('on'); }, 3200);
  }

  // publications: filters + search
  const fbtns = [...document.querySelectorAll('.filters button')];
  const q = document.getElementById('q'), count = document.getElementById('count');
  if (fbtns.length) {
    let f = 'all';
    const apply = () => {
      const term = (q.value || '').toLowerCase().trim();
      let n = 0;
      document.querySelectorAll('.pub').forEach(li => {
        const okF = f === 'all' || li.dataset.type === f || li.dataset.topics.split(' ').includes(f);
        const okQ = !term || li.textContent.toLowerCase().includes(term);
        li.hidden = !(okF && okQ);
        if (!li.hidden) n++;
      });
      document.querySelectorAll('.yg').forEach(g => { g.hidden = !g.querySelector('.pub:not([hidden])'); });
      count.textContent = `Showing ${n} of ${document.querySelectorAll('.pub').length}`;
    };
    fbtns.forEach(b => b.addEventListener('click', () => {
      f = b.dataset.f;
      fbtns.forEach(x => x.setAttribute('aria-pressed', x === b));
      apply();
    }));
    q.addEventListener('input', apply);
    apply();
  }
}
