#!/usr/bin/env python3
"""s64_trackA.py (2026-11-28): Track A §6.4 theorem verification & edge-slice checks on gvm.

Part 1: Empirical verification of Theorems A, D1, C, B:
  - Theorem A (Trinomial Palindromic Product): v, q <= 18
  - Theorem D1 (Trinomial GCD): v <= 30
  - Theorem C (Exact Palindromic Divisor of Non-Palindromic 4-Note Sets): a3 <= 24
  - Theorem B (Coupled Two-Row k=9 Classification): all coupled hits in tworow-rs JSONLs

Part 2: Split (4, 5) with signed/unrestricted lifts M_m(x^d) = (1+x^{md})/(1+x^d) (m=3,5,7)
        and composite cyclotomic weight-1 lifts Phi_n(x^d) (n in {12,15,18,20,21,24,30}).

Part 3: Split (4, 5) with non-cyclotomic palindromic S_B of weight 5 (plain deg <= 16,
        small signed deg <= 10).

Part 4: Split (3, 6) remaining palindromic slices:
  - (4a) S_A = 1, S_B(1) = 2 signed palindromic deg <= 12 (proven exhaustive over all spans!)
  - (4b) S_A = Phi_3, S_B(1) = 6 plain palindromic deg <= 12 (gcd(S_B, Phi_3) = 1)

Part 5: Classify all non-trivial 2-D hits against shapes_catalog.json.

Usage (VM):
    PYTHONPATH=~/pylib:~/zruns/s6_2026-11-27 ~/tfenv/bin/python s64_trackA.py \
        --catalog shapes_catalog.json \
        --tworow-dir ~/zruns/s6_2026-11-27 \
        --out s64_trackA.json
"""
import argparse
import collections
import glob
import itertools
import json
import math
import os
import sys
import time

import sympy as sp

from s64_walks import poly_mul, is_pal, solve_walk, imset_2d, is_trivial_2d, make_pair
from s64_extended import solve_general_walk
from tworow_classify import prep_pattern, fast_image, prime_form, m_bound, is_row_palindromic
import factor_struct


def poly_dict_to_sympy(d, x):
    return sum(c * x**e for e, c in d.items() if c)


def sympy_to_poly_dict(expr, x):
    p = sp.Poly(expr, x, domain="ZZ")
    out = {}
    for (e,), c in p.terms():
        if c:
            out[int(e)] = int(c)
    return out


def normalize_poly_dict(d):
    nz = {e: c for e, c in d.items() if c}
    if not nz:
        return {}
    m = min(nz)
    out = {e - m: c for e, c in nz.items()}
    hi = max(out)
    if out[hi] < 0 and out[0] < 0:
        out = {e: -c for e, c in out.items()}
    return out


def is_pal_dict(d):
    nz = {e: c for e, c in d.items() if c}
    if not nz:
        return True
    lo, hi = min(nz), max(nz)
    pos = {e - lo: c for e, c in nz.items()}
    deg = hi - lo
    rev = {deg - e: c for e, c in pos.items()}
    return pos == rev or pos == {e: -c for e, c in rev.items()}


def v2(n):
    return (n & -n).bit_length() - 1


def is_prime_power(n):
    if n < 2:
        return False
    d = 2
    while d * d <= n:
        if n % d == 0:
            while n % d == 0:
                n //= d
            return n == 1
        d += 1
    return True


def verify_theorem_a(max_deg=18):
    t0 = time.time()
    tris = []
    for u in range(1, max_deg):
        for v in range(u + 1, max_deg + 1):
            tris.append((0, u, v))
    checked = 0
    failures = []
    for i, A in enumerate(tris):
        A_dict = {e: 1 for e in A}
        A_hi = A[-1]
        A_star = {A_hi - e: 1 for e in A}
        palA = is_pal(A)
        for j in range(i, len(tris)):
            V = tris[j]
            V_dict = {e: 1 for e in V}
            palV = is_pal(V)
            prod = poly_mul(A_star, V_dict)
            got = is_pal_dict(prod)
            exp = (A == V) or (palA and palV)
            checked += 1
            if got != exp:
                failures.append((A, V, got, exp))
    dt = time.time() - t0
    print(f"[Theorem A] Trinomial pairs checked (deg <= {max_deg}): {checked:,}, failures={len(failures)}, {dt:.2f}s")
    assert not failures, f"Theorem A failed on {failures[:5]}"
    return {"checked_pairs": checked, "max_deg": max_deg, "failures": len(failures), "time_s": round(dt, 3)}


