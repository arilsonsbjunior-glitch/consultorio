# Consultório — Paz na Psicologia

App de gestão do consultório e portal do paciente, publicado em **https://app.paznapsicologia.com.br**.

## Onde fica cada coisa

| Pasta | O que é |
|---|---|
| `docs/` | **O que está no ar** no endereço do app. Editou aqui e salvou, o site atualiza em 1–2 minutos. |
| `oficial/web/` | Versão oficial do app (com login, pagamentos e e-mails de verdade). Vai para `docs/` quando o Supabase estiver configurado. |
| `oficial/supabase/` | Banco de dados e funções do servidor (Pix, cartão, sala de vídeo, lembretes, agenda). |
| `oficial/LEIAME.md` | Guia completo de instalação da versão oficial. |

Hoje o endereço mostra a **versão de teste**: entra direto, sem senha, com dados de exemplo e pagamento simulado.

## Mudanças rápidas (direto pelo site do GitHub)

- **Frases da tela de entrada:** `docs/app.js`, lista `FRASES` (também em `oficial/web/app.js`).
- **Cores:** `docs/app.css`, primeiras linhas (`--ac`, `--grad`...).
- **Nome, Pix, horários, prazos:** pela tela **Ajustes**, dentro do app (versão oficial).

Para editar: abra o arquivo aqui no GitHub → ícone de lápis → altere → **Commit changes**.

Nunca coloque senhas ou chaves secretas nestes arquivos (repositório público). Elas ficam no painel do Supabase.
