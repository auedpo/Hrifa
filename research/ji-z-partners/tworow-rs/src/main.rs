//! tworow-rs (2026-11-27): Exhaustive two-row Z-pair enumeration in Z x {0, 1} by span L.
//!
//! For note count k and span L, enumerate all subsets A, B of {0..=L} with |A| = a, |B| = b
//! (1 <= a <= b, a + b = k), min(A U B) = 0, max(A U B) = L.
//! Because the cross-row interval count is a * b (unique for every split (a, b) at k <= 9),
//! homometric partners must share both L and (a, b) (up to Q <-> -Q when a < b, which keeps
//! |C| = a, |D| = b and preserves D - C = B - A).
//!
//! Exact Z^2 interval multiset equivalence for two rows:
//!   - Same-row diffs: unsigned |x - x'| within row 0 and within row 1.
//!   - Cross-row diffs: SIGNED x_B - x_A (dy = +1). Negating Q -> -Q maps (A, B) -> (-B, -A)
//!     which STILL has dy = +1 cross-diffs (-A) - (-B) = B - A (same sign!).
//!   - Symmetry reduction (100% exact, 0 false negatives):
//!     * Horizontal reflection (x -> L - x) negates cross-diffs. Keeping only sets with
//!       cross <= -cross keeps every pair (or its horizontal mirror) together in the same bucket.
//!     * When a == b, 2-D inversion (x, y) -> (L - x, 1 - y) preserves cross-diffs, so we also
//!       canonicalize (A, B) <= (rev_L(B), rev_L(A)).
//!
//! Usage: tworow-rs <K> --min-span L0 --max-span L1 [--threads T] [--out FILE.jsonl]

use rayon::prelude::*;
use std::collections::HashMap;
use std::fs::File;
use std::io::{BufWriter, Write};
use std::sync::atomic::{AtomicU64, Ordering};
use std::time::Instant;

#[inline]
fn mix64(mut x: u64) -> u64 {
    x = x.wrapping_add(0x9e3779b97f4a7c15);
    x = (x ^ (x >> 30)).wrapping_mul(0xbf58476d1ce4e5b9);
    x = (x ^ (x >> 27)).wrapping_mul(0x94d049bb133111eb);
    x ^ (x >> 31)
}

#[inline]
fn rev_mask(m: u64, l: usize) -> u64 {
    m.reverse_bits() >> (63 - l)
}

fn gen_subsets(n: usize, r: usize) -> Vec<u64> {
    let mut out = Vec::new();
    if r == 0 {
        out.push(0);
        return out;
    }
    if r > n {
        return out;
    }
    let mut c: u64 = (1u64 << r) - 1;
    let limit: u64 = 1u64 << n;
    while c < limit {
        out.push(c);
        let u = c & c.wrapping_neg();
        let v = c + u;
        if v == 0 {
            break;
        }
        c = v + (((v ^ c) / u) >> 2);
    }
    out
}

#[inline]
fn mask_to_vec(m: u64, out: &mut [u8]) -> usize {
    let mut t = m;
    let mut len = 0;
    while t != 0 {
        let pos = t.trailing_zeros() as u8;
        out[len] = pos;
        len += 1;
        t &= t - 1;
    }
    len
}

/// Exact difference signature for Pass 2 (returns (hash64, same_diffs, cross_diffs)).
#[inline]
fn diff_sig(a_mask: u64, b_mask: u64, k: usize) -> (u64, Vec<u8>, Vec<i8>) {
    let mut pa = [0u8; 16];
    let mut pb = [0u8; 16];
    let na = mask_to_vec(a_mask, &mut pa);
    let nb = mask_to_vec(b_mask, &mut pb);

    let mut same = Vec::with_capacity(k * (k - 1) / 2);
    for i in 0..na {
        for j in (i + 1)..na {
            same.push(pa[j] - pa[i]);
        }
    }
    for i in 0..nb {
        for j in (i + 1)..nb {
            same.push(pb[j] - pb[i]);
        }
    }
    same.sort_unstable();

    let mut cross = Vec::with_capacity(na * nb);
    for i in 0..na {
        let xa = pa[i] as i8;
        for j in 0..nb {
            cross.push((pb[j] as i8) - xa);
        }
    }
    cross.sort_unstable();

    let mut h: u64 = 0x123456789abcdef0;
    for &d in &same {
        h = mix64(h ^ (d as u64));
    }
    h = mix64(h ^ 0xff00ff00ff00ff00);
    for &d in &cross {
        h = mix64(h ^ ((d as i64 as u64).wrapping_add(128)));
    }
    (h, same, cross)
}

