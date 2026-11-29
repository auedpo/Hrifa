//! typeflats-rs (2026-11-25): Rust port of typeflats.py, the complete search for universal k-note Z-pair
//! types (see typeflats.py and PROGRESS "Theory: universal types" for the argument).
//!
//! Flats of the arrangement "interval u of P = s * interval v of Q" in coordinates (p_1..p_{k-1}, q_1..q_{k-1}),
//! root p_1 - p_0 = q_1 - q_0. Bad (pruned, inherited): two notes of a set coincide, or Q = +-P + t; also (option
//! --f2, sound) sum(P intervals^2) - sum(Q intervals^2) definite on the flat. Type: the contained edges have a
//! perfect matching. Descent: along edges from the cheapest Hall violator. Dedup up to relabeling / mirror /
//! swap by a canonical certificate (individualization-refinement on the notes of the two sets).
//!
//! Exact integer arithmetic: a flat is stored as its reduced row echelon basis with each row scaled to primitive
//! integers (pivot positive), a canonical form of the subspace. Any overflow panics (checked ops), except in the
//! --f2 test, where an overflow just means "do not prune" (sound).
//!
//! usage: typeflats-rs K [--threads T] [--frontier F] [--state DIR] [--out FILE.json] [--min-free-gb G]
//!                       [--no-canon] [--no-f2] [--single] [--max-nodes N] [--min-dim D] [--f4 M]
//! --single: one thread, the exact traversal order of typeflats.py (node counts comparable with it).
//! --min-dim D: find only types of dimension >= D (sound for those: flats below D are never entered). D = 2
//! finds every rank >= 2 type; the rank-1 (single-line) types are then left to a 1-D enumeration by span.
//! --precut / --fast / --check-fast (2026-11-26): decide children at the parent (exact); --fast uses the parent's
//! F2 factorization (O(m^2) per child), --check-fast asserts it against the slow test.
//! --sample-out FILE [--sample-every N] (2026-11-26): write every N-th distinct good flat as JSON; the summary
//! also prints good flats by dimension.
//! --dedup-min-dim D (2026-11-26): dedup only flats of dim >= D (memory / time trade-off, sound).
//! --canon2 (2026-11-26): faster canonical key (canon2), same symmetry classes.
//! --f4 M (2026-11-26): also prune flats of dimension <= M by the fourth-power test (f4_isotropic; sound).

use std::collections::hash_map::DefaultHasher;
use std::collections::VecDeque;
use std::hash::{BuildHasherDefault, Hash, Hasher};

// ---- fast hasher (2026-11-26 late; profile k 8 --min-dim 2 --dedup-min-dim 5: ~16% of the time in SipHash) ----
// FxHash-style word mixing with a final 64-bit mix (good high bits for hashbrown). Used only by the in-memory
// sets and maps below (membership and counts; nothing depends on their iteration order). The canonical key
// (h128) keeps DefaultHasher, so keys and state files are unchanged.
#[derive(Default, Clone, Copy)]
struct FxHasher {
    h: u64,
}

impl FxHasher {
    #[inline]
    fn add(&mut self, w: u64) {
        self.h = (self.h.rotate_left(5) ^ w).wrapping_mul(0x51_7c_c1_b7_27_22_0a_95);
    }
}

impl Hasher for FxHasher {
    #[inline]
    fn write(&mut self, bytes: &[u8]) {
        let mut it = bytes.chunks_exact(8);
        for c in &mut it {
            self.add(u64::from_le_bytes(c.try_into().unwrap()));
        }
        let r = it.remainder();
        if !r.is_empty() {
            let mut b = [0u8; 8];
            b[..r.len()].copy_from_slice(r);
            self.add(u64::from_le_bytes(b) ^ ((r.len() as u64) << 59));
        }
    }
    #[inline]
    fn write_u8(&mut self, i: u8) {
        self.add(i as u64);
    }
    #[inline]
    fn write_u16(&mut self, i: u16) {
        self.add(i as u64);
    }
    #[inline]
    fn write_u32(&mut self, i: u32) {
        self.add(i as u64);
    }
    #[inline]
    fn write_u64(&mut self, i: u64) {
        self.add(i);
    }
    #[inline]
    fn write_u128(&mut self, i: u128) {
        self.add(i as u64);
        self.add((i >> 64) as u64);
    }
    #[inline]
    fn write_usize(&mut self, i: usize) {
        self.add(i as u64);
    }
    #[inline]
    fn finish(&self) -> u64 {
        let mut x = self.h;
        x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
        x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
        x ^ (x >> 31)
    }
}

type FxBuild = BuildHasherDefault<FxHasher>;
type HashSet<T> = std::collections::HashSet<T, FxBuild>;
type HashMap<K, V> = std::collections::HashMap<K, V, FxBuild>;

#[cfg(feature = "mimalloc")]
#[global_allocator]
static GLOBAL: mimalloc::MiMalloc = mimalloc::MiMalloc;
use std::io::{BufRead, Write};
use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::Mutex;
use std::time::Instant;

type Basis = Vec<Vec<i64>>;

fn gcd(a: i128, b: i128) -> i128 {
    let (mut a, mut b) = (a.abs(), b.abs());
    while b != 0 {
        let t = a % b;
        a = b;
        b = t;
    }
    a
}

fn mul(a: i128, b: i128) -> i128 {
    a.checked_mul(b).expect("integer overflow (mul)")
}
fn sub(a: i128, b: i128) -> i128 {
    a.checked_sub(b).expect("integer overflow (sub)")
}

/// exact rationals (num, den), den > 0, reduced; None on overflow
type Rat = (i128, i128);
fn rnorm(n: i128, d: i128) -> Rat {
    let g = gcd(n, d).max(1);
    let (n, d) = (n / g, d / g);
    if d < 0 { (-n, -d) } else { (n, d) }
}
fn radd(x: Rat, y: Rat) -> Option<Rat> {
    Some(rnorm(x.0.checked_mul(y.1)?.checked_add(y.0.checked_mul(x.1)?)?, x.1.checked_mul(y.1)?))
}
fn rsub(x: Rat, y: Rat) -> Option<Rat> {
    radd(x, (y.0.checked_neg()?, y.1))
}
fn rmul(x: Rat, y: Rat) -> Option<Rat> {
    Some(rnorm(x.0.checked_mul(y.0)?, x.1.checked_mul(y.1)?))
}
fn rdiv(x: Rat, y: Rat) -> Option<Rat> {
    Some(rnorm(x.0.checked_mul(y.1)?, x.1.checked_mul(y.0)?))
}

/// the parent's F2 form factored once, T G T^T = diag(D) (T rational, kept as integer rows: row_i = T_i * den_i),
/// so that each child {l . x = 0} is decided in O(m^2) integer work (`child_iso`). Restricting a form with inertia
/// (pos, neg, null) to a hyperplane l = 0, with l' = T l: if l' is nonzero on a null coordinate, the child has
/// (pos, neg, null - 1); else with s = sum over pivots l'_c^2 / D_c: s > 0 -> (pos - 1, neg, null), s < 0 ->
/// (pos, neg - 1, null), s = 0 -> (pos - 1, neg - 1, null + 1) (bordered matrix [[G, l], [l^T, 0]] has the
/// child's inertia + (1, 1, 0); its Schur complement over the nonsingular part is -s).
struct F2Fact {
    pos: usize,
    neg: usize,
    null: usize,
    null_rows: Vec<Vec<i128>>,
    piv_rows: Vec<Vec<i128>>,
    /// exact rational diagonal value dc = u^T G u (where t[c] = piv_rows[k] / den_k)
    piv_d: Vec<Rat>,
    /// exact rational Gram diagonal piv_rows[k]^T G piv_rows[k] = dc * den^2
    piv_q: Vec<Rat>,
    /// integer weights w_c > 0 * 1 / (den_c^2 D_c): sign(sum w_c (row_c . l)^2) = sign(s)
    w: Vec<i128>,
}

impl F2Fact {
    fn new(g: &[Vec<i128>]) -> Option<F2Fact> {
        let m = g.len();
        let mut a: Vec<Vec<Rat>> = g.iter().map(|r| r.iter().map(|&x| (x, 1)).collect()).collect();
        let mut t: Vec<Vec<Rat>> = (0..m).map(|i| (0..m).map(|j| ((i == j) as i128, 1)).collect()).collect();
        let mut act: Vec<usize> = (0..m).collect();
        let mut pivs: Vec<(usize, Rat)> = vec![];
        let mut nulls: Vec<usize> = vec![];
        while !act.is_empty() {
            let c = match act.iter().copied().find(|&c| a[c][c].0 != 0) {
                Some(c) => c,
                None => {
                    let Some((i, j)) = act.iter().flat_map(|&i| act.iter().map(move |&j| (i, j))).find(|&(i, j)| i != j && a[i][j].0 != 0) else {
                        nulls.extend(act.iter().copied());
                        break;
                    };
                    for &x in &act {
                        a[i][x] = radd(a[i][x], a[j][x])?;
                    }
                    for &x in &act {
                        a[x][i] = if x == i { a[i][i] } else { a[i][x] };
                    }
                    a[i][i] = radd(a[i][i], a[j][i])?;
                    for x in 0..m {
                        t[i][x] = radd(t[i][x], t[j][x])?;
                    }
                    i
                }
            };
            pivs.push((c, a[c][c]));
            act.retain(|&x| x != c);
            for &r in &act {
                if a[r][c].0 == 0 {
                    continue;
                }
                let f = rdiv(a[r][c], a[c][c])?;
                for &x in &act {
                    a[r][x] = rsub(a[r][x], rmul(f, a[c][x])?)?;
                }
                for x in 0..m {
                    t[r][x] = rsub(t[r][x], rmul(f, t[c][x])?)?;
                }
            }
        }
        // integer rows: row * lcm of its denominators
        let int_row = |row: &Vec<Rat>| -> Option<(Vec<i128>, i128)> {
            let mut den = 1i128;
            for &(_, d) in row {
                den = (den / gcd(den, d)).checked_mul(d)?;
            }
            Some((row.iter().map(|&(n, d)| n.checked_mul(den / d)).collect::<Option<Vec<_>>>()?, den))
        };
        let null_rows = nulls.iter().map(|&i| int_row(&t[i]).map(|x| x.0)).collect::<Option<Vec<_>>>()?;
        let mut piv_rows = vec![];
        let mut piv_d = vec![];
        let mut piv_q = vec![];
        let mut wr: Vec<Rat> = vec![];
        let (mut pos, mut neg) = (0, 0);
        for &(c, dc) in &pivs {
            if dc.0 > 0 { pos += 1 } else { neg += 1 }
            let (row, den) = int_row(&t[c])?;
            let q = rmul(dc, (den.checked_mul(den)?, 1))?;
            piv_rows.push(row);
            piv_d.push(dc);
            piv_q.push(q);
            wr.push(rdiv((1, 1), q)?);
        }
        let mut l = 1i128;
        for &(_, d) in &wr {
            l = (l / gcd(l, d)).checked_mul(d)?;
        }
        let w = wr.iter().map(|&(n, d)| n.checked_mul(l / d)).collect::<Option<Vec<_>>>()?;
        Some(F2Fact { pos, neg, null: nulls.len(), null_rows, piv_rows, piv_d, piv_q, w })
    }

    fn iso(&self) -> usize {
        self.null + self.pos.min(self.neg)
    }

    /// isotropic dimension of the child {l . x = 0}; None on overflow
    fn child_iso(&self, l: &[i128]) -> Option<usize> {
        let dot = |r: &Vec<i128>| -> Option<i128> {
            let mut s = 0i128;
            for (a, b) in r.iter().zip(l) {
                s = s.checked_add(a.checked_mul(*b)?)?;
            }
            Some(s)
        };
        for r in &self.null_rows {
            if dot(r)? != 0 {
                return Some(self.null - 1 + self.pos.min(self.neg));
            }
        }
        let mut s = 0i128;
        for (r, &w) in self.piv_rows.iter().zip(&self.w) {
            let d = dot(r)?;
            s = s.checked_add(w.checked_mul(d.checked_mul(d)?)?)?;
        }
        let (p, n) = (self.pos as i64, self.neg as i64);
        Some(if s > 0 {
            self.null + (p - 1).min(n) as usize
        } else if s < 0 {
            self.null + p.min(n - 1) as usize
        } else {
            self.null + 1 + (p - 1).min(n - 1) as usize
        })
    }
}

/// direction of a nonzero integer vector: primitive, first nonzero entry positive
fn direction(v: &[i128]) -> Vec<i128> {
    let mut d = v.to_vec();
    primitive(&mut d);
    if d.iter().find(|&&x| x != 0).map_or(false, |&x| x < 0) {
        for x in d.iter_mut() {
            *x = -*x;
        }
    }
    d
}

fn primitive(r: &mut [i128]) {
    let g = r.iter().fold(0i128, |g, &x| gcd(g, x));
    if g > 1 {
        for x in r.iter_mut() {
            *x /= g;
        }
    }
}

/// canonical basis of the row space: reduced echelon form, rows primitive integers, pivots positive
fn rref(mut rows: Vec<Vec<i128>>, n: usize) -> Basis {
    let mut r = 0;
    for c in 0..n {
        if r == rows.len() {
            break;
        }
        let Some(p) = (r..rows.len()).find(|&i| rows[i][c] != 0) else { continue };
        rows.swap(r, p);
        for i in 0..rows.len() {
            if i != r && rows[i][c] != 0 {
                let a = rows[r][c];
                let b = rows[i][c];
                for j in 0..n {
                    rows[i][j] = sub(mul(rows[i][j], a), mul(rows[r][j], b));
                }
                primitive(&mut rows[i]);
            }
        }
        r += 1;
    }
    rows.truncate(r);
    rows.iter_mut()
        .map(|row| {
            primitive(row);
            if let Some(&f) = row.iter().find(|&&x| x != 0) {
                if f < 0 {
                    for x in row.iter_mut() {
                        *x = -*x;
                    }
                }
            }
            row.iter().map(|&x| i64::try_from(x).expect("basis entry exceeds i64")).collect()
        })
        .collect()
}

fn try_rref(mut rows: Vec<Vec<i128>>, n: usize) -> Option<Basis> {
    let mut r = 0;
    for c in 0..n {
        if r == rows.len() {
            break;
        }
        let Some(p) = (r..rows.len()).find(|&i| rows[i][c] != 0) else { continue };
        rows.swap(r, p);
        for i in 0..rows.len() {
            if i != r && rows[i][c] != 0 {
                let a = rows[r][c];
                let b = rows[i][c];
                for j in 0..n {
                    rows[i][j] = rows[i][j].checked_mul(a)?.checked_sub(rows[r][j].checked_mul(b)?)?;
                }
                primitive(&mut rows[i]);
            }
        }
        r += 1;
    }
    rows.truncate(r);
    rows.iter_mut()
        .map(|row| {
            primitive(row);
            if let Some(&f) = row.iter().find(|&&x| x != 0) {
                if f < 0 {
                    for x in row.iter_mut() {
                        *x = -*x;
                    }
                }
            }
            row.iter().map(|&x| i64::try_from(x).ok()).collect::<Option<Vec<i64>>>()
        })
        .collect()
}

fn check_dim2_leaf(k: usize, p: &[Pt], q: &[Pt], u: &[i128], v: &[i128]) -> Option<bool> {
    let dot2 = |pt: &[i64]| -> Option<(i128, i128)> {
        let mut x = 0i128;
        let mut y = 0i128;
        for (idx, &val) in pt.iter().enumerate() {
            let vi = val as i128;
            x = x.checked_add(vi.checked_mul(u[idx])?)?;
            y = y.checked_add(vi.checked_mul(v[idx])?)?;
        }
        Some((x, y))
    };
    let mut p2 = Vec::with_capacity(k);
    let mut q2 = Vec::with_capacity(k);
    for i in 0..k {
        p2.push(dot2(&p[i])?);
        q2.push(dot2(&q[i])?);
    }
    let mut ps = p2.clone();
    ps.sort_unstable();
    if ps.windows(2).any(|w| w[0] == w[1]) {
        return Some(false);
    }
    let mut qs = q2.clone();
    qs.sort_unstable();
    if qs.windows(2).any(|w| w[0] == w[1]) {
        return Some(false);
    }

    let collect_diffs = |pts: &[(i128, i128)]| -> Option<Vec<(i128, i128)>> {
        let mut ds = Vec::with_capacity(k * (k - 1) / 2);
        for i in 0..k {
            for j in (i + 1)..k {
                let mut dx = pts[j].0.checked_sub(pts[i].0)?;
                let mut dy = pts[j].1.checked_sub(pts[i].1)?;
                if dx < 0 || (dx == 0 && dy < 0) {
                    dx = dx.checked_neg()?;
                    dy = dy.checked_neg()?;
                }
                ds.push((dx, dy));
            }
        }
        ds.sort_unstable();
        Some(ds)
    };
    let dp = collect_diffs(&ps)?;
    let dq = collect_diffs(&qs)?;
    if dp != dq {
        return Some(false);
    }

    // Check Q == +P + t
    let mut same = true;
    for i in 1..k {
        let px = ps[i].0.checked_sub(ps[0].0)?;
        let py = ps[i].1.checked_sub(ps[0].1)?;
        let qx = qs[i].0.checked_sub(qs[0].0)?;
        let qy = qs[i].1.checked_sub(qs[0].1)?;
        if (px, py) != (qx, qy) {
            same = false;
            break;
        }
    }
    if same {
        return Some(false);
    }

    // Check Q == -P + t (lex sorted -P is reversed ps)
    let mut mir = true;
    for i in 1..k {
        let px = ps[k - 1].0.checked_sub(ps[k - 1 - i].0)?;
        let py = ps[k - 1].1.checked_sub(ps[k - 1 - i].1)?;
        let qx = qs[i].0.checked_sub(qs[0].0)?;
        let qy = qs[i].1.checked_sub(qs[0].1)?;
        if (px, py) != (qx, qy) {
            mir = false;
            break;
        }
    }
    if mir {
        return Some(false);
    }

    Some(true)
}

fn subspace_basis(basis: &Basis, vecs: &[Vec<i128>], n: usize) -> Option<Basis> {
    let mut rows = Vec::with_capacity(vecs.len());
    for v in vecs {
        let mut row = vec![0i128; n];
        for (coeff, brow) in v.iter().zip(basis.iter()) {
            if *coeff == 0 {
                continue;
            }
            for c in 0..n {
                row[c] = row[c].checked_add(coeff.checked_mul(brow[c] as i128)?)?;
            }
        }
        rows.push(row);
    }
    try_rref(rows, n)
}

fn gcd_u128(mut a: u128, mut b: u128) -> u128 {
    while b != 0 {
        let t = a % b;
        a = b;
        b = t;
    }
    a
}

fn isqrt_u128(n: u128) -> u128 {
    if n < 2 {
        return n;
    }
    let mut x = 1u128 << ((128 - n.leading_zeros() + 1) / 2);
    loop {
        let nx = (x + n / x) >> 1;
        if nx >= x {
            return x;
        }
        x = nx;
    }
}

fn is_square_u128(n: u128) -> bool {
    let r = isqrt_u128(n);
    r * r == n
}

fn rat_prod_is_square(factors: &mut [u128]) -> bool {
    loop {
        let mut changed = false;
        for i in 0..factors.len() {
            if factors[i] <= 1 {
                continue;
            }
            for j in (i + 1)..factors.len() {
                if factors[j] <= 1 {
                    continue;
                }
                let g = gcd_u128(factors[i], factors[j]);
                if g > 1 {
                    factors[i] /= g;
                    factors[j] /= g;
                    changed = true;
                }
            }
        }
        if !changed {
            break;
        }
    }
    factors.iter().all(|&f| is_square_u128(f))
}

/// Returns reduced (a, b) > 0 with (a / b)^2 == |q_neg| / q_pos, or None if not a rational square or overflow.
fn rat_sqrt_ratio(q_neg_abs: Rat, q_pos: Rat) -> Option<(i128, i128)> {
    // ratio = (q_neg_abs.0 * q_pos.1) / (q_neg_abs.1 * q_pos.0)
    let a1 = u128::try_from(q_neg_abs.0).ok()?;
    let a2 = u128::try_from(q_pos.1).ok()?;
    let b1 = u128::try_from(q_neg_abs.1).ok()?;
    let b2 = u128::try_from(q_pos.0).ok()?;
    let mut nums = [a1, a2];
    let mut dens = [b1, b2];
    for i in 0..2 {
        for j in 0..2 {
            let g = gcd_u128(nums[i], dens[j]);
            if g > 1 {
                nums[i] /= g;
                dens[j] /= g;
            }
        }
    }
    let (a1, a2) = (nums[0], nums[1]);
    let (b1, b2) = (dens[0], dens[1]);
    let ga = gcd_u128(a1, a2);
    let r_a1 = a1 / ga;
    let r_a2 = a2 / ga;
    let gb = gcd_u128(b1, b2);
    let r_b1 = b1 / gb;
    let r_b2 = b2 / gb;
    if !is_square_u128(r_a1) || !is_square_u128(r_a2) || !is_square_u128(r_b1) || !is_square_u128(r_b2) {
        return None;
    }
    let num = isqrt_u128(r_a1).checked_mul(isqrt_u128(r_a2))?.checked_mul(ga)?;
    let den = isqrt_u128(r_b1).checked_mul(isqrt_u128(r_b2))?.checked_mul(gb)?;
    let g = gcd_u128(num, den);
    let a = i128::try_from(num / g).ok()?;
    let b = i128::try_from(den / g).ok()?;
    Some((a, b))
}

