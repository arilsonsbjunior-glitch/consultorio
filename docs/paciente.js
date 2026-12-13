'use strict';
/* ===== Portal do paciente ===== */
const quandoRel = d => {
  const ms = D(d) - new Date(), h = ms / 36e5;
  if (ms < 0) return 'agora';
  if (h < 1) return `em ${Math.max(1, Math.round(ms / 6e4))} min`;
  if (h < 24) return `em ${Math.round(h)} h`;
  const dd = Math.round((startDay(d) - startDay(new Date())) / 864e5);
  return dd === 1 ? 'amanhã' : `em ${dd} dias`;
};
const maxRem = () => (INFO.max_remarcacoes ?? 1);
const antecOk = s => D(s.inicio) - new Date() >= (+INFO.politica_cancel_h || 24) * 36e5;
const podeRemarcar = s => (s.remarcacoes || 0) < maxRem() && antecOk(s);
const motivoSemRemarcar = s => (s.remarcacoes || 0) >= maxRem() ? 'Já remarcada uma vez. Para mudar de novo, fale com sua psicóloga.' : !antecOk(s) ? `Menos de ${+INFO.politica_cancel_h || 24} h para a sessão: para remarcar ou cancelar, fale com sua psicóloga.` : '';
const pagoOk = s => s.pago || s.pag_metodo === 'isento';

VIEWS.inicio = async () => {
  const now = new Date();
  const [ss, an, sc, md] = await Promise.all([
    q(sb.from('sessions').select('*').eq('tipo', 'sessao').not('status', 'in', '(cancelada,remarcada)').gte('inicio', new Date(now - 3 * 36e5).toISOString()).order('inicio').limit(6)),
    q(sb.from('anamnese').select('status').maybeSingle()),
    q(sb.from('scales').select('id').eq('status', 'pendente')),
    q(sb.from('mood').select('nota').eq('dia', ymd(now)).maybeSingle())
  ]);
  const nx = ss.find(s => D(s.inicio).getTime() + (s.dur + 30) * 6e4 > now.getTime());
  const pend = (an?.status === 'solicitada' ? 1 : 0) + sc.length;
  let acao = '';
  if (nx) {
    const abre = new Date(D(nx.inicio) - 15 * 6e4);
    const bts = [];
    if (!pagoOk(nx)) bts.push(`<button class="pri" data-a="pay" data-ids="${nx.id}">Pagar agora · ${brl(nx.valor)}</button>`);
    if (exigePrazo(nx)) bts.unshift(`<p class="sm" style="flex-basis:100%;margin:0 0 4px"><b>Pague até ${fDiaLongo(prazoDe(nx))} às ${fHora(prazoDe(nx))}</b> para garantir o horário.</p>`);
    else if (nx.modo === 'online') bts.push(now >= abre ? `<a class="btn pri" href="#sala-${nx.id}">Entrar na sessão</a>` : `<button class="pri" disabled>A sala abre às ${fHora(abre)}</button>`);
    if (nx.status === 'agendada' && D(nx.inicio) > now) bts.push(`<button data-a="confirm" data-id="${nx.id}">Confirmar presença</button>`);
    acao = bts.join('');
  }
  return `<div class="top"><div><p class="mut cap" style="margin:0">${fDiaLongo(now)}</p><h1>Olá${ME.nome ? ', ' + esc(first(ME.nome)) : ''}</h1></div></div>
  <div class="grid">
   <section class="card sec c7"><div class="big">${nx ? 'Próxima sessão' : 'Sem sessão marcada'}<small>${nx ? `${fDiaLongo(nx.inicio)} às ${fHora(nx.inicio)} · ${quandoRel(nx.inicio)}` : 'Escolha um horário livre na agenda da sua psicóloga.'}</small></div>
    ${nx ? `<ol class="passos"><li class="ok">Horário reservado</li><li class="${pagoOk(nx) ? 'ok' : 'atual'}">${pagoOk(nx) ? 'Pagamento confirmado' : 'Pagar a sessão'}</li><li class="${pagoOk(nx) ? 'atual' : ''}">${nx.modo === 'online' ? 'Entrar na sala' : 'Sessão presencial'}</li></ol>
     <p class="sm mut">${nx.modo === 'online' ? (pagoOk(nx) ? 'A sala de vídeo abre 15 minutos antes do horário. Use fones e um lugar reservado.' : 'A sala de vídeo é liberada assim que o pagamento é confirmado.') : 'Sessão presencial.'}</p>
     <div class="row" style="margin-top:12px">${acao}</div>` : `<div class="row" style="margin-top:16px"><button class="pri" data-a="book">Agendar sessão</button></div>`}</section>
   <div class="c5 stackc">
    <section class="glass sec"><h2>Como você está hoje?</h2>${md ? `<p style="margin:0">Registrado: <b>${EMO[md.nota]} ${HUMOR[md.nota]}</b>. <a href="#humor">Adicionar detalhes</a></p>` : `<div class="emo">${[1, 2, 3, 4, 5].map(n => `<button data-a="moodQuick" data-n="${n}" aria-label="${HUMOR[n]}">${EMO[n]}</button>`).join('')}</div><p class="sm mut" style="margin:10px 0 0">Toque em um rosto. Você pode detalhar no diário.</p>`}</section>
    <section class="glass sec"><h2>Pendências</h2>${pend ? `<a class="pill" href="#formularios" style="text-decoration:none"><span class="tag p-aberto">${pend}</span><span class="grow">${an?.status === 'solicitada' ? 'Ficha inicial' : ''}${an?.status === 'solicitada' && sc.length ? ' e ' : ''}${sc.length ? sc.length + (sc.length === 1 ? ' questionário' : ' questionários') : ''} para responder</span>→</a>` : '<div class="empty">Nada pendente.</div>'}</section>
   </div>
  </div>`;
};
ACT.confirm = async el => { await q(sb.rpc('patient_confirm', { sid: el.dataset.id })); toast('Presença confirmada'); render(); };
ACT.moodQuick = async el => { await q(sb.from('mood').upsert({ patient_id: ME.patient_id, dia: ymd(new Date()), nota: +el.dataset.n }, { onConflict: 'patient_id,dia' })); toast('Registrado. Obrigada!'); render(); };
ACT.pay = el => {
  const ids = el.dataset.ids;
  openModal(`<h2>Como você quer pagar?</h2><div class="list">
   <button class="pill" data-a="pixNew" data-ids="${ids}"><span class="grow"><b>Pix</b><br><span class="sm mut">QR Code e copia e cola, salvos no app</span></span>→</button>
   <button class="pill" data-a="payCard" data-ids="${ids}"><span class="grow"><b>Cartão de crédito</b><br><span class="sm mut">Pagamento seguro pelo Mercado Pago</span></span>→</button></div>
   <div class="row end"><button data-a="close">Voltar</button></div>`);
};
ACT.payCard = async el => {
  el.disabled = true;
  try { const r = await fn('pagamento', { session_ids: el.dataset.ids.split(',') }); location.href = r.url; }
  catch (e) {
    el.disabled = false;
    if (INFO.pix) openModal(`<h2>Pagamento</h2><p>${esc(e.message)}</p><p>Chave Pix: <b>${esc(INFO.pix)}</b></p><div class="row end"><button data-a="copy" data-t="${esc(INFO.pix)}">Copiar chave</button><button class="pri" data-a="close">Ok</button></div>`);
    else toast(e.message, true);
  }
};

