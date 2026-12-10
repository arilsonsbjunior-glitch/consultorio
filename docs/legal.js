// Monta o cabeçalho, o índice e o rodapé das páginas de Termos e Privacidade.
(() => {
  const doc = document.querySelector('main.doc'); if (!doc) return;
  const aqui = location.pathname.includes('privacidade') ? 'privacidade' : 'termos';
  doc.classList.add('lg-doc');
  const hs = [...doc.querySelectorAll('h2')];
  hs.forEach((h, i) => { if (!h.id) h.id = 's' + (i + 1); });
  const h1 = doc.querySelector('h1'), meta = doc.querySelector('.meta');
  if (meta) meta.textContent = 'Em vigor a partir de 9 de dezembro de 2026';
  const acoes = document.createElement('div'); acoes.className = 'lg-actions';
  acoes.innerHTML = `<button type="button" data-p>Imprimir ou salvar em PDF</button><a href="${aqui === 'termos' ? 'privacidade.html' : 'termos.html'}">${aqui === 'termos' ? 'Política de Privacidade' : 'Termos de Uso'}</a>`;
  (meta || h1).after(acoes);
  acoes.querySelector('[data-p]').onclick = () => window.print();
  const bar = document.createElement('header'); bar.className = 'lg-bar';
  bar.innerHTML = `<div class="in"><a class="lg-logo" href="./"><i></i><b>Paz na Psicologia</b><span>Privacidade e Termos</span></a><nav class="lg-tabs" aria-label="Documentos"><a href="privacidade.html"${aqui === 'privacidade' ? ' aria-current="page"' : ''}>Privacidade</a><a href="termos.html"${aqui === 'termos' ? ' aria-current="page"' : ''}>Termos de Uso</a></nav></div>`;
  const wrap = document.createElement('div'); wrap.className = 'lg-wrap';
  const toc = document.createElement('aside'); toc.className = 'lg-toc'; toc.id = 'toc';
  toc.innerHTML = '<b>Nesta página</b>' + hs.map(h => `<a href="#${h.id}">${h.textContent.replace(/^\d+\.\s*/, '')}</a>`).join('');
  const menu = document.createElement('button'); menu.className = 'lg-menu'; menu.type = 'button'; menu.setAttribute('aria-controls', 'toc'); menu.setAttribute('aria-expanded', 'false'); menu.textContent = '☰ Nesta página';
  menu.onclick = () => { const o = toc.classList.toggle('open'); menu.setAttribute('aria-expanded', o); };
  toc.addEventListener('click', e => { if (e.target.closest('a') && innerWidth <= 900) { toc.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); } });
  doc.before(bar); doc.before(wrap); wrap.append(toc, doc); doc.prepend(menu);
  const foot = document.createElement('footer'); foot.className = 'lg-foot';
  foot.innerHTML = `<div class="in"><span>© 2026 Paz na Psicologia</span><a href="privacidade.html">Privacidade</a><a href="termos.html">Termos de Uso</a><a href="mailto:contato@paznapsicologia.com.br">contato@paznapsicologia.com.br</a></div>`;
  document.body.append(foot);
  const top = document.createElement('button'); top.className = 'lg-top'; top.type = 'button'; top.setAttribute('aria-label', 'Voltar ao topo'); top.textContent = '↑';
  top.onclick = () => scrollTo({ top: 0 }); document.body.append(top);
  const links = [...toc.querySelectorAll('a')];
  const marca = () => {
    let k = 0; hs.forEach((h, i) => { if (h.getBoundingClientRect().top < 120) k = i; });
    links.forEach((a, i) => a.classList.toggle('on', i === k));
    top.classList.toggle('show', scrollY > 600);
  };
  addEventListener('scroll', marca, { passive: true }); marca();
})();