fn mod_pow_u64(mut base: u64, mut exp: u64, m: u64) -> u64 {
    let mut res = 1u128;
    let mut b = (base % m) as u128;
    let mu = m as u128;
    let _ = &mut base;
    while exp > 0 {
        if exp & 1 == 1 {
            res = (res * b) % mu;
        }
        b = (b * b) % mu;
        exp >>= 1;
    }
    res as u64
}

fn is_prime_u64(n: u64) -> bool {
    if n < 2 {
        return false;
    }
    for p in [2u64, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37] {
        if n == p {
            return true;
        }
        if n % p == 0 {
            return false;
        }
    }
    let mut d = n - 1;
    let mut s = 0u32;
    while d & 1 == 0 {
        d >>= 1;
        s += 1;
    }
    for &a in &[2u64, 3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37] {
        if a >= n {
            continue;
        }
        let mut x = mod_pow_u64(a, d, n);
        if x == 1 || x == n - 1 {
            continue;
        }
        let mut comp = true;
        for _ in 1..s {
            x = ((x as u128 * x as u128) % n as u128) as u64;
            if x == n - 1 {
                comp = false;
                break;
            }
        }
        if comp {
            return false;
        }
    }
    true
}

fn legendre_sym(a: i128, p: u64) -> i32 {
    let pu = p as i128;
    let r = a.rem_euclid(pu) as u64;
    if r == 0 {
        return 0;
    }
    let v = mod_pow_u64(r, (p - 1) / 2, p);
    if v == 1 { 1 } else { -1 }
}

const SMALL_ODD_PRIMES: &[i128] = &[
    3, 5, 7, 11, 13, 17, 19, 23, 29, 31, 37, 41, 43, 47, 53, 59, 61, 67, 71, 73, 79, 83, 89, 97,
    101, 103, 107, 109, 113, 127, 131, 137, 139, 149, 151, 157, 163, 167, 173, 179, 181, 191, 193,
    197, 199, 211, 223, 227, 229, 233, 239, 241, 251, 257, 263, 269, 271, 277, 281, 283, 293, 307,
    311, 313, 317, 331, 337, 347, 349, 353, 359, 367, 373, 379, 383, 389, 397, 401, 409, 419, 421,
    431, 433, 439, 443, 449, 457, 461, 463, 467, 479, 487, 491, 499, 503, 509, 521, 523, 541, 547,
    557, 563, 569, 571, 577, 587, 593, 599, 601, 607, 613, 617, 619, 631, 641, 643, 647, 653, 659,
    661, 673, 677, 683, 691, 701, 709, 719, 727, 733, 739, 743, 751, 757, 761, 769, 773, 787, 797,
    809, 811, 821, 823, 827, 829, 839, 853, 857, 859, 863, 877, 881, 883, 887, 907, 911, 919, 929,
    937, 941, 947, 953, 967, 971, 977, 983, 991, 997,
];

/// Exact necessary local-solubility check for d1*u1^2 + d2*u2^2 + d3*u3^2 = 0 (mixed signs).
/// Returns true on overflow or inconclusive large factors (100% sound).
fn ternary_locally_isotropic(d1: Rat, d2: Rat, d3: Rat) -> bool {
    let to_int = |d: Rat| -> Option<i128> {
        let sign = if d.0 < 0 { -1i128 } else { 1i128 };
        let mut a = d.0.abs();
        let mut b = d.1;
        // strip squares from a and b individually before multiplying
        let strip_sq = |x: &mut i128| {
            while *x % 4 == 0 {
                *x /= 4;
            }
            for &p in SMALL_ODD_PRIMES {
                let p2 = p * p;
                if p2 > *x {
                    break;
                }
                while *x % p2 == 0 {
                    *x /= p2;
                }
            }
        };
        strip_sq(&mut a);
        strip_sq(&mut b);
        let mut prod = a.checked_mul(b)?;
        strip_sq(&mut prod);
        Some(sign * prod)
    };
    let (Some(mut x1), Some(mut x2), Some(mut x3)) = (to_int(d1), to_int(d2), to_int(d3)) else {
        return true;
    };
    let g_all = gcd(x1, gcd(x2, x3));
    if g_all > 1 {
        x1 /= g_all;
        x2 /= g_all;
        x3 /= g_all;
    }

    // Check p = 2
    loop {
        for v in [&mut x1, &mut x2, &mut x3] {
            while *v % 4 == 0 {
                *v /= 4;
            }
        }
        let e1 = x1 % 2 == 0;
        let e2 = x2 % 2 == 0;
        let e3 = x3 % 2 == 0;
        let cnt = e1 as u8 + e2 as u8 + e3 as u8;
        if cnt == 3 {
            x1 /= 2;
            x2 /= 2;
            x3 /= 2;
        } else if cnt == 2 {
            // Two even, one odd -> normalize (2a', 2b', c) ~ (a', b', 2c)
            let Some(nx) = (if !e1 { x1.checked_mul(2) } else if !e2 { x2.checked_mul(2) } else { x3.checked_mul(2) }) else {
                return true;
            };
            if !e1 {
                x1 = nx;
                x2 /= 2;
                x3 /= 2;
            } else if !e2 {
                x2 = nx;
                x1 /= 2;
                x3 /= 2;
            } else {
                x3 = nx;
                x1 /= 2;
                x2 /= 2;
            }
        } else {
            break;
        }
    }
    // Check 2-adic obstruction when at most 1 of (x1,x2,x3) is even
    let mut xs = [x1, x2, x3];
    xs.sort_by_key(|&v| if v % 2 == 0 { 1 } else { 0 }); // even (if any) at index 2
    if xs[2] % 2 != 0 {
        // All 3 odd
        if (xs[0] & 3) == (xs[1] & 3) && (xs[1] & 3) == (xs[2] & 3) {
            return false;
        }
    } else {
        // xs[0], xs[1] odd, xs[2] = 2 * odd
        if ((xs[0] + xs[1]) & 7) != 0 && ((xs[0] + xs[1] + xs[2]) & 7) != 0 {
            return false;
        }
    }

    // Check odd primes
    let check_odd_prime = |p: i128, arr: &mut [i128; 3]| -> Option<bool> {
        loop {
            for v in arr.iter_mut() {
                let p2 = p.checked_mul(p)?;
                while *v % p2 == 0 {
                    *v /= p2;
                }
            }
            let d0 = arr[0] % p == 0;
            let d1f = arr[1] % p == 0;
            let d2f = arr[2] % p == 0;
            let cnt = d0 as u8 + d1f as u8 + d2f as u8;
            if cnt == 3 {
                arr[0] /= p;
                arr[1] /= p;
                arr[2] /= p;
            } else if cnt == 2 {
                if !d0 {
                    arr[0] = arr[0].checked_mul(p)?;
                    arr[1] /= p;
                    arr[2] /= p;
                } else if !d1f {
                    arr[1] = arr[1].checked_mul(p)?;
                    arr[0] /= p;
                    arr[2] /= p;
                } else {
                    arr[2] = arr[2].checked_mul(p)?;
                    arr[0] /= p;
                    arr[1] /= p;
                }
            } else if cnt == 1 {
                let (a, b) = if d0 { (arr[1], arr[2]) } else if d1f { (arr[0], arr[2]) } else { (arr[0], arr[1]) };
                if let Ok(pu) = u64::try_from(p) {
                    if let Some(neg_ab) = a.checked_neg().and_then(|na| na.checked_mul(b)) {
                        if legendre_sym(neg_ab, pu) == -1 {
                            return Some(false);
                        }
                    }
                }
                return Some(true);
            } else {
                return Some(true);
            }
        }
    };

    let mut arr = [x1, x2, x3];
    for &p in SMALL_ODD_PRIMES {
        if check_odd_prime(p, &mut arr) == Some(false) {
            return false;
        }
    }
    // Check any remaining large prime factors (> 997) in u64 range
    let mut rem_cands = Vec::new();
    for i in 0..3 {
        let mut r = arr[i].abs();
        while r % 2 == 0 {
            r /= 2;
        }
        for &p in SMALL_ODD_PRIMES {
            while r % p == 0 {
                r /= p;
            }
        }
        if r > 1 {
            if let Ok(ru) = u64::try_from(r) {
                if is_prime_u64(ru) {
                    rem_cands.push(r);
                }
            }
        }
    }
    for p in rem_cands {
        if check_odd_prime(p, &mut arr) == Some(false) {
            return false;
        }
    }
    true
}

/// Rule R0: necessary condition for a flat with F2 inertia (pos, neg, null) and min(pos, neg) + null == min_dim:
/// any min_dim-D totally isotropic subspace T must contain ker(G) = span(null_rows), so the P and Q interval
/// difference multisets projected to ker(G) (mod sign, keeping 0 diffs) must agree. Returns None on overflow.
fn check_radical_multiset(k: usize, p: &[Pt], q: &[Pt], null_rows: &[Vec<i128>]) -> Option<bool> {
    let z = null_rows.len();
    let project = |pts: &[Pt]| -> Option<Vec<Vec<i128>>> {
        let mut out = Vec::with_capacity(k);
        for pt in pts {
            let mut row = Vec::with_capacity(z);
            for nr in null_rows {
                let mut s = 0i128;
                for (&xv, &nv) in pt.iter().zip(nr.iter()) {
                    s = s.checked_add((xv as i128).checked_mul(nv)?)?;
                }
                row.push(s);
            }
            out.push(row);
        }
        Some(out)
    };
    let pp = project(p)?;
    let qq = project(q)?;
    let collect_diffs = |pts: &[Vec<i128>]| -> Option<Vec<Vec<i128>>> {
        let mut ds = Vec::with_capacity(k * (k - 1) / 2);
        for i in 0..k {
            for j in (i + 1)..k {
                let mut d = Vec::with_capacity(z);
                for r in 0..z {
                    d.push(pts[j][r].checked_sub(pts[i][r])?);
                }
                if let Some(&first_nz) = d.iter().find(|&&x| x != 0) {
                    if first_nz < 0 {
                        for x in d.iter_mut() {
                            *x = x.checked_neg()?;
                        }
                    }
                }
                ds.push(d);
            }
        }
        ds.sort_unstable();
        Some(ds)
    };
    Some(collect_diffs(&pp)? == collect_diffs(&qq)?)
}

fn mod_inv_u64(a: u64, m: u64) -> Option<u64> {
    if m == 1 {
        return Some(0);
    }
    let (mut old_r, mut r) = (m as i128, (a % m) as i128);
    let (mut old_t, mut t) = (0i128, 1i128);
    while r != 0 {
        let q = old_r / r;
        (old_r, r) = (r, old_r - q * r);
        (old_t, t) = (t, old_t - q * t);
    }
    if old_r != 1 {
        return None;
    }
    Some(old_t.rem_euclid(m as i128) as u64)
}

fn pollard_rho_u64(n: u64) -> u64 {
    if n % 2 == 0 {
        return 2;
    }
    let mu = n as u128;
    for c in 1u128.. {
        let cm = c % mu;
        let step = |v: u128| (((v * v) % mu) + cm) % mu;
        let mut x = 2u128;
        let mut y = 2u128;
        let mut d = 1u64;
        while d == 1 {
            x = step(x);
            y = step(step(y));
            let diff = if x > y { x - y } else { y - x };
            d = gcd_u128(diff, mu) as u64;
        }
        if d < n {
            return d;
        }
    }
    n
}

fn factor_u64(mut n: u64) -> Vec<u64> {
    let mut facs = Vec::new();
    if n <= 1 {
        return facs;
    }
    while n % 2 == 0 {
        facs.push(2);
        n /= 2;
    }
    for &p in SMALL_ODD_PRIMES {
        let pu = p as u64;
        if pu * pu > n {
            break;
        }
        while n % pu == 0 {
            facs.push(pu);
            n /= pu;
        }
    }
    if n == 1 {
        return facs;
    }
    let mut stack = vec![n];
    while let Some(m) = stack.pop() {
        if m <= 1 {
            continue;
        }
        if is_prime_u64(m) {
            facs.push(m);
            continue;
        }
        let d = pollard_rho_u64(m);
        if d == m || d <= 1 {
            facs.push(m);
        } else {
            stack.push(d);
            stack.push(m / d);
        }
    }
    facs.sort_unstable();
    facs
}

fn tonelli_shanks(n: u64, p: u64) -> Option<u64> {
    let n = n % p;
    if p == 2 {
        return Some(n & 1);
    }
    if n == 0 {
        return Some(0);
    }
    if mod_pow_u64(n, (p - 1) / 2, p) != 1 {
        return None;
    }
    if p % 4 == 3 {
        return Some(mod_pow_u64(n, (p + 1) / 4, p));
    }
    let mut q = p - 1;
    let mut s = 0u32;
    while q & 1 == 0 {
        q >>= 1;
        s += 1;
    }
    let mut z = 2u64;
    while z < p && mod_pow_u64(z, (p - 1) / 2, p) != p - 1 {
        z += 1;
    }
    let mut m = s;
    let mut c = mod_pow_u64(z, q, p);
    let mut t = mod_pow_u64(n, q, p);
    let mut r = mod_pow_u64(n, (q + 1) / 2, p);
    while t != 1 {
        let mut i = 1u32;
        let mut tt = ((t as u128 * t as u128) % p as u128) as u64;
        while i < m && tt != 1 {
            tt = ((tt as u128 * tt as u128) % p as u128) as u64;
            i += 1;
        }
        if i == m {
            return None;
        }
        let b = mod_pow_u64(c, 1u64 << (m - i - 1), p);
        m = i;
        c = ((b as u128 * b as u128) % p as u128) as u64;
        t = ((t as u128 * c as u128) % p as u128) as u64;
        r = ((r as u128 * b as u128) % p as u128) as u64;
    }
    Some(r)
}

fn sqrt_mod_squarefree(rhs: i128, m: u64) -> Option<u64> {
    if m <= 1 {
        return Some(0);
    }
    let mut primes = factor_u64(m);
    primes.dedup();
    let mut rem = 0u64;
    let mut mod_acc = 1u64;
    for p in primes {
        let rp = rhs.rem_euclid(p as i128) as u64;
        let xp = tonelli_shanks(rp, p)?;
        let inv = mod_inv_u64(mod_acc % p, p)?;
        let delta = (xp + p - (rem % p)) % p;
        let k = ((delta as u128 * inv as u128) % p as u128) as u64;
        rem += mod_acc * k;
        mod_acc *= p;
    }
    Some(rem)
}

fn crt2_u64(r1: u64, m1: u64, r2: u64, m2: u64) -> Option<u128> {
    if m1 == 1 {
        return Some((r2 % m2) as u128);
    }
    if m2 == 1 {
        return Some((r1 % m1) as u128);
    }
    let r1m = r1 % m1;
    let r2m = r2 % m2;
    let inv = mod_inv_u64(m1 % m2, m2)?;
    let delta = (r2m + m2 - (r1m % m2)) % m2;
    let k = ((delta as u128 * inv as u128) % m2 as u128) as u64;
    Some(r1m as u128 + (m1 as u128).checked_mul(k as u128)?)
}

#[derive(Debug, PartialEq, Eq)]
enum TernarySolve {
    Found(i128, i128, i128),
    Insoluble,
    Overflow(&'static str),
}

/// Exact solver for a0*x^2 + b0*y^2 = c0*z^2 (a0, b0, c0 > 0) returning a nonzero primitive (x, y, z).
fn solve_ternary_isotropic(a0: i128, b0: i128, c0: i128) -> TernarySolve {
    solve_ternary_isotropic_depth(a0, b0, c0, 0)
}

fn solve_ternary_isotropic_depth(a0: i128, b0: i128, c0: i128, depth: usize) -> TernarySolve {
    let g0 = gcd(a0, gcd(b0, c0));
    let (mut a, mut b, mut c) = (a0 / g0, b0 / g0, c0 / g0);
    let (mut sx, mut sy, mut sz) = (1i128, 1i128, 1i128);

    let (Ok(mut au), Ok(mut bu), Ok(mut cu)) = (u64::try_from(a), u64::try_from(b), u64::try_from(c)) else {
        return TernarySolve::Overflow("u64_in");
    };

    let strip_squares_u64 = |val: &mut u64, s1: &mut i128, s2: &mut i128| -> Option<()> {
        let facs = factor_u64(*val);
        let mut i = 0;
        while i + 1 < facs.len() {
            if facs[i] == facs[i + 1] {
                let p = facs[i] as i128;
                *val /= facs[i] * facs[i];
                *s1 = s1.checked_mul(p)?;
                *s2 = s2.checked_mul(p)?;
                i += 2;
            } else {
                i += 1;
            }
        }
        Some(())
    };
    if strip_squares_u64(&mut au, &mut sy, &mut sz).is_none()
        || strip_squares_u64(&mut bu, &mut sx, &mut sz).is_none()
        || strip_squares_u64(&mut cu, &mut sx, &mut sy).is_none()
    {
        return TernarySolve::Overflow("sq");
    }
    let gs0 = gcd(sx, gcd(sy, sz));
    sx /= gs0;
    sy /= gs0;
    sz /= gs0;
    a = au as i128;
    b = bu as i128;
    c = cu as i128;

    let strip_pair = |x: &mut i128, y: &mut i128, z: &mut i128, sz_f: &mut i128| -> Option<()> {
        let g = gcd(*x, *y);
        if g > 1 {
            *x /= g;
            *y /= g;
            *z = z.checked_mul(g)?;
            *sz_f = sz_f.checked_mul(g)?;
        }
        Some(())
    };
    if strip_pair(&mut a, &mut b, &mut c, &mut sz).is_none()
        || strip_pair(&mut a, &mut c, &mut b, &mut sy).is_none()
        || strip_pair(&mut b, &mut c, &mut a, &mut sx).is_none()
    {
        return TernarySolve::Overflow("pair");
    }
    let gs1 = gcd(sx, gcd(sy, sz));
    sx /= gs1;
    sy /= gs1;
    sz /= gs1;

    let lift_return = |x: i128, y: i128, z: i128| -> TernarySolve {
        let (Some(lx), Some(ly), Some(lz)) = (sx.checked_mul(x), sy.checked_mul(y), sz.checked_mul(z)) else {
            return TernarySolve::Overflow("lift_mul");
        };
        let g = gcd(lx, gcd(ly, lz)).max(1);
        let (rx, ry, rz) = (lx / g, ly / g, lz / g);
        let check = (|| -> Option<bool> {
            let t1 = a0.checked_mul(rx.checked_mul(rx)?)?;
            let t2 = b0.checked_mul(ry.checked_mul(ry)?)?;
            let t3 = c0.checked_mul(rz.checked_mul(rz)?)?;
            Some(t1.checked_add(t2)? == t3)
        })();
        match check {
            Some(true) if (rx != 0 || ry != 0 || rz != 0) => TernarySolve::Found(rx, ry, rz),
            Some(_) => TernarySolve::Overflow("lift_chk"),
            None => TernarySolve::Overflow("lift_ovf"),
        }
    };

    if a == 1 && c == 1 {
        return lift_return(1, 0, 1);
    }
    if b == 1 && c == 1 {
        return lift_return(0, 1, 1);
    }
    if a.checked_add(b) == Some(c) {
        return lift_return(1, 1, 1);
    }
    if !ternary_locally_isotropic((a, 1), (b, 1), (-c, 1)) {
        return TernarySolve::Insoluble;
    }

    let (Ok(au64), Ok(bu64), Ok(cu64)) = (u64::try_from(a), u64::try_from(b), u64::try_from(c)) else {
        return TernarySolve::Overflow("u64_red");
    };
    let (Some(bc_i), Some(ac_i), Some(ab_i)) = (b.checked_mul(c), a.checked_mul(c), a.checked_mul(b)) else {
        return TernarySolve::Overflow("prod");
    };
    let Some(abc) = ab_i.checked_mul(c) else {
        return TernarySolve::Overflow("abc");
    };
    let Some(ra) = sqrt_mod_squarefree(bc_i, au64) else {
        return TernarySolve::Insoluble;
    };
    let Some(rb) = sqrt_mod_squarefree(ac_i, bu64) else {
        return TernarySolve::Insoluble;
    };
    let Some(rc) = sqrt_mod_squarefree(-ab_i, cu64) else {
        return TernarySolve::Insoluble;
    };

    let ka = if au64 == 1 {
        0u64
    } else {
        let Some(inv_b) = mod_inv_u64(bu64 % au64, au64) else {
            return TernarySolve::Overflow("inv");
        };
        ((ra as u128 * inv_b as u128) % au64 as u128) as u64
    };
    let kb = if bu64 == 1 {
        0u64
    } else {
        let Some(inv_a) = mod_inv_u64(au64 % bu64, bu64) else {
            return TernarySolve::Overflow("inv");
        };
        ((rb as u128 * inv_a as u128) % bu64 as u128) as u64
    };
    let kc = if cu64 == 1 {
        0u64
    } else {
        let Some(inv_a) = mod_inv_u64(au64 % cu64, cu64) else {
            return TernarySolve::Overflow("inv");
        };
        ((rc as u128 * inv_a as u128) % cu64 as u128) as u64
    };

    let r_c1 = ((kc as u128 * (au64 % cu64) as u128) % cu64 as u128) as u64;
    let r_c2 = ((kc as u128 * (ka % cu64) as u128) % cu64 as u128) as u64;
    let Some(x2) = crt2_u64(0, bu64, r_c1, cu64) else {
        return TernarySolve::Overflow("crt");
    };
    let Some(x3) = crt2_u64(kb, bu64, r_c2, cu64) else {
        return TernarySolve::Overflow("crt");
    };
    let (Some(x2i), Some(x3i)) = (i128::try_from(x2).ok(), i128::try_from(x3).ok()) else {
        return TernarySolve::Overflow("x23");
    };

    let center_mod = |x: i128, m: i128| -> i128 {
        let mut r = x.rem_euclid(m);
        if 2 * r > m {
            r -= m;
        }
        r
    };
    let mut basis: [[i128; 3]; 3] = [
        [bc_i, 0, 0],
        [center_mod(x2i, bc_i), a, 0],
        [center_mod(x3i, bc_i), ka as i128, 1],
    ];

    let bq = |u: &[i128; 3], v: &[i128; 3]| -> Option<i128> {
        let t0 = a.checked_mul(u[0].checked_mul(v[0])?)?;
        let t1 = b.checked_mul(u[1].checked_mul(v[1])?)?;
        let t2 = c.checked_mul(u[2].checked_mul(v[2])?)?;
        t0.checked_add(t1)?.checked_sub(t2)
    };

    // 3-D LLL reduction under positive-definite form bp via Modified Gram-Schmidt
    let sa = (a as f64).sqrt();
    let sb = (b as f64).sqrt();
    let sc = (c as f64).sqrt();
    for _iter in 0..500 {
        let w: [[f64; 3]; 3] = [
            [sa * basis[0][0] as f64, sb * basis[0][1] as f64, sc * basis[0][2] as f64],
            [sa * basis[1][0] as f64, sb * basis[1][1] as f64, sc * basis[1][2] as f64],
            [sa * basis[2][0] as f64, sb * basis[2][1] as f64, sc * basis[2][2] as f64],
        ];
        let mut bstar = w;
        let mut gs_mu = [[0f64; 3]; 3];
        let mut gs_norm = [0f64; 3];
        for i in 0..3 {
            for j in 0..i {
                let dot = bstar[i][0] * bstar[j][0] + bstar[i][1] * bstar[j][1] + bstar[i][2] * bstar[j][2];
                if gs_norm[j] <= 0.0 || !gs_norm[j].is_finite() {
                    return TernarySolve::Overflow("gs_norm");
                }
                let mu = dot / gs_norm[j];
                gs_mu[i][j] = mu;
                bstar[i][0] -= mu * bstar[j][0];
                bstar[i][1] -= mu * bstar[j][1];
                bstar[i][2] -= mu * bstar[j][2];
            }
            gs_norm[i] = bstar[i][0] * bstar[i][0] + bstar[i][1] * bstar[i][1] + bstar[i][2] * bstar[i][2];
        }
        let mut reduced_any = false;
        'red: for i in 1..3 {
            for j in (0..i).rev() {
                let q = gs_mu[i][j].round();
                if q != 0.0 {
                    if !q.is_finite() || q.abs() > 1e15 {
                        return TernarySolve::Overflow("q_big");
                    }
                    let qi = q as i128;
                    for r in 0..3 {
                        let Some(prod) = qi.checked_mul(basis[j][r]) else {
                            return TernarySolve::Overflow("lll_ovf");
                        };
                        let Some(nv) = basis[i][r].checked_sub(prod) else {
                            return TernarySolve::Overflow("lll_ovf");
                        };
                        basis[i][r] = nv;
                    }
                    reduced_any = true;
                    break 'red;
                }
            }
        }
        if reduced_any {
            continue;
        }
        let mut swapped = false;
        for k in 1..3 {
            let mu = gs_mu[k][k - 1];
            if gs_norm[k] < (0.75 - mu * mu) * gs_norm[k - 1] {
                basis.swap(k, k - 1);
                swapped = true;
                break;
            }
        }
        if !swapped {
            break;
        }
    }