/// Fast hash-only version for Pass 1 (zero heap allocations).
/// Returns Some(hash64) if cross <= -cross (symmetry filter), else None.
#[inline]
fn diff_hash_if_kept(a_mask: u64, b_mask: u64, l: usize) -> Option<u64> {
    let mut pa = [0u8; 16];
    let mut pb = [0u8; 16];
    let na = mask_to_vec(a_mask, &mut pa);
    let nb = mask_to_vec(b_mask, &mut pb);

    let mut same_cnt = [0u8; 64];
    for i in 0..na {
        for j in (i + 1)..na {
            same_cnt[(pa[j] - pa[i]) as usize] += 1;
        }
    }
    for i in 0..nb {
        for j in (i + 1)..nb {
            same_cnt[(pb[j] - pb[i]) as usize] += 1;
        }
    }

    let mut cross_cnt = [0u8; 128];
    for i in 0..na {
        let xa = pa[i] as isize;
        for j in 0..nb {
            let d = (pb[j] as isize) - xa;
            cross_cnt[(d + 63) as usize] += 1;
        }
    }

    // Keep only if sorted `cross` <= sorted `-cross`.
    // At the largest d in 1..=L where cross_cnt[63-d] != cross_cnt[63+d]:
    // `cross` starts with more `-d` elements iff cross_cnt[63-d] > cross_cnt[63+d].
    for d in (1..=l).rev() {
        let c_neg = cross_cnt[63 - d];
        let c_pos = cross_cnt[63 + d];
        if c_neg != c_pos {
            if c_pos > c_neg {
                return None;
            }
            break;
        }
    }

    let mut h: u64 = 0x123456789abcdef0;
    for d in 1..=l {
        let c = same_cnt[d];
        for _ in 0..c {
            h = mix64(h ^ (d as u64));
        }
    }
    h = mix64(h ^ 0xff00ff00ff00ff00);
    for idx in (63 - l)..=(63 + l) {
        let c = cross_cnt[idx];
        if c > 0 {
            let d_val = (idx as i64) - 63;
            for _ in 0..c {
                h = mix64(h ^ ((d_val as u64).wrapping_add(128)));
            }
        }
    }
    Some(h)
}

#[inline]
fn is_trivial_pair(a: u64, b: u64, c: u64, d: u64, l: usize) -> bool {
    // Only possible when a == b and Q is -P + (L, 1): (c, d) == (rev_L(b), rev_L(a))
    if a.count_ones() == b.count_ones() {
        let rb = rev_mask(b, l);
        let ra = rev_mask(a, l);
        if c == rb && d == ra {
            return true;
        }
    }
    false
}

/// Check if Q = (c_mask, d_mask) is a row-mirror / row-shear variant of P = (a_mask, b_mask)
/// up to x-shift (palindromic A*B).
fn classify_pair(a: u64, b: u64, c: u64, d: u64, l: usize) -> &'static str {
    let shift0 = |m: u64| -> u64 {
        if m == 0 { 0 } else { m >> m.trailing_zeros() }
    };
    let a0 = shift0(a);
    let b0 = shift0(b);
    let ar0 = shift0(rev_mask(a, l));
    let br0 = shift0(rev_mask(b, l));
    let c0 = shift0(c);
    let d0 = shift0(d);
    let cr0 = shift0(rev_mask(c, l));
    let dr0 = shift0(rev_mask(d, l));

    let row_pal = (c0 == ar0 && d0 == br0)
        || (c0 == br0 && d0 == ar0)
        || (cr0 == a0 && dr0 == b0)
        || (cr0 == b0 && dr0 == a0)
        || (c0 == a0 && d0 == b0)
        || (c0 == b0 && d0 == a0)
        || (cr0 == ar0 && dr0 == br0)
        || (cr0 == br0 && dr0 == ar0);
    if row_pal {
        return "palindromic";
    }
    "coupled"
}