def verify_theorem_d1(max_deg=30):
    t0 = time.time()
    x = sp.Symbol("x")
    checked = 0
    failures = []
    for u in range(1, max_deg):
        for v in range(u + 1, max_deg + 1):
            if 2 * u == v:
                continue
            checked += 1
            A = 1 + x**u + x**v
            As = x**v + x**(v - u) + 1
            G = sp.gcd(sp.Poly(A, x, domain="ZZ"), sp.Poly(As, x, domain="ZZ"))
            g = math.gcd(u, v)
            res = { (u // g) % 3, (v // g) % 3 }
            exp = sp.Poly(1 + x**g + x**(2 * g), x, domain="ZZ") if res == {1, 2} else sp.Poly(1, x, domain="ZZ")
            if G != exp:
                failures.append(((0, u, v), str(G.as_expr()), str(exp.as_expr())))
    dt = time.time() - t0
    print(f"[Theorem D1] Non-pal trinomials checked (deg <= {max_deg}): {checked:,}, failures={len(failures)}, {dt:.2f}s")
    assert not failures, f"Theorem D1 failed on {failures[:5]}"
    return {"checked": checked, "max_deg": max_deg, "failures": len(failures), "time_s": round(dt, 3)}


def verify_theorem_c(max_deg=24):
    t0 = time.time()
    x = sp.Symbol("x")
    checked = 0
    g1_4_count = 0
    failures = []
    for a1 in range(1, max_deg - 1):
        for a2 in range(a1 + 1, max_deg):
            for a3 in range(a2 + 1, max_deg + 1):
                if a1 + a2 == a3:
                    continue
                checked += 1
                A = sp.Poly(1 + x**a1 + x**a2 + x**a3, x, domain="ZZ")
                As = sp.Poly(1 + x**(a3 - a2) + x**(a3 - a1) + x**a3, x, domain="ZZ")
                G = sp.gcd(A, As)

                pairings = [(a1, a3 - a2), (a2, a3 - a1), (a3, a2 - a1)]
                exp_G = sp.Poly(1, x, domain="ZZ")
                active_r = set()
                for p, q in pairings:
                    if v2(p) == v2(q):
                        m = math.gcd(p, q)
                        active_r.add(v2(m))
                        exp_G = sp.lcm(exp_G, sp.Poly(1 + x**m, x, domain="ZZ"))

                if G != exp_G:
                    failures.append(("lcm_mismatch", (a1, a2, a3), str(G.as_expr()), str(exp_G.as_expr())))
                    if len(failures) >= 10:
                        break

                # Check square-free & cyclotomic decomposition
                _, flist = G.factor_list()
                if any(mult != 1 for _, mult in flist):
                    failures.append(("not_squarefree", (a1, a2, a3), str(flist)))

                # Identify cyclotomic index of each irreducible factor
                # Note 1 + x^m = prod_{d|m odd} Phi_{2^{v2(m)+1} * d}(x)
                # Using active_r, when G(1) == 4:
                g_at_1 = int(G.eval(1))
                if g_at_1 == 4:
                    g1_4_count += 1
                    if len(active_r) != 2:
                        failures.append(("g4_active_r", (a1, a2, a3), sorted(active_r)))
                    else:
                        r1, r2 = sorted(active_r)
                        # Check exact irreducible factor list: must contain Phi_{2^{r1+1}}, Phi_{2^{r2+1}},
                        # and every other factor must divide 1+x^{2^r * d} (r in {r1,r2}, d>=3 odd)
                        pp_exps = {sp.Poly(1 + x**(2**r1), x, domain="ZZ"), sp.Poly(1 + x**(2**r2), x, domain="ZZ")}
                        pp_found = set()
                        for fac, _ in flist:
                            if fac in pp_exps:
                                pp_found.add(fac)
                            else:
                                # Must evaluate to +-1 at 1 (non-prime-power cyclotomic)
                                if abs(int(fac.eval(1))) != 1:
                                    failures.append(("extra_pp", (a1, a2, a3), str(fac.as_expr())))
                                # Check fac divides some (1 + x^{2^r * d}) for r in {r1, r2}
                                ok_div = False
                                for p, q in pairings:
                                    if v2(p) == v2(q):
                                        m = math.gcd(p, q)
                                        if sp.rem(sp.Poly(1 + x**m, x, domain="ZZ"), fac) == 0:
                                            ok_div = True
                                            break
                                if not ok_div:
                                    failures.append(("bad_fac", (a1, a2, a3), str(fac.as_expr())))
                        if pp_found != pp_exps:
                            failures.append(("missing_pp", (a1, a2, a3), len(pp_found)))
    dt = time.time() - t0
    print(f"[Theorem C] Non-pal 4-note sets checked (a3 <= {max_deg}): {checked:,}, G(1)=4 cases={g1_4_count:,}, failures={len(failures)}, {dt:.2f}s")
    assert not failures, f"Theorem C failed: {failures[:5]}"
    return {"checked": checked, "g1_4_count": g1_4_count, "max_deg": max_deg, "failures": len(failures), "time_s": round(dt, 3)}


def orient_coupled_hit(P, Q):
    """Orient two-row P, Q so P has |A| <= |B|, Q has |C| = |A|, |D| = |B|, shifted to min=0."""
    def split_rows(pts):
        r0 = sorted(p[0] for p in pts if p[1] == 0)
        r1 = sorted(p[0] for p in pts if p[1] == 1)
        return r0, r1

    A, B = split_rows(P)
    if len(A) > len(B):
        A, B = B, A
    C, D = split_rows(Q)
    if len(C) != len(A):
        # Swap rows via Q -> -Q (negates x and swaps row 0 <-> row 1)
        C, D = [-x for x in reversed(D)], [-x for x in reversed(C)]
    assert len(C) == len(A) and len(D) == len(B)
    shift = lambda r: tuple(x - r[0] for x in r)
    return shift(A), shift(B), shift(C), shift(D)


def verify_theorem_b(tworow_dir, type1_prep):
    t0 = time.time()
    x = sp.Symbol("x")
    files = sorted(glob.glob(os.path.join(tworow_dir, "hits_k9*.jsonl")))
    coupled = []
    for fn in files:
        with open(fn) as f:
            for line in f:
                h = json.loads(line)
                if not is_row_palindromic(h["P"], h["Q"]):
                    coupled.append((os.path.basename(fn), h))

    failures = []
    splits = collections.Counter()
    gcds = collections.Counter()
    m_terms = collections.Counter()

    for fn, h in coupled:
        A, B, C, D = orient_coupled_hit(h["P"], h["Q"])
        splits[(len(A), len(B))] += 1
        if (len(A), len(B)) != (3, 6):
            failures.append(("split", fn, (len(A), len(B))))
            continue

        revA = tuple(A[-1] - v for v in reversed(A))
        # Check whether C == revA or C == A (if C == A, check A^* B == C^* D holds by flipping Q -> -Q)
        if C != revA:
            # Try Q -> -Q ONLY if |A|==|B| (not here), else C must equal revA
            failures.append(("C_ne_Astar", fn, A, C))
            continue

        Ap = sp.Poly(sum(x**e for e in A), x, domain="ZZ")
        Bp = sp.Poly(sum(x**e for e in B), x, domain="ZZ")
        Cp = sp.Poly(sum(x**e for e in C), x, domain="ZZ")
        Dp = sp.Poly(sum(x**e for e in D), x, domain="ZZ")

        G = sp.gcd(Ap, Cp)
        gcds[str(G.as_expr())] += 1

        Ared = sp.quo(Ap, G)
        Cred = sp.quo(Cp, G)
        M1, r1 = sp.div(Bp, Ared)
        M2, r2 = sp.div(Dp, Cred)
        if not r1.is_zero or not r2.is_zero or M1 != M2:
            # Also check if D/Cred is shifted multiple of M1 (could happen if relative x-shift flipped)
            failures.append(("not_common_M", fn, str(r1.as_expr()), str(r2.as_expr()), str(M1.as_expr()), str(M2.as_expr())))
            continue

        m_terms[len(M1.terms())] += 1
        # Check (B, D) is a linear projection of type 1 (k=6)
        B_pts = [(v, 0) for v in B]
        D_pts = [(v, 0) for v in D]
        if not fast_image(type1_prep, B_pts, D_pts):
            failures.append(("not_type1_proj", fn, B, D))

    dt = time.time() - t0
    print(
        f"[Theorem B] Coupled k=9 pairs scanned across {len(files)} files: {len(coupled)}, "
        f"splits={dict(splits)}, gcd(A,A*)={dict(gcds)}, M_terms={dict(m_terms)}, "
        f"failures={len(failures)}, {dt:.2f}s"
    )
    assert not failures, f"Theorem B failed: {failures[:5]}"
    return {
        "files": [os.path.basename(f) for f in files],
        "coupled_count": len(coupled),
        "splits": {f"{k[0]},{k[1]}": v for k, v in splits.items()},
        "gcd_dist": dict(gcds),
        "M_terms_dist": dict(m_terms),
        "failures": len(failures),
        "time_s": round(dt, 3),
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--tworow-dir", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    t_start = time.time()
    cat = json.load(open(a.catalog))
    known_k9 = []
    type1_prep = None
    for s in cat:
        if s["k"] == 9:
            known_k9.append((s["name"], s.get("dim", 2), prep_pattern(s["P"], s["Q"])))
        elif s["k"] == 6 and s["name"] == "type 1":
            type1_prep = prep_pattern(s["P"], s["Q"])
    known_k9.sort(key=lambda z: z[1])
    assert type1_prep is not None

    def match_known_k9(P, Q):
        PA = [tuple(p) for p in P]
        QA = [tuple(q) for q in Q]
        for name, dim, prep in known_k9:
            if fast_image(prep, PA, QA):
                return name
        return None

    # =========================================================================
    # PART 1: Theorems A, D1, C, B verification
    # =========================================================================
    p1 = {
        "theorem_A": verify_theorem_a(18),
        "theorem_D1": verify_theorem_d1(30),
        "theorem_C": verify_theorem_c(24),
        "theorem_B": verify_theorem_b(a.tworow_dir, type1_prep),
    }

    collected_pairs = []  # (tag, A, B, P, Q, span)

    def record_sols(tag, sols, extra_info=None):
        nontriv = 0
        matched = collections.Counter()
        for A, B in sols:
            if is_pal(A) and is_pal(B):
                continue
            P, Q = make_pair(A, B)
            if imset_2d(P) != imset_2d(Q) or is_trivial_2d(P, Q):
                continue
            nontriv += 1
            m = match_known_k9(P, Q)
            if m:
                matched[m] += 1
            collected_pairs.append((tag, A, B, P, Q, max(max(A), max(B))))
        return nontriv, dict(matched)

    # =========================================================================
    # PART 2: Split (4, 5) signed/unrestricted M_m lifts & composite Phi_n
    # =========================================================================
    print("\n=== PART 2: Split (4, 5) M_m(x^d) and Phi_n(x^d) walks ===")
    p2_runs = []

    # 2a. Direct walk for M_m(x^d) = (1 + x^{m*d})/(1 + x^d):
    #     (x^5 - 1)(1 + x^{m*d}) A(x) - (x - 1)(1 + x^d)(1 + x^a)(1 + x^b) B(x) = 0
    m_Configs = [
        (3, [(1, 2), (1, 4), (1, 3), (2, 4)], range(1, 11)),
        (5, [(1, 2), (1, 4)], range(1, 7)),
        (7, [(1, 2), (1, 4)], range(1, 7)),
    ]
    for mval, ab_list, d_range in m_Configs:
        for av, bv in ab_list:
            for dv in d_range:
                ka = poly_mul({0: -1, 5: 1}, {0: 1, mval * dv: 1})  # ka[0] == -1
                kb = poly_mul(
                    {0: 1, 1: -1},
                    poly_mul({0: 1, dv: 1}, poly_mul({0: 1, av: 1}, {0: 1, bv: 1})),
                )  # kb[0] == +1
                sols, nodes, tout, ez, dt = solve_general_walk(ka, kb, 4, 5, time_limit_s=15.0)
                tag = f"M{mval}(a={av},b={bv},d={dv})"
                nt, mk = record_sols(tag, sols)
                if nt or tout:
                    print(f"  {tag}: sols={len(sols)}, non_triv={nt}, tout={tout}, matched={mk}, {dt:.2f}s")
                p2_runs.append({
                    "kind": f"M_{mval}", "a": av, "b": bv, "d": dv,
                    "sols": len(sols), "non_triv": nt, "matched": mk,
                    "timed_out": tout, "nodes": nodes, "time_s": round(dt, 3),
                })

    # Verify F56 and F57 were recovered
    p2_matched_all = set()
    for r in p2_runs:
        p2_matched_all.update(r["matched"].keys())
    assert "F56" in p2_matched_all and "F57" in p2_matched_all, f"Missing F56/F57 in Part 2: {p2_matched_all}"

    # 2b. Direct multiplicative Phi_n(x^d) lift checks on the 5 base solutions (#69, #70, F35, F54, F80)
    x = sp.Symbol("x")
    base_sols = []
    for av, bv in [(1, 2), (1, 4)]:
        for A, B in solve_walk(av, bv, p_step=5, q_step=1):
            if is_pal(A) and is_pal(B):
                continue
            P, Q = make_pair(A, B)
            if imset_2d(P) == imset_2d(Q) and not is_trivial_2d(P, Q):
                base_sols.append((av, bv, A, B))

    phi_n_list = [12, 15, 18, 20, 21, 24, 30]
    phi_lift_hits = []
    for n in phi_n_list:
        phi_d = sympy_to_poly_dict(sp.cyclotomic_poly(n, x), x)
        for dv in range(1, 16):
            lift_poly = {e * dv: c for e, c in phi_d.items()}
            for av, bv, A, B in base_sols:
                for side, exps, other, tlen in (("B", B, A, 5), ("A", A, B, 4)):
                    prod = poly_mul({e: 1 for e in exps}, lift_poly)
                    if len(prod) == tlen and all(v == 1 for v in prod.values()):
                        pts = sorted(prod)
                        lo = pts[0]
                        n_exps = tuple(p - lo for p in pts)
                        nA, nB = (other, n_exps) if side == "B" else (n_exps, other)
                        P, Q = make_pair(nA, nB)
                        if imset_2d(P) == imset_2d(Q) and not is_trivial_2d(P, Q):
                            mk = match_known_k9(P, Q)
                            tag = f"base_lift_Phi{n}(a={av},b={bv},d={dv},{side})"
                            collected_pairs.append((tag, nA, nB, P, Q, max(max(nA), max(nB))))
                            phi_lift_hits.append((tag, mk))
    print(f"  Direct Phi_n (n in {phi_n_list}, d=1..15) lifts on base shapes: {len(phi_lift_hits)} hits -> {phi_lift_hits}")

    # 2c. Direct walk (unrestricted B / Phi_n) for Phi_12(x^d) and Phi_15(x^d) at (1,2), (1,4), d=1..4
    for n in (12, 15):
        phi_d = sympy_to_poly_dict(sp.cyclotomic_poly(n, x), x)
        for av, bv in [(1, 2), (1, 4)]:
            for dv in range(1, 5):
                lift_poly = {e * dv: c for e, c in phi_d.items()}
                # -Phi_5(x) * Phi_n(x^d) * A(x) + (1+x^a)(1+x^b) * B(x) = 0  (ka[0]=-1, kb[0]=+1)
                ka = poly_mul({0: -1, 1: -1, 2: -1, 3: -1, 4: -1}, lift_poly)
                kb = poly_mul({0: 1, av: 1}, {0: 1, bv: 1})
                sols, nodes, tout, ez, dt = solve_general_walk(ka, kb, 4, 5, time_limit_s=15.0)
                tag = f"walk_Phi{n}(a={av},b={bv},d={dv})"
                nt, mk = record_sols(tag, sols)
                if nt or tout:
                    print(f"  {tag}: sols={len(sols)}, non_triv={nt}, tout={tout}, matched={mk}, {dt:.2f}s")
                p2_runs.append({
                    "kind": f"walk_Phi{n}", "a": av, "b": bv, "d": dv,
                    "sols": len(sols), "non_triv": nt, "matched": mk,
                    "timed_out": tout, "nodes": nodes, "time_s": round(dt, 3),
                })

    # =========================================================================
    # PART 3: Split (4, 5) non-cyclotomic palindromic S_B of weight 5
    # =========================================================================
    print("\n=== PART 3: Split (4, 5) non-cyclotomic palindromic S_B (weight 5) ===")
    p3_runs = []

    # 3a. Primitive plain 5-term palindromic S_B(x) = 1 + x^u + x^h + x^{2h-u} + x^{2h}, 1 <= u < h <= 8
    plain_sb5 = []
    for h in range(2, 9):
        for u in range(1, h):
            if math.gcd(u, h) != 1:
                continue
            if (u, h) == (1, 2):  # Phi_5 already solved
                continue
            sb = {0: 1, u: 1, h: 1, 2 * h - u: 1, 2 * h: 1}
            plain_sb5.append(((u, h), sb))

    print(f"  Testing {len(plain_sb5)} primitive plain weight-5 S_B (deg <= 16) x 3 (a,b) pairs...")
    for (u, h), sb in plain_sb5:
        ka = {e: -c for e, c in sb.items()}  # ka[0] = -1
        for av, bv in [(1, 2), (1, 4), (2, 4)]:
            kb = poly_mul({0: 1, av: 1}, {0: 1, bv: 1})
            sols, nodes, tout, ez, dt = solve_general_walk(ka, kb, 4, 5, time_limit_s=15.0)
            tag = f"plainSB5(u={u},h={h},a={av},b={bv})"
            nt, mk = record_sols(tag, sols)
            if nt or tout:
                print(f"  {tag}: sols={len(sols)}, non_triv={nt}, tout={tout}, matched={mk}, {dt:.2f}s")
            p3_runs.append({
                "kind": "plain_SB5", "u": u, "h": h, "a": av, "b": bv,
                "sols": len(sols), "non_triv": nt, "matched": mk,
                "timed_out": tout, "time_s": round(dt, 3),
            })

    # 3b. Signed palindromic weight-5 S_B: deg <= 10 (coeffs in {-1,0,1}) + deg <= 8 (coeffs in {-1,0,1,2})
    signed_sb5 = {}
    for h in range(2, 6):
        coeff_opts = [-1, 0, 1, 2] if h <= 4 else [-1, 0, 1]
        for mid in coeff_opts:
            for half in itertools.product(coeff_opts, repeat=h - 1):
                if 2 + mid + 2 * sum(half) != 5:
                    continue
                if mid >= 0 and all(c >= 0 for c in half):
                    continue
                d = {0: 1, 2 * h: 1}
                if mid:
                    d[h] = mid
                for i, c in enumerate(half, start=1):
                    if c:
                        d[i] = c
                        d[2 * h - i] = c
                key = tuple(sorted(d.items()))
                signed_sb5[key] = d

    print(f"  Testing {len(signed_sb5)} signed palindromic weight-5 S_B at (a,b)=(1,2)...")
    kb12 = poly_mul({0: 1, 1: 1}, {0: 1, 2: 1})
    for key, sb in sorted(signed_sb5.items()):
        ka = {e: -c for e, c in sb.items()}
        sols, nodes, tout, ez, dt = solve_general_walk(ka, kb12, 4, 5, time_limit_s=15.0)
        tag = f"signedSB5({dict(sb)})"
        nt, mk = record_sols(tag, sols)
        if nt or tout:
            print(f"  {tag}: sols={len(sols)}, non_triv={nt}, tout={tout}, matched={mk}, {dt:.2f}s")
        p3_runs.append({
            "kind": "signed_SB5", "deg": max(sb), "sols": len(sols),
            "non_triv": nt, "matched": mk, "timed_out": tout, "time_s": round(dt, 3),
        })

    # =========================================================================
    # PART 4: Split (3, 6) remaining palindromic slices
    # =========================================================================
    print("\n=== PART 4: Split (3, 6) remaining palindromic slices ===")

    # 4a. S_A = 1, S_B(1) = 2 signed palindromic deg <= 12, coeffs in {-1, 0, 1}
    #     Theorem in plan/notes: any non-pal 3-note A = 1 + x^u + x^v giving B = S_B * A in {0,1}
    #     must have u < D and v < 2*D (since any -1 at j in S_B forces u <= j < D and v - u <= j' < D).
    signed_sb2 = []
    for D in range(2, 13):
        if D % 2 == 0:
            h = D // 2
            # mid coeff c_h must be even -> 0 for {-1, 0, 1}
            for half in itertools.product([-1, 0, 1], repeat=h - 1):
                if sum(half) != 0 or all(c == 0 for c in half):
                    continue
                d = {0: 1, D: 1}
                for i, c in enumerate(half, start=1):
                    if c:
                        d[i] = c
                        d[D - i] = c
                signed_sb2.append((D, d))
        else:
            h = (D - 1) // 2
            for half in itertools.product([-1, 0, 1], repeat=h):
                if sum(half) != 0 or all(c == 0 for c in half):
                    continue
                d = {0: 1, D: 1}
                for i, c in enumerate(half, start=1):
                    if c:
                        d[i] = c
                        d[D - i] = c
                signed_sb2.append((D, d))

    sb2_hits = 0
    sb2_matched = collections.Counter()
    for D, sb in signed_sb2:
        for u in range(1, D):
            for v in range(u + 1, 2 * D):
                if 2 * u == v:
                    continue
                A = (0, u, v)
                B_poly = poly_mul(sb, {0: 1, u: 1, v: 1})
                if len(B_poly) == 6 and all(c == 1 for c in B_poly.values()):
                    B = tuple(sorted(B_poly))
                    P, Q = make_pair(A, B)
                    if imset_2d(P) == imset_2d(Q) and not is_trivial_2d(P, Q):
                        sb2_hits += 1
                        m = match_known_k9(P, Q)
                        if m:
                            sb2_matched[m] += 1
                        collected_pairs.append((f"split36_SA1_SB2(D={D})", A, B, P, Q, max(max(A), max(B))))

    print(f"  4a (S_A=1, signed S_B(1)=2, D<=12, exhaustive all spans): {len(signed_sb2)} S_B checked, non_triv hits={sb2_hits}, matched={dict(sb2_matched)}")

    # 4b. S_A = Phi_3, S_B(1) = 6 plain palindromic deg <= 12, gcd(S_B, Phi_3) = 1
    plain_sb6 = []
    for D in range(5, 13):
        if D % 2 == 0:
            # 6 terms symmetric => mid coeff c_h must be even -> 0 for 0/1; pick 2 indices in 1..h-1
            h = D // 2
            for idxs in itertools.combinations(range(1, h), 2):
                d = {0: 1, D: 1}
                for i in idxs:
                    d[i] = 1
                    d[D - i] = 1
                p_sp = sp.Poly(poly_dict_to_sympy(d, x), x, domain="ZZ")
                if sp.rem(p_sp, sp.Poly(1 + x + x**2, x, domain="ZZ")).is_zero:
                    continue
                plain_sb6.append((D, d))
        else:
            # 6 terms symmetric => endpoints + 2 pairs in 1..(D-1)//2
            h = (D - 1) // 2
            for idxs in itertools.combinations(range(1, h + 1), 2):
                d = {0: 1, D: 1}
                for i in idxs:
                    d[i] = 1
                    d[D - i] = 1
                p_sp = sp.Poly(poly_dict_to_sympy(d, x), x, domain="ZZ")
                if sp.rem(p_sp, sp.Poly(1 + x + x**2, x, domain="ZZ")).is_zero:
                    continue
                plain_sb6.append((D, d))

    print(f"  4b (S_A=Phi_3, plain S_B(1)=6, D<=12, coprime to Phi_3): testing {len(plain_sb6)} polynomials...")
    p4b_hits = 0
    p4b_touts = 0
    p4b_matched = collections.Counter()
    kb_4b = {0: 1, 3: -1}  # (1 - x^3) B(x) + (x - 1) S_B(x) A(x) = 0
    for D, sb in plain_sb6:
        ka = poly_mul({0: -1, 1: 1}, sb)  # ka[0] = -1
        sols, nodes, tout, ez, dt = solve_general_walk(ka, kb_4b, 3, 6, time_limit_s=15.0)
        if tout:
            p4b_touts += 1
        nt, mk = record_sols(f"split36_Phi3_SB6(D={D})", sols)
        p4b_hits += nt
        for k2, v2 in mk.items():
            p4b_matched[k2] += v2
        if nt or tout:
            print(f"    D={D} sb={sorted(sb)}: sols={len(sols)}, non_triv={nt}, tout={tout}, matched={mk}, {dt:.2f}s")

    # =========================================================================
    # PART 5: Check all collected hits for any NEW maximal 2-D shape
    # =========================================================================
    unmatched = [item for item in collected_pairs if match_known_k9(item[3], item[4]) is None]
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

    new_out = []
    for idx, c in enumerate(maximal):
        P_list = [list(p) for p in c["P"]]
        Q_list = [list(q) for q in c["Q"]]
        pf = prime_form(P_list, Q_list)
        m = m_bound(pf["P"], pf["Q"])
        fac = factor_struct.analyse({
            "family": f"trackA_new_{idx + 1}",
            "notes": 9,
            "interval_classes": ["1"],
            "members": [{"lattice": P_list}, {"lattice": Q_list}],
        })
        new_out.append({
            "id": idx + 1, "source": c["tag"], "min_span": c["min_span"],
            "A": list(c["A"]), "B": list(c["B"]), "P": P_list, "Q": Q_list,
            "prime": pf, "m_bound": m, "q_low": 3 ** m,
            "factor": {k2: v2 for k2, v2 in fac.items() if k2 != "q"},
        })

    tot_dt = time.time() - t_start
    print(f"\n=== PART 5 SUMMARY ===")
    print(f"Total non-trivial pairs collected (Parts 2-4): {len(collected_pairs)}")
    print(f"Unmatched: {len(unmatched)}, NEW classes: {len(classes)}, NEW maximal: {len(maximal)}")
    print(f"Total elapsed: {tot_dt:.2f}s")

    out_obj = {
        "part1": p1,
        "part2": {"runs": p2_runs, "phi_lift_hits": phi_lift_hits},
        "part3": {"plain_count": len(plain_sb5), "signed_count": len(signed_sb5), "runs": p3_runs},
        "part4": {
            "sa1_sb2_count": len(signed_sb2), "sa1_sb2_nontriv": sb2_hits, "sa1_sb2_matched": dict(sb2_matched),
            "phi3_sb6_count": len(plain_sb6), "phi3_sb6_nontriv": p4b_hits, "phi3_sb6_touts": p4b_touts,
            "phi3_sb6_matched": dict(p4b_matched),
        },
        "total_collected": len(collected_pairs),
        "unmatched_count": len(unmatched),
        "new_classes": len(classes),
        "new_maximal": new_out,
        "total_time_s": round(tot_dt, 3),
    }
    with open(a.out, "w") as f:
        json.dump(out_obj, f, indent=2)
    print(f"Wrote {a.out}")


if __name__ == "__main__":
    main()