    for v in &basis {
        if bq(v, v) == Some(0) && (v[0] != 0 || v[1] != 0 || v[2] != 0) {
            return lift_return(v[0], v[1], v[2]);
        }
    }

    let mut m = [[0i128; 3]; 3];
    for i in 0..3 {
        for j in i..3 {
            let Some(val) = bq(&basis[i], &basis[j]) else {
                return TernarySolve::Overflow("bq_ovf");
            };
            if val % abc != 0 {
                return TernarySolve::Overflow("mod_abc");
            }
            m[i][j] = val / abc;
            m[j][i] = m[i][j];
        }
    }

    for bound in [1i128, 2, 4, 8] {
        for c0 in -bound..=bound {
            for c1 in -bound..=bound {
                for c2 in -bound..=bound {
                    if c0 == 0 && c1 == 0 && c2 == 0 {
                        continue;
                    }
                    if c0.abs().max(c1.abs()).max(c2.abs()) != bound {
                        continue;
                    }
                    let cs = [c0, c1, c2];
                    let mut qsum = 0i128;
                    for i in 0..3 {
                        for j in 0..3 {
                            let Some(term) = cs[i].checked_mul(cs[j]).and_then(|p| p.checked_mul(m[i][j])) else {
                                return TernarySolve::Overflow("qsum_ovf");
                            };
                            let Some(ns) = qsum.checked_add(term) else {
                                return TernarySolve::Overflow("qsum_ovf");
                            };
                            qsum = ns;
                        }
                    }
                    if qsum == 0 {
                        let mut sol = [0i128; 3];
                        for r in 0..3 {
                            let mut s = 0i128;
                            for i in 0..3 {
                                let Some(t) = cs[i].checked_mul(basis[i][r]) else {
                                    return TernarySolve::Overflow("sol_ovf");
                                };
                                let Some(ns) = s.checked_add(t) else {
                                    return TernarySolve::Overflow("sol_ovf");
                                };
                                s = ns;
                            }
                            sol[r] = s;
                        }
                        return lift_return(sol[0], sol[1], sol[2]);
                    }
                }
            }
        }
    }

    if depth < 8 {
        let m_vec = vec![m[0].to_vec(), m[1].to_vec(), m[2].to_vec()];
        if let Some(mf) = F2Fact::new(&m_vec) {
            if ((mf.pos == 2 && mf.neg == 1) || (mf.pos == 1 && mf.neg == 2)) && mf.piv_rows.len() == 3 {
                let want_pos = mf.pos == 2;
                let same: Vec<usize> = (0..3).filter(|&idx| (mf.piv_q[idx].0 > 0) == want_pos).collect();
                let opp: Vec<usize> = (0..3).filter(|&idx| (mf.piv_q[idx].0 > 0) != want_pos).collect();
                if same.len() == 2 && opp.len() == 1 {
                    let (i0, i1, i2) = (same[0], same[1], opp[0]);
                    let q0 = (mf.piv_q[i0].0.abs(), mf.piv_q[i0].1);
                    let q1 = (mf.piv_q[i1].0.abs(), mf.piv_q[i1].1);
                    let q2 = (mf.piv_q[i2].0.abs(), mf.piv_q[i2].1);
                    let g12 = gcd(q0.1, q1.1);
                    if let Some(l01) = (q0.1 / g12).checked_mul(q1.1) {
                        let g123 = gcd(l01, q2.1);
                        if let Some(lcm) = (l01 / g123).checked_mul(q2.1) {
                            if let (Some(ap), Some(bp), Some(cp)) = (
                                q0.0.checked_mul(lcm / q0.1),
                                q1.0.checked_mul(lcm / q1.1),
                                q2.0.checked_mul(lcm / q2.1),
                            ) {
                                let gg = gcd(ap, gcd(bp, cp)).max(1);
                                match solve_ternary_isotropic_depth(ap / gg, bp / gg, cp / gg, depth + 1) {
                                    TernarySolve::Found(x, y, z) => {
                                        let mut cs = [0i128; 3];
                                        for r in 0..3 {
                                            let Some(t0) = x.checked_mul(mf.piv_rows[i0][r]) else {
                                                return TernarySolve::Overflow("rec_cs");
                                            };
                                            let Some(t1) = y.checked_mul(mf.piv_rows[i1][r]) else {
                                                return TernarySolve::Overflow("rec_cs");
                                            };
                                            let Some(t2) = z.checked_mul(mf.piv_rows[i2][r]) else {
                                                return TernarySolve::Overflow("rec_cs");
                                            };
                                            let Some(s) = t0.checked_add(t1).and_then(|v| v.checked_add(t2)) else {
                                                return TernarySolve::Overflow("rec_cs");
                                            };
                                            cs[r] = s;
                                        }
                                        let mut sol = [0i128; 3];
                                        for r in 0..3 {
                                            let mut s = 0i128;
                                            for i in 0..3 {
                                                let Some(t) = cs[i].checked_mul(basis[i][r]) else {
                                                    return TernarySolve::Overflow("rec_sol");
                                                };
                                                let Some(ns) = s.checked_add(t) else {
                                                    return TernarySolve::Overflow("rec_sol");
                                                };
                                                s = ns;
                                            }
                                            sol[r] = s;
                                        }
                                        return lift_return(sol[0], sol[1], sol[2]);
                                    }
                                    TernarySolve::Insoluble => return TernarySolve::Insoluble,
                                    TernarySolve::Overflow(tag) => return TernarySolve::Overflow(tag),
                                }
                            }
                        }
                    }
                }
            }
        }
    }
    TernarySolve::Overflow("box")
}

fn bilin_vec(g: &[Vec<i128>], u: &[i128], v: &[i128]) -> Option<i128> {
    let m = u.len();
    let mut s = 0i128;
    for r in 0..m {
        if u[r] == 0 {
            continue;
        }
        let mut row_dot = 0i128;
        for c in 0..m {
            if v[c] != 0 {
                row_dot = row_dot.checked_add(g[r][c].checked_mul(v[c])?)?;
            }
        }
        s = s.checked_add(u[r].checked_mul(row_dot)?)?;
    }
    Some(s)
}

fn quad_vec(g: &[Vec<i128>], u: &[i128]) -> Option<i128> {
    bilin_vec(g, u, u)
}

#[derive(Debug, PartialEq, Eq)]
enum Hyperbolic4Res {
    Ok(([Vec<i128>; 4], i128, i128)),
    Insoluble,
    Overflow,
}

/// Builds an exact primitive hyperbolic basis (u1, u2, u3, u4) for a 4-D (2, 2, 0) quadratic form
/// with u_i^T G u_i = 0, u1^T G u2 = l1, u3^T G u4 = l2, cross terms 0, returning reduced (l1/g, l2/g).
fn hyperbolic_basis_4d(g: &[Vec<i128>], fact: &F2Fact) -> Hyperbolic4Res {
    let mut u1_opt: Option<Vec<i128>> = None;

    // Fast path 1: standard basis vector isotropic
    for r in 0..4 {
        if g[r][r] == 0 {
            let mut v = vec![0i128; 4];
            v[r] = 1;
            u1_opt = Some(v);
            break;
        }
    }

    // Fast path 2: binary diagonal split among the 4 orthogonal pivot vectors
    if u1_opt.is_none() && fact.piv_rows.len() == 4 {
        let mut pos_idx = Vec::new();
        let mut neg_idx = Vec::new();
        for idx in 0..4 {
            if fact.piv_q[idx].0 > 0 {
                pos_idx.push(idx);
            } else {
                neg_idx.push(idx);
            }
        }
        if pos_idx.len() == 2 && neg_idx.len() == 2 {
            'bin_loop: for &pi in &pos_idx {
                for &ni in &neg_idx {
                    let qp = fact.piv_q[pi];
                    let qn_abs = (fact.piv_q[ni].0.abs(), fact.piv_q[ni].1);
                    if let Some((a, b)) = rat_sqrt_ratio(qn_abs, qp) {
                        let mut v = vec![0i128; 4];
                        let mut ok = true;
                        for r in 0..4 {
                            if let (Some(t1), Some(t2)) = (a.checked_mul(fact.piv_rows[pi][r]), b.checked_mul(fact.piv_rows[ni][r])) {
                                if let Some(s) = t1.checked_add(t2) {
                                    v[r] = s;
                                } else {
                                    ok = false;
                                    break;
                                }
                            } else {
                                ok = false;
                                break;
                            }
                        }
                        if ok {
                            primitive(&mut v);
                            if quad_vec(g, &v) == Some(0) {
                                u1_opt = Some(v);
                                break 'bin_loop;
                            }
                        }
                    }
                }
            }
        }
    }

    // Fast path 3: small vectors in {-1, 0, 1}^4
    if u1_opt.is_none() {
        'small_loop: for c0 in -1i128..=1 {
            for c1 in -1i128..=1 {
                for c2 in -1i128..=1 {
                    for c3 in -1i128..=1 {
                        let v = vec![c0, c1, c2, c3];
                        let Some(&fnz) = v.iter().find(|&&x| x != 0) else {
                            continue;
                        };
                        if fnz < 0 {
                            continue;
                        }
                        if quad_vec(g, &v) == Some(0) {
                            u1_opt = Some(v);
                            break 'small_loop;
                        }
                    }
                }
            }
        }
    }

    // General path: solve smallest ternary subform among fact's 4 orthogonal vectors
    if u1_opt.is_none() && fact.piv_rows.len() == 4 {
        let mut pos_idx = Vec::new();
        let mut neg_idx = Vec::new();
        for idx in 0..4 {
            if fact.piv_q[idx].0 > 0 {
                pos_idx.push(idx);
            } else {
                neg_idx.push(idx);
            }
        }
        if pos_idx.len() == 2 && neg_idx.len() == 2 {
            let mut candidates: Vec<(i128, i128, i128, usize, usize, usize)> = Vec::new();
            let configs = [
                (pos_idx[0], pos_idx[1], neg_idx[0]),
                (pos_idx[0], pos_idx[1], neg_idx[1]),
                (neg_idx[0], neg_idx[1], pos_idx[0]),
                (neg_idx[0], neg_idx[1], pos_idx[1]),
            ];
            for (i0, i1, i2) in configs {
                let q0 = (fact.piv_q[i0].0.abs(), fact.piv_q[i0].1);
                let q1 = (fact.piv_q[i1].0.abs(), fact.piv_q[i1].1);
                let q2 = (fact.piv_q[i2].0.abs(), fact.piv_q[i2].1);
                let g12 = gcd(q0.1, q1.1);
                let Some(l01) = (q0.1 / g12).checked_mul(q1.1) else {
                    continue;
                };
                let g123 = gcd(l01, q2.1);
                let Some(lcm) = (l01 / g123).checked_mul(q2.1) else {
                    continue;
                };
                let (Some(a0), Some(b0), Some(c0)) = (
                    q0.0.checked_mul(lcm / q0.1),
                    q1.0.checked_mul(lcm / q1.1),
                    q2.0.checked_mul(lcm / q2.1),
                ) else {
                    continue;
                };
                let gg = gcd(a0, gcd(b0, c0)).max(1);
                candidates.push((a0 / gg, b0 / gg, c0 / gg, i0, i1, i2));
            }
            candidates.sort_by_key(|c| (c.0 as u128).saturating_mul(c.1 as u128).saturating_mul(c.2 as u128));
            let mut saw_insoluble = false;
            for (a0, b0, c0, i0, i1, i2) in candidates {
                match solve_ternary_isotropic(a0, b0, c0) {
                    TernarySolve::Insoluble => {
                        saw_insoluble = true;
                        break;
                    }
                    TernarySolve::Overflow(_) => continue,
                    TernarySolve::Found(x, y, z) => {
                        let mut v = vec![0i128; 4];
                        let mut ok = true;
                        for r in 0..4 {
                            let Some(t0) = x.checked_mul(fact.piv_rows[i0][r]) else {
                                ok = false;
                                break;
                            };
                            let Some(t1) = y.checked_mul(fact.piv_rows[i1][r]) else {
                                ok = false;
                                break;
                            };
                            let Some(t2) = z.checked_mul(fact.piv_rows[i2][r]) else {
                                ok = false;
                                break;
                            };
                            let Some(sum) = t0.checked_add(t1).and_then(|s| s.checked_add(t2)) else {
                                ok = false;
                                break;
                            };
                            v[r] = sum;
                        }
                        if ok {
                            primitive(&mut v);
                            if quad_vec(g, &v) == Some(0) {
                                u1_opt = Some(v);
                                break;
                            }
                        }
                    }
                }
            }
            if saw_insoluble {
                return Hyperbolic4Res::Insoluble;
            }
        }
    }

    let Some(u1) = u1_opt else {
        return Hyperbolic4Res::Overflow;
    };

    // Complete u1 to a hyperbolic pair (u1, u2)
    let mut w = vec![0i128; 4];
    for r in 0..4 {
        let mut s = 0i128;
        for c in 0..4 {
            let Some(p) = g[r][c].checked_mul(u1[c]) else {
                return Hyperbolic4Res::Overflow;
            };
            let Some(ns) = s.checked_add(p) else {
                return Hyperbolic4Res::Overflow;
            };
            s = ns;
        }
        w[r] = s;
    }
    let mut best_u2: Option<(i128, Vec<i128>)> = None;
    for j in 0..4 {
        if w[j] == 0 {
            continue;
        }
        let mut cand = vec![0i128; 4];
        let mut ok = true;
        for r in 0..4 {
            let Some(t1) = (if r == j { 2i128.checked_mul(w[j]) } else { Some(0) }) else {
                ok = false;
                break;
            };
            let Some(t2) = g[j][j].checked_mul(u1[r]) else {
                ok = false;
                break;
            };
            let Some(d) = t1.checked_sub(t2) else {
                ok = false;
                break;
            };
            cand[r] = d;
        }
        if !ok {
            continue;
        }
        primitive(&mut cand);
        if quad_vec(g, &cand) != Some(0) || bilin_vec(g, &u1, &cand).unwrap_or(0) == 0 {
            continue;
        }
        let max_abs = cand.iter().map(|x| x.abs()).max().unwrap_or(i128::MAX);
        if best_u2.as_ref().map_or(true, |b| max_abs < b.0) {
            best_u2 = Some((max_abs, cand));
        }
    }
    let Some((_, u2)) = best_u2 else {
        return Hyperbolic4Res::Overflow;
    };
    let Some(l1) = bilin_vec(g, &u1, &u2) else {
        return Hyperbolic4Res::Overflow;
    };
    if l1 == 0 {
        return Hyperbolic4Res::Overflow;
    }

    // 2-D orthogonal complement H2 = ker([G*u1; G*u2])
    let mut row2 = vec![0i128; 4];
    for r in 0..4 {
        let mut s = 0i128;
        for c in 0..4 {
            let Some(p) = g[r][c].checked_mul(u2[c]) else {
                return Hyperbolic4Res::Overflow;
            };
            let Some(ns) = s.checked_add(p) else {
                return Hyperbolic4Res::Overflow;
            };
            s = ns;
        }
        row2[r] = s;
    }
    let mut mat = [w, row2];
    let mut piv_cols = [0usize; 2];
    let mut cur_row = 0usize;
    for col in 0..4 {
        if cur_row == 2 {
            break;
        }
        let Some(p) = (cur_row..2).find(|&r| mat[r][col] != 0) else {
            continue;
        };
        mat.swap(cur_row, p);
        for r in 0..2 {
            if r != cur_row && mat[r][col] != 0 {
                let a = mat[cur_row][col];
                let b = mat[r][col];
                for c in 0..4 {
                    let Some(t1) = mat[r][c].checked_mul(a) else {
                        return Hyperbolic4Res::Overflow;
                    };
                    let Some(t2) = mat[cur_row][c].checked_mul(b) else {
                        return Hyperbolic4Res::Overflow;
                    };
                    let Some(d) = t1.checked_sub(t2) else {
                        return Hyperbolic4Res::Overflow;
                    };
                    mat[r][c] = d;
                }
                primitive(&mut mat[r]);
            }
        }
        piv_cols[cur_row] = col;
        cur_row += 1;
    }
    if cur_row != 2 {
        return Hyperbolic4Res::Overflow;
    }
    let free_cols: Vec<usize> = (0..4).filter(|&c| c != piv_cols[0] && c != piv_cols[1]).collect();
    let Some(den_p) = mat[0][piv_cols[0]].checked_mul(mat[1][piv_cols[1]]) else {
        return Hyperbolic4Res::Overflow;
    };
    let build_null_vec = |fcol: usize| -> Option<Vec<i128>> {
        let mut v = vec![0i128; 4];
        v[fcol] = den_p;
        v[piv_cols[0]] = -(mat[0][fcol].checked_mul(mat[1][piv_cols[1]])?);
        v[piv_cols[1]] = -(mat[1][fcol].checked_mul(mat[0][piv_cols[0]])?);
        primitive(&mut v);
        Some(v)
    };
    let (Some(w1), Some(w2)) = (build_null_vec(free_cols[0]), build_null_vec(free_cols[1])) else {
        return Hyperbolic4Res::Overflow;
    };

    let (Some(alpha), Some(beta), Some(gamma)) = (quad_vec(g, &w1), bilin_vec(g, &w1, &w2), quad_vec(g, &w2)) else {
        return Hyperbolic4Res::Overflow;
    };
    let (mut u3, mut u4) = if alpha == 0 {
        let u3 = w1.clone();
        let mut u4 = vec![0i128; 4];
        for r in 0..4 {
            let Some(t1) = 2i128.checked_mul(beta).and_then(|x| x.checked_mul(w2[r])) else {
                return Hyperbolic4Res::Overflow;
            };
            let Some(t2) = gamma.checked_mul(w1[r]) else {
                return Hyperbolic4Res::Overflow;
            };
            let Some(d) = t1.checked_sub(t2) else {
                return Hyperbolic4Res::Overflow;
            };
            u4[r] = d;
        }
        (u3, u4)
    } else if gamma == 0 {
        let u3 = w2.clone();
        let mut u4 = vec![0i128; 4];
        for r in 0..4 {
            let Some(t1) = 2i128.checked_mul(beta).and_then(|x| x.checked_mul(w1[r])) else {
                return Hyperbolic4Res::Overflow;
            };
            let Some(t2) = alpha.checked_mul(w2[r]) else {
                return Hyperbolic4Res::Overflow;
            };
            let Some(d) = t1.checked_sub(t2) else {
                return Hyperbolic4Res::Overflow;
            };
            u4[r] = d;
        }
        (u3, u4)
    } else {
        let Some(b2) = beta.checked_mul(beta) else {
            return Hyperbolic4Res::Overflow;
        };
        let Some(ag) = alpha.checked_mul(gamma) else {
            return Hyperbolic4Res::Overflow;
        };
        let Some(d2) = b2.checked_sub(ag) else {
            return Hyperbolic4Res::Overflow;
        };
        if d2 <= 0 {
            return Hyperbolic4Res::Insoluble;
        }
        let Ok(d2u) = u128::try_from(d2) else {
            return Hyperbolic4Res::Overflow;
        };
        let su = isqrt_u128(d2u);
        if su * su != d2u {
            return Hyperbolic4Res::Insoluble;
        }
        let s = su as i128;
        let mut u3 = vec![0i128; 4];
        let mut u4 = vec![0i128; 4];
        let (Some(c3), Some(c4)) = ((-beta).checked_add(s), (-beta).checked_sub(s)) else {
            return Hyperbolic4Res::Overflow;
        };
        for r in 0..4 {
            let Some(p3) = c3.checked_mul(w1[r]).and_then(|a| a.checked_add(alpha.checked_mul(w2[r])?)) else {
                return Hyperbolic4Res::Overflow;
            };
            let Some(p4) = c4.checked_mul(w1[r]).and_then(|a| a.checked_add(alpha.checked_mul(w2[r])?)) else {
                return Hyperbolic4Res::Overflow;
            };
            u3[r] = p3;
            u4[r] = p4;
        }
        (u3, u4)
    };
    primitive(&mut u3);
    primitive(&mut u4);
    let Some(l2) = bilin_vec(g, &u3, &u4) else {
        return Hyperbolic4Res::Overflow;
    };
    if l2 == 0 {
        return Hyperbolic4Res::Overflow;
    }

    // Verify all orthogonality & isotropy conditions
    if quad_vec(g, &u1) != Some(0)
        || quad_vec(g, &u2) != Some(0)
        || quad_vec(g, &u3) != Some(0)
        || quad_vec(g, &u4) != Some(0)
        || bilin_vec(g, &u1, &u3) != Some(0)
        || bilin_vec(g, &u1, &u4) != Some(0)
        || bilin_vec(g, &u2, &u3) != Some(0)
        || bilin_vec(g, &u2, &u4) != Some(0)
    {
        return Hyperbolic4Res::Overflow;
    }

    let g12 = gcd(l1, l2).max(1);
    Hyperbolic4Res::Ok(([u1, u2, u3, u4], l1 / g12, l2 / g12))
}

