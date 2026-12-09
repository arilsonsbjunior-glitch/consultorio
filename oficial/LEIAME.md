# Paz na Psicologia — gestão de consultório

App completo para a psicóloga, a secretária e o portal do paciente.

- **Psicóloga:** painel, agenda, pacientes, prontuário, anamnese, humor, escalas, documentos, financeiro e sala de vídeo.
- **Secretária:** agenda, cadastro e financeiro, sem nenhum acesso clínico.
- **Paciente:** sessões, pagamento, sala de vídeo, diário de humor, formulários e documentos.

Tudo roda em serviços com plano grátis para começar:

| Parte | Serviço | Custo para começar |
|---|---|---|
| Banco de dados, login por e-mail e funções | Supabase | grátis |
| Site (os arquivos da pasta `web`) | Cloudflare Pages, Vercel ou Netlify Drop | grátis |
| E-mails | Resend | grátis até 3.000 e-mails/mês |
| Pagamentos (Pix e cartão) | Mercado Pago | só a taxa de cada pagamento |
| Vídeo | Daily.co | grátis até 10.000 minutos/mês |

> Se você já rodou o `schema.sql` antes, rode de novo: ele só acrescenta o que falta, sem apagar dados.

> O app já funciona só com o Supabase e o Resend. Mercado Pago e Daily.co podem ser ligados depois: sem o Mercado Pago, os pagamentos são marcados à mão; sem o Daily, a sala usa o Jitsi Meet gratuito.

---

## Passo 1 — Criar o projeto no Supabase

1. Crie uma conta em **supabase.com** e clique em **New project**.
2. Em **Region**, escolha **South America (São Paulo)**. Anote a senha do banco.
3. Quando o projeto abrir, vá em **Project Settings → API** e copie:
   - **Project URL** (ex.: `https://abcd1234.supabase.co`)
   - a chave **anon public**

## Passo 2 — Criar o banco de dados

1. No Supabase, abra **SQL Editor → New query**.
2. Abra o arquivo `supabase/schema.sql`, copie tudo e cole.
3. **Antes de rodar**, troque `email.da.psicologa@exemplo.com` pelo e-mail da psicóloga. Só esse e-mail vira a dona do sistema.
4. Clique em **Run**. Deve aparecer "Success".

## Passo 3 — E-mails de acesso (obrigatório)

O e-mail padrão do Supabase só envia para a própria equipe do projeto. Para os pacientes receberem o link de acesso, ligue o Resend:

1. Crie uma conta em **resend.com**.
2. Em **Domains**, adicione o domínio do consultório e siga as instruções de DNS.
   - Sem domínio próprio, o Resend só envia para o seu próprio e-mail. Isso serve para testar, não para pacientes.
3. Em **API Keys**, crie uma chave e guarde.
4. No Supabase, vá em **Authentication → Emails → SMTP Settings**, ative **Custom SMTP** e preencha:
   - Host `smtp.resend.com` · Port `465` · Username `resend` · Password = a chave do Resend
   - Sender email: `contato@seudominio.com.br` · Sender name: nome do consultório
5. Em **Authentication → Emails → Templates**, troque os modelos **Magic Link** e **Confirm signup** por este texto em português:
   - Assunto: `Seu link de acesso`
   - Corpo: `<h2>Olá!</h2><p>Toque no botão para entrar no portal do consultório.</p><p><a href="{{ .ConfirmationURL }}" style="background:#9b87f5;color:#fff;padding:12px 22px;border-radius:999px;text-decoration:none;font-weight:700">Entrar</a></p><p>Se você não pediu este acesso, ignore este e-mail.</p>`
6. Em **Authentication → URL Configuration**:
   - **Site URL**: o endereço onde o app vai ficar (passo 6; dá para voltar e ajustar depois)
   - **Redirect URLs**: adicione o mesmo endereço

## Passo 4 — Publicar as funções do servidor

São 8 funções, e cada uma está em `supabase/functions/<nome>/index.ts`. No Supabase:

