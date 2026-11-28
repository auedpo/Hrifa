#!/usr/bin/env python3
"""shape_commas.py (2026-11-28): Z-breaking commas, internal near-commas, and EDO survival
across all 22 shapes in tables/shapes9/shapes_catalog.json.

Usage (VM):
    PYTHONPATH=~/pylib:~/zruns/s6_2026-11-27 ~/tfenv/bin/python shape_commas.py \
        --catalog shapes_catalog.json --out shape_commas.json
"""
import argparse, collections, json, math, sys
from fractions import Fraction as F

import type_image

KNOWN_COMMAS = {
    (32805, 32768): "schisma (1.95c)",
    (225, 224): "septimal kleisma (7.71c)",
    (15625, 15552): "kleisma (8.11c)",
    (126, 125): "small septimal semicomma (13.79c)",
    (245, 243): "minor bohlen-pierce diesis (14.19c)",
    (81, 80): "syntonic comma (21.51c)",
    (531441, 524288): "Pythagorean comma (23.46c)",
    (64, 63): "septimal comma (27.26c)",
    (49, 48): "septimal 1/6-tone (35.70c)",
    (128, 125): "enharmonic diesis (41.06c)",
    (36, 35): "septimal diesis (48.77c)",
    (25, 24): "classic chromatic semitone (70.67c)",
    (135, 128): "major chroma / limma (92.18c)",
    (243, 224): "septimal chroma (140.95c)",
    (243, 160): "243/160 (~723.7c -> 476.3c)",
}

EDOS = [12, 15, 17, 19, 22, 24, 26, 27, 29, 31, 34, 41, 43, 46, 50, 53, 58, 72]


def tr_canon_1d(vals):
    m = min(vals)
    return tuple(sorted(v - m for v in vals))


def vec_to_ratio_cents(e, primes):
    """Given exponent vector `e` over `primes`, return ((num, den), cents_abs, ratio_str, tag)."""
    if all(x == 0 for x in e):
        return (1, 1), 0.0, "1/1", "unison"
    val = sum(x * math.log2(p) for x, p in zip(e, primes))
    t = -round(val)
    cents = 1200.0 * (val + t)
    if cents < 0:
        e = [-x for x in e]
        val = -val
        t = -round(val)
        cents = 1200.0 * (val + t)
    num = 1
    den = 1
    for x, p in zip(e, primes):
        if x > 0:
            num *= p ** x
        elif x < 0:
            den *= p ** (-x)
    if t > 0:
        num *= 2 ** t
    elif t < 0:
        den *= 2 ** (-t)
    g = math.gcd(num, den)
    num //= g
    den //= g
    tag = KNOWN_COMMAS.get((num, den), "")
    return (num, den), cents, f"{num}/{den}", tag


def vec_to_odd_ratio(e, primes):
    """Octave-reduced ratio in [1, 2) for positive-cents orientation."""
    val = sum(x * math.log2(p) for x, p in zip(e, primes))
    # shift into [0, 1)
    k2 = -math.floor(val)
    num = 1
    den = 1
    for x, p in zip(e, primes):
        if x > 0:
            num *= p ** x
        elif x < 0:
            den *= p ** (-x)
    if k2 > 0:
        num *= 2 ** k2
    elif k2 < 0:
        den *= 2 ** (-k2)
    g = math.gcd(num, den)
    num //= g
    den //= g
    cents = 1200.0 * (val + k2)
    return (num, den), cents


