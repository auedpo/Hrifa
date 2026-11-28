# Two-Row 9-Note Z-Pairs: Algebraic Bounds & Classification (§6.4)

This note records the exact structural theorems and exhaustive checks for two-row 9-note Z-pairs
$P(x, y) = A(x) + y B(x)$, $Q(x, y) = C(x) + y D(x)$ in $\mathbb{Z} \times \{0, 1\}$,
from `tworow_theory.py`, `tworow-rs`, `s64_walks.py`, and `s64_extended.py`.

---

## 0. Setup: Palindromic vs. Coupled Two-Row Pairs

Expanding $P(x, y) P^*(x, y) = Q(x, y) Q^*(x, y)$ by powers of $y$ (up to $Q \leftrightarrow -Q$,
which keeps $|A| = |C|$, $|B| = |D|$ when $|A| < |B|$) gives:
$$A(x) A^*(x) + B(x) B^*(x) = C(x) C^*(x) + D(x) D^*(x), \qquad A^*(x) B(x) = C^*(x) D(x).$$

A two-row pair is **palindromic** when $Q$ comes from independently mirroring/shifting the rows of $P$
(equivalently, $A^*(x) B(x)$ is palindromic). By unique factorization in $\mathbb{Z}[x]$:
$$A(x) = S_A(x) F(x), \qquad B(x) = S_B(x) F(x),$$
where $F(x) = \gcd(A, B)$ is **non-palindromic** (otherwise $Q$ is a translate/mirror of $P$) and
$S_A, S_B \in \mathbb{Z}[x]$ are **palindromic** ($S^*(x) = \pm x^d S(x)$).

Across all 11 known two-row 2-D shapes ($k=7$: `type 19`; $k=8$: `type 94`, `s1`, `c3`; $k=9$:
`#69`, `#70`, `F35`, `F54`, `F80`, `F56`, `F57`), **every single shape is palindromic** (`theory.log.txt`).
Exhaustive search via `tworow-rs` up to span $L \le 24$ confirms **zero** genuine 2-D coupled
shapes at $k = 9, L \le 24$ (all 264 coupled pairs found are specializations of the 3-D shape `#23`).

---

## 1. Splits $(1, 8)$ and $(2, 7)$ Are Empty for All Palindromic Two-Row Pairs

Evaluating $A = S_A F$, $B = S_B F$ at $x = 1$ gives $|A| = S_A(1) F(1)$ and $|B| = S_B(1) F(1)$.
- If $|A| = 1$, $A(x) = 1$, which is palindromic (trivial).
- If $|A| = 2$, $A(x) = 1 + x^d$, which is palindromic and cannot have a non-palindromic divisor $F(x)$:
  every irreducible factor of $1 + x^d$ is a cyclotomic polynomial $\Phi_n(x)$, and every $\Phi_n$ ($n \ge 2$)
  is palindromic while $\Phi_1(x) = x - 1$ cannot divide $A$ since $A(1) = 2 \ne 0$.

Therefore, splits $(1, 8)$ and $(2, 7)$ admit **zero** non-trivial palindromic 9-note pairs at **any** span $L$.

---

## 2. Master Tail Lemma

**Lemma.** Let $A \subset \mathbb{Z}_{\ge 0}$ be finite, $p \ge 1$, and suppose
$$(x^p - 1) A(x) = R_1(x) + R_2(x),$$
where $\deg(R_1) \le N$, every nonzero term of $R_2$ has degree $\ge N + 1$, and $R_1(1) = 0$.
Set $A_1 = A \cap [0, N]$. Then
$$(x^p - 1) A_1(x) = R_1(x) \quad \text{identically.}$$

*Proof.* Write $A = A_1 + A_2$ with $A_2 = A \cap [N + 1, \infty)$. Since both $(x^p - 1) A_2$ and $R_2$
are supported on degrees $\ge N + 1$, truncating the identity to degrees $\le N$ gives
$[(x^p - 1) A_1]_{\le N} = R_1$. Hence $(x^p - 1) A_1 = R_1 + T$, where $T = [(x^p - 1) A_1]_{> N} = [x^p A_1]_{> N}$.
Because $-A_1$ has degree $\le N$, every coefficient of $T$ comes solely from $+x^p A_1$ and is
non-negative. Evaluating at $x = 1$ gives $0 = 0 + T(1)$, forcing $T \equiv 0$. $\square$

---

