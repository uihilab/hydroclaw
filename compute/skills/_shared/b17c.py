"""Bulletin 17C flood frequency: the Expected Moments Algorithm (England et al., 2019, Appendix 7; Cohn et al., 1997,
2001) as USGS PeakFQ fits it, ported from Cohn's emafit.f (peakfqr 8.1.1: p3est_ema, moms_p3, momsadj, mseg_all,
mse_ema) and checked against the PeakFQ 7.3 runs of the Maine data release (Lombard, 2020; 148 stations: station
moments identical at 146, quantiles within 0.5 % at 136; confidence limits within 2 % for 87 % of 2,368).

Data are years, each with a flow interval (lower, upper) in log10 (equal for a known peak; lower = LOG0 for "less
than") and a perception range (t_lower, t_upper), the flows that would have been recorded that year.

  fit(X, T, regional_skew=None, regional_skew_mse=None, n_pilf=0)  -> station and weighted (mean, sd, skew), MSE
  quantile(mean, sd, skew, aep)                                    -> log10 flow
"""
import math

import numpy as np
from scipy import special, stats

LOG0 = -1e9          # log10 of zero
SKEW_MIN = -1.41     # momsadj lower bound
SKEWMIN = 0.06324555  # PeakFQ interpolates the skew MSE between -SKEWMIN and SKEWMIN
_GL_X, _GL_W = np.polynomial.legendre.leggauss(160)


def lg(q):
    if q is None or q <= 0:
        return LOG0
    return math.inf if q == math.inf else math.log10(q)


# ── Pearson Type III truncated moments ────────────────────────────────────────────────────────────────────────
def _params(m, s, g):
    if abs(g) < 1e-6:
        return None
    return m - 2.0 * s / g, 4.0 / g ** 2, s * g / 2.0  # tau, alpha, beta


def partial_moments(m, s, g, lo, hi, kmax=3):
    """E[X^k 1(lo < X < hi)], k = 0..kmax, under the P-III with mean m, sd s, skew g."""
    p = _params(m, s, g)
    if p is not None and 1e-3 <= abs(g) < 0.03:
        # near-zero skew: the closed form cancels (alpha = 4/g^2 is huge; error ~1e-5 at |g| = 0.01, ~1e-9 at 0.05),
        # so integrate the P-III density numerically (Gauss-Legendre) over its probability-bounded support
        tau, alpha, beta = p
        y_lo, y_hi = special.gammaincinv(alpha, 1e-13), special.gammaincinv(alpha, 1 - 1e-13)
        s_lo, s_hi = sorted((tau + beta * y_lo, tau + beta * y_hi))
        a = max(lo, s_lo) if lo > LOG0 else s_lo
        b = min(hi, s_hi) if hi != math.inf else s_hi
        if b <= a:
            return [0.0] * (kmax + 1)
        x = 0.5 * (b - a) * _GL_X + 0.5 * (b + a)
        y = (x - tau) / beta
        with np.errstate(all='ignore'):
            pdf = np.where(y > 0, np.exp((alpha - 1) * np.log(np.where(y > 0, y, 1.0)) - y - special.gammaln(alpha)), 0.0) / abs(beta)
        f = pdf * _GL_W * 0.5 * (b - a)
        return [float(np.sum(f * x ** k)) for k in range(kmax + 1)]
    if p is None or abs(g) < 1e-3:  # normal
        zl = -math.inf if lo <= LOG0 else (lo - m) / s
        zh = math.inf if hi == math.inf else (hi - m) / s
        pz = []
        for k in range(kmax + 1):
            if k == 0:
                v = stats.norm.cdf(zh) - stats.norm.cdf(zl)
            elif k == 1:
                v = stats.norm.pdf(zl) - stats.norm.pdf(zh)
            else:
                term = lambda z: 0.0 if abs(z) == math.inf else z ** (k - 1) * stats.norm.pdf(z)
                v = (k - 1) * pz[k - 2] + term(zl) - term(zh)
            pz.append(v)
        return [sum(math.comb(k, j) * s ** j * m ** (k - j) * pz[j] for j in range(k + 1)) for k in range(kmax + 1)]
    tau, alpha, beta = p
    ya = (lo - tau) / beta if lo > LOG0 else (-math.inf if beta > 0 else math.inf)
    yb = (hi - tau) / beta if hi != math.inf else (math.inf if beta > 0 else -math.inf)
    a, b = (ya, yb) if beta > 0 else (yb, ya)
    a, b = max(a, 0.0), max(b, 0.0)
    py = []
    for j in range(kmax + 1):
        if b <= a:
            py.append(0.0)
            continue
        pa = 0.0 if a == 0 else special.gammainc(alpha + j, a)
        pb = 1.0 if b == math.inf else special.gammainc(alpha + j, b)
        py.append(math.exp(special.gammaln(alpha + j) - special.gammaln(alpha)) * (pb - pa))
    return [sum(math.comb(k, j) * beta ** j * tau ** (k - j) * py[j] for j in range(k + 1)) for k in range(kmax + 1)]


