'use strict';
/* ===== Inicialização, login, navegação e sala de vídeo ===== */
const ICON = {
  plataforma: '<path d="M3 21h18M5 21V8l7-5 7 5v13M9 21v-6h6v6"/>',
  meus: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  agendar: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4M12 13v5m-2.5-2.5h5"/>',
  pedidos: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  perfil: '<circle cx="12" cy="8" r="4"/><path d="M4 21c1.5-4 4.5-6 8-6s6.5 2 8 6"/>',
  agendamentos: '<path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1"/><circle cx="4.5" cy="12" r="1"/><circle cx="4.5" cy="18" r="1"/>',
  tarefas: '<rect x="4" y="4" width="16" height="16" rx="4"/><path d="M8.5 12.5l2.5 2.5 4.5-5"/>',
  quadro: '<rect x="3" y="4" width="18" height="16" rx="3"/><path d="M9 4v16M15 4v16"/>',
  painel: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  agenda: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4"/>',
  pacientes: '<circle cx="9" cy="8" r="4"/><path d="M2 21c0-4 3-6 7-6s7 2 7 6m1-12a3 3 0 0 1 0 6m3 6c0-3-1-5-3-5.5"/>',
  financeiro: '<path d="M12 3v18m4-14h-6a3 3 0 0 0 0 6h4a3 3 0 0 1 0 6H7"/>',
  ajustes: '<circle cx="12" cy="12" r="3"/><path d="M19 12a7 7 0 0 0-.1-1.2l2-1.6-2-3.4-2.4 1a7 7 0 0 0-2-1.2L14 3h-4l-.5 2.6a7 7 0 0 0-2 1.2l-2.4-1-2 3.4 2 1.6a7 7 0 0 0 0 2.4l-2 1.6 2 3.4 2.4-1a7 7 0 0 0 2 1.2L10 21h4l.5-2.6a7 7 0 0 0 2-1.2l2.4 1 2-3.4-2-1.6c.1-.4.1-.8.1-1.2z"/>',
  inicio: '<path d="M3 11l9-7 9 7v9a1 1 0 0 1-1 1h-5v-6H9v6H4a1 1 0 0 1-1-1z"/>',
  sessoes: '<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M3 10h18M8 3v4m8-4v4M9 15l2 2 4-4"/>',
  pagamentos: '<rect x="2" y="5" width="20" height="14" rx="3"/><path d="M2 10h20M6 15h4"/>',
  humor: '<circle cx="12" cy="12" r="9"/><path d="M8 14s1.5 2 4 2 4-2 4-2M9 9h.01M15 9h.01"/>',
  formularios: '<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  documentos: '<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5"/>'
};
// Menu lateral. Uma linha ['#', 'Título'] abre um grupo; para criar "Empresas" depois,
// é só acrescentar ['empresas', 'Empresas'] no grupo Atendimento.
const NAV = {
  // Ajustes volta para o menu depois (a tela continua existindo).
  psicologo: [['painel', 'Início'], ['agenda', 'Agenda'], ['agendamentos', 'Agendamentos'], ['pacientes', 'Pacientes'], ['tarefas', 'Tarefas'], ['financeiro', 'Financeiro']],
  secretaria: [['painel', 'Início'], ['agenda', 'Agenda'], ['agendamentos', 'Agendamentos'], ['pacientes', 'Pacientes'], ['tarefas', 'Tarefas'], ['financeiro', 'Financeiro']],
  admin: [['plataforma', 'Plataforma']],
  paciente: [['meus', 'Agendamentos'], ['agendar', 'Agendar'], ['quadro', 'Tarefas'], ['pedidos', 'Pedidos'], ['perfil', 'Meu perfil']]
};
const ALLOW = {
  psicologo: ['painel', 'agenda', 'agendamentos', 'pacientes', 'paciente', 'tarefas', 'financeiro', 'ajustes', 'sala'],
  secretaria: ['painel', 'agenda', 'agendamentos', 'pacientes', 'paciente', 'tarefas', 'financeiro', 'ajustes'],
  admin: ['plataforma'],
  paciente: ['meus', 'agendar', 'quadro', 'pedidos', 'perfil', 'inicio', 'sessoes', 'pagamentos', 'formularios', 'documentos', 'sala']
};

