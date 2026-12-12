'use strict';
/* ===== Área da psicóloga e da secretária ===== */
let wk = 0, ptab = 'sessoes', pq = '', pfil = 'ativo', PATS = [];

const lembreteMsg = s => `Olá, ${first(s.patients?.nome)}! Passando para lembrar da nossa sessão ${fDiaLongo(s.inicio)} às ${fHora(s.inicio)}${s.modo === 'online' ? ' (online — o link fica no seu portal)' : ''}. Pode confirmar sua presença?`;
ACT.toggleDone = async el => { const done = el.classList.contains('on'); await q(sb.from('sessions').update({ status: done ? 'agendada' : 'realizada' }).eq('id', el.dataset.id)); render(); };
/* ---------------- TAREFAS: um quadro (kanban) para a psicóloga e um para cada paciente ---------------- */
let tkSel = 'minhas';
const nomeCurto = n => { const w = String(n || '').trim().split(/\s+/); return w.length > 1 ? w[0] + ' ' + w[w.length - 1] : w[0] || ''; };
VIEWS.tarefas = async () => {
  const [ts, ps] = await Promise.all([
    q(sb.from('tasks').select('*').order('prazo', { nullsFirst: false }).order('created_at', { ascending: false })),
    isPsi() ? activePatients() : Promise.resolve([])
  ]);
  if (tkSel !== 'minhas' && !ps.some(p => p.id === tkSel)) tkSel = 'minhas';
  const abertas = pid => ts.filter(t => (pid ? t.patient_id === pid : !t.patient_id) && kbEtapa(t) !== 'feito').length;
  const pSel = ps.find(p => p.id === tkSel);
  const chip = (id, nome, n, av) => `<button class="kb-chip${tkSel === id ? ' on' : ''}" data-a="tkSel" data-v="${id}">${av ? `<span class="av" style="${avCor(nome)}">${esc(ini(nome))}</span>` : ''}${esc(nome)}${n ? `<span class="kb-n">${n}</span>` : ''}</button>`;
  const lista = tkSel === 'minhas' ? ts.filter(t => !t.patient_id) : ts.filter(t => t.patient_id === tkSel);
  return `<div class="top"><h1>Tarefas</h1></div>
  ${isPsi() ? `<div class="kb-chips" role="tablist">${chip('minhas', 'Minhas tarefas', abertas(null))}<span class="kb-sep"></span>${ps.map(p => chip(p.id, nomeCurto(p.nome), abertas(p.id), true)).join('')}</div>` : ''}
  <p class="sm mut kb-sub">${pSel ? `Quadro de <b>${esc(pSel.nome)}</b>. O que você colocar aqui aparece no app dele(a), e ele(a) também move os cartões quando começar ou terminar.` : 'Seu quadro pessoal. Só você e quem trabalha com você no consultório veem.'} Arraste os cartões entre as colunas${pSel ? '' : ' ou use as setas'}.</p>
  ${kanban(lista, { editar: true, vazio: pSel ? 'Nenhuma tarefa para este paciente.' : 'Anote aqui o que você precisa fazer.', adicionar: `<button class="kb-add" data-a="taskNova" data-id="${pSel ? pSel.id : ''}">+ ${pSel ? 'Nova tarefa para ' + esc(first(pSel.nome)) : 'Adicionar tarefa'}</button>` })}`;
};
ACT.tkSel = el => { tkSel = el.dataset.v; render(); };
ACT.taskDel = el => confirmBox('A tarefa será apagada.', async () => { await q(sb.from('tasks').delete().eq('id', el.dataset.id)); closeModal(); toast('Tarefa apagada'); render(); }, 'Apagar');
const taskModal = (t, pid, nome) => {
  const pac = !!(pid || t?.patient_id);
  openModal(`<h2>${t ? 'Editar tarefa' : pac ? 'Nova tarefa para ' + esc(first(nome || '')) : 'Nova tarefa'}</h2><form data-f="taskSave" data-id="${t?.id || ''}" data-p="${pid || ''}" class="list">
    <label>Tarefa<input name="texto" required value="${esc(t?.texto || '')}" placeholder="${pac ? 'ex.: Registrar os pensamentos da semana' : 'ex.: Emitir os recibos do mês'}" autocomplete="off"></label>
    <label>${pac ? 'Como fazer (opcional)' : 'Detalhes (opcional)'}<textarea name="detalhe" style="min-height:100px" placeholder="${pac ? 'Explique com as suas palavras. O paciente vai ler isso no app.' : ''}">${esc(t?.detalhe || '')}</textarea></label>
    <div class="grid2"><label>Prazo (opcional)<input type="date" name="prazo" value="${t?.prazo || ''}"></label>
    <label>Coluna<select name="etapa">${KB_COLS.map(([k, l]) => `<option value="${k}" ${(t ? kbEtapa(t) : 'afazer') === k ? 'selected' : ''}>${l}</option>`).join('')}</select></label></div>
    <div class="row end">${t ? `<button type="button" class="ghost danger" data-a="taskDel" data-id="${t.id}" style="margin-right:auto">Apagar</button>` : ''}<button type="button" data-a="close">Cancelar</button><button class="pri">${t ? 'Salvar' : pac ? 'Enviar ao paciente' : 'Adicionar'}</button></div></form>`);
  setTimeout(() => { const i = $('#modal input[name=texto]') || document.querySelector('form[data-f=taskSave] input[name=texto]'); if (i && !t) i.focus(); }, 50);
};
ACT.taskNova = async el => { const pid = el.dataset.id || null; let nome = ''; if (pid) { const p = await q(sb.from('patients').select('nome').eq('id', pid).single()); nome = p.nome; } taskModal(null, pid, nome); };
ACT.taskPac = el => { tkSel = el.dataset.id; location.hash = 'tarefas'; };
ACT.taskEdit = async el => taskModal(await q(sb.from('tasks').select('*').eq('id', el.dataset.id).single()));
FORM.taskSave = async (d, f) => {
  const e = d.etapa || 'afazer';
  const row = { texto: d.texto.trim(), detalhe: (d.detalhe || '').trim() || null, prazo: d.prazo || null, etapa: e, feito: e === 'feito' };
  if (f.dataset.id) { const old = await q(sb.from('tasks').select('etapa,feito_em').eq('id', f.dataset.id).single()); row.feito_em = e === 'feito' ? (old.feito_em || new Date().toISOString()) : null; await q(sb.from('tasks').update(row).eq('id', f.dataset.id)); }
  else await q(sb.from('tasks').insert({ ...row, feito_em: e === 'feito' ? new Date().toISOString() : null, patient_id: f.dataset.p || null }));
  closeModal(); toast(f.dataset.id ? 'Tarefa atualizada' : f.dataset.p ? 'Tarefa enviada. O paciente já vê no app.' : 'Tarefa adicionada'); render();
};