def cond_moments(m, s, g, lo, hi, kmax=3):
    pm = partial_moments(m, s, g, lo, hi, kmax)
    if pm[0] <= 1e-300:
        x = hi if lo <= LOG0 else lo if hi == math.inf else 0.5 * (lo + hi)
        return [x ** k for k in range(1, kmax + 1)]
    return [pm[k] / pm[0] for k in range(1, kmax + 1)]


# ── EMA as PeakFQ iterates it ─────────────────────────────────────────────────────────────────────────────────
def _momsadj(m, var, g, xmax):
    sk = [g, SKEW_MIN]
    if xmax is not None and m - xmax != 0:
        skx = 2.0 * math.sqrt(var) / (m - xmax)
        if skx < 0:
            sk.append(skx)
    return max(sk)


def p3est_ema(X, regional_skew=None, regional_mse=None, station_mse=None, bias_correction='exact', tol=1e-10, maxit=20000):
    """Moments (mean, variance, skew) iterated from (0, 1, 0) (moms_p3); bias corrections applied only to the exactly
    known peaks, with the count of exact peaks (B17C eqs. 7-4, 7-5) or of all years ('all', Griffis et al., 2004);
    with a regional skew, each iteration's skew is the MSE-weighted average (B17C eq. 7-20); then momsadj."""
    N = len(X)
    exact = [lo for lo, hi in X if lo == hi]
    cens = [i for i, (lo, hi) in enumerate(X) if lo != hi]
    xmax = max((lo for lo, hi in X if lo > LOG0), default=None)
    nb = len(exact) if bias_correction == 'exact' else N
    c2 = nb / (nb - 1.0)
    c3 = nb ** 2 / ((nb - 1.0) * (nb - 2.0))
    m, var, g = 0.0, 1.0, 0.0
    d_prev = math.inf
    at_tol = 0
    for _ in range(maxit):
        s = math.sqrt(var)
        E = np.empty((N, 3))
        for i, (lo, hi) in enumerate(X):
            E[i] = (lo, lo ** 2, lo ** 3) if lo == hi else cond_moments(m, s, g, lo, hi)
        m1 = E[:, 0].mean()
        se2 = sum((x - m1) ** 2 for x in exact)
        se3 = sum((x - m1) ** 3 for x in exact)
        sc2 = sum(E[i, 1] - 2 * m1 * E[i, 0] + m1 ** 2 for i in cens)
        sc3 = sum(E[i, 2] - 3 * m1 * E[i, 1] + 3 * m1 ** 2 * E[i, 0] - m1 ** 3 for i in cens)
        v1 = (c2 * se2 + sc2) / N
        g1 = (c3 * se3 + sc3) / (N * v1 ** 1.5)
        if regional_skew is not None and regional_mse and station_mse:
            g1 = (regional_skew * station_mse + g1 * regional_mse) / (regional_mse + station_mse)
        g1 = _momsadj(m1, v1, g1, xmax)
        d = (m1 - m) ** 2 / v1 + (var - v1) ** 2 / v1 ** 2 / 10.0 + (g - g1) ** 2 / 100.0  # dist_p3
        m, var, g = m1, v1, g1
        # PeakFQ stops once the distance is within tol and no longer shrinking; stop at most 20 iterations later
        if d <= tol:
            at_tol += 1
            if d >= d_prev or at_tol >= 20:
                break
        d_prev = d
    return m, math.sqrt(var), g


