#!/usr/bin/env python3
"""pilot_t_check.py (2026-11-28): Inspect and classify the 507 T lines from k9d2_pilot100.

Classifies every T flat in done.txt against shapes_catalog.json (works for any flat dimension m),
deduplicates via invariant signatures + exact rational image, and diagnoses why canon2 hung on --summarize.

Usage (VM):
    PYTHONPATH=~/pylib:~/zruns/s6_2026-11-27 ~/tfenv/bin/python pilot_t_check.py \
        ~/zruns/k9d2_pilot100/state/done.txt \
        --catalog ~/zruns/s6_2026-11-27/shapes_catalog.json \
        --out ~/zruns/s6_2026-11-28/pilot_t_check.json
"""
import argparse
import collections
import itertools
import json
import sys
import time

from tworow_classify import prep_pattern


def basis_to_pq(basis_str, k=9):
    rows = [[int(x) for x in r.split(",")] for r in basis_str.split(";")]
    m = len(rows)
    P = [tuple([0] * m)] + [tuple(r[i] for r in rows) for i in range(k - 1)]
    Q = [tuple([0] * m)] + [tuple(r[(k - 1) + i] for r in rows) for i in range(k - 1)]
    return m, P, Q


def invar_sig_mdim(P, Q):
    sigs = []
    m = len(P[0])
    zeros = (0,) * m
    for S in (P, Q):
        d = collections.Counter()
        for u, v in itertools.combinations(S, 2):
            dv = tuple(u[c] - v[c] for c in range(m))
            if dv < zeros:
                dv = tuple(-x for x in dv)
            d[dv] += 1
        sigs.append((len(d), tuple(sorted(d.values()))))
    return tuple(sorted(sigs))


def tr_canon_m(S):
    m = len(S[0])
    mins = [min(p[c] for p in S) for c in range(m)]
    return tuple(sorted(tuple(p[c] - mins[c] for c in range(m)) for p in S))


def fast_image_mdim(prep_B, P, Q):
    """Exact rational linear image check from pattern B (any dim b) onto (P, Q) (any dim m)."""
    base, b, scale, Minv_int, PB0, QB0 = prep_B
    k = len(P)
    m = len(P[0])
    for X, Y in ((P, Q), (Q, P)):
        for sP in (1, -1):
            Xs = [tuple(sP * p[r] for r in range(m)) for p in X]
            Xset_scaled = {tuple(x * scale for x in pt) for pt in Xs}
            for i0 in range(k):
                x0 = Xs[i0]
                for tgt_rest in itertools.permutations([idx for idx in range(k) if idx != i0], b):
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
                            return True
    return False


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("done_txt")
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--k", type=int, default=9)
    ap.add_argument("--out", required=True)
    args = ap.parse_args()

    t0 = time.time()
    cat = json.load(open(args.catalog))
    known_dim2 = []
    known_hi = []
    for s in cat:
        if s["k"] == args.k:
            prep = prep_pattern(s["P"], s["Q"])
            if s.get("dim", 2) == 2:
                known_dim2.append((s["name"], prep))
            else:
                known_hi.append((s["name"], prep))
    known_hi.sort(key=lambda z: -z[1][1])  # 3x3 (b=4) first? No, b=3 (#23) has 5040/720x perms, sort by b asc!
    known_hi.sort(key=lambda z: z[1][1])

    t_lines = []
    by_flat = collections.Counter()
    by_dim = collections.Counter()
    with open(args.done_txt) as f:
        for line in f:
            parts = line.strip().split(" ")
            if len(parts) == 3 and parts[0] == "T":
                fidx = int(parts[1])
                m, P, Q = basis_to_pq(parts[2], args.k)
                by_flat[fidx] += 1
                by_dim[m] += 1
                t_lines.append((fidx, m, P, Q, invar_sig_mdim(P, Q), parts[2]))

    print(f"Loaded {len(t_lines)} T lines from {len(by_flat)} flats; dims={dict(sorted(by_dim.items()))}")

    # Group by (m, sig) before running fast_image_mdim so identical signatures run only once per class!
    sig_groups = collections.defaultdict(list)
    for item in t_lines:
        sig_groups[(item[1], item[4])].append(item)
    print(f"Distinct (dim, invariant_signature) groups: {len(sig_groups)}")

    matched_shapes = collections.Counter()
    matched_examples = {}
    unmatched_groups = []
    diag_records = []

    for (m, sig), items in sig_groups.items():
        # Sub-cluster inside signature group by fast_image_mdim equivalence
        sub_classes = []
        for fidx, m2, P, Q, _, bstr in items:
            placed = False
            for sc in sub_classes:
                if fast_image_mdim(sc["prep"], P, Q):
                    sc["count"] += 1
                    placed = True
                    break
            if not placed:
                sub_classes.append({
                    "fidx": fidx, "dim": m2, "P": P, "Q": Q, "bstr": bstr,
                    "prep": prep_pattern(P, Q), "count": 1,
                })

        for sc in sub_classes:
            P, Q = sc["P"], sc["Q"]
            hit = None
            candidates = known_dim2 + known_hi if m == 2 else known_hi
            for name, prep in candidates:
                if fast_image_mdim(prep, P, Q):
                    hit = name
                    break
            diag_records.append({
                "dim": m, "count": sc["count"], "fidx": sc["fidx"],
                "n_diffs_P": sig[0][0], "n_diffs_Q": sig[1][0],
                "matched": hit,
            })
            if hit:
                matched_shapes[hit] += sc["count"]
                matched_examples.setdefault(hit, sc["bstr"][:120])
            else:
                unmatched_groups.append({
                    "dim": m, "count": sc["count"], "fidx": sc["fidx"],
                    "P": P, "Q": Q, "sig": [list(sig[0]), list(sig[1])],
                })

    # Also diagnose why canon2 --summarize hung: inspect distinct arc class counts per T line
    min_ncls = min(len(set(tuple(u[c]-v[c] for c in range(m)) for u in P for v in P if u != v)) + len(set(tuple(u[c]-v[c] for c in range(m)) for u in Q for v in Q if u != v)) for _, m, P, Q, _, _ in t_lines)
    coord_max = max(max(abs(x) for pt in P + Q for x in pt) for _, _, P, Q, _, _ in t_lines)

    dt = time.time() - t0
    print(f"Matched shapes ({sum(matched_shapes.values())}/{len(t_lines)}): {dict(matched_shapes)}")
    print(f"Unmatched T-flat classes: {len(unmatched_groups)} (lines: {sum(u['count'] for u in unmatched_groups)})")
    print(f"Diagnostics: min distinct arc diffs={min_ncls}, max |coord|={coord_max}, elapsed={dt:.2f}s")

    out_obj = {
        "total_t_lines": len(t_lines),
        "flats_count": len(by_flat),
        "by_dim": dict(sorted(by_dim.items())),
        "by_flat": {str(k): v for k, v in sorted(by_flat.items())},
        "sig_groups": len(sig_groups),
        "matched_shapes": dict(matched_shapes),
        "unmatched_count": len(unmatched_groups),
        "unmatched_classes": unmatched_groups,
        "min_arc_diffs": min_ncls,
        "max_coord": coord_max,
        "elapsed_s": round(dt, 3),
    }
    with open(args.out, "w") as f:
        json.dump(out_obj, f, indent=2)
    print(f"Wrote {args.out}")


if __name__ == "__main__":
    main()