## 3. Exact Bounds for $(x^5 - 1) A(x) = (x - 1)(1 + x^a)(1 + x^b) B(x)$

Assume $1 \le a < b$ are arbitrary positive integers, $A, B \subset \mathbb{Z}_{\ge 0}$ with
$0 \in A, 0 \in B$, $|A| = 4$, $|B| = 5$, and **$A, B$ not both palindromic** (excluding the trivial $F = 1$ family).

### 3.1. $a \in \{1, 2\}$
Since $A, B$ are not both palindromic, $B \ne \{0, 1, 2, 3, 4\} = \Phi_5$ (otherwise $A = (1+x^a)(1+x^b)$
and both are palindromic). Thus $B$ has a proper contiguous bottom run $B_1 = \{0, \dots, m\}$
($1 \le |B_1| \le 4$) with $N = m + 1 \notin B$.

If $a > N$, then $R_1 = (x - 1) B_1$ has $\deg(R_1) = N$ and $R_1(1) = 0$, while
$R_2 = (x - 1)(B \setminus B_1) + (x - 1)(x^a + x^b + x^{a+b}) B$ has all terms in degree $\ge N + 1$.
By the Master Tail Lemma, $(x^5 - 1) A_1 = (x - 1) B_1$, i.e. $\Phi_5 A_1 = B_1$, so $5 |A_1| = |B_1| \in \{1,2,3,4\}$,
impossible. Hence $a \le |B_1|$. By reversal symmetry on the disjoint top run $B_{\text{top}}$,
$a \le |B_{\text{top}}|$ as well, so
$$a \le \min(|B_1|, |B_{\text{top}}|) \le \lfloor 5/2 \rfloor = 2.$$

### 3.2. Bound on $b$
- **Case 2a ($B$ has a consecutive gap $\ge a + 2$):**
  Let $B_1 \subsetneq B$ be the bottom cluster before the first gap $\ge a + 2$ ($1 \le |B_1| \le 4$,
  all internal gaps of $B_1$ are $\le a + 1$, and $\min(B \setminus B_1) \ge \max(B_1) + a + 2$).
  Set $N = \max(B_1) + a + 1$. If $b > N$, write $R_1 = (x - 1)(1 + x^a) B_1$ ($\deg R_1 = N$, $R_1(1) = 0$)
  and $R_2 = (x - 1)(1 + x^a)(B \setminus B_1) + x^b(x - 1)(1 + x^a) B$ (every term $\ge N + 1$).
  The Master Tail Lemma gives $\Phi_5 A_1 = (1 + x^a) B_1 \implies 5|A_1| = 2|B_1| \in \{2,4,6,8\}$, impossible.
  Thus $b \le \max(B_1) + a + 1 \le |B_1|(a + 1)$. By reversal symmetry on the disjoint top cluster
  $B_{\text{top}}$, $b \le \min(|B_1|, |B_{\text{top}}|)(a + 1) \le 2(a + 1)$ ($b \le 4$ for $a=1$, $b \le 6$ for $a=2$).

- **Case 2b ($B$ has no gap $\ge a + 2$):**
  Then $\max(B) \le 4(a + 1)$. Set $N = \max(B) + a + 1$. If $b > N$, then $R_1 = (x - 1)(1 + x^a) B$
  has $\deg(R_1) = N$ and $R_2 = x^b R_1$ starts at $\ge N + 1$. The Master Tail Lemma gives
  $(x^5 - 1) A_1 = (x - 1)(1 + x^a) B \implies 5|A_1| = 10 \implies |A_1| = 2$, so $A_1(x) = 1 + x^u$ is palindromic.
  Subtracting $(x^5 - 1) A_1 = R_1$ from $(x^5 - 1) A = (1 + x^b) R_1$ leaves $(x^5 - 1) A_2 = x^b (x^5 - 1) A_1$,
  so $A = (1 + x^b)(1 + x^u)$ is palindromic, and $B = \Phi_5 (1 + x^u) / (1 + x^a)$ is also palindromic,
  contradicting non-triviality.
  Thus $b \le \max(B) + a + 1 \le 5(a + 1)$ ($b \le 10$ for $a=1$, $b \le 15$ for $a=2$).