fn primes_61bit() -> &'static [u64; 4] {
    static PRIMES: std::sync::OnceLock<[u64; 4]> = std::sync::OnceLock::new();
    PRIMES.get_or_init(|| {
        let mut out = [0u64; 4];
        let mut found = 0usize;
        let mut c = (1u64 << 61) - 1;
        while found < 4 {
            if is_prime_u64(c) {
                out[found] = c;
                found += 1;
            }
            c -= 2;
        }
        out
    })
}

#[inline]
fn mmul(a: u64, b: u64, p: u64) -> u64 {
    ((a as u128 * b as u128) % p as u128) as u64
}
#[inline]
fn madd(a: u64, b: u64, p: u64) -> u64 {
    let s = a as u128 + b as u128;
    if s >= p as u128 { (s - p as u128) as u64 } else { s as u64 }
}
#[inline]
fn msub(a: u64, b: u64, p: u64) -> u64 {
    if a >= b { a - b } else { p - (b - a) }
}

fn poly_trim(a: &mut Vec<u64>) {
    while a.last() == Some(&0) {
        a.pop();
    }
}

fn poly_monic(mut a: Vec<u64>, p: u64) -> Vec<u64> {
    poly_trim(&mut a);
    if let Some(&lc) = a.last() {
        if lc != 1 {
            let inv = mod_inv_u64(lc, p).unwrap();
            for c in a.iter_mut() {
                *c = mmul(*c, inv, p);
            }
        }
    }
    a
}

fn poly_eval(a: &[u64], x: u64, p: u64) -> u64 {
    let mut acc = 0u64;
    for &c in a.iter().rev() {
        acc = madd(mmul(acc, x, p), c, p);
    }
    acc
}

fn poly_mul(a: &[u64], b: &[u64], p: u64) -> Vec<u64> {
    if a.is_empty() || b.is_empty() {
        return vec![];
    }
    let mut c = vec![0u64; a.len() + b.len() - 1];
    for (i, &ai) in a.iter().enumerate() {
        if ai == 0 {
            continue;
        }
        for (j, &bj) in b.iter().enumerate() {
            if bj != 0 {
                c[i + j] = madd(c[i + j], mmul(ai, bj, p), p);
            }
        }
    }
    poly_trim(&mut c);
    c
}

fn poly_div_rem(mut a: Vec<u64>, b: &[u64], p: u64) -> (Vec<u64>, Vec<u64>) {
    poly_trim(&mut a);
    if b.is_empty() {
        panic!("poly div by zero");
    }
    if a.len() < b.len() {
        return (vec![], a);
    }
    let da = a.len() - 1;
    let db = b.len() - 1;
    let inv_lc = mod_inv_u64(b[db], p).unwrap();
    let mut q = vec![0u64; da - db + 1];
    for shift in (0..=da - db).rev() {
        let cur = a[shift + db];
        if cur != 0 {
            let fac = mmul(cur, inv_lc, p);
            q[shift] = fac;
            for j in 0..=db {
                a[shift + j] = msub(a[shift + j], mmul(fac, b[j], p), p);
            }
        }
    }
    poly_trim(&mut q);
    poly_trim(&mut a);
    (q, a)
}

fn poly_gcd(mut a: Vec<u64>, mut b: Vec<u64>, p: u64) -> Vec<u64> {
    poly_trim(&mut a);
    poly_trim(&mut b);
    while !b.is_empty() {
        let (_, r) = poly_div_rem(a, &b, p);
        a = b;
        b = r;
    }
    poly_monic(a, p)
}

fn poly_mul_mod(a: &[u64], b: &[u64], m: &[u64], p: u64) -> Vec<u64> {
    poly_div_rem(poly_mul(a, b, p), m, p).1
}

fn poly_pow_mod(mut base: Vec<u64>, mut exp: u64, m: &[u64], p: u64) -> Vec<u64> {
    let mut res = poly_div_rem(vec![1], m, p).1;
    base = poly_div_rem(base, m, p).1;
    while exp > 0 {
        if exp & 1 == 1 {
            res = poly_mul_mod(&res, &base, m, p);
        }
        exp >>= 1;
        if exp > 0 {
            base = poly_mul_mod(&base, &base, m, p);
        }
    }
    res
}

fn find_roots_mod_p(f: &[u64], p: u64) -> Vec<u64> {
    let mut f = poly_monic(f.to_vec(), p);
    if f.len() <= 1 {
        return vec![];
    }
    let mut roots = Vec::new();
    if f[0] == 0 {
        roots.push(0);
        while !f.is_empty() && f[0] == 0 {
            f.remove(0);
        }
    }
    if f.len() <= 1 {
        roots.sort_unstable();
        roots.dedup();
        return roots;
    }
    if f.len() == 2 {
        roots.push((p - f[0]) % p);
        roots.sort_unstable();
        roots.dedup();
        return roots;
    }
    if f.len() == 3 {
        // x^2 + b x + c = 0 mod p
        let b = f[1];
        let c = f[0];
        let disc = msub(mmul(b, b, p), mmul(4, c, p), p);
        if let Some(sd) = tonelli_shanks(disc, p) {
            let inv2 = (p + 1) / 2;
            let r1 = mmul(msub(sd, b, p), inv2, p);
            let r2 = mmul(msub(0, madd(sd, b, p), p), inv2, p);
            roots.push(r1);
            if r2 != r1 {
                roots.push(r2);
            }
        }
        roots.sort_unstable();
        roots.dedup();
        return roots;
    }
    // deg >= 3: x^p - x mod f
    let xp = poly_pow_mod(vec![0, 1], p, &f, p);
    let mut xpmx = xp;
    if xpmx.len() < 2 {
        xpmx.resize(2, 0);
    }
    xpmx[1] = msub(xpmx[1], 1, p);
    let g = poly_gcd(f, xpmx, p);
    if g.len() <= 1 {
        roots.sort_unstable();
        roots.dedup();
        return roots;
    }
    let mut work = vec![g];
    let mut shift = 0u64;
    while let Some(mut cur) = work.pop() {
        cur = poly_monic(cur, p);
        if cur.len() <= 1 {
            continue;
        }
        if cur.len() == 2 {
            roots.push((p - cur[0]) % p);
            continue;
        }
        if cur.len() == 3 {
            roots.extend(find_roots_mod_p(&cur, p));
            continue;
        }
        // Cantor-Zassenhaus split on deg >= 3 split polynomial
        loop {
            let a = shift % p;
            shift += 1;
            let mut h = poly_pow_mod(vec![a, 1], (p - 1) / 2, &cur, p);
            if h.is_empty() {
                h = vec![p - 1];
            } else {
                h[0] = msub(h[0], 1, p);
                poly_trim(&mut h);
            }
            let d = poly_gcd(cur.clone(), h, p);
            if d.len() > 1 && d.len() < cur.len() {
                let (q, _) = poly_div_rem(cur, &d, p);
                work.push(d);
                work.push(q);
                break;
            }
            if shift > 64 {
                break;
            }
        }
    }
    roots.sort_unstable();
    roots.dedup();
    roots
}

/// Rational reconstruction of r mod p: returns (s, t) with |s|, t <= sqrt(p/2), t > 0, gcd(|s|, t) = 1, s = r*t mod p.
fn rat_reconstruct(r: u64, p: u64) -> Option<(i128, i128)> {
    if r == 0 {
        return Some((0, 1));
    }
    let bound = isqrt_u128((p / 2) as u128) as i128;
    let (mut r0, mut r1) = (p as i128, r as i128);
    let (mut t0, mut t1) = (0i128, 1i128);
    while r1.abs() > bound {
        let q = r0 / r1;
        (r0, r1) = (r1, r0 - q * r1);
        (t0, t1) = (t1, t0 - q * t1);
    }
    if t1 < 0 {
        r1 = -r1;
        t1 = -t1;
    }
    if t1 == 0 || t1 > bound || r1.abs() > bound || gcd(r1, t1) != 1 {
        return None;
    }
    if (r1 - (r as i128) * t1).rem_euclid(p as i128) != 0 {
        return None;
    }
    Some((r1, t1))
}

fn eval_ruling_p04_mod_p(
    pairs: &[(usize, usize)],
    p_pts: &[Pt],
    q_pts: &[Pt],
    a0_v: &[i128],
    a1_v: &[i128],
    b0_v: &[i128],
    b1_v: &[i128],
    tl1: i128,
    tl2: i128,
    p: u64,
) -> [[u64; 5]; 5] {
    let pi = p as i128;
    let red = |x: i128| -> u64 { x.rem_euclid(pi) as u64 };
    let dot_mod = |pts: &[Pt], i: usize, j: usize, v: &[i128]| -> u64 {
        let mut acc = 0i128;
        for r in 0..4 {
            let d = (pts[j][r] - pts[i][r]) as i128;
            if d != 0 && v[r] != 0 {
                acc = (acc + (d % pi) * (v[r] % pi)) % pi;
            }
        }
        acc.rem_euclid(pi) as u64
    };
    let tl1m = red(tl1);
    let ntl2m = red(-tl2);
    let mut polys = [[0u64; 5]; 5];
    for (pts, pos_sg) in [(p_pts, true), (q_pts, false)] {
        for &(i, j) in pairs {
            let alpha0 = dot_mod(pts, i, j, a0_v);
            let alpha1 = dot_mod(pts, i, j, a1_v);
            let beta0 = mmul(dot_mod(pts, i, j, b0_v), tl1m, p);
            let beta1 = mmul(dot_mod(pts, i, j, b1_v), ntl2m, p);
            // Powers of A(s, t) = alpha0 s + alpha1 t and B(s, t) = beta0 s + beta1 t
            let mut pow_a = [[0u64; 5]; 5];
            let mut pow_b = [[0u64; 5]; 5];
            pow_a[0][0] = 1;
            pow_b[0][0] = 1;
            for deg in 0..4 {
                for r in 0..=deg {
                    let va = pow_a[deg][r];
                    if va != 0 {
                        pow_a[deg + 1][r] = madd(pow_a[deg + 1][r], mmul(va, alpha0, p), p);
                        pow_a[deg + 1][r + 1] = madd(pow_a[deg + 1][r + 1], mmul(va, alpha1, p), p);
                    }
                    let vb = pow_b[deg][r];
                    if vb != 0 {
                        pow_b[deg + 1][r] = madd(pow_b[deg + 1][r], mmul(vb, beta0, p), p);
                        pow_b[deg + 1][r + 1] = madd(pow_b[deg + 1][r + 1], mmul(vb, beta1, p), p);
                    }
                }
            }
            for jj in 0..5 {
                let da = 4 - jj;
                for ra in 0..=da {
                    let va = pow_a[da][ra];
                    if va == 0 {
                        continue;
                    }
                    for rb in 0..=jj {
                        let vb = pow_b[jj][rb];
                        if vb != 0 {
                            let prod = mmul(va, vb, p);
                            let idx = ra + rb;
                            if pos_sg {
                                polys[jj][idx] = madd(polys[jj][idx], prod, p);
                            } else {
                                polys[jj][idx] = msub(polys[jj][idx], prod, p);
                            }
                        }
                    }
                }
            }
        }
    }
    polys
}

fn hom_gcd_mod_p(polys: &[[u64; 5]; 5], p: u64) -> Option<(usize, Vec<u64>)> {
    let mut z_min = usize::MAX;
    let mut g: Option<Vec<u64>> = None;
    for poly in polys {
        let Some(z) = poly.iter().position(|&c| c != 0) else {
            continue;
        };
        z_min = z_min.min(z);
        // Set t = 1, x = s: deg is 4 - z; coeff of x^i is coeff of s^i t^(4-i) = poly[4 - i]
        let mut f = vec![0u64; 5 - z];
        for i in 0..=(4 - z) {
            f[i] = poly[4 - i];
        }
        poly_trim(&mut f);
        g = Some(match g {
            None => poly_monic(f, p),
            Some(prev) => poly_gcd(prev, f, p),
        });
    }
    g.map(|h| (z_min, h))
}

fn verify_root_exact_f4(
    pairs: &[(usize, usize)],
    p_pts: &[Pt],
    q_pts: &[Pt],
    a_vec: &[i128],
    b_vec: &[i128],
) -> Option<bool> {
    let mut s = [0i128; 5];
    let dot_i = |pts: &[Pt], i: usize, j: usize, v: &[i128]| -> Option<i128> {
        let mut acc = 0i128;
        for r in 0..4 {
            let d = (pts[j][r] - pts[i][r]) as i128;
            if d != 0 && v[r] != 0 {
                acc = acc.checked_add(d.checked_mul(v[r])?)?;
            }
        }
        Some(acc)
    };
    for (pts, sg) in [(p_pts, 1i128), (q_pts, -1i128)] {
        for &(i, j) in pairs {
            let da = dot_i(pts, i, j, a_vec)?;
            let db = dot_i(pts, i, j, b_vec)?;
            let mut pow_a = [1i128; 5];
            let mut pow_b = [1i128; 5];
            for e in 1..5 {
                pow_a[e] = pow_a[e - 1].checked_mul(da)?;
                pow_b[e] = pow_b[e - 1].checked_mul(db)?;
            }
            for jj in 0..5 {
                let term = sg.checked_mul(pow_a[4 - jj].checked_mul(pow_b[jj])?)?;
                s[jj] = s[jj].checked_add(term)?;
            }
        }
    }
    Some(s.iter().all(|&v| v == 0))
}

enum RulingResult {
    Solved(Vec<(Vec<i128>, Vec<i128>)>),
    AllZero,
    Fallback,
}

fn solve_ruling_f4(
    pairs: &[(usize, usize)],
    p_pts: &[Pt],
    q_pts: &[Pt],
    a0_v: &[i128],
    a1_v: &[i128],
    b0_v: &[i128],
    b1_v: &[i128],
    tl1: i128,
    tl2: i128,
) -> RulingResult {
    let primes = primes_61bit();
    let mut verified: Vec<(i128, i128)> = Vec::new();
    let mut verified_vecs: Vec<(Vec<i128>, Vec<i128>)> = Vec::new();
    let mut all_zero_primes = 0usize;

    let build_pair = |s: i128, t: i128| -> Option<(Vec<i128>, Vec<i128>)> {
        let g = gcd(s, t).max(1);
        let (s, t) = (s / g, t / g);
        let (s, t) = if s < 0 || (s == 0 && t < 0) { (-s, -t) } else { (s, t) };
        let mut av = vec![0i128; 4];
        let mut bv = vec![0i128; 4];
        let st1 = s.checked_mul(tl1)?;
        let ntt2 = t.checked_neg()?.checked_mul(tl2)?;
        for r in 0..4 {
            av[r] = s.checked_mul(a0_v[r])?.checked_add(t.checked_mul(a1_v[r])?)?;
            bv[r] = st1.checked_mul(b0_v[r])?.checked_add(ntt2.checked_mul(b1_v[r])?)?;
        }
        primitive(&mut av);
        primitive(&mut bv);
        Some((av, bv))
    };

    let divide_root = |z_rem: &mut usize, h_rem: &mut Vec<u64>, s: i128, t: i128, p: u64| {
        let tm = t.rem_euclid(p as i128) as u64;
        if tm == 0 {
            *z_rem = z_rem.saturating_sub(1);
        } else {
            let sm = s.rem_euclid(p as i128) as u64;
            let inv_t = mod_inv_u64(tm, p).unwrap();
            let r = mmul(sm, inv_t, p);
            let lin = vec![msub(0, r, p), 1];
            if h_rem.len() >= 2 && poly_eval(h_rem, r, p) == 0 {
                let (q, rem) = poly_div_rem(std::mem::take(h_rem), &lin, p);
                debug_assert!(rem.is_empty());
                *h_rem = q;
            }
        }
    };

    for &p in primes {
        let polys = eval_ruling_p04_mod_p(pairs, p_pts, q_pts, a0_v, a1_v, b0_v, b1_v, tl1, tl2, p);
        let Some((mut z_rem, mut h_rem)) = hom_gcd_mod_p(&polys, p) else {
            all_zero_primes += 1;
            continue;
        };
        for &(vs, vt) in &verified {
            divide_root(&mut z_rem, &mut h_rem, vs, vt, p);
        }
        let mut cand_roots: Vec<(Option<u64>, (i128, i128))> = Vec::new();
        if z_rem > 0 {
            cand_roots.push((None, (1, 0)));
        }
        for r in find_roots_mod_p(&h_rem, p) {
            if let Some((rs, rt)) = rat_reconstruct(r, p) {
                let g = gcd(rs, rt).max(1);
                let (ns, nt) = (rs / g, rt / g);
                let norm = if ns < 0 || (ns == 0 && nt < 0) { (-ns, -nt) } else { (ns, nt) };
                cand_roots.push((Some(r), norm));
            }
        }
        for (_, (rs, rt)) in cand_roots {
            if verified.contains(&(rs, rt)) {
                continue;
            }
            let Some((av, bv)) = build_pair(rs, rt) else {
                return RulingResult::Fallback;
            };
            match verify_root_exact_f4(pairs, p_pts, q_pts, &av, &bv) {
                None => return RulingResult::Fallback,
                Some(true) => {
                    verified.push((rs, rt));
                    verified_vecs.push((av, bv));
                    divide_root(&mut z_rem, &mut h_rem, rs, rt, p);
                }
                Some(false) => {}
            }
        }
        if z_rem == 0 && find_roots_mod_p(&h_rem, p).is_empty() {
            return RulingResult::Solved(verified_vecs);
        }
    }
    if all_zero_primes == primes.len() {
        RulingResult::AllZero
    } else {
        RulingResult::Fallback
    }
}

