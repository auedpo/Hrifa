#!/bin/bash
set -u
B="$HOME/zruns/s63_opt/typeflats-rs/target/release/typeflats-rs"
D="$HOME/zruns/s63_opt"
PY="$HOME/tfenv/bin/python"
export PYTHONPATH="$HOME/pylib:$HOME/zruns/s6_2026-11-27:$HOME/zruns/s63_opt"
CAT="$HOME/zruns/s6_2026-11-27/shapes_catalog.json"

{
  echo "=== BUILD v2 ==="
  cd "$D/typeflats-rs"
  ~/.cargo/bin/cargo build --release --features mimalloc

  echo ""
  echo "=== k=6 v2 ==="
  "$B" 6 --min-dim 2 --fast --canon2 --f2-rat --check-f2-rat --inertia-stats --out "$D/k6_v2.json"
  "$PY" "$D/s63_verify.py" check --json "$D/k6_v2.json" --catalog "$CAT" --k 6 --expect "type 1"

  echo ""
  echo "=== k=7 v2 ==="
  "$B" 7 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --inertia-stats --out "$D/k7_v2.json"
  "$PY" "$D/s63_verify.py" check --json "$D/k7_v2.json" --catalog "$CAT" --k 7 --expect "type 19"

  echo ""
  echo "=== k=8 v2 (300s cap) START $(date) ==="
  timeout 300 "$B" 8 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --inertia-stats --out "$D/k8_v2.json"
  K8_EC=$?
  echo "k8_v2 exit=$K8_EC at $(date)"
  if [ "$K8_EC" -eq 0 ]; then
    "$PY" "$D/s63_verify.py" check --json "$D/k8_v2.json" --catalog "$CAT" --k 8 --expect "type 91,type 94,s1,c3"
  fi

  echo ""
  echo "=== k9_bench20 v2 (180s cap) START $(date) ==="
  rm -rf "$D/k9_bench20_v2"
  mkdir -p "$D/k9_bench20_v2/state"
  cp "$D/k9_bench20/state/frontier.txt" "$D/k9_bench20_v2/state/frontier.txt"
  timeout 180 "$B" 9 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --inertia-stats --state "$D/k9_bench20_v2/state" --out "$D/k9_bench20_v2.json"
  K9B_EC=$?
  echo "k9_bench20_v2 exit=$K9B_EC at $(date)"
  if [ "$K9B_EC" -eq 0 ]; then
    "$PY" "$D/s63_verify.py" check --json "$D/k9_bench20_v2.json" --catalog "$CAT" --k 9
  fi

  echo "ALL_DONE_V2"
} > "$D/v2_run.log.txt" 2>&1