# ── MSE of the station skew ───────────────────────────────────────────────────────────────────────────────────
def b17b_mse(n, g):
    """Bulletin 17B MSE of the station skew (IACWD 1982), the base of PeakFQ's estimate."""
    g = abs(g)
    a = -0.33 + 0.08 * g if g <= 0.9 else -0.52 + 0.30 * g
    b = 0.94 - 0.26 * g if g <= 1.5 else 0.55
    return 10 ** (a - b * math.log10(n / 10))


def _noncentral_to_skew(mu):
    m1, m2, m3 = mu
    v = m2 - m1 ** 2
    return (m3 - 3 * m1 * m2 + 2 * m1 ** 3) / v ** 1.5


def _cond_from_mu(mu, lo, hi):
    m1, m2, _ = mu
    s = math.sqrt(max(m2 - m1 ** 2, 1e-300))
    return np.array(cond_moments(m1, s, _noncentral_to_skew(mu), lo, hi))


def moment_cov(m, s, g, T):
    """Asymptotic covariance of the EMA estimates of the non-central moments (E[X], E[X^2], E[X^3]) for perception
    ranges T, at the P-III (m, s, g) (Cohn et al., 2001; PeakFQ's var_mom)."""
    N = len(T)
    mu = np.array([m, s ** 2 + m ** 2, s ** 3 * g + 3 * s ** 2 * m + m ** 3])
    V = np.zeros((3, 3))
    D = np.zeros((3, 3))
    groups = {}
    for t in T:  # years with the same perception range contribute identically (PeakFQ's compress2)
        groups[t] = groups.get(t, 0) + 1
    for (lo, hi), count in groups.items():
        Vg, Dg = _year_terms(m, s, g, lo, hi, mu)
        V += count * Vg
        D += count * Dg
    A = np.linalg.inv(np.eye(3) - D / N)
    return A @ (V / N ** 2) @ A.T, mu


def asymptotic_skew_var(m, s, g, T):
    """First-order variance of the EMA skew for perception ranges T (Cohn et al., 2001, eq. 55; B17C eqs. 7-22 to
    7-30), at the P-III (m, s, g)."""
    Sigma, mu = moment_cov(m, s, g, T)
    grad = np.zeros(3)
    for k in range(3):
        h = 1e-6 * max(1.0, abs(mu[k]))
        up, dn = mu.copy(), mu.copy()
        up[k] += h
        dn[k] -= h
        grad[k] = (_noncentral_to_skew(up) - _noncentral_to_skew(dn)) / (2 * h)
    return float(grad @ Sigma @ grad)


def _year_terms(m, s, g, lo, hi, mu):
    """One year's contribution to Var[chi] and to D for perception range (lo, hi)."""
    V = np.zeros((3, 3))
    D = np.zeros((3, 3))
    for lo, hi in ((lo, hi),):
        pm = partial_moments(m, s, g, lo, hi, kmax=6)
        Eqq = np.array([[pm[j + k] for k in range(1, 4)] for j in range(1, 4)])
        regions = ([(LOG0, lo)] if lo > LOG0 else []) + ([(hi, math.inf)] if hi != math.inf else [])
        for a, b in regions:
            pr = partial_moments(m, s, g, a, b, kmax=0)[0]
            if pr <= 0:
                continue
            e = np.array(cond_moments(m, s, g, a, b))
            Eqq += pr * np.outer(e, e)
            J = np.zeros((3, 3))
            for k in range(3):
                h = 1e-6 * max(1.0, abs(mu[k]))
                up, dn = mu.copy(), mu.copy()
                up[k] += h
                dn[k] -= h
                J[:, k] = (_cond_from_mu(up, a, b) - _cond_from_mu(dn, a, b)) / (2 * h)
            D += pr * J
        V += Eqq - np.outer(mu, mu)
    return V, D