def find_z_breakers_2d(P, Q, k):
    """Find all primitive vectors (vx, vy) with 0 <= vy <= 25, |vx| <= 40 whose kernel projection
    collapses (P, Q) cleanly (no collisions) into equal or mirror 1-D sets.
    """
    breakers = []
    seen_dirs = set()
    cand_vecs = [(1, 0)]
    for vy in range(1, 26):
        for vx in range(-40, 41):
            if math.gcd(abs(vx), vy) == 1:
                cand_vecs.append((vx, vy))
    for vx, vy in cand_vecs:
        if (vx, vy) in seen_dirs:
            continue
        seen_dirs.add((vx, vy))
        # phi(x, y) = vy * x - vx * y vanishes on (vx, vy)
        p1 = [vy * p[0] - vx * p[1] for p in P]
        q1 = [vy * q[0] - vx * q[1] for q in Q]
        if len(set(p1)) != k or len(set(q1)) != k:
            continue
        cp = tr_canon_1d(p1)
        cq = tr_canon_1d(q1)
        cm = tr_canon_1d([-x for x in p1])
        kind = None
        if cq == cp:
            kind = "equal"
        elif cq == cm:
            kind = "mirror"
        if kind:
            breakers.append({"v": [vx, vy], "kind": kind})
    return breakers


def edo_status(P, Q, primes, k):
    out = {}
    for N in EDOS:
        val = [round(N * math.log2(p)) for p in primes]
        pe = sorted({sum(x * g for x, g in zip(pt, val)) % N for pt in P})
        qe = sorted({sum(x * g for x, g in zip(qt, val)) % N for qt in Q})
        if len(pe) < k or len(qe) < k:
            out[N] = "collide"
            continue
        if any(sorted((x + t) % N for x in pe) == qe for t in range(N)):
            out[N] = "equal"
        elif any(sorted((-x + t) % N for x in pe) == qe for t in range(N)):
            out[N] = "mirror"
        else:
            out[N] = "Z-pair"
    return out