fn run_f2_rat_unit_tests() {
    assert_eq!(isqrt_u128(0), 0);
    assert_eq!(isqrt_u128(1), 1);
    assert_eq!(isqrt_u128(2), 1);
    assert_eq!(isqrt_u128(3), 1);
    assert_eq!(isqrt_u128(4), 2);
    assert_eq!(isqrt_u128(u128::MAX), (1u128 << 64) - 1);
    assert!(rat_prod_is_square(&mut [6, 10, 15]));
    assert!(!rat_prod_is_square(&mut [12, 12, 6]));
    assert!(rat_prod_is_square(&mut [1_000_000_007 * 3, 1_000_000_007 * 12]));
    assert_eq!(rat_sqrt_ratio((9, 4), (16, 25)), Some((15, 8)));
    assert_eq!(rat_sqrt_ratio((2, 1), (1, 1)), None);
    assert!(ternary_locally_isotropic((1, 1), (1, 1), (-2, 1)));
    assert!(ternary_locally_isotropic((1, 1), (1, 1), (-1, 1)));
    assert!(!ternary_locally_isotropic((1, 1), (1, 1), (-3, 1)));
    assert!(!ternary_locally_isotropic((1, 1), (1, 1), (-6, 1)));
    assert!(!ternary_locally_isotropic((1, 1), (-2, 1), (-3, 1)));
    assert!(ternary_locally_isotropic((2, 1), (3, 1), (-5, 1)));

    // v3 unit tests: ternary solver
    for (a, b, c) in [
        (1i128, 1, 2),
        (2, 3, 5),
        (1, 3, 7),
        (3, 5, 2),
        (5, 7, 12),
        (4, 9, 13),
        (18, 50, 8),
        (13, 17, 30),
        (101, 103, 204),
        (1009, 2003, 3012),
        (1009, 1013, 13153),
    ] {
        match solve_ternary_isotropic(a, b, c) {
            TernarySolve::Found(x, y, z) => {
                assert!(x != 0 || y != 0 || z != 0);
                assert_eq!(a * x * x + b * y * y, c * z * z, "bad sol for ({a},{b},{c})");
            }
            other => panic!("expected Found for ({a},{b},{c}), got {other:?}"),
        }
    }
    for (a, b, c) in [(1i128, 1, 3), (1, 1, 7), (3, 5, 11), (3, 5, 7), (3, 11, 2)] {
        assert_eq!(solve_ternary_isotropic(a, b, c), TernarySolve::Insoluble, "expected Insoluble for ({a},{b},{c})");
    }

    // v3 unit tests: hyperbolic_basis_4d on diagonal and unimodular-conjugated (2,2,0) square-det forms
    let g_diag = vec![
        vec![2, 0, 0, 0],
        vec![0, 3, 0, 0],
        vec![0, 0, -5, 0],
        vec![0, 0, 0, -30],
    ];
    let f_diag = F2Fact::new(&g_diag).unwrap();
    match hyperbolic_basis_4d(&g_diag, &f_diag) {
        Hyperbolic4Res::Ok(([u1, u2, u3, u4], tl1, tl2)) => {
            assert_eq!(quad_vec(&g_diag, &u1), Some(0));
            assert_eq!(quad_vec(&g_diag, &u2), Some(0));
            assert_eq!(quad_vec(&g_diag, &u3), Some(0));
            assert_eq!(quad_vec(&g_diag, &u4), Some(0));
            assert_ne!(bilin_vec(&g_diag, &u1, &u2), Some(0));
            assert_ne!(bilin_vec(&g_diag, &u3, &u4), Some(0));
            assert_eq!(bilin_vec(&g_diag, &u1, &u3), Some(0));
            assert_eq!(bilin_vec(&g_diag, &u1, &u4), Some(0));
            assert_eq!(bilin_vec(&g_diag, &u2, &u3), Some(0));
            assert_eq!(bilin_vec(&g_diag, &u2, &u4), Some(0));
            // Check ruling isotropy at (s, t) = (3, -5)
            let (s, t) = (3i128, -5i128);
            let mut ra = vec![0i128; 4];
            let mut rb = vec![0i128; 4];
            for r in 0..4 {
                ra[r] = s * u1[r] + t * u3[r];
                rb[r] = s * tl1 * u4[r] - t * tl2 * u2[r];
            }
            assert_eq!(quad_vec(&g_diag, &ra), Some(0));
            assert_eq!(quad_vec(&g_diag, &rb), Some(0));
            assert_eq!(bilin_vec(&g_diag, &ra, &rb), Some(0));
        }
        other => panic!("hyperbolic_basis_4d failed on g_diag: {other:?}"),
    }
    let u_mat: [[i128; 4]; 4] = [
        [1, 1, 0, 1],
        [0, 1, 1, 0],
        [1, 0, 1, 2],
        [0, 0, 1, 1],
    ];
    let mut g_conj = vec![vec![0i128; 4]; 4];
    for r in 0..4 {
        for c in 0..4 {
            let mut acc = 0i128;
            for a in 0..4 {
                for b in 0..4 {
                    acc += u_mat[a][r] * g_diag[a][b] * u_mat[b][c];
                }
            }
            g_conj[r][c] = acc;
        }
    }
    let f_conj = F2Fact::new(&g_conj).unwrap();
    match hyperbolic_basis_4d(&g_conj, &f_conj) {
        Hyperbolic4Res::Ok(_) => {}
        other => panic!("hyperbolic_basis_4d failed on g_conj: {other:?}"),
    }

    // v3 unit tests: hom_gcd_mod_p, find_roots_mod_p, rat_reconstruct
    let p0 = primes_61bit()[0];
    assert_eq!(rat_reconstruct(0, p0), Some((0, 1)));
    for (num, den) in [(3i128, 7i128), (-11, 5), (12345, 67891)] {
        let r = ((num.rem_euclid(p0 as i128) as u128 * mod_inv_u64(den as u64, p0).unwrap() as u128) % p0 as u128) as u64;
        assert_eq!(rat_reconstruct(r, p0), Some((num, den)));
    }
    // f(x) = (x - 5)(x - 17)(x - 99)(x - 1024) mod p0
    let mut f4 = vec![1u64];
    for root in [5u64, 17, 99, 1024] {
        f4 = poly_mul(&f4, &[p0 - root, 1], p0);
    }
    assert_eq!(find_roots_mod_p(&f4, p0), vec![5, 17, 99, 1024]);
    let f3 = poly_mul(&poly_mul(&[p0 - 3, 1], &[p0 - 8, 1], p0), &[p0 - 42, 1], p0);
    assert_eq!(find_roots_mod_p(&f3, p0), vec![3, 8, 42]);
    let f2 = poly_mul(&[p0 - 11, 1], &[p0 - 29, 1], p0);
    assert_eq!(find_roots_mod_p(&f2, p0), vec![11, 29]);
    assert_eq!(find_roots_mod_p(&[p0 - 13, 1], p0), vec![13]);

    // hom_gcd_mod_p with common factors t ([1:0]) and s ([0:1]): P(s,t) = s^2 t^2, s t^2 (s - 3t)
    let mut polys_hg = [[0u64; 5]; 5];
    polys_hg[0] = [0, 0, 1, 0, 0]; // s^2 t^2
    polys_hg[1] = [0, 1, p0 - 3, 0, 0]; // s^2 t - 3 s t^2 = s t (s t - 3 t^2) -> wait s t^2 (s-3t) = s^2 t^2 - 3 s t^3 => idx 2 and 3
    polys_hg[1] = [0, 0, 1, p0 - 3, 0]; // s^2 t^2 - 3 s t^3
    let hg = hom_gcd_mod_p(&polys_hg, p0).unwrap();
    assert_eq!(hg.0, 2); // t^2 at [1:0]
    assert_eq!(hg.1, vec![0, 1]); // s = 0 at [0:1]
}

fn h128<T: Hash + ?Sized>(x: &T) -> u128 {
    let mut a = DefaultHasher::new();
    0x5au8.hash(&mut a);
    x.hash(&mut a);
    let mut b = DefaultHasher::new();
    0xa5u8.hash(&mut b);
    x.hash(&mut b);
    ((a.finish() as u128) << 64) | b.finish() as u128
}

type Pt = Vec<i64>;

struct Analysis {
    p: Vec<Pt>,
    q: Vec<Pt>,
    adj: Vec<Vec<(usize, i8)>>,
}

struct Search {
    k: usize,
    n: usize,
    pairs: Vec<(usize, usize)>,
    np: usize,
    use_canon: bool,
    f2: bool,
    /// smallest dimension of a type flat to look for: flats below it are never entered (sound for types of at
    /// least this dimension: every flat on a descent to a type contains it, so has at least its dimension)
    min_dim: usize,
    /// --f4 M: apply the fourth-power test (f4_isotropic) to flats of dimension <= M (0 = off)
    f4_max_m: usize,
    /// --f2-rat: exact rational F2 isotropic reduction (semi-definite jump, (1,1,null) split/cut, (D,D,0) det, ternary Legendre)
    f2_rat: bool,
    /// --check-f2-rat: runtime orthogonality/isotropy assertions + startup self-tests
    check_f2_rat: bool,
    /// --inertia-stats: record and print visited flat counts by (dim, pos, neg, null) and R1-R4 counts
    inertia_stats: bool,
    /// --precut: decide BAD / F2 for each child from the parent before building it (same result, fewer nodes)
    precut: bool,
    /// --fast (with --precut): collisions by one lookup, F2 by the parent's factorization (F2Fact), repeated
    /// hyperplanes skipped; Q = +-P + t left to the child. --check-fast: also compute the slow answers and assert
    fast: bool,
    check_fast: bool,
    /// --canon2: the allocation-light canonical key (same classes, different key values)
    canon2: bool,
    /// --dedup-min-dim D: only flats of dimension >= D are deduplicated (canonical key + shared table); smaller ones
    /// are searched again when met twice (sound: dedup is only a speed-up; saves canon time and table memory)
    dedup_min_dim: usize,
    /// --sample-every N (with --sample-out FILE): write every N-th distinct good flat (P, Q forms) as a JSON line
    sample_every: u64,
}

static PRECUT_REPEAT: AtomicU64 = AtomicU64::new(0);
/// statistics (2026-11-26): distinct (past dedup) good flats by dimension, and a sample of them for offline tests
static DIM_GOOD: [AtomicU64; 20] = [const { AtomicU64::new(0) }; 20];
static SAMPLE: Mutex<Option<std::fs::File>> = Mutex::new(None);
static SAMPLE_CTR: AtomicU64 = AtomicU64::new(0);
static CHECKED: AtomicU64 = AtomicU64::new(0);

/// flats cut by the fourth-power test (all threads)
static F4CUT: AtomicU64 = AtomicU64::new(0);
/// children rejected at the parent (--precut): BAD, F2
static PRECUT_BAD: AtomicU64 = AtomicU64::new(0);
static PRECUT_F2: AtomicU64 = AtomicU64::new(0);

/// shared state of a parallel run
struct Shared {
    shards: Vec<Mutex<HashSet<u128>>>,
    nodes: AtomicU64,
    freeze: AtomicBool,
}

impl Shared {
    fn new() -> Self {
        Shared { shards: (0..256).map(|_| Mutex::new(HashSet::default())).collect(), nodes: AtomicU64::new(0), freeze: AtomicBool::new(false) }
    }
    /// true if this canonical class is new (claimed now); frozen: true unless already present
    fn claim(&self, key: u128) -> bool {
        let mut s = self.shards[(key as usize) & 255].lock().unwrap();
        if self.freeze.load(Ordering::Relaxed) {
            !s.contains(&key)
        } else {
            s.insert(key)
        }
    }
    fn len(&self) -> usize {
        self.shards.iter().map(|s| s.lock().unwrap().len()).sum()
    }
}

#[derive(Default)]
struct Stats {
    nodes: u64,
    bad: u64,
    f2cut: u64,
    dup: u64,
    r0_cuts: u64,
    r1_jumps: u64,
    r2_splits: u64,
    r2_cuts: u64,
    r2_null_jumps: u64,
    r3_cuts: u64,
    r3b_cuts: u64,
    r4_cuts: u64,
    r5_solved: u64,
    r5_roots: u64,
    r5_allzero: u64,
    r5_fallback: u64,
    dim3_leaf_pass: u64,
    dim3_leaf_reject: u64,
    leaf2_pass: u64,
    leaf2_reject: u64,
    f2rat_ovf: u64,
    inertia_counts: std::collections::HashMap<(usize, usize, usize, usize), u64>,
}

impl Stats {
    fn merge(&mut self, o: &Stats) {
        self.nodes += o.nodes;
        self.bad += o.bad;
        self.f2cut += o.f2cut;
        self.dup += o.dup;
        self.r0_cuts += o.r0_cuts;
        self.r1_jumps += o.r1_jumps;
        self.r2_splits += o.r2_splits;
        self.r2_cuts += o.r2_cuts;
        self.r2_null_jumps += o.r2_null_jumps;
        self.r3_cuts += o.r3_cuts;
        self.r3b_cuts += o.r3b_cuts;
        self.r4_cuts += o.r4_cuts;
        self.r5_solved += o.r5_solved;
        self.r5_roots += o.r5_roots;
        self.r5_allzero += o.r5_allzero;
        self.r5_fallback += o.r5_fallback;
        self.dim3_leaf_pass += o.dim3_leaf_pass;
        self.dim3_leaf_reject += o.dim3_leaf_reject;
        self.leaf2_pass += o.leaf2_pass;
        self.leaf2_reject += o.leaf2_reject;
        self.f2rat_ovf += o.f2rat_ovf;
        for (&k, &v) in &o.inertia_counts {
            *self.inertia_counts.entry(k).or_insert(0) += v;
        }
    }
}

impl Search {
    fn new(k: usize, use_canon: bool, f2: bool, min_dim: usize) -> Self {
        let mut pairs = vec![];
        for i in 0..k {
            for j in i + 1..k {
                pairs.push((i, j));
            }
        }
        let np = pairs.len();
        Search {
            k,
            n: 2 * (k - 1),
            pairs,
            np,
            use_canon,
            f2,
            min_dim: min_dim.max(1),
            f4_max_m: 0,
            f2_rat: false,
            check_f2_rat: false,
            inertia_stats: false,
            precut: false,
            fast: false,
            check_fast: false,
            canon2: false,
            dedup_min_dim: 0,
            sample_every: 0,
        }
    }

    fn point(&self, b: &Basis, side: usize, i: usize) -> Pt {
        if i == 0 {
            return vec![0; b.len()];
        }
        let x = side * (self.k - 1) + i - 1;
        b.iter().map(|r| r[x]).collect()
    }

    /// BAD: two notes of P (or of Q) coincide, or Q = +-P + t as sets (points = the notes' linear forms)
    fn points_bad(&self, p: &[Pt], q: &[Pt]) -> bool {
        let k = self.k;
        let ps: HashSet<&Pt> = p.iter().collect();
        let qs: HashSet<&Pt> = q.iter().collect();
        if ps.len() < k || qs.len() < k {
            return true;
        }
        for s in [1i64, -1] {
            for t in q {
                let img: HashSet<Pt> = p.iter().map(|x| x.iter().zip(t).map(|(a, b)| s * a + b).collect()).collect();
                if img.len() == k && img.iter().all(|x| qs.contains(x)) {
                    return true;
                }
            }
        }
        false
    }

    /// the notes of the child flat {l . x = 0} as linear forms in its own coordinates (scaled by l_c, c = first
    /// nonzero of l): a -> l_c a - a_c l with coordinate c dropped. Two forms agree on the child exactly when
    /// their images are equal, and the images are the child's coordinates up to a change of basis and the factor
    /// l_c, so equalities, the BAD tests and the F2 inertia read the same as on the child's own basis.
    /// None on overflow (then the caller takes the ordinary path).
    fn child_points(p: &[Pt], l: &[i128]) -> Option<Vec<Pt>> {
        let c = l.iter().position(|&x| x != 0)?;
        let lc = l[c];
        p.iter()
            .map(|a| {
                (0..a.len())
                    .filter(|&r| r != c)
                    .map(|r| {
                        let v = lc.checked_mul(a[r] as i128)?.checked_sub((a[c] as i128).checked_mul(l[r])?)?;
                        i64::try_from(v).ok()
                    })
                    .collect()
            })
            .collect()
    }

    fn analyse(&self, b: &Basis) -> Option<Analysis> {
        let k = self.k;
        let p: Vec<Pt> = (0..k).map(|i| self.point(b, 0, i)).collect();
        let q: Vec<Pt> = (0..k).map(|i| self.point(b, 1, i)).collect();
        if self.points_bad(&p, &q) {
            return None;
        }
        let diff = |pts: &Vec<Pt>, (i, j): (usize, usize)| -> Pt { pts[j].iter().zip(&pts[i]).map(|(b, a)| b - a).collect() };
        let mut idx: HashMap<Pt, Vec<(usize, i8)>> = HashMap::default();
        for (v, &pr) in self.pairs.iter().enumerate() {
            let d = diff(&q, pr);
            let nd: Pt = d.iter().map(|x| -x).collect();
            idx.entry(d).or_default().push((v, 1));
            idx.entry(nd).or_default().push((v, -1));
        }
        let adj = self.pairs.iter().map(|&pr| idx.get(&diff(&p, pr)).cloned().unwrap_or_default()).collect();
        Some(Analysis { p, q, adj })
    }

    /// largest dimension of a subspace of the flat on which F2 = sum P-int^2 - sum Q-int^2 vanishes identically:
    /// nullity + min(positive, negative) of its inertia (exact rationals in i128; None on overflow). A type flat
    /// lies in such a subspace (on it the interval multisets agree, so F2 = 0 there), so a flat whose value is
    /// below min_dim holds no type of dimension >= min_dim. With min_dim 1 this is exactly "F2 definite".
    /// the F2 matrix on the flat's parameters (checked; None on overflow)
    fn f2_gram(&self, p: &[Pt], q: &[Pt]) -> Option<Vec<Vec<i128>>> {
        let m = p[0].len();
        let mut g = vec![vec![0i128; m]; m];
        for (pts, sg) in [(p, 1i128), (q, -1i128)] {
            for &(i, j) in &self.pairs {
                let d: Vec<i128> = (0..m).map(|r| pts[j][r] as i128 - pts[i][r] as i128).collect();
                for r in 0..m {
                    if d[r] != 0 {
                        for c in 0..m {
                            if d[c] != 0 {
                                g[r][c] = g[r][c].checked_add(sg * d[r].checked_mul(d[c])?)?;
                            }
                        }
                    }
                }
            }
        }
        Some(g)
    }

    fn isotropic_dim(&self, p: &[Pt], q: &[Pt]) -> Option<usize> {
        let m = p[0].len();
        if m == 0 {
            return Some(0);
        }
        let mut g = vec![vec![0i128; m]; m];
        for (pts, sg) in [(p, 1i128), (q, -1i128)] {
            for &(i, j) in &self.pairs {
                let d: Vec<i128> = (0..m).map(|r| (pts[j][r] - pts[i][r]) as i128).collect();
                for r in 0..m {
                    if d[r] != 0 {
                        for c in 0..m {
                            if d[c] != 0 {
                                g[r][c] += sg * d[r] * d[c];
                            }
                        }
                    }
                }
            }
        }
        Self::max_isotropic(g)
    }

    /// largest dimension of a subspace of Sym^2(flat) on which Q4 vanishes identically, Q4(S) = sum over P-intervals
    /// d of <d d^T, S>^2 minus the same over Q-intervals (coordinates s(d) = (d_r d_c, r <= c)). On a type flat T
    /// the interval multisets agree, so F4(x) = sum P-int^4 - sum Q-int^4 vanishes on T; the t^2 coefficient of
    /// F4(x + t y) then gives Q4-polarization(x x^T, y y^T) = 0 for x, y in T, so Q4 vanishes on Sym^2(T), of
    /// dimension D(D+1)/2. A flat whose value is below min_dim(min_dim+1)/2 holds no type of dimension >= min_dim.
    /// None on overflow (then: do not prune).
    fn f4_isotropic(&self, p: &[Pt], q: &[Pt]) -> Option<usize> {
        let m = p[0].len();
        let rc: Vec<(usize, usize)> = (0..m).flat_map(|r| (r..m).map(move |c| (r, c))).collect();
        let nn = rc.len();
        let mut g = vec![vec![0i128; nn]; nn];
        for (pts, sg) in [(p, 1i128), (q, -1i128)] {
            for &(i, j) in &self.pairs {
                let d: Vec<i128> = (0..m).map(|r| (pts[j][r] - pts[i][r]) as i128).collect();
                let mut s = Vec::with_capacity(nn);
                for &(r, c) in &rc {
                    s.push(d[r].checked_mul(d[c])?);
                }
                for a in 0..nn {
                    if s[a] == 0 {
                        continue;
                    }
                    let sa = sg * s[a];
                    for b in 0..nn {
                        if s[b] != 0 {
                            g[a][b] = g[a][b].checked_add(sa.checked_mul(s[b])?)?;
                        }
                    }
                }
            }
        }
        Self::max_isotropic(g)
    }

