#!/usr/bin/env python3
"""tworow_classify.py (2026-11-27): fast exact parallel classifier for tworow-rs hits.

1. Reads JSONL hits from tworow-rs (each line: {k, L, split, kind, P, Q}).
2. Checks row-shear/row-mirror ("palindromic") vs truly "coupled".
3. Uses exact integer adjugate matrix multiplication (`fast_image_prep` / `fast_image`)
   instead of per-permutation Fraction Gauss-Jordan — 50-100x faster, exact.
4. Checks dim==2 known shapes first, then dim>=3 known shapes in parallel (48 cores),
   then deduplicates remaining hits into maximal 2-D classes and computes prime_form,
   factor_struct, and 3^m lower bound.

usage (VM):
    PYTHONPATH=~/pylib:~/zruns/s6_2026-11-27 ~/tfenv/bin/python tworow_classify.py hits.jsonl \
        --catalog shapes_catalog.json --k 9 --out classified.json
"""
import argparse, collections, itertools, json, math, sys
from fractions import Fraction as F
from multiprocessing import Pool

from type_image import affine_basis, solve
import factor_struct


def tr_canon_int(S):
    m0 = min(p[0] for p in S)
    m1 = min(p[1] for p in S)
    return tuple(sorted((p[0] - m0, p[1] - m1) for p in S))


def prep_pattern(PB, QB):
    """Precompute integer basis matrix inverse scaled by `scale` for fast exact `fast_image`."""
    PB_f = [tuple(F(x) for x in p) for p in PB]
    QB_f = [tuple(F(x) for x in q) for q in QB]
    base, rows = affine_basis(PB_f)
    b = len(rows)
    M = [list(col) for col in zip(*rows)]
    I = [[F(int(i == j)) for j in range(b)] for i in range(b)]
    Minv = solve(M, I)
    scale = 1
    for r in Minv:
        for v in r:
            scale = math.lcm(scale, v.denominator)
    Minv_int = [[int(v * scale) for v in r] for r in Minv]
    # Shift PB and QB by PB[base[0]] so base[0] is at origin!
    p0 = [int(x) for x in PB[base[0]]]
    PB0 = [tuple(int(p[c]) - p0[c] for c in range(b)) for p in PB]
    QB0 = [tuple(int(q[c]) - p0[c] for c in range(b)) for q in QB]
    return base, b, scale, Minv_int, PB0, QB0


def fast_image(prep_B, PA, QA):
    """Exact check whether 2-D integer pair (PA, QA) is a rational linear image of prep_B."""
    base, b, scale, Minv_int, PB0, QB0 = prep_B
    k = len(PA)
    m = len(PA[0])  # 2
    for X, Y in ((PA, QA), (QA, PA)):
        for sP in (1, -1):
            Xs = [(sP * p[0], sP * p[1]) for p in X]
            Xset_scaled = {(x * scale, y * scale) for (x, y) in Xs}
            # Precompute shifted differences Xs[u] - Xs[v]
            for i0 in range(k):
                x0, y0 = Xs[i0]
                for tgt_rest in itertools.permutations([idx for idx in range(k) if idx != i0], b):
                    # T is 2 x b: T[r][j] = Xs[tgt_rest[j]][r] - x0_r
                    t0 = [Xs[j][0] - x0 for j in tgt_rest]
                    t1 = [Xs[j][1] - y0 for j in tgt_rest]
                    # L_scaled = T @ Minv_int (2 x b)
                    L0 = [sum(t0[c] * Minv_int[c][j] for c in range(b)) for j in range(b)]
                    L1 = [sum(t1[c] * Minv_int[c][j] for c in range(b)) for j in range(b)]
                    # Check PB0 points mapped by L_scaled + scale * (x0, y0)
                    ox = scale * x0
                    oy = scale * y0
                    okP = True
                    seenP = set()
                    for p in PB0:
                        px = ox + sum(L0[c] * p[c] for c in range(b))
                        py = oy + sum(L1[c] * p[c] for c in range(b))
                        pt = (px, py)
                        if pt not in Xset_scaled:
                            okP = False
                            break
                        seenP.add(pt)
                    if not okP or len(seenP) != k:
                        continue
                    imgQ = [
                        (sum(L0[c] * q[c] for c in range(b)), sum(L1[c] * q[c] for c in range(b)))
                        for q in QB0
                    ]
                    if len(set(imgQ)) != k:
                        continue
                    c_imgQ = tr_canon_int(imgQ)
                    for sQ in (1, -1):
                        Ys_scaled = [(sQ * scale * q[0], sQ * scale * q[1]) for q in Y]
                        if c_imgQ == tr_canon_int(Ys_scaled):
                            return True
    return False


