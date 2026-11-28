#!/usr/bin/env python3
"""s64_extended.py (2026-11-27): Extended §6.4 verification on gvm (zero local compute).

Part 1: Exhaustively solve all 22 proven integer pairs (a, b) for:
    (x^5 - 1) A(x) = (x - 1)(1 + x^a)(1 + x^b) B(x)
    where a in {1, 2}, a < b <= 5*(a + 1), |A| = 4 (0 in A), |B| = 5 (0 in B),
    plus BFS of all 1 - x^d + x^{2d} lifts on B and A.

Part 2: Check split (3, 6) cyclotomic walk families:
  (2a) S_A = Phi_3 = (x^3 - 1)/(x - 1), S_B = (1 + x^a) * Phi_9:
       (x^3 - 1)^2 B(x) = (x - 1)(1 + x^a)(x^9 - 1) A(x), |A| = 3, |B| = 6
  (2b) S_A = Phi_3, S_B = (1 + x^a) * (1 + x^2 + x^4):
       (x^3 - 1) B(x) = (x - 1)(1 + x^a)(1 + x^2 + x^4) A(x), |A| = 3, |B| = 6

Classifies every non-trivial pair against shapes_catalog.json.

Usage (VM):
    PYTHONPATH=~/pylib:~/zruns/s6_2026-11-27 ~/tfenv/bin/python s64_extended.py \
        --catalog shapes_catalog.json --out s64_extended.json
"""
import argparse, collections, json, sys, time

from s64_walks import (
    poly_mul,
    is_pal,
    solve_walk,
    imset_2d,
    is_trivial_2d,
    make_pair,
    find_lifts,
)
from tworow_classify import prep_pattern, fast_image, prime_form, m_bound
import factor_struct