def mse_ema_skew(m, s, g, T):
    def at(gg):
        gg = math.copysign(min(max(abs(gg), SKEWMIN), 1.41), gg if gg != 0 else 1.0)
        return asymptotic_skew_var(m, s, gg, T)
    if abs(g) > SKEWMIN:
        return at(g)
    w = (g - SKEWMIN) / (2 * SKEWMIN)
    return w * at(-SKEWMIN) + (1 - w) * at(SKEWMIN)


def station_skew_mse(m, s, g, T, n_pilf=0):
    """PeakFQ's MSE of the station skew: the 17B formula when the MGB test censored low floods; otherwise 'ADJE',
    the 17B MSE at n_adj = min(n, 150) scaled by the EMA skew variance with these perception ranges over that of
    n_adj complete years."""
    n = len(T)
    if n_pilf:
        return b17b_mse(n, g), 'B17B (low floods censored by the MGB test)'
    n_adj = min(n, 150)
    ratio = mse_ema_skew(m, s, g, T) / mse_ema_skew(m, s, g, [(LOG0, math.inf)] * n_adj)
    return ratio * b17b_mse(n_adj, g), 'EMA-adjusted B17B (ADJE)'


# ── the fit and quantiles ─────────────────────────────────────────────────────────────────────────────────────
def fit(X, T, regional_skew=None, regional_skew_mse=None, n_pilf=0, bias_correction='exact'):
    m0, s0, g0 = p3est_ema(X, bias_correction=bias_correction)
    mse, mse_method = station_skew_mse(m0, s0, g0, T, n_pilf)
    out = {'station': (m0, s0, g0), 'station_skew_mse': mse, 'mse_method': mse_method, 'years': len(X)}
    if regional_skew is None or not regional_skew_mse:
        out['weighted'] = (m0, s0, g0)
        out['skew_option'] = 'station'
    else:
        out['weighted'] = p3est_ema(X, regional_skew, regional_skew_mse, mse, bias_correction=bias_correction)
        out['skew_option'] = 'weighted'
    return out


def quantile(m, s, g, aep):
    p = 1.0 - aep
    if abs(g) < 1e-3:
        return m + s * stats.norm.ppf(p)
    tau, alpha, beta = _params(m, s, g)
    y = special.gammaincinv(alpha, p if beta > 0 else 1.0 - p)
    return tau + beta * y


# ── Confidence intervals (Cohn et al., 2001; Cohn's 2012-13 quadrature, PeakFQ's var_emab and ci_ema_m3b) ──────
# Moments here are mc = (M, S2, G): mean, variance and skew of the log flows; mn are the non-central moments.
_TRI = ((0, 0), (1, 0), (2, 0), (1, 1), (1, 2), (2, 2))
_STERM = (2, 3, 1, 4, 2, 0)   # covariance element k scales as S**STERM[k] (JMC2MNVB's difference steps)
_NORM2 = (np.array([-1.0, 1.0]), np.array([0.5, 0.5]))  # two-node Gauss rule for a standard normal


def _m2mn(mc):
    M, S2, G = mc
    return np.array([M, S2 + M ** 2, G * S2 ** 1.5 + 3 * M * S2 + M ** 3])


def _mn2m(mn):
    m1, m2, m3 = mn
    S2 = m2 - m1 ** 2
    return np.array([m1, S2, (m3 - 3 * m1 * m2 + 2 * m1 ** 3) / S2 ** 1.5])


def _tri_in(S):
    return np.array([S[i, j] for i, j in _TRI])


def _tri_out(t):
    S = np.zeros((3, 3))
    for k, (i, j) in enumerate(_TRI):
        S[i, j] = S[j, i] = t[k]
    return S


def _chol(S):
    try:
        return np.linalg.cholesky(S)
    except np.linalg.LinAlgError:
        return None


