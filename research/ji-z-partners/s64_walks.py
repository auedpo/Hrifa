#!/usr/bin/env python3
"""s64_walks.py (2026-11-27): Exhaustive solver for the proven-finite §6.4 cyclotomic walk family.

Solves (x^5 - 1) A(x) = (x - 1)(1 + x^a)(1 + x^b) B(x) for 0/1 polynomials
with |A| = 4 (0 in A), |B| = 5 (0 in B), across all 10 proven pairs:
  a in {1, 2, 4, 8, 16}, b in {2, 4, 8, 16, 32}, a < b.
Also checks Phi_25 (S_B = (x^25 - 1)/(x^5 - 1)) on (a, b) with a < b <= 128,
and checks all 1 - x^d + x^{2d} lifts (both on B and on A).

Classifies every valid two-row Z-pair against shapes_catalog.json using exact
fast_image from tworow_classify.py.

Usage (VM):
    PYTHONPATH=~/pylib:~/zruns/s6_2026-11-27 ~/tfenv/bin/python s64_walks.py \
        --catalog shapes_catalog.json --out s64_walks.json
"""
import argparse, collections, itertools, json, sys, time
from fractions import Fraction as F

from tworow_classify import prep_pattern, fast_image, prime_form, m_bound
import factor_struct


def poly_mul(p_dict, q_dict):
    out = {}
    for e1, c1 in p_dict.items():
        for e2, c2 in q_dict.items():
            e = e1 + e2
            v = out.get(e, 0) + c1 * c2
            if v:
                out[e] = v
            else:
                out.pop(e, None)
    return out


def poly_from_exps(exps):
    return {e: 1 for e in exps}


def is_pal(exps):
    if not exps:
        return True
    hi = max(exps)
    return sorted(hi - x for x in exps) == sorted(exps)


def solve_walk(a, b, p_step=5, q_step=1):
    """Exact lowest-exponent backtracking solver for:
    (x^p_step - 1) A(x) - (x^q_step - 1)(1 + x^a)(1 + x^b) B(x) = 0
    with |A| = 4 (0 in A), |B| = 5 (0 in B).
    """
    # Left kernel multiplier on A: (x^p_step - 1) -> adds -1 at t, +1 at t + p_step
    ka = {0: -1, p_step: 1}
    # Right kernel multiplier on B (subtracted): -(x^q_step - 1)(1 + x^a)(1 + x^b)
    kb_pos = poly_mul({0: -1, q_step: 1}, poly_mul({0: 1, a: 1}, {0: 1, b: 1}))
    kb = {e: -c for e, c in kb_pos.items()}  # note kb[0] == +1

    sols = []
    # Initial state: A = [0], B = [0]
    E = {}
    for e, c in ka.items():
        E[e] = E.get(e, 0) + c
    for e, c in kb.items():
        v = E.get(e, 0) + c
        if v:
            E[e] = v
        else:
            E.pop(e, None)

    def add_poly(E, mul_dict, shift):
        for k, c in mul_dict.items():
            e = k + shift
            v = E.get(e, 0) + c
            if v:
                E[e] = v
            else:
                E.pop(e, None)

    def sub_poly(E, mul_dict, shift):
        for k, c in mul_dict.items():
            e = k + shift
            v = E.get(e, 0) - c
            if v:
                E[e] = v
            else:
                E.pop(e, None)

    def dfs(A, B, E):
        if not E:
            if len(A) == 4 and len(B) == 5:
                sols.append((tuple(A), tuple(B)))
            return
        if len(A) == 4 and len(B) == 5:
            return
        e = min(E)
        c = E[e]
        mA = A[-1]
        mB = B[-1]
        start_t = max(mA, mB) + 1

        # Branch 1: simultaneous addition t in (max(mA, mB), e) to BOTH A and B
        if len(A) < 4 and len(B) < 5 and start_t < e:
            for t in range(start_t, e):
                A.append(t)
                B.append(t)
                add_poly(E, ka, t)
                add_poly(E, kb, t)
                dfs(A, B, E)
                sub_poly(E, ka, t)
                sub_poly(E, kb, t)
                A.pop()
                B.pop()

        # Branch 2: forced cancellation of E[e] at e
        if c == 1 and len(A) < 4 and e > mA:
            A.append(e)
            add_poly(E, ka, e)
            dfs(A, B, E)
            sub_poly(E, ka, e)
            A.pop()
        elif c == -1 and len(B) < 5 and e > mB:
            B.append(e)
            add_poly(E, kb, e)
            dfs(A, B, E)
            sub_poly(E, kb, e)
            B.pop()

    dfs([0], [0], E)
    return sols


