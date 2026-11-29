#!/usr/bin/env python3
"""k9d2_frontier_diag.py (2026-11-28): §6.3c unbiased 1% frontier cost diagnostic for k=9 min-dim 2.

NEVER modifies ~/zruns/types9d2/state (strictly read-only access).

Subcommands:
  inspect: Scan frontier.txt and done.txt, report dimension/node statistics, and create
           isolated pilot (100 flats) and 1% sample (2,000 flats) state directories.
  analyze: Analyze completed sample done.txt + run.log + summary.json: compute bootstrap
           95% CIs for full-run nodes/hours/cost, dedup overlap comparison, dim/decile
           cost attribution, and check whether any NEW 9-note shape appeared.

Usage (VM):
    PYTHONPATH=~/pylib:~/zruns/s6_2026-11-27 ~/tfenv/bin/python k9d2_frontier_diag.py inspect \
        --state-dir ~/zruns/types9d2/state \
        --pilot-dir ~/zruns/k9d2_pilot100 \
        --sample-dir ~/zruns/k9d2_sample1pct \
        --out ~/zruns/k9d2_inspect.json

    PYTHONPATH=~/pylib:~/zruns/s6_2026-11-27 ~/tfenv/bin/python k9d2_frontier_diag.py analyze \
        --run-dir ~/zruns/k9d2_sample1pct \
        --indices ~/zruns/k9d2_sample1pct/indices.json \
        --summary ~/zruns/k9d2_sample1pct/summary.json \
        --catalog shapes_catalog.json \
        --out ~/zruns/k9d2_sample1pct/analysis.json
"""
import argparse
import collections
import json
import math
import os
import random
import re
import statistics
import sys
import time

from tworow_classify import prep_pattern, fast_image, prime_form, m_bound
import factor_struct


def quantiles(vals):
    if not vals:
        return {}
    s = sorted(vals)
    n = len(s)
    def pct(p):
        idx = min(n - 1, max(0, int(round(p * (n - 1)))))
        return s[idx]
    return {
        "count": n,
        "min": s[0],
        "p10": pct(0.10),
        "p25": pct(0.25),
        "median": pct(0.50),
        "mean": round(sum(s) / n, 2),
        "p75": pct(0.75),
        "p90": pct(0.90),
        "p95": pct(0.95),
        "p99": pct(0.99),
        "max": s[-1],
        "sum": sum(s),
    }


def parse_done(path):
    done_nodes = {}
    done_bad = {}
    t_counts = collections.Counter()
    total_t = 0
    with open(path, "r") as f:
        for line in f:
            parts = line.strip().split(" ")
            if len(parts) == 4 and parts[0] == "D":
                idx = int(parts[1])
                done_nodes[idx] = int(parts[2])
                done_bad[idx] = int(parts[3])
            elif len(parts) == 3 and parts[0] == "T":
                total_t += 1
                t_counts[int(parts[1])] += 1
    return done_nodes, done_bad, total_t, t_counts


