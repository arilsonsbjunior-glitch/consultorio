#!/bin/bash
# Monta cada função: blocos da linha "// usa:" + código da função
cd "$(dirname "$0")"
for f in fn/*.ts; do
  n=$(basename $f .ts); mkdir -p ../supabase/functions/$n
  usa=$(head -1 $f | sed -n 's#^// usa:##p')
  { cat blocks/base.ts; for b in $usa; do cat blocks/$b.ts; done; tail -n +2 $f; } > ../supabase/functions/$n/index.ts
done