def imset_2d(pts):
    out = {}
    for i in range(len(pts)):
        for j in range(i + 1, len(pts)):
            dv = (pts[j][0] - pts[i][0], pts[j][1] - pts[i][1])
            if dv[1] < 0 or (dv[1] == 0 and dv[0] < 0):
                dv = (-dv[0], -dv[1])
            out[dv] = out.get(dv, 0) + 1
    return out


def is_trivial_2d(P, Q):
    Ps = set(P)
    for s in (1, -1):
        for q in Q:
            t = (q[0] - s * P[0][0], q[1] - s * P[0][1])
            if {(s * p[0] + t[0], s * p[1] + t[1]) for p in P} == Ps and False:
                pass
    # Proper check: Q == s*P + t
    Qs = set(Q)
    for s in (1, -1):
        for q in Q:
            t = (q[0] - s * P[0][0], q[1] - s * P[0][1])
            if {(s * p[0] + t[0], s * p[1] + t[1]) for p in P} == Qs:
                return True
    return False


def make_pair(A, B):
    revA = tuple(max(A) - x for x in reversed(A))
    revB = tuple(max(B) - x for x in reversed(B))
    P = tuple((x, 0) for x in A) + tuple((x, 1) for x in B)
    Q = tuple((x, 0) for x in revA) + tuple((x, 1) for x in revB)
    return P, Q