def internal_gaps(P, primes):
    """Compute tightest adjacent step in P and smallest gap between two distinct intervals of P."""
    # Octave-reduced note pitches in [0, 1200)
    notes = []
    for pt in P:
        v = sum(x * math.log2(p) for x, p in zip(pt, primes))
        c = (1200.0 * v) % 1200.0
        notes.append((c, pt))
    notes.sort()
    min_step = 1200.0
    min_step_vec = None
    for i in range(len(notes)):
        c1, p1 = notes[i]
        c2, p2 = notes[(i + 1) % len(notes)]
        gap = (c2 - c1) % 1200.0
        if gap < min_step:
            min_step = gap
            min_step_vec = [b - a for a, b in zip(p1, p2)]

    # All directed distinct intervals in (0, 1200)
    iv_map = {}
    for i in range(len(P)):
        for j in range(len(P)):
            if i == j:
                continue
            d = tuple(P[j][r] - P[i][r] for r in range(len(primes)))
            val = sum(x * math.log2(p) for x, p in zip(d, primes))
            c = (1200.0 * val) % 1200.0
            if d not in iv_map:
                iv_map[d] = c
    ivs = sorted((c, d) for d, c in iv_map.items())
    min_iv_gap = 1200.0
    min_iv_comma = None
    for i in range(len(ivs) - 1):
        c1, d1 = ivs[i]
        c2, d2 = ivs[i + 1]
        gap = c2 - c1
        if 1e-9 < gap < min_iv_gap:
            min_iv_gap = gap
            diff_e = [b - a for a, b in zip(d1, d2)]
            (num, den), cc, rstr, tag = vec_to_ratio_cents(diff_e, primes)
            min_iv_comma = {"ratio": rstr, "cents": round(cc, 3), "tag": tag, "vec": diff_e}

    sr, sc, sstr, stag = vec_to_ratio_cents(min_step_vec, primes)
    return {
        "min_step": {"ratio": sstr, "cents": round(sc, 3), "tag": stag},
        "min_interval_gap": min_iv_comma,
    }


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--catalog", required=True)
    ap.add_argument("--out", required=True)
    a = ap.parse_args()

    cat = json.load(open(a.catalog))
    results = []

    for s in cat:
        k = s["k"]
        name = s["name"]
        dim = s["dim"]
        entry = {
            "k": k,
            "name": name,
            "dim": dim,
            "first_q": s.get("first_q"),
            "z_breakers": [],
            "first_commas": [],
            "edo_survival": None,
            "internal": None,
        }

        if dim == 2 and "prime" in s:
            PP = s["prime"]["P"]
            QQ = s["prime"]["Q"]
            breakers = find_z_breakers_2d(PP, QQ, k)
            entry["z_breakers"] = breakers

            if s.get("first"):
                FP = s["first"]["P"]
                FQ = s["first"]["Q"]
                primes = s["first"]["primes"]
                w = type_image.image(
                    ([tuple(F(x) for x in p) for p in PP], [tuple(F(x) for x in q) for q in QQ]),
                    ([tuple(F(x) for x in p) for p in FP], [tuple(F(x) for x in q) for q in FQ]),
                )
                assert w is not None, f"type_image failed for {name}"
                L = [[F(x) for x in row] for row in w["L"]]
                fc_list = []
                for b in breakers:
                    vx, vy = b["v"]
                    ev_f = [L[r][0] * vx + L[r][1] * vy for r in range(len(L))]
                    if all(x.denominator == 1 for x in ev_f):
                        ev = [int(x) for x in ev_f]
                        _, cc, rstr, tag = vec_to_ratio_cents(ev, primes)
                        fc_list.append({
                            "v": [vx, vy],
                            "kind": b["kind"],
                            "ji_vec": ev,
                            "ratio": rstr,
                            "cents": round(cc, 3),
                            "tag": tag,
                        })
                fc_list.sort(key=lambda z: z["cents"])
                entry["first_commas"] = fc_list

        if s.get("first"):
            FP = s["first"]["P"]
            FQ = s["first"]["Q"]
            primes = s["first"]["primes"]
            entry["edo_survival"] = edo_status(FP, FQ, primes, k)
            entry["internal"] = internal_gaps(FP, primes)

        results.append(entry)

    # Built-in sanity assertions
    by_name = {r["name"]: r for r in results}
    assert by_name["type 1"]["edo_survival"][12] == "Z-pair", "type 1 must survive 12-EDO"
    t19 = by_name["type 19"]
    for n in [12, 19, 31, 43, 50]:
        assert t19["edo_survival"][n] == "mirror", f"type 19 must mirror in {n}-EDO"
    for n in [22, 34, 41, 53, 72]:
        assert t19["edo_survival"][n] == "Z-pair", f"type 19 must survive in {n}-EDO"
    assert any(c["ratio"] == "81/80" for c in t19["first_commas"]), "type 19 must find 81/80"

    # Print readable report
    print(f"{'k':>1} {'Shape':<16} {'d':>1} {'first_q':>10} | {'Z-breakers (abstract)':<22} | {'First realization commas (smallest 2)':<38} | {'Internal gap':<22} | Surviving EDOs (<=72)")
    print("-" * 165)
    for r in results:
        fq = str(r["first_q"]) if r["first_q"] else "-"
        zb = ", ".join(f"{b['v'][0]}:{b['v'][1]}({b['kind'][0]})" for b in r["z_breakers"][:3]) or "-"
        if len(r["z_breakers"]) > 3:
            zb += f" (+{len(r['z_breakers'])-3})"
        fc = ", ".join(f"{c['ratio']}({c['cents']}c)" for c in r["first_commas"][:2]) or "-"
        ig = "-"
        if r["internal"] and r["internal"]["min_interval_gap"]:
            g = r["internal"]["min_interval_gap"]
            ig = f"{g['ratio']} ({g['cents']}c)"
        surv = "-"
        if r["edo_survival"]:
            ok_edos = [str(n) for n in EDOS if r["edo_survival"][n] == "Z-pair"]
            surv = ",".join(ok_edos) if ok_edos else "NONE"
        print(f"{r['k']:>1} {r['name']:<16} {r['dim']:>1} {fq:>10} | {zb:<22} | {fc:<38} | {ig:<22} | {surv}")

    json.dump(results, open(a.out, "w"), indent=2)
    print(f"\nSanity checks PASSED. Wrote {a.out}")


if __name__ == "__main__":
    main()