def cmd_inspect(args):
    t0 = time.time()
    fpath = os.path.join(args.state_dir, "frontier.txt")
    dpath = os.path.join(args.state_dir, "done.txt")

    with open(fpath, "r") as f:
        lines = [line.rstrip("\n") for line in f if line.strip()]
    n_front = len(lines)
    dims = [line.count(";") + 1 for line in lines]
    dim_hist = dict(sorted(collections.Counter(dims).items()))

    deciles = []
    for dec in range(10):
        lo = (dec * n_front) // 10
        hi = ((dec + 1) * n_front) // 10
        h = dict(sorted(collections.Counter(dims[lo:hi]).items()))
        deciles.append({"decile": dec, "range": [lo, hi], "dim_hist": h})

    done_nodes, done_bad, total_t, t_counts = parse_done(dpath)
    n_done = len(done_nodes)
    node_vals = list(done_nodes.values())
    done_stats = quantiles(node_vals)

    done_by_dim = collections.defaultdict(list)
    for idx, nv in done_nodes.items():
        if idx < n_front:
            done_by_dim[dims[idx]].append(nv)
    done_dim_stats = {d: quantiles(vs) for d, vs in sorted(done_by_dim.items())}

    # Quartiles over sorted done indices (in case done isn't contiguous)
    sorted_done_idxs = sorted(done_nodes)
    done_quartiles = []
    for q in range(4):
        lo = (q * len(sorted_done_idxs)) // 4
        hi = ((q + 1) * len(sorted_done_idxs)) // 4
        sub_idxs = sorted_done_idxs[lo:hi]
        vs = [done_nodes[i] for i in sub_idxs]
        done_quartiles.append({
            "quartile": q,
            "idx_range": [sub_idxs[0], sub_idxs[-1]] if sub_idxs else [],
            "stats": quantiles(vs),
        })

    top10 = sorted(((nv, idx, dims[idx]) for idx, nv in done_nodes.items()), reverse=True)[:10]

    # Build isolated pilot (100) and sample (2,000) directories
    def write_subset(out_dir, k_count, seed):
        os.makedirs(os.path.join(out_dir, "state"), exist_ok=True)
        rng = random.Random(seed)
        chosen = rng.sample(range(n_front), min(k_count, n_front))
        out_front = os.path.join(out_dir, "state", "frontier.txt")
        with open(out_front, "w") as f:
            for orig_idx in chosen:
                f.write(lines[orig_idx] + "\n")
        meta = []
        for sample_i, orig_idx in enumerate(chosen):
            meta.append({
                "sample_idx": sample_i,
                "orig_idx": orig_idx,
                "dim": dims[orig_idx],
                "was_done": orig_idx in done_nodes,
                "orig_done_nodes": done_nodes.get(orig_idx),
                "orig_done_bad": done_bad.get(orig_idx),
                "orig_t_count": t_counts.get(orig_idx, 0),
            })
        with open(os.path.join(out_dir, "indices.json"), "w") as f:
            json.dump({
                "source_n_front": n_front,
                "sample_n": len(chosen),
                "seed": seed,
                "items": meta,
            }, f)
        overlap = sum(1 for m in meta if m["was_done"])
        sub_dims = dict(sorted(collections.Counter(m["dim"] for m in meta).items()))
        return {"dir": out_dir, "n": len(chosen), "overlap_with_done": overlap, "dim_hist": sub_dims}

    pilot_info = write_subset(args.pilot_dir, args.pilot_n, 20261128)
    sample_info = write_subset(args.sample_dir, args.sample_n, 20261129)

    dt = time.time() - t0
    print(f"Frontier total: {n_front:,} flats, dims={dim_hist}")
    print(f"Done total: {n_done:,}/{n_front:,} ({100*n_done/n_front:.2f}%), total_T={total_t:,}, nodes_sum={done_stats.get('sum', 0):,}")
    print(f"Done nodes quantiles: median={done_stats.get('median')}, mean={done_stats.get('mean')}, p90={done_stats.get('p90')}, p99={done_stats.get('p99')}, max={done_stats.get('max')}")
    print(f"Done by dim: " + ", ".join(f"d={d}: n={st['count']} med={st['median']} mean={st['mean']} max={st['max']}" for d, st in done_dim_stats.items()))
    print(f"Pilot created: {pilot_info}")
    print(f"Sample created: {sample_info}")
    print(f"Inspect elapsed: {dt:.2f}s")

    out_obj = {
        "n_front": n_front,
        "n_done": n_done,
        "total_t_lines": total_t,
        "dim_hist": dim_hist,
        "dim_by_decile": deciles,
        "done_stats": done_stats,
        "done_by_dim": done_dim_stats,
        "done_by_quartile": done_quartiles,
        "top10_done": [{"nodes": nv, "orig_idx": idx, "dim": dm} for nv, idx, dm in top10],
        "pilot": pilot_info,
        "sample": sample_info,
    }
    with open(args.out, "w") as f:
        json.dump(out_obj, f, indent=2)
    print(f"Wrote {args.out}")


