# Two-Row 9-Note Z-Pairs: Algebraic Bounds & Classification (§6.4)

This note records the exact structural theorems and exhaustive checks for two-row 9-note Z-pairs
$P(x, y) = A(x) + y B(x)$, $Q(x, y) = C(x) + y D(x)$ in $\mathbb{Z} \times \{0, 1\}$,
from `tworow_theory.py`, `tworow-rs`, `s64_walks.py`, `s64_extended.py`, `s64_trackA.py`, and `facpair-rs`.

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
Exhaustive search via `tworow-rs` up to span $L \le 24$ found **zero** genuine 2-D coupled
shapes at $k = 9, L \le 24$ (all 264 coupled pairs found are specializations of the 3-D shape `#23`),
and Section 6 proves this holds for **all** spans $L$.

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

### 3.5. Theorem C: Exact Palindromic Divisor of Any Non-Palindromic 4-Note Set

In split $(4, 5)$, the powers-of-2 structure of $S_A$ is **forced**, not an ad-hoc assumption:

**Theorem C.** Let $A(x) = 1 + x^{a_1} + x^{a_2} + x^{a_3}$ ($0 < a_1 < a_2 < a_3$) be any
non-palindromic 4-note 0/1 polynomial ($a_1 + a_2 \ne a_3$). Without loss of generality (reversing
$A$ if needed) take $d = a_3 - a_1 - a_2 > 0$. Then:
1. $A(x) - A^*(x) = x^{a_1}(1 + x^{a_2 - a_1})(1 - x^d)$, so every root of $G(x) = \gcd(A, A^*)$
   in $\mathbb{Z}[x]$ is a root of unity, and $G(x)$ is a product of cyclotomic polynomials $\Phi_n(x)$.
2. $G(x)$ is square-free and equals
   $$G(x) = \operatorname{lcm}\big\{\, 1 + x^{\gcd(p, q)} \;:\; (p, q) \in \{(a_1, a_3 - a_2),\; (a_2, a_3 - a_1),\; (a_3, a_2 - a_1)\} \text{ with } v_2(p) = v_2(q) \,\big\}.$$
3. Consequently, whenever $G(1) = 4$ (as required when $S_B(1) = 5$ is odd so $G = S_A C_A$ with
   $S_A(1) = 4, C_A(1) = 1$), $G$ has **exact** prime-power part
   $$S_A(x) = (1 + x^{2^{r_1}})(1 + x^{2^{r_2}}) \qquad (0 \le r_1 < r_2),$$
   and any remaining cyclotomic factors of $C_A(x)$ must be distinct odd-index $\Phi_{2^{r+1} d}(x)$
   with $r \in \{r_1, r_2\}$ and $d \ge 3$ odd.

*Proof sketch.*
- Subtracting $A^*(x) = 1 + x^{a_3 - a_2} + x^{a_3 - a_1} + x^{a_3}$ gives
  $(x^{a_1} + x^{a_2}) - (x^{a_3 - a_2} + x^{a_3 - a_1}) = x^{a_1}(1 + x^{a_2 - a_1})(1 - x^{a_3 - a_1 - a_2})$.
  Every common root $\zeta$ of $A$ and $A^*$ satisfies $\zeta^{a_2 - a_1} = -1$ or $\zeta^d = 1$, so $|\zeta| = 1$.
- Four points on the unit circle sum to zero iff they form two antipodal pairs $\{1, -1\}$ and
  $\{z, -z\}$; hence any primitive $n$-th root of unity dividing $A$ has $n = 2m$ even ($\Phi_{2m} \mid A \iff (1 + x^m) \mid A$),
  forcing one of the three antipodal pairings $(1 + \zeta^{p} = 0,\, \zeta^{q_1} + \zeta^{q_2} = 0)$, i.e.
  $(p, q) \in \{(a_1, a_3 - a_2), (a_2, a_3 - a_1), (a_3, a_2 - a_1)\}$ with $v_2(p) = v_2(q)$ and
  $2m \mid 2\gcd(p, q)$ (while avoiding $2m \mid \gcd(p, q)$).