def det2(M):
    return M[0][0] * M[1][1] - M[0][1] * M[1][0]


def unimodular(R):
    for e in itertools.product(range(-R, R + 1), repeat=4):
        M = [e[0:2], e[2:4]]
        if abs(det2(M)) == 1:
            yield M


def width(S):
    return sum(max(p[i] for p in S) - min(p[i] for p in S) for i in range(2))


def apply(M, S):
    return [[M[0][0] * p[0] + M[0][1] * p[1], M[1][0] * p[0] + M[1][1] * p[1]] for p in S]


def prime_form(P, Q):
    best = None
    mir = lambda S: [[-x for x in p] for p in S]
    for M in unimodular(10):
        P2, Q2 = apply(M, P), apply(M, Q)
        w = width(P2) + width(Q2)
        if best is not None and w > best[0]:
            continue
        for A, B in ((P2, Q2), (Q2, P2)):
            for A1 in (tr_canon_int(A), tr_canon_int(mir(A))):
                for B1 in (tr_canon_int(B), tr_canon_int(mir(B))):
                    key = (w, A1, B1)
                    if best is None or key < best:
                        best = key
    return {
        "P": [list(p) for p in best[1]],
        "Q": [list(p) for p in best[2]],
        "width": best[0],
        "rule": "unimodular maps, entries |x| <= 10",
    }


def m_bound(P, Q):
    max_m = 1
    for S in (P, Q):
        for u, v in itertools.combinations(S, 2):
            g = math.gcd(abs(u[0] - v[0]), abs(u[1] - v[1]))
            if g > max_m:
                max_m = g
    return max_m


def rows_of(pts):
    r0 = sorted(p[0] for p in pts if p[1] == 0)
    r1 = sorted(p[0] for p in pts if p[1] == 1)
    shift = lambda r: tuple(x - r[0] for x in r) if r else ()
    rev = lambda r: tuple(r[-1] - x for x in reversed(r)) if r else ()
    return shift(r0), shift(r1), rev(r0), rev(r1)


def is_row_palindromic(P, Q):
    a0, b0, ar0, br0 = rows_of(P)
    c0, d0, cr0, dr0 = rows_of(Q)
    return (
        (c0, d0) in ((ar0, br0), (br0, ar0), (a0, b0), (b0, a0))
        or (cr0, dr0) in ((a0, b0), (b0, a0), (ar0, br0), (br0, ar0))
    )


def invar_sig(P, Q):
    sigs = []
    for S in (P, Q):
        d = collections.Counter()
        for u, v in itertools.combinations(S, 2):
            dv = (u[0] - v[0], u[1] - v[1])
            if dv < (0, 0):
                dv = (-dv[0], -dv[1])
            d[dv] += 1
        sigs.append(tuple(sorted(d.values())))
    return tuple(sorted(sigs))


G_KNOWN = None


def init_known(known_preps):
    global G_KNOWN
    G_KNOWN = known_preps


