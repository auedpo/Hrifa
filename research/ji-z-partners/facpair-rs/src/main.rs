//! facpair-rs (2026-11-28): Exact 2-variable factor-pair search P = U*V, Q = U*V* (both 0/1, k notes).
//!
//! Fixes a 2-D factor V(x, y) and searches all U(x, y) on [0, W] x [0, H] with coefficients in
//! [-umax, +umax] (normalized with U nonzero on row 0 and col 0), such that P = U*V and Q = U*V*
//! both have coefficients in {0, 1}, exact cardinality k, full 2-D rank, and Q != +-P + t.
//!
//! Usage:
//!   facpair-rs --k 9 --v "0,0,1;1,0,1;0,1,1" --w 4 --h 4 [--umax 1] [--threads T] [--out hits.jsonl]
//!   facpair-rs --batch-file jobs.txt [--threads T] [--out hits.jsonl]
//!     where each non-empty, non-# line in jobs.txt is: name|k|v_spec|W|H|umax

use rayon::prelude::*;
use std::collections::{HashMap, HashSet};
use std::fs::File;
use std::io::{BufRead, BufReader, BufWriter, Write};
use std::time::Instant;

const MAX_GRID: usize = 512;

#[derive(Clone)]
struct Job {
    name: String,
    k: usize,
    v_pts: Vec<(usize, usize, i16)>,
    w: usize,
    h: usize,
    umax: i16,
}

fn parse_v(spec: &str) -> Vec<(usize, usize, i16)> {
    let mut raw: Vec<(i32, i32, i16)> = Vec::new();
    for part in spec.split(';') {
        let p = part.trim();
        if p.is_empty() {
            continue;
        }
        let nums: Vec<i32> = p.split(',').map(|s| s.trim().parse().unwrap()).collect();
        assert_eq!(nums.len(), 3, "V term must be x,y,c: {}", p);
        raw.push((nums[0], nums[1], nums[2] as i16));
    }
    let min_x = raw.iter().map(|t| t.0).min().unwrap();
    let min_y = raw.iter().map(|t| t.1).min().unwrap();
    raw.into_iter()
        .map(|(x, y, c)| ((x - min_x) as usize, (y - min_y) as usize, c))
        .collect()
}

struct Schedule {
    nu: usize,
    w: usize,
    h: usize,
    gw: usize,
    gh: usize,
    gsize: usize,
    last_col0_idx: usize,
    // Per idx: (cell, coeff) for cells finalized at idx
    final_p: Vec<Vec<(usize, i16)>>,
    final_q: Vec<Vec<(usize, i16)>>,
    // Per idx: (cell, coeff, rem_min_after, rem_max_after) for non-final cells touched at idx
    nonfinal_p: Vec<Vec<(usize, i16, i16, i16)>>,
    nonfinal_q: Vec<Vec<(usize, i16, i16, i16)>>,
}

fn build_schedule(v_pts: &[(usize, usize, i16)], w: usize, h: usize, umax: i16) -> Schedule {
    let w_v = v_pts.iter().map(|t| t.0).max().unwrap();
    let h_v = v_pts.iter().map(|t| t.1).max().unwrap();
    let v_star: Vec<(usize, usize, i16)> = v_pts
        .iter()
        .map(|&(vx, vy, c)| (w_v - vx, h_v - vy, c))
        .collect();

    let gw = w + w_v + 1;
    let gh = h + h_v + 1;
    let gsize = gw * gh;
    assert!(gsize <= MAX_GRID, "Grid size {} exceeds MAX_GRID {}", gsize, MAX_GRID);

    let nu = (w + 1) * (h + 1);
    let last_col0_idx = h * (w + 1);

    let build_side = |pts: &[(usize, usize, i16)]| -> (
        Vec<Vec<(usize, i16)>>,
        Vec<Vec<(usize, i16, i16, i16)>>,
    ) {
        let mut contribs: Vec<Vec<(usize, i16)>> = vec![Vec::new(); gsize];
        for uy in 0..=h {
            for ux in 0..=w {
                let idx = uy * (w + 1) + ux;
                for &(vx, vy, c) in pts {
                    let cell = (uy + vy) * gw + (ux + vx);
                    contribs[cell].push((idx, c));
                }
            }
        }
        let mut fin = vec![Vec::new(); nu];
        let mut nonfin = vec![Vec::new(); nu];
        for (cell, list) in contribs.into_iter().enumerate() {
            if list.is_empty() {
                continue;
            }
            // list is sorted by idx increasing since uy, ux iterate in order
            let last_idx = list.last().unwrap().0;
            let mut suffix_abs: i16 = 0;
            // Walk backward to compute remaining bounds after each idx
            let mut bounds = vec![(0i16, 0i16); list.len()];
            for pos in (0..list.len()).rev() {
                bounds[pos] = (-suffix_abs * umax, suffix_abs * umax);
                suffix_abs += list[pos].1.abs();
            }
            for (pos, &(idx, c)) in list.iter().enumerate() {
                if idx == last_idx {
                    fin[idx].push((cell, c));
                } else {
                    let (rmin, rmax) = bounds[pos];
                    nonfin[idx].push((cell, c, rmin, rmax));
                }
            }
        }
        (fin, nonfin)
    };

    let (final_p, nonfinal_p) = build_side(v_pts);
    let (final_q, nonfinal_q) = build_side(&v_star);

    Schedule {
        nu,
        w,
        h,
        gw,
        gh,
        gsize,
        last_col0_idx,
        final_p,
        final_q,
        nonfinal_p,
        nonfinal_q,
    }
}