    /// nullity + min(positive, negative) of the inertia of a symmetric integer matrix (exact rationals in i128;
    /// None on overflow): the largest dimension of a totally isotropic subspace of its quadratic form
    fn max_isotropic(g: Vec<Vec<i128>>) -> Option<usize> {
        let m = g.len();
        if m == 0 {
            return Some(0);
        }
        type R = (i128, i128); // num / den, den > 0, reduced
        fn norm(n: i128, d: i128) -> R {
            let g = gcd(n, d).max(1);
            let (n, d) = (n / g, d / g);
            if d < 0 { (-n, -d) } else { (n, d) }
        }
        fn add(x: R, y: R) -> Option<R> {
            Some(norm(x.0.checked_mul(y.1)?.checked_add(y.0.checked_mul(x.1)?)?, x.1.checked_mul(y.1)?))
        }
        fn sub(x: R, y: R) -> Option<R> {
            add(x, (y.0.checked_neg()?, y.1))
        }
        fn mul(x: R, y: R) -> Option<R> {
            Some(norm(x.0.checked_mul(y.0)?, x.1.checked_mul(y.1)?))
        }
        fn div(x: R, y: R) -> Option<R> {
            Some(norm(x.0.checked_mul(y.1)?, x.1.checked_mul(y.0)?))
        }
        let mut a: Vec<Vec<R>> = g.into_iter().map(|r| r.into_iter().map(|x| (x, 1)).collect()).collect();
        let mut act: Vec<usize> = (0..m).collect();
        let (mut pos, mut neg, mut null) = (0usize, 0usize, 0usize);
        while !act.is_empty() {
            let c = match act.iter().copied().find(|&c| a[c][c].0 != 0) {
                Some(c) => c,
                None => {
                    // every remaining diagonal is 0: use an off-diagonal entry (congruence row/col i += row/col j)
                    let Some((i, j)) = act.iter().flat_map(|&i| act.iter().map(move |&j| (i, j))).find(|&(i, j)| i != j && a[i][j].0 != 0) else {
                        null += act.len();
                        break;
                    };
                    for &t in &act {
                        a[i][t] = add(a[i][t], a[j][t])?;
                    }
                    for &t in &act {
                        a[t][i] = if t == i { a[i][i] } else { a[i][t] };
                    }
                    a[i][i] = add(a[i][i], a[j][i])?;
                    i
                }
            };
            if a[c][c].0 > 0 { pos += 1 } else { neg += 1 }
            act.retain(|&t| t != c);
            for &r in &act {
                if a[r][c].0 == 0 {
                    continue;
                }
                let f = div(a[r][c], a[c][c])?;
                for &s in &act {
                    a[r][s] = sub(a[r][s], mul(f, a[c][s])?)?;
                }
            }
        }
        Some(null + pos.min(neg))
    }

    /// F2 = sum P-int^2 - sum Q-int^2 definite on the flat? (exact rationals in i128; overflow -> false)
    #[allow(dead_code)]
    fn square_sum_definite(&self, p: &[Pt], q: &[Pt]) -> bool {
        let m = p[0].len();
        if m == 0 {
            return false;
        }
        let mut g = vec![vec![0i128; m]; m];
        for (pts, sg) in [(p, 1i128), (q, -1i128)] {
            for &(i, j) in &self.pairs {
                let d: Vec<i128> = (0..m).map(|r| (pts[j][r] - pts[i][r]) as i128).collect();
                for r in 0..m {
                    if d[r] != 0 {
                        for c in 0..m {
                            if d[c] != 0 {
                                g[r][c] += sg * d[r] * d[c];
                            }
                        }
                    }
                }
            }
        }
        // rational elimination: entries as (num, den) with den > 0
        let mut a: Vec<Vec<(i128, i128)>> = g.into_iter().map(|r| r.into_iter().map(|x| (x, 1)).collect()).collect();
        let mut sign = 0;
        for c in 0..m {
            let (pn, pd) = a[c][c];
            if pn == 0 {
                return false;
            }
            let s = if pn > 0 { 1 } else { -1 };
            if sign != 0 && s != sign {
                return false;
            }
            sign = s;
            for r in c + 1..m {
                let (rn, rd) = a[r][c];
                if rn == 0 {
                    continue;
                }
                // f = a[r][c] / a[c][c] = (rn/rd) / (pn/pd) = rn*pd / (rd*pn)
                let (Some(fn_), Some(fd)) = (rn.checked_mul(pd), rd.checked_mul(pn)) else { return false };
                for j in c..m {
                    let (xn, xd) = a[r][j];
                    let (yn, yd) = a[c][j];
                    // x - f*y = xn/xd - fn*yn/(fd*yd)
                    let Some(tn) = fn_.checked_mul(yn) else { return false };
                    let Some(td) = fd.checked_mul(yd) else { return false };
                    let (Some(u1), Some(u2), Some(den)) = (xn.checked_mul(td), tn.checked_mul(xd), xd.checked_mul(td)) else { return false };
                    let Some(num) = u1.checked_sub(u2) else { return false };
                    let gg = gcd(num, den).max(1);
                    let (mut nn, mut dd) = (num / gg, den / gg);
                    if dd < 0 {
                        nn = -nn;
                        dd = -dd;
                    }
                    a[r][j] = (nn, dd);
                }
            }
        }
        true
    }

    fn matching(&self, adj: &[Vec<(usize, i8)>]) -> (Vec<i64>, Vec<i64>) {
        let np = self.np;
        let mut mp = vec![-1i64; np];
        let mut mq = vec![-1i64; np];
        fn aug(u: usize, adj: &[Vec<(usize, i8)>], seen: &mut Vec<bool>, mp: &mut Vec<i64>, mq: &mut Vec<i64>) -> bool {
            for &(v, _) in &adj[u] {
                if seen[v] {
                    continue;
                }
                seen[v] = true;
                if mq[v] == -1 || aug(mq[v] as usize, adj, seen, mp, mq) {
                    mp[u] = v as i64;
                    mq[v] = u as i64;
                    return true;
                }
            }
            false
        }
        for u in 0..np {
            let mut seen = vec![false; np];
            aug(u, adj, &mut seen, &mut mp, &mut mq);
        }
        (mp, mq)
    }

    /// (X sorted, N as flags) from unmatched u0
    fn violator(&self, adj: &[Vec<(usize, i8)>], mb: &[i64], u0: usize) -> (Vec<usize>, Vec<bool>) {
        let mut inx = vec![false; self.np];
        let mut inn = vec![false; self.np];
        inx[u0] = true;
        let mut stack = vec![u0];
        while let Some(u) = stack.pop() {
            for &(v, _) in &adj[u] {
                if !inn[v] {
                    inn[v] = true;
                    let w = mb[v];
                    if w != -1 && !inx[w as usize] {
                        inx[w as usize] = true;
                        stack.push(w as usize);
                    }
                }
            }
        }
        ((0..self.np).filter(|&u| inx[u]).collect(), inn)
    }

    fn edge_form(&self, u: usize, v: usize, s: i64) -> Vec<i64> {
        let mut f = vec![0i64; self.n];
        let (i, j) = self.pairs[u];
        let (a, b) = self.pairs[v];
        for (side, idx, c) in [(0, j, 1), (0, i, -1), (1, b, -s), (1, a, s)] {
            if idx > 0 {
                f[side * (self.k - 1) + idx - 1] += c;
            }
        }
        f
    }

    fn cut(&self, b: &Basis, f: &[i64]) -> Basis {
        let vals: Vec<i128> = b.iter().map(|r| r.iter().zip(f).map(|(&x, &y)| x as i128 * y as i128).sum()).collect();
        let piv = vals.iter().position(|&x| x != 0).expect("form vanishes on the flat");
        let vp = vals[piv];
        let mut rows = vec![];
        for (t, r) in b.iter().enumerate() {
            if t == piv {
                continue;
            }
            rows.push((0..self.n).map(|x| sub(mul(r[x] as i128, vp), mul(b[piv][x] as i128, vals[t]))).collect());
        }
        if rows.is_empty() {
            return vec![];
        }
        rref(rows, self.n)
    }

    fn root(&self) -> Basis {
        let full: Vec<Vec<i128>> = (0..self.n).map(|r| (0..self.n).map(|c| (r == c) as i128).collect()).collect();
        let full = rref(full, self.n);
        self.cut(&full, &self.edge_form(0, 0, 1))
    }

    /// canonical certificate of the flat up to relabeling notes of each set, mirroring either set, swapping
    fn canon(&self, p: &[Pt], q: &[Pt]) -> u128 {
        if self.canon2 {
            return canon2(self.k, p, q);
        }
        let mut best: Option<Vec<u8>> = None;
        for sp in [1i64, -1] {
            for sq in [1i64, -1] {
                let a: Vec<Pt> = p.iter().map(|x| x.iter().map(|v| sp * v).collect()).collect();
                let b: Vec<Pt> = q.iter().map(|x| x.iter().map(|v| sq * v).collect()).collect();
                for (x, y) in [(&a, &b), (&b, &a)] {
                    let c = canon_struct(self.k, x, y);
                    if best.as_ref().map_or(true, |bb| c < *bb) {
                        best = Some(c);
                    }
                }
            }
        }
        h128(&best.unwrap())
    }

    /// depth-first (or breadth-first up to `frontier` waiting flats) search; returns type flats found and, for
    /// a frontier run, the waiting flats
    fn run(&self, starts: Vec<Basis>, frontier: usize, max_nodes: u64, shared: &Shared, seen: &mut HashSet<u128>,
           st: &mut Stats, log_types: bool) -> (Vec<Basis>, Vec<Basis>, bool) {
        let mut stack: VecDeque<Basis> = starts.into();
        let mut types = vec![];
        let seen_cap = 4_000_000;
        while !stack.is_empty() {
            if frontier > 0 && stack.len() >= frontier {
                return (types, stack.into(), false);
            }
            let basis = if frontier > 0 { stack.pop_front().unwrap() } else { stack.pop_back().unwrap() };
            st.nodes += 1;
            if st.nodes % 1000 == 0 {
                shared.nodes.fetch_add(1000, Ordering::Relaxed);
            }
            if st.nodes > max_nodes {
                return (types, vec![], false);
            }
            let Some(an) = self.analyse(&basis) else {
                st.bad += 1;
                continue;
            };
            let m = basis.len();
            let need_fact = self.f2 && ((self.f2_rat && m > self.min_dim) || self.inertia_stats);
            let mut gram_cache: Option<Vec<Vec<i128>>> = None;
            let mut fact_cache: Option<F2Fact> = None;
            let piso = if self.f2 {
                if need_fact {
                    gram_cache = self.f2_gram(&an.p, &an.q);
                    fact_cache = gram_cache.as_ref().and_then(|g| F2Fact::new(g));
                    if self.f2_rat && fact_cache.is_none() {
                        st.f2rat_ovf += 1;
                    }
                    fact_cache.as_ref().map(|f| f.iso()).or_else(|| self.isotropic_dim(&an.p, &an.q))
                } else {
                    self.isotropic_dim(&an.p, &an.q)
                }
            } else {
                None
            };
            if piso.map_or(false, |d| d < self.min_dim) {
                st.bad += 1;
                st.f2cut += 1;
                continue;
            }
            if self.use_canon && m >= self.dedup_min_dim {
                let key = self.canon(&an.p, &an.q);
                if !shared.claim(key) {
                    st.dup += 1;
                    continue;
                }
            }
            if self.inertia_stats {
                if let Some(fact) = &fact_cache {
                    *st.inertia_counts.entry((m, fact.pos, fact.neg, fact.null)).or_insert(0) += 1;
                } else {
                    *st.inertia_counts.entry((m, usize::MAX, 0, 0)).or_insert(0) += 1;
                }
            }
            if self.f2_rat && m > self.min_dim {
                if let Some(fact) = &fact_cache {
                    if self.check_f2_rat {
                        if let Some(g) = &gram_cache {
                            for nr in &fact.null_rows {
                                for row in g {
                                    let dot: i128 = row.iter().zip(nr.iter()).map(|(a, b)| a * b).sum();
                                    assert_eq!(dot, 0, "null_row not in ker(G)");
                                }
                            }
                        }
                    }
                    if fact.iso() == self.min_dim && fact.null >= 1 {
                        if check_radical_multiset(self.k, &an.p, &an.q, &fact.null_rows) == Some(false) {
                            st.r0_cuts += 1;
                            st.bad += 1;
                            st.f2cut += 1;
                            continue;
                        }
                    }
                    if fact.pos > 0 || fact.neg > 0 {
                        // Rule R1: Semi-definite jump -> ker(G)
                        if fact.pos == 0 || fact.neg == 0 {
                            if fact.null >= self.min_dim {
                                if self.min_dim == 2 && fact.null == 2 {
                                    match check_dim2_leaf(self.k, &an.p, &an.q, &fact.null_rows[0], &fact.null_rows[1]) {
                                        Some(false) => {
                                            st.r1_jumps += 1;
                                            st.leaf2_reject += 1;
                                            st.bad += 1;
                                            continue;
                                        }
                                        Some(true) => {
                                            if let Some(child) = subspace_basis(&basis, &fact.null_rows, self.n) {
                                                if child.len() == 2 {
                                                    st.r1_jumps += 1;
                                                    st.leaf2_pass += 1;
                                                    if log_types {
                                                        eprintln!("  TYPE FLAT (R1 leaf): dim 2");
                                                    }
                                                    types.push(child);
                                                    continue;
                                                }
                                            }
                                            st.f2rat_ovf += 1;
                                        }
                                        None => {
                                            st.f2rat_ovf += 1;
                                        }
                                    }
                                }
                                if let Some(child) = subspace_basis(&basis, &fact.null_rows, self.n) {
                                    if child.len() >= self.min_dim {
                                        st.r1_jumps += 1;
                                        if seen.insert(h128(&child)) {
                                            stack.push_back(child);
                                        }
                                        continue;
                                    }
                                } else {
                                    st.f2rat_ovf += 1;
                                }
                            }
                        }
                        // Rule R2: Indefinite rank-2 (1, 1, null) split or cut/jump
                        if fact.pos == 1 && fact.neg == 1 {
                            let p_idx = fact.piv_q.iter().position(|q| q.0 > 0).unwrap();
                            let n_idx = fact.piv_q.iter().position(|q| q.0 < 0).unwrap();
                            let q_pos = fact.piv_q[p_idx];
                            let q_neg_abs = (fact.piv_q[n_idx].0.abs(), fact.piv_q[n_idx].1);
                            match rat_sqrt_ratio(q_neg_abs, q_pos) {
                                None => {
                                    if fact.null < self.min_dim {
                                        st.r2_cuts += 1;
                                        st.bad += 1;
                                        st.f2cut += 1;
                                        continue;
                                    }
                                    if self.min_dim == 2 && fact.null == 2 {
                                        match check_dim2_leaf(self.k, &an.p, &an.q, &fact.null_rows[0], &fact.null_rows[1]) {
                                            Some(false) => {
                                                st.r2_null_jumps += 1;
                                                st.leaf2_reject += 1;
                                                st.bad += 1;
                                                continue;
                                            }
                                            Some(true) => {
                                                if let Some(child) = subspace_basis(&basis, &fact.null_rows, self.n) {
                                                    if child.len() == 2 {
                                                        st.r2_null_jumps += 1;
                                                        st.leaf2_pass += 1;
                                                        if log_types {
                                                            eprintln!("  TYPE FLAT (R2-null leaf): dim 2");
                                                        }
                                                        types.push(child);
                                                        continue;
                                                    }
                                                }
                                                st.f2rat_ovf += 1;
                                            }
                                            None => {
                                                st.f2rat_ovf += 1;
                                            }
                                        }
                                    }
                                    if let Some(child) = subspace_basis(&basis, &fact.null_rows, self.n) {
                                        if child.len() >= self.min_dim {
                                            st.r2_null_jumps += 1;
                                            if seen.insert(h128(&child)) {
                                                stack.push_back(child);
                                            }
                                            continue;
                                        }
                                    } else {
                                        st.f2rat_ovf += 1;
                                    }
                                }
                                Some((a, b)) => {
                                    let vp = &fact.piv_rows[p_idx];
                                    let vn = &fact.piv_rows[n_idx];
                                    let build_w = |sgn: i128| -> Option<Vec<i128>> {
                                        let mut w: Vec<i128> = vp
                                            .iter()
                                            .zip(vn.iter())
                                            .map(|(&xp, &xn)| a.checked_mul(xp)?.checked_add(sgn.checked_mul(b)?.checked_mul(xn)?))
                                            .collect::<Option<Vec<_>>>()?;
                                        primitive(&mut w);
                                        Some(w)
                                    };
                                    if let (Some(wp), Some(wm)) = (build_w(1), build_w(-1)) {
                                        if self.check_f2_rat {
                                            if let Some(g) = &gram_cache {
                                                for wv in [&wp, &wm] {
                                                    let mut qval = 0i128;
                                                    for r in 0..m {
                                                        for c in 0..m {
                                                            qval += wv[r] * g[r][c] * wv[c];
                                                        }
                                                    }
                                                    assert_eq!(qval, 0, "R2 vector not isotropic");
                                                }
                                            }
                                        }
                                        if self.min_dim == 2 && fact.null == 1 {
                                            let nr0 = &fact.null_rows[0];
                                            let mut fallback = false;
                                            for wvec in [wp, wm] {
                                                match check_dim2_leaf(self.k, &an.p, &an.q, nr0, &wvec) {
                                                    Some(false) => {
                                                        st.leaf2_reject += 1;
                                                    }
                                                    Some(true) => {
                                                        let vecs = [nr0.clone(), wvec];
                                                        if let Some(ch) = subspace_basis(&basis, &vecs, self.n) {
                                                            if ch.len() == 2 {
                                                                st.leaf2_pass += 1;
                                                                if log_types {
                                                                    eprintln!("  TYPE FLAT (R2 leaf): dim 2");
                                                                }
                                                                types.push(ch);
                                                                continue;
                                                            }
                                                        }
                                                        fallback = true;
                                                        st.f2rat_ovf += 1;
                                                    }
                                                    None => {
                                                        fallback = true;
                                                        st.f2rat_ovf += 1;
                                                    }
                                                }
                                            }
                                            if !fallback {
                                                st.r2_splits += 1;
                                                continue;
                                            }
                                        } else {
                                            let mut vp_list = fact.null_rows.clone();
                                            vp_list.push(wp);
                                            let mut vm_list = fact.null_rows.clone();
                                            vm_list.push(wm);
                                            if let (Some(c1), Some(c2)) = (
                                                subspace_basis(&basis, &vp_list, self.n),
                                                subspace_basis(&basis, &vm_list, self.n),
                                            ) {
                                                st.r2_splits += 1;
                                                for ch in [c1, c2] {
                                                    if ch.len() >= self.min_dim && seen.insert(h128(&ch)) {
                                                        stack.push_back(ch);
                                                    }
                                                }
                                                continue;
                                            } else {
                                                st.f2rat_ovf += 1;
                                            }
                                        }
                                    } else {
                                        st.f2rat_ovf += 1;
                                    }
                                }
                            }
                        }
                        // Rule R3: (D, D, 0) rational square-determinant test + R3b ternary Pfister cut for D=2
                        if fact.pos == self.min_dim && fact.neg == self.min_dim && fact.null == 0 {
                            let mut facs_opt: Option<Vec<u128>> = Some(Vec::with_capacity(2 * fact.piv_d.len()));
                            for &(num, den) in &fact.piv_d {
                                if let (Ok(an_u), Ok(dn_u)) = (u128::try_from(num.abs()), u128::try_from(den)) {
                                    facs_opt.as_mut().unwrap().push(an_u);
                                    facs_opt.as_mut().unwrap().push(dn_u);
                                } else {
                                    facs_opt = None;
                                    break;
                                }
                            }
                            if let Some(mut facs) = facs_opt {
                                if !rat_prod_is_square(&mut facs) {
                                    st.r3_cuts += 1;
                                    st.bad += 1;
                                    st.f2cut += 1;
                                    continue;
                                }
                            }
                            if self.min_dim == 2 && fact.piv_d.len() == 4 {
                                let pd = &fact.piv_d;
                                let local_ok = ternary_locally_isotropic(pd[0], pd[1], pd[2])
                                    && ternary_locally_isotropic(pd[0], pd[1], pd[3])
                                    && ternary_locally_isotropic(pd[0], pd[2], pd[3])
                                    && ternary_locally_isotropic(pd[1], pd[2], pd[3]);
                                if !local_ok {
                                    st.r3b_cuts += 1;
                                    st.bad += 1;
                                    st.f2cut += 1;
                                    continue;
                                }
                            }
                            // Rule R5: Klein-quadric ruling intersection with {F4 = 0} on (4, 2, 2, 0)
                            if frontier == 0 && self.min_dim == 2 && m == 4 {
                                if let Some(g) = &gram_cache {
                                    match hyperbolic_basis_4d(g, fact) {
                                        Hyperbolic4Res::Insoluble => {
                                            st.r3b_cuts += 1;
                                            st.bad += 1;
                                            st.f2cut += 1;
                                            continue;
                                        }
                                        Hyperbolic4Res::Overflow => {
                                            st.r5_fallback += 1;
                                        }
                                        Hyperbolic4Res::Ok(([u1, u2, u3, u4], tl1, tl2)) => {
                                            if self.check_f2_rat {
                                                for ui in [&u1, &u2, &u3, &u4] {
                                                    assert_eq!(quad_vec(g, ui), Some(0), "R5 basis vector not isotropic");
                                                }
                                                assert_eq!(bilin_vec(g, &u1, &u3), Some(0));
                                                assert_eq!(bilin_vec(g, &u1, &u4), Some(0));
                                                assert_eq!(bilin_vec(g, &u2, &u3), Some(0));
                                                assert_eq!(bilin_vec(g, &u2, &u4), Some(0));
                                            }
                                            let res_l = solve_ruling_f4(&self.pairs, &an.p, &an.q, &u1, &u3, &u4, &u2, tl1, tl2);
                                            let res_r = solve_ruling_f4(&self.pairs, &an.p, &an.q, &u1, &u4, &u3, &u2, tl1, tl2);
                                            match (res_l, res_r) {
                                                (RulingResult::Solved(vecs_l), RulingResult::Solved(vecs_r)) => {
                                                    let mut local_types: Vec<Basis> = Vec::new();
                                                    let mut fallback = false;
                                                    for (av, bv) in vecs_l.into_iter().chain(vecs_r.into_iter()) {
                                                        st.r5_roots += 1;
                                                        if self.check_f2_rat {
                                                            assert_eq!(quad_vec(g, &av), Some(0), "R5 root av not isotropic");
                                                            assert_eq!(quad_vec(g, &bv), Some(0), "R5 root bv not isotropic");
                                                            assert_eq!(bilin_vec(g, &av, &bv), Some(0), "R5 root (av,bv) not orthogonal");
                                                        }
                                                        match check_dim2_leaf(self.k, &an.p, &an.q, &av, &bv) {
                                                            Some(false) => {
                                                                st.leaf2_reject += 1;
                                                            }
                                                            Some(true) => {
                                                                if let Some(ch) = subspace_basis(&basis, &[av, bv], self.n) {
                                                                    if ch.len() == 2 {
                                                                        st.leaf2_pass += 1;
                                                                        local_types.push(ch);
                                                                        continue;
                                                                    }
                                                                }
                                                                fallback = true;
                                                                st.r5_fallback += 1;
                                                                break;
                                                            }
                                                            None => {
                                                                fallback = true;
                                                                st.r5_fallback += 1;
                                                                break;
                                                            }
                                                        }
                                                    }
                                                    if !fallback {
                                                        st.r5_solved += 1;
                                                        for ch in local_types {
                                                            if log_types {
                                                                eprintln!("  TYPE FLAT (R5 leaf): dim 2");
                                                            }
                                                            types.push(ch);
                                                        }
                                                        continue;
                                                    }
                                                }
                                                (RulingResult::AllZero, _) | (_, RulingResult::AllZero) => {
                                                    st.r5_allzero += 1;
                                                }
                                                _ => {
                                                    st.r5_fallback += 1;
                                                }
                                            }
                                        }
                                    }
                                }
                            }
                        }
                        // Rule R4: (2, 1, D-1) / (1, 2, D-1) ternary Legendre local-solubility cut
                        if ((fact.pos == 2 && fact.neg == 1) || (fact.pos == 1 && fact.neg == 2))
                            && fact.null + 1 == self.min_dim
                            && fact.piv_d.len() == 3
                        {
                            if !ternary_locally_isotropic(fact.piv_d[0], fact.piv_d[1], fact.piv_d[2]) {
                                st.r4_cuts += 1;
                                st.bad += 1;
                                st.f2cut += 1;
                                continue;
                            }
                        }
                    }
                }
            }
            if m <= self.f4_max_m
                && self.f4_isotropic(&an.p, &an.q).map_or(false, |d| d < self.min_dim * (self.min_dim + 1) / 2)
            {
                st.bad += 1;
                F4CUT.fetch_add(1, Ordering::Relaxed);
                continue;
            }
            DIM_GOOD[m.min(19)].fetch_add(1, Ordering::Relaxed);
            if self.sample_every > 0 && SAMPLE_CTR.fetch_add(1, Ordering::Relaxed) % self.sample_every == 0 {
                if let Some(f) = SAMPLE.lock().unwrap().as_mut() {
                    let _ = writeln!(f, "{{\"dim\": {}, \"P\": {:?}, \"Q\": {:?}}}", basis.len(), an.p, an.q);
                }
            }
            let (mp, mq) = self.matching(&an.adj);
            if !mp.contains(&-1) {
                if log_types {
                    eprintln!("  TYPE FLAT at node {}: dim {}, P {:?}, Q {:?}", st.nodes, basis.len(), an.p, an.q);
                }
                types.push(basis);
                continue;
            }
            let mut adjq: Vec<Vec<(usize, i8)>> = vec![vec![]; self.np];
            for u in 0..self.np {
                for &(v, s) in &an.adj[u] {
                    adjq[v].push((u, s));
                }
            }
            let mut best: Option<(usize, Vec<usize>, Vec<bool>, usize)> = None;
            for (side, (ad, ma, mb)) in [(&an.adj, &mp, &mq), (&adjq, &mq, &mp)].into_iter().enumerate() {
                for u0 in 0..self.np {
                    if ma[u0] != -1 {
                        continue;
                    }
                    let (x, nn) = self.violator(ad, mb, u0);
                    let cost = x.len() * (self.np - nn.iter().filter(|&&f| f).count());
                    if best.as_ref().map_or(true, |b| cost < b.0) {
                        best = Some((cost, x, nn, side));
                    }
                }
            }
            let (_, x, nn, side) = best.unwrap();
            let mut opts = vec![];
            for &a in &x {
                for o in 0..self.np {
                    if nn[o] {
                        continue;
                    }
                    for s in [1i64, -1] {
                        opts.push(if side == 0 { (a, o, s) } else { (o, a, s) });
                    }
                }
            }
            if basis.len() <= self.min_dim {
                continue; // its children have dimension below min_dim (default 1: a 1-dim flat cut again is 0-dim)
            }
            if seen.len() > seen_cap {
                seen.clear(); // dedup is only a speed-up
            }
            // --fast: the parent's note-difference directions (a child with l parallel to one forces two notes
            // equal) and, when the parent is tight for F2, its factorization (child_iso in O(m^2))
            let fast = if self.precut && self.fast {
                let mut dirs: HashSet<Vec<i128>> = HashSet::default();
                for pts in [&an.p, &an.q] {
                    for &(i, j) in &self.pairs {
                        let d: Vec<i128> = (0..m).map(|r| pts[j][r] as i128 - pts[i][r] as i128).collect();
                        dirs.insert(direction(&d));
                    }
                }
                let fact = if self.f2 && piso.map_or(true, |d| d <= self.min_dim) {
                    fact_cache.take().or_else(|| self.f2_gram(&an.p, &an.q).and_then(|g| F2Fact::new(&g)))
                } else {
                    None
                };
                Some((dirs, fact))
            } else {
                None
            };
            let mut ls: HashSet<Vec<i128>> = HashSet::default();
            for (u, v, s) in opts {
                if let Some((dirs, fact)) = &fast {
                    let ((i, j), (a, b)) = (self.pairs[u], self.pairs[v]);
                    let l: Vec<i128> = (0..m)
                        .map(|r| {
                            (an.p[j][r] as i128 - an.p[i][r] as i128) - s as i128 * (an.q[b][r] as i128 - an.q[a][r] as i128)
                        })
                        .collect();
                    let dl = direction(&l);
                    if !ls.insert(dl.clone()) {
                        PRECUT_REPEAT.fetch_add(1, Ordering::Relaxed);
                        continue; // the same hyperplane on this parent: the same child
                    }
                    let collide = dirs.contains(&dl);
                    let tight = self.f2 && piso.map_or(true, |d| d <= self.min_dim);
                    let f2cut = if collide || !tight {
                        Some(false)
                    } else {
                        fact.as_ref().and_then(|f| f.child_iso(&l)).map(|d| d < self.min_dim)
                    };
                    if self.check_fast {
                        // the slow exact answers on the child's own forms
                        let cp = Self::child_points(&an.p, &l).expect("check: overflow");
                        let cq = Self::child_points(&an.q, &l).expect("check: overflow");
                        let slow_collide = cp.iter().collect::<HashSet<_>>().len() < self.k || cq.iter().collect::<HashSet<_>>().len() < self.k;
                        assert_eq!(collide, slow_collide, "collision mismatch: l {l:?}");
                        if !collide && tight {
                            let slow = self.isotropic_dim(&cp, &cq);
                            let fastv = fact.as_ref().and_then(|f| f.child_iso(&l));
                            if let (Some(sv), Some(fv)) = (slow, fastv) {
                                assert_eq!(sv, fv, "F2 child mismatch: l {l:?}, parent {:?}", fact.as_ref().map(|f| (f.pos, f.neg, f.null)));
                                CHECKED.fetch_add(1, Ordering::Relaxed);
                            }
                        }
                    }
                    if collide {
                        PRECUT_BAD.fetch_add(1, Ordering::Relaxed);
                        continue;
                    }
                    match f2cut {
                        Some(true) => {
                            PRECUT_F2.fetch_add(1, Ordering::Relaxed);
                            continue;
                        }
                        Some(false) => {}
                        None => {
                            // overflow in the fast path: the slow exact test on the child's forms
                            if let (Some(cp), Some(cq)) = (Self::child_points(&an.p, &l), Self::child_points(&an.q, &l)) {
                                if self.isotropic_dim(&cp, &cq).map_or(false, |d| d < self.min_dim) {
                                    PRECUT_F2.fetch_add(1, Ordering::Relaxed);
                                    continue;
                                }
                            }
                        }
                    }
                    if frontier == 0 && self.f2_rat && self.min_dim == 2 && m == 3 {
                        if let Some(c) = l.iter().position(|&x| x != 0) {
                            let [r1, r2] = match c {
                                0 => [1, 2],
                                1 => [0, 2],
                                _ => [0, 1],
                            };
                            let mut uv = vec![0i128; 3];
                            uv[c] = -l[r1];
                            uv[r1] = l[c];
                            primitive(&mut uv);
                            let mut vv = vec![0i128; 3];
                            vv[c] = -l[r2];
                            vv[r2] = l[c];
                            primitive(&mut vv);
                            match check_dim2_leaf(self.k, &an.p, &an.q, &uv, &vv) {
                                Some(false) => {
                                    st.dim3_leaf_reject += 1;
                                    continue;
                                }
                                Some(true) => {
                                    st.dim3_leaf_pass += 1;
                                    let child = self.cut(&basis, &self.edge_form(u, v, s));
                                    if child.len() == 2 && seen.insert(h128(&child)) {
                                        if log_types {
                                            eprintln!("  TYPE FLAT (dim3->2 leaf): dim 2");
                                        }
                                        types.push(child);
                                    }
                                    continue;
                                }
                                None => {}
                            }
                        }
                    }
                } else if self.precut {
                    // decide BAD / F2 for the child from the parent's note forms, without building the child.
                    // l = the edge form on the parent's parameters: (p_j - p_i) - s (q_b - q_a)
                    let ((i, j), (a, b)) = (self.pairs[u], self.pairs[v]);
                    let l: Vec<i128> = (0..m)
                        .map(|r| {
                            (an.p[j][r] as i128 - an.p[i][r] as i128) - s as i128 * (an.q[b][r] as i128 - an.q[a][r] as i128)
                        })
                        .collect();
                    if let (Some(cp), Some(cq)) = (Self::child_points(&an.p, &l), Self::child_points(&an.q, &l)) {
                        if self.points_bad(&cp, &cq) {
                            PRECUT_BAD.fetch_add(1, Ordering::Relaxed);
                            continue;
                        }
                        // a child's isotropic dimension is the parent's or one less (an isotropic subspace W of the
                        // parent meets the child in dim >= dim W - 1), so it is tested only when the parent is tight
                        if self.f2
                            && piso.map_or(true, |d| d <= self.min_dim)
                            && self.isotropic_dim(&cp, &cq).map_or(false, |d| d < self.min_dim)
                        {
                            PRECUT_F2.fetch_add(1, Ordering::Relaxed);
                            continue;
                        }
                    }
                }
                let child = self.cut(&basis, &self.edge_form(u, v, s));
                if child.len() < self.min_dim {
                    continue;
                }
                let h = h128(&child);
                if seen.insert(h) {
                    stack.push_back(child);
                }
            }
        }
        (types, vec![], true)
    }
}

