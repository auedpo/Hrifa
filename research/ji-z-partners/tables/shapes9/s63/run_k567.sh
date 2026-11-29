#!/bin/bash
set -e
B="$HOME/zruns/s63_opt/typeflats-rs/target/release/typeflats-rs"
D="$HOME/zruns/s63_opt"
PY="$HOME/tfenv/bin/python"
export PYTHONPATH="$HOME/pylib:$HOME/zruns/s6_2026-11-27:$HOME/zruns/s63_opt"
CAT="$HOME/zruns/s6_2026-11-27/shapes_catalog.json"

{
  echo "=== k=5 --single --f2-rat --check-f2-rat ==="
  "$B" 5 --single --f2-rat --check-f2-rat --inertia-stats

  echo ""
  echo "=== k=6 BASE ==="
  "$B" 6 --min-dim 2 --fast --canon2 --out "$D/k6_base.json"

  echo ""
  echo "=== k=6 F2-RAT ==="
  "$B" 6 --min-dim 2 --fast --canon2 --f2-rat --check-f2-rat --inertia-stats --out "$D/k6_f2rat.json"
  "$PY" "$D/s63_verify.py" check --json "$D/k6_base.json" --catalog "$CAT" --k 6 --expect "type 1"
  "$PY" "$D/s63_verify.py" check --json "$D/k6_f2rat.json" --catalog "$CAT" --k 6 --expect "type 1"

  echo ""
  echo "=== k=7 BASE ==="
  "$B" 7 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --out "$D/k7_base.json"

  echo ""
  echo "=== k=7 F2-RAT ==="
  "$B" 7 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --inertia-stats --out "$D/k7_f2rat.json"

  echo ""
  echo "=== k=7 F2-RAT + F4(3) ==="
  "$B" 7 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --f4 3 --inertia-stats --out "$D/k7_f2rat_f4_3.json"

  echo ""
  echo "=== k=7 F2-RAT + F4(4) ==="
  "$B" 7 --min-dim 2 --threads 48 --fast --canon2 --dedup-min-dim 5 --f2-rat --f4 4 --inertia-stats --out "$D/k7_f2rat_f4_4.json"

  "$PY" "$D/s63_verify.py" check --json "$D/k7_base.json" --catalog "$CAT" --k 7 --expect "type 19"
  "$PY" "$D/s63_verify.py" check --json "$D/k7_f2rat.json" --catalog "$CAT" --k 7 --expect "type 19"
  "$PY" "$D/s63_verify.py" check --json "$D/k7_f2rat_f4_3.json" --catalog "$CAT" --k 7 --expect "type 19"
  "$PY" "$D/s63_verify.py" check --json "$D/k7_f2rat_f4_4.json" --catalog "$CAT" --k 7 --expect "type 19"
} > "$D/k567_verify.log.txt" 2>&1

cat "$D/k567_verify.log.txt"
