#!/usr/bin/env python3
"""facpair_classify.py (2026-11-28): classify facpair-rs hits against known shapes and each other.

Usage (VM):
    PYTHONPATH=~/pylib:~/zruns/s6_2026-11-27 ~/tfenv/bin/python facpair_classify.py hits.jsonl \
        --catalog shapes_catalog.json --k 9 --out classified.json
"""
import argparse, collections, json, sys
from multiprocessing import Pool

from tworow_classify import (
    prep_pattern,
    fast_image,
    prime_form,
    m_bound,
    invar_sig,
    check_known,
    init_known,
)
import factor_struct


def is_two_row_pts(pts):
    xs = {p[0] for p in pts}
    ys = {p[1] for p in pts}
    return (xs <= {0, 1} and len(xs) == 2) or (ys <= {0, 1} and len(ys) == 2)


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("hits")
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--k", type=int, default=9)
    ap.add_argument("--workers", type=int, default=48)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    cat = json.load(open(a.catalog))
    known_dim2 = []
    known_hi = []
    for s in cat:
        if s["k"] == a.k:
            d = s.get("dim", 2)
            prep = prep_pattern(s["P"], s["Q"])
            if d == 2:
                known_dim2.append((s["name"], prep))
            elif d >= 3:
                known_hi.append((s["name"], prep))

    hits = [json.loads(line) for line in open(a.hits)]
    print(f"Loaded {len(hits)} hits for k={a.k}", file=sys.stderr)

    matched_counts = collections.Counter()
    matched_by_job = collections.defaultdict(collections.Counter)
    unmatched = []

    if known_dim2 and hits:
        with Pool(min(a.workers, len(hits)), initializer=init_known, initargs=(known_dim2,)) as pool:
            res = pool.map(check_known, hits, chunksize=max(1, len(hits) // (a.workers * 4)))
        for h, m in zip(hits, res):
            if m:
                matched_counts[m] += 1
                matched_by_job[h["job"]][m] += 1
            else:
                unmatched.append(h)
    else:
        unmatched = hits

    print(f"After dim-2 known check: matched={dict(matched_counts)}, remaining={len(unmatched)}", file=sys.stderr)

    if known_hi and unmatched:
        known_hi.sort(key=lambda x: x[1][1])
        with Pool(min(a.workers, len(unmatched)), initializer=init_known, initargs=(known_hi,)) as pool:
            res = pool.map(check_known, unmatched, chunksize=max(1, len(unmatched) // (a.workers * 4)))
        still = []
        for h, m in zip(unmatched, res):
            if m:
                matched_counts[m] += 1
                matched_by_job[h["job"]][m] += 1
            else:
                still.append(h)
        unmatched = still

    print(f"After dim>=3 known check: matched={dict(matched_counts)}, remaining={len(unmatched)}", file=sys.stderr)

    # Deduplicate remaining hits into distinct 2-D classes
    buckets = collections.defaultdict(list)
    for h in unmatched:
        buckets[invar_sig(h["P"], h["Q"])].append(h)

    classes = []
    for sig, group in buckets.items():
        local_classes = []
        for h in group:
            PA = [tuple(p) for p in h["P"]]
            QA = [tuple(q) for q in h["Q"]]
            placed = False
            for c in local_classes:
                if fast_image(c["prep"], PA, QA):
                    c["count"] += 1
                    c["jobs"].add(h["job"])
                    placed = True
                    break
            if not placed:
                local_classes.append({
                    "rep": h,
                    "prep": prep_pattern(h["P"], h["Q"]),
                    "PA": PA,
                    "QA": QA,
                    "count": 1,
                    "jobs": {h["job"]},
                })
        classes.extend(local_classes)

    print(f"New distinct classes: {len(classes)}", file=sys.stderr)

    maximal = []
    for i, ci in enumerate(classes):
        sub = False
        for j, cj in enumerate(classes):
            if i != j and fast_image(cj["prep"], ci["PA"], ci["QA"]):
                sub = True
                break
        if not sub:
            maximal.append(ci)

    print(f"NEW maximal 2-D shapes: {len(maximal)}", file=sys.stderr)

    out_shapes = []
    for idx, c in enumerate(maximal):
        P, Q = c["rep"]["P"], c["rep"]["Q"]
        pf = prime_form(P, Q)
        m = m_bound(pf["P"], pf["Q"])
        two_row = is_two_row_pts(pf["P"]) and is_two_row_pts(pf["Q"])
        fac = factor_struct.analyse({
            "family": f"facpair_new_{idx + 1}",
            "notes": a.k,
            "interval_classes": ["1"],
            "members": [{"lattice": P}, {"lattice": Q}],
        })
        info = {
            "id": idx + 1,
            "jobs": sorted(c["jobs"]),
            "count": c["count"],
            "two_row": two_row,
            "P": P,
            "Q": Q,
            "prime": pf,
            "m_bound": m,
            "q_low": 3 ** m,
            "factor": {k2: v2 for k2, v2 in fac.items() if k2 != "q"},
        }
        out_shapes.append(info)
        print(
            f"  NEW #{idx+1}: two_row={two_row} jobs={sorted(c['jobs'])[:3]} width={pf['width']} "
            f"q_low=3^{m}={3**m:,} fac={fac.get('factors')} V={fac.get('V_shape')} "
            f"U_terms={fac.get('U_terms')} U_neg={fac.get('U_negmass')}",
            file=sys.stderr,
        )

    json.dump({
        "k": a.k,
        "total_hits": len(hits),
        "matched_known": dict(matched_counts),
        "matched_by_job": {k2: dict(v2) for k2, v2 in matched_by_job.items()},
        "new_classes": len(classes),
        "new_maximal": out_shapes,
    }, open(a.out, "w"), indent=2)
    print(f"Wrote {a.out}", file=sys.stderr)


if __name__ == "__main__":
    main()