/// canonical certificate of (A, B): individualization-refinement over the 2k notes; the certificate lists, for
/// every ordered pair of distinct notes of A then of B in canonical order, the equality class of its interval
/// (classes numbered by first appearance). The minimum over all leaves is canonical.
fn canon_struct(k: usize, a: &[Pt], b: &[Pt]) -> Vec<u8> {
    // arc class table: cls[side*k*k + i*k + j]
    let mut ids: HashMap<Pt, u16> = HashMap::default();
    let mut cls = vec![u16::MAX; 2 * k * k];
    for (side, pts) in [a, b].into_iter().enumerate() {
        for i in 0..k {
            for j in 0..k {
                if i != j {
                    let d: Pt = pts[j].iter().zip(&pts[i]).map(|(y, x)| y - x).collect();
                    let n = ids.len() as u16;
                    cls[side * k * k + i * k + j] = *ids.entry(d).or_insert(n);
                }
            }
        }
    }
    let ncls = ids.len();
    let init: Vec<u32> = (0..2 * k).map(|v| (v / k) as u32).collect();
    let col = refine(k, &cls, ncls, init);
    let mut best: Option<Vec<u8>> = None;
    search_leaves(k, &cls, ncls, col, &mut best);
    best.unwrap()
}

/// colors of the 2k notes refined to a stable partition (isomorphism-invariant ranks)
fn refine(k: usize, cls: &[u16], ncls: usize, mut col: Vec<u32>) -> Vec<u32> {
    let nv = 2 * k;
    loop {
        let ncol_before = { let mut c = col.clone(); c.sort_unstable(); c.dedup(); c.len() };
        // class signatures: sorted (side, color(tail), color(head))
        let mut csig: Vec<Vec<(u32, u32, u32)>> = vec![vec![]; ncls];
        for side in 0..2 {
            for i in 0..k {
                for j in 0..k {
                    if i != j {
                        let c = cls[side * k * k + i * k + j] as usize;
                        csig[c].push((side as u32, col[side * k + i], col[side * k + j]));
                    }
                }
            }
        }
        for s in csig.iter_mut() {
            s.sort_unstable();
        }
        let mut uniq: Vec<&Vec<(u32, u32, u32)>> = csig.iter().collect();
        uniq.sort();
        uniq.dedup();
        let ccol: Vec<u32> = csig.iter().map(|s| uniq.binary_search(&s).unwrap() as u32).collect();
        // note signatures: (old color, sorted (class color, out=0/in=1, other note color))
        let mut psig: Vec<(u32, Vec<(u32, u32, u32)>)> = (0..nv).map(|v| (col[v], vec![])).collect();
        for side in 0..2 {
            for i in 0..k {
                for j in 0..k {
                    if i != j {
                        let c = ccol[cls[side * k * k + i * k + j] as usize];
                        let (vi, vj) = (side * k + i, side * k + j);
                        psig[vi].1.push((c, 0, col[vj]));
                        psig[vj].1.push((c, 1, col[vi]));
                    }
                }
            }
        }
        for s in psig.iter_mut() {
            s.1.sort_unstable();
        }
        let mut uniq: Vec<&(u32, Vec<(u32, u32, u32)>)> = psig.iter().collect();
        uniq.sort();
        uniq.dedup();
        let newcol: Vec<u32> = psig.iter().map(|s| uniq.binary_search(&s).unwrap() as u32).collect();
        let stable = uniq.len() == ncol_before;
        col = newcol;
        if stable {
            return col;
        }
    }
}

fn search_leaves(k: usize, cls: &[u16], ncls: usize, col: Vec<u32>, best: &mut Option<Vec<u8>>) {
    let nv = 2 * k;
    // first (smallest color) non-singleton cell
    let mut count: HashMap<u32, usize> = HashMap::default();
    for &c in &col {
        *count.entry(c).or_default() += 1;
    }
    let cell = count.iter().filter(|(_, &n)| n > 1).map(|(&c, _)| c).min();
    let Some(cell) = cell else {
        // leaf: order notes by color (colors are distinct; side 0 colors < side 1 colors stay separated)
        let mut order: Vec<usize> = (0..nv).collect();
        order.sort_by_key(|&v| col[v]);
        let a_order: Vec<usize> = order.iter().filter(|&&v| v < k).cloned().collect();
        let b_order: Vec<usize> = order.iter().filter(|&&v| v >= k).map(|&v| v - k).collect();
        let mut relabel = vec![u8::MAX; ncls];
        let mut next = 0u8;
        let mut cert = Vec::with_capacity(2 * k * (k - 1));
        for (side, ord) in [(0usize, &a_order), (1usize, &b_order)] {
            for &i in ord.iter() {
                for &j in ord.iter() {
                    if i != j {
                        let c = cls[side * k * k + i * k + j] as usize;
                        if relabel[c] == u8::MAX {
                            relabel[c] = next;
                            next += 1;
                        }
                        cert.push(relabel[c]);
                    }
                }
            }
        }
        if best.as_ref().map_or(true, |b| cert < *b) {
            *best = Some(cert);
        }
        return;
    };
    for v in 0..nv {
        if col[v] != cell {
            continue;
        }
        let ind: Vec<u32> = (0..nv).map(|w| 2 * col[w] + (w == v) as u32).collect();
        let c2 = refine(k, cls, ncls, ind);
        search_leaves(k, cls, ncls, c2, best);
    }
}

// ---- canon2 (2026-11-26): the same canonical classes, allocation-light ----------------------------------------
// Profile (k 7 --min-dim 2 --fast): ~75% of the time was canon (refine's Vec signatures, sorts, binary searches,
// malloc/free). canon2 keeps the method (color refinement on the 2k notes + individualization, certificate =
// arc classes relabeled in leaf order, min over leaves and variants) with: class colors = order-free 64-bit hashes
// of their arc multisets; note colors = ranks of (old color, hash of its arcs) (an exact refinement: the old color
// is part of the key; a hash collision only merges colors = more leaves, never a wrong certificate, since the
// certificate spells out the whole class structure); the leaf search runs only on the variants (mirror / swap)
// whose refinement trace is smallest (the trace is an invariant, so isomorphic inputs choose matching variants).

fn mix(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e3779b97f4a7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
    x ^ (x >> 31)
}

fn mix3(a: u64, b: u64, c: u64) -> u64 {
    mix(mix(mix(a) ^ b) ^ c)
}

/// arc classes of variant (a, b): cls[side*k*k + i*k + j] = id of the difference vector b_j - b_i (u16::MAX on
/// the diagonal), ids numbered by sorting the differences (no per-arc allocation)
fn class_table(k: usize, a: &[Pt], b: &[Pt], sa: i64, sb: i64) -> (Vec<u16>, usize) {
    let m = a[0].len();
    let mut diffs: Vec<i64> = vec![0; 2 * k * k * m];
    let mut arcs: Vec<usize> = Vec::with_capacity(2 * k * (k - 1));
    for (side, (pts, sg)) in [(a, sa), (b, sb)].into_iter().enumerate() {
        for i in 0..k {
            for j in 0..k {
                if i != j {
                    let x = side * k * k + i * k + j;
                    for r in 0..m {
                        diffs[x * m + r] = sg * (pts[j][r] - pts[i][r]);
                    }
                    arcs.push(x);
                }
            }
        }
    }
    let key = |x: usize| &diffs[x * m..x * m + m];
    arcs.sort_unstable_by(|&x, &y| key(x).cmp(key(y)));
    let mut cls = vec![u16::MAX; 2 * k * k];
    let mut n = 0usize;
    for t in 0..arcs.len() {
        if t > 0 && key(arcs[t]) != key(arcs[t - 1]) {
            n += 1;
        }
        cls[arcs[t]] = n as u16;
    }
    (cls, n + 1)
}

/// stable refinement of note colors (ranks); returns the colors and an invariant trace of the refinement
fn refine2(k: usize, cls: &[u16], ncls: usize, mut col: Vec<u32>) -> (Vec<u32>, u64) {
    let nv = 2 * k;
    let mut trace = 0u64;
    let mut csig = vec![0u64; ncls];
    let mut acc = vec![0u64; nv];
    let mut keys: Vec<(u32, u64, usize)> = Vec::with_capacity(nv);
    loop {
        let ncol_before = {
            let mut c = col.clone();
            c.sort_unstable();
            c.dedup();
            c.len()
        };
        csig.iter_mut().for_each(|x| *x = 0);
        for side in 0..2 {
            for i in 0..k {
                for j in 0..k {
                    if i != j {
                        let c = cls[side * k * k + i * k + j] as usize;
                        csig[c] = csig[c].wrapping_add(mix3(side as u64, col[side * k + i] as u64, col[side * k + j] as u64));
                    }
                }
            }
        }
        acc.iter_mut().for_each(|x| *x = 0);
        for side in 0..2 {
            for i in 0..k {
                for j in 0..k {
                    if i != j {
                        let c = csig[cls[side * k * k + i * k + j] as usize];
                        let (vi, vj) = (side * k + i, side * k + j);
                        acc[vi] = acc[vi].wrapping_add(mix3(c, 0, col[vj] as u64));
                        acc[vj] = acc[vj].wrapping_add(mix3(c, 1, col[vi] as u64));
                    }
                }
            }
        }
        keys.clear();
        keys.extend((0..nv).map(|v| (col[v], acc[v], v)));
        keys.sort_unstable();
        let mut newcol = vec![0u32; nv];
        let mut r = 0u32;
        for t in 0..nv {
            if t > 0 && (keys[t].0, keys[t].1) != (keys[t - 1].0, keys[t - 1].1) {
                r += 1;
            }
            newcol[keys[t].2] = r;
            trace = mix3(trace, keys[t].0 as u64, keys[t].1);
        }
        let stable = (r as usize + 1) == ncol_before;
        col = newcol;
        if stable {
            return (col, trace);
        }
    }
}