### 3.3. Span Bound on $L$
If $B$ had a consecutive gap $\ge a + b + 2$, splitting $B = B_1 \sqcup B_2$ ($1 \le |B_1| \le 4$,
$\min(B_2) \ge \max(B_1) + a + b + 2$), applying the Master Tail Lemma at $N = \max(B_1) + a + b + 1$
would give $\Phi_5 A_1 = (1 + x^a)(1 + x^b) B_1 \implies 5 |A_1| = 4 |B_1|$, impossible since $\gcd(4, 5) = 1$.
Hence every gap in $B$ is $\le a + b + 1$:
$$\max(B) \le 4(a + b + 1), \qquad \max(A) = \max(B) + a + b - 4 \le 5(a + b).$$

### 3.4. Exhaustive Verification (`s64_extended.py`)
Only **22 integer pairs** satisfy $a \in \{1, 2\}$, $a < b \le 5(a + 1)$. Exact lowest-exponent backtracking
across all 22 pairs (with no span cap) plus BFS of all $1 - x^d + x^{2d}$ lifts on $B$ and $A$
(`tables/shapes9/s6/s64_extended.log.txt`, 0.45 s) yields:
- $(a=1, b=2)$: 8 non-trivial base solutions = **`#69`, `#70`, `F35`, `F54`** (plus mirrors), max span 12;
  4 lifts = **`F56`** (from `#69` via $1 - x^3 + x^6$) and **`F57`** (from `F35` via $1 - x^4 + x^8$), max span 19.
- $(a=1, b=4)$: 2 non-trivial base solutions = **`F80`** (and mirror), span 12; 0 lifts.
- All remaining **20 pairs**: 0 non-trivial solutions, 0 lifts.

---

## 4. Elimination of $S_B = \Phi_{5^k}$ for $k \ge 2$

Suppose $B(x) = \Phi_{5^k}(x) F(x)$ and $A(x) = S_A(x) F(x)$ with $k \ge 2$, $|A| = 4$, $|B| = 5$,
$S_A$ palindromic with $S_A(1) = 4$, and $F$ non-palindromic. Let $m = 5^{k-1} \ge 5$.

1. **Order of $x = 1$ in $\mathbb{F}_5[x]$:**
   For any 5-term 0/1 polynomial $B(x) = \sum_{j=0}^4 x^{b_j}$ ($0 = b_0 < b_1 < \dots < b_4$),
   factor out the largest power $5^r$ dividing all $b_j$: $b_j = 5^r \tilde{b}_j$. Then
   $B(x) \equiv \tilde{B}(x)^{5^r} \pmod 5$ where not all $\tilde{b}_j$ are divisible by $5$.
   Writing $x = 1 + t$ in $\mathbb{F}_5[t] / (t^5)$, $(1 + t)^{\tilde{b}_j} \equiv (1 + t)^{\tilde{b}_j \bmod 5}$.
   Because $\{ (1+t)^0, \dots, (1+t)^4 \}$ is a basis of $\mathbb{F}_5[t]/(t^5)$ and not all
   $\tilde{b}_j \equiv 0 \pmod 5$, $\tilde{B}(1 + t) \equiv 0 \pmod{t^4}$ occurs **only** when
   $\{\tilde{b}_j \bmod 5\} = \{0, 1, 2, 3, 4\}$, in which case
   $\sum_{j=0}^4 (1 + t)^j \equiv t^4 \pmod{5, t^5}$.
   Hence the multiplicity $v_5(B)$ of $x = 1$ in $B(x) \in \mathbb{F}_5[x]$ satisfies
   $$v_5(B) = 4 \cdot 5^r \quad \text{or} \quad v_5(B) \le 3 \cdot 5^r.$$

2. **Frobenius reduction of $\Phi_{5^k}(x) A(x) = S_A(x) B(x)$:**
   In $\mathbb{F}_5[x]$, $\Phi_{5^k}(x) \equiv (x - 1)^{4 m}$. Since $S_A(1) = 4 \not\equiv 0 \pmod 5$,
   $v_5(S_A) = 0$ (regardless of any signs or terms in $S_A$). Therefore
   $$v_5(B) = 4 m + v_5(A) \ge 4 \cdot 5^{k-1}.$$
   Whether $v_5(B) = 4 \cdot 5^r$ or $v_5(B) \le 3 \cdot 5^r$, this forces $r \ge k - 1$.
   Thus $m = 5^{k-1}$ divides **every** exponent of $B(x)$: $B(x) = B_0(x^m)$.