#[derive(Clone)]
struct DfsState {
    idx: usize,
    p_grid: [i16; MAX_GRID],
    q_grid: [i16; MAX_GRID],
    p_cnt: usize,
    q_cnt: usize,
    row0_nz: bool,
    col0_nz: bool,
}

fn tr_canon(pts: &[[i32; 2]]) -> Vec<[i32; 2]> {
    let m0 = pts.iter().map(|p| p[0]).min().unwrap();
    let m1 = pts.iter().map(|p| p[1]).min().unwrap();
    let mut out: Vec<[i32; 2]> = pts.iter().map(|p| [p[0] - m0, p[1] - m1]).collect();
    out.sort_unstable();
    out
}

fn mirror_pts(pts: &[[i32; 2]]) -> Vec<[i32; 2]> {
    let inv: Vec<[i32; 2]> = pts.iter().map(|p| [-p[0], -p[1]]).collect();
    tr_canon(&inv)
}

fn rank_2d(pts: &[[i32; 2]]) -> usize {
    if pts.len() < 2 {
        return 0;
    }
    let p0 = pts[0];
    let mut v0: Option<[i32; 2]> = None;
    for &p in &pts[1..] {
        let d = [p[0] - p0[0], p[1] - p0[1]];
        if d == [0, 0] {
            continue;
        }
        match v0 {
            None => v0 = Some(d),
            Some(a) => {
                if a[0] * d[1] - a[1] * d[0] != 0 {
                    return 2;
                }
            }
        }
    }
    if v0.is_some() { 1 } else { 0 }
}

fn imset_2d(pts: &[[i32; 2]]) -> Vec<([i32; 2], usize)> {
    let mut map: HashMap<[i32; 2], usize> = HashMap::new();
    for i in 0..pts.len() {
        for j in (i + 1)..pts.len() {
            let mut dv = [pts[j][0] - pts[i][0], pts[j][1] - pts[i][1]];
            if dv[1] < 0 || (dv[1] == 0 && dv[0] < 0) {
                dv = [-dv[0], -dv[1]];
            }
            *map.entry(dv).or_insert(0) += 1;
        }
    }
    let mut out: Vec<([i32; 2], usize)> = map.into_iter().collect();
    out.sort_unstable();
    out
}

fn extract_pts(grid: &[i16], gw: usize, gsize: usize) -> Vec<[i32; 2]> {
    let mut pts = Vec::new();
    for c in 0..gsize {
        if grid[c] == 1 {
            pts.push([(c % gw) as i32, (c / gw) as i32]);
        }
    }
    pts
}

