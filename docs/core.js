'use strict';
/* ===== Núcleo: conexão, utilidades, modais, gráficos, escalas e documentos ===== */
const C = window.SERENO_CONFIG || {};
const sb = window.supabase.createClient(C.SUPABASE_URL, C.SUPABASE_ANON_KEY, {
  auth: { flowType: 'implicit', persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
});
let ME = null, INFO = {}, ST = null;
const VIEWS = {}; let AFTER = [];
const appBase = () => location.origin + location.pathname;

const $ = s => document.querySelector(s);
const $$ = s => [...document.querySelectorAll(s)];
const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const p2 = n => String(n).padStart(2, '0');
const NF = new Intl.NumberFormat('pt-BR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
// cor suave e fixa para cada nome (avatar)
const avCor = n => { let h = 0; for (const c of String(n || '')) h = (h * 31 + c.charCodeAt(0)) % 9973; h = Math.round(h * 137.5) % 360; return `background:hsl(${h} 45% 93%)!important;color:hsl(${h} 35% 32%)!important`; };
const brl = n => 'R$ ' + NF.format(+n || 0);
const brlh = n => `<span class="nw num"><span class="cur">R$</span>${NF.format(+n || 0)}</span>`;
const D = x => new Date(x);
const ymd = d => `${d.getFullYear()}-${p2(d.getMonth() + 1)}-${p2(d.getDate())}`;
const hm = d => `${p2(d.getHours())}:${p2(d.getMinutes())}`;
const addDays = (d, n) => { const x = new Date(d); x.setDate(x.getDate() + n); return x; };
const startDay = d => { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; };
const startWeek = d => { const x = startDay(d); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x; };
const parseYmd = s => { const [a, b, c] = String(s).split('-').map(Number); return new Date(a, b - 1, c); };
const fDia = d => D(d).toLocaleDateString('pt-BR', { weekday: 'short', day: 'numeric', month: 'short' }).replace(/\./g, '');
const fDiaLongo = d => D(d).toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
const fHora = d => D(d).toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
const fDT = d => `${fDia(d)} · ${fHora(d)}`;
const fData = d => D(d).toLocaleDateString('pt-BR');
const fYmd = s => s ? parseYmd(s).toLocaleDateString('pt-BR') : '—';
const first = n => String(n || '').trim().split(/\s+/)[0] || '';
const ini = n => String(n || '?').trim().split(/\s+/).filter(Boolean).slice(0, 2).map(w => w[0]).join('').toUpperCase();
const MESES = ['jan', 'fev', 'mar', 'abr', 'mai', 'jun', 'jul', 'ago', 'set', 'out', 'nov', 'dez'];
const isStaff = () => !!ME && (ME.role === 'psicologo' || ME.role === 'secretaria');
const isPsi = () => !!ME && ME.role === 'psicologo';
const cxLabel = c => c === 'media' ? 'média' : (c || 'baixa');

/* ---------- erros e chamadas ---------- */
function traduz(m) {
  m = String(m || 'Algo deu errado');
  if (/Database error saving new user|não autorizado/i.test(m)) return (typeof LOGIN_TIPO !== 'undefined' && LOGIN_TIPO === 'pro') ? 'Este e-mail ainda não tem acesso. Se você é psicóloga, faça seu cadastro abaixo; se já fez, aguarde a aprovação (avisamos por e-mail).' : 'Este e-mail não está autorizado. Peça à sua psicóloga para cadastrá-lo.';
  if (/rate limit|security purposes|only request this/i.test(m)) return 'Muitas tentativas seguidas. Aguarde um minuto e tente de novo.';
  if (/JWT|not authenticated/i.test(m)) return 'Sua sessão expirou. Entre novamente.';
  if (/Failed to fetch|NetworkError/i.test(m)) return 'Sem conexão com o servidor. Verifique a internet.';
  return m;
}
async function q(p) { const { data, error } = await p; if (error) throw new Error(traduz(error.message)); return data; }
async function fn(name, body) {
  const { data, error } = await sb.functions.invoke(name, { body });
  if (error) {
    let m = error.message;
    try { const j = await error.context.json(); m = j.erro || m; } catch (_) { /* sem corpo */ }
    throw new Error(traduz(m));
  }
  if (data && data.erro) throw new Error(data.erro);
  return data;
}

/* ---------- interface ---------- */
function toast(m, err) {
  const t = $('#toast'); t.textContent = m; t.classList.toggle('err', !!err); t.classList.add('on');
  clearTimeout(t._t); t._t = setTimeout(() => t.classList.remove('on'), err ? 4200 : 2400);
}
function openModal(html) {
  $('#md').innerHTML = html; $('#ov').classList.add('on');
  setTimeout(() => { const f = $('#md').querySelector('input:not([type=hidden]),select,textarea,button'); f && f.focus(); }, 30);
}
function closeModal() { $('#ov').classList.remove('on'); $('#md').innerHTML = ''; }
function confirmBox(msg, onYes, label = 'Confirmar', danger = true) {
  openModal(`<h2>Tem certeza?</h2><p>${msg}</p><div class="row end"><button data-a="close">Voltar</button><button class="pri" id="yes" ${danger ? 'style="background:var(--bad)"' : ''}>${esc(label)}</button></div>`);
  $('#yes').onclick = async () => { $('#yes').disabled = true; try { await onYes(); closeModal(); } catch (e) { toast(e.message, true); $('#yes').disabled = false; } };
}
async function copy(txt) {
  try { await navigator.clipboard.writeText(txt); toast('Copiado'); }
  catch (_) { openModal(`<h2>Copie o texto</h2><textarea readonly style="min-height:160px">${esc(txt)}</textarea><div class="row end"><button data-a="close">Fechar</button></div>`); }
}
function download(nome, conteudo, tipo = 'text/plain') {
  const b = new Blob([conteudo], { type: tipo + ';charset=utf-8' });
  const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = nome;
  document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
function imprimir(titulo, texto) {
  $('#print').innerHTML = `<h1>${esc(titulo)}</h1><div class="txt">${esc(texto)}</div>`;
  document.body.classList.add('printing'); window.print();
  setTimeout(() => document.body.classList.remove('printing'), 800);
}
const waLink = (tel, msg) => { let d = String(tel || '').replace(/\D/g, ''); if (d && !d.startsWith('55')) d = '55' + d; return `https://wa.me/${d}?text=${encodeURIComponent(msg)}`; };
const formData = f => Object.fromEntries(new FormData(f));

/* ---------- pagamento ---------- */
function payStatus(s) {
  if (s.tipo && s.tipo !== 'sessao') return null;
  if (s.pago) return 'pago';
  if (s.pag_metodo === 'isento') return 'isento';
  if (s.status === 'cancelada' || s.status === 'remarcada') return null;
  if (['realizada', 'falta'].includes(s.status) || D(s.inicio) < new Date()) return (Date.now() - D(s.inicio) > 7 * 864e5) ? 'vencido' : 'pendente';
  return 'aberto';
}
const PAYLBL = { pago: 'pago', isento: 'isento', pendente: 'pendente', vencido: 'vencido', aberto: 'a pagar' };
const payTag = s => { const p = payStatus(s); return p ? `<span class="tag p-${p}">${PAYLBL[p]}</span>` : ''; };
const prazoDe = s => new Date(D(s.inicio).getTime() - (+INFO.prazo_pagamento_h || 24) * 36e5);
const exigePrazo = s => s.origem === 'paciente' && INFO.cancelar_sem_pagamento !== false && !s.pago && s.pag_metodo !== 'isento';
const aReceber = s => ['pendente', 'vencido'].includes(payStatus(s));

/* ---------- Pix: QR Code + copia e cola ---------- */
function qrImg(txt) {
  try { const g = window.qrcode(0, 'M'); g.addData(txt); g.make(); return `<img src="${g.createDataURL(6, 2)}" alt="QR Code Pix" style="width:min(260px,70vw);height:auto;image-rendering:pixelated;border-radius:16px;background:#fff;padding:6px">`; }
  catch (_) { return '<div class="empty">Não foi possível desenhar o QR Code. Use o código copia e cola abaixo.</div>'; }
}
let pixWatch = null;
async function pixPago(c) {
  const ss = await q(sb.from('sessions').select('id,pago').in('id', c.session_ids));
  return ss.length && ss.every(s => s.pago);
}
function pixConfirmado(c) {
  clearInterval(pixWatch); pixWatch = null;
  if (!$('#ov').classList.contains('on') || !$('#md [data-pix="' + c.id + '"]')) return;
  $('#md').innerHTML = `<div style="display:grid;justify-items:center;text-align:center;gap:12px;padding:10px 0"><div class="okmark" aria-hidden="true">✓</div><h2 style="margin:0">Pagamento confirmado</h2><p class="mut" style="margin:0">${brl(c.valor)} recebido. ${c.session_ids.length === 1 ? 'A sessão está confirmada' : 'As sessões estão confirmadas'} na agenda${isStaff() ? '' : ', e a sala de vídeo abre 15 minutos antes do horário'}.</p><button class="pri" data-a="close" style="margin-top:8px">Pronto</button></div>`;
  toast('Pagamento confirmado'); render();
}
function showPix(c, staff) {
  const auto = c.provedor === 'mercadopago';
  clearInterval(pixWatch);
  if (auto) pixWatch = setInterval(async () => { if (!$('#md [data-pix="' + c.id + '"]')) { clearInterval(pixWatch); return; } try { if (await pixPago(c)) pixConfirmado(c); } catch (_) { /* tenta de novo */ } }, 4000);
  openModal(`<h2 data-pix="${c.id}">Pix · ${brl(c.valor)}</h2>
  <div style="display:grid;justify-items:center;gap:10px;margin-bottom:14px">${qrImg(c.copia_cola)}<span class="sm mut">Abra o app do seu banco, escolha Pix → Ler QR Code.</span></div>
  <label>Pix copia e cola<textarea readonly style="min-height:96px;font-size:13px;word-break:break-all">${esc(c.copia_cola)}</textarea></label>
  ${auto ? '<div class="row" style="gap:10px;margin-top:12px"><span class="pulse" aria-hidden="true"></span><span class="sm">Aguardando o pagamento… esta tela confirma sozinha.</span></div>' : ''}
  <div class="banner" style="margin-top:12px">${auto ? 'A confirmação é automática: assim que o pagamento cair, a sessão fica confirmada na agenda e a sala é liberada.' : 'Depois de pagar, a psicóloga confirma o recebimento e a sessão fica paga.'}${c.expira_em ? ` Este código vale até <b>${fDT(c.expira_em)}</b>.` : ''} Ele fica salvo na sua tela de Pagamentos.</div>
  <div class="row end">${window.DEMO && !staff ? `<button data-a="demoPix" data-id="${c.id}">Simular pagamento aprovado</button>` : ''}<button data-a="close">Fechar</button><button class="pri" data-a="copy" data-t="${esc(c.copia_cola)}">Copiar código</button></div>`);
}

/* ---------- gráficos (SVG no tamanho real) ---------- */
function onSize(svg, draw) { const ro = new ResizeObserver(() => draw(svg.clientWidth, svg.clientHeight)); ro.observe(svg); svg._ro = ro; }
function barChart(svg, labels, A, B, cores = ['#7a1f3d', '#d9c3b8']) {
  onSize(svg, (W, H) => {
    if (!W) return;
    const mx = Math.max(1, ...A, ...B) * 1.15, l = W < 520 ? 6 : 54, b = 28, cw = (W - l - 6) / labels.length, bw = Math.min(26, cw / 3.2);
    const y = v => H - b - (v / mx) * (H - b - 12);
    let g = '';
    if (W >= 520) for (let i = 0; i <= 3; i++) { const v = mx / 3.45 * i; g += `<line x1="${l}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".12"/><text x="${l - 8}" y="${y(v) + 4}" text-anchor="end" font-size="12" fill="currentColor" opacity=".6">${v >= 1000 ? Math.round(v / 100) / 10 + 'k' : Math.round(v)}</text>`; }
    labels.forEach((lb, i) => {
      const x = l + cw * i + cw / 2;
      g += `<rect x="${x - bw - 2}" y="${y(A[i])}" width="${bw}" height="${H - b - y(A[i])}" rx="5" fill="${cores[0]}"><title>${esc(lb)}: ${brl(A[i])}</title></rect>`;
      g += `<rect x="${x + 2}" y="${y(B[i])}" width="${bw}" height="${H - b - y(B[i])}" rx="6" fill="${cores[1]}"><title>${esc(lb)}: ${brl(B[i])}</title></rect>`;
      g += `<text x="${x}" y="${H - 8}" text-anchor="middle" font-size="12" fill="currentColor" opacity=".7">${esc(lb)}</text>`;
    });
    svg.innerHTML = g;
  });
}
function lineChart(svg, pts, lo, hi, ticks) {
  onSize(svg, (W, H) => {
    if (!W) return;
    if (pts.length < 2) { svg.innerHTML = `<text x="${W / 2}" y="${H / 2}" text-anchor="middle" fill="currentColor" opacity=".6">Registros insuficientes para o gráfico</text>`; return; }
    const l = 30, x = i => l + i * (W - l - 10) / (pts.length - 1), y = v => 12 + (hi - v) * (H - 42) / (hi - lo);
    let g = '';
    (ticks || [lo, hi]).forEach(v => { g += `<line x1="${l}" x2="${W}" y1="${y(v)}" y2="${y(v)}" stroke="currentColor" opacity=".1"/><text x="2" y="${y(v) + 4}" font-size="12" fill="currentColor" opacity=".55">${v}</text>`; });
    const pl = pts.map((p, i) => `${x(i)},${y(p.v)}`).join(' ');
    g += `<polyline points="${l},${H - 30} ${pl} ${x(pts.length - 1)},${H - 30}" fill="#7a1f3d" opacity=".08"/><polyline points="${pl}" fill="none" stroke="#7a1f3d" stroke-width="3" stroke-linejoin="round" stroke-linecap="round"/>`;
    g += pts.map((p, i) => `<circle cx="${x(i)}" cy="${y(p.v)}" r="4" fill="#7a1f3d"><title>${esc(p.label)}: ${p.v}</title></circle>`).join('');
    g += `<text x="${l}" y="${H - 8}" font-size="12" fill="currentColor" opacity=".6">${esc(pts[0].label)}</text><text x="${W - 10}" y="${H - 8}" text-anchor="end" font-size="12" fill="currentColor" opacity=".6">${esc(pts[pts.length - 1].label)}</text>`;
    svg.innerHTML = g;
  });
}

/* ---------- escalas validadas (uso livre) ---------- */
const OPC4 = ['Nenhuma vez', 'Vários dias', 'Mais da metade dos dias', 'Quase todos os dias'];
const SCALES = {
  phq9: {
    nome: 'PHQ-9 · sintomas depressivos', curto: 'PHQ-9', max: 27,
    intro: 'Nas últimas 2 semanas, com que frequência você foi incomodado(a) por algum dos problemas abaixo?',
    itens: ['Pouco interesse ou pouco prazer em fazer as coisas', 'Sentir-se para baixo, deprimido(a) ou sem perspectiva', 'Dificuldade para pegar no sono ou permanecer dormindo, ou dormir mais do que de costume', 'Sentir-se cansado(a) ou com pouca energia', 'Falta de apetite ou comer demais', 'Sentir-se mal consigo mesmo(a), achar que é um fracasso ou que decepcionou sua família ou a si mesmo(a)', 'Dificuldade para se concentrar nas coisas, como ler ou ver televisão', 'Lentidão para se movimentar ou falar a ponto de outras pessoas perceberem, ou o oposto: estar tão agitado(a) que se movimenta muito mais do que de costume', 'Pensar em se ferir de alguma maneira ou que seria melhor estar morto(a)'],
    faixa: e => e <= 4 ? 'mínima' : e <= 9 ? 'leve' : e <= 14 ? 'moderada' : e <= 19 ? 'moderadamente grave' : 'grave'
  },
  gad7: {
    nome: 'GAD-7 · ansiedade generalizada', curto: 'GAD-7', max: 21,
    intro: 'Nas últimas 2 semanas, com que frequência você foi incomodado(a) pelos problemas abaixo?',
    itens: ['Sentir-se nervoso(a), ansioso(a) ou muito tenso(a)', 'Não ser capaz de impedir ou de controlar as preocupações', 'Preocupar-se muito com diversas coisas', 'Dificuldade para relaxar', 'Ficar tão agitado(a) que se torna difícil permanecer sentado(a)', 'Ficar facilmente aborrecido(a) ou irritado(a)', 'Sentir medo como se algo horrível fosse acontecer'],
    faixa: e => e <= 4 ? 'mínima' : e <= 9 ? 'leve' : e <= 14 ? 'moderada' : 'grave'
  }
};
function scaleForm(sc) {
  if (sc.tipo === 'custom') {
    const ps = Array.isArray(sc.perguntas) ? sc.perguntas : [];
    return ps.map((p, i) => `<label>${esc(p)}<textarea name="r${i}" required style="min-height:80px"></textarea></label>`).join('');
  }
  const S = SCALES[sc.tipo];
  return `<p class="mut" style="margin:0 0 6px">${esc(S.intro)}</p>` + S.itens.map((it, i) => `<fieldset style="border:1px solid var(--bd);border-radius:16px;padding:12px 14px;margin:0"><legend style="padding:0 6px;font-weight:600">${i + 1}. ${esc(it)}</legend><div class="row">${OPC4.map((o, v) => `<label class="chk" style="font-size:14px"><input type="radio" name="r${i}" value="${v}" required> ${o}</label>`).join('')}</div></fieldset>`).join('');
}
function scaleCollect(sc, form) {
  const d = formData(form);
  if (sc.tipo === 'custom') { const r = (sc.perguntas || []).map((_, i) => d['r' + i] || ''); return { r, e: null }; }
  const r = SCALES[sc.tipo].itens.map((_, i) => Number(d['r' + i]));
  return { r, e: r.reduce((a, b) => a + b, 0) };
}

/* ---------- leitura de padrões do humor (local, sem IA) ---------- */
const TEMAS = ['ansiedade', 'sono', 'trabalho', 'família', 'cansaço', 'briga', 'solidão', 'tristeza', 'medo', 'raiva', 'estudo', 'dinheiro', 'relacionamento', 'saúde', 'insônia'];
function analisaHumor(m) {
  if (m.length < 3) return '<p class="mut" style="margin:0">São necessários pelo menos 3 registros para identificar padrões.</p>';
  const avg = a => a.reduce((x, e) => x + +e.nota, 0) / a.length;
  const L7 = m.slice(-7), P7 = m.slice(-14, -7), a = avg(m), l = avg(L7), pv = P7.length ? avg(P7) : null;
  const sd = Math.sqrt(m.reduce((x, e) => x + (e.nota - a) ** 2, 0) / m.length);
  const low = m.reduce((x, e) => e.nota < x.nota ? e : x);
  const txt = e => (String(e.texto || '') + ' ' + (e.tags || []).join(' ')).toLowerCase();
  const cnt = TEMAS.map(k => [k, m.filter(e => txt(e).includes(k)).length]).filter(x => x[1]).sort((x, y) => y[1] - x[1]).slice(0, 4);
  const lowK = TEMAS.filter(k => m.filter(e => e.nota <= 2 && txt(e).includes(k)).length >= 2);
  const tr = pv == null ? 'Ainda não há duas semanas de registros para comparar.' : l - pv > .4 ? `Melhora: média dos últimos 7 registros ${l.toFixed(1)}, contra ${pv.toFixed(1)} nos 7 anteriores.` : pv - l > .4 ? `Queda: média dos últimos 7 registros ${l.toFixed(1)}, contra ${pv.toFixed(1)} nos 7 anteriores.` : `Estável: média recente em torno de ${l.toFixed(1)}.`;
  return `<ul style="margin:0;padding-left:18px;display:grid;gap:6px"><li>${tr}</li><li>Média geral ${a.toFixed(1)} em ${m.length} registros; oscilação ${sd > 1.1 ? 'alta' : sd > .6 ? 'moderada' : 'baixa'} (desvio ${sd.toFixed(1)}).</li><li>Registro mais baixo: ${fYmd(low.dia)} (nota ${low.nota})${low.texto ? ` — “${esc(low.texto)}”` : ''}.</li>${cnt.length ? `<li>Temas mais citados: ${cnt.map(c => `${esc(c[0])} (${c[1]})`).join(', ')}.</li>` : ''}${lowK.length ? `<li>Aparecem repetidamente em dias de humor baixo: <b>${lowK.map(esc).join(', ')}</b>.</li>` : ''}</ul>`;
}
const HUMOR = ['', 'Muito mal', 'Mal', 'Neutro', 'Bem', 'Muito bem'];
const EMO = ['', '😞', '🙁', '😐', '🙂', '😄'];
const TAGS = ['ansiedade', 'tristeza', 'calma', 'alegria', 'raiva', 'medo', 'cansaço', 'sono ruim', 'trabalho', 'família', 'relacionamento', 'gratidão'];

/* ---------- documentos ---------- */
function profAss() { return `${INFO.nome || ''}${INFO.crp ? ' — ' + INFO.crp : ''}${INFO.cpf ? '\nCPF ' + INFO.cpf : ''}`; }
function reciboTexto(p, sessoes) {
  const tot = sessoes.reduce((a, s) => a + +s.valor, 0);
  return `RECIBO\n\nRecebi de ${p.nome}${p.cpf ? ', CPF ' + p.cpf : ''}, a importância de ${brl(tot)}, referente a ${sessoes.length} ${sessoes.length === 1 ? 'sessão' : 'sessões'} de psicoterapia realizada(s) em: ${sessoes.map(s => fData(s.inicio)).join(', ')}.\n\nServiço prestado por ${INFO.nome || '__________'}${INFO.crp ? ', psicóloga ' + INFO.crp : ''}${INFO.cpf ? ', CPF ' + INFO.cpf : ''}.\n\n${INFO.cidade || ''}${INFO.cidade ? ', ' : ''}${fDiaLongo(new Date())}.\n\n\n______________________________\n${profAss()}`;
}
const DOCS = {
  declaracao: ['Declaração de comparecimento', p => `DECLARAÇÃO DE COMPARECIMENTO\n\nDeclaro, para os devidos fins, que ${p.nome}${p.cpf ? ', CPF ' + p.cpf : ''}, compareceu a atendimento psicológico em ${fDiaLongo(new Date())}, no horário das ____ às ____.\n\n${INFO.cidade || ''}${INFO.cidade ? ', ' : ''}${fDiaLongo(new Date())}.\n\n\n______________________________\n${profAss()}`],
  contrato: ['Contrato terapêutico', p => `CONTRATO DE PRESTAÇÃO DE SERVIÇOS PSICOLÓGICOS\n\nCONTRATANTE: ${p.nome}${p.cpf ? ', CPF ' + p.cpf : ''}${p.responsavel ? '\nRESPONSÁVEL LEGAL: ' + p.responsavel : ''}\nCONTRATADA: ${INFO.nome || ''}${INFO.crp ? ', ' + INFO.crp : ''}\n\n1. Objeto: atendimento psicológico na modalidade ${p.modo || 'online'}, em sessões de aproximadamente 50 minutos, com frequência combinada entre as partes.\n2. Valor: ${brl(p.valor)} por sessão, pago antecipadamente${INFO.pix ? ' (Pix: ' + INFO.pix + ')' : ''} ou pelo portal do paciente. Nas sessões online, a sala é liberada após a confirmação do pagamento.\n3. Cancelamentos: ${INFO.politica_texto || 'com pelo menos 24 horas de antecedência.'}\n4. Sigilo: as informações compartilhadas são protegidas pelo Código de Ética Profissional do Psicólogo, ressalvadas as exceções previstas em lei.\n5. Registros: o prontuário é mantido de forma segura pelo prazo mínimo exigido pelo Conselho Federal de Psicologia.\n6. Encerramento: qualquer das partes pode encerrar o acompanhamento, preferencialmente em sessão.\n\n${INFO.cidade || ''}${INFO.cidade ? ', ' : ''}${fDiaLongo(new Date())}.\n\n\n______________________________          ______________________________\nContratante                                          Contratada`],
  lgpd: ['Termo de consentimento (LGPD)', p => `TERMO DE CONSENTIMENTO PARA TRATAMENTO DE DADOS PESSOAIS\n(Lei nº 13.709/2018 — LGPD)\n\nEu, ${p.nome}${p.cpf ? ', CPF ' + p.cpf : ''}, autorizo ${INFO.nome || 'a psicóloga'}${INFO.crp ? ' (' + INFO.crp + ')' : ''} a coletar, registrar e armazenar meus dados pessoais e dados pessoais sensíveis de saúde exclusivamente para:\n• prestação do atendimento psicológico;\n• guarda do prontuário pelo prazo exigido pelo Conselho Federal de Psicologia;\n• emissão de documentos, recibos e cobranças;\n• envio de lembretes e comunicações sobre o atendimento.\n\nOs dados ficam em ambiente protegido, com acesso restrito, e não são compartilhados com terceiros sem meu consentimento, salvo obrigação legal. Posso solicitar a qualquer momento acesso, correção ou eliminação dos dados que não sejam de guarda obrigatória.\n\n${INFO.cidade || ''}${INFO.cidade ? ', ' : ''}${fDiaLongo(new Date())}.\n\n\n______________________________\n${p.nome}`],
  encaminhamento: ['Encaminhamento', p => `ENCAMINHAMENTO\n\nAo(À) profissional: ______________________________\n\nEncaminho ${p.nome}${p.nasc ? ', nascido(a) em ' + fYmd(p.nasc) : ''}, em acompanhamento psicológico, para avaliação e conduta em ______________________________.\n\nMotivo do encaminhamento:\n\n\nColoco-me à disposição para contato.\n\n${INFO.cidade || ''}${INFO.cidade ? ', ' : ''}${fDiaLongo(new Date())}.\n\n\n______________________________\n${profAss()}${INFO.telefone ? '\n' + INFO.telefone : ''}`]
};

/* ---------- eventos globais ---------- */
const ACT = {}, FORM = {};
document.addEventListener('click', async ev => {
  const el = ev.target.closest('[data-a]'); if (!el) return;
  const h = ACT[el.dataset.a]; if (!h) return;
  ev.preventDefault();
  try { await h(el, ev); } catch (e) { console.error(e); toast(e.message, true); }
});
document.addEventListener('submit', async ev => {
  const f = ev.target; const h = FORM[f.dataset.f]; if (!h) return;
  ev.preventDefault();
  const btn = f.querySelector('button[type=submit],button:not([type])'); if (btn) btn.disabled = true;
  try { await h(formData(f), f); } catch (e) { console.error(e); toast(e.message, true); }
  finally { if (btn && document.body.contains(btn)) btn.disabled = false; }
});
ACT.close = () => closeModal();
ACT.copy = el => copy(el.dataset.t);
$('#ov').addEventListener('click', e => { if (e.target.id === 'ov') closeModal(); });
document.addEventListener('keydown', e => { if (e.key === 'Escape') closeModal(); });
new MutationObserver(() => {
  for (const c of document.querySelectorAll('.stack td:not([data-l])')) { let i = 0, p = c; while ((p = p.previousElementSibling)) i += p.colSpan; c.dataset.l = c.closest('table').rows[0].cells[i]?.textContent || ''; }
}).observe(document.body, { childList: true, subtree: true });
ACT.pixOpen = async el => { const c = await q(sb.from('pix_charges').select('*').eq('id', el.dataset.id).single()); showPix(c, isStaff()); };
ACT.pixNew = async el => { el.disabled = true; try { const c = await fn('pix', { session_ids: el.dataset.ids.split(',') }); showPix(c, isStaff()); } finally { el.disabled = false; } };

/* ---------- Quadro de tarefas (kanban): usado pela psicóloga e pelo paciente ---------- */
let KB_VER = 'afazer';
ACT.kbVer = el => { KB_VER = el.dataset.e; $$('.kb-seg button').forEach(b => b.classList.toggle('on', b.dataset.e === KB_VER)); $$('.kb-col').forEach(k => k.classList.toggle('ver', k.dataset.e === KB_VER)); };
const KB_COLS = [['afazer', 'A fazer'], ['fazendo', 'Fazendo'], ['feito', 'Feito']];
const kbEtapa = t => t.etapa || (t.feito ? 'feito' : 'afazer');
const kbPrazo = t => { if (!t.prazo) return ''; const dif = Math.round((parseYmd(t.prazo) - startDay(new Date())) / 864e5), ok = kbEtapa(t) === 'feito';
  return `<span class="tk-prazo${!ok && dif < 0 ? ' atras' : !ok && dif <= 1 ? ' perto' : ''}">${!ok && dif < 0 ? 'atrasada · ' : 'até '}${dif === 0 ? 'hoje' : dif === 1 ? 'amanhã' : dif === -1 ? 'ontem' : fYmd(t.prazo)}</span>`; };
// opts: { editar: bool, adicionar: html do botão de nova tarefa, vazio: texto }
function kanban(ts, opts = {}) {
  const card = t => { const e = kbEtapa(t), i = KB_COLS.findIndex(c => c[0] === e);
    return `<div class="kb-card${e === 'feito' ? ' feito' : ''}" draggable="true" data-id="${t.id}"${opts.editar ? ` data-a="taskEdit"` : ''}>
      <b>${esc(t.texto)}</b>${t.detalhe ? `<span class="kb-det">${esc(t.detalhe)}</span>` : ''}
      <div class="kb-foot">${kbPrazo(t)}${e === 'feito' && t.feito_em ? `<span class="sm mut">feita em ${fData(t.feito_em)}</span>` : ''}
        <span class="kb-mv">${i > 0 ? `<button class="kb-b" data-a="kbMove" data-id="${t.id}" data-e="${KB_COLS[i - 1][0]}" aria-label="Voltar para ${KB_COLS[i - 1][1]}">‹</button>` : ''}${i < 2 ? `<button class="kb-b" data-a="kbMove" data-id="${t.id}" data-e="${KB_COLS[i + 1][0]}" aria-label="Mover para ${KB_COLS[i + 1][1]}">›</button>` : ''}</span></div></div>`; };
  AFTER.push(kbDrag);
  return `<div class="kb-seg" role="tablist">${KB_COLS.map(([k, l]) => `<button class="${KB_VER === k ? 'on' : ''}" data-a="kbVer" data-e="${k}">${l}<span>${ts.filter(t => kbEtapa(t) === k).length}</span></button>`).join('')}</div><div class="kb">${KB_COLS.map(([k, l]) => { const cs = ts.filter(t => kbEtapa(t) === k);
    return `<section class="kb-col${KB_VER === k ? ' ver' : ''}" data-e="${k}"><header><span class="kb-dot ${k}"></span>${l}<span class="kb-n">${cs.length}</span></header>
      <div class="kb-cards">${cs.map(card).join('') || `<div class="kb-vazio">${k === 'afazer' ? (opts.vazio || 'Nada por aqui.') : k === 'fazendo' ? 'Arraste para cá o que começou.' : 'O que terminar vem para cá.'}</div>`}</div>
      ${k === 'afazer' && opts.adicionar ? opts.adicionar : ''}</section>`; }).join('')}</div>`;
}
async function kbMover(id, e) {
  if (isStaff()) await q(sb.from('tasks').update({ etapa: e, feito: e === 'feito', feito_em: e === 'feito' ? new Date().toISOString() : null }).eq('id', id));
  else await q(sb.rpc('tarefa_etapa', { tid: id, e }));
  if (e === 'feito') toast('Feito ✓');
  render();
}
ACT.kbMove = el => kbMover(el.dataset.id, el.dataset.e);
function kbDrag() {
  let arr = null;
  $$('.kb-card').forEach(c => {
    c.addEventListener('dragstart', ev => { arr = c.dataset.id; c.classList.add('arr'); ev.dataTransfer.effectAllowed = 'move'; try { ev.dataTransfer.setData('text/plain', arr); } catch (_) {} });
    c.addEventListener('dragend', () => { c.classList.remove('arr'); $$('.kb-col').forEach(k => k.classList.remove('alvo')); });
  });
  $$('.kb-col').forEach(col => {
    col.addEventListener('dragover', ev => { if (!arr) return; ev.preventDefault(); col.classList.add('alvo'); });
    col.addEventListener('dragleave', ev => { if (!col.contains(ev.relatedTarget)) col.classList.remove('alvo'); });
    col.addEventListener('drop', ev => { ev.preventDefault(); col.classList.remove('alvo'); const id = arr; arr = null; const c = id && document.querySelector(`.kb-card[data-id="${id}"]`);
      if (c && c.closest('.kb-col') !== col) kbMover(id, col.dataset.e); });
  });
}