- Differentiating at a multiple root $\zeta$: $\zeta A'(\zeta) = a_1 \zeta^{a_1} + a_2 \zeta^{a_2} + a_3 \zeta^{a_3} = 0$
  together with $1 + \zeta^{a_1} + \zeta^{a_2} + \zeta^{a_3} = 0$ forces the two antipodal phases to be
  collinear ($z \in \{\pm 1\}$), yielding $a_1 + a_2 = a_3$, contradicting non-palindromicity.
  Hence $G$ is square-free.
- Because $1 + x^{2^r d} = \prod_{u \mid d} \Phi_{2^{r+1} u}(x)$ ($d$ odd), each prime-power cyclotomic
  factor $\Phi_{2^{r+1}}(x) = 1 + x^{2^r}$ evaluates to $2$ at $x = 1$, while $\Phi_{2^{r+1} u}(1) = 1$
  for $u \ge 3$ odd. Thus $G(1) = 4$ holds iff exactly two distinct 2-adic valuations $r_1 < r_2$ occur. $\square$

*Empirical check (`s64_trackA.py`):* Exhaustively verified across all **1,892** non-palindromic
4-note 0/1 sets with $a_3 \le 24$ (including 248 with $G(1) = 4$): **0 failures** (1.33 s).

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

## 5b. Theorem D (Trinomial GCD & Split $(3, 6)$) and Track A Edge-Slice Checks

**Theorem D (Trinomial GCD and Split $(3, 6)$ $\Phi_6$ Elimination).**
1. For any non-palindromic 3-term 0/1 polynomial $A(x) = 1 + x^u + x^v$ ($0 < u < v$, $2u \ne v$)
   with $g = \gcd(u, v)$,
   $$A(x) - A^*(x) = x^{\min(u, v-u)}\big(1 - x^{|v - 2u|}\big),$$
   so every common root lies on the unit circle. Three unit complex numbers sum to $0$ iff they form
   a regular triangle $\{1, \omega, \omega^2\}$, so
   $$\gcd(A, A^*) = \begin{cases} 1 + x^g + x^{2g}, & \{u/g,\; v/g\} \equiv \{1, 2\} \pmod 3, \\ 1, & \text{otherwise.} \end{cases}$$
2. In split $(3, 6)$, $S_A(x) = \Phi_6(x) = 1 - x + x^2$, $S_B(x) = 1 + x^a$ yields **zero** non-trivial
   solutions for all $a \ge 1$ and all spans $L$: separating even and odd exponents modulo 2 gives
   $B_j(y) = (1 + y^2) A_j(y) - y A_{1-j}(y)$ (for even $a = 2c$, $|B_1|$ is forced to $2$ making $A_0$
   palindromic; for odd $a = 2c + 1$, $(B_0, B_1)$ collapses to a trivial 3-note 1-D Z-pair with
   $V = 1 + y + y^{c+1}$).

*Track A exhaustive edge-slice checks (`s64_trackA.py`, 4.28 s on `gvm`, 0 new shapes):*
- Theorem D1 verified on all **420** non-palindromic trinomials with $v \le 30$: **0 failures** (0.17 s).
- **Split $(4, 5)$ unrestricted/signed lifts $M_m(x^d) = (1+x^{md})/(1+x^d)$:** Exact walks for $m=3$
  ($d \in \{1..10\}$) and $m \in \{5, 7\}$ ($d \in \{1..6\}$) plus composite cyclotomic lifts
  $\Phi_n(x^d)$ ($n \in \{12, 15, 18, 20, 21, 24, 30\}$) recovered only `F56` ($M_3 / \Phi_{18}$) and
  `F57` ($M_3 / \Phi_{12}(x^2) = \Phi_{24}$); **0 new shapes**.
