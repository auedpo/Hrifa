#!/usr/bin/env python3
"""s63_verify.py (2026-11-28): Verify typeflats-rs JSON outputs against catalog & build k9_bench20.

Usage (VM):
  Check shapes JSON:
    PYTHONPATH=~/pylib:~/zruns/s6_2026-11-27 ~/tfenv/bin/python s63_verify.py check \
        --json out.json --catalog shapes_catalog.json --k 8 --expect "type 91,type 94,s1,c3"

  Make k9_bench20 (9 done dim=8 flats from pilot100 + 11 nonzero dim=9 flats from types9d2):
    ~/tfenv/bin/python s63_verify.py make-bench \
        --state-dir ~/zruns/types9d2/state \
        --pilot-done ~/zruns/k9d2_pilot100/state/done.txt \
        --pilot-idx ~/zruns/k9d2_pilot100/indices.json \
        --out-dir ~/zruns/s63_opt/k9_bench20
"""
import argparse
import json
import os
from tworow_classify import prep_pattern
from pilot_t_check import fast_image_mdim


def cmd_check(args):
    data = json.load(open(args.json))
    cat = json.load(open(args.catalog))
    known = [
        (s["name"], prep_pattern(s["P"], s["Q"]))
        for s in cat
        if s["k"] == args.k and s.get("dim", 2) >= 2
    ]
    found = []
    unmatched = 0
    for idx, t in enumerate(data["types"]):
        P = [tuple(int(x) for x in pt) for pt in t["P"]]
        Q = [tuple(int(x) for x in qt) for qt in t["Q"]]
        hit = None
        for name, prep in known:
            if fast_image_mdim(prep, P, Q):
                hit = name
                break
        if hit:
            found.append(hit)
        else:
            unmatched += 1
            print(f"  UNMATCHED class #{idx}: dim={t['dim']}")
    print(f"JSON {args.json}: complete={data.get('complete')} nodes={data.get('nodes'):,} classes={len(data['types'])} matched={found} unmatched={unmatched}")
    if args.expect:
        exp = set(x.strip() for x in args.expect.split(",") if x.strip())
        missing = exp - set(found)
        extra = set(found) - exp
        assert not missing and not extra and unmatched == 0, f"Mismatch! missing={missing} extra={extra} unmatched={unmatched}"


def cmd_make_bench(args):
    with open(os.path.join(args.state_dir, "frontier.txt")) as f:
        front = [l.rstrip("\n") for l in f if l.strip()]

    pmeta = json.load(open(args.pilot_idx))["items"]
    pilot_map = {it["sample_idx"]: it["orig_idx"] for it in pmeta}

    done9_from_pilot = []
    with open(args.pilot_done) as f:
        for line in f:
            parts = line.strip().split(" ")
            if len(parts) == 4 and parts[0] == "D":
                si = int(parts[1])
                done9_from_pilot.append((pilot_map[si], int(parts[2]), "dim8_pilot"))

    # Collect 11 nonzero dim=9 done flats from original types9d2/state/done.txt (~50M-150M total baseline)
    done_orig = []
    with open(os.path.join(args.state_dir, "done.txt")) as f:
        for line in f:
            parts = line.strip().split(" ")
            if len(parts) == 4 and parts[0] == "D":
                idx = int(parts[1])
                nodes = int(parts[2])
                if nodes > 1000 and idx not in {x[0] for x in done9_from_pilot}:
                    done_orig.append((idx, nodes, "dim9_orig"))

    # Pick 11 spread across medium-to-heavy (include 3752 and 1890 if present, plus 9 evenly spaced)
    by_idx = {idx: (idx, nodes, tag) for idx, nodes, tag in done_orig}
    chosen_orig = []
    for must in (3752, 1890):
        if must in by_idx:
            chosen_orig.append(by_idx[must])
    done_orig_sorted = sorted(done_orig, key=lambda x: x[1])
    step = max(1, len(done_orig_sorted) // 10)
    for k in range(0, len(done_orig_sorted), step):
        cand = done_orig_sorted[k]
        if cand[0] not in {x[0] for x in chosen_orig}:
            chosen_orig.append(cand)
        if len(chosen_orig) >= 11:
            break

    bench = done9_from_pilot + chosen_orig[:11]
    os.makedirs(os.path.join(args.out_dir, "state"), exist_ok=True)
    with open(os.path.join(args.out_dir, "state", "frontier.txt"), "w") as f:
        for orig_idx, _, _ in bench:
            f.write(front[orig_idx] + "\n")

    info = {
        "count": len(bench),
        "baseline_total_nodes": sum(x[1] for x in bench),
        "baseline_dim8_nodes": sum(x[1] for x in done9_from_pilot),
        "baseline_dim9_nodes": sum(x[1] for x in chosen_orig[:11]),
        "items": [{"bench_idx": i, "orig_idx": x[0], "baseline_nodes": x[1], "tag": x[2]} for i, x in enumerate(bench)],
    }
    with open(os.path.join(args.out_dir, "bench_meta.json"), "w") as f:
        json.dump(info, f, indent=2)
    print(f"Created k9_bench20: {len(bench)} flats (baseline nodes={info['baseline_total_nodes']:,}: dim8={info['baseline_dim8_nodes']:,}, dim9={info['baseline_dim9_nodes']:,})")


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)
    pc = sub.add_parser("check")
    pc.add_argument("--json", required=True)
    pc.add_argument("--catalog", required=True)
    pc.add_argument("--k", type=int, required=True)
    pc.add_argument("--expect", default="")

    pm = sub.add_parser("make-bench")
    pm.add_argument("--state-dir", required=True)
    pm.add_argument("--pilot-done", required=True)
    pm.add_argument("--pilot-idx", required=True)
    pm.add_argument("--out-dir", required=True)

    args = ap.parse_args()
    if args.cmd == "check":
        cmd_check(args)
    else:
        cmd_make_bench(args)


if __name__ == "__main__":
    main()