fn dfs_solve(
    sched: &Schedule,
    k: usize,
    umax: i16,
    st: &mut DfsState,
    stop_idx: Option<usize>,
    frontier: &mut Vec<DfsState>,
    hits: &mut Vec<(Vec<[i32; 2]>, Vec<[i32; 2]>)>,
) {
    let idx = st.idx;
    if let Some(lim) = stop_idx {
        if idx >= lim {
            frontier.push(st.clone());
            return;
        }
    }
    if idx == sched.nu {
        if st.p_cnt != k || st.q_cnt != k || !st.row0_nz || !st.col0_nz {
            return;
        }
        let p = extract_pts(&st.p_grid, sched.gw, sched.gsize);
        let q = extract_pts(&st.q_grid, sched.gw, sched.gsize);
        if p.len() != k || q.len() != k {
            return;
        }
        if rank_2d(&p) < 2 || rank_2d(&q) < 2 {
            return;
        }
        let pc = tr_canon(&p);
        let qc = tr_canon(&q);
        if pc == qc || mirror_pts(&pc) == qc {
            return;
        }
        debug_assert_eq!(imset_2d(&p), imset_2d(&q), "non-homometric pair generated!");
        hits.push((p, q));
        return;
    }

    let ux = idx % (sched.w + 1);
    let fin_p = &sched.final_p[idx];
    let fin_q = &sched.final_q[idx];
    let nfin_p = &sched.nonfinal_p[idx];
    let nfin_q = &sched.nonfinal_q[idx];

    for u_val in -umax..=umax {
        let next_row0_nz = st.row0_nz || (idx <= sched.w && u_val != 0);
        if idx == sched.w && !next_row0_nz {
            continue;
        }
        let next_col0_nz = st.col0_nz || (ux == 0 && u_val != 0);
        if idx == sched.last_col0_idx && !next_col0_nz {
            continue;
        }

        // Check finalized P cells
        let mut dp = 0usize;
        let mut ok = true;
        for &(c, vc) in fin_p {
            let nv = st.p_grid[c] + u_val * vc;
            if nv != 0 && nv != 1 {
                ok = false;
                break;
            }
            dp += nv as usize;
        }
        if !ok || st.p_cnt + dp > k {
            continue;
        }

        // Check finalized Q cells
        let mut dq = 0usize;
        for &(c, vc) in fin_q {
            let nv = st.q_grid[c] + u_val * vc;
            if nv != 0 && nv != 1 {
                ok = false;
                break;
            }
            dq += nv as usize;
        }
        if !ok || st.q_cnt + dq > k {
            continue;
        }

        // Check non-finalized P & Q bounds
        for &(c, vc, rmin, rmax) in nfin_p {
            let nv = st.p_grid[c] + u_val * vc;
            if nv + rmax < 0 || nv + rmin > 1 {
                ok = false;
                break;
            }
        }
        if !ok {
            continue;
        }
        for &(c, vc, rmin, rmax) in nfin_q {
            let nv = st.q_grid[c] + u_val * vc;
            if nv + rmax < 0 || nv + rmin > 1 {
                ok = false;
                break;
            }
        }
        if !ok {
            continue;
        }

        // Apply mutations
        if u_val != 0 {
            for &(c, vc) in fin_p {
                st.p_grid[c] += u_val * vc;
            }
            for &(c, vc, _, _) in nfin_p {
                st.p_grid[c] += u_val * vc;
            }
            for &(c, vc) in fin_q {
                st.q_grid[c] += u_val * vc;
            }
            for &(c, vc, _, _) in nfin_q {
                st.q_grid[c] += u_val * vc;
            }
        }
        let old_p_cnt = st.p_cnt;
        let old_q_cnt = st.q_cnt;
        let old_row0 = st.row0_nz;
        let old_col0 = st.col0_nz;
        st.p_cnt += dp;
        st.q_cnt += dq;
        st.row0_nz = next_row0_nz;
        st.col0_nz = next_col0_nz;
        st.idx = idx + 1;

        dfs_solve(sched, k, umax, st, stop_idx, frontier, hits);

        st.idx = idx;
        st.p_cnt = old_p_cnt;
        st.q_cnt = old_q_cnt;
        st.row0_nz = old_row0;
        st.col0_nz = old_col0;
        if u_val != 0 {
            for &(c, vc) in fin_p {
                st.p_grid[c] -= u_val * vc;
            }
            for &(c, vc, _, _) in nfin_p {
                st.p_grid[c] -= u_val * vc;
            }
            for &(c, vc) in fin_q {
                st.q_grid[c] -= u_val * vc;
            }
            for &(c, vc, _, _) in nfin_q {
                st.q_grid[c] -= u_val * vc;
            }
        }
    }
}

fn run_job(job: &Job) -> Vec<(Vec<[i32; 2]>, Vec<[i32; 2]>)> {
    let sched = build_schedule(&job.v_pts, job.w, job.h, job.umax);
    let mut init = DfsState {
        idx: 0,
        p_grid: [0; MAX_GRID],
        q_grid: [0; MAX_GRID],
        p_cnt: 0,
        q_cnt: 0,
        row0_nz: false,
        col0_nz: false,
    };

    // Expand incrementally to build a parallel frontier of >= 2000 states
    let mut frontier = vec![init.clone()];
    let mut depth = 0usize;
    let mut raw_hits: Vec<(Vec<[i32; 2]>, Vec<[i32; 2]>)> = Vec::new();

    while !frontier.is_empty() && frontier.len() < 2048 && depth < sched.nu {
        let next_depth = (depth + 2).min(sched.nu);
        let mut next_frontier = Vec::new();
        for mut st in frontier {
            dfs_solve(&sched, job.k, job.umax, &mut st, Some(next_depth), &mut next_frontier, &mut raw_hits);
        }
        frontier = next_frontier;
        depth = next_depth;
    }

    if !frontier.is_empty() {
        let par_hits: Vec<Vec<(Vec<[i32; 2]>, Vec<[i32; 2]>)>> = frontier
            .into_par_iter()
            .map(|mut st| {
                let mut local = Vec::new();
                let mut dummy = Vec::new();
                dfs_solve(&sched, job.k, job.umax, &mut st, None, &mut dummy, &mut local);
                local
            })
            .collect();
        for mut h in par_hits {
            raw_hits.append(&mut h);
        }
    }

    // Deduplicate up to translation, mirror of either set, and P <-> Q swap
    let mut seen: HashSet<(Vec<[i32; 2]>, Vec<[i32; 2]>)> = HashSet::new();
    let mut unique = Vec::new();
    for (p, q) in raw_hits {
        let pc = tr_canon(&p);
        let pm = mirror_pts(&pc);
        let qc = tr_canon(&q);
        let qm = mirror_pts(&qc);
        let key = [
            (pc.clone(), qc.clone()),
            (pc.clone(), qm.clone()),
            (pm.clone(), qc.clone()),
            (pm.clone(), qm.clone()),
            (qc.clone(), pc.clone()),
            (qc.clone(), pm.clone()),
            (qm.clone(), pc.clone()),
            (qm.clone(), pm.clone()),
        ]
        .into_iter()
        .min()
        .unwrap();
        if seen.insert(key) {
            unique.push((p, q));
        }
    }
    unique
}