def _gamma2(alpha):
    """Two-node Gauss rule for a gamma variable with shape alpha, scaled to variance 1 and shifted to mean 0."""
    x, w = special.roots_genlaguerre(2, alpha - 1.0)
    w = w / w.sum()
    beta = 1.0 / math.sqrt(alpha)
    return x * beta - alpha * beta, w


def _gridmake(mc, S):
    """Quadrature points of (M, S2, G) with mean mc and covariance S: normal nodes for M and G, gamma nodes for S2
    (PeakFQ's GRIDMAKE, 2 x 2 x 2 nodes), placed through the Cholesky factor."""
    L = _chol(S)
    if L is None:
        raise ValueError('covariance of the moments is not positive definite')
    t1, w1 = _NORM2
    t2, w2 = _gamma2(mc[1] ** 2 / S[1, 1])
    t3, w3 = _NORM2
    pts, wts = [], []
    for k in range(2):
        for j in range(2):
            for i in range(2):
                pts.append(np.asarray(mc) + L @ np.array([t1[i], t2[j], t3[k]]))
                wts.append(w1[i] * w2[j] * w3[k])
    return np.array(pts), np.array(wts)


def _covw(x, y, w):
    xm, ym = w @ x, w @ y
    return float(w @ ((x - xm) * (y - ym)))


def _mc2mn_cov(mc, S):
    pts, w = _gridmake(mc, S)
    mn = np.array([_m2mn(p) for p in pts])
    return np.array([[_covw(mn[:, i], mn[:, j], w) for j in range(3)] for i in range(3)])


def _mn2m_var(mn, S_mn):
    """First-order covariance of (M, S2, G) from that of the non-central moments (mn2m_var)."""
    m1, m2, m3 = mn
    S2 = m2 - m1 ** 2
    J = np.zeros((3, 3))
    J[0] = (1.0, 0.0, 0.0)
    J[1] = (-2.0 * m1, 1.0, 0.0)
    # G = (m3 - 3 m1 m2 + 2 m1^3) / S2^1.5
    num = m3 - 3 * m1 * m2 + 2 * m1 ** 3
    J[2, 0] = (-3 * m2 + 6 * m1 ** 2) / S2 ** 1.5 + num * (-1.5) * S2 ** -2.5 * (-2 * m1)
    J[2, 1] = -3 * m1 / S2 ** 1.5 + num * (-1.5) * S2 ** -2.5
    J[2, 2] = 1.0 / S2 ** 1.5
    return J @ S_mn @ J.T


def _mn2mvarb(mn, S_mn, tol=1e-8, itmax=100):
    """Covariance of (M, S2, G) whose quadrature reproduces the covariance of the non-central moments (MN2MVARB):
    Newton steps on its six distinct elements, halved while the result is not positive definite."""
    mc = _mn2m(mn)
    S_mc = _mn2m_var(mn, S_mn)
    s = math.sqrt(mc[1])
    for _ in range(itmax):
        base = _tri_in(_mc2mn_cov(mc, S_mc))
        J = np.zeros((6, 6))
        for i in range(6):
            h = 1e-4 * s ** _STERM[i]
            for _shrink in range(20):
                up, dn = _tri_in(S_mc), _tri_in(S_mc)
                up[i] += h
                dn[i] -= h
                if _chol(_tri_out(up)) is not None and _chol(_tri_out(dn)) is not None:
                    break
                h /= 10.0
            J[:, i] = (_tri_in(_mc2mn_cov(mc, _tri_out(up))) - _tri_in(_mc2mn_cov(mc, _tri_out(dn)))) / (2 * h)
        # a generalized inverse, as PeakFQ's DLGINV: with short records some elements have no effect at this order
        d = np.linalg.pinv(J) @ (_tri_in(S_mn) - base)
        x = _tri_in(S_mc)
        full = True
        for _half in range(100):
            S_try = _tri_out(x + d)
            if _chol(S_try) is not None:
                break
            d = d * 0.5
            full = False
        else:
            raise ValueError('MN2MVARB did not find a positive-definite covariance')
        S_mc = S_try
        if full and d[5] ** 2 <= tol:
            break
    return S_mc