/* ---------- login: primeiro pergunta quem é ---------- */
// Frases do lado direito da tela de entrada. Troque à vontade (uma por linha).
const FRASES = [
  'Cuidar de quem cuida começa por uma agenda em paz.',
  'Menos planilhas. Mais presença.',
  'Cada sessão no seu tempo, cada pagamento no seu lugar.',
  'Seu consultório, organizado com leveza.',
  'Um espaço seguro também é feito de detalhes.'
];
let fraseTimer = null;
function corTopo(c) { const m = document.querySelector('meta[name=theme-color]'); if (m) m.content = c; }
function loginShell(conteudo) {
  clearInterval(fraseTimer); corTopo('#efe6da');
  $('#root').innerHTML = `<div class="login paz"><aside class="lpaz" aria-hidden="true"><div class="lpz-orbs"><i></i><i></i><i></i><i></i><i></i><i></i><i></i></div><div class="lpz-top"><i></i>Paz na Psicologia</div><div class="lpz-mid"><span class="lpz-tag"><b></b>Feito só para psicoterapia</span><p class="lpz-h">Seu consultório,<br><em>sem complicação.</em></p><p class="lpz-s">Agenda, pacientes, prontuário, sala online e pagamentos em um só lugar.</p></div><div class="lpz-foot">Seus dados protegidos conforme a LGPD · prontuário visível só para a psicóloga</div></aside><section class="lpane"><div class="lin">${conteudo}</div></section></div>`;
}
let LOGIN_TIPO = null, ASS = null;
function diasMensalidade() { return (!ASS || ASS.isento || !ASS.pago_ate) ? null : Math.ceil((D(ASS.pago_ate + 'T23:59') - new Date()) / 864e5); }
function avisoMensalidade() {
  const dias = diasMensalidade();
  if (dias == null || ASS.assinatura === 'ativa' || dias > 7) return '';
  const quando = dias < 0 ? 'Sua mensalidade venceu' : dias === 0 ? 'Seu período pago termina hoje' : `Seu período ${ASS.pagou ? 'pago' : 'grátis'} termina em ${dias} ${dias === 1 ? 'dia' : 'dias'}`;
  return `<div class="banner warn row" style="justify-content:space-between;gap:12px"><span><b>${quando}.</b> <span class="bxl">Ative o pagamento no cartão (${brl(ASS.valor || 19.9)}/mês) para não interromper.</span></span><button class="sm vinho" data-a="assinar">Ativar agora</button></div>`;
}
ACT.assinar = async () => {
  const r = await fn('assinatura', { acao: 'assinar' });
  if (r?.url) location.href = r.url;
};
ACT.assCancelar = () => confirmBox('Cancelar o pagamento automático? Você continua usando até o fim do período já pago; depois disso, o acesso fica pausado até a mensalidade ser paga de novo.', async () => {
  await fn('assinatura', { acao: 'cancelar' }); ASS = await q(sb.rpc('minha_assinatura')); toast('Pagamento automático cancelado'); render();
}, 'Sim, cancelar');
function telaMensalidade() {
  const psi = ME.role === 'psicologo';
  loginShell(`<div class="lbrand">${esc(INFO.app_nome || 'Paz na Psicologia')}</div>
   <h1>Mensalidade em aberto</h1>
   <p class="mut" style="margin:0 0 16px">${psi ? `Seu acesso está pausado porque a mensalidade de ${brl(ASS.valor || 19.9)} venceu em ${fData(ASS.pago_ate + 'T12:00')}. Seus pacientes, agenda e prontuários estão guardados em segurança. Ative o pagamento automático e o acesso volta assim que o Mercado Pago confirmar.` : 'O acesso deste consultório está pausado por falta de pagamento da mensalidade. Fale com a psicóloga responsável.'}</p>
   ${psi ? '<button class="pri" data-a="assinar" style="width:100%">Pagar com cartão e reativar</button>' : ''}
   <p class="sm mut" style="margin:14px 0 0">Dúvidas: <a href="mailto:contato@paznapsicologia.com.br">contato@paznapsicologia.com.br</a> · <a href="#" data-a="logout">Sair</a></p>`);
}
try { LOGIN_TIPO = localStorage.getItem('login-tipo'); } catch (_) { /* */ }
const ICO_PRO = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="7" width="18" height="13" rx="3"/><path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2M12 11v5M9.5 13.5h5"/></svg>';
const ICO_PAC = '<svg viewBox="0 0 24 24" width="26" height="26" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="8" r="4"/><path d="M4 21c0-4 3.6-7 8-7s8 3 8 7"/></svg>';
function showLogin(msg) {
  ME = null;
  const nm = esc(INFO.app_nome || 'Paz na Psicologia');
  if (!LOGIN_TIPO) {
    loginShell(`
     <div class="lbrand">${nm}</div>
     <h1>Bem-vindo</h1><p class="mut" style="margin:0 0 22px">Como você quer entrar?</p>
     ${msg ? `<div class="banner warn" style="margin-bottom:14px">${esc(msg)}</div>` : ''}
     <div class="list">
      <button class="choice" data-a="loginTipo" data-t="pro" aria-label="Sou psicóloga ou da equipe do consultório">${ICO_PRO}<span class="grow"><b>Sou psicóloga</b><span>Profissional ou equipe do consultório</span></span><span aria-hidden="true">→</span></button>
      <button class="choice" data-a="loginTipo" data-t="pac" aria-label="Sou paciente">${ICO_PAC}<span class="grow"><b>Sou paciente</b><span>Minhas sessões, agendamentos e pagamentos</span></span><span aria-hidden="true">→</span></button>
     </div>
     <p class="sm mut" style="margin:20px 0 0"><a href="privacidade.html">Privacidade</a>${window.DEMO ? ' · <a href="#" data-a="demoReset">Zerar dados de teste</a>' : ''}</p>`);
    return;
  }
  const pro = LOGIN_TIPO === 'pro';
  const demoEmail = pro ? 'ana@consultorio.com' : 'marina@email.com';
  loginShell(`
   <button class="sm" data-a="loginTipo" data-t="" style="margin-bottom:18px">← Voltar</button>
   <div class="lbrand">${nm} · ${pro ? 'Área da psicóloga' : 'Portal do paciente'}</div>
   <h1>${pro ? 'Entrar' : 'Olá!'}</h1><p class="mut" style="margin:0 0 18px">${window.DEMO ? 'Versão de teste: entra direto, sem senha.' : (pro ? 'Digite seu e-mail profissional. Enviaremos um link de acesso, sem senha.' : 'Digite o e-mail que você informou à sua psicóloga. Enviaremos um link de acesso, sem senha.')}</p>
   ${msg ? `<div class="banner warn" style="margin-bottom:14px">${esc(msg)}</div>` : ''}
   <form data-f="login" class="list"><label>E-mail<input type="email" name="email" autocomplete="email" required value="${window.DEMO ? demoEmail : ''}"></label>
   ${window.DEMO && pro ? '<label>Entrar como<select name="papel"><option value="psi">Psicóloga</option><option value="sec">Secretária</option><option value="adm">Administração (plataforma)</option></select></label>' : ''}
   <button class="pri">${window.DEMO ? 'Entrar' : 'Receber link de acesso'}</button></form>
   ${pro ? `<p class="sm" style="margin:22px 0 0">É psicóloga e ainda não tem acesso? <a href="#" data-a="cadPsi">Cadastre-se</a></p>` : ''}`);
}
// Cadastro de psicóloga: vira um pedido. Ela só entra depois que o CRP é conferido e o cadastro aprovado.
const UFS = ['AC', 'AL', 'AP', 'AM', 'BA', 'CE', 'DF', 'ES', 'GO', 'MA', 'MT', 'MS', 'MG', 'PA', 'PB', 'PR', 'PE', 'PI', 'RJ', 'RN', 'RS', 'RO', 'RR', 'SC', 'SP', 'SE', 'TO'];
ACT.cadPsi = () => loginShell(`
   <button class="sm" data-a="loginTipo" data-t="pro" style="margin-bottom:18px">← Voltar</button>
   <div class="lbrand">${esc(INFO.app_nome || 'Paz na Psicologia')} · Cadastro de psicóloga</div>
   <h1>Cadastre-se</h1><p class="mut" style="margin:0 0 10px">Plataforma exclusiva para <b>psicoterapia</b>: agenda, pacientes, prontuário, pagamento das sessões e sala online. Mensalidade de R$ 19,90, com os primeiros 30 dias por nossa conta.</p><p class="mut" style="margin:0 0 18px">Com o CRP preenchido corretamente, o acesso é liberado na hora e o link para entrar chega no seu e-mail.</p>
   <form data-f="cadPsi" class="list">
    <label>Nome completo<input name="nome" required autocomplete="name"></label>
    <label>E-mail profissional<input type="email" name="email" required autocomplete="email"></label>
    <div class="row" style="flex-wrap:nowrap;gap:10px"><label class="grow">CRP (região/número)<input name="crp" required placeholder="06/123456" inputmode="numeric"></label><label style="width:110px">UF<select name="uf" required><option value=""></option>${UFS.map(u => `<option>${u}</option>`).join('')}</select></label></div>
    <label>WhatsApp<input name="telefone" type="tel" autocomplete="tel" placeholder="(27) 99999-9999"></label>
    <label>Cidade<input name="cidade" autocomplete="address-level2"></label>
    <label class="chk"><input type="checkbox" name="aceita"> Aceito receber novidades e ofertas da plataforma por e-mail e WhatsApp (você pode sair quando quiser)</label>
    <label class="chk"><input type="checkbox" name="decl" required> Declaro que sou psicóloga(o) com registro ativo no CRP e que vou usar a plataforma para atendimentos de psicoterapia</label>
    <label class="chk"><input type="checkbox" name="termos" required> <span>Li e aceito os <a href="termos.html" target="_blank" rel="noopener">Termos de Uso</a> e a <a href="privacidade.html" target="_blank" rel="noopener">Política de Privacidade</a></span></label>
    <button class="pri">Enviar cadastro</button>
    <p class="sm mut" style="margin:6px 0 0">Seus dados são tratados conforme a <a href="privacidade.html">política de privacidade</a>.</p>
   </form>`);