1. Abra **Edge Functions → Deploy a new function → Via Editor**.
2. Dê **exatamente** o nome da pasta: `pagamento`, `pix`, `mp-webhook`, `sala`, `notificar`, `lembretes`, `ics` e `google`.
3. Apague o código de exemplo, cole o conteúdo do `index.ts` correspondente e clique em **Deploy**.
4. Em quatro delas, desligue a verificação de login: abra a função → **Settings** → desligue **Enforce JWT Verification**.
   - `mp-webhook` (o Mercado Pago chama sem login)
   - `lembretes` (protegida pelo CRON_SECRET)
   - `ics` (protegida por um link secreto)
   - `google` (o Google devolve a pessoa para cá depois que ela autoriza)

Quem preferir o terminal pode publicar tudo com `npx supabase functions deploy`. O arquivo `supabase/config.toml` já desliga o JWT nas quatro.

## Passo 5 — Chaves e segredos

No Supabase, abra **Edge Functions → Secrets** e adicione:

| Nome | Valor |
|---|---|
| `RESEND_API_KEY` | a chave do Resend |
| `EMAIL_FROM` | `Consultório Fulana <contato@seudominio.com.br>` |
| `APP_URL` | o endereço do app (passo 6), sem barra no final |
| `CRON_SECRET` | uma senha longa inventada por você (ex.: 40 letras e números) |
| `MP_ACCESS_TOKEN` | Access Token de produção do Mercado Pago (passo 7) |
| `MP_WEBHOOK_SECRET` | assinatura secreta do webhook do Mercado Pago (passo 7) |
| `DAILY_API_KEY` | chave da API do Daily.co (passo 8) |
| `DAILY_DOMAIN` | o subdomínio do Daily (ex.: `consultoriofulana`) |

Para ligar os lembretes automáticos (a cada 15 minutos), rode no **SQL Editor** trocando os dois valores:

```sql
create extension if not exists pg_cron;
create extension if not exists pg_net;
select cron.schedule('lembretes-consultorio', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://SEU-PROJETO.supabase.co/functions/v1/lembretes',
    headers := jsonb_build_object('Content-Type','application/json','x-cron-secret','O-MESMO-CRON_SECRET'),
    body := '{}'::jsonb)
$$);
```

## Passo 6 — Colocar o site no ar

1. Abra `web/config.js` e preencha `SUPABASE_URL` e `SUPABASE_ANON_KEY` com os dados do passo 1.
2. Publique a pasta `web` inteira. Qualquer uma destas opções grátis serve:
   - **Cloudflare Pages:** dash.cloudflare.com → Workers & Pages → Create → Pages → **Upload assets** → arraste a pasta `web`.
   - **Vercel:** vercel.com → Add New → Project → arraste a pasta.
   - **Netlify Drop:** app.netlify.com/drop → arraste a pasta. Não usa créditos de IA.
3. Copie o endereço gerado (ex.: `https://consultorio.pages.dev`) e use-o em:
   - **APP_URL** (passo 5)
   - **Site URL** e **Redirect URLs** (passo 3)
   - o campo "Endereço do app" em Ajustes, dentro do app
4. Opcional: ligue um domínio próprio (ex.: `app.consultoriofulana.com.br`) no painel da hospedagem.

## Passo 7 — Mercado Pago

1. Acesse **mercadopago.com.br/developers → Suas integrações → Criar aplicação**. Escolha "Pagamentos online" e "Checkout Pro".
2. Em **Credenciais de produção**, copie o **Access Token** para `MP_ACCESS_TOKEN`.
   - Para testar antes, use primeiro as credenciais de teste.
3. Em **Webhooks → Configurar notificações**:
   - URL: `https://SEU-PROJETO.supabase.co/functions/v1/mp-webhook`
   - Evento: **Pagamentos**
   - Salve e copie a **assinatura secreta** para `MP_WEBHOOK_SECRET`.

**Pix com QR Code:** para o Mercado Pago gerar Pix, a conta dele precisa ter uma chave Pix cadastrada (no app do Mercado Pago: Seu perfil → Pix → Cadastrar chave). Cada cobrança Pix gera um QR Code e um código copia e cola que ficam salvos na tela de Pagamentos do paciente. Sem o Mercado Pago ligado, o app gera o Pix pela chave cadastrada em Ajustes (chave, nome e cidade do recebedor); nesse caso a psicóloga confirma o pagamento à mão.