3. **Residue splitting for $S_A(x) = (1 + x^a)(1 + x^b)$:**
   Grouping $A(x) = \sum_{j=0}^{m-1} x^j A_j(x^m)$ and $S_A(x) = \sum_{j=0}^{m-1} x^j S_j(x^m)$
   in $\Phi_5(x^m) A(x) = S_A(x) B_0(x^m)$ gives, for each residue $j \bmod m$ ($y = x^m$):
   $$\Phi_5(y) A_j(y) = S_j(y) B_0(y), \qquad A_j(1) = S_j(1).$$
   - If $a \equiv b \equiv 0 \pmod m$, then $A(x) = A_0(x^m)$ too: the pair is a non-primitive $x \mapsto x^m$
     rescaling of a $k = 1$ solution.
   - If any residue $j$ has $S_j(y)$ a single monomial, then $A_j(1) = 1$ (a monomial), forcing
     $B_0(y) = \Phi_5(y)$ (palindromic $\implies$ trivial).
   - Otherwise, the 4 terms $\{0, a, b, a+b\}$ must pair up $2 + 2 \pmod m$. Since $m$ is odd, this
     forces $a \equiv 0$ (or $b \equiv 0$) mod $m$, reducing to $\Phi_5(y) A_0(y) = (1 + y^{a/m}) B_0(y)$
     with $|A_0| = 2, |B_0| = 5$. Since $|A_0| = 2$, $A_0(y) = 1 + y^u$ is palindromic, so
     $B_0(y) = \Phi_5(y)(1 + y^u)/(1 + y^{a/m})$ is a quotient of palindromic polynomials and hence
     palindromic (trivial).

Hence **no** primitive 2-D shape exists with $S_A = (1+x^a)(1+x^b)$ and $S_B = \Phi_{5^k}$ ($k \ge 2$).

---

## 5. Termination of Alternating Lifts $M_m(t) = (1 + t^m)/(1 + t)$

To preserve $|B| = 5$ with 0/1 coefficients under $B \mapsto B \cdot (1 - x^d + x^{2d})$, all 5 negative
terms of $-x^d B$ must cancel against $+B$ and $+x^{2d} B$, requiring every point of $B$ to have a
neighbor in $B$ at distance $d$.
- Only `#69` ($d = 3 \implies$ `F56`) and `F35` ($d = 4 \implies$ `F57`) satisfy this among the 5 base shapes.
- Both decompose into a $2$-point plus $3$-point chain at step $d$: $1 + t^r(1 + t + t^2)$ ($t = x^d$).
- Multiplying by $M_m(t) = 1 - t + t^2 - \dots + t^{m-1}$ for $m = 3$ yields $(1 + t + t^2)(1 - t + t^2) = 1 + t^2 + t^4$ (0/1).
- For any odd $m \ge 5$, the $t^3$ coefficient of $(1 + t + t^2) M_m(t)$ is $1 - 1 - 1 = -1$ (not 0/1).
Thus the `F56`/`F57` lift chain terminates strictly at $m = 3$.

---

## 6. Status Map of Two-Row $k = 9$ Shapes

| Class / Slice | Status | Evidence / Reference |
| --- | --- | --- |
| Splits $(1, 8)$ and $(2, 7)$, palindromic | **Proven empty** ($\forall L$) | Section 1 |
| Split $(4, 5)$, $S_A = (1+x^a)(1+x^b)$, $S_B = \Phi_5$ | **Proven complete** ($\forall L$): `#69`, `#70`, `F35`, `F54`, `F80` | Section 3 + `s64_extended.py` |
| Split $(4, 5)$, $S_A = (1+x^a)(1+x^b)$, $S_B = \Phi_{5^k}$ ($k \ge 2$) | **Proven empty** (primitive, $\forall L$) | Section 4 |
| $M_m(t)$ lifts of `#69`, `F35` | **Proven terminates at $m=3$**: `F56`, `F57` | Section 5 + `s64_extended.py` |
| Split $(3, 6)$, $S_A = \Phi_3$, $S_B = (1+x^a)\Phi_9$ ($1 \le a \le 8$) | **Proven empty** (nontrivial) | `s64_extended.py` (`early_zero=0`) |
| Arbitrary signed weight-1 cofactors $C_A, C_B$ | **Open** (0 new for $L \le 24$) | `tworow-rs` ($L \le 24$) |
| Non-palindromic `"coupled"` two-row pairs | **Open** (0 new 2-D for $L \le 24$) | `tworow-rs` ($L \le 24$) |