fn mask_to_pts(a: u64, b: u64) -> Vec<[u8; 2]> {
    let mut pts = Vec::new();
    let mut t = a;
    while t != 0 {
        let x = t.trailing_zeros() as u8;
        pts.push([x, 0]);
        t &= t - 1;
    }
    let mut t = b;
    while t != 0 {
        let x = t.trailing_zeros() as u8;
        pts.push([x, 1]);
        t &= t - 1;
    }
    pts.sort_unstable();
    pts
}

struct TwoBitFilter {
    words: Vec<AtomicU64>,
    mask: usize,
}

impl TwoBitFilter {
    fn new(log2_slots: u32) -> Self {
        let n_slots = 1usize << log2_slots;
        let n_words = n_slots / 32;
        let words = (0..n_words).map(|_| AtomicU64::new(0)).collect();
        TwoBitFilter {
            words,
            mask: n_slots - 1,
        }
    }

    #[inline]
    fn inc(&self, h: u64) {
        let slot = (h as usize) & self.mask;
        let w = slot >> 5;
        let shift = (slot & 31) * 2;
        let atom = &self.words[w];
        let mut cur = atom.load(Ordering::Relaxed);
        loop {
            let val = (cur >> shift) & 3;
            if val >= 2 {
                return;
            }
            let next = cur + (1u64 << shift);
            match atom.compare_exchange_weak(cur, next, Ordering::Relaxed, Ordering::Relaxed) {
                Ok(_) => return,
                Err(x) => cur = x,
            }
        }
    }

    #[inline]
    fn is_ge2(&self, h: u64) -> bool {
        let slot = (h as usize) & self.mask;
        let w = slot >> 5;
        let shift = (slot & 31) * 2;
        ((self.words[w].load(Ordering::Relaxed) >> shift) & 3) >= 2
    }

    fn clear(&mut self) {
        self.words.par_iter().for_each(|w| w.store(0, Ordering::Relaxed));
    }
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    if args.len() < 2 {
        eprintln!("Usage: {} <K> --min-span L0 --max-span L1 [--threads T] [--out FILE.jsonl]", args[0]);
        std::process::exit(1);
    }
    let k: usize = args[1].parse().expect("K");
    let mut min_span: usize = 1;
    let mut max_span: usize = 15;
    let mut threads: usize = 0;
    let mut out_path: Option<String> = None;

    let mut i = 2;
    while i < args.len() {
        match args[i].as_str() {
            "--min-span" => { i += 1; min_span = args[i].parse().unwrap(); }
            "--max-span" => { i += 1; max_span = args[i].parse().unwrap(); }
            "--threads" => { i += 1; threads = args[i].parse().unwrap(); }
            "--out" => { i += 1; out_path = Some(args[i].clone()); }
            other => { eprintln!("Unknown arg: {}", other); std::process::exit(1); }
        }
        i += 1;
    }
    if threads > 0 {
        rayon::ThreadPoolBuilder::new().num_threads(threads).build_global().unwrap();
    }
    let mut writer: Option<BufWriter<File>> = out_path.as_ref().map(|p| {
        BufWriter::new(File::create(p).expect("create output file"))
    });

    // 2^31 2-bit slots = 512 MB RAM
    let mut filter = TwoBitFilter::new(31);

    let t_total = Instant::now();
    let mut total_pairs = 0usize;

