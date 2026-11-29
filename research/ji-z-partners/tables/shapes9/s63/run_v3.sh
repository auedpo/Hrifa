#!/bin/bash
set -u
B="$HOME/zruns/s63_opt/typeflats-rs/target/release/typeflats-rs"
D="$HOME/zruns/s63_opt"
PY="$HOME/tfenv/bin/python"
export PYTHONPATH="$HOME/pylib:$HOME/zruns/s6_2026-11-27:$HOME/zruns/s63_opt"
CAT="$HOME/zruns/s6_2026-11-27/shapes_catalog.json"

{
  echo "=== BUILD v3 ==="
  cd "$D/typeflats-rs"
  ~/.cargo/bin/cargo build --release --features mimalloc
  BUILD_EC=$?
  echo "BUILD_EC=$BUILD_EC"
  if [ "$BUILD_EC" -ne 0 ]; then
    echo "BUILD_FAILED"
    exit 1
  fi

  echo ""
  echo "=== k=5 v3 ==="
  "$B" 5 --single --f2-rat --check-f2-rat --inertia-stats
  echo "k5_v3_ec=$?"

  echo ""
  echo "=== k=6 v3 ==="
  "$B" 6 --min-dim 2 --fast --canon2 --f2-rat --check-f2-rat --inertia-stats --out "$D/k6_v3.json"
  echo "k6_v3_ec=$?"
  "$PY" "$D/s63_verify.py" check --json "$D/k6_v3.json" --catalog "$CAT" --k 6 --expect "type 1"
  echo "k6_verify_ec=$?"

  echo ""
  echo "=== k=7 v3 ==="
  "$B" 7 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --inertia-stats --out "$D/k7_v3.json"
  echo "k7_v3_ec=$?"
  "$PY" "$D/s63_verify.py" check --json "$D/k7_v3.json" --catalog "$CAT" --k 7 --expect "type 19"
  echo "k7_verify_ec=$?"

  echo ""
  echo "=== k=8 v3 (300s cap) START $(date) ==="
  timeout 300 "$B" 8 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --inertia-stats --out "$D/k8_v3.json"
  K8_EC=$?
  echo "k8_v3 exit=$K8_EC at $(date)"
  if [ "$K8_EC" -eq 0 ]; then
    "$PY" "$D/s63_verify.py" check --json "$D/k8_v3.json" --catalog "$CAT" --k 8 --expect "type 91,type 94,s1,c3"
    echo "k8_verify_ec=$?"
  fi

  echo ""
  echo "=== k9_bench20 v3 (180s cap) START $(date) ==="
  rm -rf "$D/k9_bench20_v3"
  mkdir -p "$D/k9_bench20_v3/state"
  cp "$D/k9_bench20/state/frontier.txt" "$D/k9_bench20_v3/state/frontier.txt"
  timeout 180 "$B" 9 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --inertia-stats --state "$D/k9_bench20_v3/state" --out "$D/k9_bench20_v3.json"
  K9B_EC=$?
  echo "k9_bench20_v3 exit=$K9B_EC at $(date)"
  if [ "$K9B_EC" -eq 0 ]; then
    "$PY" "$D/s63_verify.py" check --json "$D/k9_bench20_v3.json" --catalog "$CAT" --k 9
    echo "k9_verify_ec=$?"
  fi

  echo "ALL_DONE_V3"
} > "$D/v3_run.log.txt" 2>&1
