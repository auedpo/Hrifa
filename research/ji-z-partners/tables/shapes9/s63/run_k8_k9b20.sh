#!/bin/bash
set -u
B="$HOME/zruns/s63_opt/typeflats-rs/target/release/typeflats-rs"
D="$HOME/zruns/s63_opt"
PY="$HOME/tfenv/bin/python"
export PYTHONPATH="$HOME/pylib:$HOME/zruns/s6_2026-11-27:$HOME/zruns/s63_opt"
CAT="$HOME/zruns/s6_2026-11-27/shapes_catalog.json"

{
  echo "=== k=8 F2-RAT (5 min cap) START $(date) ==="
  timeout 300 "$B" 8 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --inertia-stats --out "$D/k8_f2rat.json"
  K8_EC=$?
  echo "k8 exit=$K8_EC at $(date)"
  if [ "$K8_EC" -eq 0 ]; then
    "$PY" "$D/s63_verify.py" check --json "$D/k8_f2rat.json" --catalog "$CAT" --k 8 --expect "type 91,type 94,s1,c3"
  fi

  echo ""
  echo "=== k9_bench20 F2-RAT (5 min cap) START $(date) ==="
  timeout 300 "$B" 9 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --inertia-stats --state "$D/k9_bench20/state" --out "$D/k9_bench20_f2rat.json"
  K9B_EC=$?
  echo "k9_bench20 exit=$K9B_EC at $(date)"
  if [ "$K9B_EC" -eq 0 ]; then
    "$PY" "$D/s63_verify.py" check --json "$D/k9_bench20_f2rat.json" --catalog "$CAT" --k 9
  fi
  echo "ALL_DONE_S63"
} > "$D/k8_k9b20.log.txt" 2>&1