FORM.cadPsi = async (d, f) => {
  if (window.DEMO) { f.outerHTML = '<div class="banner">Versão de teste: o cadastro não é enviado.</div>'; return; }
  const r = await fn('cadastro-psi', { nome: d.nome, email: d.email, crp: d.crp, uf: d.uf, telefone: d.telefone || '', cidade: d.cidade || '', aceita: !!d.aceita, termos: !!d.termos });
  const nome = esc(String(d.nome).split(' ')[0]), email = String(d.email).trim().toLowerCase();
  if (r?.status === 'aprovado') {
    await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: appBase(), shouldCreateUser: true } });
    f.outerHTML = `<div class="banner ok"><b>Tudo certo, ${nome}!</b> Seu acesso foi liberado e seus 30 dias grátis já começaram. Enviamos o link para entrar em <b>${esc(email)}</b>.</div>`;
  } else f.outerHTML = `<div class="banner">Recebemos seu cadastro, <b>${nome}</b>. Vamos conferir o CRP ${esc(d.crp)} e avisar em <b>${esc(email)}</b>.</div>`;
};
// ---- Aceite dos termos (obrigatório para psicóloga, equipe e paciente) ----
let TERMOS_V = null;
function telaTermos() {
  const pac = ME.role === 'paciente';
  loginShell(`<div class="lbrand">${esc(INFO.app_nome || 'Paz na Psicologia')}</div>
   <h1>Antes de começar</h1>
   <p class="mut" style="margin:0 0 16px">Para usar o aplicativo, leia e aceite os documentos abaixo. Eles explicam ${pac ? 'como seus dados e suas sessões são protegidos' : 'as regras da plataforma e como os dados dos seus pacientes são protegidos'}.</p>
   <div class="termos-docs"><a href="termos.html" target="_blank" rel="noopener"><b>Termos de Uso</b><span>Regras de uso, ${pac ? 'agendamentos e pagamentos' : 'mensalidade e responsabilidades'}</span><i>↗</i></a>
   <a href="privacidade.html" target="_blank" rel="noopener"><b>Política de Privacidade</b><span>LGPD, sigilo e quem acessa os dados</span><i>↗</i></a></div>
   <form data-f="aceite" class="list" style="margin-top:16px">
    <label class="chk"><input type="checkbox" name="t" required> <span>Li e aceito os Termos de Uso</span></label>
    <label class="chk"><input type="checkbox" name="p" required> <span>Li e aceito a Política de Privacidade${pac ? ' e autorizo o tratamento dos meus dados de saúde para o meu atendimento psicológico' : ''}</span></label>
    <button class="pri">Aceitar e continuar</button></form>
   <p class="sm mut" style="margin:14px 0 0"><a href="#" data-a="logout">Sair</a></p>`);
}
FORM.aceite = async () => { await q(sb.rpc('aceitar_termos')); ME.termos_versao = TERMOS_V; shell(); await render(); tempoReal(); if (ME.role === 'psicologo' && !guiaVisto()) setTimeout(() => guia(0), 600); };
ACT.loginTipo = el => { LOGIN_TIPO = el.dataset.t || null; try { LOGIN_TIPO ? localStorage.setItem('login-tipo', LOGIN_TIPO) : localStorage.removeItem('login-tipo'); } catch (_) { /* */ } showLogin(); };
FORM.login = async (d, f) => {
  const email = d.email.trim().toLowerCase();
  if (window.DEMO) { window.DEMO.entrar(LOGIN_TIPO === 'pro' ? (d.papel || 'psi') : 'pac'); boot(); return; }
  const { error } = await sb.auth.signInWithOtp({ email, options: { emailRedirectTo: appBase(), shouldCreateUser: true } });
  if (error) throw new Error(traduz(error.message));
  f.outerHTML = `<div class="banner">Enviamos um link para <b>${esc(email)}</b>. Abra o e-mail neste aparelho e toque em “Entrar”. O link vale por pouco tempo.</div>`;
};
ACT.logout = async () => { LOGIN_TIPO = null; try { localStorage.removeItem('login-tipo'); } catch (_) { /* */ } await sb.auth.signOut(); try { history.replaceState(null, '', location.pathname + location.search); } catch (_) { location.hash = ''; } showLogin(); };

