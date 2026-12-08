// Supabase falso, só para testar a interface localmente.
(function(){
window.DEMO={role:null,out:false};try{DEMO.role=localStorage.getItem('sereno-teste-papel')}catch(_){}
DEMO.entrar=r=>{DEMO.role=r;DEMO.out=false;try{localStorage.setItem('sereno-teste-papel',r)}catch(_){}};
DEMO.sair=()=>{DEMO.role=null;try{localStorage.removeItem('sereno-teste-papel')}catch(_){}};const UID=()=>({psi:'u-psi',sec:'u-sec',pac:'u-pac'}[DEMO.role]||'u-psi');
const now=new Date(); const iso=(d)=>d.toISOString(); const day=(n,h=10)=>{const d=new Date();d.setDate(d.getDate()+n);d.setHours(h,0,0,0);return d};
const P=[['p1','Marina Alves Costa','media'],['p2','Rafael Nunes','baixa'],['p3','Júlia Prado Lima','alta']].map(([id,nome,cx],i)=>({id,nome,email:id+'@x.com',tel:'2799911223'+i,status:'ativo',complexidade:cx,valor:180,modo:i?'online':'presencial',nasc:'1990-'+String(now.getMonth()+1).padStart(2,'0')+'-1'+i,created_at:iso(day(-40)),cpf:'000.000.000-0'+i,user_id:i===0?'u-pac':null}));
const S=[];let k=0;
for(const p of P){for(let w=-6;w<=2;w++){const d=day(w*7+P.indexOf(p),9+P.indexOf(p)*2);const past=d<now;S.push({id:'s'+(k++),patient_id:p.id,tipo:'sessao',inicio:iso(d),dur:50,modo:p.modo,valor:180,status:past?(k%7?'realizada':'falta'):'agendada',pago:past&&k%4!==0,pago_em:past?iso(d):null,pag_metodo:past?'pix':null})}}
S.push({id:'shoje',patient_id:'p1',tipo:'sessao',inicio:iso(new Date(Date.now()+5*60000)),dur:50,modo:'online',valor:180,status:'agendada',pago:true,pag_metodo:'pix'});
S.push({id:'sportal',patient_id:'p2',tipo:'sessao',origem:'paciente',inicio:iso(day(4,15)),dur:50,modo:'online',valor:180,status:'agendada',pago:false,created_at:iso(new Date(Date.now()-3600000))});
S.push({id:'sblk',patient_id:null,tipo:'bloqueio',titulo:'Supervisão',inicio:iso(day(0,12)),dur:60,status:'agendada',valor:0});
const KEY='paz-teste-v3';let SAVED=null;try{SAVED=JSON.parse(localStorage.getItem(KEY))}catch(_){}
const SEED={settings:[{id:1,app_nome:'Paz na Psicologia',nome:'Dra. Ana Ribeiro',crp:'CRP 16/0000',cpf:'111',cidade:'Vitória',pix:'ana.ribeiro@email.com',pix_nome:'Ana Ribeiro',pix_cidade:'Vitoria',politica_cancel_h:24,politica_texto:'Cancelamentos e remarcações com pelo menos 24 horas de antecedência.',prazo_pagamento_h:24,cancelar_sem_pagamento:true,dur_padrao:50,valor_padrao:180,disponibilidade:{1:['08:00','09:00','10:00','14:00','15:00','16:00'],2:['08:00','09:00','10:00','14:00','15:00'],3:['09:00','10:00','14:00','15:00','16:00'],4:['08:00','09:00','14:00','15:00'],5:['09:00','10:00','11:00']},tz:'America/Sao_Paulo',ics_token:'tok',resumo_diario:true,app_url:''}],
profiles:[{id:'u-psi',role:'psicologo',email:'ana@x.com'},{id:'u-sec',role:'secretaria',email:'sec@x.com'},{id:'u-pac',role:'paciente',email:'p1@x.com',patient_id:'p1'}],
patients:P,sessions:S,expenses:[{id:'e1',descr:'Aluguel',valor:900,data:iso(day(-3)).slice(0,10),categoria:'Aluguel'}],tasks:[{id:'t1',texto:'Revisar prontuários',feito:false}],
anamnese:[{patient_id:'p1',dados:{queixa:'ansiedade'},status:'solicitada'}],notes:[{id:'n1',patient_id:'p1',data:iso(day(-7)).slice(0,10),texto:'Primeira sessão',created_at:iso(day(-7)),updated_at:iso(day(-7)),deleted_at:null}],note_history:[],
mood:[...Array(12)].map((_,i)=>({id:'m'+i,patient_id:'p1',dia:iso(day(-12+i)).slice(0,10),nota:1+(i%5),tags:['ansiedade'],texto:i%3?'trabalho':'sono ruim'})),
scales:[{id:'sc1',patient_id:'p1',tipo:'phq9',titulo:'PHQ-9',status:'respondida',escore:12,respostas:[1,2,1,2,1,2,1,1,1],solicitada_em:iso(day(-20)),respondida_em:iso(day(-19))},{id:'sc2',patient_id:'p1',tipo:'phq9',status:'respondida',escore:8,respostas:[1,1,1,1,1,1,1,1,0],solicitada_em:iso(day(-5)),respondida_em:iso(day(-4))},{id:'sc3',patient_id:'p1',tipo:'gad7',status:'pendente',solicitada_em:iso(day(-1))}],
documents:[{id:'d1',patient_id:'p1',titulo:'Contrato terapêutico',texto:'CONTRATO...',compartilhado:true,created_at:iso(day(-30))}],invites:[],audit:[]};
window.DB=SAVED&&SAVED.patients?SAVED:SEED;
const SAVE=()=>{try{localStorage.setItem(KEY,JSON.stringify(DB))}catch(_){}};
window.DEMO_RESET=()=>{try{localStorage.removeItem(KEY)}catch(_){}};
SAVE();
const vis=(t,r)=>{const me=DB.profiles.find(p=>p.id===UID()); if(me.role!=='paciente')return true; if(t==='patients')return r.id===me.patient_id; if(['sessions','mood','anamnese','scales','documents','pix_charges'].includes(t))return r.patient_id===me.patient_id&&(t!=='documents'||r.compartilhado); return t==='profiles'?r.id===UID():false };
const ERR=m=>({data:null,error:{message:m}});
const ST=()=>DB.settings[0];
function autoCancel(){const s=ST();if(!s.cancelar_sem_pagamento)return;const lim=Date.now()+(s.prazo_pagamento_h||24)*36e5;let ch=0;
 DB.sessions.forEach(x=>{if(x.tipo==='sessao'&&x.origem==='paciente'&&!x.pago&&x.pag_metodo!=='isento'&&['agendada','confirmada'].includes(x.status)&&new Date(x.inicio)>Date.now()&&new Date(x.inicio)<=lim){x.status='cancelada';x.cancelada_por='sem_pagamento';ch=1}});if(ch)SAVE()}
function freeSlots(dias){const s=ST(),dur=s.dur_padrao||50,lead=Math.max(12,s.cancelar_sem_pagamento?(s.prazo_pagamento_h||24)+2:12)*36e5,out=[];
 for(let i=0;i<=dias;i++){const d=new Date();d.setHours(0,0,0,0);d.setDate(d.getDate()+i);for(const t of (s.disponibilidade[d.getDay()]||[])){const [h,mm]=t.split(':').map(Number);const ts=new Date(d);ts.setHours(h,mm,0,0);
  if(ts.getTime()<Date.now()+lead)continue;const busy=DB.sessions.some(x=>!['cancelada','remarcada'].includes(x.status)&&new Date(x.inicio)<ts.getTime()+dur*6e4&&new Date(x.inicio).getTime()+(x.dur||50)*6e4>ts.getTime());if(!busy)out.push(ts.toISOString())}}return out}
const myPid=()=>DB.profiles.find(p=>p.id===UID()).patient_id;
const RPC={
 free_slots:a=>({data:freeSlots(a?.dias||21),error:null}),
 patient_book:a=>{const pid=myPid(),p=DB.patients.find(x=>x.id===pid);const pend=DB.sessions.filter(x=>x.patient_id===pid&&x.origem==='paciente'&&!x.pago&&['agendada','confirmada'].includes(x.status)&&new Date(x.inicio)>Date.now()).length;
  if(pend>=2)return ERR('Você já tem reservas aguardando pagamento. Pague ou cancele uma delas antes de reservar outra.');
  if(!freeSlots(60).includes(a.novo))return ERR('Horário indisponível');
  const id='s'+Math.random().toString(36).slice(2,9);DB.sessions.push({id,patient_id:pid,tipo:'sessao',origem:'paciente',inicio:a.novo,dur:ST().dur_padrao,modo:p.modo,valor:p.valor||ST().valor_padrao,status:'agendada',pago:false,created_at:new Date().toISOString()});SAVE();return{data:id,error:null}},
 patient_reschedule:a=>{const s=DB.sessions.find(x=>x.id===a.sid&&x.patient_id===myPid());if(!s)return ERR('Sessão não encontrada');if((s.remarcacoes||0)>=(ST().max_remarcacoes??1))return ERR(`Esta sessão já foi remarcada pelo portal (limite: ${ST().max_remarcacoes??1}). Para mudar de novo, fale com sua psicóloga.`);if(new Date(s.inicio)-Date.now()<ST().politica_cancel_h*36e5)return ERR(`Fora do prazo para remarcar (${ST().politica_cancel_h} horas). Fale com sua psicóloga.`);if(!freeSlots(60).includes(a.novo))return ERR('Horário indisponível');Object.assign(s,{inicio:a.novo,status:'agendada',remarcacoes:(s.remarcacoes||0)+1});SAVE();return{data:null,error:null}},
 patient_cancel:a=>{const s=DB.sessions.find(x=>x.id===a.sid&&x.patient_id===myPid());if(!s)return ERR('Sessão não encontrada');if(new Date(s.inicio)-Date.now()<ST().politica_cancel_h*36e5)return ERR(`Fora do prazo de cancelamento (${ST().politica_cancel_h} horas). Fale com sua psicóloga.`);s.status='cancelada';SAVE();return{data:null,error:null}},
 patient_confirm:a=>{const s=DB.sessions.find(x=>x.id===a.sid&&x.patient_id===myPid());if(s)s.status='confirmada';SAVE();return{data:null,error:null}},
 patient_save_anamnese:a=>{const r=DB.anamnese.find(x=>x.patient_id===myPid()&&x.status==='solicitada');if(!r)return ERR('Nenhuma anamnese aguardando resposta');Object.assign(r,{dados:a.d,status:'respondida'});SAVE();return{data:null,error:null}},
 patient_answer_scale:a=>{const r=DB.scales.find(x=>x.id===a.sid);Object.assign(r,{respostas:a.r,escore:a.e,status:'respondida',respondida_em:new Date().toISOString()});SAVE();return{data:null,error:null}}
};
function sala(id){const me=DB.profiles.find(p=>p.id===UID()),s=DB.sessions.find(x=>x.id===id);if(!s)return{erro:'Sessão não encontrada'};
 const ini=new Date(s.inicio).getTime(),fim=ini+(s.dur||50)*6e4,now=Date.now();
 if(me.role==='paciente'){if(!s.pago&&s.pag_metodo!=='isento')return{bloqueado:true,motivo:'pagamento',texto:'A sala é liberada assim que o pagamento é confirmado.'};
  if(now<ini-15*6e4)return{bloqueado:true,motivo:'cedo',abre:new Date(ini-15*6e4).toISOString(),texto:'A sala abre 15 minutos antes do horário.'};
  if(now>fim+30*6e4)return{bloqueado:true,motivo:'encerrada',texto:'O horário desta sessão já terminou.'}}
 return{provedor:'meet',url:'https://meet.google.com/'}}
function tlv(id,v){return id+String(v.length).padStart(2,'0')+v}
function crc16(s){let c=0xffff;for(let i=0;i<s.length;i++){c^=s.charCodeAt(i)<<8;for(let j=0;j<8;j++)c=(c&0x8000)?((c<<1)^0x1021)&0xffff:(c<<1)&0xffff}return c.toString(16).toUpperCase().padStart(4,'0')}
const semAc=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/[^A-Za-z0-9 .-]/g,'').toUpperCase().trim();
function brCode(ch,nome,cid,val,tx){let p=tlv('00','01')+tlv('26',tlv('00','br.gov.bcb.pix')+tlv('01',ch))+tlv('52','0000')+tlv('53','986')+tlv('54',val.toFixed(2))+tlv('58','BR')+tlv('59',semAc(nome).slice(0,25))+tlv('60',semAc(cid).slice(0,15))+tlv('62',tlv('05',tx))+'6304';return p+crc16(p)}
function pix(ids){const ss=DB.sessions.filter(x=>ids.includes(x.id)&&!x.pago&&x.pag_metodo!=='isento');if(!ss.length)return{erro:'Essas sessões já estão pagas'};
 const sid=ss.map(x=>x.id).sort(),tot=ss.reduce((a,x)=>a+ +x.valor,0);DB.pix_charges=DB.pix_charges||[];
 const ex=DB.pix_charges.find(c=>c.status==='pendente'&&c.session_ids.slice().sort().join()===sid.join());if(ex)return ex;
 const s=ST(),c={id:'px'+Math.random().toString(36).slice(2,9),patient_id:ss[0].patient_id,session_ids:sid,valor:tot,provedor:'mercadopago',status:'pendente',created_at:new Date().toISOString(),expira_em:new Date(Date.now()+864e5).toISOString(),copia_cola:brCode(s.pix,s.pix_nome||s.nome,s.pix_cidade||s.cidade,tot,'SER'+Math.random().toString(36).slice(2,12).toUpperCase())};
 DB.pix_charges.push(c);SAVE();setTimeout(()=>{if(c.status==='pendente'&&document.querySelector('#md [data-pix="'+c.id+'"]'))DEMO_PIX_PAY(c.id)},9000);return c}
window.DEMO_PIX_PAY=id=>{const c=(DB.pix_charges||[]).find(x=>x.id===id);if(!c)return;c.status='pago';DB.sessions.filter(x=>c.session_ids.includes(x.id)).forEach(x=>Object.assign(x,{pago:true,pag_metodo:'pix',pago_em:new Date().toISOString(),status:x.status==='agendada'?'confirmada':x.status}));SAVE()};
function pagar(ids){const ss=DB.sessions.filter(x=>ids.includes(x.id));ss.forEach(x=>Object.assign(x,{pago:true,pag_metodo:'cartao',pago_em:new Date().toISOString(),status:x.status==='agendada'?'confirmada':x.status}));SAVE();return{url:'#pagamentos?status=approved',enviado:true}}
class QB{constructor(t){this.t=t;this.f=[];this.op='select';this.o=[];}
 select(){return this} insert(v){this.op='insert';this.v=v;return this} update(v){this.op='update';this.v=v;return this} upsert(v){this.op='upsert';this.v=v;return this} delete(){this.op='delete';return this}
 eq(k,v){this.f.push(r=>String(r[k])===String(v));return this} neq(k,v){this.f.push(r=>String(r[k])!==String(v));return this}
 in(k,a){this.f.push(r=>a.map(String).includes(String(r[k])));return this} is(k,v){this.f.push(r=>r[k]==null);return this}
 not(k,op,v){const a=v.replace(/[()]/g,'').split(',');this.f.push(r=>!a.includes(String(r[k])));return this}
 gte(k,v){this.f.push(r=>r[k]!=null&&r[k]>=v);return this} lte(k,v){this.f.push(r=>r[k]!=null&&r[k]<=v);return this} lt(k,v){this.f.push(r=>r[k]!=null&&r[k]<v);return this} gt(k,v){this.f.push(r=>r[k]>v);return this}
 order(k,o){this.o.push([k,!(o&&o.ascending===false)]);return this} limit(n){this.l=n;return this} single(){this.s=1;return this} maybeSingle(){this.m=1;return this}
 then(res,rej){try{res(this.exec())}catch(e){rej(e)}}
 exec(){if(this.t==='sessions')autoCancel();const T=DB[this.t]||(DB[this.t]=[]);
  if(this.op==='insert'||this.op==='upsert'){setTimeout(SAVE,0);const a=[].concat(this.v).map(r=>({id:'n'+Math.random().toString(36).slice(2,9),created_at:new Date().toISOString(),updated_at:new Date().toISOString(),...r}));a.forEach(r=>{const ex=this.op==='upsert'&&T.find(x=>(r.patient_id&&x.patient_id===r.patient_id&&(this.t==='anamnese'||(r.dia&&x.dia===r.dia)))||(r.email&&x.email===r.email));if(ex)Object.assign(ex,r);else T.push(r)});return {data:this.s?a[0]:a,error:null}}
  let R=T.filter(r=>vis(this.t,r)&&this.f.every(f=>f(r)));
  if(this.op==='update'){R.forEach(r=>Object.assign(r,this.v));setTimeout(SAVE,0);return{data:R,error:null}}
  if(this.op==='delete'){R.forEach(r=>T.splice(T.indexOf(r),1));setTimeout(SAVE,0);return{data:null,error:null}}
  R=R.map(r=>({...r,patients:r.patient_id?DB.patients.find(p=>p.id===r.patient_id):null}));
  for(const [k,a] of this.o.slice().reverse())R.sort((x,y)=>(x[k]>y[k]?1:x[k]<y[k]?-1:0)*(a?1:-1));
  if(this.l)R=R.slice(0,this.l);
  if(this.s||this.m)return{data:R[0]||null,error:this.s&&!R[0]?{message:'not found'}:null};
  return{data:R,error:null}}}
window.supabase={createClient:()=>({from:t=>new QB(t),
 rpc:async(n,a)=>{ if(n==='public_info'){const s=DB.settings[0];return{data:{app_nome:s.app_nome,nome:s.nome,crp:s.crp,cpf:s.cpf,cidade:s.cidade,pix:s.pix,politica_cancel_h:24,politica_texto:s.politica_texto,prazo_pagamento_h:s.prazo_pagamento_h,cancelar_sem_pagamento:s.cancelar_sem_pagamento,max_remarcacoes:s.max_remarcacoes??1},error:null}}
   if(RPC[n])return RPC[n](a); return{data:null,error:null}},
 functions:{invoke:async(n,o)=>{const b=o&&o.body||{};const d=n==='notificar'?{resend:false,mercadopago:true,webhook:false,daily:false,cron:true,app_url:'',enviado:false}:n==='sala'?sala(b.session_id):n==='pagamento'?pagar(b.session_ids||[]):n==='pix'?pix(b.session_ids||[]):n==='google'?(b.acao==='conectar'?(DB.settings[0]?(DB.settings[0].google_email='paznapsicologia@gmail.com'):0,SAVE(),{}):(DB.settings[0]&&(DB.settings[0].google_email=null),SAVE(),{})):{};return{data:d,error:null}}},
 auth:{getSession:async()=>({data:{session:(DEMO.out||!DEMO.role)?null:{user:{id:UID()}}}}),onAuthStateChange:()=>{},signInWithOtp:async()=>({error:null}),signOut:async()=>{DEMO.sair();return{}}}})};
})();