fn search_leaves2(k: usize, cls: &[u16], ncls: usize, col: Vec<u32>, best: &mut Option<Vec<u8>>) {
    let nv = 2 * k;
    // first (smallest color) non-singleton cell
    let mut sorted = col.clone();
    sorted.sort_unstable();
    let cell = (1..nv).filter(|&t| sorted[t] == sorted[t - 1]).map(|t| sorted[t]).next();
    let Some(cell) = cell else {
        let mut order: Vec<usize> = (0..nv).collect();
        order.sort_unstable_by_key(|&v| col[v]);
        let mut relabel = vec![u8::MAX; ncls];
        let mut next = 0u8;
        let mut cert = Vec::with_capacity(2 * k * (k - 1));
        for side in 0..2 {
            let ord: Vec<usize> = order.iter().filter(|&&v| v / k == side).map(|&v| v - side * k).collect();
            for &i in &ord {
                for &j in &ord {
                    if i != j {
                        let c = cls[side * k * k + i * k + j] as usize;
                        if relabel[c] == u8::MAX {
                            relabel[c] = next;
                            next += 1;
                        }
                        cert.push(relabel[c]);
                    }
                }
            }
        }
        if best.as_ref().map_or(true, |b| cert < *b) {
            *best = Some(cert);
        }
        return;
    };
    // twin pruning: if swapping v with an already explored u (same cell) is an automorphism of the class structure
    // (the transposition fixes every other note, so it fixes the individualized prefix and maps the refined
    // coloring to itself), v's subtree is the image of u's and gives the same certificates: skip it. This
    // collapses the interchangeable notes of nearly generic flats (k 9 root: 7!^2 leaves -> a handful).
    let mut explored: Vec<usize> = vec![];
    for v in 0..nv {
        if col[v] != cell {
            continue;
        }
        if explored.iter().any(|&u| swap_is_automorphism(k, cls, ncls, u, v)) {
            continue;
        }
        let ind: Vec<u32> = (0..nv).map(|w| 2 * col[w] + (w == v) as u32).collect();
        let (c2, _) = refine2(k, cls, ncls, ind);
        search_leaves2(k, cls, ncls, c2, best);
        explored.push(v);
    }
}

/// is the transposition of notes u, v (same side) an automorphism of the arc class structure, i.e. is the
/// swapped class table a relabeling of the class ids?
fn swap_is_automorphism(k: usize, cls: &[u16], ncls: usize, u: usize, v: usize) -> bool {
    if u / k != v / k {
        return false;
    }
    let side = u / k;
    let (a, b) = (u % k, v % k);
    let pi = |i: usize| if i == a { b } else if i == b { a } else { i };
    let mut fwd = vec![u16::MAX; ncls];
    let mut bwd = vec![u16::MAX; ncls];
    for s in 0..2 {
        for i in 0..k {
            for j in 0..k {
                if i == j {
                    continue;
                }
                let x = cls[s * k * k + i * k + j];
                let y = if s == side { cls[s * k * k + pi(i) * k + pi(j)] } else { x };
                let (fx, by) = (fwd[x as usize], bwd[y as usize]);
                if fx == u16::MAX && by == u16::MAX {
                    fwd[x as usize] = y;
                    bwd[y as usize] = x;
                } else if fx != y || by != x {
                    return false;
                }
            }
        }
    }
    true
}

fn canon2(k: usize, p: &[Pt], q: &[Pt]) -> u128 {
    let init: Vec<u32> = (0..2 * k).map(|v| (v / k) as u32).collect();
    let mut cand: Vec<(u64, Vec<u16>, usize, Vec<u32>)> = Vec::with_capacity(8);
    // one id per distinct vector over the ordered arcs of both sets (a reversed arc is the negated vector), built
    // once: variant (x, y, sx, sy) reads its class of arc (i, j) on a set with sign -1 as the id of arc (j, i)
    let (ids, nids) = class_table(k, p, q, 1, 1);
    for sp in [1i64, -1] {
        for sq in [1i64, -1] {
            for (xs, sx, sy) in [(0usize, sp, sq), (1usize, sq, sp)] {
                let mut cls = vec![u16::MAX; 2 * k * k];
                for side in 0..2 {
                    let src = (xs + side) % 2; // which original set sits on this side of the variant
                    let sg = if side == 0 { sx } else { sy };
                    for i in 0..k {
                        for j in 0..k {
                            if i != j {
                                let (a, b) = if sg == 1 { (i, j) } else { (j, i) };
                                cls[side * k * k + i * k + j] = ids[src * k * k + a * k + b];
                            }
                        }
                    }
                }
                let ncls = nids;
                let (col, trace) = refine2(k, &cls, ncls, init.clone());
                // the number of classes is part of the invariant too
                cand.push((mix3(trace, ncls as u64, 0), cls, ncls, col));
            }
        }
    }
    let tmin = cand.iter().map(|c| c.0).min().unwrap();
    let mut best: Option<Vec<u8>> = None;
    for (t, cls, ncls, col) in cand {
        if t == tmin {
            search_leaves2(k, &cls, ncls, col, &mut best);
        }
    }
    h128(&best.unwrap())
}

fn mem_available_gb() -> Option<f64> {
    let s = std::fs::read_to_string("/proc/meminfo").ok()?;
    for line in s.lines() {
        if let Some(rest) = line.strip_prefix("MemAvailable:") {
            let kb: f64 = rest.trim().split_whitespace().next()?.parse().ok()?;
            return Some(kb / 1048576.0);
        }
    }
    None
}

fn basis_to_str(b: &Basis) -> String {
    b.iter().map(|r| r.iter().map(|x| x.to_string()).collect::<Vec<_>>().join(",")).collect::<Vec<_>>().join(";")
}
fn str_to_basis(s: &str) -> Basis {
    s.split(';').map(|r| r.split(',').map(|x| x.parse().unwrap()).collect()).collect()
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let k: usize = args.get(1).expect("usage: typeflats-rs K [options]").parse().unwrap();
    let opt = |name: &str| args.iter().position(|a| a == name).map(|i| args[i + 1].clone());
    let flag = |name: &str| args.iter().any(|a| a == name);
    let threads: usize = opt("--threads").map(|x| x.parse().unwrap()).unwrap_or(1);
    let frontier: usize = opt("--frontier").map(|x| x.parse().unwrap()).unwrap_or(3000);
    let max_nodes: u64 = opt("--max-nodes").map(|x| x.parse().unwrap()).unwrap_or(u64::MAX);
    let min_free: f64 = opt("--min-free-gb").map(|x| x.parse().unwrap()).unwrap_or(4.0);
    let state = opt("--state");
    let out = opt("--out");
    let min_dim: usize = opt("--min-dim").map(|x| x.parse().unwrap()).unwrap_or(1);
    let mut s = Search::new(k, !flag("--no-canon"), !flag("--no-f2"), min_dim);
    s.f4_max_m = opt("--f4").map(|x| x.parse().unwrap()).unwrap_or(0);
    s.f2_rat = flag("--f2-rat");
    s.check_f2_rat = flag("--check-f2-rat");
    s.inertia_stats = flag("--inertia-stats");
    if s.check_f2_rat {
        run_f2_rat_unit_tests();
    }
    s.precut = flag("--precut") || flag("--fast") || flag("--check-fast");
    s.fast = flag("--fast") || flag("--check-fast");
    s.check_fast = flag("--check-fast");
    s.canon2 = flag("--canon2");
    s.dedup_min_dim = opt("--dedup-min-dim").map(|x| x.parse().unwrap()).unwrap_or(0);
    if let Some(path) = opt("--sample-out") {
        *SAMPLE.lock().unwrap() = Some(std::fs::File::create(&path).expect("cannot create --sample-out file"));
        s.sample_every = opt("--sample-every").map(|x| x.parse().unwrap()).unwrap_or(10_000);
    }
    // --summarize DONE_FILE (2026-11-27): the type flats ("T i basis" lines) of a stopped run, one example per
    // symmetry class (same canon key as the search) with its count; no maximal filter (classes are compared offline)
    if let Some(path) = opt("--summarize") {
        let ts = Instant::now();
        let mut classes: Vec<(u128, usize, usize, Basis)> = vec![]; // key, dim, count, example
        let mut idx: HashMap<u128, usize> = HashMap::default();
        let mut by_dim = [0usize; 20];
        let mut n = 0usize;
        for line in std::io::BufReader::new(std::fs::File::open(&path).unwrap()).lines() {
            let line = line.unwrap();
            let parts: Vec<&str> = line.split(' ').collect();
            if parts.len() != 3 || parts[0] != "T" {
                continue;
            }
            let b = str_to_basis(parts[2]);
            let p: Vec<Pt> = (0..k).map(|i| s.point(&b, 0, i)).collect();
            let q: Vec<Pt> = (0..k).map(|i| s.point(&b, 1, i)).collect();
            let key = s.canon(&p, &q);
            n += 1;
            by_dim[b.len()] += 1;
            match idx.get(&key) {
                Some(&j) => classes[j].2 += 1,
                None => {
                    idx.insert(key, classes.len());
                    classes.push((key, b.len(), 1, b));
                }
            }
        }
        let hist: Vec<String> = (0..20).filter(|&d| by_dim[d] > 0).map(|d| format!("{d}: {}", by_dim[d])).collect();
        println!("summarize: {n} type flats ({}), {} classes, {:.1} s", hist.join(", "), classes.len(), ts.elapsed().as_secs_f64());
        let f = |v: &Vec<Pt>| format!("[{}]", v.iter().map(|x| format!("[{}]", x.iter().map(|y| format!("\"{y}\"")).collect::<Vec<_>>().join(","))).collect::<Vec<_>>().join(","));
        let js: Vec<String> = classes.iter().map(|(_, d, c, b)| {
            let p: Vec<Pt> = (0..k).map(|i| s.point(b, 0, i)).collect();
            let q: Vec<Pt> = (0..k).map(|i| s.point(b, 1, i)).collect();
            format!("{{\"dim\": {d}, \"count\": {c}, \"P\": {}, \"Q\": {}}}", f(&p), f(&q))
        }).collect();
        if let Some(o) = out {
            std::fs::write(o, format!("{{\"k\": {k}, \"complete\": false, \"partial\": true, \"type_flats\": {n}, \"types\": [{}]}}\n", js.join(", "))).unwrap();
        }
        return;
    }
    let shared = Shared::new();
    let t0 = Instant::now();
    let mut types: Vec<Basis> = vec![];
    let mut total = Stats::default();
    let mut complete = true;

    if flag("--single") || threads <= 1 {
        let mut seen = HashSet::default();
        let (t, _, c) = s.run(vec![s.root()], 0, max_nodes, &shared, &mut seen, &mut total, true);
        types = t;
        complete = c;
    } else {
        // frontier (saved in the state folder for resume)
        let fpath = state.as_ref().map(|d| format!("{d}/frontier.txt"));
        let dpath = state.as_ref().map(|d| format!("{d}/done.txt"));
        let front: Vec<Basis> = if let Some(fp) = fpath.as_ref().filter(|p| std::path::Path::new(p).exists()) {
            let f: Vec<Basis> = std::fs::read_to_string(fp).unwrap().lines().filter(|l| !l.is_empty()).map(str_to_basis).collect();
            println!("frontier loaded: {} flats", f.len());
            f
        } else {
            let mut seen = HashSet::default();
            let (t, f, _) = s.run(vec![s.root()], frontier, u64::MAX, &shared, &mut seen, &mut total, false);
            assert!(t.is_empty(), "type flat inside the frontier phase: raise or lower --frontier");
            if let Some(fp) = &fpath {
                std::fs::create_dir_all(state.as_ref().unwrap()).unwrap();
                let txt: String = f.iter().map(|b| basis_to_str(b) + "\n").collect();
                std::fs::write(format!("{fp}.tmp"), txt).unwrap();
                std::fs::rename(format!("{fp}.tmp"), fp).unwrap();
            }
            f
        };
        println!("frontier: {} flats after {} nodes, {:.0} s", front.len(), total.nodes, t0.elapsed().as_secs_f64());
        let mut done = vec![false; front.len()];
        if let Some(dp) = dpath.as_ref().filter(|p| std::path::Path::new(p).exists()) {
            // lines: "D i nodes bad" after the task's "T i basis" lines
            let mut pending: HashMap<usize, Vec<Basis>> = HashMap::default();
            for line in std::io::BufReader::new(std::fs::File::open(dp).unwrap()).lines() {
                let line = line.unwrap();
                let parts: Vec<&str> = line.split(' ').collect();
                match parts.first() {
                    Some(&"T") if parts.len() == 3 => pending.entry(parts[1].parse().unwrap()).or_default().push(str_to_basis(parts[2])),
                    Some(&"D") if parts.len() == 4 => {
                        let i: usize = parts[1].parse().unwrap();
                        done[i] = true;
                        total.nodes += parts[2].parse::<u64>().unwrap();
                        total.bad += parts[3].parse::<u64>().unwrap();
                        types.extend(pending.remove(&i).unwrap_or_default());
                    }
                    _ => {}
                }
            }
            println!("resume: {} frontier flats already done, {} nodes, {} type flats", done.iter().filter(|&&d| d).count(), total.nodes, types.len());
        }
        let todo: Vec<usize> = (0..front.len()).filter(|&i| !done[i]).collect();
        let ndone0 = front.len() - todo.len();
        let next = AtomicUsize::new(0);
        let finished = AtomicUsize::new(0);
        let dlog = Mutex::new(dpath.as_ref().map(|p| std::fs::OpenOptions::new().create(true).append(true).open(p).unwrap()));
        let found: Mutex<Vec<Basis>> = Mutex::new(vec![]);
        let agg = Mutex::new(Stats::default());
        std::thread::scope(|sc| {
            for _ in 0..threads {
                sc.spawn(|| {
                    let mut seen = HashSet::default();
                    loop {
                        let t = next.fetch_add(1, Ordering::Relaxed);
                        if t >= todo.len() {
                            break;
                        }
                        let i = todo[t];
                        let mut st = Stats::default();
                        let (ty, _, _) = s.run(vec![front[i].clone()], 0, u64::MAX, &shared, &mut seen, &mut st, false);
                        if let Some(f) = dlog.lock().unwrap().as_mut() {
                            for b in &ty {
                                writeln!(f, "T {i} {}", basis_to_str(b)).unwrap();
                            }
                            writeln!(f, "D {i} {} {}", st.nodes, st.bad).unwrap();
                            f.flush().unwrap();
                        }
                        if !ty.is_empty() {
                            println!("  +{} type flats from frontier flat {i}", ty.len());
                        }
                        found.lock().unwrap().extend(ty);
                        let mut a = agg.lock().unwrap();
                        a.merge(&st);
                        drop(a);
                        finished.fetch_add(1, Ordering::Relaxed);
                    }
                });
            }
            // progress + memory guard
            sc.spawn(|| {
                let mut last = Instant::now();
                loop {
                    std::thread::sleep(std::time::Duration::from_secs(2));
                    let f = finished.load(Ordering::Relaxed);
                    let all = f >= todo.len();
                    if last.elapsed().as_secs() >= 60 || all {
                        last = Instant::now();
                        let free = mem_available_gb();
                        if let Some(fr) = free {
                            if fr < min_free && !shared.freeze.swap(true, Ordering::Relaxed) {
                                println!("  MEMORY LOW ({fr:.1} GB free): canonical table frozen (result stays complete)");
                            }
                        }
                        let a = agg.lock().unwrap();
                        println!("  {}/{} frontier flats done, {} nodes this session ({} in done flats: {} bad, {} f2-cut, {} f4-cut, {} dups), {} classes, {} type flats, free {:?} GB{}, {:.0} s",
                                 ndone0 + f, front.len(), shared.nodes.load(Ordering::Relaxed), a.nodes, a.bad, a.f2cut, F4CUT.load(Ordering::Relaxed), a.dup,
                                 shared.len(), found.lock().unwrap().len(), free.map(|x| (x * 10.0).round() / 10.0),
                                 if shared.freeze.load(Ordering::Relaxed) { ", FROZEN" } else { "" }, t0.elapsed().as_secs_f64());
                        std::io::stdout().flush().unwrap();
                    }
                    if all {
                        break;
                    }
                }
            });
        });
        types.extend(found.into_inner().unwrap());
        let a = agg.into_inner().unwrap();
        total.merge(&a);
    }

    // maximal flats (a type flat inside another is a specialization), then one per symmetry class
    let inside = |small: &Basis, big: &Basis| -> bool {
        let rows: Vec<Vec<i128>> = big.iter().chain(small.iter()).map(|r| r.iter().map(|&x| x as i128).collect()).collect();
        rref(rows, s.n).len() == big.len()
    };
    let maximal: Vec<&Basis> = types.iter().filter(|b| !types.iter().any(|b2| b2.len() > b.len() && inside(b, b2))).collect();
    let mut reps: Vec<(u128, &Basis)> = vec![];
    for b in maximal {
        let p: Vec<Pt> = (0..k).map(|i| s.point(b, 0, i)).collect();
        let q: Vec<Pt> = (0..k).map(|i| s.point(b, 1, i)).collect();
        let key = s.canon(&p, &q);
        if !reps.iter().any(|(kk, _)| *kk == key) {
            reps.push((key, b));
        }
    }
    println!("k {k}: {} nodes, {} bad ({} by f2, {} by f4), {} dups, {} classes stored, {} cut at the parent ({} bad, {} f2, {} repeats; {} fast checks verified), good nodes {}, {} type flats, {} maximal classes, {}, {:.1} s",
             total.nodes, total.bad, total.f2cut, F4CUT.load(Ordering::Relaxed), total.dup, shared.len(),
             PRECUT_BAD.load(Ordering::Relaxed) + PRECUT_F2.load(Ordering::Relaxed), PRECUT_BAD.load(Ordering::Relaxed),
             PRECUT_F2.load(Ordering::Relaxed), PRECUT_REPEAT.load(Ordering::Relaxed), CHECKED.load(Ordering::Relaxed), total.nodes - total.bad, types.len(), reps.len(),
             if complete { "COMPLETE" } else { "INCOMPLETE" }, t0.elapsed().as_secs_f64());
    let hist: Vec<String> = (0..20).filter_map(|d| {
        let n = DIM_GOOD[d].load(Ordering::Relaxed);
        if n > 0 { Some(format!("{d}: {n}")) } else { None }
    }).collect();
    println!("good flats by dimension (past dedup): {}", hist.join(", "));
    if s.f2_rat || s.inertia_stats {
        println!(
            "f2-rat actions: r0_cuts={}, r1_jumps={}, r2_splits={}, r2_cuts={}, r2_null_jumps={}, r3_cuts={}, r3b_cuts={}, r4_cuts={}, r5_solved={}, r5_roots={}, r5_allzero={}, r5_fallback={}, dim3_leaf_pass={}, dim3_leaf_reject={}, leaf2_pass={}, leaf2_reject={}, ovf={}",
            total.r0_cuts, total.r1_jumps, total.r2_splits, total.r2_cuts, total.r2_null_jumps, total.r3_cuts, total.r3b_cuts, total.r4_cuts, total.r5_solved, total.r5_roots, total.r5_allzero, total.r5_fallback, total.dim3_leaf_pass, total.dim3_leaf_reject, total.leaf2_pass, total.leaf2_reject, total.f2rat_ovf
        );
    }
    if s.inertia_stats {
        let mut items: Vec<((usize, usize, usize, usize), u64)> = total.inertia_counts.iter().map(|(&k, &v)| (k, v)).collect();
        items.sort_by(|a, b| b.1.cmp(&a.1).then(a.0.cmp(&b.0)));
        println!("inertia stats (dim, pos, neg, null) -> count:");
        for ((d, p, n, z), cnt) in items {
            if p == usize::MAX {
                println!("  ({d}, OVF): {cnt}");
            } else {
                println!("  ({d}, {p}, {n}, {z}): {cnt}");
            }
        }
    }
    if let Some(f) = SAMPLE.lock().unwrap().as_mut() {
        let _ = f.flush();
    }
    let mut js = vec![];
    for (_, b) in &reps {
        let p: Vec<Pt> = (0..k).map(|i| s.point(b, 0, i)).collect();
        let q: Vec<Pt> = (0..k).map(|i| s.point(b, 1, i)).collect();
        println!("  dim {}: P {:?}\n          Q {:?}", b.len(), p, q);
        let f = |v: &Vec<Pt>| format!("[{}]", v.iter().map(|x| format!("[{}]", x.iter().map(|y| format!("\"{y}\"")).collect::<Vec<_>>().join(","))).collect::<Vec<_>>().join(","));
        js.push(format!("{{\"dim\": {}, \"P\": {}, \"Q\": {}}}", b.len(), f(&p), f(&q)));
    }
    if let Some(o) = out {
        std::fs::write(o, format!("{{\"k\": {k}, \"complete\": {complete}, \"nodes\": {}, \"types\": [{}]}}\n", total.nodes, js.join(", "))).unwrap();
    }
}
