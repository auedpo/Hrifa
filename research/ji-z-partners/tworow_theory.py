#!/usr/bin/env python3
"""tworow_theory.py (2026-11-27): §6.4 algebraic analysis of two-row 2-D Z-pair shapes.

For every 2-D shape in tables/shapes9/shapes_catalog.json whose prime form lies on two
adjacent rows (one coordinate in {0, 1}), write P(x, y) = A(x) + y B(x) and Q(x, y) = C(x) + y D(x):
1. Check whether Q is a row-mirror / row-swap of P (palindromic A* B) or coupled.
2. Factor A(x), B(x) in Z[x] with sympy: split into shared non-palindromic factor F(x)
   and cofactors S_A(x), S_B(x) (and inspect Q's factors C, D) to see why plain-U and
   both-signed shapes arise.

usage (VM): PYTHONPATH=~/pylib ~/tfenv/bin/python tworow_theory.py tables/shapes9/shapes_catalog.json
"""
import json, sys
from sympy import Poly, factor_list, gcd, symbols


def is_two_row(pts):
    xs = {p[0] for p in pts}
    ys = {p[1] for p in pts}
    if xs <= {0, 1} and len(xs) == 2:
        return 0
    if ys <= {0, 1} and len(ys) == 2:
        return 1
    return None


def split_rows(pts, row_axis):
    col_axis = 1 - row_axis
    r0 = sorted(p[col_axis] for p in pts if p[row_axis] == 0)
    r1 = sorted(p[col_axis] for p in pts if p[row_axis] == 1)
    return r0, r1


def poly_from_pts(exps, x):
    if not exps:
        return Poly(0, x)
    return Poly.from_dict({(e,): 1 for e in exps}, x)


def shift0(f, x):
    if f.is_zero:
        return f, 0
    lo = min(m[0] for m, _ in f.terms())
    return Poly.from_dict({(m[0] - lo,): c for m, c in f.terms()}, x), lo


def rev(f, x):
    if f.is_zero:
        return f
    hi = max(m[0] for m, _ in f.terms())
    return Poly.from_dict({(hi - m[0],): c for m, c in f.terms()}, x)


def is_pal(f, x):
    f0, _ = shift0(f, x)
    rf, _ = shift0(rev(f, x), x)
    return f0 == rf or f0 == -rf


def laurent_mul_rev(A, B, x):
    """Return dictionary of exponents -> coeff for A(x) * B(1/x)."""
    out = {}
    for (ea,), ca in A.terms():
        for (eb,), cb in B.terms():
            e = ea - eb
            out[e] = out.get(e, 0) + ca * cb
    return {e: c for e, c in out.items() if c != 0}


def dict_is_pal(d):
    if not d:
        return True
    lo, hi = min(d), max(d)
    return all(d.get(lo + hi - e, 0) == c for e, c in d.items())


def check_row_relation(A, B, C, D, x):
    """Check how (C, D) relates to (A, B) up to x-shifts, row-swap, and mirrors."""
    A0, _ = shift0(A, x)
    B0, _ = shift0(B, x)
    Ar, _ = shift0(rev(A, x), x)
    Br, _ = shift0(rev(B, x), x)
    C0, _ = shift0(C, x)
    D0, _ = shift0(D, x)
    Cr, _ = shift0(rev(C, x), x)
    Dr, _ = shift0(rev(D, x), x)
    rels = []
    if (C0, D0) == (Ar, Br):
        rels.append("row-mirror (A*, B*)")
    if (C0, D0) == (Br, Ar):
        rels.append("row-mirror+swap (B*, A*)")
    if (C0, D0) == (B0, A0):
        rels.append("row-swap (B, A)")
    if (C0, D0) == (A0, B0):
        rels.append("row-same (A, B)")
    if (Cr, Dr) == (Ar, Br):
        rels.append("mirrored-Q row-same")
    if (Cr, Dr) == (Br, Ar):
        rels.append("mirrored-Q row-swap")
    if (Cr, Dr) == (A0, B0):
        rels.append("mirrored-Q row-mirror")
    if (Cr, Dr) == (B0, A0):
        rels.append("mirrored-Q row-mirror+swap")
    return rels or ["coupled / other"]


def fmt_facs(f, x):
    c, fl = factor_list(f.as_expr(), x)
    parts = []
    for g, e in fl:
        gp = Poly(g, x)
        pal = "pal" if is_pal(gp, x) else "nonpal"
        cs = gp.coeffs()
        sgn = f"{min(cs)}..{max(cs)}"
        parts.append(f"({gp.as_expr()})^{e}[{len(gp.terms())}t,{pal},{sgn}]")
    if c not in (1, -1):
        parts.insert(0, str(c))
    return " * ".join(parts) if parts else str(c)


def main():
    path = sys.argv[1] if len(sys.argv) > 1 else "tables/shapes9/shapes_catalog.json"
    cat = json.load(open(path))
    x = symbols("x")
    for s in cat:
        if s.get("dim") != 2 or "prime" not in s:
            continue
        P = s["prime"]["P"]
        Q = s["prime"]["Q"]
        ax = is_two_row(P)
        axQ = is_two_row(Q)
        if ax is None or axQ is None or ax != axQ:
            continue
        rA, rB = split_rows(P, ax)
        rC, rD = split_rows(Q, ax)
        A = poly_from_pts(rA, x)
        B = poly_from_pts(rB, x)
        C = poly_from_pts(rC, x)
        D = poly_from_pts(rD, x)
        # Verify Laurent homometry AA* + BB* == CC* + DD* and A*B == C*D (or D*C)
        aa_bb = laurent_mul_rev(A, A, x)
        for e, c in laurent_mul_rev(B, B, x).items():
            aa_bb[e] = aa_bb.get(e, 0) + c
        cc_dd = laurent_mul_rev(C, C, x)
        for e, c in laurent_mul_rev(D, D, x).items():
            cc_dd[e] = cc_dd.get(e, 0) + c
        ab = laurent_mul_rev(B, A, x)
        cd = laurent_mul_rev(D, C, x)
        dc = laurent_mul_rev(C, D, x)
        ab_pal = dict_is_pal(ab)
        rels = check_row_relation(A, B, C, D, x)
        G = gcd(A, B)
        G0, _ = shift0(G, x)
        SA, _ = shift0(A.exquo(G), x)
        SB, _ = shift0(B.exquo(G), x)
        print(f"=== k={s['k']} {s['name']} (split {len(rA)}+{len(rB)}, span {max(rA+rB)-min(rA+rB)}) ===")
        print(f"  A = {rA}")
        print(f"  B = {rB}")
        print(f"  C = {rC}")
        print(f"  D = {rD}")
        print(f"  AA*+BB* == CC*+DD*: {aa_bb == cc_dd} | A*B pal: {ab_pal} | rel: {', '.join(rels)}")
        print(f"  gcd(A,B): {fmt_facs(G0, x)}")
        print(f"  A/gcd:    {fmt_facs(SA, x)}")
        print(f"  B/gcd:    {fmt_facs(SB, x)}")
        # Also factor P(x,y) = A + y B in Z[x,y] check via C, D
        GC = gcd(C, D)
        GC0, _ = shift0(GC, x)
        SC, _ = shift0(C.exquo(GC), x)
        SD, _ = shift0(D.exquo(GC), x)
        print(f"  gcd(C,D): {fmt_facs(GC0, x)}")
        print(f"  C/gcd:    {fmt_facs(SC, x)}")
        print(f"  D/gcd:    {fmt_facs(SD, x)}")


if __name__ == "__main__":
    main()