def _regmoms(T, mc, regional_skew_mse=None, n_pilf=0):
    """Covariance of the fitted (M, S2, G) for perception ranges T, with the skew's regional information (REGMOMS):
    location set to 0 (the variance does not depend on it), skew limited to +-1.5, the station covariance from the
    EMA moment covariance, and for a weighted skew the skew variance combined with the regional MSE."""
    M, S2, G = mc
    Ts = [(lo - M if lo > LOG0 else LOG0, hi - M if hi != math.inf else math.inf) for lo, hi in T]
    G = max(-1.5, min(1.5, G))
    s = math.sqrt(S2)
    gv = math.copysign(min(max(abs(G), SKEWMIN), 1.41), G if G != 0 else 1.0)   # var_mom's limits
    S_mn, _ = moment_cov(0.0, s, gv, Ts)
    mc0 = np.array([0.0, S2, G])
    S_mc = _mn2mvarb(_m2mn(mc0), S_mn)
    if regional_skew_mse:
        station_mse, _ = station_skew_mse(0.0, s, G, Ts, n_pilf)
        w = regional_skew_mse / (station_mse + regional_skew_mse)
        S_mc[0, 2] = S_mc[2, 0] = w * S_mc[0, 2]
        S_mc[1, 2] = S_mc[2, 1] = w * S_mc[1, 2]
        S_mc[2, 2] = w ** 2 * S_mc[2, 2] + (1 - w) ** 2 * regional_skew_mse
    return S_mc


def _ci_ema_m3b(yp, cv, eps):
    """Confidence interval of a log quantile from the covariance of the quantile and its standard error (Cohn et
    al., 2001, as ci_ema_m3b): a Student t with nu = Var[yp] / (2 Var[syp | yp]), at least 5, and the
    regression of syp on yp shifting the bounds."""
    beta1 = cv[0, 1] / cv[0, 0]
    var_xsi = cv[1, 1] - cv[0, 1] ** 2 / cv[0, 0]
    nu = 0.5 * cv[0, 0] / var_xsi if var_xsi > 0 else 1e6
    nu = max(nu, 5.0)
    t = stats.t.ppf((1.0 + eps) / 2.0, nu)
    hi = yp + math.sqrt(cv[0, 0]) * t / max(0.5, 1.0 - beta1 * t)
    lo = yp + math.sqrt(cv[0, 0]) * -t / max(0.5, 1.0 + beta1 * t)
    return lo, hi


def confidence_limits(m, s, g, T, aeps, regional_skew_mse=None, n_pilf=0, coverage=0.90):
    """Confidence limits of the log10 quantiles at the annual exceedance probabilities aeps (PeakFQ's var_emab):
    the fitted moments' covariance, a quadrature over it, at each node the quantile's own standard error from a
    second quadrature, and the interval from the joint spread of the quantile and its standard error. coverage 0.90
    gives PeakFQ's 5 % and 95 % limits. Returns [(log10 quantile, lower, upper, variance)] per aep."""
    mc = np.array([m, s ** 2, g])
    S_mc = _regmoms(T, mc, regional_skew_mse, n_pilf)
    pts1, w1 = _gridmake(mc, S_mc)
    inner = []
    for p in pts1:
        S_i = _regmoms(T, p, regional_skew_mse, n_pilf)
        inner.append(_gridmake(p, S_i))
    qp = lambda aep, pm: quantile(pm[0], math.sqrt(max(pm[1], 1e-12)), pm[2], aep)
    out = []
    for aep in aeps:
        q1 = np.array([qp(aep, p) for p in pts1])
        sp1 = np.array([math.sqrt(max(_covw(q2 := np.array([qp(aep, x) for x in pts2]), q2, w2), 0.0)) for pts2, w2 in inner])
        yp = qp(aep, mc)
        cv = np.array([[_covw(q1, q1, w1), _covw(q1, sp1, w1)], [_covw(q1, sp1, w1), _covw(sp1, sp1, w1)]])
        lo, hi = _ci_ema_m3b(yp, cv, coverage)
        out.append((yp, lo, hi, cv[0, 0]))
    return out