def parse_run_log(path):
    if not path or not os.path.exists(path):
        return {}
    txt = open(path).read()
    info = {}
    m = re.search(
        r"k \d+: (\d+) nodes, (\d+) bad \((\d+) by f2, (\d+) by f4\), (\d+) dups, (\d+) classes stored, .*?good nodes (\d+), (\d+) type flats, (\d+) maximal classes, (\w+), ([0-9.]+) s",
        txt,
    )
    if m:
        info["nodes"] = int(m.group(1))
        info["bad"] = int(m.group(2))
        info["f2_cut"] = int(m.group(3))
        info["f4_cut"] = int(m.group(4))
        info["dups"] = int(m.group(5))
        info["classes_stored"] = int(m.group(6))
        info["good_nodes"] = int(m.group(7))
        info["type_flats"] = int(m.group(8))
        info["maximal_classes"] = int(m.group(9))
        info["status"] = m.group(10)
        info["wall_s"] = float(m.group(11))
    m2 = re.search(r"good flats by dimension \(past dedup\): (.+)", txt)
    if m2:
        gd = {}
        for part in m2.group(1).split(","):
            k, v = part.strip().split(":")
            gd[int(k.strip())] = int(v.strip())
        info["good_by_dim"] = gd
    info["memory_frozen"] = "MEMORY LOW" in txt or "FROZEN" in txt
    return info


def bootstrap_ci(vals, n_boot=10000, seed=12345):
    rng = random.Random(seed)
    n = len(vals)
    means = []
    for _ in range(n_boot):
        s = sum(vals[rng.randrange(n)] for _ in range(n))
        means.append(s / n)
    means.sort()
    return {
        "mean": sum(vals) / n,
        "ci95_low": means[int(0.025 * n_boot)],
        "ci95_high": means[int(0.975 * n_boot)],
        "ci99_low": means[int(0.005 * n_boot)],
        "ci99_high": means[int(0.995 * n_boot)],
    }