Quando o paciente paga (Pix ou cartão), o Mercado Pago avisa o servidor. A sessão vira "paga", a sala de vídeo é liberada e o paciente recebe o e-mail de confirmação.

## Passo 8 — Google Meet (sala de vídeo)

É o padrão do app. Cada sessão online paga ganha um link próprio do Google Meet, criado na conta Google da psicóloga. O evento entra sozinho no Google Agenda dela e o paciente recebe o convite do Google. No plano grátis do Google, chamadas de duas pessoas podem durar até 24 horas.

Configuração (uma vez só, uns 15 minutos):

1. Entre em **console.cloud.google.com** com a conta Google da psicóloga e crie um projeto (ex.: `paz-na-psicologia`).
2. Em **APIs e serviços → Biblioteca**, ative a **Google Calendar API**.
3. Em **APIs e serviços → Tela de consentimento OAuth** (ou **Google Auth Platform**):
   - tipo **Externo**, nome do app "Paz na Psicologia", e-mail de suporte dela;
   - em **Público-alvo**, clique em **Publicar app** (colocar "Em produção").
   > Importante: se o app ficar "Em teste", o Google desconecta a conta a cada 7 dias. Em produção ele não pede verificação para uso próprio; só mostra o aviso "app não verificado" na hora de conectar. Aí é só clicar em **Avançado → Acessar**.
4. Em **Credenciais → Criar credenciais → ID do cliente OAuth**:
   - tipo **Aplicativo da Web**;
   - em **URIs de redirecionamento autorizados**, coloque `https://SEU-PROJETO.supabase.co/functions/v1/google`.
5. Copie o **ID do cliente** para o segredo `GOOGLE_CLIENT_ID` e a **Chave secreta** para `GOOGLE_CLIENT_SECRET` (Supabase → Edge Functions → Secrets).
6. No app, entre como psicóloga, vá em **Ajustes → Videochamada → Conectar Google** e autorize.

Como fica amarrado ao pagamento:

- O link do Meet só é criado quando a sessão é paga (ou marcada como isenta). Antes disso, ele não existe.
- Os links ficam numa tabela que nem o paciente nem a secretária conseguem ler. O paciente só recebe o link pelo app, na hora da sessão, ou pelo convite do Google depois de pagar.
- Se a sessão for cancelada ou remarcada, o evento do Google Agenda é apagado ou movido sozinho em até 15 minutos (pela função `lembretes`).
- Quem não foi convidado e tentar entrar pelo link cai no "Pedir para participar", e a psicóloga decide se aceita.

## Passo 8b — Daily.co (opcional, sala dentro do app)

Só se preferir a chamada dentro do próprio app em vez do Meet (escolha em **Ajustes → Videochamada**).

1. Crie uma conta em **daily.co**. O subdomínio escolhido (ex.: `consultoriofulana`) vai em `DAILY_DOMAIN`.
2. Em **Developers → API keys**, copie a chave para `DAILY_API_KEY`.

Cada sessão ganha uma sala privada própria dentro do app:

- **Psicóloga:** entra a qualquer momento.
- **Paciente:** entra só se a sessão estiver paga (ou marcada como isenta) e a partir de 15 minutos antes do horário.

## Passo 9 — Primeiro acesso

1. Abra o endereço do app e digite o e-mail da psicóloga (o mesmo do passo 2). Toque no link que chegar.
2. Em **Ajustes**, preencha:
   - nome, CRP, CPF, cidade e Pix
   - os horários livres para os pacientes agendarem
   - a política de cancelamento
3. Ainda em **Ajustes**, confira a seção **Integrações**: tudo deve aparecer como "ativo".
4. Ainda em **Ajustes**, defina o **prazo para pagar** (padrão: 24 horas antes da sessão). Quando o paciente reserva pelo portal e não paga até esse prazo, o horário volta a ficar livre sozinho e vocês dois recebem um e-mail. O paciente só vê horários que ainda dão tempo de pagar, e não consegue segurar mais de 2 reservas sem pagamento.
5. Cadastre um paciente **com e-mail** e toque em **Convidar para o portal**. Ele recebe o link e entra sem senha.
6. Para a secretária: **Ajustes → Equipe → Convidar**.
7. Para ver a agenda no Google Agenda: **Ajustes → Sincronizar** → copie o link → Google Agenda → Outras agendas → **+** → **Do URL**.