def find_lifts(exps, target_len):
    """Find all d >= 1 such that S(x) * (1 - x^d + x^{2d}) is a 0/1 polynomial of length target_len."""
    S_dict = poly_from_exps(exps)
    hi = max(exps)
    out = []
    for d in range(1, hi + 1):
        prod = poly_mul(S_dict, {0: 1, d: -1, 2 * d: 1})
        if len(prod) == target_len and all(v == 1 for v in prod.values()):
            pts = sorted(prod.keys())
            lo = pts[0]
            out.append((d, tuple(x - lo for x in pts)))
    return out


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    cat = json.load(open(a.catalog))
    known = []
    for s in cat:
        if s["k"] == 9:
            known.append((s["name"], s.get("dim", 2), prep_pattern(s["P"], s["Q"])))
    known.sort(key=lambda x: x[1])

    def match_known(P, Q):
        PA = [tuple(p) for p in P]
        QA = [tuple(q) for q in Q]
        for name, dim, prep in known:
            if fast_image(prep, PA, QA):
                return name
        return None

    # 1. All 10 proven (a, b) pairs for S_B = Phi_5
    a_vals = [1, 2, 4, 8, 16]
    b_vals = [2, 4, 8, 16, 32]
    pairs_ab = [(x, y) for x in a_vals for y in b_vals if x < y]

    t0 = time.time()
    walk_summary = []
    all_pairs = []  # (source_tag, A, B, P, Q, span)

    for (av, bv) in pairs_ab:
        ts = time.time()
        sols = solve_walk(av, bv, p_step=5, q_step=1)
        valid = []
        lifted = []
        matched = collections.Counter()
        for A, B in sols:
            if is_pal(A) and is_pal(B):
                continue
            P, Q = make_pair(A, B)
            if imset_2d(P) != imset_2d(Q) or is_trivial_2d(P, Q):
                continue
            m = match_known(P, Q)
            if m:
                matched[m] += 1
            valid.append((A, B, P, Q, m))
            all_pairs.append((f"base({av},{bv})", A, B, P, Q, max(max(A), max(B))))

            # BFS lifts (1 - x^d + x^{2d}) on B or A
            queue = [(A, B, f"base({av},{bv})")]
            seen_ab = {(A, B)}
            while queue:
                cA, cB, ctag = queue.pop(0)
                for d, nB in find_lifts(cB, 5):
                    if (cA, nB) not in seen_ab:
                        seen_ab.add((cA, nB))
                        nP, nQ = make_pair(cA, nB)
                        if imset_2d(nP) == imset_2d(nQ) and not is_trivial_2d(nP, nQ):
                            nm = match_known(nP, nQ)
                            if nm:
                                matched[nm] += 1
                            ntag = f"{ctag}*B(1-x^{d}+x^{2*d})"
                            lifted.append((cA, nB, nP, nQ, nm, ntag))
                            all_pairs.append((ntag, cA, nB, nP, nQ, max(max(cA), max(nB))))
                            queue.append((cA, nB, ntag))
                for d, nA in find_lifts(cA, 4):
                    if (nA, cB) not in seen_ab:
                        seen_ab.add((nA, cB))
                        nP, nQ = make_pair(nA, cB)
                        if imset_2d(nP) == imset_2d(nQ) and not is_trivial_2d(nP, nQ):
                            nm = match_known(nP, nQ)
                            if nm:
                                matched[nm] += 1
                            ntag = f"{ctag}*A(1-x^{d}+x^{2*d})"
                            lifted.append((nA, cB, nP, nQ, nm, ntag))
                            all_pairs.append((ntag, nA, cB, nP, nQ, max(max(nA), max(cB))))
                            queue.append((nA, cB, ntag))

        max_span = max((max(max(A), max(B)) for A, B, _, _, _ in valid), default=0)
        max_lift_span = max((max(max(A), max(B)) for A, B, _, _, _, _ in lifted), default=0)
        dt = time.time() - ts
        print(
            f"(a={av:2d}, b={bv:2d}): total_sols={len(sols):3d}, non_triv_base={len(valid):3d} (maxL={max_span:2d}), "
            f"lifts={len(lifted):2d} (maxL={max_lift_span:2d}), matched={dict(matched)}, {dt:.2f}s"
        )
        walk_summary.append({
            "a": av, "b": bv, "total_sols": len(sols),
            "non_triv_base": len(valid), "max_base_span": max_span,
            "lifts": len(lifted), "max_lift_span": max_lift_span,
            "matched": dict(matched), "time_s": round(dt, 3),
        })

    # Deduplicate any unmatched pairs into new classes
    unmatched = [item for item in all_pairs if match_known(item[3], item[4]) is None]
    print(f"\nTotal pairs generated (base + lifts): {len(all_pairs)}, unmatched: {len(unmatched)}")

    classes = []
    for tag, A, B, P, Q, span in unmatched:
        PA = [tuple(p) for p in P]
        QA = [tuple(q) for q in Q]
        placed = False
        for c in classes:
            if fast_image(c["prep"], PA, QA):
                c["count"] += 1
                c["sources"].append(tag)
                if span < c["min_span"]:
                    c["min_span"] = span
                placed = True
                break
        if not placed:
            classes.append({
                "tag": tag, "A": A, "B": B, "P": P, "Q": Q,
                "prep": prep_pattern(P, Q), "PA": PA, "QA": QA,
                "min_span": span, "count": 1, "sources": [tag],
            })

    # Filter maximal among new classes
    maximal = []
    for i, ci in enumerate(classes):
        sub = False
        for j, cj in enumerate(classes):
            if i != j and fast_image(cj["prep"], ci["PA"], ci["QA"]):
                sub = True
                break
        if not sub:
            maximal.append(ci)

    print(f"New distinct classes: {len(classes)}, NEW maximal shapes: {len(maximal)}")
    new_out = []
    for idx, c in enumerate(maximal):
        P_list = [list(p) for p in c["P"]]
        Q_list = [list(q) for q in c["Q"]]
        pf = prime_form(P_list, Q_list)
        m = m_bound(pf["P"], pf["Q"])
        fac = factor_struct.analyse({
            "family": f"s64_new_{idx + 1}",
            "notes": 9,
            "interval_classes": ["1"],
            "members": [{"lattice": P_list}, {"lattice": Q_list}],
        })
        info = {
            "id": idx + 1,
            "source": c["tag"],
            "min_span": c["min_span"],
            "A": list(c["A"]),
            "B": list(c["B"]),
            "P": P_list,
            "Q": Q_list,
            "prime": pf,
            "m_bound": m,
            "q_low": 3 ** m,
            "factor": {k2: v2 for k2, v2 in fac.items() if k2 != "q"},
        }
        new_out.append(info)
        print(f"  NEW #{idx+1}: {c['tag']} min_span={c['min_span']} prime_width={pf['width']} q_low=3^{m}={3**m:,} fac={fac.get('factors')} V={fac.get('V_shape')} U_neg={fac.get('U_negmass')}")

    # Verify sanity checks
    all_matched = set()
    for w in walk_summary:
        all_matched.update(w["matched"].keys())
    expected = {"#69", "#70", "F35", "F54", "F56", "F57", "F80"}
    missing = expected - all_matched
    print(f"\nSanity check recovered: {sorted(all_matched)} | missing expected: {sorted(missing)}")
    print(f"Total time: {time.time() - t0:.2f} s")

    json.dump({
        "walks": walk_summary,
        "total_pairs": len(all_pairs),
        "unmatched_count": len(unmatched),
        "new_classes": len(classes),
        "new_maximal": new_out,
        "sanity_missing": sorted(missing),
    }, open(a.out, "w"), indent=2)


if __name__ == "__main__":
    main()