/* ---------------- AGENDA (tela principal, grande, como o Google Agenda) ---------------- */
let agView = null, agDate = startDay(new Date());
const gSync = () => { if (ST?.google_email) fn('google', { acao: 'sync' }).catch(() => {}); };
VIEWS.agenda = async () => {
  if (!agView) agView = innerWidth < 760 ? 'dia' : 'semana';
  const w0 = startWeek(agDate);
  const semana = [...Array(7)].map((_, i) => addDays(w0, i));
  const dias = agView === 'dia' ? [startDay(agDate)] : semana;
  const [ss, gb, pend] = await Promise.all([
    q(sb.from('sessions').select('*, patients(nome,tel)').gte('inicio', w0.toISOString()).lt('inicio', addDays(w0, 7).toISOString()).order('inicio')),
    (async () => { try { const r = await sb.from('google_busy').select('*').lt('inicio', addDays(w0, 7).toISOString()).gt('fim', w0.toISOString()); return (r && r.data) || []; } catch (_) { return []; } })(),
    contaPendencias()
  ]);
  let h0 = 7, h1 = 21;
  ss.forEach(s => { const d = D(s.inicio); h0 = Math.min(h0, d.getHours()); h1 = Math.max(h1, Math.min(24, d.getHours() + Math.ceil(((s.dur || 50) + d.getMinutes()) / 60))); });
  const horas = [...Array(h1 - h0)].map((_, i) => h0 + i);
  const HH = Math.max(46, Math.floor((innerHeight - (innerWidth < 860 ? 300 : 230)) / Math.min(horas.length, 12)));
  const hoje = startDay(new Date()).getTime(), agora = new Date();
  const doDia = d => ss.filter(s => startDay(s.inicio).getTime() === d.getTime());
  const mes = s => D(s).toLocaleDateString('pt-BR', { month: 'long' });
  const titulo = agView === 'dia' ? fDiaLongo(dias[0]) : (mes(semana[0]) === mes(semana[6]) ? `${semana[0].getDate()} – ${semana[6].getDate()} de ${mes(semana[6])}` : `${semana[0].getDate()} de ${mes(semana[0])} – ${semana[6].getDate()} de ${mes(semana[6])}`);
  const topo = d => ((D(d).getHours() - h0) * 60 + D(d).getMinutes()) / 60 * HH;
  const ev = s => {
    const top = topo(s.inicio), alt = Math.max(24, (s.dur || 50) / 60 * HH - 3);
    if (s.tipo === 'bloqueio') return `<button class="ev blk" style="top:${top}px;height:${alt}px" data-a="openSession" data-id="${s.id}"><b>${esc(s.titulo || 'Bloqueado')}</b>${fHora(s.inicio)}</button>`;
    const pend = !s.pago && s.pag_metodo !== 'isento', canc = ['cancelada', 'remarcada'].includes(s.status);
    const sit = canc ? s.status : pend ? 'aguardando pagamento' : s.status === 'confirmada' ? 'pago · confirmado' : 'pago';
    return `<button class="ev ${canc ? 'canc' : pend ? 'pend' : ''}" style="top:${top}px;height:${alt}px" data-a="openSession" data-id="${s.id}" title="${esc(s.patients?.nome)} · ${fHora(s.inicio)} · ${sit}"><b>${esc(s.patients?.nome)}</b><span>${fHora(s.inicio)} · ${s.modo === 'online' ? 'online' : 'presencial'}</span><span class="sit">${sit}</span></button>`;
  };
  const busy = d => gb.filter(g => D(g.inicio) < addDays(d, 1) && D(g.fim) > d).map(g => {
    const a = Math.max(D(g.inicio).getTime(), d.getTime() + h0 * 36e5), b = Math.min(D(g.fim).getTime(), d.getTime() + h1 * 36e5);
    if (b <= a) return '';
    return `<div class="ev gbusy" style="top:${topo(new Date(a))}px;height:${Math.max(18, (b - a) / 36e5 * HH - 3)}px" title="Ocupado no Google Agenda">Google · ocupado</div>`;
  }).join('');
  const nHoje = ss.filter(s => s.tipo === 'sessao' && startDay(s.inicio).getTime() === hoje && !['cancelada', 'remarcada'].includes(s.status)).length;
  AFTER.push(() => { const b = $('.calb'); if (b) b.scrollTop = Math.max(0, ((dias.some(d => d.getTime() === hoje) ? agora.getHours() - 1 : 8) - h0) * HH); });
  return `<div class="agtop">
   <div class="agt1"><h1>${titulo}</h1>
    <div class="row agnav"><button class="sm" data-a="agNav" data-n="-1" aria-label="Anterior">‹</button><button class="sm" data-a="agNav" data-n="0">Hoje</button><button class="sm" data-a="agNav" data-n="1" aria-label="Próximo">›</button>
    <div class="seg" role="group" aria-label="Visualização"><button class="${agView === 'dia' ? 'on' : ''}" data-a="agView" data-v="dia">Dia</button><button class="${agView === 'semana' ? 'on' : ''}" data-a="agView" data-v="semana">Semana</button></div></div></div>
   <div class="row agacts">
    <span class="chipi2">${nHoje} ${nHoje === 1 ? 'sessão' : 'sessões'} hoje</span>
    ${pend ? `<button class="sm alerta" data-a="pendencias">${pend} ${pend === 1 ? 'pendência' : 'pendências'}</button>` : ''}
    ${ST?.google_email ? `<span class="chipi2 ok" title="Sessões e compromissos sincronizados com ${esc(ST.google_email)}">Google Agenda ✓</span>` : (isPsi() ? `<a class="btn sm" href="#ajustes">Conectar Google</a>` : '')}
    <button class="sm" data-a="newBlock">Bloquear</button><button class="vinho" data-a="newSession">+ Nova sessão</button></div>
  </div>
  ${agView === 'dia' ? `<div class="daystrip">${semana.map(d => `<button class="${d.getTime() === startDay(agDate).getTime() ? 'on' : ''} ${doDia(d).some(s => s.tipo === 'sessao' && !['cancelada', 'remarcada'].includes(s.status)) ? 'tem' : ''}" data-a="agDay" data-d="${ymd(d)}"><span>${d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}</span><b>${d.getDate()}</b></button>`).join('')}</div>` : ''}
  <div class="cal big" style="--dias:${dias.length};--hh:${HH}px">
   <div class="calh"><div></div>${dias.map(d => `<div class="${d.getTime() === hoje ? 'hoje' : ''}">${d.toLocaleDateString('pt-BR', { weekday: 'short' }).replace('.', '')}<b>${d.getDate()}</b></div>`).join('')}</div>
   <div class="calb"><div class="calt" style="height:${horas.length * HH}px">${horas.map((h, i) => i ? `<span style="top:${i * HH}px">${p2(h)}:00</span>` : '').join('')}</div>
    ${dias.map(d => `<div class="cald" style="height:${horas.length * HH}px">${horas.map(h => `<button class="calc" data-a="newSession" data-dt="${ymd(d)}" data-h="${p2(h)}:00" aria-label="Nova sessão ${fDia(d)} às ${p2(h)}:00"></button>`).join('')}
     ${busy(d)}${doDia(d).map(ev).join('')}
     ${d.getTime() === hoje && agora.getHours() >= h0 && agora.getHours() < h1 ? `<div class="agora" style="top:${topo(agora)}px"></div>` : ''}</div>`).join('')}
   </div></div>
  <div class="legenda"><span><i class="lg-pago"></i>Pago</span><span><i class="lg-pend"></i>Aguardando pagamento</span><span><i class="lg-goo"></i>Ocupado no Google</span><span><i class="lg-blk"></i>Bloqueio</span><span class="mut">Clique num horário vazio para marcar.</span></div>`;
};
async function contaPendencias() { try { return (await listaPendencias()).length; } catch (_) { return 0; } }
async function listaPendencias() {
  const now = new Date();
  const [abertos, portal, amanha] = await Promise.all([
    q(sb.from('sessions').select('id,inicio,valor,status,pago,pag_metodo,tipo,origem, patients(nome)').eq('tipo', 'sessao').eq('pago', false).in('status', ['realizada', 'falta', 'agendada', 'confirmada']).lt('inicio', now.toISOString()).order('inicio')),
    q(sb.from('sessions').select('id,inicio,pago,pag_metodo,status,origem,cancelada_por,created_at, patients(nome)').eq('origem', 'paciente').gte('created_at', addDays(now, -2).toISOString()).order('created_at', { ascending: false }).limit(6)),
    q(sb.from('sessions').select('id,inicio,status,pago,pag_metodo, patients(nome,tel)').eq('tipo', 'sessao').eq('status', 'agendada').gte('inicio', now.toISOString()).lte('inicio', new Date(now.getTime() + 864e5).toISOString()).order('inicio'))
  ]);
  const venc = abertos.filter(aReceber).filter(s => payStatus(s) === 'vencido');
  return [
    ...portal.map(s => s.cancelada_por === 'sem_pagamento'
      ? `<button class="pill" data-a="openSession" data-id="${s.id}"><span class="dot bad"></span><span class="grow">${esc(first(s.patients?.nome))} não pagou a reserva de ${fDT(s.inicio)} (horário liberado)</span></button>`
      : `<button class="pill" data-a="openSession" data-id="${s.id}"><span class="dot"></span><span class="grow">${esc(first(s.patients?.nome))} reservou ${fDT(s.inicio)}</span>${payTag(s)}</button>`),
    ...amanha.filter(s => s.pago || s.pag_metodo === 'isento').map(s => `<div class="pill"><span class="dot warn"></span><span class="grow">Ainda sem confirmação: ${esc(first(s.patients?.nome))} · ${fDT(s.inicio)}</span><a class="btn sm" target="_blank" rel="noopener" href="${esc(waLink(s.patients?.tel, lembreteMsg(s)))}">WhatsApp</a></div>`),
    ...venc.slice(0, 6).map(s => `<button class="pill" data-a="openSession" data-id="${s.id}"><span class="dot bad"></span><span class="grow">${esc(first(s.patients?.nome))} · sessão de ${fData(s.inicio)} não paga</span><span class="nw num">${brl(s.valor)}</span></button>`)
  ];
}
ACT.pendencias = async () => { const L = await listaPendencias(); openModal(`<h2>Pendências</h2><div class="list">${L.join('') || '<div class="empty">Nada pendente.</div>'}</div><div class="row end" style="margin-top:14px"><button data-a="close">Fechar</button></div>`); };
/* ---------------- INÍCIO: o resumo do dia (agenda de hoje, próximas sessões, novidades dos pacientes, notas) ---------------- */
const saud = () => { const h = new Date().getHours(); return h < 12 ? 'Bom dia' : h < 18 ? 'Boa tarde' : 'Boa noite'; };
const FOLHA_P = '<svg class="folha" viewBox="0 0 120 120" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" aria-hidden="true"><circle cx="78" cy="70" r="34" fill="currentColor" opacity=".08" stroke="none"/><path d="M30 112C50 86 70 58 104 16"/><path d="M52 84c-14-2-22-12-22-24 12 0 22 9 22 24z"/><path d="M64 68c-2-14 6-26 18-30 2 13-6 25-18 30z"/><path d="M74 54c-12-4-18-15-16-27 12 3 19 14 16 27z"/><path d="M86 38c2-12 11-20 22-20-1 12-10 20-22 20z"/><path d="M60 92c12 6 26 4 34-6-12-6-26-4-34 6z"/></svg>';
VIEWS.painel = async () => {
  const agora = new Date(), h0 = startDay(agora), h1 = addDays(h0, 1), sem = addDays(agora, -7).toISOString();
  const nomeDe = x => x?.nome_social || x?.nome || '';
  const [hoje, prox, tkF, an, sc, novas] = await Promise.all([
    q(sb.from('sessions').select('id,inicio,dur,modo,status,pago,pag_metodo,tipo,titulo, patients(nome,nome_social)').gte('inicio', h0.toISOString()).lt('inicio', h1.toISOString()).not('status', 'in', '(cancelada,remarcada)').order('inicio')),
    q(sb.from('sessions').select('id,inicio,modo,status,pago,pag_metodo,patient_id, patients(id,nome,nome_social)').eq('tipo', 'sessao').gte('inicio', h1.toISOString()).not('status', 'in', '(cancelada,remarcada)').order('inicio').limit(30)),
    q(sb.from('tasks').select('id,texto,feito_em,patient_id, patients(nome,nome_social)').not('patient_id', 'is', null).eq('etapa', 'feito').gte('feito_em', sem).order('feito_em', { ascending: false }).limit(8)),
    isPsi() ? q(sb.from('anamnese').select('patient_id,status,updated_at, patients(nome,nome_social)').eq('status', 'respondida')) : Promise.resolve([]),
    isPsi() ? q(sb.from('scales').select('id,tipo,titulo,patient_id,respondida_em, patients(nome,nome_social)').eq('status', 'respondida').gte('respondida_em', sem).order('respondida_em', { ascending: false }).limit(8)) : Promise.resolve([]),
    q(sb.from('sessions').select('id,inicio,created_at,patient_id, patients(nome,nome_social)').eq('origem', 'paciente').gte('created_at', addDays(agora, -3).toISOString()).not('status', 'in', '(cancelada,remarcada)').order('created_at', { ascending: false }).limit(6))
  ]);
  // próximas sessões: uma linha por paciente
  const vistos = new Set(), proxP = prox.filter(s => s.patient_id && !vistos.has(s.patient_id) && vistos.add(s.patient_id)).slice(0, 4);
  const pill = s => s.tipo === 'bloqueio' ? '<span class="dpill blk">bloqueado</span>' : (s.pago || s.pag_metodo === 'isento') ? `<span class="dpill ok">${s.status === 'confirmada' ? 'confirmada · paga' : 'paga'}</span>` : '<span class="dpill pend">aguardando pagamento</span>';
  const news = [
    ...an.map(a => ({ em: a.updated_at, pid: a.patient_id, n: nomeDe(a.patients), t: 'respondeu a ficha inicial', ico: '✎' })),
    ...sc.map(x => ({ em: x.respondida_em, pid: x.patient_id, n: nomeDe(x.patients), t: `respondeu o ${SCALES[x.tipo] ? SCALES[x.tipo].nome.split(' · ')[0] : (x.titulo || 'questionário')}`, ico: '✎' })),
    ...tkF.map(t => ({ em: t.feito_em, pid: t.patient_id, n: nomeDe(t.patients), t: `concluiu a tarefa “${t.texto}”`, ico: '✓' })),
    ...novas.map(s => ({ em: s.created_at, pid: s.patient_id, n: nomeDe(s.patients), t: `marcou uma sessão para ${fDT(s.inicio)}`, ico: '+' }))
  ].sort((a, b) => D(b.em) - D(a.em)).slice(0, 6);
  const dia = agora.toLocaleDateString('pt-BR', { weekday: 'long', day: 'numeric', month: 'long' });
  const quem = first(String(isPsi() ? (INFO.nome || '') : (ME.nome || '')).replace(/^\s*(dra?|dr)\.?\s+/i, ''));
  return `<div class="dhead"><div><h1>${saud()}${quem ? ', ' + esc(quem) : ''}</h1><span class="cap">${dia}</span></div>
    <div class="row"><a class="btn sm" href="#agenda">Ver agenda</a><button class="sm vinho" data-a="newSession">+ Nova sessão</button></div></div>
  <div class="dgrid">
   <section class="card dcard"><h2>Agenda do dia <span class="tag">${hoje.filter(s => s.tipo === 'sessao').length} sess${hoje.filter(s => s.tipo === 'sessao').length === 1 ? 'ão' : 'ões'}</span></h2>
    ${hoje.length ? `<div class="dlist">${hoje.map(s => `<button class="drow${D(s.inicio).getTime() + (s.dur || 50) * 6e4 < agora ? ' foi' : ''}" data-a="openSession" data-id="${s.id}"><span class="dh num">${hm(D(s.inicio))}</span><span class="dn">${esc(s.tipo === 'bloqueio' ? (s.titulo || 'Horário bloqueado') : nomeDe(s.patients))}${s.tipo === 'sessao' ? `<small>${s.modo === 'presencial' ? 'presencial' : 'online'}</small>` : ''}</span>${pill(s)}</button>`).join('')}</div>` : '<div class="dvazio">Nenhuma sessão hoje. Aproveite o respiro.</div>'}
   </section>
   <section class="card dcard"><h2>Fichas &amp; próximas sessões</h2>
    ${proxP.length ? `<div class="dlist">${proxP.map(s => `<a class="drow" href="#paciente-${s.patient_id}"><span class="av" style="${avCor(nomeDe(s.patients))}">${esc(ini(nomeDe(s.patients)))}</span><span class="dn">${esc(nomeDe(s.patients))}<small class="cap">${fDT(s.inicio)}</small></span><span class="chev">›</span></a>`).join('')}</div>` : '<div class="dvazio">Nenhuma sessão marcada nos próximos dias.</div>'}
   </section>
   ${isPsi() ? `<section class="card dcard"><h2>Anotações rápidas</h2>
    <textarea class="dnotas" id="dnotas" placeholder="Um lembrete, uma ideia para a próxima sessão, um telefone… Fica salvo sozinho.">${esc(ST?.notas_rapidas || '')}</textarea><span class="sm mut" id="dnotasSt"></span>
   </section>` : ''}
   <section class="card dcard"><h2>Novidades dos pacientes</h2>
    ${news.length ? `<div class="dlist">${news.map(x => `<a class="drow" href="#paciente-${x.pid}"><span class="dico">${x.ico}</span><span class="dn"><span><b>${esc(first(x.n))}</b> ${esc(x.t)}</span><small>${fDT(x.em)}</small></span><span class="chev">›</span></a>`).join('')}</div>` : '<div class="dvazio">Quando um paciente responder uma ficha, concluir uma tarefa ou marcar uma sessão pelo app, aparece aqui.</div>'}
   </section>
   <section class="card dcard dpausa"><h2>Momento de pausa</h2><p>Seu espaço de trabalho também é um refúgio. Respire fundo entre as consultas.</p>${FOLHA_P}
    <div class="row"><button class="sm vinho" data-a="newSession">Nova sessão</button><a class="btn sm" href="#pacientes">Prontuário</a><a class="btn sm" href="#tarefas">Tarefas</a><a class="btn sm" href="#agenda">Ver agenda</a></div>
   </section>
  </div>`;
};
document.addEventListener('input', e => {
  if (e.target.id !== 'dnotas') return;
  clearTimeout(window.__dnT); const st = $('#dnotasSt'); if (st) st.textContent = 'salvando…';
  window.__dnT = setTimeout(async () => { const v = e.target.value; try { await q(sb.from('settings').update({ notas_rapidas: v }).eq('clinica_id', ME.clinica_id)); if (ST) ST.notas_rapidas = v; if (st) st.textContent = 'salvo'; } catch (_) { if (st) st.textContent = 'não foi possível salvar agora'; } }, 700);
});
ACT.agView = el => { agView = el.dataset.v; render(); };
ACT.agNav = el => { const n = +el.dataset.n; agDate = n ? addDays(agDate, n * (agView === 'dia' ? 1 : 7)) : startDay(new Date()); render(); };
ACT.agDay = el => { agDate = parseYmd(el.dataset.d); render(); };
ACT.wk = el => ACT.agNav(el);
ACT.gcal = () => {
  const ics = `${C.SUPABASE_URL}/functions/v1/ics?token=${ST?.ics_token || ''}`;
  openModal(`<h2>Ver no Google Agenda</h2><p class="mut" style="margin-top:-6px">Todas as sessões do app aparecem automaticamente no Google Agenda, no celular e no computador, com aviso 30 minutos antes.</p>
  <ol style="padding-left:20px;line-height:1.9;margin:0 0 14px"><li>Copie o link abaixo.</li><li>No computador, abra <b>calendar.google.com</b>.</li><li>Em <b>Outras agendas</b>, clique em <b>+</b> e depois em <b>Do URL</b>.</li><li>Cole o link e clique em <b>Adicionar agenda</b>.</li></ol>
  <input readonly value="${esc(ics)}" aria-label="Link da agenda"><p class="sm mut">O link é privado: não compartilhe. O Google atualiza a agenda algumas vezes por dia.</p>
  <div class="row end"><button data-a="close">Fechar</button><button class="pri" data-a="copy" data-t="${esc(ics)}">Copiar link</button></div>`);
};