    for l in min_span..=max_span {
        assert!(l <= 62, "span > 62 not supported with u64 bitmask");
        let t_l = Instant::now();
        let mut pairs_l = 0usize;
        let mut sets_l = 0u64;

        for a in 1..=(k / 2) {
            let b = k - a;
            let same_size = a == b;
            let subs_a = gen_subsets(l + 1, a);
            let subs_b = if same_size { subs_a.clone() } else { gen_subsets(l + 1, b) };
            let high_bit = 1u64 << l;

            // Pass 1: parallel count in 2-bit filter
            filter.clear();
            let count_kept = AtomicU64::new(0);
            subs_a.par_iter().for_each(|&ma| {
                let mut local_cnt = 0u64;
                let a_has_0 = (ma & 1) != 0;
                let a_has_l = (ma & high_bit) != 0;
                for &mb in &subs_b {
                    if !a_has_0 && (mb & 1) == 0 { continue; }
                    if !a_has_l && (mb & high_bit) == 0 { continue; }
                    if same_size && (rev_mask(mb, l), rev_mask(ma, l)) < (ma, mb) {
                        continue;
                    }
                    if let Some(h) = diff_hash_if_kept(ma, mb, l) {
                        local_cnt += 1;
                        filter.inc(h);
                    }
                }
                if local_cnt > 0 {
                    count_kept.fetch_add(local_cnt, Ordering::Relaxed);
                }
            });
            sets_l += count_kept.load(Ordering::Relaxed);

            // Pass 2: collect candidates where filter >= 2
            let candidates: Vec<(u64, u64, u64)> = subs_a
                .par_iter()
                .flat_map_iter(|&ma| {
                    let a_has_0 = (ma & 1) != 0;
                    let a_has_l = (ma & high_bit) != 0;
                    let mut v = Vec::new();
                    for &mb in &subs_b {
                        if !a_has_0 && (mb & 1) == 0 { continue; }
                        if !a_has_l && (mb & high_bit) == 0 { continue; }
                        if same_size && (rev_mask(mb, l), rev_mask(ma, l)) < (ma, mb) {
                            continue;
                        }
                        if let Some(h) = diff_hash_if_kept(ma, mb, l) {
                            if filter.is_ge2(h) {
                                v.push((h, ma, mb));
                            }
                        }
                    }
                    v
                })
                .collect();

            // Group candidates by exact signature
            let mut groups: HashMap<(Vec<u8>, Vec<i8>), Vec<(u64, u64)>> = HashMap::new();
            for (_h, ma, mb) in candidates {
                let (h2, same, cross) = diff_sig(ma, mb, k);
                debug_assert_eq!(h2, _h, "hash mismatch between pass 1 and pass 2!");
                groups.entry((same, cross)).or_default().push((ma, mb));
            }

            for (_sig, mut mems) in groups {
                if mems.len() < 2 {
                    continue;
                }
                mems.sort_unstable();
                mems.dedup();
                if mems.len() < 2 {
                    continue;
                }
                for idx1 in 0..mems.len() {
                    for idx2 in (idx1 + 1)..mems.len() {
                        let (ma, mb) = mems[idx1];
                        let (mc, md) = mems[idx2];
                        if is_trivial_pair(ma, mb, mc, md, l) {
                            continue;
                        }
                        let kind = classify_pair(ma, mb, mc, md, l);
                        pairs_l += 1;
                        total_pairs += 1;
                        if let Some(ref mut w) = writer {
                            let p_pts = mask_to_pts(ma, mb);
                            let q_pts = mask_to_pts(mc, md);
                            writeln!(
                                w,
                                "{{\"k\":{},\"L\":{},\"split\":[{},{}],\"kind\":\"{}\",\"P\":{:?},\"Q\":{:?}}}",
                                k, l, a, b, kind, p_pts, q_pts
                            ).unwrap();
                        }
                    }
                }
            }
        }
        if let Some(ref mut w) = writer {
            w.flush().unwrap();
        }
        eprintln!(
            "k={} L={:2}: {:10} kept sets, {:5} pairs, {:.2} s",
            k, l, sets_l, pairs_l, t_l.elapsed().as_secs_f64()
        );
    }
    eprintln!(
        "DONE k={} L={}..{}: {} total pairs in {:.2} s",
        k, min_span, max_span, total_pairs, t_total.elapsed().as_secs_f64()
    );
}