def solve_general_walk(ka, kb, lenA, lenB, time_limit_s=30.0):
    """Exact lowest-exponent backtracking solver for:
    sum_{a in A} ka * x^a + sum_{b in B} kb * x^b = 0
    requiring ka[0] == -1 and kb[0] == +1 (0 in A, 0 in B).
    """
    assert ka.get(0) == -1 and kb.get(0) == 1
    sols = []
    t0 = time.time()
    nodes = 0
    timed_out = False
    early_zero = 0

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
        nonlocal nodes, timed_out, early_zero
        if timed_out:
            return
        nodes += 1
        if nodes % 5000 == 0 and (time.time() - t0) > time_limit_s:
            timed_out = True
            return

        if not E:
            if len(A) == lenA and len(B) == lenB:
                sols.append((tuple(A), tuple(B)))
            else:
                early_zero += 1
            return
        if len(A) == lenA and len(B) == lenB:
            return

        e = min(E)
        c = E[e]
        mA = A[-1]
        mB = B[-1]
        start_t = max(mA, mB) + 1

        if len(A) < lenA and len(B) < lenB and start_t < e:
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
                if timed_out:
                    return

        if c == 1 and len(A) < lenA and e > mA:
            A.append(e)
            add_poly(E, ka, e)
            dfs(A, B, E)
            sub_poly(E, ka, e)
            A.pop()
        elif c == -1 and len(B) < lenB and e > mB:
            B.append(e)
            add_poly(E, kb, e)
            dfs(A, B, E)
            sub_poly(E, kb, e)
            B.pop()

    dfs([0], [0], E)
    return sols, nodes, timed_out, early_zero, time.time() - t0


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

    t0 = time.time()

    # =========================================================================
    # PART 1: All 22 proven integer pairs (a, b) for S_A = (1+x^a)(1+x^b), S_B = Phi_5
    # =========================================================================
    print("=== PART 1: All 22 proven integer (a, b) pairs for S_B = Phi_5 ===")
    pairs_22 = [(1, b) for b in range(2, 11)] + [(2, b) for b in range(3, 16)]
    assert len(pairs_22) == 22

    part1_summary = []
    all_pairs_p1 = []

    for (av, bv) in pairs_22:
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
            all_pairs_p1.append((f"p1_base({av},{bv})", A, B, P, Q, max(max(A), max(B))))

            queue = [(A, B, f"p1_base({av},{bv})")]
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
                            all_pairs_p1.append((ntag, cA, nB, nP, nQ, max(max(cA), max(nB))))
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
                            all_pairs_p1.append((ntag, nA, cB, nP, nQ, max(max(nA), max(cB))))
                            queue.append((nA, cB, ntag))

        max_span = max((max(max(A), max(B)) for A, B, _, _, _ in valid), default=0)
        max_lift_span = max((max(max(A), max(B)) for A, B, _, _, _, _ in lifted), default=0)
        dt = time.time() - ts
        print(
            f"  (a={av:2d}, b={bv:2d}): sols={len(sols):2d}, non_triv={len(valid):2d} (maxL={max_span:2d}), "
            f"lifts={len(lifted):2d} (maxL={max_lift_span:2d}), matched={dict(matched)}, {dt:.2f}s"
        )
        part1_summary.append({
            "a": av, "b": bv, "total_sols": len(sols),
            "non_triv_base": len(valid), "max_base_span": max_span,
            "lifts": len(lifted), "max_lift_span": max_lift_span,
            "matched": dict(matched), "time_s": round(dt, 3),
        })

    # =========================================================================
    # PART 2: Split (3, 6) cyclotomic walks
    # =========================================================================
    print("\n=== PART 2a: Split (3, 6) S_A = Phi_3, S_B = (1+x^a) * Phi_9 ===")
    # Equation: (x^3 - 1)^2 B(x) - (x - 1)(1 + x^a)(x^9 - 1) A(x) = 0
    # Wait: kb = (x^3 - 1)^2 = 1 - 2x^3 + x^6  (kb[0] = +1)
    #       ka = -(x - 1)(1 + x^a)(x^9 - 1)   (ka[0] = -1)
    part2_summary = []
    all_pairs_p2 = []
    kb_phi9 = {0: 1, 3: -2, 6: 1}
    for av in range(1, 9):
        ka_phi9 = poly_mul({0: -1}, poly_mul({0: -1, 1: 1}, poly_mul({0: 1, av: 1}, {0: -1, 9: 1})))
        sols, nodes, tout, ez, dt = solve_general_walk(ka_phi9, kb_phi9, 3, 6, time_limit_s=30.0)
        valid = []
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
            all_pairs_p2.append((f"p2_phi9(a={av})", A, B, P, Q, max(max(A), max(B))))
        print(
            f"  Phi_9 a={av}: sols={len(sols):2d}, non_triv={len(valid):2d}, nodes={nodes}, "
            f"early_zero={ez}, tout={tout}, matched={dict(matched)}, {dt:.2f}s"
        )
        part2_summary.append({
            "family": "phi9", "a": av, "total_sols": len(sols),
            "non_triv": len(valid), "nodes": nodes, "early_zero": ez,
            "timed_out": tout, "matched": dict(matched), "time_s": round(dt, 3),
        })

    print("\n=== PART 2b: Split (3, 6) S_A = Phi_3, S_B = (1+x^a) * (1 + x^2 + x^4) ===")
    # Equation: (x^3 - 1) B(x) - (x - 1)(1 + x^a)(1 + x^2 + x^4) A(x) = 0
    # Flip sign so B gets kb[0] = +1? No! Here (1-x^3) B(x) + (x-1)(1+x^a)(1+x^2+x^4) A(x) = 0:
    # B multiplier = (1 - x^3) -> kb[0] = +1!
    # A multiplier = (x - 1)(1 + x^a)(1 + x^2 + x^4) -> ka[0] = -1!
    kb_s6 = {0: 1, 3: -1}
    for av in range(1, 7):
        ka_s6 = poly_mul({0: -1, 1: 1}, poly_mul({0: 1, av: 1}, {0: 1, 2: 1, 4: 1}))
        sols, nodes, tout, ez, dt = solve_general_walk(ka_s6, kb_s6, 3, 6, time_limit_s=30.0)
        valid = []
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
            all_pairs_p2.append((f"p2_124(a={av})", A, B, P, Q, max(max(A), max(B))))
        print(
            f"  1+x^2+x^4 a={av}: sols={len(sols):2d}, non_triv={len(valid):2d}, nodes={nodes}, "
            f"early_zero={ez}, tout={tout}, matched={dict(matched)}, {dt:.2f}s"
        )
        part2_summary.append({
            "family": "1+x2+x4", "a": av, "total_sols": len(sols),
            "non_triv": len(valid), "nodes": nodes, "early_zero": ez,
            "timed_out": tout, "matched": dict(matched), "time_s": round(dt, 3),
        })

    # =========================================================================
    # Deduplicate & classify any unmatched pairs across Part 1 + Part 2
    # =========================================================================
    all_pairs = all_pairs_p1 + all_pairs_p2
    unmatched = [item for item in all_pairs if match_known(item[3], item[4]) is None]
    print(f"\nTotal pairs (Part 1 + Part 2): {len(all_pairs)}, unmatched: {len(unmatched)}")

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
            "family": f"s64_ext_new_{idx + 1}",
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

    print(f"Total time: {time.time() - t0:.2f} s")
    json.dump({
        "part1": part1_summary,
        "part2": part2_summary,
        "total_pairs": len(all_pairs),
        "unmatched_count": len(unmatched),
        "new_classes": len(classes),
        "new_maximal": new_out,
    }, open(a.out, "w"), indent=2)


if __name__ == "__main__":
    main()