---

## Tela de entrada

A primeira tela pergunta se a pessoa é **psicóloga** (ou da equipe) ou **paciente**. O lado direito tem um fundo em movimento com frases que vão trocando. Para mudar as frases, edite a lista `FRASES` no começo da parte de login do arquivo `web/app.js`.

## Instalar como aplicativo

O app já é instalável (PWA): ganha ícone na tela, abre em tela cheia e funciona no iPhone, Android e computador.

- **Android / Chrome no computador:** abra o endereço do app e toque em **Instalar o app** (no menu lateral ou no aviso que aparece no celular).
- **iPhone / iPad:** abra no **Safari** → botão **Compartilhar** → **Adicionar à Tela de Início**.

Para publicar nas lojas depois, o caminho mais simples é o site **pwabuilder.com**: cole o endereço do app e ele gera os pacotes para Google Play (conta de desenvolvedor: US$ 25, pagamento único) e App Store (US$ 99 por ano).

## Como funciona a segurança

- **Login:** sem senha, só por link no e-mail. Só entra quem foi cadastrado. E-mails desconhecidos são recusados no servidor.
- **Separação de acesso:** feita no próprio banco de dados, com regras por linha.
  - O paciente só enxerga o que é dele.
  - A secretária nunca recebe prontuário, anamnese, humor, escalas nem documentos clínicos.
- **Prontuário:** não pode ser apagado de verdade. Edições e exclusões ficam no histórico, como exige o CFP.
- **Auditoria:** cada abertura de prontuário fica registrada (Ajustes → Últimos acessos).
- **E-mails:** não levam nenhuma informação clínica, só links para o portal.
- **Backup:** em Ajustes → Exportar todos os dados.

## Observação sobre o plano grátis do Supabase

Projetos grátis que ficam uma semana sem uso podem ser pausados, e aí é só reativar no painel. Com pacientes em atendimento isso raramente acontece. Para uso profissional contínuo, o plano Pro (cerca de US$ 25/mês) evita pausas e inclui backups diários automáticos.

## Situação atual (projeto da Agda)

- Projeto Supabase: `paz-na-psicologia` (São Paulo), na conta paznapsicologia@gmail.com.
- Site oficial: https://app.paznapsicologia.com.br (pasta `docs/` do repositório `consultorio`).
- Funções publicadas: pix, sala, ics, notificar, lembretes. Faltam `pagamento`, `mp-webhook` e `google` (entram junto com Mercado Pago e Google Meet).
- Lembretes: rodam a cada 15 minutos pelo `pg_cron`. A chave fica na tabela protegida `cron_key` (não precisa do segredo CRON_SECRET).
- Ainda falta: Resend (e-mails para pacientes), Mercado Pago (confirmação automática do Pix) e Google Meet.

## Atualização de 09/12/2026
- App oficial publicado com a versão nova (menu lateral, Agendamentos, área do paciente mínima, pedidos em cartões, perfil com foto e cor).
- Banco: aplicado o bloco "Perfil do paciente" (colunas foto/cor e função set_my_profile).
- Funções no Supabase (todas com "Verify JWT with legacy secret" desligado): pagamento, mp-webhook, google, wa-webhook, notificar, lembretes, sala, pix, ics.
  As versões instaladas de mp-webhook, google, notificar, lembretes e sala são enxutas (só os trechos que cada uma usa) e
  podem diferir levemente do build/ desta pasta; o comportamento é o mesmo. Paciente nunca recebe convite do Google;
  o link da sala sai só pelo app, 15 min antes e com pagamento confirmado. Sem Google conectado, a sala usa Jitsi (paz-<uuid>).
- Auth: Site URL https://app.paznapsicologia.com.br e redirect https://app.paznapsicologia.com.br/**.
- Banco do app oficial está vazio (0 pacientes, 0 sessões, 0 perfis).

## Plataforma para várias psicólogas (atualização de 09/12/2026, tarde)

