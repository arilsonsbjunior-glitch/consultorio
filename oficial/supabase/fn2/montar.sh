#!/bin/bash
# Monta cada função a partir das partes (só o que cada uma usa) em saida/<nome>.ts
cd "$(dirname "$0")"; mkdir -p saida
monta() { n=$1; shift; { for p in "$@"; do cat partes/$p.ts; done; cat corpo/$n.ts; } > saida/$n.ts; }
monta pagamento  base who fmt email mp
monta pix        base who fmt mp
monta mp-webhook base fmt email mp google wa
monta notificar  base who fmt email mp google wa
monta sala       base who fmt google
monta google     base who fmt google gsync
monta lembretes  base fmt email google gsync wa
monta wa-webhook base fmt email wa watexto
monta ics        base