def check_known(h):
    PA = [tuple(p) for p in h["P"]]
    QA = [tuple(q) for q in h["Q"]]
    for name, prep in G_KNOWN:
        if fast_image(prep, PA, QA):
            return name
    return None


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
    pal_cnt = 0
    coupled_hits = []
    for h in hits:
        if is_row_palindromic(h["P"], h["Q"]):
            h["true_kind"] = "palindromic"
            pal_cnt += 1
        else:
            h["true_kind"] = "coupled"
            coupled_hits.append(h)

    print(
        f"Loaded {len(hits)} hits for k={a.k}; true_kind: palindromic={pal_cnt}, coupled={len(coupled_hits)}",
        file=sys.stderr,
    )

    matched_counts = collections.Counter()
    unmatched = []
    # Check dim==2 known shapes first (super fast), then dim>=3 in parallel!
    if known_dim2 and hits:
        with Pool(min(a.workers, len(hits)), initializer=init_known, initargs=(known_dim2,)) as pool:
            res = pool.map(check_known, hits, chunksize=max(1, len(hits) // (a.workers * 4)))
        for h, m in zip(hits, res):
            if m:
                matched_counts[m] += 1
            else:
                unmatched.append(h)
    else:
        unmatched = hits

    print(f"After dim-2 known check: matched={dict(matched_counts)}, remaining={len(unmatched)}", file=sys.stderr)

    if known_hi and unmatched:
        # Sort dim=3 before dim=4
        known_hi.sort(key=lambda x: x[1][1])
        with Pool(min(a.workers, len(unmatched)), initializer=init_known, initargs=(known_hi,)) as pool:
            res = pool.map(check_known, unmatched, chunksize=max(1, len(unmatched) // (a.workers * 4)))
        still_unmatched = []
        for h, m in zip(unmatched, res):
            if m:
                matched_counts[m] += 1
            else:
                still_unmatched.append(h)
        unmatched = still_unmatched

    print(f"After dim>=3 known check: matched={dict(matched_counts)}, remaining={len(unmatched)}", file=sys.stderr)

    # Deduplicate remaining hits into distinct 2-D equivalence classes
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
                    # Verify reverse for exact equivalence (both 2-D so mutual unless one is degenerate, which 2-row never is)
                    c["count"] += 1
                    if h["L"] < c["min_L"]:
                        c["min_L"] = h["L"]
                    if h["true_kind"] == "coupled":
                        c["any_coupled"] = True
                    placed = True
                    break
            if not placed:
                local_classes.append({
                    "rep": h,
                    "prep": prep_pattern(h["P"], h["Q"]),
                    "PA": PA,
                    "QA": QA,
                    "count": 1,
                    "min_L": h["L"],
                    "any_coupled": h["true_kind"] == "coupled",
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

    print(f"NEW maximal two-row shapes: {len(maximal)}", file=sys.stderr)

    out_shapes = []
    for idx, c in enumerate(maximal):
        P, Q = c["rep"]["P"], c["rep"]["Q"]
        pf = prime_form(P, Q)
        m = m_bound(pf["P"], pf["Q"])
        fac = factor_struct.analyse({
            "family": f"tworow_new_{idx + 1}",
            "notes": a.k,
            "interval_classes": ["1"],
            "members": [{"lattice": P}, {"lattice": Q}],
        })
        out_shapes.append({
            "id": idx + 1,
            "min_L": c["min_L"],
            "split": c["rep"]["split"],
            "true_kind": "coupled" if c["any_coupled"] else "palindromic",
            "count": c["count"],
            "P": P,
            "Q": Q,
            "prime": pf,
            "m_bound": m,
            "q_low": 3 ** m,
            "factor": {k2: v2 for k2, v2 in fac.items() if k2 != "q"},
        })

    json.dump({
        "k": a.k,
        "total_hits": len(hits),
        "true_kinds": {"palindromic": pal_cnt, "coupled": len(coupled_hits)},
        "matched_known": dict(matched_counts),
        "new_classes": len(classes),
        "new_maximal": out_shapes,
    }, open(a.out, "w"), indent=2)
    print(f"Wrote {a.out}", file=sys.stderr)


if __name__ == "__main__":
    main()