/* ---------- casca e rotas ---------- */
const TAB_CURTO = { agendamentos: 'Sessões', meus: 'Início', financeiro: 'Financeiro', perfil: 'Perfil', quadro: 'Tarefas' };
function shell() {
  clearInterval(fraseTimer);
  const nav = NAV[ME.role];
  const papel = { psicologo: INFO.crp || 'Psicóloga', secretaria: 'Secretária', paciente: 'Paciente', admin: 'Administração da plataforma' }[ME.role];
  const nm = INFO.app_nome || 'Consultório';
  const quem = ME.role === 'psicologo' ? (INFO.nome || ME.email) : (ME.nome || ME.email);
  const item = ([k, l]) => k === '#' ? `<span class="ngrp">${esc(l)}</span>` : `<a href="#${k}" data-k="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k] || ''}</svg><span>${esc(l)}</span></a>`;
  corTopo('#f4ede3');
  $('#root').innerHTML = `<div class="app"><aside class="side" id="side">
   <div class="sbrand"><b>${esc(nm)}</b><small>${ME.role === 'paciente' ? 'Portal do paciente' : 'Gestão clínica'}</small><button class="sm ghost menub" data-a="menu" aria-label="Abrir menu" aria-expanded="false">☰</button></div>
   <nav class="nav" aria-label="Principal">${nav.map(item).join('')}</nav>
   <div class="sfoot"><button class="instalar sm ghost" data-a="install" hidden>Instalar app</button>
    ${ME.role === 'psicologo' ? `<nav class="nav navf" aria-label="Conta"><a href="#ajustes" data-k="ajustes"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON.ajustes}</svg><span>Ajustes</span></a><a href="#" data-a="guia"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="9"/><path d="M9.5 9.5a2.5 2.5 0 1 1 3.5 2.3c-.6.3-1 .8-1 1.5V14M12 17h.01"/></svg><span>Guia do app</span></a></nav>` : ''}
    <div class="who">${ME.foto ? `<img class="wfoto" src="${esc(ME.foto)}" alt="">` : ''}<b>${esc(String(quem))}</b><span class="mut">${esc(papel)}</span></div><button class="sm" data-a="logout">Sair</button></div>
  </aside><main class="main" id="main"></main>
  <nav class="tabbar${nav.filter(([k]) => k !== '#').length < 2 ? ' so1' : ''}" aria-label="Atalhos">${nav.filter(([k]) => k !== '#').map(([k, l]) => `<a href="#${k}" data-k="${k}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[k === 'meus' ? 'inicio' : k] || ''}</svg><span>${esc(TAB_CURTO[k] || l)}</span></a>`).join('')}</nav></div>`;
  $$('.nav a, .sfoot button').forEach(a => a.addEventListener('click', () => { $('#side').classList.remove('aberto'); }));
  document.title = INFO.app_nome || 'Consultório';
  if (ME.role === 'paciente' && ME.cor && typeof aplicaCor === 'function') aplicaCor(ME.cor);
  syncInstall();
}
/* ---------- Guia de primeiros passos (psicóloga) ---------- */
const GUIA = [
  { k: null, ico: '👋', t: 'Boas-vindas ao Paz na Psicologia', d: 'Em um minuto você conhece o essencial do app. Pode pular quando quiser e rever depois em <b>Guia do app</b>, no menu.', l: [] },
  { k: 'agenda', ico: '📅', t: 'Agenda', d: 'Sua semana inteira em um lugar, no estilo do Google Agenda.', l: ['<b>+ Nova sessão</b> marca um atendimento; <b>Bloquear</b> fecha horários seus', 'Cores: <span class="gd v">verde</span> pago · <span class="gd a">amarelo</span> marcado sem pagamento · <span class="gd r">vermelho</span> bloqueado', 'Clique em qualquer sessão para remarcar, cobrar ou confirmar o pagamento'] },
  { k: 'pacientes', ico: '🧑', t: 'Pacientes', d: 'Cadastre cada paciente uma vez. Ele recebe um convite por e-mail para o portal dele.', l: ['Dentro do paciente: sessões, <b>prontuário</b>, pedidos, anamnese e documentos', 'Em <b>Pedidos</b> você envia a ficha inicial e questionários, e vê as respostas', 'Prontuário e respostas só você vê. Nem a secretária, nem a plataforma'] },
  { k: 'agendamentos', ico: '🎥', t: 'Agendamentos e sala online', d: 'A lista em ordem das suas sessões, com o link da sala de cada uma.', l: ['Você entra na sala quando quiser', 'O paciente só entra <b>15 minutos antes</b> e com a sessão <b>paga</b>', 'Sessão passada sem marcação? Use <b>Já fiz essa</b>'] },
  { k: 'financeiro', ico: '💰', t: 'Financeiro', d: 'Quem pagou, quem está devendo e quanto você recebeu, por mês e por ano.', l: ['Abra um paciente para ver o histórico de pagamentos dele', 'Recebeu por Pix direto? Confirme o recebimento na sessão e a sala é liberada'] },
  { k: 'ajustes', ico: '⚙️', t: 'Ajustes: deixe tudo automático', d: 'Três coisas que valem a pena fazer hoje:', l: ['<b>Mercado Pago:</b> o paciente paga por Pix ou cartão no app e o dinheiro cai direto na <b>sua</b> conta', '<b>Google:</b> cada sessão online ganha a própria sala do Google Meet', '<b>Sua mensalidade:</b> ative o pagamento no cartão para não ter interrupção depois dos 30 dias grátis'] },
  { k: null, ico: '✅', t: 'Tudo pronto!', d: 'Comece pelo mais importante: cadastre o seu primeiro paciente.', l: [], fim: true },
];
const guiaChave = () => 'guia-visto-' + (ME?.id || '');
function guiaVisto() { try { return localStorage.getItem(guiaChave()) === '1'; } catch (_) { return true; } }
function guiaFechar() {
  try { localStorage.setItem(guiaChave(), '1'); } catch (_) { /* */ }
  $('#guiaOv')?.remove(); $$('.guia-alvo').forEach(e => e.classList.remove('guia-alvo')); document.body.classList.remove('guia-on');
}
function guia(i) {
  const g = GUIA[i]; if (!g) return guiaFechar();
  if (g.k && location.hash !== '#' + g.k) location.hash = '#' + g.k;
  $$('.guia-alvo').forEach(e => e.classList.remove('guia-alvo'));
  if (g.k) $(`.side .nav a[data-k="${g.k}"]`)?.classList.add('guia-alvo');
  document.body.classList.add('guia-on');
  let ov = $('#guiaOv');
  if (!ov) { ov = document.createElement('div'); ov.id = 'guiaOv'; ov.className = 'guia-ov'; document.body.appendChild(ov); }
  ov.innerHTML = `<div class="guia-card" role="dialog" aria-modal="true" aria-labelledby="guiaT">
    <div class="guia-top"><span class="guia-ico" aria-hidden="true">${g.ico}</span>${i > 0 && !g.fim ? `<span class="guia-n">${i} de ${GUIA.length - 2}</span>` : ''}</div>
    <h2 id="guiaT">${g.t}</h2><p>${g.d}</p>
    ${g.l.length ? `<ul>${g.l.map(x => `<li>${x}</li>`).join('')}</ul>` : ''}
    <div class="guia-dots" aria-hidden="true">${GUIA.map((_, j) => `<i class="${j === i ? 'on' : j < i ? 'ok' : ''}"></i>`).join('')}</div>
    <div class="guia-bt">${g.fim ? `<button class="ghost sm" data-a="guiaPular">Fechar</button><button class="pri" data-a="guiaFim">Cadastrar primeiro paciente</button>`
      : `<button class="ghost sm" data-a="guiaPular">${i === 0 ? 'Pular, quero ver sozinha' : 'Pular guia'}</button><span class="row" style="gap:8px;flex-wrap:nowrap">${i > 0 ? `<button class="sm" data-a="guiaIr" data-v="${i - 1}">Voltar</button>` : ''}<button class="pri" data-a="guiaIr" data-v="${i + 1}">${i === 0 ? 'Começar' : 'Próximo'}</button></span>`}</div></div>`;
  ov.querySelector('.guia-bt .pri')?.focus();
}
ACT.guia = () => guia(0);
ACT.guiaIr = el => guia(+el.dataset.v);
ACT.guiaPular = () => guiaFechar();
ACT.guiaFim = () => { guiaFechar(); location.hash = '#pacientes'; };
document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('#guiaOv')) guiaFechar(); });
/* ---------- app instalável ---------- */
let INSTALL = null;
const standalone = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
const isIOS = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
function installBanner() {
  let off = false; try { off = localStorage.getItem('install-off') === '1'; } catch (_) { /* */ }
  if (off || standalone() || !(INSTALL || isIOS()) || innerWidth > 760) return '';
  return `<div class="banner row between" id="instBan" style="flex-wrap:nowrap"><span>Instale o app no seu celular para abrir com um toque.</span><span class="row" style="flex-wrap:nowrap"><button class="sm pri" data-a="install">Instalar</button><button class="sm" data-a="installOff" aria-label="Dispensar">✕</button></span></div>`;
}
ACT.menu = el => { const on = $('#side').classList.toggle('aberto'); el.setAttribute('aria-expanded', on); };
ACT.installOff = () => { try { localStorage.setItem('install-off', '1'); } catch (_) { /* */ } const b = $('#instBan'); if (b) b.remove(); };
function syncInstall() { const b = $('.instalar'); if (b) b.hidden = standalone() || !(INSTALL || isIOS()); }
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); INSTALL = e; syncInstall(); if (innerWidth <= 760 && $('#main') && !$('#instBan')) $('#main').insertAdjacentHTML('afterbegin', installBanner()); });
window.addEventListener('appinstalled', () => { INSTALL = null; syncInstall(); toast('App instalado'); });
ACT.install = async () => {
  if (INSTALL) { INSTALL.prompt(); try { await INSTALL.userChoice; } catch (_) { /* */ } INSTALL = null; syncInstall(); return; }
  openModal(`<h2>Instalar no iPhone</h2><ol style="padding-left:20px;line-height:1.8;margin:0"><li>Abra este endereço no <b>Safari</b>.</li><li>Toque em <b>Compartilhar</b> (o quadrado com a seta para cima).</li><li>Escolha <b>Adicionar à Tela de Início</b> e toque em <b>Adicionar</b>.</li></ol><p class="mut">O ícone aparece junto com seus outros apps e abre em tela cheia.</p><div class="row end"><button class="pri" data-a="close">Entendi</button></div>`);
};
if ('serviceWorker' in navigator && location.protocol === 'https:') { try { navigator.serviceWorker.register('sw.js').catch(() => {}); } catch (_) { /* moldura sem suporte */ } }
try { if (localStorage.getItem('rail-min') === '1') document.documentElement.classList.add('rail-min'); } catch (_) { /* sem armazenamento */ }
ACT.railToggle = () => { const on = document.documentElement.classList.toggle('rail-min'); try { localStorage.setItem('rail-min', on ? '1' : '0'); } catch (_) { /* sem armazenamento */ } };
function route() {
  let h = decodeURIComponent(location.hash.slice(1));
  if (/access_token|error=|type=/.test(h)) h = '';
  h = h.split('?')[0].split('&')[0];
  return h || (ME.role === 'admin' ? 'plataforma' : isStaff() ? 'painel' : 'meus');
}
let renderN = 0;
async function render() {
  if (!ME || !$('#main')) return;
  const n = ++renderN;
  const r = route(), i = r.indexOf('-'), name = i > 0 ? r.slice(0, i) : r, arg = i > 0 ? r.slice(i + 1) : '';
  const view = ALLOW[ME.role].includes(name) && VIEWS[name] ? name : (ME.role === 'admin' ? 'plataforma' : isStaff() ? 'painel' : 'meus');
  const navBase = view === 'paciente' ? 'pacientes' : view === 'sala' ? (isStaff() ? 'agendamentos' : 'sessoes') : view;
  $$('.nav a, .tabbar a').forEach(a => a.classList.toggle('on', a.dataset.k === navBase));
  if (/status=approved|collection_status=approved/.test(location.hash)) toast('Pagamento recebido! A confirmação aparece em instantes.');
  AFTER = [];
  try {
    const html = await VIEWS[view](arg);
    if (n !== renderN) return;
    $('#main').innerHTML = installBanner() + (isPsi() ? avisoMensalidade() : '') + html;
    AFTER.forEach(f => { try { f(); } catch (e) { console.error(e); } });
    const tb = $('.tabs .on'); if (tb) tb.scrollIntoView({ block: 'nearest', inline: 'center' });
  } catch (e) {
    console.error(e);
    if (n === renderN) $('#main').innerHTML = `<div class="banner warn">${esc(e.message)}</div><div class="row"><button data-a="reload">Tentar de novo</button></div>`;
  }
}
ACT.reload = () => render();
window.addEventListener('hashchange', () => { closeModal(); render(); window.scrollTo(0, 0); });