- **Split $(4, 5)$ non-cyclotomic weight-5 $S_B$:** 20 primitive plain weight-5 palindromic $S_B$
  ($\deg \le 16$) across $(a, b) \in \{(1,2), (1,4), (2,4)\}$ and 49 signed palindromic weight-5 $S_B$
  ($\deg \le 10$ in $\{-1,0,1\}$ and $\deg \le 8$ in $\{-1..2\}$) at $(1, 2)$ gave only `F56`; **0 new shapes**.
- **Split $(3, 6)$ remaining slices:** All 152 signed palindromic $S_B$ with $S_B(1) = 2, S_A = 1$,
  $\deg(S_B) = D \le 12$, coeffs in $\{-1,0,1\}$ (proven exhaustive over **all** spans $L$ since any $-1$
  coefficient forces $u < D$ and $v - u < D$) and 16 plain palindromic 6-term $S_B$ ($\deg \le 12$,
  $\gcd(S_B, \Phi_3) = 1$) gave **0** non-trivial hits.
- **Non-two-row `facpair-rs` Wave 5 (`jobs_w5.txt`, 0.02 s + classify):** 8 two-D `3,2` ($5\times 5$),
  16 two-D `4,1` ($5\times 5, 6\times 6$), and 3 one-D signed factors on $12 \times 2$ produced 802 hits,
  all known (`3 x 3 product: 658`, `#23: 48`, `#69: 36`, `#70: 36`, `F56: 24`); **0 new shapes**.

---

## 6. Coupled Two-Row $k = 9$ Z-Pairs Are Empty in 2-D (All Spans $L$)

**Theorem A (Trinomial Palindromic Product).** Let $A(x) = 1 + x^u + x^v$ ($0 < u < v$) and
$V(x) = 1 + x^p + x^q$ ($0 < p < q$) be 3-term 0/1 polynomials. Then $A^*(x) V(x)$ is palindromic
if and only if $A = V$ or both $A$ and $V$ are palindromic.

*Proof.* Put $w = v - u > 0$ and $r = q - p > 0$. Writing $A^*(x) V(x) = (1 + x^w + x^v)(1 + x^p + x^q)$
(degree $v + q$, constant term $1$), its smallest positive exponent is $\min(w, p)$ and its largest
exponent below $v + q$ is $(v + q) - \min(u, r)$, so palindromicity requires $\min(w, p) = \min(u, r)$.
Suppose $A \ne V$ and not both are palindromic:
- **Case 1 ($w = p$, or symmetrically $u = r$):** Comparing next exponents forces $v = q$, hence $A = V$, contradiction.
- **Case 2 ($w = r$ and $w < \min(p, u)$, or $p = u$ and $p < \min(w, r)$):** Without loss of generality
  assume $p = u < \min(w, r)$ (the case $w = r$ swaps $A \leftrightarrow V^*$). Since $A^* V$ contains the
  9 sums $\{0, w, v\} + \{0, u, q\}$, notice $0 + v = v$ and $w + u = v$ both hit degree $v$, giving
  coeff $\ge 2$ (specifically $2$ unless $0+q=v$, in which case $v=q \implies A=V$). Its reflection
  $(v + q) - v = q$ must also have multiplicity $\ge 2$, forcing another sum to equal $q$.
  Since $w > u$ and $r = q - u > u$, we have $w + u = v \ne q$ (as $v = q \implies A = V$), while
  $v + u > q$, $w + q > q$, and $v + q > q$. Thus the only candidate left to give $x^q$ a second hit
  besides $0 + q$ is $w + 0 = q$, i.e. $w = q$. If $w = q$, then the term $v + u = q + 2u$ (coeff $\ge 1$)
  has reflection $(v + q) - (q + 2u) = q - u = r$; yet $u < r < q = w < v$, so no sum in
  $\{0, w, v\} + \{0, u, q\}$ lies in $(u, q)$, contradiction.
  Exhaustively checked across all **11,781** trinomial pairs ($v, q \le 18$): **0 failures**. $\square$