VIEWS.sessoes = async () => {
  const now = new Date();
  const ss = await q(sb.from('sessions').select('*').eq('tipo', 'sessao').order('inicio', { ascending: false }).limit(60));
  const fut = ss.filter(s => D(s.inicio) > new Date(now - 90 * 6e4) && !['cancelada', 'remarcada'].includes(s.status)).reverse();
  const pas = ss.filter(s => !fut.includes(s)).slice(0, 20);
  return `<div class="top"><h1>Minhas sessões</h1><button class="pri" data-a="book">Reservar horário</button></div>
  <p class="mut" style="margin:-10px 6px 0">Escolha um horário livre na agenda. Cada sessão pode ser remarcada uma vez, com ${+INFO.politica_cancel_h || 24} h de antecedência. ${INFO.cancelar_sem_pagamento !== false ? `O pagamento deve ser feito até ${+INFO.prazo_pagamento_h || 24} horas antes da sessão; sem ele, o horário é liberado.` : ''} A sala online abre só para sessões pagas.</p>
  <section class="glass sec"><h2>Próximas</h2><div class="list">${fut.map(s => `<div class="pill"><span class="grow"><b class="cap">${fDiaLongo(s.inicio)}</b> · <span class="num">${fHora(s.inicio)}</span><br><span class="sm mut">${s.modo} · <span class="s-${s.status}">${s.status}</span></span> ${payTag(s)}${exigePrazo(s) ? `<br><span class="sm p-pendente">Pague até ${fDT(prazoDe(s))} para garantir o horário</span>` : ''}${motivoSemRemarcar(s) ? `<br><span class="sm mut">${motivoSemRemarcar(s)}</span>` : ''}</span>
   <span class="row acts" style="justify-content:flex-end">${s.status === 'agendada' ? `<button class="sm" data-a="confirm" data-id="${s.id}">Confirmar</button>` : ''}${podeRemarcar(s) ? `<button class="sm" data-a="book" data-sid="${s.id}">Remarcar</button>` : ''}${antecOk(s) ? `<button class="sm danger" data-a="pcancel" data-id="${s.id}">Cancelar</button>` : ''}</span></div>`).join('') || '<div class="empty">Nenhuma sessão marcada.</div>'}</div>
   <p class="sm mut" style="margin-top:12px">${esc(INFO.politica_texto || '')}</p></section>
  <section class="glass sec"><h2>Anteriores</h2><table class="stack"><thead><tr><th>Data</th><th>Situação</th><th>Pagamento</th></tr></thead><tbody>${pas.map(s => `<tr><td class="nw">${fDT(s.inicio)}</td><td class="s-${s.status}">${s.status}</td><td>${payTag(s) || '—'}</td></tr>`).join('') || '<tr><td colspan="3" class="mut">Nenhuma ainda.</td></tr>'}</tbody></table></section>`;
};
/* Escolha de horário no estilo do Google Agenda: primeiro o dia, depois os horários daquele dia */
let SLOTS = { L: [], sel: '', sid: '' };
function slotPicker(L, sid) {
  const g = {}; L.forEach(t => { const k = ymd(D(t)); (g[k] = g[k] || []).push(t); });
  const dias = Object.keys(g).slice(0, 21);
  if (!SLOTS.sel || !g[SLOTS.sel]) SLOTS.sel = dias[0];
  SLOTS.L = L; SLOTS.sid = sid || '';
  const d0 = parseYmd(SLOTS.sel);
  const manha = (g[SLOTS.sel] || []).filter(t => D(t).getHours() < 12), tarde = (g[SLOTS.sel] || []).filter(t => D(t).getHours() >= 12 && D(t).getHours() < 18), noite = (g[SLOTS.sel] || []).filter(t => D(t).getHours() >= 18);
  const grupo = (n, ts) => ts.length ? `<div class="slg"><span>${n}</span><div class="slh">${ts.map(t => `<button class="slb" data-a="pickSlot" data-ts="${t}" data-sid="${SLOTS.sid}">${fHora(t)}</button>`).join('')}</div></div>` : '';
  return `<div class="slp" id="slp">
    <div class="sld">${dias.map(k => { const d = parseYmd(k); return `<button class="sldia${k === SLOTS.sel ? ' on' : ''}" data-a="slDay" data-d="${k}"><small>${d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}</small><b>${d.getDate()}</b><small>${d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</small></button>`; }).join('')}</div>
    <div class="slt cap">${d0.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' })}</div>
    ${grupo('Manhã', manha)}${grupo('Tarde', tarde)}${grupo('Noite', noite)}
  </div>`;
}
ACT.slDay = el => { SLOTS.sel = el.dataset.d; const c = $('#slp'); if (c) { const sc = c.querySelector('.sld').scrollLeft; c.outerHTML = slotPicker(SLOTS.L, SLOTS.sid); const n = $('#slp .sld'); if (n) n.scrollLeft = sc; } };
ACT.book = async el => {
  const sid = el.dataset.sid || '';
  if (sid) {
    const s0 = await q(sb.from('sessions').select('*').eq('id', sid).single());
    if (!podeRemarcar(s0)) { toast(motivoSemRemarcar(s0), true); return; }
  }
  const L = await q(sb.rpc('free_slots', { dias: 30 }));
  if (!L.length) { openModal(`<h2>Sem horários livres</h2><p>Não há horários disponíveis nos próximos 30 dias. Fale com sua psicóloga.</p><div class="row end"><button class="pri" data-a="close">Ok</button></div>`); return; }
  SLOTS.sel = '';
  openModal(`<h2>${sid ? 'Escolha o novo horário' : 'Agendar sessão'}</h2>${sid ? '<p class="sm mut" style="margin:-4px 0 14px">Cada sessão pode ser remarcada <b>uma vez</b> pelo app.</p>' : ''}${slotPicker(L, sid)}<div class="row end" style="margin-top:14px"><button data-a="close">Fechar</button></div>`);
};
ACT.pickSlot = el => {
  const t = el.dataset.ts, sid = el.dataset.sid;
  confirmBox(`${sid ? 'Remarcar para' : 'Agendar'} <b>${fDiaLongo(t)} às ${fHora(t)}</b>?`, async () => {
    if (sid) { await q(sb.rpc('patient_reschedule', { sid, novo: t })); fn('notificar', { tipo: 'remarcacao', session_id: sid }).catch(() => {}); toast('Sessão remarcada'); render(); return; }
    const nid = await q(sb.rpc('patient_book', { novo: t }));
    fn('notificar', { tipo: 'agendamento', session_id: nid }).catch(() => {});
    render();
    setTimeout(() => {
      const pz = new Date(D(t).getTime() - (+INFO.prazo_pagamento_h || 24) * 36e5);
      openModal(`<h2>Horário reservado</h2><p><b class="cap">${fDiaLongo(t)}</b> às <b>${fHora(t)}</b>.</p>
      <div class="banner">Para garantir o horário, faça o pagamento até <b>${fDiaLongo(pz)} às ${fHora(pz)}</b>.${INFO.cancelar_sem_pagamento !== false ? ' Depois disso, o horário volta a ficar livre.' : ''} O link da sala de vídeo é liberado assim que o pagamento é confirmado.</div>
      <div class="row end"><button data-a="close">Pagar depois</button><button class="pri" data-a="pay" data-ids="${nid}">Pagar agora</button></div>`);
    }, 60);
  }, sid ? 'Remarcar' : 'Reservar', false);
};
ACT.pcancel = el => confirmBox(`Cancelar esta sessão?<br><span class="sm mut">${esc(INFO.politica_texto || '')}</span>`, async () => { await q(sb.rpc('patient_cancel', { sid: el.dataset.id })); toast('Sessão cancelada'); render(); }, 'Cancelar sessão');

VIEWS.pagamentos = async () => {
  const [ss, px] = await Promise.all([
    q(sb.from('sessions').select('*').eq('tipo', 'sessao').not('status', 'in', '(cancelada,remarcada)').order('inicio', { ascending: false }).limit(80)),
    q(sb.from('pix_charges').select('*').order('created_at', { ascending: false }).limit(20))
  ]);
  const ab = ss.filter(s => ['pendente', 'vencido', 'aberto'].includes(payStatus(s))).reverse(), pg = ss.filter(s => s.pago);
  const tot = ab.reduce((a, s) => a + +s.valor, 0), ids = ab.map(s => s.id).join(',');
  const pagas = new Set(pg.map(s => s.id));
  const pixAb = px.find(c => c.status === 'pendente' && !c.session_ids.every(i => pagas.has(i)) && (!c.expira_em || D(c.expira_em) > new Date()));
  return `<div class="top"><h1>Pagamentos</h1></div>
  <section class="card sec">
   <p class="mut" style="margin:0 0 6px">${ab.length ? 'Em aberto' : 'Tudo em dia'}</p>
   <div class="valor">${brlh(tot)}</div>
   ${ab.length ? `<p class="mut sm" style="margin:8px 0 18px">${ab.map(s => fDT(s.inicio)).join(' · ')}</p>
   <div class="row"><button class="vinho" data-a="pixNew" data-ids="${ids}">Pagar com Pix</button><button data-a="payCard" data-ids="${ids}">Cartão de crédito</button>${pixAb ? `<button class="ghost" data-a="pixOpen" data-id="${pixAb.id}">Ver Pix já gerado</button>` : ''}</div>` : '<p class="mut sm" style="margin:8px 0 0">Obrigada! Não há nada para pagar.</p>'}
  </section>
  <section class="card sec"><h2>Histórico</h2><div class="list">${pg.map(s => `<div class="pill"><span class="grow"><b style="font-weight:600">${fDT(s.inicio)}</b><br><span class="sm mut">Pago${s.pago_em ? ' em ' + fData(s.pago_em) : ''}${s.pag_metodo ? ' · ' + esc(s.pag_metodo) : ''}</span></span><span class="nw num" style="font-weight:600">${brl(s.valor)}</span><button class="sm ghost" data-a="precibo" data-id="${s.id}">Recibo</button></div>`).join('') || '<div class="empty">Nenhum pagamento ainda.</div>'}</div></section>`;
};
FORM.paySel = async () => {
  const ids = [...$$('form[data-f=paySel] input:checked')].map(i => i.name.slice(2));
  if (!ids.length) throw new Error('Selecione pelo menos uma sessão');
  const b = document.createElement('button'); b.dataset.ids = ids.join(','); await ACT.pay(b);
};
ACT.precibo = async el => {
  const [p, s] = await Promise.all([q(sb.from('patients').select('*').eq('id', ME.patient_id).single()), q(sb.from('sessions').select('*').eq('id', el.dataset.id).single())]);
  imprimir('Recibo', reciboTexto(p, [s]));
};

VIEWS.humor = async () => {
  const m = await q(sb.from('mood').select('*').order('dia'));
  const hoje = m.find(e => e.dia === ymd(new Date()));
  AFTER.push(() => { const s = $('#pmood'); s && lineChart(s, m.slice(-30).map(e => ({ label: fYmd(e.dia).slice(0, 5), v: e.nota })), 1, 5, [1, 2, 3, 4, 5]); });
  return `<div class="top"><h1>Diário de humor</h1></div>
  <div class="grid"><section class="glass sec c5"><h2>Registro do dia</h2><form data-f="mood" class="list">
   <label>Dia<input type="date" name="dia" value="${ymd(new Date())}" max="${ymd(new Date())}"></label>
   <div><span class="sm mut" style="font-weight:600">Como você está?</span><div class="row" style="margin-top:6px;justify-content:space-between">${[1, 2, 3, 4, 5].map(n => `<label class="chk" style="flex-direction:column;gap:2px;font-size:12px;color:var(--mut)"><input type="radio" name="nota" value="${n}" required ${hoje?.nota === n ? 'checked' : ''}><span style="font-size:26px">${EMO[n]}</span>${HUMOR[n]}</label>`).join('')}</div></div>
   <div><span class="sm mut" style="font-weight:600">O que esteve presente?</span><div class="row" style="margin-top:6px">${TAGS.map(t => `<label class="chk sm"><input type="checkbox" name="t_${t}" ${(hoje?.tags || []).includes(t) ? 'checked' : ''}> ${t}</label>`).join('')}</div></div>
   <label>Quer contar um pouco?<textarea name="texto" placeholder="O que aconteceu, o que você sentiu…">${esc(hoje?.texto || '')}</textarea></label>
   <div class="row end"><button class="pri">Salvar</button></div></form><p class="sm mut">Só a sua psicóloga vê estes registros.</p></section>
  <section class="glass sec c7"><h2>Últimos 30 registros</h2><div class="fig"><svg id="pmood" role="img" aria-label="Seu humor ao longo do tempo"></svg></div>
   <div class="list" style="margin-top:12px">${m.slice(-7).reverse().map(e => `<div class="note"><span class="meta">${fYmd(e.dia)} · ${EMO[e.nota]} ${HUMOR[e.nota]}</span>${e.texto ? `<div class="txt">${esc(e.texto)}</div>` : ''}</div>`).join('') || '<div class="empty">Seus registros aparecem aqui.</div>'}</div></section></div>`;
};
FORM.mood = async d => {
  const tags = Object.keys(d).filter(k => k.startsWith('t_')).map(k => k.slice(2));
  await q(sb.from('mood').upsert({ patient_id: ME.patient_id, dia: d.dia || ymd(new Date()), nota: +d.nota, tags, texto: d.texto || null }, { onConflict: 'patient_id,dia' }));
  toast('Registro salvo'); render();
};

VIEWS.formularios = async () => {
  const [an, sc] = await Promise.all([q(sb.from('anamnese').select('*').maybeSingle()), q(sb.from('scales').select('*').eq('status', 'pendente').order('solicitada_em'))]);
  const anamOk = an && an.status === 'solicitada';
  return `<div class="top"><h1>Formulários</h1></div>
  ${anamOk ? `<section class="glass sec"><h2>Ficha inicial (anamnese)</h2><p class="mut" style="margin-top:-6px">Responda com calma; você pode escrever o quanto quiser. Só a sua psicóloga terá acesso.</p><form data-f="panam" class="list">${ANAM.filter(a => a[0] !== 'obs').map(([k, l]) => `<label>${l}<textarea name="${k}">${esc(an.dados?.[k] || '')}</textarea></label>`).join('')}<div class="row end"><button class="pri">Enviar ficha</button></div></form></section>` : ''}
  ${sc.map(s => `<section class="glass sec"><h2>${esc(SCALES[s.tipo] ? SCALES[s.tipo].nome.split(' · ')[0] + ' — questionário' : (s.titulo || 'Questionário'))}</h2><form data-f="pscale" data-id="${s.id}" data-t="${s.tipo}" class="list">${scaleForm(s)}<div class="row end"><button class="pri">Enviar respostas</button></div></form></section>`).join('')}
  ${!anamOk && !sc.length ? '<section class="glass sec"><div class="empty">Nenhum formulário pendente. Quando sua psicóloga enviar algum, ele aparece aqui.</div></section>' : ''}`;
};
FORM.panam = async d => { await q(sb.rpc('patient_save_anamnese', { d })); closeModal(); toast('Ficha enviada. Obrigada!'); render(); };
FORM.pscale = async (d, f) => {
  const s = await q(sb.from('scales').select('*').eq('id', f.dataset.id).single());
  const { r, e } = scaleCollect(s, f);
  await q(sb.rpc('patient_answer_scale', { sid: s.id, r, e }));
  closeModal(); toast('Respostas enviadas. Obrigada!'); render();
};

VIEWS.documentos = async () => {
  const ds = await q(sb.from('documents').select('id,titulo,created_at').order('created_at', { ascending: false }));
  return `<div class="top"><h1>Documentos</h1></div><section class="glass sec"><div class="list">${ds.map(d => `<div class="pill"><span class="grow"><b>${esc(d.titulo)}</b><br><span class="sm mut">${fData(d.created_at)}</span></span><button class="sm" data-a="pdocView" data-id="${d.id}">Abrir</button></div>`).join('') || '<div class="empty">Nenhum documento compartilhado ainda.</div>'}</div></section>`;
};
ACT.pdocView = async el => { const d = await q(sb.from('documents').select('*').eq('id', el.dataset.id).single()); openModal(`<h2>${esc(d.titulo)}</h2><div class="note"><div class="txt">${esc(d.texto)}</div></div><div class="row end"><button data-a="close">Fechar</button><button class="pri" data-a="pdocPrint" data-id="${d.id}">Imprimir / salvar PDF</button></div>`); };
ACT.pdocPrint = async el => { const d = await q(sb.from('documents').select('*').eq('id', el.dataset.id).single()); imprimir(d.titulo, d.texto); };

/* ===== Área do paciente, versão mínima: Agendamentos, Agendar, Pedidos e Meu perfil ===== */
const P_CORES = ['#7d2236', '#5c1424', '#b5655c', '#6f9f86', '#4f6d8a', '#a0784a', '#8a5a7a', '#3e3a3a'];
function aplicaCor(c) {
  if (!c || !/^#[0-9a-f]{6}$/i.test(c)) return;
  const r = document.documentElement.style;
  r.setProperty('--vinho', c); r.setProperty('--vinho2', `color-mix(in srgb, ${c} 80%, #000)`);
  r.setProperty('--vinhoL', `color-mix(in srgb, ${c} 14%, #fff)`); r.setProperty('--fundo', `color-mix(in srgb, ${c} 7%, #fff)`); r.setProperty('--side', `linear-gradient(180deg, color-mix(in srgb, ${c} 72%, #000), color-mix(in srgb, ${c} 55%, #000))`); r.setProperty('--vinhoM', `color-mix(in srgb, ${c} 30%, #fff)`);
}
const FOLHA = '<svg class="folha" viewBox="0 0 120 120" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="78" cy="70" r="34" fill="currentColor" opacity=".08" stroke="none"/><path d="M30 112C50 86 70 58 104 16"/><path d="M52 84c-14-2-22-12-22-24 12 0 22 9 22 24z"/><path d="M64 68c-2-14 6-26 18-30 2 13-6 25-18 30z"/><path d="M74 54c-12-4-18-15-16-27 12 3 19 14 16 27z"/><path d="M86 38c2-12 11-20 22-20-1 12-10 20-22 20z"/><path d="M60 92c12 6 26 4 34-6-12-6-26-4-34 6z"/></svg>';
VIEWS.meus = async () => {
  const agora = Date.now();
  const ss = await q(sb.from('sessions').select('*').eq('tipo', 'sessao').not('status', 'in', '(cancelada,remarcada)').order('inicio'));
  const fut = ss.filter(s => D(s.inicio).getTime() + (s.dur || 50) * 60000 + 30 * 60000 > agora && !['realizada', 'falta'].includes(s.status));
  const linha = s => {
    const d = D(s.inicio), abre = d.getTime() - 15 * 60000, online = s.modo !== 'presencial', ok = pagoOk(s);
    let status, acao;
    if (!ok) { status = '<span class="tag p-aberto">sala não liberada · falta o pagamento</span>'; acao = `<button class="sm vinho" data-a="pay" data-ids="${s.id}">Pagar</button>`; }
    else if (!online) { status = '<span class="tag p-pago">pago · sessão presencial</span>'; acao = ''; }
    else if (agora < abre) { status = '<span class="tag p-pago">sala liberada</span>'; acao = `<span class="sm mut">abre às ${hm(new Date(abre))}</span>`; }
    else { status = '<span class="tag p-pago">sala liberada</span>'; acao = `<button class="sm vinho" data-a="pEntrar" data-id="${s.id}">Entrar na sala</button>`; }
    return `<tr class="click" data-a="pSess" data-id="${s.id}"><td class="nw">${d.toLocaleDateString('pt-BR')}<br><span class="sm mut cap">${d.toLocaleDateString('pt-BR', { weekday: 'long' })}</span></td><td class="nw num"><b>${hm(d)}</b></td><td>${status}</td><td class="n">${acao}</td></tr>`;
  };
  const prox = fut[0], tks = await q(sb.from('tasks').select('id,etapa,feito').not('patient_id', 'is', null));
  const abertas = tks.filter(t => kbEtapa(t) !== 'feito').length;
  const proxCard = prox ? (() => { const ok = pagoOk(prox), d = D(prox.inicio), abre = d.getTime() - 15 * 60000, online = prox.modo !== 'presencial';
    const btn = !ok ? `<button class="vinho" data-a="pay" data-ids="${prox.id}">Pagar e liberar a sala</button>` : online && agora >= abre ? `<button class="vinho" data-a="pEntrar" data-id="${prox.id}">Entrar na sala</button>` : prox.status === 'agendada' ? `<button class="vinho" data-a="confirm" data-id="${prox.id}">Confirmar presença</button>` : `<span class="tag p-pago">presença confirmada</span>`;
    return `<section class="card pnext"><span class="pnext-l">Próxima sessão</span><b class="pnext-d cap">${fDiaLongo(prox.inicio).split(',')[0]} às ${hm(d)}</b><span class="sm mut">${d.toLocaleDateString('pt-BR', { day: 'numeric', month: 'long' })} · ${online ? 'online' : 'presencial'}</span>
      <div class="row" style="margin-top:12px">${btn}<button class="ghost" data-a="pSess" data-id="${prox.id}">Remarcar</button></div></section>`; })()
    : `<section class="card pnext"><span class="pnext-l">Próxima sessão</span><b class="pnext-d">Nenhuma marcada</b><div class="row" style="margin-top:12px"><a class="btn vinho" href="#agendar">Agendar sessão</a></div></section>`;
  return `<div class="phero"><span class="phero-k">Meu espaço</span><h1>Olá, ${esc(first(ME.nome) || 'tudo bem')}</h1><p>Seu tempo de pausa e cuidado</p>${FOLHA}</div>
  ${proxCard}
  <a class="card pmini" href="#quadro"><span><b>Tarefas entre as sessões</b><span class="sm mut">${abertas ? `${abertas} para fazer` : 'Nada pendente por enquanto'}</span></span><span class="chev">›</span></a>
  ${fut.length > 1 ? `<h2 class="ptit">Próximas sessões</h2><div class="card plist">${fut.slice(1).map(s => { const d = D(s.inicio), ok = pagoOk(s);
    return `<button class="pl" data-a="pSess" data-id="${s.id}"><span class="pld"><b>${d.getDate()}</b><small>${d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '')}</small></span><span class="pli"><b class="cap">${d.toLocaleDateString('pt-BR', { weekday: 'long' })} · ${hm(d)}</b><small>${s.modo === 'presencial' ? 'presencial' : 'online'}</small></span><span class="dpill ${ok ? 'ok' : 'pend'}">${ok ? 'paga' : 'a pagar'}</span></button>`; }).join('')}</div>` : ''}
  <p class="sm mut" style="margin:12px 2px 0">A sala abre 15 minutos antes, depois que o pagamento é confirmado.</p>`;
};
ACT.pEntrar = el => { location.hash = 'sala-' + el.dataset.id; };
ACT.pSess = async el => {
  const s = await q(sb.from('sessions').select('*').eq('id', el.dataset.id).single());
  openModal(`<h2>Sessão</h2><p><b class="cap">${fDiaLongo(s.inicio)}</b> às <b>${fHora(s.inicio)}</b> · ${s.modo}</p>
   ${podeRemarcar(s) || antecOk(s) ? '' : `<div class="banner">${esc(motivoSemRemarcar(s))}</div>`}
   <p class="sm mut">${esc(INFO.politica_texto || '')}</p>
   <div class="row end">${s.status === 'agendada' && pagoOk(s) ? `<button data-a="confirm" data-id="${s.id}">Confirmar presença</button>` : ''}${podeRemarcar(s) ? `<button data-a="book" data-sid="${s.id}">Remarcar</button>` : ''}${antecOk(s) ? `<button class="danger" data-a="pcancel" data-id="${s.id}">Cancelar</button>` : ''}<button class="pri" data-a="close">Fechar</button></div>`);
};
VIEWS.agendar = async () => {
  const L = await q(sb.rpc('free_slots', { dias: 30 }));
  return `<div class="top"><h1>Agendar sessão</h1></div>
  <section class="card agcard"><div class="agquem"><span class="av" style="${avCor(INFO.nome || 'P')}">${esc(ini(INFO.nome || 'P'))}</span><span><b>Sessão com ${esc(INFO.nome || 'sua psicóloga')}</b><small>${ST?.dur_padrao || 50} min · escolha o dia e o horário</small></span></div>
  ${L.length ? slotPicker(L, '') : '<div class="dvazio">Não há horários livres nos próximos 30 dias. Fale com sua psicóloga.</div>'}</section>
  <p class="sm mut" style="margin:10px 2px 0">Depois de reservar, é só pagar para liberar a sala.</p>`;
};

VIEWS.pedidos = async () => {
  const [an, sc, ds] = await Promise.all([q(sb.from('anamnese').select('*').maybeSingle()), q(sb.from('scales').select('*').order('solicitada_em', { ascending: false })), q(sb.from('documents').select('id,titulo,created_at').order('created_at', { ascending: false }))]);
  const cards = [];
  if (an && an.status !== 'rascunho') cards.push({ t: 'Ficha inicial (anamnese)', d: 'Conte um pouco sobre você', em: an.updated_at, ok: an.status !== 'solicitada', a: an.status === 'solicitada' ? 'data-a="pAbrirAnam"' : 'data-a="pJaEnviado"' });
  sc.filter(s => !(s.status === 'respondida' && s.solicitada_em === s.respondida_em)).forEach(s => cards.push({ t: SCALES[s.tipo] ? SCALES[s.tipo].nome.split(' · ')[0] : (s.titulo || 'Questionário'), d: 'Questionário', em: s.status === 'respondida' ? s.respondida_em : s.solicitada_em, ok: s.status === 'respondida', a: s.status === 'respondida' ? 'data-a="pJaEnviado"' : `data-a="pAbrirEsc" data-id="${s.id}"` }));
  const pend = cards.filter(c => !c.ok), feitos = cards.filter(c => c.ok);
  const card = c => `<button class="pcard${c.ok ? ' ok' : ''}" ${c.a}><span class="pci">${c.ok ? '✓' : '!'}</span><b>${esc(c.t)}</b><span class="sm mut">${esc(c.d)} · ${c.ok ? 'enviado em ' : 'pedido em '}${c.em ? fData(c.em) : "recentemente"}</span>${c.ok ? '<span class="tag p-pago">enviado</span>' : '<span class="tag p-aberto">responder</span>'}</button>`;
  return `<div class="top"><h1>Pedidos</h1></div>
  <p class="psub">Fichas e questionários que sua psicóloga pediu.</p>
  <h2 class="ptit">Para responder</h2>${pend.length ? `<div class="cards">${pend.map(card).join('')}</div>` : '<div class="empty">Nada pendente por enquanto.</div>'}
  ${feitos.length ? `<h2 class="ptit">Já enviados</h2><div class="cards">${feitos.map(card).join('')}</div>` : ''}
  ${ds.length ? `<h2 class="ptit">Documentos</h2><div class="cards">${ds.map(d => `<button class="pcard doc" data-a="pdocView" data-id="${d.id}"><span class="pci">▤</span><b>${esc(d.titulo)}</b><span class="sm mut">Compartilhado em ${fData(d.created_at)}</span><span class="tag">abrir</span></button>`).join('')}</div>` : ''}`;
};
VIEWS.quadro = async () => {
  const ts = await q(sb.from('tasks').select('id,texto,detalhe,prazo,feito,feito_em,etapa').not('patient_id', 'is', null).order('prazo', { nullsFirst: false }).order('created_at', { ascending: false }));
  return `<div class="top"><h1>Minhas tarefas</h1></div>
  <p class="psub">Combinados com sua psicóloga para fazer entre as sessões.</p>
  ${kanban(ts, { vazio: 'Nenhuma tarefa por enquanto.' })}`;
};
ACT.pAbrirAnam = async () => {
  const an = await q(sb.from('anamnese').select('*').maybeSingle());
  openModal(`<h2>Ficha inicial (anamnese)</h2><p class="mut">Responda com calma; você pode escrever o quanto quiser. Só a sua psicóloga terá acesso.</p><form data-f="panam" class="list">${ANAM.filter(a => a[0] !== 'obs').map(([k, l]) => `<label>${l}<textarea name="${k}">${esc(an?.dados?.[k] || '')}</textarea></label>`).join('')}<div class="row end"><button type="button" data-a="close">Depois</button><button class="pri">Enviar para a psicóloga</button></div></form>`);
};
ACT.pAbrirEsc = async el => {
  const s = await q(sb.from('scales').select('*').eq('id', el.dataset.id).single());
  openModal(`<h2>${esc(SCALES[s.tipo] ? SCALES[s.tipo].nome.split(' · ')[0] : (s.titulo || 'Questionário'))}</h2><form data-f="pscale" data-id="${s.id}" data-t="${s.tipo}" class="list">${scaleForm(s)}<div class="row end"><button type="button" data-a="close">Depois</button><button class="pri">Enviar para a psicóloga</button></div></form>`);
};
ACT.pJaEnviado = () => openModal(`<h2>Já enviado</h2><p>Sua psicóloga já recebeu suas respostas. Se quiser mudar alguma coisa, fale com ela na próxima sessão.</p><div class="row end"><button class="pri" data-a="close">Ok</button></div>`);
VIEWS.perfil = async () => {
  const cor = ME.cor || P_CORES[0];
  return `<div class="top"><h1>Meu perfil</h1></div>
  <section class="card sec"><div class="perfil">
   <div class="pfoto">${ME.foto ? `<img src="${esc(ME.foto)}" alt="Sua foto">` : `<span>${esc(ini(ME.nome || ME.email))}</span>`}</div>
   <div><b style="font-size:18px">${esc(ME.nome || '')}</b><br><span class="mut">${esc(ME.email || '')}</span>
    <div class="row" style="margin-top:12px"><label class="btn sm" style="display:inline-flex;cursor:pointer">Trocar foto<input type="file" accept="image/*" data-c="pFoto" hidden></label>${ME.foto ? '<button class="sm" data-a="pSemFoto">Remover foto</button>' : ''}</div></div></div>
   <h2 class="ptit">Cor do seu app</h2>
   <div class="pcores">${P_CORES.map(c => `<button class="pcor${c === cor ? ' on' : ''}" style="background:${c}" data-a="pCor" data-c="${c}" aria-label="Cor ${c}"></button>`).join('')}</div>
   <p class="sm mut" style="margin-top:16px">Para mudar nome, telefone ou e-mail, fale com sua psicóloga.</p></section>`;
};
async function salvaPerfil(foto, cor) { await q(sb.rpc('set_my_profile', { foto: foto || null, cor: cor || null })); ME.foto = foto || null; ME.cor = cor || null; }
ACT.pCor = async el => { const c = el.dataset.c; aplicaCor(c); await salvaPerfil(ME.foto, c); toast('Cor salva'); render(); };
ACT.pSemFoto = async () => { await salvaPerfil(null, ME.cor); shell(); render(); };
document.addEventListener('change', async ev => {
  const inp = ev.target; if (!inp.matches || !inp.matches('input[data-c="pFoto"]') || !inp.files[0]) return;
  const img = new Image(), url = URL.createObjectURL(inp.files[0]);
  img.onload = async () => {
    const T = 240, cv = document.createElement('canvas'), m = Math.min(img.width, img.height);
    cv.width = cv.height = T; cv.getContext('2d').drawImage(img, (img.width - m) / 2, (img.height - m) / 2, m, m, 0, 0, T, T);
    URL.revokeObjectURL(url);
    try { await salvaPerfil(cv.toDataURL('image/jpeg', 0.82), ME.cor); toast('Foto salva'); shell(); render(); } catch (e) { toast(e.message, true); }
  };
  img.src = url;
});
// telas antigas do paciente levam para a lista nova
VIEWS.inicio = VIEWS.meus; VIEWS.sessoes = VIEWS.meus; VIEWS.pagamentos = VIEWS.meus;