/* ---------- sala de vídeo ---------- */
VIEWS.sala = async sid => {
  const back = isStaff() ? '#agendamentos' : '#meus';
  const [r, s] = await Promise.all([fn('sala', { session_id: sid }), q(sb.from('sessions').select('id,patient_id,inicio,dur,modo,valor, patients(nome)').eq('id', sid).single())]);
  const titulo = isStaff() ? `Sessão com ${esc(first(s.patients?.nome))}` : 'Sua sessão';
  if (r.bloqueado) {
    return `<div class="top"><h1>${titulo}</h1><a class="btn" href="${back}">Voltar</a></div><section class="glass sec"><div class="big">${r.motivo === 'cedo' ? 'Quase lá' : 'Sala fechada'}<small>${esc(r.texto)}</small></div>
    <p class="mut">${fDiaLongo(s.inicio)} às ${fHora(s.inicio)}${r.abre ? ` · a sala abre às ${fHora(r.abre)}` : ''}</p>
    <div class="row">${r.motivo === 'pagamento' && !isStaff() ? `<button class="pri" data-a="pay" data-ids="${s.id}">Pagar agora · ${brl(s.valor)}</button>` : ''}${r.motivo === 'cedo' ? '<button data-a="reload">Atualizar</button>' : ''}</div></section>`;
  }
  const video = r.provedor === 'daily'
    ? `<iframe class="frame" src="${esc(r.url)}" allow="camera; microphone; fullscreen; display-capture; autoplay" title="Sala de vídeo"></iframe>`
    : r.provedor === 'meet'
    ? `<section class="card sec meetc"><svg viewBox="0 0 24 24" width="44" height="44" aria-hidden="true"><rect x="2" y="6" width="13" height="12" rx="3" fill="#00897b"/><path d="M15 10.5 21 7v10l-6-3.5z" fill="#fbbc04"/><rect x="2" y="6" width="6" height="6" rx="2" fill="#4285f4"/><rect x="8" y="12" width="7" height="6" rx="2" fill="#34a853"/></svg>
      <div class="big">Sala pronta no Google Meet<small>${isStaff() ? 'A chamada abre em uma nova aba, já com sua conta Google.' : 'A chamada abre em uma nova aba. Se o Google pedir, clique em “Pedir para participar” e aguarde a psicóloga aceitar.'}</small></div>
      <div class="row" style="margin-top:18px"><a class="btn vinho" href="${esc(r.url)}" target="_blank" rel="noopener">Entrar no Google Meet →</a>${isStaff() ? `<button data-a="copy" data-t="${esc(r.url)}">Copiar link</button>` : ''}</div>
      <p class="sm mut" style="margin-top:14px">${fDiaLongo(s.inicio)} às ${fHora(s.inicio)} · ${s.dur || 50} min</p></section>`
    : `<section class="card sec"><div class="big">Sala pronta<small>A chamada abre em uma nova aba (Jitsi Meet).</small></div><div class="row" style="margin-top:16px"><a class="btn pri" href="${esc(r.url)}" target="_blank" rel="noopener">Abrir sala de vídeo</a>${isStaff() ? `<button data-a="copy" data-t="${esc(r.url)}">Copiar link</button>` : ''}</div>${isStaff() ? '<p class="sm mut" style="margin-top:12px">Conecte o Google Meet em Ajustes para a sala sair pela conta Google, liberada só após o pagamento.</p>' : ''}</section>`;
  return `<div class="top"><h1>${titulo}</h1><a class="btn" href="${back}">Sair da sala</a></div>
  <div class="${isPsi() ? 'room' : ''}">${video}${isPsi() ? `<section class="glass sec"><h2>Notas da sessão</h2><form data-f="endSession" data-id="${s.id}" data-p="${s.patient_id}" class="list"><textarea name="texto" style="min-height:300px" placeholder="Vão para a evolução do prontuário ao encerrar."></textarea><button class="pri">Encerrar e salvar no prontuário</button></form></section>` : ''}</div>`;
};
FORM.endSession = async (d, f) => {
  if (d.texto.trim()) await q(sb.from('notes').insert({ patient_id: f.dataset.p, session_id: f.dataset.id, data: ymd(new Date()), texto: d.texto.trim() }));
  await q(sb.from('sessions').update({ status: 'realizada' }).eq('id', f.dataset.id));
  toast('Sessão encerrada'); ptab = d.texto.trim() ? 'evolucao' : 'geral'; location.hash = 'paciente-' + f.dataset.p;
};