**Theorem B (Complete Classification of Coupled Two-Row $k = 9$ Z-Pairs).**
Every coupled two-row 9-note Z-pair $(P, Q)$ in $\mathbb{Z} \times \{0, 1\}$ (at any span $L$) is a
specialization of the 3-D shape **`#23`**. There are **zero** genuine 2-D coupled two-row shapes at $k = 9$.

*Proof.* In the UFD $\mathbb{Z}[x, x^{-1}]$ with involution $\overline{f}(x) = f(x^{-1})$, the cross-row
and intra-row conditions for $P = A + y B$, $Q = C + y D$ (with $|A| < |B|$ and $|C| = |A|, |D| = |B|$
since $k = 9$ is odd, after possibly negating $Q$) are
$$A \overline{A} + B \overline{B} = C \overline{C} + D \overline{D}, \qquad \overline{A} B = \overline{C} D.$$
Set $G = \gcd(\overline{A}, \overline{C})$ in $\mathbb{Z}[x, x^{-1}]$, and write $\overline{A} = \overline{U_1} G$,
$\overline{C} = \overline{U_2} G$ with $\gcd(U_1, U_2) = 1$, i.e. $A = U_1 \overline{G}$, $C = U_2 \overline{G}$.
Substituting into $\overline{A} B = \overline{C} D$ gives $B = \overline{U_2} H$ and $D = \overline{U_1} H$.
Plugging both into $A\overline{A} - C\overline{C} = D\overline{D} - B\overline{B}$ factors identically:
$$(U_1 \overline{U_1} - U_2 \overline{U_2})(G \overline{G} - H \overline{H}) = 0.$$
- **Branch 2 ($G\overline{G} = H\overline{H}$):** Evaluating at $x = 1$ gives $|G(1)| = |H(1)|$.
  Also $A(1) = C(1) \implies U_1(1) = U_2(1)$ (up to sign), forcing $|B| = |U_2(1) H(1)| = |U_1(1) G(1)| = |A|$,
  impossible because $|A| + |B| = 9$ is odd.
- **Branch 1 ($U_1\overline{U_1} = U_2\overline{U_2}$):** Multiplying by $G\overline{G}$ and $H\overline{H}$
  yields $A\overline{A} = C\overline{C}$ and $B\overline{B} = D\overline{D}$, so **both** $(A, C)$ and
  $(B, D)$ are 1-D Z-pairs! Since $|A| \le 4$ and the minimum size of a non-trivial Z-pair is $6$:
  - If $C = x^t A$, then $\overline{A} B = \overline{C} D \implies B = x^t D$, so $Q$ is a translate of $P$ (trivial).
  - Thus $C = x^t \overline{A}$. If $|A| = 4$ and $|B| = 5 < 6$, $(B, D)$ is also trivial ($D = x^s B$ or
    $x^s \overline{B}$), making $\overline{A} B$ palindromic (not coupled) or $Q$ a mirror of $P$. If $|A| \in \{1, 2\}$,
    $A = x^u \overline{A}$ is palindromic, so $C = x^t \overline{A} = x^{t-u} A$, which already fell under
    the first bullet ($Q$ a translate of $P$).
  - This leaves **only** $(|A|, |B|) = (3, 6)$ with $C = x^t \overline{A}$ and $(B, D)$ a non-trivial
    6-note 1-D Z-pair. By the proven classification of $k = 6$ universal types (`type 1` is the unique
    6-note shape) and Fact B (corners of a factor have coefficient $\pm 1$, ruling out degenerate projections
    of $1 + s + t$), every 6-note 1-D Z-pair has $B(x) = V(x) M(x)$ and $D(x) = \overline{V}(x) M(x)$
    (up to monomial shift), where $V$ is a non-palindromic 3-term 0/1 polynomial and $M$ is the 4-term signed
    `type 1` cofactor.
  - Substituting into $\overline{A} B = \overline{C} D = x^{-t} A D$ gives $x^t \overline{A} V M = A \overline{V} M$,
    so $\overline{A} V = x^{-t} A \overline{V}$, meaning $\overline{A} V$ is palindromic!
    By **Theorem A**, since $V$ is non-palindromic, $A = V$ (up to translation).
  - Therefore $P(x, y) = V(x)\big(1 + y x^s M(x)\big)$ and $Q(x, y) = x^t \overline{V}(x)\big(1 + y x^s M(x)\big)$,
    which is the affine $z$-axis specialization of the 3-D shape **`#23`** ($P = A(1 + z M),\, Q = A^*(1 + z M)$). $\square$