def cmd_analyze(args):
    meta = json.load(open(args.indices))
    n_front = meta["source_n_front"]
    items = meta["items"]

    dpath = os.path.join(args.run_dir, "done.txt")
    if not os.path.exists(dpath):
        dpath = os.path.join(args.run_dir, "state", "done.txt")
    s_nodes, s_bad, s_t, s_tcounts = parse_done(dpath)

    log_path = args.log or os.path.join(args.run_dir, "run.log")
    log_info = parse_run_log(log_path)

    # Match per-item sample results
    node_list = []
    by_dim = collections.defaultdict(list)
    by_orig_quartile = collections.defaultdict(list)
    overlap_pairs = []

    for it in items:
        si = it["sample_idx"]
        nv = s_nodes[si]
        node_list.append(nv)
        by_dim[it["dim"]].append(nv)
        q = min(3, (4 * it["orig_idx"]) // n_front)
        by_orig_quartile[q].append(nv)
        if it["was_done"] and it["orig_done_nodes"] is not None:
            overlap_pairs.append({
                "orig_idx": it["orig_idx"],
                "dim": it["dim"],
                "isolated_nodes": nv,
                "orig_done_nodes": it["orig_done_nodes"],
                "ratio": round(nv / max(1, it["orig_done_nodes"]), 3),
            })

    st = quantiles(node_list)
    boot = bootstrap_ci(node_list)
    tot_sample_nodes = sum(node_list)
    wall_s = log_info.get("wall_s")
    throughput = (tot_sample_nodes / wall_s) if wall_s else None

    def proj(mean_nodes):
        tot_nodes = mean_nodes * n_front
        out = {"total_nodes": round(tot_nodes)}
        if throughput:
            hrs = tot_nodes / throughput / 3600.0
            out["wall_hours_48vcpu"] = round(hrs, 1)
            out["spot_cost_usd_1_22"] = round(hrs * 1.22, 2)
        return out

    projections = {
        "point": proj(boot["mean"]),
        "ci95_low": proj(boot["ci95_low"]),
        "ci95_high": proj(boot["ci95_high"]),
    }

    overlap_summary = None
    if overlap_pairs:
        iso_sum = sum(p["isolated_nodes"] for p in overlap_pairs)
        orig_sum = sum(p["orig_done_nodes"] for p in overlap_pairs)
        overlap_summary = {
            "count": len(overlap_pairs),
            "isolated_nodes_sum": iso_sum,
            "orig_done_nodes_sum": orig_sum,
            "isolated_over_orig_ratio": round(iso_sum / max(1, orig_sum), 3),
            "median_ratio": round(statistics.median(p["ratio"] for p in overlap_pairs), 3),
        }

    # Share of total nodes coming from each dim / quartile
    dim_breakdown = {}
    for d, vs in sorted(by_dim.items()):
        qst = quantiles(vs)
        qst["share_of_nodes_pct"] = round(100.0 * sum(vs) / tot_sample_nodes, 2)
        dim_breakdown[d] = qst

    quartile_breakdown = {}
    for q, vs in sorted(by_orig_quartile.items()):
        qst = quantiles(vs)
        qst["share_of_nodes_pct"] = round(100.0 * sum(vs) / tot_sample_nodes, 2)
        quartile_breakdown[q] = qst

    # Top 5% concentration
    s_desc = sorted(node_list, reverse=True)
    top5_n = max(1, len(s_desc) // 20)
    top5_share = round(100.0 * sum(s_desc[:top5_n]) / tot_sample_nodes, 2)
    top1_n = max(1, len(s_desc) // 100)
    top1_share = round(100.0 * sum(s_desc[:top1_n]) / tot_sample_nodes, 2)

    # Check types from summary.json against shapes_catalog.json
    type_check = None
    if args.summary and os.path.exists(args.summary):
        summ = json.load(open(args.summary))
        cat = json.load(open(args.catalog))
        known_dim2 = []
        known_hi = []
        for s in cat:
            if s["k"] == 9:
                d = s.get("dim", 2)
                prep = prep_pattern(s["P"], s["Q"])
                if d == 2:
                    known_dim2.append((s["name"], prep))
                else:
                    known_hi.append((s["name"], prep))
        known_hi.sort(key=lambda z: z[1][1])

        matched = collections.Counter()
        by_class_dim = collections.Counter()
        unmatched = []
        for idx, t in enumerate(summ["types"]):
            by_class_dim[t["dim"]] += 1
            # typeflats-rs outputs dim-m coords as stringified integers; embed into 2D/mD for fast_image
            P = [tuple(int(v) for v in pt) for pt in t["P"]]
            Q = [tuple(int(v) for v in qt) for qt in t["Q"]]
            hit = None
            if len(P[0]) == 2:
                for name, prep in known_dim2 + known_hi:
                    if fast_image(prep, P, Q):
                        hit = name
                        break
            else:
                # dim >= 3 class: check against known_hi (3x3 product dim=4, #23 dim=3)
                # Note fast_image checks if known (dim B) maps onto X in R^m; wait fast_image expects m==2 in lines 58!
                # Let's handle general target dim m for dim>=3 classes cleanly!
                hit = check_general_dim(known_hi, P, Q)
            if hit:
                matched[hit] += t["count"]
            else:
                unmatched.append({"idx": idx, "dim": t["dim"], "count": t["count"], "P": P, "Q": Q})

        type_check = {
            "total_type_flats": summ.get("type_flats"),
            "classes_count": len(summ["types"]),
            "classes_by_dim": dict(sorted(by_class_dim.items())),
            "matched_tflat_counts": dict(matched),
            "unmatched_classes": unmatched,
        }

    print(f"Sample analyzed: n={len(node_list)}/{n_front:,}, wall_s={wall_s}, throughput={round(throughput, 1) if throughput else None} nodes/s")
    print(f"Nodes stats: {st}")
    print(f"Projection (48 vCPU n4d-spot $1.22/h):")
    print(f"  Point estimate: {projections['point']}")
    print(f"  95% CI:         [{projections['ci95_low']}, {projections['ci95_high']}]")
    print(f"Top 1% flats share: {top1_share}%, Top 5% flats share: {top5_share}%")
    if overlap_summary:
        print(f"Dedup overlap vs original done.txt: {overlap_summary}")
    print(f"By frontier dim: " + ", ".join(f"d={d}: share={v['share_of_nodes_pct']}% mean={v['mean']}" for d, v in dim_breakdown.items()))
    print(f"By orig quartile: " + ", ".join(f"q={q}: share={v['share_of_nodes_pct']}% mean={v['mean']}" for q, v in quartile_breakdown.items()))
    if type_check:
        print(f"Types classified: classes={type_check['classes_count']}, by_dim={type_check['classes_by_dim']}, matched={type_check['matched_tflat_counts']}, UNMATCHED={len(type_check['unmatched_classes'])}")

    out_obj = {
        "n_front": n_front,
        "sample_n": len(node_list),
        "log_info": log_info,
        "throughput_nodes_per_s": round(throughput, 2) if throughput else None,
        "sample_stats": st,
        "bootstrap": {k: round(v, 2) for k, v in boot.items()},
        "projections": projections,
        "concentration": {"top1_pct_share": top1_share, "top5_pct_share": top5_share},
        "overlap_vs_orig_done": overlap_summary,
        "by_dim": dim_breakdown,
        "by_orig_quartile": quartile_breakdown,
        "type_check": type_check,
    }
    with open(args.out, "w") as f:
        json.dump(out_obj, f, indent=2)
    print(f"Wrote {args.out}")


def check_general_dim(known_hi, P, Q):
    """Exact rational linear image check from pattern B onto target (P, Q) in R^m (any m)."""
    import itertools
    from tworow_classify import prep_pattern
    def tr_canon_m(S):
        mins = [min(p[c] for p in S) for c in range(len(S[0]))]
        return tuple(sorted(tuple(p[c] - mins[c] for c in range(len(S[0]))) for p in S))

    k = len(P)
    m = len(P[0])
    for name, prep in known_hi:
        base, b, scale, Minv_int, PB0, QB0 = prep
        if b > m:
            continue
        for X, Y in ((P, Q), (Q, P)):
            for sP in (1, -1):
                Xs = [tuple(sP * p[r] for r in range(m)) for p in X]
                Xset_scaled = {tuple(x * scale for x in pt) for pt in Xs}
                for i0 in range(k):
                    x0 = Xs[i0]
                    for tgt_rest in itertools.permutations([idx for idx in range(k) if idx != i0], b):
                        # T is m x b
                        L = []
                        for r in range(m):
                            tr = [Xs[j][r] - x0[r] for j in tgt_rest]
                            L.append([sum(tr[c] * Minv_int[c][j] for c in range(b)) for j in range(b)])
                        okP = True
                        seenP = set()
                        for p in PB0:
                            pt = tuple(scale * x0[r] + sum(L[r][c] * p[c] for c in range(b)) for r in range(m))
                            if pt not in Xset_scaled:
                                okP = False
                                break
                            seenP.add(pt)
                        if not okP or len(seenP) != k:
                            continue
                        imgQ = [
                            tuple(sum(L[r][c] * q[c] for c in range(b)) for r in range(m))
                            for q in QB0
                        ]
                        if len(set(imgQ)) != k:
                            continue
                        c_imgQ = tr_canon_m(imgQ)
                        for sQ in (1, -1):
                            Ys_scaled = [tuple(sQ * scale * q[r] for r in range(m)) for q in Y]
                            if c_imgQ == tr_canon_m(Ys_scaled):
                                return name
    return None


def main():
    ap = argparse.ArgumentParser()
    sub = ap.add_subparsers(dest="cmd", required=True)

    p_in = sub.add_parser("inspect")
    p_in.add_argument("--state-dir", required=True)
    p_in.add_argument("--pilot-dir", required=True)
    p_in.add_argument("--sample-dir", required=True)
    p_in.add_argument("--pilot-n", type=int, default=100)
    p_in.add_argument("--sample-n", type=int, default=2000)
    p_in.add_argument("--out", required=True)

    p_an = sub.add_parser("analyze")
    p_an.add_argument("--run-dir", required=True)
    p_an.add_argument("--indices", required=True)
    p_an.add_argument("--log", default=None)
    p_an.add_argument("--summary", default=None)
    p_an.add_argument("--catalog", required=True)
    p_an.add_argument("--out", required=True)

    args = ap.parse_args()
    if args.cmd == "inspect":
        cmd_inspect(args)
    else:
        cmd_analyze(args)


if __name__ == "__main__":
    main()