/* ---------- tempo real: agenda e portal se atualizam sozinhos ---------- */
let rtCanal = null, rtTimer = null;
function tempoReal() {
  try {
    if (rtCanal || !sb.channel) return;
    const reage = () => { clearTimeout(rtTimer); rtTimer = setTimeout(() => { if (!$('#ov').classList.contains('on')) render(); }, 400); };
    rtCanal = sb.channel('mudancas').on('postgres_changes', { event: '*', schema: 'public', table: 'sessions' }, reage)
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'pix_charges' }, p => {
        const el = $('#md [data-pix]'); if (p.new && p.new.status === 'pago' && el && el.dataset.pix === p.new.id) pixConfirmado(p.new); else reage();
      }).subscribe();
  } catch (_) { /* sem tempo real: a tela atualiza ao navegar */ }
}

/* ---------- boot ---------- */
let booting = false;
async function boot() {
  if (booting) return; booting = true;
  try {
    if (!C.SUPABASE_URL || /SEU-PROJETO/.test(C.SUPABASE_URL)) { $('#root').innerHTML = '<div class="login"><div class="card glass"><h1>Quase pronto</h1><p>Preencha o arquivo <b>config.js</b> com o endereço e a chave do seu projeto Supabase.</p></div></div>'; return; }
    const err = new URLSearchParams(location.hash.slice(1)).get('error_description');
    const { data: { session } } = await sb.auth.getSession();
    if (!session) { showLogin(err ? 'O link de acesso expirou ou já foi usado. Peça um novo.' : ''); return; }
    const p = await q(sb.from('profiles').select('*').eq('id', session.user.id).maybeSingle());
    if (!p) { await sb.auth.signOut(); showLogin('Seu acesso ainda não foi liberado. Fale com a sua psicóloga.'); return; }
    ME = p;
    INFO = (await q(sb.rpc('public_info'))) || {};
    if (ME.role === 'admin') INFO = { app_nome: 'Paz na Psicologia', nome: 'Administração' };
    if (INFO.clinica_status === 'bloqueada') { await sb.auth.signOut(); showLogin('Este consultório está bloqueado. Fale com o suporte da plataforma.'); return; }
    if (isStaff()) ST = await q(sb.from('settings').select('*').eq('clinica_id', ME.clinica_id).single());
    if (ME.role === 'psicologo') { try { ASS = await q(sb.rpc('minha_assinatura')); } catch (_) { ASS = null; } }
    if (ME.role === 'paciente' && ME.patient_id) { const pt = await q(sb.from('patients').select('nome,nome_social').eq('id', ME.patient_id).maybeSingle()); ME.nome = pt?.nome_social || pt?.nome || ''; }
    if (/access_token|error=/.test(location.hash)) history.replaceState(null, '', location.pathname);
    if (ME.role !== 'admin') { try { TERMOS_V = await q(sb.rpc('termos_versao_atual')); } catch (_) { TERMOS_V = null; } if (TERMOS_V && ME.termos_versao !== TERMOS_V) { telaTermos(); return; } }
    if (['psicologo', 'secretaria'].includes(ME.role) && ASS && !ASS.isento && ASS.assinatura !== 'ativa' && (diasMensalidade() ?? 0) < -5) {
      if (ME.role === 'psicologo' && ASS.assinatura === 'pendente') { try { await fn('assinatura', { acao: 'status' }); ASS = await q(sb.rpc('minha_assinatura')); } catch (_) { /* */ } }
      if (ASS.assinatura !== 'ativa' && (diasMensalidade() ?? 0) < -5) { telaMensalidade(); return; }
    }
    shell(); await render();
    if (ME.role === 'psicologo' && !guiaVisto()) setTimeout(() => guia(0), 600);
    tempoReal();
  } catch (e) { console.error(e); showLogin(e.message); }
  finally { booting = false; }
}
sb.auth.onAuthStateChange(ev => {
  if (ev === 'SIGNED_IN' && !ME) setTimeout(boot, 0);
  if (ev === 'SIGNED_OUT') { ME = null; showLogin(); }
});
boot();