fn main() {
    let args: Vec<String> = std::env::args().collect();
    let mut k: usize = 9;
    let mut v_spec: Option<String> = None;
    let mut w: usize = 4;
    let mut h: usize = 4;
    let mut umax: i16 = 1;
    let mut threads: usize = 0;
    let mut out_path: Option<String> = None;
    let mut batch_file: Option<String> = None;

    let mut i = 1;
    while i < args.len() {
        match args[i].as_str() {
            "--k" => { i += 1; k = args[i].parse().unwrap(); }
            "--v" => { i += 1; v_spec = Some(args[i].clone()); }
            "--w" => { i += 1; w = args[i].parse().unwrap(); }
            "--h" => { i += 1; h = args[i].parse().unwrap(); }
            "--umax" => { i += 1; umax = args[i].parse().unwrap(); }
            "--threads" => { i += 1; threads = args[i].parse().unwrap(); }
            "--out" => { i += 1; out_path = Some(args[i].clone()); }
            "--batch-file" => { i += 1; batch_file = Some(args[i].clone()); }
            other => { eprintln!("Unknown arg: {}", other); std::process::exit(1); }
        }
        i += 1;
    }

    if threads > 0 {
        rayon::ThreadPoolBuilder::new().num_threads(threads).build_global().unwrap();
    }

    let mut jobs: Vec<(Job, String)> = Vec::new();
    if let Some(bf) = batch_file {
        let f = BufReader::new(File::open(bf).expect("open batch file"));
        for line in f.lines() {
            let l = line.unwrap();
            let s = l.trim();
            if s.is_empty() || s.starts_with('#') {
                continue;
            }
            let parts: Vec<&str> = s.split('|').collect();
            assert_eq!(parts.len(), 6, "bad batch line: {}", s);
            let job = Job {
                name: parts[0].to_string(),
                k: parts[1].parse().unwrap(),
                v_pts: parse_v(parts[2]),
                w: parts[3].parse().unwrap(),
                h: parts[4].parse().unwrap(),
                umax: parts[5].parse().unwrap(),
            };
            jobs.push((job, parts[2].to_string()));
        }
    } else if let Some(vs) = v_spec {
        let job = Job {
            name: "single".to_string(),
            k,
            v_pts: parse_v(&vs),
            w,
            h,
            umax,
        };
        jobs.push((job, vs));
    } else {
        eprintln!("Need --v or --batch-file");
        std::process::exit(1);
    }

    let mut writer: Option<BufWriter<File>> = out_path.as_ref().map(|p| {
        BufWriter::new(File::create(p).expect("create output file"))
    });

    let t_all = Instant::now();
    let mut total_hits = 0usize;
    for (job, raw_v) in jobs {
        let tj = Instant::now();
        let hits = run_job(&job);
        let nh = hits.len();
        total_hits += nh;
        if let Some(ref mut wtr) = writer {
            for (p, q) in hits {
                writeln!(
                    wtr,
                    "{{\"job\":\"{}\",\"k\":{},\"V\":\"{}\",\"W\":{},\"H\":{},\"umax\":{},\"P\":{:?},\"Q\":{:?}}}",
                    job.name, job.k, raw_v, job.w, job.h, job.umax, p, q
                ).unwrap();
            }
            wtr.flush().unwrap();
        }
        eprintln!(
            "job={:<22} k={} box={}x{} umax={} V=[{}] -> {:4} hits in {:.2} s",
            job.name, job.k, job.w, job.h, job.umax, raw_v, nh, tj.elapsed().as_secs_f64()
        );
    }
    eprintln!("ALL DONE: {} unique hits in {:.2} s", total_hits, t_all.elapsed().as_secs_f64());
}