**Como o dinheiro anda**
- Cada psicóloga recebe as sessões direto na conta dela: Mercado Pago dela (Ajustes → Mercado Pago) ou confirmação manual ("Confirmar recebimento"), que libera a sala.
- A plataforma cobra R$ 19,90/mês de cada psicóloga, com 30 dias grátis. Por enquanto o administrador registra o pagamento à mão ("Registrar mês pago"). A Agda é isenta.

**Administração** (e-mail arilson.sbjunior@gmail.com, tabela `plataforma_admins`)
- Entra pelo mesmo app e cai direto em "Plataforma". Não vê pacientes nem prontuários.
- Uma aba por software (tabela `produtos`; hoje só "Gestão Psicoterapia"). Dentro: Visão geral (MRR, conversão do teste, churn, ticket médio, LTV, uso, gráficos de 12 meses), Pedidos de cadastro, Consultórios e Contatos.

**Cadastro de psicóloga e termos**
- Função `cadastro-psi` (JWT desligado): aprova na hora quando o CRP começa com a região do estado e tem 4 a 6 números depois da barra. CRP repetido em outro cadastro fica esperando o administrador.
- A aprovação automática pode ser desligada no painel ("Pedidos de cadastro").
- Termos de Uso (`termos.html`) e Política de Privacidade (`privacidade.html`): aceite obrigatório no cadastro e no primeiro acesso de qualquer pessoa (versão em `plataforma_config.termos_versao`; trocar a versão pede novo aceite).
- Opcional no futuro: com o segredo `INFOSIMPLES_TOKEN`, a função também confirma no Conselho se o CRP está ativo.

**Banco** — arquivos aplicados, nesta ordem: `multi.sql`, `assinatura.sql`, `plataforma.sql`, `termos.sql`.

**Funções** — todas são montadas a partir de `supabase/fn2` (`montar.sh` gera `fn2/saida/`) e separam tudo por consultório (`clinica_id`). O teste dos lembretes retornou `consultorios: 1`.

**Para o dono configurar**
- Resend (e-mails), Google OAuth (Meet de cada psicóloga), WhatsApp Business.
- Cobrança automática dos R$ 19,90 (Mercado Pago na conta do dono) quando o CNPJ estiver pronto.
- Revisão dos termos por um advogado e do enquadramento fiscal por um contador.

## Mensalidade automática (09/12/2026, noite)
- Conta Mercado Pago da plataforma: aplicação "Paz na Psicologia" (Assinaturas), credenciais de produção ativas.
- Segredo no Supabase: `MP_PLATAFORMA_TOKEN` (Access Token da plataforma). Não confundir com o Mercado Pago de cada psicóloga.
- Função `assinatura` (JWT desligado): cria a assinatura mensal (preapproval) começando no fim do período grátis, cancela e recebe os avisos.
- Webhook (modo produção, evento "Planos e assinaturas"): https://tjdcaszwgmflmmaiedaj.supabase.co/functions/v1/assinatura
- Cada cobrança aprovada estende `pago_ate` em 1 mês e entra em `mensalidades` (forma mercadopago). Os avisos são conferidos direto na API do Mercado Pago.
- Acesso da psicóloga (e da equipe) fica pausado com mais de 5 dias de atraso; pacientes e dados ficam guardados.

## E-mails, backup e domínio (09/12/2026, noite)
- Resend: domínio paznapsicologia.com.br verificado (região São Paulo). Segredos `RESEND_API_KEY` e `EMAIL_FROM` (nao-responda@paznapsicologia.com.br) no Supabase; login do Supabase Auth envia pelo SMTP do Resend (smtp.resend.com:465, usuário resend).
- Recebimento: ImprovMX. contato@paznapsicologia.com.br → e-mail do administrador; qualquer outro endereço → Gmail do consultório. MX mx1/mx2.improvmx.com e SPF no Registro.br.
- Backup: rotina "Backup semanal do banco" (domingo de madrugada), cópia criptografada com `BACKUP_SENHA`, guardada 90 dias em Actions. Segredo `SUPABASE_DB_SENHA` = senha do banco.
- Rotina "Manter banco ativo": consulta diária para o plano grátis não pausar.
- Pendente: app do Google (Meet) com a conta do consultório.