*Empirical check (`s64_trackA.py`):* Verified on **all 264** coupled `k = 9` pairs found by `tworow-rs`
for $L \le 24$: 264/264 have split $(3, 6)$, $C = A^*$, common signed cofactor $M$ (193 with $\gcd(A,A^*)=1, |M|=4$;
71 with $\gcd(A,A^*)=1+x+x^2, |M|\in\{8, 10\}$), and $(B, D)$ a 1-D projection of `type 1` (**0 failures**, 0.35 s).

---

## 7. Status Map of Two-Row $k = 9$ Shapes

| Class / Slice | Status | Evidence / Reference |
| --- | --- | --- |
| Splits $(1, 8)$ and $(2, 7)$, palindromic | **Proven empty** ($\forall L$) | Section 1 |
| Non-palindromic `"coupled"` two-row pairs | **Proven empty (genuine 2-D, $\forall L$)** — 100% `#23` projections | Section 6 (Theorems A & B) + `s64_trackA.py` |
| Split $(4, 5)$, $\gcd(A, A^*)$ structure ($S_A$ powers of 2) | **Proven exact** ($\forall L$) | Section 3.5 (Theorem C) + `s64_trackA.py` |
| Split $(4, 5)$, $S_A = (1+x^a)(1+x^b)$, $S_B = \Phi_5$ | **Proven complete** ($\forall L$): `#69`, `#70`, `F35`, `F54`, `F80` | Section 3 + `s64_extended.py` |
| Split $(4, 5)$, $S_A = (1+x^a)(1+x^b)$, $S_B = \Phi_{5^k}$ ($k \ge 2$) | **Proven empty** (primitive, $\forall L$) | Section 4 |
| $M_m(t)$ lifts of `#69`, `F35` (and unrestricted $m=3,5,7$ / $\Phi_{12..30}$) | **Proven terminates at $m=3$**: `F56`, `F57` | Section 5 + `s64_trackA.py` |
| Split $(4, 5)$, plain/signed non-cyclotomic $S_B$ ($\deg \le 16/10$) | **Exhaustive check: 0 new** | `s64_trackA.py` Part 3 |
| Split $(3, 6)$, $S_A = \Phi_6, S_B = 1+x^a$ and $S_A=1$, signed $S_B(1)=2$ ($\deg \le 12$) | **Proven empty** ($\forall L$, for $D \le 12$ in $S_A=1$) | Section 5b (Theorem D) + `s64_trackA.py` Part 4a |
| Split $(3, 6)$, $S_A = \Phi_3$, $S_B \in \{(1+x^a)\Phi_9, (1+x^a)(1+x^2+x^4), \text{plain } S_B(1)=6 \le 12\}$ | **0 new** | `s64_extended.py` + `s64_trackA.py` Part 4b |
| Arbitrary signed weight-1 cofactors $C_A, C_B$ (high deg / $>24$ span) | **Open** (0 new for $L \le 24$) | `tworow-rs` ($L \le 24$) |