async function activePatients() { return q(sb.from('patients').select('id,nome,valor,modo').eq('status', 'ativo').order('nome')); }
ACT.newSession = async el => {
  const ps = await activePatients();
  if (!ps.length) { toast('Cadastre um paciente primeiro'); return; }
  const pid = el.dataset.pid || ps[0].id, p0 = ps.find(p => p.id === pid) || ps[0];
  const dt = el.dataset.dt || (location.hash.includes('agenda') ? ymd(agDate) : ymd(addDays(new Date(), 1)));
  openModal(`<h2>Nova sessão</h2><form data-f="newSession" class="fg">
  <label class="w">Paciente<select name="pid" id="selP" required>${ps.map(p => `<option value="${p.id}" data-v="${p.valor ?? ''}" data-m="${p.modo || ''}" ${p.id === pid ? 'selected' : ''}>${esc(p.nome)}</option>`).join('')}</select></label>
  <label>Data<input type="date" name="data" value="${dt}" required></label><label>Horário<input type="time" name="hora" value="${el.dataset.h || '09:00'}" required></label>
  <label>Duração (min)<input type="number" name="dur" value="${ST?.dur_padrao || 50}" min="10" max="240"></label>
  <label>Modalidade<select name="modo">${['online', 'presencial'].map(m => `<option ${m === (p0.modo || 'online') ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
  <label>Valor (R$)<input type="number" step="0.01" min="0" name="valor" id="valP" value="${p0.valor ?? ST?.valor_padrao ?? ''}"></label>
  <label>Repetir<select name="rep"><option value="0">Não repetir</option><option value="7">Toda semana</option><option value="14">A cada 15 dias</option></select></label>
  <label>Quantas vezes (com repetição)<input type="number" name="vezes" value="8" min="1" max="52"></label>
  <label class="w chk"><input type="checkbox" name="avisar" checked> Enviar ao paciente o pedido de pagamento (WhatsApp e e-mail). O link da sessão só é liberado depois que ele pagar.</label>
  <div class="row end w"><button type="button" data-a="close">Cancelar</button><button class="pri">Agendar</button></div></form>`);
  $('#selP').onchange = e => { const o = e.target.selectedOptions[0]; if (o.dataset.v) $('#valP').value = o.dataset.v; };
};
FORM.newSession = async d => {
  const base = new Date(`${d.data}T${d.hora}`), rep = +d.rep, n = rep ? Math.max(1, Math.min(52, +d.vezes || 1)) : 1;
  const rows = [...Array(n)].map((_, i) => ({ patient_id: d.pid, inicio: addDays(base, i * rep).toISOString(), dur: +d.dur || 50, modo: d.modo, valor: +d.valor || 0 }));
  const novos = await q(sb.from('sessions').insert(rows).select('id'));
  closeModal(); toast(n > 1 ? `${n} sessões agendadas` : 'Sessão agendada'); render();
  if (d.avisar && novos?.[0] && +d.valor > 0) fn('notificar', { tipo: 'agendamento', session_id: novos[0].id }).then(r => toast(r.whatsapp ? 'Pedido de pagamento enviado no WhatsApp' : r.enviado ? 'Pedido de pagamento enviado por e-mail' : 'Sessão salva (aviso ao paciente não enviado: WhatsApp/e-mail ainda não ligados)', !(r.whatsapp || r.enviado))).catch(() => {});
  gSync();
};
ACT.newBlock = () => openModal(`<h2>Bloquear horário</h2><form data-f="newBlock" class="fg"><label class="w">Motivo<input name="titulo" placeholder="Supervisão, almoço, férias…" required></label><label>Data<input type="date" name="data" value="${ymd(new Date())}" required></label><label>Início<input type="time" name="hora" value="12:00" required></label><label>Duração (min)<input type="number" name="dur" value="60" min="10" max="1440"></label><div class="row end w"><button type="button" data-a="close">Cancelar</button><button class="pri">Bloquear</button></div></form>`);
FORM.newBlock = async d => { await q(sb.from('sessions').insert({ tipo: 'bloqueio', titulo: d.titulo, inicio: new Date(`${d.data}T${d.hora}`).toISOString(), dur: +d.dur || 60, valor: 0 })); closeModal(); toast('Horário bloqueado'); render(); };

ACT.openSession = async el => {
  const s = await q(sb.from('sessions').select('*, patients(id,nome,tel,email)').eq('id', el.dataset.id).single());
  const d = D(s.inicio);
  if (s.tipo === 'bloqueio') {
    openModal(`<h2>${esc(s.titulo || 'Horário bloqueado')}</h2><p class="mut">${fDT(s.inicio)} · ${s.dur} min</p><div class="row end"><button class="danger" data-a="delSession" data-id="${s.id}">Remover bloqueio</button><button data-a="close">Fechar</button></div>`);
    return;
  }
  const ps = payStatus(s);
  openModal(`<h2>${esc(s.patients?.nome)}</h2><p class="mut" style="margin-top:-8px">${fDiaLongo(s.inicio)} · ${fHora(s.inicio)} · ${s.modo} ${payTag(s)}</p>
  ${s.remarcacoes ? `<div class="banner" style="margin-bottom:10px">O paciente já usou a remarcação pelo portal (${s.remarcacoes}x).</div>` : ''}
  ${s.origem === 'paciente' ? `<div class="banner" style="margin-bottom:14px">Reservada pelo paciente no portal.${s.cancelada_por === 'sem_pagamento' ? ' Cancelada automaticamente: o pagamento não foi feito no prazo.' : exigePrazo(s) ? ` Prazo para pagar: <b>${fDT(prazoDe(s))}</b>; depois disso o horário é liberado.` : ''}</div>` : ''}
  <div><span class="sm mut">Situação</span><div class="row" style="margin-top:6px">${['agendada', 'confirmada', 'realizada', 'falta', 'cancelada'].map(k => `<button type="button" class="sm ${s.status === k ? 'pri' : ''}" data-a="setStatus" data-id="${s.id}" data-k="${k}">${k}</button>`).join('')}</div></div>
  <div class="note" style="margin-top:16px"><span class="meta">Pagamento · ${brl(s.valor)}</span>${s.pago || s.pag_metodo === 'isento'
    ? `<div class="row between"><span>${s.pago ? `Pago${s.pag_metodo ? ' via ' + esc(s.pag_metodo) : ''}${s.pago_em ? ' em ' + fData(s.pago_em) : ''}` : 'Isento de cobrança'}</span><span class="row"><button class="sm" data-a="recibo" data-id="${s.id}">Recibo</button>${s.pago ? '' : `<button class="sm" data-a="unpay" data-id="${s.id}">Voltar a cobrar</button>`}</span></div>`
    : `${ST?.mp_conectado ? '<p class="sm mut" style="margin:6px 0 0">A sessão fica paga sozinha quando o pagamento cai no Mercado Pago.</p>' : `<p class="sm mut" style="margin:6px 0 0">Recebeu o Pix na sua conta? Confirme aqui e a sala é liberada para o paciente.</p><div class="row" style="margin-top:8px"><button class="sm vinho" data-a="recebido" data-id="${s.id}">Confirmar recebimento</button></div>`}
       <div class="row" style="margin-top:10px"><button class="sm vinho" data-a="cobrar" data-id="${s.id}">Enviar pedido de pagamento</button><button class="sm" data-a="pixNew" data-ids="${s.id}">Gerar Pix (QR Code)</button><button class="sm" data-a="payLink" data-id="${s.id}">Link de cartão</button><button class="sm" data-a="payLink" data-id="${s.id}" data-mail="1">Enviar link por e-mail</button><button class="sm ghost" data-a="isentar" data-id="${s.id}">Sessão sem cobrança</button></div>`}</div>
  <form data-f="editSession" data-id="${s.id}" class="fg" style="margin-top:16px"><label>Data<input type="date" name="data" value="${ymd(d)}" required></label><label>Horário<input type="time" name="hora" value="${hm(d)}" required></label><label>Duração (min)<input type="number" name="dur" value="${s.dur}" min="10"></label><label>Modalidade<select name="modo">${['online', 'presencial'].map(m => `<option ${m === s.modo ? 'selected' : ''}>${m}</option>`).join('')}</select></label><label class="w">Valor (R$)<input type="number" step="0.01" min="0" name="valor" value="${s.valor}"></label>
  <div class="row end w"><button type="button" class="danger" data-a="delSession" data-id="${s.id}">Excluir</button><a class="btn" target="_blank" rel="noopener" href="${esc(waLink(s.patients?.tel, lembreteMsg(s)))}">WhatsApp</a>${isPsi() && s.modo === 'online' ? `<button type="button" data-a="goRoom" data-id="${s.id}">Entrar na sala</button>` : ''}<button class="pri">Salvar</button></div></form>`);
};
FORM.editSession = async (d, f) => {
  await q(sb.from('sessions').update({ inicio: new Date(`${d.data}T${d.hora}`).toISOString(), dur: +d.dur || 50, modo: d.modo, valor: +d.valor || 0, lembrete24: false, lembrete1: false }).eq('id', f.dataset.id));
  closeModal(); toast('Sessão atualizada'); render(); gSync();
};
ACT.setStatus = async el => { await q(sb.from('sessions').update({ status: el.dataset.k }).eq('id', el.dataset.id)); toast('Situação: ' + el.dataset.k); await ACT.openSession(el); render(); gSync(); };
ACT.recebido = el => confirmBox('Confirmar que o pagamento desta sessão caiu na sua conta? A sala fica liberada para o paciente.', async () => {
  await q(sb.from('sessions').update({ pago: true, pag_metodo: 'pix', pago_em: new Date().toISOString() }).eq('id', el.dataset.id));
  fn('notificar', { tipo: 'pago', session_id: el.dataset.id }).catch(() => {});
  toast('Pagamento confirmado: sala liberada'); closeModal(); render();
}, 'Confirmar', false);
ACT.isentar = async el => {
  if (!confirm('Marcar esta sessão como sem cobrança? O link fica liberado sem pagamento.')) return;
  await q(sb.from('sessions').update({ pag_metodo: 'isento', pago: false }).eq('id', el.dataset.id));
  toast('Sessão sem cobrança'); await ACT.openSession(el); render();
};
ACT.cobrar = async el => { el.disabled = true; try { const r = await fn('notificar', { tipo: 'agendamento', session_id: el.dataset.id }); toast(r.whatsapp ? 'Enviado no WhatsApp' + (r.enviado ? ' e por e-mail' : '') : r.enviado ? 'Enviado por e-mail' : 'Não enviado: ligue o WhatsApp ou o e-mail em Ajustes', !(r.whatsapp || r.enviado)); } finally { el.disabled = false; } };
ACT.unpay = async el => { await q(sb.from('sessions').update({ pago: false, pag_metodo: null, pago_em: null, mp_payment_id: null }).eq('id', el.dataset.id)); await ACT.openSession(el); render(); };
ACT.payLink = async el => {
  el.disabled = true;
  try {
    const r = await fn('pagamento', { session_ids: [el.dataset.id], enviar_email: el.dataset.mail === '1' });
    if (el.dataset.mail === '1') toast(r.enviado ? 'Link enviado por e-mail' : 'Link gerado, mas o e-mail não foi enviado (confira o Resend)', !r.enviado);
    openModal(`<h2>Link de pagamento</h2><p class="mut">Pix ou cartão, pelo Mercado Pago. A sessão é marcada como paga automaticamente.</p><input readonly value="${esc(r.url)}" aria-label="Link"><div class="row end"><button data-a="close">Fechar</button><button class="pri" data-a="copy" data-t="${esc(r.url)}">Copiar link</button></div>`);
  } finally { el.disabled = false; }
};
ACT.delSession = el => confirmBox('A sessão será excluída da agenda e do financeiro.', async () => { await q(sb.from('sessions').delete().eq('id', el.dataset.id)); toast('Excluída'); render(); }, 'Excluir');
ACT.goRoom = el => { closeModal(); location.hash = 'sala-' + el.dataset.id; };
ACT.recibo = async el => {
  const s = await q(sb.from('sessions').select('*, patients(nome,cpf)').eq('id', el.dataset.id).single());
  imprimir('Recibo', reciboTexto(s.patients, [s]));
};

/* ---------------- PACIENTES (lista simples) ---------------- */
VIEWS.pacientes = async () => {
  const now = new Date().toISOString();
  const [ps, prox, ab] = await Promise.all([
    q(sb.from('patients').select('id,nome,nome_social,tel,email,status,user_id').order('nome')),
    q(sb.from('sessions').select('patient_id,inicio').eq('tipo', 'sessao').gte('inicio', now).not('status', 'in', '(cancelada,remarcada)').order('inicio')),
    q(sb.from('sessions').select('patient_id,valor,inicio,status,pago,pag_metodo,tipo').eq('tipo', 'sessao').eq('pago', false).in('status', ['realizada', 'falta']))
  ]);
  const nx = {}, deb = {};
  prox.forEach(s => { if (!nx[s.patient_id]) nx[s.patient_id] = s.inicio; });
  ab.filter(aReceber).forEach(s => { deb[s.patient_id] = (deb[s.patient_id] || 0) + +s.valor; });
  PATS = ps.map(p => ({ ...p, prox: nx[p.id], deb: deb[p.id] || 0 }));
  const nAt = PATS.filter(p => p.status === 'ativo').length;
  return `<div class="top"><div><p class="mut" style="margin:0 0 4px">${nAt} ${nAt === 1 ? 'paciente ativo' : 'pacientes ativos'}</p><h1>Pacientes</h1></div><div class="row"><button class="vinho" data-a="newPatient">Novo paciente</button></div></div>
  <section class="card sec"><div class="row" style="flex-wrap:nowrap;margin-bottom:8px"><input id="pq" placeholder="Buscar paciente" value="${esc(pq)}" aria-label="Buscar paciente"><div class="seg" role="group" aria-label="Filtro"><button class="${pfil === 'ativo' ? 'on' : ''}" data-a="pfil" data-v="ativo">Ativos</button><button class="${pfil === 'todos' ? 'on' : ''}" data-a="pfil" data-v="todos">Todos</button></div></div>
  <div id="plist">${plist()}</div></section>`;
};
function plist() {
  const t = pq.toLowerCase();
  const L = PATS.filter(p => (pfil === 'todos' || p.status === pfil) && [p.nome, p.nome_social, p.email, p.tel].join(' ').toLowerCase().includes(t));
  return L.map(p => `<a class="prow" href="#paciente-${p.id}"><span class="av" style="${avCor(p.nome)}">${esc(ini(p.nome_social || p.nome))}</span><span><b>${esc(p.nome_social || p.nome)}</b><small>${p.prox ? 'Próxima: ' + fDT(p.prox) : (p.status !== 'ativo' ? esc(p.status) : 'Sem sessão marcada')}</small></span><span>${p.deb ? `<span class="tag p-pendente">${brl(p.deb)} em aberto</span>` : ''}</span><span class="chev" aria-hidden="true">›</span></a>`).join('') || '<div class="empty">Nenhum paciente encontrado.</div>';
}
ACT.pfil = el => { pfil = el.dataset.v; $$('[data-a=pfil]').forEach(b => b.classList.toggle('on', b === el)); const l = $('#plist'); if (l) l.innerHTML = plist(); };

document.addEventListener('input', e => { if (e.target.id === 'pq') { pq = e.target.value; const l = $('#plist'); if (l) l.innerHTML = plist(); } });

const PFIELDS = [['nome', 'Nome completo', 'text', 1], ['nome_social', 'Nome social', 'text'], ['cpf', 'CPF', 'text'], ['tel', 'Telefone (WhatsApp)', 'tel'], ['email', 'E-mail (acesso ao portal)', 'email'], ['nasc', 'Data de nascimento', 'date'], ['endereco', 'Endereço', 'text', 0, 1], ['emerg', 'Contato de emergência', 'text'], ['responsavel', 'Responsável legal (menores)', 'text'], ['valor', 'Valor da sessão (R$)', 'number'], ['convenio', 'Convênio', 'text']];
ACT.newPatient = () => patientModal(null);
ACT.editPatient = async el => patientModal(await q(sb.from('patients').select('*').eq('id', el.dataset.id).single()));
function patientModal(p) {
  const v = p || { valor: ST?.valor_padrao ?? '', modo: 'online', complexidade: 'baixa', status: 'ativo', convenio: 'Particular' };
  openModal(`<h2>${p ? 'Editar cadastro' : 'Novo paciente'}</h2><form data-f="patient" data-id="${p ? p.id : ''}" class="fg">
  ${PFIELDS.map(([k, l, t, req, w]) => `<label class="${k === 'nome' || w ? 'w' : ''}">${l}<input type="${t}" name="${k}" ${t === 'number' ? 'step="0.01" min="0"' : ''} value="${esc(v[k] ?? '')}" ${req ? 'required' : ''}></label>`).join('')}
  <label>Modalidade<select name="modo">${['online', 'presencial'].map(m => `<option ${m === v.modo ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
  <label>Situação<select name="status">${['ativo', 'pausa', 'alta', 'encerrado'].map(m => `<option ${m === v.status ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
  ${isPsi() ? `<label>Abordagem<input name="abordagem" value="${esc(v.abordagem ?? '')}" placeholder="TCC, ACT, Psicanálise…"></label><label>Complexidade<select name="complexidade">${['baixa', 'media', 'alta'].map(m => `<option value="${m}" ${m === v.complexidade ? 'selected' : ''}>${cxLabel(m)}</option>`).join('')}</select></label>` : ''}
  <label class="w">Observações administrativas<textarea name="obs_admin" style="min-height:70px">${esc(v.obs_admin ?? '')}</textarea></label>
  <div class="row end w">${p && isPsi() ? '<button type="button" class="danger" data-a="delPatient" data-id="' + p.id + '">Excluir paciente</button>' : ''}<button type="button" data-a="close">Cancelar</button><button class="pri">Salvar</button></div></form>`);
}
FORM.patient = async (d, f) => {
  for (const k of ['nasc', 'email', 'cpf', 'tel', 'nome_social', 'endereco', 'emerg', 'responsavel']) if (d[k] === '') d[k] = null;
  d.valor = d.valor === '' ? null : +d.valor;
  if (d.email) d.email = d.email.trim().toLowerCase();
  if (f.dataset.id) { await q(sb.from('patients').update(d).eq('id', f.dataset.id)); closeModal(); toast('Cadastro atualizado'); render(); }
  else { const r = await q(sb.from('patients').insert(d).select('id').single()); closeModal(); toast('Paciente cadastrado'); ptab = 'sessoes'; location.hash = 'paciente-' + r.id; }
};
ACT.delPatient = el => confirmBox('O paciente, o prontuário, as sessões e os documentos serão apagados permanentemente. Use isso apenas a pedido do paciente (LGPD) e após o prazo legal de guarda do prontuário.', async () => { await q(sb.from('patients').delete().eq('id', el.dataset.id)); location.hash = 'pacientes'; toast('Paciente excluído'); }, 'Excluir tudo');
ACT.invite = async el => {
  const email = el.dataset.email;
  if (!email) { toast('Cadastre o e-mail do paciente primeiro', true); return; }
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: appBase(), shouldCreateUser: true } });
  if (error) throw new Error(traduz(error.message));
  let wa = false;
  if (el.dataset.pid) { try { wa = (await fn('notificar', { tipo: 'boas_vindas', patient_id: el.dataset.pid })).whatsapp; } catch (_) { /* WhatsApp ainda não ligado */ } }
  toast('Convite enviado para ' + email + (wa ? ' e boas-vindas no WhatsApp' : ''));
};

/* ---------------- FICHA DO PACIENTE ---------------- */
const ANAM = [['queixa', 'Queixa principal'], ['hist', 'Histórico da queixa'], ['fam', 'Histórico familiar'], ['saude', 'Saúde, medicações e acompanhamentos'], ['rotina', 'Sono, alimentação e rotina'], ['apoio', 'Rede de apoio'], ['obj', 'Objetivos para a terapia'], ['obs', 'Hipóteses e observações da psicóloga']];
const TPL = {
  TCC: 'Demanda trazida:\nSituações e pensamentos automáticos:\nEmoções e comportamentos:\nIntervenções:\nTarefa de casa:\nPlano para a próxima sessão:',
  ACT: 'Demanda trazida:\nProcessos de inflexibilidade observados:\nValores explorados:\nExercícios / intervenções:\nCompromissos de ação:',
  DBT: 'Cartão diário revisado:\nComportamentos-alvo:\nAnálise em cadeia:\nHabilidades trabalhadas:\nTarefa:',
  'Análise do Comportamento': 'Queixa / comportamentos-alvo:\nAntecedentes:\nConsequências:\nHipótese funcional:\nIntervenções:\nTarefa:',
  'Psicanálise': 'Conteúdos trazidos:\nAssociações e lembranças:\nManifestações transferenciais:\nIntervenções / pontuações:\nObservações:',
  'Humanista': 'Tema central da sessão:\nVivências e sentimentos expressos:\nIntervenções:\nObservações:'
};
VIEWS.paciente = async id => {
  const p = await q(sb.from('patients').select('*').eq('id', id).single());
  // Ordem pensada no dia a dia: primeiro as sessões, depois o prontuário, por último o cadastro.
  const tabs = [['sessoes', 'Sessões']].concat(isPsi() ? [['evolucao', 'Prontuário'], ['pedidos', 'Pedidos'], ['anamnese', 'Anamnese'], ['documentos', 'Documentos']] : [], [['cadastro', 'Cadastro']]);
  if (!tabs.some(t => t[0] === ptab)) ptab = 'sessoes';
  if (!['sessoes', 'cadastro'].includes(ptab)) sb.rpc('log_access', { pid: id, acao: 'abriu ' + ptab }).then(() => {});
  const T = { sessoes: tabSessoes, cadastro: tabCadastro, pedidos: tabPedidos, anamnese: tabAnam, evolucao: tabEvo, humor: tabHumor, escalas: tabEsc, documentos: tabDocs };
  const body = await T[ptab](p);
  const sit = p.status === 'ativo' ? '<span class="tag p-pago">ativo</span>' : `<span class="tag">${esc(p.status || '')}</span>`;
  return `<a class="voltar" href="#pacientes">← Pacientes</a>
  <div class="phead"><div><h1>${esc(p.nome_social || p.nome)}</h1><p class="mut">${sit} ${esc([p.tel, p.email].filter(Boolean).join(' · '))}</p></div>
   <div class="row"><button class="pri" data-a="newSession" data-pid="${p.id}">+ Nova sessão</button>${p.tel ? `<a class="btn" target="_blank" rel="noopener" href="${esc(waLink(p.tel, 'Olá, ' + first(p.nome) + '!'))}">WhatsApp</a>` : ''}</div></div>
  <nav class="ptabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${ptab === k}" class="${ptab === k ? 'on' : ''}" data-a="ptab" data-k="${k}">${l}</button>`).join('')}</nav>
  <section class="card sec">${body}</section>`;
};
ACT.ptab = el => { ptab = el.dataset.k; render(); };

async function tabSessoes(p) {
  const ss = await q(sb.from('sessions').select('*').eq('patient_id', p.id).order('inicio', { ascending: false }).limit(60));
  const agora = new Date(), ab = ss.filter(aReceber), saldo = ab.reduce((a, s) => a + +s.valor, 0);
  const prox = ss.filter(s => D(s.inicio) > agora && !['cancelada', 'remarcada'].includes(s.status)).reverse();
  const ant = ss.filter(s => !prox.includes(s));
  const linha = s => `<tr class="click" data-a="openSession" data-id="${s.id}"><td class="nw">${fDT(s.inicio)}</td><td>${esc(s.modo || '')}</td><td class="s-${s.status}">${s.status}</td><td>${payTag(s) || '—'}</td><td class="n">${brlh(s.valor)}</td></tr>`;
  const tabela = (l, vazio) => `<table class="stack"><thead><tr><th>Data</th><th>Modalidade</th><th>Situação</th><th>Pagamento</th><th class="n">Valor</th></tr></thead><tbody>${l.map(linha).join('') || `<tr><td colspan="5" class="mut">${vazio}</td></tr>`}</tbody></table>`;
  return `<div class="presumo"><div><span class="mut sm">Próxima sessão</span><b>${prox[0] ? fDT(prox[0].inicio) : '—'}</b></div><div><span class="mut sm">Sessões realizadas</span><b>${ss.filter(s => s.status === 'realizada').length}</b></div><div><span class="mut sm">Em aberto</span><b>${brl(saldo)}</b>${ab.length ? `<button class="sm" data-a="payLinkMany" data-ids="${ab.map(s => s.id).join(',')}">Cobrar ${ab.length === 1 ? 'a sessão' : 'as ' + ab.length + ' sessões'}</button>` : ''}</div></div>
  <h2 class="ptit">Próximas</h2>${tabela(prox, 'Nenhuma sessão marcada.')}
  <h2 class="ptit">Anteriores</h2>${tabela(ant, 'Nenhuma sessão ainda.')}`;
}
async function tabCadastro(p) {
  const F = [['Nome', p.nome], ['Nome social', p.nome_social], ['Telefone', p.tel], ['E-mail', p.email], ['CPF', p.cpf], ['Nascimento', p.nasc ? fYmd(p.nasc) : ''], ['Endereço', p.endereco], ['Emergência', p.emerg], ['Responsável', p.responsavel], ['Valor da sessão', p.valor != null ? brl(p.valor) : ''], ['Modalidade', p.modo], ['Convênio', p.convenio], ...(isPsi() ? [['Abordagem', p.abordagem], ['Complexidade', cxLabel(p.complexidade)]] : []), ['Situação', p.status], ['Acesso ao app', p.user_id ? 'já entrou no app' : 'ainda não entrou'], ['Observações', p.obs_admin]];
  return `<dl class="dl">${F.filter(x => x[1]).map(([k, v]) => `<dt>${k}</dt><dd>${esc(v)}</dd>`).join('')}</dl>
  <div class="row" style="margin-top:18px"><button data-a="editPatient" data-id="${p.id}">Editar cadastro</button><button data-a="invite" data-pid="${p.id}" data-email="${esc(p.email || '')}">${p.user_id ? 'Reenviar acesso ao app' : 'Convidar para o app'}</button></div>`;
}
ACT.payLinkMany = async el => { el.disabled = true; try { const r = await fn('pagamento', { session_ids: el.dataset.ids.split(','), enviar_email: true }); toast(r.enviado ? 'Cobrança enviada por e-mail' : 'Link gerado; o e-mail não foi enviado', !r.enviado); if (!r.enviado) copy(r.url); } finally { el.disabled = false; } };

async function tabAnam(p) {
  const a = (await q(sb.from('anamnese').select('*').eq('patient_id', p.id).maybeSingle())) || { dados: {}, status: 'rascunho' };
  const st = { rascunho: 'Rascunho', solicitada: 'Aguardando o paciente preencher', respondida: 'Respondida pelo paciente — revise', revisada: 'Revisada' }[a.status];
  return `<div class="row between" style="margin-bottom:14px"><span class="tag">${st}</span><div class="row">${a.status !== 'solicitada' ? `<button class="sm" data-a="askAnam" data-id="${p.id}">Enviar para o paciente preencher</button>` : ''}${a.status === 'respondida' ? `<button class="sm pri" data-a="anamOk" data-id="${p.id}">Marcar como revisada</button>` : ''}</div></div>
  <form data-f="anam" data-id="${p.id}" data-st="${a.status}" class="fg">${ANAM.map(([k, l]) => `<label class="w">${l}<textarea name="${k}">${esc(a.dados?.[k] || '')}</textarea></label>`).join('')}<div class="row end w"><button class="pri">Salvar anamnese</button></div></form>`;
}
FORM.anam = async (d, f) => { await q(sb.from('anamnese').upsert({ patient_id: f.dataset.id, dados: d, status: f.dataset.st === 'solicitada' ? 'solicitada' : (f.dataset.st === 'rascunho' ? 'rascunho' : 'revisada'), updated_at: new Date().toISOString() })); toast('Anamnese salva'); render(); };
ACT.askAnam = async el => {
  const cur = await q(sb.from('anamnese').select('dados').eq('patient_id', el.dataset.id).maybeSingle());
  await q(sb.from('anamnese').upsert({ patient_id: el.dataset.id, dados: cur?.dados || {}, status: 'solicitada', updated_at: new Date().toISOString() }));
  const r = await fn('notificar', { tipo: 'anamnese', patient_id: el.dataset.id }).catch(() => ({}));
  toast(r.enviado ? 'Pedido enviado por e-mail' : 'Disponível no portal do paciente'); render();
};
ACT.anamOk = async el => { await q(sb.from('anamnese').update({ status: 'revisada' }).eq('patient_id', el.dataset.id)); render(); };

async function tabEvo(p) {
  const [ns, ss] = await Promise.all([
    q(sb.from('notes').select('*').eq('patient_id', p.id).is('deleted_at', null).order('data', { ascending: false }).order('created_at', { ascending: false })),
    q(sb.from('sessions').select('id,inicio,status').eq('patient_id', p.id).lte('inicio', addDays(new Date(), 1).toISOString()).order('inicio', { ascending: false }).limit(12))
  ]);
  return `<form data-f="note" data-id="${p.id}" class="fg" style="margin-bottom:18px"><label>Data<input type="date" name="data" value="${ymd(new Date())}" required></label>
  <label>Sessão vinculada<select name="session_id"><option value="">—</option>${ss.map(s => `<option value="${s.id}">${fDT(s.inicio)} · ${s.status}</option>`).join('')}</select></label>
  <label class="w">Registro<textarea name="texto" id="ntx" required style="min-height:170px" placeholder="Demanda trazida, intervenções, encaminhamentos, tarefa de casa…"></textarea></label>
  <div class="row between w"><div class="row"><select id="tplSel" style="max-width:230px" aria-label="Modelo">${Object.keys(TPL).map(k => `<option ${k === p.abordagem ? 'selected' : ''}>${k}</option>`).join('')}</select><button type="button" class="sm" data-a="tpl">Inserir modelo</button></div><button class="pri">Adicionar ao prontuário</button></div></form>
  <div class="list">${ns.map(n => `<div class="note"><span class="meta">${fYmd(n.data)}${D(n.updated_at) - D(n.created_at) > 60000 ? ' · editado' : ''}</span><div class="txt">${esc(n.texto)}</div><div class="row end" style="margin-top:8px"><button class="sm" data-a="noteHist" data-id="${n.id}">Histórico</button><button class="sm" data-a="noteEdit" data-id="${n.id}">Editar</button><button class="sm danger" data-a="noteDel" data-id="${n.id}">Excluir</button></div></div>`).join('') || '<div class="empty">Nenhum registro de evolução ainda.</div>'}</div>
  <p class="sm mut" style="margin-top:14px">Edições e exclusões ficam guardadas no histórico, como exige a guarda de prontuário.</p>`;
}
ACT.tpl = () => { const t = $('#ntx'); t.value = (t.value ? t.value + '\n\n' : '') + TPL[$('#tplSel').value]; t.focus(); };
FORM.note = async (d, f) => { await q(sb.from('notes').insert({ patient_id: f.dataset.id, data: d.data, session_id: d.session_id || null, texto: d.texto })); toast('Registro adicionado'); render(); };
ACT.noteEdit = async el => { const n = await q(sb.from('notes').select('*').eq('id', el.dataset.id).single()); openModal(`<h2>Editar registro de ${fYmd(n.data)}</h2><form data-f="noteEdit" data-id="${n.id}"><textarea name="texto" style="min-height:260px" required>${esc(n.texto)}</textarea><div class="row end"><button type="button" data-a="close">Cancelar</button><button class="pri">Salvar</button></div></form>`); };
FORM.noteEdit = async (d, f) => { await q(sb.from('notes').update({ texto: d.texto }).eq('id', f.dataset.id)); closeModal(); toast('Registro atualizado'); render(); };
ACT.noteDel = el => confirmBox('O registro sai da evolução, mas o texto fica guardado no histórico de alterações.', async () => { await q(sb.from('notes').update({ deleted_at: new Date().toISOString() }).eq('id', el.dataset.id)); render(); }, 'Excluir');
ACT.noteHist = async el => { const h = await q(sb.from('note_history').select('*').eq('note_id', el.dataset.id).order('em', { ascending: false })); openModal(`<h2>Histórico do registro</h2><div class="list">${h.map(x => `<div class="note"><span class="meta">${x.acao} · ${fDT(x.em)}</span><div class="txt">${esc(x.texto_anterior)}</div></div>`).join('') || '<div class="empty">Sem alterações.</div>'}</div><div class="row end"><button data-a="close">Fechar</button></div>`); };

async function tabHumor(p) {
  const m = await q(sb.from('mood').select('*').eq('patient_id', p.id).order('dia'));
  AFTER.push(() => { const s = $('#moodfig'); s && lineChart(s, m.slice(-60).map(e => ({ label: fYmd(e.dia).slice(0, 5), v: e.nota })), 1, 5, [1, 2, 3, 4, 5]); });
  return `<div class="grid"><div class="c7"><div class="fig"><svg id="moodfig" role="img" aria-label="Humor diário registrado pelo paciente"></svg></div>
  <div class="list" style="margin-top:14px">${m.slice(-10).reverse().map(e => `<div class="note"><span class="meta">${fYmd(e.dia)} · ${EMO[e.nota]} ${HUMOR[e.nota]}</span>${(e.tags || []).map(t => `<span class="tag" style="margin:0 4px 4px 0">${esc(t)}</span>`).join('')}${e.texto ? `<div class="txt">${esc(e.texto)}</div>` : ''}</div>`).join('') || '<div class="empty">O paciente ainda não registrou o humor no portal.</div>'}</div></div>
  <div class="c5"><div class="note"><span class="meta">Leitura de padrões</span>${analisaHumor(m)}<p class="sm mut" style="margin:10px 0 0">Calculada a partir dos registros do paciente. Apoio à observação clínica, não substitui seu julgamento.</p></div></div></div>`;
}

async function tabEsc(p) {
  const sc = await q(sb.from('scales').select('*').eq('patient_id', p.id).order('solicitada_em', { ascending: false }));
  const resp = sc.filter(s => s.status === 'respondida');
  ['phq9', 'gad7'].forEach(t => { const L = resp.filter(s => s.tipo === t).reverse(); if (L.length >= 2) AFTER.push(() => { const s = $('#sc-' + t); s && lineChart(s, L.map(x => ({ label: fData(x.respondida_em).slice(0, 5), v: x.escore })), 0, SCALES[t].max, [0, Math.round(SCALES[t].max / 2), SCALES[t].max]); }); });
  return `<div class="row" style="margin-bottom:16px"><button data-a="sendScale" data-t="phq9" data-id="${p.id}">Enviar PHQ-9</button><button data-a="sendScale" data-t="gad7" data-id="${p.id}">Enviar GAD-7</button><button data-a="customScale" data-id="${p.id}">Criar questionário</button><button data-a="applyScale" data-id="${p.id}">Aplicar na sessão</button></div>
  <div class="grid">${['phq9', 'gad7'].filter(t => resp.filter(s => s.tipo === t).length >= 2).map(t => `<div class="c6"><b>${SCALES[t].nome}</b><div class="fig" style="min-height:200px"><svg id="sc-${t}" role="img" aria-label="Evolução ${SCALES[t].curto}"></svg></div></div>`).join('')}</div>
  <table class="stack" style="margin-top:10px"><thead><tr><th>Enviado</th><th>Instrumento</th><th>Situação</th><th>Resultado</th><th></th></tr></thead><tbody>${sc.map(s => {
    const S = SCALES[s.tipo];
    const res = s.status !== 'respondida' ? '—' : S ? `<b class="num">${s.escore}</b>/${S.max} · ${S.faixa(s.escore)}${s.tipo === 'phq9' && s.respostas?.[8] > 0 ? ' <span class="tag p-vencido">item 9 positivo</span>' : ''}` : 'respostas abertas';
    return `<tr><td class="nw">${fData(s.solicitada_em)}</td><td>${esc(S ? S.curto : (s.titulo || 'Questionário'))}</td><td>${s.status === 'respondida' ? 'respondida em ' + fData(s.respondida_em) : '<span class="p-aberto">aguardando</span>'}</td><td>${res}</td><td class="n">${s.status === 'respondida' ? `<button class="sm" data-a="viewScale" data-id="${s.id}">Ver</button>` : `<button class="sm" data-a="delScale" data-id="${s.id}">Cancelar</button>`}</td></tr>`;
  }).join('') || '<tr><td colspan="5" class="mut">Nenhum questionário enviado.</td></tr>'}</tbody></table>
  <p class="sm mut" style="margin-top:12px">PHQ-9 e GAD-7 são instrumentos de rastreio de uso livre; a interpretação clínica é sua.</p>`;
}
ACT.sendScale = async el => {
  await q(sb.from('scales').insert({ patient_id: el.dataset.id, tipo: el.dataset.t, titulo: SCALES[el.dataset.t].curto, status: 'pendente', solicitada_em: new Date().toISOString() }));
  const r = await fn('notificar', { tipo: 'escala', patient_id: el.dataset.id }).catch(() => ({}));
  toast(r.enviado ? 'Enviado por e-mail e disponível no portal' : 'Disponível no portal do paciente'); render();
};
ACT.customScale = el => openModal(`<h2>Questionário próprio</h2><form data-f="customScale" data-id="${el.dataset.id}" class="list"><label>Título<input name="titulo" required placeholder="Ex.: Revisão da semana"></label><label>Perguntas (uma por linha)<textarea name="perguntas" required style="min-height:180px"></textarea></label><div class="row end"><button type="button" data-a="close">Cancelar</button><button class="pri">Enviar ao paciente</button></div></form>`);
FORM.customScale = async (d, f) => {
  const ps = d.perguntas.split('\n').map(s => s.trim()).filter(Boolean);
  if (!ps.length) throw new Error('Escreva pelo menos uma pergunta');
  await q(sb.from('scales').insert({ patient_id: f.dataset.id, tipo: 'custom', titulo: d.titulo, perguntas: ps, status: 'pendente', solicitada_em: new Date().toISOString() }));
  await fn('notificar', { tipo: 'escala', patient_id: f.dataset.id }).catch(() => ({}));
  closeModal(); toast('Questionário enviado'); render();
};
ACT.applyScale = el => openModal(`<h2>Aplicar na sessão</h2><div class="row">${['phq9', 'gad7'].map(t => `<button data-a="applyScale2" data-t="${t}" data-id="${el.dataset.id}">${SCALES[t].nome}</button>`).join('')}</div>`);
ACT.applyScale2 = el => { const sc = { tipo: el.dataset.t }; openModal(`<h2>${SCALES[sc.tipo].nome}</h2><form data-f="applyScale" data-id="${el.dataset.id}" data-t="${sc.tipo}" class="list">${scaleForm(sc)}<div class="row end"><button type="button" data-a="close">Cancelar</button><button class="pri">Registrar</button></div></form>`); };
FORM.applyScale = async (d, f) => { const sc = { tipo: f.dataset.t }; const { r, e } = scaleCollect(sc, f); await q(sb.from('scales').insert({ patient_id: f.dataset.id, tipo: sc.tipo, titulo: SCALES[sc.tipo].curto, respostas: r, escore: e, status: 'respondida', respondida_em: new Date().toISOString() })); closeModal(); toast(`Escore ${e} · ${SCALES[sc.tipo].faixa(e)}`); render(); };
ACT.viewScale = async el => {
  const s = await q(sb.from('scales').select('*').eq('id', el.dataset.id).single());
  const S = SCALES[s.tipo];
  const itens = S ? S.itens.map((it, i) => `<tr><td>${i + 1}. ${esc(it)}</td><td class="n">${OPC4[s.respostas?.[i]] ?? '—'}</td></tr>`).join('') : (s.perguntas || []).map((pq2, i) => `<tr><td><b>${esc(pq2)}</b><br>${esc(s.respostas?.[i] || '')}</td></tr>`).join('');
  openModal(`<h2>${esc(S ? S.nome : s.titulo)}</h2>${S ? `<p>Escore <b>${s.escore}</b> de ${S.max} · ${S.faixa(s.escore)}</p>` : ''}<table><tbody>${itens}</tbody></table><div class="row end"><button data-a="close">Fechar</button></div>`);
};
ACT.delScale = async el => { await q(sb.from('scales').delete().eq('id', el.dataset.id)); render(); };

async function tabDocs(p) {
  const ds = await q(sb.from('documents').select('*').eq('patient_id', p.id).order('created_at', { ascending: false }));
  return `<div class="row" style="margin-bottom:16px"><button class="vinho" data-a="docBranco" data-id="${p.id}">+ Documento em branco</button><button data-a="docRecibo" data-id="${p.id}">Recibo</button>${Object.keys(DOCS).map(k => `<button data-a="docNew" data-k="${k}" data-id="${p.id}">${DOCS[k][0]}</button>`).join('')}</div>
  <div class="list">${ds.map(d => `<div class="note"><span class="meta">${esc(d.titulo)} · ${fData(d.created_at)} ${d.compartilhado ? '<span class="tag p-pago">compartilhado</span>' : ''}</span><div class="txt" style="max-height:160px;overflow:auto">${esc(d.texto)}</div><div class="row end" style="margin-top:8px"><button class="sm" data-a="docEdit" data-id="${d.id}">Editar</button><button class="sm" data-a="docPrint" data-id="${d.id}">Imprimir / PDF</button><button class="sm" data-a="docShare" data-id="${d.id}" data-v="${d.compartilhado ? 0 : 1}" data-p="${p.id}">${d.compartilhado ? 'Deixar de compartilhar' : 'Compartilhar com o paciente'}</button><button class="sm danger" data-a="docDel" data-id="${d.id}">Excluir</button></div></div>`).join('') || '<div class="empty">Nenhum documento. Gere recibos, declarações, contratos, termos e encaminhamentos — tudo fica guardado aqui.</div>'}</div>`;
}
function docEditor(pid, titulo, texto, doc) { openModal(`<h2>${doc ? 'Editar documento' : 'Novo documento'}</h2><form data-f="doc" data-id="${pid}" data-doc="${doc ? doc.id : ''}" class="list"><label>Título<input name="titulo" required value="${esc(titulo)}"></label><label>Texto<textarea name="texto" style="min-height:360px">${esc(texto)}</textarea></label><label class="chk"><input type="checkbox" name="share" ${doc?.compartilhado ? 'checked' : ''}> Compartilhar no app do paciente</label><div class="row end"><button type="button" data-a="close">Cancelar</button><button type="button" data-a="docPrintRaw">Imprimir</button><button class="pri">Salvar</button></div></form>`); }
ACT.docBranco = el => docEditor(el.dataset.id, '', '');
ACT.docEdit = async el => { const d = await q(sb.from('documents').select('*').eq('id', el.dataset.id).single()); docEditor(d.patient_id, d.titulo, d.texto, d); };
ACT.docNew = async el => { const p = await q(sb.from('patients').select('*').eq('id', el.dataset.id).single()); const [t, f] = DOCS[el.dataset.k]; docEditor(p.id, t, f(p)); };
ACT.docRecibo = async el => {
  const ss = await q(sb.from('sessions').select('id,inicio,valor,pago').eq('patient_id', el.dataset.id).eq('pago', true).order('inicio', { ascending: false }).limit(30));
  if (!ss.length) { toast('Nenhuma sessão paga para incluir no recibo', true); return; }
  const now = new Date();
  openModal(`<h2>Recibo</h2><p class="mut">Escolha as sessões pagas que entram no recibo.</p><form data-f="reciboSel" data-id="${el.dataset.id}" class="list">${ss.map(s => `<label class="chk"><input type="checkbox" name="s_${s.id}" ${D(s.inicio).getMonth() === now.getMonth() && D(s.inicio).getFullYear() === now.getFullYear() ? 'checked' : ''}> ${fDT(s.inicio)} · ${brl(s.valor)}</label>`).join('')}<div class="row end"><button type="button" data-a="close">Cancelar</button><button class="pri">Gerar recibo</button></div></form>`);
};
FORM.reciboSel = async (d, f) => {
  const ids = Object.keys(d).filter(k => k.startsWith('s_')).map(k => k.slice(2));
  if (!ids.length) throw new Error('Selecione pelo menos uma sessão');
  const [p, ss] = await Promise.all([q(sb.from('patients').select('*').eq('id', f.dataset.id).single()), q(sb.from('sessions').select('inicio,valor').in('id', ids).order('inicio'))]);
  docEditor(p.id, 'Recibo', reciboTexto(p, ss));
};
FORM.doc = async (d, f) => {
  const share = !!d.share, titulo = d.titulo.trim() || 'Documento';
  let antes = null;
  if (f.dataset.doc) { antes = await q(sb.from('documents').select('compartilhado').eq('id', f.dataset.doc).single()); await q(sb.from('documents').update({ titulo, texto: d.texto, compartilhado: share }).eq('id', f.dataset.doc)); }
  else await q(sb.from('documents').insert({ patient_id: f.dataset.id, titulo, tipo: titulo, texto: d.texto, compartilhado: share }));
  if (share && !antes?.compartilhado) await fn('notificar', { tipo: 'documento', patient_id: f.dataset.id }).catch(() => ({}));
  closeModal(); toast('Documento salvo'); render();
};
ACT.docPrintRaw = () => { const f = $('#md form'); imprimir(f.querySelector('[name=titulo]').value, f.querySelector('textarea').value); };
ACT.docPrint = async el => { const d = await q(sb.from('documents').select('*').eq('id', el.dataset.id).single()); imprimir(d.titulo, d.texto); };
ACT.docShare = async el => { const v = el.dataset.v === '1'; await q(sb.from('documents').update({ compartilhado: v }).eq('id', el.dataset.id)); if (v) await fn('notificar', { tipo: 'documento', patient_id: el.dataset.p }).catch(() => ({})); toast(v ? 'Compartilhado no portal' : 'Não compartilhado'); render(); };
ACT.docDel = el => confirmBox('Excluir este documento?', async () => { await q(sb.from('documents').delete().eq('id', el.dataset.id)); render(); }, 'Excluir');

/* ---------------- FINANCEIRO (simples) ---------------- */
/* Financeiro simples: por paciente, quem pagou e quem não pagou, com as sessões de cada um. */
let finFiltro = 'todos';
ACT.finFiltro = el => { finFiltro = el.dataset.v; render(); };
VIEWS.financeiro = async () => {
  const [ps, ss] = await Promise.all([
    q(sb.from('patients').select('id,nome,status').order('nome')),
    q(sb.from('sessions').select('id,inicio,valor,status,pago,pago_em,pag_metodo,tipo,patient_id').eq('tipo', 'sessao').not('status', 'in', '(cancelada,remarcada)').order('inicio', { ascending: false }))
  ]);
  const por = {}; ss.forEach(x => (por[x.patient_id] = por[x.patient_id] || []).push(x));
  const linhas = ps.map(p => {
    const l = por[p.id] || [], st = l.map(payStatus);
    const pagas = st.filter(x => x === 'pago' || x === 'isento').length;
    const atrasadas = l.filter((x, i) => st[i] === 'pendente' || st[i] === 'vencido');
    const futuras = l.filter((x, i) => st[i] === 'aberto');
    const aberto = [...atrasadas, ...futuras].reduce((t, x) => t + (+x.valor || 0), 0);
    const sit = atrasadas.length ? 'atrasado' : futuras.length ? 'aguardando' : 'em dia';
    return { p, l, pagas, atr: atrasadas.length, fut: futuras.length, aberto, sit };
  }).filter(r => r.l.length);
  const vis = linhas.filter(r => finFiltro === 'todos' || (finFiltro === 'pendente' ? r.sit !== 'em dia' : r.sit === 'em dia'));
  const totAtr = linhas.filter(r => r.atr).length, totAb = linhas.reduce((t, r) => t + r.aberto, 0);
  const tagSit = { 'atrasado': '<span class="tag p-vencido">pagamento atrasado</span>', 'aguardando': '<span class="tag p-aberto">aguardando pagamento</span>', 'em dia': '<span class="tag p-pago">em dia</span>' };
  const nPend = linhas.filter(r => r.sit !== 'em dia').length, nOk = linhas.length - nPend;
  const f = (v, t, n, cls) => `<button class="${finFiltro === v ? 'on' : ''}" data-a="finFiltro" data-v="${v}">${t}<i class="cnt ${cls || ''}">${n}</i></button>`;
  // rosca: situação dos pacientes
  const nAtr = linhas.filter(r => r.sit === 'atrasado').length, nAg = linhas.filter(r => r.sit === 'aguardando').length, tot = linhas.length || 1;
  const fatias = [[nOk, '#33b679', 'Em dia'], [nAg, '#f6bf26', 'Aguardando pagamento'], [nAtr, '#e5534b', 'Atrasado']];
  let acc = 0; const C = 2 * Math.PI * 40;
  const rosca = `<div class="rosca"><svg viewBox="0 0 100 100" width="132" height="132" aria-hidden="true"><circle cx="50" cy="50" r="40" fill="none" stroke="#f0eef5" stroke-width="13"/>${fatias.map(([n, c]) => { if (!n) return ''; const len = n / tot * C, el = `<circle cx="50" cy="50" r="40" fill="none" stroke="${c}" stroke-width="13" stroke-dasharray="${len} ${C - len}" stroke-dashoffset="${-acc}" transform="rotate(-90 50 50)"/>`; acc += len; return el; }).join('')}<text x="50" y="49" text-anchor="middle" font-size="20" font-weight="600" fill="#09031c">${linhas.length}</text><text x="50" y="63" text-anchor="middle" font-size="8.5" fill="#76767b">pacientes</text></svg>
   <ul>${fatias.map(([n, c, t]) => `<li><i style="background:${c}"></i><span>${t}</span><b>${Math.round(n / tot * 100)}%</b><span class="mut">${n} ${n === 1 ? 'paciente' : 'pacientes'}</span></li>`).join('')}</ul></div>`;
  // histórico: quanto entrou em cada um dos últimos 12 meses (pela data do pagamento)
  const hoje = new Date(), meses = [];
  for (let k = 11; k >= 0; k--) { const d = new Date(hoje.getFullYear(), hoje.getMonth() - k, 1); meses.push({ d, v: 0, n: 0 }); }
  ss.forEach(x => { if (!x.pago) return; const d = D(x.pago_em || x.inicio), i = (d.getFullYear() - meses[0].d.getFullYear()) * 12 + d.getMonth() - meses[0].d.getMonth(); if (i >= 0 && i < 12) { meses[i].v += +x.valor || 0; meses[i].n++; } });
  const max = Math.max(1, ...meses.map(m => m.v)), atual = meses[11], ant = meses[10];
  const varia = ant.v ? Math.round((atual.v - ant.v) / ant.v * 100) : null;
  const tot12 = meses.reduce((t, m) => t + m.v, 0), n12 = meses.reduce((t, m) => t + m.n, 0);
  const mesNome = d => d.toLocaleDateString('pt-BR', { month: 'short' }).replace('.', '');
  const anoAtual = hoje.getFullYear(), anos = [anoAtual - 2, anoAtual - 1, anoAtual].map(y => ({ y, v: 0, n: 0 }));
  ss.forEach(x => { if (!x.pago) return; const a = anos.find(z => z.y === D(x.pago_em || x.inicio).getFullYear()); if (a) { a.v += +x.valor || 0; a.n++; } });
  const anosCom = anos.filter(a => a.n);
  const porAno = anosCom.length ? `<h2 class="ptit">Por ano</h2><table class="stack"><thead><tr><th>Ano</th><th class="n">Recebido</th><th class="n">Sessões pagas</th><th class="n">Média por sessão</th><th class="n">Comparado ao ano anterior</th></tr></thead><tbody>${anosCom.slice().reverse().map(a => { const b = anos.find(z => z.y === a.y - 1); const c = b && b.v ? Math.round((a.v - b.v) / b.v * 100) : null; return `<tr><td>${a.y}${a.y === anoAtual ? ' <span class="sm mut">(até hoje)</span>' : ''}</td><td class="n">${brlh(a.v)}</td><td class="n num">${a.n}</td><td class="n">${brlh(a.v / a.n)}</td><td class="n ${c === null ? 'mut' : c >= 0 ? 'p-pago' : 'p-vencido'}">${c === null ? '—' : (c >= 0 ? '+' : '') + c + '%'}</td></tr>`; }).join('')}</tbody></table>` : '';
  const hist = `<section class="card sec"><h2>Quanto entrou por mês</h2>
   <div class="finnums"><div><span class="mut sm">Este mês, até hoje</span><b>${brl(atual.v)}</b>${varia === null ? '' : `<span class="sm ${varia >= 0 ? 'p-pago' : 'p-vencido'}">${varia >= 0 ? '+' : ''}${varia}% sobre o mês passado</span>`}</div>
   <div><span class="mut sm">Mês passado</span><b>${brl(ant.v)}</b></div><div><span class="mut sm">Últimos 12 meses</span><b>${brl(tot12)}</b></div><div><span class="mut sm">Média por sessão</span><b>${brl(n12 ? tot12 / n12 : 0)}</b></div></div>
   <div class="barras">${meses.map((m, i) => `<div class="barra${i === 11 ? ' atual' : ''}" title="${mesNome(m.d)}: ${brl(m.v)} (${m.n} ${m.n === 1 ? 'sessão' : 'sessões'})"><span class="bv">${m.v ? NF.format(Math.round(m.v)) : ''}</span><i style="height:${Math.round(m.v / max * 100)}%"></i><span class="bm">${mesNome(m.d)}</span></div>`).join('')}</div>${porAno}</section>`;
  const comoRecebe = ST?.mp_conectado
    ? `<section class="card sec recebe ok"><b>Recebimento automático ligado.</b> Os pacientes pagam por Pix ou cartão no app, o dinheiro cai na sua conta do Mercado Pago e a sala é liberada sozinha.</section>`
    : `<section class="card sec recebe"><h2>Como você recebe dos pacientes</h2>
       <div class="recebe2"><div><b>1. Automático (recomendado)</b><p class="sm mut">Conecte a sua conta do Mercado Pago. O paciente paga por Pix ou cartão dentro do app, o dinheiro cai direto na <b>sua</b> conta e a sala é liberada na hora, sem você fazer nada.</p><a class="btn sm vinho" href="#ajustes">Conectar Mercado Pago</a></div>
       <div><b>2. Manual</b><p class="sm mut">O paciente paga pelo Pix da sua chave (cadastre em Ajustes). Quando o dinheiro entrar no seu banco, abra a sessão e clique em <b>Confirmar recebimento</b>: a sala é liberada para ele.</p></div></div></section>`;
  return `<div class="top"><h1>Financeiro</h1></div>${comoRecebe}
  ${hist}
  <h2 style="margin-top:8px">Por paciente</h2>
  <p class="mut" style="margin:0">${totAtr ? `${totAtr} ${totAtr === 1 ? 'paciente com pagamento atrasado' : 'pacientes com pagamento atrasado'} · ` : ''}${brl(totAb)} em aberto no total</p>
  <div class="finbar">${rosca}<nav class="ftabs" role="tablist">${f('todos', 'Todos', linhas.length)}${f('pendente', 'Com pendência', nPend, 'bad')}${f('emdia', 'Em dia', nOk, 'ok')}</nav></div>
  <section class="card fin">${vis.length ? `<div class="finh"><span>Paciente</span><span>Pagas</span><span>A pagar</span><span class="n">Em aberto</span><span>Situação</span></div>` + vis.map(r => `<details class="finr"><summary><span><b>${esc(r.p.nome)}</b></span><span class="num">${r.pagas}</span><span class="num">${r.atr + r.fut}</span><span class="n">${brlh(r.aberto)}</span><span>${tagSit[r.sit]}</span></summary>
    <table class="stack fins"><thead><tr><th>Data</th><th>Sessão</th><th>Pagamento</th><th class="n">Valor</th></tr></thead><tbody>${r.l.map(x => `<tr class="click" data-a="openSession" data-id="${x.id}"><td class="nw">${fDT(x.inicio)}</td><td class="s-${x.status}">${x.status}</td><td>${payTag(x)}${x.pago && x.pago_em ? ` <span class="sm mut">em ${fData(x.pago_em)}</span>` : ''}</td><td class="n">${brlh(x.valor)}</td></tr>`).join('')}</tbody></table></details>`).join('') : '<div class="empty" style="margin:16px">Nenhum paciente aqui.</div>'}</section>`;
};
ACT.newExp = () => openModal(`<h2>Nova despesa</h2><form data-f="exp" class="fg"><label class="w">Descrição<input name="descr" required></label><label>Valor (R$)<input type="number" step="0.01" min="0" name="valor" required></label><label>Data<input type="date" name="data" value="${ymd(new Date())}" required></label><label>Categoria<select name="categoria">${CATS.map(c => `<option>${c}</option>`).join('')}</select></label><label>Repetir por (meses)<input type="number" name="rep" value="1" min="1" max="24"></label><div class="row end w"><button type="button" data-a="close">Cancelar</button><button class="pri">Salvar</button></div></form>`);
FORM.exp = async d => {
  const base = parseYmd(d.data), n = Math.max(1, Math.min(24, +d.rep || 1));
  const rows = [...Array(n)].map((_, i) => ({ descr: d.descr, valor: +d.valor, categoria: d.categoria, data: ymd(new Date(base.getFullYear(), base.getMonth() + i, Math.min(base.getDate(), 28))) }));
  if (n === 1) rows[0].data = d.data;
  await q(sb.from('expenses').insert(rows)); closeModal(); toast('Despesa registrada'); render();
};
ACT.delExp = el => confirmBox('Excluir esta despesa?', async () => { await q(sb.from('expenses').delete().eq('id', el.dataset.id)); render(); }, 'Excluir');
ACT.csv = async () => {
  const [ss, ex] = await Promise.all([q(sb.from('sessions').select('inicio,valor,status,pago,pago_em,pag_metodo, patients(nome,cpf)').eq('tipo', 'sessao').order('inicio')), q(sb.from('expenses').select('*').order('data'))]);
  const c = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const L = ['tipo;data;descricao;cpf;valor;situacao;forma;data_pagamento'];
  ss.forEach(s => L.push(['receita', fData(s.inicio), c('Sessão — ' + (s.patients?.nome || '')), c(s.patients?.cpf || ''), NF.format(+s.valor), s.pago ? 'pago' : s.status, s.pag_metodo || '', s.pago_em ? fData(s.pago_em) : ''].join(';')));
  ex.forEach(e => L.push(['despesa', fYmd(e.data), c(e.descr), '', NF.format(+e.valor), c(e.categoria), '', ''].join(';')));
  download(`financeiro-${ymd(new Date())}.csv`, '\ufeff' + L.join('\n'), 'text/csv');
};

/* ---------------- AJUSTES ---------------- */
const WD = ['Domingo', 'Segunda', 'Terça', 'Quarta', 'Quinta', 'Sexta', 'Sábado'];
VIEWS.ajustes = async () => {
  if (!isPsi()) return `<div class="top"><h1>Conta</h1></div><section class="glass sec"><p>Você está conectada como <b>${esc(ME.email)}</b> (secretária).</p><button data-a="logout">Sair</button></section>`;
  ST = await q(sb.from('settings').select('*').eq('clinica_id', ME.clinica_id).single());
  const [team, inv, aud] = await Promise.all([q(sb.from('profiles').select('*').neq('role', 'paciente')), q(sb.from('invites').select('*')), q(sb.from('audit').select('*, patients(nome)').order('em', { ascending: false }).limit(15))]);
  const ics = `${C.SUPABASE_URL}/functions/v1/ics?token=${ST.ics_token}`;
  AFTER.push(loadIntegr);
  const F = [['app_nome', 'Nome do app / consultório'], ['nome', 'Seu nome (como aparece nos documentos)'], ['crp', 'CRP'], ['cpf', 'CPF (recibos / Receita Saúde)'], ['cidade', 'Cidade'], ['telefone', 'Telefone'], ['pix', 'Chave Pix (CPF, e-mail, telefone ou aleatória)'], ['pix_nome', 'Nome do recebedor do Pix'], ['pix_cidade', 'Cidade do recebedor do Pix'], ['app_url', 'Endereço do app (link usado nos e-mails)']];
  if (!ASS?.isento && /(pendente)/.test(ASS?.assinatura || '')) { try { await fn('assinatura', { acao: 'status' }); ASS = await q(sb.rpc('minha_assinatura')); } catch (_) { /* */ } }
  const dm = diasMensalidade();
  const mens = ASS?.isento ? '' : `<section class="card sec"><h2>Sua mensalidade</h2>
   <div class="row" style="justify-content:space-between;align-items:center;gap:14px;flex-wrap:wrap"><div style="display:grid;gap:4px">
    <span>${ASS?.assinatura === 'ativa' ? '<span class="tag p-pago">Pagamento automático ativo</span>' : ASS?.assinatura === 'pendente' ? '<span class="tag s-teste">Aguardando confirmação do Mercado Pago</span>' : '<span class="tag p-vencido">Pagamento automático desligado</span>'}</span>
    <span class="sm mut">${brl(ASS?.valor || 19.9)} por mês no cartão, cobrado pelo Mercado Pago. ${ASS?.pago_ate ? `Acesso garantido até ${fData(ASS.pago_ate + 'T12:00')}${dm != null && dm >= 0 && ASS?.assinatura !== 'ativa' ? ` (${dm} ${dm === 1 ? 'dia' : 'dias'})` : ''}.` : ''} Sem fidelidade: cancele quando quiser.</span></div>
    ${ASS?.assinatura === 'ativa' ? '<button class="sm ghost danger" data-a="assCancelar">Cancelar pagamento automático</button>' : '<button class="vinho" data-a="assinar">Ativar pagamento no cartão</button>'}</div></section>`;
  return `<div class="top"><h1>Ajustes</h1><button data-a="logout">Sair</button></div>
  ${mens}<section class="glass sec"><h2>Consultório</h2><form data-f="settings" class="fg">${F.map(([k, l]) => `<label class="${k === 'app_url' ? 'w' : ''}">${l}<input name="${k}" value="${esc(ST[k] || '')}" ${k === 'app_url' ? `placeholder="${esc(appBase().replace(/\/$/, ''))}"` : ''}></label>`).join('')}
   <label>Duração padrão (min)<input type="number" name="dur_padrao" value="${ST.dur_padrao}" min="10"></label><label>Valor padrão (R$)<input type="number" step="0.01" name="valor_padrao" value="${ST.valor_padrao}"></label>
   <label>Antecedência para cancelar (horas)<input type="number" name="politica_cancel_h" value="${ST.politica_cancel_h}" min="0"></label>
   <label>Remarcações permitidas pelo portal (por sessão)<input type="number" name="max_remarcacoes" value="${ST.max_remarcacoes ?? 1}" min="0" max="5"></label>
   <label>Prazo para pagar antes da sessão (horas)<input type="number" name="prazo_pagamento_h" value="${ST.prazo_pagamento_h ?? 24}" min="1" max="168"></label>
   <label class="chk" style="align-self:end"><input type="checkbox" name="cancelar_sem_pagamento" ${ST.cancelar_sem_pagamento !== false ? 'checked' : ''}> Liberar o horário se o paciente não pagar no prazo</label><label class="chk" style="align-self:end"><input type="checkbox" name="resumo_diario" ${ST.resumo_diario ? 'checked' : ''}> Receber a agenda do dia por e-mail às 7h</label>
   <label class="w">Política de cancelamento (aparece para o paciente)<textarea name="politica_texto" style="min-height:80px">${esc(ST.politica_texto || '')}</textarea></label>
   <div class="row end w"><button class="pri">Salvar</button></div></form></section>
  <section class="glass sec"><h2>Horários disponíveis para o paciente agendar</h2><p class="mut sm" style="margin-top:-6px">Horários de início separados por vírgula. Deixe vazio nos dias sem atendimento.</p><form data-f="disp" class="fg">${[1, 2, 3, 4, 5, 6, 0].map(i => `<label>${WD[i]}<input name="d${i}" value="${esc((ST.disponibilidade?.[i] || []).join(', '))}" placeholder="ex.: 08:00, 09:00, 14:00"></label>`).join('')}<div class="row end w"><button class="pri">Salvar horários</button></div></form></section>
  <section class="glass sec"><h2>Sincronizar com Google Agenda / Apple</h2><p class="mut sm" style="margin-top:-6px">No Google Agenda: Outras agendas → “+” → Do URL → cole o link. O link é privado; não compartilhe.</p><div class="row" style="flex-wrap:nowrap"><input readonly value="${esc(ics)}" aria-label="Link do calendário"><button data-a="copy" data-t="${esc(ics)}">Copiar</button></div></section>
  <section class="card sec"><h2>Videochamada</h2>
   <div class="row" style="flex-wrap:nowrap;gap:14px;align-items:center"><svg viewBox="0 0 24 24" width="36" height="36" aria-hidden="true" style="flex:none"><rect x="2" y="6" width="13" height="12" rx="3" fill="#00897b"/><path d="M15 10.5 21 7v10l-6-3.5z" fill="#fbbc04"/><rect x="2" y="6" width="6" height="6" rx="2" fill="#4285f4"/><rect x="8" y="12" width="7" height="6" rx="2" fill="#34a853"/></svg>
    <div class="grow"><b style="font-weight:600">Google Meet</b><br><span class="sm mut">${ST.google_email ? `Conectado à conta <b>${esc(ST.google_email)}</b>. Cada sessão paga ganha um link próprio do Meet, que aparece no seu Google Agenda e chega ao paciente por convite do Google.` : 'Conecte sua conta Google. As salas saem do seu Meet e as sessões pagas entram sozinhas no seu Google Agenda.'}</span></div>
    ${ST.google_email ? '<button class="sm" data-a="gDesc">Desconectar</button>' : '<button class="vinho" data-a="gCon">Conectar Google</button>'}</div>
   <label style="margin-top:14px;max-width:340px">Onde as sessões online acontecem<select data-a="salaProv"><option value="meet" ${(ST.sala_provedor || 'meet') === 'meet' ? 'selected' : ''}>Google Meet (recomendado)</option><option value="daily" ${ST.sala_provedor === 'daily' ? 'selected' : ''}>Sala dentro do app (Daily.co)</option></select></label></section>
  <section class="card sec"><h2>Pagamentos online (Mercado Pago)</h2>
   ${ST.mp_conectado ? `<p><span class="tag p-pago">conectado</span> Os pagamentos dos seus pacientes caem direto na sua conta do Mercado Pago.</p><div class="row"><button class="sm" data-a="mpTrocar">Trocar as chaves</button><button class="sm danger" data-a="mpDesc">Desconectar</button></div>`
     : `<p class="mut sm" style="margin-top:-6px">Com o Mercado Pago conectado, o paciente paga por Pix ou cartão no app, a sessão fica paga sozinha e a sala é liberada. O dinheiro cai na sua conta.</p><button class="vinho" data-a="mpTrocar">Conectar Mercado Pago</button>`}
   <div id="mpForm"></div></section>
  <section class="glass sec"><h2>Integrações</h2><div id="integr" class="list"><span class="mut">Verificando…</span></div></section>
  <section class="glass sec"><h2>Equipe</h2><div class="list" style="margin-bottom:14px">${team.map(t => `<div class="pill"><span class="grow"><b>${esc(t.email)}</b><br><span class="sm mut">${t.role === 'psicologo' ? 'psicóloga (titular)' : 'secretária'}</span></span>${t.role === 'secretaria' ? `<button class="sm danger" data-a="delTeam" data-id="${t.id}">Remover acesso</button>` : ''}</div>`).join('')}${inv.map(i => `<div class="pill"><span class="grow"><b>${esc(i.email)}</b><br><span class="sm mut">convite pendente · secretária</span></span></div>`).join('')}</div>
   <form data-f="invSec" class="row" style="flex-wrap:nowrap"><input type="email" name="email" placeholder="E-mail da secretária" required aria-label="E-mail da secretária"><button class="pri">Convidar</button></form><p class="sm mut">A secretária vê agenda, cadastro e financeiro. Prontuário, anamnese, humor, escalas e documentos clínicos ficam bloqueados no servidor.</p></section>
  <section class="glass sec"><h2>Privacidade e LGPD</h2><div class="row"><button data-a="exportAll">Exportar todos os dados (JSON)</button></div>
   <h3 style="font-size:15px;margin:18px 0 8px">Últimos acessos ao prontuário</h3><div class="list sm">${aud.map(a => `<div>${fDT(a.em)} — ${esc(a.acao)} · ${esc(a.patients?.nome || '')}</div>`).join('') || '<span class="mut">Nenhum registro.</span>'}</div></section>`;
};
async function loadIntegr() {
  const el = $('#integr'); if (!el) return;
  let s; try { s = await fn('notificar', { tipo: 'status' }); } catch (e) { el.innerHTML = `<div class="banner warn">As funções do servidor ainda não foram publicadas (${esc(e.message)}). Veja o passo 4 do guia de instalação.</div>`; return; }
  const I = [['E-mails automáticos (Resend)', s.resend, 'Sem isso, lembretes e links de pagamento não são enviados por e-mail.'], ['Pagamentos (Mercado Pago)', s.mercadopago, 'Sem isso, registre os pagamentos manualmente.'], ['Confirmação automática de pagamento (webhook)', s.webhook, 'Recomendado para validar os avisos do Mercado Pago.'], ...(ST.sala_provedor === 'daily' ? [['Sala de vídeo dentro do app (Daily.co)', s.daily, 'Sem isso, a sala usa o Jitsi Meet gratuito.']] : [['Google Meet (chaves do Google no servidor)', s.google, 'Defina GOOGLE_CLIENT_ID e GOOGLE_CLIENT_SECRET (passo do Google no guia).'], ['Google Meet (sua conta conectada)', s.google_conta, 'Clique em “Conectar Google” acima.']]), ['Mensagens no WhatsApp (API da Meta)', s.whatsapp, 'Defina WA_TOKEN, WA_PHONE_ID e WA_VERIFY_TOKEN e aprove os 4 modelos de mensagem (veja o guia).'], ['Lembretes automáticos (a cada 15 min)', true, ''], ['Endereço do app nos e-mails', !!s.app_url, 'Preencha “Endereço do app” acima ou a variável APP_URL.']];
  el.innerHTML = I.map(([n, ok, t]) => `<div class="pill"><span class="tag ${ok ? 'p-pago' : 'p-pendente'}">${ok ? 'ativo' : 'não configurado'}</span><span class="grow"><b>${n}</b>${ok ? '' : `<br><span class="sm mut">${t}</span>`}</span></div>`).join('');
}
FORM.settings = async d => {
  const u = { ...d, resumo_diario: !!d.resumo_diario, cancelar_sem_pagamento: !!d.cancelar_sem_pagamento, prazo_pagamento_h: +d.prazo_pagamento_h || 24, max_remarcacoes: d.max_remarcacoes === '' ? 1 : Math.max(0, +d.max_remarcacoes), dur_padrao: +d.dur_padrao || 50, valor_padrao: +d.valor_padrao || 0, politica_cancel_h: +d.politica_cancel_h || 0 };
  await q(sb.from('settings').update(u).eq('clinica_id', ME.clinica_id)); INFO = await q(sb.rpc('public_info')); toast('Ajustes salvos'); shell(); render();
};
FORM.disp = async d => {
  const disp = {};
  for (let i = 0; i < 7; i++) { const L = String(d['d' + i] || '').split(/[,;\s]+/).map(s => s.trim()).filter(Boolean); for (const t of L) if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) throw new Error(`Horário inválido em ${WD[i]}: ${t} (use HH:MM)`); if (L.length) disp[i] = L.sort(); }
  await q(sb.from('settings').update({ disponibilidade: disp }).eq('clinica_id', ME.clinica_id)); toast('Horários salvos'); render();
};
FORM.invSec = async d => {
  const email = d.email.trim().toLowerCase();
  await q(sb.rpc('convidar_secretaria', { p_email: email }));
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: appBase(), shouldCreateUser: true } });
  if (error) throw new Error(traduz(error.message));
  toast('Convite enviado'); render();
};
ACT.gCon = async () => { const r = await fn('google', { acao: 'conectar' }); if (r.url) location.href = r.url; else { toast('Google conectado'); render(); } };
ACT.gDesc = () => confirmBox('As próximas sessões online deixam de ganhar link do Google Meet até você conectar de novo.', async () => { await fn('google', { acao: 'desconectar' }); toast('Google desconectado'); render(); }, 'Desconectar');
document.addEventListener('change', async e => { if (e.target.dataset?.a === 'salaProv') { await q(sb.from('settings').update({ sala_provedor: e.target.value }).eq('clinica_id', ME.clinica_id)); toast('Salvo'); render(); } });
ACT.delTeam = el => confirmBox('A secretária perde o acesso ao sistema.', async () => { await q(sb.from('profiles').delete().eq('id', el.dataset.id)); render(); }, 'Remover');
ACT.exportAll = async () => {
  const T = ['settings', 'patients', 'sessions', 'anamnese', 'notes', 'note_history', 'mood', 'scales', 'documents', 'expenses', 'tasks', 'audit'];
  const out = {}; for (const t of T) out[t] = await q(sb.from(t).select('*'));
  download(`backup-consultorio-${ymd(new Date())}.json`, JSON.stringify(out, null, 2), 'application/json');
  toast('Backup baixado. Guarde em local seguro.');
};

/* Agendamentos: lista simples das próximas sessões, com acesso rápido à sala.
   A psicóloga entra quando quiser; o paciente só 15 min antes e com o pagamento confirmado. */
VIEWS.agendamentos = async () => {
  const agora = new Date(), desde = addDays(agora, -30), ate = addDays(agora, 30);
  // lista contínua em ordem de horário; as que já começaram e não foram marcadas como feitas aparecem primeiro (são as mais antigas)
  const ss = await q(sb.from('sessions').select('id,inicio,dur,modo,valor,status,pago,pag_metodo,tipo,patient_id, patients(nome,nome_social)').eq('tipo', 'sessao').in('status', ['agendada', 'confirmada']).gte('inicio', desde.toISOString()).lte('inicio', ate.toISOString()).order('inicio'));
  const linha = s => {
    const d = D(s.inicio), liberada = s.pago || s.pag_metodo === 'isento', online = s.modo !== 'presencial', foi = d <= agora;
    const nome = s.patients?.nome_social || s.patients?.nome || '';
    const status = online ? (liberada ? '<span class="tag p-pago">sala liberada</span>' : '<span class="tag p-aberto">sala não liberada · aguardando pagamento</span>')
      : (liberada ? '<span class="tag p-pago">presencial · pago</span>' : '<span class="tag p-aberto">presencial · aguardando pagamento</span>');
    const acao = foi ? `<button class="sm" data-a="feita" data-id="${s.id}">Já fiz essa</button>` : online ? `<button class="sm${liberada ? ' vinho' : ''}" data-a="goRoom" data-id="${s.id}">Entrar na sala</button>` : '';
    return `<tr class="click${foi ? ' passou' : ''}" data-a="openSession" data-id="${s.id}">
      <td class="nw">${d.toLocaleDateString('pt-BR')}${foi ? '<br><span class="sm passou-t">já passou</span>' : ''}</td>
      <td class="nw num"><b>${hm(d)}</b></td>
      <td><div class="pess"><span class="av" style="${avCor(s.patients?.nome)}">${esc(ini(nome))}</span><span><b>${esc(nome)}</b><br><span class="sm mut">${s.dur || 50} min · ${online ? 'online' : 'presencial'}</span></span></div></td>
      <td>${status}</td>
      <td class="n">${acao}</td></tr>`;
  };
  return `<div class="top"><h1>Agendamentos</h1><a class="btn" href="#agenda">Ver na agenda</a></div>
  <p class="mut" style="margin:0">Em ordem de horário. Você entra na sala quando quiser; o paciente só 15 minutos antes, e se o pagamento estiver confirmado.</p>
  ${ss.length ? `<section class="card agtab"><table class="stack"><thead><tr><th>Data</th><th>Horário</th><th>Paciente</th><th>Status</th><th class="n"></th></tr></thead><tbody>${ss.map(linha).join('')}</tbody></table></section>` : '<div class="empty">Nenhuma sessão marcada nos próximos 30 dias.</div>'}`;
};
ACT.feita = async el => {
  await q(sb.from('sessions').update({ status: 'realizada' }).eq('id', el.dataset.id));
  toast('Sessão marcada como feita'); render(); gSync();
};

/* Pedidos: o que a psicóloga mandou o paciente preencher e o que ele já respondeu */
async function tabPedidos(p) {
  const [an, sc, tk] = await Promise.all([q(sb.from('anamnese').select('*').eq('patient_id', p.id).maybeSingle()), q(sb.from('scales').select('*').eq('patient_id', p.id).order('solicitada_em', { ascending: false })), q(sb.from('tasks').select('*').eq('patient_id', p.id).order('feito').order('created_at', { ascending: false }))]);
  const cards = [];
  if (an && an.status !== 'rascunho') cards.push({ t: 'Ficha inicial (anamnese)', em: an.updated_at, ok: ['respondida', 'revisada'].includes(an.status), novo: an.status === 'respondida', a: `data-a="verAnam" data-id="${p.id}"`, cancel: `data-a="cancelAnam" data-id="${p.id}"` });
  sc.filter(s => !(s.status === 'respondida' && s.solicitada_em === s.respondida_em)).forEach(s => cards.push({ t: SCALES[s.tipo] ? SCALES[s.tipo].nome : (s.titulo || 'Questionário'), em: s.status === 'respondida' ? s.respondida_em : s.solicitada_em, ok: s.status === 'respondida', a: s.status === 'respondida' ? `data-a="viewScale" data-id="${s.id}"` : '', cancel: `data-a="cancelEsc" data-id="${s.id}"` }));
  return `<div class="row" style="margin-bottom:18px"><span class="mut sm" style="margin-right:4px">Enviar para o paciente:</span>${!an || an.status === 'rascunho' ? `<button class="sm vinho" data-a="askAnam" data-id="${p.id}">Ficha de anamnese</button>` : ''}<button class="sm" data-a="sendScale" data-t="phq9" data-id="${p.id}">PHQ-9</button><button class="sm" data-a="sendScale" data-t="gad7" data-id="${p.id}">GAD-7</button><button class="sm" data-a="customScale" data-id="${p.id}">Questionário próprio</button><button class="sm" data-a="taskPac" data-id="${p.id}">Tarefa</button></div>
  ${cards.length ? `<div class="cards">${cards.map(c => c.ok ? `<button class="pcard ok" ${c.a}><span class="pci">✓</span><b>${esc(c.t)}</b><span class="sm mut">Respondido em ${c.em ? fData(c.em) : "recentemente"}</span><span class="tag p-pago">${c.novo ? 'nova resposta · ver' : 'ver respostas'}</span></button>`
      : `<div class="pcard"><span class="pci">…</span><b>${esc(c.t)}</b><span class="sm mut">Enviado em ${c.em ? fData(c.em) : "recentemente"}</span><span class="row" style="gap:6px;margin-top:4px"><span class="tag p-aberto">aguardando o paciente</span><button class="sm ghost danger" ${c.cancel}>Cancelar envio</button></span></div>`).join('')}</div>`
    : '<div class="empty">Nada enviado ainda. Use os botões acima para mandar a ficha de anamnese ou um questionário. O paciente recebe um aviso e responde pelo app.</div>'}
  <h2 class="ptit">Tarefas</h2><div class="row" style="gap:10px;align-items:center">${KB_COLS.map(([k, l]) => `<span class="tag">${l}: ${tk.filter(t => kbEtapa(t) === k).length}</span>`).join('')}<button class="sm vinho" data-a="taskPac" data-id="${p.id}">Abrir quadro de tarefas</button></div>`;
}
ACT.verAnam = async el => {
  const a = await q(sb.from('anamnese').select('*').eq('patient_id', el.dataset.id).maybeSingle());
  if (!a || a.status === 'solicitada') { toast('O paciente ainda não respondeu'); return; }
  if (a.status === 'respondida') await q(sb.from('anamnese').update({ status: 'revisada' }).eq('patient_id', el.dataset.id));
  openModal(`<h2>Ficha inicial (anamnese)</h2><p class="sm mut">Respondida pelo paciente.</p><dl class="dl">${ANAM.filter(x => x[0] !== 'obs').map(([k, l]) => `<dt>${l}</dt><dd>${esc(a.dados?.[k] || '—')}</dd>`).join('')}</dl>
  <div class="row end"><button data-a="irAnam">Abrir para editar</button><button class="pri" data-a="close">Fechar</button></div>`);
  if (a.status === 'respondida') render();
};
ACT.irAnam = () => { closeModal(); ptab = 'anamnese'; render(); };

ACT.cancelAnam = el => confirmBox('Cancelar o envio da ficha de anamnese? Ela some do app do paciente. O que já estiver escrito fica guardado.', async () => {
  await q(sb.from('anamnese').update({ status: 'rascunho' }).eq('patient_id', el.dataset.id).eq('status', 'solicitada')); toast('Envio cancelado: o paciente não vê mais este pedido.'); render();
}, 'Sim, cancelar envio');
ACT.cancelEsc = el => confirmBox('Cancelar o envio deste questionário? Ele some do app do paciente.', async () => {
  await q(sb.from('scales').delete().eq('id', el.dataset.id).neq('status', 'respondida')); toast('Envio cancelado: o paciente não vê mais este pedido.'); render();
}, 'Sim, cancelar envio');

/* Mercado Pago do consultório: as chaves são gravadas no servidor e nunca voltam para o navegador */
ACT.mpTrocar = () => {
  const hook = `${C.SUPABASE_URL}/functions/v1/mp-webhook?c=${ME.clinica_id}`;
  $('#mpForm').innerHTML = `<ol class="sm" style="line-height:1.8;padding-left:18px;margin:14px 0">
   <li>Entre em <a href="https://www.mercadopago.com.br/developers/panel/app" target="_blank" rel="noopener">mercadopago.com.br/developers</a> com a sua conta e crie uma aplicação (tipo “Pagamentos online”, “Checkout Pro”).</li>
   <li>Em <b>Credenciais de produção</b>, copie o <b>Access Token</b> e cole abaixo.</li>
   <li>Em <b>Webhooks</b>, cadastre este endereço marcando o evento <b>Pagamentos</b>:<div class="row" style="flex-wrap:nowrap;margin:6px 0"><input readonly value="${esc(hook)}" aria-label="Endereço do webhook"><button type="button" class="sm" data-a="copy" data-t="${esc(hook)}">Copiar</button></div></li>
   <li>Copie a <b>assinatura secreta</b> que o Mercado Pago mostrar e cole abaixo.</li></ol>
   <form data-f="mpSalvar" class="fg"><label>Access Token de produção<input name="token" type="password" autocomplete="off" placeholder="APP_USR-..." ${ST.mp_conectado ? '' : 'required'}></label><label>Assinatura secreta do webhook<input name="segredo" type="password" autocomplete="off"></label>
   <div class="row end w"><button type="button" data-a="close" onclick="this.closest('#mpForm').innerHTML=''">Cancelar</button><button class="pri">Salvar chaves</button></div></form>`;
};
FORM.mpSalvar = async d => {
  if (d.token && !/^(APP_USR|TEST)-/.test(d.token.trim())) throw new Error('O Access Token começa com APP_USR-');
  await q(sb.rpc('salvar_mercadopago', { token: d.token || '', segredo: d.segredo || '' }));
  toast('Mercado Pago conectado'); render();
};
ACT.mpDesc = () => confirmBox('Os pacientes deixam de conseguir pagar pelo app até você conectar de novo.', async () => { await q(sb.rpc('desconectar_mercadopago')); toast('Mercado Pago desconectado'); render(); }, 'Desconectar');

/* ================= PLATAFORMA (administrador) ================= */
// ===== Painel da plataforma: uma aba por software; dentro, números, pedidos, consultórios e contatos =====
let platAba = 'visao', platProd = 'psicoterapia';
ACT.platAba = el => { platAba = el.dataset.v; render(); };
ACT.platProd = el => { platProd = el.dataset.v; platAba = 'visao'; render(); };
ACT.platNovoSoft = () => toast('Quando o próximo software existir, ele aparece aqui como uma nova aba.');
const SIT = {
  pagante: ['Pagante', 'p-pago', 'Pagou a mensalidade e está em dia'],
  teste: ['Em teste', 's-teste', 'Nos 30 dias grátis, ainda sem pagamento'],
  atrasada: ['Atrasada', 'p-vencido', 'Mensalidade vencida e não renovada'],
  isenta: ['Isenta', 's-isenta', 'Não paga mensalidade (ex.: a Agda)'],
  bloqueada: ['Bloqueada', 's-bloq', 'Sem acesso; conta como cancelamento']
};
const sitTag = s => `<span class="tag ${SIT[s]?.[1] || ''}">${SIT[s]?.[0] || s}</span>`;
const pct = (a, b) => b ? Math.round(a / b * 100) + '%' : '—';
const mesCurto = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 15).toLocaleDateString('pt-BR', { month: 'short' }).replace('.', ''); };
const mesLongo = ym => { const [y, m] = ym.split('-').map(Number); return new Date(y, m - 1, 15).toLocaleDateString('pt-BR', { month: 'long', year: 'numeric' }); };
function platBarras(serie, campo, fmt, titulo, nota) {
  const max = Math.max(1, ...serie.map(s => +s[campo] || 0));
  return `<section class="card plotc"><div class="row" style="justify-content:space-between;align-items:baseline"><h3>${titulo}</h3><span class="sm mut">${nota}</span></div>
    <div class="barras" role="img" aria-label="${titulo}, últimos 12 meses">${serie.map((s, i) => `<div class="barra${i === serie.length - 1 ? ' atual' : ''}" title="${mesLongo(s.mes)}: ${fmt(+s[campo] || 0)}"><span class="bv">${+s[campo] && (i === serie.length - 1 || +s[campo] === max) ? fmt(+s[campo]) : ''}</span><i style="height:${Math.round((+s[campo] || 0) / max * 100)}%"></i><span class="bm">${mesCurto(s.mes)}</span></div>`).join('')}</div></section>`;
}
async function platVisao(m) {
  const base = m.base_inicio_mes || 0;
  const churn = base ? m.churn_mes / base : 0;
  const arpa = m.pagantes ? m.mrr / m.pagantes : (m.produto?.preco || 19.9);
  const meses3 = (m.serie || []).slice(-3), b3 = meses3.reduce((a, s) => a + (+s.base || 0), 0), c3 = meses3.reduce((a, s) => a + (+s.bloqueios || 0), 0);
  const churnMedio = b3 ? c3 / b3 : 0;
  const ltv = churnMedio > 0 ? arpa / churnMedio : null;
  const novosDelta = m.novos_mes - m.novos_mes_ant;
  const kpi = (rot, v, sub, dica) => `<div class="kpi" title="${dica}"><span>${rot}</span><div class="v">${v}</div><div class="d">${sub}</div></div>`;
  const ativos = m.pagantes + m.teste + m.atrasadas + m.isentas;
  const seg = ['pagante', 'teste', 'atrasada', 'isenta', 'bloqueada'].map(k => [k, { pagante: m.pagantes, teste: m.teste, atrasada: m.atrasadas, isenta: m.isentas, bloqueada: m.bloqueadas }[k]]);
  const tot = Math.max(1, m.total);
  const funil = [['Pediram cadastro', m.pedidos_total], ['Foram aprovadas', m.pedidos_aprovados], ['Já pagaram alguma vez', m.conv_convertidas + (m.pagantes && !m.conv_elegiveis ? m.pagantes : 0)], ['Pagantes hoje', m.pagantes]];
  const fmax = Math.max(1, ...funil.map(f => f[1]));
  const venc = m.vencendo || [];
  return `<div class="kpis">
    ${kpi('Receita recorrente (MRR)', brl(m.mrr), `${brl(m.mrr * 12)} por ano (ARR)`, 'Soma das mensalidades de quem está pagando e em dia')}
    ${kpi('Assinantes pagantes', m.pagantes, `${m.teste} em teste · ${m.isentas} isenta${m.isentas === 1 ? '' : 's'}`, 'Consultórios que pagaram e estão em dia')}
    ${kpi('Conversão do teste', pct(m.conv_convertidas, m.conv_elegiveis), m.conv_elegiveis ? `${m.conv_convertidas} de ${m.conv_elegiveis} que terminaram os 30 dias` : 'ninguém terminou o teste ainda', 'De quem já passou dos 30 dias grátis, quantas pagaram')}
    ${kpi('Cancelamento no mês (churn)', base ? (churn * 100).toFixed(1).replace('.', ',') + '%' : '—', base ? `${m.churn_mes} saíram de ${base} no início do mês` : 'sem base ainda', 'Bloqueados neste mês ÷ assinantes no começo do mês')}
  </div>
  <div class="kpis" style="margin-top:12px">
    ${kpi('Recebido neste mês', brl(m.recebido_mes), `${brl(m.recebido_total)} desde o início`, 'Mensalidades registradas neste mês')}
    ${kpi('Ticket médio (ARPA)', brl(arpa), 'por assinante por mês', 'MRR ÷ pagantes')}
    ${kpi('Valor por cliente (LTV)', ltv ? brl(ltv) : '—', ltv ? 'estimado pelo churn dos últimos 3 meses' : 'aparece quando houver cancelamentos', 'Ticket médio ÷ churn médio mensal')}
    ${kpi('Novos consultórios', m.novos_mes, `${novosDelta >= 0 ? '+' : ''}${novosDelta} em relação ao mês passado`, 'Consultórios criados neste mês')}
  </div>
  <div class="platg">
    ${platBarras(m.serie || [], 'receita', v => brl(v).replace('R$ ', 'R$'), 'Mensalidades recebidas', 'últimos 12 meses')}
    ${platBarras(m.serie || [], 'novos', v => String(v), 'Novos consultórios', 'últimos 12 meses')}
  </div>
  <div class="platg">
    <section class="card plotc"><h3>Situação dos ${m.total} consultório${m.total === 1 ? '' : 's'}</h3>
      <div class="segbar" role="img" aria-label="Distribuição por situação">${seg.filter(s => s[1]).map(([k, n]) => `<i class="sg-${k}" style="flex:${n}" title="${SIT[k][0]}: ${n} (${pct(n, tot)})"></i>`).join('')}</div>
      <ul class="seglg">${seg.map(([k, n]) => `<li title="${SIT[k][2]}"><i class="sg-${k}"></i><span>${SIT[k][0]}</span><b>${n}</b><span class="mut">${pct(n, tot)}</span></li>`).join('')}</ul>
      <p class="sm mut" style="margin:10px 0 0">${m.em_uso} de ${ativos} com acesso liberado atenderam alguém pelo app nos últimos 30 dias.</p></section>
    <section class="card plotc"><h3>Do pedido ao pagamento</h3>
      <div class="funil">${funil.map(([t, n]) => `<div><span>${t}</span><div class="fb"><i style="width:${Math.max(2, Math.round(n / fmax * 100))}%"></i></div><b>${n}</b></div>`).join('')}</div>
      <p class="sm mut" style="margin:10px 0 0">${m.pedidos_pendentes ? `<a href="#" data-a="platAba" data-v="pendentes">${m.pedidos_pendentes} pedido${m.pedidos_pendentes === 1 ? '' : 's'} esperando sua análise →</a>` : 'Nenhum pedido esperando análise.'} · ${m.pedidos_30d} pedido${m.pedidos_30d === 1 ? '' : 's'} nos últimos 30 dias · ${m.contatos} contato${m.contatos === 1 ? '' : 's'} para novidades</p></section>
  </div>
  <div class="platg">
    <section class="card plotc"><h3>Precisa de atenção</h3>
      ${venc.length ? `<table class="stack"><tbody>${venc.map(v => `<tr><td class="nw"><b>${esc(v.nome)}</b></td><td>${sitTag(v.sit === 'atrasada' ? 'atrasada' : v.sit)}</td><td class="nw">${v.sit === 'atrasada' ? 'venceu' : 'vence'} ${fData(v.pago_ate + 'T12:00')}</td><td class="n"><button class="sm" data-a="platMes" data-id="${v.id}" data-nome="${esc(v.nome)}">Registrar mês pago</button></td></tr>`).join('')}</tbody></table>`
        : '<p class="mut" style="margin:0">Ninguém vencendo nos próximos 7 dias nem atrasado.</p>'}</section>
    <section class="card plotc"><h3>Psicólogas por estado</h3>
      ${(m.por_uf || []).length ? `<div class="funil">${m.por_uf.slice(0, 8).map(u => `<div><span>${esc(u.uf)}</span><div class="fb"><i style="width:${Math.round(u.n / m.por_uf[0].n * 100)}%"></i></div><b>${u.n}</b></div>`).join('')}</div>` : '<p class="mut" style="margin:0">Aparece depois das primeiras aprovações.</p>'}</section>
  </div>
  <details class="card platglos"><summary>O que cada número quer dizer</summary><dl>
    <dt>MRR e ARR</dt><dd>Quanto entra por mês (e por ano) se todo mundo que está pagando continuar. É o número principal de quem vende assinatura.</dd>
    <dt>Conversão do teste</dt><dd>Das psicólogas que já passaram dos 30 dias grátis, quantas pagaram. Abaixo de uns 20% costuma indicar que o começo de uso (cadastro, primeiros pacientes) está difícil.</dd>
    <dt>Churn</dt><dd>Quantos assinantes saíram no mês, em proporção a quantos havia no começo. Em softwares para pequenos negócios, até uns 3% a 5% ao mês é considerado saudável.</dd>
    <dt>Ticket médio e LTV</dt><dd>Ticket médio é quanto cada assinante paga por mês. LTV é quanto uma psicóloga deve pagar no total enquanto fica (ticket ÷ churn). Serve para saber quanto vale gastar para conquistar cada nova assinante.</dd>
    <dt>Em uso</dt><dd>Quem atendeu pelo menos uma sessão pelo app em 30 dias. Quem paga e não usa tende a cancelar. Você vê só a contagem, nunca os pacientes.</dd>
  </dl></details>`;
}
VIEWS.plataforma = async () => {
  const prods = await q(sb.from('produtos').select('*').eq('ativo', true).order('ordem'));
  if (!prods.find(p => p.id === platProd) && prods[0]) platProd = prods[0].id;
  const prod = prods.find(p => p.id === platProd) || { id: platProd, nome: 'Gestão Psicoterapia' };
  const [cads, clis, m, cfgP] = await Promise.all([
    q(sb.from('cadastros_psi').select('*').order('created_at', { ascending: false })),
    q(sb.rpc('plataforma_consultorios', { p_produto: platProd })),
    q(sb.rpc('plataforma_metricas', { p_produto: platProd })),
    q(sb.from('plataforma_config').select('*').maybeSingle())
  ]);
  const pend = cads.filter(c => c.status === 'pendente'), contatos = cads.filter(c => c.aceita_novidades);
  const ab = (v, t, n) => `<button class="${platAba === v ? 'on' : ''}" data-a="platAba" data-v="${v}">${t}${n == null ? '' : `<i class="cnt ${v === 'pendentes' && n ? 'bad' : ''}">${n}</i>`}</button>`;
  let corpo = '';
  if (platAba === 'visao') corpo = await platVisao(m);
  if (platAba === 'pendentes') corpo = platAuto(cads, cfgP) + (pend.length ? `<section class="card agtab" style="margin-top:12px"><table class="stack"><thead><tr><th>Aguardando você</th><th>CRP</th><th>Pediu em</th><th class="n"></th></tr></thead><tbody>${pend.map(c => `<tr>
      <td><b>${esc(c.nome)}</b><br><span class="sm mut">${esc(c.email)}${c.telefone ? ' · ' + esc(c.telefone) : ''}${c.cidade ? ' · ' + esc(c.cidade) : ''}</span>${c.alerta ? `<br><span class="sm p-vencido">⚠ ${esc(c.alerta)}</span>` : ''}</td>
      <td class="nw">${esc(c.crp)} · ${esc(c.uf)}</td><td class="nw">${fData(c.created_at)}</td>
      <td class="n"><span class="row" style="justify-content:flex-end;gap:6px;flex-wrap:nowrap"><a class="btn sm" href="https://cadastro.cfp.org.br/" target="_blank" rel="noopener">Conferir ↗</a><button class="sm vinho" data-a="platAprovar" data-id="${c.id}" data-email="${esc(c.email)}" data-nome="${esc(c.nome)}">Aprovar</button><button class="sm ghost danger" data-a="platRecusar" data-id="${c.id}">Recusar</button></span></td></tr>`).join('')}</tbody></table></section>`
    : '<div class="empty">Nenhum pedido aguardando. A aprovação é automática.</div>');
  if (platAba === 'consultorios') corpo = `<section class="card agtab"><table class="stack"><thead><tr><th>Psicóloga</th><th>Desde</th><th>Situação</th><th>Paga até</th><th class="n">Já pagou</th><th class="n">Sessões 30 dias</th><th class="n"></th></tr></thead><tbody>${clis.map(c => `<tr>
      <td><b>${esc(c.nome)}</b>${c.crp ? `<br><span class="sm mut">CRP ${esc(c.crp)}${c.cidade ? ' · ' + esc(c.cidade) : ''}${c.uf ? '/' + esc(c.uf) : ''}</span>` : ''}</td>
      <td class="nw">${fData(c.created_at)}</td><td>${sitTag(c.situacao)}</td>
      <td class="nw">${c.isento ? '—' : c.pago_ate ? fData(c.pago_ate + 'T12:00') : '—'}</td>
      <td class="n nw">${c.meses_pagos ? `${brl(c.total_pago)}<br><span class="sm mut">${c.meses_pagos} ${c.meses_pagos == 1 ? 'mês' : 'meses'}</span>` : '—'}</td>
      <td class="n">${c.sessoes_30d}</td>
      <td class="n"><span class="row" style="justify-content:flex-end;gap:6px">${c.isento ? '' : `<button class="sm" data-a="platMes" data-id="${c.id}" data-nome="${esc(c.nome)}">Registrar mês pago</button>`}<button class="sm ${c.status === 'ativa' ? 'ghost danger' : 'vinho'}" data-a="platBloq" data-id="${c.id}" data-v="${c.status === 'ativa' ? 1 : 0}">${c.status === 'ativa' ? 'Bloquear' : 'Liberar'}</button><button class="sm ghost" data-a="platIsento" data-id="${c.id}" data-v="${c.isento ? 0 : 1}">${c.isento ? 'Cobrar mensalidade' : 'Isentar'}</button></span></td></tr>`).join('') || '<tr><td colspan="7" class="mut">Nenhum consultório ainda.</td></tr>'}</tbody></table></section>`;
  if (platAba === 'contatos') corpo = `<div class="row" style="margin-bottom:12px"><button class="sm" data-a="platCsv">Baixar lista (CSV)</button><span class="sm mut">Só quem marcou que aceita receber novidades.</span></div>
    <section class="card agtab"><table class="stack"><thead><tr><th>Nome</th><th>E-mail</th><th>Telefone</th><th>CRP</th><th>Cidade</th><th>Situação</th></tr></thead><tbody>${contatos.map(c => `<tr><td>${esc(c.nome)}</td><td>${esc(c.email)}</td><td>${esc(c.telefone || '')}</td><td class="nw">${esc(c.crp)} · ${esc(c.uf)}</td><td>${esc(c.cidade || '')}</td><td>${esc(c.status)}</td></tr>`).join('') || '<tr><td colspan="6" class="mut">Ninguém ainda.</td></tr>'}</tbody></table></section>`;
  return `<div class="top"><h1>Plataforma</h1></div>
  <nav class="softabs" aria-label="Softwares">${prods.map(p => `<button class="${p.id === platProd ? 'on' : ''}" data-a="platProd" data-v="${p.id}"><b>${esc(p.nome)}</b><span>${brl(p.preco)}/mês · ${p.dias_teste} dias grátis</span></button>`).join('')}<button class="novo" data-a="platNovoSoft"><b>+ Próximo software</b><span>em breve</span></button></nav>
  <nav class="ftabs" role="tablist" style="margin:2px 0 4px">${ab('visao', 'Visão geral')}${ab('pendentes', 'Pedidos de cadastro', pend.length)}${ab('consultorios', 'Consultórios', clis.length)}${ab('contatos', 'Contatos', contatos.length)}</nav>
  <p class="sm mut" style="margin:0">${esc(prod.nome)} · você libera e bloqueia o acesso e acompanha os números. Pacientes e prontuários não aparecem aqui.</p>${corpo}`;
};
function platAuto(cads, cfg) {
  const semConf = [];
  return `<section class="card autoap"><div><b>Aprovação automática ${cfg?.auto_aprovar ? 'ligada' : 'desligada'}</b><span class="sm mut">${cfg?.auto_aprovar ? 'Quem informa o CRP no formato certo do estado entra na hora, com 30 dias grátis. Só caem aqui casos raros, como CRP repetido.' : 'Todo cadastro espera a sua aprovação.'}</span></div>
    <button class="sm ${cfg?.auto_aprovar ? 'ghost' : 'vinho'}" data-a="platAutoTog" data-v="${cfg?.auto_aprovar ? 0 : 1}">${cfg?.auto_aprovar ? 'Desligar' : 'Ligar'}</button></section>
    ${semConf.length ? `<section class="card agtab" style="margin-top:12px"><table class="stack"><thead><tr><th>Liberadas sem confirmação do Conselho</th><th>CRP</th><th class="n"></th></tr></thead><tbody>${semConf.map(c => `<tr><td><b>${esc(c.nome)}</b><br><span class="sm mut">${esc(c.email)}</span></td><td class="nw">${esc(c.crp)} · ${esc(c.uf)}</td><td class="n"><span class="row" style="justify-content:flex-end;gap:6px"><a class="btn sm" href="https://cadastro.cfp.org.br/" target="_blank" rel="noopener">Conferir ↗</a><button class="sm" data-a="platConf" data-id="${c.id}">Está certo</button></span></td></tr>`).join('')}</tbody></table></section>` : ''}`;
}
ACT.platAutoTog = async el => { await q(sb.rpc('definir_auto_aprovacao', { ligar: el.dataset.v === '1' })); render(); };
ACT.platConf = async el => { await q(sb.rpc('marcar_crp_conferido', { cad: el.dataset.id })); toast('Marcado como conferido'); render(); };
ACT.platAprovar = el => confirmBox(`Aprovar <b>${esc(el.dataset.nome)}</b>? Confira antes o CRP no Cadastro Nacional do CFP. Ela recebe por e-mail o link para entrar.`, async () => {
  await q(sb.rpc('aprovar_cadastro_psi', { cad: el.dataset.id }));
  const { error } = await sb.auth.signInWithOtp({ email: el.dataset.email, options: { emailRedirectTo: appBase(), shouldCreateUser: true } });
  toast(error ? 'Aprovada. O e-mail de acesso não saiu agora; ela pode entrar pela tela de login.' : 'Aprovada: o link de acesso foi enviado para ' + el.dataset.email); render();
}, 'Aprovar', false);
ACT.platRecusar = el => openModal(`<h2>Recusar cadastro</h2><form data-f="platRecusar" data-id="${el.dataset.id}" class="list"><label>Motivo (fica registrado)<input name="motivo" required placeholder="Ex.: CRP não encontrado no CFP"></label><div class="row end"><button type="button" data-a="close">Voltar</button><button class="pri">Recusar</button></div></form>`);
FORM.platRecusar = async (d, f) => { await q(sb.rpc('recusar_cadastro_psi', { cad: f.dataset.id, motivo: d.motivo })); closeModal(); toast('Cadastro recusado'); render(); };
ACT.platBloq = el => confirmBox(el.dataset.v === '1' ? 'Bloquear este consultório? A psicóloga e a equipe dela perdem o acesso até você reativar. Os pacientes também.' : 'Reativar este consultório?', async () => { await q(sb.rpc('bloquear_clinica', { cid: el.dataset.id, bloquear: el.dataset.v === '1' })); render(); }, el.dataset.v === '1' ? 'Bloquear' : 'Reativar', el.dataset.v === '1');
ACT.platMes = el => confirmBox(`Registrar 1 mês de mensalidade pago por <b>${esc(el.dataset.nome)}</b>? O acesso fica liberado até a nova data.`, async () => { const d = await q(sb.rpc('registrar_mensalidade', { cid: el.dataset.id, meses: 1 })); toast('Pago até ' + fData(d + 'T12:00')); render(); }, 'Registrar', false);
ACT.platIsento = el => confirmBox(el.dataset.v === '1' ? 'Deixar este consultório isento da mensalidade?' : 'Voltar a cobrar a mensalidade deste consultório?', async () => { await q(sb.rpc('definir_isencao', { cid: el.dataset.id, isento: el.dataset.v === '1' })); render(); }, 'Confirmar', false);
ACT.platCsv = async () => {
  const cs = await q(sb.from('cadastros_psi').select('*').eq('aceita_novidades', true).order('created_at'));
  const c = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const L = [['nome', 'email', 'telefone', 'crp', 'uf', 'cidade', 'situacao', 'cadastro'].join(';'), ...cs.map(x => [x.nome, x.email, x.telefone, x.crp, x.uf, x.cidade, x.status, fData(x.created_at)].map(c).join(';'))];
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + L.join('\n')], { type: 'text/csv' })); a.download = 'contatos-psicologas.csv'; a.click();
};
